import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ClearanceEvaluator } from '../src/domain/clearanceRules.js';
import {
  CeilingMode,
  DoorHinge,
  FlooringKind,
  FurnitureType,
  MaterialCategory,
  RoomType,
  ScanFeatureKind,
  ScanSourceMode,
  StoreEvent,
  WallId,
} from '../src/domain/enums.js';
import { createFurnitureItem, getCatalogItemByType } from '../src/domain/furnitureCatalog.js';
import { createRoomFromPreset } from '../src/domain/houseModel.js';
import { createRoomConfig } from '../src/domain/roomConfig.js';
import { isPointInPolygon2d } from '../src/domain/roomPolygonMath.js';
import {
  applyScanBundleToRoomV2,
  buildRoomPatchFromScan,
  MAX_SCAN_JSON_BYTES,
  validateAndClampRoomScan,
} from '../src/domain/roomScan.js';
import {
  fetchScanByHandoffCode,
  readScanFromFile,
  RoomScanImportClient,
  RoomScanImportError,
  RoomScanImportErrorCode,
} from '../src/integrations/roomScanImportClient.js';
import { GHOST_COLORS, ScanGhostOverlay } from '../src/scene/scanGhostOverlay.js';
import { PlannerStore } from '../src/state/plannerStore.js';

/**
 * Helper building a realistic multi-wall room scan payload.
 */
function createSampleScanPayload() {
  return {
    schemaVersion: 1,
    scanId: 'scan_test_01',
    createdAt: '2026-12-28T20:00:00Z',
    sourceMode: ScanSourceMode.ARCORE_DEPTH_FUSED,
    deviceModel: 'Pixel 10a',
    roomDimsIn: { width: 112, length: 172, ceilingH: 96, kneeWallH: 60 },
    walls: [
      {
        wallId: WallId.NORTH,
        wallWidthIn: 172,
        wallHeightIn: 96,
        scalePxPerIn: 10,
        reprojectionErrorPx: 0.8,
        depthCoverageRatio: 0.85,
        detectorUsed: 'edge_depth',
        baseboard: { heightIn: 4.5, protrusionIn: 0.6, confidence: 0.92 },
        features: [
          {
            id: 'entry_door_1',
            kind: ScanFeatureKind.DOOR,
            label: 'Entry Door',
            offsetIn: 8,
            widthIn: 32,
            heightIn: 80,
            bottomIn: 0,
            depthDeltaIn: -2.2,
            trimWidthIn: 3,
            hingeSide: DoorHinge.RIGHT,
            confidence: 0.91,
          },
        ],
        warnings: [],
      },
      {
        wallId: WallId.WEST,
        wallWidthIn: 112,
        wallHeightIn: 96,
        scalePxPerIn: 10,
        reprojectionErrorPx: 1.4,
        depthCoverageRatio: 0.72,
        detectorUsed: 'edge_depth',
        baseboard: { heightIn: 4.0, protrusionIn: 0.5, confidence: 0.7 },
        features: [
          {
            id: 'west_win_1',
            kind: ScanFeatureKind.WINDOW,
            label: 'West Window',
            offsetIn: 14,
            widthIn: 28,
            heightIn: 48,
            bottomIn: 28,
            confidence: 0.65,
          },
        ],
        warnings: ['Partial curtain occlusion near window sill'],
      },
      {
        wallId: WallId.SOUTH,
        wallWidthIn: 172,
        wallHeightIn: 60,
        scalePxPerIn: 10,
        reprojectionErrorPx: 0.9,
        depthCoverageRatio: 0.82,
        detectorUsed: 'edge_depth',
        baseboard: null,
        features: [
          {
            id: 'gb_1',
            kind: ScanFeatureKind.GLASS_BLOCK_WINDOW,
            label: 'Glass Block Window',
            offsetIn: 6,
            widthIn: 18,
            heightIn: 24,
            bottomIn: 30,
            gridCols: 3,
            gridRows: 4,
            confidence: 0.89,
          },
        ],
        warnings: [],
      },
      {
        wallId: WallId.EAST,
        wallWidthIn: 112,
        wallHeightIn: 96,
        scalePxPerIn: 10,
        reprojectionErrorPx: 0.7,
        depthCoverageRatio: 0.9,
        detectorUsed: 'edge_depth',
        baseboard: { heightIn: 3.5, protrusionIn: 0.5, confidence: 0.95 },
        features: [],
        warnings: [],
      },
    ],
  };
}

describe('RoomScanImportClient', () => {
  const baseRoom = createRoomConfig();

  it('normalizes handoff codes, attaches X-Firebase-AppCheck header, and validates 200 responses', async () => {
    const payload = createSampleScanPayload();
    const mockFetch = vi.fn(
      async () =>
        new Response(JSON.stringify(payload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
    );

    const client = new RoomScanImportClient({
      fetchImpl: /** @type {typeof fetch} */ (mockFetch),
      getAppCheckToken: async () => 'appcheck-token-123',
    });

    const bundle = await client.fetchByHandoffCode('ab3-k7m', baseRoom);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = /** @type {[string, RequestInit]} */ (
      /** @type {unknown} */ (mockFetch.mock.calls[0])
    );
    expect(calledUrl).toBe('/api/vision/v1/handoff/AB3K7M');
    expect(calledInit.credentials).toBe('same-origin');
    expect(/** @type {Record<string, string>} */ (calledInit.headers)['X-Firebase-AppCheck']).toBe(
      'appcheck-token-123'
    );
    expect(bundle.scanId).toBe('scan_test_01');
    expect(bundle.walls).toHaveLength(4);
  });

  it('rejects malformed handoff codes without invoking fetch', async () => {
    const mockFetch = vi.fn();
    await expect(
      fetchScanByHandoffCode('INVALID', baseRoom, {
        fetchImpl: /** @type {typeof fetch} */ (mockFetch),
      })
    ).rejects.toMatchObject({
      name: 'RoomScanImportError',
      code: RoomScanImportErrorCode.INVALID_CODE,
    });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('maps 404, 429, 503, and network errors to structured user-friendly errors', async () => {
    const cases = [
      { status: 400, expectedCode: RoomScanImportErrorCode.BAD_REQUEST },
      { status: 401, expectedCode: RoomScanImportErrorCode.UNAUTHORIZED },
      { status: 404, expectedCode: RoomScanImportErrorCode.NOT_FOUND },
      { status: 429, expectedCode: RoomScanImportErrorCode.RATE_LIMITED },
      { status: 503, expectedCode: RoomScanImportErrorCode.SERVER_ERROR },
    ];

    for (const testCase of cases) {
      const mockFetch = vi.fn(async () => new Response('error', { status: testCase.status }));
      await expect(
        fetchScanByHandoffCode('AB3K7M', baseRoom, {
          fetchImpl: /** @type {typeof fetch} */ (mockFetch),
        })
      ).rejects.toMatchObject({
        code: testCase.expectedCode,
        status: testCase.status,
      });
    }

    const failingFetch = vi.fn(async () => {
      throw new TypeError('Network down');
    });
    await expect(
      fetchScanByHandoffCode('AB3K7M', baseRoom, {
        fetchImpl: /** @type {typeof fetch} */ (failingFetch),
      })
    ).rejects.toMatchObject({
      code: RoomScanImportErrorCode.NETWORK_ERROR,
    });
  });

  it('aborts hung fetches when timeoutMs elapses', async () => {
    const hangingFetch = vi.fn(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const abortErr = new Error('Aborted');
            abortErr.name = 'AbortError';
            reject(abortErr);
          });
        })
    );

    await expect(
      fetchScanByHandoffCode('AB3K7M', baseRoom, {
        fetchImpl: /** @type {typeof fetch} */ (hangingFetch),
        timeoutMs: 25,
      })
    ).rejects.toMatchObject({
      code: RoomScanImportErrorCode.TIMEOUT,
    });
  });

  it('reads valid JSON files and rejects oversized or malformed files', async () => {
    const payload = createSampleScanPayload();
    const validBlob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    const bundle = await readScanFromFile(validBlob, baseRoom);
    expect(bundle.walls).toHaveLength(4);
    expect(bundle.walls[0].features[0].widthIn).toBe(32);

    const oversizedBlob = new Blob(['x'.repeat(MAX_SCAN_JSON_BYTES + 64)], {
      type: 'application/json',
    });
    await expect(readScanFromFile(oversizedBlob, baseRoom)).rejects.toBeInstanceOf(
      RoomScanImportError
    );
    await expect(readScanFromFile(oversizedBlob, baseRoom)).rejects.toMatchObject({
      code: RoomScanImportErrorCode.FILE_TOO_LARGE,
    });

    const malformedBlob = new Blob(['{ not valid json'], { type: 'application/json' });
    await expect(readScanFromFile(malformedBlob, baseRoom)).rejects.toMatchObject({
      code: RoomScanImportErrorCode.VALIDATION_ERROR,
    });
  });
});

describe('ScanGhostOverlay', () => {
  const baseRoom = createRoomConfig();
  const bundle = validateAndClampRoomScan(createSampleScanPayload(), baseRoom);

  it('renders wall-aligned translucent planes and wireframes colored by confidence', () => {
    const scene = new THREE.Scene();
    const overlay = new ScanGhostOverlay(scene);
    expect(scene.children).toContain(overlay.group);
    expect(overlay.isVisible()).toBe(false);

    overlay.showScan(bundle, baseRoom);
    expect(overlay.isVisible()).toBe(true);
    // 3 baseboards (north, west, east) + 3 features (entry_door_1, west_win_1, gb_1) = 6 ghost rectangles
    expect(overlay.group.children).toHaveLength(6);

    const northDoor = overlay.group.children.find(
      (child) => child.userData.featureId === 'entry_door_1'
    );
    expect(northDoor).toBeDefined();
    // North wall is at X=width (108), feature center Z = length(168) - offset(8) - width(32)/2 = 144
    expect(northDoor?.position.x).toBeCloseTo(baseRoom.width - 1.15, 2);
    expect(northDoor?.position.z).toBeCloseTo(baseRoom.length - 8 - 16, 2);
    expect(northDoor?.position.y).toBeCloseTo(40, 2);
    expect(northDoor?.userData.confidenceTier).toBe('high');

    const northDoorFill = northDoor?.children.find((c) => c instanceof THREE.Mesh);
    expect(northDoorFill).toBeInstanceOf(THREE.Mesh);
    if (northDoorFill instanceof THREE.Mesh) {
      const mat = /** @type {THREE.MeshBasicMaterial} */ (northDoorFill.material);
      expect(mat.depthWrite).toBe(false);
      expect(mat.transparent).toBe(true);
      expect(mat.color.getHex()).toBe(GHOST_COLORS.HIGH_FILL);
    }

    const westWin = overlay.group.children.find(
      (child) => child.userData.featureId === 'west_win_1'
    );
    expect(westWin).toBeDefined();
    // West wall is at Z=0, feature center X = width(108) - offset(14) - width(28)/2 = 80
    expect(westWin?.position.z).toBeCloseTo(1.15, 2);
    expect(westWin?.position.x).toBeCloseTo(baseRoom.width - 14 - 14, 2);
    expect(westWin?.position.y).toBeCloseTo(28 + 24, 2);
    expect(westWin?.userData.confidenceTier).toBe('medium');

    const westWinFill = westWin?.children.find((c) => c instanceof THREE.Mesh);
    if (westWinFill instanceof THREE.Mesh) {
      const mat = /** @type {THREE.MeshBasicMaterial} */ (westWinFill.material);
      expect(mat.color.getHex()).toBe(GHOST_COLORS.MEDIUM_FILL);
    }

    // Filter to a single feature ID
    overlay.showScan(bundle, baseRoom, new Set(['gb_1']));
    const featureRects = overlay.group.children.filter(
      (child) => child.userData.kind === 'scan_ghost_feature'
    );
    expect(featureRects).toHaveLength(1);
    expect(featureRects[0].userData.featureId).toBe('gb_1');
    // South knee wall is at X=0, Z = length(168) - offset(6) - width(18)/2 = 153
    expect(featureRects[0].position.x).toBeCloseTo(1.15, 2);
    expect(featureRects[0].position.z).toBeCloseTo(baseRoom.length - 6 - 9, 2);

    // Clear & dispose cleanly
    overlay.clear();
    expect(overlay.isVisible()).toBe(false);
    expect(overlay.group.children).toHaveLength(0);

    overlay.dispose();
    expect(scene.children).not.toContain(overlay.group);
  });
});

describe('Room scan patch application via PlannerStore', () => {
  it('applies selected scan features and perimeter updates atomically', () => {
    const store = new PlannerStore(new ClearanceEvaluator());
    const bundle = validateAndClampRoomScan(createSampleScanPayload(), store.getRoomConfig());
    const roomEvents = vi.fn();
    store.subscribe(StoreEvent.ROOM_CHANGED, roomEvents);

    const patch = buildRoomPatchFromScan(
      bundle,
      store.getRoomConfig(),
      new Set(['entry_door_1', 'gb_1']),
      true
    );
    store.applyRoomConfigPatch(patch);

    const updated = store.getRoomConfig();
    expect(roomEvents).toHaveBeenCalledTimes(1);
    expect(updated.width).toBe(112);
    expect(updated.length).toBe(172);
    expect(updated.doorWidth).toBe(32);
    expect(updated.doorFromSouth).toBe(8);
    expect(updated.gbWidth).toBe(18);
    expect(updated.gbCols).toBe(3);
    // Unselected west window retains its original default width (24")
    expect(updated.winWidth).toBe(24);
  });
});

describe('Phase 4 N-gon perimeterVerticesIn scan validation & RoomModelV2 mapping', () => {
  const baseRoom = createRoomConfig();

  it('validates 6-corner L-shaped v2 scan perimeter, preserves loopClosureErrorIn/tapeCalibrated, and derives rawBoundsIn', () => {
    const rawLScan = {
      schemaVersion: 2,
      scanId: 'scan_l_alcove_01',
      sourceMode: ScanSourceMode.ARCORE_DEPTH_FUSED,
      deviceModel: 'Pixel 10a',
      loopClosureErrorIn: 1.36,
      tapeCalibrated: true,
      roomDimsIn: { width: 210, length: 192, ceilingH: 108, kneeWallH: null },
      // Shifted by (-20, +15) to verify minX=0, minZ=0 normalization + 0.1" rounding
      perimeterVerticesIn: [
        { xIn: -20.04, zIn: 15.02 },
        { xIn: 190.02, zIn: 15.02 },
        { xIn: 190.02, zIn: 111.02 },
        { xIn: 88.02, zIn: 111.02 },
        { xIn: 88.02, zIn: 207.02 },
        { xIn: -20.04, zIn: 207.02 },
      ],
      walls: [
        { wallId: 'wall-0', wallWidthIn: 210, wallHeightIn: 108, features: [] },
        { wallId: 'wall-1', wallWidthIn: 96, wallHeightIn: 108, features: [] },
        { wallId: 'wall-2', wallWidthIn: 102, wallHeightIn: 108, features: [] },
        { wallId: 'wall-3', wallWidthIn: 96, wallHeightIn: 108, features: [] },
        { wallId: 'wall-4', wallWidthIn: 108, wallHeightIn: 108, features: [] },
        { wallId: 'wall-5', wallWidthIn: 192, wallHeightIn: 108, features: [] },
      ],
    };

    const bundle = validateAndClampRoomScan(rawLScan, baseRoom);
    expect(bundle.schemaVersion).toBe(2);
    expect(bundle.walls).toHaveLength(6);
    expect(bundle.loopClosureErrorIn).toBe(1.4);
    expect(bundle.tapeCalibrated).toBe(true);
    expect(bundle.perimeterVerticesIn).toEqual([
      { xIn: 0, zIn: 0 },
      { xIn: 210.1, zIn: 0 },
      { xIn: 210.1, zIn: 96 },
      { xIn: 108.1, zIn: 96 },
      { xIn: 108.1, zIn: 192 },
      { xIn: 0, zIn: 192 },
    ]);
    // rawBoundsIn preserves full >160" living room width without legacy bedroom clamping
    expect(bundle.rawBoundsIn).toEqual({
      width: 210.1,
      length: 192,
      ceilingH: 108,
      kneeWallH: null,
    });
  });

  it('rejects degenerate, collinear, too-short-edge, or invalid-count perimeterVerticesIn payloads', () => {
    // Collinear (zero area)
    expect(() =>
      validateAndClampRoomScan(
        {
          schemaVersion: 2,
          perimeterVerticesIn: [
            { xIn: 0, zIn: 0 },
            { xIn: 60, zIn: 0 },
            { xIn: 120, zIn: 0 },
          ],
          walls: [{ wallId: WallId.NORTH, wallWidthIn: 120, wallHeightIn: 96, features: [] }],
        },
        baseRoom
      )
    ).toThrow(/degenerate|collinear/i);

    // Fewer than 3 vertices
    expect(() =>
      validateAndClampRoomScan(
        {
          schemaVersion: 2,
          perimeterVerticesIn: [
            { xIn: 0, zIn: 0 },
            { xIn: 100, zIn: 0 },
          ],
          walls: [{ wallId: WallId.NORTH, wallWidthIn: 100, wallHeightIn: 96, features: [] }],
        },
        baseRoom
      )
    ).toThrow(/3 and 16/i);

    // Edge shorter than 6"
    expect(() =>
      validateAndClampRoomScan(
        {
          schemaVersion: 2,
          perimeterVerticesIn: [
            { xIn: 0, zIn: 0 },
            { xIn: 100, zIn: 0 },
            { xIn: 100, zIn: 100 },
            { xIn: 3, zIn: 100 },
            { xIn: 0, zIn: 100 },
          ],
          walls: [{ wallId: WallId.NORTH, wallWidthIn: 100, wallHeightIn: 96, features: [] }],
        },
        baseRoom
      )
    ).toThrow(/shorter than/i);
  });

  it('applies a 6-corner L-shaped scan onto a rectangular RoomModelV2 and clamps furniture inside the L', () => {
    const deskDef = getCatalogItemByType(FurnitureType.DESK);
    const lampDef = getCatalogItemByType(FurnitureType.LAMP);
    if (!deskDef || !lampDef) {
      throw new Error('Missing catalog items');
    }

    // Start with a large rectangular room with a desk sitting at (160, 150) — inside the future L-notch!
    const currentRoom = createRoomFromPreset(RoomType.LIVING_ROOM, {
      id: 'room-living',
      floorId: 'floor-main',
      widthIn: 200,
      lengthIn: 200,
      wallColor: '#e2e8f0',
      furniture: [
        createFurnitureItem(deskDef, { x: 160, z: 150, angle: 0 }),
        createFurnitureItem(lampDef, { x: 30, z: 30, angle: 0 }),
      ],
    });

    const bundle = validateAndClampRoomScan(
      {
        schemaVersion: 2,
        scanId: 'scan_l_room',
        tapeCalibrated: true,
        loopClosureErrorIn: 0.8,
        roomDimsIn: { ceilingH: 104, kneeWallH: null },
        perimeterVerticesIn: [
          { xIn: 0, zIn: 0 },
          { xIn: 180, zIn: 0 },
          { xIn: 180, zIn: 90 },
          { xIn: 90, zIn: 90 },
          { xIn: 90, zIn: 180 },
          { xIn: 0, zIn: 180 },
        ],
        walls: [],
      },
      currentRoom.legacyRoomConfig
    );

    const { nextRoomV2, legacyRoomPatch } = applyScanBundleToRoomV2(bundle, currentRoom);

    expect(nextRoomV2.perimeter.vertices).toHaveLength(6);
    expect(nextRoomV2.perimeter.isOrthogonalLocked).toBe(true);
    expect(nextRoomV2.wallSegments.map((s) => s.wallId)).toEqual([
      'wall-0',
      'wall-1',
      'wall-2',
      'wall-3',
      'wall-4',
      'wall-5',
    ]);
    // Preserves wall finish colors from existing rectangular segments
    expect(nextRoomV2.wallSegments[0].finishColor).toBe('#e2e8f0');
    expect(nextRoomV2.ceilingProfile.mode).toBe(CeilingMode.FLAT);
    expect(nextRoomV2.ceilingProfile.ceilingHIn).toBe(104);
    expect(legacyRoomPatch.ceilingH).toBe(104);

    // Every furniture item (including the desk formerly in the L-notch) is now inside the 6-corner L!
    for (const item of nextRoomV2.furniture) {
      expect(isPointInPolygon2d({ x: item.x, z: item.z }, nextRoomV2.perimeter.vertices)).toBe(
        true
      );
    }
    const clampedDesk = nextRoomV2.furniture.find((i) => i.type === FurnitureType.DESK);
    expect(clampedDesk).toBeDefined();
    expect((clampedDesk?.x ?? 999) <= 90 || (clampedDesk?.z ?? 999) <= 90).toBe(true);
  });

  it('sanitizes sampled wall colors, WebP swatches, and maps accepted materials onto RoomModelV2 & legacyRoomPatch', () => {
    const webpBytes = new Uint8Array(24);
    webpBytes.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
    webpBytes.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP
    const validWebpBase64 = Buffer.from(webpBytes).toString('base64');
    const invalidBytesBase64 = Buffer.from('not-a-webp-header-payload').toString('base64');

    const baseRoomV2 = createRoomFromPreset(RoomType.BEDROOM, {
      id: 'room-1',
      floorId: 'floor-1',
    });

    const bundle = validateAndClampRoomScan(
      {
        schemaVersion: 2,
        scanId: 'scan_colors_01',
        roomDimsIn: { width: 112, length: 170, ceilingH: 96, kneeWallH: 60 },
        walls: [
          {
            wallId: WallId.NORTH,
            wallWidthIn: 170,
            wallHeightIn: 96,
            sampledWallColorHex: '#DCE7DF',
            sampledTrimColorHex: '#F9FAFB',
            estimatedRoughness: 0.84,
            colorConfidence: 0.92,
            features: [],
          },
          {
            wallId: WallId.EAST,
            wallWidthIn: 112,
            wallHeightIn: 96,
            sampledWallColorHex: '#8FB7D1',
            estimatedRoughness: 0.8,
            colorConfidence: 0.88,
            features: [],
          },
        ],
        sampledMaterials: [
          {
            id: 'mat-scanned-north',
            name: 'Sampled Sage Wall',
            category: MaterialCategory.WALL_PAINT,
            baseColorHex: '#dce7df',
            roughness: 0.84,
            targetWallId: WallId.NORTH,
            inlineWebpBase64: validWebpBase64,
          },
          {
            id: 'mat-scanned-carpet',
            name: 'Sampled Warm Carpet',
            category: MaterialCategory.CARPET,
            baseColorHex: '#d5c9b8',
            roughness: 0.93,
            targetWallId: 'floor',
            inlineWebpBase64: invalidBytesBase64, // rejected safely to null
          },
        ],
      },
      baseRoomV2.legacyRoomConfig
    );

    expect(bundle.walls[0].sampledWallColorHex).toBe('#dce7df');
    expect(bundle.walls[0].sampledTrimColorHex).toBe('#f9fafb');
    expect(bundle.walls[0].estimatedRoughness).toBe(0.84);
    expect(bundle.walls[0].colorConfidence).toBe(0.92);
    expect(bundle.sampledMaterials).toHaveLength(2);
    expect(bundle.sampledMaterials[0].inlineWebpBase64).toBe(validWebpBase64);
    expect(bundle.sampledMaterials[1].inlineWebpBase64).toBeNull();

    const { nextRoomV2, legacyRoomPatch } = applyScanBundleToRoomV2(bundle, baseRoomV2);
    expect(legacyRoomPatch.northWallColor).toBe('#dce7df');
    expect(legacyRoomPatch.eastWallColor).toBe('#8fb7d1');

    const northSeg = nextRoomV2.wallSegments.find((s) => s.wallId === WallId.NORTH);
    expect(northSeg?.materialRef).toBe('mat-scanned-north');
    expect(northSeg?.finishColor).toBe('#dce7df');
    expect(nextRoomV2.floorFinish?.materialRef).toBe('mat-scanned-carpet');
    expect(nextRoomV2.floorFinish?.baseColorHex).toBe('#d5c9b8');
    expect(nextRoomV2.floorFinish?.flooringKind).toBe(FlooringKind.CARPET);

    // When includeColorsAndMaterials is false, wall colors & floorFinish remain untouched
    const withoutColors = applyScanBundleToRoomV2(bundle, baseRoomV2, null, true, false);
    expect(withoutColors.legacyRoomPatch.northWallColor).toBeUndefined();
    expect(withoutColors.nextRoomV2.floorFinish?.materialRef).toBeUndefined();
  });
});
