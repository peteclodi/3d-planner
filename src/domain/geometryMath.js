import { DoorHinge, DoorSwingDirection, FurnitureType, WallId } from './enums.js';

/** Physical projection of the north radiator louver beyond `radDepth` (matches builtinBuilders.js). */
export const NORTH_RADIATOR_LOUVER_PROJECTION = 0.3;

/** Physical thickness of the south wall baseboard trim (matches wallBuilders.js). */
export const SOUTH_BASEBOARD_DEPTH = 0.8;

const OBB_TOUCH_EPSILON = 1e-6;
const OBB_SEPARATION_EPSILON = 1e-4;
const MAX_PUSH_OUT_PASSES = 8;
const RING_SEARCH_STEP = 6;
const RING_SEARCH_DIRECTIONS = 8;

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
 * Returns true when a furniture item participates in solid collision resolution.
 * Flat area rugs sit flush on the floor so solid items may rest on top of them.
 * @param {{ type: import('./enums.js').FurnitureTypeValue }} item
 * @returns {boolean}
 */
export function isSolidFurniture(item) {
  return item.type !== FurnitureType.RUG;
}

/**
 * Computes world-space half extents of a rotated rectangular footprint.
 * @param {{ w: number, d: number, angle: number }} item
 * @returns {{ halfW: number, halfD: number }}
 */
export function computeItemHalfExtents(item) {
  const rad = (item.angle * Math.PI) / 180;
  const cosA = Math.abs(Math.cos(rad));
  const sinA = Math.abs(Math.sin(rad));
  return {
    halfW: (item.w * cosA + item.d * sinA) / 2,
    halfD: (item.w * sinA + item.d * cosA) / 2,
  };
}

/**
 * Computes the world-space axis-aligned bounding box of a rotated rectangular item
 * sitting on the floor (y = 0).
 * @param {{ x: number, z: number, w: number, d: number, h: number, angle: number }} item
 * @returns {ItemBounds}
 */
export function computeItemBounds(item) {
  const { halfW, halfD } = computeItemHalfExtents(item);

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
 * @typedef {Object} RoomClampBounds
 * @property {number} minX
 * @property {number} maxX
 * @property {number} minZ
 * @property {number} maxZ
 */

/**
 * Computes the valid center coordinate bounds keeping a rotated item's entire
 * footprint clear of all four walls, the north baseboard radiator (plus louver),
 * and the south baseboard trim.
 * @param {{ w: number, d: number, angle: number }} item
 * @param {import('./roomConfig.js').RoomConfig} roomConfig
 * @returns {RoomClampBounds}
 */
export function getItemRoomClampBounds(item, roomConfig) {
  const { halfW, halfD } = computeItemHalfExtents(item);
  const rawMinX = halfW;
  const rawMaxX = roomConfig.width - halfW;
  const northSolidZ = roomConfig.radDepth + NORTH_RADIATOR_LOUVER_PROJECTION;
  const southSolidZ = roomConfig.length - SOUTH_BASEBOARD_DEPTH;
  const rawMinZ = northSolidZ + halfD;
  const rawMaxZ = southSolidZ - halfD;

  const centerX = roomConfig.width / 2;
  const centerZ = (northSolidZ + southSolidZ) / 2;

  return {
    minX: rawMinX <= rawMaxX ? rawMinX : centerX,
    maxX: rawMinX <= rawMaxX ? rawMaxX : centerX,
    minZ: rawMinZ <= rawMaxZ ? rawMinZ : centerZ,
    maxZ: rawMinZ <= rawMaxZ ? rawMaxZ : centerZ,
  };
}

/**
 * Clamps a furniture item's center position so its rotated footprint stays
 * strictly inside walls and clear of baseboards/radiator.
 * @param {{ x: number, z: number, w: number, d: number, angle: number }} item
 * @param {import('./roomConfig.js').RoomConfig} roomConfig
 * @returns {{ x: number, z: number }}
 */
export function clampItemToRoomBounds(item, roomConfig) {
  const bounds = getItemRoomClampBounds(item, roomConfig);
  return {
    x: clamp(item.x, bounds.minX, bounds.maxX),
    z: clamp(item.z, bounds.minZ, bounds.maxZ),
  };
}

/**
 * @typedef {{ x: number, z: number }} Vec2
 */

/**
 * Returns unit local X/Z axes in XZ plane matching Three.js `rotation.y`.
 * @param {number} angleDeg
 * @returns {[Vec2, Vec2]}
 */
function getObbAxes(angleDeg) {
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return [
    { x: cos, z: -sin },
    { x: sin, z: cos },
  ];
}

/**
 * Computes the four XZ corners of an oriented bounding box.
 * @param {{ x: number, z: number, w: number, d: number, angle: number }} item
 * @returns {Vec2[]}
 */
function getObbCorners(item) {
  const [axisX, axisZ] = getObbAxes(item.angle);
  const hw = item.w / 2;
  const hd = item.d / 2;
  return [
    {
      x: item.x - axisX.x * hw - axisZ.x * hd,
      z: item.z - axisX.z * hw - axisZ.z * hd,
    },
    {
      x: item.x + axisX.x * hw - axisZ.x * hd,
      z: item.z + axisX.z * hw - axisZ.z * hd,
    },
    {
      x: item.x + axisX.x * hw + axisZ.x * hd,
      z: item.z + axisX.z * hw + axisZ.z * hd,
    },
    {
      x: item.x - axisX.x * hw + axisZ.x * hd,
      z: item.z - axisX.z * hw + axisZ.z * hd,
    },
  ];
}

/**
 * Projects polygon vertices onto a unit axis.
 * @param {Vec2[]} corners
 * @param {Vec2} axis
 * @returns {{ min: number, max: number }}
 */
function projectPolygon(corners, axis) {
  let min = corners[0].x * axis.x + corners[0].z * axis.z;
  let max = min;
  for (let i = 1; i < corners.length; i++) {
    const p = corners[i].x * axis.x + corners[i].z * axis.z;
    if (p < min) {
      min = p;
    }
    if (p > max) {
      max = p;
    }
  }
  return { min, max };
}

/**
 * Computes the 2D SAT minimum translation vector (MTV) to push `itemA` out of `itemB`.
 * Returns `null` when the footprints are separated or only touching within epsilon.
 * @param {{ x: number, z: number, w: number, d: number, angle: number }} itemA
 * @param {{ x: number, z: number, w: number, d: number, angle: number }} itemB
 * @returns {{ dx: number, dz: number } | null}
 */
export function computeObbOverlapMtv(itemA, itemB) {
  const cornersA = getObbCorners(itemA);
  const cornersB = getObbCorners(itemB);
  const axes = [...getObbAxes(itemA.angle), ...getObbAxes(itemB.angle)];

  let minOverlap = Number.POSITIVE_INFINITY;
  /** @type {Vec2} */
  let bestAxis = axes[0];

  for (const axis of axes) {
    const projA = projectPolygon(cornersA, axis);
    const projB = projectPolygon(cornersB, axis);
    const overlap = Math.min(projA.max, projB.max) - Math.max(projA.min, projB.min);
    if (overlap <= OBB_TOUCH_EPSILON) {
      return null;
    }
    if (overlap < minOverlap) {
      minOverlap = overlap;
      bestAxis = axis;
    }
  }

  const centerDx = itemA.x - itemB.x;
  const centerDz = itemA.z - itemB.z;
  const mag = minOverlap + OBB_SEPARATION_EPSILON;
  if (Math.abs(centerDx) < 1e-9 && Math.abs(centerDz) < 1e-9) {
    return { dx: mag, dz: 0 };
  }

  const sign = centerDx * bestAxis.x + centerDz * bestAxis.z < 0 ? -1 : 1;
  return {
    dx: bestAxis.x * mag * sign,
    dz: bestAxis.z * mag * sign,
  };
}

/**
 * @param {import('./furnitureCatalog.js').FurnitureItem} candidate
 * @param {{ x: number, z: number }} pos
 * @param {ReadonlyArray<import('./furnitureCatalog.js').FurnitureItem>} obstacles
 * @returns {boolean}
 */
function hasSolidOverlap(candidate, pos, obstacles) {
  const probe = { ...candidate, x: pos.x, z: pos.z };
  return obstacles.some((obstacle) => computeObbOverlapMtv(probe, obstacle) !== null);
}

/**
 * Runs iterative SAT push-out passes while clamping to room bounds.
 * @param {import('./furnitureCatalog.js').FurnitureItem} candidate
 * @param {{ x: number, z: number }} startPos
 * @param {ReadonlyArray<import('./furnitureCatalog.js').FurnitureItem>} obstacles
 * @param {import('./roomConfig.js').RoomConfig} roomConfig
 * @returns {{ pos: { x: number, z: number }, resolved: boolean }}
 */
function tryIterativePushOut(candidate, startPos, obstacles, roomConfig) {
  let pos = { ...startPos };
  for (let pass = 0; pass < MAX_PUSH_OUT_PASSES; pass++) {
    let moved = false;
    for (const obstacle of obstacles) {
      const mtv = computeObbOverlapMtv({ ...candidate, x: pos.x, z: pos.z }, obstacle);
      if (mtv) {
        pos = clampItemToRoomBounds(
          { ...candidate, x: pos.x + mtv.dx, z: pos.z + mtv.dz },
          roomConfig
        );
        moved = true;
      }
    }
    if (!moved || !hasSolidOverlap(candidate, pos, obstacles)) {
      return { pos, resolved: !hasSolidOverlap(candidate, pos, obstacles) };
    }
  }
  return { pos, resolved: !hasSolidOverlap(candidate, pos, obstacles) };
}

/**
 * Attempts axis-aligned sliding or staying at the previous valid position.
 * @param {import('./furnitureCatalog.js').FurnitureItem} candidate
 * @param {{ x: number, z: number }} targetClamped
 * @param {{ x: number, z: number }} previousPos
 * @param {ReadonlyArray<import('./furnitureCatalog.js').FurnitureItem>} obstacles
 * @param {import('./roomConfig.js').RoomConfig} roomConfig
 * @returns {{ x: number, z: number } | null}
 */
function tryFallbackFromPrevious(candidate, targetClamped, previousPos, obstacles, roomConfig) {
  const candidates = [
    clampItemToRoomBounds({ ...candidate, x: targetClamped.x, z: previousPos.z }, roomConfig),
    clampItemToRoomBounds({ ...candidate, x: previousPos.x, z: targetClamped.z }, roomConfig),
    clampItemToRoomBounds({ ...candidate, x: previousPos.x, z: previousPos.z }, roomConfig),
  ];
  for (const pos of candidates) {
    if (!hasSolidOverlap(candidate, pos, obstacles)) {
      return pos;
    }
  }
  return null;
}

/**
 * Searches expanding rings around an origin for the nearest non-overlapping spot.
 * @param {import('./furnitureCatalog.js').FurnitureItem} candidate
 * @param {{ x: number, z: number }} origin
 * @param {ReadonlyArray<import('./furnitureCatalog.js').FurnitureItem>} obstacles
 * @param {import('./roomConfig.js').RoomConfig} roomConfig
 * @returns {{ x: number, z: number } | null}
 */
function searchNearestOpenSpot(candidate, origin, obstacles, roomConfig) {
  const maxRadius = Math.max(roomConfig.width, roomConfig.length);
  for (let radius = RING_SEARCH_STEP; radius <= maxRadius; radius += RING_SEARCH_STEP) {
    for (let i = 0; i < RING_SEARCH_DIRECTIONS; i++) {
      const theta = (i * Math.PI * 2) / RING_SEARCH_DIRECTIONS;
      const probe = clampItemToRoomBounds(
        {
          ...candidate,
          x: origin.x + Math.cos(theta) * radius,
          z: origin.z + Math.sin(theta) * radius,
        },
        roomConfig
      );
      if (!hasSolidOverlap(candidate, probe, obstacles)) {
        return probe;
      }
    }
  }
  return null;
}

/**
 * Resolves a valid solid placement for `candidate` inside the room walls, clear of
 * baseboards/radiator, and separated from all other solid furniture items.
 * @param {import('./furnitureCatalog.js').FurnitureItem} candidate
 * @param {ReadonlyArray<import('./furnitureCatalog.js').FurnitureItem>} otherItems
 * @param {import('./roomConfig.js').RoomConfig} roomConfig
 * @param {{ x: number, z: number } | null} [previousPos=null]
 * @returns {{ x: number, z: number }}
 */
export function resolveSolidPlacement(candidate, otherItems, roomConfig, previousPos = null) {
  const targetClamped = clampItemToRoomBounds(candidate, roomConfig);
  if (!isSolidFurniture(candidate)) {
    return targetClamped;
  }

  const obstacles = otherItems.filter((item) => item.id !== candidate.id && isSolidFurniture(item));
  if (obstacles.length === 0 || !hasSolidOverlap(candidate, targetClamped, obstacles)) {
    return targetClamped;
  }

  const pushed = tryIterativePushOut(candidate, targetClamped, obstacles, roomConfig);
  if (pushed.resolved) {
    return pushed.pos;
  }

  if (previousPos) {
    const fallback = tryFallbackFromPrevious(
      candidate,
      targetClamped,
      previousPos,
      obstacles,
      roomConfig
    );
    if (fallback) {
      return fallback;
    }
  }

  return searchNearestOpenSpot(candidate, targetClamped, obstacles, roomConfig) ?? pushed.pos;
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
 * mounted on either the North (X=width, Entry Door) or South (X=0, Closet Door) wall.
 * Legacy WallId.EAST / WallId.WEST aliases are also accepted.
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
  const isXMaxWall = wallSide === WallId.NORTH || wallSide === WallId.EAST;

  if (isXMaxWall) {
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

  // South knee wall at X=0 (facing South from inside room: East = Left, West = Right)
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
