import * as THREE from 'three';
import { sanitizeRoomArchitecturalConfig } from '../domain/architecturalCatalog.js';
import { ClosetVisitor, FeatureId, WallId } from '../domain/enums.js';
import { clamp, computeRoomDoorOpenAngles, formatDecimalFeet } from '../domain/geometryMath.js';
import { computePolygonBounds, computeWallSegmentGeometry } from '../domain/roomPolygonMath.js';
import { isNonRectangularPolygon } from '../state/houseStore.js';
import { createMountedWallFeatureMesh } from './builtinBuilders.js';
import { disposeObject3D } from './disposeUtils.js';
import { normalizeExtrudedFloorUVs } from './materialProvider.js';
import { addSwingArc, buildFloorGrid, createWallMaterial } from './roomHelpersBuilder.js';
import {
  buildCeiling,
  buildEastWall,
  buildNorthWall,
  buildSouthWall,
  buildWestWall,
} from './wallBuilders.js';

/**
 * Extracts and sanitizes `RoomArchitecturalConfig` from a `RoomModelV2` (if present).
 * @param {import('../domain/houseModel.js').RoomModelV2 | null} roomV2
 * @returns {import('../domain/architecturalCatalog.js').RoomArchitecturalConfig}
 */
function resolveArchConfig(roomV2) {
  const fromCeiling = /** @type {Record<string, unknown> | undefined} */ (
    /** @type {unknown} */ (roomV2?.ceilingProfile)
  )?.architecturalConfig;
  return sanitizeRoomArchitecturalConfig(roomV2?.architecturalConfig ?? fromCeiling);
}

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
 * @property {Map<string, THREE.Object3D>} featureGroups
 * @property {THREE.Group | null} closetEasterEggGroup
 * @property {import('./closetEasterEggBuilder.js').ClosetPortalController | null} closetPortal
 * @property {THREE.Group} wallClockGroup
 * @property {import('./wallClockBuilder.js').WallClockController | null} wallClock
 * @property {{ entry: import('./wallBuilders.js').DoorLeafController, closet: import('./wallBuilders.js').DoorLeafController }} doorControllers
 */

/**
 * Coordinates construction and disposal of the 3D room architecture by
 * delegating wall, built-in, and helper geometry to focused builder modules.
 */
export class RoomBuilder {
  /**
   * @param {THREE.Group} roomGroup
   * @param {THREE.Group} helpersGroup
   * @param {import('./textureProvider.js').TextureProvider} textureProvider
   * @param {import('./materialProvider.js').MaterialProvider | null} [materialProvider=null]
   */
  constructor(roomGroup, helpersGroup, textureProvider, materialProvider = null) {
    this.roomGroup = roomGroup;
    this.helpersGroup = helpersGroup;
    this.textureProvider = textureProvider;
    this.materialProvider = materialProvider;
  }

  /**
   * Clears previous room geometry and builds a new room matching `cfg` (or an N-gon polygon
   * room when `polygonRoom` has non-rectangular `perimeter.vertices`).
   * @param {import('../domain/roomConfig.js').RoomConfig} cfg
   * @param {import('../domain/enums.js').ClosetVisitorValue} [closetVisitor]
   * @param {boolean} [isNighttime]
   * @param {ReadonlyArray<import('../domain/furnitureCatalog.js').FurnitureItem>} [furnitureItems]
   * @param {import('../domain/houseModel.js').RoomModelV2 | null} [polygonRoom]
   * @returns {RoomBuildResult}
   */
  build(
    cfg,
    closetVisitor = ClosetVisitor.SULLEY,
    isNighttime = false,
    furnitureItems = [],
    polygonRoom = null
  ) {
    if (polygonRoom && isNonRectangularPolygon(polygonRoom.perimeter?.vertices)) {
      return this.buildPolygonRoom(cfg, polygonRoom);
    }
    this.clearGroups();
    const archConfig = resolveArchConfig(polygonRoom);
    const effectiveNightMonster = isNighttime && archConfig.doors.closetEasterEggEnabled !== false;
    const doorAngles = computeRoomDoorOpenAngles(cfg, furnitureItems, effectiveNightMonster);

    const width = cfg.width;
    const length = cfg.length;
    const ceilingH = cfg.ceilingH;
    const kneeWallH = Math.min(cfg.kneeWallH, ceilingH);
    const slopeRun = Math.min(cfg.slopeRun, width - 4);
    const wallT = 4;
    const slopeLen = Math.hypot(slopeRun, ceilingH - kneeWallH);
    const slopeAng = Math.atan2(ceilingH - kneeWallH, slopeRun);

    const pineMat = new THREE.MeshStandardMaterial({
      map: this.textureProvider.getPineTexture(),
      roughness: 0.68,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    const northWallMat = this.resolveRectWallMaterial(
      polygonRoom,
      WallId.NORTH,
      cfg.northWallColor,
      length,
      ceilingH,
      pineMat,
      false
    );
    const southWallMat = this.resolveRectWallMaterial(
      polygonRoom,
      WallId.SOUTH,
      cfg.southWallColor,
      length,
      kneeWallH,
      pineMat,
      false
    );
    const eastWallMat = this.resolveRectWallMaterial(
      polygonRoom,
      WallId.EAST,
      cfg.eastWallColor,
      width,
      ceilingH,
      pineMat,
      true
    );
    const westWallMat = this.resolveRectWallMaterial(
      polygonRoom,
      WallId.WEST,
      cfg.westWallColor,
      width,
      ceilingH,
      pineMat,
      false
    );
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x7c441c, roughness: 0.65 });
    const whiteTrimMat = new THREE.MeshStandardMaterial({ color: 0xf3f4f6, roughness: 0.55 });
    const rectFloorMat = this.resolveRectFloorMaterial(width, length, polygonRoom);

    const floor = new THREE.Mesh(new THREE.BoxGeometry(width, 2, length), rectFloorMat);
    floor.position.set(width / 2, -1, length / 2);
    floor.receiveShadow = true;
    this.roomGroup.add(floor);

    const gridHelper = buildFloorGrid(width, length);
    this.helpersGroup.add(gridHelper);

    const westResult = buildWestWall({
      cfg,
      width,
      ceilingH,
      kneeWallH,
      slopeRun,
      slopeLen,
      slopeAng,
      wallT,
      wallMat: westWallMat,
      trimMat,
      textureProvider: this.textureProvider,
      archConfig,
    });
    this.roomGroup.add(westResult.wall);

    const eastWall = buildEastWall({
      width,
      length,
      ceilingH,
      kneeWallH,
      slopeRun,
      wallT,
      drywallMat: eastWallMat,
      whiteTrimMat,
      archConfig,
    });
    this.roomGroup.add(eastWall);

    const northResult = buildNorthWall({
      cfg,
      width,
      length,
      ceilingH,
      wallT,
      wallMat: northWallMat,
      trimMat,
      openAngleRad: doorAngles.entryAngleRad,
      archConfig,
    });
    this.roomGroup.add(northResult.group);

    const southResult = buildSouthWall({
      cfg,
      length,
      kneeWallH,
      wallT,
      wallMat: southWallMat,
      trimMat,
      textureProvider: this.textureProvider,
      closetVisitor,
      isNighttime,
      openAngleRad: doorAngles.closetAngleRad,
      archConfig,
    });
    this.roomGroup.add(southResult.group);
    this.attachRectangularSegmentFeatures(polygonRoom, width, length, ceilingH, kneeWallH, trimMat);

    const swingObjects = [
      addSwingArc(
        this.helpersGroup,
        width,
        northResult.swing.pivotZ,
        cfg.doorWidth,
        northResult.swing.startAngle,
        northResult.swing.endAngle,
        0x38bdf8
      ),
      addSwingArc(
        this.helpersGroup,
        0,
        southResult.swing.pivotZ,
        cfg.closetWidth,
        southResult.swing.startAngle,
        southResult.swing.endAngle,
        0xfbbf24
      ),
    ];

    const { flatCeil, slopeCeil } = buildCeiling({
      width,
      length,
      ceilingH,
      kneeWallH,
      slopeRun,
      slopeLen,
      slopeAng,
    });
    this.roomGroup.add(flatCeil, slopeCeil);

    const closetSouthZ = length - cfg.gbFromSouth - cfg.gbWidth - cfg.closetGapFromGB;
    const closetCenterZ = closetSouthZ - cfg.closetWidth / 2;
    const entryCenterZ = length - cfg.doorFromSouth - cfg.doorWidth / 2;
    const closetLabelY = Math.min(cfg.closetHeight, kneeWallH - 2) + 5;
    const entryLabelY = Math.min(cfg.doorHeight, ceilingH - 2) + 5;

    /** @type {Map<string, THREE.Object3D>} */
    const featureGroups = new Map();
    featureGroups.set(FeatureId.ENTRY_DOOR, northResult.entryDoorGroup);
    featureGroups.set(FeatureId.CLOSET_DOOR, southResult.closetDoorGroup);
    featureGroups.set(FeatureId.GLASS_BLOCK, southResult.glassBlockGroup);
    featureGroups.set(FeatureId.WEST_WINDOW, westResult.westWindowGroup);
    featureGroups.set(FeatureId.BOOKCASE, southResult.bookcaseGroup);
    featureGroups.set(FeatureId.RADIATOR, westResult.radiatorGroup);
    featureGroups.set(FeatureId.WALL_NORTH, northResult.group);
    featureGroups.set(FeatureId.WALL_SOUTH, southResult.group);
    featureGroups.set(FeatureId.WALL_EAST, eastWall);
    featureGroups.set(FeatureId.WALL_WEST, westResult.wall);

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
      {
        text: 'Closet Door',
        pos: new THREE.Vector3(2, closetLabelY, closetCenterZ),
      },
      {
        text: 'Entry Door',
        pos: new THREE.Vector3(width - 2, entryLabelY, entryCenterZ),
      },
    ];

    return {
      wallMeshes: {
        north: northResult.group,
        south: southResult.group,
        east: eastWall,
        west: westResult.wall,
        ceiling: flatCeil,
        slope: slopeCeil,
      },
      gridHelper,
      swingObjects,
      dimensionAnchors,
      featureGroups,
      closetEasterEggGroup: southResult.closetEasterEggGroup,
      closetPortal: southResult.closetPortal,
      wallClockGroup: westResult.wallClockGroup,
      wallClock: westResult.wallClock,
      doorControllers: {
        entry: northResult.entryDoorController,
        closet: southResult.closetDoorController,
      },
    };
  }

  /**
   * Builds an exact N-gon polygon room (for example, a 6-corner L-shaped room or bay alcove)
   * with extruded polygon floor slab, per-segment full-height walls + baseboards, polygon ceiling,
   * and dimension anchors.
   * @private
   * @param {import('../domain/roomConfig.js').RoomConfig} cfg
   * @param {import('../domain/houseModel.js').RoomModelV2} roomV2
   * @returns {RoomBuildResult}
   */
  buildPolygonRoom(cfg, roomV2) {
    this.clearGroups();
    const archConfig = resolveArchConfig(roomV2);
    const vertices = roomV2.perimeter.vertices;
    const bounds = computePolygonBounds(vertices);
    const ceilingH = roomV2.ceilingProfile?.ceilingHIn ?? cfg.ceilingH;

    const shape = new THREE.Shape();
    shape.moveTo(vertices[0].xIn, vertices[0].zIn);
    for (let i = 1; i < vertices.length; i += 1) {
      shape.lineTo(vertices[i].xIn, vertices[i].zIn);
    }
    shape.closePath();

    const floorGeo = new THREE.ExtrudeGeometry(shape, { depth: 2, bevelEnabled: false });
    floorGeo.rotateX(Math.PI * 0.5);
    normalizeExtrudedFloorUVs(floorGeo, bounds);
    const floorMat = this.resolvePolygonFloorMaterial(roomV2, bounds);
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.receiveShadow = true;
    this.roomGroup.add(floorMesh);

    const gridHelper = buildFloorGrid(Math.max(24, bounds.width), Math.max(24, bounds.length));
    this.helpersGroup.add(gridHelper);

    const pineMat = new THREE.MeshStandardMaterial({
      map: this.textureProvider.getPineTexture(),
      roughness: 0.68,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x7c441c, roughness: 0.65 });

    const northGroup = new THREE.Group();
    const southGroup = new THREE.Group();
    const eastGroup = new THREE.Group();
    const westGroup = new THREE.Group();
    this.roomGroup.add(northGroup, southGroup, eastGroup, westGroup);

    /** @type {Map<string, THREE.Object3D>} */
    const featureGroups = new Map();

    for (const seg of roomV2.wallSegments) {
      const geom = computeWallSegmentGeometry(vertices, seg.startVertexIdx, seg.endVertexIdx);
      if (geom.lengthIn < 1) {
        continue;
      }
      const wallT = Math.max(2, seg.thicknessIn || 4);
      const wallMat = this.resolvePolygonSegmentWallMaterial(seg, geom.lengthIn, ceilingH, pineMat);
      const segGroup = new THREE.Group();

      const wallMesh = new THREE.Mesh(
        new THREE.BoxGeometry(geom.lengthIn, ceilingH, wallT),
        wallMat
      );
      const midX = (geom.start.xIn + geom.end.xIn) * 0.5;
      const midZ = (geom.start.zIn + geom.end.zIn) * 0.5;
      const rotY = -Math.atan2(geom.tangent.z, geom.tangent.x);
      wallMesh.position.set(
        midX + geom.outwardNormal.x * (wallT * 0.5),
        ceilingH * 0.5,
        midZ + geom.outwardNormal.z * (wallT * 0.5)
      );
      wallMesh.rotation.y = rotY;
      wallMesh.castShadow = true;
      wallMesh.receiveShadow = true;
      segGroup.add(wallMesh);

      const bbH = clamp(archConfig.trim.baseboardHeightIn ?? 4.5, 2, 10);
      const bbT = 0.65;
      const bbMesh = new THREE.Mesh(new THREE.BoxGeometry(geom.lengthIn, bbH, bbT), trimMat);
      bbMesh.position.set(
        midX + geom.inwardNormal.x * (bbT * 0.5),
        bbH * 0.5,
        midZ + geom.inwardNormal.z * (bbT * 0.5)
      );
      bbMesh.rotation.y = rotY;
      segGroup.add(bbMesh);

      if (archConfig.trim.crownMoldingEnabled) {
        const crown = new THREE.Mesh(new THREE.BoxGeometry(geom.lengthIn, 2.8, 1.4), trimMat);
        crown.position.set(
          midX + geom.inwardNormal.x * 0.7,
          ceilingH - 1.4,
          midZ + geom.inwardNormal.z * 0.7
        );
        crown.rotation.y = rotY;
        segGroup.add(crown);
      }

      if (Array.isArray(seg.features) && seg.features.length > 0) {
        for (const feat of seg.features) {
          const mounted = createMountedWallFeatureMesh(feat, geom.lengthIn, ceilingH, trimMat);
          mounted.position.set(midX, 0, midZ);
          mounted.rotation.y = rotY;
          segGroup.add(mounted);
        }
      }

      const ox = geom.outwardNormal.x;
      const oz = geom.outwardNormal.z;
      if (Math.abs(ox) >= Math.abs(oz)) {
        (ox >= 0 ? northGroup : southGroup).add(segGroup);
      } else {
        (oz >= 0 ? eastGroup : westGroup).add(segGroup);
      }
      featureGroups.set(seg.wallId, segGroup);
    }

    const ceilGeo = new THREE.ShapeGeometry(shape);
    ceilGeo.rotateX(Math.PI * 0.5);
    const ceilMesh = new THREE.Mesh(
      ceilGeo,
      new THREE.MeshStandardMaterial({
        color: 0xf4f4f0,
        roughness: 0.85,
        side: THREE.DoubleSide,
      })
    );
    ceilMesh.position.y = ceilingH;
    this.roomGroup.add(ceilMesh);

    const noopDoor = { setOpenAngle() {} };
    /** @type {DimensionAnchor[]} */
    const dimensionAnchors = [
      {
        text: `${vertices.length}-Corner Polygon (${formatDecimalFeet(bounds.width)} × ${formatDecimalFeet(bounds.length)})`,
        pos: new THREE.Vector3(bounds.centerX, 2, bounds.maxZ + 12),
      },
      {
        text: `Ceiling: ${formatDecimalFeet(ceilingH)}`,
        pos: new THREE.Vector3(bounds.maxX - 6, ceilingH + 6, bounds.minZ + 8),
      },
    ];

    return {
      wallMeshes: {
        north: northGroup,
        south: southGroup,
        east: eastGroup,
        west: westGroup,
        ceiling: ceilMesh,
        slope: null,
      },
      gridHelper,
      swingObjects: [],
      dimensionAnchors,
      featureGroups,
      closetEasterEggGroup: null,
      closetPortal: null,
      wallClockGroup: new THREE.Group(),
      wallClock: null,
      doorControllers: { entry: noopDoor, closet: noopDoor },
    };
  }

  /**
   * @private
   * @param {import('../domain/houseModel.js').RoomModelV2 | null} roomV2
   * @param {string} wallId
   * @param {string} hexColor
   * @param {number} spanU
   * @param {number} spanV
   * @param {THREE.MeshStandardMaterial} pineMat
   * @param {boolean} defaultPainted
   * @returns {THREE.MeshStandardMaterial}
   */
  resolveRectWallMaterial(roomV2, wallId, hexColor, spanU, spanV, pineMat, defaultPainted) {
    const seg = roomV2?.wallSegments?.find((s) => s.wallId === wallId);
    const matId = seg?.materialId ?? seg?.materialRef ?? null;
    if (this.materialProvider && matId) {
      const pbr = this.materialProvider.createWallMaterial({
        materialId: matId,
        finishColor: hexColor || seg?.finishColor || '',
        spanUIn: spanU,
        spanVIn: spanV,
        doubleSide: true,
      });
      if (pbr) {
        return pbr;
      }
    }
    return createWallMaterial(hexColor, pineMat, defaultPainted);
  }

  /**
   * Renders additional `WallFeatureSpec[]` entries stored on rectangular `roomV2.wallSegments`.
   * @private
   * @param {import('../domain/houseModel.js').RoomModelV2 | null} roomV2
   * @param {number} width
   * @param {number} length
   * @param {number} ceilingH
   * @param {number} kneeWallH
   * @param {THREE.Material} trimMat
   */
  attachRectangularSegmentFeatures(roomV2, width, length, ceilingH, kneeWallH, trimMat) {
    if (!roomV2?.wallSegments) {
      return;
    }
    for (const seg of roomV2.wallSegments) {
      if (!Array.isArray(seg.features) || seg.features.length === 0) {
        continue;
      }
      const isNorth = seg.wallId === WallId.NORTH;
      const isSouth = seg.wallId === WallId.SOUTH;
      const isWest = seg.wallId === WallId.WEST;
      const segLen = isNorth || isSouth ? length : width;
      const segH = isSouth ? kneeWallH : ceilingH;

      for (const feat of seg.features) {
        const mounted = createMountedWallFeatureMesh(feat, segLen, segH, trimMat);
        if (isNorth) {
          mounted.position.set(width, 0, length * 0.5);
          mounted.rotation.y = -Math.PI * 0.5;
        } else if (isSouth) {
          mounted.position.set(0, 0, length * 0.5);
          mounted.rotation.y = Math.PI * 0.5;
        } else if (isWest) {
          mounted.position.set(width * 0.5, 0, 0);
          mounted.rotation.y = 0;
        } else {
          mounted.position.set(width * 0.5, 0, length);
          mounted.rotation.y = Math.PI;
        }
        this.roomGroup.add(mounted);
      }
    }
  }

  /**
   * @private
   * @param {number} width
   * @param {number} length
   * @param {import('../domain/houseModel.js').RoomModelV2 | null} roomV2
   * @returns {THREE.MeshStandardMaterial}
   */
  resolveRectFloorMaterial(width, length, roomV2) {
    const finish = roomV2?.floorFinish;
    const ext = /** @type {Record<string, unknown> | undefined} */ (
      /** @type {unknown} */ (finish)
    );
    const hasCustom = Boolean(
      finish?.materialId ||
      finish?.materialRef ||
      finish?.flooringKind ||
      (typeof ext?.layAngleDeg === 'number' && ext.layAngleDeg !== 0)
    );
    if (this.materialProvider && hasCustom) {
      return this.materialProvider.createFloorMaterial({
        floorFinish: finish,
        spanUIn: width,
        spanVIn: length,
      });
    }
    return new THREE.MeshStandardMaterial({
      map: this.textureProvider.getCarpetTexture(),
      roughness: 0.95,
    });
  }

  /**
   * @private
   * @param {import('../domain/houseModel.js').RoomModelV2} roomV2
   * @param {{ width: number, length: number }} bounds
   * @returns {THREE.MeshStandardMaterial}
   */
  resolvePolygonFloorMaterial(roomV2, bounds) {
    if (this.materialProvider) {
      return this.materialProvider.createFloorMaterial({
        floorFinish: roomV2.floorFinish,
        spanUIn: Math.max(12, bounds.width),
        spanVIn: Math.max(12, bounds.length),
      });
    }
    return new THREE.MeshStandardMaterial({
      color: roomV2.floorFinish?.baseColorHex ?? '#c49a6c',
      map: this.textureProvider.getCarpetTexture(),
      roughness: roomV2.floorFinish?.roughness ?? 0.88,
    });
  }

  /**
   * @private
   * @param {import('../domain/houseModel.js').WallSegmentModel} seg
   * @param {number} spanUIn
   * @param {number} ceilingH
   * @param {THREE.MeshStandardMaterial} pineMat
   * @returns {THREE.MeshStandardMaterial}
   */
  resolvePolygonSegmentWallMaterial(seg, spanUIn, ceilingH, pineMat) {
    const segMatId = seg.materialId ?? seg.materialRef ?? null;
    if (this.materialProvider && segMatId) {
      const pbr = this.materialProvider.createWallMaterial({
        materialId: segMatId,
        finishColor: seg.finishColor,
        spanUIn,
        spanVIn: ceilingH,
        doubleSide: true,
      });
      if (pbr) {
        return pbr;
      }
    }
    return createWallMaterial(seg.finishColor, pineMat, Boolean(seg.finishColor));
  }

  /**
   * @private
   */
  clearGroups() {
    const shared = this.materialProvider
      ? this.materialProvider.getSharedTextures()
      : this.textureProvider.getSharedTextures();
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
}
