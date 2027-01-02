/**
 * Whole-house reactive store (`HouseStore`) coordinating multi-floor levels,
 * multi-room `RoomModelV2` layouts, 2D SE(2) doorway snapping, 3D view modes
 * (`FOCUSED_ROOM`, `FLOOR_DOLLHOUSE`, `HOUSE_STACK`), v1/v2 JSON import/export,
 * and all-roles 3D spatial/threaded comments alongside `PlannerStore`.
 * Zero DOM, Three.js, or Firebase SDK dependencies.
 */

import {
  canDeleteComment,
  canEditCommentText,
  canToggleCommentStatus,
  sanitizeCommentText,
  validateAnchorPosIn,
  validateCameraBookmark,
} from '../domain/commentModel.js';
import {
  CommentStatus,
  CommentTargetKind,
  HouseViewMode,
  RoomType,
  StatusTone,
  StoreEvent,
  WallId,
} from '../domain/enums.js';
import { clamp } from '../domain/geometryMath.js';
import {
  DEFAULT_FLOOR_ID,
  DEFAULT_HOUSE_NAME,
  DEFAULT_ROOM_ID,
  sanitizeDisplayName,
  sanitizeHouseName,
} from '../domain/householdModel.js';
import {
  createFloorLevel,
  createRoomFromPreset,
  DEFAULT_CEILING_HEIGHT_IN,
  DEFAULT_FLOOR_THICKNESS_IN,
  DEFAULT_SHARED_WALL_THICKNESS_IN,
  deserializeHouseEnvelope,
  legacyRoomConfigToRoomV2,
  MAX_FLOORS_PER_HOUSE,
  MAX_OPENINGS_PER_FLOOR,
  ROOM_TYPE_PRESETS,
  roomV2ToLegacyRoomConfig,
  serializeHouseEnvelopeV2,
} from '../domain/houseModel.js';
import {
  clampItemToPolygonRoom,
  computeDoorwaySnapTransform,
  computePolygonBounds,
  computeWallSegmentGeometry,
} from '../domain/roomPolygonMath.js';
import { applyScanBundleToRoomV2 } from '../domain/roomScan.js';

const VALID_VIEW_MODES = new Set(Object.values(HouseViewMode));
const GUEST_AUTHOR_UID = 'guest-local';
const GUEST_AUTHOR_NAME = 'Guest';

let localCommentSeq = 1;

/**
 * @typedef {import('../domain/houseModel.js').FloorLevel} FloorLevel
 * @typedef {import('../domain/houseModel.js').RoomModelV2} RoomModelV2
 * @typedef {import('../domain/houseModel.js').WallOpeningLink} WallOpeningLink
 * @typedef {import('../domain/houseModel.js').HouseModelV2} HouseModelV2
 * @typedef {import('../domain/commentModel.js').CommentRecord} CommentRecord
 * @typedef {import('../domain/commentModel.js').CommentAnchorPosIn} CommentAnchorPosIn
 * @typedef {import('../domain/commentModel.js').CommentCameraBookmark} CommentCameraBookmark
 */

/**
 * @typedef {Object} CloudCommentAdapter
 * @property {() => { isCloudActive: boolean, uid: string | null, displayName: string, role: import('../domain/enums.js').HouseRoleValue | null }} getActorContext
 * @property {(input: CreateCommentInput) => Promise<CommentRecord>} createComment
 * @property {(commentId: string, newText: string) => Promise<void>} editCommentText
 * @property {(commentId: string, nextStatus: import('../domain/enums.js').CommentStatusValue) => Promise<void>} toggleCommentStatus
 * @property {(commentId: string) => Promise<void>} deleteComment
 */

/**
 * @typedef {Object} CreateCommentInput
 * @property {string} [floorId]
 * @property {string} [roomId]
 * @property {import('../domain/enums.js').CommentTargetKindValue} [targetKind]
 * @property {string | null} [targetId]
 * @property {CommentAnchorPosIn | null} [anchorPosIn]
 * @property {CommentCameraBookmark | null} [cameraBookmark]
 * @property {string | null} [parentCommentId]
 * @property {string} text
 */

/**
 * @typedef {Object} PendingCommentDraft
 * @property {string} floorId
 * @property {string} roomId
 * @property {import('../domain/enums.js').CommentTargetKindValue} targetKind
 * @property {string | null} targetId
 * @property {string} targetLabel
 * @property {CommentAnchorPosIn | null} anchorPosIn
 * @property {CommentCameraBookmark | null} cameraBookmark
 */

/**
 * @typedef {{ kind: 'room_upsert', roomId: string }
 *   | { kind: 'room_delete', roomId: string, floorId: string }
 *   | { kind: 'floor_upsert', floorId: string, roomId?: string }
 *   | { kind: 'floor_delete', floorId: string, removedRoomIds: string[] }
 *   | { kind: 'house_replace' }} HouseStructureMutation
 */

/**
 * Strips control characters and trims to `maxLen`.
 * @param {string} raw
 * @param {number} maxLen
 * @param {string} fallback
 * @returns {string}
 */
function sanitizeLabel(raw, maxLen, fallback) {
  if (typeof raw !== 'string') {
    return fallback;
  }
  let out = '';
  for (let i = 0; i < raw.length && out.length < maxLen; i += 1) {
    const code = raw.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) {
      out += raw[i];
    }
  }
  const trimmed = out.trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

/**
 * Returns `true` when `vertices` represents a non-rectangular N-gon (for example, a 6-corner L-shaped
 * room or angled bay alcove) rather than a 4-corner axis-aligned `[0..w] × [0..l]` rectangle.
 * @param {ReadonlyArray<import('../domain/roomPolygonMath.js').Vertex2D> | null | undefined} vertices
 * @returns {boolean}
 */
export function isNonRectangularPolygon(vertices) {
  if (!Array.isArray(vertices) || vertices.length < 3) {
    return false;
  }
  if (vertices.length !== 4) {
    return true;
  }
  const b = computePolygonBounds(vertices);
  const expected = [
    { x: b.minX, z: b.minZ },
    { x: b.maxX, z: b.minZ },
    { x: b.maxX, z: b.maxZ },
    { x: b.minX, z: b.maxZ },
  ];
  return !expected.every(
    (exp, idx) =>
      Math.abs(vertices[idx].xIn - exp.x) <= 0.5 && Math.abs(vertices[idx].zIn - exp.z) <= 0.5
  );
}

/**
 * Resolves the doorway opening offset and width along a named wall segment of `room`.
 * Uses the configured Entry Door when `wallId === 'north'`; centers a 32" opening on other walls.
 * @param {RoomModelV2} room
 * @param {string} wallId
 * @returns {{ wallId: string, featureId: string, offsetIn: number, widthIn: number }}
 */
export function resolveRoomWallDoorwaySpec(room, wallId) {
  const vertices = room.perimeter.vertices;
  const seg =
    room.wallSegments.find((s) => s.wallId === wallId || s.id === wallId) ?? room.wallSegments[0];
  const resolvedWallId = seg ? seg.wallId : wallId;
  const geom = seg
    ? computeWallSegmentGeometry(vertices, seg.startVertexIdx, seg.endVertexIdx)
    : { lengthIn: 108 };
  const wallLen = Math.max(24, geom.lengthIn);

  if (resolvedWallId === WallId.NORTH && room.legacyRoomConfig) {
    const cfg = room.legacyRoomConfig;
    const widthIn = clamp(cfg.doorWidth, 18, Math.max(18, wallLen - 4));
    const rawOffset = wallLen - cfg.doorFromSouth - widthIn;
    const offsetIn = clamp(rawOffset, 0, Math.max(0, wallLen - widthIn));
    return {
      wallId: resolvedWallId,
      featureId: 'entry_door',
      offsetIn,
      widthIn,
    };
  }

  const widthIn = Math.min(32, Math.max(18, Math.round(wallLen * 0.45)));
  const offsetIn = Math.max(0, (wallLen - widthIn) * 0.5);
  return {
    wallId: resolvedWallId,
    featureId: `doorway_${resolvedWallId}`,
    offsetIn,
    widthIn,
  };
}

/**
 * Reactive whole-house coordinator wrapping `PlannerStore`.
 */
export class HouseStore {
  /**
   * @param {import('./plannerStore.js').PlannerStore} plannerStore
   */
  constructor(plannerStore) {
    this.plannerStore = plannerStore;

    /** @type {string} */
    this.houseId = 'local-house';
    /** @type {string} */
    this.houseName = DEFAULT_HOUSE_NAME;
    /** @type {string[]} */
    this.floorOrder = [DEFAULT_FLOOR_ID];
    /** @type {string} */
    this.activeDefaultFloorId = DEFAULT_FLOOR_ID;

    const initialFloor = createFloorLevel({
      id: DEFAULT_FLOOR_ID,
      name: 'Main Floor',
      levelIndex: 1,
      elevationIn: 0,
      defaultCeilingHeightIn: plannerStore.getRoomConfig().ceilingH,
      floorThicknessIn: DEFAULT_FLOOR_THICKNESS_IN,
      openings: [],
    });
    const initialRoom = legacyRoomConfigToRoomV2(
      plannerStore.getRoomConfig(),
      plannerStore.getFurnitureItems(),
      {
        id: DEFAULT_ROOM_ID,
        floorId: DEFAULT_FLOOR_ID,
        name: 'Main Room',
        roomType: RoomType.BEDROOM,
      }
    );

    /** @type {Map<string, FloorLevel>} */
    this.floors = new Map([[initialFloor.id, initialFloor]]);
    /** @type {Map<string, RoomModelV2>} */
    this.rooms = new Map([[initialRoom.id, initialRoom]]);

    /** @type {string} */
    this.activeFloorId = initialFloor.id;
    /** @type {string} */
    this.activeRoomId = initialRoom.id;
    /** @type {import('../domain/enums.js').HouseViewModeValue} */
    this.viewMode = HouseViewMode.FOCUSED_ROOM;

    /** @type {CommentRecord[]} */
    this.comments = [];
    /** @type {CommentRecord[]} */
    this.localGuestComments = [];
    /** @type {boolean} */
    this.showCommentPins = true;
    /** @type {boolean} */
    this.commentPinArmed = false;
    /** @type {PendingCommentDraft | null} */
    this.pendingCommentDraft = null;
    /** @type {string | null} */
    this.highlightedCommentId = null;

    /** @type {CloudCommentAdapter | null} */
    this.cloudCommentAdapter = null;
    /** @type {((mutation: HouseStructureMutation) => void) | null} */
    this.structureSyncListener = null;

    /** @type {{ floorId: string | null, roomId: string | null } | null} */
    this.pendingDeepLinkTarget = null;

    /** @type {boolean} */
    this.isSyncingPlannerStore = false;
    /** @type {boolean} */
    this.isApplyingRemote = false;

    /** @type {Map<string, Set<() => void>>} */
    this.listeners = new Map();
    /** @type {Array<() => void>} */
    this.unsubs = [];

    const syncActiveRoomFromPlanner = () => {
      if (this.isSyncingPlannerStore) {
        return;
      }
      const current = this.rooms.get(this.activeRoomId);
      if (!current) {
        return;
      }
      const nextCfg = this.plannerStore.getRoomConfig();
      const nextItems = this.plannerStore.getFurnitureItems();
      const updated = legacyRoomConfigToRoomV2(nextCfg, nextItems, {
        id: current.id,
        floorId: current.floorId,
        name: current.name,
        roomType: current.roomType,
        floorTransform: current.floorTransform,
        floorFinish: current.floorFinish,
      });

      const keepCustomPolygon =
        isNonRectangularPolygon(current.perimeter.vertices) &&
        nextCfg.width === current.legacyRoomConfig.width &&
        nextCfg.length === current.legacyRoomConfig.length;

      if (keepCustomPolygon) {
        updated.perimeter = {
          vertices: current.perimeter.vertices.map((v) => ({ xIn: v.xIn, zIn: v.zIn })),
          isOrthogonalLocked: current.perimeter.isOrthogonalLocked,
        };
        updated.wallSegments = current.wallSegments.map((seg, idx) => ({
          ...seg,
          finishColor:
            updated.wallSegments[idx % updated.wallSegments.length]?.finishColor ?? seg.finishColor,
        }));
        updated.furniture = updated.furniture.map((item) => {
          const clamped = clampItemToPolygonRoom(item, updated.perimeter.vertices);
          return { ...item, x: clamped.x, z: clamped.z };
        });
      } else {
        this.plannerStore.setActivePolygonVertices(null);
      }

      this.rooms.set(current.id, updated);
      this.emit(StoreEvent.HOUSE_CHANGED);
      if (!this.isApplyingRemote) {
        this.notifyStructureMutation({ kind: 'room_upsert', roomId: updated.id });
      }
    };

    this.unsubs.push(
      this.plannerStore.subscribe(StoreEvent.ROOM_CHANGED, syncActiveRoomFromPlanner),
      this.plannerStore.subscribe(StoreEvent.FURNITURE_CHANGED, syncActiveRoomFromPlanner)
    );
  }

  /**
   * Registers a callback notified when local design mutations modify floors, rooms, or openings.
   * @param {((mutation: HouseStructureMutation) => void) | null} listener
   */
  setStructureSyncListener(listener) {
    this.structureSyncListener = listener;
  }

  /**
   * @private
   * @param {HouseStructureMutation} mutation
   */
  notifyStructureMutation(mutation) {
    if (!this.isApplyingRemote && !this.plannerStore.isReadOnly()) {
      this.structureSyncListener?.(mutation);
    }
  }

  /**
   * Attaches the cloud comment adapter for signed-in Firestore comment CRUD.
   * @param {CloudCommentAdapter | null} adapter
   */
  setCloudCommentAdapter(adapter) {
    this.cloudCommentAdapter = adapter;
  }

  /**
   * Subscribes to `StoreEvent.HOUSE_CHANGED` or `StoreEvent.COMMENTS_CHANGED`.
   * @param {import('../domain/enums.js').StoreEventValue} eventName
   * @param {() => void} listener
   * @returns {() => void}
   */
  subscribe(eventName, listener) {
    let set = this.listeners.get(eventName);
    if (!set) {
      set = new Set();
      this.listeners.set(eventName, set);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
    };
  }

  /**
   * @private
   * @param {import('../domain/enums.js').StoreEventValue} eventName
   */
  emit(eventName) {
    const set = this.listeners.get(eventName);
    if (set) {
      for (const listener of set) {
        listener();
      }
    }
    this.plannerStore.notifyExternalEvent(eventName);
  }

  /**
   * Returns ordered floors matching `floorOrder`.
   * @returns {FloorLevel[]}
   */
  getFloors() {
    /** @type {FloorLevel[]} */
    const ordered = [];
    for (const id of this.floorOrder) {
      const floor = this.floors.get(id);
      if (floor) {
        ordered.push(floor);
      }
    }
    for (const [id, floor] of this.floors.entries()) {
      if (!this.floorOrder.includes(id)) {
        ordered.push(floor);
      }
    }
    return ordered;
  }

  /**
   * @param {string} floorId
   * @returns {FloorLevel | null}
   */
  getFloorById(floorId) {
    return this.floors.get(floorId) ?? null;
  }

  /**
   * @returns {FloorLevel}
   */
  getActiveFloor() {
    return (
      this.floors.get(this.activeFloorId) ??
      this.getFloors()[0] ??
      createFloorLevel({ id: DEFAULT_FLOOR_ID, name: 'Main Floor' })
    );
  }

  /**
   * @returns {string}
   */
  getActiveFloorId() {
    return this.activeFloorId;
  }

  /**
   * @returns {RoomModelV2[]}
   */
  getRooms() {
    return Array.from(this.rooms.values());
  }

  /**
   * @param {string} floorId
   * @returns {RoomModelV2[]}
   */
  getRoomsForFloor(floorId) {
    return this.getRooms().filter((room) => room.floorId === floorId);
  }

  /**
   * @param {string} roomId
   * @returns {RoomModelV2 | null}
   */
  getRoomById(roomId) {
    return this.rooms.get(roomId) ?? null;
  }

  /**
   * @returns {RoomModelV2}
   */
  getActiveRoom() {
    return (
      this.rooms.get(this.activeRoomId) ??
      this.getRooms()[0] ??
      legacyRoomConfigToRoomV2(
        this.plannerStore.getRoomConfig(),
        this.plannerStore.getFurnitureItems()
      )
    );
  }

  /**
   * @returns {string}
   */
  getActiveRoomId() {
    return this.activeRoomId;
  }

  /**
   * @returns {import('../domain/enums.js').HouseViewModeValue}
   */
  getViewMode() {
    return this.viewMode;
  }

  /**
   * Sets the 3D house view mode (`FOCUSED_ROOM`, `FLOOR_DOLLHOUSE`, `HOUSE_STACK`).
   * Permitted for all roles including `Viewer`.
   * @param {import('../domain/enums.js').HouseViewModeValue} mode
   */
  setViewMode(mode) {
    if (!VALID_VIEW_MODES.has(mode) || this.viewMode === mode) {
      return;
    }
    if (mode !== HouseViewMode.FOCUSED_ROOM) {
      this.plannerStore.selectItem(null);
    }
    this.viewMode = mode;
    this.emit(StoreEvent.HOUSE_CHANGED);
  }

  /**
   * Switches the active floor and loads its first room if the current room is on another floor.
   * Permitted for all roles including `Viewer`.
   * @param {string} floorId
   */
  selectFloor(floorId) {
    const floor = this.floors.get(floorId);
    if (!floor) {
      return;
    }
    const currentRoom = this.rooms.get(this.activeRoomId);
    this.activeFloorId = floor.id;
    if (!currentRoom || currentRoom.floorId !== floor.id) {
      const roomsOnFloor = this.getRoomsForFloor(floor.id);
      if (roomsOnFloor.length > 0) {
        this.loadRoomIntoPlanner(roomsOnFloor[0]);
      }
    }
    this.emit(StoreEvent.HOUSE_CHANGED);
  }

  /**
   * Switches the active room (and its parent floor), loading its layout into `PlannerStore`.
   * Permitted for all roles including `Viewer`.
   * @param {string} roomId
   * @param {{ switchToFocused?: boolean }} [options]
   */
  selectRoom(roomId, options = {}) {
    const room = this.rooms.get(roomId);
    if (!room) {
      return;
    }
    if (this.floors.has(room.floorId)) {
      this.activeFloorId = room.floorId;
    }
    if (options.switchToFocused) {
      this.viewMode = HouseViewMode.FOCUSED_ROOM;
    }
    if (this.activeRoomId !== room.id) {
      this.loadRoomIntoPlanner(room);
    }
    this.emit(StoreEvent.HOUSE_CHANGED);
  }

  /**
   * Records or immediately selects an inbound deep-link `(floorId, roomId)` target.
   * @param {{ floorId?: string | null, roomId?: string | null }} target
   */
  setPreferredNavigationTarget({ floorId = null, roomId = null }) {
    this.pendingDeepLinkTarget = { floorId, roomId };
    this.applyPendingNavigationTarget();
  }

  /**
   * @private
   */
  applyPendingNavigationTarget() {
    if (!this.pendingDeepLinkTarget) {
      return;
    }
    const { floorId, roomId } = this.pendingDeepLinkTarget;
    if (roomId && this.rooms.has(roomId)) {
      this.pendingDeepLinkTarget = null;
      this.selectRoom(roomId);
      return;
    }
    if (floorId && this.floors.has(floorId)) {
      this.selectFloor(floorId);
      if (!roomId) {
        this.pendingDeepLinkTarget = null;
      }
    }
  }

  /**
   * @private
   * @param {RoomModelV2} room
   */
  loadRoomIntoPlanner(room) {
    this.activeRoomId = room.id;
    this.isSyncingPlannerStore = true;
    try {
      this.plannerStore.setActivePolygonVertices(
        isNonRectangularPolygon(room.perimeter.vertices) ? room.perimeter.vertices : null
      );
      this.plannerStore.applyActiveRoomState({
        cfg: roomV2ToLegacyRoomConfig(room),
        furniture: room.furniture,
      });
    } finally {
      this.isSyncingPlannerStore = false;
    }
  }

  /**
   * Adds a new floor level and creates an initial room on that floor (`Owner`/`Editor`/Guest only).
   * @param {{ name?: string, levelIndex?: number, roomType?: import('../domain/enums.js').RoomTypeValue }} [params]
   * @returns {{ floor: FloorLevel, room: RoomModelV2 } | null}
   */
  addFloor(params = {}) {
    if (this.plannerStore.isReadOnly()) {
      return null;
    }
    if (this.floors.size >= MAX_FLOORS_PER_HOUSE) {
      this.plannerStore.setStatusMessage(
        `A house can have at most ${MAX_FLOORS_PER_HOUSE} floors.`,
        StatusTone.WARNING
      );
      return null;
    }
    const existingLevels = this.getFloors().map((f) => f.levelIndex);
    const nextLevel =
      typeof params.levelIndex === 'number' && Number.isFinite(params.levelIndex)
        ? Math.round(clamp(params.levelIndex, -5, 20))
        : Math.max(0, ...existingLevels) + 1;
    const defaultName =
      nextLevel <= 0 ? 'Basement' : nextLevel === 1 ? 'Main Floor' : `Floor ${nextLevel}`;
    const elevationIn = (nextLevel - 1) * (DEFAULT_CEILING_HEIGHT_IN + DEFAULT_FLOOR_THICKNESS_IN);

    const floor = createFloorLevel({
      name: sanitizeLabel(params.name ?? '', 80, defaultName),
      levelIndex: nextLevel,
      elevationIn,
      defaultCeilingHeightIn: DEFAULT_CEILING_HEIGHT_IN,
      floorThicknessIn: DEFAULT_FLOOR_THICKNESS_IN,
      openings: [],
    });

    const roomType = params.roomType ?? (nextLevel <= 0 ? RoomType.LIVING_ROOM : RoomType.BEDROOM);
    const room = createRoomFromPreset(roomType, {
      floorId: floor.id,
      name: `${floor.name} ${ROOM_TYPE_PRESETS[roomType].label}`,
      includeStarterFurniture: true,
    });

    this.floors.set(floor.id, floor);
    const sortedIds = [...this.getFloors()]
      .sort((a, b) => a.levelIndex - b.levelIndex)
      .map((f) => f.id);
    this.floorOrder = sortedIds;
    this.rooms.set(room.id, room);

    this.activeFloorId = floor.id;
    this.loadRoomIntoPlanner(room);
    this.emit(StoreEvent.HOUSE_CHANGED);
    this.notifyStructureMutation({ kind: 'floor_upsert', floorId: floor.id, roomId: room.id });
    return { floor, room };
  }

  /**
   * Renames an existing floor (`Owner`/`Editor`/Guest only).
   * @param {string} floorId
   * @param {string} name
   * @returns {boolean}
   */
  renameFloor(floorId, name) {
    if (this.plannerStore.isReadOnly()) {
      return false;
    }
    const existing = this.floors.get(floorId);
    if (!existing) {
      return false;
    }
    const updated = createFloorLevel({
      ...existing,
      name: sanitizeLabel(name, 80, existing.name),
    });
    this.floors.set(floorId, updated);
    this.emit(StoreEvent.HOUSE_CHANGED);
    this.notifyStructureMutation({ kind: 'floor_upsert', floorId });
    return true;
  }

  /**
   * Removes a floor and its rooms when at least 2 floors exist (`Owner`/`Editor`/Guest only).
   * @param {string} floorId
   * @returns {boolean}
   */
  removeFloor(floorId) {
    if (this.plannerStore.isReadOnly() || this.floors.size <= 1 || !this.floors.has(floorId)) {
      return false;
    }
    const removedRoomIds = this.getRoomsForFloor(floorId).map((r) => r.id);
    for (const rId of removedRoomIds) {
      this.rooms.delete(rId);
    }
    this.floors.delete(floorId);
    this.floorOrder = this.floorOrder.filter((id) => id !== floorId);
    if (this.activeDefaultFloorId === floorId) {
      this.activeDefaultFloorId = this.floorOrder[0] ?? DEFAULT_FLOOR_ID;
    }

    const fallbackFloor = this.getFloors()[0];
    this.activeFloorId = fallbackFloor.id;
    let fallbackRoom = this.getRoomsForFloor(fallbackFloor.id)[0] ?? this.getRooms()[0];
    if (!fallbackRoom) {
      fallbackRoom = createRoomFromPreset(RoomType.BEDROOM, {
        floorId: fallbackFloor.id,
        name: 'Main Room',
        includeStarterFurniture: true,
      });
      this.rooms.set(fallbackRoom.id, fallbackRoom);
    }
    this.loadRoomIntoPlanner(fallbackRoom);
    this.emit(StoreEvent.HOUSE_CHANGED);
    this.notifyStructureMutation({ kind: 'floor_delete', floorId, removedRoomIds });
    return true;
  }

  /**
   * Adds a new room on `floorId` from `ROOM_TYPE_PRESETS`, auto-placed without overlapping
   * existing rooms on that floor (`Owner`/`Editor`/Guest only).
   * @param {{ floorId?: string, roomType?: import('../domain/enums.js').RoomTypeValue, name?: string, includeStarterFurniture?: boolean }} [params]
   * @returns {RoomModelV2 | null}
   */
  addRoom(params = {}) {
    if (this.plannerStore.isReadOnly()) {
      return null;
    }
    const floorId =
      params.floorId && this.floors.has(params.floorId) ? params.floorId : this.activeFloorId;
    const roomType = params.roomType ?? RoomType.BEDROOM;
    const existingOnFloor = this.getRoomsForFloor(floorId);
    const presetLabel = ROOM_TYPE_PRESETS[roomType]?.label ?? 'Room';
    const sameTypeCount = existingOnFloor.filter((r) => r.roomType === roomType).length;
    const defaultName = sameTypeCount > 0 ? `${presetLabel} ${sameTypeCount + 1}` : presetLabel;

    const room = createRoomFromPreset(roomType, {
      floorId,
      name: sanitizeLabel(params.name ?? '', 120, defaultName),
      existingRooms: existingOnFloor,
      includeStarterFurniture: params.includeStarterFurniture ?? true,
    });

    this.rooms.set(room.id, room);
    this.activeFloorId = floorId;
    this.loadRoomIntoPlanner(room);
    this.emit(StoreEvent.HOUSE_CHANGED);
    this.notifyStructureMutation({ kind: 'room_upsert', roomId: room.id });
    return room;
  }

  /**
   * Renames an existing room (`Owner`/`Editor`/Guest only).
   * @param {string} roomId
   * @param {string} name
   * @returns {boolean}
   */
  renameRoom(roomId, name) {
    if (this.plannerStore.isReadOnly()) {
      return false;
    }
    const room = this.rooms.get(roomId);
    if (!room) {
      return false;
    }
    const updated = {
      ...room,
      name: sanitizeLabel(name, 120, room.name),
    };
    this.rooms.set(roomId, updated);
    this.emit(StoreEvent.HOUSE_CHANGED);
    this.notifyStructureMutation({ kind: 'room_upsert', roomId });
    return true;
  }

  /**
   * Removes a room when at least 2 rooms exist in the house (`Owner`/`Editor`/Guest only).
   * @param {string} roomId
   * @returns {boolean}
   */
  removeRoom(roomId) {
    if (this.plannerStore.isReadOnly() || this.rooms.size <= 1 || !this.rooms.has(roomId)) {
      return false;
    }
    const target = /** @type {RoomModelV2} */ (this.rooms.get(roomId));
    this.rooms.delete(roomId);

    const floor = this.floors.get(target.floorId);
    if (floor) {
      const filteredOpenings = floor.openings.filter(
        (link) => link.sideA.roomId !== roomId && link.sideB.roomId !== roomId
      );
      if (filteredOpenings.length !== floor.openings.length) {
        this.floors.set(floor.id, { ...floor, openings: filteredOpenings });
        this.notifyStructureMutation({ kind: 'floor_upsert', floorId: floor.id });
      }
    }

    if (this.activeRoomId === roomId) {
      const nextOnFloor = this.getRoomsForFloor(target.floorId)[0] ?? this.getRooms()[0];
      if (nextOnFloor) {
        this.activeFloorId = nextOnFloor.floorId;
        this.loadRoomIntoPlanner(nextOnFloor);
      }
    }
    this.emit(StoreEvent.HOUSE_CHANGED);
    this.notifyStructureMutation({ kind: 'room_delete', roomId, floorId: target.floorId });
    return true;
  }

  /**
   * Snaps `roomB` to `roomA` across a shared wall opening using 2D SE(2) `computeDoorwaySnapTransform`
   * and records the `WallOpeningLink` on their shared `FloorLevel` (`Owner`/`Editor`/Guest only).
   * @param {Object} params
   * @param {string} params.roomAId
   * @param {string} params.wallAId
   * @param {string} params.roomBId
   * @param {string} params.wallBId
   * @param {number} [params.sharedWallThicknessIn=DEFAULT_SHARED_WALL_THICKNESS_IN]
   * @returns {{ transform: import('../domain/roomPolygonMath.js').FloorTransform2D, openingLink: WallOpeningLink } | null}
   */
  connectRoomsByDoorway({
    roomAId,
    wallAId,
    roomBId,
    wallBId,
    sharedWallThicknessIn = DEFAULT_SHARED_WALL_THICKNESS_IN,
  }) {
    if (this.plannerStore.isReadOnly() || roomAId === roomBId) {
      return null;
    }
    const roomA = this.rooms.get(roomAId);
    const roomB = this.rooms.get(roomBId);
    if (!roomA || !roomB || roomA.floorId !== roomB.floorId) {
      return null;
    }
    const floor = this.floors.get(roomA.floorId);
    if (!floor) {
      return null;
    }

    const specA = resolveRoomWallDoorwaySpec(roomA, wallAId);
    const specB = resolveRoomWallDoorwaySpec(roomB, wallBId);
    const thickness = clamp(
      Number.isFinite(sharedWallThicknessIn)
        ? sharedWallThicknessIn
        : DEFAULT_SHARED_WALL_THICKNESS_IN,
      0,
      36
    );

    const snappedTransform = computeDoorwaySnapTransform(
      roomA,
      { wallId: specA.wallId, offsetIn: specA.offsetIn, widthIn: specA.widthIn },
      roomB,
      { wallId: specB.wallId, offsetIn: specB.offsetIn, widthIn: specB.widthIn },
      thickness
    );

    const updatedRoomB = {
      ...roomB,
      floorTransform: snappedTransform,
    };
    this.rooms.set(roomB.id, updatedRoomB);

    const linkId = `open-${roomA.id}-${specA.wallId}-${roomB.id}-${specB.wallId}`.slice(0, 96);
    /** @type {WallOpeningLink} */
    const openingLink = {
      id: linkId,
      sideA: {
        roomId: roomA.id,
        wallId: specA.wallId,
        featureId: specA.featureId,
        offsetIn: specA.offsetIn,
        widthIn: specA.widthIn,
      },
      sideB: {
        roomId: roomB.id,
        wallId: specB.wallId,
        featureId: specB.featureId,
        offsetIn: specB.offsetIn,
        widthIn: specB.widthIn,
      },
      sharedWallThicknessIn: thickness,
    };

    const withoutPair = floor.openings.filter(
      (existing) =>
        !(
          (existing.sideA.roomId === roomA.id && existing.sideB.roomId === roomB.id) ||
          (existing.sideA.roomId === roomB.id && existing.sideB.roomId === roomA.id)
        )
    );
    const nextOpenings = [...withoutPair, openingLink].slice(0, MAX_OPENINGS_PER_FLOOR);
    this.floors.set(floor.id, { ...floor, openings: nextOpenings });

    this.emit(StoreEvent.HOUSE_CHANGED);
    this.notifyStructureMutation({
      kind: 'floor_upsert',
      floorId: floor.id,
      roomId: updatedRoomB.id,
    });
    return { transform: snappedTransform, openingLink };
  }

  /**
   * Applies a validated v1 or v2 `RoomScanBundle` (including N-gon `perimeterVerticesIn`)
   * atomically onto the active `RoomModelV2` and `PlannerStore` (`Owner`/`Editor`/Guest only).
   * @param {import('../domain/roomScan.js').RoomScanBundle} bundle
   * @param {Set<string> | null} [selectedFeatureIds=null]
   * @param {boolean} [includePerimeter=true]
   * @returns {RoomModelV2 | null}
   */
  applyScanBundle(bundle, selectedFeatureIds = null, includePerimeter = true) {
    if (this.plannerStore.isReadOnly()) {
      return null;
    }
    const activeRoom = this.getActiveRoom();
    const { nextRoomV2 } = applyScanBundleToRoomV2(
      bundle,
      activeRoom,
      selectedFeatureIds,
      includePerimeter
    );
    this.rooms.set(nextRoomV2.id, nextRoomV2);
    this.loadRoomIntoPlanner(nextRoomV2);
    this.emit(StoreEvent.HOUSE_CHANGED);
    this.notifyStructureMutation({ kind: 'room_upsert', roomId: nextRoomV2.id });
    return nextRoomV2;
  }

  /**
   * Builds a complete `HouseModelV2` snapshot suitable for `serializeHouseEnvelopeV2` or cloud promotion.
   * @returns {HouseModelV2}
   */
  toHouseModelV2() {
    /** @type {Record<string, FloorLevel>} */
    const floorsObj = {};
    for (const floor of this.getFloors()) {
      floorsObj[floor.id] = floor;
    }
    /** @type {Record<string, RoomModelV2>} */
    const roomsObj = {};
    for (const [id, room] of this.rooms.entries()) {
      roomsObj[id] = room;
    }
    return {
      id: this.houseId,
      name: this.houseName,
      schemaVersion: 2,
      floorOrder: this.getFloors().map((f) => f.id),
      activeDefaultFloorId: this.floors.has(this.activeDefaultFloorId)
        ? this.activeDefaultFloorId
        : (this.getFloors()[0]?.id ?? DEFAULT_FLOOR_ID),
      floors: floorsObj,
      rooms: roomsObj,
      savedColors: this.plannerStore.getRoomColorPresets(),
    };
  }

  /**
   * Serializes the whole house to a v2 JSON string.
   * @returns {string}
   */
  exportHouseJson() {
    return serializeHouseEnvelopeV2(this.toHouseModelV2());
  }

  /**
   * Imports either a v1 single-room JSON layout or a v2 whole-house JSON envelope.
   * @param {string} rawJson
   * @returns {import('../domain/houseModel.js').HouseEnvelopeParseResult}
   */
  importHouseJson(rawJson) {
    if (this.plannerStore.isReadOnly()) {
      this.plannerStore.setStatusMessage('This shared house is read-only.', StatusTone.WARNING);
      return { ok: false, error: 'This shared house is read-only.' };
    }
    const parsed = deserializeHouseEnvelope(rawJson);
    if (!parsed.ok) {
      this.plannerStore.setStatusMessage(parsed.error, StatusTone.ERROR);
      return parsed;
    }
    this.replaceWithHouseModel(parsed.house, { isRemote: false });
    const roomCount = this.rooms.size;
    const floorCount = this.floors.size;
    this.plannerStore.setStatusMessage(
      `Loaded layout (${floorCount} floor${floorCount === 1 ? '' : 's'}, ${roomCount} room${roomCount === 1 ? '' : 's'}).`,
      StatusTone.INFO
    );
    return parsed;
  }

  /**
   * Replaces `HouseStore` state from a `HouseModelV2` (used by JSON import and cloud `onSnapshot`).
   * @param {HouseModelV2} house
   * @param {{ isRemote?: boolean }} [options]
   */
  replaceWithHouseModel(house, { isRemote = false } = {}) {
    this.isApplyingRemote = isRemote;
    try {
      this.houseId = house.id;
      this.houseName = sanitizeHouseName(house.name, DEFAULT_HOUSE_NAME);

      this.floors.clear();
      for (const [id, floor] of Object.entries(house.floors)) {
        this.floors.set(id, floor);
      }
      this.floorOrder = house.floorOrder.filter((id) => this.floors.has(id));
      if (this.floorOrder.length === 0) {
        this.floorOrder = Array.from(this.floors.keys());
      }
      this.activeDefaultFloorId = this.floors.has(house.activeDefaultFloorId)
        ? house.activeDefaultFloorId
        : (this.floorOrder[0] ?? DEFAULT_FLOOR_ID);

      this.rooms.clear();
      for (const [id, room] of Object.entries(house.rooms)) {
        this.rooms.set(id, room);
      }

      const preserveRoom = this.rooms.get(this.activeRoomId);
      const nextRoom =
        preserveRoom ?? this.getRoomsForFloor(this.activeDefaultFloorId)[0] ?? this.getRooms()[0];

      if (nextRoom) {
        this.activeFloorId = this.floors.has(nextRoom.floorId)
          ? nextRoom.floorId
          : this.activeDefaultFloorId;
        this.activeRoomId = nextRoom.id;
        this.isSyncingPlannerStore = true;
        try {
          this.plannerStore.setActivePolygonVertices(
            isNonRectangularPolygon(nextRoom.perimeter.vertices)
              ? nextRoom.perimeter.vertices
              : null
          );
          if (isRemote) {
            this.plannerStore.applyRemoteCloudSnapshot({
              cfg: roomV2ToLegacyRoomConfig(nextRoom),
              furniture: nextRoom.furniture,
            });
          } else {
            this.plannerStore.applyActiveRoomState({
              cfg: roomV2ToLegacyRoomConfig(nextRoom),
              furniture: nextRoom.furniture,
              savedColors: house.savedColors,
            });
          }
        } finally {
          this.isSyncingPlannerStore = false;
        }
      }

      this.applyPendingNavigationTarget();
      this.emit(StoreEvent.HOUSE_CHANGED);
      if (!isRemote) {
        this.notifyStructureMutation({ kind: 'house_replace' });
      }
    } finally {
      this.isApplyingRemote = false;
    }
  }

  /**
   * Resets back to a single clean local house after Sign-Out.
   */
  resetToLocalGuestHouse() {
    this.comments = [...this.localGuestComments];
    this.commentPinArmed = false;
    this.pendingCommentDraft = null;
    this.viewMode = HouseViewMode.FOCUSED_ROOM;
    this.plannerStore.setActivePolygonVertices(null);
    const defaultFloor = createFloorLevel({
      id: DEFAULT_FLOOR_ID,
      name: 'Main Floor',
      levelIndex: 1,
      elevationIn: 0,
      defaultCeilingHeightIn: this.plannerStore.getRoomConfig().ceilingH,
      floorThicknessIn: DEFAULT_FLOOR_THICKNESS_IN,
      openings: [],
    });
    const defaultRoom = legacyRoomConfigToRoomV2(
      this.plannerStore.getRoomConfig(),
      this.plannerStore.getFurnitureItems(),
      {
        id: DEFAULT_ROOM_ID,
        floorId: DEFAULT_FLOOR_ID,
        name: 'Main Room',
        roomType: RoomType.BEDROOM,
      }
    );
    this.houseId = 'local-house';
    this.houseName = DEFAULT_HOUSE_NAME;
    this.floorOrder = [defaultFloor.id];
    this.activeDefaultFloorId = defaultFloor.id;
    this.floors = new Map([[defaultFloor.id, defaultFloor]]);
    this.rooms = new Map([[defaultRoom.id, defaultRoom]]);
    this.activeFloorId = defaultFloor.id;
    this.activeRoomId = defaultRoom.id;
    this.emit(StoreEvent.HOUSE_CHANGED);
    this.emit(StoreEvent.COMMENTS_CHANGED);
  }

  // =========================================================================
  // 3D Spatial & Threaded Comments (All Roles: Owner, Editor, Viewer, Guest)
  // =========================================================================

  /**
   * Returns all comments for the active house (cloud or local Guest).
   * @returns {ReadonlyArray<CommentRecord>}
   */
  getComments() {
    return this.comments;
  }

  /**
   * Replaces the live comment list from a cloud `onSnapshot` listener.
   * @param {ReadonlyArray<CommentRecord>} remoteComments
   */
  setCloudCommentsSnapshot(remoteComments) {
    this.comments = [...remoteComments];
    this.emit(StoreEvent.COMMENTS_CHANGED);
  }

  /**
   * @returns {boolean}
   */
  areCommentPinsVisible() {
    return this.showCommentPins;
  }

  /**
   * @param {boolean} visible
   */
  setCommentPinsVisible(visible) {
    const next = Boolean(visible);
    if (this.showCommentPins === next) {
      return;
    }
    this.showCommentPins = next;
    this.emit(StoreEvent.COMMENTS_CHANGED);
  }

  /**
   * @returns {boolean}
   */
  isCommentPinModeArmed() {
    return this.commentPinArmed;
  }

  /**
   * Arms or disarms 3D comment pin drop mode on the canvas.
   * @param {boolean} armed
   */
  setCommentPinModeArmed(armed) {
    const next = Boolean(armed);
    if (this.commentPinArmed === next) {
      return;
    }
    this.commentPinArmed = next;
    this.emit(StoreEvent.COMMENTS_CHANGED);
  }

  /**
   * @returns {PendingCommentDraft | null}
   */
  getPendingCommentDraft() {
    return this.pendingCommentDraft;
  }

  /**
   * Opens or clears a pending 3D spatial comment draft for the composer dialog/panel.
   * @param {PendingCommentDraft | null} draft
   */
  setPendingCommentDraft(draft) {
    this.pendingCommentDraft = draft;
    if (draft) {
      this.commentPinArmed = false;
    }
    this.emit(StoreEvent.COMMENTS_CHANGED);
  }

  /**
   * @returns {string | null}
   */
  getHighlightedCommentId() {
    return this.highlightedCommentId;
  }

  /**
   * @param {string | null} commentId
   */
  setHighlightedCommentId(commentId) {
    if (this.highlightedCommentId === commentId) {
      return;
    }
    this.highlightedCommentId = commentId;
    this.emit(StoreEvent.COMMENTS_CHANGED);
  }

  /**
   * Returns `{ uid, displayName, role, isCloudActive }` for permission checks in comment views.
   * @returns {{ uid: string, displayName: string, role: import('../domain/enums.js').HouseRoleValue | null, isCloudActive: boolean }}
   */
  getCurrentCommentActor() {
    const ctx = this.cloudCommentAdapter?.getActorContext();
    if (ctx && ctx.isCloudActive && ctx.uid) {
      return {
        uid: ctx.uid,
        displayName: sanitizeDisplayName(ctx.displayName, 'Family Member'),
        role: ctx.role,
        isCloudActive: true,
      };
    }
    return {
      uid: GUEST_AUTHOR_UID,
      displayName: GUEST_AUTHOR_NAME,
      role: null,
      isCloudActive: false,
    };
  }

  /**
   * Creates a new 3D spatial or room-level comment or threaded reply (`Owner`, `Editor`, `Viewer`, or Guest).
   * @param {CreateCommentInput} input
   * @returns {Promise<CommentRecord>}
   */
  async addComment(input) {
    const safeText = sanitizeCommentText(input.text);
    if (!safeText) {
      throw new Error('Comment text cannot be empty.');
    }
    const floorId = input.floorId ?? this.activeFloorId;
    const roomId = input.roomId ?? this.activeRoomId;
    const targetKind = input.targetKind ?? CommentTargetKind.ROOM;

    const actor = this.getCurrentCommentActor();
    if (actor.isCloudActive && this.cloudCommentAdapter) {
      const created = await this.cloudCommentAdapter.createComment({
        ...input,
        floorId,
        roomId,
        targetKind,
        text: safeText,
      });
      this.pendingCommentDraft = null;
      this.highlightedCommentId = created.parentCommentId ?? created.id;
      this.emit(StoreEvent.COMMENTS_CHANGED);
      return created;
    }

    const nowMs = Date.now();
    /** @type {CommentRecord} */
    const localRecord = {
      id: `comment-local-${localCommentSeq++}`,
      floorId,
      roomId,
      targetKind,
      targetId: input.targetId ?? null,
      anchorPosIn: validateAnchorPosIn(input.anchorPosIn ?? null),
      cameraBookmark: validateCameraBookmark(input.cameraBookmark ?? null),
      parentCommentId: input.parentCommentId ?? null,
      authorUid: actor.uid,
      authorName: actor.displayName,
      text: safeText,
      status: CommentStatus.OPEN,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
    };
    this.localGuestComments = [...this.localGuestComments, localRecord];
    this.comments = [...this.localGuestComments];
    this.pendingCommentDraft = null;
    this.highlightedCommentId = localRecord.parentCommentId ?? localRecord.id;
    this.emit(StoreEvent.COMMENTS_CHANGED);
    return localRecord;
  }

  /**
   * Edits an existing comment's text (author only).
   * @param {string} commentId
   * @param {string} newText
   * @returns {Promise<void>}
   */
  async editCommentText(commentId, newText) {
    const safeText = sanitizeCommentText(newText);
    if (!safeText) {
      throw new Error('Comment text cannot be empty.');
    }
    const existing = this.comments.find((c) => c.id === commentId);
    if (!existing) {
      return;
    }
    const actor = this.getCurrentCommentActor();
    if (!canEditCommentText(existing, actor.uid)) {
      throw new Error('Only the comment author can edit this comment.');
    }
    if (actor.isCloudActive && this.cloudCommentAdapter) {
      await this.cloudCommentAdapter.editCommentText(commentId, safeText);
      return;
    }
    const nowMs = Date.now();
    this.localGuestComments = this.localGuestComments.map((c) =>
      c.id === commentId ? { ...c, text: safeText, updatedAtMs: nowMs } : c
    );
    this.comments = [...this.localGuestComments];
    this.emit(StoreEvent.COMMENTS_CHANGED);
  }

  /**
   * Resolves or reopens a comment thread (`author`, `Owner`, `Editor`, or Guest).
   * @param {string} commentId
   * @param {import('../domain/enums.js').CommentStatusValue} [explicitStatus]
   * @returns {Promise<void>}
   */
  async toggleCommentStatus(commentId, explicitStatus) {
    const existing = this.comments.find((c) => c.id === commentId);
    if (!existing) {
      return;
    }
    const actor = this.getCurrentCommentActor();
    const allowed = actor.isCloudActive
      ? canToggleCommentStatus(existing, actor.uid, actor.role)
      : true;
    if (!allowed) {
      throw new Error('You do not have permission to change this comment status.');
    }
    const nextStatus =
      explicitStatus ??
      (existing.status === CommentStatus.OPEN ? CommentStatus.RESOLVED : CommentStatus.OPEN);

    if (actor.isCloudActive && this.cloudCommentAdapter) {
      await this.cloudCommentAdapter.toggleCommentStatus(commentId, nextStatus);
      return;
    }
    const nowMs = Date.now();
    this.localGuestComments = this.localGuestComments.map((c) =>
      c.id === commentId ? { ...c, status: nextStatus, updatedAtMs: nowMs } : c
    );
    this.comments = [...this.localGuestComments];
    this.emit(StoreEvent.COMMENTS_CHANGED);
  }

  /**
   * Deletes a comment (and its child replies when deleting a root thread in local mode;
   * author or `Owner` in cloud mode).
   * @param {string} commentId
   * @returns {Promise<void>}
   */
  async deleteComment(commentId) {
    const existing = this.comments.find((c) => c.id === commentId);
    if (!existing) {
      return;
    }
    const actor = this.getCurrentCommentActor();
    const allowed = actor.isCloudActive ? canDeleteComment(existing, actor.uid, actor.role) : true;
    if (!allowed) {
      throw new Error('Only the comment author or house owner can delete this comment.');
    }
    if (actor.isCloudActive && this.cloudCommentAdapter) {
      await this.cloudCommentAdapter.deleteComment(commentId);
      return;
    }
    this.localGuestComments = this.localGuestComments.filter(
      (c) => c.id !== commentId && c.parentCommentId !== commentId
    );
    this.comments = [...this.localGuestComments];
    if (this.highlightedCommentId === commentId) {
      this.highlightedCommentId = null;
    }
    this.emit(StoreEvent.COMMENTS_CHANGED);
  }

  /**
   * Detaches `PlannerStore` listeners.
   */
  destroy() {
    for (const unsub of this.unsubs) {
      unsub();
    }
    this.unsubs = [];
    this.listeners.clear();
  }
}
