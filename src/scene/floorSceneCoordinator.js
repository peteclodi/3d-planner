/**
 * Multi-room & multi-floor 3D scene coordinator (`FloorSceneCoordinator`) supporting:
 * - `FOCUSED_ROOM`: full-detail active room at local origin + subtle ghost neighbor outlines & doorway bridges
 * - `FLOOR_DOLLHOUSE`: all rooms on `activeFloorId` positioned via 2D SE(2) `floorTransform` with dollhouse walls, furniture, doorway thresholds, and 3D room labels
 * - `HOUSE_STACK`: all floors stacked vertically at `floor.elevationIn`
 * Ensures deterministic GPU cleanup via `disposeObject3D`.
 */

import * as THREE from 'three';
import { HouseViewMode } from '../domain/enums.js';
import { formatDecimalFeet } from '../domain/geometryMath.js';
import { computeRoomFloorSpaceAabb, roomV2ToLegacyRoomConfig } from '../domain/houseModel.js';
import {
  computeOpeningLocalPose,
  computePolygonBounds,
  computeWallSegmentGeometry,
  degToRad,
  floorToLocalPoint,
  localToFloorPoint,
} from '../domain/roomPolygonMath.js';
import { disposeObject3D } from './disposeUtils.js';
import { normalizeExtrudedFloorUVs } from './materialProvider.js';
import { buildFloorGrid } from './roomHelpersBuilder.js';

const DOLLHOUSE_WALL_HEIGHT_IN = 42;
const DOLLHOUSE_WALL_THICKNESS_IN = 3.5;

/**
 * Finds `userData.dollhouseRoomId` by walking up a Three.js parent chain.
 * @param {THREE.Object3D | null} startObj
 * @param {THREE.Object3D | null} stopParent
 * @returns {string | null}
 */
export function findDollhouseRoomId(startObj, stopParent = null) {
  /** @type {THREE.Object3D | null} */
  let cursor = startObj;
  while (cursor && cursor !== stopParent) {
    if (typeof cursor.userData?.dollhouseRoomId === 'string') {
      return cursor.userData.dollhouseRoomId;
    }
    cursor = cursor.parent;
  }
  return null;
}

/**
 * Builds a closed 2D polygon `THREE.Shape` in XY (mapped to XZ after `rotateX(Math.PI / 2)`).
 * Notice: `rotateX(+Math.PI / 2)` maps `(x, y, 0)` -> `(x, 0, y)`.
 * @param {ReadonlyArray<import('../domain/roomPolygonMath.js').Vertex2D>} vertices
 * @returns {THREE.Shape | null}
 */
function buildFloorPolygonShape(vertices) {
  if (!Array.isArray(vertices) || vertices.length < 3) {
    return null;
  }
  const shape = new THREE.Shape();
  shape.moveTo(vertices[0].xIn, vertices[0].zIn);
  for (let i = 1; i < vertices.length; i += 1) {
    shape.lineTo(vertices[i].xIn, vertices[i].zIn);
  }
  shape.closePath();
  return shape;
}

/**
 * Builds a closed `THREE.LineLoop` tracing `vertices` at height `yIn`.
 * @param {ReadonlyArray<{ x: number, z: number }>} points
 * @param {number} yIn
 * @param {number} hexColor
 * @returns {THREE.LineLoop}
 */
function buildPerimeterOutline(points, yIn, hexColor) {
  const vecs = points.map((p) => new THREE.Vector3(p.x, yIn, p.z));
  const geom = new THREE.BufferGeometry().setFromPoints(vecs);
  const mat = new THREE.LineBasicMaterial({ color: hexColor });
  return new THREE.LineLoop(geom, mat);
}

/**
 * Builds one low-profile dollhouse wall segment mesh along `[start -> end]`.
 * @param {import('../domain/roomPolygonMath.js').WallSegmentGeometry2D} segGeom
 * @param {number} wallHeightIn
 * @param {string} finishColor
 * @param {boolean} isActiveRoom
 * @param {THREE.Material | null} [overrideMat=null]
 * @returns {THREE.Mesh}
 */
function buildDollhouseWallMesh(
  segGeom,
  wallHeightIn,
  finishColor,
  isActiveRoom,
  overrideMat = null
) {
  const len = Math.max(1, segGeom.lengthIn);
  const geom = new THREE.BoxGeometry(len, wallHeightIn, DOLLHOUSE_WALL_THICKNESS_IN);
  const colorHex = finishColor && /^#[0-9a-fA-F]{6}$/.test(finishColor) ? finishColor : '#c79a6b';
  const mat =
    overrideMat ??
    new THREE.MeshStandardMaterial({
      color: colorHex,
      roughness: 0.72,
      metalness: 0.03,
      transparent: true,
      opacity: isActiveRoom ? 0.92 : 0.78,
    });
  const mesh = new THREE.Mesh(geom, mat);
  const midX = (segGeom.start.xIn + segGeom.end.xIn) * 0.5;
  const midZ = (segGeom.start.zIn + segGeom.end.zIn) * 0.5;
  const outOffset = DOLLHOUSE_WALL_THICKNESS_IN * 0.5;
  mesh.position.set(
    midX + segGeom.outwardNormal.x * outOffset,
    wallHeightIn * 0.5,
    midZ + segGeom.outwardNormal.z * outOffset
  );
  mesh.rotation.y = -Math.atan2(segGeom.tangent.z, segGeom.tangent.x);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Coordinates 3D multi-room and multi-floor dollhouse rendering.
 */
export class FloorSceneCoordinator {
  /**
   * @param {Object} options
   * @param {THREE.Scene} options.scene
   * @param {THREE.Group} options.singleRoomGroup
   * @param {THREE.Group} options.singleFurnitureGroup
   * @param {THREE.Group} options.singleHelpersGroup
   * @param {import('./furnitureMeshRegistry.js').FurnitureMeshRegistry} options.furnitureRegistry
   * @param {import('./textureProvider.js').TextureProvider} options.textureProvider
   * @param {import('./materialProvider.js').MaterialProvider | null} [options.materialProvider]
   * @param {import('../state/houseStore.js').HouseStore} options.houseStore
   * @param {import('../state/plannerStore.js').PlannerStore} options.plannerStore
   */
  constructor({
    scene,
    singleRoomGroup,
    singleFurnitureGroup,
    singleHelpersGroup,
    furnitureRegistry,
    textureProvider,
    materialProvider = null,
    houseStore,
    plannerStore,
  }) {
    this.scene = scene;
    this.singleRoomGroup = singleRoomGroup;
    this.singleFurnitureGroup = singleFurnitureGroup;
    this.singleHelpersGroup = singleHelpersGroup;
    this.furnitureRegistry = furnitureRegistry;
    this.textureProvider = textureProvider;
    this.materialProvider = materialProvider;
    this.houseStore = houseStore;
    this.plannerStore = plannerStore;

    this.multiRoomGroup = new THREE.Group();
    this.multiRoomGroup.name = 'multi-room-house-group';
    this.scene.add(this.multiRoomGroup);

    /** @type {import('./roomBuilder.js').DimensionAnchor[]} */
    this.extraAnchors = [];
  }

  /**
   * Rebuilds the multi-room / multi-floor overlay or dollhouse scene for the active `HouseViewMode`.
   */
  rebuild() {
    this.clearMultiRoomGroup();
    this.extraAnchors = [];

    const viewMode = this.houseStore.getViewMode();
    const isFocused = viewMode === HouseViewMode.FOCUSED_ROOM;

    this.singleRoomGroup.visible = isFocused;
    this.singleFurnitureGroup.visible = isFocused;
    this.singleHelpersGroup.visible = isFocused;

    if (isFocused) {
      this.#buildFocusedNeighborGhosts();
      return;
    }

    if (viewMode === HouseViewMode.FLOOR_DOLLHOUSE) {
      const activeFloor = this.houseStore.getActiveFloor();
      this.#buildFloorDollhouse(activeFloor, 0, false);
      return;
    }

    // HOUSE_STACK: render all floors stacked at each floor's `elevationIn`
    const floors = this.houseStore.getFloors();
    for (const floor of floors) {
      this.#buildFloorDollhouse(floor, floor.elevationIn, floors.length > 1);
    }
  }

  /**
   * Returns extra 3D `DimensionAnchor` labels generated for neighbor ghosts or dollhouse rooms.
   * @returns {ReadonlyArray<import('./roomBuilder.js').DimensionAnchor>}
   */
  getExtraDimensionAnchors() {
    return this.extraAnchors;
  }

  /**
   * Computes the world-space 3D bounding box of the currently active view mode for camera framing.
   * @returns {{ minX: number, maxX: number, minY: number, maxY: number, minZ: number, maxZ: number }}
   */
  getWorldBounds() {
    const viewMode = this.houseStore.getViewMode();
    if (viewMode === HouseViewMode.FOCUSED_ROOM) {
      const cfg = this.plannerStore.getRoomConfig();
      return {
        minX: 0,
        maxX: cfg.width,
        minY: 0,
        maxY: cfg.ceilingH,
        minZ: 0,
        maxZ: cfg.length,
      };
    }

    const floors =
      viewMode === HouseViewMode.FLOOR_DOLLHOUSE
        ? [this.houseStore.getActiveFloor()]
        : this.houseStore.getFloors();

    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;

    for (const floor of floors) {
      const yBase = viewMode === HouseViewMode.FLOOR_DOLLHOUSE ? 0 : floor.elevationIn;
      const rooms = this.houseStore.getRoomsForFloor(floor.id);
      for (const room of rooms) {
        const aabb = computeRoomFloorSpaceAabb(room);
        minX = Math.min(minX, aabb.minX);
        maxX = Math.max(maxX, aabb.maxX);
        minZ = Math.min(minZ, aabb.minZ);
        maxZ = Math.max(maxZ, aabb.maxZ);
        minY = Math.min(minY, yBase);
        maxY = Math.max(maxY, yBase + (room.ceilingProfile?.ceilingHIn ?? 96));
      }
    }

    if (!Number.isFinite(minX)) {
      return { minX: 0, maxX: 120, minY: 0, maxY: 96, minZ: 0, maxZ: 168 };
    }
    return { minX, maxX, minY, maxY, minZ, maxZ };
  }

  /**
   * Projects a comment's room-local `anchorPosIn` into current Three.js world space,
   * or returns `null` when the comment belongs to a room hidden in the active view mode.
   * @param {import('../domain/commentModel.js').CommentRecord} comment
   * @returns {THREE.Vector3 | null}
   */
  projectCommentToWorld(comment) {
    if (!comment.anchorPosIn) {
      return null;
    }
    const viewMode = this.houseStore.getViewMode();
    const activeRoomId = this.houseStore.getActiveRoomId();
    const activeFloorId = this.houseStore.getActiveFloorId();

    if (viewMode === HouseViewMode.FOCUSED_ROOM) {
      if (comment.roomId !== activeRoomId) {
        return null;
      }
      return new THREE.Vector3(comment.anchorPosIn.x, comment.anchorPosIn.y, comment.anchorPosIn.z);
    }

    const room = this.houseStore.getRoomById(comment.roomId);
    if (!room) {
      return null;
    }
    if (viewMode === HouseViewMode.FLOOR_DOLLHOUSE && room.floorId !== activeFloorId) {
      return null;
    }
    const floor = this.houseStore.getFloorById(room.floorId);
    const yBase = viewMode === HouseViewMode.HOUSE_STACK ? (floor?.elevationIn ?? 0) : 0;
    const floorPt = localToFloorPoint(
      { x: comment.anchorPosIn.x, z: comment.anchorPosIn.z },
      room.floorTransform
    );
    return new THREE.Vector3(floorPt.x, yBase + comment.anchorPosIn.y, floorPt.z);
  }

  /**
   * Converts a world-space 3D intersection point into room-local `{ x, y, z }` inches for `targetRoomId`.
   * @param {THREE.Vector3} worldPoint
   * @param {string} targetRoomId
   * @returns {{ x: number, y: number, z: number }}
   */
  worldPointToRoomLocal(worldPoint, targetRoomId) {
    const viewMode = this.houseStore.getViewMode();
    if (viewMode === HouseViewMode.FOCUSED_ROOM) {
      return {
        x: Math.round(worldPoint.x * 10) / 10,
        y: Math.max(0, Math.round(worldPoint.y * 10) / 10),
        z: Math.round(worldPoint.z * 10) / 10,
      };
    }
    const room = this.houseStore.getRoomById(targetRoomId) ?? this.houseStore.getActiveRoom();
    const floor = this.houseStore.getFloorById(room.floorId);
    const yBase = viewMode === HouseViewMode.HOUSE_STACK ? (floor?.elevationIn ?? 0) : 0;
    const localXZ = floorToLocalPoint({ x: worldPoint.x, z: worldPoint.z }, room.floorTransform);
    return {
      x: Math.round(localXZ.x * 10) / 10,
      y: Math.max(0, Math.round((worldPoint.y - yBase) * 10) / 10),
      z: Math.round(localXZ.z * 10) / 10,
    };
  }

  /**
   * Renders subtle ghost neighbor room outlines and doorway bridges in `FOCUSED_ROOM` mode,
   * transformed into the active room's local coordinate frame.
   */
  #buildFocusedNeighborGhosts() {
    const activeFloor = this.houseStore.getActiveFloor();
    const activeRoom = this.houseStore.getActiveRoom();
    const siblings = this.houseStore
      .getRoomsForFloor(activeFloor.id)
      .filter((r) => r.id !== activeRoom.id);

    if (siblings.length === 0) {
      return;
    }

    for (const neighbor of siblings) {
      const transformedPts = neighbor.perimeter.vertices.map((v) => {
        const floorPt = localToFloorPoint({ x: v.xIn, z: v.zIn }, neighbor.floorTransform);
        return floorToLocalPoint(floorPt, activeRoom.floorTransform);
      });
      if (transformedPts.length < 3) {
        continue;
      }

      const neighborGroup = new THREE.Group();
      neighborGroup.userData.dollhouseRoomId = neighbor.id;

      const shape = new THREE.Shape();
      shape.moveTo(transformedPts[0].x, transformedPts[0].z);
      for (let i = 1; i < transformedPts.length; i += 1) {
        shape.lineTo(transformedPts[i].x, transformedPts[i].z);
      }
      shape.closePath();

      const plateGeom = new THREE.ShapeGeometry(shape);
      plateGeom.rotateX(Math.PI * 0.5);
      const plateMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.12,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const plateMesh = new THREE.Mesh(plateGeom, plateMat);
      plateMesh.position.y = 0.25;
      neighborGroup.add(plateMesh);

      neighborGroup.add(buildPerimeterOutline(transformedPts, 0.6, 0x38bdf8));
      this.multiRoomGroup.add(neighborGroup);

      const cx = transformedPts.reduce((acc, p) => acc + p.x, 0) / transformedPts.length;
      const cz = transformedPts.reduce((acc, p) => acc + p.z, 0) / transformedPts.length;
      this.extraAnchors.push({
        text: `→ ${neighbor.name}`,
        pos: new THREE.Vector3(cx, 8, cz),
      });
    }

    for (const link of activeFloor.openings) {
      this.#buildDoorwayThresholdBridge(link, activeFloor, 0, activeRoom);
    }
  }

  /**
   * Renders all rooms and doorway threshold connectors for a single floor in Dollhouse or Stack mode.
   * @param {import('../domain/houseModel.js').FloorLevel} floor
   * @param {number} elevationY
   * @param {boolean} showFloorPrefix
   */
  #buildFloorDollhouse(floor, elevationY, showFloorPrefix) {
    const rooms = this.houseStore.getRoomsForFloor(floor.id);
    const activeRoomId = this.houseStore.getActiveRoomId();
    const showGrid = this.plannerStore.getHelpers().showGrid;

    const floorGroup = new THREE.Group();
    floorGroup.position.y = elevationY;

    for (const room of rooms) {
      const isActive = room.id === activeRoomId;
      const roomContainer = this.#buildSingleDollhouseRoom(room, isActive, showGrid);
      floorGroup.add(roomContainer);

      const bounds = computePolygonBounds(room.perimeter.vertices);
      const centerFloor = localToFloorPoint(
        { x: bounds.centerX, z: bounds.centerZ },
        room.floorTransform
      );
      const cfg = roomV2ToLegacyRoomConfig(room);
      const dimsLabel = `${formatDecimalFeet(cfg.width)} × ${formatDecimalFeet(cfg.length)}`;
      const prefix = showFloorPrefix ? `${floor.name} · ` : '';
      this.extraAnchors.push({
        text: `${prefix}${room.name} (${dimsLabel})`,
        pos: new THREE.Vector3(
          centerFloor.x,
          elevationY + DOLLHOUSE_WALL_HEIGHT_IN + 10,
          centerFloor.z
        ),
      });
    }

    this.multiRoomGroup.add(floorGroup);

    for (const link of floor.openings) {
      this.#buildDoorwayThresholdBridge(link, floor, elevationY, null);
    }
  }

  /**
   * Builds a single room's 3D dollhouse representation positioned by its SE(2) `floorTransform`.
   * @param {import('../domain/houseModel.js').RoomModelV2} room
   * @param {boolean} isActive
   * @param {boolean} showGrid
   * @returns {THREE.Group}
   */
  #buildSingleDollhouseRoom(room, isActive, showGrid) {
    const container = new THREE.Group();
    container.userData.dollhouseRoomId = room.id;
    container.userData.dollhouseFloorId = room.floorId;
    container.position.set(room.floorTransform.originXIn, 0, room.floorTransform.originZIn);
    container.rotation.y = -degToRad(room.floorTransform.rotationDeg);

    const vertices = room.perimeter.vertices;
    const bounds = computePolygonBounds(vertices);
    const floorMesh = this.#createDollhouseFloorMesh(room, vertices, bounds);
    if (floorMesh) {
      container.add(floorMesh);
    }

    if (showGrid && bounds.width > 0 && bounds.length > 0) {
      container.add(buildFloorGrid(bounds.width, bounds.length));
    }

    for (const seg of room.wallSegments) {
      const segGeom = computeWallSegmentGeometry(vertices, seg.startVertexIdx, seg.endVertexIdx);
      if (segGeom.lengthIn < 1) {
        continue;
      }
      const pbrMat = this.#resolveDollhouseWallMaterial(seg, segGeom.lengthIn, isActive);
      container.add(
        buildDollhouseWallMesh(segGeom, DOLLHOUSE_WALL_HEIGHT_IN, seg.finishColor, isActive, pbrMat)
      );
    }

    const outlinePoints = vertices.map((v) => ({ x: v.xIn, z: v.zIn }));
    const borderColor = isActive ? 0xf472b6 : 0x94a3b8;
    container.add(
      buildPerimeterOutline(outlinePoints, DOLLHOUSE_WALL_HEIGHT_IN + 0.6, borderColor)
    );

    for (const item of room.furniture) {
      container.add(this.furnitureRegistry.createMesh(item));
    }

    return container;
  }

  /**
   * @param {import('../domain/houseModel.js').RoomModelV2} room
   * @param {ReadonlyArray<import('../domain/roomPolygonMath.js').Vertex2D>} vertices
   * @param {{ minX: number, minZ: number, width: number, length: number }} bounds
   * @returns {THREE.Mesh | null}
   */
  #createDollhouseFloorMesh(room, vertices, bounds) {
    const shape = buildFloorPolygonShape(vertices);
    if (!shape) {
      return null;
    }
    const extrudeGeom = new THREE.ExtrudeGeometry(shape, {
      depth: 2.2,
      bevelEnabled: false,
    });
    extrudeGeom.rotateX(Math.PI * 0.5);
    normalizeExtrudedFloorUVs(extrudeGeom, bounds);
    const floorMat = this.materialProvider
      ? this.materialProvider.createFloorMaterial({
          floorFinish: room.floorFinish,
          spanUIn: Math.max(12, bounds.width),
          spanVIn: Math.max(12, bounds.length),
        })
      : new THREE.MeshStandardMaterial({
          color: room.floorFinish?.baseColorHex ?? '#c49a6c',
          map: this.textureProvider.getCarpetTexture(),
          roughness: room.floorFinish?.roughness ?? 0.72,
        });
    const floorMesh = new THREE.Mesh(extrudeGeom, floorMat);
    floorMesh.position.y = 0;
    floorMesh.receiveShadow = true;
    return floorMesh;
  }

  /**
   * @param {import('../domain/houseModel.js').WallSegmentModel} seg
   * @param {number} segLengthIn
   * @param {boolean} isActive
   * @returns {THREE.MeshStandardMaterial | null}
   */
  #resolveDollhouseWallMaterial(seg, segLengthIn, isActive) {
    const segMatId = seg.materialId ?? seg.materialRef ?? null;
    if (!this.materialProvider || !segMatId) {
      return null;
    }
    return this.materialProvider.createWallMaterial({
      materialId: segMatId,
      finishColor: seg.finishColor,
      spanUIn: segLengthIn,
      spanVIn: DOLLHOUSE_WALL_HEIGHT_IN,
      doubleSide: false,
      transparent: true,
      opacity: isActive ? 0.92 : 0.78,
    });
  }

  /**
   * Renders a 3D doorway threshold connector slab bridging `link.sideA` and `link.sideB`.
   * @param {import('../domain/houseModel.js').WallOpeningLink} link
   * @param {import('../domain/houseModel.js').FloorLevel} floor
   * @param {number} elevationY
   * @param {import('../domain/houseModel.js').RoomModelV2 | null} relativeToRoom
   */
  #buildDoorwayThresholdBridge(link, floor, elevationY, relativeToRoom) {
    const roomA = this.houseStore.getRoomById(link.sideA.roomId);
    const roomB = this.houseStore.getRoomById(link.sideB.roomId);
    if (!roomA || !roomB || roomA.floorId !== floor.id || roomB.floorId !== floor.id) {
      return;
    }

    const segA =
      roomA.wallSegments.find((s) => s.wallId === link.sideA.wallId) ?? roomA.wallSegments[0];
    if (!segA) {
      return;
    }
    const localPoseA = computeOpeningLocalPose(
      roomA.perimeter.vertices,
      { startVertexIdx: segA.startVertexIdx, endVertexIdx: segA.endVertexIdx },
      link.sideA.offsetIn,
      link.sideA.widthIn
    );

    const floorCenterA = localToFloorPoint(
      { x: localPoseA.x, z: localPoseA.z },
      roomA.floorTransform
    );
    const segB =
      roomB.wallSegments.find((s) => s.wallId === link.sideB.wallId) ?? roomB.wallSegments[0];
    const localPoseB = segB
      ? computeOpeningLocalPose(
          roomB.perimeter.vertices,
          { startVertexIdx: segB.startVertexIdx, endVertexIdx: segB.endVertexIdx },
          link.sideB.offsetIn,
          link.sideB.widthIn
        )
      : localPoseA;
    const floorCenterB = localToFloorPoint(
      { x: localPoseB.x, z: localPoseB.z },
      roomB.floorTransform
    );

    const ptA = relativeToRoom
      ? floorToLocalPoint(floorCenterA, relativeToRoom.floorTransform)
      : floorCenterA;
    const ptB = relativeToRoom
      ? floorToLocalPoint(floorCenterB, relativeToRoom.floorTransform)
      : floorCenterB;

    const midX = (ptA.x + ptB.x) * 0.5;
    const midZ = (ptA.z + ptB.z) * 0.5;
    const depth = Math.max(8, link.sharedWallThicknessIn + 6);
    const width = Math.max(24, Math.min(link.sideA.widthIn, link.sideB.widthIn));
    const dx = ptB.x - ptA.x;
    const dz = ptB.z - ptA.z;
    const normalAngle = Math.hypot(dx, dz) > 1e-3 ? Math.atan2(dz, dx) : 0;

    const geom = new THREE.BoxGeometry(depth, 1.4, width);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.28,
      roughness: 0.4,
    });
    const threshold = new THREE.Mesh(geom, mat);
    threshold.position.set(midX, elevationY + 0.8, midZ);
    threshold.rotation.y = -normalAngle;
    this.multiRoomGroup.add(threshold);
  }

  /**
   * Disposes all GPU meshes/materials inside `multiRoomGroup`.
   */
  clearMultiRoomGroup() {
    const shared = this.materialProvider
      ? this.materialProvider.getSharedTextures()
      : this.textureProvider.getSharedTextures();
    while (this.multiRoomGroup.children.length > 0) {
      const child = this.multiRoomGroup.children[0];
      disposeObject3D(child, shared);
      this.multiRoomGroup.remove(child);
    }
  }

  /**
   * Removes `multiRoomGroup` from the scene and disposes all GPU resources.
   */
  destroy() {
    this.clearMultiRoomGroup();
    this.scene.remove(this.multiRoomGroup);
    this.extraAnchors = [];
  }
}
