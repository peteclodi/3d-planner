import {
  buildAndroidScanIntentUri,
  clearPendingScanHandoff,
  createScanHandoffContext,
  loadPendingScanHandoff,
  parseScanHandoffSearch,
  savePendingScanHandoff,
} from './domain/androidHandoffModel.js';
import {
  ArtifactFormat,
  detectUserDevice,
  DownloadPlatform,
  FALLBACK_DOWNLOAD_URLS,
  formatBuildDate,
  formatBytes,
  parseDownloadsManifest,
  recommendedPlatformForDevice,
} from './domain/downloadsModel.js';
import { formatDecimalFeet } from './domain/geometryMath.js';
import {
  getLocalWebVersion,
  WebUpdateController,
  WebUpdateState,
} from './integrations/webUpdateController.js';
import { clearElement, createElement, mustGetElement } from './ui/domUtils.js';
import { ThemeSwitcherView } from './ui/themeManager.js';

const MANIFEST_ENDPOINT = '/downloads/manifest.json';

/**
 * Safely returns `window.localStorage` when available.
 * @returns {import('./domain/androidHandoffModel.js').StorageLike | null}
 */
function getSafeLocalStorage() {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

/**
 * Resolves active `ScanHandoffContext` from `?handoff=1&...` URL query parameters
 * or a fresh 24-hour `PendingScanHandoff` entry in `localStorage`.
 * @param {string} search
 * @param {string} origin
 * @param {import('./domain/androidHandoffModel.js').StorageLike | null} storage
 * @returns {import('./domain/androidHandoffModel.js').ScanHandoffContext | null}
 */
export function resolveDownloadsHandoffContext(search, origin, storage) {
  const stored = loadPendingScanHandoff(storage);
  const fallbackRoom = stored
    ? {
        width: stored.widthIn,
        length: stored.lengthIn,
        ceilingH: stored.ceilingHIn,
        kneeWallH: stored.kneeWallHIn,
      }
    : undefined;

  const fromSearch = parseScanHandoffSearch(search, {
    roomConfig: fallbackRoom,
    defaultOrigin: origin,
    requireHandoffFlag: true,
  });
  if (fromSearch) {
    savePendingScanHandoff(fromSearch, storage);
    return fromSearch;
  }

  if (!stored) {
    return null;
  }
  return createScanHandoffContext(
    {
      houseId: stored.houseId,
      floorId: stored.floorId,
      roomId: stored.roomId,
      roomName: stored.roomName,
      wallId: stored.wallId,
      widthIn: stored.widthIn,
      lengthIn: stored.lengthIn,
      ceilingHIn: stored.ceilingHIn,
      kneeWallHIn: stored.kneeWallHIn,
      returnOrigin: origin,
      returnPath: stored.returnPath,
    },
    fallbackRoom
  );
}

/**
 * Formats the preserved room context summary for `#handoff-room-context`.
 * @param {import('./domain/androidHandoffModel.js').ScanHandoffContext} context
 * @returns {string}
 */
export function formatHandoffRoomSummary(context) {
  const wallSuffix = context.wallId ? ` • Wall: ${context.wallId.toUpperCase()}` : '';
  return `Preserved room: ${context.roomName} • ${context.widthIn}" × ${context.lengthIn}" (${formatDecimalFeet(context.widthIn)} × ${formatDecimalFeet(context.lengthIn)}) • Ceil ${context.ceilingHIn}" • Knee ${context.kneeWallHIn}"${wallSuffix}`;
}

/**
 * Copies text to clipboard safely and toggles button label briefly.
 * @param {string} text
 * @param {HTMLButtonElement} button
 */
async function copyWithFeedback(text, button) {
  const original = button.textContent || 'Copy';
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = 'Copied!';
  } catch {
    button.textContent = 'Failed';
  }
  window.setTimeout(() => {
    button.textContent = original;
  }, 1600);
}

/**
 * Builds the SHA-256 verification rows safely using DOM APIs (zero innerHTML).
 * @param {HTMLElement} listEl
 * @param {import('./domain/downloadsModel.js').DownloadsManifest} manifest
 */
function renderChecksums(listEl, manifest) {
  clearElement(listEl);
  for (const item of manifest.artifacts) {
    const copyBtn = createElement('button', {
      className: 'dl-copy-btn',
      textContent: 'Copy',
      attrs: {
        type: 'button',
        'aria-label': `Copy SHA-256 for ${item.filename}`,
      },
    });
    copyBtn.addEventListener('click', () => {
      void copyWithFeedback(item.sha256, copyBtn);
    });

    const row = createElement('div', { className: 'dl-checksum-row' }, [
      createElement('div', { className: 'dl-checksum-meta' }, [
        createElement('span', { textContent: item.filename }),
        createElement('span', { className: 'dl-mono', textContent: formatBytes(item.sizeBytes) }),
      ]),
      createElement('div', { className: 'dl-checksum-hash-wrap' }, [
        createElement('code', {
          className: 'dl-mono dl-checksum-hash',
          textContent: item.sha256,
          attrs: { tabindex: '0' },
        }),
        copyBtn,
      ]),
    ]);
    listEl.appendChild(row);
  }
}

/**
 * Mounts the 2-step guided sideload & auto-resume banner (`#handoff-resume-banner`)
 * when `?handoff=1` or a fresh `PendingScanHandoff` exists.
 * @param {Object} options
 * @param {import('./domain/androidHandoffModel.js').ScanHandoffContext | null} options.context
 * @param {import('./domain/androidHandoffModel.js').StorageLike | null} options.storage
 * @param {HTMLAnchorElement[]} [options.extraApkTriggers]
 * @returns {{ syncApkArtifact: (apk: import('./domain/downloadsModel.js').DownloadArtifact | null) => void, destroy: () => void }}
 */
export function mountHandoffResumeBanner({ context, storage, extraApkTriggers = [] }) {
  const bannerEl = document.getElementById('handoff-resume-banner');
  const roomContextEl = document.getElementById('handoff-room-context');
  const backLinkEl = /** @type {HTMLAnchorElement | null} */ (
    document.getElementById('btn-handoff-back')
  );
  const dismissBtn = /** @type {HTMLButtonElement | null} */ (
    document.getElementById('btn-handoff-dismiss')
  );
  const stepLaunchEl = document.getElementById('handoff-step-launch');
  const stepDownloadLink = /** @type {HTMLAnchorElement | null} */ (
    document.getElementById('btn-handoff-download-apk')
  );
  const stepApkSizeEl = document.getElementById('handoff-apk-size');
  const stepLaunchLink = /** @type {HTMLAnchorElement | null} */ (
    document.getElementById('btn-handoff-launch-scan')
  );
  const statusEl = document.getElementById('handoff-resume-status');

  if (!context || !bannerEl || !roomContextEl || !stepDownloadLink || !stepLaunchLink) {
    if (bannerEl) {
      bannerEl.hidden = true;
    }
    return {
      syncApkArtifact: () => {},
      destroy: () => {},
    };
  }

  let apkDownloadInitiated = false;

  roomContextEl.textContent = formatHandoffRoomSummary(context);
  stepLaunchLink.href = buildAndroidScanIntentUri(context);
  if (backLinkEl) {
    backLinkEl.href = context.returnPath;
  }
  bannerEl.hidden = false;

  const setStatus = (/** @type {string} */ msg) => {
    if (!statusEl) {
      return;
    }
    statusEl.textContent = msg;
    statusEl.hidden = false;
  };

  const onApkDownloadTap = () => {
    apkDownloadInitiated = true;
    setStatus('APK download started. Install the app, then return here for Step 2.');
  };

  const onVisibilityChange = () => {
    if (!apkDownloadInitiated || document.visibilityState !== 'visible') {
      return;
    }
    bannerEl.classList.add('is-ready-to-launch');
    stepLaunchEl?.classList.add('is-ready-to-launch');
    stepLaunchLink.classList.add('dl-btn-primary');
    stepLaunchLink.classList.remove('dl-btn-secondary');
    setStatus('Ready for Step 2 — tap Launch Room Scan Now to scan your room.');
  };

  const onDismiss = () => {
    clearPendingScanHandoff(storage);
    bannerEl.hidden = true;
    if (typeof window !== 'undefined' && window.history && window.location) {
      window.history.replaceState(null, '', window.location.pathname || '/downloads');
    }
  };

  const apkTriggers = [stepDownloadLink, ...extraApkTriggers];
  for (const trigger of apkTriggers) {
    trigger.addEventListener('click', onApkDownloadTap);
  }
  dismissBtn?.addEventListener('click', onDismiss);
  document.addEventListener('visibilitychange', onVisibilityChange);

  return {
    syncApkArtifact(apk) {
      stepDownloadLink.href = apk ? apk.url : FALLBACK_DOWNLOAD_URLS[ArtifactFormat.APK];
      if (stepApkSizeEl) {
        stepApkSizeEl.textContent = apk ? formatBytes(apk.sizeBytes) : '';
      }
    },
    destroy() {
      for (const trigger of apkTriggers) {
        trigger.removeEventListener('click', onApkDownloadTap);
      }
      dismissBtn?.removeEventListener('click', onDismiss);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    },
  };
}

function bootstrapDownloadsPage() {
  const themeSwitcher = new ThemeSwitcherView();
  themeSwitcher.mount();

  const releasePillEl = mustGetElement('release-pill');
  const refreshBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-refresh-manifest'));
  const noticeEl = mustGetElement('manifest-notice');
  const detectedLabelEl = mustGetElement('detected-device-label');
  const heroCtaEl = /** @type {HTMLAnchorElement} */ (mustGetElement('hero-primary-cta'));
  const heroLabelEl = mustGetElement('hero-primary-label');
  const heroSizeEl = mustGetElement('hero-primary-size');
  const githubLinkEl = /** @type {HTMLAnchorElement} */ (mustGetElement('release-github-link'));
  const androidCard = mustGetElement('card-android');
  const webCard = mustGetElement('card-web');
  const androidBadge = mustGetElement('badge-android-rec');
  const webBadge = mustGetElement('badge-web-rec');
  const apkDownloadEl = /** @type {HTMLAnchorElement} */ (mustGetElement('btn-download-apk'));
  const apkSizeEl = mustGetElement('apk-size');
  const checksumsSection = mustGetElement('checksums-section');
  const checksumListEl = mustGetElement('checksum-list');
  const adbCmdEl = mustGetElement('adb-cmd');
  const copyAdbBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-copy-adb'));
  const webVersionChip = mustGetElement('web-version-chip');
  const webUpdateStatus = mustGetElement('web-update-status');
  const checkWebBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-check-web-update'));

  const storage = getSafeLocalStorage();
  const handoffContext = resolveDownloadsHandoffContext(
    window.location.search,
    window.location.origin,
    storage
  );
  const handoffBanner = mountHandoffResumeBanner({
    context: handoffContext,
    storage,
    extraApkTriggers: [apkDownloadEl, heroCtaEl],
  });

  const device = detectUserDevice(navigator.userAgent, navigator.platform || '');
  const recommended = recommendedPlatformForDevice(device);
  const isAndroidRec = recommended === DownloadPlatform.ANDROID || Boolean(handoffContext);
  detectedLabelEl.textContent = isAndroidRec
    ? 'Detected Android device — ARCore APK ready'
    : 'Recommended for your browser';
  androidCard.classList.toggle('is-recommended', isAndroidRec);
  webCard.classList.toggle('is-recommended', !isAndroidRec);
  androidBadge.hidden = !isAndroidRec;
  webBadge.hidden = isAndroidRec;

  const localWeb = getLocalWebVersion();
  webVersionChip.textContent = `v${localWeb.appVersion} · ${localWeb.commitSha.slice(0, 7) || 'dev'}`;

  const webUpdater = new WebUpdateController({
    localVersion: localWeb,
    onStateChange: (state, message) => {
      webUpdateStatus.textContent = message;
      if (state === WebUpdateState.READY) {
        checkWebBtn.textContent = 'Reload Latest Web App';
        checkWebBtn.classList.add('dl-btn-primary');
        checkWebBtn.classList.remove('dl-btn-secondary');
      } else if (state === WebUpdateState.CHECKING) {
        checkWebBtn.disabled = true;
      } else {
        checkWebBtn.disabled = false;
      }
    },
  });
  webUpdater.start();

  checkWebBtn.addEventListener('click', () => {
    if (webUpdater.state === WebUpdateState.READY) {
      webUpdater.applyUpdateNow();
      return;
    }
    void webUpdater.checkForUpdate();
  });

  copyAdbBtn.addEventListener('click', () => {
    void copyWithFeedback(adbCmdEl.textContent || '', copyAdbBtn);
  });

  const applyHeroCta = (
    /** @type {import('./domain/downloadsModel.js').DownloadArtifact | null} */ apk
  ) => {
    if (isAndroidRec) {
      heroCtaEl.href = apk ? apk.url : FALLBACK_DOWNLOAD_URLS[ArtifactFormat.APK];
      heroCtaEl.setAttribute('download', '');
      heroLabelEl.textContent = 'Download Android APK';
      heroSizeEl.textContent = apk ? formatBytes(apk.sizeBytes) : '';
    } else {
      heroCtaEl.href = '/';
      heroCtaEl.removeAttribute('download');
      heroLabelEl.textContent = 'Launch Web 3D Planner →';
      heroSizeEl.textContent = '';
    }
    handoffBanner.syncApkArtifact(apk);
  };

  const loadManifest = async () => {
    refreshBtn.disabled = true;
    noticeEl.hidden = true;
    try {
      const response = await fetch(`${MANIFEST_ENDPOINT}?t=${Date.now()}`, {
        cache: 'no-store',
        credentials: 'same-origin',
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const raw = await response.json();
      const manifest = parseDownloadsManifest(raw);
      if (!manifest) {
        throw new Error('Invalid manifest');
      }
      const apk = manifest.artifacts.find((a) => a.format === ArtifactFormat.APK) ?? null;
      releasePillEl.textContent = `v${manifest.appVersion} · ${manifest.shortSha} · Built ${formatBuildDate(manifest.builtAt)}`;
      releasePillEl.hidden = false;
      if (manifest.runUrl) {
        githubLinkEl.href = manifest.runUrl;
      }
      if (apk) {
        apkDownloadEl.href = apk.url;
        apkSizeEl.textContent = formatBytes(apk.sizeBytes);
        adbCmdEl.textContent = `adb install -r ${apk.filename}`;
      }
      applyHeroCta(apk);
      renderChecksums(checksumListEl, manifest);
      checksumsSection.hidden = false;
    } catch {
      applyHeroCta(null);
      apkDownloadEl.href = FALLBACK_DOWNLOAD_URLS[ArtifactFormat.APK];
      checksumsSection.hidden = true;
      noticeEl.textContent =
        'Showing direct fallback link — release metadata manifest is unavailable right now.';
      noticeEl.hidden = false;
    } finally {
      refreshBtn.disabled = false;
    }
  };

  refreshBtn.addEventListener('click', () => {
    void loadManifest();
  });

  applyHeroCta(null);
  void loadManifest();

  window.addEventListener(
    'pagehide',
    (event) => {
      if (event.persisted) {
        return;
      }
      handoffBanner.destroy();
      webUpdater.destroy();
      themeSwitcher.destroy();
    },
    { once: true }
  );
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrapDownloadsPage, { once: true });
  } else {
    bootstrapDownloadsPage();
  }
}
