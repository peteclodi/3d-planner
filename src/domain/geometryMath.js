import { DoorHinge, DoorSwingDirection, WallId } from './enums.js';

/**
 * Pure geometry and unit math helpers (1 unit = 1 inch).
 * Zero DOM or Three.js dependencies.
 */

/**
 * @typedef {Object} ItemBounds
 * @property {number} minX
 * @property {number} maxX
 * @property {number} minY
 * @property {number} maxY
 * @property {number} minZ
 * @property {number} maxZ
 */

/**
 * Clamps a numeric value between min and max inclusive.
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * Snaps a coordinate value to the nearest increment.
 * Returns the original value when stepInches is 0 or negative.
 * @param {number} value
 * @param {number} stepInches
 * @returns {number}
 */
export function snapValue(value, stepInches) {
  if (stepInches <= 0) {
    return value;
  }
  return Math.round(value / stepInches) * stepInches;
}

/**
 * Normalizes any angle in degrees into the range [0, 359].
 * @param {number} deg
 * @returns {number}
 */
export function normalizeAngleDeg(deg) {
  const normalized = ((Math.round(deg) % 360) + 360) % 360;
  return normalized === 360 ? 0 : normalized;
}

/**
 * Calculates the sloped ceiling height at a given X coordinate along the West slope.
 * @param {number} x
 * @param {import('./roomConfig.js').RoomConfig} roomConfig
 * @returns {number}
 */
export function computeCeilingHeightAtX(x, roomConfig) {
  const kneeWallH = Math.min(roomConfig.kneeWallH, roomConfig.ceilingH);
  const slopeRun = Math.max(1, Math.min(roomConfig.slopeRun, roomConfig.width - 4));
  if (x >= slopeRun) {
    return roomConfig.ceilingH;
  }
  const clampedX = Math.max(0, x);
  return kneeWallH + (clampedX / slopeRun) * (roomConfig.ceilingH - kneeWallH);
}

/**
 * Computes the world-space axis-aligned bounding box of a rotated rectangular item
 * sitting on the floor (y = 0).
 * @param {{ x: number, z: number, w: number, d: number, h: number, angle: number }} item
 * @returns {ItemBounds}
 */
export function computeItemBounds(item) {
  const rad = (item.angle * Math.PI) / 180;
  const cosA = Math.abs(Math.cos(rad));
  const sinA = Math.abs(Math.sin(rad));
  const halfW = (item.w * cosA + item.d * sinA) / 2;
  const halfD = (item.w * sinA + item.d * cosA) / 2;

  return {
    minX: item.x - halfW,
    maxX: item.x + halfW,
    minY: 0,
    maxY: item.h,
    minZ: item.z - halfD,
    maxZ: item.z + halfD,
  };
}

/**
 * Clamps an XZ center position within the room perimeter with a margin.
 * @param {number} x
 * @param {number} z
 * @param {import('./roomConfig.js').RoomConfig} roomConfig
 * @param {number} [margin=4]
 * @returns {{ x: number, z: number }}
 */
export function clampPositionToRoom(x, z, roomConfig, margin = 4) {
  const safeMarginX = Math.min(margin, roomConfig.width / 2);
  const safeMarginZ = Math.min(margin, roomConfig.length / 2);
  return {
    x: clamp(x, safeMarginX, roomConfig.width - safeMarginX),
    z: clamp(z, safeMarginZ, roomConfig.length - safeMarginZ),
  };
}

/**
 * Formats inches as decimal feet (e.g., 108 -> "9.0'").
 * @param {number} inches
 * @returns {string}
 */
export function formatDecimalFeet(inches) {
  return `${(inches / 12).toFixed(1)}'`;
}

/**
 * @typedef {Object} DoorSwingGeometry
 * @property {number} pivotZ
 * @property {number} knobZ
 * @property {number} startAngle
 * @property {number} endAngle
 */

/**
 * Tests whether an axis-aligned floor rectangle intersects the interior of a
 * quadrant-aligned quarter-circle arc (used for door swing clearance checks).
 * @param {Pick<ItemBounds, 'minX' | 'maxX' | 'minZ' | 'maxZ'>} bounds
 * @param {number} pivotX
 * @param {number} pivotZ
 * @param {number} radius
 * @param {number} startAngle
 * @param {number} endAngle
 * @returns {boolean}
 */
export function doesRectIntersectQuarterCircle(
  bounds,
  pivotX,
  pivotZ,
  radius,
  startAngle,
  endAngle
) {
  if (radius <= 0) {
    return false;
  }
  const midAngle = (startAngle + endAngle) / 2;
  const signX = Math.cos(midAngle) >= 0 ? 1 : -1;
  const signZ = Math.sin(midAngle) >= 0 ? 1 : -1;

  const qMinX = signX > 0 ? Math.max(bounds.minX, pivotX) : bounds.minX;
  const qMaxX = signX > 0 ? bounds.maxX : Math.min(bounds.maxX, pivotX);
  const qMinZ = signZ > 0 ? Math.max(bounds.minZ, pivotZ) : bounds.minZ;
  const qMaxZ = signZ > 0 ? bounds.maxZ : Math.min(bounds.maxZ, pivotZ);

  if (qMaxX <= qMinX || qMaxZ <= qMinZ) {
    return false;
  }

  const closestX = clamp(pivotX, qMinX, qMaxX);
  const closestZ = clamp(pivotZ, qMinZ, qMaxZ);
  const dx = closestX - pivotX;
  const dz = closestZ - pivotZ;
  return dx * dx + dz * dz < radius * radius;
}

/**
 * Computes hinge pivot, knob position, and floor swing arc angles for a door
 * mounted on either the East or West wall.
 * @param {Object} options
 * @param {import('./enums.js').WallIdValue} options.wallSide
 * @param {number} options.zSouth
 * @param {number} options.zNorth
 * @param {import('./enums.js').DoorHingeValue} options.hinge
 * @param {import('./enums.js').DoorSwingDirectionValue} options.swing
 * @param {number} [options.knobInset=3.5]
 * @returns {DoorSwingGeometry}
 */
export function computeDoorSwingGeometry({
  wallSide,
  zSouth,
  zNorth,
  hinge,
  swing,
  knobInset = 3.5,
}) {
  const isInward = swing === DoorSwingDirection.INWARD;
  const isRight = hinge === DoorHinge.RIGHT;

  if (wallSide === WallId.EAST) {
    if (isRight) {
      return {
        pivotZ: zSouth,
        knobZ: zNorth + knobInset,
        startAngle: isInward ? Math.PI : Math.PI * 1.5,
        endAngle: isInward ? Math.PI * 1.5 : Math.PI * 2,
      };
    }
    return {
      pivotZ: zNorth,
      knobZ: zSouth - knobInset,
      startAngle: isInward ? Math.PI * 0.5 : 0,
      endAngle: isInward ? Math.PI : Math.PI * 0.5,
    };
  }

  // West wall (facing West from inside room: South = Left, North = Right)
  if (isRight) {
    return {
      pivotZ: zNorth,
      knobZ: zSouth - knobInset,
      startAngle: isInward ? 0 : Math.PI * 0.5,
      endAngle: isInward ? Math.PI * 0.5 : Math.PI,
    };
  }
  return {
    pivotZ: zSouth,
    knobZ: zNorth + knobInset,
    startAngle: isInward ? Math.PI * 1.5 : Math.PI,
    endAngle: isInward ? Math.PI * 2 : Math.PI * 1.5,
  };
}
