import { SidebarTab, StoreEvent } from '../domain/enums.js';
import { FURNITURE_CATALOG } from '../domain/furnitureCatalog.js';
import { FEATURE_SLIDER_SPECS, ROOM_SLIDER_SPECS } from '../domain/roomConfig.js';
import { clearElement, createElement, mustGetElement } from './domUtils.js';

const TAB_ORDER = Object.freeze([SidebarTab.FURNITURE, SidebarTab.ROOM, SidebarTab.FEATURES]);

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
   */
  constructor({ store }) {
    this.store = store;
    /** @type {Array<() => void>} */
    this.cleanups = [];
    /** @type {Map<string, { input: HTMLInputElement, valueEl: HTMLSpanElement }>} */
    this.sliderControls = new Map();
  }

  mount() {
    this.mountTabs();
    this.mountCatalog();
    this.mountSnapControl();
    this.mountHelperToggles();
    this.mountSliderGroup('room-sliders', ROOM_SLIDER_SPECS);
    this.mountSliderGroup('feature-sliders', FEATURE_SLIDER_SPECS);

    const syncSliders = () => this.syncSliderValues();
    this.cleanups.push(this.store.subscribe(StoreEvent.ROOM_CHANGED, syncSliders));
    syncSliders();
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
      };
      button.addEventListener('click', onClick);
      this.cleanups.push(() => button.removeEventListener('click', onClick));
      grid.appendChild(button);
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
      const inputId = `slider-${spec.key}`;
      const valueEl = createElement('span', {
        className: 'slider-value',
        textContent: `${cfg[spec.key]}"`,
      });
      const labelEl = createElement('label', {
        className: 'slider-label',
        textContent: spec.label,
        attrs: { for: inputId },
      });
      const input = createElement('input', {
        className: 'range-input',
        attrs: {
          id: inputId,
          type: 'range',
          min: String(spec.min),
          max: String(spec.max),
          step: String(spec.step),
          value: String(cfg[spec.key]),
        },
      });

      const onInput = () => {
        const nextVal = Number(input.value);
        valueEl.textContent = `${nextVal}"`;
        this.store.updateRoomConfig(spec.key, nextVal);
      };
      input.addEventListener('input', onInput);
      this.cleanups.push(() => input.removeEventListener('input', onInput));

      this.sliderControls.set(spec.key, { input, valueEl });

      const group = createElement('div', { className: 'slider-group' }, [
        createElement('div', { className: 'slider-header' }, [labelEl, valueEl]),
        input,
      ]);
      container.appendChild(group);
    }
  }

  /**
   * @private
   */
  syncSliderValues() {
    const cfg = this.store.getRoomConfig();
    for (const [key, { input, valueEl }] of this.sliderControls.entries()) {
      const value = cfg[/** @type {import('../domain/roomConfig.js').RoomConfigKey} */ (key)];
      input.value = String(value);
      valueEl.textContent = `${value}"`;
    }
  }

  destroy() {
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups = [];
    this.sliderControls.clear();
  }
}
