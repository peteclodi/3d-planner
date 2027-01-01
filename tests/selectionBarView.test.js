import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClearanceEvaluator } from '../src/domain/clearanceRules.js';
import { DrawerLayoutPreset, DrawerSizeProfile, FurnitureType } from '../src/domain/enums.js';
import { getCatalogItemByType } from '../src/domain/furnitureCatalog.js';
import { PlannerStore } from '../src/state/plannerStore.js';
import { SelectionBarView } from '../src/ui/selectionBarView.js';
import { createStubEvent, installStubDom } from './helpers/domStub.js';

/**
 * @param {import('./helpers/domStub.js').StubDocument} doc
 */
function setupSelectionBarDom(doc) {
  return {
    bar: doc.registerElement('selected-floating', 'section'),
    nameEl: doc.registerElement('sel-name', 'h2'),
    dimsTextEl: doc.registerElement('sel-dims-text', 'p'),
    wInput: doc.registerElement('sel-w', 'input'),
    dInput: doc.registerElement('sel-d', 'input'),
    hInput: doc.registerElement('sel-h', 'input'),
    xInput: doc.registerElement('sel-x', 'input'),
    zInput: doc.registerElement('sel-z', 'input'),
    nudgeStepEl: doc.registerElement('sel-nudge-step', 'span'),
    nudgeLeftBtn: doc.registerElement('btn-nudge-left', 'button'),
    nudgeUpBtn: doc.registerElement('btn-nudge-up', 'button'),
    nudgeDownBtn: doc.registerElement('btn-nudge-down', 'button'),
    nudgeRightBtn: doc.registerElement('btn-nudge-right', 'button'),
    angleInput: doc.registerElement('sel-angle', 'input'),
    angleNumberInput: doc.registerElement('sel-angle-input', 'input'),
    colorInput: doc.registerElement('sel-color', 'input'),
    colorPresetsEl: doc.registerElement('sel-color-presets', 'div'),
    drawerConfigEl: doc.registerElement('sel-drawer-config', 'div'),
    drawerLayoutSelect: doc.registerElement('sel-drawer-layout', 'select'),
    drawerSizeSelect: doc.registerElement('sel-drawer-size', 'select'),
    drawerRowsInput: doc.registerElement('sel-drawer-rows', 'input'),
    drawerColsInput: doc.registerElement('sel-drawer-cols', 'input'),
    rotateBtn: doc.registerElement('btn-rotate-selected', 'button'),
    duplicateBtn: doc.registerElement('btn-duplicate-selected', 'button'),
    deleteBtn: doc.registerElement('btn-delete-selected', 'button'),
  };
}

describe('SelectionBarView', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('syncs selected item properties and supports keyboard-only nudge, position, rotate, and delete', () => {
    const { doc } = installStubDom(vi);
    const dom = setupSelectionBarDom(doc);
    const store = new PlannerStore(new ClearanceEvaluator());
    const view = new SelectionBarView({ store });

    view.mount();
    expect(dom.bar.hidden).toBe(true);

    store.resetToPhotoLayout();
    const first = store.getFurnitureItems()[0];
    store.selectItem(first.id);

    expect(dom.bar.hidden).toBe(false);
    expect(dom.nameEl.textContent).toBe(first.name);

    const startX = first.x;
    dom.nudgeRightBtn.click();
    expect(store.getSelectedItem()?.x).toBe(startX + 1);

    dom.xInput.value = '50';
    dom.zInput.value = '70';
    dom.xInput.dispatchEvent(createStubEvent('change'));
    expect(store.getSelectedItem()?.x).toBe(50);
    expect(store.getSelectedItem()?.z).toBe(70);

    dom.rotateBtn.click();
    expect(store.getSelectedItem()?.angle).toBe(90);

    dom.angleNumberInput.value = '45';
    dom.angleNumberInput.dispatchEvent(createStubEvent('input'));
    expect(store.getSelectedItem()?.angle).toBe(45);
    expect(dom.angleInput.value).toBe('45');

    dom.angleNumberInput.value = '400';
    dom.angleNumberInput.dispatchEvent(createStubEvent('change'));
    expect(store.getSelectedItem()?.angle).toBe(40);
    expect(dom.angleNumberInput.value).toBe('40');

    store.setSnapInches(6);
    expect(dom.nudgeStepEl.textContent).toBe('6"');
    expect(dom.nudgeLeftBtn.getAttribute('aria-label')).toContain('6 inches');

    dom.deleteBtn.click();
    expect(store.getSelectedItem()).toBeNull();
    expect(dom.bar.hidden).toBe(true);

    // Selecting a dresser displays drawer configuration & room color presets
    const dresserDef = getCatalogItemByType(FurnitureType.DRESSER_3);
    if (dresserDef) {
      store.addFurniture(dresserDef, { x: 54, z: 84 });
      expect(dom.drawerConfigEl.hidden).toBe(false);
      expect(dom.drawerColsInput.disabled).toBe(true);
      dom.drawerLayoutSelect.value = DrawerLayoutPreset.MIXED_GRID;
      dom.drawerSizeSelect.value = DrawerSizeProfile.GRADUATED;
      dom.drawerRowsInput.value = '4';
      dom.drawerColsInput.value = '3';
      dom.drawerLayoutSelect.dispatchEvent(createStubEvent('change'));
      expect(store.getSelectedItem()?.drawerConfig).toEqual({
        layout: DrawerLayoutPreset.MIXED_GRID,
        sizeProfile: DrawerSizeProfile.GRADUATED,
        rows: 4,
        cols: 3,
      });
      expect(dom.colorPresetsEl.children.length).toBeGreaterThan(0);
    }

    view.destroy();
  });

  it('defaults to compact mode on <= 640px mobile, separates Deselect from Delete, and tracks visualViewport keyboard offset', () => {
    const { doc, visualViewport } = installStubDom(vi, {
      innerWidth: 412,
      innerHeight: 915,
      matchMediaMatches: true,
      mobileMediaMatches: true,
    });
    const dom = setupSelectionBarDom(doc);
    const deselectBtn = doc.registerElement('btn-deselect-item', 'button');
    const toggleDetailsBtn = doc.registerElement('btn-toggle-selection-details', 'button');
    const detailsBodyEl = doc.registerElement('selection-details-body', 'div');

    const store = new PlannerStore(new ClearanceEvaluator());
    const view = new SelectionBarView({ store });
    view.mount();

    store.resetToPhotoLayout();
    const initialCount = store.getFurnitureItems().length;
    const first = store.getFurnitureItems()[0];
    store.selectItem(first.id);

    // Compact by default on mobile
    expect(dom.bar.hidden).toBe(false);
    expect(dom.bar.classList.contains('is-compact')).toBe(true);
    expect(detailsBodyEl.hidden).toBe(true);
    expect(toggleDetailsBtn.getAttribute('aria-expanded')).toBe('false');
    expect(toggleDetailsBtn.textContent).toBe('Details ▾');

    // Tap Details ▾ -> expands details body
    toggleDetailsBtn.click();
    expect(detailsBodyEl.hidden).toBe(false);
    expect(toggleDetailsBtn.getAttribute('aria-expanded')).toBe('true');
    expect(toggleDetailsBtn.textContent).toBe('Compact ▴');

    // Virtual keyboard opening shifts bar upward via --vv-keyboard-offset
    visualViewport.height = 595;
    visualViewport.dispatchEvent({ type: 'resize' });
    expect(dom.bar.classList.contains('is-keyboard-shifted')).toBe(true);
    expect(dom.bar.style.getPropertyValue('--vv-keyboard-offset')).toBe('320px');

    visualViewport.height = 915;
    visualViewport.dispatchEvent({ type: 'resize' });
    expect(dom.bar.classList.contains('is-keyboard-shifted')).toBe(false);

    // Deselect (✕) closes inspector without deleting the furniture item
    deselectBtn.click();
    expect(store.getSelectedItem()).toBeNull();
    expect(dom.bar.hidden).toBe(true);
    expect(store.getFurnitureItems()).toHaveLength(initialCount);

    view.destroy();
  });
});
