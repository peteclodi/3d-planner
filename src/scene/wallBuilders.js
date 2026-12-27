import * as THREE from 'three';
import { ContextTargetKind, DoorId, WallId } from '../domain/enums.js';
import { computeDoorSwingGeometry } from '../domain/geometryMath.js';
import {
  addBookcase,
  addGlassBlockWindow,
  addNorthWindow,
  addRadiator,
} from './builtinBuilders.js';
import { addScallopedTrim, createGableWallShape, tagContextTarget } from './roomHelpersBuilder.js';

/**
 * Builds the North exterior wall including scalloped trim, radiator, and window.
 * @param {Object} params
 * @param {import('../domain/roomConfig.js').RoomConfig} params.cfg
 * @param {number} params.width
 * @param {number} params.ceilingH
 * @param {number} params.kneeWallH
 * @param {number} params.slopeRun
 * @param {number} params.slopeLen
 * @param {number} params.slopeAng
 * @param {number} params.wallT
 * @param {THREE.MeshStandardMaterial} params.wallMat
 * @param {THREE.MeshStandardMaterial} params.trimMat
 * @returns {THREE.Mesh}
 */
export function buildNorthWall({
  cfg,
  width,
  ceilingH,
  kneeWallH,
  slopeRun,
  slopeLen,
  slopeAng,
  wallT,
  wallMat,
  trimMat,
}) {
  const shape = createGableWallShape(width, ceilingH, kneeWallH, slopeRun);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: wallT, bevelEnabled: false });
  geo.translate(0, 0, -wallT);
  const wall = new THREE.Mesh(geo, wallMat);
  wall.receiveShadow = true;

  addScallopedTrim(
    wall,
    slopeLen,
    4,
    1,
    slopeRun / 2,
    (kneeWallH + ceilingH) / 2 - 2,
    0.6,
    0,
    slopeAng
  );
  if (width - slopeRun > 4) {
    addScallopedTrim(
      wall,
      width - slopeRun,
      4,
      1,
      slopeRun + (width - slopeRun) / 2,
      ceilingH - 2,
      0.6,
      0,
      0
    );
  }

  addRadiator(wall, cfg, width);
  addNorthWindow(wall, cfg, width, trimMat);
  tagContextTarget(wall, { kind: ContextTargetKind.WALL, wallId: WallId.NORTH });
  return wall;
}

/**
 * Builds the South drywall gable wall and baseboard trim.
 * @param {Object} params
 * @param {number} params.width
 * @param {number} params.length
 * @param {number} params.ceilingH
 * @param {number} params.kneeWallH
 * @param {number} params.slopeRun
 * @param {number} params.wallT
 * @param {THREE.MeshStandardMaterial} params.drywallMat
 * @param {THREE.MeshStandardMaterial} params.whiteTrimMat
 * @returns {THREE.Mesh}
 */
export function buildSouthWall({
  width,
  length,
  ceilingH,
  kneeWallH,
  slopeRun,
  wallT,
  drywallMat,
  whiteTrimMat,
}) {
  const shape = createGableWallShape(width, ceilingH, kneeWallH, slopeRun);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: wallT, bevelEnabled: false });
  geo.translate(0, 0, length);
  const wall = new THREE.Mesh(geo, drywallMat);
  wall.receiveShadow = true;

  const base = new THREE.Mesh(new THREE.BoxGeometry(width, 3.5, 0.8), whiteTrimMat);
  base.position.set(width / 2, 1.75, length - 0.4);
  wall.add(base);
  tagContextTarget(wall, { kind: ContextTargetKind.WALL, wallId: WallId.SOUTH });
  return wall;
}

/**
 * Builds the East wall and entry door assembly with context menu tags.
 * @param {Object} params
 * @param {import('../domain/roomConfig.js').RoomConfig} params.cfg
 * @param {number} params.width
 * @param {number} params.length
 * @param {number} params.ceilingH
 * @param {number} params.wallT
 * @param {THREE.MeshStandardMaterial} params.wallMat
 * @param {THREE.MeshStandardMaterial} params.trimMat
 * @returns {{ group: THREE.Group, swing: import('../domain/geometryMath.js').DoorSwingGeometry }}
 */
export function buildEastWall({ cfg, width, length, ceilingH, wallT, wallMat, trimMat }) {
  const eastWall = new THREE.Group();
  const panel = new THREE.Mesh(new THREE.BoxGeometry(wallT, ceilingH, length), wallMat);
  panel.position.set(width + wallT / 2, ceilingH / 2, length / 2);
  panel.receiveShadow = true;
  tagContextTarget(panel, { kind: ContextTargetKind.WALL, wallId: WallId.EAST });
  eastWall.add(panel);

  addScallopedTrim(eastWall, length, 4, 1, width - 0.5, ceilingH - 2, length / 2, Math.PI / 2, 0);

  const doorSouthZ = length - cfg.doorFromSouth;
  const doorNorthZ = doorSouthZ - cfg.doorWidth;
  const doorCenterZ = doorSouthZ - cfg.doorWidth / 2;
  const swing = computeDoorSwingGeometry({
    wallSide: 'east',
    zSouth: doorSouthZ,
    zNorth: doorNorthZ,
    hinge: cfg.doorHinge,
    swing: cfg.doorSwing,
    knobInset: 3.5,
  });
  const entryDoorTarget = { kind: ContextTargetKind.DOOR, doorId: DoorId.ENTRY };

  const doorFrame = new THREE.Mesh(
    new THREE.BoxGeometry(1.8, cfg.doorHeight + 3, cfg.doorWidth + 5),
    trimMat
  );
  doorFrame.position.set(width - 0.4, (cfg.doorHeight + 3) / 2, doorCenterZ);
  tagContextTarget(doorFrame, entryDoorTarget);
  eastWall.add(doorFrame);

  const doorLeaf = new THREE.Mesh(
    new THREE.BoxGeometry(2.1, cfg.doorHeight, cfg.doorWidth),
    new THREE.MeshStandardMaterial({ color: 0xa66434, roughness: 0.65 })
  );
  doorLeaf.position.set(width - 0.6, cfg.doorHeight / 2, doorCenterZ);
  tagContextTarget(doorLeaf, entryDoorTarget);
  eastWall.add(doorLeaf);

  const knob = new THREE.Mesh(
    new THREE.SphereGeometry(1.4, 12, 12),
    new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.7, roughness: 0.3 })
  );
  knob.position.set(width - 2.0, 36, swing.knobZ);
  tagContextTarget(knob, entryDoorTarget);
  eastWall.add(knob);

  return { group: eastWall, swing };
}

/**
 * Builds the West knee wall with glass block window, closet door, and built-in bookcase.
 * @param {Object} params
 * @param {import('../domain/roomConfig.js').RoomConfig} params.cfg
 * @param {number} params.length
 * @param {number} params.kneeWallH
 * @param {number} params.wallT
 * @param {THREE.MeshStandardMaterial} params.wallMat
 * @param {THREE.MeshStandardMaterial} params.trimMat
 * @param {import('./textureProvider.js').TextureProvider} params.textureProvider
 * @returns {{ group: THREE.Group, swing: import('../domain/geometryMath.js').DoorSwingGeometry }}
 */
export function buildWestWall({
  cfg,
  length,
  kneeWallH,
  wallT,
  wallMat,
  trimMat,
  textureProvider,
}) {
  const westWall = new THREE.Group();
  const panel = new THREE.Mesh(new THREE.BoxGeometry(wallT, kneeWallH, length), wallMat);
  panel.position.set(-wallT / 2, kneeWallH / 2, length / 2);
  panel.receiveShadow = true;
  tagContextTarget(panel, { kind: ContextTargetKind.WALL, wallId: WallId.WEST });
  westWall.add(panel);

  addScallopedTrim(westWall, length, 4, 1, 0.5, kneeWallH - 2, length / 2, -Math.PI / 2, 0);
  addGlassBlockWindow(westWall, cfg, length, trimMat, textureProvider);

  const closetSouthZ = length - cfg.gbFromSouth - cfg.gbWidth - cfg.closetGapFromGB;
  const closetNorthZ = closetSouthZ - cfg.closetWidth;
  const closetCenterZ = closetSouthZ - cfg.closetWidth / 2;
  const clH = Math.min(cfg.closetHeight, kneeWallH - 2);
  const swing = computeDoorSwingGeometry({
    wallSide: 'west',
    zSouth: closetSouthZ,
    zNorth: closetNorthZ,
    hinge: cfg.closetHinge,
    swing: cfg.closetSwing,
    knobInset: 3,
  });
  const closetDoorTarget = { kind: ContextTargetKind.DOOR, doorId: DoorId.CLOSET };

  const closetFrame = new THREE.Mesh(
    new THREE.BoxGeometry(1.6, clH + 2.5, cfg.closetWidth + 4),
    trimMat
  );
  closetFrame.position.set(0.4, (clH + 2.5) / 2, closetCenterZ);
  tagContextTarget(closetFrame, closetDoorTarget);
  westWall.add(closetFrame);

  const closetLeaf = new THREE.Mesh(
    new THREE.BoxGeometry(1.9, clH, cfg.closetWidth),
    new THREE.MeshStandardMaterial({ color: 0x9c5a2b, roughness: 0.65 })
  );
  closetLeaf.position.set(0.6, clH / 2, closetCenterZ);
  tagContextTarget(closetLeaf, closetDoorTarget);
  westWall.add(closetLeaf);

  const clKnob = new THREE.Mesh(
    new THREE.SphereGeometry(1.2, 12, 12),
    new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.7, roughness: 0.3 })
  );
  clKnob.position.set(1.9, Math.min(34, clH * 0.55), swing.knobZ);
  tagContextTarget(clKnob, closetDoorTarget);
  westWall.add(clKnob);

  addBookcase(westWall, cfg, closetSouthZ);
  return { group: westWall, swing };
}

/**
 * Builds the flat East ceiling plane and sloped West ceiling plane.
 * @param {Object} params
 * @param {number} params.width
 * @param {number} params.length
 * @param {number} params.ceilingH
 * @param {number} params.kneeWallH
 * @param {number} params.slopeRun
 * @param {number} params.slopeLen
 * @param {number} params.slopeAng
 * @returns {{ flatCeil: THREE.Mesh, slopeCeil: THREE.Mesh }}
 */
export function buildCeiling({ width, length, ceilingH, kneeWallH, slopeRun, slopeLen, slopeAng }) {
  const ceilMat = new THREE.MeshStandardMaterial({
    color: 0xf4f1ec,
    roughness: 0.92,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.92,
  });
  const flatCeil = new THREE.Mesh(new THREE.PlaneGeometry(width - slopeRun, length), ceilMat);
  flatCeil.rotation.x = Math.PI / 2;
  flatCeil.position.set(slopeRun + (width - slopeRun) / 2, ceilingH, length / 2);

  const slopeCeil = new THREE.Mesh(new THREE.PlaneGeometry(slopeLen, length), ceilMat);
  slopeCeil.rotation.x = Math.PI / 2;
  slopeCeil.rotation.y = slopeAng;
  slopeCeil.position.set(slopeRun / 2, (kneeWallH + ceilingH) / 2, length / 2);

  return { flatCeil, slopeCeil };
}
