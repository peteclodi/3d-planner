import { describe, expect, it } from 'vitest';
import { DoorHinge, DoorSwingDirection, FurnitureType, WallId } from '../src/domain/enums.js';
import {
  clamp,
  clampItemToRoomBounds,
  clampPositionToRoom,
  computeCeilingHeightAtX,
  computeDoorSwingGeometry,
  computeItemBounds,
  computeMaxDoorOpenAngleRad,
  computeObbOverlapMtv,
  computeRoomDoorOpenAngles,
  DOOR_AJAR_RAD,
  DOOR_MONSTER_OPEN_RAD,
  formatDecimalFeet,
  normalizeAngleDeg,
  NORTH_RADIATOR_LOUVER_PROJECTION,
  resolveSolidPlacement,
  snapValue,
  SOUTH_BASEBOARD_DEPTH,
} from '../src/domain/geometryMath.js';
import { createPhotoLayoutItems } from '../src/domain/furnitureCatalog.js';
import { DEFAULT_ROOM_CONFIG } from '../src/domain/roomConfig.js';

describe('geometryMath', () => {
  it('clamps numeric values to bounds', () => {
    expect(clamp(5, 1, 10)).toBe(5);
    expect(clamp(-2, 1, 10)).toBe(1);
    expect(clamp(99, 1, 10)).toBe(10);
  });

  it('snaps values when step is positive and leaves untouched when 0', () => {
    expect(snapValue(12.4, 1)).toBe(12);
    expect(snapValue(12.6, 1)).toBe(13);
    expect(snapValue(14, 6)).toBe(12);
    expect(snapValue(15, 6)).toBe(18);
    expect(snapValue(12.34, 0)).toBeCloseTo(12.34);
  });

  it('normalizes angles into [0, 359]', () => {
    expect(normalizeAngleDeg(0)).toBe(0);
    expect(normalizeAngleDeg(360)).toBe(0);
    expect(normalizeAngleDeg(-25)).toBe(335);
    expect(normalizeAngleDeg(450)).toBe(90);
    expect(normalizeAngleDeg(359.6)).toBe(0);
  });

  it('computes sloped ceiling height accurately along X', () => {
    expect(computeCeilingHeightAtX(0, DEFAULT_ROOM_CONFIG)).toBe(60);
    expect(computeCeilingHeightAtX(27, DEFAULT_ROOM_CONFIG)).toBe(78);
    expect(computeCeilingHeightAtX(54, DEFAULT_ROOM_CONFIG)).toBe(96);
    expect(computeCeilingHeightAtX(90, DEFAULT_ROOM_CONFIG)).toBe(96);
    expect(computeCeilingHeightAtX(-10, DEFAULT_ROOM_CONFIG)).toBe(60);
  });

  it('computes rotated AABB item bounds for 0, 90, and 45 degrees', () => {
    const b0 = computeItemBounds({ x: 50, z: 60, w: 40, d: 20, h: 30, angle: 0 });
    expect(b0).toEqual({ minX: 30, maxX: 70, minY: 0, maxY: 30, minZ: 50, maxZ: 70 });

    const b90 = computeItemBounds({ x: 50, z: 60, w: 40, d: 20, h: 30, angle: 90 });
    expect(b90.minX).toBeCloseTo(40);
    expect(b90.maxX).toBeCloseTo(60);
    expect(b90.minZ).toBeCloseTo(40);
    expect(b90.maxZ).toBeCloseTo(80);

    const b45 = computeItemBounds({ x: 0, z: 0, w: 20, d: 20, h: 10, angle: 45 });
    const expectedHalf = (20 * Math.SQRT2) / 2;
    expect(b45.maxX).toBeCloseTo(expectedHalf);
    expect(b45.maxZ).toBeCloseTo(expectedHalf);
  });

  it('clamps positions inside the room with margin', () => {
    expect(clampPositionToRoom(-5, 500, DEFAULT_ROOM_CONFIG, 4)).toEqual({
      x: 4,
      z: DEFAULT_ROOM_CONFIG.length - 4,
    });
  });

  it('formats decimal feet consistently', () => {
    expect(formatDecimalFeet(108)).toBe("9.0'");
    expect(formatDecimalFeet(168)).toBe("14.0'");
    expect(formatDecimalFeet(66)).toBe("5.5'");
  });

  it('computes door swing geometry for all east/west hinge and swing combinations', () => {
    const eastRI = computeDoorSwingGeometry({
      wallSide: WallId.EAST,
      zSouth: 164,
      zNorth: 134,
      hinge: DoorHinge.RIGHT,
      swing: DoorSwingDirection.INWARD,
    });
    expect(eastRI).toEqual({
      pivotZ: 164,
      knobZ: 137.5,
      startAngle: Math.PI,
      endAngle: Math.PI * 1.5,
    });

    const eastRO = computeDoorSwingGeometry({
      wallSide: WallId.EAST,
      zSouth: 164,
      zNorth: 134,
      hinge: DoorHinge.RIGHT,
      swing: DoorSwingDirection.OUTWARD,
    });
    expect(eastRO.pivotZ).toBe(164);
    expect(eastRO.startAngle).toBe(Math.PI * 1.5);
    expect(eastRO.endAngle).toBe(Math.PI * 2);

    const eastLI = computeDoorSwingGeometry({
      wallSide: WallId.EAST,
      zSouth: 164,
      zNorth: 134,
      hinge: DoorHinge.LEFT,
      swing: DoorSwingDirection.INWARD,
    });
    expect(eastLI).toEqual({
      pivotZ: 134,
      knobZ: 160.5,
      startAngle: Math.PI * 0.5,
      endAngle: Math.PI,
    });

    const eastLO = computeDoorSwingGeometry({
      wallSide: WallId.EAST,
      zSouth: 164,
      zNorth: 134,
      hinge: DoorHinge.LEFT,
      swing: DoorSwingDirection.OUTWARD,
    });
    expect(eastLO.startAngle).toBe(0);
    expect(eastLO.endAngle).toBe(Math.PI * 0.5);

    const westRI = computeDoorSwingGeometry({
      wallSide: WallId.WEST,
      zSouth: 138,
      zNorth: 108,
      hinge: DoorHinge.RIGHT,
      swing: DoorSwingDirection.INWARD,
      knobInset: 3,
    });
    expect(westRI).toEqual({
      pivotZ: 108,
      knobZ: 135,
      startAngle: 0,
      endAngle: Math.PI * 0.5,
    });

    const westRO = computeDoorSwingGeometry({
      wallSide: WallId.WEST,
      zSouth: 138,
      zNorth: 108,
      hinge: DoorHinge.RIGHT,
      swing: DoorSwingDirection.OUTWARD,
      knobInset: 3,
    });
    expect(westRO.startAngle).toBe(Math.PI * 0.5);
    expect(westRO.endAngle).toBe(Math.PI);

    const westLI = computeDoorSwingGeometry({
      wallSide: WallId.WEST,
      zSouth: 138,
      zNorth: 108,
      hinge: DoorHinge.LEFT,
      swing: DoorSwingDirection.INWARD,
      knobInset: 3,
    });
    expect(westLI).toEqual({
      pivotZ: 138,
      knobZ: 111,
      startAngle: Math.PI * 1.5,
      endAngle: Math.PI * 2,
    });

    const westLO = computeDoorSwingGeometry({
      wallSide: WallId.WEST,
      zSouth: 138,
      zNorth: 108,
      hinge: DoorHinge.LEFT,
      swing: DoorSwingDirection.OUTWARD,
      knobInset: 3,
    });
    expect(westLO.startAngle).toBe(Math.PI);
    expect(westLO.endAngle).toBe(Math.PI * 1.5);

    // True compass names: North (X=width, Entry Door) & South (X=0, Closet Door)
    const northRI = computeDoorSwingGeometry({
      wallSide: WallId.NORTH,
      zSouth: 164,
      zNorth: 134,
      hinge: DoorHinge.RIGHT,
      swing: DoorSwingDirection.INWARD,
    });
    expect(northRI).toEqual(eastRI);

    const southRI = computeDoorSwingGeometry({
      wallSide: WallId.SOUTH,
      zSouth: 138,
      zNorth: 108,
      hinge: DoorHinge.RIGHT,
      swing: DoorSwingDirection.INWARD,
      knobInset: 3,
    });
    expect(southRI).toEqual(westRI);
  });

  it('clamps rotated item footprints inside walls, north radiator, and south baseboard', () => {
    const bed = { x: -20, z: -20, w: 42, d: 78, angle: 0 };
    const clampedNorthWest = clampItemToRoomBounds(bed, DEFAULT_ROOM_CONFIG);
    expect(clampedNorthWest.x).toBe(21);
    expect(clampedNorthWest.z).toBeCloseTo(
      DEFAULT_ROOM_CONFIG.radDepth + NORTH_RADIATOR_LOUVER_PROJECTION + 39
    );

    const clampedSouthEast = clampItemToRoomBounds({ ...bed, x: 500, z: 500 }, DEFAULT_ROOM_CONFIG);
    expect(clampedSouthEast.x).toBe(DEFAULT_ROOM_CONFIG.width - 21);
    expect(clampedSouthEast.z).toBeCloseTo(DEFAULT_ROOM_CONFIG.length - SOUTH_BASEBOARD_DEPTH - 39);

    const rotated = clampItemToRoomBounds({ ...bed, x: 0, z: 0, angle: 90 }, DEFAULT_ROOM_CONFIG);
    expect(rotated.x).toBeCloseTo(39);
    expect(rotated.z).toBeCloseTo(
      DEFAULT_ROOM_CONFIG.radDepth + NORTH_RADIATOR_LOUVER_PROJECTION + 21
    );

    const oversized = clampItemToRoomBounds(
      { x: 0, z: 0, w: 200, d: 240, angle: 0 },
      DEFAULT_ROOM_CONFIG
    );
    expect(oversized.x).toBe(DEFAULT_ROOM_CONFIG.width / 2);
    expect(oversized.z).toBeCloseTo(
      (DEFAULT_ROOM_CONFIG.radDepth +
        NORTH_RADIATOR_LOUVER_PROJECTION +
        (DEFAULT_ROOM_CONFIG.length - SOUTH_BASEBOARD_DEPTH)) /
        2
    );
  });

  it('computes 2D SAT OBB overlap MTV for aligned, rotated, and separated items', () => {
    const a = { x: 50, z: 50, w: 20, d: 20, angle: 0 };
    const b = { x: 65, z: 50, w: 20, d: 20, angle: 0 };
    const mtv = computeObbOverlapMtv(a, b);
    expect(mtv).not.toBeNull();
    expect(mtv?.dx).toBeCloseTo(-5, 3);
    expect(mtv?.dz).toBeCloseTo(0, 3);

    const separated = computeObbOverlapMtv(a, { x: 80, z: 50, w: 20, d: 20, angle: 0 });
    expect(separated).toBeNull();

    const rotA = { x: 50, z: 50, w: 40, d: 10, angle: 45 };
    // Along rotated short axis (d=10): distance 4*sqrt(2)=5.66 overlaps, 8*sqrt(2)=11.31 separates
    const rotOverlap = { x: 54, z: 54, w: 40, d: 10, angle: 45 };
    const rotSeparated = { x: 58, z: 58, w: 40, d: 10, angle: 45 };
    expect(computeObbOverlapMtv(rotA, rotOverlap)).not.toBeNull();
    expect(computeObbOverlapMtv(rotA, rotSeparated)).toBeNull();
  });

  it('resolves solid placement with wall slide, rug exemption, and open-spot search', () => {
    const dresser = {
      id: 'd1',
      type: FurnitureType.DRESSER_3,
      name: 'Dresser',
      w: 34,
      d: 18,
      h: 32,
      color: '#ffffff',
      x: 50,
      z: 60,
      angle: 0,
    };
    const bed = {
      id: 'b1',
      type: FurnitureType.HOUSE_BED,
      name: 'Bed',
      w: 42,
      d: 78,
      h: 62,
      color: '#e8b0b8',
      x: 50,
      z: 60,
      angle: 0,
    };
    // Pushing bed into dresser resolves cleanly without overlap
    const pushed = resolveSolidPlacement(bed, [dresser], DEFAULT_ROOM_CONFIG, { x: 50, z: 120 });
    expect(computeObbOverlapMtv({ ...bed, x: pushed.x, z: pushed.z }, dresser)).toBeNull();

    // Rugs are allowed to sit under solid items while staying inside room walls
    const rug = {
      id: 'r1',
      type: FurnitureType.RUG,
      name: 'Rug',
      w: 60,
      d: 84,
      h: 0.6,
      color: '#fbcfe8',
      x: 50,
      z: 60,
      angle: 0,
    };
    const rugPos = resolveSolidPlacement(rug, [dresser], DEFAULT_ROOM_CONFIG);
    expect(rugPos).toEqual({ x: 50, z: 60 });

    // Adding a duplicate directly on top of an occupied spot finds a nearby open spot
    const spawnCandidate = { ...dresser, id: 'd2' };
    const spawnPos = resolveSolidPlacement(spawnCandidate, [dresser], DEFAULT_ROOM_CONFIG);
    expect(computeObbOverlapMtv({ ...dresser, x: spawnPos.x, z: spawnPos.z }, dresser)).toBeNull();
  });

  it('defaults closet hinge to left, opens wide for monsters, and stops against solid furniture without pushing it', () => {
    expect(DEFAULT_ROOM_CONFIG.closetHinge).toBe(DoorHinge.LEFT);

    // Clear room: daytime closet is ajar (0.32 rad), nighttime opens wide (2.0 rad)
    const dayAngles = computeRoomDoorOpenAngles(DEFAULT_ROOM_CONFIG, [], false);
    expect(dayAngles.closetAngleRad).toBeCloseTo(DOOR_AJAR_RAD);
    expect(dayAngles.entryAngleRad).toBeCloseTo(DOOR_AJAR_RAD);

    const nightAngles = computeRoomDoorOpenAngles(DEFAULT_ROOM_CONFIG, [], true);
    expect(nightAngles.closetAngleRad).toBeCloseTo(DOOR_MONSTER_OPEN_RAD);

    // Photo Layout leaves closet door free to swing wide open
    const photoAngles = computeRoomDoorOpenAngles(
      DEFAULT_ROOM_CONFIG,
      createPhotoLayoutItems(),
      true
    );
    expect(photoAngles.closetAngleRad).toBeCloseTo(DOOR_MONSTER_OPEN_RAD);

    // Solid toy chest inside the closet sweep stops the door without moving the chest
    const chest = {
      id: 'c1',
      type: FurnitureType.TOY_CHEST,
      name: 'Toy Chest',
      w: 18,
      d: 16,
      h: 20,
      color: '#a7f3d0',
      x: 18,
      z: 120,
      angle: 0,
    };
    const blockedAngles = computeRoomDoorOpenAngles(DEFAULT_ROOM_CONFIG, [chest], true);
    expect(blockedAngles.closetAngleRad).toBeGreaterThan(0);
    expect(blockedAngles.closetAngleRad).toBeLessThan(DOOR_MONSTER_OPEN_RAD);
    expect(chest.x).toBe(18);
    expect(chest.z).toBe(120);

    // Solid item flush against the doorway stops the door at 0 rad
    const flushChest = { ...chest, x: 9, z: 120 };
    const flushAngles = computeRoomDoorOpenAngles(DEFAULT_ROOM_CONFIG, [flushChest], true);
    expect(flushAngles.closetAngleRad).toBe(0);

    // Flat area rugs never stop the door
    const rug = {
      id: 'r2',
      type: FurnitureType.RUG,
      name: 'Rug',
      w: 96,
      d: 140,
      h: 0.6,
      color: '#fbcfe8',
      x: 54,
      z: 84,
      angle: 0,
    };
    const rugAngles = computeRoomDoorOpenAngles(DEFAULT_ROOM_CONFIG, [rug], true);
    expect(rugAngles.closetAngleRad).toBeCloseTo(DOOR_MONSTER_OPEN_RAD);

    // Closed doors always return 0; outward doors ignore interior furniture
    const closedAngles = computeRoomDoorOpenAngles(
      { ...DEFAULT_ROOM_CONFIG, doorOpen: false, closetOpen: false },
      [],
      true
    );
    expect(closedAngles).toEqual({ entryAngleRad: 0, closetAngleRad: 0 });

    const outwardAngle = computeMaxDoorOpenAngleRad({
      wallSide: WallId.SOUTH,
      hingeX: -0.9,
      pivotZ: 138,
      doorWidth: 30,
      hinge: DoorHinge.LEFT,
      swing: DoorSwingDirection.OUTWARD,
      targetAngleRad: DOOR_MONSTER_OPEN_RAD,
      furnitureItems: [flushChest],
      roomConfig: DEFAULT_ROOM_CONFIG,
    });
    expect(outwardAngle).toBeCloseTo(DOOR_MONSTER_OPEN_RAD);
  });
});
