/**
 * Pooled unit-geometry 3D parametric builders for all 8 `FurnitureArchetype` families
 * and 28+ `FurnitureType` catalog entries (plus `SCANNED_FURNITURE_BOX` bounding wireframes).
 * Every unit primitive in the shared lazy geometry pool is tagged
 * `geometry.userData.sharedPoolGeometry = true` so `disposeObject3D` skips disposing it.
 */

import * as THREE from 'three';
import {
  ArmStyle,
  ChaiseSide,
  DrawerLayoutPreset,
  DrawerSizeProfile,
  FurnitureArchetype,
  FurnitureType,
  HandleStyle,
  HeadboardStyle,
  LegStyle,
  RugPattern,
  RugShape,
  TableTopShape,
} from '../domain/enums.js';
import { clamp } from '../domain/geometryMath.js';
import {
  getArchetypeForFurnitureType,
  sanitizeMaterialSlots,
  sanitizeParametricConfig,
} from '../domain/parametricFurniture.js';

/**
 * @typedef {Object} SharedGeometryPool
 * @property {THREE.BoxGeometry} box
 * @property {THREE.CylinderGeometry} cylinder
 * @property {THREE.CylinderGeometry} taperedLeg
 * @property {THREE.CylinderGeometry} flaredShade
 * @property {THREE.SphereGeometry} sphere
 * @property {THREE.EdgesGeometry} edgesBox
 */

/**
 * @typedef {Object} ItemMaterialSet
 * @property {THREE.MeshStandardMaterial} primaryMat
 * @property {THREE.MeshStandardMaterial} accentMat
 * @property {THREE.MeshStandardMaterial} hardwareMat
 * @property {THREE.MeshStandardMaterial} woodMat
 * @property {THREE.MeshStandardMaterial} linenMat
 */

/** @type {SharedGeometryPool | null} */
let sharedPool = null;

/**
 * Marks a `BufferGeometry` as belonging to the shared reusable unit-geometry pool.
 * @template {THREE.BufferGeometry} T
 * @param {T} geometry
 * @returns {T}
 */
function markPooled(geometry) {
  geometry.userData.sharedPoolGeometry = true;
  return geometry;
}

/**
 * Returns the lazily initialized shared unit-geometry pool (`1×1×1` box, cylinders, sphere, edges).
 * @returns {SharedGeometryPool}
 */
export function getSharedGeometryPool() {
  if (!sharedPool) {
    const unitBoxForEdges = new THREE.BoxGeometry(1, 1, 1);
    const edgesBox = markPooled(new THREE.EdgesGeometry(unitBoxForEdges));
    unitBoxForEdges.dispose();

    sharedPool = {
      box: markPooled(new THREE.BoxGeometry(1, 1, 1)),
      cylinder: markPooled(new THREE.CylinderGeometry(0.5, 0.5, 1, 20)),
      taperedLeg: markPooled(new THREE.CylinderGeometry(0.5, 0.28, 1, 12)),
      flaredShade: markPooled(new THREE.CylinderGeometry(0.38, 0.5, 1, 20)),
      sphere: markPooled(new THREE.SphereGeometry(0.5, 16, 12)),
      edgesBox,
    };
  }
  return sharedPool;
}

/**
 * Adds a scaled unit-box mesh to `parent`.
 * @param {THREE.Object3D} parent
 * @param {number} sx
 * @param {number} sy
 * @param {number} sz
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {THREE.Material} material
 * @param {boolean} [castShadow=true]
 * @returns {THREE.Mesh}
 */
function addBox(parent, sx, sy, sz, x, y, z, material, castShadow = true) {
  const pool = getSharedGeometryPool();
  const mesh = new THREE.Mesh(pool.box, material);
  mesh.scale.set(Math.max(0.08, sx), Math.max(0.08, sy), Math.max(0.08, sz));
  mesh.position.set(x, y, z);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

/**
 * Adds a scaled unit-cylinder mesh (`cylinder`, `taperedLeg`, or `flaredShade`) to `parent`.
 * @param {THREE.Object3D} parent
 * @param {'cylinder' | 'taperedLeg' | 'flaredShade'} kind
 * @param {number} diamX
 * @param {number} height
 * @param {number} diamZ
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {THREE.Material} material
 * @param {boolean} [castShadow=true]
 * @returns {THREE.Mesh}
 */
function addCyl(parent, kind, diamX, height, diamZ, x, y, z, material, castShadow = true) {
  const pool = getSharedGeometryPool();
  const mesh = new THREE.Mesh(pool[kind], material);
  mesh.scale.set(Math.max(0.08, diamX), Math.max(0.08, height), Math.max(0.08, diamZ));
  mesh.position.set(x, y, z);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

/**
 * Adds a scaled unit-sphere mesh to `parent`.
 * @param {THREE.Object3D} parent
 * @param {number} sx
 * @param {number} sy
 * @param {number} sz
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {THREE.Material} material
 * @param {boolean} [castShadow=false]
 * @returns {THREE.Mesh}
 */
function addSphere(parent, sx, sy, sz, x, y, z, material, castShadow = false) {
  const pool = getSharedGeometryPool();
  const mesh = new THREE.Mesh(pool.sphere, material);
  mesh.scale.set(Math.max(0.08, sx), Math.max(0.08, sy), Math.max(0.08, sz));
  mesh.position.set(x, y, z);
  mesh.castShadow = castShadow;
  parent.add(mesh);
  return mesh;
}

/**
 * Shifts a hex color's lightness slightly to distinguish panels/cushions from carcass frames.
 * @param {string} hex
 * @param {number} delta
 * @returns {THREE.Color}
 */
function shiftColorLightness(hex, delta) {
  const c = new THREE.Color(hex || '#cbd5e1');
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  const nextL = clamp(hsl.l > 0.55 ? hsl.l - Math.abs(delta) : hsl.l + Math.abs(delta), 0.08, 0.94);
  c.setHSL(hsl.h, hsl.s, nextL);
  return c;
}

/**
 * Builds the primary, accent, hardware, wood, and linen materials for a furniture item.
 * @param {import('../domain/furnitureCatalog.js').FurnitureItem} item
 * @param {import('./materialProvider.js').MaterialProvider | null} materialProvider
 * @returns {ItemMaterialSet}
 */
function createItemMaterialSet(item, materialProvider) {
  const slots = sanitizeMaterialSlots(item.materialSlots);
  const primaryMat = materialProvider
    ? materialProvider.resolveFurnitureMaterial({
        primaryMaterialId: slots.primaryMaterialId,
        fallbackColorHex: item.color,
        spanUIn: item.w,
        spanVIn: item.d,
        roughness: 0.65,
        metalness: 0.03,
      })
    : new THREE.MeshStandardMaterial({ color: new THREE.Color(item.color), roughness: 0.65 });

  const accentColor = slots.accentColor
    ? new THREE.Color(slots.accentColor)
    : shiftColorLightness(item.color, 0.07);
  const accentMat = new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.62 });
  const hardwareMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(slots.hardwareColor ?? '#374151'),
    metalness: 0.65,
    roughness: 0.34,
  });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b4226, roughness: 0.66 });
  const linenMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.92 });
  return { primaryMat, accentMat, hardwareMat, woodMat, linenMat };
}

/**
 * Adds parametric support legs (`PLINTH`, `TAPERED`, `BLOCK`, `HAIRPIN`, `PEDESTAL`, `TRESTLE`)
 * underneath a rectangular footprint centered at `(cx, cz)`.
 * @param {THREE.Group} group
 * @param {{
 *   w: number,
 *   d: number,
 *   legStyle: import('../domain/enums.js').LegStyleValue,
 *   legHeightIn: number,
 *   cx?: number,
 *   cz?: number,
 *   legMat: THREE.Material,
 *   hardwareMat: THREE.Material,
 * }} opts
 */
function addParametricLegs(group, opts) {
  const legH = opts.legHeightIn;
  if (legH <= 0.25) {
    return;
  }
  const cx = opts.cx ?? 0;
  const cz = opts.cz ?? 0;
  const yMid = legH * 0.5;
  const offX = Math.max(1.2, opts.w * 0.5 - Math.min(2.8, opts.w * 0.14));
  const offZ = Math.max(1.2, opts.d * 0.5 - Math.min(2.8, opts.d * 0.14));

  if (opts.legStyle === LegStyle.PLINTH) {
    addBox(
      group,
      Math.max(2, opts.w - 2.2),
      legH,
      Math.max(2, opts.d - 2.2),
      cx,
      yMid,
      cz,
      opts.legMat
    );
    return;
  }
  if (opts.legStyle === LegStyle.PEDESTAL) {
    const baseDiam = Math.max(8, Math.min(opts.w, opts.d) * 0.52);
    const colDiam = Math.max(3, baseDiam * 0.28);
    addCyl(
      group,
      'cylinder',
      baseDiam,
      Math.min(1.6, legH * 0.2),
      baseDiam,
      cx,
      0.8,
      cz,
      opts.legMat
    );
    addCyl(group, 'cylinder', colDiam, legH, colDiam, cx, yMid, cz, opts.legMat);
    return;
  }
  if (opts.legStyle === LegStyle.TRESTLE) {
    const postZSpan = Math.max(4, opts.d * 0.62);
    for (const sx of [-1, 1]) {
      const lx = cx + sx * Math.max(2, opts.w * 0.34);
      addBox(group, 2.2, 1.8, postZSpan, lx, 0.9, cz, opts.legMat);
      addBox(group, 2.4, legH, 2.8, lx, yMid, cz, opts.legMat);
    }
    addBox(
      group,
      Math.max(3, opts.w * 0.68),
      1.8,
      2.0,
      cx,
      Math.max(2, legH * 0.32),
      cz,
      opts.legMat
    );
    return;
  }

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const lx = cx + sx * offX;
      const lz = cz + sz * offZ;
      if (opts.legStyle === LegStyle.TAPERED) {
        addCyl(group, 'taperedLeg', 2.0, legH, 2.0, lx, yMid, lz, opts.legMat);
      } else if (opts.legStyle === LegStyle.HAIRPIN) {
        addCyl(group, 'cylinder', 0.55, legH, 0.55, lx, yMid, lz, opts.hardwareMat);
        addCyl(
          group,
          'cylinder',
          0.45,
          legH,
          0.45,
          lx - sx * 0.6,
          yMid,
          lz - sz * 0.6,
          opts.hardwareMat
        );
      } else {
        addBox(group, 2.0, legH, 2.0, lx, yMid, lz, opts.legMat);
      }
    }
  }
}

// ============================================================================
// 1. CASEGOODS (Dressers, Nightstand, Media Console, Sideboard, Toy Chest)
// ============================================================================

/**
 * @param {number} rows
 * @param {import('../domain/enums.js').DrawerSizeProfileValue} sizeProfile
 * @returns {number[]}
 */
function computeDrawerRowWeights(rows, sizeProfile) {
  /** @type {number[]} */
  const weights = [];
  for (let i = 0; i < rows; i += 1) {
    if (sizeProfile === DrawerSizeProfile.GRADUATED) {
      weights.push(0.75 + (i / Math.max(1, rows - 1)) * 0.75);
    } else if (sizeProfile === DrawerSizeProfile.DEEP_BOTTOM) {
      weights.push(i === rows - 1 ? 1.8 : 1.0);
    } else {
      weights.push(1.0);
    }
  }
  const sum = weights.reduce((acc, val) => acc + val, 0) || 1;
  return weights.map((val) => val / sum);
}

/**
 * @param {number} rowIndex
 * @param {import('../domain/enums.js').DrawerLayoutPresetValue} layout
 * @param {number} cols
 * @returns {number}
 */
function getDrawerRowCols(rowIndex, layout, cols) {
  if (layout === DrawerLayoutPreset.DOUBLE_WIDE) {
    return 2;
  }
  if (layout === DrawerLayoutPreset.SPLIT_TOP) {
    return rowIndex === 0 ? Math.max(2, cols) : 1;
  }
  if (layout === DrawerLayoutPreset.MIXED_GRID) {
    return Math.max(1, cols);
  }
  return 1;
}

/**
 * Adds a parametric drawer or door pull (`KNOB`, `BAR`, `CUP`, `RECESSED`).
 * @param {THREE.Group} group
 * @param {import('../domain/enums.js').HandleStyleValue} handleStyle
 * @param {number} cx
 * @param {number} cy
 * @param {number} frontZ
 * @param {number} panelW
 * @param {THREE.Material} hardwareMat
 */
function addCasegoodsHandle(group, handleStyle, cx, cy, frontZ, panelW, hardwareMat) {
  const offsets = panelW >= 26 ? [-panelW * 0.24, panelW * 0.24] : [0];
  for (const dx of offsets) {
    const hx = cx + dx;
    if (handleStyle === HandleStyle.KNOB) {
      addSphere(group, 1.15, 1.15, 1.15, hx, cy, frontZ + 0.55, hardwareMat);
    } else if (handleStyle === HandleStyle.CUP) {
      addCyl(group, 'cylinder', 2.4, 0.75, 1.3, hx, cy, frontZ + 0.4, hardwareMat);
    } else if (handleStyle === HandleStyle.RECESSED) {
      addBox(
        group,
        Math.min(4.5, panelW * 0.28),
        0.7,
        0.35,
        hx,
        cy + 0.5,
        frontZ + 0.15,
        hardwareMat
      );
    } else {
      const barW = Math.max(2.2, Math.min(6.5, panelW * 0.3));
      addBox(group, barW, 0.65, 0.85, hx, cy, frontZ + 0.55, hardwareMat);
    }
  }
}

/**
 * Renders open media/display cubbies across the top band of a casegoods carcass.
 * @param {THREE.Group} group
 * @param {number} usableW
 * @param {number} cubbyH
 * @param {number} cubbyMidY
 * @param {number} d
 * @param {number} cubbyCols
 * @param {ItemMaterialSet} mats
 */
function addCasegoodsOpenCubbies(group, usableW, cubbyH, cubbyMidY, d, cubbyCols, mats) {
  const darkRecess = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9 });
  addBox(group, usableW, cubbyH - 0.5, 0.8, 0, cubbyMidY, d * 0.5 - 0.25, darkRecess, false);
  for (let i = 1; i < cubbyCols; i += 1) {
    const divX = -usableW * 0.5 + (usableW / cubbyCols) * i;
    addBox(group, 0.8, cubbyH, 1.4, divX, cubbyMidY, d * 0.5 - 0.15, mats.primaryMat);
  }
}

/**
 * Renders drawer fronts across `[xStart..xStart+spanW] × [bottomY..topY]`.
 * @param {THREE.Group} group
 * @param {{
 *   xStart: number,
 *   spanW: number,
 *   bottomY: number,
 *   topY: number,
 *   d: number,
 *   cfg: import('../domain/parametricFurniture.js').ParametricConfig,
 *   mats: ItemMaterialSet,
 * }} opts
 */
function addCasegoodsDrawerGrid(group, opts) {
  const rows = clamp(opts.cfg.drawerRows ?? 3, 1, 8);
  const layout = opts.cfg.drawerLayout ?? DrawerLayoutPreset.STACKED;
  const profile = opts.cfg.drawerSizeProfile ?? DrawerSizeProfile.UNIFORM;
  const handleStyle = opts.cfg.handleStyle ?? HandleStyle.KNOB;
  const totalH = Math.max(2, opts.topY - opts.bottomY);
  const weights = computeDrawerRowWeights(rows, profile);
  const gap = 0.65;
  let cursorTopY = opts.topY;

  for (let r = 0; r < rows; r += 1) {
    const rowH = weights[r] * totalH;
    const cy = cursorTopY - rowH * 0.5;
    const rowCols = getDrawerRowCols(r, layout, opts.cfg.drawerCols ?? 1);
    const cellW = opts.spanW / rowCols;
    const panelW = Math.max(1.2, cellW - gap);
    const panelH = Math.max(1.1, rowH - gap);

    for (let c = 0; c < rowCols; c += 1) {
      const cx = opts.xStart + cellW * (c + 0.5);
      addBox(group, panelW, panelH, 0.68, cx, cy, opts.d * 0.5 + 0.25, opts.mats.accentMat);
      addCasegoodsHandle(
        group,
        handleStyle,
        cx,
        cy,
        opts.d * 0.5 + 0.55,
        panelW,
        opts.mats.hardwareMat
      );
    }
    cursorTopY -= rowH;
  }
}

/**
 * Renders cabinet door fronts across left/right bays or full width.
 * @param {THREE.Group} group
 * @param {{
 *   xStart: number,
 *   spanW: number,
 *   bottomY: number,
 *   topY: number,
 *   d: number,
 *   doorCount: number,
 *   handleStyle: import('../domain/enums.js').HandleStyleValue,
 *   mats: ItemMaterialSet,
 * }} opts
 */
function addCasegoodsDoors(group, opts) {
  const count = clamp(opts.doorCount, 1, 6);
  const cellW = opts.spanW / count;
  const doorH = Math.max(2, opts.topY - opts.bottomY - 0.65);
  const cy = (opts.bottomY + opts.topY) * 0.5;

  for (let i = 0; i < count; i += 1) {
    const cx = opts.xStart + cellW * (i + 0.5);
    const panelW = Math.max(1.5, cellW - 0.65);
    addBox(group, panelW, doorH, 0.68, cx, cy, opts.d * 0.5 + 0.25, opts.mats.accentMat);
    const pullSide = i % 2 === 0 ? 1 : -1;
    const pullX = count === 1 ? cx + panelW * 0.34 : cx + pullSide * Math.min(2.2, panelW * 0.32);
    addCasegoodsHandle(
      group,
      opts.handleStyle,
      pullX,
      cy + Math.min(3, doorH * 0.16),
      opts.d * 0.5 + 0.55,
      Math.min(panelW, 10),
      opts.mats.hardwareMat
    );
  }
}

/**
 * Populates doors and/or drawer grid on the front face of a casegoods carcass.
 * @param {THREE.Group} group
 * @param {{
 *   usableW: number,
 *   bottomY: number,
 *   upperY: number,
 *   d: number,
 *   cfg: import('../domain/parametricFurniture.js').ParametricConfig,
 *   mats: ItemMaterialSet,
 * }} opts
 */
function populateCasegoodsLowerFront(group, opts) {
  const doorCount = opts.cfg.doorCount ?? 0;
  const handleStyle = opts.cfg.handleStyle ?? HandleStyle.KNOB;
  if (doorCount >= 2 && opts.usableW >= 36) {
    const sideDoorW = opts.usableW * 0.27;
    const centerW = opts.usableW - sideDoorW * 2;
    const leftDoors = Math.max(1, Math.floor(doorCount / 2));
    const rightDoors = Math.max(1, doorCount - leftDoors);
    addCasegoodsDoors(group, {
      xStart: -opts.usableW * 0.5,
      spanW: sideDoorW,
      bottomY: opts.bottomY,
      topY: opts.upperY,
      d: opts.d,
      doorCount: leftDoors,
      handleStyle,
      mats: opts.mats,
    });
    addCasegoodsDrawerGrid(group, {
      xStart: -centerW * 0.5,
      spanW: centerW,
      bottomY: opts.bottomY,
      topY: opts.upperY,
      d: opts.d,
      cfg: opts.cfg,
      mats: opts.mats,
    });
    addCasegoodsDoors(group, {
      xStart: opts.usableW * 0.5 - sideDoorW,
      spanW: sideDoorW,
      bottomY: opts.bottomY,
      topY: opts.upperY,
      d: opts.d,
      doorCount: rightDoors,
      handleStyle,
      mats: opts.mats,
    });
    return;
  }

  if (doorCount > 0) {
    addCasegoodsDoors(group, {
      xStart: -opts.usableW * 0.5,
      spanW: opts.usableW,
      bottomY: opts.bottomY,
      topY: opts.upperY,
      d: opts.d,
      doorCount,
      handleStyle,
      mats: opts.mats,
    });
    return;
  }

  addCasegoodsDrawerGrid(group, {
    xStart: -opts.usableW * 0.5,
    spanW: opts.usableW,
    bottomY: opts.bottomY,
    topY: opts.upperY,
    d: opts.d,
    cfg: opts.cfg,
    mats: opts.mats,
  });
}

/**
 * Builds parametric `CASEGOODS` furniture meshes.
 * @param {import('../domain/furnitureCatalog.js').FurnitureItem} item
 * @param {import('../domain/parametricFurniture.js').ParametricConfig} cfg
 * @param {ItemMaterialSet} mats
 * @returns {THREE.Group}
 */
function buildCasegoodsMesh(item, cfg, mats) {
  const group = new THREE.Group();
  const { w, d, h } = item;
  const topThick = 1.1;
  const legH = clamp(cfg.legHeightIn ?? 3, 0, Math.min(12, h * 0.34));

  addParametricLegs(group, {
    w,
    d,
    legStyle: cfg.legStyle ?? LegStyle.PLINTH,
    legHeightIn: legH,
    legMat: mats.woodMat,
    hardwareMat: mats.hardwareMat,
  });

  const bodyH = Math.max(3, h - legH - topThick);
  addBox(
    group,
    Math.max(2, w - 0.5),
    bodyH,
    Math.max(2, d - 0.5),
    0,
    legH + bodyH * 0.5,
    0,
    mats.primaryMat
  );
  addBox(group, w + 0.5, topThick, d + 0.5, 0, h - topThick * 0.5, 0, mats.primaryMat);

  const isPlainChest =
    item.type === FurnitureType.TOY_CHEST &&
    (cfg.drawerRows ?? 1) <= 1 &&
    (cfg.doorCount ?? 0) === 0;
  if (isPlainChest) {
    addBox(
      group,
      Math.max(3, w * 0.32),
      0.9,
      0.7,
      0,
      h - topThick - 0.7,
      d * 0.5 + 0.1,
      mats.hardwareMat
    );
    return group;
  }

  const usableW = Math.max(3, w - 2.2);
  const bottomY = legH + 0.9;
  let upperY = legH + bodyH - 0.7;
  const openCubbies = cfg.openShelfCount ?? 0;

  if (openCubbies > 0 && upperY - bottomY > 7) {
    const cubbyH = Math.min(7.5, (upperY - bottomY) * 0.36);
    addCasegoodsOpenCubbies(group, usableW, cubbyH, upperY - cubbyH * 0.5, d, openCubbies, mats);
    upperY -= cubbyH + 0.6;
  }

  populateCasegoodsLowerFront(group, { usableW, bottomY, upperY, d, cfg, mats });
  return group;
}

// ============================================================================
// 2. SEATING (Sofa, L-Shaped Sectional, Armchair, Beanbag)
// ============================================================================

/**
 * Adds track or rolled sofa arms on the outer left/right ends of a seating bar.
 * @param {THREE.Group} group
 * @param {{
 *   w: number,
 *   armStyle: import('../domain/enums.js').ArmStyleValue,
 *   armW: number,
 *   armH: number,
 *   legH: number,
 *   leftDepth: number,
 *   leftCenterZ: number,
 *   rightDepth: number,
 *   rightCenterZ: number,
 *   primaryMat: THREE.Material,
 * }} opts
 */
function addSeatingArms(group, opts) {
  if (opts.armStyle === ArmStyle.ARMLESS || opts.armW <= 0.5) {
    return;
  }
  const sides = [
    { x: -opts.w * 0.5 + opts.armW * 0.5, depth: opts.leftDepth, cz: opts.leftCenterZ },
    { x: opts.w * 0.5 - opts.armW * 0.5, depth: opts.rightDepth, cz: opts.rightCenterZ },
  ];
  for (const side of sides) {
    addBox(
      group,
      opts.armW,
      opts.armH,
      side.depth,
      side.x,
      opts.legH + opts.armH * 0.5,
      side.cz,
      opts.primaryMat
    );
    if (opts.armStyle === ArmStyle.ROLLED) {
      const rollMesh = addCyl(
        group,
        'cylinder',
        opts.armW * 1.28,
        side.depth,
        opts.armW * 1.15,
        side.x,
        opts.legH + opts.armH,
        side.cz,
        opts.primaryMat
      );
      rollMesh.rotation.x = Math.PI * 0.5;
    }
  }
}

/**
 * Computes local bar & chaise wing layout matching `getCompoundObbFootprints` 1:1.
 * @param {import('../domain/furnitureCatalog.js').FurnitureItem} item
 * @param {import('../domain/parametricFurniture.js').ParametricConfig} cfg
 */
function computeSeatingLayout(item, cfg) {
  const { w, d } = item;
  const isSectional = item.type === FurnitureType.L_SECTIONAL && cfg.chaiseSide !== ChaiseSide.NONE;
  const chaiseSide = cfg.chaiseSide === ChaiseSide.LEFT ? ChaiseSide.LEFT : ChaiseSide.RIGHT;
  const totalDepthIn = isSectional ? Math.max(d, cfg.chaiseDepthIn ?? d) : d;
  const bodyDepthIn = isSectional ? Math.min(d, 38) : d;
  const projDepth = isSectional ? Math.max(0, totalDepthIn - bodyDepthIn) : 0;
  const chaiseWidthIn = isSectional
    ? clamp(cfg.chaiseWidthIn ?? 34, 24, Math.max(24, w * 0.55))
    : 0;
  const halfTotalD = totalDepthIn * 0.5;
  const barLocalZ = isSectional ? -halfTotalD + bodyDepthIn * 0.5 : 0;
  const wingLocalZ = -halfTotalD + bodyDepthIn + projDepth * 0.5;
  const wingLocalX =
    chaiseSide === ChaiseSide.LEFT ? -w * 0.5 + chaiseWidthIn * 0.5 : w * 0.5 - chaiseWidthIn * 0.5;

  return {
    isSectional,
    chaiseSide,
    totalDepthIn,
    bodyDepthIn,
    projDepth,
    chaiseWidthIn,
    halfTotalD,
    barLocalZ,
    wingLocalX,
    wingLocalZ,
  };
}

/**
 * Resolves the X/Z/W/D geometry of a single seat cushion (extending across the chaise wing when applicable).
 * @param {number} index
 * @param {number} seatCount
 * @param {number} w
 * @param {number} armW
 * @param {number} cushionW
 * @param {number} backThick
 * @param {ReturnType<typeof computeSeatingLayout>} layout
 */
function computeSingleSeatCushionBox(index, seatCount, w, armW, cushionW, backThick, layout) {
  const innerW = Math.max(8, w - armW * 2);
  const cx = -innerW * 0.5 + cushionW * (index + 0.5);
  const isLeftChaise = layout.chaiseSide === ChaiseSide.LEFT && index === 0;
  const isRightChaise = layout.chaiseSide === ChaiseSide.RIGHT && index === seatCount - 1;
  const onChaise = layout.isSectional && layout.projDepth > 1 && (isLeftChaise || isRightChaise);

  if (!onChaise) {
    return {
      cx,
      seatX: cx,
      seatW: cushionW - 0.5,
      seatDepth: Math.max(10, layout.bodyDepthIn - backThick - 0.6),
      seatZ: layout.barLocalZ + backThick * 0.5 - 0.2,
    };
  }
  const seatDepth = layout.totalDepthIn - backThick - 0.5;
  const seatW = Math.max(cushionW - 0.5, layout.chaiseWidthIn - armW - 0.6);
  const seatX = isLeftChaise ? -w * 0.5 + armW + seatW * 0.5 : w * 0.5 - armW - seatW * 0.5;
  return {
    cx,
    seatX,
    seatW,
    seatDepth,
    seatZ: -layout.halfTotalD + backThick + seatDepth * 0.5,
  };
}

/**
 * Renders seat cushions, back cushions, and optional tufted back buttons.
 * @param {THREE.Group} group
 * @param {number} w
 * @param {number} h
 * @param {number} legH
 * @param {number} deckH
 * @param {number} backH
 * @param {number} backThick
 * @param {number} armW
 * @param {ReturnType<typeof computeSeatingLayout>} layout
 * @param {import('../domain/parametricFurniture.js').ParametricConfig} cfg
 * @param {ItemMaterialSet} mats
 */
function addSeatingCushions(group, w, h, legH, deckH, backH, backThick, armW, layout, cfg, mats) {
  const seatCount = clamp(cfg.seatCount ?? 3, 1, 6);
  const innerW = Math.max(8, w - armW * 2);
  const cushionW = innerW / seatCount;
  const seatH = Math.max(3.5, (h - legH) * 0.18);
  const seatY = legH + deckH + seatH * 0.5 - 0.2;
  const backCushH = Math.max(6, backH - deckH - seatH * 0.6);
  const backCushY = seatY + seatH * 0.5 + backCushH * 0.48;
  const backCushZ = layout.barLocalZ - layout.bodyDepthIn * 0.5 + backThick + 2.1;

  for (let i = 0; i < seatCount; i += 1) {
    const cBox = computeSingleSeatCushionBox(i, seatCount, w, armW, cushionW, backThick, layout);
    addBox(group, cBox.seatW, seatH, cBox.seatDepth, cBox.seatX, seatY, cBox.seatZ, mats.accentMat);
    addBox(group, cushionW - 0.6, backCushH, 4.2, cBox.cx, backCushY, backCushZ, mats.accentMat);

    if (cfg.tuftedBack) {
      for (const tx of [-0.22, 0.22]) {
        addSphere(
          group,
          0.95,
          0.95,
          0.95,
          cBox.cx + cushionW * tx,
          backCushY,
          backCushZ + 2.15,
          mats.hardwareMat
        );
      }
    }
  }
}

/**
 * Builds parametric `SEATING` meshes, aligning `L_SECTIONAL` main bar and chaise wing
 * 1:1 with `getCompoundObbFootprints(item)` in local X/Z space.
 * @param {import('../domain/furnitureCatalog.js').FurnitureItem} item
 * @param {import('../domain/parametricFurniture.js').ParametricConfig} cfg
 * @param {ItemMaterialSet} mats
 * @returns {THREE.Group}
 */
function buildSeatingMesh(item, cfg, mats) {
  const group = new THREE.Group();
  const { w, d, h } = item;

  if (item.type === FurnitureType.BEANBAG) {
    const rad = Math.min(w, d);
    addSphere(group, w, h * 0.84, d, 0, h * 0.42, 0, mats.primaryMat, true);
    addSphere(
      group,
      rad * 0.62,
      h * 0.55,
      rad * 0.58,
      0,
      h * 0.66,
      -d * 0.14,
      mats.accentMat,
      true
    );
    return group;
  }

  const layout = computeSeatingLayout(item, cfg);
  const legStyle = cfg.legStyle ?? LegStyle.TAPERED;
  const legH = clamp(cfg.legHeightIn ?? 4, 0, Math.min(10, h * 0.25));
  addParametricLegs(group, {
    w,
    d: layout.bodyDepthIn,
    cx: 0,
    cz: layout.barLocalZ,
    legStyle,
    legHeightIn: legH,
    legMat: mats.woodMat,
    hardwareMat: mats.hardwareMat,
  });

  const deckH = Math.max(4, (h - legH) * 0.25);
  const backThick = Math.min(7, layout.bodyDepthIn * 0.22);
  const backH = Math.max(10, h - legH);
  const armStyle = cfg.armStyle ?? ArmStyle.TRACK;
  const armW = armStyle === ArmStyle.ARMLESS ? 0 : Math.min(5.5, w * 0.12);
  const armH = Math.max(deckH + 5, (h - legH) * 0.62);

  addBox(
    group,
    w,
    deckH,
    layout.bodyDepthIn,
    0,
    legH + deckH * 0.5,
    layout.barLocalZ,
    mats.primaryMat
  );
  addBox(
    group,
    w,
    backH,
    backThick,
    0,
    legH + backH * 0.5,
    layout.barLocalZ - layout.bodyDepthIn * 0.5 + backThick * 0.5,
    mats.primaryMat
  );

  if (layout.isSectional && layout.projDepth > 1) {
    const chaiseWingGroup = new THREE.Group();
    chaiseWingGroup.name = 'sectional-chaise-wing';
    chaiseWingGroup.userData.localCenter = {
      x: layout.wingLocalX,
      z: layout.wingLocalZ,
      w: layout.chaiseWidthIn,
      d: layout.projDepth,
    };
    addParametricLegs(chaiseWingGroup, {
      w: layout.chaiseWidthIn,
      d: layout.projDepth,
      cx: layout.wingLocalX,
      cz: layout.wingLocalZ,
      legStyle,
      legHeightIn: legH,
      legMat: mats.woodMat,
      hardwareMat: mats.hardwareMat,
    });
    addBox(
      chaiseWingGroup,
      layout.chaiseWidthIn,
      deckH,
      layout.projDepth,
      layout.wingLocalX,
      legH + deckH * 0.5,
      layout.wingLocalZ,
      mats.primaryMat
    );
    group.add(chaiseWingGroup);
  }

  addSeatingArms(group, {
    w,
    armStyle,
    armW,
    armH,
    legH,
    leftDepth: layout.bodyDepthIn,
    leftCenterZ: layout.barLocalZ,
    rightDepth: layout.bodyDepthIn,
    rightCenterZ: layout.barLocalZ,
    primaryMat: mats.primaryMat,
  });
  addSeatingCushions(group, w, h, legH, deckH, backH, backThick, armW, layout, cfg, mats);
  return group;
}

// ============================================================================
// 3. BEDS (Pink House Bed, Twin, Full, Queen, King, Bunk Bed)
// ============================================================================

/**
 * Adds width-scaled pillows near the headboard of a mattress at `mattressTopY`.
 * @param {THREE.Group} group
 * @param {number} w
 * @param {number} d
 * @param {number} mattressTopY
 * @param {THREE.Material} pillowMat
 */
function addBedPillows(group, w, d, mattressTopY, pillowMat) {
  const count = w >= 68 ? 3 : w >= 46 ? 2 : 1;
  const usableW = Math.max(14, w - 8);
  const slotW = usableW / count;
  const pillowW = Math.min(22, slotW - 2);
  for (let i = 0; i < count; i += 1) {
    const px = -usableW * 0.5 + slotW * (i + 0.5);
    addBox(group, pillowW, 3.8, 13, px, mattressTopY + 1.9, -d * 0.5 + 11.5, pillowMat);
  }
}

/**
 * Adds optional underbed pull-out storage drawers along both long sides of a bed frame.
 * @param {THREE.Group} group
 * @param {number} w
 * @param {number} d
 * @param {number} frameBottomY
 * @param {number} frameH
 * @param {ItemMaterialSet} mats
 */
function addUnderbedDrawers(group, w, d, frameBottomY, frameH, mats) {
  const drawerH = Math.max(3, frameH - 1.4);
  const drawerD = Math.max(10, (d - 14) * 0.45);
  const cy = frameBottomY + frameH * 0.5;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cz = sz * (drawerD * 0.5 + 1.2);
      addBox(group, 0.7, drawerH, drawerD, sx * (w * 0.5 + 0.25), cy, cz, mats.accentMat);
      addBox(group, 0.65, 0.65, 4.2, sx * (w * 0.5 + 0.65), cy, cz, mats.hardwareMat);
    }
  }
}

/**
 * Builds the pitched-roof house-frame bed mesh (`HeadboardStyle.HOUSE_FRAME`).
 * @param {import('../domain/furnitureCatalog.js').FurnitureItem} item
 * @param {import('../domain/parametricFurniture.js').ParametricConfig} cfg
 * @param {ItemMaterialSet} mats
 * @returns {THREE.Group}
 */
function buildHouseFrameBed(item, cfg, mats) {
  const group = new THREE.Group();
  const { w, d, h } = item;
  const post = 2.4;
  const eaveY = h * 0.72;

  addBox(group, w, 24, 1.8, 0, 14, -d * 0.5 + 1, mats.primaryMat);
  if (cfg.hasFootboard !== false) {
    addBox(group, w, 12, 1.8, 0, 8, d * 0.5 - 1, mats.primaryMat);
  }
  for (const rx of [-w * 0.5 + 1, w * 0.5 - 1]) {
    addBox(group, 1.6, 5, d - 2, rx, 8, 0, mats.primaryMat);
  }
  if (cfg.underbedStorage) {
    addUnderbedDrawers(group, w - 1, d, 1.5, 6.5, mats);
  }

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addBox(
        group,
        post,
        eaveY,
        post,
        sx * (w * 0.5 - post * 0.5),
        eaveY * 0.5,
        sz * (d * 0.5 - post * 0.5),
        mats.primaryMat
      );
    }
    addBox(group, post, post, d, sx * (w * 0.5 - post * 0.5), eaveY, 0, mats.primaryMat);
  }

  const rise = Math.max(4, h - eaveY);
  const rafterLen = Math.hypot(w * 0.5, rise);
  const rafterAng = Math.atan2(rise, w * 0.5);
  addBox(group, post, post, d, 0, h, 0, mats.primaryMat);

  for (const rz of [-d * 0.5 + post * 0.5, d * 0.5 - post * 0.5]) {
    for (const sx of [-1, 1]) {
      const rf = addBox(
        group,
        rafterLen,
        post * 0.9,
        post * 0.9,
        (sx * w) / 4,
        eaveY + rise * 0.5,
        rz,
        mats.primaryMat
      );
      rf.rotation.z = -sx * rafterAng;
    }
  }

  const mattressMat = new THREE.MeshStandardMaterial({ color: 0xfde2e4, roughness: 0.9 });
  addBox(group, w - 4, 8, d - 4, 0, 12, 0, mattressMat);
  addBedPillows(group, w, d, 16, mats.linenMat);
  const heartMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.9 });
  const heart = addBox(group, 11, 9, 3.8, -w * 0.22, 20.5, -d * 0.5 + 7, heartMat);
  heart.rotation.z = 0.2;
  return group;
}

/**
 * Builds a twin-over-twin (or full) bunk bed with upper guardrails and front ladder.
 * @param {import('../domain/furnitureCatalog.js').FurnitureItem} item
 * @param {import('../domain/parametricFurniture.js').ParametricConfig} cfg
 * @param {ItemMaterialSet} mats
 * @returns {THREE.Group}
 */
function buildBunkBedMesh(item, cfg, mats) {
  const group = new THREE.Group();
  const { w, d, h } = item;
  const post = 2.6;

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addBox(
        group,
        post,
        h,
        post,
        sx * (w * 0.5 - post * 0.5),
        h * 0.5,
        sz * (d * 0.5 - post * 0.5),
        mats.woodMat
      );
    }
  }

  const lowerY = 10;
  const upperY = Math.max(36, h - 18);
  for (const deckY of [lowerY, upperY]) {
    addBox(group, w - 1, 3.5, d - 1, 0, deckY, 0, mats.woodMat);
    addBox(group, w - 3, 6, d - 4, 0, deckY + 4.8, 0, mats.primaryMat);
    addBedPillows(group, w, d, deckY + 7.8, mats.linenMat);
    addBox(group, w - post * 2, 11, 1.4, 0, deckY + 7, -d * 0.5 + 1, mats.woodMat);
  }

  // Upper bunk safety guardrails + front-right access ladder
  const railY = upperY + 11;
  addBox(group, 1.3, 2.2, d - post * 2, -w * 0.5 + 1, railY, 0, mats.woodMat);
  addBox(group, 1.3, 2.2, (d - post * 2) * 0.68, w * 0.5 - 1, railY, -d * 0.14, mats.woodMat);

  const ladderZStart = d * 0.24;
  const ladderH = upperY + 8;
  for (const lz of [ladderZStart, ladderZStart + 12]) {
    addBox(
      group,
      1.4,
      ladderH,
      1.8,
      w * 0.5 + 0.6,
      ladderH * 0.5,
      Math.min(d * 0.46, lz),
      mats.woodMat
    );
  }
  for (let ry = 10; ry < ladderH - 4; ry += 10) {
    addBox(
      group,
      1.2,
      1.3,
      11,
      w * 0.5 + 0.8,
      ry,
      Math.min(d * 0.36, ladderZStart + 6),
      mats.woodMat
    );
  }

  if (cfg.underbedStorage) {
    addUnderbedDrawers(group, w - 1, d, 1.2, lowerY - 3, mats);
  }
  return group;
}

/**
 * Adds a parametric headboard (`PANEL`, `SLAT`, `TUFTED`) at `-d/2`.
 * @param {THREE.Group} group
 * @param {number} w
 * @param {number} d
 * @param {number} hbH
 * @param {import('../domain/enums.js').HeadboardStyleValue} style
 * @param {ItemMaterialSet} mats
 */
function addParametricHeadboard(group, w, d, hbH, style, mats) {
  const zPos = -d * 0.5 + 1.5;
  if (style === HeadboardStyle.SLAT) {
    addBox(group, w, 2.6, 2.4, 0, hbH - 1.3, zPos, mats.woodMat);
    addBox(group, w, 2.6, 2.4, 0, 10, zPos, mats.woodMat);
    for (const sx of [-1, 1]) {
      addBox(group, 2.6, hbH, 2.6, sx * (w * 0.5 - 1.3), hbH * 0.5, zPos, mats.woodMat);
    }
    const slatCount = Math.max(4, Math.floor((w - 8) / 5.5));
    const span = w - 6;
    const slatH = Math.max(8, hbH - 12);
    for (let i = 0; i < slatCount; i += 1) {
      const sx = -span * 0.5 + (span / slatCount) * (i + 0.5);
      addBox(group, 1.6, slatH, 1.0, sx, 10 + slatH * 0.5, zPos, mats.woodMat);
    }
    return;
  }
  if (style === HeadboardStyle.TUFTED) {
    addBox(group, w, hbH, 3.4, 0, hbH * 0.5, zPos, mats.primaryMat);
    const cols = Math.max(3, Math.floor(w / 14));
    for (let r = 0; r < 2; r += 1) {
      const ty = hbH - 8 - r * 8;
      for (let c = 0; c < cols; c += 1) {
        const tx = -(w * 0.36) + ((w * 0.72) / Math.max(1, cols - 1)) * c;
        addSphere(group, 1.1, 1.1, 1.1, tx, ty, zPos + 1.8, mats.hardwareMat);
      }
    }
    return;
  }
  addBox(group, w, hbH, 2.8, 0, hbH * 0.5, zPos, mats.woodMat);
  addBox(
    group,
    Math.max(8, w - 5),
    Math.max(8, hbH - 14),
    0.7,
    0,
    hbH * 0.5 + 3,
    zPos + 1.4,
    mats.accentMat
  );
}

/**
 * Builds parametric `BED` meshes.
 * @param {import('../domain/furnitureCatalog.js').FurnitureItem} item
 * @param {import('../domain/parametricFurniture.js').ParametricConfig} cfg
 * @param {ItemMaterialSet} mats
 * @returns {THREE.Group}
 */
function buildBedMesh(item, cfg, mats) {
  if (cfg.headboardStyle === HeadboardStyle.HOUSE_FRAME) {
    return buildHouseFrameBed(item, cfg, mats);
  }
  if (cfg.isBunk) {
    return buildBunkBedMesh(item, cfg, mats);
  }

  const group = new THREE.Group();
  const { w, d, h } = item;
  const legH = cfg.underbedStorage ? 1.5 : 4;
  addParametricLegs(group, {
    w,
    d,
    legStyle: cfg.legStyle ?? LegStyle.BLOCK,
    legHeightIn: legH,
    legMat: mats.woodMat,
    hardwareMat: mats.hardwareMat,
  });

  const frameH = 8.5;
  addBox(group, w, frameH, d, 0, legH + frameH * 0.5, 0, mats.linenMat);
  if (cfg.underbedStorage) {
    addUnderbedDrawers(group, w, d, legH, frameH, mats);
  }

  const mattressH = 7.5;
  const mattressTopY = legH + frameH + mattressH;
  addBox(
    group,
    w - 1.2,
    mattressH,
    d - 2.4,
    0,
    legH + frameH + mattressH * 0.5,
    0.5,
    mats.primaryMat
  );
  addBedPillows(group, w, d, mattressTopY, mats.linenMat);

  const hbH = clamp(cfg.headboardHeightIn ?? h, 28, 84);
  addParametricHeadboard(group, w, d, hbH, cfg.headboardStyle ?? HeadboardStyle.PANEL, mats);

  if (cfg.hasFootboard) {
    const fbH = Math.min(24, mattressTopY + 5);
    addBox(group, w, fbH, 2.2, 0, fbH * 0.5, d * 0.5 - 1.1, mats.woodMat);
  }
  return group;
}

// ============================================================================
// 4. TABLES & DESKS (Dining, Coffee, Kitchen Island, Desk, L-Desk, Activity)
// ============================================================================

/**
 * Adds tucked counter stools or desk chair along the front edge of a table/island/desk.
 * @param {THREE.Group} group
 * @param {import('../domain/furnitureCatalog.js').FurnitureItem} item
 * @param {import('../domain/parametricFurniture.js').ParametricConfig} cfg
 * @param {ItemMaterialSet} mats
 */
function addTableSeating(group, item, cfg, mats) {
  const { w, d, h } = item;
  if (cfg.hasStoolOverhang) {
    const stoolCount = Math.max(1, Math.min(4, Math.floor(w / 22)));
    const stoolH = Math.max(12, h - 11);
    const span = w * 0.72;
    for (let i = 0; i < stoolCount; i += 1) {
      const sx = stoolCount === 1 ? 0 : -span * 0.5 + (span / (stoolCount - 1)) * i;
      const sz = d * 0.5 - 2.5;
      addCyl(group, 'cylinder', 12, 1.8, 12, sx, stoolH, sz, mats.accentMat);
      addCyl(group, 'taperedLeg', 4.2, stoolH - 1, 4.2, sx, (stoolH - 1) * 0.5, sz, mats.woodMat);
    }
    return;
  }
  if (item.type === FurnitureType.ACTIVITY_TABLE) {
    addCyl(group, 'cylinder', 9, 1.6, 9, 0, 9.5, d * 0.5 + 5, mats.accentMat);
    addCyl(group, 'taperedLeg', 3.4, 9.2, 3.4, 0, 4.6, d * 0.5 + 5, mats.primaryMat);
  } else if (item.type === FurnitureType.DESK) {
    const chairMat = new THREE.MeshStandardMaterial({ color: 0xf472b6, roughness: 0.7 });
    addBox(group, 13, 14, 13, 0, 7, d * 0.5 + 8, chairMat);
  }
}

/**
 * Builds an L-shaped return desk matching `getCompoundObbFootprints` 1:1.
 * @param {THREE.Group} group
 * @param {import('../domain/furnitureCatalog.js').FurnitureItem} item
 * @param {import('../domain/parametricFurniture.js').ParametricConfig} cfg
 * @param {ItemMaterialSet} mats
 * @param {number} topThick
 * @param {number} topY
 * @param {number} underH
 * @returns {THREE.Group}
 */
function populateLShapeDeskMesh(group, item, cfg, mats, topThick, topY, underH) {
  const { w, d } = item;
  const returnSide = cfg.returnSide === ChaiseSide.LEFT ? ChaiseSide.LEFT : ChaiseSide.RIGHT;
  const bodyDepthIn = clamp(cfg.mainDepthIn ?? 24, 16, Math.min(d, 36));
  const wingWidthIn = clamp(cfg.returnWidthIn ?? 24, 16, Math.max(16, w * 0.55));
  const projDepth = Math.max(0, d - bodyDepthIn);
  const barLocalZ = -d * 0.5 + bodyDepthIn * 0.5;
  const wingLocalZ = -d * 0.5 + bodyDepthIn + projDepth * 0.5;
  const wingLocalX =
    returnSide === ChaiseSide.LEFT ? -w * 0.5 + wingWidthIn * 0.5 : w * 0.5 - wingWidthIn * 0.5;
  const legStyle = cfg.legStyle ?? LegStyle.BLOCK;

  addBox(group, w, topThick, bodyDepthIn, 0, topY, barLocalZ, mats.primaryMat);
  addParametricLegs(group, {
    w,
    d: bodyDepthIn,
    cx: 0,
    cz: barLocalZ,
    legStyle,
    legHeightIn: underH,
    legMat: mats.woodMat,
    hardwareMat: mats.hardwareMat,
  });

  if (projDepth > 1) {
    const returnWing = new THREE.Group();
    returnWing.name = 'ldesk-return-wing';
    returnWing.userData.localCenter = {
      x: wingLocalX,
      z: wingLocalZ,
      w: wingWidthIn,
      d: projDepth,
    };
    addBox(
      returnWing,
      wingWidthIn,
      topThick,
      projDepth,
      wingLocalX,
      topY,
      wingLocalZ,
      mats.primaryMat
    );
    addParametricLegs(returnWing, {
      w: wingWidthIn,
      d: projDepth,
      cx: wingLocalX,
      cz: wingLocalZ,
      legStyle,
      legHeightIn: underH,
      legMat: mats.woodMat,
      hardwareMat: mats.hardwareMat,
    });
    group.add(returnWing);
  }
  return group;
}

/**
 * Adds a rectangle, round, or oval tabletop slab.
 * @param {THREE.Group} group
 * @param {import('../domain/furnitureCatalog.js').FurnitureItem} item
 * @param {import('../domain/enums.js').TableTopShapeValue} topShape
 * @param {number} topThick
 * @param {number} topY
 * @param {ItemMaterialSet} mats
 */
function addStandardTableTop(group, item, topShape, topThick, topY, mats) {
  const { w, d } = item;
  if (topShape === TableTopShape.ROUND) {
    const diam = Math.min(w, d);
    addCyl(group, 'cylinder', diam, topThick, diam, 0, topY, 0, mats.primaryMat);
    return;
  }
  if (topShape === TableTopShape.OVAL) {
    addCyl(group, 'cylinder', w, topThick, d, 0, topY, 0, mats.primaryMat);
    return;
  }
  const topMat =
    item.type === FurnitureType.ACTIVITY_TABLE
      ? new THREE.MeshStandardMaterial({ color: 0x7e22ce, roughness: 0.5 })
      : mats.primaryMat;
  addBox(group, w, topThick, d, 0, topY, 0, topMat);
}

/**
 * Adds a lower stretcher shelf underneath a table when `cfg.hasLowerShelf` is enabled.
 * @param {THREE.Group} group
 * @param {number} w
 * @param {number} d
 * @param {number} underH
 * @param {import('../domain/enums.js').TableTopShapeValue} topShape
 * @param {ItemMaterialSet} mats
 */
function addTableLowerShelf(group, w, d, underH, topShape, mats) {
  const shelfY = Math.max(3.5, underH * 0.28);
  const isCurved = topShape === TableTopShape.ROUND || topShape === TableTopShape.OVAL;
  if (isCurved) {
    addCyl(group, 'cylinder', w * 0.78, 1.0, d * 0.78, 0, shelfY, 0, mats.accentMat);
  } else {
    addBox(group, Math.max(4, w - 5), 1.0, Math.max(4, d - 5), 0, shelfY, 0, mats.accentMat);
  }
}

/**
 * Builds parametric `TABLE_DESK` meshes, matching `getCompoundObbFootprints` 1:1 for `L_SHAPE`.
 * @param {import('../domain/furnitureCatalog.js').FurnitureItem} item
 * @param {import('../domain/parametricFurniture.js').ParametricConfig} cfg
 * @param {ItemMaterialSet} mats
 * @returns {THREE.Group}
 */
function buildTableDeskMesh(item, cfg, mats) {
  const group = new THREE.Group();
  const { w, d, h } = item;
  const topThick = clamp(cfg.topThicknessIn ?? 1.5, 0.75, 4);
  const topY = h - topThick * 0.5;
  const underH = Math.max(2, h - topThick);
  const topShape = cfg.topShape ?? TableTopShape.RECTANGLE;

  if (topShape === TableTopShape.L_SHAPE) {
    return populateLShapeDeskMesh(group, item, cfg, mats, topThick, topY, underH);
  }

  addStandardTableTop(group, item, topShape, topThick, topY, mats);

  const legStyle = cfg.legStyle ?? LegStyle.TAPERED;
  const isIslandBase = item.type === FurnitureType.KITCHEN_ISLAND && legStyle === LegStyle.PLINTH;
  if (isIslandBase) {
    const baseDepth = cfg.hasStoolOverhang ? Math.max(14, d - 10) : Math.max(14, d - 2);
    addBox(
      group,
      Math.max(8, w - 2),
      underH,
      baseDepth,
      0,
      underH * 0.5,
      cfg.hasStoolOverhang ? -5 : 0,
      mats.accentMat
    );
  } else {
    const spanScale = topShape === TableTopShape.ROUND ? 0.85 : 1;
    const baseSpan = Math.min(w, d) * spanScale;
    addParametricLegs(group, {
      w: topShape === TableTopShape.ROUND ? baseSpan : w,
      d: topShape === TableTopShape.ROUND ? baseSpan : d,
      legStyle,
      legHeightIn: underH,
      legMat: item.type === FurnitureType.ACTIVITY_TABLE ? mats.primaryMat : mats.woodMat,
      hardwareMat: mats.hardwareMat,
    });
  }

  if (cfg.hasLowerShelf && !isIslandBase) {
    addTableLowerShelf(group, w, d, underH, topShape, mats);
  }

  addTableSeating(group, item, cfg, mats);
  return group;
}

// ============================================================================
// 5. SHELVING (Bookcase Unit, Cube Organizer, Cabinet Hutch)
// ============================================================================

/**
 * Builds parametric `SHELVING` meshes (`shelfCount × bayCols`, `hasBacking`, `lowerDoors`).
 * @param {import('../domain/furnitureCatalog.js').FurnitureItem} item
 * @param {import('../domain/parametricFurniture.js').ParametricConfig} cfg
 * @param {ItemMaterialSet} mats
 * @returns {THREE.Group}
 */
function buildShelvingMesh(item, cfg, mats) {
  const group = new THREE.Group();
  const { w, d, h } = item;
  const legStyle = cfg.legStyle ?? LegStyle.PLINTH;
  const legH = legStyle === LegStyle.PLINTH ? 2.2 : 4.2;

  addParametricLegs(group, {
    w,
    d,
    legStyle,
    legHeightIn: legH,
    legMat: mats.woodMat,
    hardwareMat: mats.hardwareMat,
  });

  const bodyH = Math.max(8, h - legH);
  const sideT = 1.1;
  const innerW = Math.max(4, w - sideT * 2);

  for (const sx of [-1, 1]) {
    addBox(
      group,
      sideT,
      bodyH,
      d,
      sx * (w * 0.5 - sideT * 0.5),
      legH + bodyH * 0.5,
      0,
      mats.primaryMat
    );
  }
  addBox(group, w, sideT, d, 0, h - sideT * 0.5, 0, mats.primaryMat);
  addBox(group, w, sideT, d, 0, legH + sideT * 0.5, 0, mats.primaryMat);

  if (cfg.hasBacking) {
    addBox(group, w - 0.6, bodyH - 0.6, 0.5, 0, legH + bodyH * 0.5, -d * 0.5 + 0.3, mats.accentMat);
  }

  const shelfCount = clamp(cfg.shelfCount ?? 4, 1, 8);
  const bayCols = clamp(cfg.bayCols ?? 1, 1, 5);
  const spanH = bodyH - sideT * 2;
  const tierH = spanH / shelfCount;

  for (let s = 1; s < shelfCount; s += 1) {
    const sy = legH + sideT + tierH * s;
    addBox(group, innerW, 0.9, d - 0.6, 0, sy, 0.1, mats.primaryMat);
  }

  for (let b = 1; b < bayCols; b += 1) {
    const bx = -innerW * 0.5 + (innerW / bayCols) * b;
    addBox(group, 0.9, spanH, d - 0.8, bx, legH + sideT + spanH * 0.5, 0, mats.primaryMat);
  }

  if (cfg.lowerDoors) {
    const doorTierH = Math.max(
      8,
      Math.min(bodyH * 0.38, tierH * Math.max(1, Math.floor(shelfCount * 0.4)))
    );
    const doorCount = Math.max(2, bayCols);
    addCasegoodsDoors(group, {
      xStart: -innerW * 0.5,
      spanW: innerW,
      bottomY: legH + sideT,
      topY: legH + sideT + doorTierH,
      d,
      doorCount,
      handleStyle: HandleStyle.KNOB,
      mats,
    });
  }

  return group;
}

// ============================================================================
// 6. AREA RUG, 7. LIGHTING & 8. SCANNED FURNITURE BOX
// ============================================================================

/**
 * Builds parametric `AREA_RUG` meshes (`RECTANGLE`, `ROUND`, `OVAL`, `RUNNER` + procedural/swatch pattern).
 * @param {import('../domain/furnitureCatalog.js').FurnitureItem} item
 * @param {import('../domain/parametricFurniture.js').ParametricConfig} cfg
 * @param {import('./materialProvider.js').MaterialProvider | null} materialProvider
 * @returns {THREE.Group}
 */
function buildAreaRugMesh(item, cfg, materialProvider) {
  const group = new THREE.Group();
  const { w, d } = item;
  const pileH = clamp(cfg.pileHeightIn ?? item.h ?? 0.6, 0.4, 2.5);
  const pattern = cfg.pattern ?? RugPattern.BORDERED;
  const shape = cfg.shape ?? RugShape.RECTANGLE;

  const rugMat = materialProvider
    ? materialProvider.createRugPatternMaterial({
        baseColorHex: item.color,
        secondaryColorHex: cfg.secondaryColor ?? '#ffffff',
        pattern,
        borderWidthIn: cfg.borderWidthIn ?? 4,
        spanUIn: w,
        spanVIn: d,
        primaryMaterialId: item.materialSlots?.primaryMaterialId ?? null,
      })
    : new THREE.MeshStandardMaterial({ color: new THREE.Color(item.color), roughness: 0.96 });

  if (shape === RugShape.ROUND) {
    const diam = Math.min(w, d);
    addCyl(group, 'cylinder', diam, pileH, diam, 0, pileH * 0.5, 0, rugMat, false);
  } else if (shape === RugShape.OVAL) {
    addCyl(group, 'cylinder', w, pileH, d, 0, pileH * 0.5, 0, rugMat, false);
  } else {
    addBox(group, w, pileH, d, 0, pileH * 0.5, 0, rugMat, false);
  }
  return group;
}

/**
 * Builds parametric `LIGHTING` (floor lamp) meshes.
 * @param {import('../domain/furnitureCatalog.js').FurnitureItem} item
 * @param {import('../domain/parametricFurniture.js').ParametricConfig} cfg
 * @param {ItemMaterialSet} mats
 * @returns {THREE.Group}
 */
function buildLightingMesh(item, cfg, mats) {
  const group = new THREE.Group();
  const { w, d, h, color } = item;
  const baseDiam = Math.max(8, Math.min(w, d));
  const shadeH = Math.min(13, Math.max(8, h * 0.2));
  const poleH = Math.max(10, h - shadeH * 0.7);

  if (cfg.legStyle === LegStyle.HAIRPIN || cfg.legStyle === LegStyle.TAPERED) {
    for (let i = 0; i < 3; i += 1) {
      const ang = (i * Math.PI * 2) / 3;
      const leg = addCyl(
        group,
        'taperedLeg',
        1.3,
        poleH,
        1.3,
        Math.cos(ang) * baseDiam * 0.22,
        poleH * 0.5,
        Math.sin(ang) * baseDiam * 0.22,
        mats.woodMat
      );
      leg.rotation.z = -Math.cos(ang) * 0.12;
      leg.rotation.x = Math.sin(ang) * 0.12;
    }
  } else {
    addCyl(group, 'cylinder', baseDiam, 1.8, baseDiam, 0, 0.9, 0, mats.woodMat);
    addCyl(group, 'taperedLeg', 2.2, poleH, 2.2, 0, poleH * 0.5, 0, mats.woodMat);
  }

  const shadeMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    emissive: 0xffe4b5,
    emissiveIntensity: 0.45,
    roughness: 0.8,
  });
  addCyl(
    group,
    'flaredShade',
    baseDiam * 1.05,
    shadeH,
    baseDiam * 1.05,
    0,
    h - shadeH * 0.5,
    0,
    shadeMat
  );
  return group;
}

/**
 * Builds a translucent tinted volume + measured edge wireframe for `SCANNED_FURNITURE_BOX`.
 * @param {import('../domain/furnitureCatalog.js').FurnitureItem} item
 * @param {import('./materialProvider.js').MaterialProvider | null} materialProvider
 * @returns {THREE.Group}
 */
function buildScannedFurnitureBoxMesh(item, materialProvider) {
  const group = new THREE.Group();
  const { w, d, h, color } = item;
  const pool = getSharedGeometryPool();
  const slots = sanitizeMaterialSlots(item.materialSlots);

  const fillMat = materialProvider
    ? materialProvider.resolveFurnitureMaterial({
        primaryMaterialId: slots.primaryMaterialId,
        fallbackColorHex: color,
        spanUIn: w,
        spanVIn: d,
        roughness: 0.72,
        transparent: true,
        opacity: 0.48,
      })
    : new THREE.MeshStandardMaterial({
        color: new THREE.Color(color || '#cbd5e1'),
        roughness: 0.72,
        transparent: true,
        opacity: 0.44,
      });

  addBox(group, w, h, d, 0, h * 0.5, 0, fillMat, false);

  const wire = new THREE.LineSegments(
    pool.edgesBox,
    new THREE.LineBasicMaterial({ color: 0x38bdf8 })
  );
  wire.name = 'scanned-box-wireframe';
  wire.scale.set(Math.max(0.1, w), Math.max(0.1, h), Math.max(0.1, d));
  wire.position.set(0, h * 0.5, 0);
  group.add(wire);
  return group;
}

/**
 * Dispatches any `FurnitureItem` to its parametric 3D archetype builder using pooled unit geometries.
 * @param {import('../domain/furnitureCatalog.js').FurnitureItem} item
 * @param {import('./materialProvider.js').MaterialProvider | null} [materialProvider=null]
 * @returns {THREE.Group}
 */
export function buildParametricFurnitureMesh(item, materialProvider = null) {
  const archetype = getArchetypeForFurnitureType(item.type);
  const cfg = sanitizeParametricConfig(item.parametricConfig, item.type, item.drawerConfig);

  if (archetype === FurnitureArchetype.SCANNED_BOX) {
    return buildScannedFurnitureBoxMesh(item, materialProvider);
  }
  if (archetype === FurnitureArchetype.AREA_RUG) {
    return buildAreaRugMesh(item, cfg, materialProvider);
  }

  const mats = createItemMaterialSet(item, materialProvider);
  switch (archetype) {
    case FurnitureArchetype.CASEGOODS:
      return buildCasegoodsMesh(item, cfg, mats);
    case FurnitureArchetype.SEATING:
      return buildSeatingMesh(item, cfg, mats);
    case FurnitureArchetype.BED:
      return buildBedMesh(item, cfg, mats);
    case FurnitureArchetype.TABLE_DESK:
      return buildTableDeskMesh(item, cfg, mats);
    case FurnitureArchetype.SHELVING:
      return buildShelvingMesh(item, cfg, mats);
    case FurnitureArchetype.LIGHTING:
    default:
      return buildLightingMesh(item, cfg, mats);
  }
}
