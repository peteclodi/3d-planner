import * as THREE from 'three';
import {
  ClosetVisitor,
  ContextTargetKind,
  DoorHinge,
  DoorId,
  FeatureId,
  WallId,
} from '../domain/enums.js';
import {
  clamp,
  computeCeilingHeightAtX,
  computeDoorLeafTransform,
  computeDoorSwingGeometry,
  DOOR_AJAR_RAD,
} from '../domain/geometryMath.js';
import {
  addBookcase,
  addGlassBlockWindow,
  addNorthWindow,
  addRadiator,
} from './builtinBuilders.js';
import { addClosetEasterEgg } from './closetEasterEggBuilder.js';
import { addWestWallClock } from './wallClockBuilder.js';
import {
  addRectangularHole,
  addScallopedTrim,
  createGableWallShape,
  createWallShapeWithDoorway,
  normalizeExtrudeWallUVs,
  tagContextTarget,
  tagFeatureTarget,
} from './roomHelpersBuilder.js';

/**
 * @typedef {Object} DoorLeafController
 * @property {(angleRad: number) => void} setOpenAngle
 */

/**
 * Adds a 3-piece hollow door jamb/casing frame spanning the wall thickness.
 * @param {THREE.Group} doorGroup
 * @param {number} centerX
 * @param {number} zNorth
 * @param {number} zSouth
 * @param {number} doorHeight
 * @param {number} wallT
 * @param {THREE.MeshStandardMaterial} trimMat
 */
function addHollowDoorFrame(doorGroup, centerX, zNorth, zSouth, doorHeight, wallT, trimMat) {
  const frameDepth = wallT + 1.4;
  const casingW = 2.4;
  const width = Math.max(1, zSouth - zNorth);
  const centerZ = (zNorth + zSouth) / 2;

  const header = new THREE.Mesh(
    new THREE.BoxGeometry(frameDepth, casingW, width + casingW * 2),
    trimMat
  );
  header.position.set(centerX, doorHeight + casingW / 2, centerZ);
  doorGroup.add(header);

  const northJamb = new THREE.Mesh(new THREE.BoxGeometry(frameDepth, doorHeight, casingW), trimMat);
  northJamb.position.set(centerX, doorHeight / 2, zNorth - casingW / 2);
  doorGroup.add(northJamb);

  const southJamb = new THREE.Mesh(new THREE.BoxGeometry(frameDepth, doorHeight, casingW), trimMat);
  southJamb.position.set(centerX, doorHeight / 2, zSouth + casingW / 2);
  doorGroup.add(southJamb);
}

/**
 * Builds a hinged door leaf angled slightly ajar toward its swing direction
 * so the real doorway opening is clearly visible.
 * @param {Object} params
 * @param {THREE.Group} params.doorGroup
 * @param {import('../domain/enums.js').WallIdValue} params.wallSide
 * @param {number} params.hingeX
 * @param {number} params.pivotZ
 * @param {number} params.doorWidth
 * @param {number} params.doorHeight
 * @param {import('../domain/enums.js').DoorHingeValue} params.hinge
 * @param {import('../domain/enums.js').DoorSwingDirectionValue} params.swing
 * @param {number} params.leafColor
 * @param {number} params.knobY
 * @param {number} [params.openAngleRad]
 * @returns {DoorLeafController}
 */
function addHingedDoorLeaf({
  doorGroup,
  wallSide,
  hingeX,
  pivotZ,
  doorWidth,
  doorHeight,
  hinge,
  swing,
  leafColor,
  knobY,
  openAngleRad = DOOR_AJAR_RAD,
}) {
  const tf = computeDoorLeafTransform({
    wallSide,
    hingeX,
    pivotZ,
    doorWidth,
    hinge,
    swing,
    angleRad: openAngleRad,
  });
  const { isXMaxWall, leafDir, targetSignX } = tf;

  const pivot = new THREE.Group();
  pivot.position.set(hingeX, 0, pivotZ);
  pivot.rotation.y = tf.rotationYRad;

  const leaf = new THREE.Mesh(
    new THREE.BoxGeometry(1.8, doorHeight - 0.5, doorWidth - 0.4),
    new THREE.MeshStandardMaterial({ color: leafColor, roughness: 0.65 })
  );
  leaf.position.set(0, (doorHeight - 0.5) / 2, leafDir * (doorWidth / 2));
  leaf.castShadow = true;
  pivot.add(leaf);

  const knobMat = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    metalness: 0.7,
    roughness: 0.3,
  });
  const knobZ = leafDir * Math.max(3, doorWidth - 3.5);
  const knobInner = new THREE.Mesh(new THREE.SphereGeometry(1.25, 12, 12), knobMat);
  knobInner.position.set(isXMaxWall ? -1.4 : 1.4, knobY, knobZ);
  pivot.add(knobInner);

  const knobOuter = new THREE.Mesh(new THREE.SphereGeometry(1.25, 12, 12), knobMat);
  knobOuter.position.set(isXMaxWall ? 1.4 : -1.4, knobY, knobZ);
  pivot.add(knobOuter);

  doorGroup.add(pivot);
  return {
    setOpenAngle(angleRad) {
      pivot.rotation.y = leafDir * targetSignX * angleRad;
    },
  };
}

/**
 * Builds the West exterior gable wall (Z=0) with a true punched window hole,
 * scalloped trim, radiator, and hollow window assembly (paneled pine).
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
 * @param {import('./textureProvider.js').TextureProvider} params.textureProvider
 * @returns {{ wall: THREE.Mesh, radiatorGroup: THREE.Group, westWindowGroup: THREE.Group, wallClockGroup: THREE.Group, wallClock: import('./wallClockBuilder.js').WallClockController }}
 */
export function buildWestWall({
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
  textureProvider,
}) {
  const shape = createGableWallShape(width, ceilingH, kneeWallH, slopeRun);
  const rawWinX = width - cfg.winFromEast - cfg.winWidth / 2;
  const minX = clamp(rawWinX - cfg.winWidth / 2, 1, Math.max(2, width - 2));
  const maxX = clamp(rawWinX + cfg.winWidth / 2, minX + 1, Math.max(minX + 1, width - 1));
  const ceilAtLeft = computeCeilingHeightAtX(minX, cfg);
  const minY = clamp(cfg.winSill, 1, Math.max(1, ceilAtLeft - 2));
  const maxY = clamp(cfg.winSill + cfg.winHeight, minY + 1, Math.max(minY + 1, ceilAtLeft - 0.5));
  addRectangularHole(shape, minX, minY, maxX, maxY);

  const geo = new THREE.ExtrudeGeometry(shape, { depth: wallT, bevelEnabled: false });
  normalizeExtrudeWallUVs(geo, width, ceilingH);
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

  const radiatorGroup = addRadiator(wall, cfg, width);
  const westWindowGroup = addNorthWindow(
    wall,
    cfg,
    width,
    wallT,
    { minX, maxX, minY, maxY },
    trimMat
  );
  const clockResult = addWestWallClock(wall, { cfg, minWinX: minX, textureProvider });
  tagContextTarget(wall, { kind: ContextTargetKind.WALL, wallId: WallId.WEST });
  tagFeatureTarget(wall, {
    kind: ContextTargetKind.FEATURE,
    featureId: FeatureId.WALL_WEST,
    label: 'West Wall',
  });
  return {
    wall,
    radiatorGroup,
    westWindowGroup,
    wallClockGroup: clockResult.group,
    wallClock: clockResult.controller,
  };
}

/**
 * Builds the East drywall gable wall (Z=length, light blue) and white baseboard trim.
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
export function buildEastWall({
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
  normalizeExtrudeWallUVs(geo, width, ceilingH);
  geo.translate(0, 0, length);
  const wall = new THREE.Mesh(geo, drywallMat);
  wall.receiveShadow = true;

  const base = new THREE.Mesh(new THREE.BoxGeometry(width, 3.5, 0.8), whiteTrimMat);
  base.position.set(width / 2, 1.75, length - 0.4);
  wall.add(base);
  tagContextTarget(wall, { kind: ContextTargetKind.WALL, wallId: WallId.EAST });
  tagFeatureTarget(wall, {
    kind: ContextTargetKind.FEATURE,
    featureId: FeatureId.WALL_EAST,
    label: 'East Wall',
  });
  return wall;
}

/**
 * Builds the North full-height wall (X=width) with a real Entry Door cutout,
 * hollow jamb frame, and hinged door leaf (paneled pine).
 * @param {Object} params
 * @param {import('../domain/roomConfig.js').RoomConfig} params.cfg
 * @param {number} params.width
 * @param {number} params.length
 * @param {number} params.ceilingH
 * @param {number} params.wallT
 * @param {THREE.MeshStandardMaterial} params.wallMat
 * @param {THREE.MeshStandardMaterial} params.trimMat
 * @param {number} [params.openAngleRad]
 * @returns {{ group: THREE.Group, swing: import('../domain/geometryMath.js').DoorSwingGeometry, entryDoorGroup: THREE.Group, entryDoorController: DoorLeafController }}
 */
export function buildNorthWall({
  cfg,
  width,
  length,
  ceilingH,
  wallT,
  wallMat,
  trimMat,
  openAngleRad = cfg.doorOpen ? DOOR_AJAR_RAD : 0,
}) {
  const northWall = new THREE.Group();
  const doorSouthZ = clamp(length - cfg.doorFromSouth, 2, length - 0.5);
  const doorNorthZ = clamp(doorSouthZ - cfg.doorWidth, 0.5, doorSouthZ - 1);
  const doorH = clamp(cfg.doorHeight, 12, ceilingH - 1);

  const wallShape = createWallShapeWithDoorway(length, ceilingH, doorNorthZ, doorSouthZ, doorH);
  const wallGeo = new THREE.ExtrudeGeometry(wallShape, { depth: wallT, bevelEnabled: false });
  normalizeExtrudeWallUVs(wallGeo, length, ceilingH);
  wallGeo.rotateY(-Math.PI / 2);
  wallGeo.translate(width + wallT, 0, 0);

  const panel = new THREE.Mesh(wallGeo, wallMat);
  panel.receiveShadow = true;
  tagContextTarget(panel, { kind: ContextTargetKind.WALL, wallId: WallId.NORTH });
  tagFeatureTarget(panel, {
    kind: ContextTargetKind.FEATURE,
    featureId: FeatureId.WALL_NORTH,
    label: 'North Wall',
  });
  northWall.add(panel);

  addScallopedTrim(northWall, length, 4, 1, width - 0.5, ceilingH - 2, length / 2, Math.PI / 2, 0);

  const swing = computeDoorSwingGeometry({
    wallSide: WallId.NORTH,
    zSouth: doorSouthZ,
    zNorth: doorNorthZ,
    hinge: cfg.doorHinge,
    swing: cfg.doorSwing,
    knobInset: 3.5,
  });

  const entryDoorGroup = new THREE.Group();
  addHollowDoorFrame(
    entryDoorGroup,
    width + wallT / 2 - 0.1,
    doorNorthZ,
    doorSouthZ,
    doorH,
    wallT,
    trimMat
  );
  const entryDoorController = addHingedDoorLeaf({
    doorGroup: entryDoorGroup,
    wallSide: WallId.NORTH,
    hingeX: width + 0.9,
    pivotZ: swing.pivotZ,
    doorWidth: doorSouthZ - doorNorthZ,
    doorHeight: doorH,
    hinge: cfg.doorHinge,
    swing: cfg.doorSwing,
    leafColor: 0xa66434,
    knobY: 36,
    openAngleRad,
  });

  const entryDoorTarget = { kind: ContextTargetKind.DOOR, doorId: DoorId.ENTRY };
  const entryFeatureTarget = {
    kind: ContextTargetKind.FEATURE,
    featureId: FeatureId.ENTRY_DOOR,
    label: 'Entry Door',
  };
  entryDoorGroup.traverse((child) => {
    tagContextTarget(child, entryDoorTarget);
    tagFeatureTarget(child, entryFeatureTarget);
  });
  tagContextTarget(entryDoorGroup, entryDoorTarget);
  tagFeatureTarget(entryDoorGroup, entryFeatureTarget);
  northWall.add(entryDoorGroup);

  return { group: northWall, swing, entryDoorGroup, entryDoorController };
}

/**
 * Builds the South knee wall (X=0) with real glass block window hole and closet doorway cutout,
 * normalized pine paneling UVs, hinged closet door, and built-in bookcase.
 * @param {Object} params
 * @param {import('../domain/roomConfig.js').RoomConfig} params.cfg
 * @param {number} params.length
 * @param {number} params.kneeWallH
 * @param {number} params.wallT
 * @param {THREE.MeshStandardMaterial} params.wallMat
 * @param {THREE.MeshStandardMaterial} params.trimMat
 * @param {import('./textureProvider.js').TextureProvider} params.textureProvider
 * @param {import('../domain/enums.js').ClosetVisitorValue} [params.closetVisitor]
 * @param {boolean} [params.isNighttime]
 * @param {number} [params.openAngleRad]
 * @returns {{ group: THREE.Group, swing: import('../domain/geometryMath.js').DoorSwingGeometry, closetDoorGroup: THREE.Group, closetDoorController: DoorLeafController, glassBlockGroup: THREE.Group, bookcaseGroup: THREE.Group, closetEasterEggGroup: THREE.Group | null, closetPortal: import('./closetEasterEggBuilder.js').ClosetPortalController | null }}
 */
export function buildSouthWall({
  cfg,
  length,
  kneeWallH,
  wallT,
  wallMat,
  trimMat,
  textureProvider,
  closetVisitor = ClosetVisitor.SULLEY,
  isNighttime = false,
  openAngleRad = cfg.closetOpen ? DOOR_AJAR_RAD : 0,
}) {
  const southWall = new THREE.Group();
  const closetSouthZ = clamp(
    length - cfg.gbFromSouth - cfg.gbWidth - cfg.closetGapFromGB,
    2,
    length - 0.5
  );
  const closetNorthZ = clamp(closetSouthZ - cfg.closetWidth, 0.5, closetSouthZ - 1);
  const clH = clamp(Math.min(cfg.closetHeight, kneeWallH - 2), 12, kneeWallH - 1);

  const wallShape = createWallShapeWithDoorway(length, kneeWallH, closetNorthZ, closetSouthZ, clH);

  // Punch glass block window hole strictly inside solid wall keeping >=0.25" web from closet doorway
  const gbMaxZ = clamp(length - cfg.gbFromSouth, closetSouthZ + 1.5, length - 0.5);
  const gbMinZ = clamp(
    gbMaxZ - cfg.gbWidth,
    closetSouthZ + 0.35,
    Math.max(closetSouthZ + 0.35, gbMaxZ - 1)
  );
  const gbMinY = clamp(cfg.gbSill, 1, Math.max(1, kneeWallH - 2));
  const gbMaxY = clamp(
    cfg.gbSill + cfg.gbHeight,
    gbMinY + 1,
    Math.max(gbMinY + 1, kneeWallH - 0.5)
  );
  const hasValidGbHole = gbMaxZ - gbMinZ >= 1 && gbMaxY - gbMinY >= 1;
  if (hasValidGbHole) {
    addRectangularHole(wallShape, gbMinZ, gbMinY, gbMaxZ, gbMaxY);
  }

  const wallGeo = new THREE.ExtrudeGeometry(wallShape, { depth: wallT, bevelEnabled: false });
  normalizeExtrudeWallUVs(wallGeo, length, kneeWallH);
  wallGeo.rotateY(-Math.PI / 2);

  const panel = new THREE.Mesh(wallGeo, wallMat);
  panel.receiveShadow = true;
  tagContextTarget(panel, { kind: ContextTargetKind.WALL, wallId: WallId.SOUTH });
  tagFeatureTarget(panel, {
    kind: ContextTargetKind.FEATURE,
    featureId: FeatureId.WALL_SOUTH,
    label: 'South Knee Wall',
  });
  southWall.add(panel);

  addScallopedTrim(southWall, length, 4, 1, 0.5, kneeWallH - 2, length / 2, -Math.PI / 2, 0);
  const glassBlockGroup = addGlassBlockWindow(
    southWall,
    cfg,
    wallT,
    { minZ: gbMinZ, maxZ: gbMaxZ, minY: gbMinY, maxY: gbMaxY },
    trimMat,
    textureProvider
  );

  const swing = computeDoorSwingGeometry({
    wallSide: WallId.SOUTH,
    zSouth: closetSouthZ,
    zNorth: closetNorthZ,
    hinge: cfg.closetHinge,
    swing: cfg.closetSwing,
    knobInset: 3,
  });

  const closetDoorGroup = new THREE.Group();
  addHollowDoorFrame(
    closetDoorGroup,
    -wallT / 2 + 0.1,
    closetNorthZ,
    closetSouthZ,
    clH,
    wallT,
    trimMat
  );
  const closetDoorController = addHingedDoorLeaf({
    doorGroup: closetDoorGroup,
    wallSide: WallId.SOUTH,
    hingeX: -0.9,
    pivotZ: swing.pivotZ,
    doorWidth: closetSouthZ - closetNorthZ,
    doorHeight: clH,
    hinge: cfg.closetHinge,
    swing: cfg.closetSwing,
    leafColor: 0x9c5a2b,
    knobY: Math.min(34, clH * 0.55),
    openAngleRad,
  });

  const closetDoorTarget = { kind: ContextTargetKind.DOOR, doorId: DoorId.CLOSET };
  const closetFeatureTarget = {
    kind: ContextTargetKind.FEATURE,
    featureId: FeatureId.CLOSET_DOOR,
    label: 'Closet Door',
  };
  closetDoorGroup.traverse((child) => {
    tagContextTarget(child, closetDoorTarget);
    tagFeatureTarget(child, closetFeatureTarget);
  });
  tagContextTarget(closetDoorGroup, closetDoorTarget);
  tagFeatureTarget(closetDoorGroup, closetFeatureTarget);
  southWall.add(closetDoorGroup);

  const peekDirZ = cfg.closetHinge === DoorHinge.LEFT ? -1 : 1;
  const easterEggResult = cfg.closetOpen
    ? addClosetEasterEgg(southWall, {
        closetNorthZ,
        closetSouthZ,
        closetHeight: clH,
        wallT,
        visitor: closetVisitor,
        isNighttime,
        peekDirZ,
        textureProvider,
      })
    : null;

  const bookcaseGroup = addBookcase(southWall, cfg, closetSouthZ);
  return {
    group: southWall,
    swing,
    closetDoorGroup,
    closetDoorController,
    glassBlockGroup,
    bookcaseGroup,
    closetEasterEggGroup: easterEggResult?.group ?? null,
    closetPortal: easterEggResult?.controller ?? null,
  };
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
