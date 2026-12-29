/**
 * Pure domain validation, sanitization, and RoomConfig mapping for room scans
 * produced by the Native Android ARCore Scanner + Rust Cloud Run Vision Solver.
 * Zero DOM or Three.js dependencies.
 */

import { DoorHinge, ScanFeatureKind, ScanSourceMode, WallId } from './enums.js';
import { clamp } from './geometryMath.js';
import { clampRoomConfigValue } from './roomConfig.js';

export { ScanFeatureKind, ScanSourceMode };

export const ROOM_SCAN_SCHEMA_VERSION = 1;
export const MAX_SCAN_JSON_BYTES = 256 * 1024;
export const MAX_SCAN_FEATURES_PER_WALL = 64;
export const MAX_SCAN_WALLS = 4;
export const HANDOFF_CODE_PATTERN = /^[0-9A-HJ-NP-TV-Z]{6}$/;

const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const VALID_WALL_IDS = new Set(Object.values(WallId));
const VALID_SOURCE_MODES = new Set(Object.values(ScanSourceMode));
const VALID_FEATURE_KINDS = new Set(Object.values(ScanFeatureKind));
const VALID_HINGES = new Set(Object.values(DoorHinge));

/**
 * @typedef {Object} SolvedBaseboard
 * @property {number} heightIn
 * @property {number} protrusionIn
 * @property {number} confidence
 */

/**
 * @typedef {Object} SolvedWallFeature
 * @property {string} id
 * @property {import('./enums.js').ScanFeatureKindValue} kind
 * @property {string} label
 * @property {number} offsetIn
 * @property {number} widthIn
 * @property {number} heightIn
 * @property {number} bottomIn
 * @property {number} depthDeltaIn
 * @property {number} trimWidthIn
 * @property {import('./enums.js').DoorHingeValue | null} hingeSide
 * @property {number | null} gridCols
 * @property {number | null} gridRows
 * @property {number} confidence
 */

/**
 * @typedef {Object} SolvedWallScan
 * @property {import('./enums.js').WallIdValue} wallId
 * @property {number} wallWidthIn
 * @property {number} wallHeightIn
 * @property {number} scalePxPerIn
 * @property {number} reprojectionErrorPx
 * @property {number} depthCoverageRatio
 * @property {string} detectorUsed
 * @property {SolvedBaseboard | null} baseboard
 * @property {SolvedWallFeature[]} features
 * @property {string[]} warnings
 */

/**
 * @typedef {Object} RoomScanBundle
 * @property {number} schemaVersion
 * @property {string} scanId
 * @property {string} createdAt
 * @property {import('./enums.js').ScanSourceModeValue} sourceMode
 * @property {string} deviceModel
 * @property {{ width: number, length: number, ceilingH: number, kneeWallH: number | null }} roomDimsIn
 * @property {SolvedWallScan[]} walls
 */

/**
 * Checks whether a value is a non-null plain object.
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Recursively rejects prototype-pollution keys on untrusted JSON objects.
 * @param {unknown} value
 * @param {number} [depth=0]
 * @returns {boolean}
 */
function containsForbiddenKeys(value, depth = 0) {
  if (depth > 10 || value === null || typeof value !== 'object') {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some((item) => containsForbiddenKeys(item, depth + 1));
  }
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_KEYS.has(key)) {
      return true;
    }
    const child = /** @type {Record<string, unknown>} */ (value)[key];
    if (containsForbiddenKeys(child, depth + 1)) {
      return true;
    }
  }
  return false;
}

/**
 * Rounds a value to one decimal place.
 * @param {number} value
 * @returns {number}
 */
function roundTenth(value) {
  return Math.round(value * 10) / 10;
}

/**
 * Sanitizes a bounded finite number or returns the fallback.
 * @param {unknown} value
 * @param {number} min
 * @param {number} max
 * @param {number} fallback
 * @returns {number}
 */
function sanitizeNumber(value, min, max, fallback) {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) {
    return fallback;
  }
  return roundTenth(clamp(num, min, max));
}

/**
 * Sanitizes a short display string (stripped of control characters).
 * @param {unknown} value
 * @param {number} maxLen
 * @param {string} fallback
 * @returns {string}
 */
function sanitizeText(value, maxLen, fallback) {
  if (typeof value !== 'string') {
    return fallback;
  }
  let cleaned = '';
  for (let i = 0; i < value.length && cleaned.length < maxLen; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) {
      cleaned += value[i];
    }
  }
  const trimmed = cleaned.trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

/**
 * Normalizes and validates an ephemeral 6-character Crockford Base32 handoff code.
 * @param {unknown} rawCode
 * @returns {string | null}
 */
export function normalizeHandoffCode(rawCode) {
  if (typeof rawCode !== 'string') {
    return null;
  }
  const compact = rawCode
    .toUpperCase()
    .replace(/[\s-]+/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  return HANDOFF_CODE_PATTERN.test(compact) ? compact : null;
}

/**
 * Returns the physical span (width) and height of a wall from the current RoomConfig.
 * @param {import('./enums.js').WallIdValue} wallId
 * @param {import('./roomConfig.js').RoomConfig} roomConfig
 * @returns {{ spanIn: number, heightIn: number }}
 */
export function getWallDimensions(wallId, roomConfig) {
  switch (wallId) {
    case WallId.NORTH:
      return { spanIn: roomConfig.length, heightIn: roomConfig.ceilingH };
    case WallId.SOUTH:
      return { spanIn: roomConfig.length, heightIn: roomConfig.kneeWallH };
    case WallId.EAST:
    case WallId.WEST:
      return { spanIn: roomConfig.width, heightIn: roomConfig.ceilingH };
  }
}

/**
 * Sanitizes a single baseboard detection.
 * @param {unknown} raw
 * @returns {SolvedBaseboard | null}
 */
function sanitizeBaseboard(raw) {
  if (!isPlainObject(raw)) {
    return null;
  }
  const heightIn = sanitizeNumber(raw.heightIn, 0, 16, -1);
  if (heightIn < 0) {
    return null;
  }
  return {
    heightIn,
    protrusionIn: sanitizeNumber(raw.protrusionIn, 0, 4, 0.6),
    confidence: sanitizeNumber(raw.confidence, 0, 1, 0.5),
  };
}

/**
 * Sanitizes a single detected wall feature and clamps it inside wall bounds.
 * @param {unknown} raw
 * @param {number} index
 * @param {number} wallWidthIn
 * @param {number} wallHeightIn
 * @returns {SolvedWallFeature | null}
 */
function sanitizeWallFeature(raw, index, wallWidthIn, wallHeightIn) {
  if (!isPlainObject(raw)) {
    return null;
  }
  const kind =
    typeof raw.kind === 'string' &&
    VALID_FEATURE_KINDS.has(/** @type {import('./enums.js').ScanFeatureKindValue} */ (raw.kind))
      ? /** @type {import('./enums.js').ScanFeatureKindValue} */ (raw.kind)
      : null;
  if (!kind) {
    return null;
  }

  const widthIn = sanitizeNumber(raw.widthIn, 1, wallWidthIn, -1);
  const heightIn = sanitizeNumber(raw.heightIn, 1, wallHeightIn, -1);
  if (widthIn <= 0 || heightIn <= 0) {
    return null;
  }

  const maxOffset = Math.max(0, roundTenth(wallWidthIn - widthIn));
  const maxBottom = Math.max(0, roundTenth(wallHeightIn - heightIn));
  const offsetIn = sanitizeNumber(raw.offsetIn, 0, maxOffset, 0);
  const bottomIn = sanitizeNumber(raw.bottomIn, 0, maxBottom, 0);

  const hingeSide =
    typeof raw.hingeSide === 'string' &&
    VALID_HINGES.has(/** @type {import('./enums.js').DoorHingeValue} */ (raw.hingeSide))
      ? /** @type {import('./enums.js').DoorHingeValue} */ (raw.hingeSide)
      : null;

  const gridCols =
    raw.gridCols !== undefined && raw.gridCols !== null && Number.isFinite(Number(raw.gridCols))
      ? Math.round(clamp(Number(raw.gridCols), 1, 12))
      : null;
  const gridRows =
    raw.gridRows !== undefined && raw.gridRows !== null && Number.isFinite(Number(raw.gridRows))
      ? Math.round(clamp(Number(raw.gridRows), 1, 12))
      : null;

  return {
    id: sanitizeText(raw.id, 64, `feat_${index + 1}`),
    kind,
    label: sanitizeText(raw.label, 80, kind.replace(/_/g, ' ')),
    offsetIn,
    widthIn,
    heightIn,
    bottomIn,
    depthDeltaIn: sanitizeNumber(raw.depthDeltaIn, -36, 36, 0),
    trimWidthIn: sanitizeNumber(raw.trimWidthIn, 0, 12, 0),
    hingeSide,
    gridCols,
    gridRows,
    confidence: sanitizeNumber(raw.confidence, 0, 1, 0.5),
  };
}

/**
 * Validates and clamps a single solved wall payload.
 * @param {unknown} raw
 * @param {import('./roomConfig.js').RoomConfig} roomConfig
 * @returns {SolvedWallScan | null}
 */
export function validateAndClampWallScan(raw, roomConfig) {
  if (!isPlainObject(raw)) {
    return null;
  }
  const wallId =
    typeof raw.wallId === 'string' &&
    VALID_WALL_IDS.has(/** @type {import('./enums.js').WallIdValue} */ (raw.wallId))
      ? /** @type {import('./enums.js').WallIdValue} */ (raw.wallId)
      : null;
  if (!wallId) {
    return null;
  }

  const defaults = getWallDimensions(wallId, roomConfig);
  const wallWidthIn = sanitizeNumber(raw.wallWidthIn, 24, 300, defaults.spanIn);
  const wallHeightIn = sanitizeNumber(raw.wallHeightIn, 24, 160, defaults.heightIn);

  const rawFeatures = Array.isArray(raw.features)
    ? raw.features.slice(0, MAX_SCAN_FEATURES_PER_WALL)
    : [];
  /** @type {SolvedWallFeature[]} */
  const features = [];
  for (let i = 0; i < rawFeatures.length; i += 1) {
    const clean = sanitizeWallFeature(rawFeatures[i], i, wallWidthIn, wallHeightIn);
    if (clean) {
      features.push(clean);
    }
  }

  const rawWarnings = Array.isArray(raw.warnings) ? raw.warnings.slice(0, 16) : [];
  /** @type {string[]} */
  const warnings = [];
  for (const w of rawWarnings) {
    const cleanWarn = sanitizeText(w, 200, '');
    if (cleanWarn) {
      warnings.push(cleanWarn);
    }
  }

  return {
    wallId,
    wallWidthIn,
    wallHeightIn,
    scalePxPerIn: sanitizeNumber(raw.scalePxPerIn, 1, 40, 10),
    reprojectionErrorPx: sanitizeNumber(raw.reprojectionErrorPx, 0, 100, 0),
    depthCoverageRatio: sanitizeNumber(raw.depthCoverageRatio, 0, 1, 0),
    detectorUsed: sanitizeText(raw.detectorUsed, 64, 'edge_depth'),
    baseboard: sanitizeBaseboard(raw.baseboard),
    features,
    warnings,
  };
}

/**
 * Collects unique validated wall scans from raw wall entries.
 * @param {unknown[]} rawWalls
 * @param {import('./roomConfig.js').RoomConfig} roomConfig
 * @returns {SolvedWallScan[]}
 */
function collectValidatedWalls(rawWalls, roomConfig) {
  /** @type {SolvedWallScan[]} */
  const walls = [];
  /** @type {Set<string>} */
  const seenWallIds = new Set();
  for (const entry of rawWalls) {
    const cleanWall = validateAndClampWallScan(entry, roomConfig);
    if (cleanWall && !seenWallIds.has(cleanWall.wallId)) {
      seenWallIds.add(cleanWall.wallId);
      walls.push(cleanWall);
    }
  }
  return walls;
}

/**
 * Sanitizes room perimeter dimensions from a raw scan payload.
 * @param {unknown} rawDimsValue
 * @param {import('./roomConfig.js').RoomConfig} roomConfig
 * @returns {{ width: number, length: number, ceilingH: number, kneeWallH: number | null }}
 */
function sanitizeRoomDims(rawDimsValue, roomConfig) {
  const rawDims = isPlainObject(rawDimsValue) ? rawDimsValue : {};
  const hasKnee = rawDims.kneeWallH !== undefined && rawDims.kneeWallH !== null;
  return {
    width: clampRoomConfigValue('width', rawDims.width ?? roomConfig.width),
    length: clampRoomConfigValue('length', rawDims.length ?? roomConfig.length),
    ceilingH: clampRoomConfigValue('ceilingH', rawDims.ceilingH ?? roomConfig.ceilingH),
    kneeWallH: hasKnee ? clampRoomConfigValue('kneeWallH', rawDims.kneeWallH) : null,
  };
}

/**
 * Validates and clamps a RoomScanBundle (or wraps a single SolvedWallScan object).
 * Rejects prototype-polluting keys and malformed payloads.
 * @param {unknown} raw
 * @param {import('./roomConfig.js').RoomConfig} roomConfig
 * @returns {RoomScanBundle}
 */
export function validateAndClampRoomScan(raw, roomConfig) {
  if (!isPlainObject(raw)) {
    throw new Error('Room scan payload must be a JSON object.');
  }
  if (containsForbiddenKeys(raw)) {
    throw new Error('Room scan payload contains forbidden keys.');
  }

  const isSingleWall = typeof raw.wallId === 'string' && !Array.isArray(raw.walls);
  if (!isSingleWall && raw.schemaVersion !== undefined && raw.schemaVersion !== 1) {
    throw new Error(`Unsupported room scan schema version "${String(raw.schemaVersion)}".`);
  }

  const rawWalls = isSingleWall
    ? [raw]
    : Array.isArray(raw.walls)
      ? raw.walls.slice(0, MAX_SCAN_WALLS)
      : [];
  const walls = collectValidatedWalls(rawWalls, roomConfig);
  if (walls.length === 0) {
    throw new Error('Room scan payload contains no valid wall measurements.');
  }

  const sourceMode =
    typeof raw.sourceMode === 'string' &&
    VALID_SOURCE_MODES.has(/** @type {import('./enums.js').ScanSourceModeValue} */ (raw.sourceMode))
      ? /** @type {import('./enums.js').ScanSourceModeValue} */ (raw.sourceMode)
      : ScanSourceMode.ARCORE_DEPTH_FUSED;

  return {
    schemaVersion: ROOM_SCAN_SCHEMA_VERSION,
    scanId: sanitizeText(raw.scanId, 64, 'local_scan'),
    createdAt: sanitizeText(raw.createdAt, 64, ''),
    sourceMode,
    deviceModel: sanitizeText(raw.deviceModel, 64, 'Android ARCore'),
    roomDimsIn: sanitizeRoomDims(raw.roomDimsIn, roomConfig),
    walls,
  };
}

/**
 * Parses a raw UTF-8 JSON string into a validated RoomScanBundle with size limits.
 * @param {string} jsonText
 * @param {import('./roomConfig.js').RoomConfig} roomConfig
 * @returns {RoomScanBundle}
 */
export function parseAndValidateRoomScanJson(jsonText, roomConfig) {
  if (typeof jsonText !== 'string' || jsonText.trim().length === 0) {
    throw new Error('Room scan JSON input is empty.');
  }
  const byteLength = new TextEncoder().encode(jsonText).byteLength;
  if (byteLength > MAX_SCAN_JSON_BYTES) {
    throw new Error('Room scan file exceeds the 256 KB size limit.');
  }
  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Room scan file is not valid JSON.');
  }
  return validateAndClampRoomScan(parsed, roomConfig);
}

/**
 * Maps a South knee-wall feature (glass block, closet door, or bookcase) onto a RoomConfig patch.
 * @param {SolvedWallFeature} feature
 * @param {import('./roomConfig.js').RoomConfig} roomConfig
 * @returns {Record<string, number | string>}
 */
function mapSouthWallFeatureToPatch(feature, roomConfig) {
  /** @type {Record<string, number | string>} */
  const patch = {};

  if (feature.kind === ScanFeatureKind.GLASS_BLOCK_WINDOW) {
    patch.gbWidth = clampRoomConfigValue('gbWidth', feature.widthIn);
    patch.gbHeight = clampRoomConfigValue('gbHeight', feature.heightIn);
    patch.gbSill = clampRoomConfigValue('gbSill', feature.bottomIn);
    patch.gbFromSouth = clampRoomConfigValue('gbFromSouth', feature.offsetIn);
    if (feature.gridCols) {
      patch.gbCols = clampRoomConfigValue('gbCols', feature.gridCols);
    }
    if (feature.gridRows) {
      patch.gbRows = clampRoomConfigValue('gbRows', feature.gridRows);
    }
    return patch;
  }

  if (feature.kind === ScanFeatureKind.CLOSET_DOOR || feature.kind === ScanFeatureKind.DOOR) {
    patch.closetWidth = clampRoomConfigValue('closetWidth', feature.widthIn);
    patch.closetHeight = clampRoomConfigValue('closetHeight', feature.heightIn);
    const gbEnd = roomConfig.gbFromSouth + roomConfig.gbWidth;
    if (feature.offsetIn >= gbEnd) {
      patch.closetGapFromGB = clampRoomConfigValue('closetGapFromGB', feature.offsetIn - gbEnd);
    }
    if (feature.hingeSide) {
      patch.closetHinge = feature.hingeSide;
    }
    return patch;
  }

  if (feature.kind === ScanFeatureKind.BOOKCASE) {
    patch.bookcaseWidth = clampRoomConfigValue('bookcaseWidth', feature.widthIn);
    patch.bookcaseHeight = clampRoomConfigValue('bookcaseHeight', feature.heightIn);
    patch.bookcaseSill = clampRoomConfigValue('bookcaseSill', feature.bottomIn);
    if (feature.depthDeltaIn < 0) {
      patch.bookcaseDepth = clampRoomConfigValue('bookcaseDepth', Math.abs(feature.depthDeltaIn));
    }
    const closetEnd =
      roomConfig.gbFromSouth +
      roomConfig.gbWidth +
      roomConfig.closetGapFromGB +
      roomConfig.closetWidth;
    if (feature.offsetIn >= closetEnd) {
      patch.bookcaseGapFromCloset = clampRoomConfigValue(
        'bookcaseGapFromCloset',
        feature.offsetIn - closetEnd
      );
    }
  }

  return patch;
}

/**
 * Maps a single detected wall feature onto a partial RoomConfig patch based on
 * the 3d-planner wall geometry conventions:
 * - North wall (X=width): Entry Door
 * - West wall (Z=0): Exterior Window + Radiator
 * - South knee wall (X=0): Glass Block Window, Closet Door, Built-in Bookcase
 * @param {SolvedWallFeature} feature
 * @param {import('./enums.js').WallIdValue} wallId
 * @param {import('./roomConfig.js').RoomConfig} roomConfig
 * @returns {Record<string, number | string>}
 */
export function mapWallFeatureToRoomPatch(feature, wallId, roomConfig) {
  if (wallId === WallId.SOUTH) {
    return mapSouthWallFeatureToPatch(feature, roomConfig);
  }

  /** @type {Record<string, number | string>} */
  const patch = {};

  if (wallId === WallId.NORTH && feature.kind === ScanFeatureKind.DOOR) {
    patch.doorWidth = clampRoomConfigValue('doorWidth', feature.widthIn);
    patch.doorHeight = clampRoomConfigValue('doorHeight', feature.heightIn);
    patch.doorFromSouth = clampRoomConfigValue('doorFromSouth', feature.offsetIn);
    if (feature.hingeSide) {
      patch.doorHinge = feature.hingeSide;
    }
    return patch;
  }

  if (wallId === WallId.WEST && feature.kind === ScanFeatureKind.WINDOW) {
    patch.winWidth = clampRoomConfigValue('winWidth', feature.widthIn);
    patch.winHeight = clampRoomConfigValue('winHeight', feature.heightIn);
    patch.winSill = clampRoomConfigValue('winSill', feature.bottomIn);
    patch.winFromEast = clampRoomConfigValue('winFromEast', feature.offsetIn);
    return patch;
  }

  if (wallId === WallId.WEST && feature.kind === ScanFeatureKind.RADIATOR) {
    patch.radHeight = clampRoomConfigValue('radHeight', feature.heightIn);
    if (feature.depthDeltaIn > 0) {
      patch.radDepth = clampRoomConfigValue('radDepth', feature.depthDeltaIn);
    }
  }

  return patch;
}

/**
 * Builds a complete RoomConfig patch from a validated RoomScanBundle and optional
 * set of selected feature IDs.
 * @param {RoomScanBundle} bundle
 * @param {import('./roomConfig.js').RoomConfig} currentRoomConfig
 * @param {Set<string> | null} [selectedFeatureIds=null]
 * @param {boolean} [includePerimeter=true]
 * @returns {Record<string, number | string>}
 */
export function buildRoomPatchFromScan(
  bundle,
  currentRoomConfig,
  selectedFeatureIds = null,
  includePerimeter = true
) {
  /** @type {Record<string, number | string>} */
  const patch = {};
  if (includePerimeter) {
    patch.width = bundle.roomDimsIn.width;
    patch.length = bundle.roomDimsIn.length;
    patch.ceilingH = bundle.roomDimsIn.ceilingH;
    if (bundle.roomDimsIn.kneeWallH !== null) {
      patch.kneeWallH = bundle.roomDimsIn.kneeWallH;
    }
  }

  // Apply south wall glass block -> closet -> bookcase in order so gaps stay consistent
  const workingConfig = { ...currentRoomConfig, ...patch };
  for (const wall of bundle.walls) {
    const ordered = [...wall.features].sort((a, b) => a.offsetIn - b.offsetIn);
    for (const feature of ordered) {
      if (selectedFeatureIds && !selectedFeatureIds.has(feature.id)) {
        continue;
      }
      const featurePatch = mapWallFeatureToRoomPatch(feature, wall.wallId, workingConfig);
      Object.assign(patch, featurePatch);
      Object.assign(workingConfig, featurePatch);
    }
  }
  return patch;
}
