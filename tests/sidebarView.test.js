import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClearanceEvaluator } from '../src/domain/clearanceRules.js';
import { ClosetVisitor, SidebarTab } from '../src/domain/enums.js';
import { FURNITURE_CATALOG } from '../src/domain/furnitureCatalog.js';
import { PlannerStore } from '../src/state/plannerStore.js';
import { SidebarView } from '../src/ui/sidebarView.js';
import { createStubEvent, installStubDom } from './helpers/domStub.js';

/**
 * @param {import('./helpers/domStub.js').StubDocument} doc
 */
function setupSidebarDom(doc) {
  /** @type {Record<string, import('./helpers/domStub.js').StubElement>} */
  const tabs = {};
  /** @type {Record<string, import('./helpers/domStub.js').StubElement>} */
  const panels = {};
  for (const tabId of [SidebarTab.FURNITURE, SidebarTab.ROOM, SidebarTab.FEATURES]) {
    tabs[tabId] = doc.registerElement(`tab-${tabId}`, 'button');
    panels[tabId] = doc.registerElement(`panel-${tabId}`, 'div');
  }
  const catalogGrid = doc.registerElement('catalog-grid', 'div');
  const placedHeading = doc.registerElement('placed-items-heading', 'h2');
  const placedList = doc.registerElement('placed-items-list', 'div');
  const snapSelect = doc.registerElement('snap-select', 'select');
  for (const id of ['opt-grid', 'opt-swings', 'opt-ceiling', 'opt-cutaway', 'opt-labels']) {
    doc.registerElement(id, 'input');
  }
  for (const id of [
    'cfg-door-hinge',
    'cfg-door-swing',
    'cfg-closet-hinge',
    'cfg-closet-swing',
    'cfg-gb-layout',
  ]) {
    doc.registerElement(id, 'select');
  }
  const btnEntryOpen = doc.registerElement('btn-toggle-entry-open', 'button');
  const btnClosetOpen = doc.registerElement('btn-toggle-closet-open', 'button');
  const wallColors = doc.registerElement('wall-color-controls', 'div');
  doc.registerElement('room-color-presets', 'div');
  const roomSliders = doc.registerElement('room-sliders', 'div');
  const featureSliders = doc.registerElement('feature-sliders', 'div');

  return {
    tabs,
    panels,
    catalogGrid,
    placedHeading,
    placedList,
    snapSelect,
    btnEntryOpen,
    btnClosetOpen,
    wallColors,
    roomSliders,
    featureSliders,
  };
}

describe('SidebarView', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('switches ARIA tabs via keyboard, adds catalog items, and renders placed items actions', () => {
    const { doc } = installStubDom(vi);
    const dom = setupSidebarDom(doc);
    const store = new PlannerStore(new ClearanceEvaluator());
    const onItemAdded = vi.fn();
    const view = new SidebarView({ store, onItemAdded });

    view.mount();

    expect(dom.catalogGrid.children).toHaveLength(FURNITURE_CATALOG.length);
    expect(dom.placedHeading.textContent).toBe('Placed Items');

    // Keyboard tab navigation: ArrowRight activates Room tab
    dom.tabs[SidebarTab.FURNITURE].dispatchEvent(createStubEvent('keydown', { key: 'ArrowRight' }));
    expect(dom.tabs[SidebarTab.ROOM].getAttribute('aria-selected')).toBe('true');
    expect(dom.panels[SidebarTab.ROOM].hidden).toBe(false);
    expect(dom.panels[SidebarTab.FURNITURE].hidden).toBe(true);

    // Click first catalog card adds item and updates Placed Items heading
    const firstCard = dom.catalogGrid.children[0];
    if ('click' in firstCard) {
      firstCard.click();
    }
    expect(onItemAdded).toHaveBeenCalledTimes(1);
    expect(store.getFurnitureItems()).toHaveLength(1);
    expect(dom.placedHeading.textContent).toBe('Placed Items (1)');

    // Clicking rotate action button on placed item list delegates to store
    const rotateBtn = dom.placedList.querySelector('button[data-action="rotate"]');
    expect(rotateBtn).not.toBeNull();
    rotateBtn?.click();
    expect(store.getFurnitureItems()[0].angle).toBe(90);

    // Changing snap selector updates store snap increment
    dom.snapSelect.value = '6';
    dom.snapSelect.dispatchEvent(createStubEvent('change'));
    expect(store.getSnapInches()).toBe(6);

    view.destroy();
  });

  it('supports inline editable slider inputs and keeps linked glass block values synced', () => {
    const { doc } = installStubDom(vi);
    const dom = setupSidebarDom(doc);
    const store = new PlannerStore(new ClearanceEvaluator());
    const view = new SidebarView({ store });

    view.mount();

    const widthNumber = /** @type {import('./helpers/domStub.js').StubElement} */ (
      dom.roomSliders.querySelector('input[id="slider-input-width"]')
    );
    const widthRange = /** @type {import('./helpers/domStub.js').StubElement} */ (
      dom.roomSliders.querySelector('input[id="slider-width"]')
    );
    expect(widthNumber).not.toBeNull();
    widthNumber.value = '120';
    widthNumber.dispatchEvent(createStubEvent('input'));
    expect(store.getRoomConfig().width).toBe(120);
    expect(widthRange.value).toBe('120');

    // Out-of-range value clamps on change/blur
    widthNumber.value = '999';
    widthNumber.dispatchEvent(createStubEvent('change'));
    expect(store.getRoomConfig().width).toBe(160);
    expect(widthNumber.value).toBe('160');

    // Empty input reverts to store value on blur
    widthNumber.value = '';
    widthNumber.dispatchEvent(createStubEvent('blur'));
    expect(widthNumber.value).toBe('160');

    // Glass block linked inputs stay synchronized
    const gbColsInput = /** @type {import('./helpers/domStub.js').StubElement} */ (
      dom.featureSliders.querySelector('input[id="slider-input-gbCols"]')
    );
    const gbBlockWidthInput = /** @type {import('./helpers/domStub.js').StubElement} */ (
      dom.featureSliders.querySelector('input[id="slider-input-gbBlockWidth"]')
    );
    const gbBlockHeightInput = /** @type {import('./helpers/domStub.js').StubElement} */ (
      dom.featureSliders.querySelector('input[id="slider-input-gbBlockHeight"]')
    );
    const gbWidthInput = /** @type {import('./helpers/domStub.js').StubElement} */ (
      dom.featureSliders.querySelector('input[id="slider-input-gbWidth"]')
    );
    const gbHeightInput = /** @type {import('./helpers/domStub.js').StubElement} */ (
      dom.featureSliders.querySelector('input[id="slider-input-gbHeight"]')
    );
    gbColsInput.value = '3';
    gbColsInput.dispatchEvent(createStubEvent('input'));
    expect(store.getRoomConfig().gbWidth).toBe(18);
    expect(gbWidthInput.value).toBe('18');

    gbBlockWidthInput.value = '8';
    gbBlockWidthInput.dispatchEvent(createStubEvent('input'));
    expect(store.getRoomConfig().gbWidth).toBe(24);
    expect(gbWidthInput.value).toBe('24');

    gbBlockHeightInput.value = '8';
    gbBlockHeightInput.dispatchEvent(createStubEvent('input'));
    expect(store.getRoomConfig().gbHeight).toBe(32);
    expect(gbHeightInput.value).toBe('32');

    gbWidthInput.value = '32';
    gbWidthInput.dispatchEvent(createStubEvent('input'));
    expect(store.getRoomConfig().gbCols).toBe(4);
    expect(gbColsInput.value).toBe('4');

    // Door open/close buttons stay synced and alternate closet visitor on reopen
    expect(dom.btnEntryOpen.textContent).toBe('Entry Door: Open');
    expect(dom.btnClosetOpen.textContent).toBe('Closet Door: Open');
    dom.btnClosetOpen.click();
    expect(store.getRoomConfig().closetOpen).toBe(false);
    expect(dom.btnClosetOpen.textContent).toBe('Closet Door: Closed');
    expect(dom.btnClosetOpen.getAttribute('aria-pressed')).toBe('false');
    dom.btnClosetOpen.click();
    expect(store.getRoomConfig().closetOpen).toBe(true);
    expect(store.getClosetVisitor()).toBe(ClosetVisitor.MIKE);
    expect(dom.btnClosetOpen.textContent).toBe('Closet Door: Open');

    dom.btnEntryOpen.click();
    expect(store.getRoomConfig().doorOpen).toBe(false);
    expect(dom.btnEntryOpen.textContent).toBe('Entry Door: Closed');

    view.destroy();
  });
});
