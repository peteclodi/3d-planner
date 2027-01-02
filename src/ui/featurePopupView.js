import {
  ClosetVisitor,
  DoorHinge,
  DoorId,
  DoorPanelStyle,
  DoorSwingDirection,
  FeatureId,
  GlassBlockLayout,
  StoreEvent,
  TrimProfile,
  ValanceStyle,
  WallId,
  WindowTreatment,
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
   * @param {import('../state/houseStore.js').HouseStore | null} [options.houseStore]
   * @param {(featureId: string | null) => void} [options.onActiveFeatureChange]
   */
  constructor({ store, houseStore = null, onActiveFeatureChange }) {
    this.store = store;
    this.houseStore = houseStore;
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
      }),
      ...(this.houseStore ? [this.houseStore.subscribe(StoreEvent.HOUSE_CHANGED, syncActive)] : [])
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
    this.mountContextualArchControls(this.bodyEl, featureId);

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
   * Mounts contextual parametric architectural controls for doors, windows, bookcase, or wall trim
   * when `houseStore` is injected.
   * @private
   * @param {HTMLElement} container
   * @param {string} featureId
   */
  mountContextualArchControls(container, featureId) {
    if (!this.houseStore) {
      return;
    }
    const houseStore = this.houseStore;
    const section = createElement('div', { className: 'section-divider' }, [
      createElement('h3', { className: 'section-heading', textContent: 'Architectural Style' }),
    ]);
    const grid = createElement('div', { className: 'door-config-grid' });
    const toggles = createElement('div', { className: 'toggle-list arch-toggle-list' });

    const bindArchSelect = (
      /** @type {string} */ id,
      /** @type {string} */ label,
      /** @type {'doors' | 'windows' | 'bookcase' | 'trim'} */ groupKey,
      /** @type {string} */ propKey,
      /** @type {ReadonlyArray<{ value: string, label: string }>} */ options
    ) => {
      const select = /** @type {HTMLSelectElement} */ (
        createElement(
          'select',
          { className: 'select-input', attrs: { id } },
          options.map((opt) =>
            createElement('option', { textContent: opt.label, attrs: { value: opt.value } })
          )
        )
      );
      const sync = () => {
        const arch = /** @type {Record<string, Record<string, unknown>>} */ (
          /** @type {unknown} */ (houseStore.getActiveRoomArchitecturalConfig())
        );
        select.value = String(arch[groupKey]?.[propKey] ?? '');
      };
      const onChange = () => {
        houseStore.updateActiveRoomArchitecturalConfig({ [groupKey]: { [propKey]: select.value } });
      };
      select.addEventListener('change', onChange);
      this.contentCleanups.push(() => select.removeEventListener('change', onChange));
      this.syncCallbacks.push(sync);
      sync();
      grid.appendChild(
        createElement('label', { className: 'field-label', attrs: { for: id } }, [label, select])
      );
    };

    const bindArchCheckbox = (
      /** @type {string} */ id,
      /** @type {string} */ label,
      /** @type {'doors' | 'windows' | 'bookcase' | 'trim'} */ groupKey,
      /** @type {string} */ propKey
    ) => {
      const cb = /** @type {HTMLInputElement} */ (
        createElement('input', { attrs: { type: 'checkbox', id } })
      );
      const sync = () => {
        const arch = /** @type {Record<string, Record<string, unknown>>} */ (
          /** @type {unknown} */ (houseStore.getActiveRoomArchitecturalConfig())
        );
        cb.checked = Boolean(arch[groupKey]?.[propKey]);
      };
      const onChange = () => {
        houseStore.updateActiveRoomArchitecturalConfig({ [groupKey]: { [propKey]: cb.checked } });
      };
      cb.addEventListener('change', onChange);
      this.contentCleanups.push(() => cb.removeEventListener('change', onChange));
      this.syncCallbacks.push(sync);
      sync();
      toggles.appendChild(
        createElement('label', { className: 'toggle-row', attrs: { for: id } }, [
          createElement('span', { textContent: label }),
          cb,
        ])
      );
    };

    const panelOptions = [
      { value: DoorPanelStyle.SIX_PANEL, label: '6-Panel' },
      { value: DoorPanelStyle.FOUR_PANEL, label: '4-Panel' },
      { value: DoorPanelStyle.TWO_PANEL, label: '2-Panel' },
      { value: DoorPanelStyle.FLUSH, label: 'Flush Slab' },
      { value: DoorPanelStyle.FRENCH_GRID, label: 'French Grid' },
    ];
    const casingOptions = [
      { value: TrimProfile.COLONIAL, label: 'Colonial' },
      { value: TrimProfile.SHAKER, label: 'Shaker' },
      { value: TrimProfile.FLAT, label: 'Flat Modern' },
      { value: TrimProfile.CROWN, label: 'Crown Header' },
    ];

    if (featureId === FeatureId.ENTRY_DOOR) {
      bindArchSelect(
        'feat-popup-entry-panels',
        'Panel Style',
        'doors',
        'entryPanelStyle',
        panelOptions
      );
      bindArchSelect(
        'feat-popup-door-casing',
        'Door Casing',
        'doors',
        'casingProfile',
        casingOptions
      );
    } else if (featureId === FeatureId.CLOSET_DOOR) {
      bindArchSelect(
        'feat-popup-closet-panels',
        'Panel Style',
        'doors',
        'closetPanelStyle',
        panelOptions
      );
      bindArchSelect(
        'feat-popup-door-casing',
        'Door Casing',
        'doors',
        'casingProfile',
        casingOptions
      );
      bindArchCheckbox(
        'feat-popup-closet-easter-egg',
        'Closet Monster Easter Egg',
        'doors',
        'closetEasterEggEnabled'
      );
    } else if (featureId === FeatureId.WEST_WINDOW) {
      bindArchSelect('feat-popup-win-treatment', 'Treatment', 'windows', 'treatment', [
        { value: WindowTreatment.NONE, label: 'None' },
        { value: WindowTreatment.BLINDS, label: 'Venetian Blinds' },
        { value: WindowTreatment.ROLLER_SHADE, label: 'Roller Shade' },
        { value: WindowTreatment.CURTAINS, label: 'Draped Curtains' },
      ]);
    } else if (featureId === FeatureId.BOOKCASE) {
      bindArchSelect('feat-popup-bc-valance', 'Valance Trim', 'bookcase', 'valanceStyle', [
        { value: ValanceStyle.SCALLOPED, label: 'Scalloped' },
        { value: ValanceStyle.FLAT, label: 'Flat Board' },
        { value: ValanceStyle.NONE, label: 'None' },
      ]);
      bindArchCheckbox('feat-popup-bc-doors', 'Base Cabinet Doors', 'bookcase', 'baseCabinetDoors');
    } else if (featureId.startsWith('wall_')) {
      bindArchCheckbox('feat-popup-trim-crown', 'Crown Molding', 'trim', 'crownMoldingEnabled');
      bindArchCheckbox(
        'feat-popup-trim-wainscoting',
        'Wainscoting Chair Rail',
        'trim',
        'wainscotingEnabled'
      );
    }

    if (grid.childNodes.length === 0 && toggles.childNodes.length === 0) {
      return;
    }
    if (grid.childNodes.length > 0) {
      section.appendChild(grid);
    }
    if (toggles.childNodes.length > 0) {
      section.appendChild(toggles);
    }
    container.appendChild(section);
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
