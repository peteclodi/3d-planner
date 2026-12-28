import * as THREE from 'three';
import { ContextTargetKind, FeatureId, WallId } from '../domain/enums.js';
import { clamp, computeCeilingHeightAtX } from '../domain/geometryMath.js';
import { computeClockHandAngles, formatClockTime } from '../domain/roomClock.js';
import { tagContextTarget, tagFeatureTarget } from './roomHelpersBuilder.js';

const CLOCK_RADIUS = 7.5;
const HOUSING_DEPTH = 1.6;

/**
 * @typedef {Object} WallClockController
 * @property {(date: Date) => void} setTime
 */

/**
 * @typedef {Object} WallClockResult
 * @property {THREE.Group} group
 * @property {WallClockController} controller
 */

/**
 * Builds a single clock hand pivot group extending along +Y from the dial center.
 * @param {string} name
 * @param {number} width
 * @param {number} length
 * @param {number} thickness
 * @param {number} tailLength
 * @param {number} zPos
 * @param {number} color
 * @returns {THREE.Group}
 */
function createHandPivot(name, width, length, thickness, tailLength, zPos, color) {
  const pivot = new THREE.Group();
  pivot.name = name;
  pivot.position.set(0, 0, zPos);

  const totalLen = length + tailLength;
  const handMesh = new THREE.Mesh(
    new THREE.BoxGeometry(width, totalLen, thickness),
    new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.35 })
  );
  handMesh.position.set(0, (length - tailLength) / 2, 0);
  pivot.add(handMesh);
  return pivot;
}

/**
 * Builds and mounts a working 3D analog wall clock on the interior face of the West wall (Z=0)
 * at the corner with the South knee wall (X=0), kept clear of the sloped trim, radiator, and window.
 * @param {THREE.Object3D} westWall
 * @param {Object} params
 * @param {import('../domain/roomConfig.js').RoomConfig} params.cfg
 * @param {number} params.minWinX
 * @param {import('./textureProvider.js').TextureProvider} params.textureProvider
 * @returns {WallClockResult}
 */
export function addWestWallClock(westWall, { cfg, minWinX, textureProvider }) {
  const group = new THREE.Group();
  group.name = 'west-wall-clock';

  const maxAllowedX = Math.max(CLOCK_RADIUS + 2, minWinX - CLOCK_RADIUS - 4);
  const clockX = clamp(21, CLOCK_RADIUS + 2, maxAllowedX);
  const ceilAtClockLeft = computeCeilingHeightAtX(Math.max(0, clockX - CLOCK_RADIUS), cfg);
  const maxSafeY = ceilAtClockLeft - 4.5 - CLOCK_RADIUS;
  const minSafeY = cfg.radHeight + CLOCK_RADIUS + 4;
  const clockY = clamp(maxSafeY, minSafeY, Math.max(minSafeY, maxSafeY));
  group.position.set(clockX, clockY, 0.05);

  // Rich espresso mahogany outer housing
  const housing = new THREE.Mesh(
    new THREE.CylinderGeometry(CLOCK_RADIUS, CLOCK_RADIUS, HOUSING_DEPTH, 32),
    new THREE.MeshStandardMaterial({ color: 0x3b1d0c, roughness: 0.52, metalness: 0.08 })
  );
  housing.rotation.x = Math.PI / 2;
  housing.position.set(0, 0, HOUSING_DEPTH / 2);
  housing.castShadow = true;
  group.add(housing);

  // Brushed brass bezel rim
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(CLOCK_RADIUS - 0.25, 0.34, 12, 36),
    new THREE.MeshStandardMaterial({ color: 0xd9a84e, metalness: 0.68, roughness: 0.32 })
  );
  rim.position.set(0, 0, HOUSING_DEPTH);
  group.add(rim);

  // Crisp bright white dial face with emissiveMap so black numerals pop even at night
  const dialTex = textureProvider.getWallClockFaceTexture?.() ?? null;
  const dialMat = dialTex
    ? new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: dialTex,
        emissive: 0xffffff,
        emissiveMap: dialTex,
        emissiveIntensity: 0.24,
        roughness: 0.68,
      })
    : new THREE.MeshStandardMaterial({
        color: 0xfdfbf7,
        emissive: 0x3b3528,
        emissiveIntensity: 0.18,
        roughness: 0.72,
      });
  const dial = new THREE.Mesh(new THREE.CircleGeometry(CLOCK_RADIUS - 0.5, 36), dialMat);
  dial.position.set(0, 0, HOUSING_DEPTH + 0.02);
  group.add(dial);

  // Hour, minute, and second hands rotating clockwise via negative Z
  const hourPivot = createHandPivot(
    'clock-hour-pivot',
    0.55,
    CLOCK_RADIUS * 0.48,
    0.08,
    0.5,
    HOUSING_DEPTH + 0.1,
    0x111827
  );
  const minutePivot = createHandPivot(
    'clock-minute-pivot',
    0.38,
    CLOCK_RADIUS * 0.72,
    0.08,
    0.6,
    HOUSING_DEPTH + 0.16,
    0x1f2937
  );
  const secondPivot = createHandPivot(
    'clock-second-pivot',
    0.18,
    CLOCK_RADIUS * 0.86,
    0.06,
    1.15,
    HOUSING_DEPTH + 0.22,
    0xdc2626
  );
  group.add(hourPivot, minutePivot, secondPivot);

  // Central brass cap
  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.42, 0.22, 16),
    new THREE.MeshStandardMaterial({ color: 0xd4a34a, metalness: 0.72, roughness: 0.3 })
  );
  cap.rotation.x = Math.PI / 2;
  cap.position.set(0, 0, HOUSING_DEPTH + 0.28);
  group.add(cap);

  // Subtle clear protective lens
  const lens = new THREE.Mesh(
    new THREE.CircleGeometry(CLOCK_RADIUS - 0.5, 32),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.12,
      metalness: 0.08,
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
    })
  );
  lens.position.set(0, 0, HOUSING_DEPTH + 0.32);
  group.add(lens);

  const wallTarget = { kind: ContextTargetKind.WALL, wallId: WallId.WEST };
  const featureTarget = {
    kind: ContextTargetKind.FEATURE,
    featureId: FeatureId.WALL_WEST,
    label: 'West Wall Clock',
  };
  group.traverse((child) => {
    tagContextTarget(child, wallTarget);
    tagFeatureTarget(child, featureTarget);
  });
  tagContextTarget(group, wallTarget);
  tagFeatureTarget(group, featureTarget);

  const setTime = (/** @type {Date} */ date) => {
    const angles = computeClockHandAngles(date);
    hourPivot.rotation.z = angles.hourZ;
    minutePivot.rotation.z = angles.minuteZ;
    secondPivot.rotation.z = angles.secondZ;
    featureTarget.label = `West Wall Clock (${formatClockTime(date)})`;
  };

  westWall.add(group);
  return { group, controller: { setTime } };
}
