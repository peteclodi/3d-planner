/**
 * Pure domain models, validation, device detection, and version comparison
 * for the `/downloads` page and Web auto-update checker (Gravitation paradigm).
 * Zero DOM or Three.js dependencies.
 */

export const DownloadPlatform = Object.freeze({
  ANDROID: 'android',
  WEB: 'web',
});

export const ArtifactFormat = Object.freeze({
  APK: 'apk',
});

export const DetectedDevice = Object.freeze({
  ANDROID: 'android',
  CHROME_OS: 'chrome-os',
  WINDOWS: 'windows',
  APPLE: 'apple',
  LINUX: 'linux',
  UNKNOWN: 'unknown',
});

export const ALLOWED_DOWNLOAD_URL_PREFIXES = Object.freeze([
  'https://github.com/peteclodi/3d-planner/releases/download/',
  '/downloads/files/',
]);

const ALLOWED_RUN_URL_PREFIX = 'https://github.com/peteclodi/3d-planner/releases/';
const PLATFORM_VALUES = new Set(Object.values(DownloadPlatform));
const FORMAT_VALUES = new Set(Object.values(ArtifactFormat));
const SHA256_PATTERN = /^[a-f0-9]{64}$/i;

/** @typedef {typeof DownloadPlatform[keyof typeof DownloadPlatform]} DownloadPlatformValue */
/** @typedef {typeof ArtifactFormat[keyof typeof ArtifactFormat]} ArtifactFormatValue */
/** @typedef {typeof DetectedDevice[keyof typeof DetectedDevice]} DetectedDeviceValue */

/**
 * @typedef {Object} DownloadArtifact
 * @property {string} id
 * @property {DownloadPlatformValue} platform
 * @property {ArtifactFormatValue} format
 * @property {string} label
 * @property {string} filename
 * @property {string} url
 * @property {string} arch
 * @property {string} contentType
 * @property {number} sizeBytes
 * @property {string} sha256
 * @property {boolean} recommended
 */

/**
 * @typedef {Object} DownloadsManifest
 * @property {number} schemaVersion
 * @property {string} appVersion
 * @property {string} commitSha
 * @property {string} shortSha
 * @property {string} builtAt
 * @property {string | null} runId
 * @property {string | null} androidSigningMode
 * @property {string | null} runUrl
 * @property {DownloadArtifact[]} artifacts
 */

/**
 * @typedef {Object} WebVersionManifest
 * @property {number} schemaVersion
 * @property {string} appVersion
 * @property {string} buildHash
 * @property {string} commitSha
 * @property {string} shortSha
 * @property {string} builtAt
 */

/**
 * @typedef {Object} LocalWebVersionInfo
 * @property {string} appVersion
 * @property {string} buildHash
 * @property {string} commitSha
 * @property {string} builtAt
 */

export const FALLBACK_DOWNLOAD_URLS = Object.freeze({
  [ArtifactFormat.APK]: '/downloads/files/3d-planner-room-scanner-android.apk',
});

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * @param {unknown} value
 * @returns {value is string}
 */
function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Checks whether an artifact URL matches the strict allow-list.
 * @param {string} url
 * @returns {boolean}
 */
export function isSafeDownloadUrl(url) {
  return ALLOWED_DOWNLOAD_URL_PREFIXES.some((prefix) => url.startsWith(prefix));
}

/**
 * Detects coarse user device class from UA/platform strings for CTA highlighting.
 * @param {string} userAgent
 * @param {string} [platform='']
 * @returns {DetectedDeviceValue}
 */
export function detectUserDevice(userAgent, platform = '') {
  const ua = userAgent.toLowerCase();
  const plat = platform.toLowerCase();

  if (ua.includes('cros') || plat.includes('cros')) {
    return DetectedDevice.CHROME_OS;
  }
  if (ua.includes('android')) {
    return DetectedDevice.ANDROID;
  }
  if (ua.includes('win') || plat.includes('win')) {
    return DetectedDevice.WINDOWS;
  }
  if (
    ua.includes('ipad') ||
    ua.includes('iphone') ||
    ua.includes('ipod') ||
    ua.includes('macintosh') ||
    plat.includes('mac')
  ) {
    return DetectedDevice.APPLE;
  }
  if (ua.includes('linux') || plat.includes('linux')) {
    return DetectedDevice.LINUX;
  }
  return DetectedDevice.UNKNOWN;
}

/**
 * Returns the recommended download platform for a detected device.
 * @param {DetectedDeviceValue} device
 * @returns {DownloadPlatformValue}
 */
export function recommendedPlatformForDevice(device) {
  if (device === DetectedDevice.ANDROID) {
    return DownloadPlatform.ANDROID;
  }
  return DownloadPlatform.WEB;
}

/**
 * Formats byte counts cleanly (e.g., 19.2 MB).
 * @param {number} bytes
 * @returns {string}
 */
export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '—';
  }
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unitIdx = 0;
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024;
    unitIdx += 1;
  }
  const decimals = unitIdx >= 2 ? 1 : 0;
  return `${value.toFixed(decimals)} ${units[unitIdx]}`;
}

/**
 * Formats an ISO-8601 build timestamp for UI display.
 * @param {string} isoString
 * @returns {string}
 */
export function formatBuildDate(isoString) {
  const trimmed = String(isoString || '').trim();
  if (trimmed.length === 0) {
    return 'Latest build';
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return 'Latest build';
  }
  return parsed.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/**
 * Checks whether a filename is a safe single-segment basename.
 * @param {unknown} filename
 * @returns {filename is string}
 */
function isSafeFilename(filename) {
  return (
    isNonEmptyString(filename) &&
    !filename.includes('/') &&
    !filename.includes('\\') &&
    !filename.includes('..')
  );
}

/**
 * Checks whether artifact identity and URL fields pass allow-list checks.
 * @param {Record<string, unknown>} raw
 * @returns {boolean}
 */
function hasValidArtifactIdentity(raw) {
  return (
    isNonEmptyString(raw.id) &&
    isNonEmptyString(raw.platform) &&
    PLATFORM_VALUES.has(/** @type {DownloadPlatformValue} */ (raw.platform)) &&
    isNonEmptyString(raw.format) &&
    FORMAT_VALUES.has(/** @type {ArtifactFormatValue} */ (raw.format)) &&
    isNonEmptyString(raw.label) &&
    isSafeFilename(raw.filename) &&
    isNonEmptyString(raw.url) &&
    isSafeDownloadUrl(raw.url)
  );
}

/**
 * Checks whether artifact metadata fields (arch, MIME, size, hash, flag) are valid.
 * @param {Record<string, unknown>} raw
 * @returns {boolean}
 */
function hasValidArtifactMeta(raw) {
  return (
    isNonEmptyString(raw.arch) &&
    isNonEmptyString(raw.contentType) &&
    typeof raw.sizeBytes === 'number' &&
    Number.isFinite(raw.sizeBytes) &&
    raw.sizeBytes > 0 &&
    isNonEmptyString(raw.sha256) &&
    SHA256_PATTERN.test(raw.sha256) &&
    typeof raw.recommended === 'boolean'
  );
}

/**
 * @param {unknown} raw
 * @returns {DownloadArtifact | null}
 */
function parseArtifact(raw) {
  if (!isRecord(raw) || !hasValidArtifactIdentity(raw) || !hasValidArtifactMeta(raw)) {
    return null;
  }

  return {
    id: /** @type {string} */ (raw.id),
    platform: /** @type {DownloadPlatformValue} */ (raw.platform),
    format: /** @type {ArtifactFormatValue} */ (raw.format),
    label: /** @type {string} */ (raw.label),
    filename: /** @type {string} */ (raw.filename),
    url: /** @type {string} */ (raw.url),
    arch: /** @type {string} */ (raw.arch),
    contentType: /** @type {string} */ (raw.contentType),
    sizeBytes: /** @type {number} */ (raw.sizeBytes),
    sha256: /** @type {string} */ (raw.sha256).toLowerCase(),
    recommended: /** @type {boolean} */ (raw.recommended),
  };
}

/**
 * @param {Record<string, unknown>} raw
 * @returns {boolean}
 */
function hasValidManifestHeader(raw) {
  return (
    raw.schemaVersion === 1 &&
    isNonEmptyString(raw.appVersion) &&
    isNonEmptyString(raw.commitSha) &&
    isNonEmptyString(raw.shortSha) &&
    isNonEmptyString(raw.builtAt) &&
    Array.isArray(raw.artifacts)
  );
}

/**
 * @param {unknown} signing
 * @returns {string | null}
 */
function sanitizeSigningMode(signing) {
  return signing === 'release' || signing === 'debug' ? signing : null;
}

/**
 * Parses and validates a native downloads manifest JSON object.
 * @param {unknown} raw
 * @returns {DownloadsManifest | null}
 */
export function parseDownloadsManifest(raw) {
  if (!isRecord(raw) || !hasValidManifestHeader(raw)) {
    return null;
  }

  /** @type {DownloadArtifact[]} */
  const parsedArtifacts = [];
  for (const item of /** @type {unknown[]} */ (raw.artifacts)) {
    const valid = parseArtifact(item);
    if (valid !== null) {
      parsedArtifacts.push(valid);
    }
  }
  if (parsedArtifacts.length === 0) {
    return null;
  }

  const runId = typeof raw.runId === 'string' && /^[0-9]+$/.test(raw.runId) ? raw.runId : null;
  const runUrl =
    typeof raw.runUrl === 'string' && raw.runUrl.startsWith(ALLOWED_RUN_URL_PREFIX)
      ? raw.runUrl
      : null;

  return {
    schemaVersion: 1,
    appVersion: /** @type {string} */ (raw.appVersion).trim(),
    commitSha: /** @type {string} */ (raw.commitSha).trim(),
    shortSha: /** @type {string} */ (raw.shortSha).trim(),
    builtAt: /** @type {string} */ (raw.builtAt).trim(),
    runId,
    androidSigningMode: sanitizeSigningMode(raw.androidSigningMode),
    runUrl,
    artifacts: parsedArtifacts,
  };
}

/**
 * Parses a semantic version string into `[major, minor, patch]`.
 * @param {string} raw
 * @returns {[number, number, number] | null}
 */
function parseSemverTuple(raw) {
  const clean = raw.trim().replace(/^v/i, '');
  const parts = clean.split('.');
  if (parts.length < 3) {
    return null;
  }
  const major = Number.parseInt(parts[0] ?? '', 10);
  const minor = Number.parseInt(parts[1] ?? '', 10);
  const patch = Number.parseInt((parts[2] ?? '').split('-')[0] ?? '', 10);
  if (!Number.isFinite(major) || !Number.isFinite(minor) || !Number.isFinite(patch)) {
    return null;
  }
  return [major, minor, patch];
}

/**
 * Parses and validates the web `/version.json` manifest.
 * @param {unknown} raw
 * @returns {WebVersionManifest | null}
 */
export function parseWebVersionManifest(raw) {
  if (!isRecord(raw)) {
    return null;
  }
  const { schemaVersion, appVersion, buildHash, commitSha, shortSha, builtAt } = raw;
  if (
    schemaVersion !== 1 ||
    !isNonEmptyString(appVersion) ||
    !isNonEmptyString(buildHash) ||
    !isNonEmptyString(builtAt)
  ) {
    return null;
  }
  const safeCommit = isNonEmptyString(commitSha) ? commitSha.trim() : '';
  const safeShort = isNonEmptyString(shortSha) ? shortSha.trim() : safeCommit.slice(0, 7) || 'dev';
  return {
    schemaVersion: 1,
    appVersion: appVersion.trim(),
    buildHash: buildHash.trim(),
    commitSha: safeCommit,
    shortSha: safeShort,
    builtAt: builtAt.trim(),
  };
}

/**
 * Compares local embedded web version metadata against fetched `/version.json`.
 * Never recommends a downgrade on older semver or older build timestamp.
 * @param {LocalWebVersionInfo} local
 * @param {WebVersionManifest} remote
 * @returns {boolean}
 */
export function isRemoteWebVersionNewer(local, remote) {
  const lv = parseSemverTuple(local.appVersion);
  const rv = parseSemverTuple(remote.appVersion);
  if (lv !== null && rv !== null) {
    for (let i = 0; i < 3; i += 1) {
      if (rv[i] > lv[i]) {
        return true;
      }
      if (rv[i] < lv[i]) {
        return false;
      }
    }
  } else if (remote.appVersion !== local.appVersion) {
    return true;
  }

  const localMs = Date.parse(local.builtAt);
  const remoteMs = Date.parse(remote.builtAt);
  if (!Number.isNaN(localMs) && !Number.isNaN(remoteMs)) {
    if (remoteMs > localMs) {
      return true;
    }
    if (remoteMs < localMs) {
      return false;
    }
  } else if (remote.builtAt !== local.builtAt) {
    return true;
  }

  return remote.buildHash !== local.buildHash;
}
