import { DrawerLayoutPreset, DrawerSizeProfile, FurnitureType } from './enums.js';
import { clamp, normalizeAngleDeg } from './geometryMath.js';

/**
 * @typedef {Object} DrawerConfig
 * @property {import('./enums.js').DrawerLayoutPresetValue} layout
 * @property {import('./enums.js').DrawerSizeProfileValue} sizeProfile
 * @property {number} rows
 * @property {number} cols
 */

/**
 * @typedef {Object} FurnitureCatalogItem
 * @property {import('./enums.js').FurnitureTypeValue} type
 * @property {string} name
 * @property {number} w
 * @property {number} d
 * @property {number} h
 * @property {string} color
 * @property {string} icon
 */

/**
 * @typedef {Object} FurnitureItem
 * @property {string} id
 * @property {import('./enums.js').FurnitureTypeValue} type
 * @property {string} name
 * @property {number} w
 * @property {number} d
 * @property {number} h
 * @property {string} color
 * @property {number} x
 * @property {number} z
 * @property {number} angle
 * @property {DrawerConfig} [drawerConfig]
 */

/** @type {ReadonlyArray<FurnitureCatalogItem>} */
export const FURNITURE_CATALOG = Object.freeze([
  {
    type: FurnitureType.HOUSE_BED,
    name: 'Pink House Bed',
    w: 42,
    d: 78,
    h: 62,
    color: '#e8b0b8',
    icon: '🛏️',
  },
  {
    type: FurnitureType.TWIN_BED,
    name: 'Twin Bed',
    w: 40,
    d: 76,
    h: 36,
    color: '#93c5fd',
    icon: '🛌',
  },
  {
    type: FurnitureType.FULL_BED,
    name: 'Full Bed',
    w: 54,
    d: 76,
    h: 38,
    color: '#c4b5fd',
    icon: '🛏️',
  },
  {
    type: FurnitureType.DRESSER_3,
    name: '3-Drawer Dresser',
    w: 34,
    d: 18,
    h: 32,
    color: '#f3f4f6',
    icon: '🗄️',
  },
  {
    type: FurnitureType.DRESSER_TALL,
    name: 'Tall Dresser',
    w: 30,
    d: 18,
    h: 48,
    color: '#e5e7eb',
    icon: '🚪',
  },
  {
    type: FurnitureType.DESK,
    name: 'Kids Desk & Chair',
    w: 36,
    d: 20,
    h: 28,
    color: '#fde68a',
    icon: '📚',
  },
  {
    type: FurnitureType.ACTIVITY_TABLE,
    name: 'Activity Table',
    w: 22,
    d: 18,
    h: 19,
    color: '#ec4899',
    icon: '🎨',
  },
  {
    type: FurnitureType.TOY_CHEST,
    name: 'Toy Chest / Cube',
    w: 30,
    d: 16,
    h: 20,
    color: '#a7f3d0',
    icon: '🧸',
  },
  {
    type: FurnitureType.LAMP,
    name: 'Floor Lamp',
    w: 14,
    d: 14,
    h: 58,
    color: '#fff7ed',
    icon: '💡',
  },
  {
    type: FurnitureType.NIGHTSTAND,
    name: 'Nightstand',
    w: 18,
    d: 16,
    h: 22,
    color: '#f9fafb',
    icon: '🪑',
  },
  {
    type: FurnitureType.RUG,
    name: 'Area Rug',
    w: 60,
    d: 84,
    h: 0.6,
    color: '#fbcfe8',
    icon: '🧶',
  },
  {
    type: FurnitureType.BEANBAG,
    name: 'Beanbag / Chair',
    w: 28,
    d: 28,
    h: 24,
    color: '#f472b6',
    icon: '🛋️',
  },
]);

export const DIMENSION_LIMITS = Object.freeze({
  w: Object.freeze({ min: 4, max: 140 }),
  d: Object.freeze({ min: 4, max: 160 }),
  h: Object.freeze({ min: 0.5, max: 96 }),
});

export const MAX_ITEM_NAME_LENGTH = 60;

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const VALID_FURNITURE_TYPES = new Set(Object.values(FurnitureType));
const VALID_DRAWER_LAYOUTS = new Set(Object.values(DrawerLayoutPreset));
const VALID_DRAWER_SIZE_PROFILES = new Set(Object.values(DrawerSizeProfile));
/** @type {Set<string>} */
const DRAWER_TYPES = new Set([
  FurnitureType.DRESSER_3,
  FurnitureType.DRESSER_TALL,
  FurnitureType.NIGHTSTAND,
]);

/**
 * Returns true if the furniture type supports configurable drawer layouts and sizes.
 * @param {string} type
 * @returns {boolean}
 */
export function isDrawerFurnitureType(type) {
  return DRAWER_TYPES.has(type);
}

/**
 * Creates default drawer layout and size settings for a drawer furniture type.
 * @param {import('./enums.js').FurnitureTypeValue} type
 * @returns {DrawerConfig}
 */
export function createDefaultDrawerConfig(type) {
  if (type === FurnitureType.DRESSER_TALL) {
    return {
      layout: DrawerLayoutPreset.STACKED,
      sizeProfile: DrawerSizeProfile.GRADUATED,
      rows: 5,
      cols: 1,
    };
  }
  if (type === FurnitureType.NIGHTSTAND) {
    return {
      layout: DrawerLayoutPreset.STACKED,
      sizeProfile: DrawerSizeProfile.UNIFORM,
      rows: 2,
      cols: 1,
    };
  }
  return {
    layout: DrawerLayoutPreset.STACKED,
    sizeProfile: DrawerSizeProfile.UNIFORM,
    rows: 3,
    cols: 1,
  };
}

/**
 * Validates and sanitizes drawer configuration for a dresser/nightstand item.
 * @param {unknown} raw
 * @param {import('./enums.js').FurnitureTypeValue} type
 * @returns {DrawerConfig}
 */
export function sanitizeDrawerConfig(raw, type) {
  const defaults = createDefaultDrawerConfig(type);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return defaults;
  }
  const obj = /** @type {Record<string, unknown>} */ (raw);
  const layout =
    typeof obj.layout === 'string' &&
    VALID_DRAWER_LAYOUTS.has(
      /** @type {import('./enums.js').DrawerLayoutPresetValue} */ (obj.layout)
    )
      ? /** @type {import('./enums.js').DrawerLayoutPresetValue} */ (obj.layout)
      : defaults.layout;
  const sizeProfile =
    typeof obj.sizeProfile === 'string' &&
    VALID_DRAWER_SIZE_PROFILES.has(
      /** @type {import('./enums.js').DrawerSizeProfileValue} */ (obj.sizeProfile)
    )
      ? /** @type {import('./enums.js').DrawerSizeProfileValue} */ (obj.sizeProfile)
      : defaults.sizeProfile;
  const rawRows = typeof obj.rows === 'number' ? obj.rows : Number(obj.rows);
  const rows = Number.isFinite(rawRows) ? Math.round(clamp(rawRows, 1, 8)) : defaults.rows;
  const rawCols = typeof obj.cols === 'number' ? obj.cols : Number(obj.cols);
  let cols = Number.isFinite(rawCols) ? Math.round(clamp(rawCols, 1, 4)) : defaults.cols;
  if (layout === DrawerLayoutPreset.STACKED) {
    cols = 1;
  } else if (layout === DrawerLayoutPreset.DOUBLE_WIDE) {
    cols = 2;
  } else if (layout === DrawerLayoutPreset.SPLIT_TOP) {
    cols = Math.max(2, cols);
  }
  return { layout, sizeProfile, rows, cols };
}

let idCounter = 0;

/**
 * Generates a unique runtime identifier for a furniture item.
 * Uses crypto.randomUUID when available, with a monotonic fallback.
 * @returns {string}
 */
function generateItemId() {
  idCounter += 1;
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return `f_${globalThis.crypto.randomUUID().slice(0, 8)}`;
  }
  return `f_${idCounter}_${Date.now().toString(36)}`;
}

/**
 * Returns true if value is a known FurnitureType enum value.
 * @param {unknown} value
 * @returns {value is import('./enums.js').FurnitureTypeValue}
 */
export function isValidFurnitureType(value) {
  return (
    typeof value === 'string' &&
    VALID_FURNITURE_TYPES.has(/** @type {import('./enums.js').FurnitureTypeValue} */ (value))
  );
}

/**
 * Sanitizes a hex color string to lowercase `#rrggbb`.
 * @param {unknown} value
 * @param {string} fallback
 * @returns {string}
 */
export function sanitizeHexColor(value, fallback) {
  if (typeof value === 'string' && HEX_COLOR_PATTERN.test(value.trim())) {
    return value.trim().toLowerCase();
  }
  return fallback;
}

/**
 * Sanitizes an item display name.
 * @param {unknown} value
 * @param {string} fallback
 * @returns {string}
 */
export function sanitizeItemName(value, fallback) {
  if (typeof value !== 'string') {
    return fallback;
  }
  const trimmed = value.trim().slice(0, MAX_ITEM_NAME_LENGTH);
  return trimmed.length > 0 ? trimmed : fallback;
}

/**
 * Looks up a catalog definition by FurnitureType.
 * @param {import('./enums.js').FurnitureTypeValue} type
 * @returns {FurnitureCatalogItem | undefined}
 */
export function getCatalogItemByType(type) {
  return FURNITURE_CATALOG.find((item) => item.type === type);
}

/**
 * Creates a sanitized FurnitureItem from a definition and optional overrides.
 * @param {Pick<FurnitureItem, 'type' | 'name' | 'w' | 'd' | 'h' | 'color'> & { drawerConfig?: DrawerConfig }} def
 * @param {{ x?: number, z?: number, angle?: number, drawerConfig?: DrawerConfig }} [overrides]
 * @returns {FurnitureItem}
 */
export function createFurnitureItem(def, overrides = {}) {
  const catalogFallback = getCatalogItemByType(def.type) ?? FURNITURE_CATALOG[0];
  const resolvedType = isValidFurnitureType(def.type) ? def.type : catalogFallback.type;
  const rawW = Number.isFinite(def.w) ? def.w : catalogFallback.w;
  const rawD = Number.isFinite(def.d) ? def.d : catalogFallback.d;
  const rawH = Number.isFinite(def.h) ? def.h : catalogFallback.h;
  const rawX = typeof overrides.x === 'number' && Number.isFinite(overrides.x) ? overrides.x : 54;
  const rawZ = typeof overrides.z === 'number' && Number.isFinite(overrides.z) ? overrides.z : 84;
  const rawAngle =
    typeof overrides.angle === 'number' && Number.isFinite(overrides.angle) ? overrides.angle : 0;

  /** @type {FurnitureItem} */
  const item = {
    id: generateItemId(),
    type: resolvedType,
    name: sanitizeItemName(def.name, catalogFallback.name),
    w: clamp(rawW, DIMENSION_LIMITS.w.min, DIMENSION_LIMITS.w.max),
    d: clamp(rawD, DIMENSION_LIMITS.d.min, DIMENSION_LIMITS.d.max),
    h: clamp(rawH, DIMENSION_LIMITS.h.min, DIMENSION_LIMITS.h.max),
    color: sanitizeHexColor(def.color, catalogFallback.color),
    x: rawX,
    z: rawZ,
    angle: normalizeAngleDeg(rawAngle),
  };

  if (isDrawerFurnitureType(resolvedType)) {
    item.drawerConfig = sanitizeDrawerConfig(
      overrides.drawerConfig ?? def.drawerConfig,
      resolvedType
    );
  }
  return item;
}

/**
 * Returns the initial furniture layout matching the original room photos.
 * @returns {FurnitureItem[]}
 */
export function createPhotoLayoutItems() {
  const houseBed = getCatalogItemByType(FurnitureType.HOUSE_BED);
  const lamp = getCatalogItemByType(FurnitureType.LAMP);
  const activityTable = getCatalogItemByType(FurnitureType.ACTIVITY_TABLE);

  /** @type {FurnitureItem[]} */
  const items = [];
  if (houseBed) {
    items.push(createFurnitureItem(houseBed, { x: 56, z: 44, angle: 0 }));
  }
  if (lamp) {
    items.push(createFurnitureItem(lamp, { x: 16, z: 16, angle: 0 }));
  }
  if (activityTable) {
    items.push(createFurnitureItem(activityTable, { x: 94, z: 20, angle: -25 }));
  }
  return items;
}
