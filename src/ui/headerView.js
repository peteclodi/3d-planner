import { StatusTone, StoreEvent } from '../domain/enums.js';
import { formatDecimalFeet } from '../domain/geometryMath.js';
import {
  MAX_IMPORT_BYTES,
  parseAndValidateLayout,
  serializeLayout,
} from '../domain/layoutSerializer.js';
import { mustGetElement } from './domUtils.js';

const COMPACT_QUERY = '(max-width: 1024px)';

/**
 * Manages the top header summary, camera preset buttons, layout actions
 * (Photo Layout, Clear, Save/Load JSON), and responsive sidebar/drawer state.
 */
export class HeaderView {
  /**
   * @param {Object} options
   * @param {import('../state/plannerStore.js').PlannerStore} options.store
   * @param {(preset: string) => void} options.onCameraPreset
   */
  constructor({ store, onCameraPreset }) {
    this.store = store;
    this.onCameraPreset = onCameraPreset;
    /** @type {Array<() => void>} */
    this.cleanups = [];
    /** @type {((open: boolean) => void) | null} */
    this.setSidebarOpenFn = null;
    /** @type {MediaQueryList | null} */
    this.compactMedia = null;
  }

  mount() {
    const summaryEl = mustGetElement('room-summary');
    const photoBtn = mustGetElement('btn-photo-layout');
    const clearBtn = mustGetElement('btn-clear-furniture');
    const exportBtn = mustGetElement('btn-export-json');
    const importInput = /** @type {HTMLInputElement} */ (mustGetElement('import-json'));
    const toggleSidebarBtn = mustGetElement('toggle-sidebar-btn');
    const closeSidebarBtn = mustGetElement('close-sidebar-btn');
    const backdropEl = mustGetElement('sidebar-backdrop');
    const sidebarEl = mustGetElement('sidebar');

    const compactMedia =
      typeof window.matchMedia === 'function' ? window.matchMedia(COMPACT_QUERY) : null;
    this.compactMedia = compactMedia;

    let isSidebarOpen = compactMedia ? !compactMedia.matches : true;

    const applySidebarState = () => {
      const isCompact = Boolean(compactMedia?.matches);
      toggleSidebarBtn.setAttribute('aria-expanded', String(isSidebarOpen));
      sidebarEl.classList.toggle('is-collapsed', !isSidebarOpen);
      sidebarEl.inert = !isSidebarOpen;
      backdropEl.hidden = !(isSidebarOpen && isCompact);

      if (isCompact) {
        sidebarEl.setAttribute('role', 'dialog');
        if (isSidebarOpen) {
          sidebarEl.setAttribute('aria-modal', 'true');
        } else {
          sidebarEl.removeAttribute('aria-modal');
        }
      } else {
        sidebarEl.removeAttribute('role');
        sidebarEl.removeAttribute('aria-modal');
      }
    };

    /**
     * @param {boolean} open
     */
    const setSidebarOpen = (open) => {
      isSidebarOpen = open;
      applySidebarState();
      if (!open && compactMedia?.matches) {
        toggleSidebarBtn.focus();
      }
    };
    this.setSidebarOpenFn = setSidebarOpen;

    const updateSummary = () => {
      const cfg = this.store.getRoomConfig();
      const knee = Math.min(cfg.kneeWallH, cfg.ceilingH);
      summaryEl.textContent = `${formatDecimalFeet(cfg.width)} × ${formatDecimalFeet(cfg.length)} • Knee ${formatDecimalFeet(knee)} / Ceil ${formatDecimalFeet(cfg.ceilingH)}`;
    };

    const presetButtons = document.querySelectorAll('[data-camera-preset]');
    for (const button of presetButtons) {
      const onClick = () => {
        const preset = button.getAttribute('data-camera-preset');
        if (preset) {
          this.onCameraPreset(preset);
        }
      };
      button.addEventListener('click', onClick);
      this.cleanups.push(() => button.removeEventListener('click', onClick));
    }

    const onPhoto = () => this.store.resetToPhotoLayout();
    const onClear = () => this.store.clearFurniture();
    const onExport = () => this.exportJson();
    const onImport = (/** @type {Event} */ event) => this.importJson(event);
    const onToggleSidebar = () => setSidebarOpen(!isSidebarOpen);
    const onCloseSidebar = () => setSidebarOpen(false);
    const onKeyDown = (/** @type {KeyboardEvent} */ event) => {
      if (event.key === 'Escape' && isSidebarOpen && compactMedia?.matches) {
        setSidebarOpen(false);
      }
    };
    const onMediaChange = () => {
      applySidebarState();
    };

    photoBtn.addEventListener('click', onPhoto);
    clearBtn.addEventListener('click', onClear);
    exportBtn.addEventListener('click', onExport);
    importInput.addEventListener('change', onImport);
    toggleSidebarBtn.addEventListener('click', onToggleSidebar);
    closeSidebarBtn.addEventListener('click', onCloseSidebar);
    backdropEl.addEventListener('click', onCloseSidebar);
    document.addEventListener('keydown', onKeyDown);
    compactMedia?.addEventListener('change', onMediaChange);

    this.cleanups.push(
      () => photoBtn.removeEventListener('click', onPhoto),
      () => clearBtn.removeEventListener('click', onClear),
      () => exportBtn.removeEventListener('click', onExport),
      () => importInput.removeEventListener('change', onImport),
      () => toggleSidebarBtn.removeEventListener('click', onToggleSidebar),
      () => closeSidebarBtn.removeEventListener('click', onCloseSidebar),
      () => backdropEl.removeEventListener('click', onCloseSidebar),
      () => document.removeEventListener('keydown', onKeyDown),
      () => compactMedia?.removeEventListener('change', onMediaChange),
      this.store.subscribe(StoreEvent.ROOM_CHANGED, updateSummary)
    );

    applySidebarState();
    updateSummary();
  }

  /**
   * Closes the editor drawer when running in compact overlay mode.
   */
  closeDrawerIfCompact() {
    if (this.compactMedia?.matches && this.setSidebarOpenFn) {
      this.setSidebarOpenFn(false);
    }
  }

  /**
   * @private
   */
  exportJson() {
    const json = serializeLayout(this.store.getRoomConfig(), this.store.getFurnitureItems());
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'bedroom-layout-9x14.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    this.store.setStatusMessage('Layout saved to JSON.', StatusTone.INFO);
  }

  /**
   * @private
   * @param {Event} event
   */
  importJson(event) {
    const input = /** @type {HTMLInputElement} */ (event.currentTarget);
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      return;
    }

    if (file.size > MAX_IMPORT_BYTES) {
      this.store.setStatusMessage('Layout file exceeds the 1 MB size limit.', StatusTone.ERROR);
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      const result = parseAndValidateLayout(content);
      if (!result.ok) {
        this.store.setStatusMessage(result.error, StatusTone.ERROR);
        return;
      }
      this.store.loadLayoutData(result.data);
    };
    reader.onerror = () => {
      this.store.setStatusMessage('Failed to read the selected file.', StatusTone.ERROR);
    };
    reader.readAsText(file);
  }

  destroy() {
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups = [];
    this.setSidebarOpenFn = null;
    this.compactMedia = null;
  }
}
