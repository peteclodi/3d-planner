/**
 * Pure whole-house domain model (`FloorLevel`, `WallOpeningLink`, `RoomModelV2`,
 * `HouseModelV2`), room-type presets, non-overlapping room placement, lossless
 * `v1 <-> v2` layout migration & JSON envelope serialization, and Firestore
 * payload builders/parsers strictly matching `firestore.rules`.
 * Zero DOM, Three.js, or Firebase SDK dependencies.
 */

import {
  DEFAULT_FLOOR_FINISH_EXTRAS,
  sanitizeExtendedFloorFinish,
  sanitizeRoomArchitecturalConfig,
  sanitizeWallFeatureList,
} from './architecturalCatalog.js';
import { CeilingMode, FurnitureType, RoomType, WallId } from './enums.js';
import {
  createFurnitureItem,
  getCatalogItemByType,
  isValidFurnitureType,
} from './furnitureCatalog.js';
import { clamp } from './geometryMath.js';
import {
  DEFAULT_FLOOR_ID,
  DEFAULT_HOUSE_NAME,
  DEFAULT_ROOM_ID,
  MAX_CLOUD_FURNITURE_ITEMS,
  sanitizeHouseName,
  serializeRoomForCloud,
} from './householdModel.js';
import {
  LAYOUT_SCHEMA_VERSION,
  MAX_SAVED_COLORS,
  parseAndValidateLayout,
} from './layoutSerializer.js';
import { createRoomConfig, sanitizeWallColor } from './roomConfig.js';
import {
  clampItemToPolygonRoom,
  computePolygonBounds,
  localToFloorPoint,
  normalizeContinuousAngleDeg,
  rectPerimeterVertices,
} from './roomPolygonMath.js';

export const HOUSE_ENVELOPE_VERSION_V1 = LAYOUT_SCHEMA_VERSION;
export const HOUSE_ENVELOPE_VERSION_V2 = 2;
export const MAX_HOUSE_IMPORT_BYTES = 4 * 1024 * 1024; // 4 MB for multi-room houses
export const MAX_FLOORS_PER_HOUSE = 16;
export const MAX_WALL_SEGMENTS_PER_ROOM = 24;
export const MAX_OPENINGS_PER_FLOOR = 64;
export const MAX_FURNITURE_PER_ROOM = MAX_CLOUD_FURNITURE_ITEMS;
export const MAX_FLOOR_NAME_LEN = 80;
export const MAX_ROOM_NAME_LEN = 120;
export const DEFAULT_SHARED_WALL_THICKNESS_IN = 4.5;
export const DEFAULT_FLOOR_THICKNESS_IN = 10;
export const DEFAULT_CEILING_HEIGHT_IN = 96;
export const DEFAULT_ROOM_PLACEMENT_GAP_IN = 4.5;

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const SAFE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const VALID_ROOM_TYPES = new Set(Object.values(RoomType));
const VALID_CEILING_MODES = new Set(Object.values(CeilingMode));

/**
 * @typedef {import('./roomPolygonMath.js').Vertex2D} Vertex2D
 * @typedef {import('./roomPolygonMath.js').FloorTransform2D} FloorTransform2D
 */

/**
 * @typedef {Object} RoomPerimeter
 * @property {Vertex2D[]} vertices
 * @property {boolean} isOrthogonalLocked
 */

/**
 * @typedef {Object} CeilingProfile
 * @property {import('./enums.js').CeilingModeValue} mode
 * @property {number} ceilingHIn
 * @property {number} kneeWallHIn
 * @property {number} slopeRunIn
 * @property {string | null} slopeWallId
 */

/**
 * @typedef {Object} WallSegmentModel
 * @property {string} id
 * @property {string} wallId
 * @property {number} startVertexIdx
 * @property {number} endVertexIdx
 * @property {number} thicknessIn
 * @property {string} finishColor
 * @property {string | null} materialId
 * @property {string | null} [materialRef]
 * @property {boolean} isExterior
 * @property {import('./architecturalCatalog.js').WallFeatureSpec[]} [features]
 */

/**
 * @typedef {Object} FloorFinishModel
 * @property {string | null} materialId
 * @property {string | null} [materialRef]
 * @property {string} baseColorHex
 * @property {number} roughness
 * @property {import('./enums.js').FlooringKindValue} [flooringKind]
 * @property {number} [plankWidthIn]
 * @property {number} [tileWidthIn]
 * @property {number} [tileLengthIn]
 * @property {string} [groutColorHex]
 * @property {0 | 45 | 90} [layAngleDeg]
 */

/**
 * @typedef {Object} WallOpeningSide
 * @property {string} roomId
 * @property {string} wallId
 * @property {string} featureId
 * @property {number} offsetIn
 * @property {number} widthIn
 */

/**
 * @typedef {Object} WallOpeningLink
 * @property {string} id
 * @property {WallOpeningSide} sideA
 * @property {WallOpeningSide} sideB
 * @property {number} sharedWallThicknessIn
 */

/**
 * @typedef {Object} FloorLevel
 * @property {string} id
 * @property {string} name
 * @property {number} levelIndex
 * @property {number} elevationIn
 * @property {number} defaultCeilingHeightIn
 * @property {number} floorThicknessIn
 * @property {WallOpeningLink[]} openings
 */

/**
 * @typedef {Object} RoomModelV2
 * @property {string} id
 * @property {string} floorId
 * @property {string} name
 * @property {import('./enums.js').RoomTypeValue} roomType
 * @property {FloorTransform2D} floorTransform
 * @property {RoomPerimeter} perimeter
 * @property {CeilingProfile} ceilingProfile
 * @property {WallSegmentModel[]} wallSegments
 * @property {FloorFinishModel | null} floorFinish
 * @property {import('./architecturalCatalog.js').RoomArchitecturalConfig} [architecturalConfig]
 * @property {import('./furnitureCatalog.js').FurnitureItem[]} furniture
 * @property {import('./roomConfig.js').RoomConfig} legacyRoomConfig
 */

/**
 * @typedef {Object} HouseModelV2
 * @property {string} id
 * @property {string} name
 * @property {2} schemaVersion
 * @property {string[]} floorOrder
 * @property {string} activeDefaultFloorId
 * @property {Record<string, FloorLevel>} floors
 * @property {Record<string, RoomModelV2>} rooms
 * @property {string[]} savedColors
 */

/**
 * @typedef {Object} StarterFurnitureOption
 * @property {import('./enums.js').FurnitureTypeValue} type
 * @property {number} relX
 * @property {number} relZ
 * @property {number} angle
 */

/**
 * @typedef {Object} RoomTypePreset
 * @property {import('./enums.js').RoomTypeValue} roomType
 * @property {string} label
 * @property {number} widthIn
 * @property {number} lengthIn
 * @property {import('./enums.js').CeilingModeValue} ceilingMode
 * @property {number} ceilingHIn
 * @property {number} kneeWallHIn
 * @property {number} slopeRunIn
 * @property {string | null} slopeWallId
 * @property {{ north: string, south: string, east: string, west: string }} wallColors
 * @property {FloorFinishModel} floorFinish
 * @property {ReadonlyArray<StarterFurnitureOption>} starterFurniture
 */

/**
 * @typedef {{ ok: true, sourceVersion: 1 | 2, house: HouseModelV2 } | { ok: false, error: string }} HouseEnvelopeParseResult
 */

/** @type {Readonly<Record<import('./enums.js').RoomTypeValue, Readonly<RoomTypePreset>>>} */
export const ROOM_TYPE_PRESETS = Object.freeze({
  [RoomType.PRIMARY_BEDROOM]: Object.freeze({
    roomType: RoomType.PRIMARY_BEDROOM,
    label: 'Primary Bedroom',
    widthIn: 168,
    lengthIn: 192,
    ceilingMode: CeilingMode.FLAT,
    ceilingHIn: 96,
    kneeWallHIn: 96,
    slopeRunIn: 0,
    slopeWallId: null,
    wallColors: Object.freeze({
      north: '#f5f0e6',
      south: '#f5f0e6',
      east: '#e7dfd3',
      west: '#f5f0e6',
    }),
    floorFinish: Object.freeze({ materialId: null, baseColorHex: '#c8a986', roughness: 0.72 }),
    starterFurniture: Object.freeze([
      Object.freeze({ type: FurnitureType.FULL_BED, relX: 0.5, relZ: 0.35, angle: 0 }),
      Object.freeze({ type: FurnitureType.NIGHTSTAND, relX: 0.2, relZ: 0.2, angle: 0 }),
      Object.freeze({ type: FurnitureType.DRESSER_3, relX: 0.8, relZ: 0.75, angle: 270 }),
      Object.freeze({ type: FurnitureType.RUG, relX: 0.5, relZ: 0.55, angle: 0 }),
    ]),
  }),
  [RoomType.BEDROOM]: Object.freeze({
    roomType: RoomType.BEDROOM,
    label: 'Bedroom',
    widthIn: 108,
    lengthIn: 168,
    ceilingMode: CeilingMode.KNEE_WALL_SLOPE,
    ceilingHIn: 96,
    kneeWallHIn: 60,
    slopeRunIn: 54,
    slopeWallId: WallId.SOUTH,
    wallColors: Object.freeze({
      north: '',
      south: '',
      east: '#a8d5ee',
      west: '',
    }),
    floorFinish: Object.freeze({ materialId: null, baseColorHex: '#c49a6c', roughness: 0.7 }),
    starterFurniture: Object.freeze([
      Object.freeze({ type: FurnitureType.TWIN_BED, relX: 0.52, relZ: 0.3, angle: 0 }),
      Object.freeze({ type: FurnitureType.LAMP, relX: 0.18, relZ: 0.14, angle: 0 }),
      Object.freeze({ type: FurnitureType.DRESSER_3, relX: 0.75, relZ: 0.78, angle: 270 }),
    ]),
  }),
  [RoomType.LIVING_ROOM]: Object.freeze({
    roomType: RoomType.LIVING_ROOM,
    label: 'Living Room',
    widthIn: 180,
    lengthIn: 216,
    ceilingMode: CeilingMode.FLAT,
    ceilingHIn: 96,
    kneeWallHIn: 96,
    slopeRunIn: 0,
    slopeWallId: null,
    wallColors: Object.freeze({
      north: '#f3efe8',
      south: '#f3efe8',
      east: '#e6dfd5',
      west: '#f3efe8',
    }),
    floorFinish: Object.freeze({ materialId: null, baseColorHex: '#b98d62', roughness: 0.68 }),
    starterFurniture: Object.freeze([
      Object.freeze({ type: FurnitureType.RUG, relX: 0.5, relZ: 0.5, angle: 0 }),
      Object.freeze({ type: FurnitureType.BEANBAG, relX: 0.28, relZ: 0.52, angle: 45 }),
      Object.freeze({ type: FurnitureType.ACTIVITY_TABLE, relX: 0.5, relZ: 0.5, angle: 0 }),
      Object.freeze({ type: FurnitureType.LAMP, relX: 0.15, relZ: 0.15, angle: 0 }),
    ]),
  }),
  [RoomType.KITCHEN]: Object.freeze({
    roomType: RoomType.KITCHEN,
    label: 'Kitchen',
    widthIn: 144,
    lengthIn: 168,
    ceilingMode: CeilingMode.FLAT,
    ceilingHIn: 96,
    kneeWallHIn: 96,
    slopeRunIn: 0,
    slopeWallId: null,
    wallColors: Object.freeze({
      north: '#f8fafc',
      south: '#f8fafc',
      east: '#eef2f6',
      west: '#f8fafc',
    }),
    floorFinish: Object.freeze({ materialId: null, baseColorHex: '#d6d3cd', roughness: 0.55 }),
    starterFurniture: Object.freeze([
      Object.freeze({ type: FurnitureType.ACTIVITY_TABLE, relX: 0.5, relZ: 0.5, angle: 0 }),
    ]),
  }),
  [RoomType.DINING_ROOM]: Object.freeze({
    roomType: RoomType.DINING_ROOM,
    label: 'Dining Room',
    widthIn: 132,
    lengthIn: 156,
    ceilingMode: CeilingMode.FLAT,
    ceilingHIn: 96,
    kneeWallHIn: 96,
    slopeRunIn: 0,
    slopeWallId: null,
    wallColors: Object.freeze({
      north: '#f4efe6',
      south: '#f4efe6',
      east: '#ebe3d5',
      west: '#f4efe6',
    }),
    floorFinish: Object.freeze({ materialId: null, baseColorHex: '#b88a5d', roughness: 0.65 }),
    starterFurniture: Object.freeze([
      Object.freeze({ type: FurnitureType.RUG, relX: 0.5, relZ: 0.5, angle: 0 }),
      Object.freeze({ type: FurnitureType.ACTIVITY_TABLE, relX: 0.5, relZ: 0.5, angle: 0 }),
    ]),
  }),
  [RoomType.BATHROOM]: Object.freeze({
    roomType: RoomType.BATHROOM,
    label: 'Bathroom',
    widthIn: 72,
    lengthIn: 96,
    ceilingMode: CeilingMode.FLAT,
    ceilingHIn: 96,
    kneeWallHIn: 96,
    slopeRunIn: 0,
    slopeWallId: null,
    wallColors: Object.freeze({
      north: '#e6f2f5',
      south: '#e6f2f5',
      east: '#d9ebf0',
      west: '#e6f2f5',
    }),
    floorFinish: Object.freeze({ materialId: null, baseColorHex: '#e2e8f0', roughness: 0.45 }),
    starterFurniture: Object.freeze([]),
  }),
  [RoomType.HALLWAY]: Object.freeze({
    roomType: RoomType.HALLWAY,
    label: 'Hallway',
    widthIn: 48,
    lengthIn: 168,
    ceilingMode: CeilingMode.FLAT,
    ceilingHIn: 96,
    kneeWallHIn: 96,
    slopeRunIn: 0,
    slopeWallId: null,
    wallColors: Object.freeze({
      north: '#f3f1ec',
      south: '#f3f1ec',
      east: '#f3f1ec',
      west: '#f3f1ec',
    }),
    floorFinish: Object.freeze({ materialId: null, baseColorHex: '#c2996d', roughness: 0.7 }),
    starterFurniture: Object.freeze([]),
  }),
  [RoomType.OFFICE]: Object.freeze({
    roomType: RoomType.OFFICE,
    label: 'Home Office',
    widthIn: 120,
    lengthIn: 132,
    ceilingMode: CeilingMode.FLAT,
    ceilingHIn: 96,
    kneeWallHIn: 96,
    slopeRunIn: 0,
    slopeWallId: null,
    wallColors: Object.freeze({
      north: '#edf2f4',
      south: '#edf2f4',
      east: '#dde7ec',
      west: '#edf2f4',
    }),
    floorFinish: Object.freeze({ materialId: null, baseColorHex: '#ba926a', roughness: 0.7 }),
    starterFurniture: Object.freeze([
      Object.freeze({ type: FurnitureType.DESK, relX: 0.5, relZ: 0.22, angle: 0 }),
      Object.freeze({ type: FurnitureType.LAMP, relX: 0.84, relZ: 0.18, angle: 0 }),
    ]),
  }),
  [RoomType.CLOSET]: Object.freeze({
    roomType: RoomType.CLOSET,
    label: 'Closet',
    widthIn: 60,
    lengthIn: 72,
    ceilingMode: CeilingMode.FLAT,
    ceilingHIn: 96,
    kneeWallHIn: 96,
    slopeRunIn: 0,
    slopeWallId: null,
    wallColors: Object.freeze({
      north: '#f8fafc',
      south: '#f8fafc',
      east: '#f8fafc',
      west: '#f8fafc',
    }),
    floorFinish: Object.freeze({ materialId: null, baseColorHex: '#cbb092', roughness: 0.75 }),
    starterFurniture: Object.freeze([]),
  }),
  [RoomType.CUSTOM]: Object.freeze({
    roomType: RoomType.CUSTOM,
    label: 'Custom Room',
    widthIn: 120,
    lengthIn: 144,
    ceilingMode: CeilingMode.FLAT,
    ceilingHIn: 96,
    kneeWallHIn: 96,
    slopeRunIn: 0,
    slopeWallId: null,
    wallColors: Object.freeze({
      north: '#f4f4f0',
      south: '#f4f4f0',
      east: '#ecece6',
      west: '#f4f4f0',
    }),
    floorFinish: Object.freeze({ materialId: null, baseColorHex: '#c4a482', roughness: 0.7 }),
    starterFurniture: Object.freeze([]),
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
 * Strips ASCII control characters (`< 0x20` and `0x7f`) and trims to `maxLen`.
 * @param {unknown} raw
 * @param {number} maxLen
 * @returns {string}
 */
function stripControlChars(raw, maxLen) {
  if (typeof raw !== 'string') {
    return '';
  }
  let out = '';
  for (let i = 0; i < raw.length && out.length < maxLen; i += 1) {
    const code = raw.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) {
      out += raw[i];
    }
  }
  return out.trim();
}

/**
 * Sanitizes a safe document/entity ID (`1..128` chars matching `^[A-Za-z0-9_-]{1,128}$`).
 * @param {unknown} raw
 * @param {string} fallback
 * @returns {string}
 */
function sanitizeEntityId(raw, fallback) {
  if (typeof raw !== 'string') {
    return fallback;
  }
  const trimmed = raw.trim();
  return SAFE_ID_PATTERN.test(trimmed) ? trimmed : fallback;
}

/**
 * Returns `value` if it is a finite number, otherwise `fallback`.
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
function finiteOr(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * Checks whether a value is a valid `RoomType` enum value.
 * @param {unknown} value
 * @returns {value is import('./enums.js').RoomTypeValue}
 */
export function isValidRoomType(value) {
  return (
    typeof value === 'string' &&
    VALID_ROOM_TYPES.has(/** @type {import('./enums.js').RoomTypeValue} */ (value))
  );
}

/**
 * Checks whether a value is a valid `CeilingMode` enum value.
 * @param {unknown} value
 * @returns {value is import('./enums.js').CeilingModeValue}
 */
export function isValidCeilingMode(value) {
  return (
    typeof value === 'string' &&
    VALID_CEILING_MODES.has(/** @type {import('./enums.js').CeilingModeValue} */ (value))
  );
}

let generatedIdCounter = 0;

/**
 * Generates a compact Firestore-safe ID with a given prefix.
 * @param {string} prefix
 * @returns {string}
 */
function generateEntityId(prefix) {
  generatedIdCounter += 1;
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return `${prefix}-${globalThis.crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${generatedIdCounter}-${Date.now().toString(36)}`;
}

/**
 * Sanitizes a list of saved hex colors (deduplicated, capped at `MAX_SAVED_COLORS`).
 * @param {unknown} rawColors
 * @returns {string[]}
 */
function sanitizeSavedColorsList(rawColors) {
  if (!Array.isArray(rawColors)) {
    return [];
  }
  /** @type {Set<string>} */
  const set = new Set();
  for (const entry of rawColors) {
    if (typeof entry === 'string' && HEX_COLOR_PATTERN.test(entry.trim())) {
      set.add(entry.trim().toLowerCase());
      if (set.size >= MAX_SAVED_COLORS) {
        break;
      }
    }
  }
  return Array.from(set);
}

/**
 * Sanitizes a 2D SE(2) `FloorTransform2D`.
 * @param {unknown} raw
 * @returns {FloorTransform2D}
 */
export function sanitizeFloorTransform(raw) {
  if (!isPlainObject(raw)) {
    return { originXIn: 0, originZIn: 0, rotationDeg: 0 };
  }
  return {
    originXIn: clamp(finiteOr(raw.originXIn, 0), -120000, 120000),
    originZIn: clamp(finiteOr(raw.originZIn, 0), -120000, 120000),
    rotationDeg: normalizeContinuousAngleDeg(finiteOr(raw.rotationDeg, 0)),
  };
}

/**
 * Sanitizes a `RoomPerimeter` (`>= 3` finite vertices, capped at `MAX_WALL_SEGMENTS_PER_ROOM`).
 * @param {unknown} raw
 * @param {number} [fallbackWidthIn=108]
 * @param {number} [fallbackLengthIn=168]
 * @returns {RoomPerimeter}
 */
export function sanitizeRoomPerimeter(raw, fallbackWidthIn = 108, fallbackLengthIn = 168) {
  if (!isPlainObject(raw) || !Array.isArray(raw.vertices)) {
    return {
      vertices: rectPerimeterVertices(fallbackWidthIn, fallbackLengthIn),
      isOrthogonalLocked: true,
    };
  }
  /** @type {Vertex2D[]} */
  const vertices = [];
  for (const entry of raw.vertices.slice(0, MAX_WALL_SEGMENTS_PER_ROOM)) {
    if (!isPlainObject(entry)) {
      continue;
    }
    const xIn = finiteOr(entry.xIn, Number.NaN);
    const zIn = finiteOr(entry.zIn, Number.NaN);
    if (Number.isFinite(xIn) && Number.isFinite(zIn)) {
      vertices.push({
        xIn: clamp(xIn, -12000, 12000),
        zIn: clamp(zIn, -12000, 12000),
      });
    }
  }
  if (vertices.length < 3) {
    return {
      vertices: rectPerimeterVertices(fallbackWidthIn, fallbackLengthIn),
      isOrthogonalLocked: true,
    };
  }
  return {
    vertices,
    isOrthogonalLocked: typeof raw.isOrthogonalLocked === 'boolean' ? raw.isOrthogonalLocked : true,
  };
}

/**
 * Resolves a slope wall identifier for non-flat ceiling profiles.
 * @param {import('./enums.js').CeilingModeValue} mode
 * @param {unknown} rawWallId
 * @returns {string | null}
 */
function resolveSlopeWallId(mode, rawWallId) {
  if (mode === CeilingMode.FLAT) {
    return null;
  }
  return typeof rawWallId === 'string' && rawWallId.trim().length > 0
    ? rawWallId.trim().slice(0, 40)
    : WallId.SOUTH;
}

/**
 * Sanitizes a `CeilingProfile`.
 * @param {unknown} raw
 * @param {Partial<CeilingProfile>} [fallback]
 * @returns {CeilingProfile}
 */
export function sanitizeCeilingProfile(raw, fallback = {}) {
  const defaultCeilingH = clamp(finiteOr(fallback.ceilingHIn, DEFAULT_CEILING_HEIGHT_IN), 48, 360);
  const defaultMode = isValidCeilingMode(fallback.mode) ? fallback.mode : CeilingMode.FLAT;
  const source = isPlainObject(raw) ? raw : fallback;
  const mode = isValidCeilingMode(source.mode) ? source.mode : defaultMode;
  const ceilingHIn = clamp(finiteOr(source.ceilingHIn, defaultCeilingH), 48, 360);
  const isFlat = mode === CeilingMode.FLAT;
  const kneeWallHIn = isFlat
    ? ceilingHIn
    : clamp(finiteOr(source.kneeWallHIn, Math.min(60, ceilingHIn)), 24, ceilingHIn);
  const slopeRunIn = isFlat ? 0 : clamp(finiteOr(source.slopeRunIn, 54), 0, 360);
  const slopeWallId = resolveSlopeWallId(mode, source.slopeWallId);

  return { mode, ceilingHIn, kneeWallHIn, slopeRunIn, slopeWallId };
}

/**
 * Builds the 4 canonical rectangular `WallSegmentModel` entries matching `wallBuilders.js`:
 * - Edge 0 (`v0 -> v1`, `Z=0`): `WallId.WEST`
 * - Edge 1 (`v1 -> v2`, `X=width`): `WallId.NORTH`
 * - Edge 2 (`v2 -> v3`, `Z=length`): `WallId.EAST`
 * - Edge 3 (`v3 -> v0`, `X=0`): `WallId.SOUTH`
 * @param {{ north: string, south: string, east: string, west: string }} colors
 * @returns {WallSegmentModel[]}
 */
function buildRectWallSegments(colors) {
  return [
    {
      id: `wall-${WallId.WEST}`,
      wallId: WallId.WEST,
      startVertexIdx: 0,
      endVertexIdx: 1,
      thicknessIn: DEFAULT_SHARED_WALL_THICKNESS_IN,
      finishColor: sanitizeWallColor(colors.west, ''),
      materialId: null,
      isExterior: true,
    },
    {
      id: `wall-${WallId.NORTH}`,
      wallId: WallId.NORTH,
      startVertexIdx: 1,
      endVertexIdx: 2,
      thicknessIn: DEFAULT_SHARED_WALL_THICKNESS_IN,
      finishColor: sanitizeWallColor(colors.north, ''),
      materialId: null,
      isExterior: false,
    },
    {
      id: `wall-${WallId.EAST}`,
      wallId: WallId.EAST,
      startVertexIdx: 2,
      endVertexIdx: 3,
      thicknessIn: DEFAULT_SHARED_WALL_THICKNESS_IN,
      finishColor: sanitizeWallColor(colors.east, ''),
      materialId: null,
      isExterior: false,
    },
    {
      id: `wall-${WallId.SOUTH}`,
      wallId: WallId.SOUTH,
      startVertexIdx: 3,
      endVertexIdx: 0,
      thicknessIn: DEFAULT_SHARED_WALL_THICKNESS_IN,
      finishColor: sanitizeWallColor(colors.south, ''),
      materialId: null,
      isExterior: true,
    },
  ];
}

/**
 * Sanitizes a list of `WallSegmentModel` objects capped at `MAX_WALL_SEGMENTS_PER_ROOM` (24).
 * @param {unknown} rawSegments
 * @param {ReadonlyArray<Vertex2D>} vertices
 * @param {{ north: string, south: string, east: string, west: string }} fallbackColors
 * @returns {WallSegmentModel[]}
 */
function sanitizeWallSegments(rawSegments, vertices, fallbackColors) {
  const vertexCount = vertices.length;
  if (!Array.isArray(rawSegments) || rawSegments.length === 0) {
    if (vertexCount === 4) {
      return buildRectWallSegments(fallbackColors);
    }
    /** @type {WallSegmentModel[]} */
    const generated = [];
    for (let i = 0; i < Math.min(vertexCount, MAX_WALL_SEGMENTS_PER_ROOM); i += 1) {
      generated.push({
        id: `wall-${i}`,
        wallId: `wall-${i}`,
        startVertexIdx: i,
        endVertexIdx: (i + 1) % vertexCount,
        thicknessIn: DEFAULT_SHARED_WALL_THICKNESS_IN,
        finishColor: '',
        materialId: null,
        isExterior: false,
      });
    }
    return generated;
  }

  /** @type {WallSegmentModel[]} */
  const out = [];
  for (let i = 0; i < rawSegments.length && out.length < MAX_WALL_SEGMENTS_PER_ROOM; i += 1) {
    const seg = rawSegments[i];
    if (!isPlainObject(seg)) {
      continue;
    }
    const startIdx =
      ((Math.trunc(finiteOr(seg.startVertexIdx, i)) % vertexCount) + vertexCount) % vertexCount;
    const endIdx =
      ((Math.trunc(finiteOr(seg.endVertexIdx, (i + 1) % vertexCount)) % vertexCount) +
        vertexCount) %
      vertexCount;
    const wallId = sanitizeEntityId(seg.wallId, `wall-${i}`);
    const materialId =
      typeof seg.materialId === 'string' && SAFE_ID_PATTERN.test(seg.materialId.trim())
        ? seg.materialId.trim()
        : typeof seg.materialRef === 'string' && SAFE_ID_PATTERN.test(seg.materialRef.trim())
          ? seg.materialRef.trim()
          : null;
    out.push({
      id: sanitizeEntityId(seg.id, `wall-${wallId}`),
      wallId,
      startVertexIdx: startIdx,
      endVertexIdx: endIdx,
      thicknessIn: clamp(finiteOr(seg.thicknessIn, DEFAULT_SHARED_WALL_THICKNESS_IN), 1, 24),
      finishColor: sanitizeWallColor(seg.finishColor, ''),
      materialId,
      materialRef: materialId,
      isExterior: typeof seg.isExterior === 'boolean' ? seg.isExterior : false,
      ...(Array.isArray(seg.features) ? { features: sanitizeWallFeatureList(seg.features) } : {}),
    });
  }
  return out;
}

/**
 * Sanitizes a nullable `FloorFinishModel` (preserving extended flooring dimensions & lay angle).
 * @param {unknown} raw
 * @returns {FloorFinishModel | null}
 */
function sanitizeFloorFinish(raw) {
  return sanitizeExtendedFloorFinish(raw);
}

/**
 * Sanitizes one side of a `WallOpeningLink`.
 * @param {unknown} raw
 * @returns {WallOpeningSide | null}
 */
function sanitizeWallOpeningSide(raw) {
  if (!isPlainObject(raw)) {
    return null;
  }
  const roomId = sanitizeEntityId(raw.roomId, '');
  const wallId = sanitizeEntityId(raw.wallId, '');
  if (!roomId || !wallId) {
    return null;
  }
  return {
    roomId,
    wallId,
    featureId: sanitizeEntityId(raw.featureId, 'entry_door'),
    offsetIn: clamp(finiteOr(raw.offsetIn, 0), 0, 12000),
    widthIn: clamp(finiteOr(raw.widthIn, 30), 6, 240),
  };
}

/**
 * Sanitizes a list of `WallOpeningLink` entries capped at `MAX_OPENINGS_PER_FLOOR` (64).
 * @param {unknown} rawOpenings
 * @returns {WallOpeningLink[]}
 */
export function sanitizeWallOpeningLinks(rawOpenings) {
  if (!Array.isArray(rawOpenings)) {
    return [];
  }
  /** @type {WallOpeningLink[]} */
  const out = [];
  for (let i = 0; i < rawOpenings.length && out.length < MAX_OPENINGS_PER_FLOOR; i += 1) {
    const entry = rawOpenings[i];
    if (!isPlainObject(entry)) {
      continue;
    }
    const sideA = sanitizeWallOpeningSide(entry.sideA);
    const sideB = sanitizeWallOpeningSide(entry.sideB);
    if (!sideA || !sideB) {
      continue;
    }
    out.push({
      id: sanitizeEntityId(entry.id, `opening-${i + 1}`),
      sideA,
      sideB,
      sharedWallThicknessIn: clamp(
        finiteOr(entry.sharedWallThicknessIn, DEFAULT_SHARED_WALL_THICKNESS_IN),
        0,
        36
      ),
    });
  }
  return out;
}

/**
 * @param {import('./enums.js').FurnitureTypeValue} type
 * @returns {{ name: string, w: number, d: number, h: number, color: string } | null}
 */
function resolveRoomFurnitureFallback(type) {
  const catalogDef = getCatalogItemByType(type);
  if (catalogDef) {
    return catalogDef;
  }
  if (type === FurnitureType.SCANNED_FURNITURE_BOX) {
    return { name: 'Scanned Furniture', w: 30, d: 20, h: 30, color: '#cbd5e1' };
  }
  return null;
}

/**
 * Sanitizes one raw furniture entry against room bounds and polygon vertices.
 * @param {unknown} rawEntry
 * @param {ReadonlyArray<Vertex2D>} vertices
 * @param {{ centerX: number, centerZ: number }} bounds
 * @returns {import('./furnitureCatalog.js').FurnitureItem | null}
 */
function sanitizeRoomFurnitureEntry(rawEntry, vertices, bounds) {
  if (!isPlainObject(rawEntry) || !isValidFurnitureType(rawEntry.type)) {
    return null;
  }
  const fallback = resolveRoomFurnitureFallback(rawEntry.type);
  if (!fallback) {
    return null;
  }
  const preservedId =
    typeof rawEntry.id === 'string' && rawEntry.id.trim().length > 0
      ? rawEntry.id.trim().slice(0, 64)
      : null;
  const created = createFurnitureItem(
    {
      type: rawEntry.type,
      name: typeof rawEntry.name === 'string' ? rawEntry.name : fallback.name,
      w: finiteOr(rawEntry.w, fallback.w),
      d: finiteOr(rawEntry.d, fallback.d),
      h: finiteOr(rawEntry.h, fallback.h),
      color: typeof rawEntry.color === 'string' ? rawEntry.color : fallback.color,
      drawerConfig: /** @type {import('./furnitureCatalog.js').DrawerConfig | undefined} */ (
        rawEntry.drawerConfig
      ),
      parametricConfig:
        /** @type {import('./parametricFurniture.js').ParametricConfig | undefined} */ (
          rawEntry.parametricConfig
        ),
      materialSlots: /** @type {import('./parametricFurniture.js').MaterialSlots | undefined} */ (
        rawEntry.materialSlots
      ),
    },
    {
      x: finiteOr(rawEntry.x, bounds.centerX),
      z: finiteOr(rawEntry.z, bounds.centerZ),
      angle: finiteOr(rawEntry.angle, 0),
    }
  );
  const clamped = clampItemToPolygonRoom(created, vertices);
  return {
    ...created,
    ...(preservedId ? { id: preservedId } : {}),
    x: clamped.x,
    z: clamped.z,
  };
}

/**
 * Sanitizes a furniture list against a room polygon, capping at `MAX_FURNITURE_PER_ROOM` (200).
 * @param {unknown} rawFurniture
 * @param {ReadonlyArray<Vertex2D>} vertices
 * @returns {import('./furnitureCatalog.js').FurnitureItem[]}
 */
function sanitizeRoomFurnitureList(rawFurniture, vertices) {
  if (!Array.isArray(rawFurniture)) {
    return [];
  }
  const bounds = computePolygonBounds(vertices);
  /** @type {import('./furnitureCatalog.js').FurnitureItem[]} */
  const out = [];
  for (const rawEntry of rawFurniture.slice(0, MAX_FURNITURE_PER_ROOM)) {
    const clean = sanitizeRoomFurnitureEntry(rawEntry, vertices, bounds);
    if (clean) {
      out.push(clean);
    }
  }
  return out;
}

/**
 * Computes a room's floor-space axis-aligned bounding box after applying its SE(2) `floorTransform`.
 * @param {Pick<RoomModelV2, 'perimeter' | 'floorTransform'>} room
 * @returns {{ minX: number, maxX: number, minZ: number, maxZ: number }}
 */
export function computeRoomFloorSpaceAabb(room) {
  const vertices = room.perimeter?.vertices ?? [];
  if (vertices.length === 0) {
    return { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  }
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (const v of vertices) {
    const pt = localToFloorPoint({ x: v.xIn, z: v.zIn }, room.floorTransform);
    if (pt.x < minX) {
      minX = pt.x;
    }
    if (pt.x > maxX) {
      maxX = pt.x;
    }
    if (pt.z < minZ) {
      minZ = pt.z;
    }
    if (pt.z > maxZ) {
      maxZ = pt.z;
    }
  }
  return { minX, maxX, minZ, maxZ };
}

/**
 * Computes a non-overlapping `FloorTransform2D` for a new room placed alongside existing rooms
 * on the same floor (separated by `gapIn` inches so floor-space bounding boxes never overlap).
 * @param {ReadonlyArray<Vertex2D>} newRoomVertices
 * @param {ReadonlyArray<Pick<RoomModelV2, 'perimeter' | 'floorTransform'>>} existingRooms
 * @param {number} [gapIn=DEFAULT_ROOM_PLACEMENT_GAP_IN]
 * @returns {FloorTransform2D}
 */
export function computeNonOverlappingRoomTransform(
  newRoomVertices,
  existingRooms,
  gapIn = DEFAULT_ROOM_PLACEMENT_GAP_IN
) {
  if (!Array.isArray(existingRooms) || existingRooms.length === 0) {
    return { originXIn: 0, originZIn: 0, rotationDeg: 0 };
  }
  const safeGap = Number.isFinite(gapIn) && gapIn >= 0 ? gapIn : DEFAULT_ROOM_PLACEMENT_GAP_IN;
  let maxExistingX = Number.NEGATIVE_INFINITY;
  let minExistingZ = Number.POSITIVE_INFINITY;
  for (const room of existingRooms) {
    const box = computeRoomFloorSpaceAabb(room);
    if (box.maxX > maxExistingX) {
      maxExistingX = box.maxX;
    }
    if (box.minZ < minExistingZ) {
      minExistingZ = box.minZ;
    }
  }
  if (!Number.isFinite(maxExistingX)) {
    return { originXIn: 0, originZIn: 0, rotationDeg: 0 };
  }
  const newBounds = computePolygonBounds(newRoomVertices);
  return {
    originXIn: maxExistingX + safeGap - newBounds.minX,
    originZIn: (Number.isFinite(minExistingZ) ? minExistingZ : 0) - newBounds.minZ,
    rotationDeg: 0,
  };
}

/**
 * Creates a sanitized `FloorLevel` object.
 * @param {Partial<FloorLevel>} [overrides]
 * @returns {FloorLevel}
 */
export function createFloorLevel(overrides = {}) {
  const id = sanitizeEntityId(overrides.id, generateEntityId('floor'));
  const name = stripControlChars(overrides.name, MAX_FLOOR_NAME_LEN) || 'Main Floor';
  const levelIndex = Math.round(clamp(finiteOr(overrides.levelIndex, 1), -5, 20));
  const defaultCeilingHeightIn = clamp(
    finiteOr(overrides.defaultCeilingHeightIn, DEFAULT_CEILING_HEIGHT_IN),
    48,
    360
  );
  const floorThicknessIn = clamp(
    finiteOr(overrides.floorThicknessIn, DEFAULT_FLOOR_THICKNESS_IN),
    0,
    48
  );
  const defaultElevation = (levelIndex - 1) * (defaultCeilingHeightIn + floorThicknessIn);
  const elevationIn = clamp(finiteOr(overrides.elevationIn, defaultElevation), -12000, 120000);
  const openings = sanitizeWallOpeningLinks(overrides.openings);
  return {
    id,
    name,
    levelIndex,
    elevationIn,
    defaultCeilingHeightIn,
    floorThicknessIn,
    openings,
  };
}

/**
 * Converts a legacy single-room `RoomConfig` and furniture list into a lossless `RoomModelV2`.
 * @param {import('./roomConfig.js').RoomConfig} roomConfig
 * @param {ReadonlyArray<import('./furnitureCatalog.js').FurnitureItem>} [furnitureItems=[]]
 * @param {Object} [meta]
 * @param {string} [meta.id]
 * @param {string} [meta.floorId]
 * @param {string} [meta.name]
 * @param {import('./enums.js').RoomTypeValue} [meta.roomType]
 * @param {FloorTransform2D} [meta.floorTransform]
 * @param {FloorFinishModel | null} [meta.floorFinish]
 * @returns {RoomModelV2}
 */
export function legacyRoomConfigToRoomV2(roomConfig, furnitureItems = [], meta = {}) {
  const cfg = createRoomConfig(
    /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (roomConfig))
  );
  const vertices = rectPerimeterVertices(cfg.width, cfg.length);
  const isFlat = cfg.kneeWallH >= cfg.ceilingH;
  /** @type {CeilingProfile} */
  const ceilingProfile = {
    mode: isFlat ? CeilingMode.FLAT : CeilingMode.KNEE_WALL_SLOPE,
    ceilingHIn: cfg.ceilingH,
    kneeWallHIn: cfg.kneeWallH,
    slopeRunIn: isFlat ? 0 : cfg.slopeRun,
    slopeWallId: isFlat ? null : WallId.SOUTH,
  };

  const wallSegments = buildRectWallSegments({
    north: cfg.northWallColor,
    south: cfg.southWallColor,
    east: cfg.eastWallColor,
    west: cfg.westWallColor,
  });

  const roomType = isValidRoomType(meta.roomType) ? meta.roomType : RoomType.BEDROOM;
  const preset = ROOM_TYPE_PRESETS[roomType];

  return {
    id: sanitizeEntityId(meta.id, DEFAULT_ROOM_ID),
    floorId: sanitizeEntityId(meta.floorId, DEFAULT_FLOOR_ID),
    name: stripControlChars(meta.name, MAX_ROOM_NAME_LEN) || 'Main Room',
    roomType,
    floorTransform: sanitizeFloorTransform(meta.floorTransform),
    perimeter: {
      vertices,
      isOrthogonalLocked: true,
    },
    ceilingProfile,
    wallSegments,
    floorFinish:
      meta.floorFinish !== undefined
        ? sanitizeFloorFinish(meta.floorFinish)
        : { ...DEFAULT_FLOOR_FINISH_EXTRAS, ...preset.floorFinish },
    architecturalConfig: sanitizeRoomArchitecturalConfig(null),
    furniture: furnitureItems.slice(0, MAX_FURNITURE_PER_ROOM).map((item) => ({
      ...item,
      ...(item.drawerConfig ? { drawerConfig: { ...item.drawerConfig } } : {}),
      ...(item.parametricConfig ? { parametricConfig: { ...item.parametricConfig } } : {}),
      ...(item.materialSlots ? { materialSlots: { ...item.materialSlots } } : {}),
    })),
    legacyRoomConfig: cfg,
  };
}

/**
 * Converts a `RoomModelV2` back into a sanitized legacy `RoomConfig` (lossless round-trip
 * for any room derived from a valid `RoomConfig`).
 * @param {RoomModelV2} roomV2
 * @returns {import('./roomConfig.js').RoomConfig}
 */
export function roomV2ToLegacyRoomConfig(roomV2) {
  const base = createRoomConfig(
    /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (roomV2.legacyRoomConfig))
  );
  const bounds = computePolygonBounds(roomV2.perimeter?.vertices ?? []);
  /** @type {Record<string, unknown>} */
  const merged = { ...base };

  if (bounds.width > 0) {
    merged.width = bounds.width;
  }
  if (bounds.length > 0) {
    merged.length = bounds.length;
  }
  if (roomV2.ceilingProfile) {
    merged.ceilingH = roomV2.ceilingProfile.ceilingHIn;
    if (roomV2.ceilingProfile.mode === CeilingMode.FLAT) {
      merged.kneeWallH = roomV2.ceilingProfile.ceilingHIn;
    } else {
      merged.kneeWallH = roomV2.ceilingProfile.kneeWallHIn;
      if (roomV2.ceilingProfile.slopeRunIn > 0) {
        merged.slopeRun = roomV2.ceilingProfile.slopeRunIn;
      }
    }
  }

  if (Array.isArray(roomV2.wallSegments)) {
    for (const seg of roomV2.wallSegments) {
      if (seg.wallId === WallId.NORTH) {
        merged.northWallColor = seg.finishColor;
      } else if (seg.wallId === WallId.SOUTH) {
        merged.southWallColor = seg.finishColor;
      } else if (seg.wallId === WallId.EAST) {
        merged.eastWallColor = seg.finishColor;
      } else if (seg.wallId === WallId.WEST) {
        merged.westWallColor = seg.finishColor;
      }
    }
  }

  return createRoomConfig(merged);
}

/**
 * Instantiates starter furniture items from a `RoomTypePreset`, clamped inside `vertices`.
 * @param {Readonly<RoomTypePreset>} preset
 * @param {ReadonlyArray<Vertex2D>} vertices
 * @returns {import('./furnitureCatalog.js').FurnitureItem[]}
 */
function buildStarterFurnitureForPreset(preset, vertices) {
  const bounds = computePolygonBounds(vertices);
  /** @type {import('./furnitureCatalog.js').FurnitureItem[]} */
  const items = [];
  for (const spec of preset.starterFurniture) {
    const def = getCatalogItemByType(spec.type);
    if (!def) {
      continue;
    }
    const rawItem = createFurnitureItem(def, {
      x: bounds.minX + bounds.width * spec.relX,
      z: bounds.minZ + bounds.length * spec.relZ,
      angle: spec.angle,
    });
    const clamped = clampItemToPolygonRoom(rawItem, vertices);
    items.push({ ...rawItem, x: clamped.x, z: clamped.z });
  }
  return items;
}

/**
 * Creates a new `RoomModelV2` from a `ROOM_TYPE_PRESETS` template, automatically placing it
 * adjacent to `overrides.existingRooms` with zero bounding-box overlap unless an explicit
 * `overrides.floorTransform` is provided.
 * @param {import('./enums.js').RoomTypeValue} roomType
 * @param {Object} [overrides]
 * @param {string} [overrides.id]
 * @param {string} [overrides.floorId]
 * @param {string} [overrides.name]
 * @param {number} [overrides.widthIn]
 * @param {number} [overrides.lengthIn]
 * @param {import('./enums.js').CeilingModeValue} [overrides.ceilingMode]
 * @param {number} [overrides.ceilingHIn]
 * @param {number} [overrides.kneeWallHIn]
 * @param {number} [overrides.slopeRunIn]
 * @param {FloorTransform2D} [overrides.floorTransform]
 * @param {ReadonlyArray<Pick<RoomModelV2, 'perimeter' | 'floorTransform'>>} [overrides.existingRooms]
 * @param {number} [overrides.placementGapIn]
 * @param {boolean} [overrides.includeStarterFurniture]
 * @param {ReadonlyArray<import('./furnitureCatalog.js').FurnitureItem>} [overrides.furniture]
 * @param {string} [overrides.wallColor]
 * @returns {RoomModelV2}
 */
export function createRoomFromPreset(roomType, overrides = {}) {
  const safeType = isValidRoomType(roomType) ? roomType : RoomType.CUSTOM;
  const preset = ROOM_TYPE_PRESETS[safeType];
  const widthIn = clamp(finiteOr(overrides.widthIn, preset.widthIn), 24, 1200);
  const lengthIn = clamp(finiteOr(overrides.lengthIn, preset.lengthIn), 24, 1200);
  const vertices = rectPerimeterVertices(widthIn, lengthIn);

  const ceilingMode = isValidCeilingMode(overrides.ceilingMode)
    ? overrides.ceilingMode
    : preset.ceilingMode;
  const ceilingHIn = clamp(finiteOr(overrides.ceilingHIn, preset.ceilingHIn), 48, 360);
  const ceilingProfile = sanitizeCeilingProfile(
    {
      mode: ceilingMode,
      ceilingHIn,
      kneeWallHIn: overrides.kneeWallHIn ?? preset.kneeWallHIn,
      slopeRunIn: overrides.slopeRunIn ?? preset.slopeRunIn,
      slopeWallId: preset.slopeWallId,
    },
    {
      mode: preset.ceilingMode,
      ceilingHIn: preset.ceilingHIn,
      kneeWallHIn: preset.kneeWallHIn,
      slopeRunIn: preset.slopeRunIn,
      slopeWallId: preset.slopeWallId,
    }
  );

  const customWallColor =
    typeof overrides.wallColor === 'string' ? sanitizeWallColor(overrides.wallColor, '') : null;
  const colors =
    customWallColor !== null
      ? {
          north: customWallColor,
          south: customWallColor,
          east: customWallColor,
          west: customWallColor,
        }
      : { ...preset.wallColors };

  const wallSegments = buildRectWallSegments(colors);
  const floorTransform = overrides.floorTransform
    ? sanitizeFloorTransform(overrides.floorTransform)
    : computeNonOverlappingRoomTransform(
        vertices,
        overrides.existingRooms ?? [],
        overrides.placementGapIn
      );

  const furniture = Array.isArray(overrides.furniture)
    ? sanitizeRoomFurnitureList(overrides.furniture, vertices)
    : overrides.includeStarterFurniture
      ? buildStarterFurnitureForPreset(preset, vertices)
      : [];

  const legacyRoomConfig = createRoomConfig({
    width: widthIn,
    length: lengthIn,
    ceilingH: ceilingProfile.ceilingHIn,
    kneeWallH: ceilingProfile.kneeWallHIn,
    slopeRun: ceilingProfile.slopeRunIn > 0 ? ceilingProfile.slopeRunIn : 54,
    northWallColor: colors.north,
    southWallColor: colors.south,
    eastWallColor: colors.east,
    westWallColor: colors.west,
  });

  return {
    id: sanitizeEntityId(overrides.id, generateEntityId('room')),
    floorId: sanitizeEntityId(overrides.floorId, DEFAULT_FLOOR_ID),
    name: stripControlChars(overrides.name, MAX_ROOM_NAME_LEN) || preset.label,
    roomType: safeType,
    floorTransform,
    perimeter: {
      vertices,
      isOrthogonalLocked: true,
    },
    ceilingProfile,
    wallSegments,
    floorFinish: { ...DEFAULT_FLOOR_FINISH_EXTRAS, ...preset.floorFinish },
    architecturalConfig: sanitizeRoomArchitecturalConfig(null),
    furniture,
    legacyRoomConfig,
  };
}

/**
 * Migrates a v1 single-room layout (JSON string or parsed `{ cfg, furniture, savedColors? }` object)
 * into a lossless `HouseModelV2`.
 * @param {string | { cfg?: Record<string, unknown>, furniture?: ReadonlyArray<unknown>, savedColors?: ReadonlyArray<string> }} v1SerializedLayout
 * @param {{ houseId?: string, houseName?: string, floorId?: string, roomId?: string, roomName?: string }} [options]
 * @returns {HouseModelV2}
 */
export function migrateV1LayoutToHouse(v1SerializedLayout, options = {}) {
  let cfg = createRoomConfig();
  /** @type {import('./furnitureCatalog.js').FurnitureItem[]} */
  let furniture = [];
  /** @type {string[]} */
  let savedColors = [];

  if (typeof v1SerializedLayout === 'string') {
    const parsed = parseAndValidateLayout(v1SerializedLayout);
    if (!parsed.ok) {
      throw new Error(parsed.error);
    }
    cfg = parsed.data.cfg;
    furniture = parsed.data.furniture;
    savedColors = parsed.data.savedColors;
  } else if (isPlainObject(v1SerializedLayout)) {
    const rawCfg = isPlainObject(v1SerializedLayout.cfg) ? v1SerializedLayout.cfg : undefined;
    cfg = createRoomConfig(rawCfg);
    const vertices = rectPerimeterVertices(cfg.width, cfg.length);
    furniture = sanitizeRoomFurnitureList(v1SerializedLayout.furniture, vertices);
    savedColors = sanitizeSavedColorsList(v1SerializedLayout.savedColors);
  }

  const floorId = sanitizeEntityId(options.floorId, DEFAULT_FLOOR_ID);
  const roomId = sanitizeEntityId(options.roomId, DEFAULT_ROOM_ID);
  const floor = createFloorLevel({
    id: floorId,
    name: 'Main Floor',
    levelIndex: 1,
    elevationIn: 0,
    defaultCeilingHeightIn: cfg.ceilingH,
    floorThicknessIn: DEFAULT_FLOOR_THICKNESS_IN,
    openings: [],
  });
  const room = legacyRoomConfigToRoomV2(cfg, furniture, {
    id: roomId,
    floorId,
    name: options.roomName || 'Main Room',
    roomType: RoomType.BEDROOM,
  });

  return {
    id: sanitizeEntityId(options.houseId, 'local-house'),
    name: sanitizeHouseName(options.houseName, DEFAULT_HOUSE_NAME),
    schemaVersion: HOUSE_ENVELOPE_VERSION_V2,
    floorOrder: [floorId],
    activeDefaultFloorId: floorId,
    floors: { [floorId]: floor },
    rooms: { [roomId]: room },
    savedColors,
  };
}

/**
 * JSON reviver that strips prototype-pollution keys during untrusted JSON parsing.
 * @param {string} key
 * @param {unknown} value
 * @returns {unknown}
 */
function safeJsonReviver(key, value) {
  if (FORBIDDEN_KEYS.has(key)) {
    return undefined;
  }
  return value;
}

/**
 * Serializes a `HouseModelV2` into a formatted version 2 JSON envelope string.
 * @param {HouseModelV2} house
 * @returns {string}
 */
export function serializeHouseEnvelopeV2(house) {
  const safeFloorOrder = (house.floorOrder ?? [])
    .map((id) => sanitizeEntityId(id, ''))
    .filter((id) => id.length > 0 && Boolean(house.floors?.[id]))
    .slice(0, MAX_FLOORS_PER_HOUSE);

  /** @type {Record<string, FloorLevel>} */
  const floors = {};
  for (const floorId of safeFloorOrder) {
    floors[floorId] = createFloorLevel({ ...house.floors[floorId], id: floorId });
  }

  /** @type {Record<string, RoomModelV2>} */
  const rooms = {};
  for (const [roomId, room] of Object.entries(house.rooms ?? {})) {
    const safeRoomId = sanitizeEntityId(room.id || roomId, '');
    if (!safeRoomId) {
      continue;
    }
    rooms[safeRoomId] = {
      ...room,
      id: safeRoomId,
      furniture: room.furniture.slice(0, MAX_FURNITURE_PER_ROOM),
    };
  }

  const activeDefaultFloorId = safeFloorOrder.includes(house.activeDefaultFloorId)
    ? house.activeDefaultFloorId
    : (safeFloorOrder[0] ?? DEFAULT_FLOOR_ID);

  const envelope = {
    version: HOUSE_ENVELOPE_VERSION_V2,
    house: {
      id: sanitizeEntityId(house.id, 'local-house'),
      name: sanitizeHouseName(house.name, DEFAULT_HOUSE_NAME),
      schemaVersion: HOUSE_ENVELOPE_VERSION_V2,
      floorOrder: safeFloorOrder,
      activeDefaultFloorId,
      floors,
      rooms,
      savedColors: sanitizeSavedColorsList(house.savedColors),
    },
  };
  return JSON.stringify(envelope, null, 2);
}

/**
 * Parses and sanitizes a Firestore `/houses/{houseId}/floors/{floorId}` document into a `FloorLevel`.
 * Returns `null` if `rawData` is not a plain object or `floorId` is invalid.
 * @param {string} floorId
 * @param {unknown} rawData
 * @returns {FloorLevel | null}
 */
export function parseFirestoreFloorDoc(floorId, rawData) {
  const safeId = sanitizeEntityId(floorId, '');
  if (!safeId || !isPlainObject(rawData)) {
    return null;
  }
  return createFloorLevel({
    id: safeId,
    name: typeof rawData.name === 'string' ? rawData.name : 'Main Floor',
    levelIndex: finiteOr(rawData.levelIndex, 1),
    elevationIn: finiteOr(rawData.elevationIn, 0),
    defaultCeilingHeightIn: finiteOr(rawData.defaultCeilingHeightIn, DEFAULT_CEILING_HEIGHT_IN),
    floorThicknessIn: finiteOr(rawData.floorThicknessIn, DEFAULT_FLOOR_THICKNESS_IN),
    openings: sanitizeWallOpeningLinks(rawData.openings),
  });
}

/**
 * Extracts a raw architectural config object from top-level room data or nested `ceilingProfile`.
 * @param {Record<string, unknown>} rawData
 * @returns {unknown}
 */
function extractRawArchitecturalConfig(rawData) {
  if (isPlainObject(rawData.architecturalConfig)) {
    return rawData.architecturalConfig;
  }
  if (isPlainObject(rawData.ceilingProfile)) {
    return rawData.ceilingProfile.architecturalConfig;
  }
  return null;
}

/**
 * Serializes a single `WallSegmentModel` into a Firestore-safe plain object.
 * @param {WallSegmentModel} seg
 * @returns {Record<string, unknown>}
 */
function serializeWallSegmentForCloud(seg) {
  const matId = seg.materialId ?? seg.materialRef ?? null;
  return {
    id: seg.id,
    wallId: seg.wallId,
    startVertexIdx: seg.startVertexIdx,
    endVertexIdx: seg.endVertexIdx,
    thicknessIn: seg.thicknessIn,
    finishColor: seg.finishColor,
    materialId: matId,
    materialRef: matId,
    isExterior: seg.isExterior,
    ...(Array.isArray(seg.features) && seg.features.length > 0
      ? { features: sanitizeWallFeatureList(seg.features) }
      : {}),
  };
}

/**
 * Serializes a nullable `FloorFinishModel` into a Firestore-safe plain object (`<= 10` keys).
 * @param {FloorFinishModel | null} floorFinish
 * @returns {Record<string, unknown> | null}
 */
function serializeFloorFinishForCloud(floorFinish) {
  if (!floorFinish) {
    return null;
  }
  const matId = floorFinish.materialId ?? floorFinish.materialRef ?? null;
  return {
    materialId: matId,
    materialRef: matId,
    baseColorHex: floorFinish.baseColorHex,
    roughness: floorFinish.roughness,
    ...(floorFinish.flooringKind ? { flooringKind: floorFinish.flooringKind } : {}),
    plankWidthIn: floorFinish.plankWidthIn ?? DEFAULT_FLOOR_FINISH_EXTRAS.plankWidthIn,
    tileWidthIn: floorFinish.tileWidthIn ?? DEFAULT_FLOOR_FINISH_EXTRAS.tileWidthIn,
    tileLengthIn: floorFinish.tileLengthIn ?? DEFAULT_FLOOR_FINISH_EXTRAS.tileLengthIn,
    groutColorHex: floorFinish.groutColorHex ?? DEFAULT_FLOOR_FINISH_EXTRAS.groutColorHex,
    layAngleDeg: floorFinish.layAngleDeg ?? DEFAULT_FLOOR_FINISH_EXTRAS.layAngleDeg,
  };
}

/**
 * Parses and sanitizes a Firestore `/houses/{houseId}/rooms/{roomId}` document (v2 or legacy Phase 2)
 * into a typed `RoomModelV2`. Returns `null` if `rawData` is not a plain object or `roomId` is invalid.
 * @param {string} roomId
 * @param {unknown} rawData
 * @returns {RoomModelV2 | null}
 */
export function parseFirestoreRoomV2Doc(roomId, rawData) {
  const safeId = sanitizeEntityId(roomId, '');
  if (!safeId || !isPlainObject(rawData)) {
    return null;
  }

  const floorId = sanitizeEntityId(rawData.floorId, DEFAULT_FLOOR_ID);
  const roomType = isValidRoomType(rawData.roomType) ? rawData.roomType : RoomType.BEDROOM;
  const preset = ROOM_TYPE_PRESETS[roomType];
  const name = stripControlChars(rawData.name, MAX_ROOM_NAME_LEN) || preset.label;

  const hasLegacy = isPlainObject(rawData.legacyRoomConfig);
  const legacyRoomConfig = hasLegacy
    ? createRoomConfig(/** @type {Record<string, unknown>} */ (rawData.legacyRoomConfig))
    : createRoomConfig({
        width: preset.widthIn,
        length: preset.lengthIn,
        ceilingH: preset.ceilingHIn,
        kneeWallH: preset.kneeWallHIn,
        slopeRun: preset.slopeRunIn > 0 ? preset.slopeRunIn : 54,
        northWallColor: preset.wallColors.north,
        southWallColor: preset.wallColors.south,
        eastWallColor: preset.wallColors.east,
        westWallColor: preset.wallColors.west,
      });

  const perimeter = isPlainObject(rawData.perimeter)
    ? sanitizeRoomPerimeter(rawData.perimeter, legacyRoomConfig.width, legacyRoomConfig.length)
    : {
        vertices: rectPerimeterVertices(legacyRoomConfig.width, legacyRoomConfig.length),
        isOrthogonalLocked: true,
      };

  const legacyIsFlat = legacyRoomConfig.kneeWallH >= legacyRoomConfig.ceilingH;
  const ceilingProfile = sanitizeCeilingProfile(rawData.ceilingProfile, {
    mode: hasLegacy
      ? legacyIsFlat
        ? CeilingMode.FLAT
        : CeilingMode.KNEE_WALL_SLOPE
      : preset.ceilingMode,
    ceilingHIn: legacyRoomConfig.ceilingH,
    kneeWallHIn: legacyRoomConfig.kneeWallH,
    slopeRunIn: legacyRoomConfig.slopeRun,
    slopeWallId: legacyIsFlat ? null : WallId.SOUTH,
  });

  const wallSegments = sanitizeWallSegments(rawData.wallSegments, perimeter.vertices, {
    north: legacyRoomConfig.northWallColor,
    south: legacyRoomConfig.southWallColor,
    east: legacyRoomConfig.eastWallColor,
    west: legacyRoomConfig.westWallColor,
  });

  const floorFinish =
    rawData.floorFinish === null
      ? null
      : isPlainObject(rawData.floorFinish)
        ? sanitizeFloorFinish(rawData.floorFinish)
        : { ...DEFAULT_FLOOR_FINISH_EXTRAS, ...preset.floorFinish };

  const architecturalConfig = sanitizeRoomArchitecturalConfig(
    extractRawArchitecturalConfig(rawData)
  );

  const furniture = sanitizeRoomFurnitureList(rawData.furniture, perimeter.vertices);

  return {
    id: safeId,
    floorId,
    name,
    roomType,
    floorTransform: sanitizeFloorTransform(rawData.floorTransform),
    perimeter,
    ceilingProfile,
    wallSegments,
    floorFinish,
    architecturalConfig,
    furniture,
    legacyRoomConfig,
  };
}

/**
 * Sanitizes floors and floor ordering from an untrusted v2 house object.
 * @param {Record<string, unknown>} rawHouse
 * @returns {{ floors: Record<string, FloorLevel>, floorOrder: string[], activeDefaultFloorId: string }}
 */
function parseHouseV2Floors(rawHouse) {
  const rawFloors = isPlainObject(rawHouse.floors) ? rawHouse.floors : {};
  /** @type {Record<string, FloorLevel>} */
  const floors = {};
  for (const [key, value] of Object.entries(rawFloors)) {
    if (Object.keys(floors).length >= MAX_FLOORS_PER_HOUSE) {
      break;
    }
    const parsedFloor = parseFirestoreFloorDoc(key, value);
    if (parsedFloor) {
      floors[parsedFloor.id] = parsedFloor;
    }
  }
  if (Object.keys(floors).length === 0) {
    floors[DEFAULT_FLOOR_ID] = createFloorLevel({ id: DEFAULT_FLOOR_ID, name: 'Main Floor' });
  }

  const rawFloorOrder = Array.isArray(rawHouse.floorOrder) ? rawHouse.floorOrder : [];
  /** @type {string[]} */
  const floorOrder = [];
  for (const id of [...rawFloorOrder, ...Object.keys(floors)]) {
    if (
      typeof id === 'string' &&
      floors[id] &&
      !floorOrder.includes(id) &&
      floorOrder.length < MAX_FLOORS_PER_HOUSE
    ) {
      floorOrder.push(id);
    }
  }

  const fallbackFloorId = floorOrder[0] ?? DEFAULT_FLOOR_ID;
  const activeDefaultFloorId =
    typeof rawHouse.activeDefaultFloorId === 'string' && floors[rawHouse.activeDefaultFloorId]
      ? rawHouse.activeDefaultFloorId
      : fallbackFloorId;
  return { floors, floorOrder, activeDefaultFloorId };
}

/**
 * Sanitizes rooms from an untrusted v2 house object, ensuring at least one room exists.
 * @param {Record<string, unknown>} rawHouse
 * @param {Record<string, FloorLevel>} floors
 * @param {string} fallbackFloorId
 * @returns {Record<string, RoomModelV2>}
 */
function parseHouseV2Rooms(rawHouse, floors, fallbackFloorId) {
  const rawRooms = isPlainObject(rawHouse.rooms) ? rawHouse.rooms : {};
  /** @type {Record<string, RoomModelV2>} */
  const rooms = {};
  for (const [key, value] of Object.entries(rawRooms)) {
    const parsedRoom = parseFirestoreRoomV2Doc(key, value);
    if (!parsedRoom) {
      continue;
    }
    if (!floors[parsedRoom.floorId]) {
      parsedRoom.floorId = fallbackFloorId;
    }
    rooms[parsedRoom.id] = parsedRoom;
  }
  if (Object.keys(rooms).length === 0) {
    const defaultRoom = createRoomFromPreset(RoomType.BEDROOM, {
      id: DEFAULT_ROOM_ID,
      floorId: fallbackFloorId,
      name: 'Main Room',
    });
    rooms[defaultRoom.id] = defaultRoom;
  }
  return rooms;
}

/**
 * Deserializes and validates a raw JSON string, auto-detecting `version: 2` whole-house envelopes
 * vs `version: 1` single-room layout files so legacy `.json` exports load 100% intact.
 * @param {string} rawJson
 * @returns {HouseEnvelopeParseResult}
 */
export function deserializeHouseEnvelope(rawJson) {
  if (typeof rawJson !== 'string' || rawJson.length === 0) {
    return { ok: false, error: 'House layout file is empty.' };
  }
  if (new TextEncoder().encode(rawJson).byteLength > MAX_HOUSE_IMPORT_BYTES) {
    return { ok: false, error: 'House layout file exceeds the 4 MB size limit.' };
  }

  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(rawJson, safeJsonReviver);
  } catch {
    return { ok: false, error: 'Invalid JSON syntax in house layout file.' };
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, error: 'House layout file must contain a JSON object.' };
  }

  const isV2 = parsed.version === HOUSE_ENVELOPE_VERSION_V2 || isPlainObject(parsed.house);
  if (!isV2) {
    const v1Result = parseAndValidateLayout(rawJson);
    if (!v1Result.ok) {
      return { ok: false, error: v1Result.error };
    }
    return {
      ok: true,
      sourceVersion: HOUSE_ENVELOPE_VERSION_V1,
      house: migrateV1LayoutToHouse({
        cfg: /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (v1Result.data.cfg)),
        furniture: v1Result.data.furniture,
        savedColors: v1Result.data.savedColors,
      }),
    };
  }

  const rawHouse = isPlainObject(parsed.house) ? parsed.house : parsed;
  const { floors, floorOrder, activeDefaultFloorId } = parseHouseV2Floors(rawHouse);
  const rooms = parseHouseV2Rooms(rawHouse, floors, activeDefaultFloorId);

  return {
    ok: true,
    sourceVersion: HOUSE_ENVELOPE_VERSION_V2,
    house: {
      id: sanitizeEntityId(rawHouse.id, 'local-house'),
      name: sanitizeHouseName(rawHouse.name, DEFAULT_HOUSE_NAME),
      schemaVersion: HOUSE_ENVELOPE_VERSION_V2,
      floorOrder,
      activeDefaultFloorId,
      floors,
      rooms,
      savedColors: sanitizeSavedColorsList(rawHouse.savedColors),
    },
  };
}

/**
 * Builds the exact Firestore `/houses/{houseId}/floors/{floorId}` write payload strictly matching
 * `firestore.rules` `isValidFloor` (`hasOnly` keys and `<= 64` openings cap, zero `undefined`).
 * @param {FloorLevel} floor
 * @param {unknown} serverTimestampValue
 * @param {boolean} [includeCreatedAt=true]
 * @returns {Record<string, unknown>}
 */
export function buildFirestoreFloorPayload(floor, serverTimestampValue, includeCreatedAt = true) {
  const sanitized = createFloorLevel(floor);
  /** @type {Record<string, unknown>} */
  const payload = {
    name: sanitized.name,
    levelIndex: sanitized.levelIndex,
    elevationIn: sanitized.elevationIn,
    defaultCeilingHeightIn: sanitized.defaultCeilingHeightIn,
    floorThicknessIn: sanitized.floorThicknessIn,
    openings: sanitized.openings.slice(0, MAX_OPENINGS_PER_FLOOR).map((link) => ({
      id: link.id,
      sideA: {
        roomId: link.sideA.roomId,
        wallId: link.sideA.wallId,
        featureId: link.sideA.featureId,
        offsetIn: link.sideA.offsetIn,
        widthIn: link.sideA.widthIn,
      },
      sideB: {
        roomId: link.sideB.roomId,
        wallId: link.sideB.wallId,
        featureId: link.sideB.featureId,
        offsetIn: link.sideB.offsetIn,
        widthIn: link.sideB.widthIn,
      },
      sharedWallThicknessIn: link.sharedWallThicknessIn,
    })),
    updatedAt: serverTimestampValue,
  };
  if (includeCreatedAt) {
    payload.createdAt = serverTimestampValue;
  }
  return payload;
}

/**
 * Determines whether every edge of a polygon is axis-aligned (orthogonal) within epsilon.
 * @param {ReadonlyArray<Vertex2D>} vertices
 * @returns {boolean}
 */
export function isOrthogonalPolygon(vertices) {
  if (!Array.isArray(vertices) || vertices.length < 3) {
    return true;
  }
  const n = vertices.length;
  for (let i = 0; i < n; i += 1) {
    const a = vertices[i];
    const b = vertices[(i + 1) % n];
    const dx = Math.abs(b.xIn - a.xIn);
    const dz = Math.abs(b.zIn - a.zIn);
    if (dx > 0.25 && dz > 0.25) {
      return false;
    }
  }
  return true;
}

/**
 * Rebuilds `wallSegments` for an N-gon perimeter (`wall-0..wall-(N-1)`), preserving existing
 * wall finish colors, material IDs, thickness, and exterior flags where possible.
 * @param {ReadonlyArray<Vertex2D>} vertices
 * @param {ReadonlyArray<WallSegmentModel>} existingSegments
 * @returns {WallSegmentModel[]}
 */
export function rebuildNGonWallSegments(vertices, existingSegments) {
  const count = Math.min(vertices.length, MAX_WALL_SEGMENTS_PER_ROOM);
  /** @type {Map<string, WallSegmentModel>} */
  const byWallId = new Map();
  for (const seg of existingSegments ?? []) {
    byWallId.set(seg.wallId, seg);
  }
  /** @type {WallSegmentModel[]} */
  const segments = [];
  for (let i = 0; i < count; i += 1) {
    const wallId = `wall-${i}`;
    const prev = byWallId.get(wallId) ?? existingSegments?.[i] ?? null;
    segments.push({
      id: wallId,
      wallId,
      startVertexIdx: i,
      endVertexIdx: (i + 1) % vertices.length,
      thicknessIn: prev ? prev.thicknessIn : DEFAULT_SHARED_WALL_THICKNESS_IN,
      finishColor: prev ? prev.finishColor : '',
      materialId: prev ? prev.materialId : null,
      materialRef: prev ? (prev.materialRef ?? prev.materialId) : null,
      isExterior: prev ? prev.isExterior : false,
      ...(prev && Array.isArray(prev.features) ? { features: [...prev.features] } : {}),
    });
  }
  return segments;
}

/**
 * Builds the exact Firestore `/houses/{houseId}/rooms/{roomId}` v2 write payload strictly matching
 * `firestore.rules` `isValidRoom` (`hasOnly` keys, `<= 32` map-key limits, `<= 24` wallSegments,
 * `<= 200` furniture, zero `undefined`).
 * @param {RoomModelV2} room
 * @param {string} uid
 * @param {unknown} serverTimestampValue
 * @param {boolean} [includeCreatedAt=true]
 * @returns {Record<string, unknown>}
 */
export function buildFirestoreRoomV2Payload(
  room,
  uid,
  serverTimestampValue,
  includeCreatedAt = true
) {
  const safeUid = stripControlChars(uid, 128);
  if (!safeUid) {
    throw new Error('A valid authenticated uid is required to build a Firestore room payload.');
  }

  const floorId = sanitizeEntityId(room.floorId, DEFAULT_FLOOR_ID);
  const roomType = isValidRoomType(room.roomType) ? room.roomType : RoomType.CUSTOM;
  const name = stripControlChars(room.name, MAX_ROOM_NAME_LEN) || ROOM_TYPE_PRESETS[roomType].label;
  const floorTransform = sanitizeFloorTransform(room.floorTransform);
  const legacyCfg = roomV2ToLegacyRoomConfig(room);
  const perimeter = sanitizeRoomPerimeter(room.perimeter, legacyCfg.width, legacyCfg.length);
  const ceilingProfile = sanitizeCeilingProfile(room.ceilingProfile);
  const wallSegments = sanitizeWallSegments(room.wallSegments, perimeter.vertices, {
    north: legacyCfg.northWallColor,
    south: legacyCfg.southWallColor,
    east: legacyCfg.eastWallColor,
    west: legacyCfg.westWallColor,
  });
  const floorFinish = room.floorFinish === null ? null : sanitizeFloorFinish(room.floorFinish);
  const architecturalConfig = sanitizeRoomArchitecturalConfig(room.architecturalConfig);
  const { legacyRoomConfig, furniture } = serializeRoomForCloud(
    legacyCfg,
    (room.furniture ?? []).slice(0, MAX_FURNITURE_PER_ROOM)
  );

  /** @type {Record<string, unknown>} */
  const payload = {
    floorId,
    name,
    roomType,
    floorTransform: {
      originXIn: floorTransform.originXIn,
      originZIn: floorTransform.originZIn,
      rotationDeg: floorTransform.rotationDeg,
    },
    perimeter: {
      vertices: perimeter.vertices.map((v) => ({ xIn: v.xIn, zIn: v.zIn })),
      isOrthogonalLocked: perimeter.isOrthogonalLocked,
    },
    ceilingProfile: {
      mode: ceilingProfile.mode,
      ceilingHIn: ceilingProfile.ceilingHIn,
      kneeWallHIn: ceilingProfile.kneeWallHIn,
      slopeRunIn: ceilingProfile.slopeRunIn,
      slopeWallId: ceilingProfile.slopeWallId,
      architecturalConfig,
    },
    wallSegments: wallSegments
      .slice(0, MAX_WALL_SEGMENTS_PER_ROOM)
      .map(serializeWallSegmentForCloud),
    floorFinish: serializeFloorFinishForCloud(floorFinish),
    furniture,
    legacyRoomConfig,
    updatedByUid: safeUid,
    updatedAt: serverTimestampValue,
  };
  if (includeCreatedAt) {
    payload.createdAt = serverTimestampValue;
  }
  return payload;
}
