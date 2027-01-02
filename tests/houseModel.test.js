import { describe, expect, it } from 'vitest';
import { CeilingMode, FurnitureType, RoomType, WallId } from '../src/domain/enums.js';
import {
  createFurnitureItem,
  createPhotoLayoutItems,
  getCatalogItemByType,
} from '../src/domain/furnitureCatalog.js';
import {
  buildFirestoreFloorPayload,
  buildFirestoreRoomV2Payload,
  computeRoomFloorSpaceAabb,
  createFloorLevel,
  createRoomFromPreset,
  deserializeHouseEnvelope,
  isOrthogonalPolygon,
  legacyRoomConfigToRoomV2,
  MAX_FURNITURE_PER_ROOM,
  MAX_OPENINGS_PER_FLOOR,
  MAX_WALL_SEGMENTS_PER_ROOM,
  migrateV1LayoutToHouse,
  parseFirestoreFloorDoc,
  parseFirestoreRoomV2Doc,
  rebuildNGonWallSegments,
  ROOM_TYPE_PRESETS,
  roomV2ToLegacyRoomConfig,
  serializeHouseEnvelopeV2,
} from '../src/domain/houseModel.js';
import { serializeLayout } from '../src/domain/layoutSerializer.js';
import { createRoomConfig } from '../src/domain/roomConfig.js';

const ALLOWED_FLOOR_KEYS = new Set([
  'name',
  'levelIndex',
  'elevationIn',
  'defaultCeilingHeightIn',
  'floorThicknessIn',
  'openings',
  'createdAt',
  'updatedAt',
]);

const ALLOWED_ROOM_KEYS = new Set([
  'floorId',
  'name',
  'roomType',
  'floorTransform',
  'perimeter',
  'ceilingProfile',
  'wallSegments',
  'floorFinish',
  'furniture',
  'legacyRoomConfig',
  'updatedByUid',
  'createdAt',
  'updatedAt',
]);

/**
 * Recursively checks that an object contains zero `undefined` values (required by Firestore).
 * @param {unknown} value
 * @returns {boolean}
 */
function hasUndefinedValue(value) {
  if (value === undefined) {
    return true;
  }
  if (value === null || typeof value !== 'object') {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some((entry) => hasUndefinedValue(entry));
  }
  return Object.values(value).some((entry) => hasUndefinedValue(entry));
}

/**
 * Returns true if two XZ bounding boxes strictly overlap in interior area.
 * @param {{ minX: number, maxX: number, minZ: number, maxZ: number }} a
 * @param {{ minX: number, maxX: number, minZ: number, maxZ: number }} b
 * @returns {boolean}
 */
function aabbsOverlap(a, b) {
  return a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
}

describe('houseModel presets, v1<->v2 migration, and firestore.rules parity', () => {
  it('defines presets for every RoomType and auto-places new rooms without overlapping existing rooms', () => {
    for (const roomType of Object.values(RoomType)) {
      const preset = ROOM_TYPE_PRESETS[roomType];
      expect(preset).toBeDefined();
      expect(preset.widthIn).toBeGreaterThanOrEqual(48);
      expect(preset.lengthIn).toBeGreaterThanOrEqual(72);
      expect(preset.ceilingHIn).toBeGreaterThanOrEqual(80);
    }

    const room1 = createRoomFromPreset(RoomType.BEDROOM, {
      id: 'room-1',
      floorId: 'floor-1',
      includeStarterFurniture: true,
    });
    expect(room1.ceilingProfile.mode).toBe(CeilingMode.KNEE_WALL_SLOPE);
    expect(room1.furniture.length).toBeGreaterThan(0);

    // Rotated second room on the same floor
    const room2 = createRoomFromPreset(RoomType.HALLWAY, {
      id: 'room-2',
      floorId: 'floor-1',
      floorTransform: { originXIn: 140, originZIn: 10, rotationDeg: 90 },
    });

    // Third room auto-placed next to room1 + room2
    const room3 = createRoomFromPreset(RoomType.LIVING_ROOM, {
      id: 'room-3',
      floorId: 'floor-1',
      existingRooms: [room1, room2],
      includeStarterFurniture: true,
    });
    expect(room3.ceilingProfile.mode).toBe(CeilingMode.FLAT);
    expect(room3.furniture.length).toBeGreaterThan(0);

    const box1 = computeRoomFloorSpaceAabb(room1);
    const box2 = computeRoomFloorSpaceAabb(room2);
    const box3 = computeRoomFloorSpaceAabb(room3);
    expect(aabbsOverlap(box3, box1)).toBe(false);
    expect(aabbsOverlap(box3, box2)).toBe(false);
  });

  it('losslessly round-trips legacy RoomConfig <-> RoomModelV2', () => {
    const customCfg = createRoomConfig({
      width: 124,
      length: 180,
      ceilingH: 102,
      kneeWallH: 64,
      slopeRun: 48,
      winWidth: 32,
      doorWidth: 34,
      northWallColor: '#f1f5f9',
      eastWallColor: '#a8d5ee',
      westWallColor: '#fde68a',
      southWallColor: '',
    });
    const furniture = createPhotoLayoutItems();

    const roomV2 = legacyRoomConfigToRoomV2(customCfg, furniture, {
      id: 'room-main',
      floorId: 'floor-main',
      name: 'Kids Bedroom',
      roomType: RoomType.BEDROOM,
    });

    expect(roomV2.perimeter.vertices).toEqual([
      { xIn: 0, zIn: 0 },
      { xIn: 124, zIn: 0 },
      { xIn: 124, zIn: 180 },
      { xIn: 0, zIn: 180 },
    ]);
    expect(roomV2.ceilingProfile).toEqual({
      mode: CeilingMode.KNEE_WALL_SLOPE,
      ceilingHIn: 102,
      kneeWallHIn: 64,
      slopeRunIn: 48,
      slopeWallId: WallId.SOUTH,
    });

    const roundTripped = roomV2ToLegacyRoomConfig(roomV2);
    expect(roundTripped).toEqual(customCfg);
  });

  it('auto-detects and loads legacy v1 single-room JSON and v2 whole-house JSON envelopes', () => {
    const cfg = createRoomConfig({ width: 112, length: 172, eastWallColor: '#bae6fd' });
    const items = createPhotoLayoutItems();
    const v1Json = serializeLayout(cfg, items, ['#bae6fd', '#fef08a']);

    const fromV1 = deserializeHouseEnvelope(v1Json);
    expect(fromV1.ok).toBe(true);
    if (!fromV1.ok) {
      throw new Error(fromV1.error);
    }
    expect(fromV1.sourceVersion).toBe(1);
    expect(fromV1.house.schemaVersion).toBe(2);
    expect(fromV1.house.floorOrder).toEqual(['floor-main']);
    const migratedRoom = fromV1.house.rooms['room-main'];
    expect(migratedRoom).toBeDefined();
    expect(roomV2ToLegacyRoomConfig(migratedRoom)).toEqual(cfg);
    expect(migratedRoom.furniture).toHaveLength(items.length);
    expect(fromV1.house.savedColors).toEqual(['#bae6fd', '#fef08a']);

    // Add a second floor + living room + doorway opening and round-trip v2 envelope
    const house = migrateV1LayoutToHouse(v1Json, { houseName: 'Clodi Residence' });
    const livingRoom = createRoomFromPreset(RoomType.LIVING_ROOM, {
      id: 'room-living',
      floorId: 'floor-main',
      name: 'Living Room',
      existingRooms: [house.rooms['room-main']],
    });
    house.rooms[livingRoom.id] = livingRoom;
    house.floors['floor-main'].openings.push({
      id: 'open-1',
      sideA: {
        roomId: 'room-main',
        wallId: WallId.NORTH,
        featureId: 'entry_door',
        offsetIn: 120,
        widthIn: 30,
      },
      sideB: {
        roomId: 'room-living',
        wallId: WallId.SOUTH,
        featureId: 'entry_door',
        offsetIn: 48,
        widthIn: 30,
      },
      sharedWallThicknessIn: 4.5,
    });

    const v2Json = serializeHouseEnvelopeV2(house);
    const fromV2 = deserializeHouseEnvelope(v2Json);
    expect(fromV2.ok).toBe(true);
    if (!fromV2.ok) {
      throw new Error(fromV2.error);
    }
    expect(fromV2.sourceVersion).toBe(2);
    expect(fromV2.house.name).toBe('Clodi Residence');
    expect(Object.keys(fromV2.house.rooms).sort()).toEqual(['room-living', 'room-main']);
    expect(fromV2.house.floors['floor-main'].openings).toHaveLength(1);
    expect(fromV2.house.floors['floor-main'].openings[0].sideB.roomId).toBe('room-living');

    // Rejects invalid / empty JSON safely
    expect(deserializeHouseEnvelope('').ok).toBe(false);
    expect(deserializeHouseEnvelope('{not valid').ok).toBe(false);
    expect(deserializeHouseEnvelope('[]').ok).toBe(false);
  });

  it('builds and parses Firestore floor and room v2 payloads strictly respecting firestore.rules', () => {
    const sentinelTs = { _type: 'serverTimestamp' };
    const manyOpenings = Array.from({ length: 80 }, (_, idx) => ({
      id: `open-${idx}`,
      sideA: { roomId: 'room-a', wallId: WallId.NORTH, featureId: 'd1', offsetIn: 10, widthIn: 30 },
      sideB: { roomId: 'room-b', wallId: WallId.SOUTH, featureId: 'd2', offsetIn: 10, widthIn: 30 },
      sharedWallThicknessIn: 4.5,
    }));

    const floor = createFloorLevel({
      id: 'floor-upper',
      name: '  Upper Floor \u0007 ',
      levelIndex: 2.7,
      elevationIn: 106,
      defaultCeilingHeightIn: 96,
      floorThicknessIn: 10,
      openings: manyOpenings,
    });

    const floorCreate = buildFirestoreFloorPayload(floor, sentinelTs, true);
    expect(hasUndefinedValue(floorCreate)).toBe(false);
    for (const key of Object.keys(floorCreate)) {
      expect(ALLOWED_FLOOR_KEYS.has(key)).toBe(true);
    }
    expect(floorCreate.createdAt).toBe(sentinelTs);
    expect(floorCreate.updatedAt).toBe(sentinelTs);
    expect(Number.isInteger(floorCreate.levelIndex)).toBe(true);
    expect(/** @type {unknown[]} */ (floorCreate.openings).length).toBe(MAX_OPENINGS_PER_FLOOR);

    const floorUpdate = buildFirestoreFloorPayload(floor, sentinelTs, false);
    expect('createdAt' in floorUpdate).toBe(false);
    expect(floorUpdate.updatedAt).toBe(sentinelTs);

    const parsedFloor = parseFirestoreFloorDoc('floor-upper', floorCreate);
    expect(parsedFloor).not.toBeNull();
    expect(parsedFloor?.name).toBe('Upper Floor');
    expect(parsedFloor?.openings.length).toBe(MAX_OPENINGS_PER_FLOOR);

    // Room v2 payload respects hasOnly keys, <= 32 map-key caps, <= 24 wallSegments, <= 200 furniture
    const lampDef = getCatalogItemByType(FurnitureType.LAMP);
    if (!lampDef) {
      throw new Error('Missing lamp catalog item');
    }
    const excessFurniture = Array.from({ length: 225 }, (_, i) =>
      createFurnitureItem(lampDef, { x: 20 + (i % 60), z: 20 + (i % 80), angle: 0 })
    );
    const excessSegments = Array.from({ length: 30 }, (_, i) => ({
      id: `seg-${i}`,
      wallId: `wall-${i}`,
      startVertexIdx: i % 4,
      endVertexIdx: (i + 1) % 4,
      thicknessIn: 4.5,
      finishColor: '#ffffff',
      materialId: null,
      isExterior: false,
    }));

    const room = createRoomFromPreset(RoomType.OFFICE, {
      id: 'room-office',
      floorId: 'floor-upper',
      name: 'Study / Office',
    });
    room.furniture = excessFurniture;
    room.wallSegments = excessSegments;

    const roomPayload = buildFirestoreRoomV2Payload(room, 'uid-owner', sentinelTs, true);
    expect(hasUndefinedValue(roomPayload)).toBe(false);
    for (const key of Object.keys(roomPayload)) {
      expect(ALLOWED_ROOM_KEYS.has(key)).toBe(true);
    }
    expect(
      Object.keys(/** @type {object} */ (roomPayload.floorTransform)).length
    ).toBeLessThanOrEqual(32);
    expect(Object.keys(/** @type {object} */ (roomPayload.perimeter)).length).toBeLessThanOrEqual(
      32
    );
    expect(
      Object.keys(/** @type {object} */ (roomPayload.ceilingProfile)).length
    ).toBeLessThanOrEqual(32);
    expect(Object.keys(/** @type {object} */ (roomPayload.floorFinish)).length).toBeLessThanOrEqual(
      32
    );
    expect(/** @type {unknown[]} */ (roomPayload.wallSegments).length).toBe(
      MAX_WALL_SEGMENTS_PER_ROOM
    );
    expect(/** @type {unknown[]} */ (roomPayload.furniture).length).toBe(MAX_FURNITURE_PER_ROOM);
    expect(roomPayload.updatedByUid).toBe('uid-owner');

    const roomUpdate = buildFirestoreRoomV2Payload(room, 'uid-owner', sentinelTs, false);
    expect('createdAt' in roomUpdate).toBe(false);

    // Parses both full v2 docs and legacy Phase 2 room docs seamlessly
    const parsedV2 = parseFirestoreRoomV2Doc('room-office', roomPayload);
    expect(parsedV2).not.toBeNull();
    expect(parsedV2?.roomType).toBe(RoomType.OFFICE);
    expect(parsedV2?.furniture.length).toBe(MAX_FURNITURE_PER_ROOM);

    const legacyPhase2Doc = {
      floorId: 'floor-main',
      name: 'Legacy Bedroom',
      roomType: 'bedroom',
      legacyRoomConfig: { width: 108, length: 168, ceilingH: 96, kneeWallH: 60 },
      furniture: [],
      updatedByUid: 'uid-owner',
    };
    const hydratedLegacy = parseFirestoreRoomV2Doc('room-main', legacyPhase2Doc);
    expect(hydratedLegacy).not.toBeNull();
    expect(hydratedLegacy?.perimeter.vertices).toHaveLength(4);
    expect(hydratedLegacy?.wallSegments).toHaveLength(4);
    expect(hydratedLegacy?.ceilingProfile.mode).toBe(CeilingMode.KNEE_WALL_SLOPE);
  });

  it('detects orthogonal vs oblique N-gons and rebuilds N-gon wallSegments preserving finishes', () => {
    const lShape = [
      { xIn: 0, zIn: 0 },
      { xIn: 140, zIn: 0 },
      { xIn: 140, zIn: 70 },
      { xIn: 70, zIn: 70 },
      { xIn: 70, zIn: 140 },
      { xIn: 0, zIn: 140 },
    ];
    const bayWindow = [
      { xIn: 0, zIn: 0 },
      { xIn: 100, zIn: 0 },
      { xIn: 140, zIn: 40 },
      { xIn: 140, zIn: 120 },
      { xIn: 0, zIn: 120 },
    ];
    expect(isOrthogonalPolygon(lShape)).toBe(true);
    expect(isOrthogonalPolygon(bayWindow)).toBe(false);

    const existing = createRoomFromPreset(RoomType.OFFICE, { wallColor: '#dbeafe' }).wallSegments;
    const rebuilt = rebuildNGonWallSegments(lShape, existing);
    expect(rebuilt).toHaveLength(6);
    expect(rebuilt.map((s) => s.wallId)).toEqual([
      'wall-0',
      'wall-1',
      'wall-2',
      'wall-3',
      'wall-4',
      'wall-5',
    ]);
    expect(rebuilt[0].finishColor).toBe('#dbeafe');
    expect(rebuilt[5].startVertexIdx).toBe(5);
    expect(rebuilt[5].endVertexIdx).toBe(0);
  });
});
