import { StatusTone, StoreEvent } from '../domain/enums.js';
import { mustGetElement } from './domUtils.js';

const STATUS_TIMEOUT_MS = 4000;

/**
 * Displays clearance warnings and transient info/error feedback messages
 * without blocking modal dialogs.
 */
export class WarningBannerView {
  /**
   * @param {Object} options
   * @param {import('../state/plannerStore.js').PlannerStore} options.store
   */
  constructor({ store }) {
    this.store = store;
    /** @type {Array<() => void>} */
    this.cleanups = [];
    /** @type {number | null} */
    this.statusTimer = null;
  }

  mount() {
    const banner = mustGetElement('warning-banner');
    const pill = mustGetElement('warning-pill');
    const icon = mustGetElement('warning-icon');
    const text = mustGetElement('warning-text');

    const render = () => {
      const status = this.store.getStatusMessage();
      const warnings = this.store.getWarnings();

      pill.classList.remove('status-pill-info', 'status-pill-error');

      if (status) {
        banner.hidden = false;
        text.textContent = status.text;
        if (status.tone === StatusTone.ERROR) {
          pill.classList.add('status-pill-error');
          icon.textContent = '✕';
        } else if (status.tone === StatusTone.INFO) {
          pill.classList.add('status-pill-info');
          icon.textContent = 'i';
        } else {
          icon.textContent = '!';
        }
        return;
      }

      if (warnings.length > 0) {
        banner.hidden = false;
        icon.textContent = '!';
        const extra = warnings.length > 1 ? ` (+${warnings.length - 1} more)` : '';
        text.textContent = `${warnings[0].message}${extra}`;
        return;
      }

      banner.hidden = true;
    };

    const onStatusChanged = () => {
      if (this.statusTimer !== null) {
        window.clearTimeout(this.statusTimer);
        this.statusTimer = null;
      }
      render();
      if (this.store.getStatusMessage() !== null) {
        this.statusTimer = window.setTimeout(() => {
          this.statusTimer = null;
          this.store.setStatusMessage(null);
        }, STATUS_TIMEOUT_MS);
      }
    };

    this.cleanups.push(
      this.store.subscribe(StoreEvent.WARNINGS_CHANGED, render),
      this.store.subscribe(StoreEvent.STATUS_MESSAGE, onStatusChanged)
    );
    render();
  }

  destroy() {
    if (this.statusTimer !== null) {
      window.clearTimeout(this.statusTimer);
      this.statusTimer = null;
    }
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups = [];
  }
}
