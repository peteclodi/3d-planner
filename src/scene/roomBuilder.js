import * as THREE from 'three';
import { formatDecimalFeet } from '../domain/geometryMath.js';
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
    const slopeLen = Math.hypot(slopeRun, ceilingH - kneeWallH);
    const slopeAng = Math.atan2(ceilingH - kneeWallH, slopeRun);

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

    const northWall = buildNorthWall({
      cfg,
      width,
      ceilingH,
      kneeWallH,
      slopeRun,
      slopeLen,
      slopeAng,
      wallT,
      wallMat: northWallMat,
      trimMat,
    });
    this.roomGroup.add(northWall);

    const southWall = buildSouthWall({
      width,
      length,
      ceilingH,
      kneeWallH,
      slopeRun,
      wallT,
      drywallMat: southWallMat,
      whiteTrimMat,
    });
    this.roomGroup.add(southWall);

    const eastResult = buildEastWall({
      cfg,
      width,
      length,
      ceilingH,
      wallT,
      wallMat: eastWallMat,
      trimMat,
    });
    this.roomGroup.add(eastResult.group);

    const westResult = buildWestWall({
      cfg,
      length,
      kneeWallH,
      wallT,
      wallMat: westWallMat,
      trimMat,
      textureProvider: this.textureProvider,
    });
    this.roomGroup.add(westResult.group);

    const swingObjects = [
      addSwingArc(
        this.helpersGroup,
        width,
        eastResult.swing.pivotZ,
        cfg.doorWidth,
        eastResult.swing.startAngle,
        eastResult.swing.endAngle,
        0x38bdf8
      ),
      addSwingArc(
        this.helpersGroup,
        0,
        westResult.swing.pivotZ,
        cfg.closetWidth,
        westResult.swing.startAngle,
        westResult.swing.endAngle,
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
}
