import * as THREE from 'three';
import { ClosetVisitor, ContextTargetKind, DoorId, FeatureId } from '../domain/enums.js';
import { clamp } from '../domain/geometryMath.js';
import { tagContextTarget, tagFeatureTarget } from './roomHelpersBuilder.js';

const ALCOVE_DEPTH = 22;
const WALL_SLAB_T = 1.2;

/**
 * Adds a thin box mesh inside the given parent group at local coordinates.
 * @param {THREE.Group} parent
 * @param {number} w
 * @param {number} h
 * @param {number} d
 * @param {THREE.Material} mat
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @returns {THREE.Mesh}
 */
function addBox(parent, w, h, d, mat, x, y, z) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

/**
 * Adds a sphere mesh inside the given parent group at local coordinates.
 * @param {THREE.Group} parent
 * @param {number} radius
 * @param {THREE.Material} mat
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {[number, number, number]} [scale]
 * @returns {THREE.Mesh}
 */
function addSphere(parent, radius, mat, x, y, z, scale) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 16, 14), mat);
  mesh.position.set(x, y, z);
  if (scale) {
    mesh.scale.set(scale[0], scale[1], scale[2]);
  }
  parent.add(mesh);
  return mesh;
}

/**
 * Adds a tapered cone/horn mesh oriented along an Euler angle.
 * @param {THREE.Group} parent
 * @param {number} radius
 * @param {number} height
 * @param {THREE.Material} mat
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {number} rotX
 * @param {number} rotZ
 * @returns {THREE.Mesh}
 */
function addHorn(parent, radius, height, mat, x, y, z, rotX, rotZ) {
  const mesh = new THREE.Mesh(new THREE.ConeGeometry(radius, height, 10), mat);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rotX, 0, rotZ);
  parent.add(mesh);
  return mesh;
}

/**
 * Builds the dark interior alcove box and clothes hanging rod behind the South knee wall closet doorway.
 * @param {Object} params
 * @param {number} params.closetNorthZ
 * @param {number} params.closetSouthZ
 * @param {number} params.closetHeight
 * @param {number} params.wallT
 * @returns {THREE.Group}
 */
function buildClosetAlcove({ closetNorthZ, closetSouthZ, closetHeight, wallT }) {
  const alcove = new THREE.Group();
  alcove.name = 'closet-alcove';

  const openingW = Math.max(4, closetSouthZ - closetNorthZ);
  const centerZ = (closetNorthZ + closetSouthZ) / 2;
  const xBack = -wallT - ALCOVE_DEPTH;
  const xMid = -wallT - ALCOVE_DEPTH / 2;

  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x1e2430,
    roughness: 0.92,
    metalness: 0.02,
  });
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0x262c38,
    roughness: 0.95,
  });
  const rodMat = new THREE.MeshStandardMaterial({
    color: 0x9ca3af,
    metalness: 0.7,
    roughness: 0.3,
  });

  // Back wall, north/south side walls, ceiling, floor
  addBox(
    alcove,
    WALL_SLAB_T,
    closetHeight,
    openingW + WALL_SLAB_T * 2,
    darkMat,
    xBack - WALL_SLAB_T / 2,
    closetHeight / 2,
    centerZ
  );
  addBox(
    alcove,
    ALCOVE_DEPTH,
    closetHeight,
    WALL_SLAB_T,
    darkMat,
    xMid,
    closetHeight / 2,
    closetNorthZ - WALL_SLAB_T / 2
  );
  addBox(
    alcove,
    ALCOVE_DEPTH,
    closetHeight,
    WALL_SLAB_T,
    darkMat,
    xMid,
    closetHeight / 2,
    closetSouthZ + WALL_SLAB_T / 2
  );
  addBox(
    alcove,
    ALCOVE_DEPTH,
    WALL_SLAB_T,
    openingW + WALL_SLAB_T * 2,
    darkMat,
    xMid,
    closetHeight + WALL_SLAB_T / 2,
    centerZ
  );
  addBox(alcove, ALCOVE_DEPTH, 0.5, openingW + WALL_SLAB_T * 2, floorMat, xMid, 0.25, centerZ);

  // Hanging rod across the top of the closet
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, openingW, 10), rodMat);
  rod.rotation.x = Math.PI / 2;
  rod.position.set(-wallT - ALCOVE_DEPTH * 0.55, closetHeight * 0.84, centerZ);
  alcove.add(rod);

  return alcove;
}

/**
 * Builds a stylized 3D Sulley figure facing +X toward the bedroom.
 * @returns {THREE.Group}
 */
function buildSulleyFigure() {
  const fig = new THREE.Group();
  fig.name = 'easter-egg-sulley';

  const tealFur = new THREE.MeshStandardMaterial({
    color: 0x2dd4bf,
    emissive: 0x0f766e,
    emissiveIntensity: 0.14,
    roughness: 0.85,
  });
  const lightTeal = new THREE.MeshStandardMaterial({
    color: 0x5eead4,
    emissive: 0x0d9488,
    emissiveIntensity: 0.1,
    roughness: 0.85,
  });
  const spotMat = new THREE.MeshStandardMaterial({
    color: 0x8b5cf6,
    emissive: 0x4c1d95,
    emissiveIntensity: 0.12,
    roughness: 0.85,
  });
  const hornMat = new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.55 });
  const eyeWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0x334155,
    emissiveIntensity: 0.15,
    roughness: 0.25,
  });
  const irisMat = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.2 });
  const pupilMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.2 });
  const noseMat = new THREE.MeshStandardMaterial({ color: 0x7c3aed, roughness: 0.45 });
  const browMat = new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.8 });

  // Sturdy legs and feet
  addSphere(fig, 4.4, tealFur, 0, 7.5, -4.6, [0.95, 1.65, 0.9]);
  addSphere(fig, 4.4, tealFur, 0, 7.5, 4.6, [0.95, 1.65, 0.9]);
  addSphere(fig, 3.2, tealFur, 2.2, 2.0, -4.8, [1.45, 0.6, 0.95]);
  addSphere(fig, 3.2, tealFur, 2.2, 2.0, 4.8, [1.45, 0.6, 0.95]);

  // Torso and belly
  addSphere(fig, 9.8, tealFur, 0, 22.5, 0, [0.85, 1.28, 1.08]);
  addSphere(fig, 7.2, lightTeal, 4.0, 21.0, 0, [0.65, 1.05, 0.9]);

  // Signature purple fur spots
  addSphere(fig, 2.1, spotMat, 7.6, 24.5, -3.5, [0.45, 0.9, 1.0]);
  addSphere(fig, 1.8, spotMat, 7.8, 19.5, 4.2, [0.45, 0.95, 0.95]);
  addSphere(fig, 2.3, spotMat, 5.2, 28.0, 5.6, [0.55, 0.85, 0.95]);
  addSphere(fig, 2.0, spotMat, -6.5, 25.0, -2.8, [0.55, 1.0, 1.0]);
  addSphere(fig, 1.7, spotMat, 2.0, 10.0, -6.8, [0.65, 0.85, 0.65]);

  // Arms (left arm raised in a friendly peek/wave toward +X)
  addSphere(fig, 3.4, tealFur, 0.8, 24.5, -11.8, [0.85, 2.2, 0.78]);
  const waveArm = new THREE.Mesh(new THREE.SphereGeometry(3.3, 14, 12), tealFur);
  waveArm.position.set(3.2, 29.5, 11.4);
  waveArm.scale.set(0.8, 2.15, 0.75);
  waveArm.rotation.set(-0.28, 0, -0.45);
  fig.add(waveArm);

  // Broad head & snout
  addSphere(fig, 7.4, tealFur, 0.8, 37.5, 0, [0.98, 1.02, 1.04]);
  addSphere(fig, 4.2, lightTeal, 5.8, 35.0, 0, [0.85, 0.68, 1.15]);
  addSphere(fig, 1.55, noseMat, 9.0, 36.2, 0, [0.75, 0.68, 1.1]);

  // Expressive eyes facing +X
  for (const side of [-1, 1]) {
    const zEye = side * 2.75;
    addSphere(fig, 1.65, eyeWhiteMat, 7.0, 38.8, zEye, [0.72, 1.05, 0.92]);
    addSphere(fig, 0.9, irisMat, 8.0, 38.7, zEye, [0.55, 0.9, 0.85]);
    addSphere(fig, 0.5, pupilMat, 8.45, 38.7, zEye, [0.5, 0.85, 0.8]);
    addSphere(fig, 0.25, eyeWhiteMat, 8.65, 39.25, zEye - side * 0.22);

    const brow = addBox(fig, 1.2, 0.9, 3.0, browMat, 7.4, 41.0, zEye);
    brow.rotation.x = side * 0.2;
  }

  // Wide friendly smile bar
  addBox(fig, 0.8, 0.9, 5.0, pupilMat, 8.6, 33.4, 0);

  // Two curved cream horns
  addHorn(fig, 1.75, 6.2, hornMat, 1.0, 46.2, -5.2, -0.58, 0.08);
  addHorn(fig, 1.75, 6.2, hornMat, 1.0, 46.2, 5.2, 0.58, 0.08);

  return fig;
}

/**
 * Builds a stylized 3D Mike Wazowski figure facing +X toward the bedroom.
 * @returns {THREE.Group}
 */
function buildMikeFigure() {
  const fig = new THREE.Group();
  fig.name = 'easter-egg-mike';

  const limeMat = new THREE.MeshStandardMaterial({
    color: 0x84cc16,
    emissive: 0x3f6212,
    emissiveIntensity: 0.16,
    roughness: 0.55,
  });
  const hornMat = new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.5 });
  const eyeWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0x475569,
    emissiveIntensity: 0.18,
    roughness: 0.2,
  });
  const irisMat = new THREE.MeshStandardMaterial({
    color: 0x14b8a6,
    emissive: 0x0f766e,
    emissiveIntensity: 0.18,
    roughness: 0.2,
  });
  const pupilMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.2 });
  const mouthMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.7 });
  const lidMat = new THREE.MeshStandardMaterial({ color: 0x65a30d, roughness: 0.55 });

  // Skinny legs & three-toed feet
  addSphere(fig, 1.6, limeMat, 0, 7.5, -3.6, [0.9, 4.4, 0.9]);
  addSphere(fig, 1.6, limeMat, 0, 7.5, 3.6, [0.9, 4.4, 0.9]);
  addSphere(fig, 2.2, limeMat, 1.8, 1.4, -3.6, [1.5, 0.55, 0.95]);
  addSphere(fig, 2.2, limeMat, 1.8, 1.4, 3.6, [1.5, 0.55, 0.95]);

  // Iconic round lime body
  addSphere(fig, 10.6, limeMat, 0, 23.0, 0, [0.94, 1.06, 1.0]);

  // Two skinny arms (right arm waving playfully toward +X)
  addSphere(fig, 1.45, limeMat, 0.8, 19.5, -11.4, [0.85, 4.1, 0.85]);
  const waveArm = new THREE.Mesh(new THREE.SphereGeometry(1.45, 12, 10), limeMat);
  waveArm.position.set(2.8, 25.0, 11.4);
  waveArm.scale.set(0.85, 3.8, 0.85);
  waveArm.rotation.set(-0.42, 0, -0.35);
  fig.add(waveArm);

  // Huge single cyclops eye facing +X
  addSphere(fig, 4.85, lidMat, 6.2, 25.4, 0, [0.55, 1.04, 1.04]);
  addSphere(fig, 4.55, eyeWhiteMat, 6.9, 25.4, 0, [0.58, 1.0, 1.0]);
  addSphere(fig, 2.35, irisMat, 9.1, 25.4, 0, [0.4, 1.0, 1.0]);
  addSphere(fig, 1.25, pupilMat, 9.8, 25.4, 0, [0.35, 1.0, 1.0]);
  addSphere(fig, 0.55, eyeWhiteMat, 10.15, 26.6, -0.85);

  // Cheeky wide grin with white teeth
  addSphere(fig, 3.6, mouthMat, 8.2, 17.6, 0, [0.45, 0.55, 1.38]);
  for (let i = -2; i <= 2; i++) {
    addBox(fig, 0.45, 0.9, 1.1, eyeWhiteMat, 9.65, 18.8, i * 1.45);
  }

  // Two tiny cream horns
  addHorn(fig, 1.25, 3.6, hornMat, 0.2, 34.4, -4.4, -0.45, 0);
  addHorn(fig, 1.25, 3.6, hornMat, 0.2, 34.4, 4.4, 0.45, 0);

  return fig;
}

/**
 * Mounts the dark closet alcove and a peeking Monsters Inc visitor (Sulley or Mike W.)
 * behind the South knee wall closet opening.
 * @param {THREE.Group} southWall
 * @param {Object} params
 * @param {number} params.closetNorthZ
 * @param {number} params.closetSouthZ
 * @param {number} params.closetHeight
 * @param {number} params.wallT
 * @param {import('../domain/enums.js').ClosetVisitorValue} params.visitor
 * @returns {THREE.Group}
 */
export function addClosetEasterEgg(
  southWall,
  { closetNorthZ, closetSouthZ, closetHeight, wallT, visitor }
) {
  const group = new THREE.Group();
  group.name = 'closet-easter-egg';
  group.userData.closetVisitor = visitor;

  const alcove = buildClosetAlcove({ closetNorthZ, closetSouthZ, closetHeight, wallT });
  group.add(alcove);

  const isMike = visitor === ClosetVisitor.MIKE;
  const figure = isMike ? buildMikeFigure() : buildSulleyFigure();
  const scale = clamp(closetHeight / 56, 0.72, 1.08);
  figure.scale.setScalar(scale);

  const centerZ = (closetNorthZ + closetSouthZ) / 2;
  // Position inside the alcove facing +X toward the bedroom without crossing the closed door plane (X=-wallT)
  figure.position.set(-wallT - 11.2, 0.5, centerZ);
  group.add(figure);

  const closetDoorTarget = { kind: ContextTargetKind.DOOR, doorId: DoorId.CLOSET };
  const label = isMike ? 'Closet Door (Mike W.!)' : 'Closet Door (Sulley!)';
  const featureTarget = {
    kind: ContextTargetKind.FEATURE,
    featureId: FeatureId.CLOSET_DOOR,
    label,
  };
  group.traverse((child) => {
    tagContextTarget(child, closetDoorTarget);
    tagFeatureTarget(child, featureTarget);
  });
  tagContextTarget(group, closetDoorTarget);
  tagFeatureTarget(group, featureTarget);

  southWall.add(group);
  return group;
}
