import { describe, expect, it, vi } from 'vitest';
import { ClearanceEvaluator } from '../src/domain/clearanceRules.js';
import {
  ClosetVisitor,
  DoorHinge,
  DoorId,
  DoorSwingDirection,
  DrawerLayoutPreset,
  DrawerSizeProfile,
  FurnitureType,
  StatusTone,
  StoreEvent,
  WallId,
} from '../src/domain/enums.js';
import { getCatalogItemByType } from '../src/domain/furnitureCatalog.js';
import {
  computeObbOverlapMtv,
  NORTH_RADIATOR_LOUVER_PROJECTION,
} from '../src/domain/geometryMath.js';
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
    // Nightstand depth is 16" (halfD=8"); north radiator solid edge is 3.5 + 0.3 = 3.8"
    expect(moved.z).toBeCloseTo(
      DEFAULT_ROOM_CONFIG.radDepth + NORTH_RADIATOR_LOUVER_PROJECTION + 8
    );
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

  it('toggles door hinges, swing directions, wall colors, and *ById furniture actions', () => {
    const store = createStore();
    store.toggleDoorHinge(DoorId.ENTRY);
    store.toggleDoorSwing(DoorId.ENTRY);
    store.toggleDoorHinge(DoorId.CLOSET);
    store.toggleDoorSwing(DoorId.CLOSET);
    expect(store.getRoomConfig().doorHinge).toBe(DoorHinge.LEFT);
    expect(store.getRoomConfig().doorSwing).toBe(DoorSwingDirection.OUTWARD);
    expect(store.getRoomConfig().closetHinge).toBe(DoorHinge.RIGHT);
    expect(store.getRoomConfig().closetSwing).toBe(DoorSwingDirection.OUTWARD);

    store.setWallColor(WallId.NORTH, '#123456');
    expect(store.getRoomConfig().northWallColor).toBe('#123456');
    store.resetWallColor(WallId.NORTH);
    expect(store.getRoomConfig().northWallColor).toBe(DEFAULT_ROOM_CONFIG.northWallColor);

    const lampDef = getCatalogItemByType(FurnitureType.LAMP);
    if (!lampDef) {
      return;
    }
    const lamp = store.addFurniture(lampDef, { x: 40, z: 60, angle: 0 });
    store.selectItem(null);
    store.rotateFurnitureById(lamp.id, 90);
    store.updateFurnitureColorById(lamp.id, '#abcdef');
    expect(store.getFurnitureItems()[0].angle).toBe(90);
    expect(store.getFurnitureItems()[0].color).toBe('#abcdef');

    store.duplicateFurnitureById(lamp.id);
    expect(store.getFurnitureItems()).toHaveLength(2);
    store.deleteFurnitureById(lamp.id);
    expect(store.getFurnitureItems()).toHaveLength(1);
  });

  it('nudges furniture items respecting snap increment and room bounds', () => {
    const store = createStore();
    const dresserDef = getCatalogItemByType(FurnitureType.DRESSER_3);
    if (!dresserDef) {
      return;
    }

    const item = store.addFurniture(dresserDef, { x: 20, z: 30, angle: 0 });
    expect(store.getSnapInches()).toBe(1);
    expect(store.getNudgeStepInches()).toBe(1);

    store.nudgeSelected(1, 0);
    expect(store.getSelectedItem()?.x).toBe(21);
    expect(store.getSelectedItem()?.z).toBe(30);

    store.setSnapInches(6);
    expect(store.getNudgeStepInches()).toBe(6);
    store.nudgeSelected(0, -1);
    // x=21 snaps to 24 under 6" grid snap; z=30-6=24
    expect(store.getSelectedItem()?.x).toBe(24);
    expect(store.getSelectedItem()?.z).toBe(24);

    // Smooth mode (snap=0) still nudges cleanly in 1" steps
    store.setSnapInches(0);
    expect(store.getNudgeStepInches()).toBe(1);
    store.nudgeFurnitureById(item.id, -1, 1);
    expect(store.getSelectedItem()?.x).toBe(23);
    expect(store.getSelectedItem()?.z).toBe(25);

    // Clamps to wall/baseboard bounds (dresser 34x18 -> minX=17, minZ=12.8)
    const minX = 17;
    const minZ = DEFAULT_ROOM_CONFIG.radDepth + NORTH_RADIATOR_LOUVER_PROJECTION + 9;
    store.updateFurniturePosition(item.id, 4, 4);
    store.nudgeSelected(-1, -1);
    expect(store.getSelectedItem()?.x).toBe(minX);
    expect(store.getSelectedItem()?.z).toBeCloseTo(minZ);
    store.nudgeFurnitureById('missing', 1, 0);
    store.nudgeFurnitureById(item.id, Number.NaN, 0);
    expect(store.getSelectedItem()?.x).toBe(minX);
  });

  it('prevents beds from clipping through the baseboard radiator, walls, or other solid items', () => {
    const store = createStore();
    const bedDef = getCatalogItemByType(FurnitureType.HOUSE_BED);
    const dresserDef = getCatalogItemByType(FurnitureType.DRESSER_3);
    const rugDef = getCatalogItemByType(FurnitureType.RUG);
    if (!bedDef || !dresserDef || !rugDef) {
      return;
    }

    const bed = store.addFurniture(bedDef, { x: 54, z: 10, angle: 0 });
    const expectedMinZ = DEFAULT_ROOM_CONFIG.radDepth + NORTH_RADIATOR_LOUVER_PROJECTION + 39;
    expect(bed.z).toBeCloseTo(expectedMinZ);
    expect(store.getWarnings().some((w) => w.ruleId === 'radiator')).toBe(true);

    // Rotate near the north radiator: center pushes in if needed so footprint stays clear
    store.rotateFurnitureById(bed.id, 90);
    expect(store.getFurnitureItems()[0].z).toBeGreaterThanOrEqual(
      DEFAULT_ROOM_CONFIG.radDepth + NORTH_RADIATOR_LOUVER_PROJECTION + 21 - 1e-4
    );

    // Placing a solid dresser on top of the bed separates them without overlap
    const dresser = store.addFurniture(dresserDef, {
      x: store.getFurnitureItems()[0].x,
      z: store.getFurnitureItems()[0].z,
      angle: 0,
    });
    expect(computeObbOverlapMtv(store.getFurnitureItems()[0], dresser)).toBeNull();

    // Rugs are exempt from furniture-to-furniture collision
    const rug = store.addFurniture(rugDef, {
      x: store.getFurnitureItems()[0].x,
      z: store.getFurnitureItems()[0].z,
      angle: 0,
    });
    expect(rug.x).toBe(store.getFurnitureItems()[0].x);

    // Shrinking room width re-clamps items inside the room
    store.updateRoomConfig('width', 84);
    for (const item of store.getFurnitureItems()) {
      expect(item.x).toBeLessThanOrEqual(84);
    }
  });

  it('synchronizes linked glass block configuration fields in the store', () => {
    const store = createStore();
    store.updateRoomConfig('gbCols', 3);
    expect(store.getRoomConfig().gbWidth).toBe(18);
    store.updateRoomConfig('gbBlockSize', 8);
    expect(store.getRoomConfig().gbWidth).toBe(24);
    expect(store.getRoomConfig().gbHeight).toBe(32);
    store.updateRoomConfig('gbWidth', 40);
    expect(store.getRoomConfig().gbCols).toBe(5);
  });

  it('stores deduplicated room color presets and updates dresser drawer configuration', () => {
    const store = createStore();
    store.setWallColor(WallId.NORTH, '#112233');
    const dresserDef = getCatalogItemByType(FurnitureType.DRESSER_3);
    if (!dresserDef) {
      return;
    }
    store.addFurniture(dresserDef, { x: 54, z: 84 });
    store.updateSelectedColor('#445566');
    const presets = store.getRoomColorPresets();
    expect(presets).toContain('#112233');
    expect(presets).toContain('#445566');
    expect(presets).toContain('#a8d5ee');
    expect(new Set(presets).size).toBe(presets.length);

    store.updateSelectedDrawerConfig({
      layout: DrawerLayoutPreset.SPLIT_TOP,
      sizeProfile: DrawerSizeProfile.DEEP_BOTTOM,
      rows: 4,
      cols: 1,
    });
    expect(store.getSelectedItem()?.drawerConfig).toEqual({
      layout: DrawerLayoutPreset.SPLIT_TOP,
      sizeProfile: DrawerSizeProfile.DEEP_BOTTOM,
      rows: 4,
      cols: 2,
    });
  });

  it('toggles door open/closed states and alternates closet visitor on reopen', () => {
    const store = createStore();
    expect(store.getRoomConfig().doorOpen).toBe(true);
    expect(store.getRoomConfig().closetOpen).toBe(true);
    expect(store.getClosetVisitor()).toBe(ClosetVisitor.SULLEY);

    // Entry door toggles independently without affecting closet visitor
    store.toggleDoorOpen(DoorId.ENTRY);
    expect(store.getRoomConfig().doorOpen).toBe(false);
    store.toggleDoorOpen(DoorId.ENTRY);
    expect(store.getRoomConfig().doorOpen).toBe(true);
    expect(store.getClosetVisitor()).toBe(ClosetVisitor.SULLEY);

    // Closing closet keeps current visitor; reopening alternates Sulley -> Mike -> Sulley
    store.toggleDoorOpen(DoorId.CLOSET);
    expect(store.getRoomConfig().closetOpen).toBe(false);
    expect(store.getClosetVisitor()).toBe(ClosetVisitor.SULLEY);

    store.toggleDoorOpen(DoorId.CLOSET);
    expect(store.getRoomConfig().closetOpen).toBe(true);
    expect(store.getClosetVisitor()).toBe(ClosetVisitor.MIKE);

    store.toggleDoorOpen(DoorId.CLOSET);
    store.toggleDoorOpen(DoorId.CLOSET);
    expect(store.getClosetVisitor()).toBe(ClosetVisitor.SULLEY);

    // Non-boolean input safely falls back to default (true)
    store.updateRoomConfig('closetOpen', 'invalid');
    expect(store.getRoomConfig().closetOpen).toBe(true);
  });

  it('tracks simulated clock state and emits CLOCK_CHANGED only on change', () => {
    const store = createStore();
    const onClock = vi.fn();
    store.subscribe(StoreEvent.CLOCK_CHANGED, onClock);

    expect(store.isNighttime()).toBe(false);
    store.setClockState(true, '8:05 PM');
    expect(store.isNighttime()).toBe(true);
    expect(store.getClockTimeLabel()).toBe('8:05 PM');
    expect(onClock).toHaveBeenCalledTimes(1);

    // Identical state does not re-emit
    store.setClockState(true, '8:05 PM');
    expect(onClock).toHaveBeenCalledTimes(1);
  });
});
