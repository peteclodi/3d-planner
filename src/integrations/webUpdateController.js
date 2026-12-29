import {
  formatBuildDate,
  isRemoteWebVersionNewer,
  parseWebVersionManifest,
} from '../domain/downloadsModel.js';

export const WebUpdateState = Object.freeze({
  IDLE: 'idle',
  CHECKING: 'checking',
  UP_TO_DATE: 'up_to_date',
  READY: 'ready',
  ERROR: 'error',
});

/** @typedef {typeof WebUpdateState[keyof typeof WebUpdateState]} WebUpdateStateValue */

const CHECK_INTERVAL_MS = 5 * 60 * 1000;
const VERSION_ENDPOINT = '/version.json';

/**
 * Returns local build version metadata stamped by Vite at build time.
 * @returns {import('../domain/downloadsModel.js').LocalWebVersionInfo}
 */
export function getLocalWebVersion() {
  const meta = /** @type {ImportMeta & { env?: Record<string, string | undefined> }} */ (
    import.meta
  );
  const env = meta.env ?? {};
  return {
    appVersion: env.VITE_APP_VERSION || '1.0.0',
    buildHash: env.VITE_BUILD_HASH || 'dev',
    commitSha: env.VITE_COMMIT_SHA || 'dev',
    builtAt: env.VITE_BUILT_AT || '',
  };
}

/**
 * Polls `/version.json?t=<now>` (`cache: 'no-store'`) on init, visibilitychange,
 * online reconnect, and every 5 minutes — matching Gravitation's web updater paradigm.
 */
export class WebUpdateController {
  /**
   * @param {Object} options
   * @param {(state: WebUpdateStateValue, message: string, remote: import('../domain/downloadsModel.js').WebVersionManifest | null) => void} options.onStateChange
   * @param {import('../domain/downloadsModel.js').LocalWebVersionInfo} [options.localVersion]
   * @param {typeof fetch} [options.fetchImpl]
   * @param {() => number} [options.nowMs]
   * @param {() => void} [options.reloadPage]
   */
  constructor({ onStateChange, localVersion, fetchImpl, nowMs, reloadPage }) {
    this.onStateChange = onStateChange;
    this.localVersion = localVersion ?? getLocalWebVersion();
    this.fetchImpl =
      fetchImpl ?? (typeof fetch !== 'undefined' ? fetch.bind(globalThis) : undefined);
    this.nowMs = nowMs ?? (() => Date.now());
    this.reloadPage =
      reloadPage ??
      (() => {
        window.location.reload();
      });
    /** @type {WebUpdateStateValue} */
    this.state = WebUpdateState.IDLE;
    /** @type {import('../domain/downloadsModel.js').WebVersionManifest | null} */
    this.latestRemote = null;
    /** @type {ReturnType<typeof setInterval> | null} */
    this.intervalId = null;
    this.initialized = false;

    this.onVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void this.checkForUpdate();
      }
    };
    this.onOnline = () => {
      void this.checkForUpdate();
    };
  }

  /**
   * @private
   * @param {WebUpdateStateValue} nextState
   * @param {string} message
   * @param {import('../domain/downloadsModel.js').WebVersionManifest | null} [remote]
   */
  setState(nextState, message, remote = this.latestRemote) {
    this.state = nextState;
    this.latestRemote = remote;
    this.onStateChange(nextState, message, remote);
  }

  start() {
    if (this.initialized) {
      return;
    }
    this.initialized = true;
    const shortSha = this.localVersion.commitSha.slice(0, 7) || 'dev';
    this.setState(WebUpdateState.IDLE, `v${this.localVersion.appVersion} (${shortSha})`, null);

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.onOnline);
    }
    void this.checkForUpdate();
    this.intervalId = setInterval(() => {
      void this.checkForUpdate();
    }, CHECK_INTERVAL_MS);
  }

  /**
   * @returns {Promise<boolean>} True when a newer web version is ready.
   */
  async checkForUpdate() {
    if (this.state === WebUpdateState.READY) {
      return true;
    }
    const shortSha = this.localVersion.commitSha.slice(0, 7) || 'dev';
    if (!this.fetchImpl) {
      this.setState(
        WebUpdateState.UP_TO_DATE,
        `v${this.localVersion.appVersion} (${shortSha})`,
        null
      );
      return false;
    }
    // Skip noisy failures on unbuilt local dev server where version.json does not exist yet
    if (this.localVersion.builtAt === '' && this.localVersion.commitSha === 'dev') {
      this.setState(
        WebUpdateState.UP_TO_DATE,
        `Local dev (v${this.localVersion.appVersion})`,
        null
      );
      return false;
    }

    this.setState(WebUpdateState.CHECKING, 'Checking for updates…');
    try {
      const response = await this.fetchImpl(`${VERSION_ENDPOINT}?t=${this.nowMs()}`, {
        cache: 'no-store',
        credentials: 'same-origin',
      });
      if (!response.ok) {
        this.setState(WebUpdateState.ERROR, `Update check failed (HTTP ${response.status})`);
        return false;
      }
      const raw = await response.json();
      const remote = parseWebVersionManifest(raw);
      if (!remote) {
        this.setState(WebUpdateState.ERROR, 'Invalid version manifest.');
        return false;
      }
      if (isRemoteWebVersionNewer(this.localVersion, remote)) {
        this.setState(
          WebUpdateState.READY,
          `Update v${remote.appVersion} (${formatBuildDate(remote.builtAt)}) ready`,
          remote
        );
        return true;
      }
      this.setState(
        WebUpdateState.UP_TO_DATE,
        `Up to date (v${this.localVersion.appVersion} · ${shortSha})`,
        remote
      );
      return false;
    } catch {
      this.setState(WebUpdateState.ERROR, 'Unable to check for updates.');
      return false;
    }
  }

  applyUpdateNow() {
    this.reloadPage();
  }

  destroy() {
    if (this.intervalId !== null) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.onOnline);
    }
  }
}
