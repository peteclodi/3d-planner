/**
 * Client for importing room scans from the same-origin Vision Solver handoff API
 * (`/api/vision/v1/handoff/{code}`) or local exported `.json` scan files.
 * Validates all payloads through pure domain rules before returning them.
 */

import {
  MAX_SCAN_JSON_BYTES,
  normalizeHandoffCode,
  parseAndValidateRoomScanJson,
  validateAndClampRoomScan,
} from '../domain/roomScan.js';

export const DEFAULT_HANDOFF_TIMEOUT_MS = 10_000;

export const RoomScanImportErrorCode = Object.freeze({
  INVALID_CODE: 'INVALID_CODE',
  BAD_REQUEST: 'BAD_REQUEST',
  UNAUTHORIZED: 'UNAUTHORIZED',
  NOT_FOUND: 'NOT_FOUND',
  RATE_LIMITED: 'RATE_LIMITED',
  SERVER_ERROR: 'SERVER_ERROR',
  HTTP_ERROR: 'HTTP_ERROR',
  TIMEOUT: 'TIMEOUT',
  NETWORK_ERROR: 'NETWORK_ERROR',
  INVALID_RESPONSE: 'INVALID_RESPONSE',
  FILE_TOO_LARGE: 'FILE_TOO_LARGE',
  FILE_READ_ERROR: 'FILE_READ_ERROR',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
});

/**
 * @typedef {typeof RoomScanImportErrorCode[keyof typeof RoomScanImportErrorCode]} RoomScanImportErrorCodeValue
 */

/**
 * @typedef {Object} FetchScanOptions
 * @property {string} [baseUrl]
 * @property {number} [timeoutMs]
 * @property {typeof fetch} [fetchImpl]
 * @property {string} [appCheckToken]
 * @property {() => (string | null | undefined | Promise<string | null | undefined>)} [getAppCheckToken]
 * @property {string} [idToken]
 * @property {() => (string | null | undefined | Promise<string | null | undefined>)} [getIdToken]
 * @property {AbortSignal} [signal]
 */

/**
 * Structured error thrown by RoomScanImportClient operations with user-friendly messaging.
 */
export class RoomScanImportError extends Error {
  /**
   * @param {string} message
   * @param {RoomScanImportErrorCodeValue} code
   * @param {number | null} [status=null]
   */
  constructor(message, code, status = null) {
    super(message);
    this.name = 'RoomScanImportError';
    /** @type {RoomScanImportErrorCodeValue} */
    this.code = code;
    /** @type {number | null} */
    this.status = status;
  }
}

/**
 * Maps a non-OK HTTP status from the vision handoff endpoint to a structured error.
 * @param {number} status
 * @returns {RoomScanImportError}
 */
function mapHttpStatusError(status) {
  if (status === 400) {
    return new RoomScanImportError(
      'The handoff code was rejected as invalid. Double-check the 6 characters and try again.',
      RoomScanImportErrorCode.BAD_REQUEST,
      status
    );
  }
  if (status === 401 || status === 403) {
    return new RoomScanImportError(
      'App verification failed. Reload the planner and try again.',
      RoomScanImportErrorCode.UNAUTHORIZED,
      status
    );
  }
  if (status === 404) {
    return new RoomScanImportError(
      'Scan code not found or expired. Handoff codes expire after 15 minutes — generate a new code on your phone.',
      RoomScanImportErrorCode.NOT_FOUND,
      status
    );
  }
  if (status === 429) {
    return new RoomScanImportError(
      'Too many scan lookup requests. Please wait a moment and try again.',
      RoomScanImportErrorCode.RATE_LIMITED,
      status
    );
  }
  if (status >= 500) {
    return new RoomScanImportError(
      'The room scan service is temporarily unavailable. Try again shortly or upload a JSON scan file.',
      RoomScanImportErrorCode.SERVER_ERROR,
      status
    );
  }
  return new RoomScanImportError(
    `Unable to load room scan (HTTP ${status}).`,
    RoomScanImportErrorCode.HTTP_ERROR,
    status
  );
}

/**
 * Resolves an optional Firebase App Check token from direct string or async hook.
 * @param {FetchScanOptions} options
 * @returns {Promise<string | null>}
 */
async function resolveAppCheckToken(options) {
  if (typeof options.appCheckToken === 'string' && options.appCheckToken.trim().length > 0) {
    return options.appCheckToken.trim();
  }
  if (typeof options.getAppCheckToken !== 'function') {
    return null;
  }
  try {
    const token = await options.getAppCheckToken();
    return typeof token === 'string' && token.trim().length > 0 ? token.trim() : null;
  } catch {
    return null;
  }
}

/**
 * Resolves an optional Firebase Auth Bearer ID token from direct string or async hook.
 * Never logs credentials or tokens.
 * @param {FetchScanOptions} options
 * @returns {Promise<string | null>}
 */
async function resolveIdToken(options) {
  if (typeof options.idToken === 'string' && options.idToken.trim().length > 0) {
    return options.idToken.trim();
  }
  if (typeof options.getIdToken !== 'function') {
    return null;
  }
  try {
    const token = await options.getIdToken();
    return typeof token === 'string' && token.trim().length > 0 ? token.trim() : null;
  } catch {
    return null;
  }
}

/**
 * Unwraps an optional `{ bundle }` envelope if the server wraps RoomScanBundle.
 * @param {unknown} payload
 * @returns {unknown}
 */
function unwrapHandoffPayload(payload) {
  if (
    typeof payload === 'object' &&
    payload !== null &&
    !Array.isArray(payload) &&
    !('walls' in payload) &&
    !('wallId' in payload) &&
    'bundle' in payload &&
    typeof (/** @type {Record<string, unknown>} */ (payload).bundle) === 'object'
  ) {
    return /** @type {Record<string, unknown>} */ (payload).bundle;
  }
  return payload;
}

/**
 * Executes the HTTP GET with an AbortController timeout and optional external abort signal.
 * @param {typeof fetch} fetchImpl
 * @param {string} url
 * @param {Record<string, string>} headers
 * @param {number} timeoutMs
 * @param {AbortSignal | undefined} externalSignal
 * @returns {Promise<Response>}
 */
async function performTimedFetch(fetchImpl, url, headers, timeoutMs, externalSignal) {
  if (externalSignal?.aborted) {
    throw new RoomScanImportError('Scan lookup was cancelled.', RoomScanImportErrorCode.TIMEOUT);
  }

  const controller = new AbortController();
  let timedOut = false;
  const timerId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    return await fetchImpl(url, {
      method: 'GET',
      headers,
      credentials: 'same-origin',
      signal: controller.signal,
    });
  } catch (err) {
    if (timedOut || (err instanceof Error && err.name === 'AbortError')) {
      throw new RoomScanImportError(
        'Scan lookup timed out. Check your connection and try again.',
        RoomScanImportErrorCode.TIMEOUT
      );
    }
    throw new RoomScanImportError(
      'Could not reach the room scan service. Check your connection or upload a local JSON scan file.',
      RoomScanImportErrorCode.NETWORK_ERROR
    );
  } finally {
    clearTimeout(timerId);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

/**
 * Parses and validates an OK HTTP response from the handoff endpoint.
 * @param {Response} response
 * @param {import('../domain/roomConfig.js').RoomConfig} roomConfig
 * @returns {Promise<import('../domain/roomScan.js').RoomScanBundle>}
 */
async function parseHandoffResponse(response, roomConfig) {
  /** @type {unknown} */
  let rawPayload;
  try {
    rawPayload = await response.json();
  } catch {
    throw new RoomScanImportError(
      'The server returned an unreadable scan payload.',
      RoomScanImportErrorCode.INVALID_RESPONSE,
      response.status
    );
  }

  try {
    return validateAndClampRoomScan(unwrapHandoffPayload(rawPayload), roomConfig);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Room scan payload failed validation.';
    throw new RoomScanImportError(
      message,
      RoomScanImportErrorCode.VALIDATION_ERROR,
      response.status
    );
  }
}

/**
 * Fetches and validates a RoomScanBundle from `/api/vision/v1/handoff/{code}`.
 * @param {string} rawCode
 * @param {import('../domain/roomConfig.js').RoomConfig} roomConfig
 * @param {FetchScanOptions} [options={}]
 * @returns {Promise<import('../domain/roomScan.js').RoomScanBundle>}
 */
export async function fetchScanByHandoffCode(rawCode, roomConfig, options = {}) {
  const code = normalizeHandoffCode(rawCode);
  if (!code) {
    throw new RoomScanImportError(
      'Enter a valid 6-character handoff code (letters and digits, excluding I, L, O, U).',
      RoomScanImportErrorCode.INVALID_CODE
    );
  }

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    throw new RoomScanImportError(
      'Network fetch is unavailable in this environment.',
      RoomScanImportErrorCode.NETWORK_ERROR
    );
  }

  const timeoutMs =
    typeof options.timeoutMs === 'number' && options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_HANDOFF_TIMEOUT_MS;
  const baseUrl = typeof options.baseUrl === 'string' ? options.baseUrl.replace(/\/+$/, '') : '';
  const url = `${baseUrl}/api/vision/v1/handoff/${encodeURIComponent(code)}`;

  /** @type {Record<string, string>} */
  const headers = { Accept: 'application/json' };
  const [appCheckToken, idToken] = await Promise.all([
    resolveAppCheckToken(options),
    resolveIdToken(options),
  ]);
  if (appCheckToken) {
    headers['X-Firebase-AppCheck'] = appCheckToken;
  }
  if (idToken) {
    headers.Authorization = `Bearer ${idToken}`;
  }

  const response = await performTimedFetch(fetchImpl, url, headers, timeoutMs, options.signal);
  if (!response.ok) {
    throw mapHttpStatusError(response.status);
  }
  return parseHandoffResponse(response, roomConfig);
}

/**
 * Fallback UTF-8 file text reader using FileReader when `File.text()` is unavailable.
 * @param {Blob} file
 * @returns {Promise<string>}
 */
function readBlobViaFileReader(file) {
  return new Promise((resolve, reject) => {
    if (typeof FileReader !== 'function') {
      reject(
        new RoomScanImportError(
          'File reading is not supported in this environment.',
          RoomScanImportErrorCode.FILE_READ_ERROR
        )
      );
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      resolve(typeof reader.result === 'string' ? reader.result : '');
    };
    reader.onerror = () => {
      reject(
        new RoomScanImportError(
          'Failed to read the selected room scan file.',
          RoomScanImportErrorCode.FILE_READ_ERROR
        )
      );
    };
    reader.readAsText(file);
  });
}

/**
 * Reads and validates a local room scan `.json` file, enforcing the 256 KB size cap.
 * @param {File | Blob} file
 * @param {import('../domain/roomConfig.js').RoomConfig} roomConfig
 * @returns {Promise<import('../domain/roomScan.js').RoomScanBundle>}
 */
export async function readScanFromFile(file, roomConfig) {
  if (!file || typeof file.size !== 'number') {
    throw new RoomScanImportError(
      'Select a valid room scan JSON file.',
      RoomScanImportErrorCode.FILE_READ_ERROR
    );
  }
  if (file.size > MAX_SCAN_JSON_BYTES) {
    throw new RoomScanImportError(
      'Room scan file exceeds the 256 KB size limit.',
      RoomScanImportErrorCode.FILE_TOO_LARGE
    );
  }

  let text = '';
  try {
    text = typeof file.text === 'function' ? await file.text() : await readBlobViaFileReader(file);
  } catch (err) {
    if (err instanceof RoomScanImportError) {
      throw err;
    }
    throw new RoomScanImportError(
      'Failed to read the selected room scan file.',
      RoomScanImportErrorCode.FILE_READ_ERROR
    );
  }

  try {
    return parseAndValidateRoomScanJson(text, roomConfig);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Room scan file is invalid.';
    throw new RoomScanImportError(message, RoomScanImportErrorCode.VALIDATION_ERROR);
  }
}

/**
 * Configurable client wrapper for fetching handoff scans and reading local JSON files.
 */
export class RoomScanImportClient {
  /**
   * @param {FetchScanOptions} [defaultOptions={}]
   */
  constructor(defaultOptions = {}) {
    /** @private */
    this.defaultOptions = { ...defaultOptions };
  }

  /**
   * @param {string} rawCode
   * @param {import('../domain/roomConfig.js').RoomConfig} roomConfig
   * @param {FetchScanOptions} [overrides={}]
   * @returns {Promise<import('../domain/roomScan.js').RoomScanBundle>}
   */
  fetchByHandoffCode(rawCode, roomConfig, overrides = {}) {
    return fetchScanByHandoffCode(rawCode, roomConfig, {
      ...this.defaultOptions,
      ...overrides,
    });
  }

  /**
   * @param {File | Blob} file
   * @param {import('../domain/roomConfig.js').RoomConfig} roomConfig
   * @returns {Promise<import('../domain/roomScan.js').RoomScanBundle>}
   */
  readFromFile(file, roomConfig) {
    return readScanFromFile(file, roomConfig);
  }
}
