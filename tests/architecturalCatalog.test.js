import { describe, expect, it } from 'vitest';
import {
  addWallSegmentFeature,
  DEFAULT_ROOM_ARCHITECTURAL_CONFIG,
  MAX_FEATURES_PER_WALL_SEGMENT,
  removeWallSegmentFeature,
  sanitizeExtendedFloorFinish,
  sanitizeRoomArchitecturalConfig,
  updateWallSegmentFeature,
} from '../src/domain/architecturalCatalog.js';
import {
  DoorPanelStyle,
  DoorStyle,
  FlooringKind,
  RoomType,
  ScanFeatureKind,
  TrimProfile,
  ValanceStyle,
  WallId,
  WindowStyle,
  WindowTreatment,
} from '../src/domain/enums.js';
import {
  buildFirestoreRoomV2Payload,
  createRoomFromPreset,
  parseFirestoreRoomV2Doc,
} from '../src/domain/houseModel.js';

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

describe('architecturalCatalog flooring, doors/windows/bookcase/trim, wall features, and Firestore parity', () => {
  it('sanitizes extended floorFinish plank/tile dimensions, grout hex, and lay angle', () => {
    const clean = sanitizeExtendedFloorFinish({
      materialId: 'mat-natural-white-oak',
      baseColorHex: '#CBB08A',
      roughness: 0.62,
      flooringKind: FlooringKind.HERRINGBONE,
      plankWidthIn: 4.5,
      tileWidthIn: 16,
      tileLengthIn: 32,
      groutColorHex: '#94A3B8',
      layAngleDeg: 45,
    });
    expect(clean).toEqual({
      materialId: 'mat-natural-white-oak',
      materialRef: 'mat-natural-white-oak',
      baseColorHex: '#cbb08a',
      roughness: 0.62,
      flooringKind: FlooringKind.HERRINGBONE,
      plankWidthIn: 4.5,
      tileWidthIn: 16,
      tileLengthIn: 32,
      groutColorHex: '#94a3b8',
      layAngleDeg: 45,
    });

    // Out-of-range dimensions and unsupported lay angles clamp cleanly
    const clamped = sanitizeExtendedFloorFinish({
      baseColorHex: 'bad',
      plankWidthIn: 0.5,
      tileWidthIn: 999,
      tileLengthIn: 1,
      groutColorHex: 'invalid',
      layAngleDeg: 33,
    });
    expect(clamped?.plankWidthIn).toBe(2.25);
    expect(clamped?.tileWidthIn).toBe(36);
    expect(clamped?.tileLengthIn).toBe(4);
    expect(clamped?.groutColorHex).toBe('#cbd5e1');
    expect(clamped?.layAngleDeg).toBe(0);
  });

  it('sanitizes RoomArchitecturalConfig while preserving default closet monster easter egg and scalloped valance', () => {
    const defaults = sanitizeRoomArchitecturalConfig(null);
    expect(defaults).toEqual(DEFAULT_ROOM_ARCHITECTURAL_CONFIG);
    expect(defaults.doors.closetEasterEggEnabled).toBe(true);
    expect(defaults.bookcase.valanceStyle).toBe(ValanceStyle.SCALLOPED);

    const custom = sanitizeRoomArchitecturalConfig({
      doors: {
        entryDoorStyle: DoorStyle.BARN,
        entryPanelStyle: DoorPanelStyle.FRENCH_GRID,
        closetDoorStyle: DoorStyle.BIFOLD,
        closetPanelStyle: DoorPanelStyle.FLUSH,
        casingProfile: TrimProfile.SHAKER,
        closetEasterEggEnabled: false,
      },
      windows: {
        style: WindowStyle.CASEMENT,
        muntinCols: 12,
        muntinRows: 0,
        treatment: WindowTreatment.CURTAINS,
        sillApron: false,
      },
      bookcase: {
        shelfCount: 6,
        bayCols: 3,
        baseCabinetDoors: true,
        valanceStyle: ValanceStyle.FLAT,
      },
      trim: {
        baseboardProfile: TrimProfile.CROWN,
        baseboardHeightIn: 18,
        crownMoldingEnabled: true,
        wainscotingEnabled: true,
      },
    });
    expect(custom.doors.entryDoorStyle).toBe(DoorStyle.BARN);
    expect(custom.doors.closetEasterEggEnabled).toBe(false);
    expect(custom.windows.muntinCols).toBe(8);
    expect(custom.windows.muntinRows).toBe(1);
    expect(custom.windows.treatment).toBe(WindowTreatment.CURTAINS);
    expect(custom.bookcase.shelfCount).toBe(6);
    expect(custom.bookcase.bayCols).toBe(3);
    expect(custom.bookcase.baseCabinetDoors).toBe(true);
    expect(custom.trim.baseboardHeightIn).toBe(10);
    expect(custom.trim.crownMoldingEnabled).toBe(true);
    expect(custom.trim.wainscotingEnabled).toBe(true);
  });

  it('adds, updates, removes, and caps multi-feature WallFeatureSpec entries on wallSegments', () => {
    const room = createRoomFromPreset(RoomType.LIVING_ROOM, { id: 'room-lr', floorId: 'floor-1' });

    const { wallSegments: afterAdd1, added: win1 } = addWallSegmentFeature(
      room.wallSegments,
      WallId.WEST,
      {
        kind: ScanFeatureKind.WINDOW,
        label: 'Left Casement',
        offsetIn: 24,
        widthIn: 36,
        heightIn: 54,
        sillIn: 28,
        windowStyle: WindowStyle.CASEMENT,
        treatment: WindowTreatment.BLINDS,
      }
    );
    expect(win1).not.toBeNull();
    const { wallSegments: afterAdd2, added: win2 } = addWallSegmentFeature(afterAdd1, WallId.WEST, {
      kind: ScanFeatureKind.WINDOW,
      label: 'Right Casement',
      offsetIn: 100,
      widthIn: 36,
      heightIn: 54,
      sillIn: 28,
      windowStyle: WindowStyle.CASEMENT,
    });
    expect(win2).not.toBeNull();

    const westAfterAdds = afterAdd2.find((s) => s.wallId === WallId.WEST);
    expect(westAfterAdds?.features).toHaveLength(2);

    const { wallSegments: afterUpdate, updated } = updateWallSegmentFeature(
      afterAdd2,
      WallId.WEST,
      win1?.id ?? '',
      { widthIn: 42, treatment: WindowTreatment.CURTAINS }
    );
    expect(updated?.widthIn).toBe(42);
    expect(updated?.treatment).toBe(WindowTreatment.CURTAINS);

    const { wallSegments: afterRemove, removed } = removeWallSegmentFeature(
      afterUpdate,
      WallId.WEST,
      win2?.id ?? ''
    );
    expect(removed).toBe(true);
    expect(afterRemove.find((s) => s.wallId === WallId.WEST)?.features).toHaveLength(1);

    // Enforces MAX_FEATURES_PER_WALL_SEGMENT cap (16)
    let segments = room.wallSegments;
    for (let i = 0; i < MAX_FEATURES_PER_WALL_SEGMENT + 5; i += 1) {
      segments = addWallSegmentFeature(segments, WallId.NORTH, {
        kind: ScanFeatureKind.WINDOW,
        offsetIn: i * 10,
      }).wallSegments;
    }
    expect(segments.find((s) => s.wallId === WallId.NORTH)?.features).toHaveLength(
      MAX_FEATURES_PER_WALL_SEGMENT
    );
  });

  it('round-trips RoomArchitecturalConfig, extended floorFinish, and wall features cleanly within firestore.rules isValidRoom limits', () => {
    const ts = { _type: 'serverTimestamp' };
    const room = createRoomFromPreset(RoomType.KITCHEN, {
      id: 'room-kitchen',
      floorId: 'floor-main',
    });
    room.floorFinish = sanitizeExtendedFloorFinish({
      materialId: 'mat-slate-ceramic-tile',
      baseColorHex: '#64748b',
      roughness: 0.48,
      flooringKind: FlooringKind.TILE,
      tileWidthIn: 12,
      tileLengthIn: 24,
      groutColorHex: '#e2e8f0',
      layAngleDeg: 90,
    });
    room.architecturalConfig = sanitizeRoomArchitecturalConfig({
      doors: { entryDoorStyle: DoorStyle.ARCHWAY, closetEasterEggEnabled: false },
      windows: { style: WindowStyle.BAY, treatment: WindowTreatment.ROLLER_SHADE },
      bookcase: { shelfCount: 4, bayCols: 2, baseCabinetDoors: true },
      trim: { crownMoldingEnabled: true, wainscotingEnabled: true, baseboardHeightIn: 6 },
    });
    room.wallSegments = addWallSegmentFeature(room.wallSegments, WallId.NORTH, {
      kind: ScanFeatureKind.DOOR,
      label: 'Pantry Barn Door',
      doorStyle: DoorStyle.BARN,
      offsetIn: 40,
      widthIn: 36,
      heightIn: 80,
    }).wallSegments;

    const payload = buildFirestoreRoomV2Payload(room, 'uid-owner', ts, true);
    expect(hasUndefinedValue(payload)).toBe(false);
    for (const key of Object.keys(payload)) {
      expect(ALLOWED_ROOM_KEYS.has(key)).toBe(true);
    }
    expect(Object.keys(/** @type {object} */ (payload.ceilingProfile)).length).toBeLessThanOrEqual(
      32
    );
    expect(Object.keys(/** @type {object} */ (payload.floorFinish)).length).toBeLessThanOrEqual(32);

    const parsed = parseFirestoreRoomV2Doc('room-kitchen', payload);
    expect(parsed).not.toBeNull();
    if (!parsed) {
      throw new Error('Expected parsed room');
    }
    expect(parsed.floorFinish?.flooringKind).toBe(FlooringKind.TILE);
    expect(parsed.floorFinish?.tileLengthIn).toBe(24);
    expect(parsed.floorFinish?.layAngleDeg).toBe(90);
    expect(parsed.architecturalConfig?.doors.entryDoorStyle).toBe(DoorStyle.ARCHWAY);
    expect(parsed.architecturalConfig?.windows.style).toBe(WindowStyle.BAY);
    expect(parsed.architecturalConfig?.trim.crownMoldingEnabled).toBe(true);
    const northSeg = parsed.wallSegments.find((s) => s.wallId === WallId.NORTH);
    expect(northSeg?.features).toHaveLength(1);
    expect(northSeg?.features?.[0].doorStyle).toBe(DoorStyle.BARN);
  });
});
