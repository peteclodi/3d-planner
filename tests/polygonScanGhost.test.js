import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClearanceEvaluator } from '../src/domain/clearanceRules.js';
import { FurnitureType } from '../src/domain/enums.js';
import { getCatalogItemByType } from '../src/domain/furnitureCatalog.js';
import { isPointInPolygon2d } from '../src/domain/roomPolygonMath.js';
import { validateAndClampRoomScan } from '../src/domain/roomScan.js';
import { RoomBuilder } from '../src/scene/roomBuilder.js';
import {
  computePolygonWallPlacementFrame,
  GHOST_COLORS,
  getPerimeterAccuracyColors,
  ScanGhostOverlay,
} from '../src/scene/scanGhostOverlay.js';
import { HouseStore, isNonRectangularPolygon } from '../src/state/houseStore.js';
import { PlannerStore } from '../src/state/plannerStore.js';
import { buildPolygonFloorplanSvg } from '../src/ui/scanImportModalView.js';
import { installStubDom } from './helpers/domStub.js';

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

const L_SHAPE_VERTICES = [
  { xIn: 0, zIn: 0 },
  { xIn: 144, zIn: 0 },
  { xIn: 144, zIn: 108 },
  { xIn: 96, zIn: 108 },
  { xIn: 96, zIn: 168 },
  { xIn: 0, zIn: 168 },
];

describe('Phase 4 N-Gon Polygon ScanGhostOverlay, RoomBuilder & HouseStore.applyScanBundle', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders 3D polygon floor footprint + extruded corner-pillar wireframe in ScanGhostOverlay and disposes cleanly', () => {
    const plannerStore = new PlannerStore(new ClearanceEvaluator());
    const bundle = validateAndClampRoomScan(
      {
        schemaVersion: 2,
        scanId: 'scan_lshape_v2',
        sourceMode: 'arcore_depth_fused',
        deviceModel: 'Pixel 7 Pro',
        loopClosureErrorIn: 1.2,
        tapeCalibrated: true,
        roomDimsIn: { width: 144, length: 168, ceilingH: 96 },
        perimeterVerticesIn: L_SHAPE_VERTICES,
        walls: [
          {
            wallId: 'north',
            wallWidthIn: 108,
            wallHeightIn: 96,
            scalePxPerIn: 10,
            reprojectionErrorPx: 0.6,
            depthCoverageRatio: 0.9,
            detectorUsed: 'edge_depth',
            baseboard: { heightIn: 4.5, protrusionIn: 0.6, confidence: 0.92 },
            features: [
              {
                id: 'feat_door_1',
                kind: 'door',
                label: 'Entry Door',
                offsetIn: 24,
                widthIn: 32,
                heightIn: 80,
                bottomIn: 0,
                depthDeltaIn: -1.5,
                trimWidthIn: 3,
                confidence: 0.91,
              },
            ],
            warnings: [],
          },
          {
            wallId: 'wall-2',
            wallWidthIn: 48,
            wallHeightIn: 96,
            scalePxPerIn: 10,
            reprojectionErrorPx: 0.8,
            depthCoverageRatio: 0.85,
            detectorUsed: 'edge_depth',
            baseboard: null,
            features: [],
            warnings: [],
          },
        ],
      },
      plannerStore.getRoomConfig()
    );

    expect(getPerimeterAccuracyColors(bundle).fillColor).toBe(GHOST_COLORS.HIGH_FILL);
    expect(
      getPerimeterAccuracyColors({ tapeCalibrated: false, loopClosureErrorIn: 3.4 }).fillColor
    ).toBe(GHOST_COLORS.MEDIUM_FILL);

    const frameWall2 = computePolygonWallPlacementFrame(bundle.walls[1], L_SHAPE_VERTICES, 96);
    expect(frameWall2.spanIn).toBeCloseTo(48, 4);

    const scene = new THREE.Scene();
    const overlay = new ScanGhostOverlay(scene);
    overlay.showScan(bundle, plannerStore.getRoomConfig(), null, true);

    expect(overlay.isVisible()).toBe(true);
    const floorChild = overlay.group.children.find(
      (c) => c.userData.kind === 'scan_ghost_polygon_floor'
    );
    const wireChild = overlay.group.children.find(
      (c) => c.userData.kind === 'scan_ghost_polygon_wireframe'
    );
    expect(floorChild).toBeDefined();
    expect(floorChild?.userData.vertexCount).toBe(6);
    expect(floorChild?.userData.confidenceTier).toBe('high');
    expect(wireChild).toBeDefined();
    expect(wireChild?.userData.ceilingHIn).toBe(96);

    overlay.clear();
    expect(overlay.isVisible()).toBe(false);
    expect(overlay.group.children).toHaveLength(0);
    overlay.dispose();
  });

  it('converts a rectangular room into a 3D 6-corner L-shaped room via HouseStore.applyScanBundle and clamps furniture drags out of the cutout', () => {
    installStubDom(vi);
    const svg = buildPolygonFloorplanSvg(L_SHAPE_VERTICES);
    expect(svg.getAttribute('id')).toBe('scan-perimeter-svg');
    // 1 <title> + 1 <polygon> + 6 <circle> vertices = 8 children
    expect(svg.children).toHaveLength(8);

    const plannerStore = new PlannerStore(new ClearanceEvaluator());
    const houseStore = new HouseStore(plannerStore);
    const tableDef = getCatalogItemByType(FurnitureType.ACTIVITY_TABLE);
    if (!tableDef) {
      throw new Error('Missing activity_table catalog item');
    }
    const added = plannerStore.addFurniture(tableDef, { x: 50, z: 50, angle: 0 });

    const bundle = validateAndClampRoomScan(
      {
        schemaVersion: 2,
        scanId: 'scan_apply_lshape',
        sourceMode: 'arcore_depth_fused',
        deviceModel: 'Pixel 10a',
        loopClosureErrorIn: 1.1,
        tapeCalibrated: true,
        roomDimsIn: { width: 144, length: 168, ceilingH: 96 },
        perimeterVerticesIn: L_SHAPE_VERTICES,
        walls: [],
      },
      plannerStore.getRoomConfig()
    );

    const updatedRoom = houseStore.applyScanBundle(bundle, null, true);
    expect(updatedRoom).not.toBeNull();
    expect(isNonRectangularPolygon(houseStore.getActiveRoom().perimeter.vertices)).toBe(true);
    expect(houseStore.getActiveRoom().wallSegments).toHaveLength(6);

    // Attempt to drag the table into the missing (96..144, 108..168) L-cutout corner
    plannerStore.updateFurniturePosition(added.id, 132, 152);
    const moved = plannerStore.getFurnitureItems().find((i) => i.id === added.id);
    expect(moved).toBeDefined();
    if (!moved) {
      throw new Error('Expected furniture item to exist');
    }
    expect(isPointInPolygon2d({ x: moved.x, z: moved.z }, L_SHAPE_VERTICES)).toBe(true);
    // Must not sit inside x > 96 && z > 108 simultaneously
    expect(moved.x > 96 && moved.z > 108).toBe(false);

    // Build 3D N-gon room via RoomBuilder and verify 6 wall segments + polygon anchor
    const roomGroup = new THREE.Group();
    const helpersGroup = new THREE.Group();
    const texProvider = createStubTextureProvider();
    const builder = new RoomBuilder(
      roomGroup,
      helpersGroup,
      /** @type {import('../src/scene/textureProvider.js').TextureProvider} */ (
        /** @type {unknown} */ (texProvider)
      )
    );
    const result = builder.build(
      plannerStore.getRoomConfig(),
      plannerStore.getClosetVisitor(),
      false,
      plannerStore.getFurnitureItems(),
      houseStore.getActiveRoom()
    );
    expect(result.featureGroups.size).toBe(6);
    expect(result.dimensionAnchors[0].text).toContain('6-Corner Polygon');

    texProvider.dispose();
    houseStore.destroy();
  });
});
