/**
 * Pure parametric architecture & flooring configuration sanitizers and multi-feature
 * `WallFeatureSpec[]` CRUD helpers for `RoomModelV2`, designed to serialize strictly
 * within `firestore.rules` `isValidRoom` map-key (`<= 32`) and list caps.
 * Zero DOM, Three.js, or Firebase SDK dependencies.
 */

import {
  DoorHinge,
  DoorPanelStyle,
  DoorStyle,
  DoorSwingDirection,
  FlooringKind,
  ScanFeatureKind,
  TrimProfile,
  ValanceStyle,
  WindowStyle,
  WindowTreatment,
} from './enums.js';
import { clamp } from './geometryMath.js';

export const MAX_FEATURES_PER_WALL_SEGMENT = 16;

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const SAFE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
/** @type {Set<string>} */
const VALID_FLOORING_KINDS = new Set(Object.values(FlooringKind));
/** @type {Set<string>} */
const VALID_DOOR_STYLES = new Set(Object.values(DoorStyle));
/** @type {Set<string>} */
const VALID_DOOR_PANEL_STYLES = new Set(Object.values(DoorPanelStyle));
/** @type {Set<string>} */
const VALID_WINDOW_STYLES = new Set(Object.values(WindowStyle));
/** @type {Set<string>} */
const VALID_WINDOW_TREATMENTS = new Set(Object.values(WindowTreatment));
/** @type {Set<string>} */
const VALID_TRIM_PROFILES = new Set(Object.values(TrimProfile));
/** @type {Set<string>} */
const VALID_VALANCE_STYLES = new Set(Object.values(ValanceStyle));
/** @type {Set<string>} */
const VALID_FEATURE_KINDS = new Set(Object.values(ScanFeatureKind));
/** @type {Set<string>} */
const VALID_HINGES = new Set(Object.values(DoorHinge));
/** @type {Set<string>} */
const VALID_SWINGS = new Set(Object.values(DoorSwingDirection));
const VALID_LAY_ANGLES = new Set([0, 45, 90]);

/**
 * @typedef {Object} ExtendedFloorFinishModel
 * @property {string | null} materialId
 * @property {string | null} [materialRef]
 * @property {string} baseColorHex
 * @property {number} roughness
 * @property {import('./enums.js').FlooringKindValue} [flooringKind]
 * @property {number} plankWidthIn
 * @property {number} tileWidthIn
 * @property {number} tileLengthIn
 * @property {string} groutColorHex
 * @property {0 | 45 | 90} layAngleDeg
 */

/**
 * @typedef {Object} RoomDoorsArchConfig
 * @property {import('./enums.js').DoorStyleValue} entryDoorStyle
 * @property {import('./enums.js').DoorPanelStyleValue} entryPanelStyle
 * @property {import('./enums.js').DoorStyleValue} closetDoorStyle
 * @property {import('./enums.js').DoorPanelStyleValue} closetPanelStyle
 * @property {import('./enums.js').TrimProfileValue} casingProfile
 * @property {boolean} closetEasterEggEnabled
 */

/**
 * @typedef {Object} RoomWindowsArchConfig
 * @property {import('./enums.js').WindowStyleValue} style
 * @property {number} muntinCols
 * @property {number} muntinRows
 * @property {import('./enums.js').WindowTreatmentValue} treatment
 * @property {boolean} sillApron
 */

/**
 * @typedef {Object} RoomBookcaseArchConfig
 * @property {number} shelfCount
 * @property {number} bayCols
 * @property {boolean} baseCabinetDoors
 * @property {import('./enums.js').ValanceStyleValue} valanceStyle
 */

/**
 * @typedef {Object} RoomTrimArchConfig
 * @property {import('./enums.js').TrimProfileValue} baseboardProfile
 * @property {number} baseboardHeightIn
 * @property {boolean} crownMoldingEnabled
 * @property {boolean} wainscotingEnabled
 */

/**
 * @typedef {Object} RoomArchitecturalConfig
 * @property {RoomDoorsArchConfig} doors
 * @property {RoomWindowsArchConfig} windows
 * @property {RoomBookcaseArchConfig} bookcase
 * @property {RoomTrimArchConfig} trim
 */

/**
 * @typedef {Object} WallFeatureSpec
 * @property {string} id
 * @property {import('./enums.js').ScanFeatureKindValue} kind
 * @property {string} label
 * @property {number} offsetIn
 * @property {number} widthIn
 * @property {number} heightIn
 * @property {number} sillIn
 * @property {import('./enums.js').DoorStyleValue | null} doorStyle
 * @property {import('./enums.js').DoorPanelStyleValue | null} doorPanelStyle
 * @property {import('./enums.js').DoorHingeValue | null} hinge
 * @property {import('./enums.js').DoorSwingDirectionValue | null} swing
 * @property {import('./enums.js').WindowStyleValue | null} windowStyle
 * @property {import('./enums.js').WindowTreatmentValue | null} treatment
 */

/** @type {Readonly<{ plankWidthIn: number, tileWidthIn: number, tileLengthIn: number, groutColorHex: string, layAngleDeg: 0 | 45 | 90 }>} */
export const DEFAULT_FLOOR_FINISH_EXTRAS = Object.freeze({
  plankWidthIn: 5,
  tileWidthIn: 12,
  tileLengthIn: 24,
  groutColorHex: '#cbd5e1',
  layAngleDeg: 0,
});

/** @type {Readonly<RoomArchitecturalConfig>} */
export const DEFAULT_ROOM_ARCHITECTURAL_CONFIG = Object.freeze({
  doors: Object.freeze({
    entryDoorStyle: DoorStyle.SINGLE,
    entryPanelStyle: DoorPanelStyle.SIX_PANEL,
    closetDoorStyle: DoorStyle.SINGLE,
    closetPanelStyle: DoorPanelStyle.TWO_PANEL,
    casingProfile: TrimProfile.COLONIAL,
    closetEasterEggEnabled: true,
  }),
  windows: Object.freeze({
    style: WindowStyle.DOUBLE_HUNG,
    muntinCols: 2,
    muntinRows: 2,
    treatment: WindowTreatment.NONE,
    sillApron: true,
  }),
  bookcase: Object.freeze({
    shelfCount: 3,
    bayCols: 1,
    baseCabinetDoors: false,
    valanceStyle: ValanceStyle.SCALLOPED,
  }),
  trim: Object.freeze({
    baseboardProfile: TrimProfile.COLONIAL,
    baseboardHeightIn: 4.5,
    crownMoldingEnabled: false,
    wainscotingEnabled: false,
  }),
});

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
function finiteOr(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * @template {string} T
 * @param {unknown} value
 * @param {Set<string>} allowed
 * @param {T} fallback
 * @returns {T}
 */
function enumOr(value, allowed, fallback) {
  return typeof value === 'string' && allowed.has(value) ? /** @type {T} */ (value) : fallback;
}

/**
 * @param {unknown} value
 * @param {string} fallback
 * @returns {string}
 */
function hexOr(value, fallback) {
  if (typeof value === 'string' && HEX_COLOR_PATTERN.test(value.trim())) {
    return value.trim().toLowerCase();
  }
  return fallback;
}

/**
 * @param {unknown} raw
 * @param {number} maxLen
 * @param {string} fallback
 * @returns {string}
 */
function cleanLabel(raw, maxLen, fallback) {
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
 * Sanitizes an extended floor finish object including plank width, tile dimensions,
 * grout color, and lay angle (`0 | 45 | 90`), strictly `<= 10` map keys (`<< 32`).
 * @param {unknown} raw
 * @returns {ExtendedFloorFinishModel | null}
 */
export function sanitizeExtendedFloorFinish(raw) {
  if (!isPlainObject(raw)) {
    return null;
  }
  const baseColorHex = hexOr(raw.baseColorHex, '#c49a6c');
  const materialId =
    typeof raw.materialId === 'string' && SAFE_ID_PATTERN.test(raw.materialId.trim())
      ? raw.materialId.trim()
      : typeof raw.materialRef === 'string' && SAFE_ID_PATTERN.test(raw.materialRef.trim())
        ? raw.materialRef.trim()
        : null;
  const flooringKind =
    typeof raw.flooringKind === 'string' && VALID_FLOORING_KINDS.has(raw.flooringKind)
      ? /** @type {import('./enums.js').FlooringKindValue} */ (raw.flooringKind)
      : undefined;

  const rawAngle = Math.round(finiteOr(raw.layAngleDeg, DEFAULT_FLOOR_FINISH_EXTRAS.layAngleDeg));
  const layAngleDeg = /** @type {0 | 45 | 90} */ (VALID_LAY_ANGLES.has(rawAngle) ? rawAngle : 0);

  return {
    materialId,
    ...(materialId ? { materialRef: materialId } : {}),
    baseColorHex,
    roughness: Math.round(clamp(finiteOr(raw.roughness, 0.7), 0, 1) * 100) / 100,
    ...(flooringKind ? { flooringKind } : {}),
    plankWidthIn:
      Math.round(
        clamp(finiteOr(raw.plankWidthIn, DEFAULT_FLOOR_FINISH_EXTRAS.plankWidthIn), 2.25, 9) * 100
      ) / 100,
    tileWidthIn:
      Math.round(
        clamp(finiteOr(raw.tileWidthIn, DEFAULT_FLOOR_FINISH_EXTRAS.tileWidthIn), 4, 36) * 10
      ) / 10,
    tileLengthIn:
      Math.round(
        clamp(finiteOr(raw.tileLengthIn, DEFAULT_FLOOR_FINISH_EXTRAS.tileLengthIn), 4, 48) * 10
      ) / 10,
    groutColorHex: hexOr(raw.groutColorHex, DEFAULT_FLOOR_FINISH_EXTRAS.groutColorHex),
    layAngleDeg,
  };
}

/**
 * Sanitizes a `RoomArchitecturalConfig` (doors, windows, built-in bookcase, trim).
 * Defaults `closetEasterEggEnabled` to `true` and `valanceStyle` to `ValanceStyle.SCALLOPED`
 * so legacy bedroom visuals and closet-monster easter egg behavior stay 100% preserved.
 * @param {unknown} raw
 * @returns {RoomArchitecturalConfig}
 */
export function sanitizeRoomArchitecturalConfig(raw) {
  const src = isPlainObject(raw) ? raw : {};
  const rawDoors = isPlainObject(src.doors) ? src.doors : {};
  const rawWindows = isPlainObject(src.windows) ? src.windows : {};
  const rawBookcase = isPlainObject(src.bookcase) ? src.bookcase : {};
  const rawTrim = isPlainObject(src.trim) ? src.trim : {};

  return {
    doors: {
      entryDoorStyle: enumOr(
        rawDoors.entryDoorStyle,
        VALID_DOOR_STYLES,
        DEFAULT_ROOM_ARCHITECTURAL_CONFIG.doors.entryDoorStyle
      ),
      entryPanelStyle: enumOr(
        rawDoors.entryPanelStyle,
        VALID_DOOR_PANEL_STYLES,
        DEFAULT_ROOM_ARCHITECTURAL_CONFIG.doors.entryPanelStyle
      ),
      closetDoorStyle: enumOr(
        rawDoors.closetDoorStyle,
        VALID_DOOR_STYLES,
        DEFAULT_ROOM_ARCHITECTURAL_CONFIG.doors.closetDoorStyle
      ),
      closetPanelStyle: enumOr(
        rawDoors.closetPanelStyle,
        VALID_DOOR_PANEL_STYLES,
        DEFAULT_ROOM_ARCHITECTURAL_CONFIG.doors.closetPanelStyle
      ),
      casingProfile: enumOr(
        rawDoors.casingProfile,
        VALID_TRIM_PROFILES,
        DEFAULT_ROOM_ARCHITECTURAL_CONFIG.doors.casingProfile
      ),
      closetEasterEggEnabled:
        typeof rawDoors.closetEasterEggEnabled === 'boolean'
          ? rawDoors.closetEasterEggEnabled
          : DEFAULT_ROOM_ARCHITECTURAL_CONFIG.doors.closetEasterEggEnabled,
    },
    windows: {
      style: enumOr(
        rawWindows.style,
        VALID_WINDOW_STYLES,
        DEFAULT_ROOM_ARCHITECTURAL_CONFIG.windows.style
      ),
      muntinCols: Math.round(
        clamp(
          finiteOr(rawWindows.muntinCols, DEFAULT_ROOM_ARCHITECTURAL_CONFIG.windows.muntinCols),
          1,
          8
        )
      ),
      muntinRows: Math.round(
        clamp(
          finiteOr(rawWindows.muntinRows, DEFAULT_ROOM_ARCHITECTURAL_CONFIG.windows.muntinRows),
          1,
          8
        )
      ),
      treatment: enumOr(
        rawWindows.treatment,
        VALID_WINDOW_TREATMENTS,
        DEFAULT_ROOM_ARCHITECTURAL_CONFIG.windows.treatment
      ),
      sillApron:
        typeof rawWindows.sillApron === 'boolean'
          ? rawWindows.sillApron
          : DEFAULT_ROOM_ARCHITECTURAL_CONFIG.windows.sillApron,
    },
    bookcase: {
      shelfCount: Math.round(
        clamp(
          finiteOr(rawBookcase.shelfCount, DEFAULT_ROOM_ARCHITECTURAL_CONFIG.bookcase.shelfCount),
          1,
          8
        )
      ),
      bayCols: Math.round(
        clamp(
          finiteOr(rawBookcase.bayCols, DEFAULT_ROOM_ARCHITECTURAL_CONFIG.bookcase.bayCols),
          1,
          4
        )
      ),
      baseCabinetDoors:
        typeof rawBookcase.baseCabinetDoors === 'boolean'
          ? rawBookcase.baseCabinetDoors
          : DEFAULT_ROOM_ARCHITECTURAL_CONFIG.bookcase.baseCabinetDoors,
      valanceStyle: enumOr(
        rawBookcase.valanceStyle,
        VALID_VALANCE_STYLES,
        DEFAULT_ROOM_ARCHITECTURAL_CONFIG.bookcase.valanceStyle
      ),
    },
    trim: {
      baseboardProfile: enumOr(
        rawTrim.baseboardProfile,
        VALID_TRIM_PROFILES,
        DEFAULT_ROOM_ARCHITECTURAL_CONFIG.trim.baseboardProfile
      ),
      baseboardHeightIn:
        Math.round(
          clamp(
            finiteOr(
              rawTrim.baseboardHeightIn,
              DEFAULT_ROOM_ARCHITECTURAL_CONFIG.trim.baseboardHeightIn
            ),
            2,
            10
          ) * 10
        ) / 10,
      crownMoldingEnabled:
        typeof rawTrim.crownMoldingEnabled === 'boolean'
          ? rawTrim.crownMoldingEnabled
          : DEFAULT_ROOM_ARCHITECTURAL_CONFIG.trim.crownMoldingEnabled,
      wainscotingEnabled:
        typeof rawTrim.wainscotingEnabled === 'boolean'
          ? rawTrim.wainscotingEnabled
          : DEFAULT_ROOM_ARCHITECTURAL_CONFIG.trim.wainscotingEnabled,
    },
  };
}

let wallFeatureIdCounter = 0;

/**
 * Generates a Firestore-safe wall feature ID.
 * @returns {string}
 */
function generateWallFeatureId() {
  wallFeatureIdCounter += 1;
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return `wf-${globalThis.crypto.randomUUID().slice(0, 8)}`;
  }
  return `wf-${wallFeatureIdCounter}-${Date.now().toString(36)}`;
}

/**
 * Returns `value` if it is a string present in `allowed`, else `null`.
 * @template {string} T
 * @param {unknown} value
 * @param {Set<string>} allowed
 * @returns {T | null}
 */
function nullableEnum(value, allowed) {
  return typeof value === 'string' && allowed.has(value) ? /** @type {T} */ (value) : null;
}

/**
 * Sanitizes a single `WallFeatureSpec` attached to a wall segment.
 * @param {unknown} raw
 * @param {number} [index=0]
 * @returns {WallFeatureSpec | null}
 */
export function sanitizeWallFeatureSpec(raw, index = 0) {
  if (!isPlainObject(raw)) {
    return null;
  }
  const kind = /** @type {import('./enums.js').ScanFeatureKindValue | null} */ (
    nullableEnum(raw.kind, VALID_FEATURE_KINDS)
  );
  if (!kind) {
    return null;
  }
  const rawId = typeof raw.id === 'string' ? raw.id.trim() : '';
  const id = SAFE_ID_PATTERN.test(rawId) ? rawId : `wf-${index + 1}`;
  return {
    id,
    kind,
    label: cleanLabel(raw.label, 60, kind.replace(/_/g, ' ')),
    offsetIn: Math.round(clamp(finiteOr(raw.offsetIn, 12), 0, 1200) * 10) / 10,
    widthIn: Math.round(clamp(finiteOr(raw.widthIn, 30), 6, 240) * 10) / 10,
    heightIn: Math.round(clamp(finiteOr(raw.heightIn, 60), 6, 180) * 10) / 10,
    sillIn: Math.round(clamp(finiteOr(raw.sillIn, 0), 0, 120) * 10) / 10,
    doorStyle: nullableEnum(raw.doorStyle, VALID_DOOR_STYLES),
    doorPanelStyle: nullableEnum(raw.doorPanelStyle, VALID_DOOR_PANEL_STYLES),
    hinge: nullableEnum(raw.hinge, VALID_HINGES),
    swing: nullableEnum(raw.swing, VALID_SWINGS),
    windowStyle: nullableEnum(raw.windowStyle, VALID_WINDOW_STYLES),
    treatment: nullableEnum(raw.treatment, VALID_WINDOW_TREATMENTS),
  };
}

/**
 * Sanitizes a list of `WallFeatureSpec` entries capped at `MAX_FEATURES_PER_WALL_SEGMENT` (16).
 * @param {unknown} rawList
 * @returns {WallFeatureSpec[]}
 */
export function sanitizeWallFeatureList(rawList) {
  if (!Array.isArray(rawList)) {
    return [];
  }
  /** @type {WallFeatureSpec[]} */
  const out = [];
  for (let i = 0; i < rawList.length && out.length < MAX_FEATURES_PER_WALL_SEGMENT; i += 1) {
    const clean = sanitizeWallFeatureSpec(rawList[i], i);
    if (clean) {
      out.push(clean);
    }
  }
  return out;
}

/**
 * Immutably adds a sanitized `WallFeatureSpec` to the wall segment matching `wallId`.
 * @template {{ wallId: string, features?: WallFeatureSpec[] }} TSeg
 * @param {ReadonlyArray<TSeg>} wallSegments
 * @param {string} wallId
 * @param {Record<string, unknown>} featureInput
 * @returns {{ wallSegments: TSeg[], added: WallFeatureSpec | null }}
 */
export function addWallSegmentFeature(wallSegments, wallId, featureInput) {
  /** @type {WallFeatureSpec | null} */
  let added = null;
  const nextSegments = wallSegments.map((seg) => {
    if (seg.wallId !== wallId) {
      return { ...seg, ...(seg.features ? { features: [...seg.features] } : {}) };
    }
    const existing = Array.isArray(seg.features) ? seg.features : [];
    if (existing.length >= MAX_FEATURES_PER_WALL_SEGMENT) {
      return { ...seg, features: [...existing] };
    }
    const spec = sanitizeWallFeatureSpec(
      { id: generateWallFeatureId(), ...featureInput },
      existing.length
    );
    if (!spec) {
      return { ...seg, features: [...existing] };
    }
    added = spec;
    return { ...seg, features: [...existing, spec] };
  });
  return { wallSegments: nextSegments, added };
}

/**
 * Immutably updates an existing `WallFeatureSpec` by `featureId` on the wall matching `wallId`.
 * @template {{ wallId: string, features?: WallFeatureSpec[] }} TSeg
 * @param {ReadonlyArray<TSeg>} wallSegments
 * @param {string} wallId
 * @param {string} featureId
 * @param {Record<string, unknown>} patch
 * @returns {{ wallSegments: TSeg[], updated: WallFeatureSpec | null }}
 */
export function updateWallSegmentFeature(wallSegments, wallId, featureId, patch) {
  /** @type {WallFeatureSpec | null} */
  let updated = null;
  const nextSegments = wallSegments.map((seg) => {
    if (seg.wallId !== wallId || !Array.isArray(seg.features)) {
      return { ...seg, ...(seg.features ? { features: [...seg.features] } : {}) };
    }
    const nextFeatures = seg.features.map((feat, idx) => {
      if (feat.id !== featureId) {
        return { ...feat };
      }
      const next = sanitizeWallFeatureSpec({ ...feat, ...patch, id: feat.id }, idx);
      if (next) {
        updated = next;
        return next;
      }
      return { ...feat };
    });
    return { ...seg, features: nextFeatures };
  });
  return { wallSegments: nextSegments, updated };
}

/**
 * Immutably removes a `WallFeatureSpec` by `featureId` from the wall matching `wallId`.
 * @template {{ wallId: string, features?: WallFeatureSpec[] }} TSeg
 * @param {ReadonlyArray<TSeg>} wallSegments
 * @param {string} wallId
 * @param {string} featureId
 * @returns {{ wallSegments: TSeg[], removed: boolean }}
 */
export function removeWallSegmentFeature(wallSegments, wallId, featureId) {
  let removed = false;
  const nextSegments = wallSegments.map((seg) => {
    if (seg.wallId !== wallId || !Array.isArray(seg.features)) {
      return { ...seg, ...(seg.features ? { features: [...seg.features] } : {}) };
    }
    const filtered = seg.features.filter((feat) => {
      if (feat.id === featureId) {
        removed = true;
        return false;
      }
      return true;
    });
    return { ...seg, features: filtered };
  });
  return { wallSegments: nextSegments, removed };
}
