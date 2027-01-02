import { DEFAULT_FLOOR_FINISH_EXTRAS } from '../domain/architecturalCatalog.js';
import {
  DoorId,
  FlooringKind,
  MaterialCategory,
  SidebarTab,
  StatusTone,
  StoreEvent,
  WallId,
} from '../domain/enums.js';
import { FURNITURE_CATALOG } from '../domain/furnitureCatalog.js';
import { FurnitureCategory } from '../domain/parametricFurniture.js';
import {
  DEFAULT_ROOM_CONFIG,
  FEATURE_SLIDER_SPECS,
  ROOM_SLIDER_SPECS,
} from '../domain/roomConfig.js';
import { renderMaterialPreviewToCanvas } from '../scene/materialProvider.js';
import { renderColorPresets } from './colorPresetsControl.js';
import { clearElement, createElement, mustGetElement } from './domUtils.js';
import { createInlineSliderControl } from './sliderControl.js';

/** @type {Readonly<Record<string, string>>} */
const MATERIAL_CATEGORY_LABELS = Object.freeze({
  [MaterialCategory.WALL_PAINT]: 'Wall Paint',
  [MaterialCategory.WOOD]: 'Wood',
  [MaterialCategory.CARPET]: 'Carpet',
  [MaterialCategory.TILE]: 'Tile',
  [MaterialCategory.UPHOLSTERY]: 'Upholstery',
  [MaterialCategory.TRIM]: 'Trim',
});

/** @type {Readonly<Record<string, string>>} */
const WALL_TARGET_LABELS = Object.freeze({
  all: 'All Walls',
  [WallId.WEST]: 'West Wall',
  [WallId.EAST]: 'East Wall',
  [WallId.NORTH]: 'North Wall',
  [WallId.SOUTH]: 'South Knee Wall',
});

/**
 * Formats a wall segment identifier for UI display.
 * @param {string} wallId
 * @returns {string}
 */
function formatWallTargetLabel(wallId) {
  if (WALL_TARGET_LABELS[wallId]) {
    return WALL_TARGET_LABELS[wallId];
  }
  const match = /^wall-(\d+)$/.exec(wallId);
  return match ? `Wall ${Number.parseInt(match[1], 10) + 1}` : wallId;
}

const CATALOG_CATEGORY_FILTERS = Object.freeze([
  'All',
  FurnitureCategory.BEDS,
  FurnitureCategory.SEATING,
  FurnitureCategory.STORAGE,
  FurnitureCategory.TABLES_DESKS,
  FurnitureCategory.RUGS_LIGHTING,
]);

/**
 * Declarative bindings for the Features tab Architectural Customization controls.
 * @type {ReadonlyArray<{
 *   id: string,
 *   section: 'doors' | 'windows' | 'bookcase' | 'trim',
 *   key: string,
 *   kind: 'select' | 'number' | 'checkbox',
 * }>}
 */
const ARCH_CONTROL_BINDINGS = Object.freeze([
  { id: 'arch-entry-door-style', section: 'doors', key: 'entryDoorStyle', kind: 'select' },
  { id: 'arch-entry-panel-style', section: 'doors', key: 'entryPanelStyle', kind: 'select' },
  { id: 'arch-closet-door-style', section: 'doors', key: 'closetDoorStyle', kind: 'select' },
  { id: 'arch-closet-panel-style', section: 'doors', key: 'closetPanelStyle', kind: 'select' },
  { id: 'arch-door-casing', section: 'doors', key: 'casingProfile', kind: 'select' },
  {
    id: 'arch-closet-easter-egg',
    section: 'doors',
    key: 'closetEasterEggEnabled',
    kind: 'checkbox',
  },
  { id: 'arch-win-treatment', section: 'windows', key: 'treatment', kind: 'select' },
  { id: 'arch-win-muntin-cols', section: 'windows', key: 'muntinCols', kind: 'number' },
  { id: 'arch-win-muntin-rows', section: 'windows', key: 'muntinRows', kind: 'number' },
  { id: 'arch-bc-shelves', section: 'bookcase', key: 'shelfCount', kind: 'number' },
  { id: 'arch-bc-bays', section: 'bookcase', key: 'bayCols', kind: 'number' },
  { id: 'arch-bc-valance', section: 'bookcase', key: 'valanceStyle', kind: 'select' },
  { id: 'arch-bc-doors', section: 'bookcase', key: 'baseCabinetDoors', kind: 'checkbox' },
  { id: 'arch-trim-baseboard-h', section: 'trim', key: 'baseboardHeightIn', kind: 'number' },
  { id: 'arch-trim-crown', section: 'trim', key: 'crownMoldingEnabled', kind: 'checkbox' },
  { id: 'arch-trim-wainscoting', section: 'trim', key: 'wainscotingEnabled', kind: 'checkbox' },
]);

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
   * @param {import('../state/houseStore.js').HouseStore | null} [options.houseStore]
   * @param {() => void} [options.onItemAdded]
   */
  constructor({ store, houseStore = null, onItemAdded }) {
    this.store = store;
    this.houseStore = houseStore;
    this.onItemAdded = onItemAdded ?? null;
    /** @type {Array<() => void>} */
    this.cleanups = [];
    /** @type {Array<() => void>} */
    this.sliderSyncs = [];
    /** @type {Array<(disabled: boolean) => void>} */
    this.readOnlySetters = [];
    /** @type {HTMLButtonElement[]} */
    this.catalogButtons = [];
    /** @type {HTMLButtonElement[]} */
    this.categoryPillButtons = [];
    /** @type {string} */
    this.activeCatalogCategory = 'All';
    /** @type {Map<string, { input: HTMLInputElement, resetBtn: HTMLButtonElement }>} */
    this.wallColorControls = new Map();
    /** @type {HTMLElement | null} */
    this.roomColorPresetsEl = null;
    /** @type {HTMLSelectElement | null} */
    this.flooringKindSelectEl = null;
    /** @type {HTMLSelectElement | null} */
    this.wallTargetSelectEl = null;
    /** @type {HTMLSelectElement | null} */
    this.floorLayAngleSelectEl = null;
    /** @type {HTMLInputElement | null} */
    this.floorUnitWidthInputEl = null;
    /** @type {HTMLElement | null} */
    this.floorUnitLabelEl = null;
    /** @type {HTMLInputElement | null} */
    this.floorGroutColorInputEl = null;
    /** @type {HTMLElement | null} */
    this.materialLibraryEl = null;
    /** @type {Array<HTMLInputElement | HTMLSelectElement>} */
    this.archControlEls = [];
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
    this.mountArchitecturalControls();
    this.mountWallColorControls();
    this.mountMaterialControls();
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
    const pillsEl = document.getElementById('catalog-category-pills');
    const grid = mustGetElement('catalog-grid');
    clearElement(grid);
    this.catalogButtons = [];
    this.categoryPillButtons = [];
    this.activeCatalogCategory = 'All';

    const applyCategoryFilter = (/** @type {string} */ category) => {
      this.activeCatalogCategory = category;
      for (const pill of this.categoryPillButtons) {
        const isMatch = pill.getAttribute('data-category-filter') === category;
        pill.setAttribute('aria-pressed', String(isMatch));
      }
      for (const card of this.catalogButtons) {
        const itemCategory = card.getAttribute('data-category');
        card.hidden = category !== 'All' && itemCategory !== category;
      }
    };

    if (pillsEl) {
      clearElement(pillsEl);
      for (const category of CATALOG_CATEGORY_FILTERS) {
        const pill = createElement('button', {
          className: 'btn btn-compact glass-light catalog-category-pill',
          textContent: category,
          attrs: {
            type: 'button',
            'aria-pressed': String(category === 'All'),
            'data-category-filter': category,
          },
        });
        const onPillClick = () => applyCategoryFilter(category);
        pill.addEventListener('click', onPillClick);
        this.cleanups.push(() => pill.removeEventListener('click', onPillClick));
        this.categoryPillButtons.push(pill);
        pillsEl.appendChild(pill);
      }
    }

    for (const item of FURNITURE_CATALOG) {
      const button = createElement(
        'button',
        {
          className: 'glass-light catalog-card',
          attrs: {
            type: 'button',
            'data-furniture-type': item.type,
            'data-category': item.category,
          },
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
    this.syncMaterialControls();
    this.syncArchitecturalControls();
  }

  /**
   * Mounts Features tab Architectural Customization controls (Doors, Windows, Bookcase, Trim).
   * Gracefully skips when `houseStore` or optional DOM hooks are omitted in minimal unit stubs.
   * @private
   */
  mountArchitecturalControls() {
    if (!this.houseStore) {
      return;
    }
    const houseStore = this.houseStore;
    this.archControlEls = [];

    for (const binding of ARCH_CONTROL_BINDINGS) {
      const el = /** @type {HTMLInputElement | HTMLSelectElement | null} */ (
        document.getElementById(binding.id)
      );
      if (!el) {
        continue;
      }
      this.archControlEls.push(el);
      const onChange = () => {
        if (this.store.isReadOnly()) {
          return;
        }
        let nextVal;
        if (binding.kind === 'checkbox' && el instanceof HTMLInputElement) {
          nextVal = el.checked;
        } else if (binding.kind === 'number') {
          const parsed = Number(el.value);
          if (!Number.isFinite(parsed)) {
            return;
          }
          nextVal = parsed;
        } else {
          nextVal = el.value;
        }
        houseStore.updateActiveRoomArchitecturalConfig({
          [binding.section]: { [binding.key]: nextVal },
        });
      };
      el.addEventListener('change', onChange);
      this.cleanups.push(() => el.removeEventListener('change', onChange));
    }

    if (this.archControlEls.length > 0) {
      const syncArch = () => this.syncArchitecturalControls();
      this.cleanups.push(houseStore.subscribe(StoreEvent.HOUSE_CHANGED, syncArch));
      syncArch();
    }
  }

  /**
   * @private
   */
  syncArchitecturalControls() {
    if (!this.houseStore || this.archControlEls.length === 0) {
      return;
    }
    const arch = this.houseStore.getActiveRoomArchitecturalConfig();
    const readOnly = this.store.isReadOnly();
    const sections = /** @type {Record<string, Record<string, unknown>>} */ (
      /** @type {unknown} */ (arch)
    );

    for (const binding of ARCH_CONTROL_BINDINGS) {
      const el = /** @type {HTMLInputElement | HTMLSelectElement | null} */ (
        document.getElementById(binding.id)
      );
      if (!el) {
        continue;
      }
      el.disabled = readOnly;
      const val = sections[binding.section]?.[binding.key];
      if (binding.kind === 'checkbox' && el instanceof HTMLInputElement) {
        el.checked = Boolean(val);
      } else if (val !== undefined && document.activeElement !== el) {
        el.value = String(val);
      }
    }
  }

  /**
   * Mounts the Room tab Flooring Style selector, Wall Target selector, and Material Swatch library.
   * Gracefully no-ops when `houseStore` or optional DOM containers are omitted in minimal unit stubs.
   * @private
   */
  mountMaterialControls() {
    const flooringSelect = /** @type {HTMLSelectElement | null} */ (
      document.getElementById('room-flooring-kind')
    );
    const wallTargetSelect = /** @type {HTMLSelectElement | null} */ (
      document.getElementById('room-material-wall-target')
    );
    const libraryEl = document.getElementById('room-material-library');
    if (!this.houseStore || !flooringSelect || !wallTargetSelect || !libraryEl) {
      return;
    }

    this.flooringKindSelectEl = flooringSelect;
    this.wallTargetSelectEl = wallTargetSelect;
    this.materialLibraryEl = libraryEl;
    this.floorLayAngleSelectEl = /** @type {HTMLSelectElement | null} */ (
      document.getElementById('room-floor-lay-angle')
    );
    this.floorUnitWidthInputEl = /** @type {HTMLInputElement | null} */ (
      document.getElementById('room-floor-unit-width')
    );
    this.floorUnitLabelEl = document.getElementById('room-floor-unit-label');
    this.floorGroutColorInputEl = /** @type {HTMLInputElement | null} */ (
      document.getElementById('room-floor-grout-color')
    );

    const houseStore = this.houseStore;
    const onFloorExtrasChange = () => {
      if (this.store.isReadOnly()) {
        return;
      }
      const curFinish = houseStore.getActiveRoom().floorFinish;
      const curKind = curFinish?.flooringKind ?? FlooringKind.HARDWOOD_PLANK;
      /** @type {Record<string, unknown>} */
      const patch = { flooringKind: curKind };
      if (this.floorLayAngleSelectEl) {
        const angle = Number(this.floorLayAngleSelectEl.value);
        patch.layAngleDeg = angle === 45 || angle === 90 ? angle : 0;
      }
      if (this.floorUnitWidthInputEl) {
        const unitW = Number(this.floorUnitWidthInputEl.value);
        if (Number.isFinite(unitW) && unitW > 0) {
          if (curKind === FlooringKind.TILE) {
            patch.tileWidthIn = unitW;
            patch.tileLengthIn = Math.min(48, Math.max(4, unitW * 2));
          } else {
            patch.plankWidthIn = unitW;
          }
        }
      }
      if (this.floorGroutColorInputEl) {
        patch.groutColorHex = this.floorGroutColorInputEl.value;
      }
      houseStore.updateActiveRoomFloorFinish(patch);
    };
    const onFlooringChange = () => {
      if (this.store.isReadOnly()) {
        return;
      }
      const nextKind = /** @type {import('../domain/enums.js').FlooringKindValue} */ (
        flooringSelect.value
      );
      if (houseStore.setActiveRoomFlooringKind(nextKind)) {
        const label = flooringSelect.options[flooringSelect.selectedIndex]?.textContent ?? nextKind;
        this.store.setStatusMessage(`Flooring style set to ${label}.`, StatusTone.INFO);
      }
    };

    const onLibraryClick = (/** @type {MouseEvent} */ event) => {
      if (this.store.isReadOnly()) {
        return;
      }
      const btn = event.target instanceof Element ? event.target.closest('button') : null;
      if (!btn || !libraryEl.contains(btn)) {
        return;
      }
      const action = btn.getAttribute('data-material-action');
      const matId = btn.getAttribute('data-material-id');
      if (!action || !matId) {
        return;
      }
      const mat = houseStore.getMaterialById(matId);
      if (!mat) {
        return;
      }
      if (action === 'apply-floor') {
        if (houseStore.applyMaterialToActiveRoomFloor(matId)) {
          this.store.setStatusMessage(`Applied ${mat.name} to room floor.`, StatusTone.INFO);
        }
      } else if (action === 'apply-wall') {
        const targetWall = wallTargetSelect.value || 'all';
        if (houseStore.applyMaterialToActiveRoomWall(matId, targetWall)) {
          this.store.setStatusMessage(
            `Applied ${mat.name} to ${formatWallTargetLabel(targetWall)}.`,
            StatusTone.INFO
          );
        }
      }
    };

    const syncMaterials = () => this.syncMaterialControls();

    flooringSelect.addEventListener('change', onFlooringChange);
    libraryEl.addEventListener('click', onLibraryClick);
    this.floorLayAngleSelectEl?.addEventListener('change', onFloorExtrasChange);
    this.floorUnitWidthInputEl?.addEventListener('change', onFloorExtrasChange);
    this.floorGroutColorInputEl?.addEventListener('input', onFloorExtrasChange);
    this.cleanups.push(
      () => flooringSelect.removeEventListener('change', onFlooringChange),
      () => libraryEl.removeEventListener('click', onLibraryClick),
      () => this.floorLayAngleSelectEl?.removeEventListener('change', onFloorExtrasChange),
      () => this.floorUnitWidthInputEl?.removeEventListener('change', onFloorExtrasChange),
      () => this.floorGroutColorInputEl?.removeEventListener('input', onFloorExtrasChange),
      houseStore.subscribe(StoreEvent.HOUSE_CHANGED, syncMaterials),
      houseStore.subscribe(StoreEvent.MATERIALS_CHANGED, syncMaterials)
    );
    syncMaterials();
  }

  /**
   * @private
   */
  syncMaterialControls() {
    if (
      !this.houseStore ||
      !this.flooringKindSelectEl ||
      !this.wallTargetSelectEl ||
      !this.materialLibraryEl
    ) {
      return;
    }
    const readOnly = this.store.isReadOnly();
    const activeRoom = this.houseStore.getActiveRoom();
    const floorFinish = activeRoom.floorFinish;
    const activeFloorKind = floorFinish?.flooringKind ?? FlooringKind.CARPET;
    const activeFloorMatId = floorFinish?.materialId ?? floorFinish?.materialRef ?? null;

    this.flooringKindSelectEl.value = activeFloorKind;
    this.flooringKindSelectEl.disabled = readOnly;
    this.wallTargetSelectEl.disabled = readOnly;

    this.syncExtendedFloorInputs(floorFinish, activeFloorKind, readOnly);
    this.syncWallTargetSelectOptions(activeRoom.wallSegments);

    clearElement(this.materialLibraryEl);
    for (const mat of this.houseStore.getMaterials()) {
      this.materialLibraryEl.appendChild(
        this.buildMaterialSwatchCard(mat, activeFloorMatId, activeFloorKind, readOnly)
      );
    }
  }

  /**
   * @private
   * @param {import('../domain/houseModel.js').FloorFinishModel | null | undefined} floorFinish
   * @param {import('../domain/enums.js').FlooringKindValue} activeFloorKind
   * @param {boolean} readOnly
   */
  syncExtendedFloorInputs(floorFinish, activeFloorKind, readOnly) {
    const ext = /** @type {Record<string, unknown> | null | undefined} */ (
      /** @type {unknown} */ (floorFinish)
    );
    if (this.floorLayAngleSelectEl) {
      this.floorLayAngleSelectEl.disabled = readOnly;
      this.floorLayAngleSelectEl.value = String(
        ext?.layAngleDeg ?? DEFAULT_FLOOR_FINISH_EXTRAS.layAngleDeg
      );
    }
    this.syncFloorUnitWidthInput(ext, activeFloorKind === FlooringKind.TILE, readOnly);
    if (this.floorGroutColorInputEl) {
      this.floorGroutColorInputEl.disabled = readOnly;
      this.floorGroutColorInputEl.value =
        typeof ext?.groutColorHex === 'string'
          ? ext.groutColorHex
          : DEFAULT_FLOOR_FINISH_EXTRAS.groutColorHex;
    }
  }

  /**
   * @private
   * @param {Record<string, unknown> | null | undefined} ext
   * @param {boolean} isTile
   * @param {boolean} readOnly
   */
  syncFloorUnitWidthInput(ext, isTile, readOnly) {
    const input = this.floorUnitWidthInputEl;
    if (!input) {
      return;
    }
    input.disabled = readOnly;
    input.min = isTile ? '4' : '2.25';
    input.max = isTile ? '36' : '9';
    if (this.floorUnitLabelEl) {
      this.floorUnitLabelEl.textContent = isTile ? 'Tile Width (in)' : 'Plank Width (in)';
    }
    if (document.activeElement === input) {
      return;
    }
    const val = isTile
      ? (ext?.tileWidthIn ?? DEFAULT_FLOOR_FINISH_EXTRAS.tileWidthIn)
      : (ext?.plankWidthIn ?? DEFAULT_FLOOR_FINISH_EXTRAS.plankWidthIn);
    input.value = String(val);
  }

  /**
   * @private
   * @param {ReadonlyArray<import('../domain/houseModel.js').WallSegmentModel>} wallSegments
   */
  syncWallTargetSelectOptions(wallSegments) {
    if (!this.wallTargetSelectEl) {
      return;
    }
    const previousTarget = this.wallTargetSelectEl.value || 'all';
    clearElement(this.wallTargetSelectEl);
    this.wallTargetSelectEl.appendChild(
      createElement('option', { textContent: 'All Walls', attrs: { value: 'all' } })
    );
    for (const seg of wallSegments) {
      this.wallTargetSelectEl.appendChild(
        createElement('option', {
          textContent: formatWallTargetLabel(seg.wallId),
          attrs: { value: seg.wallId },
        })
      );
    }
    const hasPrevOption = Array.from(this.wallTargetSelectEl.options).some(
      (opt) => opt.value === previousTarget
    );
    this.wallTargetSelectEl.value = hasPrevOption ? previousTarget : 'all';
  }

  /**
   * @private
   * @param {import('../domain/materialModel.js').MaterialSpec} mat
   * @param {string | null} activeFloorMatId
   * @param {import('../domain/enums.js').FlooringKindValue} activeFloorKind
   * @param {boolean} readOnly
   * @returns {HTMLElement}
   */
  buildMaterialSwatchCard(mat, activeFloorMatId, activeFloorKind, readOnly) {
    const isActiveFloor = mat.id === activeFloorMatId;
    const categoryLabel = MATERIAL_CATEGORY_LABELS[mat.category] ?? mat.category;
    const isScanned = Boolean(mat.provenance?.source && mat.provenance.source !== 'builtin');

    const canvas = /** @type {HTMLCanvasElement} */ (
      createElement('canvas', {
        className: 'material-swatch-canvas',
        attrs: { width: '44', height: '44', 'aria-hidden': 'true' },
      })
    );
    const localBytes =
      this.houseStore?.getLocalSwatchBytes(mat.id) ??
      (mat.swatchStoragePath ? this.houseStore?.getLocalSwatchBytes(mat.swatchStoragePath) : null);
    renderMaterialPreviewToCanvas(canvas, mat, {
      webpBytes: localBytes ?? null,
      flooringKind: isActiveFloor ? activeFloorKind : (mat.flooringKind ?? null),
    });

    /** @type {Node[]} */
    const headerChildren = [
      createElement('span', { className: 'material-card-name', textContent: mat.name }),
      createElement('span', { className: 'share-role-pill', textContent: categoryLabel }),
    ];
    if (isScanned) {
      headerChildren.push(
        createElement('span', {
          className: 'scan-confidence-badge scan-confidence-high',
          textContent: 'Scanned',
        })
      );
    }
    if (isActiveFloor) {
      headerChildren.push(
        createElement('span', {
          className: 'share-role-pill',
          textContent: 'Active Floor',
          attrs: { 'data-role': 'owner' },
        })
      );
    }

    const applyFloorBtn = /** @type {HTMLButtonElement} */ (
      createElement(
        'button',
        {
          className: 'btn btn-compact glass-light',
          attrs: {
            type: 'button',
            'data-material-action': 'apply-floor',
            'data-material-id': mat.id,
          },
        },
        [
          createElement('span', { textContent: 'Apply to Floor' }),
          createElement('span', {
            className: 'visually-hidden',
            textContent: ` (${mat.name})`,
          }),
        ]
      )
    );
    applyFloorBtn.disabled = readOnly;

    const applyWallBtn = /** @type {HTMLButtonElement} */ (
      createElement(
        'button',
        {
          className: 'btn btn-compact glass-light',
          attrs: {
            type: 'button',
            'data-material-action': 'apply-wall',
            'data-material-id': mat.id,
          },
        },
        [
          createElement('span', { textContent: 'Apply to Wall' }),
          createElement('span', {
            className: 'visually-hidden',
            textContent: ` (${mat.name})`,
          }),
        ]
      )
    );
    applyWallBtn.disabled = readOnly;

    return createElement(
      'div',
      {
        className: isActiveFloor
          ? 'glass-light material-swatch-card is-active-floor'
          : 'glass-light material-swatch-card',
        attrs: {
          role: 'listitem',
          'data-material-id': mat.id,
        },
      },
      [
        createElement('div', { className: 'material-swatch-top' }, [
          canvas,
          createElement('div', { className: 'material-card-info' }, [
            createElement('div', { className: 'material-card-header' }, headerChildren),
            createElement('span', {
              className: 'material-card-specs',
              textContent: `${mat.baseColorHex} · Roughness ${mat.roughness} · Repeat ${mat.repeatWidthIn}" × ${mat.repeatHeightIn}"`,
            }),
          ]),
        ]),
        createElement(
          'div',
          {
            className: 'material-card-actions',
            attrs: { role: 'group', 'aria-label': `Apply ${mat.name}` },
          },
          [applyFloorBtn, applyWallBtn]
        ),
      ]
    );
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
    this.categoryPillButtons = [];
    this.archControlEls = [];
    this.wallColorControls.clear();
    this.roomColorPresetsEl = null;
    this.flooringKindSelectEl = null;
    this.wallTargetSelectEl = null;
    this.floorLayAngleSelectEl = null;
    this.floorUnitWidthInputEl = null;
    this.floorUnitLabelEl = null;
    this.floorGroutColorInputEl = null;
    this.materialLibraryEl = null;
    this.activateTabFn = null;
  }
}
