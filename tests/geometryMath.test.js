import { describe, expect, it } from 'vitest';
import {
  clamp,
  clampPositionToRoom,
  computeCeilingHeightAtX,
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
});
