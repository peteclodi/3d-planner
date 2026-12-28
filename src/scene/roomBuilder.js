import * as THREE from 'three';
import { ClosetVisitor, FeatureId } from '../domain/enums.js';
import { computeRoomDoorOpenAngles, formatDecimalFeet } from '../domain/geometryMath.js';
import { disposeObject3D } from './disposeUtils.js';
import { addSwingArc, buildFloorGrid, createWallMaterial } from './roomHelpersBuilder.js';
import {
  buildCeiling,
  buildEastWall,
  buildNorthWall,
  buildSouthWall,
  buildWestWall,
} from './wallBuilders.js';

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
   */
  constructor(roomGroup, helpersGroup, textureProvider) {
    this.roomGroup = roomGroup;
    this.helpersGroup = helpersGroup;
    this.textureProvider = textureProvider;
  }

  /**
   * Clears previous room geometry and builds a new room matching `cfg`.
   * @param {import('../domain/roomConfig.js').RoomConfig} cfg
   * @param {import('../domain/enums.js').ClosetVisitorValue} [closetVisitor]
   * @param {boolean} [isNighttime]
   * @param {ReadonlyArray<import('../domain/furnitureCatalog.js').FurnitureItem>} [furnitureItems]
   * @returns {RoomBuildResult}
   */
  build(cfg, closetVisitor = ClosetVisitor.SULLEY, isNighttime = false, furnitureItems = []) {
    this.clearGroups();
    const doorAngles = computeRoomDoorOpenAngles(cfg, furnitureItems, isNighttime);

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
    const northWallMat = createWallMaterial(cfg.northWallColor, pineMat, false);
    const southWallMat = createWallMaterial(cfg.southWallColor, pineMat, false);
    const eastWallMat = createWallMaterial(cfg.eastWallColor, pineMat, true);
    const westWallMat = createWallMaterial(cfg.westWallColor, pineMat, false);
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x7c441c, roughness: 0.65 });
    const whiteTrimMat = new THREE.MeshStandardMaterial({ color: 0xf3f4f6, roughness: 0.55 });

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
    });
    this.roomGroup.add(southResult.group);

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
}
