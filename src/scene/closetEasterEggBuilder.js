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
 * Creates a smooth curved spherical iris cap facing +X with planar circular UVs
 * so radial iris textures conform to eyeballs without equirectangular distortion.
 * @param {number} sphereRadius
 * @param {number} capAngle
 * @param {number} [radialSegments=32]
 * @param {number} [ringSegments=10]
 * @returns {THREE.BufferGeometry}
 */
function createCurvedIrisCapGeometry(
  sphereRadius,
  capAngle,
  radialSegments = 32,
  ringSegments = 10
) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const maxR = sphereRadius * Math.sin(capAngle);

  for (let i = 0; i <= ringSegments; i++) {
    const phi = (i / ringSegments) * capAngle;
    const x = sphereRadius * Math.cos(phi);
    const ringR = sphereRadius * Math.sin(phi);
    for (let j = 0; j <= radialSegments; j++) {
      const theta = (j / radialSegments) * Math.PI * 2;
      const y = ringR * Math.sin(theta);
      const z = ringR * Math.cos(theta);
      positions.push(x, y, z);
      // From +X looking toward -X: +Y is up, -Z is right, +Z is left
      uvs.push(0.5 - z / (2 * maxR), 0.5 + y / (2 * maxR));
    }
  }

  const stride = radialSegments + 1;
  for (let i = 0; i < ringSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, d, b, d, c, b);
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
 * Creates a smooth curved tapered geometry (used for horns and Sulley's tail)
 * with optional subtle growth-ring ridging.
 * @param {THREE.Vector3[]} controlPoints
 * @param {number} baseRadius
 * @param {number} tipRadius
 * @param {number} [tubularSegments=16]
 * @param {number} [radialSegments=12]
 * @param {number} [ridgeAmp=0.045]
 * @returns {THREE.BufferGeometry}
 */
function createTaperedHornGeometry(
  controlPoints,
  baseRadius,
  tipRadius,
  tubularSegments = 16,
  radialSegments = 12,
  ridgeAmp = 0.045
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
    const ridge = 1 + Math.sin(t * Math.PI * 10) * ridgeAmp * (1 - t);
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
 * Creates Sulley's broad-shouldered, narrow-waisted sculpted torso, shoulder hump,
 * chest fur patch, legs, clawed feet, muscular arms, and spotted tapered tail.
 * @param {THREE.Group} fig
 * @param {Record<string, THREE.MeshStandardMaterial>} mats
 * @param {boolean} hasFurTex
 */
function buildSulleyBody(fig, mats, hasFurTex) {
  // Lathe torso: narrow hips (y=13.5) -> rounded belly (y=21) -> massive chest/traps (y=32.5)
  const torsoProfile = [
    new THREE.Vector2(0.01, 13.0),
    new THREE.Vector2(6.8, 14.0),
    new THREE.Vector2(8.8, 18.0),
    new THREE.Vector2(10.0, 22.5),
    new THREE.Vector2(11.4, 27.5),
    new THREE.Vector2(12.2, 31.8),
    new THREE.Vector2(10.4, 34.8),
    new THREE.Vector2(6.4, 36.2),
    new THREE.Vector2(0.01, 36.6),
  ];
  const torsoMesh = addMesh(
    fig,
    new THREE.LatheGeometry(torsoProfile, 28),
    mats.fur,
    -0.4,
    0,
    0,
    3
  );
  torsoMesh.scale.set(0.88, 1.0, 1.12);

  // Hunched upper shoulder hump & lighter sky-blue chest/belly patch
  addSphere(fig, 9.2, mats.fur, -1.8, 32.8, 0, [0.92, 0.78, 1.24], 22);
  addSphere(fig, 8.6, mats.lightFur, 4.4, 24.5, 0, [0.64, 1.08, 0.88], 22);
  addSphere(fig, 7.6, mats.fur, 0.2, 32.6, -8.6, [0.88, 0.82, 0.84], 18);
  addSphere(fig, 7.6, mats.fur, 0.2, 32.6, 8.6, [0.88, 0.82, 0.84], 18);

  if (!hasFurTex) {
    addSphere(fig, 2.4, mats.spot, 7.2, 26.8, -4.4, [0.45, 0.9, 1.0], 12);
    addSphere(fig, 2.1, mats.spot, 7.8, 20.5, 4.6, [0.45, 0.95, 0.95], 12);
  }

  // Bowed sturdy legs + wide 3-toed feet with dark taupe claws
  for (const side of [-1, 1]) {
    addTube(
      fig,
      [
        new THREE.Vector3(-0.4, 15.2, side * 5.2),
        new THREE.Vector3(0.5, 9.0, side * 6.2),
        new THREE.Vector3(1.4, 2.9, side * 5.5),
      ],
      3.95,
      mats.fur
    );
    addSphere(fig, 3.4, mats.fur, 3.4, 2.0, side * 5.5, [1.5, 0.62, 1.05], 14);
    for (const toe of [-1, 0, 1]) {
      const zToe = side * 5.5 + toe * 1.7;
      addSphere(fig, 1.15, mats.fur, 7.5, 1.35, zToe, [1.15, 0.8, 0.85], 10);
      const claw = addMesh(
        fig,
        new THREE.ConeGeometry(0.46, 1.7, 8),
        mats.claw,
        8.75,
        1.1,
        zToe,
        3
      );
      claw.rotation.z = -Math.PI / 2.2;
    }
  }

  // Thick tapered furry tail curving behind
  const tailGeo = createTaperedHornGeometry(
    [
      new THREE.Vector3(-6.4, 14.8, 0),
      new THREE.Vector3(-12.2, 11.4, -3.4),
      new THREE.Vector3(-17.0, 14.2, -6.2),
    ],
    3.1,
    0.85,
    18,
    14,
    0
  );
  addMesh(fig, tailGeo, mats.fur, 0, 0, 0, 3);

  // Right muscular arm hanging relaxed with heavier forearm & 4 clawed fingers
  addTube(
    fig,
    [
      new THREE.Vector3(0.2, 32.0, -11.4),
      new THREE.Vector3(1.6, 23.0, -13.6),
      new THREE.Vector3(3.6, 15.2, -12.0),
    ],
    3.25,
    mats.fur
  );
  addSphere(fig, 3.7, mats.fur, 2.7, 19.2, -12.8, [0.95, 1.28, 0.92], 14);
  addSphere(fig, 2.9, mats.fur, 4.1, 13.8, -11.6, [1.0, 1.12, 0.88], 12);
  for (const f of [-1.5, -0.5, 0.5, 1.5]) {
    addSphere(fig, 0.72, mats.fur, 4.5, 11.4, -11.6 + f * 0.85, [0.85, 1.35, 0.75], 8);
    addMesh(fig, new THREE.ConeGeometry(0.28, 0.95, 6), mats.claw, 4.6, 10.2, -11.6 + f * 0.85, 3);
  }

  // Left muscular arm raised in a warm friendly peek/wave
  addTube(
    fig,
    [
      new THREE.Vector3(0.8, 32.2, 11.4),
      new THREE.Vector3(4.2, 27.6, 13.8),
      new THREE.Vector3(7.4, 32.6, 12.2),
    ],
    3.15,
    mats.fur
  );
  addSphere(fig, 3.4, mats.fur, 5.8, 30.2, 13.0, [0.92, 1.2, 0.92], 14);
  addSphere(fig, 2.9, mats.fur, 7.8, 33.8, 12.0, [0.85, 1.18, 1.0], 14);
  for (const f of [-1.5, -0.5, 0.5, 1.5]) {
    addSphere(fig, 0.72, mats.fur, 8.2, 36.4, 12.0 + f * 0.85, [0.75, 1.3, 0.72], 8);
    addMesh(fig, new THREE.ConeGeometry(0.26, 0.85, 6), mats.claw, 8.25, 37.6, 12.0 + f * 0.85, 3);
  }
}

/**
 * Builds Sulley's expressive sculpted head (snout, brow ridge, spherical sapphire eyes,
 * cheek tufts, purple nose, tusks, and curved greyish-taupe bull horns).
 * @param {THREE.Group} fig
 * @param {Record<string, THREE.MeshStandardMaterial>} mats
 */
function buildSulleyHead(fig, mats) {
  // Broad cranium nestled deep into hunched shoulders + tufted crown fur
  addSphere(fig, 7.8, mats.fur, 1.4, 38.2, 0, [0.98, 1.05, 1.05], 24);
  addSphere(fig, 3.1, mats.fur, 1.8, 45.6, 0, [0.92, 0.76, 1.15], 16);
  addSphere(fig, 1.8, mats.fur, 3.2, 46.2, -1.6, [0.8, 0.95, 0.8], 10);
  addSphere(fig, 1.8, mats.fur, 3.2, 46.2, 1.6, [0.8, 0.95, 0.8], 10);

  // Fluffy cheek sideburn tufts & chin fur
  for (const side of [-1, 1]) {
    addSphere(fig, 3.2, mats.fur, 2.3, 35.8, side * 7.0, [0.88, 0.92, 0.7], 14);
    addSphere(fig, 2.3, mats.lightFur, 4.6, 33.4, side * 5.3, [0.82, 0.76, 0.66], 12);
  }
  addSphere(fig, 3.4, mats.lightFur, 5.2, 31.2, 0, [0.92, 0.74, 1.18], 14);

  // Prominent protruding muzzle merging into forehead ridge + lower jaw
  addSphere(fig, 4.7, mats.lightFur, 6.4, 35.3, 0, [0.96, 0.7, 1.2], 22);
  addSphere(fig, 3.4, mats.lightFur, 6.6, 32.8, 0, [0.92, 0.56, 1.12], 18);

  // Broad indigo-purple triangular-rounded nose + dark nostrils
  addSphere(fig, 2.0, mats.nose, 10.1, 36.4, 0, [0.78, 0.68, 1.28], 18);
  for (const side of [-1, 1]) {
    addSphere(fig, 0.48, mats.mouthDark, 11.15, 35.95, side * 0.95, [0.5, 0.78, 0.82], 10);
  }

  // Glossy spherical eyeballs with 3D curved sapphire iris caps & arched dark-blue brows
  const irisCapGeo = createCurvedIrisCapGeometry(1.94, 0.64, 24, 8);
  for (const side of [-1, 1]) {
    const zEye = side * 2.95;
    addSphere(fig, 1.9, mats.sclera, 7.2, 39.4, zEye, [1.0, 1.04, 0.98], 20);
    addMesh(fig, irisCapGeo, mats.iris, 7.2, 39.35, zEye, 3);

    // Sculpted upper & lower eyelids
    const upperLid = addSphere(fig, 2.0, mats.fur, 7.12, 40.15, zEye, [0.96, 0.58, 1.02], 16);
    upperLid.rotation.x = side * 0.08;
    addSphere(fig, 1.96, mats.lightFur, 7.05, 38.25, zEye, [0.92, 0.36, 0.96], 14);

    // Thick iconic dark cerulean-blue arched eyebrow ridge
    addTube(
      fig,
      [
        new THREE.Vector3(7.4, 41.4, zEye - side * 1.7),
        new THREE.Vector3(8.55, 42.4, zEye),
        new THREE.Vector3(7.6, 41.3, zEye + side * 1.85),
      ],
      0.92,
      mats.brow
    );
  }

  // Warm sculpted monster smile + lip curves + two small bottom canine tusks
  addTube(
    fig,
    [
      new THREE.Vector3(7.8, 34.1, -3.7),
      new THREE.Vector3(9.65, 33.1, -1.7),
      new THREE.Vector3(10.05, 32.9, 0),
      new THREE.Vector3(9.65, 33.1, 1.7),
      new THREE.Vector3(7.8, 34.1, 3.7),
    ],
    0.42,
    mats.mouthDark
  );
  for (const side of [-1, 1]) {
    const tusk = addMesh(
      fig,
      new THREE.ConeGeometry(0.46, 1.4, 8),
      mats.tooth,
      9.45,
      33.7,
      side * 2.25,
      3
    );
    tusk.rotation.z = -0.22;
  }

  // Accurate greyish-taupe ridged bull horns sweeping outward, forward & upward
  for (const side of [-1, 1]) {
    const hornGeo = createTaperedHornGeometry(
      [
        new THREE.Vector3(0.8, 43.2, side * 4.8),
        new THREE.Vector3(1.2, 46.0, side * 7.8),
        new THREE.Vector3(2.8, 48.6, side * 8.4),
        new THREE.Vector3(4.2, 50.0, side * 6.8),
      ],
      2.2,
      0.26,
      18,
      14,
      0.055
    );
    addMesh(fig, hornGeo, mats.horn, 0, 0, 0, 3);
  }
}

/**
 * Builds an accurate, richly sculpted 3D Sulley figure facing +X into the bedroom.
 * @param {import('./textureProvider.js').TextureProvider} textureProvider
 * @returns {THREE.Group}
 */
function buildSulleyFigure(textureProvider) {
  const fig = new THREE.Group();
  fig.name = 'easter-egg-sulley';

  const furTex = textureProvider.getSulleyFurTexture?.() ?? null;
  const irisTex = textureProvider.getSulleyIrisTexture?.() ?? null;

  /** @type {Record<string, THREE.MeshStandardMaterial>} */
  const mats = {
    fur: portalStdMat({
      color: furTex ? 0xffffff : 0x26add9,
      map: furTex,
      emissive: 0x0b4c68,
      emissiveIntensity: 0.22,
      roughness: 0.88,
    }),
    lightFur: portalStdMat({
      color: 0x67d8f5,
      emissive: 0x0e627e,
      emissiveIntensity: 0.16,
      roughness: 0.88,
    }),
    spot: portalStdMat({
      color: 0x7e22ce,
      emissive: 0x3b0764,
      emissiveIntensity: 0.18,
      roughness: 0.88,
    }),
    brow: portalStdMat({
      color: 0x115e82,
      emissive: 0x082f49,
      emissiveIntensity: 0.16,
      roughness: 0.82,
    }),
    nose: portalStdMat({
      color: 0x4f308c,
      emissive: 0x24124a,
      emissiveIntensity: 0.18,
      roughness: 0.34,
    }),
    horn: portalStdMat({
      color: 0x8d7c6a,
      emissive: 0x2c241b,
      emissiveIntensity: 0.12,
      roughness: 0.56,
    }),
    claw: portalStdMat({
      color: 0x5c4f42,
      roughness: 0.52,
    }),
    sclera: portalStdMat({
      color: 0xf8fafc,
      emissive: 0x334155,
      emissiveIntensity: 0.2,
      roughness: 0.16,
    }),
    iris: portalStdMat({
      color: irisTex ? 0xffffff : 0x2563eb,
      map: irisTex,
      emissive: 0x1e3a8a,
      emissiveIntensity: 0.22,
      roughness: 0.12,
    }),
    mouthDark: portalStdMat({ color: 0x1d1226, roughness: 0.78 }),
    tooth: portalStdMat({ color: 0xfefce8, roughness: 0.26 }),
  };

  buildSulleyBody(fig, mats, Boolean(furTex));
  buildSulleyHead(fig, mats);
  return fig;
}

/**
 * Builds Mike Wazowski's oversized cyclops eye (with curved emerald iris cap and
 * thin sculpted eyelids), wide toothy grin, pink tongue, and stubby crown horns.
 * @param {THREE.Group} fig
 * @param {Record<string, THREE.MeshStandardMaterial>} mats
 */
function buildMikeFace(fig, mats) {
  // Huge luminous cyclops eyeball (~44% of body height)
  const eyeR = 5.8;
  addSphere(fig, eyeR, mats.sclera, 6.2, 25.4, 0, [1.0, 1.0, 1.0], 28);
  const irisCapGeo = createCurvedIrisCapGeometry(eyeR + 0.06, 0.56, 32, 10);
  addMesh(fig, irisCapGeo, mats.iris, 6.2, 25.4, 0, 3);

  // Thin natural sculpted upper & lower eyelid shells (no chunky torus doughnut)
  const upperLidGeo = new THREE.SphereGeometry(eyeR + 0.18, 28, 14, 0, Math.PI * 2, 0, 1.15);
  const upperLid = addMesh(fig, upperLidGeo, mats.lid, 6.1, 25.55, 0, 3);
  upperLid.rotation.z = -0.35;

  const lowerLidGeo = new THREE.SphereGeometry(eyeR + 0.16, 28, 14, 0, Math.PI * 2, 2.25, 0.9);
  const lowerLid = addMesh(fig, lowerLidGeo, mats.lid, 6.1, 25.25, 0, 3);
  lowerLid.rotation.z = 0.25;

  // Subtle expressive brow ridge arc above upper lid
  addTube(
    fig,
    [
      new THREE.Vector3(7.6, 31.1, -3.9),
      new THREE.Vector3(8.75, 32.15, 0),
      new THREE.Vector3(7.6, 31.1, 3.9),
    ],
    0.5,
    mats.lid
  );

  // Wide cheeky grin with recessed cavity, pink tongue, thin green lips, and 7 white upper teeth
  addSphere(fig, 4.1, mats.mouthDark, 8.2, 17.5, 0, [0.46, 0.56, 1.38], 22);
  addSphere(fig, 1.85, mats.tongue, 8.85, 15.85, 0, [0.55, 0.45, 1.15], 14);
  addTube(
    fig,
    [
      new THREE.Vector3(7.8, 18.85, -5.0),
      new THREE.Vector3(9.8, 19.05, -2.4),
      new THREE.Vector3(10.25, 19.05, 0),
      new THREE.Vector3(9.8, 19.05, 2.4),
      new THREE.Vector3(7.8, 18.85, 5.0),
    ],
    0.34,
    mats.lid
  );
  addTube(
    fig,
    [
      new THREE.Vector3(7.8, 18.2, -5.0),
      new THREE.Vector3(9.6, 15.5, -2.2),
      new THREE.Vector3(10.0, 14.95, 0),
      new THREE.Vector3(9.6, 15.5, 2.2),
      new THREE.Vector3(7.8, 18.2, 5.0),
    ],
    0.32,
    mats.lid
  );
  for (let i = -3; i <= 3; i++) {
    const zTooth = i * 1.12;
    const xCurve = 10.12 - Math.abs(i) * 0.25;
    addSphere(fig, 0.56, mats.tooth, xCurve, 18.3, zTooth, [0.48, 0.94, 0.9], 10);
  }

  // Two small stubby pale greyish-tan crown horns
  for (const side of [-1, 1]) {
    const hornGeo = createTaperedHornGeometry(
      [
        new THREE.Vector3(0.2, 33.4, side * 4.4),
        new THREE.Vector3(0.35, 35.4, side * 5.7),
        new THREE.Vector3(0.95, 36.7, side * 5.4),
      ],
      1.25,
      0.24,
      14,
      12,
      0.03
    );
    addMesh(fig, hornGeo, mats.horn, 0, 0, 0, 3);
  }
}

/**
 * Builds Mike Wazowski's lanky stick-like arms (hip pose + waving hand) and
 * bowed slender legs with wide flat 3-toed webbed feet.
 * @param {THREE.Group} fig
 * @param {Record<string, THREE.MeshStandardMaterial>} mats
 */
function buildMikeLimbs(fig, mats) {
  for (const side of [-1, 1]) {
    addTube(
      fig,
      [
        new THREE.Vector3(-0.2, 12.6, side * 4.2),
        new THREE.Vector3(1.1, 6.8, side * 4.8),
        new THREE.Vector3(0.4, 1.5, side * 4.3),
      ],
      1.28,
      mats.skin
    );
    addSphere(fig, 1.95, mats.skin, 2.3, 1.25, side * 4.3, [1.58, 0.48, 1.12], 12);
    for (const toe of [-1, 0, 1]) {
      const zToe = side * 4.3 + toe * 1.2;
      addSphere(fig, 0.72, mats.skin, 5.1, 0.85, zToe, [1.2, 0.68, 0.82], 8);
      const claw = addMesh(
        fig,
        new THREE.ConeGeometry(0.26, 0.85, 6),
        mats.horn,
        5.9,
        0.8,
        zToe,
        3
      );
      claw.rotation.z = -Math.PI / 2.2;
    }
  }

  // Right arm cocked jauntily on hip
  addTube(
    fig,
    [
      new THREE.Vector3(0.0, 22.8, -11.0),
      new THREE.Vector3(-0.9, 17.6, -14.0),
      new THREE.Vector3(1.6, 15.2, -10.0),
    ],
    1.04,
    mats.skin
  );
  addSphere(fig, 1.38, mats.skin, 1.9, 15.0, -9.6, [0.85, 0.95, 1.0], 10);

  // Left arm raised cheerfully waving toward the doorway with palm & 4 fingers
  addTube(
    fig,
    [
      new THREE.Vector3(0.4, 22.8, 11.0),
      new THREE.Vector3(2.9, 21.8, 14.0),
      new THREE.Vector3(5.8, 28.2, 12.6),
    ],
    1.04,
    mats.skin
  );
  addSphere(fig, 1.48, mats.skin, 6.0, 29.2, 12.4, [0.75, 1.15, 1.05], 12);
  for (const f of [-1.5, -0.5, 0.5, 1.5]) {
    addSphere(fig, 0.36, mats.skin, 6.25, 31.1, 12.4 + f * 0.54, [0.72, 1.5, 0.72], 8);
  }
}

/**
 * Builds an accurate, richly sculpted 3D Mike Wazowski figure facing +X into the bedroom.
 * @param {import('./textureProvider.js').TextureProvider} textureProvider
 * @returns {THREE.Group}
 */
function buildMikeFigure(textureProvider) {
  const fig = new THREE.Group();
  fig.name = 'easter-egg-mike';

  const skinTex = textureProvider.getMikeSkinTexture?.() ?? null;
  const irisTex = textureProvider.getMikeIrisTexture?.() ?? null;

  /** @type {Record<string, THREE.MeshStandardMaterial>} */
  const mats = {
    skin: portalStdMat({
      color: skinTex ? 0xffffff : 0x82c91e,
      map: skinTex,
      emissive: 0x365314,
      emissiveIntensity: 0.22,
      roughness: 0.48,
    }),
    lid: portalStdMat({
      color: 0x67a312,
      emissive: 0x2d4a09,
      emissiveIntensity: 0.16,
      roughness: 0.5,
    }),
    horn: portalStdMat({
      color: 0xb8a992,
      emissive: 0x3a332a,
      emissiveIntensity: 0.1,
      roughness: 0.52,
    }),
    sclera: portalStdMat({
      color: 0xf8fafc,
      emissive: 0x475569,
      emissiveIntensity: 0.22,
      roughness: 0.12,
    }),
    iris: portalStdMat({
      color: irisTex ? 0xffffff : 0x10b981,
      map: irisTex,
      emissive: 0x047857,
      emissiveIntensity: 0.26,
      roughness: 0.1,
    }),
    mouthDark: portalStdMat({ color: 0x1c1421, roughness: 0.78 }),
    tongue: portalStdMat({ color: 0xf472b6, roughness: 0.56 }),
    tooth: portalStdMat({ color: 0xfefce8, roughness: 0.24 }),
  };

  // Compact pear-rounded lime orb body (fuller lower middle, rounded crown)
  const bodyProfile = [
    new THREE.Vector2(0.01, 12.0),
    new THREE.Vector2(6.2, 12.8),
    new THREE.Vector2(9.8, 16.0),
    new THREE.Vector2(11.4, 20.6),
    new THREE.Vector2(11.2, 25.4),
    new THREE.Vector2(9.6, 30.0),
    new THREE.Vector2(6.4, 33.4),
    new THREE.Vector2(2.6, 34.9),
    new THREE.Vector2(0.01, 35.3),
  ];
  const bodyMesh = addMesh(fig, new THREE.LatheGeometry(bodyProfile, 32), mats.skin, 0, 0, 0, 3);
  bodyMesh.scale.set(0.96, 1.0, 1.02);

  buildMikeLimbs(fig, mats);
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
    ? clamp((closetHeight / 56) * 0.98, 0.72, 1.1)
    : clamp((closetHeight / 56) * 0.94, 0.68, 1.04);
  figure.scale.setScalar(scale);

  const baseY = 0.2;
  // Centered clearly inside the wide-open (2.0 rad) closet doorway with gentle peek framing
  const peekOffsetZ = peekDirZ * Math.min(3.0, openingW * 0.1);
  figure.position.set(-wallT - 10.8, baseY, centerZ + peekOffsetZ);
  figure.rotation.y = -peekDirZ * 0.18;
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
