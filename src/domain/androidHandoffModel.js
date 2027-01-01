/**
 * Pure domain contract for Web <-> Android ARCore Room Scanner deep-link handoff,
 * `intent://scan` URI construction, `/downloads?handoff=1` browser fallback URLs,
 * and 24-hour non-sensitive pending handoff persistence.
 * Zero DOM, Three.js, or credential/token dependencies.
 */

import { WallId } from './enums.js';
import { DEFAULT_ROOM_CONFIG, clampRoomConfigValue } from './roomConfig.js';
import { normalizeHandoffCode } from './roomScan.js';

export const ANDROID_SCAN_SCHEME = 'threedplanner';
export const ANDROID_SCAN_HOST = 'scan';
export const ANDROID_SCAN_PACKAGE = 'com.threedplanner.roomscanner';
export const PENDING_SCAN_HANDOFF_STORAGE_KEY = '3d_planner_pending_scan_handoff_v1';
export const PENDING_SCAN_HANDOFF_TTL_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_HANDOFF_ROOM_ID = 'default-room';
export const DEFAULT_HANDOFF_ROOM_NAME = 'Bedroom';
export const DEFAULT_HANDOFF_RETURN_PATH = '/';
export const DEFAULT_CANONICAL_ORIGIN = 'https://three-d-planner-c9d93.web.app';
export const ALLOWED_PRODUCTION_ORIGINS = Object.freeze(
  new Set([
    'https://three-d-planner-c9d93.web.app',
    'https://three-d-planner-c9d93.firebaseapp.com',
  ])
);

const LOOPBACK_HOSTNAMES = new Set(['127.0.0.1', 'localhost']);

const MAX_IDENTIFIER_LEN = 64;
const MAX_ROOM_NAME_LEN = 80;
const MAX_RETURN_PATH_LEN = 256;
const MAX_CLOCK_SKEW_MS = 60 * 1000;
const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const VALID_WALL_IDS = new Set(Object.values(WallId));

/**
 * @typedef {Object} StorageLike
 * @property {(key: string) => string | null} getItem
 * @property {(key: string, value: string) => void} setItem
 * @property {(key: string) => void} removeItem
 */

/**
 * @typedef {Object} ScanHandoffInput
 * @property {string | null} [houseId]
 * @property {string | null} [floorId]
 * @property {string | null} [roomId]
 * @property {string | null} [scanId]
 * @property {string | null} [roomName]
 * @property {import('./enums.js').WallIdValue | string | null} [wallId]
 * @property {number | string | null} [widthIn]
 * @property {number | string | null} [lengthIn]
 * @property {number | string | null} [ceilingHIn]
 * @property {number | string | null} [kneeWallHIn]
 * @property {string | null} [returnOrigin]
 * @property {string | null} [returnPath]
 */

/**
 * @typedef {Object} ScanHandoffContext
 * @property {string | null} houseId
 * @property {string | null} floorId
 * @property {string} roomId
 * @property {string | null} [scanId]
 * @property {string} roomName
 * @property {import('./enums.js').WallIdValue | null} wallId
 * @property {number} widthIn
 * @property {number} lengthIn
 * @property {number} ceilingHIn
 * @property {number} kneeWallHIn
 * @property {string} returnOrigin
 * @property {string} returnPath
 */

/**
 * @typedef {Object} PendingScanHandoff
 * @property {string | null} houseId
 * @property {string | null} floorId
 * @property {string} roomId
 * @property {string} roomName
 * @property {import('./enums.js').WallIdValue | null} wallId
 * @property {number} widthIn
 * @property {number} lengthIn
 * @property {number} ceilingHIn
 * @property {number} kneeWallHIn
 * @property {string} returnPath
 * @property {number} createdAtMs
 */

/**
 * @typedef {Object} InboundScanReturnParams
 * @property {string} handoffCode
 * @property {string} roomId
 * @property {string | null} houseId
 * @property {string | null} floorId
 * @property {string} [scanId]
 */

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Rejects prototype-polluting keys on untrusted JSON payloads.
 * @param {unknown} value
 * @returns {boolean}
 */
function hasForbiddenKeys(value) {
  if (!isPlainObject(value)) {
    return false;
  }
  return Object.keys(value).some((key) => FORBIDDEN_KEYS.has(key));
}

/**
 * Strips ASCII control characters and trims to `maxLen`.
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
 * Sanitizes an optional identifier (`houseId`, `floorId`), returning `null` if blank.
 * @param {unknown} raw
 * @returns {string | null}
 */
export function sanitizeOptionalId(raw) {
  const cleaned = stripControlChars(raw, MAX_IDENTIFIER_LEN);
  return cleaned.length > 0 ? cleaned : null;
}

/**
 * Sanitizes an optional `WallId` (`north` | `south` | `east` | `west`).
 * @param {unknown} raw
 * @returns {import('./enums.js').WallIdValue | null}
 */
export function sanitizeOptionalWallId(raw) {
  if (typeof raw !== 'string') {
    return null;
  }
  const normalized = raw.trim().toLowerCase();
  return VALID_WALL_IDS.has(/** @type {import('./enums.js').WallIdValue} */ (normalized))
    ? /** @type {import('./enums.js').WallIdValue} */ (normalized)
    : null;
}

/**
 * Sanitizes a same-origin relative return path, blocking open redirects (`//evil.com`, `/\`, schemes).
 * @param {unknown} raw
 * @returns {string}
 */
export function sanitizeReturnPath(raw) {
  const cleaned = stripControlChars(raw, MAX_RETURN_PATH_LEN);
  if (
    cleaned.length === 0 ||
    !cleaned.startsWith('/') ||
    cleaned.startsWith('//') ||
    cleaned.includes('\\')
  ) {
    return DEFAULT_HANDOFF_RETURN_PATH;
  }
  return cleaned;
}

/**
 * Validates and normalizes an origin against the strict CWE-601 allow-list
 * (canonical Firebase Hosting HTTPS origins on default port, or loopback `127.0.0.1` / `localhost`).
 * Returns `null` for any untrusted, credential-bearing, or non-allow-listed origin.
 * @param {unknown} raw
 * @returns {string | null}
 */
function parseAllowedReturnOrigin(raw) {
  if (typeof raw !== 'string') {
    return null;
  }
  const candidate = raw.trim();
  if (candidate.length === 0) {
    return null;
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.username !== '' || parsed.password !== '' || parsed.origin === 'null') {
      return null;
    }
    if (
      parsed.protocol === 'https:' &&
      parsed.port === '' &&
      ALLOWED_PRODUCTION_ORIGINS.has(parsed.origin)
    ) {
      return parsed.origin;
    }
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      LOOPBACK_HOSTNAMES.has(parsed.hostname.toLowerCase())
    ) {
      return parsed.origin;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Sanitizes an `http(s)` origin string against the strict cross-tier CWE-601 allow-list:
 * - `https://three-d-planner-c9d93.web.app`
 * - `https://three-d-planner-c9d93.firebaseapp.com`
 * - Loopback `http(s)://127.0.0.1(:port)` and `http(s)://localhost(:port)`
 * Falls back to `fallbackOrigin` only when `fallbackOrigin` itself passes the allow-list;
 * otherwise returns `DEFAULT_CANONICAL_ORIGIN`.
 * @param {unknown} rawOrigin
 * @param {string} [fallbackOrigin=DEFAULT_CANONICAL_ORIGIN]
 * @returns {string}
 */
export function sanitizeReturnOrigin(rawOrigin, fallbackOrigin = DEFAULT_CANONICAL_ORIGIN) {
  const validCandidate = parseAllowedReturnOrigin(rawOrigin);
  if (validCandidate !== null) {
    return validCandidate;
  }
  const validFallback = parseAllowedReturnOrigin(fallbackOrigin);
  return validFallback ?? DEFAULT_CANONICAL_ORIGIN;
}

/**
 * Builds a normalized, clamped `ScanHandoffContext` from partial input and a fallback `RoomConfig`.
 * @param {ScanHandoffInput} [input={}]
 * @param {Pick<import('./roomConfig.js').RoomConfig, 'width' | 'length' | 'ceilingH' | 'kneeWallH'>} [roomConfig=DEFAULT_ROOM_CONFIG]
 * @param {string} [defaultOrigin=DEFAULT_CANONICAL_ORIGIN]
 * @returns {ScanHandoffContext}
 */
export function createScanHandoffContext(
  input = {},
  roomConfig = DEFAULT_ROOM_CONFIG,
  defaultOrigin = DEFAULT_CANONICAL_ORIGIN
) {
  const roomId = stripControlChars(input.roomId, MAX_IDENTIFIER_LEN) || DEFAULT_HANDOFF_ROOM_ID;
  const roomName =
    stripControlChars(input.roomName, MAX_ROOM_NAME_LEN) || DEFAULT_HANDOFF_ROOM_NAME;

  const scanId = sanitizeOptionalId(input.scanId);
  return {
    houseId: sanitizeOptionalId(input.houseId),
    floorId: sanitizeOptionalId(input.floorId),
    roomId,
    ...(scanId ? { scanId } : {}),
    roomName,
    wallId: sanitizeOptionalWallId(input.wallId),
    widthIn: clampRoomConfigValue('width', input.widthIn ?? roomConfig.width),
    lengthIn: clampRoomConfigValue('length', input.lengthIn ?? roomConfig.length),
    ceilingHIn: clampRoomConfigValue('ceilingH', input.ceilingHIn ?? roomConfig.ceilingH),
    kneeWallHIn: clampRoomConfigValue('kneeWallH', input.kneeWallHIn ?? roomConfig.kneeWallH),
    returnOrigin: sanitizeReturnOrigin(input.returnOrigin, defaultOrigin),
    returnPath: sanitizeReturnPath(input.returnPath),
  };
}

/**
 * Serializes the shared Web <-> Android room scan query parameters in canonical order.
 * @param {ScanHandoffContext} context
 * @returns {URLSearchParams}
 */
export function buildScanQueryParams(context) {
  const params = new URLSearchParams();
  if (context.houseId) {
    params.set('houseId', context.houseId);
  }
  if (context.floorId) {
    params.set('floorId', context.floorId);
  }
  params.set('roomId', context.roomId);
  if (context.scanId) {
    params.set('scanId', context.scanId);
  }
  params.set('roomName', context.roomName);
  if (context.wallId) {
    params.set('wallId', context.wallId);
  }
  params.set('widthIn', String(context.widthIn));
  params.set('lengthIn', String(context.lengthIn));
  params.set('ceilingHIn', String(context.ceilingHIn));
  params.set('kneeWallHIn', String(context.kneeWallHIn));
  params.set('returnOrigin', context.returnOrigin);
  return params;
}

/**
 * Builds the relative `/downloads?handoff=1&...&returnPath=%2F` path for in-app navigation and links.
 * @param {ScanHandoffContext} context
 * @returns {string}
 */
export function buildDownloadsHandoffPath(context) {
  const params = new URLSearchParams();
  params.set('handoff', '1');
  for (const [key, value] of buildScanQueryParams(context).entries()) {
    params.set(key, value);
  }
  params.set('returnPath', context.returnPath);
  return `/downloads?${params.toString()}`;
}

/**
 * Builds the full `https://.../downloads?handoff=1&...&returnPath=%2F` fallback URL
 * used as `S.browser_fallback_url` in Android Chrome `intent://` navigation.
 * @param {ScanHandoffContext} context
 * @returns {string}
 */
export function buildDownloadsHandoffUrl(context) {
  return `${context.returnOrigin}${buildDownloadsHandoffPath(context)}`;
}

/**
 * Builds the outbound Android Chrome `intent://scan?...` URI with automatic `/downloads?handoff=1` fallback.
 * Format: `intent://scan?<query>#Intent;scheme=threedplanner;package=com.threedplanner.roomscanner;S.browser_fallback_url=${encodeURIComponent(fallbackUrl)};end`
 * @param {ScanHandoffContext} context
 * @returns {string}
 */
export function buildAndroidScanIntentUri(context) {
  const query = buildScanQueryParams(context).toString();
  const fallbackUrl = buildDownloadsHandoffUrl(context);
  return `intent://${ANDROID_SCAN_HOST}?${query}#Intent;scheme=${ANDROID_SCAN_SCHEME};package=${ANDROID_SCAN_PACKAGE};S.browser_fallback_url=${encodeURIComponent(fallbackUrl)};end`;
}

/**
 * Parses a URL query string (`?handoff=1&...` or `/app/scan?...`) into a `ScanHandoffContext`
 * when handoff or `/app/scan` parameters are present.
 * @param {string} search
 * @param {{
 *   roomConfig?: Pick<import('./roomConfig.js').RoomConfig, 'width' | 'length' | 'ceilingH' | 'kneeWallH'>,
 *   defaultOrigin?: string,
 *   requireHandoffFlag?: boolean,
 * } | string} [optionsOrDefaultOrigin={}]
 * @returns {ScanHandoffContext | null}
 */
export function parseScanHandoffSearch(search, optionsOrDefaultOrigin = {}) {
  const options =
    typeof optionsOrDefaultOrigin === 'string'
      ? { defaultOrigin: optionsOrDefaultOrigin }
      : optionsOrDefaultOrigin;
  const params = new URLSearchParams(search);
  const hasHandoffFlag = params.get('handoff') === '1';
  if (options.requireHandoffFlag && !hasHandoffFlag) {
    return null;
  }

  const fallbackRoom = options.roomConfig ?? DEFAULT_ROOM_CONFIG;
  const defaultOrigin = sanitizeReturnOrigin(options.defaultOrigin, DEFAULT_CANONICAL_ORIGIN);

  return createScanHandoffContext(
    {
      houseId: params.get('houseId'),
      floorId: params.get('floorId'),
      roomId: params.get('roomId'),
      scanId: params.get('scanId'),
      roomName: params.get('roomName'),
      wallId: params.get('wallId'),
      widthIn: params.get('widthIn'),
      lengthIn: params.get('lengthIn'),
      ceilingHIn: params.get('ceilingHIn'),
      kneeWallHIn: params.get('kneeWallHIn'),
      returnOrigin: params.get('returnOrigin'),
      returnPath: params.get('returnPath'),
    },
    fallbackRoom,
    defaultOrigin
  );
}

/**
 * Persists non-sensitive `PendingScanHandoff` room context to `localStorage` with a timestamp.
 * Never writes authentication tokens or credentials.
 * @param {ScanHandoffContext} context
 * @param {StorageLike | null | undefined} storage
 * @param {number} [nowMs=Date.now()]
 * @returns {PendingScanHandoff}
 */
export function savePendingScanHandoff(context, storage, nowMs = Date.now()) {
  /** @type {PendingScanHandoff} */
  const record = {
    houseId: context.houseId,
    floorId: context.floorId,
    roomId: context.roomId,
    roomName: context.roomName,
    wallId: context.wallId,
    widthIn: context.widthIn,
    lengthIn: context.lengthIn,
    ceilingHIn: context.ceilingHIn,
    kneeWallHIn: context.kneeWallHIn,
    returnPath: context.returnPath,
    createdAtMs: Math.round(nowMs),
  };

  if (storage) {
    try {
      storage.setItem(PENDING_SCAN_HANDOFF_STORAGE_KEY, JSON.stringify(record));
    } catch {
      // Fail gracefully when Web Storage is disabled or full.
    }
  }
  return record;
}

/**
 * @param {unknown} value
 * @returns {string | null}
 */
function asOptionalString(value) {
  return typeof value === 'string' ? value : null;
}

/**
 * @param {unknown} value
 * @returns {number | string | undefined}
 */
function asOptionalDimension(value) {
  return typeof value === 'number' || typeof value === 'string' ? value : undefined;
}

/**
 * @param {number} createdAtMs
 * @param {number} nowMs
 * @returns {boolean}
 */
function isWithinHandoffTtl(createdAtMs, nowMs) {
  return (
    Number.isFinite(createdAtMs) &&
    createdAtMs > 0 &&
    createdAtMs <= nowMs + MAX_CLOCK_SKEW_MS &&
    nowMs - createdAtMs <= PENDING_SCAN_HANDOFF_TTL_MS
  );
}

/**
 * Reads and JSON-parses the raw stored pending handoff payload, returning `null` if absent or invalid.
 * @param {StorageLike} storage
 * @returns {Record<string, unknown> | null}
 */
function readRawPendingRecord(storage) {
  /** @type {string | null} */
  let rawText = null;
  try {
    rawText = storage.getItem(PENDING_SCAN_HANDOFF_STORAGE_KEY);
  } catch {
    return null;
  }
  if (!rawText) {
    return null;
  }
  try {
    const parsed = JSON.parse(rawText);
    if (!isPlainObject(parsed) || hasForbiddenKeys(parsed)) {
      clearPendingScanHandoff(storage);
      return null;
    }
    return parsed;
  } catch {
    clearPendingScanHandoff(storage);
    return null;
  }
}

/**
 * Loads and validates a stored `PendingScanHandoff` record, enforcing the 24h TTL.
 * Automatically purges expired or malformed entries.
 * @param {StorageLike | null | undefined} storage
 * @param {number} [nowMs=Date.now()]
 * @returns {PendingScanHandoff | null}
 */
export function loadPendingScanHandoff(storage, nowMs = Date.now()) {
  if (!storage) {
    return null;
  }
  const parsed = readRawPendingRecord(storage);
  if (!parsed) {
    return null;
  }

  const createdAtMs = Number(parsed.createdAtMs);
  if (!isWithinHandoffTtl(createdAtMs, nowMs)) {
    clearPendingScanHandoff(storage);
    return null;
  }

  const sanitized = createScanHandoffContext({
    houseId: asOptionalString(parsed.houseId),
    floorId: asOptionalString(parsed.floorId),
    roomId: asOptionalString(parsed.roomId),
    roomName: asOptionalString(parsed.roomName),
    wallId: asOptionalString(parsed.wallId),
    widthIn: asOptionalDimension(parsed.widthIn),
    lengthIn: asOptionalDimension(parsed.lengthIn),
    ceilingHIn: asOptionalDimension(parsed.ceilingHIn),
    kneeWallHIn: asOptionalDimension(parsed.kneeWallHIn),
    returnPath: asOptionalString(parsed.returnPath),
  });

  return {
    houseId: sanitized.houseId,
    floorId: sanitized.floorId,
    roomId: sanitized.roomId,
    roomName: sanitized.roomName,
    wallId: sanitized.wallId,
    widthIn: sanitized.widthIn,
    lengthIn: sanitized.lengthIn,
    ceilingHIn: sanitized.ceilingHIn,
    kneeWallHIn: sanitized.kneeWallHIn,
    returnPath: sanitized.returnPath,
    createdAtMs: Math.round(createdAtMs),
  };
}

/**
 * Removes any stored `PendingScanHandoff` from `localStorage`.
 * @param {StorageLike | null | undefined} storage
 */
export function clearPendingScanHandoff(storage) {
  if (!storage) {
    return;
  }
  try {
    storage.removeItem(PENDING_SCAN_HANDOFF_STORAGE_KEY);
  } catch {
    // Ignore storage removal errors.
  }
}

/**
 * Parses an inbound return deep-link query (`/?handoffCode=AB3K7M&roomId=...`) from Android.
 * Returns `null` when `handoffCode` is absent or invalid.
 * @param {string} search
 * @returns {InboundScanReturnParams | null}
 */
export function parseInboundReturnSearch(search) {
  const params = new URLSearchParams(search);
  const rawCode = params.get('handoffCode');
  const handoffCode = normalizeHandoffCode(rawCode);
  if (!handoffCode) {
    return null;
  }
  const scanId = sanitizeOptionalId(params.get('scanId'));
  return {
    handoffCode,
    roomId: stripControlChars(params.get('roomId'), MAX_IDENTIFIER_LEN) || DEFAULT_HANDOFF_ROOM_ID,
    houseId: sanitizeOptionalId(params.get('houseId')),
    floorId: sanitizeOptionalId(params.get('floorId')),
    ...(scanId ? { scanId } : {}),
  };
}

/**
 * Removes `handoffCode` (and optional transient `handoff` query flag) from a URL path/search/hash
 * so `window.history.replaceState` keeps the browser address bar clean without reloading.
 * @param {string} pathname
 * @param {string} search
 * @param {string} [hash='']
 * @returns {string}
 */
export function buildCleanUrlWithoutHandoffCode(pathname, search, hash = '') {
  const params = new URLSearchParams(search);
  params.delete('handoffCode');
  params.delete('scanId');
  const nextQuery = params.toString();
  const safePath = pathname || '/';
  return `${safePath}${nextQuery ? `?${nextQuery}` : ''}${hash}`;
}
