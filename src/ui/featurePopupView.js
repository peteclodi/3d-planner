import {
  ClosetVisitor,
  DoorHinge,
  DoorId,
  DoorSwingDirection,
  FeatureId,
  GlassBlockLayout,
  StoreEvent,
  WallId,
} from '../domain/enums.js';
import {
  ALL_SLIDER_SPECS_BY_KEY,
  DEFAULT_ROOM_CONFIG,
  wallColorKeyFor,
} from '../domain/roomConfig.js';
import { renderColorPresets } from './colorPresetsControl.js';
import { clearElement, createElement, mustGetElement } from './domUtils.js';
import { createInlineSliderControl } from './sliderControl.js';

/**
 * @typedef {Object} FeatureSelectSpec
 * @property {'doorHinge' | 'doorSwing' | 'closetHinge' | 'closetSwing' | 'gbLayout'} key
 * @property {string} label
 * @property {ReadonlyArray<{ value: string, label: string }>} options
 */

/**
 * @typedef {Object} FeatureConfigSchema
 * @property {string} title
 * @property {import('../domain/enums.js').DoorIdValue} [doorId]
 * @property {ReadonlyArray<FeatureSelectSpec>} [selects]
 * @property {ReadonlyArray<import('../domain/roomConfig.js').NumericRoomConfigKey>} [sliderKeys]
 * @property {import('../domain/enums.js').WallIdValue} [wallId]
 */

const HINGE_OPTIONS = Object.freeze([
  { value: DoorHinge.RIGHT, label: 'Right' },
  { value: DoorHinge.LEFT, label: 'Left' },
]);

const SWING_OPTIONS = Object.freeze([
  { value: DoorSwingDirection.INWARD, label: 'Inward' },
  { value: DoorSwingDirection.OUTWARD, label: 'Outward' },
]);

const GB_LAYOUT_OPTIONS = Object.freeze([
  { value: GlassBlockLayout.GRID, label: 'Grid' },
  { value: GlassBlockLayout.STAGGERED, label: 'Staggered' },
  { value: GlassBlockLayout.BORDERED, label: 'Bordered' },
]);

/** @type {Readonly<Record<string, FeatureConfigSchema>>} */
export const FEATURE_SCHEMAS = Object.freeze({
  [FeatureId.ENTRY_DOOR]: {
    title: 'Entry Door',
    doorId: DoorId.ENTRY,
    selects: [
      { key: 'doorHinge', label: 'Hinge Side', options: HINGE_OPTIONS },
      { key: 'doorSwing', label: 'Swing Direction', options: SWING_OPTIONS },
    ],
    sliderKeys: ['doorWidth', 'doorHeight', 'doorFromSouth'],
  },
  [FeatureId.CLOSET_DOOR]: {
    title: 'Closet Door',
    doorId: DoorId.CLOSET,
    selects: [
      { key: 'closetHinge', label: 'Hinge Side', options: HINGE_OPTIONS },
      { key: 'closetSwing', label: 'Swing Direction', options: SWING_OPTIONS },
    ],
    sliderKeys: ['closetWidth', 'closetHeight', 'closetGapFromGB'],
  },
  [FeatureId.GLASS_BLOCK]: {
    title: 'Glass Block Window',
    selects: [{ key: 'gbLayout', label: 'Block Layout', options: GB_LAYOUT_OPTIONS }],
    sliderKeys: [
      'gbCols',
      'gbRows',
      'gbBlockWidth',
      'gbBlockHeight',
      'gbWidth',
      'gbHeight',
      'gbSill',
      'gbFromSouth',
    ],
  },
  [FeatureId.WEST_WINDOW]: {
    title: 'West Window',
    sliderKeys: ['winWidth', 'winHeight', 'winSill', 'winFromEast'],
  },
  [FeatureId.BOOKCASE]: {
    title: 'Built-in Bookcase',
    sliderKeys: [
      'bookcaseWidth',
      'bookcaseHeight',
      'bookcaseSill',
      'bookcaseDepth',
      'bookcaseGapFromCloset',
    ],
  },
  [FeatureId.RADIATOR]: {
    title: 'Baseboard Radiator',
    sliderKeys: ['radHeight', 'radDepth'],
  },
  [FeatureId.WALL_NORTH]: { title: 'North Wall', wallId: WallId.NORTH },
  [FeatureId.WALL_SOUTH]: { title: 'South Knee Wall', wallId: WallId.SOUTH },
  [FeatureId.WALL_EAST]: { title: 'East Wall', wallId: WallId.EAST },
  [FeatureId.WALL_WEST]: { title: 'West Wall', wallId: WallId.WEST },
});

/**
 * Floating popup dialog for configuring any selected 3D room feature or wall.
 */
export class FeaturePopupView {
  /**
   * @param {Object} options
   * @param {import('../state/plannerStore.js').PlannerStore} options.store
   * @param {(featureId: string | null) => void} [options.onActiveFeatureChange]
   */
  constructor({ store, onActiveFeatureChange }) {
    this.store = store;
    this.onActiveFeatureChange = onActiveFeatureChange ?? null;
    /** @type {HTMLElement | null} */
    this.popupEl = null;
    /** @type {HTMLElement | null} */
    this.titleEl = null;
    /** @type {HTMLElement | null} */
    this.bodyEl = null;
    /** @type {HTMLButtonElement | null} */
    this.closeBtn = null;
    /** @type {string | null} */
    this.activeFeatureId = null;
    /** @type {Array<() => void>} */
    this.contentCleanups = [];
    /** @type {Array<() => void>} */
    this.syncCallbacks = [];
    /** @type {Array<() => void>} */
    this.cleanups = [];
  }

  mount() {
    this.popupEl = mustGetElement('feature-popup');
    this.titleEl = mustGetElement('feature-popup-title');
    this.bodyEl = mustGetElement('feature-popup-body');
    this.closeBtn = /** @type {HTMLButtonElement} */ (mustGetElement('close-feature-popup-btn'));

    const onClose = () => this.close();
    const onKeyDown = (/** @type {KeyboardEvent} */ event) => {
      if (event.key === 'Escape' && this.activeFeatureId) {
        event.preventDefault();
        this.close();
      }
    };
    const syncActive = () => {
      if (!this.activeFeatureId) {
        return;
      }
      for (const sync of this.syncCallbacks) {
        sync();
      }
    };

    this.closeBtn.addEventListener('click', onClose);
    document.addEventListener('keydown', onKeyDown);
    this.cleanups.push(
      () => this.closeBtn?.removeEventListener('click', onClose),
      () => document.removeEventListener('keydown', onKeyDown),
      this.store.subscribe(StoreEvent.ROOM_CHANGED, syncActive),
      this.store.subscribe(StoreEvent.CLOCK_CHANGED, syncActive),
      this.store.subscribe(StoreEvent.FURNITURE_CHANGED, syncActive),
      this.store.subscribe(StoreEvent.READ_ONLY_CHANGED, () => {
        if (this.store.isReadOnly()) {
          this.close();
        }
      })
    );
  }

  /**
   * Returns the currently open FeatureId, or null.
   * @returns {string | null}
   */
  getActiveFeatureId() {
    return this.activeFeatureId;
  }

  /**
   * Opens the popup for a feature ID and renders its live controls.
   * @param {string} featureId
   */
  open(featureId) {
    if (this.store.isReadOnly()) {
      return;
    }
    const schema = FEATURE_SCHEMAS[featureId];
    if (!schema || !this.popupEl || !this.titleEl || !this.bodyEl) {
      return;
    }
    this.clearContent();
    this.activeFeatureId = featureId;
    this.titleEl.textContent = schema.title;
    this.popupEl.hidden = false;

    if (schema.doorId) {
      this.mountDoorOpenToggle(this.bodyEl, schema.doorId);
    }
    if (schema.selects && schema.selects.length > 0) {
      this.mountSelects(this.bodyEl, schema.selects);
    }
    if (schema.sliderKeys && schema.sliderKeys.length > 0) {
      this.mountSliders(this.bodyEl, schema.sliderKeys);
    }
    if (schema.wallId) {
      this.mountWallFinish(this.bodyEl, schema.wallId);
    }

    this.onActiveFeatureChange?.(featureId);
  }

  close() {
    if (!this.activeFeatureId) {
      return;
    }
    this.clearContent();
    this.activeFeatureId = null;
    if (this.popupEl) {
      this.popupEl.hidden = true;
    }
    this.onActiveFeatureChange?.(null);
  }

  /**
   * @private
   * @param {HTMLElement} container
   * @param {import('../domain/enums.js').DoorIdValue} doorId
   */
  mountDoorOpenToggle(container, doorId) {
    const isCloset = doorId === DoorId.CLOSET;
    const toggleBtn = createElement('button', {
      className: 'btn btn-compact glass-light feature-popup-door-btn',
      attrs: { type: 'button', id: `feat-popup-door-open-${doorId}` },
    });
    const noteEl = isCloset
      ? createElement('p', {
          className: 'feature-popup-note',
          attrs: { id: 'feat-popup-closet-note' },
        })
      : null;

    const syncDoorState = () => {
      const cfg = this.store.getRoomConfig();
      const isOpen = isCloset ? cfg.closetOpen : cfg.doorOpen;
      toggleBtn.setAttribute('aria-pressed', String(isOpen));
      toggleBtn.textContent = isOpen ? 'Door: Open' : 'Door: Closed';
      if (noteEl) {
        if (!isOpen) {
          noteEl.textContent = 'Open door to peek inside';
        } else if (!this.store.isNighttime()) {
          noteEl.textContent = 'Monsters visit 8:00 PM – 7:00 AM';
        } else {
          const visitorName =
            this.store.getClosetVisitor() === ClosetVisitor.MIKE ? 'Mike W.' : 'Sulley';
          noteEl.textContent = `Peeking inside: ${visitorName}`;
        }
      }
    };

    const onClick = () => this.store.toggleDoorOpen(doorId);
    toggleBtn.addEventListener('click', onClick);
    this.contentCleanups.push(() => toggleBtn.removeEventListener('click', onClick));
    this.syncCallbacks.push(syncDoorState);
    syncDoorState();

    const rowChildren = noteEl ? [toggleBtn, noteEl] : [toggleBtn];
    container.appendChild(
      createElement('div', { className: 'feature-popup-door-row' }, rowChildren)
    );
  }

  /**
   * @private
   * @param {HTMLElement} container
   * @param {ReadonlyArray<FeatureSelectSpec>} specs
   */
  mountSelects(container, specs) {
    const grid = createElement('div', { className: 'door-config-grid' });
    const cfg = this.store.getRoomConfig();

    for (const spec of specs) {
      const selectId = `feat-popup-${spec.key}`;
      const select = /** @type {HTMLSelectElement} */ (
        createElement(
          'select',
          {
            className: 'select-input',
            attrs: { id: selectId },
          },
          spec.options.map((opt) =>
            createElement('option', { textContent: opt.label, attrs: { value: opt.value } })
          )
        )
      );
      select.value = String(cfg[spec.key]);

      const onChange = () => this.store.updateRoomConfig(spec.key, select.value);
      select.addEventListener('change', onChange);
      this.contentCleanups.push(() => select.removeEventListener('change', onChange));
      this.syncCallbacks.push(() => {
        select.value = String(this.store.getRoomConfig()[spec.key]);
      });

      const label = createElement('label', { className: 'field-label', attrs: { for: selectId } }, [
        spec.label,
        select,
      ]);
      grid.appendChild(label);
    }

    container.appendChild(grid);
  }

  /**
   * @private
   * @param {HTMLElement} container
   * @param {ReadonlyArray<import('../domain/roomConfig.js').NumericRoomConfigKey>} sliderKeys
   */
  mountSliders(container, sliderKeys) {
    const list = createElement('div', { className: 'slider-list' });
    const cfg = this.store.getRoomConfig();

    for (const key of sliderKeys) {
      const spec = ALL_SLIDER_SPECS_BY_KEY[key];
      const control = createInlineSliderControl({
        spec,
        initialValue: cfg[key],
        idPrefix: 'feat-slider',
        onChange: (value) => this.store.updateRoomConfig(key, value),
        getCurrentValue: () => this.store.getRoomConfig()[key],
      });
      this.contentCleanups.push(() => control.destroy());
      this.syncCallbacks.push(() => control.sync());
      list.appendChild(control.group);
    }

    container.appendChild(list);
  }

  /**
   * @private
   * @param {HTMLElement} container
   * @param {import('../domain/enums.js').WallIdValue} wallId
   */
  mountWallFinish(container, wallId) {
    const colorKey = wallColorKeyFor(wallId);
    const defaultSwatch = wallId === WallId.EAST ? '#a8d5ee' : '#9c5a2b';
    const pickerId = `feat-wall-color-${wallId}`;

    const picker = /** @type {HTMLInputElement} */ (
      createElement('input', {
        className: 'wall-color-input',
        attrs: {
          id: pickerId,
          type: 'color',
          value: this.store.getRoomConfig()[colorKey] || defaultSwatch,
        },
      })
    );
    const resetBtn = createElement('button', {
      className: 'btn btn-compact glass-light',
      textContent: 'Reset Finish',
      attrs: { type: 'button' },
    });
    const presetsRow = createElement('div', {
      className: 'color-presets-row',
      attrs: { role: 'group', 'aria-label': 'Room color presets' },
    });

    const onInput = () => this.store.setWallColor(wallId, picker.value);
    const onReset = () => this.store.resetWallColor(wallId);
    picker.addEventListener('input', onInput);
    resetBtn.addEventListener('click', onReset);

    const syncWall = () => {
      const current = this.store.getRoomConfig()[colorKey];
      picker.value = current || defaultSwatch;
      resetBtn.disabled = current === DEFAULT_ROOM_CONFIG[colorKey];
      renderColorPresets(
        presetsRow,
        this.store.getRoomColorPresets(),
        current || defaultSwatch,
        (hex) => this.store.setWallColor(wallId, hex),
        'Apply wall color'
      );
    };

    this.contentCleanups.push(
      () => picker.removeEventListener('input', onInput),
      () => resetBtn.removeEventListener('click', onReset)
    );
    this.syncCallbacks.push(syncWall);
    syncWall();

    container.appendChild(
      createElement('div', { className: 'wall-color-row' }, [
        createElement('label', {
          className: 'slider-label',
          textContent: 'Wall Color',
          attrs: { for: pickerId },
        }),
        createElement('div', { className: 'wall-color-actions' }, [picker, resetBtn]),
      ])
    );
    container.appendChild(
      createElement('div', { className: 'color-presets-section' }, [
        createElement('span', { className: 'slider-label', textContent: 'Room Color Presets' }),
        presetsRow,
      ])
    );
  }

  /**
   * @private
   */
  clearContent() {
    for (const cleanup of this.contentCleanups) {
      cleanup();
    }
    this.contentCleanups = [];
    this.syncCallbacks = [];
    if (this.bodyEl) {
      clearElement(this.bodyEl);
    }
  }

  destroy() {
    this.close();
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups = [];
  }
}
