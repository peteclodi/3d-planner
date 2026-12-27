import * as THREE from 'three';
import { addScallopedTrim } from './roomHelpersBuilder.js';

const BOOK_COLORS = Object.freeze([
  0xef4444, 0x3b82f6, 0x10b981, 0xf59e0b, 0xec4899, 0x8b5cf6, 0xf97316, 0xe5e7eb,
]);

/**
 * Adds the north-wall baseboard radiator and top louver bar.
 * @param {THREE.Object3D} wall
 * @param {import('../domain/roomConfig.js').RoomConfig} cfg
 * @param {number} width
 */
export function addRadiator(wall, cfg, width) {
  const radW = width - 2;
  const rad = new THREE.Mesh(
    new THREE.BoxGeometry(radW, cfg.radHeight, cfg.radDepth),
    new THREE.MeshStandardMaterial({ color: 0xefefef, roughness: 0.4, metalness: 0.25 })
  );
  rad.position.set(width / 2, cfg.radHeight / 2, cfg.radDepth / 2);
  rad.castShadow = true;
  rad.receiveShadow = true;
  wall.add(rad);

  const louver = new THREE.Mesh(
    new THREE.BoxGeometry(radW - 4, 2, 0.4),
    new THREE.MeshStandardMaterial({ color: 0x2a2d34, roughness: 0.8 })
  );
  louver.position.set(width / 2, cfg.radHeight - 1.5, cfg.radDepth + 0.1);
  wall.add(louver);
}

/**
 * Adds the north exterior window frame, glass pane, and horizontal blinds.
 * @param {THREE.Object3D} wall
 * @param {import('../domain/roomConfig.js').RoomConfig} cfg
 * @param {number} width
 * @param {THREE.MeshStandardMaterial} trimMat
 */
export function addNorthWindow(wall, cfg, width, trimMat) {
  const winX = width - cfg.winFromEast - cfg.winWidth / 2;
  const winY = cfg.winSill + cfg.winHeight / 2;

  const winFrame = new THREE.Mesh(
    new THREE.BoxGeometry(cfg.winWidth + 5, cfg.winHeight + 5, 2),
    trimMat
  );
  winFrame.position.set(winX, winY, 0.6);
  wall.add(winFrame);

  const winPane = new THREE.Mesh(
    new THREE.BoxGeometry(cfg.winWidth, cfg.winHeight, 2.2),
    new THREE.MeshStandardMaterial({
      color: 0xdbeafe,
      emissive: 0x60a5fa,
      emissiveIntensity: 0.12,
      roughness: 0.3,
    })
  );
  winPane.position.set(winX, winY, 0.7);
  wall.add(winPane);

  const slatCount = Math.floor(cfg.winHeight / 3.2);
  const slatMat = new THREE.MeshStandardMaterial({ color: 0xf5f5f4, roughness: 0.6 });
  for (let s = 0; s < slatCount; s++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(cfg.winWidth - 1, 0.6, 1.4), slatMat);
    slat.position.set(winX, cfg.winSill + 2 + s * 3.1, 1.3);
    slat.rotation.x = 0.25;
    wall.add(slat);
  }
}

/**
 * Adds the west-wall glass block window, frame, and sill.
 * @param {THREE.Group} westWall
 * @param {import('../domain/roomConfig.js').RoomConfig} cfg
 * @param {number} length
 * @param {THREE.MeshStandardMaterial} trimMat
 * @param {import('./textureProvider.js').TextureProvider} textureProvider
 */
export function addGlassBlockWindow(westWall, cfg, length, trimMat, textureProvider) {
  const gbCenterZ = length - cfg.gbFromSouth - cfg.gbWidth / 2;
  const gbY = cfg.gbSill + cfg.gbHeight / 2;

  const gbFrame = new THREE.Mesh(
    new THREE.BoxGeometry(2.2, cfg.gbHeight + 4, cfg.gbWidth + 4),
    trimMat
  );
  gbFrame.position.set(0.4, gbY, gbCenterZ);
  westWall.add(gbFrame);

  const gbPane = new THREE.Mesh(
    new THREE.BoxGeometry(2.4, cfg.gbHeight, cfg.gbWidth),
    new THREE.MeshStandardMaterial({
      map: textureProvider.getGlassBlockTexture(cfg.gbCols, cfg.gbRows),
      roughness: 0.25,
      metalness: 0.1,
    })
  );
  gbPane.position.set(0.6, gbY, gbCenterZ);
  westWall.add(gbPane);

  const gbSill = new THREE.Mesh(new THREE.BoxGeometry(4.5, 1.5, cfg.gbWidth + 6), trimMat);
  gbSill.position.set(1.8, cfg.gbSill - 0.5, gbCenterZ);
  westWall.add(gbSill);
}

/**
 * Adds the west-wall built-in bookcase, scalloped valance trim, shelves, and books.
 * @param {THREE.Group} westWall
 * @param {import('../domain/roomConfig.js').RoomConfig} cfg
 * @param {number} closetSouthZ
 */
export function addBookcase(westWall, cfg, closetSouthZ) {
  const bcSouthZ = closetSouthZ - cfg.closetWidth - cfg.bookcaseGapFromCloset;
  const bcCenterZ = bcSouthZ - cfg.bookcaseWidth / 2;
  const bcY = cfg.bookcaseSill + cfg.bookcaseHeight / 2;

  const bcBack = new THREE.Mesh(
    new THREE.BoxGeometry(1.2, cfg.bookcaseHeight, cfg.bookcaseWidth),
    new THREE.MeshStandardMaterial({ color: 0x3b2210, roughness: 0.9 })
  );
  bcBack.position.set(0.3, bcY, bcCenterZ);
  westWall.add(bcBack);

  const bcFrameMat = new THREE.MeshStandardMaterial({ color: 0x7c441c, roughness: 0.65 });
  const topBar = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.5, cfg.bookcaseWidth + 6), bcFrameMat);
  topBar.position.set(1.1, cfg.bookcaseSill + cfg.bookcaseHeight + 1, bcCenterZ);
  westWall.add(topBar);

  const botBar = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.5, cfg.bookcaseWidth + 6), bcFrameMat);
  botBar.position.set(1.1, cfg.bookcaseSill - 1, bcCenterZ);
  westWall.add(botBar);

  const sideS = new THREE.Mesh(new THREE.BoxGeometry(3.2, cfg.bookcaseHeight + 4, 2.8), bcFrameMat);
  sideS.position.set(1.1, bcY, bcSouthZ + 1.2);
  westWall.add(sideS);

  const sideN = new THREE.Mesh(new THREE.BoxGeometry(3.2, cfg.bookcaseHeight + 4, 2.8), bcFrameMat);
  sideN.position.set(1.1, bcY, bcSouthZ - cfg.bookcaseWidth - 1.2);
  westWall.add(sideN);

  addScallopedTrim(
    westWall,
    cfg.bookcaseWidth + 2,
    3.2,
    0.9,
    2.2,
    cfg.bookcaseSill + cfg.bookcaseHeight - 1.2,
    bcCenterZ,
    -Math.PI / 2,
    0,
    0x6e3a16
  );

  for (let s = 1; s <= 4; s++) {
    const sy = cfg.bookcaseSill + (cfg.bookcaseHeight / 4) * (s - 1);
    const shelf = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 1.2, cfg.bookcaseWidth - 1),
      bcFrameMat
    );
    shelf.position.set(1.0, sy, bcCenterZ);
    westWall.add(shelf);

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
      westWall.add(book);
      bz -= bw + 0.9;
    }
  }
}
