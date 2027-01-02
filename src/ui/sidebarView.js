import { DoorId, SidebarTab, StoreEvent, WallId } from '../domain/enums.js';
import { FURNITURE_CATALOG } from '../domain/furnitureCatalog.js';
import {
  DEFAULT_ROOM_CONFIG,
  FEATURE_SLIDER_SPECS,
  ROOM_SLIDER_SPECS,
} from '../domain/roomConfig.js';
import { renderColorPresets } from './colorPresetsControl.js';
import { clearElement, createElement, mustGetElement } from './domUtils.js';
import { createInlineSliderControl } from './sliderControl.js';

const TAB_ORDER = Object.freeze([
  SidebarTab.FURNITURE,
  SidebarTab.ROOM,
  SidebarTab.FEATURES,
  SidebarTab.COMMENTS,
]);

const DOOR_OPEN_BINDINGS = Object.freeze([
  {
    id: 'btn-toggle-entry-open',
    doorId: DoorId.ENTRY,
    key: /** @type {'doorOpen'} */ ('doorOpen'),
    label: 'Entry Door',
  },
  {
    id: 'btn-toggle-closet-open',
    doorId: DoorId.CLOSET,
    key: /** @type {'closetOpen'} */ ('closetOpen'),
    label: 'Closet Door',
  },
]);

/**
 * @type {ReadonlyArray<{ id: string, key: 'doorHinge' | 'doorSwing' | 'closetHinge' | 'closetSwing' | 'gbLayout' }>}
 */
const DOOR_SELECT_BINDINGS = Object.freeze([
  { id: 'cfg-door-hinge', key: 'doorHinge' },
  { id: 'cfg-door-swing', key: 'doorSwing' },
  { id: 'cfg-closet-hinge', key: 'closetHinge' },
  { id: 'cfg-closet-swing', key: 'closetSwing' },
  { id: 'cfg-gb-layout', key: 'gbLayout' },
]);

/**
 * @type {ReadonlyArray<{ wallId: import('../domain/enums.js').WallIdValue, key: 'northWallColor' | 'southWallColor' | 'eastWallColor' | 'westWallColor', label: string, defaultSwatch: string }>}
 */
const WALL_COLOR_SPECS = Object.freeze([
  { wallId: WallId.WEST, key: 'westWallColor', label: 'West Wall', defaultSwatch: '#9c5a2b' },
  { wallId: WallId.EAST, key: 'eastWallColor', label: 'East Wall', defaultSwatch: '#a8d5ee' },
  { wallId: WallId.NORTH, key: 'northWallColor', label: 'North Wall', defaultSwatch: '#9c5a2b' },
  {
    wallId: WallId.SOUTH,
    key: 'southWallColor',
    label: 'South Knee Wall',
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
    /** @type {Array<() => void>} */
    this.sliderSyncs = [];
    /** @type {Array<(disabled: boolean) => void>} */
    this.readOnlySetters = [];
    /** @type {HTMLButtonElement[]} */
    this.catalogButtons = [];
    /** @type {Map<string, { input: HTMLInputElement, resetBtn: HTMLButtonElement }>} */
    this.wallColorControls = new Map();
    /** @type {HTMLElement | null} */
    this.roomColorPresetsEl = null;
    /** @type {((tabId: string, focusTab?: boolean) => void) | null} */
    this.activateTabFn = null;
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
      this.syncRoomColorPresets();
    };
    const syncPresetsOnly = () => this.syncRoomColorPresets();
    const syncReadOnly = () => this.syncReadOnlyControls();
    this.cleanups.push(
      this.store.subscribe(StoreEvent.ROOM_CHANGED, syncRoomControls),
      this.store.subscribe(StoreEvent.FURNITURE_CHANGED, syncPresetsOnly),
      this.store.subscribe(StoreEvent.SELECTION_CHANGED, syncPresetsOnly),
      this.store.subscribe(StoreEvent.READ_ONLY_CHANGED, syncReadOnly)
    );
    syncRoomControls();
    syncReadOnly();
  }

  /**
   * Programmatically activates one of the sidebar ARIA tabs (for example, `SidebarTab.COMMENTS`).
   * @param {import('../domain/enums.js').SidebarTabValue} tabId
   * @param {boolean} [focusTab=false]
   */
  activateTab(tabId, focusTab = false) {
    this.activateTabFn?.(tabId, focusTab);
  }

  /**
   * @private
   */
  mountTabs() {
    /** @type {Map<string, { tab: HTMLButtonElement, panel: HTMLElement }>} */
    const entries = new Map();
    /** @type {string[]} */
    const availableTabs = [];

    for (const tabId of TAB_ORDER) {
      const tab = /** @type {HTMLButtonElement | null} */ (document.getElementById(`tab-${tabId}`));
      const panel = document.getElementById(`panel-${tabId}`);
      if (tab && panel) {
        entries.set(tabId, { tab, panel });
        availableTabs.push(tabId);
      }
    }

    /**
     * @param {string} activeId
     * @param {boolean} [focusTab=false]
     */
    const activateTab = (activeId, focusTab = false) => {
      if (!entries.has(activeId)) {
        return;
      }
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
    this.activateTabFn = activateTab;

    availableTabs.forEach((tabId, index) => {
      const entry = entries.get(tabId);
      if (!entry) {
        return;
      }
      const onClick = () => activateTab(tabId);
      const onKeyDown = (/** @type {KeyboardEvent} */ event) => {
        if (event.key === 'ArrowRight') {
          event.preventDefault();
          activateTab(availableTabs[(index + 1) % availableTabs.length], true);
        } else if (event.key === 'ArrowLeft') {
          event.preventDefault();
          activateTab(
            availableTabs[(index - 1 + availableTabs.length) % availableTabs.length],
            true
          );
        } else if (event.key === 'Home') {
          event.preventDefault();
          activateTab(availableTabs[0], true);
        } else if (event.key === 'End') {
          event.preventDefault();
          activateTab(availableTabs[availableTabs.length - 1], true);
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
        if (this.store.isReadOnly()) {
          return;
        }
        const cfg = this.store.getRoomConfig();
        this.store.addFurniture(item, { x: cfg.width / 2, z: cfg.length / 2, angle: 0 });
        this.onItemAdded?.();
      };
      button.addEventListener('click', onClick);
      this.cleanups.push(() => button.removeEventListener('click', onClick));
      this.catalogButtons.push(button);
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
      this.store.subscribe(StoreEvent.SNAP_CHANGED, render),
      this.store.subscribe(StoreEvent.READ_ONLY_CHANGED, render)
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
        actionSpecs.map((spec) => {
          const btn = createElement('button', {
            className: spec.danger ? 'btn btn-compact btn-danger' : 'btn btn-compact glass-light',
            textContent: spec.symbol,
            attrs: {
              type: 'button',
              'aria-label': spec.label,
              'data-item-id': item.id,
              'data-action': spec.action,
              'data-item-index': indexStr,
            },
          });
          btn.disabled = this.store.isReadOnly();
          return btn;
        })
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
      const control = createInlineSliderControl({
        spec,
        initialValue: cfg[spec.key],
        idPrefix: 'slider',
        onChange: (value) => this.store.updateRoomConfig(spec.key, value),
        getCurrentValue: () => this.store.getRoomConfig()[spec.key],
      });
      this.sliderSyncs.push(() => control.sync());
      this.readOnlySetters.push((disabled) => {
        control.rangeInput.disabled = disabled;
        control.numberInput.disabled = disabled;
      });
      this.cleanups.push(() => control.destroy());
      container.appendChild(control.group);
    }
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
    for (const binding of DOOR_OPEN_BINDINGS) {
      const button = /** @type {HTMLButtonElement} */ (mustGetElement(binding.id));
      const onClick = () => this.store.toggleDoorOpen(binding.doorId);
      button.addEventListener('click', onClick);
      this.cleanups.push(() => button.removeEventListener('click', onClick));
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
    for (const binding of DOOR_OPEN_BINDINGS) {
      const button = /** @type {HTMLButtonElement} */ (mustGetElement(binding.id));
      const isOpen = cfg[binding.key];
      button.setAttribute('aria-pressed', String(isOpen));
      button.textContent = `${binding.label}: ${isOpen ? 'Open' : 'Closed'}`;
    }
  }

  /**
   * @private
   */
  mountWallColorControls() {
    const container = mustGetElement('wall-color-controls');
    this.roomColorPresetsEl = mustGetElement('room-color-presets');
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
    const readOnly = this.store.isReadOnly();
    for (const spec of WALL_COLOR_SPECS) {
      const control = this.wallColorControls.get(spec.key);
      if (!control) {
        continue;
      }
      control.input.value = cfg[spec.key] || spec.defaultSwatch;
      control.input.disabled = readOnly;
      control.resetBtn.disabled = readOnly || cfg[spec.key] === DEFAULT_ROOM_CONFIG[spec.key];
    }
  }

  /**
   * Disables mutating catalog, slider, door, and wall finish controls in `Viewer` Read-Only mode
   * while keeping all 3 tabs and 5 `View Helpers` checkboxes interactive.
   * @private
   */
  syncReadOnlyControls() {
    const readOnly = this.store.isReadOnly();
    for (const btn of this.catalogButtons) {
      btn.disabled = readOnly;
    }
    for (const setDisabled of this.readOnlySetters) {
      setDisabled(readOnly);
    }
    for (const binding of DOOR_SELECT_BINDINGS) {
      const select = /** @type {HTMLSelectElement} */ (mustGetElement(binding.id));
      select.disabled = readOnly;
    }
    for (const binding of DOOR_OPEN_BINDINGS) {
      const button = /** @type {HTMLButtonElement} */ (mustGetElement(binding.id));
      button.disabled = readOnly;
    }
    this.syncWallColorControls();
    this.syncRoomColorPresets();
  }

  /**
   * @private
   */
  syncRoomColorPresets() {
    if (!this.roomColorPresetsEl) {
      return;
    }
    const selected = this.store.getSelectedItem();
    renderColorPresets(
      this.roomColorPresetsEl,
      this.store.getRoomColorPresets(),
      selected?.color ?? '',
      (hex) => {
        if (!this.store.isReadOnly() && this.store.getSelectedItem()) {
          this.store.updateSelectedColor(hex);
        }
      },
      'Room color preset'
    );
    const readOnly = this.store.isReadOnly();
    for (const swatch of this.roomColorPresetsEl.querySelectorAll('button')) {
      if (swatch instanceof HTMLButtonElement) {
        swatch.disabled = readOnly;
      }
    }
  }

  /**
   * @private
   */
  syncSliderValues() {
    for (const sync of this.sliderSyncs) {
      sync();
    }
  }

  destroy() {
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups = [];
    this.sliderSyncs = [];
    this.readOnlySetters = [];
    this.catalogButtons = [];
    this.wallColorControls.clear();
    this.roomColorPresetsEl = null;
    this.activateTabFn = null;
  }
}
