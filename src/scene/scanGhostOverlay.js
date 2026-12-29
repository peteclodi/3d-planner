import * as THREE from 'three';
import { WallId } from '../domain/enums.js';
import { clamp } from '../domain/geometryMath.js';
import { disposeObject3D } from './disposeUtils.js';

export const HIGH_CONFIDENCE_THRESHOLD = 0.8;

export const GHOST_COLORS = Object.freeze({
  HIGH_FILL: 0x10b981,
  HIGH_EDGE: 0x34d399,
  MEDIUM_FILL: 0xf59e0b,
  MEDIUM_EDGE: 0xfbbf24,
});

const BASEBOARD_INSET_IN = 0.65;
const FEATURE_INSET_IN = 1.15;

/**
 * @typedef {Object} WallPlacementFrame
 * @property {number} spanIn
 * @property {number} heightIn
 * @property {number} rotY
 * @property {(uCenter: number, yCenter: number, inset: number) => [number, number, number]} toWorld
 */

/**
 * Computes the room-space placement transform for a scanned wall so ghost overlays
 * align accurately with `wallBuilders.js` wall interior faces and feature offsets.
 * @param {import('../domain/enums.js').WallIdValue} wallId
 * @param {import('../domain/roomConfig.js').RoomConfig} roomConfig
 * @returns {WallPlacementFrame}
 */
export function computeWallPlacementFrame(wallId, roomConfig) {
  const { width, length, ceilingH, kneeWallH } = roomConfig;
  switch (wallId) {
    case WallId.NORTH:
      return {
        spanIn: length,
        heightIn: ceilingH,
        rotY: -Math.PI / 2,
        toWorld: (uCenter, yCenter, inset) => [width - inset, yCenter, length - uCenter],
      };
    case WallId.SOUTH:
      return {
        spanIn: length,
        heightIn: Math.min(kneeWallH, ceilingH),
        rotY: Math.PI / 2,
        toWorld: (uCenter, yCenter, inset) => [inset, yCenter, length - uCenter],
      };
    case WallId.WEST:
      return {
        spanIn: width,
        heightIn: ceilingH,
        rotY: 0,
        toWorld: (uCenter, yCenter, inset) => [width - uCenter, yCenter, inset],
      };
    case WallId.EAST:
      return {
        spanIn: width,
        heightIn: ceilingH,
        rotY: Math.PI,
        toWorld: (uCenter, yCenter, inset) => [width - uCenter, yCenter, length - inset],
      };
  }
}

/**
 * Picks emerald (>= 0.8) or amber (< 0.8) fill and edge colors for a confidence score.
 * @param {number} confidence
 * @returns {{ fillColor: number, edgeColor: number, tier: 'high' | 'medium' }}
 */
function getConfidenceColors(confidence) {
  if (confidence >= HIGH_CONFIDENCE_THRESHOLD) {
    return {
      fillColor: GHOST_COLORS.HIGH_FILL,
      edgeColor: GHOST_COLORS.HIGH_EDGE,
      tier: 'high',
    };
  }
  return {
    fillColor: GHOST_COLORS.MEDIUM_FILL,
    edgeColor: GHOST_COLORS.MEDIUM_EDGE,
    tier: 'medium',
  };
}

/**
 * Creates a translucent plane + crisp wireframe border rectangle group.
 * @param {Object} params
 * @param {number} params.rectWidth
 * @param {number} params.rectHeight
 * @param {number} params.fillColor
 * @param {number} params.edgeColor
 * @param {number} params.fillOpacity
 * @param {number} params.renderOrder
 * @param {[number, number, number]} params.position
 * @param {number} params.rotY
 * @param {Record<string, unknown>} params.userData
 * @returns {THREE.Group}
 */
function createGhostRectangle({
  rectWidth,
  rectHeight,
  fillColor,
  edgeColor,
  fillOpacity,
  renderOrder,
  position,
  rotY,
  userData,
}) {
  const rectGroup = new THREE.Group();
  rectGroup.position.set(position[0], position[1], position[2]);
  rectGroup.rotation.y = rotY;
  rectGroup.userData = { ...userData };

  const planeGeo = new THREE.PlaneGeometry(rectWidth, rectHeight);
  const planeMat = new THREE.MeshBasicMaterial({
    color: fillColor,
    transparent: true,
    opacity: fillOpacity,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const fillMesh = new THREE.Mesh(planeGeo, planeMat);
  fillMesh.renderOrder = renderOrder;
  fillMesh.userData = { ...userData };
  rectGroup.add(fillMesh);

  const edgesGeo = new THREE.EdgesGeometry(planeGeo);
  const edgesMat = new THREE.LineBasicMaterial({
    color: edgeColor,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
  });
  const outline = new THREE.LineSegments(edgesGeo, edgesMat);
  outline.renderOrder = renderOrder + 1;
  outline.userData = { ...userData };
  rectGroup.add(outline);

  return rectGroup;
}

/**
 * Non-destructive Three.js 3D ghost overlay projecting scanned baseboards and
 * wall features onto the active room geometry for visual verification prior to apply.
 */
export class ScanGhostOverlay {
  /**
   * @param {THREE.Scene} scene
   */
  constructor(scene) {
    /** @private */
    this.scene = scene;
    /** @type {THREE.Group} */
    this.group = new THREE.Group();
    this.group.name = 'scan-ghost-overlay';
    this.group.visible = false;
    this.scene.add(this.group);
    /** @private */
    this.active = false;
  }

  /**
   * Returns true when a scan overlay is currently visible in the scene.
   * @returns {boolean}
   */
  isVisible() {
    return this.active && this.group.visible;
  }

  /**
   * Renders translucent baseboard strips and selected feature rectangles onto the room walls.
   * @param {import('../domain/roomScan.js').RoomScanBundle} bundle
   * @param {import('../domain/roomConfig.js').RoomConfig} roomConfig
   * @param {ReadonlySet<string> | null} [selectedIds=null]
   */
  showScan(bundle, roomConfig, selectedIds = null) {
    this.clear();

    for (const wall of bundle.walls) {
      const frame = computeWallPlacementFrame(wall.wallId, roomConfig);
      this.addBaseboardGhost(wall, frame);
      this.addFeatureGhosts(wall, frame, selectedIds);
    }

    this.active = true;
    this.group.visible = true;
  }

  /**
   * @private
   * @param {import('../domain/roomScan.js').SolvedWallScan} wall
   * @param {WallPlacementFrame} frame
   */
  addBaseboardGhost(wall, frame) {
    if (!wall.baseboard || wall.baseboard.heightIn <= 0) {
      return;
    }
    const bbHeight = clamp(wall.baseboard.heightIn, 0.5, frame.heightIn);
    const { fillColor, edgeColor, tier } = getConfidenceColors(wall.baseboard.confidence);
    const rect = createGhostRectangle({
      rectWidth: frame.spanIn,
      rectHeight: bbHeight,
      fillColor,
      edgeColor,
      fillOpacity: 0.22,
      renderOrder: 2,
      position: frame.toWorld(frame.spanIn / 2, bbHeight / 2, BASEBOARD_INSET_IN),
      rotY: frame.rotY,
      userData: {
        kind: 'scan_ghost_baseboard',
        wallId: wall.wallId,
        confidence: wall.baseboard.confidence,
        confidenceTier: tier,
      },
    });
    this.group.add(rect);
  }

  /**
   * @private
   * @param {import('../domain/roomScan.js').SolvedWallScan} wall
   * @param {WallPlacementFrame} frame
   * @param {ReadonlySet<string> | null} selectedIds
   */
  addFeatureGhosts(wall, frame, selectedIds) {
    for (const feature of wall.features) {
      if (selectedIds && !selectedIds.has(feature.id)) {
        continue;
      }
      const featW = clamp(feature.widthIn, 1, frame.spanIn);
      const featH = clamp(feature.heightIn, 1, frame.heightIn);
      const clampedOffset = clamp(feature.offsetIn, 0, Math.max(0, frame.spanIn - featW));
      const clampedBottom = clamp(feature.bottomIn, 0, Math.max(0, frame.heightIn - featH));
      const uCenter = clampedOffset + featW / 2;
      const yCenter = clampedBottom + featH / 2;
      const { fillColor, edgeColor, tier } = getConfidenceColors(feature.confidence);

      const rect = createGhostRectangle({
        rectWidth: featW,
        rectHeight: featH,
        fillColor,
        edgeColor,
        fillOpacity: 0.3,
        renderOrder: 4,
        position: frame.toWorld(uCenter, yCenter, FEATURE_INSET_IN),
        rotY: frame.rotY,
        userData: {
          kind: 'scan_ghost_feature',
          wallId: wall.wallId,
          featureId: feature.id,
          featureKind: feature.kind,
          confidence: feature.confidence,
          confidenceTier: tier,
        },
      });
      this.group.add(rect);
    }
  }

  /**
   * Removes and disposes all ghost geometries and materials, hiding the overlay.
   */
  clear() {
    disposeObject3D(this.group);
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
    this.active = false;
    this.group.visible = false;
  }

  /**
   * Clears all resources and detaches the ghost group from the Three.js scene.
   */
  dispose() {
    this.clear();
    this.scene.remove(this.group);
  }
}
