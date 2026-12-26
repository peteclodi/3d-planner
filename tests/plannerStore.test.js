import { describe, expect, it, vi } from 'vitest';
import { ClearanceEvaluator } from '../src/domain/clearanceRules.js';
import { FurnitureType, StatusTone, StoreEvent } from '../src/domain/enums.js';
import { getCatalogItemByType } from '../src/domain/furnitureCatalog.js';
import { DEFAULT_ROOM_CONFIG } from '../src/domain/roomConfig.js';
import { PlannerStore } from '../src/state/plannerStore.js';

function createStore() {
  return new PlannerStore(new ClearanceEvaluator());
}

describe('PlannerStore', () => {
  it('adds, selects, rotates, duplicates, and deletes furniture items', () => {
    const store = createStore();
    const onSelection = vi.fn();
    store.subscribe(StoreEvent.SELECTION_CHANGED, onSelection);

    const dresserDef = getCatalogItemByType(FurnitureType.DRESSER_3);
    expect(dresserDef).toBeDefined();
    if (!dresserDef) {
      return;
    }

    const item = store.addFurniture(dresserDef, { x: 60, z: 80, angle: 0 });
    expect(store.getFurnitureItems()).toHaveLength(1);
    expect(store.getSelectedItem()?.id).toBe(item.id);
    expect(onSelection).toHaveBeenCalledTimes(1);

    store.rotateSelected(90);
    expect(store.getSelectedItem()?.angle).toBe(90);

    store.updateSelectedColor('#ff00aa');
    expect(store.getSelectedItem()?.color).toBe('#ff00aa');

    store.duplicateSelected();
    expect(store.getFurnitureItems()).toHaveLength(2);

    store.deleteSelected();
    expect(store.getFurnitureItems()).toHaveLength(1);
    expect(store.getSelectedItem()).toBeNull();
  });

  it('snaps and clamps furniture movement', () => {
    const store = createStore();
    const nightstandDef = getCatalogItemByType(FurnitureType.NIGHTSTAND);
    if (!nightstandDef) {
      return;
    }
    store.setSnapInches(6);
    const item = store.addFurniture(nightstandDef, { x: 60, z: 60 });
    store.updateFurniturePosition(item.id, 62.9, -20);

    const moved = store.getFurnitureItems()[0];
    expect(moved.x).toBe(60);
    expect(moved.z).toBe(4);
  });

  it('recomputes clearance warnings when items or room config change', () => {
    const store = createStore();
    const dresserDef = getCatalogItemByType(FurnitureType.DRESSER_3);
    if (!dresserDef) {
      return;
    }
    store.addFurniture(dresserDef, { x: 60, z: 80 });
    expect(store.getWarnings()).toHaveLength(0);

    const id = store.getFurnitureItems()[0].id;
    store.updateFurniturePosition(id, 60, 8);
    expect(store.getWarnings().length).toBeGreaterThan(0);

    store.clearFurniture();
    expect(store.getWarnings()).toHaveLength(0);
  });

  it('loads photo layout and handles layout import + status messages', () => {
    const store = createStore();
    store.resetToPhotoLayout();
    expect(store.getFurnitureItems()).toHaveLength(3);
    expect(store.getSelectedItem()).toBeNull();

    store.loadLayoutData({
      cfg: { ...DEFAULT_ROOM_CONFIG, width: 120 },
      furniture: [],
    });
    expect(store.getRoomConfig().width).toBe(120);
    expect(store.getFurnitureItems()).toHaveLength(0);
    expect(store.getStatusMessage()).toEqual({
      text: 'Layout loaded successfully.',
      tone: StatusTone.INFO,
    });
  });

  it('updates view helper flags safely', () => {
    const store = createStore();
    const onHelpers = vi.fn();
    store.subscribe(StoreEvent.HELPERS_CHANGED, onHelpers);
    store.setHelperFlag('showCeiling', true);
    expect(store.getHelpers().showCeiling).toBe(true);
    expect(onHelpers).toHaveBeenCalledTimes(1);
  });
});
