import * as THREE from 'three';
import { ContextTargetKind, FeatureId } from '../domain/enums.js';
import { addScallopedTrim, tagFeatureTarget } from './roomHelpersBuilder.js';

const BOOK_COLORS = Object.freeze([
  0xef4444, 0x3b82f6, 0x10b981, 0xf59e0b, 0xec4899, 0x8b5cf6, 0xf97316, 0xe5e7eb,
]);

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
 * Adds a 4-piece hollow North window jamb/casing frame, semi-transparent glass pane,
 * and horizontal blinds inside the actual wall hole.
 * @param {THREE.Object3D} wall
 * @param {import('../domain/roomConfig.js').RoomConfig} cfg
 * @param {number} width
 * @param {number} wallT
 * @param {{ minX: number, maxX: number, minY: number, maxY: number }} holeBounds
 * @param {THREE.MeshStandardMaterial} trimMat
 * @returns {THREE.Group}
 */
export function addNorthWindow(wall, cfg, width, wallT, holeBounds, trimMat) {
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

  const slatCount = Math.floor(winH / 3.2);
  const slatMat = new THREE.MeshStandardMaterial({ color: 0xf5f5f4, roughness: 0.6 });
  for (let s = 0; s < slatCount; s++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(winW - 0.8, 0.55, 1.3), slatMat);
    slat.position.set(winX, holeBounds.minY + 1.8 + s * 3.1, -1.1);
    slat.rotation.x = 0.25;
    group.add(slat);
  }

  tagFeatureTarget(group, {
    kind: ContextTargetKind.FEATURE,
    featureId: FeatureId.NORTH_WINDOW,
    label: 'North Window',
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
 * Adds the west-wall built-in bookcase, scalloped valance trim, shelves, and books.
 * @param {THREE.Group} westWall
 * @param {import('../domain/roomConfig.js').RoomConfig} cfg
 * @param {number} closetSouthZ
 * @returns {THREE.Group}
 */
export function addBookcase(westWall, cfg, closetSouthZ) {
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
  const topBar = new THREE.Mesh(
    new THREE.BoxGeometry(frameDepth * 0.42, 2.5, cfg.bookcaseWidth + 6),
    bcFrameMat
  );
  topBar.position.set(frameDepth * 0.14, cfg.bookcaseSill + cfg.bookcaseHeight + 1, bcCenterZ);
  group.add(topBar);

  const botBar = new THREE.Mesh(
    new THREE.BoxGeometry(frameDepth * 0.42, 2.5, cfg.bookcaseWidth + 6),
    bcFrameMat
  );
  botBar.position.set(frameDepth * 0.14, cfg.bookcaseSill - 1, bcCenterZ);
  group.add(botBar);

  const sideS = new THREE.Mesh(
    new THREE.BoxGeometry(frameDepth * 0.42, cfg.bookcaseHeight + 4, 2.8),
    bcFrameMat
  );
  sideS.position.set(frameDepth * 0.14, bcY, bcSouthZ + 1.2);
  group.add(sideS);

  const sideN = new THREE.Mesh(
    new THREE.BoxGeometry(frameDepth * 0.42, cfg.bookcaseHeight + 4, 2.8),
    bcFrameMat
  );
  sideN.position.set(frameDepth * 0.14, bcY, bcSouthZ - cfg.bookcaseWidth - 1.2);
  group.add(sideN);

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

  for (let s = 1; s <= 4; s++) {
    const sy = cfg.bookcaseSill + (cfg.bookcaseHeight / 4) * (s - 1);
    const shelf = new THREE.Mesh(
      new THREE.BoxGeometry(frameDepth * 0.3, 1.2, cfg.bookcaseWidth - 1),
      bcFrameMat
    );
    shelf.position.set(frameDepth * 0.12, sy, bcCenterZ);
    group.add(shelf);

    let bz = bcSouthZ - 2.5;
    for (let b = 0; b < 11; b++) {
      const bw = 1.4 + (b % 3) * 0.6;
      const bh = 6 + ((b * 7 + s * 3) % 4);
      if (bz - bw < bcSouthZ - cfg.bookcaseWidth + 2) {
        break;
      }
      const book = new THREE.Mesh(
        new THREE.BoxGeometry(1.8, bh, bw),
        new THREE.MeshStandardMaterial({
          color: BOOK_COLORS[(b + s) % BOOK_COLORS.length],
          roughness: 0.7,
        })
      );
      book.position.set(1.1, sy + 0.6 + bh / 2, bz - bw / 2);
      group.add(book);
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
