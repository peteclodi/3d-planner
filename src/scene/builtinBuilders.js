import * as THREE from 'three';
import { DEFAULT_ROOM_ARCHITECTURAL_CONFIG } from '../domain/architecturalCatalog.js';
import {
  ContextTargetKind,
  FeatureId,
  ScanFeatureKind,
  ValanceStyle,
  WindowTreatment,
} from '../domain/enums.js';
import { clamp } from '../domain/geometryMath.js';
import { getSharedGeometryPool } from './parametricFurnitureBuilders.js';
import { addScallopedTrim, tagFeatureTarget } from './roomHelpersBuilder.js';

const BOOK_COLORS = Object.freeze([
  0xef4444, 0x3b82f6, 0x10b981, 0xf59e0b, 0xec4899, 0x8b5cf6, 0xf97316, 0xe5e7eb,
]);

/**
 * Adds a pooled unit-box mesh scaled to `(sx, sy, sz)` at `(x, y, z)`.
 * @param {THREE.Object3D} parent
 * @param {number} sx
 * @param {number} sy
 * @param {number} sz
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {THREE.Material} mat
 * @returns {THREE.Mesh}
 */
function addPooledBox(parent, sx, sy, sz, x, y, z, mat) {
  const mesh = new THREE.Mesh(getSharedGeometryPool().box, mat);
  mesh.scale.set(Math.max(0.08, sx), Math.max(0.08, sy), Math.max(0.08, sz));
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

/**
 * Adds the north-wall baseboard radiator and top louver bar.
 * @param {THREE.Object3D} wall
 * @param {import('../domain/roomConfig.js').RoomConfig} cfg
 * @param {number} width
 * @returns {THREE.Group}
 */
export function addRadiator(wall, cfg, width) {
  const group = new THREE.Group();
  const radW = width - 2;
  const rad = new THREE.Mesh(
    new THREE.BoxGeometry(radW, cfg.radHeight, cfg.radDepth),
    new THREE.MeshStandardMaterial({ color: 0xefefef, roughness: 0.4, metalness: 0.25 })
  );
  rad.position.set(width / 2, cfg.radHeight / 2, cfg.radDepth / 2);
  rad.castShadow = true;
  rad.receiveShadow = true;
  group.add(rad);

  const louver = new THREE.Mesh(
    new THREE.BoxGeometry(radW - 4, 2, 0.4),
    new THREE.MeshStandardMaterial({ color: 0x2a2d34, roughness: 0.8 })
  );
  louver.position.set(width / 2, cfg.radHeight - 1.5, cfg.radDepth + 0.1);
  group.add(louver);

  tagFeatureTarget(group, {
    kind: ContextTargetKind.FEATURE,
    featureId: FeatureId.RADIATOR,
    label: 'Baseboard Radiator',
  });
  wall.add(group);
  return group;
}

/**
 * Adds interior/exterior muntin grid bars (`muntinCols × muntinRows`) across a window opening.
 * @param {THREE.Group} group
 * @param {{ minX: number, maxX: number, minY: number, maxY: number }} holeBounds
 * @param {number} planeZ
 * @param {number} cols
 * @param {number} rows
 * @param {THREE.Material} trimMat
 */
function addWindowMuntinGrid(group, holeBounds, planeZ, cols, rows, trimMat) {
  const winW = Math.max(1, holeBounds.maxX - holeBounds.minX);
  const winH = Math.max(1, holeBounds.maxY - holeBounds.minY);
  const winX = (holeBounds.minX + holeBounds.maxX) * 0.5;
  const winY = (holeBounds.minY + holeBounds.maxY) * 0.5;

  for (let c = 1; c < cols; c += 1) {
    const mx = holeBounds.minX + (winW / cols) * c;
    addPooledBox(group, 0.7, winH, 0.8, mx, winY, planeZ, trimMat);
  }
  for (let r = 1; r < rows; r += 1) {
    const my = holeBounds.minY + (winH / rows) * r;
    addPooledBox(group, winW, 0.7, 0.8, winX, my, planeZ, trimMat);
  }
}

/**
 * Adds window treatment geometry (`NONE`, `BLINDS`, `ROLLER_SHADE`, `CURTAINS`).
 * @param {THREE.Group} group
 * @param {{ minX: number, maxX: number, minY: number, maxY: number }} holeBounds
 * @param {import('../domain/enums.js').WindowTreatmentValue} treatment
 */
function addWindowTreatmentMesh(group, holeBounds, treatment) {
  if (treatment === WindowTreatment.NONE) {
    return;
  }
  const winW = Math.max(1, holeBounds.maxX - holeBounds.minX);
  const winH = Math.max(1, holeBounds.maxY - holeBounds.minY);
  const winX = (holeBounds.minX + holeBounds.maxX) * 0.5;

  if (treatment === WindowTreatment.BLINDS) {
    const slatCount = Math.floor(winH / 3.2);
    const slatMat = new THREE.MeshStandardMaterial({ color: 0xf5f5f4, roughness: 0.6 });
    for (let s = 0; s < slatCount; s += 1) {
      const slat = addPooledBox(
        group,
        winW - 0.8,
        0.55,
        1.3,
        winX,
        holeBounds.minY + 1.8 + s * 3.1,
        -1.1,
        slatMat
      );
      slat.rotation.x = 0.25;
    }
    return;
  }

  if (treatment === WindowTreatment.ROLLER_SHADE) {
    const shadeMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.85,
      transparent: true,
      opacity: 0.88,
    });
    const rodMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      metalness: 0.5,
      roughness: 0.4,
    });
    const dropH = winH * 0.55;
    addPooledBox(group, winW - 0.6, 1.8, 1.8, winX, holeBounds.maxY - 0.9, -0.8, rodMat);
    addPooledBox(
      group,
      winW - 1.0,
      dropH,
      0.35,
      winX,
      holeBounds.maxY - dropH * 0.5,
      -0.6,
      shadeMat
    );
    addPooledBox(group, winW - 0.8, 0.7, 0.6, winX, holeBounds.maxY - dropH, -0.6, rodMat);
    return;
  }

  if (treatment === WindowTreatment.CURTAINS) {
    const rodMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      metalness: 0.65,
      roughness: 0.35,
    });
    const fabricMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.88 });
    const rodW = winW + 14;
    const panelW = Math.max(5, Math.min(11, winW * 0.26));
    const panelH = winH + 10;
    const panelY = holeBounds.maxY + 3 - panelH * 0.5;
    addPooledBox(group, rodW, 0.9, 0.9, winX, holeBounds.maxY + 4.2, 1.4, rodMat);
    addPooledBox(group, panelW, panelH, 1.6, holeBounds.minX - 1.5, panelY, 1.3, fabricMat);
    addPooledBox(group, panelW, panelH, 1.6, holeBounds.maxX + 1.5, panelY, 1.3, fabricMat);
  }
}

/**
 * Adds a 4-piece hollow window jamb/casing frame, semi-transparent glass pane,
 * parametric muntin grid (`muntinCols × muntinRows`), optional sill apron, and window treatment.
 * @param {THREE.Object3D} wall
 * @param {import('../domain/roomConfig.js').RoomConfig} cfg
 * @param {number} width
 * @param {number} wallT
 * @param {{ minX: number, maxX: number, minY: number, maxY: number }} holeBounds
 * @param {THREE.MeshStandardMaterial} trimMat
 * @param {import('../domain/architecturalCatalog.js').RoomWindowsArchConfig} [windowsArch]
 * @returns {THREE.Group}
 */
export function addNorthWindow(
  wall,
  cfg,
  width,
  wallT,
  holeBounds,
  trimMat,
  windowsArch = DEFAULT_ROOM_ARCHITECTURAL_CONFIG.windows
) {
  const group = new THREE.Group();
  const winW = Math.max(1, holeBounds.maxX - holeBounds.minX);
  const winH = Math.max(1, holeBounds.maxY - holeBounds.minY);
  const winX = (holeBounds.minX + holeBounds.maxX) / 2;
  const winY = (holeBounds.minY + holeBounds.maxY) / 2;
  const frameDepth = wallT + 1.4;
  const frameThick = 2.4;
  const centerZ = -wallT / 2 + 0.2;

  const top = new THREE.Mesh(
    new THREE.BoxGeometry(winW + frameThick * 2, frameThick, frameDepth),
    trimMat
  );
  top.position.set(winX, holeBounds.maxY + frameThick / 2, centerZ);
  group.add(top);

  const bot = new THREE.Mesh(
    new THREE.BoxGeometry(winW + frameThick * 2, frameThick, frameDepth + 1.4),
    trimMat
  );
  bot.position.set(winX, holeBounds.minY - frameThick / 2, centerZ + 0.5);
  group.add(bot);

  if (windowsArch.sillApron !== false) {
    addPooledBox(
      group,
      winW + frameThick * 1.4,
      1.6,
      1.0,
      winX,
      holeBounds.minY - frameThick - 0.8,
      0.55,
      trimMat
    );
  }

  const left = new THREE.Mesh(new THREE.BoxGeometry(frameThick, winH, frameDepth), trimMat);
  left.position.set(holeBounds.minX - frameThick / 2, winY, centerZ);
  group.add(left);

  const right = new THREE.Mesh(new THREE.BoxGeometry(frameThick, winH, frameDepth), trimMat);
  right.position.set(holeBounds.maxX + frameThick / 2, winY, centerZ);
  group.add(right);

  const winPane = new THREE.Mesh(
    new THREE.PlaneGeometry(winW, winH),
    new THREE.MeshStandardMaterial({
      color: 0xdbeafe,
      emissive: 0x60a5fa,
      emissiveIntensity: 0.14,
      roughness: 0.2,
      transparent: true,
      opacity: 0.3,
      side: THREE.DoubleSide,
    })
  );
  winPane.position.set(winX, winY, -wallT / 2);
  group.add(winPane);

  const cols = clamp(windowsArch.muntinCols ?? 2, 1, 8);
  const rows = clamp(windowsArch.muntinRows ?? 2, 1, 8);
  addWindowMuntinGrid(group, holeBounds, -wallT / 2 + 0.1, cols, rows, trimMat);
  addWindowTreatmentMesh(group, holeBounds, windowsArch.treatment ?? WindowTreatment.NONE);

  group.userData.muntinCols = cols;
  group.userData.muntinRows = rows;
  group.userData.windowTreatment = windowsArch.treatment ?? WindowTreatment.NONE;

  tagFeatureTarget(group, {
    kind: ContextTargetKind.FEATURE,
    featureId: FeatureId.WEST_WINDOW,
    label: 'West Window',
  });
  wall.add(group);
  return group;
}

/**
 * Adds a 4-piece hollow glass block window frame, sill, and translucent textured pane
 * recessed cleanly inside the West wall cutout.
 * @param {THREE.Group} westWall
 * @param {import('../domain/roomConfig.js').RoomConfig} cfg
 * @param {number} wallT
 * @param {{ minZ: number, maxZ: number, minY: number, maxY: number }} holeBounds
 * @param {THREE.MeshStandardMaterial} trimMat
 * @param {import('./textureProvider.js').TextureProvider} textureProvider
 * @returns {THREE.Group}
 */
export function addGlassBlockWindow(westWall, cfg, wallT, holeBounds, trimMat, textureProvider) {
  const group = new THREE.Group();
  const gbW = Math.max(1, holeBounds.maxZ - holeBounds.minZ);
  const gbH = Math.max(1, holeBounds.maxY - holeBounds.minY);
  const gbCenterZ = (holeBounds.minZ + holeBounds.maxZ) / 2;
  const gbY = (holeBounds.minY + holeBounds.maxY) / 2;
  const frameDepth = wallT + 1.2;
  const frameThick = 2.0;
  const centerX = -wallT / 2 + 0.2;

  const top = new THREE.Mesh(
    new THREE.BoxGeometry(frameDepth, frameThick, gbW + frameThick * 2),
    trimMat
  );
  top.position.set(centerX, holeBounds.maxY + frameThick / 2, gbCenterZ);
  group.add(top);

  const bot = new THREE.Mesh(
    new THREE.BoxGeometry(frameDepth, frameThick, gbW + frameThick * 2),
    trimMat
  );
  bot.position.set(centerX, holeBounds.minY - frameThick / 2, gbCenterZ);
  group.add(bot);

  const sideN = new THREE.Mesh(new THREE.BoxGeometry(frameDepth, gbH, frameThick), trimMat);
  sideN.position.set(centerX, gbY, holeBounds.minZ - frameThick / 2);
  group.add(sideN);

  const sideS = new THREE.Mesh(new THREE.BoxGeometry(frameDepth, gbH, frameThick), trimMat);
  sideS.position.set(centerX, gbY, holeBounds.maxZ + frameThick / 2);
  group.add(sideS);

  const gbPane = new THREE.Mesh(
    new THREE.BoxGeometry(Math.max(1.8, wallT - 1.2), gbH, gbW),
    new THREE.MeshStandardMaterial({
      map: textureProvider.getGlassBlockTexture(cfg.gbCols, cfg.gbRows, cfg.gbLayout),
      roughness: 0.22,
      metalness: 0.1,
      transparent: true,
      opacity: 0.84,
    })
  );
  gbPane.position.set(-wallT / 2, gbY, gbCenterZ);
  group.add(gbPane);

  const gbSill = new THREE.Mesh(new THREE.BoxGeometry(wallT + 2.8, 1.5, gbW + 6), trimMat);
  gbSill.position.set(-wallT / 2 + 1.2, holeBounds.minY - 0.5, gbCenterZ);
  group.add(gbSill);

  tagFeatureTarget(group, {
    kind: ContextTargetKind.FEATURE,
    featureId: FeatureId.GLASS_BLOCK,
    label: 'Glass Block Window',
  });
  westWall.add(group);
  return group;
}

/**
 * Adds the built-in bookcase with configurable `shelfCount`, `bayCols`, `baseCabinetDoors`,
 * and `valanceStyle` (`SCALLOPED`, `FLAT`, `NONE`).
 * @param {THREE.Group} westWall
 * @param {import('../domain/roomConfig.js').RoomConfig} cfg
 * @param {number} closetSouthZ
 * @param {import('../domain/architecturalCatalog.js').RoomBookcaseArchConfig} [bookcaseArch]
 * @returns {THREE.Group}
 */
export function addBookcase(
  westWall,
  cfg,
  closetSouthZ,
  bookcaseArch = DEFAULT_ROOM_ARCHITECTURAL_CONFIG.bookcase
) {
  const group = new THREE.Group();
  const bcSouthZ = closetSouthZ - cfg.closetWidth - cfg.bookcaseGapFromCloset;
  const bcCenterZ = bcSouthZ - cfg.bookcaseWidth / 2;
  const bcY = cfg.bookcaseSill + cfg.bookcaseHeight / 2;
  const frameDepth = Math.max(2.4, Math.min(cfg.bookcaseDepth, 12));

  const bcBack = new THREE.Mesh(
    new THREE.BoxGeometry(1.2, cfg.bookcaseHeight, cfg.bookcaseWidth),
    new THREE.MeshStandardMaterial({ color: 0x3b2210, roughness: 0.9 })
  );
  bcBack.position.set(0.3, bcY, bcCenterZ);
  group.add(bcBack);

  const bcFrameMat = new THREE.MeshStandardMaterial({ color: 0x7c441c, roughness: 0.65 });
  addPooledBox(
    group,
    frameDepth * 0.42,
    2.5,
    cfg.bookcaseWidth + 6,
    frameDepth * 0.14,
    cfg.bookcaseSill + cfg.bookcaseHeight + 1,
    bcCenterZ,
    bcFrameMat
  );
  addPooledBox(
    group,
    frameDepth * 0.42,
    2.5,
    cfg.bookcaseWidth + 6,
    frameDepth * 0.14,
    cfg.bookcaseSill - 1,
    bcCenterZ,
    bcFrameMat
  );
  addPooledBox(
    group,
    frameDepth * 0.42,
    cfg.bookcaseHeight + 4,
    2.8,
    frameDepth * 0.14,
    bcY,
    bcSouthZ + 1.2,
    bcFrameMat
  );
  addPooledBox(
    group,
    frameDepth * 0.42,
    cfg.bookcaseHeight + 4,
    2.8,
    frameDepth * 0.14,
    bcY,
    bcSouthZ - cfg.bookcaseWidth - 1.2,
    bcFrameMat
  );

  const valance = bookcaseArch.valanceStyle ?? ValanceStyle.SCALLOPED;
  if (valance === ValanceStyle.SCALLOPED) {
    addScallopedTrim(
      group,
      cfg.bookcaseWidth + 2,
      3.2,
      0.9,
      frameDepth * 0.25,
      cfg.bookcaseSill + cfg.bookcaseHeight - 1.2,
      bcCenterZ,
      -Math.PI / 2,
      0,
      0x6e3a16
    );
  } else if (valance === ValanceStyle.FLAT) {
    addPooledBox(
      group,
      0.9,
      2.6,
      cfg.bookcaseWidth + 1,
      frameDepth * 0.25,
      cfg.bookcaseSill + cfg.bookcaseHeight - 1.1,
      bcCenterZ,
      bcFrameMat
    );
  }

  const shelfCount = clamp(bookcaseArch.shelfCount ?? 3, 1, 8);
  const bayCols = clamp(bookcaseArch.bayCols ?? 1, 1, 4);
  const tierCount = shelfCount + 1;
  const tierH = cfg.bookcaseHeight / tierCount;

  for (let b = 1; b < bayCols; b += 1) {
    const divZ = bcSouthZ - (cfg.bookcaseWidth / bayCols) * b;
    addPooledBox(
      group,
      frameDepth * 0.3,
      cfg.bookcaseHeight - 1,
      1.0,
      frameDepth * 0.12,
      bcY,
      divZ,
      bcFrameMat
    );
  }

  for (let s = 0; s < tierCount; s += 1) {
    const sy = cfg.bookcaseSill + tierH * s;
    addPooledBox(
      group,
      frameDepth * 0.3,
      1.2,
      cfg.bookcaseWidth - 1,
      frameDepth * 0.12,
      sy,
      bcCenterZ,
      bcFrameMat
    );

    if (s === 0 && bookcaseArch.baseCabinetDoors) {
      const doorCount = Math.max(2, bayCols);
      const doorW = (cfg.bookcaseWidth - 1.6) / doorCount;
      const doorH = Math.max(3, tierH - 1.4);
      const doorMat = new THREE.MeshStandardMaterial({ color: 0x8b4c20, roughness: 0.62 });
      const knobMat = new THREE.MeshStandardMaterial({
        color: 0xd97706,
        metalness: 0.7,
        roughness: 0.3,
      });
      for (let dIdx = 0; dIdx < doorCount; dIdx += 1) {
        const dz = bcSouthZ - 0.8 - doorW * (dIdx + 0.5);
        addPooledBox(
          group,
          0.7,
          doorH,
          doorW - 0.4,
          frameDepth * 0.28,
          sy + tierH * 0.5,
          dz,
          doorMat
        );
        addPooledBox(group, 0.6, 0.9, 0.9, frameDepth * 0.36, sy + tierH * 0.6, dz, knobMat);
      }
      continue;
    }

    let bz = bcSouthZ - 2.5;
    for (let b = 0; b < 11; b += 1) {
      const bw = 1.4 + (b % 3) * 0.6;
      const bh = Math.min(tierH - 1.6, 5.5 + ((b * 7 + s * 3) % 4));
      if (bh < 2 || bz - bw < bcSouthZ - cfg.bookcaseWidth + 2) {
        break;
      }
      const bookMat = new THREE.MeshStandardMaterial({
        color: BOOK_COLORS[(b + s) % BOOK_COLORS.length],
        roughness: 0.7,
      });
      addPooledBox(group, 1.8, bh, bw, 1.1, sy + 0.6 + bh / 2, bz - bw / 2, bookMat);
      bz -= bw + 0.9;
    }
  }

  tagFeatureTarget(group, {
    kind: ContextTargetKind.FEATURE,
    featureId: FeatureId.BOOKCASE,
    label: 'Built-in Bookcase',
  });
  westWall.add(group);
  return group;
}

/**
 * Builds a clean surface-mounted architectural feature assembly (`WallFeatureSpec`) positioned
 * in local wall-segment coordinates (`x ∈ [-segLength/2 .. +segLength/2]`, `y` up, `+z` inward).
 * @param {import('../domain/architecturalCatalog.js').WallFeatureSpec} feat
 * @param {number} segLengthIn
 * @param {number} ceilingH
 * @param {THREE.Material} trimMat
 * @returns {THREE.Group}
 */
export function createMountedWallFeatureMesh(feat, segLengthIn, ceilingH, trimMat) {
  const group = new THREE.Group();
  group.name = `wall-feature-${feat.id}`;
  const w = clamp(feat.widthIn, 6, Math.max(8, segLengthIn - 2));
  const h = clamp(feat.heightIn, 6, Math.max(8, ceilingH - 2));
  const sill =
    feat.kind === ScanFeatureKind.DOOR || feat.kind === ScanFeatureKind.CLOSET_DOOR
      ? 0
      : clamp(feat.sillIn, 0, Math.max(0, ceilingH - h - 1));
  const localX = clamp(
    -segLengthIn * 0.5 + feat.offsetIn + w * 0.5,
    -segLengthIn * 0.5 + w * 0.5,
    segLengthIn * 0.5 - w * 0.5
  );
  const cy = sill + h * 0.5;

  if (feat.kind === ScanFeatureKind.RADIATOR) {
    const radMat = new THREE.MeshStandardMaterial({
      color: 0xefefef,
      roughness: 0.4,
      metalness: 0.25,
    });
    addPooledBox(group, w, Math.min(h, 16), 4.5, localX, Math.min(h, 16) * 0.5, 2.25, radMat);
    return group;
  }

  addPooledBox(group, w + 3.2, 1.8, 1.4, localX, sill + h + 0.9, 0.7, trimMat);
  addPooledBox(group, 1.8, h, 1.4, localX - w * 0.5 - 0.9, cy, 0.7, trimMat);
  addPooledBox(group, 1.8, h, 1.4, localX + w * 0.5 + 0.9, cy, 0.7, trimMat);

  if (feat.kind === ScanFeatureKind.WINDOW || feat.kind === ScanFeatureKind.GLASS_BLOCK_WINDOW) {
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0xdbeafe,
      emissive: 0x60a5fa,
      emissiveIntensity: 0.16,
      roughness: 0.2,
      transparent: true,
      opacity: 0.55,
    });
    addPooledBox(group, w + 4, 1.6, 2.0, localX, Math.max(0.8, sill - 0.8), 1.0, trimMat);
    addPooledBox(group, w, h, 0.6, localX, cy, 0.35, glassMat);
    addPooledBox(group, 0.6, h, 0.9, localX, cy, 0.55, trimMat);
    addPooledBox(group, w, 0.6, 0.9, localX, cy, 0.55, trimMat);
  } else {
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x9c5a2b, roughness: 0.65 });
    addPooledBox(group, w, h, 1.0, localX, cy, 0.5, leafMat);
  }
  return group;
}
