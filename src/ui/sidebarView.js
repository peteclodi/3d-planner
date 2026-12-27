import { SidebarTab, StoreEvent, WallId } from '../domain/enums.js';
import { FURNITURE_CATALOG } from '../domain/furnitureCatalog.js';
import {
  DEFAULT_ROOM_CONFIG,
  FEATURE_SLIDER_SPECS,
  ROOM_SLIDER_SPECS,
} from '../domain/roomConfig.js';
import { clearElement, createElement, mustGetElement } from './domUtils.js';

const TAB_ORDER = Object.freeze([SidebarTab.FURNITURE, SidebarTab.ROOM, SidebarTab.FEATURES]);

/**
 * @type {ReadonlyArray<{ id: string, key: 'doorHinge' | 'doorSwing' | 'closetHinge' | 'closetSwing' }>}
 */
const DOOR_SELECT_BINDINGS = Object.freeze([
  { id: 'cfg-door-hinge', key: 'doorHinge' },
  { id: 'cfg-door-swing', key: 'doorSwing' },
  { id: 'cfg-closet-hinge', key: 'closetHinge' },
  { id: 'cfg-closet-swing', key: 'closetSwing' },
]);

/**
 * @type {ReadonlyArray<{ wallId: import('../domain/enums.js').WallIdValue, key: 'northWallColor' | 'southWallColor' | 'eastWallColor' | 'westWallColor', label: string, defaultSwatch: string }>}
 */
const WALL_COLOR_SPECS = Object.freeze([
  { wallId: WallId.NORTH, key: 'northWallColor', label: 'North Wall', defaultSwatch: '#9c5a2b' },
  { wallId: WallId.SOUTH, key: 'southWallColor', label: 'South Wall', defaultSwatch: '#f1ede6' },
  { wallId: WallId.EAST, key: 'eastWallColor', label: 'East Wall', defaultSwatch: '#9c5a2b' },
  {
    wallId: WallId.WEST,
    key: 'westWallColor',
    label: 'West Knee Wall',
    defaultSwatch: '#9c5a2b',
  },
]);

/**
 * @type {ReadonlyArray<{ id: string, key: keyof import('../state/plannerStore.js').ViewHelpersState }>}
 */
const HELPER_BINDINGS = Object.freeze([
  { id: 'opt-grid', key: 'showGrid' },
  { id: 'opt-swings', key: 'showSwings' },
  { id: 'opt-ceiling', key: 'showCeiling' },
  { id: 'opt-cutaway', key: 'autoCutaway' },
  { id: 'opt-labels', key: 'showLabels' },
]);

/**
 * Manages the right-hand editor sidebar: accessible ARIA tablist, furniture catalog,
 * grid snap selector, view helper toggles, and declarative room/feature sliders.
 */
export class SidebarView {
  /**
   * @param {Object} options
   * @param {import('../state/plannerStore.js').PlannerStore} options.store
   * @param {() => void} [options.onItemAdded]
   */
  constructor({ store, onItemAdded }) {
    this.store = store;
    this.onItemAdded = onItemAdded ?? null;
    /** @type {Array<() => void>} */
    this.cleanups = [];
    /** @type {Map<string, { rangeInput: HTMLInputElement, numberInput: HTMLInputElement, spec: import('../domain/roomConfig.js').SliderSpec }>} */
    this.sliderControls = new Map();
    /** @type {Map<string, { input: HTMLInputElement, resetBtn: HTMLButtonElement }>} */
    this.wallColorControls = new Map();
  }

  mount() {
    this.mountTabs();
    this.mountCatalog();
    this.mountPlacedItems();
    this.mountSnapControl();
    this.mountHelperToggles();
    this.mountDoorControls();
    this.mountWallColorControls();
    this.mountSliderGroup('room-sliders', ROOM_SLIDER_SPECS);
    this.mountSliderGroup('feature-sliders', FEATURE_SLIDER_SPECS);

    const syncRoomControls = () => {
      this.syncSliderValues();
      this.syncDoorControls();
      this.syncWallColorControls();
    };
    this.cleanups.push(this.store.subscribe(StoreEvent.ROOM_CHANGED, syncRoomControls));
    syncRoomControls();
  }

  /**
   * @private
   */
  mountTabs() {
    /** @type {Map<string, { tab: HTMLButtonElement, panel: HTMLElement }>} */
    const entries = new Map();

    for (const tabId of TAB_ORDER) {
      const tab = /** @type {HTMLButtonElement} */ (mustGetElement(`tab-${tabId}`));
      const panel = mustGetElement(`panel-${tabId}`);
      entries.set(tabId, { tab, panel });
    }

    /**
     * @param {string} activeId
     * @param {boolean} [focusTab=false]
     */
    const activateTab = (activeId, focusTab = false) => {
      for (const [id, { tab, panel }] of entries.entries()) {
        const isActive = id === activeId;
        tab.setAttribute('aria-selected', String(isActive));
        tab.tabIndex = isActive ? 0 : -1;
        panel.hidden = !isActive;
        if (isActive && focusTab) {
          tab.focus();
        }
      }
    };

    TAB_ORDER.forEach((tabId, index) => {
      const entry = entries.get(tabId);
      if (!entry) {
        return;
      }
      const onClick = () => activateTab(tabId);
      const onKeyDown = (/** @type {KeyboardEvent} */ event) => {
        if (event.key === 'ArrowRight') {
          event.preventDefault();
          activateTab(TAB_ORDER[(index + 1) % TAB_ORDER.length], true);
        } else if (event.key === 'ArrowLeft') {
          event.preventDefault();
          activateTab(TAB_ORDER[(index - 1 + TAB_ORDER.length) % TAB_ORDER.length], true);
        } else if (event.key === 'Home') {
          event.preventDefault();
          activateTab(TAB_ORDER[0], true);
        } else if (event.key === 'End') {
          event.preventDefault();
          activateTab(TAB_ORDER[TAB_ORDER.length - 1], true);
        }
      };

      entry.tab.addEventListener('click', onClick);
      entry.tab.addEventListener('keydown', onKeyDown);
      this.cleanups.push(
        () => entry.tab.removeEventListener('click', onClick),
        () => entry.tab.removeEventListener('keydown', onKeyDown)
      );
    });
  }

  /**
   * @private
   */
  mountCatalog() {
    const grid = mustGetElement('catalog-grid');
    clearElement(grid);

    for (const item of FURNITURE_CATALOG) {
      const button = createElement(
        'button',
        {
          className: 'glass-light catalog-card',
          attrs: { type: 'button' },
        },
        [
          createElement('span', {
            className: 'catalog-card-icon',
            textContent: item.icon,
            attrs: { 'aria-hidden': 'true' },
          }),
          createElement('span', {
            className: 'catalog-card-name',
            textContent: item.name,
          }),
          createElement('span', {
            className: 'catalog-card-dims',
            textContent: `${item.w}" × ${item.d}"`,
          }),
        ]
      );

      const onClick = () => {
        const cfg = this.store.getRoomConfig();
        this.store.addFurniture(item, { x: cfg.width / 2, z: cfg.length / 2, angle: 0 });
        this.onItemAdded?.();
      };
      button.addEventListener('click', onClick);
      this.cleanups.push(() => button.removeEventListener('click', onClick));
      grid.appendChild(button);
    }
  }

  /**
   * @private
   */
  mountPlacedItems() {
    const heading = mustGetElement('placed-items-heading');
    const list = mustGetElement('placed-items-list');

    const handleClick = (/** @type {MouseEvent} */ event) => {
      const target = event.target instanceof Element ? event.target.closest('button') : null;
      if (!target || !list.contains(target)) {
        return;
      }
      const itemId = target.getAttribute('data-item-id');
      const action = target.getAttribute('data-action');
      if (!itemId || !action) {
        return;
      }
      this.dispatchPlacedItemAction(action, itemId);
    };

    const render = () => this.renderPlacedItems(heading, list);

    list.addEventListener('click', handleClick);
    this.cleanups.push(
      () => list.removeEventListener('click', handleClick),
      this.store.subscribe(StoreEvent.FURNITURE_CHANGED, render),
      this.store.subscribe(StoreEvent.SELECTION_CHANGED, render),
      this.store.subscribe(StoreEvent.SNAP_CHANGED, render)
    );

    render();
  }

  /**
   * @private
   * @param {string} action
   * @param {string} itemId
   */
  dispatchPlacedItemAction(action, itemId) {
    switch (action) {
      case 'select':
        this.store.selectItem(itemId);
        break;
      case 'nudge-left':
        this.store.nudgeFurnitureById(itemId, -1, 0);
        break;
      case 'nudge-up':
        this.store.nudgeFurnitureById(itemId, 0, -1);
        break;
      case 'nudge-down':
        this.store.nudgeFurnitureById(itemId, 0, 1);
        break;
      case 'nudge-right':
        this.store.nudgeFurnitureById(itemId, 1, 0);
        break;
      case 'rotate':
        this.store.rotateFurnitureById(itemId, 90);
        break;
      case 'duplicate':
        this.store.duplicateFurnitureById(itemId);
        break;
      case 'delete':
        this.store.deleteFurnitureById(itemId);
        break;
      default:
        break;
    }
  }

  /**
   * @private
   * @param {HTMLElement} heading
   * @param {HTMLElement} list
   */
  renderPlacedItems(heading, list) {
    const items = this.store.getFurnitureItems();
    const selectedId = this.store.getSelectedItem()?.id ?? null;
    const step = this.store.getNudgeStepInches();
    const stepUnit = step === 1 ? '1 inch' : `${step} inches`;

    const active = document.activeElement;
    const focusState =
      active instanceof HTMLElement && list.contains(active)
        ? {
            itemId: active.getAttribute('data-item-id'),
            action: active.getAttribute('data-action'),
            index: Number(active.getAttribute('data-item-index') ?? -1),
          }
        : null;

    heading.textContent = items.length > 0 ? `Placed Items (${items.length})` : 'Placed Items';
    clearElement(list);

    if (items.length === 0) {
      list.appendChild(
        createElement('p', {
          className: 'helper-copy',
          textContent: 'No furniture placed yet. Add an item above.',
        })
      );
      return;
    }

    items.forEach((item, index) => {
      const isSelected = item.id === selectedId;
      const indexStr = String(index);
      const selectBtn = createElement(
        'button',
        {
          className: 'placed-item-select',
          attrs: {
            type: 'button',
            'aria-pressed': String(isSelected),
            'data-item-id': item.id,
            'data-action': 'select',
            'data-item-index': indexStr,
          },
        },
        [
          createElement('span', { className: 'placed-item-name', textContent: item.name }),
          createElement('span', {
            className: 'placed-item-meta',
            textContent: `${item.w}"×${item.d}" • X ${Number(item.x.toFixed(1))}", Z ${Number(item.z.toFixed(1))}" • ${item.angle}°`,
          }),
        ]
      );

      const actionSpecs = [
        { action: 'nudge-left', symbol: '←', label: `Move ${item.name} left ${stepUnit}` },
        { action: 'nudge-up', symbol: '↑', label: `Move ${item.name} up ${stepUnit}` },
        { action: 'nudge-down', symbol: '↓', label: `Move ${item.name} down ${stepUnit}` },
        { action: 'nudge-right', symbol: '→', label: `Move ${item.name} right ${stepUnit}` },
        { action: 'rotate', symbol: '↻', label: `Rotate ${item.name} 90 degrees` },
        { action: 'duplicate', symbol: '⧉', label: `Duplicate ${item.name}` },
        { action: 'delete', symbol: '✕', label: `Delete ${item.name}`, danger: true },
      ];

      const actionsRow = createElement(
        'div',
        {
          className: 'placed-item-actions',
          attrs: { role: 'group', 'aria-label': `Actions for ${item.name}` },
        },
        actionSpecs.map((spec) =>
          createElement('button', {
            className: spec.danger ? 'btn btn-compact btn-danger' : 'btn btn-compact glass-light',
            textContent: spec.symbol,
            attrs: {
              type: 'button',
              'aria-label': spec.label,
              'data-item-id': item.id,
              'data-action': spec.action,
              'data-item-index': indexStr,
            },
          })
        )
      );

      list.appendChild(
        createElement(
          'div',
          {
            className: isSelected
              ? 'glass-light placed-item-row is-selected'
              : 'glass-light placed-item-row',
            attrs: { role: 'listitem' },
          },
          [selectBtn, actionsRow]
        )
      );
    });

    if (focusState) {
      this.restorePlacedItemFocus(list, focusState, items.length);
    }
  }

  /**
   * @private
   * @param {HTMLElement} list
   * @param {{ itemId: string | null, action: string | null, index: number }} focusState
   * @param {number} itemCount
   */
  restorePlacedItemFocus(list, focusState, itemCount) {
    if (focusState.itemId && focusState.action) {
      const buttons = list.querySelectorAll('button[data-item-id][data-action]');
      for (const btn of buttons) {
        if (
          btn instanceof HTMLElement &&
          btn.getAttribute('data-item-id') === focusState.itemId &&
          btn.getAttribute('data-action') === focusState.action
        ) {
          btn.focus();
          return;
        }
      }
    }
    if (itemCount > 0) {
      const fallbackIndex = Math.min(Math.max(0, focusState.index), itemCount - 1);
      const selectBtns = list.querySelectorAll('button[data-action="select"]');
      const target = selectBtns[fallbackIndex];
      if (target instanceof HTMLElement) {
        target.focus();
      }
    }
  }

  /**
   * @private
   */
  mountSnapControl() {
    const snapSelect = /** @type {HTMLSelectElement} */ (mustGetElement('snap-select'));
    const onChange = () => this.store.setSnapInches(Number(snapSelect.value));
    snapSelect.addEventListener('change', onChange);
    this.cleanups.push(() => snapSelect.removeEventListener('change', onChange));
  }

  /**
   * @private
   */
  mountHelperToggles() {
    for (const binding of HELPER_BINDINGS) {
      const checkbox = /** @type {HTMLInputElement} */ (mustGetElement(binding.id));
      const onChange = () => this.store.setHelperFlag(binding.key, checkbox.checked);
      checkbox.addEventListener('change', onChange);
      this.cleanups.push(() => checkbox.removeEventListener('change', onChange));
    }

    const syncCheckboxes = () => {
      const helpers = this.store.getHelpers();
      for (const binding of HELPER_BINDINGS) {
        const checkbox = /** @type {HTMLInputElement} */ (mustGetElement(binding.id));
        checkbox.checked = helpers[binding.key];
      }
    };
    this.cleanups.push(this.store.subscribe(StoreEvent.HELPERS_CHANGED, syncCheckboxes));
    syncCheckboxes();
  }

  /**
   * @private
   * @param {string} containerId
   * @param {ReadonlyArray<import('../domain/roomConfig.js').SliderSpec>} specs
   */
  mountSliderGroup(containerId, specs) {
    const container = mustGetElement(containerId);
    clearElement(container);
    const cfg = this.store.getRoomConfig();

    for (const spec of specs) {
      const { group, rangeInput, numberInput } = this.createSliderControl(spec, cfg[spec.key]);
      this.sliderControls.set(spec.key, { rangeInput, numberInput, spec });
      container.appendChild(group);
    }
  }

  /**
   * @private
   * @param {import('../domain/roomConfig.js').SliderSpec} spec
   * @param {number} initialValue
   * @returns {{ group: HTMLElement, rangeInput: HTMLInputElement, numberInput: HTMLInputElement }}
   */
  createSliderControl(spec, initialValue) {
    const rangeId = `slider-${spec.key}`;
    const numberId = `slider-input-${spec.key}`;
    const unit = spec.unit !== undefined ? spec.unit : '"';
    const unitLabel = spec.unitLabel ?? 'inches';

    const labelEl = createElement('label', {
      className: 'slider-label',
      textContent: spec.label,
      attrs: { for: rangeId },
    });

    const numberInput = /** @type {HTMLInputElement} */ (
      createElement('input', {
        className: 'slider-number-input',
        attrs: {
          id: numberId,
          type: 'number',
          min: String(spec.min),
          max: String(spec.max),
          step: String(spec.step),
          value: String(initialValue),
          inputmode: 'decimal',
          'aria-label': `${spec.label} (${unitLabel})`,
        },
      })
    );

    const valueChildren = unit
      ? [
          numberInput,
          createElement('span', {
            className: 'slider-unit',
            textContent: unit,
            attrs: { 'aria-hidden': 'true' },
          }),
        ]
      : [numberInput];
    const valueWrap = createElement('span', { className: 'slider-value-edit' }, valueChildren);

    const rangeInput = /** @type {HTMLInputElement} */ (
      createElement('input', {
        className: 'range-input',
        attrs: {
          id: rangeId,
          type: 'range',
          min: String(spec.min),
          max: String(spec.max),
          step: String(spec.step),
          value: String(initialValue),
        },
      })
    );

    const syncFromStore = () => {
      const current = this.store.getRoomConfig()[spec.key];
      rangeInput.value = String(current);
      numberInput.value = String(current);
    };

    const onRangeInput = () => {
      const nextVal = Number(rangeInput.value);
      numberInput.value = String(nextVal);
      this.store.updateRoomConfig(spec.key, nextVal);
    };

    const onNumberInput = () => {
      const trimmed = numberInput.value.trim();
      if (trimmed === '') {
        return;
      }
      const parsed = Number(trimmed);
      if (Number.isFinite(parsed) && parsed >= spec.min && parsed <= spec.max) {
        rangeInput.value = String(parsed);
        this.store.updateRoomConfig(spec.key, parsed);
      }
    };

    const commitNumberInput = () => {
      const trimmed = numberInput.value.trim();
      const parsed = Number(trimmed);
      if (trimmed !== '' && Number.isFinite(parsed)) {
        this.store.updateRoomConfig(spec.key, parsed);
      }
      syncFromStore();
    };

    const onNumberKeyDown = (/** @type {KeyboardEvent} */ event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        commitNumberInput();
      } else if (event.key === 'Escape') {
        syncFromStore();
        numberInput.blur();
      }
    };

    rangeInput.addEventListener('input', onRangeInput);
    numberInput.addEventListener('input', onNumberInput);
    numberInput.addEventListener('change', commitNumberInput);
    numberInput.addEventListener('blur', commitNumberInput);
    numberInput.addEventListener('keydown', onNumberKeyDown);
    this.cleanups.push(
      () => rangeInput.removeEventListener('input', onRangeInput),
      () => numberInput.removeEventListener('input', onNumberInput),
      () => numberInput.removeEventListener('change', commitNumberInput),
      () => numberInput.removeEventListener('blur', commitNumberInput),
      () => numberInput.removeEventListener('keydown', onNumberKeyDown)
    );

    const group = createElement('div', { className: 'slider-group' }, [
      createElement('div', { className: 'slider-header' }, [labelEl, valueWrap]),
      rangeInput,
    ]);
    return { group, rangeInput, numberInput };
  }

  /**
   * @private
   */
  mountDoorControls() {
    for (const binding of DOOR_SELECT_BINDINGS) {
      const select = /** @type {HTMLSelectElement} */ (mustGetElement(binding.id));
      const onChange = () => this.store.updateRoomConfig(binding.key, select.value);
      select.addEventListener('change', onChange);
      this.cleanups.push(() => select.removeEventListener('change', onChange));
    }
  }

  /**
   * @private
   */
  syncDoorControls() {
    const cfg = this.store.getRoomConfig();
    for (const binding of DOOR_SELECT_BINDINGS) {
      const select = /** @type {HTMLSelectElement} */ (mustGetElement(binding.id));
      select.value = cfg[binding.key];
    }
  }

  /**
   * @private
   */
  mountWallColorControls() {
    const container = mustGetElement('wall-color-controls');
    clearElement(container);
    const cfg = this.store.getRoomConfig();

    for (const spec of WALL_COLOR_SPECS) {
      const inputId = `wall-color-${spec.wallId}`;
      const label = createElement('label', {
        className: 'slider-label',
        textContent: spec.label,
        attrs: { for: inputId },
      });
      const input = createElement('input', {
        className: 'wall-color-input',
        attrs: {
          id: inputId,
          type: 'color',
          value: cfg[spec.key] || spec.defaultSwatch,
        },
      });
      const resetBtn = createElement('button', {
        className: 'btn btn-compact glass-light',
        textContent: 'Reset',
        attrs: {
          type: 'button',
          'aria-label': `Reset ${spec.label} finish`,
        },
      });

      const onInput = () => this.store.setWallColor(spec.wallId, input.value);
      const onReset = () => this.store.resetWallColor(spec.wallId);
      input.addEventListener('input', onInput);
      resetBtn.addEventListener('click', onReset);
      this.cleanups.push(
        () => input.removeEventListener('input', onInput),
        () => resetBtn.removeEventListener('click', onReset)
      );

      this.wallColorControls.set(spec.key, { input, resetBtn });

      container.appendChild(
        createElement('div', { className: 'wall-color-row' }, [
          label,
          createElement('div', { className: 'wall-color-actions' }, [input, resetBtn]),
        ])
      );
    }
  }

  /**
   * @private
   */
  syncWallColorControls() {
    const cfg = this.store.getRoomConfig();
    for (const spec of WALL_COLOR_SPECS) {
      const control = this.wallColorControls.get(spec.key);
      if (!control) {
        continue;
      }
      control.input.value = cfg[spec.key] || spec.defaultSwatch;
      control.resetBtn.disabled = cfg[spec.key] === DEFAULT_ROOM_CONFIG[spec.key];
    }
  }

  /**
   * @private
   */
  syncSliderValues() {
    const cfg = this.store.getRoomConfig();
    for (const [key, { rangeInput, numberInput }] of this.sliderControls.entries()) {
      const value = cfg[/** @type {import('../domain/roomConfig.js').RoomConfigKey} */ (key)];
      rangeInput.value = String(value);
      if (document.activeElement !== numberInput) {
        numberInput.value = String(value);
      }
    }
  }

  destroy() {
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups = [];
    this.sliderControls.clear();
    this.wallColorControls.clear();
  }
}
