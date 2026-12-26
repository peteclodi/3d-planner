import { StatusTone, StoreEvent } from '../domain/enums.js';
import {
  createFurnitureItem,
  createPhotoLayoutItems,
  DIMENSION_LIMITS,
  sanitizeHexColor,
} from '../domain/furnitureCatalog.js';
import {
  clamp,
  clampPositionToRoom,
  normalizeAngleDeg,
  snapValue,
} from '../domain/geometryMath.js';
import { clampRoomConfigValue, createRoomConfig, isRoomConfigKey } from '../domain/roomConfig.js';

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
   * Updates a single allow-listed room configuration measurement.
   * @param {string} key
   * @param {number} value
   */
  updateRoomConfig(key, value) {
    if (!isRoomConfigKey(key)) {
      return;
    }
    this.roomConfig = {
      ...this.roomConfig,
      [key]: clampRoomConfigValue(key, value),
    };
    this.emit(StoreEvent.ROOM_CHANGED);
    this.recomputeWarnings();
  }

  /**
   * Replaces the full room configuration with sanitized values.
   * @param {Record<string, unknown>} cfg
   */
  setRoomConfig(cfg) {
    this.roomConfig = createRoomConfig(cfg);
    this.emit(StoreEvent.ROOM_CHANGED);
    this.recomputeWarnings();
  }

  /**
   * Adds a new furniture item and selects it.
   * @param {Pick<import('../domain/furnitureCatalog.js').FurnitureItem, 'type' | 'name' | 'w' | 'd' | 'h' | 'color'>} def
   * @param {{ x?: number, z?: number, angle?: number }} [positionOverrides]
   * @returns {import('../domain/furnitureCatalog.js').FurnitureItem}
   */
  addFurniture(def, positionOverrides = {}) {
    const rawX =
      positionOverrides.x !== undefined ? positionOverrides.x : this.roomConfig.width / 2;
    const rawZ =
      positionOverrides.z !== undefined ? positionOverrides.z : this.roomConfig.length / 2;
    const pos = clampPositionToRoom(rawX, rawZ, this.roomConfig, 4);
    const item = createFurnitureItem(def, {
      x: pos.x,
      z: pos.z,
      angle: positionOverrides.angle ?? 0,
    });
    this.furnitureItems = [...this.furnitureItems, item];
    this.selectedItemId = item.id;
    this.emit(StoreEvent.FURNITURE_CHANGED);
    this.emit(StoreEvent.SELECTION_CHANGED);
    this.recomputeWarnings();
    return item;
  }

  /**
   * Moves a furniture item, applying grid snap and room boundary clamping.
   * @param {string} id
   * @param {number} rawX
   * @param {number} rawZ
   */
  updateFurniturePosition(id, rawX, rawZ) {
    const index = this.furnitureItems.findIndex((item) => item.id === id);
    if (index === -1) {
      return;
    }
    const snappedX = snapValue(rawX, this.snapInches);
    const snappedZ = snapValue(rawZ, this.snapInches);
    const clamped = clampPositionToRoom(snappedX, snappedZ, this.roomConfig, 4);
    const current = this.furnitureItems[index];
    if (current.x === clamped.x && current.z === clamped.z) {
      return;
    }
    const updated = { ...current, x: clamped.x, z: clamped.z };
    this.furnitureItems = [
      ...this.furnitureItems.slice(0, index),
      updated,
      ...this.furnitureItems.slice(index + 1),
    ];
    this.emit(StoreEvent.FURNITURE_CHANGED);
    this.recomputeWarnings();
  }

  /**
   * Updates the dimensions of the currently selected item.
   * @param {number} w
   * @param {number} d
   * @param {number} h
   */
  updateSelectedDimensions(w, d, h) {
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

    this.replaceSelected({ ...selected, w: nextW, d: nextD, h: nextH });
  }

  /**
   * Sets the rotation angle (degrees) of the currently selected item.
   * @param {number} deg
   */
  updateSelectedAngle(deg) {
    const selected = this.getSelectedItem();
    if (!selected || !Number.isFinite(deg)) {
      return;
    }
    this.replaceSelected({ ...selected, angle: normalizeAngleDeg(deg) });
  }

  /**
   * Rotates the currently selected item by a relative delta in degrees.
   * @param {number} deltaDeg
   */
  rotateSelected(deltaDeg) {
    const selected = this.getSelectedItem();
    if (!selected || !Number.isFinite(deltaDeg)) {
      return;
    }
    this.updateSelectedAngle(selected.angle + deltaDeg);
  }

  /**
   * Updates the hex color of the currently selected item.
   * @param {string} hexColor
   */
  updateSelectedColor(hexColor) {
    const selected = this.getSelectedItem();
    if (!selected) {
      return;
    }
    const safeColor = sanitizeHexColor(hexColor, selected.color);
    this.replaceSelected({ ...selected, color: safeColor });
  }

  /**
   * Duplicates the currently selected item slightly offset inside the room.
   */
  duplicateSelected() {
    const selected = this.getSelectedItem();
    if (!selected) {
      return;
    }
    this.addFurniture(selected, {
      x: Math.min(this.roomConfig.width - 10, selected.x + 12),
      z: Math.min(this.roomConfig.length - 10, selected.z + 12),
      angle: selected.angle,
    });
  }

  /**
   * Deletes the currently selected item.
   */
  deleteSelected() {
    if (!this.selectedItemId) {
      return;
    }
    this.furnitureItems = this.furnitureItems.filter((item) => item.id !== this.selectedItemId);
    this.selectedItemId = null;
    this.emit(StoreEvent.FURNITURE_CHANGED);
    this.emit(StoreEvent.SELECTION_CHANGED);
    this.recomputeWarnings();
  }

  /**
   * Removes all furniture items from the room.
   */
  clearFurniture() {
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
    this.furnitureItems = createPhotoLayoutItems();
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
   * @param {{ cfg: import('../domain/roomConfig.js').RoomConfig, furniture: import('../domain/furnitureCatalog.js').FurnitureItem[] }} data
   */
  loadLayoutData(data) {
    this.roomConfig = createRoomConfig(data.cfg);
    this.furnitureItems = [...data.furniture];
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
   * @private
   * @param {import('../domain/furnitureCatalog.js').FurnitureItem} updatedItem
   */
  replaceSelected(updatedItem) {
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
    this.emit(StoreEvent.SELECTION_CHANGED);
    this.recomputeWarnings();
  }
}
