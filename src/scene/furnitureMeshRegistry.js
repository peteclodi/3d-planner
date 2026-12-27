import * as THREE from 'three';
import { DrawerLayoutPreset, DrawerSizeProfile, FurnitureType } from '../domain/enums.js';
import { createDefaultDrawerConfig, isDrawerFurnitureType } from '../domain/furnitureCatalog.js';

/**
 * @typedef {(item: import('../domain/furnitureCatalog.js').FurnitureItem) => THREE.Group} FurnitureMeshBuilder
 */

/**
 * Builds the pitched-roof pink house bed mesh.
 * @type {FurnitureMeshBuilder}
 */
function buildHouseBed(item) {
  const group = new THREE.Group();
  const { w, d, h, color } = item;
  const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness: 0.65 });
  const post = 2.4;
  const eaveY = h * 0.72;

  const hb = new THREE.Mesh(new THREE.BoxGeometry(w, 24, 1.8), mat);
  hb.position.set(0, 14, -d / 2 + 1);
  hb.castShadow = true;
  group.add(hb);

  const fb = new THREE.Mesh(new THREE.BoxGeometry(w, 12, 1.8), mat);
  fb.position.set(0, 8, d / 2 - 1);
  fb.castShadow = true;
  group.add(fb);

  const railGeo = new THREE.BoxGeometry(1.6, 5, d - 2);
  for (const rx of [-w / 2 + 1, w / 2 - 1]) {
    const rail = new THREE.Mesh(railGeo, mat);
    rail.position.set(rx, 8, 0);
    rail.castShadow = true;
    group.add(rail);
  }

  const postGeo = new THREE.BoxGeometry(post, eaveY, post);
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    const p = new THREE.Mesh(postGeo, mat);
    p.position.set(sx * (w / 2 - post / 2), eaveY / 2, sz * (d / 2 - post / 2));
    p.castShadow = true;
    group.add(p);
  }

  const sideBeamGeo = new THREE.BoxGeometry(post, post, d);
  for (const sx of [-1, 1]) {
    const b = new THREE.Mesh(sideBeamGeo, mat);
    b.position.set(sx * (w / 2 - post / 2), eaveY, 0);
    group.add(b);
  }

  const rise = h - eaveY;
  const rafterLen = Math.hypot(w / 2, rise);
  const rafterAng = Math.atan2(rise, w / 2);
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(post, post, d), mat);
  ridge.position.set(0, h, 0);
  group.add(ridge);

  for (const rz of [-d / 2 + post / 2, d / 2 - post / 2]) {
    for (const sx of [-1, 1]) {
      const rf = new THREE.Mesh(new THREE.BoxGeometry(rafterLen, post * 0.9, post * 0.9), mat);
      rf.position.set((sx * w) / 4, eaveY + rise / 2, rz);
      rf.rotation.z = -sx * rafterAng;
      rf.castShadow = true;
      group.add(rf);
    }
  }

  const mattress = new THREE.Mesh(
    new THREE.BoxGeometry(w - 4, 8, d - 4),
    new THREE.MeshStandardMaterial({ color: 0xfde2e4, roughness: 0.9 })
  );
  mattress.position.set(0, 12, 0);
  mattress.castShadow = true;
  mattress.receiveShadow = true;
  group.add(mattress);

  const pillow = new THREE.Mesh(
    new THREE.BoxGeometry(22, 4, 14),
    new THREE.MeshStandardMaterial({ color: 0xfff1f2, roughness: 0.95 })
  );
  pillow.position.set(0, 17.5, -d / 2 + 12);
  group.add(pillow);

  const heart = new THREE.Mesh(
    new THREE.BoxGeometry(12, 10, 4),
    new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.9 })
  );
  heart.position.set(-w / 4, 21, -d / 2 + 7);
  heart.rotation.z = 0.2;
  group.add(heart);

  return group;
}

/**
 * Builds standard twin or full bed meshes.
 * @type {FurnitureMeshBuilder}
 */
function buildStandardBed(item) {
  const group = new THREE.Group();
  const { w, d, h, color } = item;
  const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness: 0.65 });

  const base = new THREE.Mesh(
    new THREE.BoxGeometry(w, 12, d),
    new THREE.MeshStandardMaterial({ color: 0xe5e7eb })
  );
  base.position.y = 6;
  base.castShadow = true;
  group.add(base);

  const blanket = new THREE.Mesh(new THREE.BoxGeometry(w - 1, 7, d - 2), mat);
  blanket.position.y = 14;
  blanket.castShadow = true;
  group.add(blanket);

  const hb = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, 3),
    new THREE.MeshStandardMaterial({ color: 0x7c441c })
  );
  hb.position.set(0, h / 2, -d / 2 + 1.5);
  hb.castShadow = true;
  group.add(hb);

  const pillow = new THREE.Mesh(
    new THREE.BoxGeometry(w * 0.55, 4, 13),
    new THREE.MeshStandardMaterial({ color: 0xffffff })
  );
  pillow.position.set(0, 18.5, -d / 2 + 12);
  group.add(pillow);

  return group;
}

/**
 * Builds a floor lamp mesh with warm emissive shade.
 * @type {FurnitureMeshBuilder}
 */
function buildLamp(item) {
  const group = new THREE.Group();
  const { w, h, color } = item;

  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(1, 1.5, h - 10, 12),
    new THREE.MeshStandardMaterial({ color: 0x78350f })
  );
  pole.position.y = (h - 10) / 2;
  pole.castShadow = true;
  group.add(pole);

  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(w / 2, w / 2, 2, 16),
    new THREE.MeshStandardMaterial({ color: 0x57260b })
  );
  base.position.y = 1;
  group.add(base);

  const shade = new THREE.Mesh(
    new THREE.CylinderGeometry(w * 0.42, w * 0.55, 11, 20),
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(color),
      emissive: 0xffe4b5,
      emissiveIntensity: 0.45,
      roughness: 0.8,
    })
  );
  shade.position.y = h - 5.5;
  group.add(shade);

  return group;
}

/**
 * Builds a kids activity table with tucked stool.
 * @type {FurnitureMeshBuilder}
 */
function buildActivityTable(item) {
  const group = new THREE.Group();
  const { w, d, h, color } = item;
  const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness: 0.65 });

  const top = new THREE.Mesh(
    new THREE.BoxGeometry(w, 2.2, d),
    new THREE.MeshStandardMaterial({ color: 0x7e22ce, roughness: 0.5 })
  );
  top.position.y = h - 1.1;
  top.castShadow = true;
  group.add(top);

  const legGeo = new THREE.CylinderGeometry(1.1, 1.4, h - 1, 10);
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    const leg = new THREE.Mesh(legGeo, mat);
    leg.position.set(sx * (w / 2 - 2.5), (h - 1) / 2, sz * (d / 2 - 2.5));
    leg.castShadow = true;
    group.add(leg);
  }

  const stool = new THREE.Mesh(
    new THREE.CylinderGeometry(4.5, 4.5, 1.6, 14),
    new THREE.MeshStandardMaterial({ color: 0x6b21a8 })
  );
  stool.position.set(0, 9.5, d / 2 + 5);
  group.add(stool);

  const sLeg = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 3.2, 9.5, 10), mat);
  sLeg.position.set(0, 4.75, d / 2 + 5);
  group.add(sLeg);

  return group;
}

/**
 * Builds a desk and chair mesh.
 * @type {FurnitureMeshBuilder}
 */
function buildDesk(item) {
  const group = new THREE.Group();
  const { w, d, h, color } = item;
  const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness: 0.65 });

  const top = new THREE.Mesh(new THREE.BoxGeometry(w, 2, d), mat);
  top.position.y = h - 1;
  top.castShadow = true;
  group.add(top);

  const legGeo = new THREE.BoxGeometry(2, h - 1, 2);
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    const leg = new THREE.Mesh(legGeo, mat);
    leg.position.set(sx * (w / 2 - 2), (h - 1) / 2, sz * (d / 2 - 2));
    leg.castShadow = true;
    group.add(leg);
  }

  const chair = new THREE.Mesh(
    new THREE.BoxGeometry(13, 14, 13),
    new THREE.MeshStandardMaterial({ color: 0xf472b6 })
  );
  chair.position.set(0, 7, d / 2 + 8);
  group.add(chair);

  return group;
}

/**
 * Builds a flat area rug mesh.
 * @type {FurnitureMeshBuilder}
 */
function buildRug(item) {
  const group = new THREE.Group();
  const { w, d, h, color } = item;
  const rug = new THREE.Mesh(
    new THREE.BoxGeometry(w, Math.max(0.4, h), d),
    new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness: 1 })
  );
  rug.position.y = Math.max(0.2, h / 2);
  rug.receiveShadow = true;
  group.add(rug);
  return group;
}

/**
 * Builds a beanbag chair mesh.
 * @type {FurnitureMeshBuilder}
 */
function buildBeanbag(item) {
  const group = new THREE.Group();
  const { w, d, h, color } = item;
  const radius = Math.min(w, d) / 2;
  const bag = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 18, 14),
    new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness: 0.92 })
  );
  bag.scale.set(1, h / Math.min(w, d), 1);
  bag.position.y = h / 2;
  bag.castShadow = true;
  group.add(bag);
  return group;
}

/**
 * Computes normalized row height weights for a drawer size profile.
 * @param {number} rows
 * @param {import('../domain/enums.js').DrawerSizeProfileValue} sizeProfile
 * @returns {number[]}
 */
function computeDrawerRowWeights(rows, sizeProfile) {
  /** @type {number[]} */
  const weights = [];
  for (let i = 0; i < rows; i++) {
    // i=0 is top row, i=rows-1 is bottom row
    if (sizeProfile === DrawerSizeProfile.GRADUATED) {
      weights.push(0.75 + (i / Math.max(1, rows - 1)) * 0.75);
    } else if (sizeProfile === DrawerSizeProfile.DEEP_BOTTOM) {
      weights.push(i === rows - 1 ? 1.8 : 1.0);
    } else {
      weights.push(1.0);
    }
  }
  const sum = weights.reduce((acc, w) => acc + w, 0) || 1;
  return weights.map((w) => w / sum);
}

/**
 * Computes how many side-by-side drawer columns appear on a given row.
 * @param {number} rowIndex
 * @param {import('../domain/furnitureCatalog.js').DrawerConfig} cfg
 * @returns {number}
 */
function getDrawerRowCols(rowIndex, cfg) {
  if (cfg.layout === DrawerLayoutPreset.DOUBLE_WIDE) {
    return 2;
  }
  if (cfg.layout === DrawerLayoutPreset.SPLIT_TOP) {
    return rowIndex === 0 ? Math.max(2, cfg.cols) : 1;
  }
  if (cfg.layout === DrawerLayoutPreset.MIXED_GRID) {
    return Math.max(1, cfg.cols);
  }
  return 1;
}

/**
 * Adds one centered pull or dual pulls to a 3D drawer front panel.
 * @param {THREE.Group} group
 * @param {number} centerX
 * @param {number} centerY
 * @param {number} d
 * @param {number} panelW
 * @param {THREE.MeshStandardMaterial} handleMat
 */
function addDrawerPulls(group, centerX, centerY, d, panelW, handleMat) {
  if (panelW >= 26) {
    for (const side of [-1, 1]) {
      const pull = new THREE.Mesh(
        new THREE.BoxGeometry(Math.min(6, panelW * 0.16), 0.9, 0.9),
        handleMat
      );
      pull.position.set(centerX + side * (panelW * 0.25), centerY, d / 2 + 0.95);
      group.add(pull);
    }
    return;
  }
  const pull = new THREE.Mesh(
    new THREE.BoxGeometry(Math.max(2, panelW * 0.35), 0.9, 0.9),
    handleMat
  );
  pull.position.set(centerX, centerY, d / 2 + 0.95);
  group.add(pull);
}

/**
 * Builds storage/dresser/nightstand/toy-chest meshes with configurable 3D drawer fronts and handles.
 * @type {FurnitureMeshBuilder}
 */
function buildStorageBox(item) {
  const group = new THREE.Group();
  const { w, d, h, color, type } = item;
  const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness: 0.65 });

  const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  box.position.y = h / 2;
  box.castShadow = true;
  box.receiveShadow = true;
  group.add(box);

  if (isDrawerFurnitureType(type)) {
    const drawerCfg = item.drawerConfig ?? createDefaultDrawerConfig(type);
    const frontColor = new THREE.Color(color);
    const hsl = { h: 0, s: 0, l: 0 };
    frontColor.getHSL(hsl);
    frontColor.setHSL(hsl.h, hsl.s, hsl.l > 0.5 ? hsl.l - 0.06 : hsl.l + 0.08);
    const frontMat = new THREE.MeshStandardMaterial({ color: frontColor, roughness: 0.6 });
    const handleMat = new THREE.MeshStandardMaterial({
      color: 0x374151,
      metalness: 0.6,
      roughness: 0.4,
    });

    const usableH = Math.max(2, h - 2.4);
    const usableW = Math.max(2, w - 2.0);
    const gap = 0.7;
    const weights = computeDrawerRowWeights(drawerCfg.rows, drawerCfg.sizeProfile);
    let topY = h - 1.2;

    for (let r = 0; r < drawerCfg.rows; r++) {
      const rowH = weights[r] * usableH;
      const centerY = topY - rowH / 2;
      const rowCols = getDrawerRowCols(r, drawerCfg);
      const cellW = usableW / rowCols;
      const panelW = Math.max(1.2, cellW - gap);
      const panelH = Math.max(1.2, rowH - gap);

      for (let c = 0; c < rowCols; c++) {
        const centerX = -usableW / 2 + cellW * (c + 0.5);
        const panel = new THREE.Mesh(new THREE.BoxGeometry(panelW, panelH, 0.7), frontMat);
        panel.position.set(centerX, centerY, d / 2 + 0.35);
        group.add(panel);
        addDrawerPulls(group, centerX, centerY, d, panelW, handleMat);
      }
      topY -= rowH;
    }
  }

  return group;
}

/**
 * Registry mapping FurnitureType enum values to Three.js mesh builder functions.
 * New furniture types can be registered via `register()` without modifying this class (OCP).
 */
export class FurnitureMeshRegistry {
  constructor() {
    /** @type {Map<string, FurnitureMeshBuilder>} */
    this.builders = new Map();
    this.registerDefaults();
  }

  /**
   * @private
   */
  registerDefaults() {
    this.register(FurnitureType.HOUSE_BED, buildHouseBed);
    this.register(FurnitureType.TWIN_BED, buildStandardBed);
    this.register(FurnitureType.FULL_BED, buildStandardBed);
    this.register(FurnitureType.LAMP, buildLamp);
    this.register(FurnitureType.ACTIVITY_TABLE, buildActivityTable);
    this.register(FurnitureType.DESK, buildDesk);
    this.register(FurnitureType.RUG, buildRug);
    this.register(FurnitureType.BEANBAG, buildBeanbag);
    this.register(FurnitureType.DRESSER_3, buildStorageBox);
    this.register(FurnitureType.DRESSER_TALL, buildStorageBox);
    this.register(FurnitureType.NIGHTSTAND, buildStorageBox);
    this.register(FurnitureType.TOY_CHEST, buildStorageBox);
  }

  /**
   * Registers a builder function for a furniture type.
   * @param {string} type
   * @param {FurnitureMeshBuilder} builder
   */
  register(type, builder) {
    this.builders.set(type, builder);
  }

  /**
   * Creates a positioned, rotated Three.js Group for the given furniture item.
   * @param {import('../domain/furnitureCatalog.js').FurnitureItem} item
   * @returns {THREE.Group}
   */
  createMesh(item) {
    const builder = this.builders.get(item.type) ?? buildStorageBox;
    const group = builder(item);
    group.position.set(item.x, 0, item.z);
    group.rotation.y = (item.angle * Math.PI) / 180;
    group.userData.itemId = item.id;
    group.userData.itemName = item.name;
    return group;
  }
}
