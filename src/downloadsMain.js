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
import {
  getLocalWebVersion,
  WebUpdateController,
  WebUpdateState,
} from './integrations/webUpdateController.js';
import { clearElement, createElement, mustGetElement } from './ui/domUtils.js';
import { ThemeSwitcherView } from './ui/themeManager.js';

const MANIFEST_ENDPOINT = '/downloads/manifest.json';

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

  const device = detectUserDevice(navigator.userAgent, navigator.platform || '');
  const recommended = recommendedPlatformForDevice(device);
  const isAndroidRec = recommended === DownloadPlatform.ANDROID;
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
      webUpdater.destroy();
      themeSwitcher.destroy();
    },
    { once: true }
  );
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrapDownloadsPage, { once: true });
} else {
  bootstrapDownloadsPage();
}
