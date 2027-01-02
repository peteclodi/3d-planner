/**
 * Pure material specification, Oklab/sRGB hex color math, WebP swatch magic-byte &
 * Cloud Storage path validation, starter architectural palette, and Firestore
 * `/houses/{houseId}/materials/{materialId}` payload builders/parsers strictly matching
 * `firestore.rules` (`isValidMaterial`) and `storage.rules`.
 * Zero DOM, Three.js, or Firebase SDK dependencies.
 */

import { FlooringKind, MaterialCategory } from './enums.js';
import { clamp } from './geometryMath.js';

export const MAX_SWATCH_WEBP_BYTES = 65535; // < 64 KB (storage.rules: size < 65536)
export const MIN_SWATCH_WEBP_BYTES = 12; // 12-byte RIFF....WEBP header
export const SWATCH_DIMENSION_PX = 256;
export const MAX_HOUSE_MATERIALS = 64;
export const MAX_MATERIAL_NAME_LEN = 80;
export const MAX_SWATCH_STORAGE_PATH_LEN = 256;
export const DEFAULT_MATERIAL_HEX = '#d8d3c8';

const HEX_COLOR_6_PATTERN = /^#[0-9a-fA-F]{6}$/;
const HEX_COLOR_3_PATTERN = /^#[0-9a-fA-F]{3}$/;
const SAFE_HOUSE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const SAFE_SWATCH_STEM_PATTERN = /^[A-Za-z0-9_-]{1,96}$/;
const SAFE_SWATCH_FILE_PATTERN = /^[A-Za-z0-9_-]{1,96}\.webp$/;
const VALID_MATERIAL_CATEGORIES = new Set(Object.values(MaterialCategory));
const VALID_FLOORING_KINDS = new Set(Object.values(FlooringKind));

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const MAX_INLINE_WEBP_BASE64_CHARS = Math.ceil((MAX_SWATCH_WEBP_BYTES * 4) / 3) + 64;

/**
 * @typedef {Object} OklabColor
 * @property {number} L
 * @property {number} a
 * @property {number} b
 */

/**
 * @typedef {Object} MaterialProvenance
 * @property {string} source
 * @property {string | null} [scanId]
 * @property {string | null} [targetWallId]
 * @property {number | null} [colorConfidence]
 */

/**
 * @typedef {Object} MaterialSpec
 * @property {string} id
 * @property {string} name
 * @property {import('./enums.js').MaterialCategoryValue} category
 * @property {string} baseColorHex
 * @property {string | null} secondaryColorHex
 * @property {number} roughness
 * @property {number} metalness
 * @property {number} repeatWidthIn
 * @property {number} repeatHeightIn
 * @property {string | null} swatchStoragePath
 * @property {MaterialProvenance | null} provenance
 * @property {import('./enums.js').FlooringKindValue | null} [flooringKind]
 */

/**
 * Curated built-in architectural material palette available in Guest and Cloud modes.
 * @type {ReadonlyArray<Readonly<MaterialSpec>>}
 */
export const DEFAULT_STARTER_MATERIALS = Object.freeze([
  Object.freeze({
    id: 'mat-knotty-pine',
    name: 'Knotty Pine',
    category: MaterialCategory.WOOD,
    baseColorHex: '#c89b6b',
    secondaryColorHex: '#9e6f40',
    roughness: 0.68,
    metalness: 0.0,
    repeatWidthIn: 24,
    repeatHeightIn: 48,
    swatchStoragePath: null,
    provenance: Object.freeze({ source: 'builtin' }),
    flooringKind: FlooringKind.HARDWOOD_PLANK,
  }),
  Object.freeze({
    id: 'mat-natural-white-oak',
    name: 'Natural White Oak',
    category: MaterialCategory.WOOD,
    baseColorHex: '#cbb08a',
    secondaryColorHex: '#a88a62',
    roughness: 0.62,
    metalness: 0.0,
    repeatWidthIn: 36,
    repeatHeightIn: 36,
    swatchStoragePath: null,
    provenance: Object.freeze({ source: 'builtin' }),
    flooringKind: FlooringKind.HARDWOOD_PLANK,
  }),
  Object.freeze({
    id: 'mat-warm-loop-carpet',
    name: 'Warm Loop Carpet',
    category: MaterialCategory.CARPET,
    baseColorHex: '#d9cfc1',
    secondaryColorHex: '#bfb3a2',
    roughness: 0.92,
    metalness: 0.0,
    repeatWidthIn: 18,
    repeatHeightIn: 18,
    swatchStoragePath: null,
    provenance: Object.freeze({ source: 'builtin' }),
    flooringKind: FlooringKind.CARPET,
  }),
  Object.freeze({
    id: 'mat-sky-blue-paint',
    name: 'Sky Blue Paint',
    category: MaterialCategory.WALL_PAINT,
    baseColorHex: '#a8d5ee',
    secondaryColorHex: null,
    roughness: 0.82,
    metalness: 0.0,
    repeatWidthIn: 48,
    repeatHeightIn: 48,
    swatchStoragePath: null,
    provenance: Object.freeze({ source: 'builtin' }),
    flooringKind: null,
  }),
  Object.freeze({
    id: 'mat-warm-linen-paint',
    name: 'Warm Linen Paint',
    category: MaterialCategory.WALL_PAINT,
    baseColorHex: '#f2ece1',
    secondaryColorHex: null,
    roughness: 0.84,
    metalness: 0.0,
    repeatWidthIn: 48,
    repeatHeightIn: 48,
    swatchStoragePath: null,
    provenance: Object.freeze({ source: 'builtin' }),
    flooringKind: null,
  }),
  Object.freeze({
    id: 'mat-crisp-white-trim',
    name: 'Crisp White Trim',
    category: MaterialCategory.TRIM,
    baseColorHex: '#f8fafc',
    secondaryColorHex: null,
    roughness: 0.45,
    metalness: 0.0,
    repeatWidthIn: 24,
    repeatHeightIn: 24,
    swatchStoragePath: null,
    provenance: Object.freeze({ source: 'builtin' }),
    flooringKind: null,
  }),
  Object.freeze({
    id: 'mat-slate-ceramic-tile',
    name: 'Slate Ceramic Tile',
    category: MaterialCategory.TILE,
    baseColorHex: '#64748b',
    secondaryColorHex: '#475569',
    roughness: 0.48,
    metalness: 0.04,
    repeatWidthIn: 24,
    repeatHeightIn: 24,
    swatchStoragePath: null,
    provenance: Object.freeze({ source: 'builtin' }),
    flooringKind: FlooringKind.TILE,
  }),
]);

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
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
function finiteOr(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * Checks whether `value` is a valid `MaterialCategory` enum value.
 * @param {unknown} value
 * @returns {value is import('./enums.js').MaterialCategoryValue}
 */
export function isValidMaterialCategory(value) {
  return (
    typeof value === 'string' &&
    VALID_MATERIAL_CATEGORIES.has(/** @type {import('./enums.js').MaterialCategoryValue} */ (value))
  );
}

/**
 * Checks whether `value` is a valid `FlooringKind` enum value.
 * @param {unknown} value
 * @returns {value is import('./enums.js').FlooringKindValue}
 */
export function isValidFlooringKind(value) {
  return (
    typeof value === 'string' &&
    VALID_FLOORING_KINDS.has(/** @type {import('./enums.js').FlooringKindValue} */ (value))
  );
}

/**
 * Normalizes a CSS hex color string (`#rgb`, `rgb`, `#rrggbb`, `rrggbb`) to lowercase `#rrggbb`,
 * or returns `fallback` when invalid.
 * @param {unknown} raw
 * @param {string} [fallback=DEFAULT_MATERIAL_HEX]
 * @returns {string}
 */
export function normalizeHexColor(raw, fallback = DEFAULT_MATERIAL_HEX) {
  if (typeof raw !== 'string') {
    return fallback;
  }
  const trimmed = raw.trim();
  const withHash = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
  if (HEX_COLOR_6_PATTERN.test(withHash)) {
    return withHash.toLowerCase();
  }
  if (HEX_COLOR_3_PATTERN.test(withHash)) {
    const r = withHash[1];
    const g = withHash[2];
    const b = withHash[3];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback;
}

/**
 * Converts a normalized sRGB channel (`0..1`) to linear light.
 * @param {number} c
 * @returns {number}
 */
function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/**
 * Converts a linear-light channel (`0..1`) to sRGB.
 * @param {number} c
 * @returns {number}
 */
function linearToSrgb(c) {
  const clamped = clamp(c, 0, 1);
  return clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;
}

/**
 * Converts an sRGB `#rrggbb` hex string into perceptual Oklab coordinates (`{ L, a, b }`).
 * Uses Björn Ottosson's exact reference sRGB <-> Oklab transformation matrices.
 * @param {string} hex
 * @returns {OklabColor}
 */
export function srgbHexToOklab(hex) {
  const normalized = normalizeHexColor(hex, DEFAULT_MATERIAL_HEX);
  const r = srgbToLinear(Number.parseInt(normalized.slice(1, 3), 16) / 255);
  const g = srgbToLinear(Number.parseInt(normalized.slice(3, 5), 16) / 255);
  const b = srgbToLinear(Number.parseInt(normalized.slice(5, 7), 16) / 255);

  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;

  const lCbrt = Math.cbrt(l);
  const mCbrt = Math.cbrt(m);
  const sCbrt = Math.cbrt(s);

  return {
    L: 0.2104542553 * lCbrt + 0.793617785 * mCbrt - 0.0040720468 * sCbrt,
    a: 1.9779984951 * lCbrt - 2.428592205 * mCbrt + 0.4505937099 * sCbrt,
    b: 0.0259040371 * lCbrt + 0.7827717662 * mCbrt - 0.808675766 * sCbrt,
  };
}

/**
 * Converts a byte `0..255` into a 2-digit lowercase hex string.
 * @param {number} n
 * @returns {string}
 */
function byteToHex(n) {
  return clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
}

/**
 * Converts Oklab `{ L, a, b }` coordinates back into a clamped lowercase sRGB `#rrggbb` hex string.
 * @param {OklabColor} lab
 * @returns {string}
 */
export function oklabToSrgbHex({ L, a, b }) {
  const safeL = Number.isFinite(L) ? L : 0.85;
  const safeA = Number.isFinite(a) ? a : 0;
  const safeB = Number.isFinite(b) ? b : 0;

  const lCbrt = safeL + 0.3963377774 * safeA + 0.2158037573 * safeB;
  const mCbrt = safeL - 0.1055613458 * safeA - 0.0638541728 * safeB;
  const sCbrt = safeL - 0.0894841775 * safeA - 1.291485548 * safeB;

  const l = lCbrt * lCbrt * lCbrt;
  const m = mCbrt * mCbrt * mCbrt;
  const s = sCbrt * sCbrt * sCbrt;

  const rLin = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const gLin = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const bLin = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;

  const rByte = linearToSrgb(rLin) * 255;
  const gByte = linearToSrgb(gLin) * 255;
  const bByte = linearToSrgb(bLin) * 255;
  return `#${byteToHex(rByte)}${byteToHex(gByte)}${byteToHex(bByte)}`;
}

/**
 * Computes perceptual Euclidean distance (`DeltaE_Oklab`) between two sRGB hex colors.
 * @param {string} hexA
 * @param {string} hexB
 * @returns {number}
 */
export function computeOklabDeltaE(hexA, hexB) {
  const labA = srgbHexToOklab(hexA);
  const labB = srgbHexToOklab(hexB);
  return Math.hypot(labA.L - labB.L, labA.a - labB.a, labA.b - labB.b);
}

/**
 * Verifies WebP RIFF magic bytes (`RIFF` at 0..4, `WEBP` at 8..12) and enforces the
 * `< 64 KB` (`12..65535` bytes) swatch budget matching `storage.rules`.
 * @param {unknown} bytes
 * @returns {boolean}
 */
export function isValidWebpMagicBytes(bytes) {
  if (!(bytes instanceof Uint8Array)) {
    return false;
  }
  if (bytes.byteLength < MIN_SWATCH_WEBP_BYTES || bytes.byteLength > MAX_SWATCH_WEBP_BYTES) {
    return false;
  }
  return (
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50 // P
  );
}

/**
 * Decodes one 4-char base64 quantum into 1..3 bytes, or returns `null` if invalid.
 * @param {string} cleanBase64
 * @param {number} offset
 * @returns {number[] | null}
 */
function decodeBase64Quad(cleanBase64, offset) {
  const c0 = BASE64_ALPHABET.indexOf(cleanBase64[offset]);
  const c1 = BASE64_ALPHABET.indexOf(cleanBase64[offset + 1]);
  const isPad2 = cleanBase64[offset + 2] === '=';
  const isPad3 = cleanBase64[offset + 3] === '=';
  const c2 = isPad2 ? 0 : BASE64_ALPHABET.indexOf(cleanBase64[offset + 2]);
  const c3 = isPad3 ? 0 : BASE64_ALPHABET.indexOf(cleanBase64[offset + 3]);
  if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) {
    return null;
  }
  const triple = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
  const out = [(triple >> 16) & 0xff];
  if (!isPad2) {
    out.push((triple >> 8) & 0xff);
  }
  if (!isPad3) {
    out.push(triple & 0xff);
  }
  return out;
}

/**
 * Pure RFC 4648 base64 decoder into `Uint8Array` with zero DOM/Node-only dependencies.
 * Returns `null` on invalid characters or malformed padding.
 * @param {string} cleanBase64
 * @returns {Uint8Array | null}
 */
function decodeBase64Pure(cleanBase64) {
  if (cleanBase64.length === 0 || cleanBase64.length % 4 !== 0) {
    return null;
  }
  const padCount = cleanBase64.endsWith('==') ? 2 : cleanBase64.endsWith('=') ? 1 : 0;
  const outLen = (cleanBase64.length / 4) * 3 - padCount;
  const bytes = new Uint8Array(outLen);
  let outIdx = 0;

  for (let i = 0; i < cleanBase64.length; i += 4) {
    const chunk = decodeBase64Quad(cleanBase64, i);
    if (!chunk) {
      return null;
    }
    for (const byte of chunk) {
      if (outIdx < outLen) {
        bytes[outIdx++] = byte;
      }
    }
  }
  return bytes;
}

/**
 * Validates an inline base64-encoded WebP swatch payload (rejects non-WebP magic bytes
 * or decoded size `>= 65536` bytes). Returns cleaned raw base64 string or `null`.
 * @param {unknown} rawBase64
 * @returns {string | null}
 */
export function validateInlineWebpBase64(rawBase64) {
  if (typeof rawBase64 !== 'string') {
    return null;
  }
  const stripped = rawBase64
    .trim()
    .replace(/^data:image\/webp;base64,/i, '')
    .replace(/\s+/g, '');
  if (stripped.length === 0 || stripped.length > MAX_INLINE_WEBP_BASE64_CHARS) {
    return null;
  }
  const bytes = decodeBase64Pure(stripped);
  if (!bytes || !isValidWebpMagicBytes(bytes)) {
    return null;
  }
  return stripped;
}

/**
 * Builds a canonical Cloud Storage swatch path `houses/{houseId}/swatches/{materialId}.webp`.
 * Throws if `houseId` or `materialId` contains path-traversal or disallowed characters.
 * @param {string} houseId
 * @param {string} materialId
 * @returns {string}
 */
export function buildSwatchStoragePath(houseId, materialId) {
  const safeHouseId = typeof houseId === 'string' ? houseId.trim() : '';
  const safeMaterialId = typeof materialId === 'string' ? materialId.trim() : '';
  if (!SAFE_HOUSE_ID_PATTERN.test(safeHouseId)) {
    throw new Error('Invalid houseId for swatch storage path.');
  }
  if (!SAFE_SWATCH_STEM_PATTERN.test(safeMaterialId)) {
    throw new Error('Invalid materialId for swatch storage path.');
  }
  const fullPath = `houses/${safeHouseId}/swatches/${safeMaterialId}.webp`;
  if (fullPath.length > MAX_SWATCH_STORAGE_PATH_LEN) {
    throw new Error('Swatch storage path exceeds 256 characters.');
  }
  return fullPath;
}

/**
 * Validates a swatch Cloud Storage path strictly scoped to `houseId`, matching both
 * `firestore.rules` (`isValidSwatchStoragePath`) and `storage.rules` (`1..96` stem `.webp`).
 * Rejects path traversal (`..`, extra slashes) and cross-house references.
 * @param {unknown} path
 * @param {string} houseId
 * @returns {boolean}
 */
export function isValidSwatchStoragePath(path, houseId) {
  if (typeof path !== 'string' || typeof houseId !== 'string') {
    return false;
  }
  if (
    path.length === 0 ||
    path.length > MAX_SWATCH_STORAGE_PATH_LEN ||
    !SAFE_HOUSE_ID_PATTERN.test(houseId)
  ) {
    return false;
  }
  const parts = path.split('/');
  return (
    parts.length === 4 &&
    parts[0] === 'houses' &&
    parts[1] === houseId &&
    parts[2] === 'swatches' &&
    SAFE_SWATCH_FILE_PATTERN.test(parts[3])
  );
}

let materialIdCounter = 0;

/**
 * Generates a compact swatch-safe material ID (`<= 96` chars matching `^[A-Za-z0-9_-]{1,96}$`).
 * @returns {string}
 */
function generateMaterialId() {
  materialIdCounter += 1;
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return `mat-${globalThis.crypto.randomUUID().slice(0, 8)}`;
  }
  return `mat-${materialIdCounter}-${Date.now().toString(36)}`;
}

/**
 * Sanitizes an optional provenance metadata map (<= 32 keys, Firestore-safe plain primitives).
 * @param {unknown} raw
 * @returns {MaterialProvenance | null}
 */
function sanitizeProvenance(raw) {
  if (!isPlainObject(raw)) {
    return null;
  }
  const source = stripControlChars(raw.source, 40) || 'custom';
  /** @type {MaterialProvenance} */
  const out = { source };
  if (typeof raw.scanId === 'string') {
    const cleanScanId = stripControlChars(raw.scanId, 64);
    if (cleanScanId) {
      out.scanId = cleanScanId;
    }
  }
  if (typeof raw.targetWallId === 'string') {
    const cleanWallId = stripControlChars(raw.targetWallId, 40);
    if (cleanWallId) {
      out.targetWallId = cleanWallId;
    }
  }
  if (typeof raw.colorConfidence === 'number' && Number.isFinite(raw.colorConfidence)) {
    out.colorConfidence = Math.round(clamp(raw.colorConfidence, 0, 1) * 100) / 100;
  }
  return out;
}

/**
 * Infers a default `FlooringKindValue` for floor-applicable material categories.
 * @param {import('./enums.js').MaterialCategoryValue} category
 * @param {unknown} explicitKind
 * @returns {import('./enums.js').FlooringKindValue | null}
 */
export function resolveFlooringKindForMaterial(category, explicitKind) {
  if (isValidFlooringKind(explicitKind)) {
    return explicitKind;
  }
  if (category === MaterialCategory.CARPET) {
    return FlooringKind.CARPET;
  }
  if (category === MaterialCategory.WOOD) {
    return FlooringKind.HARDWOOD_PLANK;
  }
  if (category === MaterialCategory.TILE) {
    return FlooringKind.TILE;
  }
  return null;
}

/**
 * Sanitizes an optional swatch Cloud Storage path, scoped to `houseId` when supplied.
 * @param {unknown} rawPath
 * @param {string | null} houseId
 * @returns {string | null}
 */
function sanitizeSwatchStoragePathField(rawPath, houseId) {
  if (typeof rawPath !== 'string' || rawPath.trim().length === 0) {
    return null;
  }
  const candidate = rawPath.trim();
  if (houseId) {
    return isValidSwatchStoragePath(candidate, houseId) ? candidate : null;
  }
  const parts = candidate.split('/');
  const validUnscoped =
    candidate.length <= MAX_SWATCH_STORAGE_PATH_LEN &&
    parts.length === 4 &&
    parts[0] === 'houses' &&
    SAFE_HOUSE_ID_PATTERN.test(parts[1]) &&
    parts[2] === 'swatches' &&
    SAFE_SWATCH_FILE_PATTERN.test(parts[3]);
  return validUnscoped ? candidate : null;
}

/**
 * Creates a sanitized, Firestore-compatible `MaterialSpec` from untrusted or partial input.
 * @param {Record<string, unknown>} [input={}]
 * @param {string | null} [houseId=null]
 * @returns {MaterialSpec}
 */
export function createMaterialSpec(input = {}, houseId = null) {
  const src = isPlainObject(input) ? input : {};
  const rawId = typeof src.id === 'string' ? src.id.trim() : '';
  const id = SAFE_SWATCH_STEM_PATTERN.test(rawId) ? rawId : generateMaterialId();
  const category = isValidMaterialCategory(src.category)
    ? src.category
    : MaterialCategory.WALL_PAINT;
  const name = stripControlChars(src.name, MAX_MATERIAL_NAME_LEN) || 'Custom Material';
  const baseColorHex = normalizeHexColor(src.baseColorHex, DEFAULT_MATERIAL_HEX);
  const secondaryColorHex =
    typeof src.secondaryColorHex === 'string' && src.secondaryColorHex.trim().length > 0
      ? normalizeHexColor(src.secondaryColorHex, '') || null
      : null;

  return {
    id,
    name,
    category,
    baseColorHex,
    secondaryColorHex,
    roughness: Math.round(clamp(finiteOr(src.roughness, 0.78), 0, 1) * 100) / 100,
    metalness: Math.round(clamp(finiteOr(src.metalness, 0), 0, 1) * 100) / 100,
    repeatWidthIn: Math.round(clamp(finiteOr(src.repeatWidthIn, 24), 0.5, 600) * 10) / 10,
    repeatHeightIn: Math.round(clamp(finiteOr(src.repeatHeightIn, 24), 0.5, 600) * 10) / 10,
    swatchStoragePath: sanitizeSwatchStoragePathField(src.swatchStoragePath, houseId),
    provenance: sanitizeProvenance(src.provenance),
    flooringKind: resolveFlooringKindForMaterial(category, src.flooringKind),
  };
}

/**
 * Builds the exact Firestore `/houses/{houseId}/materials/{materialId}` write payload strictly
 * matching `firestore.rules` `isValidMaterial` (`hasOnly` 13 keys, zero `undefined`).
 * Rejects any cross-house or malformed `swatchStoragePath` by nullifying it safely.
 * @param {MaterialSpec} material
 * @param {string} houseId
 * @param {string} uid
 * @param {unknown} serverTimestampValue
 * @param {boolean} [includeCreatedAt=true]
 * @returns {Record<string, unknown>}
 */
export function buildFirestoreMaterialPayload(
  material,
  houseId,
  uid,
  serverTimestampValue,
  includeCreatedAt = true
) {
  const safeUid = stripControlChars(uid, 128);
  if (!safeUid) {
    throw new Error('A valid authenticated uid is required to build a Firestore material payload.');
  }
  const safeHouseId = typeof houseId === 'string' ? houseId.trim() : '';
  if (!SAFE_HOUSE_ID_PATTERN.test(safeHouseId)) {
    throw new Error('A valid houseId is required to build a Firestore material payload.');
  }

  const clean = createMaterialSpec(
    /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (material)),
    safeHouseId
  );

  /** @type {Record<string, unknown>} */
  const payload = {
    name: clean.name,
    category: clean.category,
    baseColorHex: clean.baseColorHex,
    secondaryColorHex: clean.secondaryColorHex,
    roughness: clean.roughness,
    metalness: clean.metalness,
    repeatWidthIn: clean.repeatWidthIn,
    repeatHeightIn: clean.repeatHeightIn,
    swatchStoragePath: clean.swatchStoragePath,
    provenance: clean.provenance ? { ...clean.provenance } : null,
    updatedByUid: safeUid,
    updatedAt: serverTimestampValue,
  };
  if (includeCreatedAt) {
    payload.createdAt = serverTimestampValue;
  }
  return payload;
}

/**
 * Parses and validates a Firestore `/houses/{houseId}/materials/{materialId}` snapshot into a
 * typed `MaterialSpec`. Enforces `houseId`-scoped `swatchStoragePath` validation.
 * Returns `null` if `materialId` or required fields are missing/invalid.
 * @param {string} materialId
 * @param {unknown} raw
 * @param {string} houseId
 * @returns {MaterialSpec | null}
 */
export function parseFirestoreMaterialDoc(materialId, raw, houseId) {
  const safeId = typeof materialId === 'string' ? materialId.trim() : '';
  if (!SAFE_SWATCH_STEM_PATTERN.test(safeId) || !isPlainObject(raw)) {
    return null;
  }
  const cleanName = stripControlChars(raw.name, MAX_MATERIAL_NAME_LEN);
  if (!cleanName || !isValidMaterialCategory(raw.category)) {
    return null;
  }
  if (typeof raw.baseColorHex !== 'string' || !HEX_COLOR_6_PATTERN.test(raw.baseColorHex.trim())) {
    return null;
  }
  return createMaterialSpec({ ...raw, id: safeId }, houseId);
}
