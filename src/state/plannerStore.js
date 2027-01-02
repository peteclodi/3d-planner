import {
  ClosetVisitor,
  DoorHinge,
  DoorId,
  DoorSwingDirection,
  StatusTone,
  StoreEvent,
} from '../domain/enums.js';
import {
  createFurnitureItem,
  createPhotoLayoutItems,
  DIMENSION_LIMITS,
  getCatalogItemByType,
  isDrawerFurnitureType,
  isValidFurnitureType,
  sanitizeDrawerConfig,
  sanitizeHexColor,
} from '../domain/furnitureCatalog.js';
import {
  clamp,
  normalizeAngleDeg,
  resolveSolidPlacement,
  snapValue,
} from '../domain/geometryMath.js';
import {
  promoteScannedBoxToParametric,
  sanitizeMaterialSlots,
  sanitizeParametricConfig,
  syncDrawerConfigFromParametric,
} from '../domain/parametricFurniture.js';
import { clampItemToPolygonRoom } from '../domain/roomPolygonMath.js';
import {
  createRoomConfig,
  DEFAULT_ROOM_CONFIG,
  isRoomConfigKey,
  normalizeRoomConfigInvariants,
  sanitizeRoomConfigValue,
  syncGlassBlockConfig,
  wallColorKeyFor,
} from '../domain/roomConfig.js';

/**
 * @typedef {Object} ViewHelpersState
 * @property {boolean} showGrid
 * @property {boolean} showSwings
 * @property {boolean} showCeiling
 * @property {boolean} autoCutaway
 * @property {boolean} showLabels
 */

/**
 * @typedef {Object} StatusMessage
 * @property {string} text
 * @property {import('../domain/enums.js').StatusToneValue} tone
 */

/** @typedef {() => void} StoreListener */

/**
 * Centralized reactive store managing room config, furniture items, selection,
 * helper flags, snap increments, clearance warnings, and status messages.
 * Zero DOM or Three.js dependencies.
 */
export class PlannerStore {
  /**
   * @param {import('../domain/clearanceRules.js').ClearanceEvaluator} clearanceEvaluator
   */
  constructor(clearanceEvaluator) {
    /** @private */
    this.clearanceEvaluator = clearanceEvaluator;

    /** @type {import('../domain/roomConfig.js').RoomConfig} */
    this.roomConfig = createRoomConfig();

    /** @type {import('../domain/furnitureCatalog.js').FurnitureItem[]} */
    this.furnitureItems = [];

    /** @type {string | null} */
    this.selectedItemId = null;

    /** @type {number} */
    this.snapInches = 1;

    /** @type {ViewHelpersState} */
    this.helpers = {
      showGrid: true,
      showSwings: true,
      showCeiling: false,
      autoCutaway: true,
      showLabels: true,
    };

    /** @type {import('../domain/clearanceRules.js').ClearanceWarning[]} */
    this.warnings = [];

    /** @type {StatusMessage | null} */
    this.statusMessage = null;

    /** @type {string[]} */
    this.savedColors = [];

    /** @type {import('../domain/enums.js').ClosetVisitorValue} */
    this.closetVisitor = ClosetVisitor.SULLEY;

    /** @type {boolean} */
    this.nighttime = false;

    /** @type {string} */
    this.clockTimeLabel = '';

    /** @type {boolean} */
    this.readOnly = false;

    /** @type {import('../domain/enums.js').HouseRoleValue | null} */
    this.activeHouseRole = null;

    /** @type {import('../domain/roomPolygonMath.js').Vertex2D[] | null} */
    this.activePolygonVertices = null;

    /** @type {Map<string, Set<StoreListener>>} */
    this.listeners = new Map();
  }

  /**
   * Subscribes to a store event. Returns an unsubscribe function.
   * @param {import('../domain/enums.js').StoreEventValue} eventName
   * @param {StoreListener} listener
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
    if (!set) {
      return;
    }
    for (const listener of set) {
      listener();
    }
  }

  /**
   * @private
   */
  recomputeWarnings() {
    this.warnings = this.clearanceEvaluator.evaluateAll(this.furnitureItems, this.roomConfig);
    this.emit(StoreEvent.WARNINGS_CHANGED);
  }

  /**
   * Returns a shallow copy of the current room configuration.
   * @returns {import('../domain/roomConfig.js').RoomConfig}
   */
  getRoomConfig() {
    return { ...this.roomConfig };
  }

  /**
   * Returns the current list of furniture items.
   * @returns {ReadonlyArray<import('../domain/furnitureCatalog.js').FurnitureItem>}
   */
  getFurnitureItems() {
    return this.furnitureItems;
  }

  /**
   * Returns the currently selected furniture item, or null.
   * @returns {import('../domain/furnitureCatalog.js').FurnitureItem | null}
   */
  getSelectedItem() {
    if (!this.selectedItemId) {
      return null;
    }
    return this.furnitureItems.find((item) => item.id === this.selectedItemId) ?? null;
  }

  /**
   * Returns a copy of view helper visibility flags.
   * @returns {ViewHelpersState}
   */
  getHelpers() {
    return { ...this.helpers };
  }

  /**
   * Returns the active clearance warnings.
   * @returns {ReadonlyArray<import('../domain/clearanceRules.js').ClearanceWarning>}
   */
  getWarnings() {
    return this.warnings;
  }

  /**
   * Returns the current transient status message, or null.
   * @returns {StatusMessage | null}
   */
  getStatusMessage() {
    return this.statusMessage;
  }

  /**
   * Returns the current Monsters Inc closet easter egg visitor.
   * @returns {import('../domain/enums.js').ClosetVisitorValue}
   */
  getClosetVisitor() {
    return this.closetVisitor;
  }

  /**
   * Returns true when the app's accelerated clock is in nighttime (8:00 PM – 7:00 AM).
   * @returns {boolean}
   */
  isNighttime() {
    return this.nighttime;
  }

  /**
   * Returns the current formatted internal clock label (empty when unset).
   * @returns {string}
   */
  getClockTimeLabel() {
    return this.clockTimeLabel;
  }

  /**
   * Updates the store's simulated clock state and emits CLOCK_CHANGED when it changes.
   * @param {boolean} isNighttime
   * @param {string} [timeLabel='']
   */
  setClockState(isNighttime, timeLabel = '') {
    const nextNight = Boolean(isNighttime);
    const nextLabel = String(timeLabel);
    if (this.nighttime === nextNight && this.clockTimeLabel === nextLabel) {
      return;
    }
    this.nighttime = nextNight;
    this.clockTimeLabel = nextLabel;
    this.emit(StoreEvent.CLOCK_CHANGED);
  }

  /**
   * Returns true when the active household role is read-only (`Viewer`).
   * @returns {boolean}
   */
  isReadOnly() {
    return this.readOnly;
  }

  /**
   * Returns the active cloud household role (`owner` | `editor` | `viewer`), or `null` in local Guest mode.
   * @returns {import('../domain/enums.js').HouseRoleValue | null}
   */
  getActiveHouseRole() {
    return this.activeHouseRole;
  }

  /**
   * Toggles `Viewer` read-only protection for mutating room/furniture operations
   * while keeping selection inspection, camera presets, and view helpers active.
   * @param {boolean} isReadOnly
   * @param {import('../domain/enums.js').HouseRoleValue | null} [role=null]
   */
  setReadOnlyMode(isReadOnly, role = null) {
    const nextReadOnly = Boolean(isReadOnly);
    const nextRole = role ?? null;
    if (this.readOnly === nextReadOnly && this.activeHouseRole === nextRole) {
      return;
    }
    this.readOnly = nextReadOnly;
    this.activeHouseRole = nextRole;
    this.emit(StoreEvent.READ_ONLY_CHANGED);
  }

  /**
   * Sets or clears an active non-rectangular N-gon room polygon (`>= 3` vertices) so
   * furniture placement and floor dragging clamp inside L-shaped / alcove room perimeters.
   * @param {ReadonlyArray<import('../domain/roomPolygonMath.js').Vertex2D> | null} vertices
   */
  setActivePolygonVertices(vertices) {
    this.activePolygonVertices =
      Array.isArray(vertices) && vertices.length >= 3
        ? vertices.map((v) => ({ xIn: v.xIn, zIn: v.zIn }))
        : null;
  }

  /**
   * Returns a copy of the active non-rectangular room polygon vertices, or `null` for standard rectangles.
   * @returns {import('../domain/roomPolygonMath.js').Vertex2D[] | null}
   */
  getActivePolygonVertices() {
    return this.activePolygonVertices
      ? this.activePolygonVertices.map((v) => ({ xIn: v.xIn, zIn: v.zIn }))
      : null;
  }

  /**
   * Resolves solid furniture placement against both rectangular `roomConfig` / sibling items
   * and any active non-rectangular N-gon polygon boundary.
   * @private
   * @param {import('../domain/furnitureCatalog.js').FurnitureItem} candidate
   * @param {ReadonlyArray<import('../domain/furnitureCatalog.js').FurnitureItem>} existingItems
   * @param {{ x: number, z: number }} [preferredOrigin]
   * @returns {{ x: number, z: number }}
   */
  resolvePlacementInActivePerimeter(candidate, existingItems, preferredOrigin) {
    const pos = resolveSolidPlacement(candidate, existingItems, this.roomConfig, preferredOrigin);
    if (!this.activePolygonVertices) {
      return pos;
    }
    return clampItemToPolygonRoom({ ...candidate, x: pos.x, z: pos.z }, this.activePolygonVertices);
  }

  /**
   * Emits a cross-store domain event (`HOUSE_CHANGED`, `COMMENTS_CHANGED`) to `PlannerStore` subscribers.
   * @param {import('../domain/enums.js').StoreEventValue} eventName
   */
  notifyExternalEvent(eventName) {
    this.emit(eventName);
  }

  /**
   * Loads the active room's configuration and furniture into `PlannerStore` during room/floor
   * navigation (permitted in `Viewer` read-only mode because switching rooms is non-mutating).
   * @param {{ cfg: import('../domain/roomConfig.js').RoomConfig, furniture: ReadonlyArray<import('../domain/furnitureCatalog.js').FurnitureItem>, savedColors?: ReadonlyArray<string> }} snapshot
   */
  applyActiveRoomState(snapshot) {
    this.roomConfig = createRoomConfig(snapshot.cfg);
    this.furnitureItems = snapshot.furniture.map((item) => ({
      ...item,
      ...(item.drawerConfig ? { drawerConfig: { ...item.drawerConfig } } : {}),
      ...(item.parametricConfig ? { parametricConfig: { ...item.parametricConfig } } : {}),
      ...(item.materialSlots ? { materialSlots: { ...item.materialSlots } } : {}),
    }));
    if (Array.isArray(snapshot.savedColors)) {
      for (const color of snapshot.savedColors) {
        this.recordRoomColor(color);
      }
    }
    for (const item of this.furnitureItems) {
      this.recordRoomColor(item.color);
    }
    this.reclampAllFurniture();
    this.selectedItemId = null;
    this.emit(StoreEvent.ROOM_CHANGED);
    this.emit(StoreEvent.FURNITURE_CHANGED);
    this.emit(StoreEvent.SELECTION_CHANGED);
    this.recomputeWarnings();
  }

  /**
   * Applies an authoritative remote cloud room snapshot (used by Firestore `onSnapshot`
   * even while `this.readOnly` is `true` for `Viewer`s).
   * @param {{ cfg: import('../domain/roomConfig.js').RoomConfig, furniture: import('../domain/furnitureCatalog.js').FurnitureItem[] }} snapshot
   */
  applyRemoteCloudSnapshot(snapshot) {
    this.roomConfig = createRoomConfig(snapshot.cfg);
    this.furnitureItems = [...snapshot.furniture];
    for (const item of this.furnitureItems) {
      this.recordRoomColor(item.color);
    }
    this.reclampAllFurniture();
    const prevSelected = this.selectedItemId;
    if (prevSelected && !this.furnitureItems.some((item) => item.id === prevSelected)) {
      this.selectedItemId = null;
    }
    this.emit(StoreEvent.ROOM_CHANGED);
    this.emit(StoreEvent.FURNITURE_CHANGED);
    this.emit(StoreEvent.SELECTION_CHANGED);
    this.recomputeWarnings();
  }

  /**
   * Updates a single allow-listed room configuration property.
   * @param {string} key
   * @param {number | string | boolean} value
   */
  updateRoomConfig(key, value) {
    if (this.readOnly || !isRoomConfigKey(key)) {
      return;
    }
    const prevClosetOpen = this.roomConfig.closetOpen;
    const nextConfig = {
      ...this.roomConfig,
      [key]: sanitizeRoomConfigValue(key, value),
    };
    if (key === 'closetOpen' && !prevClosetOpen && nextConfig.closetOpen) {
      this.closetVisitor =
        this.closetVisitor === ClosetVisitor.SULLEY ? ClosetVisitor.MIKE : ClosetVisitor.SULLEY;
    }
    syncGlassBlockConfig(nextConfig, key);
    this.roomConfig = normalizeRoomConfigInvariants(nextConfig);
    const itemsMoved = this.reclampAllFurniture();
    this.emit(StoreEvent.ROOM_CHANGED);
    if (itemsMoved) {
      this.emit(StoreEvent.FURNITURE_CHANGED);
    }
    this.recomputeWarnings();
  }

  /**
   * Toggles a door's open/closed state.
   * @param {import('../domain/enums.js').DoorIdValue} doorId
   */
  toggleDoorOpen(doorId) {
    const key = doorId === DoorId.CLOSET ? 'closetOpen' : 'doorOpen';
    this.updateRoomConfig(key, !this.roomConfig[key]);
  }

  /**
   * Toggles a door's hinge side between Left and Right.
   * @param {import('../domain/enums.js').DoorIdValue} doorId
   */
  toggleDoorHinge(doorId) {
    const key = doorId === DoorId.CLOSET ? 'closetHinge' : 'doorHinge';
    const next = this.roomConfig[key] === DoorHinge.RIGHT ? DoorHinge.LEFT : DoorHinge.RIGHT;
    this.updateRoomConfig(key, next);
  }

  /**
   * Toggles a door's swing direction between Inward and Outward.
   * @param {import('../domain/enums.js').DoorIdValue} doorId
   */
  toggleDoorSwing(doorId) {
    const key = doorId === DoorId.CLOSET ? 'closetSwing' : 'doorSwing';
    const next =
      this.roomConfig[key] === DoorSwingDirection.INWARD
        ? DoorSwingDirection.OUTWARD
        : DoorSwingDirection.INWARD;
    this.updateRoomConfig(key, next);
  }

  /**
   * Records a valid hex color in the room's stored color preset history.
   * @private
   * @param {string} hex
   */
  recordRoomColor(hex) {
    const normalized = sanitizeHexColor(hex, '');
    if (!normalized) {
      return;
    }
    const existing = this.savedColors.filter((entry) => entry !== normalized);
    this.savedColors = [normalized, ...existing].slice(0, 32);
  }

  /**
   * Returns deduplicated lowercase `#rrggbb` color presets from current wall finishes,
   * placed furniture items, and previously used room colors.
   * @returns {string[]}
   */
  getRoomColorPresets() {
    /** @type {Set<string>} */
    const presets = new Set();
    const pineFallback = '#9c5a2b';
    const wallColors = [
      this.roomConfig.northWallColor || pineFallback,
      this.roomConfig.southWallColor || pineFallback,
      this.roomConfig.eastWallColor || '#a8d5ee',
      this.roomConfig.westWallColor || pineFallback,
    ];
    for (const color of wallColors) {
      const safe = sanitizeHexColor(color, '');
      if (safe) {
        presets.add(safe);
      }
    }
    for (const item of this.furnitureItems) {
      const safe = sanitizeHexColor(item.color, '');
      if (safe) {
        presets.add(safe);
      }
    }
    for (const color of this.savedColors) {
      const safe = sanitizeHexColor(color, '');
      if (safe) {
        presets.add(safe);
      }
    }
    return Array.from(presets).slice(0, 24);
  }

  /**
   * Sets a wall's custom paint color (or empty string for natural pine).
   * @param {import('../domain/enums.js').WallIdValue} wallId
   * @param {string} color
   */
  setWallColor(wallId, color) {
    if (this.readOnly) {
      return;
    }
    this.recordRoomColor(color);
    const key = wallColorKeyFor(wallId);
    this.updateRoomConfig(key, color);
  }

  /**
   * Resets a wall's finish back to its default configuration.
   * @param {import('../domain/enums.js').WallIdValue} wallId
   */
  resetWallColor(wallId) {
    const key = wallColorKeyFor(wallId);
    this.updateRoomConfig(key, DEFAULT_ROOM_CONFIG[key]);
  }

  /**
   * Applies a partial allow-listed room configuration patch atomically,
   * preserving existing values for omitted keys and enforcing geometric invariants.
   * @param {Record<string, unknown>} patch
   */
  applyRoomConfigPatch(patch) {
    if (this.readOnly || !patch || typeof patch !== 'object' || Array.isArray(patch)) {
      return;
    }
    const merged = { ...this.roomConfig };
    /** @type {Record<string, unknown>} */
    const mutable = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (merged));
    let changed = false;
    /** @type {string[]} */
    const gbKeys = [];
    for (const [key, value] of Object.entries(patch)) {
      if (!isRoomConfigKey(key)) {
        continue;
      }
      const nextVal = sanitizeRoomConfigValue(key, value);
      if (mutable[key] !== nextVal) {
        mutable[key] = nextVal;
        changed = true;
      }
      if (key.startsWith('gb')) {
        gbKeys.push(key);
      }
    }
    if (!changed) {
      return;
    }
    for (const gbKey of gbKeys) {
      syncGlassBlockConfig(merged, gbKey);
    }
    this.roomConfig = normalizeRoomConfigInvariants(merged);
    const itemsMoved = this.reclampAllFurniture();
    this.emit(StoreEvent.ROOM_CHANGED);
    if (itemsMoved) {
      this.emit(StoreEvent.FURNITURE_CHANGED);
    }
    this.recomputeWarnings();
  }

  /**
   * Replaces the full room configuration with sanitized values.
   * @param {Record<string, unknown>} cfg
   */
  setRoomConfig(cfg) {
    if (this.readOnly) {
      return;
    }
    this.roomConfig = createRoomConfig(cfg);
    const itemsMoved = this.reclampAllFurniture();
    this.emit(StoreEvent.ROOM_CHANGED);
    if (itemsMoved) {
      this.emit(StoreEvent.FURNITURE_CHANGED);
    }
    this.recomputeWarnings();
  }

  /**
   * Adds a new furniture item and selects it.
   * When `this.readOnly` is active (`Viewer` role), rejects the mutation without altering state.
   * @param {Pick<import('../domain/furnitureCatalog.js').FurnitureItem, 'type' | 'name' | 'w' | 'd' | 'h' | 'color'>} def
   * @param {{ x?: number, z?: number, angle?: number }} [positionOverrides]
   * @returns {import('../domain/furnitureCatalog.js').FurnitureItem}
   */
  addFurniture(def, positionOverrides = {}) {
    const rawX =
      positionOverrides.x !== undefined ? positionOverrides.x : this.roomConfig.width / 2;
    const rawZ =
      positionOverrides.z !== undefined ? positionOverrides.z : this.roomConfig.length / 2;
    const candidate = createFurnitureItem(def, {
      x: rawX,
      z: rawZ,
      angle: positionOverrides.angle ?? 0,
    });
    if (this.readOnly) {
      return candidate;
    }
    const pos = this.resolvePlacementInActivePerimeter(candidate, this.furnitureItems);
    const item = { ...candidate, x: pos.x, z: pos.z };
    this.recordRoomColor(item.color);
    this.furnitureItems = [...this.furnitureItems, item];
    this.selectedItemId = item.id;
    this.emit(StoreEvent.FURNITURE_CHANGED);
    this.emit(StoreEvent.SELECTION_CHANGED);
    this.recomputeWarnings();
    return item;
  }

  /**
   * Moves a furniture item, applying grid snap, wall/baseboard clamping,
   * and solid furniture-to-furniture collision resolution.
   * @param {string} id
   * @param {number} rawX
   * @param {number} rawZ
   */
  updateFurniturePosition(id, rawX, rawZ) {
    if (this.readOnly) {
      return;
    }
    const index = this.furnitureItems.findIndex((item) => item.id === id);
    if (index === -1) {
      return;
    }
    const current = this.furnitureItems[index];
    const snappedX = snapValue(rawX, this.snapInches);
    const snappedZ = snapValue(rawZ, this.snapInches);
    const resolved = this.resolvePlacementInActivePerimeter(
      { ...current, x: snappedX, z: snappedZ },
      this.furnitureItems,
      { x: current.x, z: current.z }
    );
    if (current.x === resolved.x && current.z === resolved.z) {
      return;
    }
    const updated = { ...current, x: resolved.x, z: resolved.z };
    this.furnitureItems = [
      ...this.furnitureItems.slice(0, index),
      updated,
      ...this.furnitureItems.slice(index + 1),
    ];
    this.emit(StoreEvent.FURNITURE_CHANGED);
    this.recomputeWarnings();
  }

  /**
   * Updates the dimensions of the currently selected item and keeps it solid inside the room.
   * @param {number} w
   * @param {number} d
   * @param {number} h
   */
  updateSelectedDimensions(w, d, h) {
    if (this.readOnly) {
      return;
    }
    const selected = this.getSelectedItem();
    if (!selected) {
      return;
    }
    const nextW =
      Number.isFinite(w) && w > 0
        ? clamp(w, DIMENSION_LIMITS.w.min, DIMENSION_LIMITS.w.max)
        : selected.w;
    const nextD =
      Number.isFinite(d) && d > 0
        ? clamp(d, DIMENSION_LIMITS.d.min, DIMENSION_LIMITS.d.max)
        : selected.d;
    const nextH =
      Number.isFinite(h) && h > 0
        ? clamp(h, DIMENSION_LIMITS.h.min, DIMENSION_LIMITS.h.max)
        : selected.h;

    const resized = { ...selected, w: nextW, d: nextD, h: nextH };
    const pos = this.resolvePlacementInActivePerimeter(resized, this.furnitureItems, {
      x: selected.x,
      z: selected.z,
    });
    this.replaceSelected({ ...resized, x: pos.x, z: pos.z });
  }

  /**
   * Sets the rotation angle (degrees) of the currently selected item.
   * @param {number} deg
   */
  updateSelectedAngle(deg) {
    if (this.readOnly) {
      return;
    }
    const selected = this.getSelectedItem();
    if (!selected || !Number.isFinite(deg)) {
      return;
    }
    const rotated = { ...selected, angle: normalizeAngleDeg(deg) };
    const pos = resolveSolidPlacement(rotated, this.furnitureItems, this.roomConfig, {
      x: selected.x,
      z: selected.z,
    });
    this.replaceSelected({ ...rotated, x: pos.x, z: pos.z });
  }

  /**
   * Rotates a furniture item by a relative delta in degrees.
   * @param {string} itemId
   * @param {number} deltaDeg
   */
  rotateFurnitureById(itemId, deltaDeg) {
    if (this.readOnly || !Number.isFinite(deltaDeg)) {
      return;
    }
    const item = this.furnitureItems.find((entry) => entry.id === itemId);
    if (!item) {
      return;
    }
    const rotated = { ...item, angle: normalizeAngleDeg(item.angle + deltaDeg) };
    const pos = resolveSolidPlacement(rotated, this.furnitureItems, this.roomConfig, {
      x: item.x,
      z: item.z,
    });
    this.replaceItem({ ...rotated, x: pos.x, z: pos.z });
  }

  /**
   * Rotates the currently selected item by a relative delta in degrees.
   * @param {number} deltaDeg
   */
  rotateSelected(deltaDeg) {
    if (this.selectedItemId) {
      this.rotateFurnitureById(this.selectedItemId, deltaDeg);
    }
  }

  /**
   * Updates a furniture item's hex color.
   * @param {string} itemId
   * @param {string} hexColor
   */
  updateFurnitureColorById(itemId, hexColor) {
    if (this.readOnly) {
      return;
    }
    const item = this.furnitureItems.find((entry) => entry.id === itemId);
    if (!item) {
      return;
    }
    const safeColor = sanitizeHexColor(hexColor, item.color);
    this.recordRoomColor(safeColor);
    this.replaceItem({ ...item, color: safeColor });
  }

  /**
   * Updates drawer layout or sizing settings for the currently selected dresser/nightstand.
   * @param {Partial<import('../domain/furnitureCatalog.js').DrawerConfig>} partial
   */
  updateSelectedDrawerConfig(partial) {
    if (this.readOnly) {
      return;
    }
    const selected = this.getSelectedItem();
    if (!selected || !isDrawerFurnitureType(selected.type)) {
      return;
    }
    const merged = { ...(selected.drawerConfig ?? {}), ...partial };
    const drawerConfig = sanitizeDrawerConfig(merged, selected.type);
    const parametricConfig = sanitizeParametricConfig(
      {
        ...(selected.parametricConfig ?? {}),
        drawerLayout: drawerConfig.layout,
        drawerSizeProfile: drawerConfig.sizeProfile,
        drawerRows: drawerConfig.rows,
        drawerCols: drawerConfig.cols,
      },
      selected.type,
      drawerConfig
    );
    this.replaceSelected({ ...selected, drawerConfig, parametricConfig });
  }

  /**
   * Updates parametric archetype options for the currently selected furniture item,
   * keeping `drawerConfig` and compound-OBB room/collision placement synchronized.
   * @param {Partial<import('../domain/parametricFurniture.js').ParametricConfig>} patch
   */
  updateSelectedParametricConfig(patch) {
    if (this.readOnly || !patch || typeof patch !== 'object') {
      return;
    }
    const selected = this.getSelectedItem();
    if (!selected) {
      return;
    }
    const merged = { ...(selected.parametricConfig ?? {}), ...patch };
    const parametricConfig = sanitizeParametricConfig(merged, selected.type, selected.drawerConfig);
    const nextItem = {
      ...selected,
      parametricConfig,
      ...(isDrawerFurnitureType(selected.type)
        ? { drawerConfig: syncDrawerConfigFromParametric(parametricConfig) }
        : {}),
    };
    const pos = this.resolvePlacementInActivePerimeter(nextItem, this.furnitureItems, {
      x: selected.x,
      z: selected.z,
    });
    this.replaceSelected({ ...nextItem, x: pos.x, z: pos.z });
  }

  /**
   * Updates material slots (`primaryMaterialId`, `accentColor`, `hardwareColor`) on the selected item.
   * @param {Partial<import('../domain/parametricFurniture.js').MaterialSlots>} patch
   */
  updateSelectedMaterialSlots(patch) {
    if (this.readOnly || !patch || typeof patch !== 'object') {
      return;
    }
    const selected = this.getSelectedItem();
    if (!selected) {
      return;
    }
    const materialSlots = sanitizeMaterialSlots({ ...(selected.materialSlots ?? {}), ...patch });
    if (materialSlots.accentColor) {
      this.recordRoomColor(materialSlots.accentColor);
    }
    if (materialSlots.hardwareColor) {
      this.recordRoomColor(materialSlots.hardwareColor);
    }
    this.replaceSelected({ ...selected, materialSlots });
  }

  /**
   * Promotes the selected `SCANNED_FURNITURE_BOX` (or any selected item) into a parametric
   * furniture item of `targetType`, preserving scanned dimensions and placement.
   * @param {import('../domain/enums.js').FurnitureTypeValue} targetType
   * @param {{ name?: string }} [options={}]
   * @returns {import('../domain/furnitureCatalog.js').FurnitureItem | null}
   */
  promoteSelectedScannedBox(targetType, options = {}) {
    if (this.readOnly || !isValidFurnitureType(targetType)) {
      return null;
    }
    const selected = this.getSelectedItem();
    if (!selected) {
      return null;
    }
    const catalogEntry = getCatalogItemByType(targetType);
    const resolvedName = options.name ?? catalogEntry?.name ?? selected.name;
    const promoted = promoteScannedBoxToParametric(selected, targetType, { name: resolvedName });
    const pos = this.resolvePlacementInActivePerimeter(promoted, this.furnitureItems, {
      x: selected.x,
      z: selected.z,
    });
    const finalItem = { ...promoted, x: pos.x, z: pos.z };
    this.replaceSelected(finalItem);
    return finalItem;
  }

  /**
   * Appends pre-built furniture items (e.g. `SCANNED_FURNITURE_BOX` detections from a room scan)
   * safely clamped and collision-resolved inside the active room perimeter.
   * @param {ReadonlyArray<import('../domain/furnitureCatalog.js').FurnitureItem>} items
   * @returns {import('../domain/furnitureCatalog.js').FurnitureItem[]}
   */
  appendImportedFurnitureItems(items) {
    if (this.readOnly || !Array.isArray(items) || items.length === 0) {
      return [];
    }
    /** @type {import('../domain/furnitureCatalog.js').FurnitureItem[]} */
    const working = [...this.furnitureItems];
    /** @type {import('../domain/furnitureCatalog.js').FurnitureItem[]} */
    const added = [];
    for (const rawItem of items) {
      const pos = this.resolvePlacementInActivePerimeter(rawItem, working, {
        x: rawItem.x,
        z: rawItem.z,
      });
      const placed = { ...rawItem, x: pos.x, z: pos.z };
      this.recordRoomColor(placed.color);
      working.push(placed);
      added.push(placed);
    }
    this.furnitureItems = working;
    this.emit(StoreEvent.FURNITURE_CHANGED);
    this.recomputeWarnings();
    return added;
  }

  /**
   * Updates the hex color of the currently selected item.
   * @param {string} hexColor
   */
  updateSelectedColor(hexColor) {
    if (this.selectedItemId) {
      this.updateFurnitureColorById(this.selectedItemId, hexColor);
    }
  }

  /**
   * Duplicates a furniture item slightly offset inside the room.
   * @param {string} itemId
   */
  duplicateFurnitureById(itemId) {
    if (this.readOnly) {
      return;
    }
    const item = this.furnitureItems.find((entry) => entry.id === itemId);
    if (!item) {
      return;
    }
    this.addFurniture(item, {
      x: item.x + 12,
      z: item.z + 12,
      angle: item.angle,
    });
  }

  /**
   * Duplicates the currently selected item slightly offset inside the room.
   */
  duplicateSelected() {
    if (this.selectedItemId) {
      this.duplicateFurnitureById(this.selectedItemId);
    }
  }

  /**
   * Deletes a furniture item by ID.
   * @param {string} itemId
   */
  deleteFurnitureById(itemId) {
    if (this.readOnly) {
      return;
    }
    const nextItems = this.furnitureItems.filter((item) => item.id !== itemId);
    if (nextItems.length === this.furnitureItems.length) {
      return;
    }
    this.furnitureItems = nextItems;
    const selectionCleared = this.selectedItemId === itemId;
    if (selectionCleared) {
      this.selectedItemId = null;
    }
    this.emit(StoreEvent.FURNITURE_CHANGED);
    if (selectionCleared) {
      this.emit(StoreEvent.SELECTION_CHANGED);
    }
    this.recomputeWarnings();
  }

  /**
   * Deletes the currently selected item.
   */
  deleteSelected() {
    if (this.selectedItemId) {
      this.deleteFurnitureById(this.selectedItemId);
    }
  }

  /**
   * Removes all furniture items from the room.
   */
  clearFurniture() {
    if (this.readOnly) {
      return;
    }
    this.furnitureItems = [];
    this.selectedItemId = null;
    this.emit(StoreEvent.FURNITURE_CHANGED);
    this.emit(StoreEvent.SELECTION_CHANGED);
    this.recomputeWarnings();
  }

  /**
   * Restores the default layout matching the original room photos.
   */
  resetToPhotoLayout() {
    if (this.readOnly) {
      return;
    }
    this.furnitureItems = createPhotoLayoutItems();
    for (const item of this.furnitureItems) {
      this.recordRoomColor(item.color);
    }
    this.reclampAllFurniture();
    this.selectedItemId = null;
    this.emit(StoreEvent.FURNITURE_CHANGED);
    this.emit(StoreEvent.SELECTION_CHANGED);
    this.recomputeWarnings();
  }

  /**
   * Selects a furniture item by ID, or clears selection when null.
   * @param {string | null} id
   */
  selectItem(id) {
    const nextId = id !== null && this.furnitureItems.some((item) => item.id === id) ? id : null;
    if (this.selectedItemId === nextId) {
      return;
    }
    this.selectedItemId = nextId;
    this.emit(StoreEvent.SELECTION_CHANGED);
  }

  /**
   * Returns the current grid snapping increment in inches (0 when smooth/disabled).
   * @returns {number}
   */
  getSnapInches() {
    return this.snapInches;
  }

  /**
   * Returns the nudge step size in inches matching the active snap increment
   * (defaults to 1 inch when smooth/free movement is active).
   * @returns {number}
   */
  getNudgeStepInches() {
    return this.snapInches > 0 ? this.snapInches : 1;
  }

  /**
   * Moves a furniture item by one nudge step in the given X/Z direction.
   * Respects the active grid snap increment and room boundary clamping.
   * @param {string} itemId
   * @param {number} dirX
   * @param {number} dirZ
   */
  nudgeFurnitureById(itemId, dirX, dirZ) {
    if (this.readOnly || !Number.isFinite(dirX) || !Number.isFinite(dirZ)) {
      return;
    }
    const current = this.furnitureItems.find((item) => item.id === itemId);
    if (!current) {
      return;
    }
    const step = this.getNudgeStepInches();
    this.updateFurniturePosition(itemId, current.x + dirX * step, current.z + dirZ * step);
  }

  /**
   * Moves the currently selected furniture item by one nudge step in the given X/Z direction.
   * @param {number} dirX
   * @param {number} dirZ
   */
  nudgeSelected(dirX, dirZ) {
    if (this.selectedItemId) {
      this.nudgeFurnitureById(this.selectedItemId, dirX, dirZ);
    }
  }

  /**
   * Sets the grid snapping increment in inches (0 disables snapping).
   * @param {number} inches
   */
  setSnapInches(inches) {
    const safe = Number.isFinite(inches) && inches >= 0 ? inches : 0;
    this.snapInches = safe;
    this.emit(StoreEvent.SNAP_CHANGED);
  }

  /**
   * Toggles a view helper visibility flag.
   * @param {keyof ViewHelpersState} key
   * @param {boolean} value
   */
  setHelperFlag(key, value) {
    if (!Object.prototype.hasOwnProperty.call(this.helpers, key)) {
      return;
    }
    this.helpers = { ...this.helpers, [key]: Boolean(value) };
    this.emit(StoreEvent.HELPERS_CHANGED);
  }

  /**
   * Loads a validated layout payload into the store.
   * @param {{ cfg: import('../domain/roomConfig.js').RoomConfig, furniture: import('../domain/furnitureCatalog.js').FurnitureItem[], savedColors?: string[] }} data
   */
  loadLayoutData(data) {
    if (this.readOnly) {
      this.setStatusMessage('This shared house is read-only.', StatusTone.WARNING);
      return;
    }
    this.roomConfig = createRoomConfig(data.cfg);
    this.furnitureItems = [...data.furniture];
    if (Array.isArray(data.savedColors)) {
      for (const color of data.savedColors) {
        this.recordRoomColor(color);
      }
    }
    for (const item of this.furnitureItems) {
      this.recordRoomColor(item.color);
    }
    this.reclampAllFurniture();
    this.selectedItemId = null;
    this.emit(StoreEvent.ROOM_CHANGED);
    this.emit(StoreEvent.FURNITURE_CHANGED);
    this.emit(StoreEvent.SELECTION_CHANGED);
    this.recomputeWarnings();
    this.setStatusMessage('Layout loaded successfully.', StatusTone.INFO);
  }

  /**
   * Sets or clears a transient status message for non-blocking UI feedback.
   * @param {string | null} text
   * @param {import('../domain/enums.js').StatusToneValue} [tone]
   */
  setStatusMessage(text, tone = StatusTone.INFO) {
    this.statusMessage = text ? { text, tone } : null;
    this.emit(StoreEvent.STATUS_MESSAGE);
  }

  /**
   * Re-clamps all furniture items inside the current room bounds and resolves
   * overlaps sequentially against already placed items.
   * @private
   * @returns {boolean} True if any item moved.
   */
  reclampAllFurniture() {
    /** @type {import('../domain/furnitureCatalog.js').FurnitureItem[]} */
    const placed = [];
    let moved = false;
    for (const item of this.furnitureItems) {
      const pos = this.resolvePlacementInActivePerimeter(item, placed, { x: item.x, z: item.z });
      if (pos.x !== item.x || pos.z !== item.z) {
        moved = true;
      }
      placed.push(pos.x !== item.x || pos.z !== item.z ? { ...item, x: pos.x, z: pos.z } : item);
    }
    if (moved) {
      this.furnitureItems = placed;
    }
    return moved;
  }

  /**
   * @private
   * @param {import('../domain/furnitureCatalog.js').FurnitureItem} updatedItem
   */
  replaceItem(updatedItem) {
    const index = this.furnitureItems.findIndex((item) => item.id === updatedItem.id);
    if (index === -1) {
      return;
    }
    this.furnitureItems = [
      ...this.furnitureItems.slice(0, index),
      updatedItem,
      ...this.furnitureItems.slice(index + 1),
    ];
    this.emit(StoreEvent.FURNITURE_CHANGED);
    if (this.selectedItemId === updatedItem.id) {
      this.emit(StoreEvent.SELECTION_CHANGED);
    }
    this.recomputeWarnings();
  }

  /**
   * @private
   * @param {import('../domain/furnitureCatalog.js').FurnitureItem} updatedItem
   */
  replaceSelected(updatedItem) {
    this.replaceItem(updatedItem);
  }
}
