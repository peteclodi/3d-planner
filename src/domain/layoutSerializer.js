import { FurnitureType } from './enums.js';
import {
  createFurnitureItem,
  getCatalogItemByType,
  isValidFurnitureType,
} from './furnitureCatalog.js';
import { clampItemToRoomBounds } from './geometryMath.js';
import { createRoomConfig } from './roomConfig.js';

export const LAYOUT_SCHEMA_VERSION = 1;
export const MAX_IMPORT_BYTES = 1024 * 1024; // 1 MB
export const MAX_FURNITURE_ITEMS = 200;
export const MAX_SAVED_COLORS = 32;

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * @typedef {Object} SerializedLayout
 * @property {number} version
 * @property {import('./roomConfig.js').RoomConfig} cfg
 * @property {Array<Omit<import('./furnitureCatalog.js').FurnitureItem, 'id'>>} furniture
 * @property {string[]} [savedColors]
 */

/**
 * @typedef {{ ok: true, data: { cfg: import('./roomConfig.js').RoomConfig, furniture: import('./furnitureCatalog.js').FurnitureItem[], savedColors: string[] } }
 *   | { ok: false, error: string }} LayoutParseResult
 */

/**
 * Checks whether a value is a non-null plain JSON object.
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * JSON reviver that drops prototype-pollution keys during parsing.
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
 * Sanitizes an imported list of saved hex colors (deduplicated, capped at MAX_SAVED_COLORS).
 * @param {unknown} rawColors
 * @returns {string[]}
 */
function sanitizeSavedColors(rawColors) {
  if (!Array.isArray(rawColors)) {
    return [];
  }
  /** @type {Set<string>} */
  const out = new Set();
  for (const entry of rawColors) {
    if (typeof entry === 'string' && HEX_COLOR_PATTERN.test(entry.trim())) {
      out.add(entry.trim().toLowerCase());
      if (out.size >= MAX_SAVED_COLORS) {
        break;
      }
    }
  }
  return Array.from(out);
}

/**
 * Serializes room configuration, furniture items, and optional saved room color presets into formatted JSON.
 * Strips runtime-only identifiers.
 * @param {import('./roomConfig.js').RoomConfig} roomConfig
 * @param {ReadonlyArray<import('./furnitureCatalog.js').FurnitureItem>} furnitureItems
 * @param {ReadonlyArray<string>} [savedColors=[]]
 * @returns {string}
 */
export function serializeLayout(roomConfig, furnitureItems, savedColors = []) {
  const safeColors = sanitizeSavedColors(savedColors);
  /** @type {SerializedLayout} */
  const payload = {
    version: LAYOUT_SCHEMA_VERSION,
    cfg: { ...roomConfig },
    furniture: furnitureItems.map(({ id: _id, ...rest }) => rest),
    ...(safeColors.length > 0 ? { savedColors: safeColors } : {}),
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Returns value if it is a finite number, otherwise fallback.
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
function finiteOrFallback(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * Resolves fallback metadata for an imported furniture type (including scanned boxes).
 * @param {import('./enums.js').FurnitureTypeValue} type
 * @returns {{ name: string, w: number, d: number, h: number, color: string } | null}
 */
function resolveImportFallback(type) {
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
 * Validates and sanitizes a single imported furniture entry.
 * Returns null if the entry is invalid.
 * @param {unknown} rawEntry
 * @param {import('./roomConfig.js').RoomConfig} roomConfig
 * @returns {import('./furnitureCatalog.js').FurnitureItem | null}
 */
function sanitizeImportedFurnitureItem(rawEntry, roomConfig) {
  if (!isPlainObject(rawEntry) || !isValidFurnitureType(rawEntry.type)) {
    return null;
  }
  const fallback = resolveImportFallback(rawEntry.type);
  if (!fallback) {
    return null;
  }

  const item = createFurnitureItem(
    {
      type: rawEntry.type,
      name: typeof rawEntry.name === 'string' ? rawEntry.name : fallback.name,
      w: finiteOrFallback(rawEntry.w, fallback.w),
      d: finiteOrFallback(rawEntry.d, fallback.d),
      h: finiteOrFallback(rawEntry.h, fallback.h),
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
      x: finiteOrFallback(rawEntry.x, roomConfig.width / 2),
      z: finiteOrFallback(rawEntry.z, roomConfig.length / 2),
      angle: finiteOrFallback(rawEntry.angle, 0),
    }
  );
  const clampedPos = clampItemToRoomBounds(item, roomConfig);
  return { ...item, x: clampedPos.x, z: clampedPos.z };
}

/**
 * Parses and strictly validates an untrusted layout JSON string.
 * @param {string} jsonText
 * @returns {LayoutParseResult}
 */
export function parseAndValidateLayout(jsonText) {
  if (typeof jsonText !== 'string' || jsonText.length === 0) {
    return { ok: false, error: 'Layout file is empty.' };
  }
  if (new TextEncoder().encode(jsonText).byteLength > MAX_IMPORT_BYTES) {
    return { ok: false, error: 'Layout file exceeds the 1 MB size limit.' };
  }

  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(jsonText, safeJsonReviver);
  } catch {
    return { ok: false, error: 'Invalid JSON syntax in layout file.' };
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, error: 'Layout file must contain a JSON object.' };
  }

  const rawCfg = parsed.cfg;
  const cfg = isPlainObject(rawCfg) ? createRoomConfig(rawCfg) : createRoomConfig();

  if (parsed.furniture !== undefined && !Array.isArray(parsed.furniture)) {
    return { ok: false, error: 'Invalid furniture list in layout file.' };
  }

  const rawFurniture = Array.isArray(parsed.furniture) ? parsed.furniture : [];
  if (rawFurniture.length > MAX_FURNITURE_ITEMS) {
    return {
      ok: false,
      error: `Layout exceeds the maximum of ${MAX_FURNITURE_ITEMS} furniture items.`,
    };
  }

  /** @type {import('./furnitureCatalog.js').FurnitureItem[]} */
  const furniture = [];
  for (const entry of rawFurniture) {
    const sanitized = sanitizeImportedFurnitureItem(entry, cfg);
    if (sanitized !== null) {
      furniture.push(sanitized);
    }
  }

  const savedColors = sanitizeSavedColors(parsed.savedColors);
  return { ok: true, data: { cfg, furniture, savedColors } };
}
