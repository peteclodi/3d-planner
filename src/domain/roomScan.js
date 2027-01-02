/**
 * Pure domain validation, sanitization, and RoomConfig / RoomModelV2 mapping for room scans
 * produced by the Native Android ARCore Scanner + Rust Cloud Run Vision Solver.
 * Zero DOM, Three.js, or Firebase SDK dependencies.
 */

import {
  CeilingMode,
  DoorHinge,
  MaterialCategory,
  ScanFeatureKind,
  ScanSourceMode,
  WallId,
} from './enums.js';
import { clamp } from './geometryMath.js';
import {
  isOrthogonalPolygon,
  rebuildNGonWallSegments,
  roomV2ToLegacyRoomConfig,
  sanitizeCeilingProfile,
} from './houseModel.js';
import {
  createMaterialSpec,
  normalizeHexColor,
  resolveFlooringKindForMaterial,
  validateInlineWebpBase64,
} from './materialModel.js';
import {
  createScannedFurnitureBoxItem,
  extractScannedFurnitureItemsFromBundle,
  promoteScannedBoxToParametric,
  suggestParametricTypesForBox,
} from './parametricFurniture.js';
import { clampRoomConfigValue, createRoomConfig, wallColorKeyFor } from './roomConfig.js';
import {
  clampItemToPolygonRoom,
  computePolygonBounds,
  computePolygonSignedArea,
  rectPerimeterVertices,
} from './roomPolygonMath.js';

export {
  createScannedFurnitureBoxItem,
  extractScannedFurnitureItemsFromBundle,
  promoteScannedBoxToParametric,
  ScanFeatureKind,
  ScanSourceMode,
  suggestParametricTypesForBox,
};

export const ROOM_SCAN_SCHEMA_VERSION = 1;
export const ROOM_SCAN_SCHEMA_VERSION_V2 = 2;
export const MAX_SCAN_JSON_BYTES = 256 * 1024;
export const MAX_SCAN_FEATURES_PER_WALL = 64;
export const MAX_SCAN_WALLS = 16;
export const MAX_SCAN_SAMPLED_MATERIALS = 16;
export const MIN_SCAN_POLYGON_VERTICES = 3;
export const MAX_SCAN_POLYGON_VERTICES = 16;
export const MIN_SCAN_POLYGON_AREA_SQ_IN = 144; // 1 sq ft
export const MIN_SCAN_POLYGON_EDGE_IN = 6;
export const MAX_SCAN_POLYGON_COORD_IN = 600;
export const HANDOFF_CODE_PATTERN = /^[0-9A-HJ-NP-TV-Z]{6}$/;

const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const VALID_CARDINAL_WALL_IDS = new Set(Object.values(WallId));
const INDEXED_WALL_ID_PATTERN = /^wall-(?:[0-9]|1[0-5])$/;
const VALID_SOURCE_MODES = new Set(Object.values(ScanSourceMode));
const VALID_FEATURE_KINDS = new Set(Object.values(ScanFeatureKind));
const VALID_HINGES = new Set(Object.values(DoorHinge));

/**
 * @typedef {import('./roomPolygonMath.js').Vertex2D} Vertex2D
 */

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
 * @property {string} segmentWallId
 * @property {number} wallWidthIn
 * @property {number} wallHeightIn
 * @property {number} scalePxPerIn
 * @property {number} reprojectionErrorPx
 * @property {number} depthCoverageRatio
 * @property {string} detectorUsed
 * @property {SolvedBaseboard | null} baseboard
 * @property {SolvedWallFeature[]} features
 * @property {string[]} warnings
 * @property {string | null} sampledWallColorHex
 * @property {string | null} sampledTrimColorHex
 * @property {number | null} estimatedRoughness
 * @property {number | null} colorConfidence
 */

/**
 * @typedef {import('./materialModel.js').MaterialSpec & {
 *   targetWallId: string | null,
 *   inlineWebpBase64: string | null,
 * }} SampledScanMaterial
 */

/**
 * @typedef {Object} ScanRawBoundsIn
 * @property {number} width
 * @property {number} length
 * @property {number} ceilingH
 * @property {number | null} kneeWallH
 */

/**
 * @typedef {Object} RoomScanBundle
 * @property {number} schemaVersion
 * @property {string} scanId
 * @property {string} createdAt
 * @property {import('./enums.js').ScanSourceModeValue} sourceMode
 * @property {string} deviceModel
 * @property {{ width: number, length: number, ceilingH: number, kneeWallH: number | null }} roomDimsIn
 * @property {ScanRawBoundsIn} rawBoundsIn
 * @property {Vertex2D[] | null} perimeterVerticesIn
 * @property {number | null} loopClosureErrorIn
 * @property {boolean} tapeCalibrated
 * @property {SolvedWallScan[]} walls
 * @property {SampledScanMaterial[]} sampledMaterials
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
 * Rounds a value to one decimal place, normalizing `-0` to `0`.
 * @param {number} value
 * @returns {number}
 */
function roundTenth(value) {
  const rounded = Math.round(value * 10) / 10;
  return rounded === 0 ? 0 : rounded;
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

/** @type {ReadonlyArray<import('./enums.js').WallIdValue>} */
const INDEXED_FALLBACK_CARDINAL_WALLS = Object.freeze([
  WallId.WEST,
  WallId.NORTH,
  WallId.EAST,
  WallId.SOUTH,
]);

/**
 * Checks whether `wallId` is a valid cardinal wall ID or indexed N-gon wall ID (`wall-0..wall-15`),
 * returning both the strict cardinal `WallIdValue` (for legacy overlay compatibility) and exact `segmentWallId`.
 * @param {unknown} rawWallId
 * @returns {{ wallId: import('./enums.js').WallIdValue, segmentWallId: string } | null}
 */
function sanitizeScanWallId(rawWallId) {
  if (typeof rawWallId !== 'string') {
    return null;
  }
  if (VALID_CARDINAL_WALL_IDS.has(/** @type {import('./enums.js').WallIdValue} */ (rawWallId))) {
    const cardinal = /** @type {import('./enums.js').WallIdValue} */ (rawWallId);
    return { wallId: cardinal, segmentWallId: cardinal };
  }
  if (INDEXED_WALL_ID_PATTERN.test(rawWallId)) {
    const idx = Number.parseInt(rawWallId.slice(5), 10);
    return {
      wallId: INDEXED_FALLBACK_CARDINAL_WALLS[idx % INDEXED_FALLBACK_CARDINAL_WALLS.length],
      segmentWallId: rawWallId,
    };
  }
  return null;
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
 * @param {import('./enums.js').WallIdValue | string} wallId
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
    default:
      return { spanIn: roomConfig.length, heightIn: roomConfig.ceilingH };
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
 * Sanitizes an optional bounded unit-interval number (`0..1`), returning `null` when absent/invalid.
 * @param {unknown} raw
 * @returns {number | null}
 */
function sanitizeOptionalUnitFloat(raw) {
  if (raw === undefined || raw === null) {
    return null;
  }
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) {
    return null;
  }
  return Math.round(clamp(num, 0, 1) * 100) / 100;
}

/**
 * Sanitizes an optional `#rrggbb` hex color string, returning `null` when absent/invalid.
 * @param {unknown} raw
 * @returns {string | null}
 */
function sanitizeOptionalHexColor(raw) {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return null;
  }
  const normalized = normalizeHexColor(raw, '');
  return normalized.length > 0 ? normalized : null;
}

/**
 * Sanitizes an optional scan-sampled materials list (capped at `MAX_SCAN_SAMPLED_MATERIALS = 16`).
 * Validates inline WebP swatches (`< 64 KB`, RIFF/WEBP magic bytes) and target wall IDs.
 * @param {unknown} rawMaterials
 * @returns {SampledScanMaterial[]}
 */
function sanitizeSampledMaterials(rawMaterials) {
  if (!Array.isArray(rawMaterials)) {
    return [];
  }
  /** @type {SampledScanMaterial[]} */
  const out = [];
  for (const entry of rawMaterials.slice(0, MAX_SCAN_SAMPLED_MATERIALS)) {
    if (!isPlainObject(entry)) {
      continue;
    }
    const spec = createMaterialSpec(entry);
    const rawTarget = typeof entry.targetWallId === 'string' ? entry.targetWallId.trim() : '';
    const parsedWall = sanitizeScanWallId(rawTarget);
    const targetWallId =
      rawTarget === 'floor' ? 'floor' : parsedWall ? parsedWall.segmentWallId : null;
    const inlineWebpBase64 = validateInlineWebpBase64(entry.inlineWebpBase64);
    out.push({
      ...spec,
      targetWallId,
      inlineWebpBase64,
    });
  }
  return out;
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
  const parsedWallId = sanitizeScanWallId(raw.wallId);
  if (!parsedWallId) {
    return null;
  }
  const { wallId, segmentWallId } = parsedWallId;

  const defaults = getWallDimensions(segmentWallId, roomConfig);
  const wallWidthIn = sanitizeNumber(raw.wallWidthIn, 24, 480, defaults.spanIn);
  const wallHeightIn = sanitizeNumber(raw.wallHeightIn, 24, 240, defaults.heightIn);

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
    segmentWallId,
    wallWidthIn,
    wallHeightIn,
    scalePxPerIn: sanitizeNumber(raw.scalePxPerIn, 1, 40, 10),
    reprojectionErrorPx: sanitizeNumber(raw.reprojectionErrorPx, 0, 100, 0),
    depthCoverageRatio: sanitizeNumber(raw.depthCoverageRatio, 0, 1, 0),
    detectorUsed: sanitizeText(raw.detectorUsed, 64, 'edge_depth'),
    baseboard: sanitizeBaseboard(raw.baseboard),
    features,
    warnings,
    sampledWallColorHex: sanitizeOptionalHexColor(raw.sampledWallColorHex),
    sampledTrimColorHex: sanitizeOptionalHexColor(raw.sampledTrimColorHex),
    estimatedRoughness: sanitizeOptionalUnitFloat(raw.estimatedRoughness),
    colorConfidence: sanitizeOptionalUnitFloat(raw.colorConfidence),
  };
}

/**
 * Parses and bounds-checks a single raw perimeter vertex `{ xIn, zIn }`.
 * @param {unknown} entry
 * @param {number} index
 * @returns {Vertex2D}
 */
function parseRawScanVertex(entry, index) {
  if (!isPlainObject(entry)) {
    throw new Error(`Invalid perimeter vertex at index ${index}.`);
  }
  const xIn = typeof entry.xIn === 'number' ? entry.xIn : Number(entry.xIn);
  const zIn = typeof entry.zIn === 'number' ? entry.zIn : Number(entry.zIn);
  if (
    !Number.isFinite(xIn) ||
    !Number.isFinite(zIn) ||
    Math.abs(xIn) > MAX_SCAN_POLYGON_COORD_IN ||
    Math.abs(zIn) > MAX_SCAN_POLYGON_COORD_IN
  ) {
    throw new Error(
      `Perimeter vertex at index ${index} must have finite coordinates within [-${MAX_SCAN_POLYGON_COORD_IN}, ${MAX_SCAN_POLYGON_COORD_IN}].`
    );
  }
  return { xIn, zIn };
}

/**
 * Asserts every polygon edge meets the minimum length and area is non-degenerate.
 * @param {ReadonlyArray<Vertex2D>} vertices
 */
function assertValidScanPolygonGeometry(vertices) {
  for (let i = 0; i < vertices.length; i += 1) {
    const a = vertices[i];
    const b = vertices[(i + 1) % vertices.length];
    const edgeLen = Math.hypot(b.xIn - a.xIn, b.zIn - a.zIn);
    if (edgeLen < MIN_SCAN_POLYGON_EDGE_IN - 1e-6) {
      throw new Error(
        `Perimeter edge ${i} length (${roundTenth(edgeLen)}") is shorter than the ${MIN_SCAN_POLYGON_EDGE_IN}" minimum.`
      );
    }
  }
  const absArea = Math.abs(computePolygonSignedArea(vertices));
  if (absArea < MIN_SCAN_POLYGON_AREA_SQ_IN) {
    throw new Error(
      `Perimeter polygon is degenerate or collinear (area ${roundTenth(absArea)} sq in < ${MIN_SCAN_POLYGON_AREA_SQ_IN} sq in).`
    );
  }
}

/**
 * Validates and normalizes `perimeterVerticesIn` (`3..16` vertices in `[-600, 600]`, translated
 * to `minX = 0, minZ = 0` rounded to `0.1"`, area `>= 144 sq in`, every edge `>= 6"`).
 * Returns `null` when omitted/null; throws a descriptive `Error` when explicitly provided and invalid.
 * @param {unknown} rawVertices
 * @returns {Vertex2D[] | null}
 */
export function validateAndNormalizeScanPerimeter(rawVertices) {
  if (rawVertices === undefined || rawVertices === null) {
    return null;
  }
  if (!Array.isArray(rawVertices)) {
    throw new Error('Room scan perimeterVerticesIn must be an array of 3 to 16 vertices.');
  }
  if (
    rawVertices.length < MIN_SCAN_POLYGON_VERTICES ||
    rawVertices.length > MAX_SCAN_POLYGON_VERTICES
  ) {
    throw new Error(
      `Room scan perimeterVerticesIn must contain between ${MIN_SCAN_POLYGON_VERTICES} and ${MAX_SCAN_POLYGON_VERTICES} vertices.`
    );
  }

  const parsed = rawVertices.map((entry, idx) => parseRawScanVertex(entry, idx));
  const bounds = computePolygonBounds(parsed);
  const normalized = parsed.map((v) => ({
    xIn: roundTenth(v.xIn - bounds.minX),
    zIn: roundTenth(v.zIn - bounds.minZ),
  }));
  assertValidScanPolygonGeometry(normalized);
  return normalized;
}

/**
 * Collects unique validated wall scans from raw wall entries (deduplicated by `segmentWallId`).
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
    if (cleanWall && !seenWallIds.has(cleanWall.segmentWallId)) {
      seenWallIds.add(cleanWall.segmentWallId);
      walls.push(cleanWall);
    }
  }
  return walls;
}

/**
 * Sanitizes legacy room perimeter dimensions (clamped to legacy `RoomConfig` slider bounds).
 * @param {unknown} rawDimsValue
 * @param {import('./roomConfig.js').RoomConfig} roomConfig
 * @param {Vertex2D[] | null} perimeterVerticesIn
 * @returns {{ width: number, length: number, ceilingH: number, kneeWallH: number | null }}
 */
function sanitizeRoomDims(rawDimsValue, roomConfig, perimeterVerticesIn) {
  const rawDims = isPlainObject(rawDimsValue) ? rawDimsValue : {};
  const polyBounds = perimeterVerticesIn ? computePolygonBounds(perimeterVerticesIn) : null;
  const hasKnee = rawDims.kneeWallH !== undefined && rawDims.kneeWallH !== null;
  return {
    width: clampRoomConfigValue('width', rawDims.width ?? polyBounds?.width ?? roomConfig.width),
    length: clampRoomConfigValue(
      'length',
      rawDims.length ?? polyBounds?.length ?? roomConfig.length
    ),
    ceilingH: clampRoomConfigValue('ceilingH', rawDims.ceilingH ?? roomConfig.ceilingH),
    kneeWallH: hasKnee ? clampRoomConfigValue('kneeWallH', rawDims.kneeWallH) : null,
  };
}

/**
 * Sanitizes full whole-house room bounds (`36..480"` width/length, `60..240"` ceiling,
 * `24..180"` knee wall), deriving width/length from `perimeterVerticesIn` when present.
 * @param {unknown} rawDimsValue
 * @param {import('./roomConfig.js').RoomConfig} roomConfig
 * @param {Vertex2D[] | null} perimeterVerticesIn
 * @returns {ScanRawBoundsIn}
 */
function sanitizeRawBoundsIn(rawDimsValue, roomConfig, perimeterVerticesIn) {
  const rawDims = isPlainObject(rawDimsValue) ? rawDimsValue : {};
  const polyBounds = perimeterVerticesIn ? computePolygonBounds(perimeterVerticesIn) : null;
  const widthSource = polyBounds ? polyBounds.width : (rawDims.width ?? roomConfig.width);
  const lengthSource = polyBounds ? polyBounds.length : (rawDims.length ?? roomConfig.length);
  const ceilingH = sanitizeNumber(rawDims.ceilingH ?? roomConfig.ceilingH, 60, 240, 96);
  const hasKnee = rawDims.kneeWallH !== undefined && rawDims.kneeWallH !== null;
  const kneeWallH = hasKnee
    ? sanitizeNumber(rawDims.kneeWallH, 24, Math.min(180, ceilingH), Math.min(60, ceilingH))
    : null;

  return {
    width: sanitizeNumber(widthSource, 36, 480, clamp(roomConfig.width, 36, 480)),
    length: sanitizeNumber(lengthSource, 36, 480, clamp(roomConfig.length, 36, 480)),
    ceilingH,
    kneeWallH,
  };
}

/**
 * Sanitizes optional ARCore loop-closure error in inches (`0..120`, default `null`).
 * @param {unknown} rawError
 * @returns {number | null}
 */
function sanitizeLoopClosureError(rawError) {
  if (rawError === undefined || rawError === null) {
    return null;
  }
  const num = typeof rawError === 'number' ? rawError : Number(rawError);
  if (!Number.isFinite(num)) {
    return null;
  }
  return roundTenth(clamp(num, 0, 120));
}

/**
 * Validates and normalizes the scan `schemaVersion` (`1` or `2`).
 * @param {unknown} rawVersion
 * @param {boolean} isSingleWall
 * @returns {number}
 */
function resolveScanSchemaVersion(rawVersion, isSingleWall) {
  if (isSingleWall || rawVersion === undefined || rawVersion === ROOM_SCAN_SCHEMA_VERSION) {
    return ROOM_SCAN_SCHEMA_VERSION;
  }
  if (rawVersion === ROOM_SCAN_SCHEMA_VERSION_V2) {
    return ROOM_SCAN_SCHEMA_VERSION_V2;
  }
  throw new Error(`Unsupported room scan schema version "${String(rawVersion)}".`);
}

/**
 * Resolves a validated `ScanSourceModeValue`.
 * @param {unknown} rawMode
 * @returns {import('./enums.js').ScanSourceModeValue}
 */
function resolveScanSourceMode(rawMode) {
  return typeof rawMode === 'string' &&
    VALID_SOURCE_MODES.has(/** @type {import('./enums.js').ScanSourceModeValue} */ (rawMode))
    ? /** @type {import('./enums.js').ScanSourceModeValue} */ (rawMode)
    : ScanSourceMode.ARCORE_DEPTH_FUSED;
}

/**
 * Validates and clamps a RoomScanBundle (v1 or v2, or wraps a single SolvedWallScan object).
 * Rejects prototype-polluting keys, unsupported schema versions, and degenerate polygons.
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
  const schemaVersion = resolveScanSchemaVersion(raw.schemaVersion, isSingleWall);
  const perimeterVerticesIn = validateAndNormalizeScanPerimeter(raw.perimeterVerticesIn);
  const rawWalls = isSingleWall
    ? [raw]
    : Array.isArray(raw.walls)
      ? raw.walls.slice(0, MAX_SCAN_WALLS)
      : [];
  const walls = collectValidatedWalls(rawWalls, roomConfig);
  if (walls.length === 0 && !perimeterVerticesIn) {
    throw new Error('Room scan payload contains no valid wall measurements.');
  }

  return {
    schemaVersion,
    scanId: sanitizeText(raw.scanId, 64, 'local_scan'),
    createdAt: sanitizeText(raw.createdAt, 64, ''),
    sourceMode: resolveScanSourceMode(raw.sourceMode),
    deviceModel: sanitizeText(raw.deviceModel, 64, 'Android ARCore'),
    roomDimsIn: sanitizeRoomDims(raw.roomDimsIn, roomConfig, perimeterVerticesIn),
    rawBoundsIn: sanitizeRawBoundsIn(raw.roomDimsIn, roomConfig, perimeterVerticesIn),
    perimeterVerticesIn,
    loopClosureErrorIn: sanitizeLoopClosureError(raw.loopClosureErrorIn),
    tapeCalibrated: typeof raw.tapeCalibrated === 'boolean' ? raw.tapeCalibrated : false,
    walls,
    sampledMaterials: sanitizeSampledMaterials(raw.sampledMaterials),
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
 * @param {import('./enums.js').WallIdValue | string} wallId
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
 * set of selected feature IDs and color/material adoption toggle.
 * @param {RoomScanBundle} bundle
 * @param {import('./roomConfig.js').RoomConfig} currentRoomConfig
 * @param {Set<string> | null} [selectedFeatureIds=null]
 * @param {boolean} [includePerimeter=true]
 * @param {boolean} [includeColorsAndMaterials=true]
 * @returns {Record<string, number | string>}
 */
export function buildRoomPatchFromScan(
  bundle,
  currentRoomConfig,
  selectedFeatureIds = null,
  includePerimeter = true,
  includeColorsAndMaterials = true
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
    if (
      includeColorsAndMaterials &&
      wall.sampledWallColorHex &&
      VALID_CARDINAL_WALL_IDS.has(
        /** @type {import('./enums.js').WallIdValue} */ (wall.segmentWallId)
      )
    ) {
      patch[wallColorKeyFor(wall.wallId)] = wall.sampledWallColorHex;
    }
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

/**
 * Checks whether a material category applies to room floors.
 * @param {import('./enums.js').MaterialCategoryValue} category
 * @returns {boolean}
 */
function isFloorMaterialCategory(category) {
  return (
    category === MaterialCategory.CARPET ||
    category === MaterialCategory.WOOD ||
    category === MaterialCategory.TILE
  );
}

/**
 * Applies one sampled material onto matching `wallSegments` or returns an updated `floorFinish`.
 * @param {SampledScanMaterial} mat
 * @param {import('./houseModel.js').WallSegmentModel[]} wallSegments
 * @param {Record<string, number | string>} legacyRoomPatch
 * @param {import('./houseModel.js').FloorFinishModel | null} currentFloorFinish
 * @returns {import('./houseModel.js').FloorFinishModel | null}
 */
function applySingleSampledMaterial(mat, wallSegments, legacyRoomPatch, currentFloorFinish) {
  if (mat.targetWallId && mat.targetWallId !== 'floor') {
    for (const seg of wallSegments) {
      if (seg.wallId === mat.targetWallId) {
        seg.materialId = mat.id;
        seg.materialRef = mat.id;
        seg.finishColor = mat.baseColorHex;
      }
    }
    if (
      VALID_CARDINAL_WALL_IDS.has(
        /** @type {import('./enums.js').WallIdValue} */ (mat.targetWallId)
      )
    ) {
      legacyRoomPatch[
        wallColorKeyFor(/** @type {import('./enums.js').WallIdValue} */ (mat.targetWallId))
      ] = mat.baseColorHex;
    }
    return currentFloorFinish;
  }

  if (mat.targetWallId === 'floor' || isFloorMaterialCategory(mat.category)) {
    const flooringKind = resolveFlooringKindForMaterial(mat.category, mat.flooringKind);
    return {
      materialId: mat.id,
      materialRef: mat.id,
      baseColorHex: mat.baseColorHex,
      roughness: mat.roughness,
      ...(flooringKind ? { flooringKind } : {}),
    };
  }
  return currentFloorFinish;
}

/**
 * Applies sampled wall colors and selected `sampledMaterials` onto `wallSegments`, `floorFinish`,
 * and `legacyRoomPatch` for `applyScanBundleToRoomV2`.
 * @param {RoomScanBundle} bundle
 * @param {import('./houseModel.js').WallSegmentModel[]} wallSegments
 * @param {import('./houseModel.js').FloorFinishModel | null} currentFloorFinish
 * @param {Record<string, number | string>} legacyRoomPatch
 * @param {ReadonlySet<string> | null} selectedMaterialIds
 * @returns {import('./houseModel.js').FloorFinishModel | null}
 */
function applySampledMaterialsToRoom(
  bundle,
  wallSegments,
  currentFloorFinish,
  legacyRoomPatch,
  selectedMaterialIds
) {
  for (const wall of bundle.walls) {
    if (!wall.sampledWallColorHex) {
      continue;
    }
    for (const seg of wallSegments) {
      if (seg.wallId === wall.segmentWallId || seg.wallId === wall.wallId) {
        seg.finishColor = wall.sampledWallColorHex;
      }
    }
  }

  let nextFloorFinish = currentFloorFinish ? { ...currentFloorFinish } : null;
  for (const mat of bundle.sampledMaterials ?? []) {
    if (selectedMaterialIds && !selectedMaterialIds.has(mat.id)) {
      continue;
    }
    nextFloorFinish = applySingleSampledMaterial(
      mat,
      wallSegments,
      legacyRoomPatch,
      nextFloorFinish
    );
  }
  return nextFloorFinish;
}

/**
 * Computes updated perimeter vertices, wall segments, and ceiling profile from a scan bundle.
 * @param {RoomScanBundle} bundle
 * @param {import('./houseModel.js').RoomModelV2} currentRoomV2
 * @returns {{
 *   vertices: Vertex2D[],
 *   isOrthogonalLocked: boolean,
 *   wallSegments: import('./houseModel.js').WallSegmentModel[],
 *   ceilingProfile: import('./houseModel.js').CeilingProfile,
 * }}
 */
function resolvePerimeterFromScan(bundle, currentRoomV2) {
  const hasPolygon = Boolean(bundle.perimeterVerticesIn && bundle.perimeterVerticesIn.length >= 3);
  const vertices = hasPolygon
    ? /** @type {Vertex2D[]} */ (bundle.perimeterVerticesIn).map((v) => ({
        xIn: v.xIn,
        zIn: v.zIn,
      }))
    : rectPerimeterVertices(bundle.rawBoundsIn.width, bundle.rawBoundsIn.length);
  const isOrthogonalLocked = hasPolygon ? isOrthogonalPolygon(vertices) : true;
  const wallSegments =
    hasPolygon || currentRoomV2.wallSegments.length !== 4
      ? rebuildNGonWallSegments(vertices, currentRoomV2.wallSegments)
      : currentRoomV2.wallSegments.map((seg) => ({ ...seg }));

  const ceilingHIn = bundle.rawBoundsIn.ceilingH;
  const hasSlope =
    bundle.rawBoundsIn.kneeWallH !== null && bundle.rawBoundsIn.kneeWallH < ceilingHIn;
  const ceilingProfile = sanitizeCeilingProfile(
    {
      mode: hasSlope ? CeilingMode.KNEE_WALL_SLOPE : CeilingMode.FLAT,
      ceilingHIn,
      kneeWallHIn: hasSlope ? bundle.rawBoundsIn.kneeWallH : ceilingHIn,
      slopeRunIn: hasSlope ? currentRoomV2.ceilingProfile.slopeRunIn || 54 : 0,
      slopeWallId: hasSlope ? (currentRoomV2.ceilingProfile.slopeWallId ?? WallId.SOUTH) : null,
    },
    currentRoomV2.ceilingProfile
  );
  return { vertices, isOrthogonalLocked, wallSegments, ceilingProfile };
}

/**
 * Applies a validated v1 or v2 `RoomScanBundle` onto an existing `RoomModelV2`:
 * - Updates `perimeter.vertices` to `bundle.perimeterVerticesIn` when present (or updates
 *   rectangular bounds from `bundle.rawBoundsIn` when `includePerimeter` is `true`).
 * - Rebuilds `wallSegments` to match N-gon edges (`wall-0..wall-(N-1)`) while preserving wall
 *   finish colors/materials/flags.
 * - Updates `ceilingProfile` (`ceilingHIn`, `kneeWallHIn`, `mode`).
 * - Optionally maps sampled wall colors & `sampledMaterials` onto `wallSegments[].materialRef`,
 *   `floorFinish`, and `legacyRoomPatch` when `includeColorsAndMaterials` is `true`.
 * - Clamps all existing furniture items safely inside the updated polygon via `clampItemToPolygonRoom`.
 * - Returns `{ nextRoomV2, legacyRoomPatch }`.
 * @param {RoomScanBundle} bundle
 * @param {import('./houseModel.js').RoomModelV2} currentRoomV2
 * @param {Set<string> | null} [selectedFeatureIds=null]
 * @param {boolean} [includePerimeter=true]
 * @param {boolean} [includeColorsAndMaterials=true]
 * @param {ReadonlySet<string> | null} [selectedMaterialIds=null]
 * @returns {{ nextRoomV2: import('./houseModel.js').RoomModelV2, legacyRoomPatch: Record<string, number | string> }}
 */
export function applyScanBundleToRoomV2(
  bundle,
  currentRoomV2,
  selectedFeatureIds = null,
  includePerimeter = true,
  includeColorsAndMaterials = true,
  selectedMaterialIds = null
) {
  const baseLegacyConfig = roomV2ToLegacyRoomConfig(currentRoomV2);
  const legacyRoomPatch = buildRoomPatchFromScan(
    bundle,
    baseLegacyConfig,
    selectedFeatureIds,
    includePerimeter,
    includeColorsAndMaterials
  );

  const geom = includePerimeter
    ? resolvePerimeterFromScan(bundle, currentRoomV2)
    : {
        vertices: currentRoomV2.perimeter.vertices.map((v) => ({ xIn: v.xIn, zIn: v.zIn })),
        isOrthogonalLocked: currentRoomV2.perimeter.isOrthogonalLocked,
        wallSegments: currentRoomV2.wallSegments.map((seg) => ({ ...seg })),
        ceilingProfile: { ...currentRoomV2.ceilingProfile },
      };

  const nextFloorFinish = includeColorsAndMaterials
    ? applySampledMaterialsToRoom(
        bundle,
        geom.wallSegments,
        currentRoomV2.floorFinish,
        legacyRoomPatch,
        selectedMaterialIds
      )
    : currentRoomV2.floorFinish
      ? { ...currentRoomV2.floorFinish }
      : null;

  const nextLegacyConfig = createRoomConfig({ ...baseLegacyConfig, ...legacyRoomPatch });
  const clampedFurniture = currentRoomV2.furniture.map((item) => {
    const pos = clampItemToPolygonRoom(item, geom.vertices);
    return {
      ...item,
      ...(item.drawerConfig ? { drawerConfig: { ...item.drawerConfig } } : {}),
      x: pos.x,
      z: pos.z,
    };
  });

  return {
    nextRoomV2: {
      ...currentRoomV2,
      perimeter: {
        vertices: geom.vertices,
        isOrthogonalLocked: geom.isOrthogonalLocked,
      },
      ceilingProfile: geom.ceilingProfile,
      wallSegments: geom.wallSegments,
      floorFinish: nextFloorFinish,
      furniture: clampedFurniture,
      legacyRoomConfig: nextLegacyConfig,
    },
    legacyRoomPatch,
  };
}
