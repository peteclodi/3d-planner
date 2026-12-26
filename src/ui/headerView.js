import { StatusTone, StoreEvent } from '../domain/enums.js';
import { formatDecimalFeet } from '../domain/geometryMath.js';
import {
  MAX_IMPORT_BYTES,
  parseAndValidateLayout,
  serializeLayout,
} from '../domain/layoutSerializer.js';
import { mustGetElement } from './domUtils.js';

/**
 * Manages the top header summary, camera preset buttons, layout actions
 * (Photo Layout, Clear, Save/Load JSON), and sidebar collapse toggle.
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
  }

  mount() {
    const summaryEl = mustGetElement('room-summary');
    const photoBtn = mustGetElement('btn-photo-layout');
    const clearBtn = mustGetElement('btn-clear-furniture');
    const exportBtn = mustGetElement('btn-export-json');
    const importInput = /** @type {HTMLInputElement} */ (mustGetElement('import-json'));
    const toggleSidebarBtn = mustGetElement('toggle-sidebar-btn');
    const sidebarEl = mustGetElement('sidebar');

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
    const onToggleSidebar = () => {
      const isExpanded = toggleSidebarBtn.getAttribute('aria-expanded') === 'true';
      const nextExpanded = !isExpanded;
      toggleSidebarBtn.setAttribute('aria-expanded', String(nextExpanded));
      sidebarEl.classList.toggle('is-collapsed', !nextExpanded);
      sidebarEl.inert = !nextExpanded;
    };

    photoBtn.addEventListener('click', onPhoto);
    clearBtn.addEventListener('click', onClear);
    exportBtn.addEventListener('click', onExport);
    importInput.addEventListener('change', onImport);
    toggleSidebarBtn.addEventListener('click', onToggleSidebar);

    this.cleanups.push(
      () => photoBtn.removeEventListener('click', onPhoto),
      () => clearBtn.removeEventListener('click', onClear),
      () => exportBtn.removeEventListener('click', onExport),
      () => importInput.removeEventListener('change', onImport),
      () => toggleSidebarBtn.removeEventListener('click', onToggleSidebar),
      this.store.subscribe(StoreEvent.ROOM_CHANGED, updateSummary)
    );

    updateSummary();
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
  }
}
