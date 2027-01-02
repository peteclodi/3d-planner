import { DrawerLayoutPreset, DrawerSizeProfile, FurnitureType } from './enums.js';
import { clamp, normalizeAngleDeg } from './geometryMath.js';
import {
  createDefaultParametricConfig,
  FurnitureCategory,
  getArchetypeForFurnitureType,
  getCategoryForFurnitureType,
  sanitizeMaterialSlots,
  sanitizeParametricConfig,
  syncDrawerConfigFromParametric,
} from './parametricFurniture.js';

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
 * @property {import('./parametricFurniture.js').FurnitureCategoryValue} category
 * @property {import('./enums.js').FurnitureArchetypeValue} archetype
 * @property {import('./parametricFurniture.js').ParametricConfig} parametricConfig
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
 * @property {import('./parametricFurniture.js').ParametricConfig} [parametricConfig]
 * @property {import('./parametricFurniture.js').MaterialSlots} [materialSlots]
 */

/**
 * Helper building a frozen `FurnitureCatalogItem` with category, archetype, and default parametricConfig.
 * @param {{ type: import('./enums.js').FurnitureTypeValue, name: string, w: number, d: number, h: number, color: string, icon: string, category?: import('./parametricFurniture.js').FurnitureCategoryValue }} entry
 * @returns {Readonly<FurnitureCatalogItem>}
 */
function catalogEntry(entry) {
  return Object.freeze({
    ...entry,
    category: entry.category ?? getCategoryForFurnitureType(entry.type),
    archetype: getArchetypeForFurnitureType(entry.type),
    parametricConfig: Object.freeze(createDefaultParametricConfig(entry.type)),
  });
}

/**
 * Whole-house furniture catalog. The original 12 bedroom items remain strictly in positions 0..11
 * with their original dimensions so existing UI and E2E selectors stay 100% stable.
 * @type {ReadonlyArray<Readonly<FurnitureCatalogItem>>}
 */
export const FURNITURE_CATALOG = Object.freeze([
  // --- Original 12 items (preserved in exact order & dimensions) ---
  catalogEntry({
    type: FurnitureType.HOUSE_BED,
    name: 'Pink House Bed',
    w: 42,
    d: 78,
    h: 62,
    color: '#e8b0b8',
    icon: '🛏️',
    category: FurnitureCategory.BEDS,
  }),
  catalogEntry({
    type: FurnitureType.TWIN_BED,
    name: 'Twin Bed',
    w: 40,
    d: 76,
    h: 36,
    color: '#93c5fd',
    icon: '🛌',
    category: FurnitureCategory.BEDS,
  }),
  catalogEntry({
    type: FurnitureType.FULL_BED,
    name: 'Full Bed',
    w: 54,
    d: 76,
    h: 38,
    color: '#c4b5fd',
    icon: '🛏️',
    category: FurnitureCategory.BEDS,
  }),
  catalogEntry({
    type: FurnitureType.DRESSER_3,
    name: '3-Drawer Dresser',
    w: 34,
    d: 18,
    h: 32,
    color: '#f3f4f6',
    icon: '🗄️',
    category: FurnitureCategory.STORAGE,
  }),
  catalogEntry({
    type: FurnitureType.DRESSER_TALL,
    name: 'Tall Dresser',
    w: 30,
    d: 18,
    h: 48,
    color: '#e5e7eb',
    icon: '🚪',
    category: FurnitureCategory.STORAGE,
  }),
  catalogEntry({
    type: FurnitureType.DESK,
    name: 'Kids Desk & Chair',
    w: 36,
    d: 20,
    h: 28,
    color: '#fde68a',
    icon: '📚',
    category: FurnitureCategory.TABLES_DESKS,
  }),
  catalogEntry({
    type: FurnitureType.ACTIVITY_TABLE,
    name: 'Activity Table',
    w: 22,
    d: 18,
    h: 19,
    color: '#ec4899',
    icon: '🎨',
    category: FurnitureCategory.TABLES_DESKS,
  }),
  catalogEntry({
    type: FurnitureType.TOY_CHEST,
    name: 'Toy Chest / Cube',
    w: 30,
    d: 16,
    h: 20,
    color: '#a7f3d0',
    icon: '🧸',
    category: FurnitureCategory.STORAGE,
  }),
  catalogEntry({
    type: FurnitureType.LAMP,
    name: 'Floor Lamp',
    w: 14,
    d: 14,
    h: 58,
    color: '#fff7ed',
    icon: '💡',
    category: FurnitureCategory.RUGS_LIGHTING,
  }),
  catalogEntry({
    type: FurnitureType.NIGHTSTAND,
    name: 'Nightstand',
    w: 18,
    d: 16,
    h: 22,
    color: '#f9fafb',
    icon: '🪑',
    category: FurnitureCategory.STORAGE,
  }),
  catalogEntry({
    type: FurnitureType.RUG,
    name: 'Area Rug',
    w: 60,
    d: 84,
    h: 0.6,
    color: '#fbcfe8',
    icon: '🧶',
    category: FurnitureCategory.RUGS_LIGHTING,
  }),
  catalogEntry({
    type: FurnitureType.BEANBAG,
    name: 'Beanbag / Chair',
    w: 28,
    d: 28,
    h: 24,
    color: '#f472b6',
    icon: '🛋️',
    category: FurnitureCategory.SEATING,
  }),

  // --- Phase 6 Whole-House Parametric Catalog (+16 items) ---
  catalogEntry({
    type: FurnitureType.QUEEN_BED,
    name: 'Queen Bed',
    w: 62,
    d: 82,
    h: 44,
    color: '#cbd5e1',
    icon: '🛏️',
    category: FurnitureCategory.BEDS,
  }),
  catalogEntry({
    type: FurnitureType.KING_BED,
    name: 'King Bed',
    w: 78,
    d: 82,
    h: 46,
    color: '#d6d3d1',
    icon: '🛏️',
    category: FurnitureCategory.BEDS,
  }),
  catalogEntry({
    type: FurnitureType.BUNK_BED,
    name: 'Bunk Bed',
    w: 42,
    d: 78,
    h: 66,
    color: '#d4a373',
    icon: '🪜',
    category: FurnitureCategory.BEDS,
  }),
  catalogEntry({
    type: FurnitureType.SOFA,
    name: '3-Seat Sofa',
    w: 84,
    d: 36,
    h: 34,
    color: '#94a3b8',
    icon: '🛋️',
    category: FurnitureCategory.SEATING,
  }),
  catalogEntry({
    type: FurnitureType.L_SECTIONAL,
    name: 'L-Shaped Sectional',
    w: 104,
    d: 68,
    h: 34,
    color: '#64748b',
    icon: '🛋️',
    category: FurnitureCategory.SEATING,
  }),
  catalogEntry({
    type: FurnitureType.ARMCHAIR,
    name: 'Accent Armchair',
    w: 32,
    d: 34,
    h: 34,
    color: '#d97706',
    icon: '🪑',
    category: FurnitureCategory.SEATING,
  }),
  catalogEntry({
    type: FurnitureType.MEDIA_CONSOLE,
    name: 'Media Console',
    w: 64,
    d: 18,
    h: 24,
    color: '#a16207',
    icon: '📺',
    category: FurnitureCategory.STORAGE,
  }),
  catalogEntry({
    type: FurnitureType.DOUBLE_DRESSER,
    name: '6-Drawer Double Dresser',
    w: 58,
    d: 19,
    h: 34,
    color: '#e7e5e4',
    icon: '🗄️',
    category: FurnitureCategory.STORAGE,
  }),
  catalogEntry({
    type: FurnitureType.SIDEBOARD,
    name: 'Dining Sideboard',
    w: 60,
    d: 18,
    h: 32,
    color: '#92400e',
    icon: '🍽️',
    category: FurnitureCategory.STORAGE,
  }),
  catalogEntry({
    type: FurnitureType.DINING_TABLE,
    name: 'Dining Table',
    w: 72,
    d: 38,
    h: 30,
    color: '#b45309',
    icon: '🍽️',
    category: FurnitureCategory.TABLES_DESKS,
  }),
  catalogEntry({
    type: FurnitureType.COFFEE_TABLE,
    name: 'Coffee Table',
    w: 44,
    d: 24,
    h: 18,
    color: '#a8a29e',
    icon: '☕',
    category: FurnitureCategory.TABLES_DESKS,
  }),
  catalogEntry({
    type: FurnitureType.KITCHEN_ISLAND,
    name: 'Kitchen Island',
    w: 60,
    d: 34,
    h: 36,
    color: '#e2e8f0',
    icon: '🍳',
    category: FurnitureCategory.TABLES_DESKS,
  }),
  catalogEntry({
    type: FurnitureType.L_DESK,
    name: 'L-Shaped Corner Desk',
    w: 60,
    d: 54,
    h: 30,
    color: '#c29b70',
    icon: '💻',
    category: FurnitureCategory.TABLES_DESKS,
  }),
  catalogEntry({
    type: FurnitureType.BOOKCASE_UNIT,
    name: '5-Shelf Bookcase',
    w: 36,
    d: 14,
    h: 72,
    color: '#d6ccc2',
    icon: '📚',
    category: FurnitureCategory.STORAGE,
  }),
  catalogEntry({
    type: FurnitureType.CUBE_ORGANIZER,
    name: 'Cube Organizer',
    w: 44,
    d: 15,
    h: 44,
    color: '#f5f5f4',
    icon: '🧊',
    category: FurnitureCategory.STORAGE,
  }),
  catalogEntry({
    type: FurnitureType.CABINET_HUTCH,
    name: 'Cabinet Hutch',
    w: 42,
    d: 18,
    h: 74,
    color: '#e5e7eb',
    icon: '🗄️',
    category: FurnitureCategory.STORAGE,
  }),
]);

export const DIMENSION_LIMITS = Object.freeze({
  w: Object.freeze({ min: 4, max: 180 }),
  d: Object.freeze({ min: 4, max: 180 }),
  h: Object.freeze({ min: 0.4, max: 108 }),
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
  FurnitureType.DOUBLE_DRESSER,
  FurnitureType.MEDIA_CONSOLE,
  FurnitureType.SIDEBOARD,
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
  if (type === FurnitureType.DOUBLE_DRESSER) {
    return {
      layout: DrawerLayoutPreset.DOUBLE_WIDE,
      sizeProfile: DrawerSizeProfile.UNIFORM,
      rows: 3,
      cols: 2,
    };
  }
  if (type === FurnitureType.SIDEBOARD) {
    return {
      layout: DrawerLayoutPreset.SPLIT_TOP,
      sizeProfile: DrawerSizeProfile.UNIFORM,
      rows: 2,
      cols: 3,
    };
  }
  if (type === FurnitureType.MEDIA_CONSOLE) {
    return {
      layout: DrawerLayoutPreset.DOUBLE_WIDE,
      sizeProfile: DrawerSizeProfile.UNIFORM,
      rows: 2,
      cols: 2,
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
 * Validates and sanitizes drawer configuration for a dresser/nightstand/casegoods item.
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
 * @returns {Readonly<FurnitureCatalogItem> | undefined}
 */
export function getCatalogItemByType(type) {
  return FURNITURE_CATALOG.find((item) => item.type === type);
}

/**
 * Resolves fallback dimensions, color, and name for a furniture type (including scanned boxes).
 * @param {import('./enums.js').FurnitureTypeValue} type
 * @returns {{ type: import('./enums.js').FurnitureTypeValue, name: string, w: number, d: number, h: number, color: string }}
 */
function resolveFurnitureDefaults(type) {
  if (type === FurnitureType.SCANNED_FURNITURE_BOX) {
    return {
      type: FurnitureType.SCANNED_FURNITURE_BOX,
      name: 'Scanned Furniture',
      w: 30,
      d: 20,
      h: 30,
      color: '#cbd5e1',
    };
  }
  const catalogFallback = getCatalogItemByType(type) ?? FURNITURE_CATALOG[0];
  return {
    type: isValidFurnitureType(type) ? type : catalogFallback.type,
    name: catalogFallback.name,
    w: catalogFallback.w,
    d: catalogFallback.d,
    h: catalogFallback.h,
    color: catalogFallback.color,
  };
}

/**
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
function finiteNumber(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * Creates a sanitized FurnitureItem from a definition and optional overrides,
 * keeping `parametricConfig`, `drawerConfig`, and `materialSlots` cleanly synchronized.
 * @param {Pick<FurnitureItem, 'type' | 'name' | 'w' | 'd' | 'h' | 'color'> & {
 *   drawerConfig?: DrawerConfig,
 *   parametricConfig?: import('./parametricFurniture.js').ParametricConfig,
 *   materialSlots?: import('./parametricFurniture.js').MaterialSlots,
 * }} def
 * @param {{
 *   x?: number,
 *   z?: number,
 *   angle?: number,
 *   drawerConfig?: DrawerConfig,
 *   parametricConfig?: import('./parametricFurniture.js').ParametricConfig,
 *   materialSlots?: import('./parametricFurniture.js').MaterialSlots,
 * }} [overrides]
 * @returns {FurnitureItem}
 */
export function createFurnitureItem(def, overrides = {}) {
  const defaults = resolveFurnitureDefaults(def.type);
  const resolvedType = defaults.type;
  const rawDrawer = overrides.drawerConfig ?? def.drawerConfig;
  const rawParametric = overrides.parametricConfig ?? def.parametricConfig;
  const isDrawer = isDrawerFurnitureType(resolvedType);
  const sanitizedDrawer = isDrawer ? sanitizeDrawerConfig(rawDrawer, resolvedType) : undefined;
  const sanitizedParametric = sanitizeParametricConfig(
    rawParametric,
    resolvedType,
    sanitizedDrawer
  );

  /** @type {FurnitureItem} */
  const item = {
    id: generateItemId(),
    type: resolvedType,
    name: sanitizeItemName(def.name, defaults.name),
    w: clamp(finiteNumber(def.w, defaults.w), DIMENSION_LIMITS.w.min, DIMENSION_LIMITS.w.max),
    d: clamp(finiteNumber(def.d, defaults.d), DIMENSION_LIMITS.d.min, DIMENSION_LIMITS.d.max),
    h: clamp(finiteNumber(def.h, defaults.h), DIMENSION_LIMITS.h.min, DIMENSION_LIMITS.h.max),
    color: sanitizeHexColor(def.color, defaults.color),
    x: finiteNumber(overrides.x, 54),
    z: finiteNumber(overrides.z, 84),
    angle: normalizeAngleDeg(finiteNumber(overrides.angle, 0)),
    parametricConfig: sanitizedParametric,
  };

  if (isDrawer) {
    item.drawerConfig = rawDrawer
      ? sanitizeDrawerConfig(rawDrawer, resolvedType)
      : syncDrawerConfigFromParametric(sanitizedParametric);
  }
  const rawSlots = overrides.materialSlots ?? def.materialSlots;
  if (rawSlots !== undefined) {
    item.materialSlots = sanitizeMaterialSlots(rawSlots);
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
