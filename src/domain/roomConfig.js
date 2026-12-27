import { DoorHinge, DoorSwingDirection, WallId } from './enums.js';
import { clamp } from './geometryMath.js';

/**
 * @typedef {Object} RoomConfig
 * @property {number} width
 * @property {number} length
 * @property {number} ceilingH
 * @property {number} kneeWallH
 * @property {number} slopeRun
 * @property {number} winWidth
 * @property {number} winHeight
 * @property {number} winSill
 * @property {number} winFromEast
 * @property {number} radHeight
 * @property {number} radDepth
 * @property {number} doorWidth
 * @property {number} doorHeight
 * @property {number} doorFromSouth
 * @property {import('./enums.js').DoorHingeValue} doorHinge
 * @property {import('./enums.js').DoorSwingDirectionValue} doorSwing
 * @property {number} gbWidth
 * @property {number} gbHeight
 * @property {number} gbSill
 * @property {number} gbFromSouth
 * @property {number} closetGapFromGB
 * @property {number} closetWidth
 * @property {number} closetHeight
 * @property {import('./enums.js').DoorHingeValue} closetHinge
 * @property {import('./enums.js').DoorSwingDirectionValue} closetSwing
 * @property {number} bookcaseGapFromCloset
 * @property {number} bookcaseWidth
 * @property {number} bookcaseHeight
 * @property {number} bookcaseSill
 * @property {number} bookcaseDepth
 * @property {string} northWallColor
 * @property {string} southWallColor
 * @property {string} eastWallColor
 * @property {string} westWallColor
 */

/**
 * @typedef {keyof RoomConfig} RoomConfigKey
 */

/**
 * @typedef {'width' | 'length' | 'ceilingH' | 'kneeWallH' | 'slopeRun'
 *   | 'winWidth' | 'winHeight' | 'winSill' | 'winFromEast' | 'radHeight' | 'radDepth'
 *   | 'doorWidth' | 'doorHeight' | 'doorFromSouth'
 *   | 'gbWidth' | 'gbHeight' | 'gbSill' | 'gbFromSouth'
 *   | 'closetGapFromGB' | 'closetWidth' | 'closetHeight'
 *   | 'bookcaseGapFromCloset' | 'bookcaseWidth' | 'bookcaseHeight' | 'bookcaseSill' | 'bookcaseDepth'
 * } NumericRoomConfigKey
 */

/**
 * @typedef {Object} SliderSpec
 * @property {NumericRoomConfigKey} key
 * @property {string} label
 * @property {number} min
 * @property {number} max
 * @property {number} step
 */

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const VALID_HINGES = new Set(Object.values(DoorHinge));
const VALID_SWINGS = new Set(Object.values(DoorSwingDirection));

/** @type {Readonly<RoomConfig>} */
export const DEFAULT_ROOM_CONFIG = Object.freeze({
  width: 108, // 9 ft
  length: 168, // 14 ft
  ceilingH: 96, // 8 ft
  kneeWallH: 60, // 5 ft on West (X=0) wall
  slopeRun: 54, // ~4.5 ft horizontal slope run from West wall
  // North Exterior Wall (Z=0)
  winWidth: 24,
  winHeight: 48,
  winSill: 28,
  winFromEast: 12,
  radHeight: 9,
  radDepth: 3.5,
  // East Door Wall (X=width)
  doorWidth: 30,
  doorHeight: 80,
  doorFromSouth: 4,
  doorHinge: DoorHinge.RIGHT,
  doorSwing: DoorSwingDirection.INWARD,
  // West Bookcase/Closet Wall (X=0)
  gbWidth: 12,
  gbHeight: 24,
  gbSill: 34,
  gbFromSouth: 6,
  closetGapFromGB: 12,
  closetWidth: 30,
  closetHeight: 56,
  closetHinge: DoorHinge.RIGHT,
  closetSwing: DoorSwingDirection.INWARD,
  bookcaseGapFromCloset: 12,
  bookcaseWidth: 48,
  bookcaseHeight: 48,
  bookcaseSill: 8,
  bookcaseDepth: 10,
  // Wall Finishes (empty string = natural knotty pine texture)
  northWallColor: '',
  southWallColor: '#f1ede6',
  eastWallColor: '',
  westWallColor: '',
});

/** @type {Readonly<Record<NumericRoomConfigKey, { min: number, max: number }>>} */
export const ROOM_CONFIG_BOUNDS = Object.freeze({
  width: { min: 84, max: 160 },
  length: { min: 120, max: 220 },
  ceilingH: { min: 80, max: 120 },
  kneeWallH: { min: 42, max: 84 },
  slopeRun: { min: 18, max: 96 },
  winWidth: { min: 16, max: 60 },
  winHeight: { min: 24, max: 60 },
  winSill: { min: 16, max: 48 },
  winFromEast: { min: 2, max: 48 },
  radHeight: { min: 4, max: 24 },
  radDepth: { min: 1, max: 12 },
  doorWidth: { min: 24, max: 36 },
  doorHeight: { min: 66, max: 96 },
  doorFromSouth: { min: 2, max: 48 },
  gbWidth: { min: 8, max: 24 },
  gbHeight: { min: 12, max: 48 },
  gbSill: { min: 12, max: 60 },
  gbFromSouth: { min: 2, max: 36 },
  closetGapFromGB: { min: 0, max: 48 },
  closetWidth: { min: 20, max: 42 },
  closetHeight: { min: 36, max: 84 },
  bookcaseGapFromCloset: { min: 0, max: 48 },
  bookcaseWidth: { min: 24, max: 72 },
  bookcaseHeight: { min: 24, max: 60 },
  bookcaseSill: { min: 0, max: 20 },
  bookcaseDepth: { min: 4, max: 24 },
});

/** @type {ReadonlyArray<SliderSpec>} */
export const ROOM_SLIDER_SPECS = Object.freeze([
  { key: 'width', label: 'Room Width (X, East-West)', ...ROOM_CONFIG_BOUNDS.width, step: 1 },
  {
    key: 'length',
    label: 'Room Length (Z, North-South)',
    ...ROOM_CONFIG_BOUNDS.length,
    step: 1,
  },
  { key: 'ceilingH', label: 'Full Ceiling Height', ...ROOM_CONFIG_BOUNDS.ceilingH, step: 1 },
  {
    key: 'kneeWallH',
    label: 'Knee Wall Height (Bookcase)',
    ...ROOM_CONFIG_BOUNDS.kneeWallH,
    step: 1,
  },
  { key: 'slopeRun', label: 'Slope Horizontal Run', ...ROOM_CONFIG_BOUNDS.slopeRun, step: 1 },
]);

/** @type {ReadonlyArray<SliderSpec>} */
export const FEATURE_SLIDER_SPECS = Object.freeze([
  { key: 'winWidth', label: 'North Window Width', ...ROOM_CONFIG_BOUNDS.winWidth, step: 1 },
  { key: 'winHeight', label: 'North Window Height', ...ROOM_CONFIG_BOUNDS.winHeight, step: 1 },
  { key: 'winSill', label: 'North Window Sill Height', ...ROOM_CONFIG_BOUNDS.winSill, step: 1 },
  {
    key: 'winFromEast',
    label: 'North Window from East',
    ...ROOM_CONFIG_BOUNDS.winFromEast,
    step: 1,
  },
  { key: 'doorWidth', label: 'Entry Door Width', ...ROOM_CONFIG_BOUNDS.doorWidth, step: 1 },
  {
    key: 'doorFromSouth',
    label: 'Entry Door from South',
    ...ROOM_CONFIG_BOUNDS.doorFromSouth,
    step: 1,
  },
  { key: 'gbWidth', label: 'Glass Block Width', ...ROOM_CONFIG_BOUNDS.gbWidth, step: 1 },
  {
    key: 'gbFromSouth',
    label: 'Glass Block from South',
    ...ROOM_CONFIG_BOUNDS.gbFromSouth,
    step: 1,
  },
  { key: 'closetWidth', label: 'Closet Door Width', ...ROOM_CONFIG_BOUNDS.closetWidth, step: 1 },
  { key: 'bookcaseWidth', label: 'Bookcase Width', ...ROOM_CONFIG_BOUNDS.bookcaseWidth, step: 1 },
  {
    key: 'bookcaseHeight',
    label: 'Bookcase Height',
    ...ROOM_CONFIG_BOUNDS.bookcaseHeight,
    step: 1,
  },
  {
    key: 'bookcaseSill',
    label: 'Bookcase Bottom Height',
    ...ROOM_CONFIG_BOUNDS.bookcaseSill,
    step: 1,
  },
]);

/** @type {ReadonlyArray<RoomConfigKey>} */
const CONFIG_KEYS = /** @type {RoomConfigKey[]} */ (Object.keys(DEFAULT_ROOM_CONFIG));

const HINGE_KEYS = new Set(['doorHinge', 'closetHinge']);
const SWING_KEYS = new Set(['doorSwing', 'closetSwing']);
const WALL_COLOR_KEYS = new Set([
  'northWallColor',
  'southWallColor',
  'eastWallColor',
  'westWallColor',
]);

/**
 * Maps a WallId enum value to its corresponding RoomConfig color key.
 * @param {import('./enums.js').WallIdValue} wallId
 * @returns {'northWallColor' | 'southWallColor' | 'eastWallColor' | 'westWallColor'}
 */
export function wallColorKeyFor(wallId) {
  switch (wallId) {
    case WallId.NORTH:
      return 'northWallColor';
    case WallId.SOUTH:
      return 'southWallColor';
    case WallId.EAST:
      return 'eastWallColor';
    case WallId.WEST:
      return 'westWallColor';
  }
}

/**
 * Checks whether a key is an allow-listed RoomConfig property.
 * @param {string} key
 * @returns {key is RoomConfigKey}
 */
export function isRoomConfigKey(key) {
  return Object.prototype.hasOwnProperty.call(DEFAULT_ROOM_CONFIG, key);
}

/**
 * Validates and clamps a single numeric RoomConfig property value.
 * Falls back to the default value when input is not a finite number.
 * @param {NumericRoomConfigKey} key
 * @param {unknown} value
 * @returns {number}
 */
export function clampRoomConfigValue(key, value) {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) {
    return DEFAULT_ROOM_CONFIG[key];
  }
  const bounds = ROOM_CONFIG_BOUNDS[key];
  return clamp(num, bounds.min, bounds.max);
}

/**
 * Validates and sanitizes a wall finish color (`''` for natural pine or `#rrggbb`).
 * @param {unknown} value
 * @param {string} fallback
 * @returns {string}
 */
export function sanitizeWallColor(value, fallback) {
  if (typeof value !== 'string') {
    return fallback;
  }
  const trimmed = value.trim();
  if (trimmed === '') {
    return '';
  }
  return HEX_COLOR_PATTERN.test(trimmed) ? trimmed.toLowerCase() : fallback;
}

/**
 * Validates and sanitizes any allow-listed RoomConfig property value.
 * @template {RoomConfigKey} K
 * @param {K} key
 * @param {unknown} value
 * @returns {RoomConfig[K]}
 */
export function sanitizeRoomConfigValue(key, value) {
  if (HINGE_KEYS.has(key)) {
    const candidate =
      typeof value === 'string' &&
      VALID_HINGES.has(/** @type {import('./enums.js').DoorHingeValue} */ (value))
        ? value
        : DEFAULT_ROOM_CONFIG[key];
    return /** @type {RoomConfig[K]} */ (candidate);
  }
  if (SWING_KEYS.has(key)) {
    const candidate =
      typeof value === 'string' &&
      VALID_SWINGS.has(/** @type {import('./enums.js').DoorSwingDirectionValue} */ (value))
        ? value
        : DEFAULT_ROOM_CONFIG[key];
    return /** @type {RoomConfig[K]} */ (candidate);
  }
  if (WALL_COLOR_KEYS.has(key)) {
    return /** @type {RoomConfig[K]} */ (
      sanitizeWallColor(value, /** @type {string} */ (DEFAULT_ROOM_CONFIG[key]))
    );
  }
  return /** @type {RoomConfig[K]} */ (
    clampRoomConfigValue(/** @type {NumericRoomConfigKey} */ (key), value)
  );
}

/**
 * Enforces cross-field geometric invariants on a RoomConfig in place.
 * Ensures knee wall, slope run, closet door, and north window remain valid
 * relative to overall room dimensions.
 * @param {RoomConfig} config
 * @returns {RoomConfig}
 */
export function normalizeRoomConfigInvariants(config) {
  config.kneeWallH = Math.min(config.kneeWallH, config.ceilingH);
  config.slopeRun = Math.min(config.slopeRun, Math.max(1, config.width - 4));
  config.closetHeight = Math.min(config.closetHeight, Math.max(1, config.kneeWallH - 2));
  if (config.winSill + config.winHeight > config.ceilingH) {
    config.winHeight = Math.max(1, config.ceilingH - config.winSill);
  }
  return config;
}

/**
 * Creates a sanitized RoomConfig object from optional overrides.
 * Ignores unknown or prototype-polluting keys and enforces cross-field invariants.
 * @param {Record<string, unknown>} [overrides]
 * @returns {RoomConfig}
 */
export function createRoomConfig(overrides) {
  /** @type {RoomConfig} */
  const config = { ...DEFAULT_ROOM_CONFIG };
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) {
    return normalizeRoomConfigInvariants(config);
  }

  /** @type {Record<string, unknown>} */
  const mutableConfig = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (config));
  for (const key of CONFIG_KEYS) {
    if (Object.prototype.hasOwnProperty.call(overrides, key)) {
      mutableConfig[key] = sanitizeRoomConfigValue(key, overrides[key]);
    }
  }
  return normalizeRoomConfigInvariants(config);
}
