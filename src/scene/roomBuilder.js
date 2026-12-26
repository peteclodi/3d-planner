import * as THREE from 'three';
import { ContextTargetKind, DoorId, WallId } from '../domain/enums.js';
import { computeDoorSwingGeometry, formatDecimalFeet } from '../domain/geometryMath.js';
import { disposeObject3D } from './disposeUtils.js';

/**
 * @typedef {Object} DimensionAnchor
 * @property {string} text
 * @property {THREE.Vector3} pos
 */

/**
 * @typedef {Object} RoomBuildResult
 * @property {import('./wallCutawayController.js').WallMeshes} wallMeshes
 * @property {THREE.Group} gridHelper
 * @property {THREE.Line[]} swingObjects
 * @property {DimensionAnchor[]} dimensionAnchors
 */

const BOOK_COLORS = Object.freeze([
  0xef4444, 0x3b82f6, 0x10b981, 0xf59e0b, 0xec4899, 0x8b5cf6, 0xf97316, 0xe5e7eb,
]);

/**
 * Creates a scalloped gingerbread wood trim bar along a wall or valance edge.
 * @param {THREE.Object3D} parent
 * @param {number} length
 * @param {number} height
 * @param {number} depth
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {number} [rotY=0]
 * @param {number} [rotZ=0]
 * @param {number} [color=0x8b4d22]
 * @returns {THREE.Mesh}
 */
function addScallopedTrim(
  parent,
  length,
  height,
  depth,
  x,
  y,
  z,
  rotY = 0,
  rotZ = 0,
  color = 0x8b4d22
) {
  const shape = new THREE.Shape();
  const scallopW = 6;
  const count = Math.max(1, Math.floor(length / scallopW));
  const actualW = length / count;

  shape.moveTo(0, 0);
  shape.lineTo(length, 0);
  shape.lineTo(length, height);
  for (let i = count; i > 0; i--) {
    const xEnd = (i - 1) * actualW;
    const xMid = xEnd + actualW / 2;
    shape.quadraticCurveTo(xMid, height - Math.min(3.2, height * 0.65), xEnd, height);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  geo.rotateX(Math.PI);
  geo.translate(-length / 2, height / 2, -depth / 2);
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.7 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.rotation.set(0, rotY, rotZ);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

/**
 * Creates a sloped wall profile shape matching the West knee wall and ceiling slope.
 * @param {number} width
 * @param {number} ceilingH
 * @param {number} kneeWallH
 * @param {number} slopeRun
 * @returns {THREE.Shape}
 */
function createGableWallShape(width, ceilingH, kneeWallH, slopeRun) {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(width, 0);
  shape.lineTo(width, ceilingH);
  shape.lineTo(slopeRun, ceilingH);
  shape.lineTo(0, kneeWallH);
  shape.closePath();
  return shape;
}

/**
 * Builds and disposes the 3D room architecture (floor, sloped walls, radiator,
 * window, entry door, glass block window, closet door, built-in bookcase, ceiling,
 * 1-ft grid helper, door swing arcs, and dimension label anchors).
 */
/**
 * Creates a wall material using either the natural pine texture or a custom solid paint color.
 * @param {string} colorHex
 * @param {THREE.MeshStandardMaterial} defaultPineMat
 * @param {boolean} isDrywall
 * @returns {THREE.MeshStandardMaterial}
 */
function createWallMaterial(colorHex, defaultPineMat, isDrywall) {
  if (isDrywall) {
    return new THREE.MeshStandardMaterial({
      color: colorHex || '#f1ede6',
      roughness: 0.9,
      side: THREE.DoubleSide,
    });
  }
  if (colorHex) {
    return new THREE.MeshStandardMaterial({
      color: colorHex,
      roughness: 0.82,
      side: THREE.DoubleSide,
    });
  }
  return defaultPineMat;
}

/**
 * Tags a mesh or group with a right-click context menu target descriptor.
 * @param {THREE.Object3D} object
 * @param {Record<string, string>} target
 */
function tagContextTarget(object, target) {
  object.userData.contextTarget = target;
}

export class RoomBuilder {
  /**
   * @param {THREE.Group} roomGroup
   * @param {THREE.Group} helpersGroup
   * @param {import('./textureProvider.js').TextureProvider} textureProvider
   */
  constructor(roomGroup, helpersGroup, textureProvider) {
    this.roomGroup = roomGroup;
    this.helpersGroup = helpersGroup;
    this.textureProvider = textureProvider;
  }

  /**
   * Clears previous room geometry and builds a new room matching `cfg`.
   * @param {import('../domain/roomConfig.js').RoomConfig} cfg
   * @returns {RoomBuildResult}
   */
  build(cfg) {
    this.clearGroups();

    const width = cfg.width;
    const length = cfg.length;
    const ceilingH = cfg.ceilingH;
    const kneeWallH = Math.min(cfg.kneeWallH, ceilingH);
    const slopeRun = Math.min(cfg.slopeRun, width - 4);
    const wallT = 4;

    const pineMat = new THREE.MeshStandardMaterial({
      map: this.textureProvider.getPineTexture(),
      roughness: 0.68,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    const northWallMat = createWallMaterial(cfg.northWallColor, pineMat, false);
    const southWallMat = createWallMaterial(cfg.southWallColor, pineMat, true);
    const eastWallMat = createWallMaterial(cfg.eastWallColor, pineMat, false);
    const westWallMat = createWallMaterial(cfg.westWallColor, pineMat, false);
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x7c441c, roughness: 0.65 });
    const whiteTrimMat = new THREE.MeshStandardMaterial({ color: 0xf3f4f6, roughness: 0.55 });

    // 1. Floor
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(width, 2, length),
      new THREE.MeshStandardMaterial({
        map: this.textureProvider.getCarpetTexture(),
        roughness: 0.95,
      })
    );
    floor.position.set(width / 2, -1, length / 2);
    floor.receiveShadow = true;
    this.roomGroup.add(floor);

    const gridHelper = this.buildFloorGrid(width, length);
    this.helpersGroup.add(gridHelper);

    /** @type {THREE.Line[]} */
    const swingObjects = [];

    // 2. North Exterior Wall (Z = 0)
    const slopeLen = Math.hypot(slopeRun, ceilingH - kneeWallH);
    const slopeAng = Math.atan2(ceilingH - kneeWallH, slopeRun);
    const northWall = this.buildNorthWall(
      cfg,
      width,
      ceilingH,
      kneeWallH,
      slopeRun,
      slopeLen,
      slopeAng,
      wallT,
      northWallMat,
      trimMat
    );
    tagContextTarget(northWall, { kind: ContextTargetKind.WALL, wallId: WallId.NORTH });
    this.roomGroup.add(northWall);

    // 3. South Drywall Wall (Z = length)
    const southWall = this.buildSouthWall(
      width,
      length,
      ceilingH,
      kneeWallH,
      slopeRun,
      wallT,
      southWallMat,
      whiteTrimMat
    );
    tagContextTarget(southWall, { kind: ContextTargetKind.WALL, wallId: WallId.SOUTH });
    this.roomGroup.add(southWall);

    // 4. East Door Wall (X = width)
    const eastResult = this.buildEastWall(
      cfg,
      width,
      length,
      ceilingH,
      wallT,
      eastWallMat,
      trimMat
    );
    this.roomGroup.add(eastResult.group);
    swingObjects.push(
      this.addSwingArc(
        width,
        eastResult.swing.pivotZ,
        cfg.doorWidth,
        eastResult.swing.startAngle,
        eastResult.swing.endAngle,
        0x38bdf8
      )
    );

    // 5. West Bookcase / Closet Knee Wall (X = 0)
    const westResult = this.buildWestWall(cfg, length, kneeWallH, wallT, westWallMat, trimMat);
    this.roomGroup.add(westResult.group);
    swingObjects.push(
      this.addSwingArc(
        0,
        westResult.swing.pivotZ,
        cfg.closetWidth,
        westResult.swing.startAngle,
        westResult.swing.endAngle,
        0xfbbf24
      )
    );

    // 6. Ceiling (flat East + sloped West)
    const { flatCeil, slopeCeil } = this.buildCeiling(
      width,
      length,
      ceilingH,
      kneeWallH,
      slopeRun,
      slopeLen,
      slopeAng
    );
    this.roomGroup.add(flatCeil, slopeCeil);

    /** @type {DimensionAnchor[]} */
    const dimensionAnchors = [
      {
        text: `Width: ${formatDecimalFeet(width)} (${width}")`,
        pos: new THREE.Vector3(width / 2, 2, length + 12),
      },
      {
        text: `Length: ${formatDecimalFeet(length)} (${length}")`,
        pos: new THREE.Vector3(width + 14, 2, length / 2),
      },
      {
        text: `Knee Wall: ${formatDecimalFeet(kneeWallH)}`,
        pos: new THREE.Vector3(-8, kneeWallH / 2, length / 2),
      },
      {
        text: `Ceiling: ${formatDecimalFeet(ceilingH)}`,
        pos: new THREE.Vector3(width - 6, ceilingH + 6, 8),
      },
    ];

    return {
      wallMeshes: {
        north: northWall,
        south: southWall,
        east: eastResult.group,
        west: westResult.group,
        ceiling: flatCeil,
        slope: slopeCeil,
      },
      gridHelper,
      swingObjects,
      dimensionAnchors,
    };
  }

  /**
   * @private
   */
  clearGroups() {
    const shared = this.textureProvider.getSharedTextures();
    while (this.roomGroup.children.length > 0) {
      const child = this.roomGroup.children[0];
      disposeObject3D(child, shared);
      this.roomGroup.remove(child);
    }
    while (this.helpersGroup.children.length > 0) {
      const child = this.helpersGroup.children[0];
      disposeObject3D(child, shared);
      this.helpersGroup.remove(child);
    }
  }

  /**
   * @private
   * @param {number} width
   * @param {number} length
   * @returns {THREE.Group}
   */
  buildFloorGrid(width, length) {
    const gridGroup = new THREE.Group();
    const gridMat = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.22,
    });
    for (let gx = 0; gx <= width; gx += 12) {
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(gx, 0.2, 0),
        new THREE.Vector3(gx, 0.2, length),
      ]);
      gridGroup.add(new THREE.Line(geo, gridMat));
    }
    for (let gz = 0; gz <= length; gz += 12) {
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0.2, gz),
        new THREE.Vector3(width, 0.2, gz),
      ]);
      gridGroup.add(new THREE.Line(geo, gridMat));
    }
    return gridGroup;
  }

  /**
   * @private
   * @param {number} x
   * @param {number} z
   * @param {number} radius
   * @param {number} startAngle
   * @param {number} endAngle
   * @param {number} color
   * @returns {THREE.Line}
   */
  addSwingArc(x, z, radius, startAngle, endAngle, color) {
    const curve = new THREE.EllipseCurve(0, 0, radius, radius, startAngle, endAngle, false, 0);
    const points = curve.getPoints(24);
    const pts = points.map((p) => new THREE.Vector3(p.x, 0.35, p.y));
    pts.push(new THREE.Vector3(0, 0.35, 0));
    pts.push(pts[0].clone());
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.85 });
    const line = new THREE.Line(geo, mat);
    line.position.set(x, 0, z);
    this.helpersGroup.add(line);
    return line;
  }

  /**
   * @private
   * @param {import('../domain/roomConfig.js').RoomConfig} cfg
   * @param {number} width
   * @param {number} ceilingH
   * @param {number} kneeWallH
   * @param {number} slopeRun
   * @param {number} slopeLen
   * @param {number} slopeAng
   * @param {number} wallT
   * @param {THREE.MeshStandardMaterial} pineMat
   * @param {THREE.MeshStandardMaterial} trimMat
   * @returns {THREE.Mesh}
   */
  buildNorthWall(
    cfg,
    width,
    ceilingH,
    kneeWallH,
    slopeRun,
    slopeLen,
    slopeAng,
    wallT,
    pineMat,
    trimMat
  ) {
    const shape = createGableWallShape(width, ceilingH, kneeWallH, slopeRun);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: wallT, bevelEnabled: false });
    geo.translate(0, 0, -wallT);
    const wall = new THREE.Mesh(geo, pineMat);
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

    // Baseboard radiator + louver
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

    // North window & blinds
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

    return wall;
  }

  /**
   * @private
   * @param {number} width
   * @param {number} length
   * @param {number} ceilingH
   * @param {number} kneeWallH
   * @param {number} slopeRun
   * @param {number} wallT
   * @param {THREE.MeshStandardMaterial} drywallMat
   * @param {THREE.MeshStandardMaterial} whiteTrimMat
   * @returns {THREE.Mesh}
   */
  buildSouthWall(width, length, ceilingH, kneeWallH, slopeRun, wallT, drywallMat, whiteTrimMat) {
    const shape = createGableWallShape(width, ceilingH, kneeWallH, slopeRun);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: wallT, bevelEnabled: false });
    geo.translate(0, 0, length);
    const wall = new THREE.Mesh(geo, drywallMat);
    wall.receiveShadow = true;

    const base = new THREE.Mesh(new THREE.BoxGeometry(width, 3.5, 0.8), whiteTrimMat);
    base.position.set(width / 2, 1.75, length - 0.4);
    wall.add(base);
    return wall;
  }

  /**
   * @private
   * @param {import('../domain/roomConfig.js').RoomConfig} cfg
   * @param {number} width
   * @param {number} length
   * @param {number} ceilingH
   * @param {number} wallT
   * @param {THREE.MeshStandardMaterial} wallMat
   * @param {THREE.MeshStandardMaterial} trimMat
   * @returns {{ group: THREE.Group, swing: import('../domain/geometryMath.js').DoorSwingGeometry }}
   */
  buildEastWall(cfg, width, length, ceilingH, wallT, wallMat, trimMat) {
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
   * @private
   * @param {import('../domain/roomConfig.js').RoomConfig} cfg
   * @param {number} length
   * @param {number} kneeWallH
   * @param {number} wallT
   * @param {THREE.MeshStandardMaterial} wallMat
   * @param {THREE.MeshStandardMaterial} trimMat
   * @returns {{ group: THREE.Group, swing: import('../domain/geometryMath.js').DoorSwingGeometry }}
   */
  buildWestWall(cfg, length, kneeWallH, wallT, wallMat, trimMat) {
    const westWall = new THREE.Group();
    const panel = new THREE.Mesh(new THREE.BoxGeometry(wallT, kneeWallH, length), wallMat);
    panel.position.set(-wallT / 2, kneeWallH / 2, length / 2);
    panel.receiveShadow = true;
    tagContextTarget(panel, { kind: ContextTargetKind.WALL, wallId: WallId.WEST });
    westWall.add(panel);

    addScallopedTrim(westWall, length, 4, 1, 0.5, kneeWallH - 2, length / 2, -Math.PI / 2, 0);

    // Glass block window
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
        map: this.textureProvider.getGlassBlockTexture(),
        roughness: 0.25,
        metalness: 0.1,
      })
    );
    gbPane.position.set(0.6, gbY, gbCenterZ);
    westWall.add(gbPane);

    const gbSill = new THREE.Mesh(new THREE.BoxGeometry(4.5, 1.5, cfg.gbWidth + 6), trimMat);
    gbSill.position.set(1.8, cfg.gbSill - 0.5, gbCenterZ);
    westWall.add(gbSill);

    // Closet door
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

    // Built-in bookcase
    this.addBookcase(westWall, cfg, closetSouthZ);

    return { group: westWall, swing };
  }

  /**
   * @private
   * @param {THREE.Group} westWall
   * @param {import('../domain/roomConfig.js').RoomConfig} cfg
   * @param {number} closetSouthZ
   */
  addBookcase(westWall, cfg, closetSouthZ) {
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
    const topBar = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 2.5, cfg.bookcaseWidth + 6),
      bcFrameMat
    );
    topBar.position.set(1.1, cfg.bookcaseSill + cfg.bookcaseHeight + 1, bcCenterZ);
    westWall.add(topBar);

    const botBar = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 2.5, cfg.bookcaseWidth + 6),
      bcFrameMat
    );
    botBar.position.set(1.1, cfg.bookcaseSill - 1, bcCenterZ);
    westWall.add(botBar);

    const sideS = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, cfg.bookcaseHeight + 4, 2.8),
      bcFrameMat
    );
    sideS.position.set(1.1, bcY, bcSouthZ + 1.2);
    westWall.add(sideS);

    const sideN = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, cfg.bookcaseHeight + 4, 2.8),
      bcFrameMat
    );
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

  /**
   * @private
   * @param {number} width
   * @param {number} length
   * @param {number} ceilingH
   * @param {number} kneeWallH
   * @param {number} slopeRun
   * @param {number} slopeLen
   * @param {number} slopeAng
   * @returns {{ flatCeil: THREE.Mesh, slopeCeil: THREE.Mesh }}
   */
  buildCeiling(width, length, ceilingH, kneeWallH, slopeRun, slopeLen, slopeAng) {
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
}
