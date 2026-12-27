import * as THREE from 'three';
import { ClosetVisitor, ContextTargetKind, DoorId, FeatureId } from '../domain/enums.js';
import { clamp } from '../domain/geometryMath.js';
import { tagContextTarget, tagFeatureTarget } from './roomHelpersBuilder.js';

const PORTAL_STENCIL_REF = 1;
const PORTAL_DEPTH_RADIUS = 48;

/**
 * @typedef {Object} ClosetPortalController
 * @property {(isNighttime: boolean) => void} setNighttime
 * @property {(elapsedSeconds: number) => void} update
 */

/**
 * @typedef {Object} ClosetEasterEggResult
 * @property {THREE.Group} group
 * @property {ClosetPortalController} controller
 */

/**
 * Applies stencil-mask reading rules so portal contents only draw inside the
 * visible front-facing closet doorway opening (zero protruding alcove box).
 * @template {THREE.Material} M
 * @param {M} material
 * @returns {M}
 */
function applyPortalStencil(material) {
  material.stencilWrite = true;
  material.stencilRef = PORTAL_STENCIL_REF;
  material.stencilFunc = THREE.EqualStencilFunc;
  material.stencilFail = THREE.KeepStencilOp;
  material.stencilZFail = THREE.KeepStencilOp;
  material.stencilZPass = THREE.KeepStencilOp;
  return material;
}

/**
 * Helper to create a MeshStandardMaterial configured for rendering inside the portal.
 * @param {THREE.MeshStandardMaterialParameters} params
 * @returns {THREE.MeshStandardMaterial}
 */
function portalStdMat(params) {
  return applyPortalStencil(new THREE.MeshStandardMaterial(params));
}

/**
 * Adds a mesh configured with the given renderOrder inside parent.
 * @param {THREE.Group} parent
 * @param {THREE.BufferGeometry} geo
 * @param {THREE.Material} mat
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {number} [renderOrder=3]
 * @returns {THREE.Mesh}
 */
function addMesh(parent, geo, mat, x, y, z, renderOrder = 3) {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.renderOrder = renderOrder;
  parent.add(mesh);
  return mesh;
}

/**
 * Adds a sphere mesh with optional non-uniform scale inside the portal.
 * @param {THREE.Group} parent
 * @param {number} radius
 * @param {THREE.Material} mat
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {[number, number, number]} [scale]
 * @param {number} [segments=20]
 * @returns {THREE.Mesh}
 */
function addSphere(parent, radius, mat, x, y, z, scale, segments = 20) {
  const mesh = addMesh(parent, new THREE.SphereGeometry(radius, segments, 16), mat, x, y, z, 3);
  if (scale) {
    mesh.scale.set(scale[0], scale[1], scale[2]);
  }
  return mesh;
}

/**
 * Creates a smooth curved tapered horn geometry with subtle growth rings.
 * @param {THREE.Vector3[]} controlPoints
 * @param {number} baseRadius
 * @param {number} tipRadius
 * @param {number} [tubularSegments=16]
 * @param {number} [radialSegments=12]
 * @returns {THREE.BufferGeometry}
 */
function createTaperedHornGeometry(
  controlPoints,
  baseRadius,
  tipRadius,
  tubularSegments = 16,
  radialSegments = 12
) {
  const curve = new THREE.CatmullRomCurve3(controlPoints);
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    const center = curve.getPointAt(t);
    const normal = frames.normals[i];
    const binormal = frames.binormals[i];
    const ridge = 1 + Math.sin(t * Math.PI * 10) * 0.04 * (1 - t);
    const radius = Math.max(tipRadius, baseRadius * Math.pow(1 - t, 0.85) * ridge);

    for (let j = 0; j <= radialSegments; j++) {
      const u = j / radialSegments;
      const theta = u * Math.PI * 2;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);
      const vx = center.x + radius * (cos * normal.x + sin * binormal.x);
      const vy = center.y + radius * (cos * normal.y + sin * binormal.y);
      const vz = center.z + radius * (cos * normal.z + sin * binormal.z);
      positions.push(vx, vy, vz);
      uvs.push(u, t);
    }
  }

  const stride = radialSegments + 1;
  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Adds a tube limb following a CatmullRomCurve3.
 * @param {THREE.Group} parent
 * @param {THREE.Vector3[]} points
 * @param {number} radius
 * @param {THREE.Material} mat
 * @returns {THREE.Mesh}
 */
function addTube(parent, points, radius, mat) {
  const curve = new THREE.CatmullRomCurve3(points);
  const geo = new THREE.TubeGeometry(curve, 16, radius, 12, false);
  return addMesh(parent, geo, mat, 0, 0, 0, 3);
}

/**
 * Builds Sulley's expressive sculpted head (muzzle, nose, blue eyes, thick brows,
 * tusks, cheek fur tufts, and curved ringed bull horns).
 * @param {THREE.Group} fig
 * @param {Object} mats
 * @param {THREE.MeshStandardMaterial} mats.fur
 * @param {THREE.MeshStandardMaterial} mats.lightFur
 * @param {THREE.MeshStandardMaterial} mats.brow
 * @param {THREE.MeshStandardMaterial} mats.nose
 * @param {THREE.MeshStandardMaterial} mats.horn
 * @param {THREE.MeshStandardMaterial} mats.sclera
 * @param {THREE.MeshStandardMaterial} mats.iris
 * @param {THREE.MeshStandardMaterial} mats.mouthDark
 * @param {THREE.MeshStandardMaterial} mats.tooth
 */
function buildSulleyHead(fig, mats) {
  // Broad cranium nested deep into broad shoulders
  addSphere(fig, 7.6, mats.fur, 1.4, 37.8, 0, [0.98, 1.04, 1.04], 24);
  // Crown fur tuft
  addSphere(fig, 3.0, mats.fur, 1.8, 45.2, 0, [0.9, 0.72, 1.15], 16);

  // Fluffy cheek sideburn tufts & chin fur
  for (const side of [-1, 1]) {
    addSphere(fig, 3.1, mats.fur, 2.2, 35.6, side * 6.8, [0.85, 0.9, 0.68], 14);
    addSphere(fig, 2.2, mats.lightFur, 4.4, 33.4, side * 5.2, [0.8, 0.75, 0.65], 12);
  }
  addSphere(fig, 3.2, mats.lightFur, 5.2, 31.2, 0, [0.9, 0.72, 1.15], 14);

  // Prominent protruding muzzle / upper snout & lower jaw
  addSphere(fig, 4.4, mats.lightFur, 6.2, 35.2, 0, [0.92, 0.68, 1.18], 20);
  addSphere(fig, 3.2, mats.lightFur, 6.4, 32.8, 0, [0.9, 0.56, 1.1], 18);

  // Sculpted indigo-purple nose + dark nostrils
  addSphere(fig, 1.85, mats.nose, 9.7, 36.2, 0, [0.76, 0.66, 1.24], 16);
  for (const side of [-1, 1]) {
    addSphere(fig, 0.45, mats.mouthDark, 10.65, 35.75, side * 0.88, [0.5, 0.75, 0.8], 10);
  }

  // Expressive eyes, upper eyelids & heavy arched brows
  for (const side of [-1, 1]) {
    const zEye = side * 2.85;
    addSphere(fig, 1.85, mats.sclera, 7.3, 39.2, zEye, [0.76, 1.05, 0.95], 18);
    // Textured sapphire iris oriented directly toward +X
    const irisDisc = addMesh(
      fig,
      new THREE.CircleGeometry(1.12, 20),
      mats.iris,
      8.78,
      39.15,
      zEye,
      3
    );
    irisDisc.rotation.y = Math.PI / 2;

    // Gentle upper eyelid curve
    const lid = addSphere(fig, 1.95, mats.fur, 7.22, 39.8, zEye, [0.78, 0.62, 1.02], 16);
    lid.rotation.x = side * 0.08;

    // Thick iconic dark-teal eyebrow ridge
    addTube(
      fig,
      [
        new THREE.Vector3(7.5, 41.2, zEye - side * 1.6),
        new THREE.Vector3(8.4, 42.1, zEye),
        new THREE.Vector3(7.7, 41.1, zEye + side * 1.75),
      ],
      0.88,
      mats.brow
    );
  }

  // Warm gentle monster smile + two peeking lower tusks
  addTube(
    fig,
    [
      new THREE.Vector3(7.6, 34.0, -3.5),
      new THREE.Vector3(9.45, 33.1, -1.6),
      new THREE.Vector3(9.75, 32.95, 0),
      new THREE.Vector3(9.45, 33.1, 1.6),
      new THREE.Vector3(7.6, 34.0, 3.5),
    ],
    0.42,
    mats.mouthDark
  );
  for (const side of [-1, 1]) {
    const tusk = addMesh(
      fig,
      new THREE.ConeGeometry(0.45, 1.35, 8),
      mats.tooth,
      9.2,
      33.6,
      side * 2.15,
      3
    );
    tusk.rotation.z = -0.22;
  }

  // Curved tapered ringed bull horns
  for (const side of [-1, 1]) {
    const hornGeo = createTaperedHornGeometry(
      [
        new THREE.Vector3(0.9, 43.2, side * 4.5),
        new THREE.Vector3(0.8, 45.8, side * 7.1),
        new THREE.Vector3(1.9, 48.2, side * 7.7),
        new THREE.Vector3(3.1, 49.4, side * 6.4),
      ],
      2.1,
      0.28
    );
    addMesh(fig, hornGeo, mats.horn, 0, 0, 0, 3);
  }
}

/**
 * Builds an accurate, richly textured 3D Sulley figure facing +X into the bedroom.
 * @param {import('./textureProvider.js').TextureProvider} textureProvider
 * @returns {THREE.Group}
 */
function buildSulleyFigure(textureProvider) {
  const fig = new THREE.Group();
  fig.name = 'easter-egg-sulley';

  const furTex = textureProvider.getSulleyFurTexture?.() ?? null;
  const irisTex = textureProvider.getSulleyIrisTexture?.() ?? null;

  const mats = {
    fur: portalStdMat({
      color: furTex ? 0xffffff : 0x22b8c9,
      map: furTex,
      emissive: 0x0b4f5c,
      emissiveIntensity: 0.22,
      roughness: 0.88,
    }),
    lightFur: portalStdMat({
      color: 0x56dce0,
      emissive: 0x0d6b75,
      emissiveIntensity: 0.16,
      roughness: 0.88,
    }),
    spot: portalStdMat({
      color: 0x7c3aed,
      emissive: 0x3b0764,
      emissiveIntensity: 0.18,
      roughness: 0.88,
    }),
    brow: portalStdMat({
      color: 0x0d5c6e,
      emissive: 0x083344,
      emissiveIntensity: 0.14,
      roughness: 0.82,
    }),
    nose: portalStdMat({
      color: 0x5b21b6,
      emissive: 0x2e1065,
      emissiveIntensity: 0.16,
      roughness: 0.36,
    }),
    horn: portalStdMat({
      color: 0xf4e3b8,
      emissive: 0x45351a,
      emissiveIntensity: 0.12,
      roughness: 0.48,
    }),
    sclera: portalStdMat({
      color: 0xf8fafc,
      emissive: 0x334155,
      emissiveIntensity: 0.2,
      roughness: 0.18,
    }),
    iris: portalStdMat({
      color: irisTex ? 0xffffff : 0x2563eb,
      map: irisTex,
      emissive: 0x1e3a8a,
      emissiveIntensity: 0.22,
      roughness: 0.15,
    }),
    mouthDark: portalStdMat({ color: 0x1f1429, roughness: 0.78 }),
    tooth: portalStdMat({ color: 0xfefce8, roughness: 0.28 }),
  };

  // Massive hunched pear-shaped torso + broad shoulders + lighter front belly
  addSphere(fig, 11.4, mats.fur, -0.4, 24.5, 0, [0.84, 1.24, 1.12], 24);
  addSphere(fig, 8.4, mats.lightFur, 3.8, 22.8, 0, [0.68, 1.08, 0.94], 20);
  addSphere(fig, 7.6, mats.fur, 0.2, 32.2, -7.8, [0.85, 0.78, 0.82], 18);
  addSphere(fig, 7.6, mats.fur, 0.2, 32.2, 7.8, [0.85, 0.78, 0.82], 18);
  // Subtle raised 3D shoulder spots to reinforce silhouette even without texture
  if (!furTex) {
    addSphere(fig, 2.3, mats.spot, 7.2, 26.0, -4.0, [0.45, 0.9, 1.0], 12);
    addSphere(fig, 2.0, mats.spot, 7.6, 20.5, 4.4, [0.45, 0.95, 0.95], 12);
  }

  // Bowed sturdy legs + wide 3-toed clawed feet
  for (const side of [-1, 1]) {
    addTube(
      fig,
      [
        new THREE.Vector3(-0.4, 15.0, side * 5.2),
        new THREE.Vector3(0.4, 8.8, side * 6.0),
        new THREE.Vector3(1.2, 2.8, side * 5.4),
      ],
      3.9,
      mats.fur
    );
    addSphere(fig, 3.4, mats.fur, 3.2, 2.0, side * 5.4, [1.45, 0.62, 1.0], 14);
    for (const toe of [-1, 0, 1]) {
      const zToe = side * 5.4 + toe * 1.65;
      addSphere(fig, 1.15, mats.fur, 7.2, 1.35, zToe, [1.1, 0.8, 0.85], 10);
      const claw = addMesh(fig, new THREE.ConeGeometry(0.48, 1.6, 8), mats.horn, 8.4, 1.1, zToe, 3);
      claw.rotation.z = -Math.PI / 2.2;
    }
  }

  // Thick furry tail curving behind
  addTube(
    fig,
    [
      new THREE.Vector3(-7.0, 14.0, 0),
      new THREE.Vector3(-12.5, 11.2, -3.5),
      new THREE.Vector3(-16.0, 13.8, -6.5),
    ],
    2.6,
    mats.fur
  );

  // Right arm relaxed & slightly bent
  addTube(
    fig,
    [
      new THREE.Vector3(0.4, 31.8, -10.8),
      new THREE.Vector3(1.8, 22.8, -13.0),
      new THREE.Vector3(3.6, 15.2, -11.6),
    ],
    3.1,
    mats.fur
  );
  addSphere(fig, 2.8, mats.fur, 4.0, 14.0, -11.2, [1.0, 1.15, 0.82], 12);

  // Left arm raised warmly peeking/waving toward the doorway
  addTube(
    fig,
    [
      new THREE.Vector3(0.8, 31.8, 10.8),
      new THREE.Vector3(4.2, 27.6, 13.0),
      new THREE.Vector3(7.6, 32.8, 11.8),
    ],
    3.0,
    mats.fur
  );
  addSphere(fig, 2.8, mats.fur, 7.9, 34.0, 11.6, [0.82, 1.18, 1.0], 14);
  for (const f of [-1, 0, 1]) {
    addSphere(fig, 0.92, mats.fur, 8.2, 36.6, 11.6 + f * 1.15, [0.75, 1.2, 0.72], 8);
  }

  buildSulleyHead(fig, mats);
  return fig;
}

/**
 * Builds Mike Wazowski's oversized cyclops eye, eyelids, grinning mouth, tongue, and teeth.
 * @param {THREE.Group} fig
 * @param {Object} mats
 * @param {THREE.MeshStandardMaterial} mats.skin
 * @param {THREE.MeshStandardMaterial} mats.lid
 * @param {THREE.MeshStandardMaterial} mats.sclera
 * @param {THREE.MeshStandardMaterial} mats.iris
 * @param {THREE.MeshStandardMaterial} mats.mouthDark
 * @param {THREE.MeshStandardMaterial} mats.tongue
 * @param {THREE.MeshStandardMaterial} mats.tooth
 * @param {THREE.MeshStandardMaterial} mats.horn
 */
function buildMikeFace(fig, mats) {
  // Huge iconic cyclops eye taking up ~45% of front face
  addSphere(fig, 5.45, mats.sclera, 6.2, 25.4, 0, [0.74, 1.02, 1.02], 24);
  const irisCap = addMesh(fig, new THREE.CircleGeometry(2.75, 28), mats.iris, 10.22, 25.4, 0, 3);
  irisCap.rotation.y = Math.PI / 2;

  // Sculpted curved upper & lower eyelids wrapping the sclera socket
  const lidRing = addMesh(
    fig,
    new THREE.TorusGeometry(5.15, 0.95, 14, 32),
    mats.lid,
    8.25,
    25.4,
    0,
    3
  );
  lidRing.rotation.y = Math.PI / 2;

  // Slight expressive brow curve above upper lid
  addTube(
    fig,
    [
      new THREE.Vector3(7.4, 30.8, -3.6),
      new THREE.Vector3(8.5, 31.8, 0),
      new THREE.Vector3(7.4, 30.8, 3.6),
    ],
    0.58,
    mats.lid
  );

  // Cheeky wide grin with dark interior, pink tongue, lip rims, and row of teeth
  addSphere(fig, 3.85, mats.mouthDark, 8.2, 17.5, 0, [0.46, 0.54, 1.32], 20);
  addSphere(fig, 1.65, mats.tongue, 8.85, 16.0, 0, [0.55, 0.45, 1.1], 14);
  addTube(
    fig,
    [
      new THREE.Vector3(7.9, 18.8, -4.6),
      new THREE.Vector3(9.65, 18.9, -2.2),
      new THREE.Vector3(10.05, 18.9, 0),
      new THREE.Vector3(9.65, 18.9, 2.2),
      new THREE.Vector3(7.9, 18.8, 4.6),
    ],
    0.42,
    mats.lid
  );
  addTube(
    fig,
    [
      new THREE.Vector3(7.9, 18.2, -4.6),
      new THREE.Vector3(9.5, 15.6, -2.0),
      new THREE.Vector3(9.85, 15.1, 0),
      new THREE.Vector3(9.5, 15.6, 2.0),
      new THREE.Vector3(7.9, 18.2, 4.6),
    ],
    0.4,
    mats.lid
  );
  // Crisp individual upper teeth
  for (let i = -2; i <= 2; i++) {
    const zTooth = i * 1.25;
    const xCurve = 9.9 - Math.abs(i) * 0.28;
    addSphere(fig, 0.62, mats.tooth, xCurve, 18.2, zTooth, [0.48, 0.92, 0.92], 10);
  }

  // Two cute tiny curved cream horns on crown
  for (const side of [-1, 1]) {
    const hornGeo = createTaperedHornGeometry(
      [
        new THREE.Vector3(0.2, 33.4, side * 4.2),
        new THREE.Vector3(0.4, 35.8, side * 5.6),
        new THREE.Vector3(1.1, 37.3, side * 5.2),
      ],
      1.35,
      0.22
    );
    addMesh(fig, hornGeo, mats.horn, 0, 0, 0, 3);
  }
}

/**
 * Builds an accurate, richly textured 3D Mike Wazowski figure facing +X into the bedroom.
 * @param {import('./textureProvider.js').TextureProvider} textureProvider
 * @returns {THREE.Group}
 */
function buildMikeFigure(textureProvider) {
  const fig = new THREE.Group();
  fig.name = 'easter-egg-mike';

  const skinTex = textureProvider.getMikeSkinTexture?.() ?? null;
  const irisTex = textureProvider.getMikeIrisTexture?.() ?? null;

  const mats = {
    skin: portalStdMat({
      color: skinTex ? 0xffffff : 0x84cc16,
      map: skinTex,
      emissive: 0x365314,
      emissiveIntensity: 0.2,
      roughness: 0.52,
    }),
    lid: portalStdMat({
      color: 0x65a30d,
      emissive: 0x2d4a09,
      emissiveIntensity: 0.16,
      roughness: 0.54,
    }),
    horn: portalStdMat({
      color: 0xf4e3b8,
      emissive: 0x45351a,
      emissiveIntensity: 0.12,
      roughness: 0.48,
    }),
    sclera: portalStdMat({
      color: 0xf8fafc,
      emissive: 0x475569,
      emissiveIntensity: 0.22,
      roughness: 0.14,
    }),
    iris: portalStdMat({
      color: irisTex ? 0xffffff : 0x14b8a6,
      map: irisTex,
      emissive: 0x0f766e,
      emissiveIntensity: 0.22,
      roughness: 0.12,
    }),
    mouthDark: portalStdMat({ color: 0x1c1421, roughness: 0.78 }),
    tongue: portalStdMat({ color: 0xf472b6, roughness: 0.58 }),
    tooth: portalStdMat({ color: 0xfefce8, roughness: 0.25 }),
  };

  // Classic round slightly egg-shaped lime body
  addSphere(fig, 11.2, mats.skin, 0, 23.4, 0, [0.95, 1.07, 1.0], 32);

  // Skinny bent legs + 3-toed clawed feet
  for (const side of [-1, 1]) {
    addTube(
      fig,
      [
        new THREE.Vector3(-0.2, 12.6, side * 4.2),
        new THREE.Vector3(0.9, 6.8, side * 4.6),
        new THREE.Vector3(0.4, 1.6, side * 4.3),
      ],
      1.42,
      mats.skin
    );
    addSphere(fig, 1.9, mats.skin, 2.2, 1.35, side * 4.3, [1.5, 0.52, 1.05], 12);
    for (const toe of [-1, 0, 1]) {
      const zToe = side * 4.3 + toe * 1.15;
      addSphere(fig, 0.7, mats.skin, 4.9, 0.9, zToe, [1.15, 0.72, 0.78], 8);
      const claw = addMesh(
        fig,
        new THREE.ConeGeometry(0.28, 0.9, 6),
        mats.horn,
        5.7,
        0.85,
        zToe,
        3
      );
      claw.rotation.z = -Math.PI / 2.2;
    }
  }

  // Right arm resting jauntily on hip
  addTube(
    fig,
    [
      new THREE.Vector3(0.0, 22.8, -10.8),
      new THREE.Vector3(-0.8, 17.5, -13.6),
      new THREE.Vector3(1.6, 15.2, -9.8),
    ],
    1.15,
    mats.skin
  );
  addSphere(fig, 1.4, mats.skin, 1.9, 15.0, -9.5, [0.85, 0.95, 1.0], 10);

  // Left arm raised cheerfully waving toward the doorway
  addTube(
    fig,
    [
      new THREE.Vector3(0.4, 22.8, 10.8),
      new THREE.Vector3(2.8, 21.8, 13.8),
      new THREE.Vector3(5.6, 28.0, 12.6),
    ],
    1.15,
    mats.skin
  );
  addSphere(fig, 1.45, mats.skin, 5.9, 29.0, 12.4, [0.75, 1.15, 1.05], 12);
  for (const f of [-1, 0, 1]) {
    addSphere(fig, 0.44, mats.skin, 6.2, 30.8, 12.4 + f * 0.7, [0.72, 1.4, 0.72], 8);
  }

  buildMikeFace(fig, mats);
  return fig;
}

/**
 * Builds the stencil-masked infinite monster dimension backdrop, receding floor,
 * and floating stardust motes.
 * @param {Object} params
 * @param {number} params.centerZ
 * @param {number} params.closetHeight
 * @param {number} params.wallT
 * @param {import('./textureProvider.js').TextureProvider} params.textureProvider
 * @returns {{ nightBackdrop: THREE.Mesh, dayBackdrop: THREE.Mesh, floorMesh: THREE.Mesh, motes: THREE.Points }}
 */
function buildPortalEnvironment({ centerZ, closetHeight, wallT, textureProvider }) {
  const portalTex = textureProvider.getMonsterPortalTexture?.() ?? null;
  const domeGeo = new THREE.SphereGeometry(PORTAL_DEPTH_RADIUS, 28, 20);

  const nightMat = applyPortalStencil(
    new THREE.MeshBasicMaterial({
      color: portalTex ? 0xffffff : 0x151b38,
      map: portalTex,
      side: THREE.BackSide,
      depthWrite: false,
    })
  );
  const nightBackdrop = new THREE.Mesh(domeGeo, nightMat);
  nightBackdrop.position.set(-wallT - 14, closetHeight * 0.5, centerZ);
  nightBackdrop.renderOrder = 2;

  const dayMat = applyPortalStencil(
    new THREE.MeshBasicMaterial({
      color: 0x201b18,
      side: THREE.BackSide,
      depthWrite: false,
    })
  );
  const dayBackdrop = new THREE.Mesh(domeGeo, dayMat);
  dayBackdrop.position.set(-wallT - 14, closetHeight * 0.5, centerZ);
  dayBackdrop.renderOrder = 2;

  const floorGeo = new THREE.CircleGeometry(PORTAL_DEPTH_RADIUS * 0.9, 28);
  const floorMat = applyPortalStencil(
    new THREE.MeshBasicMaterial({
      color: 0x0f172a,
      transparent: true,
      opacity: 0.72,
      depthWrite: true,
    })
  );
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.set(-wallT - 20, 0.05, centerZ);
  floorMesh.renderOrder = 2;

  // Floating dimensional stardust motes inside the portal
  const moteCount = 36;
  const motePositions = new Float32Array(moteCount * 3);
  for (let i = 0; i < moteCount; i++) {
    const t = i / moteCount;
    motePositions[i * 3] = -wallT - 6 - ((i * 19) % 24);
    motePositions[i * 3 + 1] = 4 + ((i * 13) % Math.max(12, closetHeight - 6));
    motePositions[i * 3 + 2] = centerZ + Math.sin(t * Math.PI * 10) * 14;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
  const moteMat = applyPortalStencil(
    new THREE.PointsMaterial({
      color: 0x7dd3fc,
      size: 1.5,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
    })
  );
  const motes = new THREE.Points(moteGeo, moteMat);
  motes.name = 'portal-motes';
  motes.renderOrder = 4;

  return { nightBackdrop, dayBackdrop, floorMesh, motes };
}

/**
 * Mounts a stencil-buffered monster-dimension portal inside the South knee wall
 * closet doorway. No alcove box exists behind the wall — the portal is visible
 * strictly through the open doorway from inside the bedroom, and Sulley/Mike W.
 * only appear during the app's nighttime (8:00 PM – 7:00 AM).
 * @param {THREE.Group} southWall
 * @param {Object} params
 * @param {number} params.closetNorthZ
 * @param {number} params.closetSouthZ
 * @param {number} params.closetHeight
 * @param {number} params.wallT
 * @param {import('../domain/enums.js').ClosetVisitorValue} params.visitor
 * @param {boolean} [params.isNighttime=false]
 * @param {number} [params.peekDirZ=1]
 * @param {import('./textureProvider.js').TextureProvider} params.textureProvider
 * @returns {ClosetEasterEggResult}
 */
export function addClosetEasterEgg(
  southWall,
  {
    closetNorthZ,
    closetSouthZ,
    closetHeight,
    wallT,
    visitor,
    isNighttime = false,
    peekDirZ = 1,
    textureProvider,
  }
) {
  const group = new THREE.Group();
  group.name = 'closet-easter-egg';
  group.userData.closetVisitor = visitor;

  const openingW = Math.max(4, closetSouthZ - closetNorthZ);
  const centerZ = (closetNorthZ + closetSouthZ) / 2;

  // Front-face-only stencil mask right at the doorway opening (normal +X into bedroom).
  // Back-face culled from outside the wall so nothing ever renders behind the closet.
  const maskGeo = new THREE.PlaneGeometry(openingW, closetHeight);
  const maskMat = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: false,
    side: THREE.FrontSide,
    stencilWrite: true,
    stencilRef: PORTAL_STENCIL_REF,
    stencilFunc: THREE.AlwaysStencilFunc,
    stencilZPass: THREE.ReplaceStencilOp,
  });
  const portalMask = new THREE.Mesh(maskGeo, maskMat);
  portalMask.name = 'closet-portal-mask';
  portalMask.rotation.y = Math.PI / 2;
  portalMask.position.set(-wallT + 0.05, closetHeight / 2, centerZ);
  portalMask.renderOrder = 1;
  group.add(portalMask);

  const env = buildPortalEnvironment({ centerZ, closetHeight, wallT, textureProvider });
  group.add(env.nightBackdrop, env.dayBackdrop, env.floorMesh, env.motes);

  const visitorGroup = new THREE.Group();
  visitorGroup.name = 'closet-visitor-group';
  const isMike = visitor === ClosetVisitor.MIKE;
  const figure = isMike ? buildMikeFigure(textureProvider) : buildSulleyFigure(textureProvider);
  const scale = isMike
    ? clamp((closetHeight / 56) * 0.96, 0.72, 1.08)
    : clamp((closetHeight / 56) * 0.94, 0.68, 1.04);
  figure.scale.setScalar(scale);

  const baseY = 0.2;
  // Position inside the portal shifted toward the open knob-side gap and angled slightly
  // into the bedroom so Sulley's face and Mike's eye peek clearly through the shallow ajar door.
  const peekOffsetZ = peekDirZ * Math.min(6.2, openingW * 0.2);
  figure.position.set(-wallT - 11.4, baseY, centerZ + peekOffsetZ);
  figure.rotation.y = -peekDirZ * 0.28;
  visitorGroup.add(figure);
  group.add(visitorGroup);

  const closetDoorTarget = { kind: ContextTargetKind.DOOR, doorId: DoorId.CLOSET };
  const visitorLabel = isMike ? 'Closet Door (Mike W.!)' : 'Closet Door (Sulley!)';
  const featureTarget = {
    kind: ContextTargetKind.FEATURE,
    featureId: FeatureId.CLOSET_DOOR,
    label: isNighttime ? visitorLabel : 'Closet Door',
  };
  group.traverse((child) => {
    tagContextTarget(child, closetDoorTarget);
    tagFeatureTarget(child, featureTarget);
  });
  tagContextTarget(group, closetDoorTarget);
  tagFeatureTarget(group, featureTarget);

  const setNighttime = (/** @type {boolean} */ nextNight) => {
    visitorGroup.visible = nextNight;
    env.nightBackdrop.visible = nextNight;
    env.motes.visible = nextNight;
    env.dayBackdrop.visible = !nextNight;
    env.floorMesh.visible = nextNight;
    featureTarget.label = nextNight ? visitorLabel : 'Closet Door';
    group.userData.isNighttime = nextNight;
  };

  const update = (/** @type {number} */ elapsedSeconds) => {
    if (!visitorGroup.visible) {
      return;
    }
    figure.position.y = baseY + Math.sin(elapsedSeconds * 1.8) * 0.45;
    env.motes.position.y = Math.sin(elapsedSeconds * 0.9) * 1.2;
  };

  setNighttime(isNighttime);
  southWall.add(group);
  return { group, controller: { setNighttime, update } };
}
