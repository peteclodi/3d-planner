/**
 * Pure 2D polygon geometry, OBB-to-polygon clamping, and SE(2) floor-plane
 * transform / doorway-snapping math (1 unit = 1 inch, XZ floor plane).
 * Zero DOM, Three.js, or Firebase SDK dependencies.
 *
 * 2D SE(2) Floor Transform Convention (matches Three.js right-handed Y-up):
 * - Room group placed at `group.position.set(originXIn, elevationIn, originZIn)`
 *   with `group.rotation.y = -degToRad(rotationDeg)`.
 * - Let `rad = (rotationDeg * Math.PI) / 180`, `c = Math.cos(rad)`, `s = Math.sin(rad)`.
 * - Forward (local -> floor):
 *     x_floor = originXIn + x_local * c - z_local * s
 *     z_floor = originZIn + x_local * s + z_local * c
 * - Inverse (floor -> local), with `dx = x_floor - originXIn`, `dz = z_floor - originZIn`:
 *     x_local =  dx * c + dz * s
 *     z_local = -dx * s + dz * c
 * - Positive `rotationDeg` rotates clockwise in top-down plan view (`+X` right, `+Z` down),
 *   matching Three.js `Matrix4.makeRotationY(-rad)` identically.
 */

import { clamp, getCompoundObbFootprints } from './geometryMath.js';

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const EPS = 1e-7;
const DEGENERATE_LEN_EPS = 1e-9;
const ANGLE_SNAP_EPS = 1e-9;
const MAX_POINT_CLAMP_PASSES = 14;
const MAX_ITEM_CLAMP_PASSES = 18;
const CONVERGENCE_EPS = 1e-5;
const INTERIOR_NUDGE_EPS = 1e-4;

/**
 * @typedef {Object} Vertex2D
 * @property {number} xIn
 * @property {number} zIn
 */

/**
 * @typedef {Object} Point2D
 * @property {number} x
 * @property {number} z
 */

/**
 * @typedef {Object} FloorTransform2D
 * @property {number} originXIn
 * @property {number} originZIn
 * @property {number} rotationDeg
 */

/**
 * @typedef {Object} PolygonBounds2D
 * @property {number} minX
 * @property {number} maxX
 * @property {number} minZ
 * @property {number} maxZ
 * @property {number} width
 * @property {number} length
 * @property {number} centerX
 * @property {number} centerZ
 */

/**
 * @typedef {Object} WallSegmentGeometry2D
 * @property {Vertex2D} start
 * @property {Vertex2D} end
 * @property {number} lengthIn
 * @property {Point2D} tangent
 * @property {Point2D} inwardNormal
 * @property {Point2D} outwardNormal
 */

/**
 * @typedef {Object} WallSegmentIndexRef
 * @property {number} startVertexIdx
 * @property {number} endVertexIdx
 */

/**
 * @typedef {Object} OpeningLocalPose
 * @property {number} x
 * @property {number} z
 * @property {Point2D} outwardNormal
 * @property {Point2D} inwardNormal
 * @property {Point2D} tangent
 * @property {number} wallLengthIn
 */

/**
 * @typedef {Object} DoorwaySnapRoomInput
 * @property {{ vertices: ReadonlyArray<Vertex2D> }} [perimeter]
 * @property {ReadonlyArray<Vertex2D>} [vertices]
 * @property {FloorTransform2D} [floorTransform]
 * @property {ReadonlyArray<{ id?: string, wallId?: string, startVertexIdx: number, endVertexIdx: number }>} [wallSegments]
 */

/**
 * @typedef {Object} DoorwaySnapOpeningInput
 * @property {WallSegmentIndexRef} [wallSegment]
 * @property {string} [wallId]
 * @property {number} [startVertexIdx]
 * @property {number} [endVertexIdx]
 * @property {number} [offsetAlongWallIn]
 * @property {number} [offsetIn]
 * @property {number} [openingWidthIn]
 * @property {number} [widthIn]
 * @property {Point2D} [localCenter]
 * @property {Point2D} [localOutwardNormal]
 */

/**
 * Normalizes `-0` to `0` for clean numeric outputs.
 * @param {number} value
 * @returns {number}
 */
function cleanZero(value) {
  return Math.abs(value) < 1e-12 ? 0 : value;
}

/**
 * Converts degrees to radians.
 * @param {number} deg
 * @returns {number}
 */
export function degToRad(deg) {
  return deg * DEG_TO_RAD;
}

/**
 * Converts radians to degrees.
 * @param {number} rad
 * @returns {number}
 */
export function radToDeg(rad) {
  return rad * RAD_TO_DEG;
}

/**
 * Normalizes a continuous angle in degrees into `[0, 360)` without integer rounding,
 * snapping floating-point near-360/near-0 artifacts cleanly to `0`.
 * @param {number} deg
 * @returns {number}
 */
export function normalizeContinuousAngleDeg(deg) {
  if (!Number.isFinite(deg)) {
    return 0;
  }
  const mod = ((deg % 360) + 360) % 360;
  if (mod < ANGLE_SNAP_EPS || 360 - mod < ANGLE_SNAP_EPS) {
    return 0;
  }
  return cleanZero(mod);
}

/**
 * Transforms a room-local 2D direction vector into floor-space coordinates using `rotationDeg`.
 * Matches Three.js `group.rotation.y = -degToRad(rotationDeg)`.
 * @param {Point2D} localVec
 * @param {number} rotationDeg
 * @returns {Point2D}
 */
export function localToFloorVector(localVec, rotationDeg) {
  const rad = degToRad(Number.isFinite(rotationDeg) ? rotationDeg : 0);
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return {
    x: cleanZero(localVec.x * c - localVec.z * s),
    z: cleanZero(localVec.x * s + localVec.z * c),
  };
}

/**
 * Transforms a floor-space 2D direction vector back into room-local coordinates using `rotationDeg`.
 * @param {Point2D} floorVec
 * @param {number} rotationDeg
 * @returns {Point2D}
 */
export function floorToLocalVector(floorVec, rotationDeg) {
  const rad = degToRad(Number.isFinite(rotationDeg) ? rotationDeg : 0);
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return {
    x: cleanZero(floorVec.x * c + floorVec.z * s),
    z: cleanZero(-floorVec.x * s + floorVec.z * c),
  };
}

/**
 * Transforms a room-local XZ point into floor-space XZ coordinates using `floorTransform`.
 * Matches Three.js `group.position.set(originXIn, elevationIn, originZIn)` and
 * `group.rotation.y = -degToRad(rotationDeg)`.
 * @param {Point2D} localPt
 * @param {FloorTransform2D} floorTransform
 * @returns {Point2D}
 */
export function localToFloorPoint(localPt, floorTransform) {
  const ox = Number.isFinite(floorTransform.originXIn) ? floorTransform.originXIn : 0;
  const oz = Number.isFinite(floorTransform.originZIn) ? floorTransform.originZIn : 0;
  const rotated = localToFloorVector(localPt, floorTransform.rotationDeg);
  return {
    x: cleanZero(ox + rotated.x),
    z: cleanZero(oz + rotated.z),
  };
}

/**
 * Inverse of `localToFloorPoint`: transforms a floor-space XZ point into room-local XZ coordinates.
 * @param {Point2D} floorPt
 * @param {FloorTransform2D} floorTransform
 * @returns {Point2D}
 */
export function floorToLocalPoint(floorPt, floorTransform) {
  const ox = Number.isFinite(floorTransform.originXIn) ? floorTransform.originXIn : 0;
  const oz = Number.isFinite(floorTransform.originZIn) ? floorTransform.originZIn : 0;
  return floorToLocalVector({ x: floorPt.x - ox, z: floorPt.z - oz }, floorTransform.rotationDeg);
}

/**
 * Returns the 4 ordered perimeter vertices of a rectangular room in local XZ inches:
 * `[(0,0), (widthIn,0), (widthIn,lengthIn), (0,lengthIn)]`.
 * @param {number} widthIn
 * @param {number} lengthIn
 * @returns {Vertex2D[]}
 */
export function rectPerimeterVertices(widthIn, lengthIn) {
  const w = Number.isFinite(widthIn) && widthIn > 0 ? widthIn : 0;
  const l = Number.isFinite(lengthIn) && lengthIn > 0 ? lengthIn : 0;
  return [
    { xIn: 0, zIn: 0 },
    { xIn: w, zIn: 0 },
    { xIn: w, zIn: l },
    { xIn: 0, zIn: l },
  ];
}

/**
 * Computes the signed 2D area of a polygon in the XZ plane via the shoelace formula.
 * Positive for `[(0,0), (w,0), (w,l), (0,l)]` (CW in screen/plan Y-down, CCW in math XY).
 * @param {ReadonlyArray<Vertex2D>} vertices
 * @returns {number}
 */
export function computePolygonSignedArea(vertices) {
  if (!Array.isArray(vertices) || vertices.length < 3) {
    return 0;
  }
  let sum = 0;
  const n = vertices.length;
  for (let i = 0; i < n; i += 1) {
    const a = vertices[i];
    const b = vertices[(i + 1) % n];
    sum += a.xIn * b.zIn - b.xIn * a.zIn;
  }
  return cleanZero(sum * 0.5);
}

/**
 * Computes the axis-aligned bounding box and center of a 2D polygon.
 * @param {ReadonlyArray<Vertex2D>} vertices
 * @returns {PolygonBounds2D}
 */
export function computePolygonBounds(vertices) {
  if (!Array.isArray(vertices) || vertices.length === 0) {
    return {
      minX: 0,
      maxX: 0,
      minZ: 0,
      maxZ: 0,
      width: 0,
      length: 0,
      centerX: 0,
      centerZ: 0,
    };
  }
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (const v of vertices) {
    if (v.xIn < minX) {
      minX = v.xIn;
    }
    if (v.xIn > maxX) {
      maxX = v.xIn;
    }
    if (v.zIn < minZ) {
      minZ = v.zIn;
    }
    if (v.zIn > maxZ) {
      maxZ = v.zIn;
    }
  }
  const width = maxX - minX;
  const length = maxZ - minZ;
  return {
    minX,
    maxX,
    minZ,
    maxZ,
    width,
    length,
    centerX: (minX + maxX) * 0.5,
    centerZ: (minZ + maxZ) * 0.5,
  };
}

/**
 * Projects a point onto segment `[a, b]` and returns closest point, parameter `t in [0, 1]`, and squared distance.
 * @param {Point2D} pt
 * @param {Vertex2D} a
 * @param {Vertex2D} b
 * @returns {{ closest: Point2D, t: number, distSq: number }}
 */
function closestPointOnSegment(pt, a, b) {
  const dx = b.xIn - a.xIn;
  const dz = b.zIn - a.zIn;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < DEGENERATE_LEN_EPS * DEGENERATE_LEN_EPS) {
    const px = pt.x - a.xIn;
    const pz = pt.z - a.zIn;
    return {
      closest: { x: a.xIn, z: a.zIn },
      t: 0,
      distSq: px * px + pz * pz,
    };
  }
  const rawT = ((pt.x - a.xIn) * dx + (pt.z - a.zIn) * dz) / lenSq;
  const t = clamp(rawT, 0, 1);
  const cx = a.xIn + t * dx;
  const cz = a.zIn + t * dz;
  const rx = pt.x - cx;
  const rz = pt.z - cz;
  return {
    closest: { x: cx, z: cz },
    t,
    distSq: rx * rx + rz * rz,
  };
}

/**
 * Tests whether a 2D XZ point lies inside or on the boundary of a simple polygon.
 * Works for both CW and CCW winding and concave (e.g. L-shaped) polygons.
 * @param {Point2D} pt
 * @param {ReadonlyArray<Vertex2D>} vertices
 * @returns {boolean}
 */
export function isPointInPolygon2d(pt, vertices) {
  if (!Array.isArray(vertices) || vertices.length < 3) {
    return false;
  }
  if (!Number.isFinite(pt.x) || !Number.isFinite(pt.z)) {
    return false;
  }

  const n = vertices.length;
  const boundaryEpsSq = EPS * EPS;
  let inside = false;

  for (let i = 0; i < n; i += 1) {
    const a = vertices[i];
    const b = vertices[(i + 1) % n];
    if (closestPointOnSegment(pt, a, b).distSq <= boundaryEpsSq) {
      return true;
    }
    const crossesZ = a.zIn > pt.z !== b.zIn > pt.z;
    if (crossesZ) {
      const xIntersect = a.xIn + ((pt.z - a.zIn) * (b.xIn - a.xIn)) / (b.zIn - a.zIn);
      if (pt.x < xIntersect) {
        inside = !inside;
      }
    }
  }
  return inside;
}

/**
 * Computes geometry (start, end, length, unit tangent, inward normal, outward normal)
 * for the wall segment between `vertices[startIdx]` and `vertices[endIdx]`.
 * Derives inward vs outward normal from polygon winding sign so it works identically for CW and CCW polygons.
 * Safely handles degenerate zero-length edges without NaN or division by zero.
 * @param {ReadonlyArray<Vertex2D>} vertices
 * @param {number} startIdx
 * @param {number} endIdx
 * @returns {WallSegmentGeometry2D}
 */
export function computeWallSegmentGeometry(vertices, startIdx, endIdx) {
  if (!Array.isArray(vertices) || vertices.length === 0) {
    return {
      start: { xIn: 0, zIn: 0 },
      end: { xIn: 0, zIn: 0 },
      lengthIn: 0,
      tangent: { x: 1, z: 0 },
      inwardNormal: { x: 0, z: 1 },
      outwardNormal: { x: 0, z: -1 },
    };
  }
  const n = vertices.length;
  const sIdx = ((Math.trunc(startIdx) % n) + n) % n;
  const eIdx = ((Math.trunc(endIdx) % n) + n) % n;
  const start = vertices[sIdx];
  const end = vertices[eIdx];
  const dx = end.xIn - start.xIn;
  const dz = end.zIn - start.zIn;
  const lengthIn = Math.hypot(dx, dz);

  if (!Number.isFinite(lengthIn) || lengthIn < DEGENERATE_LEN_EPS) {
    return {
      start,
      end,
      lengthIn: 0,
      tangent: { x: 1, z: 0 },
      inwardNormal: { x: 0, z: 1 },
      outwardNormal: { x: 0, z: -1 },
    };
  }

  const tx = dx / lengthIn;
  const tz = dz / lengthIn;
  const signedArea = computePolygonSignedArea(vertices);
  const windingSign = signedArea >= 0 ? 1 : -1;

  return {
    start,
    end,
    lengthIn,
    tangent: { x: cleanZero(tx), z: cleanZero(tz) },
    inwardNormal: { x: cleanZero(-tz * windingSign), z: cleanZero(tx * windingSign) },
    outwardNormal: { x: cleanZero(tz * windingSign), z: cleanZero(-tx * windingSign) },
  };
}

/**
 * Computes the area-weighted centroid of a simple polygon (falling back to vertex average if degenerate).
 * @param {ReadonlyArray<Vertex2D>} vertices
 * @returns {Point2D}
 */
function computePolygonCentroid(vertices) {
  if (vertices.length === 0) {
    return { x: 0, z: 0 };
  }
  const area = computePolygonSignedArea(vertices);
  if (Math.abs(area) < DEGENERATE_LEN_EPS) {
    const bounds = computePolygonBounds(vertices);
    return { x: bounds.centerX, z: bounds.centerZ };
  }
  let cx = 0;
  let cz = 0;
  const n = vertices.length;
  for (let i = 0; i < n; i += 1) {
    const a = vertices[i];
    const b = vertices[(i + 1) % n];
    const cross = a.xIn * b.zIn - b.xIn * a.zIn;
    cx += (a.xIn + b.xIn) * cross;
    cz += (a.zIn + b.zIn) * cross;
  }
  const factor = 1 / (6 * area);
  return { x: cx * factor, z: cz * factor };
}

/**
 * Finds a guaranteed interior anchor point for any simple polygon (convex or concave L-shape).
 * Prefers the centroid when it is inside the polygon; otherwise searches interior scanline chords.
 * @param {ReadonlyArray<Vertex2D>} vertices
 * @returns {Point2D}
 */
function computeSafeInteriorPoint(vertices) {
  if (!Array.isArray(vertices) || vertices.length === 0) {
    return { x: 0, z: 0 };
  }
  const centroid = computePolygonCentroid(vertices);
  if (vertices.length < 3 || isPointInPolygon2d(centroid, vertices)) {
    return centroid;
  }

  const bounds = computePolygonBounds(vertices);
  const steps = 12;
  let bestPoint = centroid;
  let bestMinWallDistSq = -1;

  for (let iz = 1; iz < steps; iz += 1) {
    const z = bounds.minZ + (bounds.length * iz) / steps;
    /** @type {number[]} */
    const xs = [];
    for (let i = 0; i < vertices.length; i += 1) {
      const a = vertices[i];
      const b = vertices[(i + 1) % vertices.length];
      if (a.zIn > z !== b.zIn > z) {
        xs.push(a.xIn + ((z - a.zIn) * (b.xIn - a.xIn)) / (b.zIn - a.zIn));
      }
    }
    xs.sort((u, v) => u - v);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const candidate = { x: (xs[k] + xs[k + 1]) * 0.5, z };
      if (!isPointInPolygon2d(candidate, vertices)) {
        continue;
      }
      let minDistSq = Number.POSITIVE_INFINITY;
      for (let i = 0; i < vertices.length; i += 1) {
        const dSq = closestPointOnSegment(
          candidate,
          vertices[i],
          vertices[(i + 1) % vertices.length]
        ).distSq;
        if (dSq < minDistSq) {
          minDistSq = dSq;
        }
      }
      if (minDistSq > bestMinWallDistSq) {
        bestMinWallDistSq = minDistSq;
        bestPoint = candidate;
      }
    }
  }
  return bestPoint;
}

/**
 * Precomputes non-degenerate edge geometries and per-edge margins for polygon clamping.
 * @param {ReadonlyArray<Vertex2D>} vertices
 * @param {ReadonlyArray<number>} margins
 * @returns {Array<WallSegmentGeometry2D & { margin: number }>}
 */
function buildPolygonEdges(vertices, margins) {
  /** @type {Array<WallSegmentGeometry2D & { margin: number }>} */
  const edges = [];
  const n = vertices.length;
  for (let i = 0; i < n; i += 1) {
    const geom = computeWallSegmentGeometry(vertices, i, (i + 1) % n);
    if (geom.lengthIn < DEGENERATE_LEN_EPS) {
      continue;
    }
    const rawMargin = i < margins.length ? margins[i] : 0;
    const margin = Number.isFinite(rawMargin) && rawMargin > 0 ? rawMargin : 0;
    edges.push({ ...geom, margin });
  }
  return edges;
}

/**
 * Finds the nearest boundary projection on `edges` for a point `pt`.
 * @param {Point2D} pt
 * @param {ReadonlyArray<WallSegmentGeometry2D & { margin: number }>} edges
 * @returns {{ edge: WallSegmentGeometry2D & { margin: number }, closest: Point2D, t: number, distSq: number } | null}
 */
function findNearestEdgeProjection(pt, edges) {
  /** @type {{ edge: WallSegmentGeometry2D & { margin: number }, closest: Point2D, t: number, distSq: number } | null} */
  let best = null;
  for (const edge of edges) {
    const proj = closestPointOnSegment(pt, edge.start, edge.end);
    if (!best || proj.distSq < best.distSq) {
      best = { edge, ...proj };
    }
  }
  return best;
}

/**
 * Computes a single corrective displacement vector `{ dx, dz }` for one point `pt` against
 * `vertices` and `edges` (respecting per-edge inward margins). Returns `null` when valid.
 * @param {Point2D} pt
 * @param {ReadonlyArray<Vertex2D>} vertices
 * @param {ReadonlyArray<WallSegmentGeometry2D & { margin: number }>} edges
 * @returns {{ dx: number, dz: number, magnitude: number } | null}
 */
function computePointCorrection(pt, vertices, edges) {
  if (!isPointInPolygon2d(pt, vertices)) {
    const nearest = findNearestEdgeProjection(pt, edges);
    if (!nearest) {
      return null;
    }
    const targetX = nearest.closest.x + nearest.edge.inwardNormal.x * nearest.edge.margin;
    const targetZ = nearest.closest.z + nearest.edge.inwardNormal.z * nearest.edge.margin;
    const dx = targetX - pt.x;
    const dz = targetZ - pt.z;
    const mag = Math.hypot(dx, dz);
    if (mag < CONVERGENCE_EPS) {
      const nudge = Math.max(nearest.edge.margin, INTERIOR_NUDGE_EPS);
      return {
        dx: nearest.edge.inwardNormal.x * nudge,
        dz: nearest.edge.inwardNormal.z * nudge,
        magnitude: nudge,
      };
    }
    return { dx, dz, magnitude: mag };
  }

  let bestDx = 0;
  let bestDz = 0;
  let bestMag = 0;

  for (const edge of edges) {
    if (edge.margin <= 0) {
      continue;
    }
    const proj = closestPointOnSegment(pt, edge.start, edge.end);
    const dist = Math.sqrt(proj.distSq);
    const deficit = edge.margin - dist;
    if (deficit <= CONVERGENCE_EPS) {
      continue;
    }
    let dirX = edge.inwardNormal.x;
    let dirZ = edge.inwardNormal.z;
    if ((proj.t <= EPS || proj.t >= 1 - EPS) && dist > DEGENERATE_LEN_EPS) {
      dirX = (pt.x - proj.closest.x) / dist;
      dirZ = (pt.z - proj.closest.z) / dist;
    }
    if (deficit > bestMag) {
      bestMag = deficit;
      bestDx = dirX * deficit;
      bestDz = dirZ * deficit;
    }
  }

  return bestMag > CONVERGENCE_EPS ? { dx: bestDx, dz: bestDz, magnitude: bestMag } : null;
}

/**
 * Clamps a 2D point into a simple polygon inset by `marginIn` along every wall edge.
 * Works for both convex and concave (e.g. L-shaped) polygons with safe interior fallback.
 * @param {Point2D} pt
 * @param {ReadonlyArray<Vertex2D>} vertices
 * @param {number} [marginIn=0]
 * @returns {Point2D}
 */
export function clampPointToPolygon(pt, vertices, marginIn = 0) {
  if (!Array.isArray(vertices) || vertices.length < 3) {
    return {
      x: Number.isFinite(pt.x) ? pt.x : 0,
      z: Number.isFinite(pt.z) ? pt.z : 0,
    };
  }
  const safeMargin = Number.isFinite(marginIn) && marginIn > 0 ? marginIn : 0;
  const margins = new Array(vertices.length).fill(safeMargin);
  const edges = buildPolygonEdges(vertices, margins);
  if (edges.length < 3) {
    return computeSafeInteriorPoint(vertices);
  }

  let x = Number.isFinite(pt.x) ? pt.x : computeSafeInteriorPoint(vertices).x;
  let z = Number.isFinite(pt.z) ? pt.z : computeSafeInteriorPoint(vertices).z;

  for (let pass = 0; pass < MAX_POINT_CLAMP_PASSES; pass += 1) {
    const corr = computePointCorrection({ x, z }, vertices, edges);
    if (!corr) {
      break;
    }
    x += corr.dx;
    z += corr.dz;
  }

  if (!isPointInPolygon2d({ x, z }, vertices)) {
    return computeSafeInteriorPoint(vertices);
  }
  return { x: cleanZero(x), z: cleanZero(z) };
}

/**
 * Computes the 4 rotated XZ corners of one oriented bounding box (matching `geometryMath.js` angle convention).
 * @param {{ x: number, z: number, w: number, d: number, angle: number }} box
 * @returns {Point2D[]}
 */
function getSingleObbCorners(box) {
  const rad = degToRad(Number.isFinite(box.angle) ? box.angle : 0);
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const axX = cos;
  const axZ = -sin;
  const azX = sin;
  const azZ = cos;
  const hw = (Number.isFinite(box.w) ? Math.max(0, box.w) : 0) * 0.5;
  const hd = (Number.isFinite(box.d) ? Math.max(0, box.d) : 0) * 0.5;
  return [
    { x: box.x - axX * hw - azX * hd, z: box.z - axZ * hw - azZ * hd },
    { x: box.x + axX * hw - azX * hd, z: box.z + axZ * hw - azZ * hd },
    { x: box.x + axX * hw + azX * hd, z: box.z + axZ * hw + azZ * hd },
    { x: box.x - axX * hw + azX * hd, z: box.z - axZ * hw + azZ * hd },
  ];
}

/**
 * Computes all rotated XZ corners for a standard or compound (L-sectional / L-desk) item.
 * @param {{ x: number, z: number, w: number, d: number, angle: number, type?: string, parametricConfig?: Record<string, unknown> }} item
 * @returns {Point2D[]}
 */
function getItemObbCorners(item) {
  const parts = getCompoundObbFootprints(item);
  if (parts.length === 1) {
    return getSingleObbCorners(parts[0]);
  }
  /** @type {Point2D[]} */
  const corners = [];
  for (const part of parts) {
    corners.push(...getSingleObbCorners(part));
  }
  return corners;
}

/**
 * Iteratively projects an item center so all rotated OBB corners (4 for standard, 8 for L-shapes)
 * satisfy polygon containment and per-segment margins.
 * @param {{ x: number, z: number, w: number, d: number, angle: number, type?: string, parametricConfig?: Record<string, unknown> }} item
 * @param {Point2D} startCenter
 * @param {ReadonlyArray<Vertex2D>} vertices
 * @param {ReadonlyArray<WallSegmentGeometry2D & { margin: number }>} edges
 * @returns {{ center: Point2D, fits: boolean }}
 */
function projectItemInsidePolygon(item, startCenter, vertices, edges) {
  let cx = startCenter.x;
  let cz = startCenter.z;

  if (!isPointInPolygon2d({ x: cx, z: cz }, vertices)) {
    const clampedCenter = clampPointToPolygon({ x: cx, z: cz }, vertices, 0);
    cx = clampedCenter.x;
    cz = clampedCenter.z;
  }

  for (let pass = 0; pass < MAX_ITEM_CLAMP_PASSES; pass += 1) {
    const corners = getItemObbCorners({ ...item, x: cx, z: cz });
    /** @type {{ dx: number, dz: number, magnitude: number } | null} */
    let largest = null;
    for (const corner of corners) {
      const corr = computePointCorrection(corner, vertices, edges);
      if (corr && (!largest || corr.magnitude > largest.magnitude)) {
        largest = corr;
      }
    }
    if (!largest || largest.magnitude <= CONVERGENCE_EPS) {
      return { center: { x: cleanZero(cx), z: cleanZero(cz) }, fits: true };
    }
    cx += largest.dx;
    cz += largest.dz;
  }

  const finalCorners = getItemObbCorners({ ...item, x: cx, z: cz });
  const centerInside = isPointInPolygon2d({ x: cx, z: cz }, vertices);
  const allCornersValid =
    centerInside &&
    finalCorners.every((corner) => {
      const corr = computePointCorrection(corner, vertices, edges);
      return !corr || corr.magnitude <= 1e-2;
    });
  return { center: { x: cleanZero(cx), z: cleanZero(cz) }, fits: allCornersValid };
}

/**
 * Clamps a rotated OBB or compound L-shape furniture item into an arbitrary simple polygon
 * room with optional per-wall-segment inward margins (e.g. radiator or baseboard clearance).
 * Uses iterative inward projection with a safe interior centroid fallback if an item exceeds
 * a narrow alcove or the room footprint, guaranteeing finite results with zero NaN.
 * @param {{ x: number, z: number, w: number, d: number, angle: number, type?: string, parametricConfig?: Record<string, unknown> }} item
 * @param {ReadonlyArray<Vertex2D>} vertices
 * @param {ReadonlyArray<number>} [perSegmentMarginsIn=[]]
 * @returns {Point2D}
 */
export function clampItemToPolygonRoom(item, vertices, perSegmentMarginsIn = []) {
  if (!Array.isArray(vertices) || vertices.length < 3) {
    return {
      x: Number.isFinite(item.x) ? item.x : 0,
      z: Number.isFinite(item.z) ? item.z : 0,
    };
  }
  const safeInterior = computeSafeInteriorPoint(vertices);
  const edges = buildPolygonEdges(vertices, perSegmentMarginsIn);
  if (edges.length < 3) {
    return safeInterior;
  }

  const startCenter = {
    x: Number.isFinite(item.x) ? item.x : safeInterior.x,
    z: Number.isFinite(item.z) ? item.z : safeInterior.z,
  };
  const primary = projectItemInsidePolygon(item, startCenter, vertices, edges);
  if (primary.fits) {
    return primary.center;
  }

  const fromInterior = projectItemInsidePolygon(item, safeInterior, vertices, edges);
  if (fromInterior.fits) {
    return fromInterior.center;
  }

  return isPointInPolygon2d(primary.center, vertices) ? primary.center : safeInterior;
}

/**
 * Computes a wall opening's midpoint `{ x, z }` and unit `outwardNormal { x, z }` in room-local
 * coordinates along the specified wall segment.
 * @param {ReadonlyArray<Vertex2D>} vertices
 * @param {WallSegmentIndexRef} wallSegment
 * @param {number} offsetAlongWallIn
 * @param {number} openingWidthIn
 * @returns {OpeningLocalPose}
 */
export function computeOpeningLocalPose(vertices, wallSegment, offsetAlongWallIn, openingWidthIn) {
  const geom = computeWallSegmentGeometry(
    vertices,
    wallSegment.startVertexIdx,
    wallSegment.endVertexIdx
  );
  const safeWidth = Number.isFinite(openingWidthIn) ? clamp(openingWidthIn, 0, geom.lengthIn) : 0;
  const maxOffset = Math.max(0, geom.lengthIn - safeWidth);
  const safeOffset = Number.isFinite(offsetAlongWallIn)
    ? clamp(offsetAlongWallIn, 0, maxOffset)
    : 0;
  const midDist = safeOffset + safeWidth * 0.5;
  return {
    x: cleanZero(geom.start.xIn + geom.tangent.x * midDist),
    z: cleanZero(geom.start.zIn + geom.tangent.z * midDist),
    outwardNormal: geom.outwardNormal,
    inwardNormal: geom.inwardNormal,
    tangent: geom.tangent,
    wallLengthIn: geom.lengthIn,
  };
}

/**
 * Resolves a room's vertex array from `DoorwaySnapRoomInput`.
 * @param {DoorwaySnapRoomInput} room
 * @returns {ReadonlyArray<Vertex2D>}
 */
function extractRoomVertices(room) {
  if (room.perimeter && Array.isArray(room.perimeter.vertices)) {
    return room.perimeter.vertices;
  }
  if (Array.isArray(room.vertices)) {
    return room.vertices;
  }
  return [];
}

/**
 * Resolves the wall segment vertex index pair for a doorway opening input.
 * @param {DoorwaySnapRoomInput} room
 * @param {DoorwaySnapOpeningInput} opening
 * @param {ReadonlyArray<Vertex2D>} vertices
 * @returns {WallSegmentIndexRef}
 */
function resolveOpeningWallSegmentRef(room, opening, vertices) {
  if (opening.wallSegment) {
    return opening.wallSegment;
  }
  if (typeof opening.startVertexIdx === 'number' && typeof opening.endVertexIdx === 'number') {
    return { startVertexIdx: opening.startVertexIdx, endVertexIdx: opening.endVertexIdx };
  }
  if (typeof opening.wallId === 'string' && Array.isArray(room.wallSegments)) {
    const match = room.wallSegments.find(
      (seg) => seg.wallId === opening.wallId || seg.id === opening.wallId
    );
    if (match) {
      return { startVertexIdx: match.startVertexIdx, endVertexIdx: match.endVertexIdx };
    }
  }
  return { startVertexIdx: 0, endVertexIdx: vertices.length > 1 ? 1 : 0 };
}

/**
 * Resolves the local pose (center + outward normal) of a doorway opening on a room.
 * @param {DoorwaySnapRoomInput} room
 * @param {DoorwaySnapOpeningInput} opening
 * @returns {{ x: number, z: number, outwardNormal: Point2D }}
 */
function resolveOpeningLocalPose(room, opening) {
  if (opening.localCenter && opening.localOutwardNormal) {
    const len = Math.hypot(opening.localOutwardNormal.x, opening.localOutwardNormal.z);
    const nx = len > DEGENERATE_LEN_EPS ? opening.localOutwardNormal.x / len : 1;
    const nz = len > DEGENERATE_LEN_EPS ? opening.localOutwardNormal.z / len : 0;
    return {
      x: opening.localCenter.x,
      z: opening.localCenter.z,
      outwardNormal: { x: cleanZero(nx), z: cleanZero(nz) },
    };
  }

  const vertices = extractRoomVertices(room);
  const segRef = resolveOpeningWallSegmentRef(room, opening, vertices);
  const offset = opening.offsetAlongWallIn ?? opening.offsetIn ?? 0;
  const width = opening.openingWidthIn ?? opening.widthIn ?? 0;
  return computeOpeningLocalPose(vertices, segRef, offset, width);
}

/**
 * Computes the exact 2D SE(2) `floorTransform` (`{ originXIn, originZIn, rotationDeg }`) for `roomB`
 * so that doorway `openingB` snaps cleanly across a shared wall of `sharedWallThicknessIn` from
 * fixed `roomA`'s doorway `openingA`:
 * 1. `openingB`'s floor-space `outwardNormal` points strictly opposite (`-outwardNormalA_floor`).
 * 2. `openingB`'s floor-space midpoint sits at `centerA_floor + outwardNormalA_floor * sharedWallThicknessIn`.
 *
 * Works for orthogonal (`0°`, `90°`, `180°`, `270°`) and arbitrary oblique (`45°`, etc.) walls.
 * @param {DoorwaySnapRoomInput} roomA
 * @param {DoorwaySnapOpeningInput} openingA
 * @param {DoorwaySnapRoomInput} roomB
 * @param {DoorwaySnapOpeningInput} openingB
 * @param {number} [sharedWallThicknessIn=4.5]
 * @returns {FloorTransform2D}
 */
export function computeDoorwaySnapTransform(
  roomA,
  openingA,
  roomB,
  openingB,
  sharedWallThicknessIn = 4.5
) {
  const tfA = roomA.floorTransform ?? { originXIn: 0, originZIn: 0, rotationDeg: 0 };
  const thickness =
    Number.isFinite(sharedWallThicknessIn) && sharedWallThicknessIn >= 0
      ? sharedWallThicknessIn
      : 4.5;

  const poseA = resolveOpeningLocalPose(roomA, openingA);
  const poseB = resolveOpeningLocalPose(roomB, openingB);

  const centerAFloor = localToFloorPoint({ x: poseA.x, z: poseA.z }, tfA);
  const outwardAFloor = localToFloorVector(poseA.outwardNormal, tfA.rotationDeg);

  const targetOutwardBFloor = { x: -outwardAFloor.x, z: -outwardAFloor.z };
  const targetCenterBFloor = {
    x: centerAFloor.x + outwardAFloor.x * thickness,
    z: centerAFloor.z + outwardAFloor.z * thickness,
  };

  const targetAngleRad = Math.atan2(targetOutwardBFloor.z, targetOutwardBFloor.x);
  const localBAngleRad = Math.atan2(poseB.outwardNormal.z, poseB.outwardNormal.x);
  const rotationDeg = normalizeContinuousAngleDeg(radToDeg(targetAngleRad - localBAngleRad));

  const rotatedCenterB = localToFloorVector({ x: poseB.x, z: poseB.z }, rotationDeg);
  return {
    originXIn: cleanZero(targetCenterBFloor.x - rotatedCenterB.x),
    originZIn: cleanZero(targetCenterBFloor.z - rotatedCenterB.z),
    rotationDeg,
  };
}
