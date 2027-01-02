import * as THREE from 'three';
import { WallId } from '../domain/enums.js';
import { clamp } from '../domain/geometryMath.js';
import { computeWallSegmentGeometry } from '../domain/roomPolygonMath.js';
import { disposeObject3D } from './disposeUtils.js';

export const HIGH_CONFIDENCE_THRESHOLD = 0.8;
export const HIGH_ACCURACY_CLOSURE_ERROR_IN = 2.0;

export const GHOST_COLORS = Object.freeze({
  HIGH_FILL: 0x10b981,
  HIGH_EDGE: 0x34d399,
  MEDIUM_FILL: 0xf59e0b,
  MEDIUM_EDGE: 0xfbbf24,
});

const BASEBOARD_INSET_IN = 0.65;
const FEATURE_INSET_IN = 1.15;
const INDEXED_SEG_PATTERN = /^wall-(\d+)$/;

/** @type {Readonly<Record<string, { x: number, z: number }>>} */
const CARDINAL_OUTWARD_NORMALS = Object.freeze({
  [WallId.WEST]: { x: 0, z: -1 },
  [WallId.NORTH]: { x: 1, z: 0 },
  [WallId.EAST]: { x: 0, z: 1 },
  [WallId.SOUTH]: { x: -1, z: 0 },
});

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
 * Resolves the polygon edge index `[0..N-1]` matching a `SolvedWallScan` (`wall-0..wall-15`
 * or cardinal `west`/`north`/`east`/`south` matched by outward normal alignment).
 * @param {string} segmentWallId
 * @param {ReadonlyArray<import('../domain/roomPolygonMath.js').Vertex2D>} vertices
 * @returns {number}
 */
function resolvePolygonSegmentIndex(segmentWallId, vertices) {
  const n = vertices.length;
  const match = INDEXED_SEG_PATTERN.exec(segmentWallId);
  if (match) {
    return Number.parseInt(match[1], 10) % n;
  }
  const targetOutward = CARDINAL_OUTWARD_NORMALS[segmentWallId];
  if (!targetOutward) {
    return 0;
  }
  let bestIdx = 0;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < n; i += 1) {
    const geom = computeWallSegmentGeometry(vertices, i, (i + 1) % n);
    const dot = geom.outwardNormal.x * targetOutward.x + geom.outwardNormal.z * targetOutward.z;
    const score = dot * Math.max(1, geom.lengthIn);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/**
 * Computes a `WallPlacementFrame` aligned to an arbitrary N-gon polygon wall edge.
 * @param {import('../domain/roomScan.js').SolvedWallScan} wall
 * @param {ReadonlyArray<import('../domain/roomPolygonMath.js').Vertex2D>} vertices
 * @param {number} ceilingH
 * @returns {WallPlacementFrame}
 */
export function computePolygonWallPlacementFrame(wall, vertices, ceilingH) {
  const segIdx = resolvePolygonSegmentIndex(wall.segmentWallId || wall.wallId, vertices);
  const geom = computeWallSegmentGeometry(vertices, segIdx, (segIdx + 1) % vertices.length);
  const spanIn = Math.max(1, geom.lengthIn);
  const heightIn = Math.max(24, Math.min(wall.wallHeightIn || ceilingH, ceilingH));
  const rotY = -Math.atan2(geom.tangent.z, geom.tangent.x);

  return {
    spanIn,
    heightIn,
    rotY,
    toWorld: (uCenter, yCenter, inset) => [
      geom.start.xIn + geom.tangent.x * uCenter + geom.inwardNormal.x * inset,
      yCenter,
      geom.start.zIn + geom.tangent.z * uCenter + geom.inwardNormal.z * inset,
    ],
  };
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
 * Picks emerald (tape calibrated or loop drift <= 2.0") or amber accuracy colors for an AR polygon.
 * @param {Pick<import('../domain/roomScan.js').RoomScanBundle, 'tapeCalibrated' | 'loopClosureErrorIn'>} bundle
 * @returns {{ fillColor: number, edgeColor: number, tier: 'high' | 'medium' }}
 */
export function getPerimeterAccuracyColors(bundle) {
  const drift = bundle.loopClosureErrorIn ?? 0;
  const isHigh = Boolean(bundle.tapeCalibrated) || drift <= HIGH_ACCURACY_CLOSURE_ERROR_IN;
  if (isHigh) {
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
 * Non-destructive Three.js 3D ghost overlay projecting scanned N-gon polygon perimeters,
 * baseboards, and wall features onto the active room geometry for visual verification prior to apply.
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
   * Renders optional N-gon 3D polygon footprint + extruded wireframe, translucent baseboard strips,
   * and selected feature rectangles onto the room walls.
   * @param {import('../domain/roomScan.js').RoomScanBundle} bundle
   * @param {import('../domain/roomConfig.js').RoomConfig} roomConfig
   * @param {ReadonlySet<string> | null} [selectedIds=null]
   * @param {boolean} [includePerimeter=true]
   */
  showScan(bundle, roomConfig, selectedIds = null, includePerimeter = true) {
    this.clear();

    const polyVertices =
      includePerimeter &&
      Array.isArray(bundle.perimeterVerticesIn) &&
      bundle.perimeterVerticesIn.length >= 3
        ? bundle.perimeterVerticesIn
        : null;
    const ceilingH =
      bundle.rawBoundsIn?.ceilingH ?? bundle.roomDimsIn.ceilingH ?? roomConfig.ceilingH;

    if (polyVertices) {
      this.addPolygonPerimeterGhost(bundle, polyVertices, ceilingH);
    }

    for (const wall of bundle.walls) {
      const frame = polyVertices
        ? computePolygonWallPlacementFrame(wall, polyVertices, ceilingH)
        : computeWallPlacementFrame(wall.wallId, roomConfig);
      this.addBaseboardGhost(wall, frame);
      this.addFeatureGhosts(wall, frame, selectedIds);
    }

    this.active = true;
    this.group.visible = true;
  }

  /**
   * Renders a translucent 3D polygon floor footprint (`y = 0.35`) plus an extruded 3D wall
   * perimeter wireframe (`y = 0.4` to `ceilingH`, including vertical corner pillars).
   * @private
   * @param {import('../domain/roomScan.js').RoomScanBundle} bundle
   * @param {ReadonlyArray<import('../domain/roomPolygonMath.js').Vertex2D>} vertices
   * @param {number} ceilingH
   */
  addPolygonPerimeterGhost(bundle, vertices, ceilingH) {
    const { fillColor, edgeColor, tier } = getPerimeterAccuracyColors(bundle);

    const shape = new THREE.Shape();
    shape.moveTo(vertices[0].xIn, vertices[0].zIn);
    for (let i = 1; i < vertices.length; i += 1) {
      shape.lineTo(vertices[i].xIn, vertices[i].zIn);
    }
    shape.closePath();

    const floorGeo = new THREE.ShapeGeometry(shape);
    floorGeo.rotateX(Math.PI * 0.5);
    const floorMat = new THREE.MeshBasicMaterial({
      color: fillColor,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.position.y = 0.35;
    floorMesh.renderOrder = 1;
    floorMesh.userData = {
      kind: 'scan_ghost_polygon_floor',
      vertexCount: vertices.length,
      confidenceTier: tier,
    };
    this.group.add(floorMesh);

    /** @type {THREE.Vector3[]} */
    const wirePoints = [];
    const n = vertices.length;
    const yBottom = 0.4;
    const yTop = Math.max(24, ceilingH);

    for (let i = 0; i < n; i += 1) {
      const a = vertices[i];
      const b = vertices[(i + 1) % n];
      // Bottom perimeter edge
      wirePoints.push(new THREE.Vector3(a.xIn, yBottom, a.zIn));
      wirePoints.push(new THREE.Vector3(b.xIn, yBottom, b.zIn));
      // Top ceiling perimeter edge
      wirePoints.push(new THREE.Vector3(a.xIn, yTop, a.zIn));
      wirePoints.push(new THREE.Vector3(b.xIn, yTop, b.zIn));
      // Vertical corner pillar
      wirePoints.push(new THREE.Vector3(a.xIn, yBottom, a.zIn));
      wirePoints.push(new THREE.Vector3(a.xIn, yTop, a.zIn));
    }

    const wireGeo = new THREE.BufferGeometry().setFromPoints(wirePoints);
    const wireMat = new THREE.LineBasicMaterial({
      color: edgeColor,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
    });
    const wireframe = new THREE.LineSegments(wireGeo, wireMat);
    wireframe.renderOrder = 3;
    wireframe.userData = {
      kind: 'scan_ghost_polygon_wireframe',
      vertexCount: vertices.length,
      ceilingHIn: yTop,
      confidenceTier: tier,
    };
    this.group.add(wireframe);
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
        segmentWallId: wall.segmentWallId ?? wall.wallId,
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
          segmentWallId: wall.segmentWallId ?? wall.wallId,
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
