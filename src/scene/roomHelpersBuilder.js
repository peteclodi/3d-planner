import * as THREE from 'three';

import { clamp } from '../domain/geometryMath.js';

/**
 * Tags a mesh or group with a right-click context menu target descriptor.
 * @param {THREE.Object3D} object
 * @param {Record<string, string>} target
 */
export function tagContextTarget(object, target) {
  object.userData.contextTarget = target;
}

/**
 * Tags a mesh or group as a selectable, hoverable room feature.
 * @param {THREE.Object3D} object
 * @param {{ kind: string, featureId: string, label: string }} target
 */
export function tagFeatureTarget(object, target) {
  object.userData.featureTarget = target;
}

/**
 * Normalizes ExtrudeGeometry UVs from world-inch coordinates into repeating plank scale.
 * @param {THREE.BufferGeometry} geometry
 * @param {number} [scaleU=108]
 * @param {number} [scaleV=96]
 */
export function normalizeExtrudeWallUVs(geometry, scaleU = 108, scaleV = 96) {
  const uv = geometry.attributes.uv;
  if (!uv) {
    return;
  }
  const safeU = Math.max(1, scaleU);
  const safeV = Math.max(1, scaleV);
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) / safeU, uv.getY(i) / safeV);
  }
  uv.needsUpdate = true;
}

/**
 * Adds a clockwise rectangular hole path inside a wall shape if dimensions are valid.
 * @param {THREE.Shape} shape
 * @param {number} xMin
 * @param {number} yMin
 * @param {number} xMax
 * @param {number} yMax
 * @returns {boolean} True if the hole was added.
 */
export function addRectangularHole(shape, xMin, yMin, xMax, yMax) {
  if (xMax - xMin < 1 || yMax - yMin < 1) {
    return false;
  }
  const hole = new THREE.Path();
  hole.moveTo(xMin, yMin);
  hole.lineTo(xMin, yMax);
  hole.lineTo(xMax, yMax);
  hole.lineTo(xMax, yMin);
  hole.closePath();
  shape.holes.push(hole);
  return true;
}

/**
 * Creates a rectangular wall profile with a true floor-to-header doorway cutout
 * traced directly in the outer contour (avoiding a degenerate bottom sliver).
 * @param {number} length
 * @param {number} height
 * @param {number} doorStart
 * @param {number} doorEnd
 * @param {number} doorHeight
 * @returns {THREE.Shape}
 */
export function createWallShapeWithDoorway(length, height, doorStart, doorEnd, doorHeight) {
  const d0 = clamp(Math.min(doorStart, doorEnd), 0.25, Math.max(0.5, length - 0.5));
  const d1 = clamp(Math.max(doorStart, doorEnd), d0 + 0.5, Math.max(d0 + 0.5, length - 0.25));
  const dH = clamp(doorHeight, 1, Math.max(1, height - 0.5));

  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(d0, 0);
  shape.lineTo(d0, dH);
  shape.lineTo(d1, dH);
  shape.lineTo(d1, 0);
  shape.lineTo(length, 0);
  shape.lineTo(length, height);
  shape.lineTo(0, height);
  shape.closePath();
  return shape;
}

/**
 * Creates a wall material using either the natural pine texture or a custom solid paint color.
 * @param {string} colorHex
 * @param {THREE.MeshStandardMaterial} defaultPineMat
 * @param {boolean} isDrywall
 * @returns {THREE.MeshStandardMaterial}
 */
export function createWallMaterial(colorHex, defaultPineMat, isDrywall) {
  if (isDrywall) {
    return new THREE.MeshStandardMaterial({
      color: colorHex || '#f1ede6',
      roughness: 0.9,
      side: THREE.DoubleSide,
    });
  }
  if (colorHex) {
    return new THREE.MeshStandardMaterial({
      color: colorHex,
      roughness: 0.82,
      side: THREE.DoubleSide,
    });
  }
  return defaultPineMat;
}

/**
 * Creates a sloped wall profile shape matching the West knee wall and ceiling slope.
 * @param {number} width
 * @param {number} ceilingH
 * @param {number} kneeWallH
 * @param {number} slopeRun
 * @returns {THREE.Shape}
 */
export function createGableWallShape(width, ceilingH, kneeWallH, slopeRun) {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(width, 0);
  shape.lineTo(width, ceilingH);
  shape.lineTo(slopeRun, ceilingH);
  shape.lineTo(0, kneeWallH);
  shape.closePath();
  return shape;
}

/**
 * Creates a scalloped gingerbread wood trim bar along a wall or valance edge.
 * @param {THREE.Object3D} parent
 * @param {number} length
 * @param {number} height
 * @param {number} depth
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {number} [rotY=0]
 * @param {number} [rotZ=0]
 * @param {number} [color=0x8b4d22]
 * @returns {THREE.Mesh}
 */
export function addScallopedTrim(
  parent,
  length,
  height,
  depth,
  x,
  y,
  z,
  rotY = 0,
  rotZ = 0,
  color = 0x8b4d22
) {
  const shape = new THREE.Shape();
  const scallopW = 6;
  const count = Math.max(1, Math.floor(length / scallopW));
  const actualW = length / count;

  shape.moveTo(0, 0);
  shape.lineTo(length, 0);
  shape.lineTo(length, height);
  for (let i = count; i > 0; i--) {
    const xEnd = (i - 1) * actualW;
    const xMid = xEnd + actualW / 2;
    shape.quadraticCurveTo(xMid, height - Math.min(3.2, height * 0.65), xEnd, height);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  geo.rotateX(Math.PI);
  geo.translate(-length / 2, height / 2, -depth / 2);
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.7 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.rotation.set(0, rotY, rotZ);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

/**
 * Builds the 1-foot floor reference grid sharing one LineBasicMaterial.
 * @param {number} width
 * @param {number} length
 * @returns {THREE.Group}
 */
export function buildFloorGrid(width, length) {
  const gridGroup = new THREE.Group();
  const gridMat = new THREE.LineBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.22,
  });
  for (let gx = 0; gx <= width; gx += 12) {
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(gx, 0.2, 0),
      new THREE.Vector3(gx, 0.2, length),
    ]);
    gridGroup.add(new THREE.Line(geo, gridMat));
  }
  for (let gz = 0; gz <= length; gz += 12) {
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0.2, gz),
      new THREE.Vector3(width, 0.2, gz),
    ]);
    gridGroup.add(new THREE.Line(geo, gridMat));
  }
  return gridGroup;
}

/**
 * Creates a door swing quarter-circle arc helper on the floor plane.
 * @param {THREE.Group} helpersGroup
 * @param {number} x
 * @param {number} z
 * @param {number} radius
 * @param {number} startAngle
 * @param {number} endAngle
 * @param {number} color
 * @returns {THREE.Line}
 */
export function addSwingArc(helpersGroup, x, z, radius, startAngle, endAngle, color) {
  const curve = new THREE.EllipseCurve(0, 0, radius, radius, startAngle, endAngle, false, 0);
  const points = curve.getPoints(24);
  const pts = points.map((p) => new THREE.Vector3(p.x, 0.35, p.y));
  pts.push(new THREE.Vector3(0, 0.35, 0));
  pts.push(pts[0].clone());
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.85 });
  const line = new THREE.Line(geo, mat);
  line.position.set(x, 0, z);
  helpersGroup.add(line);
  return line;
}
