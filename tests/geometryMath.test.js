import { describe, expect, it } from 'vitest';
import { DoorHinge, DoorSwingDirection, WallId } from '../src/domain/enums.js';
import {
  clamp,
  clampPositionToRoom,
  computeCeilingHeightAtX,
  computeDoorSwingGeometry,
  computeItemBounds,
  formatDecimalFeet,
  normalizeAngleDeg,
  snapValue,
} from '../src/domain/geometryMath.js';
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
  });
});
