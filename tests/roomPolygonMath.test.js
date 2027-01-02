import { describe, expect, it } from 'vitest';
import {
  clampItemToPolygonRoom,
  clampPointToPolygon,
  computeDoorwaySnapTransform,
  computeOpeningLocalPose,
  computePolygonBounds,
  computePolygonSignedArea,
  computeWallSegmentGeometry,
  degToRad,
  floorToLocalPoint,
  isPointInPolygon2d,
  localToFloorPoint,
  localToFloorVector,
  rectPerimeterVertices,
} from '../src/domain/roomPolygonMath.js';

const L_SHAPED_VERTICES = [
  { xIn: 0, zIn: 0 },
  { xIn: 140, zIn: 0 },
  { xIn: 140, zIn: 70 },
  { xIn: 70, zIn: 70 },
  { xIn: 70, zIn: 140 },
  { xIn: 0, zIn: 140 },
];

describe('roomPolygonMath 2D polygon geometry and SE(2) transforms', () => {
  it('computes rectangular vertices, signed area, bounds, and winding-invariant wall normals', () => {
    const rect = rectPerimeterVertices(108, 168);
    expect(rect).toEqual([
      { xIn: 0, zIn: 0 },
      { xIn: 108, zIn: 0 },
      { xIn: 108, zIn: 168 },
      { xIn: 0, zIn: 168 },
    ]);
    expect(computePolygonSignedArea(rect)).toBe(108 * 168);

    const reversed = [...rect].reverse();
    expect(computePolygonSignedArea(reversed)).toBe(-108 * 168);

    const bounds = computePolygonBounds(rect);
    expect(bounds).toEqual({
      minX: 0,
      maxX: 108,
      minZ: 0,
      maxZ: 168,
      width: 108,
      length: 168,
      centerX: 54,
      centerZ: 84,
    });

    // Edge (0,0)->(108,0) on top (Z=0): inward is +Z, outward is -Z regardless of winding
    const topCw = computeWallSegmentGeometry(rect, 0, 1);
    expect(topCw.lengthIn).toBe(108);
    expect(topCw.inwardNormal).toEqual({ x: 0, z: 1 });
    expect(topCw.outwardNormal).toEqual({ x: 0, z: -1 });

    // Reversed edge (108,0)->(0,0) in reversed polygon: indices 2 -> 3
    const topCcw = computeWallSegmentGeometry(reversed, 2, 3);
    expect(topCcw.lengthIn).toBe(108);
    expect(topCcw.inwardNormal).toEqual({ x: 0, z: 1 });
    expect(topCcw.outwardNormal).toEqual({ x: 0, z: -1 });
  });

  it('handles degenerate zero-length edges cleanly without NaN', () => {
    const degenerate = [
      { xIn: 10, zIn: 10 },
      { xIn: 10, zIn: 10 },
      { xIn: 50, zIn: 10 },
      { xIn: 50, zIn: 50 },
    ];
    const seg = computeWallSegmentGeometry(degenerate, 0, 1);
    expect(seg.lengthIn).toBe(0);
    expect(Number.isFinite(seg.inwardNormal.x)).toBe(true);
    expect(Number.isFinite(seg.inwardNormal.z)).toBe(true);
    expect(Number.isFinite(seg.outwardNormal.x)).toBe(true);
    expect(Number.isFinite(seg.outwardNormal.z)).toBe(true);
  });

  it('round-trips localToFloorPoint and floorToLocalPoint matching Three.js rotation.y = -rad', () => {
    const angles = [0, 45, 90, 135, 180, 270, 315];
    const localPt = { x: 37.5, z: 82.25 };

    for (const rotationDeg of angles) {
      const tf = { originXIn: 120.5, originZIn: -44.25, rotationDeg };
      const floorPt = localToFloorPoint(localPt, tf);

      // Verify exact match with Three.js Matrix4.makeRotationY(-degToRad(rotationDeg))
      const thetaY = -degToRad(rotationDeg);
      const expectedX = tf.originXIn + localPt.x * Math.cos(thetaY) + localPt.z * Math.sin(thetaY);
      const expectedZ = tf.originZIn - localPt.x * Math.sin(thetaY) + localPt.z * Math.cos(thetaY);
      expect(floorPt.x).toBeCloseTo(expectedX, 9);
      expect(floorPt.z).toBeCloseTo(expectedZ, 9);

      const back = floorToLocalPoint(floorPt, tf);
      expect(back.x).toBeCloseTo(localPt.x, 9);
      expect(back.z).toBeCloseTo(localPt.z, 9);
    }
  });

  it('accurately tests point-in-polygon and clamps points in concave L-shaped rooms', () => {
    expect(isPointInPolygon2d({ x: 35, z: 35 }, L_SHAPED_VERTICES)).toBe(true);
    expect(isPointInPolygon2d({ x: 110, z: 35 }, L_SHAPED_VERTICES)).toBe(true);
    expect(isPointInPolygon2d({ x: 35, z: 110 }, L_SHAPED_VERTICES)).toBe(true);
    expect(isPointInPolygon2d({ x: 70, z: 70 }, L_SHAPED_VERTICES)).toBe(true); // reflex corner
    expect(isPointInPolygon2d({ x: 105, z: 105 }, L_SHAPED_VERTICES)).toBe(false); // exterior notch
    expect(isPointInPolygon2d({ x: -10, z: 50 }, L_SHAPED_VERTICES)).toBe(false);

    // Works identically for reversed winding
    const reversedL = [...L_SHAPED_VERTICES].reverse();
    expect(isPointInPolygon2d({ x: 35, z: 110 }, reversedL)).toBe(true);
    expect(isPointInPolygon2d({ x: 105, z: 105 }, reversedL)).toBe(false);

    // Point in lower wing stays untouched when well inside margin
    const intact = clampPointToPolygon({ x: 35, z: 110 }, L_SHAPED_VERTICES, 4);
    expect(intact.x).toBeCloseTo(35, 5);
    expect(intact.z).toBeCloseTo(110, 5);

    // Point inside the exterior notch clamps back into the L-shaped interior
    const clampedFromNotch = clampPointToPolygon({ x: 105, z: 105 }, L_SHAPED_VERTICES, 3);
    expect(isPointInPolygon2d(clampedFromNotch, L_SHAPED_VERTICES)).toBe(true);
    expect(clampedFromNotch.x <= 67.01 || clampedFromNotch.z <= 67.01).toBe(true);

    // Oversized margin falls back to a finite interior point without NaN
    const hugeMargin = clampPointToPolygon({ x: 200, z: 200 }, L_SHAPED_VERTICES, 500);
    expect(Number.isFinite(hugeMargin.x)).toBe(true);
    expect(Number.isFinite(hugeMargin.z)).toBe(true);
    expect(isPointInPolygon2d(hugeMargin, L_SHAPED_VERTICES)).toBe(true);
  });

  it('clamps axis-aligned and rotated OBBs inside rectangular and L-shaped rooms with margins', () => {
    const rect = rectPerimeterVertices(108, 168);
    // Edge 0 (Z=0) has 3.8" radiator margin; Edge 2 (Z=168) has 0.8" baseboard margin
    const margins = [3.8, 0, 0.8, 0];

    const clampedTopLeft = clampItemToPolygonRoom(
      { x: -20, z: -10, w: 40, d: 20, angle: 0 },
      rect,
      margins
    );
    expect(clampedTopLeft.x).toBeCloseTo(20, 3);
    expect(clampedTopLeft.z).toBeCloseTo(13.8, 3);

    const clampedBottomRight = clampItemToPolygonRoom(
      { x: 140, z: 200, w: 40, d: 20, angle: 0 },
      rect,
      margins
    );
    expect(clampedBottomRight.x).toBeCloseTo(88, 3);
    expect(clampedBottomRight.z).toBeCloseTo(157.2, 3);

    // Rotated 45° item near corner keeps all 4 rotated corners inside rectangle
    const rotatedItem = { x: 105, z: 10, w: 30, d: 20, angle: 45 };
    const clampedRot = clampItemToPolygonRoom(rotatedItem, rect, margins);
    const rad = degToRad(45);
    const halfSpan = (30 * Math.abs(Math.cos(rad)) + 20 * Math.abs(Math.sin(rad))) / 2;
    expect(clampedRot.x).toBeLessThanOrEqual(108 - halfSpan + 0.05);
    expect(clampedRot.z).toBeGreaterThanOrEqual(3.8 + halfSpan - 0.05);

    // L-shaped room: item pushed into exterior notch clamps back into L interior
    const clampedInL = clampItemToPolygonRoom(
      { x: 100, z: 100, w: 30, d: 30, angle: 0 },
      L_SHAPED_VERTICES
    );
    expect(isPointInPolygon2d(clampedInL, L_SHAPED_VERTICES)).toBe(true);

    // Oversized item larger than room falls back safely without NaN
    const oversized = clampItemToPolygonRoom(
      { x: 300, z: -50, w: 300, d: 300, angle: 30 },
      L_SHAPED_VERTICES
    );
    expect(Number.isFinite(oversized.x)).toBe(true);
    expect(Number.isFinite(oversized.z)).toBe(true);
    expect(isPointInPolygon2d(oversized, L_SHAPED_VERTICES)).toBe(true);
  });

  it('snaps doorways in 2D SE(2) across 0°, 90°, 180°, 270°, and 45° oblique walls', () => {
    const sharedThickness = 4.5;
    const roomA = {
      perimeter: { vertices: rectPerimeterVertices(108, 168) },
      floorTransform: { originXIn: 24, originZIn: -12, rotationDeg: 0 },
    };
    const roomB = {
      perimeter: { vertices: rectPerimeterVertices(120, 144) },
      floorTransform: { originXIn: 0, originZIn: 0, rotationDeg: 0 },
    };

    const orthogonalCases = [
      { label: '0° (east-facing to west-facing)', rotA: 0, segA: [1, 2], segB: [3, 0] },
      { label: '90° (roomA rotated 90°)', rotA: 90, segA: [1, 2], segB: [0, 1] },
      { label: '180° (opposite walls)', rotA: 180, segA: [0, 1], segB: [0, 1] },
      { label: '270° (roomA rotated 270°)', rotA: 270, segA: [2, 3], segB: [1, 2] },
    ];

    for (const tc of orthogonalCases) {
      const fixedRoomA = {
        ...roomA,
        floorTransform: { ...roomA.floorTransform, rotationDeg: tc.rotA },
      };
      const openingA = {
        wallSegment: { startVertexIdx: tc.segA[0], endVertexIdx: tc.segA[1] },
        offsetAlongWallIn: 30,
        openingWidthIn: 32,
      };
      const openingB = {
        wallSegment: { startVertexIdx: tc.segB[0], endVertexIdx: tc.segB[1] },
        offsetAlongWallIn: 40,
        openingWidthIn: 32,
      };

      const tfB = computeDoorwaySnapTransform(
        fixedRoomA,
        openingA,
        roomB,
        openingB,
        sharedThickness
      );

      const poseA = computeOpeningLocalPose(
        fixedRoomA.perimeter.vertices,
        openingA.wallSegment,
        openingA.offsetAlongWallIn,
        openingA.openingWidthIn
      );
      const poseB = computeOpeningLocalPose(
        roomB.perimeter.vertices,
        openingB.wallSegment,
        openingB.offsetAlongWallIn,
        openingB.openingWidthIn
      );

      const centerAFloor = localToFloorPoint(poseA, fixedRoomA.floorTransform);
      const outwardAFloor = localToFloorVector(
        poseA.outwardNormal,
        fixedRoomA.floorTransform.rotationDeg
      );
      const centerBFloor = localToFloorPoint(poseB, tfB);
      const outwardBFloor = localToFloorVector(poseB.outwardNormal, tfB.rotationDeg);

      // 1. Outward normals are strictly anti-parallel (dot = -1)
      expect(outwardBFloor.x).toBeCloseTo(-outwardAFloor.x, 8);
      expect(outwardBFloor.z).toBeCloseTo(-outwardAFloor.z, 8);
      const dot = outwardAFloor.x * outwardBFloor.x + outwardAFloor.z * outwardBFloor.z;
      expect(dot).toBeCloseTo(-1, 8);

      // 2. Doorway midpoints are separated by exact sharedWallThicknessIn along outwardNormalA
      expect(centerBFloor.x).toBeCloseTo(centerAFloor.x + outwardAFloor.x * sharedThickness, 8);
      expect(centerBFloor.z).toBeCloseTo(centerAFloor.z + outwardAFloor.z * sharedThickness, 8);
    }

    // 45° oblique wall chamfer on Room A snapped to rectangular Room B
    const obliqueRoomA = {
      perimeter: {
        vertices: [
          { xIn: 0, zIn: 0 },
          { xIn: 100, zIn: 0 },
          { xIn: 160, zIn: 60 }, // 45° oblique edge (indices 1 -> 2)
          { xIn: 160, zIn: 140 },
          { xIn: 0, zIn: 140 },
        ],
      },
      floorTransform: { originXIn: 10, originZIn: 20, rotationDeg: 0 },
    };
    const obliqueOpeningA = {
      wallSegment: { startVertexIdx: 1, endVertexIdx: 2 },
      offsetAlongWallIn: 20,
      openingWidthIn: 36,
    };
    const rectOpeningB = {
      wallSegment: { startVertexIdx: 3, endVertexIdx: 0 },
      offsetAlongWallIn: 50,
      openingWidthIn: 36,
    };

    const obliqueTfB = computeDoorwaySnapTransform(
      obliqueRoomA,
      obliqueOpeningA,
      roomB,
      rectOpeningB,
      6
    );
    expect(obliqueTfB.rotationDeg).toBeCloseTo(315, 6);

    const poseAObl = computeOpeningLocalPose(
      obliqueRoomA.perimeter.vertices,
      obliqueOpeningA.wallSegment,
      obliqueOpeningA.offsetAlongWallIn,
      obliqueOpeningA.openingWidthIn
    );
    const poseBObl = computeOpeningLocalPose(
      roomB.perimeter.vertices,
      rectOpeningB.wallSegment,
      rectOpeningB.offsetAlongWallIn,
      rectOpeningB.openingWidthIn
    );

    const cA = localToFloorPoint(poseAObl, obliqueRoomA.floorTransform);
    const nA = localToFloorVector(poseAObl.outwardNormal, obliqueRoomA.floorTransform.rotationDeg);
    const cB = localToFloorPoint(poseBObl, obliqueTfB);
    const nB = localToFloorVector(poseBObl.outwardNormal, obliqueTfB.rotationDeg);

    expect(nB.x).toBeCloseTo(-nA.x, 8);
    expect(nB.z).toBeCloseTo(-nA.z, 8);
    expect(cB.x).toBeCloseTo(cA.x + nA.x * 6, 8);
    expect(cB.z).toBeCloseTo(cA.z + nA.z * 6, 8);
  });
});
