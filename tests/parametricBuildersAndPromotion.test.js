import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ClearanceEvaluator } from '../src/domain/clearanceRules.js';
import {
  ChaiseSide,
  ClosetVisitor,
  DoorPanelStyle,
  DoorStyle,
  FeatureId,
  FlooringKind,
  FurnitureArchetype,
  FurnitureType,
  RugPattern,
  RugShape,
  ScanFeatureKind,
  ValanceStyle,
  WallId,
  WindowTreatment,
} from '../src/domain/enums.js';
import {
  createFurnitureItem,
  FURNITURE_CATALOG,
  getCatalogItemByType,
} from '../src/domain/furnitureCatalog.js';
import { getCompoundObbFootprints, resolveSolidPlacement } from '../src/domain/geometryMath.js';
import {
  createScannedFurnitureBoxItem,
  suggestParametricTypesForBox,
} from '../src/domain/parametricFurniture.js';
import { createRoomConfig } from '../src/domain/roomConfig.js';
import { validateAndClampRoomScan } from '../src/domain/roomScan.js';
import { disposeObject3D } from '../src/scene/disposeUtils.js';
import { FurnitureMeshRegistry } from '../src/scene/furnitureMeshRegistry.js';
import { MaterialProvider } from '../src/scene/materialProvider.js';
import { getSharedGeometryPool } from '../src/scene/parametricFurnitureBuilders.js';
import { RoomBuilder } from '../src/scene/roomBuilder.js';
import { HouseStore } from '../src/state/houseStore.js';
import { PlannerStore } from '../src/state/plannerStore.js';

function createStubTextureProvider() {
  const pineTex = new THREE.Texture();
  const carpetTex = new THREE.Texture();
  const gbTex = new THREE.Texture();
  return {
    getPineTexture: () => pineTex,
    getCarpetTexture: () => carpetTex,
    getGlassBlockTexture: () => gbTex,
    getSharedTextures: () => new Set([pineTex, carpetTex, gbTex]),
    dispose: () => {},
  };
}

describe('Phase 6 Parametric 3D Builders, Pooled GPU Disposal, Architecture & Scan Promotion', () => {
  it('builds valid non-empty 3D groups for all 28 FURNITURE_CATALOG items + SCANNED_FURNITURE_BOX and preserves pooled geometries on disposeObject3D', () => {
    const plannerStore = new PlannerStore(new ClearanceEvaluator());
    const houseStore = new HouseStore(plannerStore);
    const provider = new MaterialProvider({
      getMaterialById: (id) => houseStore.getMaterialById(id),
    });
    const registry = new FurnitureMeshRegistry({ materialProvider: provider });

    const pool = getSharedGeometryPool();
    const poolGeos = [
      pool.box,
      pool.cylinder,
      pool.taperedLeg,
      pool.flaredShade,
      pool.sphere,
      pool.edgesBox,
    ];
    for (const geo of poolGeos) {
      expect(geo.userData.sharedPoolGeometry).toBe(true);
    }
    const poolDisposeSpies = poolGeos.map((geo) => vi.spyOn(geo, 'dispose'));

    expect(FURNITURE_CATALOG.length).toBe(28);
    expect(FURNITURE_CATALOG[0].type).toBe(FurnitureType.HOUSE_BED);

    /** @type {THREE.Group[]} */
    const builtGroups = [];
    for (const catalogEntry of FURNITURE_CATALOG) {
      const item = createFurnitureItem(catalogEntry, {
        x: 60,
        z: 70,
        angle: 15,
        materialSlots:
          catalogEntry.type === FurnitureType.DOUBLE_DRESSER
            ? {
                primaryMaterialId: 'mat-natural-white-oak',
                accentColor: null,
                hardwareColor: '#1f2937',
              }
            : undefined,
      });
      const group = registry.createMesh(item);
      expect(group).toBeInstanceOf(THREE.Group);
      expect(group.children.length).toBeGreaterThan(0);
      expect(group.userData.itemId).toBe(item.id);
      builtGroups.push(group);
    }

    // Also build a parametric Oval Trellis Area Rug and a SCANNED_FURNITURE_BOX
    const rugDef = /** @type {import('../src/domain/furnitureCatalog.js').FurnitureCatalogItem} */ (
      getCatalogItemByType(FurnitureType.RUG)
    );
    const ovalRug = createFurnitureItem(rugDef, {
      parametricConfig: {
        archetype: FurnitureArchetype.AREA_RUG,
        shape: RugShape.OVAL,
        pattern: RugPattern.TRELLIS,
        borderWidthIn: 5,
        secondaryColor: '#f8fafc',
        pileHeightIn: 0.8,
      },
    });
    const rugGroup = registry.createMesh(ovalRug);
    expect(rugGroup.children.length).toBeGreaterThan(0);
    builtGroups.push(rugGroup);

    const scannedBox = createScannedFurnitureBoxItem(
      { id: 'scan_box_1', label: 'Scanned Dresser', widthIn: 58, heightIn: 34, depthDeltaIn: -19 },
      { x: 40, z: 50, angle: 90, color: '#cbd5e1', primaryMaterialId: 'mat-natural-white-oak' }
    );
    const scannedGroup = registry.createMesh(scannedBox);
    expect(scannedGroup.getObjectByName('scanned-box-wireframe')).toBeInstanceOf(
      THREE.LineSegments
    );
    builtGroups.push(scannedGroup);

    const sharedTextures = provider.getSharedTextures();
    const texDisposeSpies = Array.from(provider.getOwnedTextures()).map((t) =>
      vi.spyOn(t, 'dispose')
    );
    expect(texDisposeSpies.length).toBeGreaterThan(0);

    for (const group of builtGroups) {
      disposeObject3D(group, sharedTextures);
    }

    // Pooled unit geometries and shared MaterialProvider textures MUST NOT be disposed on mesh teardown
    for (const spy of poolDisposeSpies) {
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    }
    for (const spy of texDisposeSpies) {
      expect(spy).not.toHaveBeenCalled();
    }

    provider.dispose();
    houseStore.destroy();
  });

  it('aligns 3D L_SECTIONAL chaise wing and L_DESK return wing 1:1 with getCompoundObbFootprints across rotations', () => {
    const registry = new FurnitureMeshRegistry();
    const sectionalDef =
      /** @type {import('../src/domain/furnitureCatalog.js').FurnitureCatalogItem} */ (
        getCatalogItemByType(FurnitureType.L_SECTIONAL)
      );

    for (const chaiseSide of [ChaiseSide.RIGHT, ChaiseSide.LEFT]) {
      for (const angle of [0, 90]) {
        const sectional = createFurnitureItem(sectionalDef, {
          x: 84,
          z: 64,
          angle,
          parametricConfig: {
            ...sectionalDef.parametricConfig,
            chaiseSide,
            chaiseWidthIn: 36,
            chaiseDepthIn: 68,
          },
        });
        const obbs = getCompoundObbFootprints(sectional);
        expect(obbs.length).toBe(2);

        const group = registry.createMesh(sectional);
        group.updateMatrixWorld(true);
        const wingGroup = group.getObjectByName('sectional-chaise-wing');
        expect(wingGroup).toBeDefined();
        const localMeta = wingGroup?.userData.localCenter;
        expect(localMeta.w).toBeCloseTo(obbs[1].w, 5);
        expect(localMeta.d).toBeCloseTo(obbs[1].d, 5);

        const worldWingCenter = group.localToWorld(new THREE.Vector3(localMeta.x, 0, localMeta.z));
        expect(worldWingCenter.x).toBeCloseTo(obbs[1].x, 4);
        expect(worldWingCenter.z).toBeCloseTo(obbs[1].z, 4);
        disposeObject3D(group);
      }
    }

    const lDeskDef =
      /** @type {import('../src/domain/furnitureCatalog.js').FurnitureCatalogItem} */ (
        getCatalogItemByType(FurnitureType.L_DESK)
      );
    const lDesk = createFurnitureItem(lDeskDef, { x: 60, z: 60, angle: 180 });
    const deskObbs = getCompoundObbFootprints(lDesk);
    expect(deskObbs.length).toBe(2);
    const deskGroup = registry.createMesh(lDesk);
    deskGroup.updateMatrixWorld(true);
    const returnWing = deskGroup.getObjectByName('ldesk-return-wing');
    const deskMeta = returnWing?.userData.localCenter;
    const worldReturnCenter = deskGroup.localToWorld(new THREE.Vector3(deskMeta.x, 0, deskMeta.z));
    expect(worldReturnCenter.x).toBeCloseTo(deskObbs[1].x, 4);
    expect(worldReturnCenter.z).toBeCloseTo(deskObbs[1].z, 4);
    disposeObject3D(deskGroup);

    // Coffee Table placed inside the open L-pocket of L_SECTIONAL stays put without collision push-out
    const largeRoom = createRoomConfig({ width: 168, length: 168 });
    const placedSectional = createFurnitureItem(sectionalDef, { x: 84, z: 56, angle: 0 });
    const coffeeDef =
      /** @type {import('../src/domain/furnitureCatalog.js').FurnitureCatalogItem} */ (
        getCatalogItemByType(FurnitureType.COFFEE_TABLE)
      );
    const coffeeInPocket = createFurnitureItem(coffeeDef, { x: 62, z: 74, angle: 0 });
    const resolved = resolveSolidPlacement(coffeeInPocket, [placedSectional], largeRoom, {
      x: 62,
      z: 74,
    });
    expect(resolved).toEqual({ x: 62, z: 74 });
  });

  it('applies layAngleDeg (45 deg), plankWidthIn, and tile grout overrides in MaterialProvider.resolveFloorMaterial', () => {
    const provider = new MaterialProvider();
    const mat45 = provider.resolveFloorMaterial({
      floorFinish: {
        materialId: null,
        baseColorHex: '#c49a6c',
        roughness: 0.62,
        flooringKind: FlooringKind.HARDWOOD_PLANK,
        plankWidthIn: 6,
        tileWidthIn: 12,
        tileLengthIn: 24,
        groutColorHex: '#cbd5e1',
        layAngleDeg: 45,
      },
      spanUIn: 144,
      spanVIn: 168,
    });

    expect(mat45.map).not.toBeNull();
    expect(mat45.bumpMap).not.toBeNull();
    expect(mat45.map?.rotation).toBeCloseTo(Math.PI / 4, 5);
    expect(mat45.bumpMap?.rotation).toBeCloseTo(Math.PI / 4, 5);
    expect(mat45.map?.center.x).toBeCloseTo(0.5, 5);
    expect(mat45.map?.center.y).toBeCloseTo(0.5, 5);

    const tile90 = provider.resolveFloorMaterial({
      floorFinish: {
        materialId: null,
        baseColorHex: '#e2e8f0',
        roughness: 0.45,
        flooringKind: FlooringKind.TILE,
        plankWidthIn: 5,
        tileWidthIn: 12,
        tileLengthIn: 24,
        groutColorHex: '#475569',
        layAngleDeg: 90,
      },
      spanUIn: 120,
      spanVIn: 144,
    });
    expect(tile90.map?.rotation).toBeCloseTo(Math.PI / 2, 5);

    provider.dispose();
  });

  it('renders parametric doors, window muntins/treatments, bookcase base doors, trim, wall features, and closetEasterEggEnabled: false', () => {
    const plannerStore = new PlannerStore(new ClearanceEvaluator());
    const houseStore = new HouseStore(plannerStore);
    const stubTex = createStubTextureProvider();
    const provider = new MaterialProvider({
      textureProvider: /** @type {import('../src/scene/textureProvider.js').TextureProvider} */ (
        /** @type {unknown} */ (stubTex)
      ),
      getMaterialById: (id) => houseStore.getMaterialById(id),
    });
    const roomGroup = new THREE.Group();
    const helpersGroup = new THREE.Group();
    const builder = new RoomBuilder(
      roomGroup,
      helpersGroup,
      /** @type {import('../src/scene/textureProvider.js').TextureProvider} */ (
        /** @type {unknown} */ (stubTex)
      ),
      provider
    );

    // Default room at nighttime with open closet has Sulley/Mike easter egg enabled
    const defaultNight = builder.build(
      plannerStore.getRoomConfig(),
      ClosetVisitor.SULLEY,
      true,
      [],
      houseStore.getActiveRoom()
    );
    expect(defaultNight.closetEasterEggGroup).not.toBeNull();

    // Update architectural config: disable closet monster, set French Grid barn door, 4x3 blinds window, flat valance + doors, crown + wainscoting
    houseStore.updateActiveRoomArchitecturalConfig({
      doors: {
        closetEasterEggEnabled: false,
        entryDoorStyle: DoorStyle.BARN,
        entryPanelStyle: DoorPanelStyle.FRENCH_GRID,
      },
      windows: {
        muntinCols: 4,
        muntinRows: 3,
        treatment: WindowTreatment.BLINDS,
      },
      bookcase: {
        shelfCount: 4,
        bayCols: 2,
        baseCabinetDoors: true,
        valanceStyle: ValanceStyle.FLAT,
      },
      trim: {
        baseboardHeightIn: 6,
        crownMoldingEnabled: true,
        wainscotingEnabled: true,
      },
    });
    const addedFeat = houseStore.addWallSegmentFeature(WallId.EAST, {
      kind: ScanFeatureKind.WINDOW,
      label: 'Added East Window',
      offsetIn: 28,
      widthIn: 36,
      heightIn: 44,
      sillIn: 32,
    });
    expect(addedFeat).not.toBeNull();

    const customNight = builder.build(
      plannerStore.getRoomConfig(),
      ClosetVisitor.SULLEY,
      true,
      [],
      houseStore.getActiveRoom()
    );
    expect(customNight.closetEasterEggGroup).toBeNull();
    expect(customNight.closetPortal).toBeNull();

    const westWin = customNight.featureGroups.get(FeatureId.WEST_WINDOW);
    expect(westWin?.userData.muntinCols).toBe(4);
    expect(westWin?.userData.muntinRows).toBe(3);
    expect(westWin?.userData.windowTreatment).toBe(WindowTreatment.BLINDS);

    expect(roomGroup.getObjectByName(`wall-feature-${addedFeat?.id}`)).toBeDefined();

    provider.dispose();
    houseStore.destroy();
  });

  it('imports scan FURNITURE_BOX detections and promotes SCANNED_FURNITURE_BOX into parametric furniture preserving dims & pose', () => {
    const plannerStore = new PlannerStore(new ClearanceEvaluator());
    const houseStore = new HouseStore(plannerStore);
    plannerStore.clearFurniture();

    const scanBundle = validateAndClampRoomScan(
      {
        schemaVersion: 2,
        scanId: 'scan_furn_box_01',
        sourceMode: 'arcore_depth_fused',
        deviceModel: 'Pixel 7 Pro',
        roomDimsIn: { width: 120, length: 168, ceilingH: 96, kneeWallH: 60 },
        walls: [
          {
            wallId: 'east',
            wallWidthIn: 120,
            wallHeightIn: 96,
            scalePxPerIn: 10,
            reprojectionErrorPx: 0.6,
            depthCoverageRatio: 0.9,
            detectorUsed: 'edge_depth',
            baseboard: null,
            sampledWallColorHex: '#d6ccc2',
            features: [
              {
                id: 'box_dresser_1',
                kind: 'furniture_box',
                label: 'Scanned Bedroom Dresser',
                offsetIn: 30,
                widthIn: 56,
                heightIn: 34,
                bottomIn: 0,
                depthDeltaIn: -19,
                confidence: 0.92,
              },
            ],
            warnings: [],
          },
        ],
      },
      plannerStore.getRoomConfig()
    );

    houseStore.applyScanBundle(scanBundle, null, true, true, null, true);
    const items = plannerStore.getFurnitureItems();
    expect(items.length).toBe(1);
    const scanned = items[0];
    expect(scanned.type).toBe(FurnitureType.SCANNED_FURNITURE_BOX);
    expect(scanned.w).toBe(56);
    expect(scanned.d).toBe(19);
    expect(scanned.h).toBe(34);

    const recs = suggestParametricTypesForBox(scanned);
    expect(recs[0]).toBe(FurnitureType.DOUBLE_DRESSER);

    plannerStore.selectItem(scanned.id);
    const promoted = plannerStore.promoteSelectedScannedBox(FurnitureType.DOUBLE_DRESSER, {
      name: '6-Drawer Double Dresser',
    });
    expect(promoted).not.toBeNull();
    expect(promoted?.id).toBe(scanned.id);
    expect(promoted?.type).toBe(FurnitureType.DOUBLE_DRESSER);
    expect(promoted?.name).toBe('6-Drawer Double Dresser');
    expect(promoted?.w).toBe(56);
    expect(promoted?.d).toBe(19);
    expect(promoted?.h).toBe(34);
    expect(promoted?.x).toBe(scanned.x);
    expect(promoted?.z).toBe(scanned.z);
    expect(promoted?.parametricConfig?.archetype).toBe(FurnitureArchetype.CASEGOODS);
    expect(promoted?.drawerConfig?.rows).toBe(3);
    expect(promoted?.drawerConfig?.cols).toBe(2);

    houseStore.destroy();
  });
});
