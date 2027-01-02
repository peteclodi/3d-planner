import * as THREE from 'three';
import { DEFAULT_ROOM_ARCHITECTURAL_CONFIG } from '../domain/architecturalCatalog.js';
import {
  ClosetVisitor,
  ContextTargetKind,
  DoorHinge,
  DoorId,
  DoorPanelStyle,
  DoorStyle,
  FeatureId,
  TrimProfile,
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
import { getSharedGeometryPool } from './parametricFurnitureBuilders.js';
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
 * Adds a pooled unit-box mesh to `parent`.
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
function addPooledWallBox(parent, sx, sy, sz, x, y, z, mat) {
  const mesh = new THREE.Mesh(getSharedGeometryPool().box, mat);
  mesh.scale.set(Math.max(0.08, sx), Math.max(0.08, sy), Math.max(0.08, sz));
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

/**
 * Adds a 3-piece hollow door jamb/casing frame spanning the wall thickness,
 * parameterized by `casingProfile` (`FLAT`, `SHAKER`, `COLONIAL`, `CROWN`).
 * @param {THREE.Group} doorGroup
 * @param {number} centerX
 * @param {number} zNorth
 * @param {number} zSouth
 * @param {number} doorHeight
 * @param {number} wallT
 * @param {THREE.MeshStandardMaterial} trimMat
 * @param {import('../domain/enums.js').TrimProfileValue} [casingProfile]
 */
function addHollowDoorFrame(
  doorGroup,
  centerX,
  zNorth,
  zSouth,
  doorHeight,
  wallT,
  trimMat,
  casingProfile = TrimProfile.COLONIAL
) {
  const frameDepth = wallT + 1.4;
  const casingW =
    casingProfile === TrimProfile.FLAT ? 1.8 : casingProfile === TrimProfile.CROWN ? 2.8 : 2.4;
  const width = Math.max(1, zSouth - zNorth);
  const centerZ = (zNorth + zSouth) / 2;

  const header = new THREE.Mesh(
    new THREE.BoxGeometry(frameDepth, casingW, width + casingW * 2),
    trimMat
  );
  header.position.set(centerX, doorHeight + casingW / 2, centerZ);
  doorGroup.add(header);

  if (casingProfile === TrimProfile.CROWN || casingProfile === TrimProfile.COLONIAL) {
    const capH = casingProfile === TrimProfile.CROWN ? 1.4 : 0.8;
    addPooledWallBox(
      doorGroup,
      frameDepth + 0.8,
      capH,
      width + casingW * 2 + 2.2,
      centerX,
      doorHeight + casingW + capH * 0.5,
      centerZ,
      trimMat
    );
  }

  const northJamb = new THREE.Mesh(new THREE.BoxGeometry(frameDepth, doorHeight, casingW), trimMat);
  northJamb.position.set(centerX, doorHeight / 2, zNorth - casingW / 2);
  doorGroup.add(northJamb);

  const southJamb = new THREE.Mesh(new THREE.BoxGeometry(frameDepth, doorHeight, casingW), trimMat);
  southJamb.position.set(centerX, doorHeight / 2, zSouth + casingW / 2);
  doorGroup.add(southJamb);
}

/**
 * Adds decorative door panel moldings (`FLUSH`, `TWO_PANEL`, `FOUR_PANEL`, `SIX_PANEL`, `FRENCH_GRID`)
 * onto a door leaf centered at `(0, centerY, centerZ)` inside `pivot`.
 * @param {THREE.Group} pivot
 * @param {import('../domain/enums.js').DoorPanelStyleValue} panelStyle
 * @param {number} doorWidth
 * @param {number} doorHeight
 * @param {number} centerZ
 * @param {number} leafColor
 */
function addDoorLeafPanelDetails(pivot, panelStyle, doorWidth, doorHeight, centerZ, leafColor) {
  if (panelStyle === DoorPanelStyle.FLUSH) {
    return;
  }
  const panelColor = new THREE.Color(leafColor).multiplyScalar(0.84);
  const panelMat = new THREE.MeshStandardMaterial({ color: panelColor, roughness: 0.62 });

  if (panelStyle === DoorPanelStyle.FRENCH_GRID) {
    const liteW = Math.max(6, doorWidth - 7);
    const liteH = Math.max(12, doorHeight * 0.62);
    const liteY = doorHeight * 0.58;
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0xdbeafe,
      emissive: 0x93c5fd,
      emissiveIntensity: 0.12,
      roughness: 0.2,
      transparent: true,
      opacity: 0.55,
    });
    addPooledWallBox(pivot, 2.05, liteH, liteW, 0, liteY, centerZ, glassMat);
    addPooledWallBox(pivot, 2.2, liteH, 0.7, 0, liteY, centerZ, panelMat);
    addPooledWallBox(pivot, 2.2, 0.7, liteW, 0, liteY - liteH * 0.18, centerZ, panelMat);
    addPooledWallBox(pivot, 2.2, 0.7, liteW, 0, liteY + liteH * 0.18, centerZ, panelMat);
    return;
  }

  const cols = panelStyle === DoorPanelStyle.TWO_PANEL ? 1 : 2;
  const rows = panelStyle === DoorPanelStyle.SIX_PANEL ? 3 : 2;
  const innerW = Math.max(4, doorWidth - 6.5);
  const innerH = Math.max(10, doorHeight - 11);
  const cellW = innerW / cols;
  const cellH = innerH / rows;

  for (let r = 0; r < rows; r += 1) {
    const py = 5.5 + cellH * (r + 0.5);
    for (let c = 0; c < cols; c += 1) {
      const pz = centerZ - innerW * 0.5 + cellW * (c + 0.5);
      addPooledWallBox(
        pivot,
        2.05,
        Math.max(2, cellH - 2.6),
        Math.max(2, cellW - 2.0),
        0,
        py,
        pz,
        panelMat
      );
    }
  }
}

/**
 * Builds a hinged or styled door leaf (`SINGLE`, `DOUBLE`, `BIFOLD`, `POCKET`, `BARN`, `ARCHWAY`)
 * keeping `pivot` as the primary `THREE.Group` child of `doorGroup`.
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
 * @param {import('../domain/enums.js').DoorStyleValue} [params.doorStyle]
 * @param {import('../domain/enums.js').DoorPanelStyleValue} [params.panelStyle]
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
  doorStyle = DoorStyle.SINGLE,
  panelStyle = DoorPanelStyle.SIX_PANEL,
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
  pivot.userData.doorStyle = doorStyle;
  pivot.userData.panelStyle = panelStyle;

  if (doorStyle === DoorStyle.ARCHWAY) {
    doorGroup.add(pivot);
    return {
      setOpenAngle(angleRad) {
        pivot.rotation.y = leafDir * targetSignX * angleRad;
      },
    };
  }

  if (doorStyle === DoorStyle.BARN) {
    const trackMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.7,
      roughness: 0.35,
    });
    addPooledWallBox(
      doorGroup,
      1.1,
      1.5,
      doorWidth * 1.85,
      hingeX + (isXMaxWall ? -1.5 : 1.5),
      doorHeight + 4.2,
      pivotZ + leafDir * (doorWidth * 0.5),
      trackMat
    );
  }

  const leafCenterZ = leafDir * (doorWidth / 2);
  const leaf = new THREE.Mesh(
    new THREE.BoxGeometry(1.8, doorHeight - 0.5, doorWidth - 0.4),
    new THREE.MeshStandardMaterial({ color: leafColor, roughness: 0.65 })
  );
  leaf.position.set(0, (doorHeight - 0.5) / 2, leafCenterZ);
  leaf.castShadow = true;
  pivot.add(leaf);

  if (doorStyle === DoorStyle.DOUBLE || doorStyle === DoorStyle.BIFOLD) {
    const seamMat = new THREE.MeshStandardMaterial({ color: 0x29170b, roughness: 0.8 });
    addPooledWallBox(
      pivot,
      2.0,
      doorHeight - 0.6,
      0.45,
      0,
      (doorHeight - 0.5) / 2,
      leafCenterZ,
      seamMat
    );
  }

  addDoorLeafPanelDetails(pivot, panelStyle, doorWidth, doorHeight, leafCenterZ, leafColor);

  const knobMat = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    metalness: 0.7,
    roughness: 0.3,
  });
  const knobZ =
    doorStyle === DoorStyle.DOUBLE
      ? leafCenterZ + leafDir * 1.8
      : leafDir * Math.max(3, doorWidth - 3.5);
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
 * @param {import('../domain/architecturalCatalog.js').RoomArchitecturalConfig} [params.archConfig]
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
  archConfig = DEFAULT_ROOM_ARCHITECTURAL_CONFIG,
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
    trimMat,
    archConfig.windows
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
 * Builds the East drywall gable wall (Z=length, light blue) and parametric baseboard/crown/wainscot trim.
 * @param {Object} params
 * @param {number} params.width
 * @param {number} params.length
 * @param {number} params.ceilingH
 * @param {number} params.kneeWallH
 * @param {number} params.slopeRun
 * @param {number} params.wallT
 * @param {THREE.MeshStandardMaterial} params.drywallMat
 * @param {THREE.MeshStandardMaterial} params.whiteTrimMat
 * @param {import('../domain/architecturalCatalog.js').RoomArchitecturalConfig} [params.archConfig]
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
  archConfig = DEFAULT_ROOM_ARCHITECTURAL_CONFIG,
}) {
  const shape = createGableWallShape(width, ceilingH, kneeWallH, slopeRun);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: wallT, bevelEnabled: false });
  normalizeExtrudeWallUVs(geo, width, ceilingH);
  geo.translate(0, 0, length);
  const wall = new THREE.Mesh(geo, drywallMat);
  wall.receiveShadow = true;

  const bbH = clamp(archConfig.trim?.baseboardHeightIn ?? 4.5, 2, 10);
  const base = new THREE.Mesh(new THREE.BoxGeometry(width, bbH, 0.8), whiteTrimMat);
  base.position.set(width / 2, bbH / 2, length - 0.4);
  wall.add(base);

  if (archConfig.trim?.wainscotingEnabled) {
    const chairY = Math.min(36, kneeWallH - 4);
    addPooledWallBox(wall, width, 2.0, 1.0, width / 2, chairY, length - 0.5, whiteTrimMat);
  }
  if (archConfig.trim?.crownMoldingEnabled && width - slopeRun > 4) {
    const flatSpan = width - slopeRun;
    addPooledWallBox(
      wall,
      flatSpan,
      3.0,
      1.6,
      slopeRun + flatSpan * 0.5,
      ceilingH - 1.5,
      length - 0.8,
      whiteTrimMat
    );
  }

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
 * @param {import('../domain/architecturalCatalog.js').RoomArchitecturalConfig} [params.archConfig]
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
  archConfig = DEFAULT_ROOM_ARCHITECTURAL_CONFIG,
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
  if (archConfig.trim?.crownMoldingEnabled) {
    addPooledWallBox(northWall, 1.6, 3.0, length, width - 0.8, ceilingH - 1.5, length / 2, trimMat);
  }
  if (archConfig.trim?.wainscotingEnabled && doorNorthZ > 4) {
    addPooledWallBox(northWall, 1.0, 2.0, doorNorthZ, width - 0.5, 34, doorNorthZ * 0.5, trimMat);
  }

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
    trimMat,
    archConfig.doors?.casingProfile ?? TrimProfile.COLONIAL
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
    doorStyle: archConfig.doors?.entryDoorStyle ?? DoorStyle.SINGLE,
    panelStyle: archConfig.doors?.entryPanelStyle ?? DoorPanelStyle.SIX_PANEL,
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
 * Computes clamped doorway and glass-block cutout bounds along the South knee wall.
 * @param {import('../domain/roomConfig.js').RoomConfig} cfg
 * @param {number} length
 * @param {number} kneeWallH
 */
function computeSouthWallCutouts(cfg, length, kneeWallH) {
  const closetSouthZ = clamp(
    length - cfg.gbFromSouth - cfg.gbWidth - cfg.closetGapFromGB,
    2,
    length - 0.5
  );
  const closetNorthZ = clamp(closetSouthZ - cfg.closetWidth, 0.5, closetSouthZ - 1);
  const clH = clamp(Math.min(cfg.closetHeight, kneeWallH - 2), 12, kneeWallH - 1);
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
  return {
    closetNorthZ,
    closetSouthZ,
    clH,
    gbMinZ,
    gbMaxZ,
    gbMinY,
    gbMaxY,
    hasValidGbHole,
  };
}

/**
 * Resolves architectural door style, panel style, casing profile, and monster toggle for the closet door.
 * @param {import('../domain/architecturalCatalog.js').RoomArchitecturalConfig} archConfig
 */
function resolveClosetArchOptions(archConfig) {
  const doors = archConfig.doors;
  return {
    casingProfile: doors ? doors.casingProfile : TrimProfile.COLONIAL,
    doorStyle: doors ? doors.closetDoorStyle : DoorStyle.SINGLE,
    panelStyle: doors ? doors.closetPanelStyle : DoorPanelStyle.TWO_PANEL,
    easterEggEnabled: doors ? doors.closetEasterEggEnabled !== false : true,
  };
}

/**
 * Builds the South knee wall (X=0) with real glass block window hole and closet doorway cutout,
 * normalized pine paneling UVs, hinged closet door, optional closet-monster easter egg, and built-in bookcase.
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
 * @param {import('../domain/architecturalCatalog.js').RoomArchitecturalConfig} [params.archConfig]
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
  archConfig = DEFAULT_ROOM_ARCHITECTURAL_CONFIG,
}) {
  const southWall = new THREE.Group();
  const cuts = computeSouthWallCutouts(cfg, length, kneeWallH);
  const closetArch = resolveClosetArchOptions(archConfig);
  const wallShape = createWallShapeWithDoorway(
    length,
    kneeWallH,
    cuts.closetNorthZ,
    cuts.closetSouthZ,
    cuts.clH
  );

  if (cuts.hasValidGbHole) {
    addRectangularHole(wallShape, cuts.gbMinZ, cuts.gbMinY, cuts.gbMaxZ, cuts.gbMaxY);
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
    { minZ: cuts.gbMinZ, maxZ: cuts.gbMaxZ, minY: cuts.gbMinY, maxY: cuts.gbMaxY },
    trimMat,
    textureProvider
  );

  const swing = computeDoorSwingGeometry({
    wallSide: WallId.SOUTH,
    zSouth: cuts.closetSouthZ,
    zNorth: cuts.closetNorthZ,
    hinge: cfg.closetHinge,
    swing: cfg.closetSwing,
    knobInset: 3,
  });

  const closetDoorGroup = new THREE.Group();
  addHollowDoorFrame(
    closetDoorGroup,
    -wallT / 2 + 0.1,
    cuts.closetNorthZ,
    cuts.closetSouthZ,
    cuts.clH,
    wallT,
    trimMat,
    closetArch.casingProfile
  );
  const closetDoorController = addHingedDoorLeaf({
    doorGroup: closetDoorGroup,
    wallSide: WallId.SOUTH,
    hingeX: -0.9,
    pivotZ: swing.pivotZ,
    doorWidth: cuts.closetSouthZ - cuts.closetNorthZ,
    doorHeight: cuts.clH,
    hinge: cfg.closetHinge,
    swing: cfg.closetSwing,
    leafColor: 0x9c5a2b,
    knobY: Math.min(34, cuts.clH * 0.55),
    openAngleRad,
    doorStyle: closetArch.doorStyle,
    panelStyle: closetArch.panelStyle,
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
  const easterEggResult =
    cfg.closetOpen && closetArch.easterEggEnabled
      ? addClosetEasterEgg(southWall, {
          closetNorthZ: cuts.closetNorthZ,
          closetSouthZ: cuts.closetSouthZ,
          closetHeight: cuts.clH,
          wallT,
          visitor: closetVisitor,
          isNighttime,
          peekDirZ,
          textureProvider,
        })
      : null;

  const bookcaseGroup = addBookcase(southWall, cfg, cuts.closetSouthZ, archConfig.bookcase);
  return {
    group: southWall,
    swing,
    closetDoorGroup,
    closetDoorController,
    glassBlockGroup,
    bookcaseGroup,
    closetEasterEggGroup: easterEggResult ? easterEggResult.group : null,
    closetPortal: easterEggResult ? easterEggResult.controller : null,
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
