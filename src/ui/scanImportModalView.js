import {
  buildDownloadsHandoffPath,
  createScanHandoffContext,
  savePendingScanHandoff,
} from '../domain/androidHandoffModel.js';
import {
  MaterialCategory,
  ScanFeatureKind,
  ScanSourceMode,
  StatusTone,
  StoreEvent,
  WallId,
} from '../domain/enums.js';
import { clamp, formatDecimalFeet } from '../domain/geometryMath.js';
import { extractScannedFurnitureItemsFromBundle } from '../domain/parametricFurniture.js';
import { computePolygonBounds, computeWallSegmentGeometry } from '../domain/roomPolygonMath.js';
import { buildRoomPatchFromScan } from '../domain/roomScan.js';
import {
  fetchScanByHandoffCode,
  readScanFromFile,
  RoomScanImportError,
} from '../integrations/roomScanImportClient.js';
import { renderMaterialPreviewToCanvas } from '../scene/materialProvider.js';
import { clearElement, createElement, mustGetElement } from './domUtils.js';
import { handleFocusTrapKeydown } from './focusTrap.js';

const SCAN_TAB_ORDER = Object.freeze(['code', 'json']);
const HIGH_CONFIDENCE_THRESHOLD = 0.8;
const HIGH_CLOSURE_DRIFT_MAX_IN = 2.0;
const SVG_NS = 'http://www.w3.org/2000/svg';
const INDEXED_WALL_PATTERN = /^wall-(\d+)$/;

/**
 * Counts how many `FURNITURE_BOX` features are present in a `RoomScanBundle`.
 * @param {import('../domain/roomScan.js').RoomScanBundle} bundle
 * @returns {number}
 */
function countDetectedFurnitureBoxes(bundle) {
  let count = 0;
  for (const wall of bundle.walls) {
    for (const feat of wall.features) {
      if (feat.kind === ScanFeatureKind.FURNITURE_BOX) {
        count += 1;
      }
    }
  }
  return count;
}

/**
 * Filters a bundle's `FURNITURE_BOX` features to only those currently checked in `selectedFeatureIds`.
 * @param {import('../domain/roomScan.js').RoomScanBundle} bundle
 * @param {ReadonlySet<string>} selectedFeatureIds
 * @returns {import('../domain/roomScan.js').RoomScanBundle}
 */
function filterSelectedFurnitureBoxFeatures(bundle, selectedFeatureIds) {
  return {
    ...bundle,
    walls: bundle.walls.map((wall) => ({
      ...wall,
      features: wall.features.filter(
        (feat) => feat.kind !== ScanFeatureKind.FURNITURE_BOX || selectedFeatureIds.has(feat.id)
      ),
    })),
  };
}

/**
 * Checks whether a `RoomScanBundle` contains any sampled wall/trim colors or surface swatches.
 * @param {import('../domain/roomScan.js').RoomScanBundle} bundle
 * @returns {boolean}
 */
function hasScanSampledPalette(bundle) {
  return (
    bundle.walls.some((w) => Boolean(w.sampledWallColorHex || w.sampledTrimColorHex)) ||
    (bundle.sampledMaterials?.length ?? 0) > 0
  );
}

/** @type {Readonly<Record<string, string>>} */
const WALL_LABELS = Object.freeze({
  [WallId.NORTH]: 'North Wall',
  [WallId.SOUTH]: 'South Knee Wall',
  [WallId.WEST]: 'West Wall',
  [WallId.EAST]: 'East Wall',
});

/** @type {Readonly<Record<string, string>>} */
const SCAN_MATERIAL_CATEGORY_LABELS = Object.freeze({
  [MaterialCategory.WALL_PAINT]: 'Wall Paint',
  [MaterialCategory.WOOD]: 'Wood',
  [MaterialCategory.CARPET]: 'Carpet',
  [MaterialCategory.TILE]: 'Tile',
  [MaterialCategory.UPHOLSTERY]: 'Upholstery',
  [MaterialCategory.TRIM]: 'Trim',
});

/**
 * Formats a confidence float [0, 1] into percentage text and visual tier.
 * @param {number} confidence
 * @returns {{ label: string, className: string }}
 */
function formatConfidenceBadge(confidence) {
  const pct = Math.round(clamp(confidence, 0, 1) * 100);
  const isHigh = confidence >= HIGH_CONFIDENCE_THRESHOLD;
  return {
    label: `${pct}%`,
    className: isHigh
      ? 'scan-confidence-badge scan-confidence-high'
      : 'scan-confidence-badge scan-confidence-medium',
  };
}

/**
 * Returns a readable label for a wall ID.
 * @param {string} wallId
 * @returns {string}
 */
function getWallLabel(wallId) {
  if (WALL_LABELS[wallId]) {
    return WALL_LABELS[wallId];
  }
  const match = INDEXED_WALL_PATTERN.exec(wallId);
  if (match) {
    return `Wall ${Number.parseInt(match[1], 10) + 1}`;
  }
  return wallId;
}

/**
 * Creates an SVG element strictly via `document.createElementNS` (with `document.createElement`
 * fallback solely for non-SVG unit DOM stubs; zero `innerHTML`).
 * @param {string} tagName
 * @param {Record<string, string>} [attrs]
 * @returns {Element}
 */
function createSvgNode(tagName, attrs = {}) {
  const el =
    typeof document.createElementNS === 'function'
      ? document.createElementNS(SVG_NS, tagName)
      : document.createElement(tagName);
  for (const [key, val] of Object.entries(attrs)) {
    el.setAttribute(key, val);
  }
  return el;
}

/**
 * Builds an accessible 2D SVG polygon mini-floorplan via `createElementNS` (zero `innerHTML`).
 * @param {ReadonlyArray<import('../domain/roomPolygonMath.js').Vertex2D>} vertices
 * @returns {Element}
 */
export function buildPolygonFloorplanSvg(vertices) {
  const svgW = 240;
  const svgH = 152;
  const pad = 20;
  const bounds = computePolygonBounds(vertices);
  const spanX = Math.max(12, bounds.width);
  const spanZ = Math.max(12, bounds.length);
  const scale = Math.min((svgW - pad * 2) / spanX, (svgH - pad * 2) / spanZ);
  const offsetX = (svgW - spanX * scale) * 0.5 - bounds.minX * scale;
  const offsetY = (svgH - spanZ * scale) * 0.5 - bounds.minZ * scale;

  const toSvgPt = (/** @type {import('../domain/roomPolygonMath.js').Vertex2D} */ v) => ({
    x: Math.round((offsetX + v.xIn * scale) * 10) / 10,
    y: Math.round((offsetY + v.zIn * scale) * 10) / 10,
  });

  const svgPoints = vertices.map(toSvgPt);
  const pointsAttr = svgPoints.map((p) => `${p.x},${p.y}`).join(' ');

  const svg = createSvgNode('svg', {
    id: 'scan-perimeter-svg',
    class: 'scan-perimeter-svg',
    viewBox: `0 0 ${svgW} ${svgH}`,
    role: 'img',
    'aria-label': `${vertices.length}-corner scanned floorplan polygon`,
  });
  const titleEl = createSvgNode('title');
  titleEl.textContent = `${vertices.length}-corner scanned floorplan polygon`;
  svg.appendChild(titleEl);

  svg.appendChild(
    createSvgNode('polygon', {
      class: 'scan-svg-polygon',
      points: pointsAttr,
    })
  );

  for (const pt of svgPoints) {
    svg.appendChild(
      createSvgNode('circle', {
        class: 'scan-svg-vertex',
        cx: String(pt.x),
        cy: String(pt.y),
        r: '3.5',
      })
    );
  }
  return svg;
}

/**
 * Formats a snake_case feature kind into Title Case.
 * @param {string} kind
 * @returns {string}
 */
function formatFeatureKind(kind) {
  return kind
    .split('_')
    .map((part) => (part.length > 0 ? part[0].toUpperCase() + part.slice(1) : ''))
    .join(' ');
}

/**
 * Creates a deep editable clone of a RoomScanBundle.
 * @param {import('../domain/roomScan.js').RoomScanBundle} bundle
 * @returns {import('../domain/roomScan.js').RoomScanBundle}
 */
function cloneScanBundle(bundle) {
  return {
    ...bundle,
    roomDimsIn: { ...bundle.roomDimsIn },
    rawBoundsIn: bundle.rawBoundsIn ? { ...bundle.rawBoundsIn } : { ...bundle.roomDimsIn },
    perimeterVerticesIn: bundle.perimeterVerticesIn
      ? bundle.perimeterVerticesIn.map((v) => ({ xIn: v.xIn, zIn: v.zIn }))
      : null,
    walls: bundle.walls.map((wall) => ({
      ...wall,
      baseboard: wall.baseboard ? { ...wall.baseboard } : null,
      features: wall.features.map((feat) => ({ ...feat })),
      warnings: [...wall.warnings],
    })),
    sampledMaterials: (bundle.sampledMaterials ?? []).map((mat) => ({
      ...mat,
      provenance: mat.provenance ? { ...mat.provenance } : null,
    })),
  };
}

/**
 * Rounds a measurement to one decimal place.
 * @param {number} value
 * @returns {number}
 */
function roundTenth(value) {
  return Math.round(value * 10) / 10;
}

/**
 * Collects page landmark elements that should become inert while the modal is open.
 * @returns {HTMLElement[]}
 */
function getModalBackgroundElements() {
  const candidates = [
    document.querySelector('main'),
    document.querySelector('header'),
    document.getElementById('sidebar'),
    document.getElementById('selected-floating'),
    document.getElementById('feature-popup'),
  ];
  return candidates.filter((el) => el instanceof HTMLElement);
}

/**
 * Accessible modal dialog for importing room scans via 6-char Android handoff code
 * or local JSON upload, reviewing/editing detected features, previewing in 3D,
 * and applying measurements atomically to the PlannerStore.
 */
export class ScanImportModalView {
  /**
   * @param {Object} options
   * @param {import('../state/plannerStore.js').PlannerStore} options.store
   * @param {import('../state/houseStore.js').HouseStore} [options.houseStore]
   * @param {import('../scene/scanGhostOverlay.js').ScanGhostOverlay} options.ghostOverlay
   * @param {import('../scene/materialProvider.js').MaterialProvider | null} [options.materialProvider]
   * @param {import('../integrations/cloudHouseRepository.js').CloudSyncController} [options.cloudSync]
   * @param {import('../integrations/roomScanImportClient.js').FetchScanOptions} [options.clientOptions]
   */
  constructor({
    store,
    houseStore,
    ghostOverlay,
    materialProvider = null,
    cloudSync,
    clientOptions = {},
  }) {
    this.store = store;
    this.houseStore = houseStore ?? null;
    this.ghostOverlay = ghostOverlay;
    this.materialProvider = materialProvider;
    this.cloudSync = cloudSync ?? null;
    this.clientOptions = clientOptions;

    /** @type {HTMLElement | null} */
    this.openBtn = null;
    /** @type {HTMLElement | null} */
    this.backdropEl = null;
    /** @type {HTMLElement | null} */
    this.modalEl = null;
    /** @type {HTMLButtonElement | null} */
    this.closeBtn = null;
    /** @type {HTMLFormElement | null} */
    this.codeForm = null;
    /** @type {HTMLInputElement | null} */
    this.codeInput = null;
    /** @type {HTMLButtonElement | null} */
    this.fetchBtn = null;
    /** @type {HTMLInputElement | null} */
    this.fileInput = null;
    /** @type {HTMLElement | null} */
    this.statusEl = null;
    /** @type {HTMLElement | null} */
    this.reviewEl = null;
    /** @type {HTMLButtonElement | null} */
    this.previewBtn = null;
    /** @type {HTMLButtonElement | null} */
    this.applyBtn = null;
    /** @type {HTMLButtonElement | null} */
    this.discardBtn = null;
    /** @type {HTMLAnchorElement | null} */
    this.downloadsHandoffLink = null;
    /** @type {HTMLElement | null} */
    this.cloudScansSectionEl = null;
    /** @type {HTMLElement | null} */
    this.cloudScansListEl = null;
    /** @type {((nextId: string, focusTab?: boolean) => void) | null} */
    this.activateTabFn = null;

    /** @type {boolean} */
    this.isOpen = false;
    /** @type {boolean} */
    this.previewActive = false;
    /** @type {boolean} */
    this.includePerimeter = true;
    /** @type {boolean} */
    this.includeMaterials = true;
    /** @type {boolean} */
    this.importFurnitureBoxes = true;
    /** @type {string} */
    this.activeTab = 'code';
    /** @type {import('../domain/roomScan.js').RoomScanBundle | null} */
    this.draftBundle = null;
    /** @type {string | null} */
    this.activeWallId = null;
    /** @type {Set<string>} */
    this.selectedFeatureIds = new Set();
    /** @type {HTMLElement | null} */
    this.previousFocusEl = null;
    /** @type {Map<HTMLElement, boolean>} */
    this.savedInertStates = new Map();
    /** @type {AbortController | null} */
    this.activeFetchController = null;
    /** @type {Array<() => void>} */
    this.cleanups = [];
    /** @type {Array<() => void>} */
    this.reviewCleanups = [];
  }

  mount() {
    this.openBtn = mustGetElement('btn-import-room-scan');
    this.backdropEl = mustGetElement('scan-import-backdrop');
    this.modalEl = mustGetElement('scan-import-modal');
    this.closeBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-close-scan-modal'));
    this.codeForm = /** @type {HTMLFormElement} */ (mustGetElement('scan-code-form'));
    this.codeInput = /** @type {HTMLInputElement} */ (mustGetElement('scan-handoff-code'));
    this.fetchBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-fetch-scan'));
    this.fileInput = /** @type {HTMLInputElement} */ (mustGetElement('scan-json-file'));
    this.statusEl = mustGetElement('scan-import-status');
    this.reviewEl = mustGetElement('scan-review-section');
    this.previewBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-scan-preview'));
    this.applyBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-scan-apply'));
    this.discardBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-scan-discard'));
    this.downloadsHandoffLink = /** @type {HTMLAnchorElement | null} */ (
      document.getElementById('link-scan-downloads-handoff')
    );
    this.cloudScansSectionEl = document.getElementById('scan-cloud-section');
    this.cloudScansListEl = document.getElementById('scan-cloud-list');

    this.mountSourceTabs();

    const onOpen = () => this.open();
    const onClose = () => this.close();
    const onDiscard = () => this.discardAndClose();
    const onPreview = () => this.togglePreview();
    const onApply = () => this.applyToRoom();
    const onCodeSubmit = (/** @type {SubmitEvent} */ event) => {
      event.preventDefault();
      void this.handleCodeFetch();
    };
    const onFileChange = () => {
      void this.handleFileUpload();
    };
    const onKeyDown = (/** @type {KeyboardEvent} */ event) => {
      if (!this.isOpen || !this.modalEl) {
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        this.close();
        return;
      }
      handleFocusTrapKeydown(event, this.modalEl);
    };
    const onRoomChanged = () => {
      this.syncDownloadsHandoffLink();
      this.syncGhostOverlay();
    };
    const onReadOnlyChanged = () => {
      if (this.openBtn instanceof HTMLButtonElement) {
        this.openBtn.disabled = this.store.isReadOnly();
      }
      this.syncFooterButtons();
    };
    const onCloudStateChanged = () => {
      this.syncDownloadsHandoffLink();
      this.renderCloudSavedScans();
    };
    const onDownloadsHandoffClick = () => {
      const context = this.buildCurrentHandoffContext();
      savePendingScanHandoff(context, this.getSafeLocalStorage());
    };

    this.openBtn.addEventListener('click', onOpen);
    this.closeBtn.addEventListener('click', onClose);
    this.backdropEl.addEventListener('click', onClose);
    this.discardBtn.addEventListener('click', onDiscard);
    this.previewBtn.addEventListener('click', onPreview);
    this.applyBtn.addEventListener('click', onApply);
    this.codeForm.addEventListener('submit', onCodeSubmit);
    this.fileInput.addEventListener('change', onFileChange);
    this.downloadsHandoffLink?.addEventListener('click', onDownloadsHandoffClick);
    document.addEventListener('keydown', onKeyDown);

    this.cleanups.push(
      () => this.openBtn?.removeEventListener('click', onOpen),
      () => this.closeBtn?.removeEventListener('click', onClose),
      () => this.backdropEl?.removeEventListener('click', onClose),
      () => this.discardBtn?.removeEventListener('click', onDiscard),
      () => this.previewBtn?.removeEventListener('click', onPreview),
      () => this.applyBtn?.removeEventListener('click', onApply),
      () => this.codeForm?.removeEventListener('submit', onCodeSubmit),
      () => this.fileInput?.removeEventListener('change', onFileChange),
      () => this.downloadsHandoffLink?.removeEventListener('click', onDownloadsHandoffClick),
      () => document.removeEventListener('keydown', onKeyDown),
      this.store.subscribe(StoreEvent.ROOM_CHANGED, onRoomChanged),
      this.store.subscribe(StoreEvent.READ_ONLY_CHANGED, onReadOnlyChanged),
      ...(this.cloudSync ? [this.cloudSync.subscribe(onCloudStateChanged)] : [])
    );
    onReadOnlyChanged();
    this.syncDownloadsHandoffLink();
    this.renderCloudSavedScans();
  }

  /**
   * @private
   */
  mountSourceTabs() {
    /** @type {Map<string, { tab: HTMLButtonElement, panel: HTMLElement }>} */
    const entries = new Map();
    for (const tabId of SCAN_TAB_ORDER) {
      const tab = /** @type {HTMLButtonElement} */ (mustGetElement(`scan-tab-${tabId}`));
      const panel = mustGetElement(`scan-panel-${tabId}`);
      entries.set(tabId, { tab, panel });
    }

    /**
     * @param {string} nextId
     * @param {boolean} [focusTab=false]
     */
    const activateTab = (nextId, focusTab = false) => {
      this.activeTab = nextId;
      for (const [id, { tab, panel }] of entries.entries()) {
        const active = id === nextId;
        tab.setAttribute('aria-selected', String(active));
        tab.tabIndex = active ? 0 : -1;
        panel.hidden = !active;
        if (active && focusTab) {
          tab.focus();
        }
      }
    };
    this.activateTabFn = activateTab;

    SCAN_TAB_ORDER.forEach((tabId, index) => {
      const entry = entries.get(tabId);
      if (!entry) {
        return;
      }
      const onClick = () => activateTab(tabId);
      const onKeyDown = (/** @type {KeyboardEvent} */ event) => {
        if (event.key === 'ArrowRight') {
          event.preventDefault();
          activateTab(SCAN_TAB_ORDER[(index + 1) % SCAN_TAB_ORDER.length], true);
        } else if (event.key === 'ArrowLeft') {
          event.preventDefault();
          activateTab(
            SCAN_TAB_ORDER[(index - 1 + SCAN_TAB_ORDER.length) % SCAN_TAB_ORDER.length],
            true
          );
        } else if (event.key === 'Home') {
          event.preventDefault();
          activateTab(SCAN_TAB_ORDER[0], true);
        } else if (event.key === 'End') {
          event.preventDefault();
          activateTab(SCAN_TAB_ORDER[SCAN_TAB_ORDER.length - 1], true);
        }
      };

      entry.tab.addEventListener('click', onClick);
      entry.tab.addEventListener('keydown', onKeyDown);
      this.cleanups.push(
        () => entry.tab.removeEventListener('click', onClick),
        () => entry.tab.removeEventListener('keydown', onKeyDown)
      );
    });
  }

  /**
   * Opens the accessible Room Scan Import dialog.
   */
  open() {
    if (this.isOpen || !this.modalEl || !this.backdropEl) {
      return;
    }
    this.previousFocusEl =
      document.activeElement instanceof HTMLElement ? document.activeElement : this.openBtn;
    this.isOpen = true;
    this.setBackgroundInert(true);
    this.backdropEl.hidden = false;
    this.modalEl.hidden = false;
    this.syncDownloadsHandoffLink();
    this.syncFooterButtons();

    if (this.activeTab === 'code' && this.codeInput) {
      this.codeInput.focus();
    } else if (this.activeTab === 'json' && this.fileInput) {
      this.fileInput.focus();
    } else {
      this.modalEl.focus();
    }
  }

  /**
   * Closes the dialog, cancels in-flight requests, clears 3D ghost preview, and restores focus.
   */
  close() {
    if (!this.isOpen) {
      return;
    }
    this.isOpen = false;
    this.abortActiveFetch();
    this.setPreviewActive(false);

    if (this.modalEl) {
      this.modalEl.hidden = true;
    }
    if (this.backdropEl) {
      this.backdropEl.hidden = true;
    }
    this.setBackgroundInert(false);

    const target =
      this.previousFocusEl && this.previousFocusEl.isConnected
        ? this.previousFocusEl
        : this.openBtn;
    if (target && !target.closest('[inert]')) {
      target.focus();
    }
    this.previousFocusEl = null;
  }

  /**
   * Clears the loaded draft scan and closes the dialog.
   */
  discardAndClose() {
    this.clearDraft();
    this.setStatus(null);
    if (this.codeInput) {
      this.codeInput.value = '';
    }
    if (this.fileInput) {
      this.fileInput.value = '';
    }
    this.close();
  }

  /**
   * Keeps the 3D ghost overlay aligned with the active RoomConfig when previewing.
   */
  syncGhostOverlay() {
    if (!this.previewActive || !this.draftBundle) {
      return;
    }
    this.ghostOverlay.showScan(
      this.draftBundle,
      this.getPreviewRoomConfig(),
      this.selectedFeatureIds,
      this.includePerimeter
    );
  }

  /**
   * @private
   * @returns {import('../domain/roomConfig.js').RoomConfig}
   */
  getPreviewRoomConfig() {
    const current = this.store.getRoomConfig();
    if (!this.draftBundle || !this.includePerimeter) {
      return current;
    }
    return {
      ...current,
      width: this.draftBundle.roomDimsIn.width,
      length: this.draftBundle.roomDimsIn.length,
      ceilingH: this.draftBundle.roomDimsIn.ceilingH,
      kneeWallH: this.draftBundle.roomDimsIn.kneeWallH ?? current.kneeWallH,
    };
  }

  /**
   * @private
   * @param {boolean} inert
   */
  setBackgroundInert(inert) {
    if (inert) {
      this.savedInertStates.clear();
      for (const el of getModalBackgroundElements()) {
        this.savedInertStates.set(el, el.inert);
        el.inert = true;
      }
      return;
    }
    for (const [el, prevInert] of this.savedInertStates.entries()) {
      el.inert = prevInert;
    }
    this.savedInertStates.clear();
  }

  /**
   * @private
   */
  abortActiveFetch() {
    if (this.activeFetchController) {
      this.activeFetchController.abort();
      this.activeFetchController = null;
    }
  }

  /**
   * @private
   * @param {string | null} message
   * @param {'info' | 'warning' | 'error'} [tone='info']
   */
  setStatus(message, tone = 'info') {
    if (!this.statusEl) {
      return;
    }
    if (!message) {
      this.statusEl.hidden = true;
      this.statusEl.textContent = '';
      this.statusEl.className = 'scan-status';
      return;
    }
    this.statusEl.textContent = message;
    this.statusEl.className = `scan-status scan-status-${tone}`;
    this.statusEl.hidden = false;
  }

  /**
   * Opens the modal on desktop with a pre-filled `/downloads?handoff=1&...` setup link.
   * @param {string} [downloadsHandoffPath]
   */
  openForDesktopScanHandoff(downloadsHandoffPath) {
    this.activateTabFn?.('code');
    this.open();
    if (downloadsHandoffPath && this.downloadsHandoffLink) {
      this.downloadsHandoffLink.setAttribute('href', downloadsHandoffPath);
    }
    this.setStatus(
      'Scan on your Android phone and enter the 6-character code, or open Android Scanner & APK Setup below.',
      'info'
    );
  }

  /**
   * Opens the modal from an inbound Android return deep-link (`/?handoffCode=AB3K7M`),
   * pre-fills `#scan-handoff-code`, fetches the solved bundle, and optionally activates 3D preview.
   * @param {string} handoffCode
   * @param {{ autoPreview?: boolean }} [options]
   * @returns {Promise<void>}
   */
  async openWithHandoffCode(handoffCode, { autoPreview = true } = {}) {
    this.activateTabFn?.('code');
    this.open();
    if (this.codeInput) {
      this.codeInput.value = handoffCode;
    }
    await this.handleCodeFetch({ autoPreview });
  }

  /**
   * @private
   * @returns {import('../domain/androidHandoffModel.js').StorageLike | null}
   */
  getSafeLocalStorage() {
    try {
      return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
    } catch {
      return null;
    }
  }

  /**
   * Loads a cloud-saved Android `RoomScanBundle` directly from `/houses/{houseId}/scans/{scanId}`
   * and optionally activates 3D ghost preview.
   * @param {string} scanId
   * @param {{ autoPreview?: boolean }} [options]
   * @returns {boolean}
   */
  openWithCloudScanId(scanId, { autoPreview = true } = {}) {
    if (!this.cloudSync) {
      return false;
    }
    const bundle = this.cloudSync.getValidatedCloudScanBundle(scanId);
    if (!bundle) {
      return false;
    }
    this.activateTabFn?.('code');
    this.open();
    this.loadBundle(bundle, `Loaded cloud scan ${bundle.scanId} from ${bundle.deviceModel}.`);
    if (autoPreview) {
      this.setPreviewActive(true);
    }
    return true;
  }

  /**
   * @private
   */
  renderCloudSavedScans() {
    if (!this.cloudScansSectionEl || !this.cloudScansListEl) {
      return;
    }
    clearElement(this.cloudScansListEl);
    const scans = this.cloudSync?.getState().cloudScans ?? [];
    if (scans.length === 0) {
      this.cloudScansSectionEl.hidden = true;
      return;
    }
    this.cloudScansSectionEl.hidden = false;
    for (const scan of scans) {
      const loadBtn = createElement('button', {
        className: 'btn btn-compact btn-accent',
        textContent: 'Load & Preview',
        attrs: {
          type: 'button',
          'aria-label': `Load cloud scan ${scan.scanId} from ${scan.deviceModel}`,
        },
      });
      loadBtn.addEventListener('click', () => {
        this.openWithCloudScanId(scan.scanId, { autoPreview: true });
      });
      this.cloudScansListEl.appendChild(
        createElement('div', { className: 'glass-light share-member-row' }, [
          createElement('div', { className: 'share-member-info' }, [
            createElement('span', {
              className: 'share-member-name',
              textContent: `${scan.deviceModel} · ${scan.roomId}`,
            }),
            createElement('span', { className: 'scan-meta-id', textContent: scan.scanId }),
          ]),
          loadBtn,
        ])
      );
    }
  }

  /**
   * @private
   * @returns {import('../domain/androidHandoffModel.js').ScanHandoffContext}
   */
  buildCurrentHandoffContext() {
    const origin =
      typeof window !== 'undefined' && window.location ? window.location.origin : undefined;
    const pathname =
      typeof window !== 'undefined' && window.location ? window.location.pathname : '/';
    const cloudIds = this.cloudSync?.getActiveHandoffIds() ?? {
      houseId: null,
      floorId: null,
      roomId: 'default-room',
    };
    return createScanHandoffContext(
      {
        houseId: cloudIds.houseId,
        floorId: cloudIds.floorId,
        roomId: cloudIds.roomId,
        returnOrigin: origin,
        returnPath: pathname,
      },
      this.store.getRoomConfig()
    );
  }

  /**
   * @private
   */
  syncDownloadsHandoffLink() {
    if (!this.downloadsHandoffLink) {
      return;
    }
    const href = buildDownloadsHandoffPath(this.buildCurrentHandoffContext());
    this.downloadsHandoffLink.setAttribute('href', href);
  }

  /**
   * @private
   * @param {{ autoPreview?: boolean }} [options]
   */
  async handleCodeFetch({ autoPreview = false } = {}) {
    if (!this.codeInput || !this.fetchBtn) {
      return;
    }
    const rawCode = this.codeInput.value.trim();
    this.abortActiveFetch();
    const controller = new AbortController();
    this.activeFetchController = controller;

    this.fetchBtn.disabled = true;
    this.fetchBtn.textContent = 'Fetching…';
    this.setStatus('Looking up room scan…', 'info');

    try {
      const bundle = await fetchScanByHandoffCode(rawCode, this.store.getRoomConfig(), {
        ...this.clientOptions,
        getIdToken: this.clientOptions.getIdToken ?? (() => this.cloudSync?.getIdToken() ?? null),
        signal: controller.signal,
      });
      if (this.activeFetchController !== controller) {
        return;
      }
      this.loadBundle(bundle, `Loaded scan ${bundle.scanId} from ${bundle.deviceModel}.`);
      if (autoPreview) {
        this.setPreviewActive(true);
        this.setStatus(
          `Loaded scan ${bundle.scanId} from ${bundle.deviceModel} — 3D ghost preview enabled.`,
          'info'
        );
      }
    } catch (err) {
      if (this.activeFetchController !== controller) {
        return;
      }
      const message =
        err instanceof RoomScanImportError || err instanceof Error
          ? err.message
          : 'Unable to fetch room scan.';
      this.setStatus(message, 'error');
    } finally {
      if (this.activeFetchController === controller) {
        this.activeFetchController = null;
      }
      if (this.fetchBtn) {
        this.fetchBtn.disabled = false;
        this.fetchBtn.textContent = 'Fetch Scan';
      }
    }
  }

  /**
   * @private
   */
  async handleFileUpload() {
    if (!this.fileInput) {
      return;
    }
    const file = this.fileInput.files?.[0];
    this.fileInput.value = '';
    if (!file) {
      return;
    }

    this.setStatus('Validating room scan JSON…', 'info');
    try {
      const bundle = await readScanFromFile(file, this.store.getRoomConfig());
      this.loadBundle(bundle, `Loaded scan from ${file.name}.`);
    } catch (err) {
      const message =
        err instanceof RoomScanImportError || err instanceof Error
          ? err.message
          : 'Unable to read room scan file.';
      this.setStatus(message, 'error');
    }
  }

  /**
   * @private
   * @param {import('../domain/roomScan.js').RoomScanBundle} bundle
   * @param {string} statusMessage
   */
  loadBundle(bundle, statusMessage) {
    this.draftBundle = cloneScanBundle(bundle);
    this.includePerimeter = true;
    this.includeMaterials = true;
    this.importFurnitureBoxes = countDetectedFurnitureBoxes(this.draftBundle) > 0;
    const firstWall = this.draftBundle.walls[0];
    this.activeWallId = firstWall ? firstWall.segmentWallId || firstWall.wallId : null;
    this.selectedFeatureIds = new Set();
    for (const wall of this.draftBundle.walls) {
      for (const feat of wall.features) {
        this.selectedFeatureIds.add(feat.id);
      }
    }
    this.setPreviewActive(false);
    this.renderReview();
    this.syncFooterButtons();
    this.setStatus(statusMessage, 'info');
  }

  /**
   * @private
   */
  clearDraft() {
    this.draftBundle = null;
    this.activeWallId = null;
    this.selectedFeatureIds.clear();
    this.setPreviewActive(false);
    this.clearReviewDom();
    if (this.reviewEl) {
      this.reviewEl.hidden = true;
    }
    this.syncFooterButtons();
  }

  /**
   * @private
   */
  clearReviewDom() {
    for (const cleanup of this.reviewCleanups) {
      cleanup();
    }
    this.reviewCleanups = [];
    if (this.reviewEl) {
      clearElement(this.reviewEl);
    }
  }

  /**
   * @private
   */
  renderReview() {
    this.clearReviewDom();
    if (!this.reviewEl || !this.draftBundle) {
      return;
    }

    const bundle = this.draftBundle;
    const hasPolygon = Boolean(
      bundle.perimeterVerticesIn && bundle.perimeterVerticesIn.length >= 3
    );
    const hasPalette = hasScanSampledPalette(bundle);
    const activeWall = this.resolveActiveReviewWall(bundle.walls);
    if (!activeWall && !hasPolygon && !hasPalette) {
      this.reviewEl.hidden = true;
      return;
    }
    this.activeWallId = activeWall ? activeWall.segmentWallId || activeWall.wallId : null;

    this.reviewEl.appendChild(this.buildMetadataCard(bundle));
    if (hasPolygon) {
      this.reviewEl.appendChild(this.buildPolygonPerimeterCard(bundle));
    }
    if (hasPalette) {
      this.reviewEl.appendChild(this.buildSampledMaterialsCard(bundle));
    }
    if (bundle.walls.length > 1 && this.activeWallId) {
      this.reviewEl.appendChild(this.buildWallSelector(bundle.walls, this.activeWallId));
    }
    if (activeWall) {
      this.reviewEl.appendChild(this.buildWallSummary(activeWall));
      this.reviewEl.appendChild(this.buildFeatureList(activeWall));
    }
    this.reviewEl.hidden = false;
  }

  /**
   * @private
   * @param {import('../domain/roomScan.js').SolvedWallScan[]} walls
   * @returns {import('../domain/roomScan.js').SolvedWallScan | null}
   */
  resolveActiveReviewWall(walls) {
    return (
      walls.find((w) => (w.segmentWallId || w.wallId) === this.activeWallId) ?? walls[0] ?? null
    );
  }

  /**
   * Builds the Sampled Colors & Surface Swatches card when a scan includes de-lit wall colors
   * or `<= 64 KB` `256x256` WebP material swatches (zero `innerHTML`).
   * @private
   * @param {import('../domain/roomScan.js').RoomScanBundle} bundle
   * @returns {HTMLElement}
   */
  buildSampledMaterialsCard(bundle) {
    const materialsCheckbox = /** @type {HTMLInputElement} */ (
      createElement('input', {
        attrs: { type: 'checkbox', id: 'scan-include-materials' },
      })
    );
    materialsCheckbox.checked = this.includeMaterials;
    const onMaterialsToggle = () => {
      this.includeMaterials = materialsCheckbox.checked;
    };
    materialsCheckbox.addEventListener('change', onMaterialsToggle);
    this.reviewCleanups.push(() =>
      materialsCheckbox.removeEventListener('change', onMaterialsToggle)
    );

    const wallsWithColors = bundle.walls.filter((w) =>
      Boolean(w.sampledWallColorHex || w.sampledTrimColorHex)
    );
    const sampledMaterials = bundle.sampledMaterials ?? [];

    /** @type {Node[]} */
    const cardChildren = [
      createElement('div', { className: 'scan-wall-header' }, [
        createElement('h3', {
          className: 'scan-wall-heading',
          textContent: 'Sampled Colors & Surface Swatches',
        }),
        createElement('span', {
          className: 'share-role-pill',
          textContent: `${wallsWithColors.length + sampledMaterials.length} sampled`,
        }),
      ]),
      createElement(
        'label',
        { className: 'toggle-row scan-perimeter-toggle', attrs: { for: 'scan-include-materials' } },
        [
          createElement('span', { textContent: 'Apply sampled colors & material swatches' }),
          materialsCheckbox,
        ]
      ),
    ];

    if (wallsWithColors.length > 0) {
      const colorsWrap = createElement('div', {
        className: 'scan-feature-list',
        attrs: { id: 'scan-sampled-wall-colors' },
      });
      for (const wall of wallsWithColors) {
        colorsWrap.appendChild(this.buildSampledWallColorRow(wall));
      }
      cardChildren.push(colorsWrap);
    }

    if (sampledMaterials.length > 0) {
      const swatchesList = createElement('div', {
        className: 'scan-feature-list',
        attrs: {
          id: 'scan-sampled-swatches-list',
          role: 'list',
          'aria-label': 'Sampled surface material swatches',
        },
      });
      for (const mat of sampledMaterials) {
        swatchesList.appendChild(this.buildSampledSwatchRow(mat));
      }
      cardChildren.push(swatchesList);
    }

    return createElement(
      'div',
      {
        className: 'glass-light scan-meta-card scan-polygon-card',
        attrs: { id: 'scan-materials-card' },
      },
      cardChildren
    );
  }

  /**
   * @private
   * @param {import('../domain/roomScan.js').SolvedWallScan} wall
   * @returns {HTMLElement}
   */
  buildSampledWallColorRow(wall) {
    const wallKey = wall.segmentWallId || wall.wallId;
    /** @type {Node[]} */
    const chipGroupChildren = [createElement('span', { textContent: getWallLabel(wallKey) })];
    if (wall.sampledWallColorHex) {
      const dot = createElement('span', {
        className: 'scan-color-swatch-dot',
        attrs: { 'aria-hidden': 'true' },
      });
      dot.style.backgroundColor = wall.sampledWallColorHex;
      chipGroupChildren.push(dot, createElement('span', { textContent: wall.sampledWallColorHex }));
    }
    if (wall.sampledTrimColorHex) {
      const trimDot = createElement('span', {
        className: 'scan-color-swatch-dot',
        attrs: { 'aria-hidden': 'true' },
      });
      trimDot.style.backgroundColor = wall.sampledTrimColorHex;
      chipGroupChildren.push(
        trimDot,
        createElement('span', { textContent: `Trim ${wall.sampledTrimColorHex}` })
      );
    }

    /** @type {Node[]} */
    const rightBadges = [];
    if (wall.estimatedRoughness !== null) {
      rightBadges.push(
        createElement('span', {
          className: 'scan-wall-metrics',
          textContent: `Roughness ${wall.estimatedRoughness}`,
        })
      );
    }
    if (wall.colorConfidence !== null) {
      const badge = formatConfidenceBadge(wall.colorConfidence);
      rightBadges.push(
        createElement('span', { className: badge.className, textContent: badge.label })
      );
    }

    return createElement('div', { className: 'glass-light scan-color-chip-row' }, [
      createElement('div', { className: 'scan-color-chip-group' }, chipGroupChildren),
      createElement('div', { className: 'account-badges' }, rightBadges),
    ]);
  }

  /**
   * @private
   * @param {import('../domain/roomScan.js').SampledScanMaterial} mat
   * @returns {HTMLElement}
   */
  buildSampledSwatchRow(mat) {
    const canvas = /** @type {HTMLCanvasElement} */ (
      createElement('canvas', {
        className: 'scan-swatch-canvas',
        attrs: { width: '48', height: '48', 'aria-hidden': 'true' },
      })
    );
    renderMaterialPreviewToCanvas(canvas, mat, {
      inlineWebpBase64: mat.inlineWebpBase64,
    });

    const catLabel = SCAN_MATERIAL_CATEGORY_LABELS[mat.category] ?? mat.category;
    const targetText =
      mat.targetWallId === 'floor'
        ? 'Floor'
        : mat.targetWallId
          ? getWallLabel(mat.targetWallId)
          : 'Surface';

    /** @type {Node[]} */
    const headerBadges = [
      createElement('span', { className: 'material-card-name', textContent: mat.name }),
      createElement('span', { className: 'share-role-pill', textContent: catLabel }),
      createElement('span', { className: 'share-role-pill', textContent: targetText }),
    ];
    if (mat.inlineWebpBase64 || mat.swatchStoragePath) {
      headerBadges.push(
        createElement('span', {
          className: 'scan-confidence-badge scan-confidence-high',
          textContent: '256×256 WebP',
        })
      );
    }

    return createElement(
      'div',
      {
        className: 'glass-light scan-swatch-row',
        attrs: {
          role: 'listitem',
          'data-sampled-material-id': mat.id,
        },
      },
      [
        canvas,
        createElement('div', { className: 'material-card-info' }, [
          createElement('div', { className: 'material-card-header' }, headerBadges),
          createElement('span', {
            className: 'material-card-specs',
            textContent: `${mat.baseColorHex} · Roughness ${mat.roughness} · Repeat ${mat.repeatWidthIn}" × ${mat.repeatHeightIn}"`,
          }),
        ]),
      ]
    );
  }

  /**
   * Builds the AR Perimeter Accuracy & 2D SVG Mini-Floorplan card for N-gon v2 scans.
   * @private
   * @param {import('../domain/roomScan.js').RoomScanBundle} bundle
   * @returns {HTMLElement}
   */
  buildPolygonPerimeterCard(bundle) {
    const vertices = bundle.perimeterVerticesIn ?? [];
    const driftIn = bundle.loopClosureErrorIn;
    const isHighDrift = driftIn === null || driftIn <= HIGH_CLOSURE_DRIFT_MAX_IN;
    const driftText = driftIn !== null ? `Loop drift: ${driftIn}"` : 'AR Loop Closed';
    const driftClass = isHighDrift
      ? 'scan-confidence-badge scan-confidence-high'
      : 'scan-confidence-badge scan-confidence-medium';

    const calibText = bundle.tapeCalibrated ? 'Tape Calibrated' : 'VIO Uncalibrated';
    const calibClass = bundle.tapeCalibrated
      ? 'scan-confidence-badge scan-confidence-high'
      : 'scan-confidence-badge scan-confidence-medium';

    const header = createElement('div', { className: 'scan-wall-header' }, [
      createElement('h3', {
        className: 'scan-wall-heading',
        textContent: `${vertices.length}-Corner Polygon Perimeter`,
      }),
      createElement('div', { className: 'account-badges' }, [
        createElement('span', {
          className: driftClass,
          textContent: driftText,
          attrs: { id: 'scan-loop-drift-badge' },
        }),
        createElement('span', {
          className: calibClass,
          textContent: calibText,
          attrs: { id: 'scan-calibration-badge' },
        }),
      ]),
    ]);

    const svgWrap = createElement('div', { className: 'scan-svg-wrap' });
    svgWrap.appendChild(buildPolygonFloorplanSvg(vertices));

    const edgesList = createElement('div', {
      className: 'scan-polygon-edges-grid',
      attrs: { id: 'scan-polygon-edges-list' },
    });
    for (let i = 0; i < vertices.length; i += 1) {
      const geom = computeWallSegmentGeometry(vertices, i, (i + 1) % vertices.length);
      const lenRounded = roundTenth(geom.lengthIn);
      edgesList.appendChild(
        createElement('span', {
          className: 'scan-polygon-edge-pill',
          textContent: `W${i + 1}: ${formatDecimalFeet(lenRounded)} (${lenRounded}")`,
        })
      );
    }

    return createElement(
      'div',
      {
        className: 'glass-light scan-meta-card scan-polygon-card',
        attrs: { id: 'scan-polygon-card' },
      },
      [header, svgWrap, edgesList]
    );
  }

  /**
   * @private
   * @param {import('../domain/roomScan.js').RoomScanBundle} bundle
   * @returns {HTMLElement}
   */
  buildMetadataCard(bundle) {
    const modeLabel =
      bundle.sourceMode === ScanSourceMode.ARCORE_DEPTH_FUSED ? 'ARCore Depth Fused' : 'Photo Only';
    const dims = bundle.roomDimsIn;
    const kneeText = dims.kneeWallH !== null ? ` • Knee ${formatDecimalFeet(dims.kneeWallH)}` : '';
    const dimsText = `${formatDecimalFeet(dims.width)} × ${formatDecimalFeet(dims.length)} • Ceil ${formatDecimalFeet(dims.ceilingH)}${kneeText}`;

    const perimeterCheckbox = /** @type {HTMLInputElement} */ (
      createElement('input', {
        attrs: { type: 'checkbox', id: 'scan-include-perimeter' },
      })
    );
    perimeterCheckbox.checked = this.includePerimeter;
    const onPerimeterChange = () => {
      this.includePerimeter = perimeterCheckbox.checked;
      this.syncGhostOverlay();
    };
    perimeterCheckbox.addEventListener('change', onPerimeterChange);
    this.reviewCleanups.push(() =>
      perimeterCheckbox.removeEventListener('change', onPerimeterChange)
    );

    /** @type {Node[]} */
    const cardChildren = [
      createElement('div', { className: 'scan-meta-top' }, [
        createElement('span', {
          className: 'scan-meta-device',
          textContent: `${bundle.deviceModel} · ${modeLabel}`,
        }),
        createElement('span', { className: 'scan-meta-id', textContent: bundle.scanId }),
      ]),
      createElement('p', { className: 'scan-meta-dims', textContent: dimsText }),
      createElement(
        'label',
        { className: 'toggle-row scan-perimeter-toggle', attrs: { for: 'scan-include-perimeter' } },
        [createElement('span', { textContent: 'Apply scanned room dimensions' }), perimeterCheckbox]
      ),
    ];

    const boxCount = countDetectedFurnitureBoxes(bundle);
    if (boxCount > 0) {
      const boxesCheckbox = /** @type {HTMLInputElement} */ (
        createElement('input', {
          attrs: { type: 'checkbox', id: 'scan-import-furniture-boxes' },
        })
      );
      boxesCheckbox.checked = this.importFurnitureBoxes;
      const onBoxesChange = () => {
        this.importFurnitureBoxes = boxesCheckbox.checked;
      };
      boxesCheckbox.addEventListener('change', onBoxesChange);
      this.reviewCleanups.push(() => boxesCheckbox.removeEventListener('change', onBoxesChange));
      cardChildren.push(
        createElement(
          'label',
          {
            className: 'toggle-row scan-perimeter-toggle',
            attrs: { for: 'scan-import-furniture-boxes' },
          },
          [
            createElement('span', {
              textContent: `Import detected furniture boxes (${boxCount})`,
            }),
            boxesCheckbox,
          ]
        )
      );
    }

    return createElement('div', { className: 'glass-light scan-meta-card' }, cardChildren);
  }

  /**
   * @private
   * @param {import('../domain/roomScan.js').SolvedWallScan[]} walls
   * @param {string} activeWallId
   * @returns {HTMLElement}
   */
  buildWallSelector(walls, activeWallId) {
    const row = createElement('div', {
      className: 'scan-wall-tabs',
      attrs: { role: 'group', 'aria-label': 'Scanned walls' },
    });

    for (const wall of walls) {
      const key = wall.segmentWallId || wall.wallId;
      const isSelected = key === activeWallId;
      const btn = createElement('button', {
        className: isSelected
          ? 'btn btn-compact btn-accent scan-wall-pill'
          : 'btn btn-compact glass-light scan-wall-pill',
        textContent: `${getWallLabel(key)} (${wall.features.length})`,
        attrs: {
          type: 'button',
          'aria-pressed': String(isSelected),
        },
      });
      const onClick = () => {
        this.activeWallId = key;
        this.renderReview();
      };
      btn.addEventListener('click', onClick);
      this.reviewCleanups.push(() => btn.removeEventListener('click', onClick));
      row.appendChild(btn);
    }

    return row;
  }

  /**
   * @private
   * @param {import('../domain/roomScan.js').SolvedWallScan} wall
   * @returns {HTMLElement}
   */
  buildWallSummary(wall) {
    const depthPct = Math.round(clamp(wall.depthCoverageRatio, 0, 1) * 100);
    const metricsText = `${wall.wallWidthIn}" × ${wall.wallHeightIn}" · Reproj ${wall.reprojectionErrorPx}px · Depth ${depthPct}%`;

    const wallKey = wall.segmentWallId || wall.wallId;
    /** @type {Node[]} */
    const children = [
      createElement('div', { className: 'scan-wall-header' }, [
        createElement('h3', {
          className: 'scan-wall-heading',
          textContent: getWallLabel(wallKey),
        }),
        createElement('span', { className: 'scan-wall-metrics', textContent: metricsText }),
      ]),
    ];

    if (wall.baseboard) {
      const badge = formatConfidenceBadge(wall.baseboard.confidence);
      children.push(
        createElement('div', { className: 'glass-light scan-baseboard-row' }, [
          createElement('span', {
            className: 'scan-baseboard-text',
            textContent: `Baseboard: ${wall.baseboard.heightIn}" H × ${wall.baseboard.protrusionIn}" protrusion`,
          }),
          createElement('span', { className: badge.className, textContent: badge.label }),
        ])
      );
    } else {
      children.push(
        createElement('p', {
          className: 'helper-copy',
          textContent: 'Baseboard: Not detected on this wall.',
        })
      );
    }

    if (wall.warnings.length > 0) {
      const warningList = createElement(
        'ul',
        { className: 'scan-warnings-list' },
        wall.warnings.map((msg) => createElement('li', { textContent: msg }))
      );
      children.push(warningList);
    }

    return createElement('div', { className: 'scan-wall-summary' }, children);
  }

  /**
   * @private
   * @param {import('../domain/roomScan.js').SolvedWallScan} wall
   * @returns {HTMLElement}
   */
  buildFeatureList(wall) {
    if (wall.features.length === 0) {
      return createElement('p', {
        className: 'helper-copy',
        textContent: 'No features detected on this wall.',
      });
    }

    const list = createElement('div', {
      className: 'scan-feature-list',
      attrs: { role: 'list', 'aria-label': `${getWallLabel(wall.wallId)} detected features` },
    });

    wall.features.forEach((feature, index) => {
      list.appendChild(this.buildFeatureRow(wall, feature, index));
    });

    return list;
  }

  /**
   * @private
   * @param {import('../domain/roomScan.js').SolvedWallScan} wall
   * @param {import('../domain/roomScan.js').SolvedWallFeature} feature
   * @param {number} index
   * @returns {HTMLElement}
   */
  buildFeatureRow(wall, feature, index) {
    const rowIdPrefix = `scan-feat-${wall.wallId}-${index}`;
    const checkboxId = `${rowIdPrefix}-enable`;
    const checkbox = /** @type {HTMLInputElement} */ (
      createElement('input', {
        attrs: { type: 'checkbox', id: checkboxId },
      })
    );
    checkbox.checked = this.selectedFeatureIds.has(feature.id);

    const onToggle = () => {
      if (checkbox.checked) {
        this.selectedFeatureIds.add(feature.id);
      } else {
        this.selectedFeatureIds.delete(feature.id);
      }
      this.syncGhostOverlay();
    };
    checkbox.addEventListener('change', onToggle);
    this.reviewCleanups.push(() => checkbox.removeEventListener('change', onToggle));

    const badge = formatConfidenceBadge(feature.confidence);

    const header = createElement('div', { className: 'scan-feature-header' }, [
      createElement('label', { className: 'scan-feature-check', attrs: { for: checkboxId } }, [
        checkbox,
        createElement('span', { className: 'scan-feature-label', textContent: feature.label }),
        createElement('span', {
          className: 'scan-feature-kind',
          textContent: formatFeatureKind(feature.kind),
        }),
      ]),
      createElement('span', { className: badge.className, textContent: badge.label }),
    ]);

    const widthInput = this.buildDimensionInput({
      id: `${rowIdPrefix}-w`,
      label: 'Width (in)',
      value: feature.widthIn,
      min: 1,
      max: wall.wallWidthIn,
      onChange: (nextVal) => {
        feature.widthIn = nextVal;
        feature.offsetIn = roundTenth(
          clamp(feature.offsetIn, 0, Math.max(0, wall.wallWidthIn - feature.widthIn))
        );
        this.syncGhostOverlay();
      },
    });
    const heightInput = this.buildDimensionInput({
      id: `${rowIdPrefix}-h`,
      label: 'Height (in)',
      value: feature.heightIn,
      min: 1,
      max: wall.wallHeightIn,
      onChange: (nextVal) => {
        feature.heightIn = nextVal;
        this.syncGhostOverlay();
      },
    });
    const offsetInput = this.buildDimensionInput({
      id: `${rowIdPrefix}-offset`,
      label: 'Offset (in)',
      value: feature.offsetIn,
      min: 0,
      max: Math.max(0, wall.wallWidthIn - feature.widthIn),
      onChange: (nextVal) => {
        feature.offsetIn = nextVal;
        this.syncGhostOverlay();
      },
    });

    const inputsGrid = createElement('div', { className: 'field-grid scan-feature-inputs' }, [
      widthInput,
      heightInput,
      offsetInput,
    ]);

    return createElement(
      'div',
      {
        className: 'glass-light scan-feature-row',
        attrs: { role: 'listitem' },
      },
      [header, inputsGrid]
    );
  }

  /**
   * @private
   * @param {Object} spec
   * @param {string} spec.id
   * @param {string} spec.label
   * @param {number} spec.value
   * @param {number} spec.min
   * @param {number} spec.max
   * @param {(nextVal: number) => void} spec.onChange
   * @returns {HTMLElement}
   */
  buildDimensionInput({ id, label, value, min, max, onChange }) {
    const input = /** @type {HTMLInputElement} */ (
      createElement('input', {
        className: 'number-input',
        attrs: {
          id,
          type: 'number',
          step: '0.5',
          min: String(min),
          max: String(max),
          value: String(value),
        },
      })
    );

    const handleEdit = () => {
      const parsed = Number(input.value);
      if (!Number.isFinite(parsed)) {
        return;
      }
      const clamped = roundTenth(clamp(parsed, min, max));
      onChange(clamped);
    };

    input.addEventListener('input', handleEdit);
    input.addEventListener('change', handleEdit);
    this.reviewCleanups.push(
      () => input.removeEventListener('input', handleEdit),
      () => input.removeEventListener('change', handleEdit)
    );

    return createElement('label', { className: 'field-label', attrs: { for: id } }, [label, input]);
  }

  /**
   * @private
   */
  togglePreview() {
    if (!this.draftBundle) {
      return;
    }
    this.setPreviewActive(!this.previewActive);
    this.setStatus(
      this.previewActive
        ? '3D ghost preview enabled. Inspect wall overlays before applying.'
        : '3D ghost preview hidden.',
      'info'
    );
  }

  /**
   * @private
   * @param {boolean} active
   */
  setPreviewActive(active) {
    this.previewActive = active && Boolean(this.draftBundle);
    if (this.previewActive && this.draftBundle) {
      this.ghostOverlay.showScan(
        this.draftBundle,
        this.getPreviewRoomConfig(),
        this.selectedFeatureIds,
        this.includePerimeter
      );
    } else {
      this.ghostOverlay.clear();
    }
    if (this.modalEl) {
      this.modalEl.classList.toggle('is-previewing', this.previewActive);
    }
    if (this.backdropEl) {
      this.backdropEl.classList.toggle('is-previewing', this.previewActive);
    }
    if (this.previewBtn) {
      this.previewBtn.setAttribute('aria-pressed', String(this.previewActive));
      this.previewBtn.textContent = this.previewActive ? 'Hide 3D Preview' : 'Preview in 3D';
    }
  }

  /**
   * @private
   */
  applyToRoom() {
    if (!this.draftBundle || this.store.isReadOnly()) {
      return;
    }
    const bundle = this.draftBundle;
    const selectedCount = this.selectedFeatureIds.size;
    const polyCount =
      this.includePerimeter && bundle.perimeterVerticesIn ? bundle.perimeterVerticesIn.length : 0;
    const swatchCount = this.includeMaterials ? (bundle.sampledMaterials?.length ?? 0) : 0;
    this.setPreviewActive(false);
    this.preloadSampledWebpSwatches(bundle);
    const effectiveBundle = filterSelectedFurnitureBoxFeatures(bundle, this.selectedFeatureIds);
    const shouldImportBoxes =
      this.importFurnitureBoxes && countDetectedFurnitureBoxes(effectiveBundle) > 0;

    if (this.houseStore) {
      this.houseStore.applyScanBundle(
        effectiveBundle,
        this.selectedFeatureIds,
        this.includePerimeter,
        this.includeMaterials,
        null,
        shouldImportBoxes
      );
    } else {
      const patch = buildRoomPatchFromScan(
        effectiveBundle,
        this.store.getRoomConfig(),
        this.selectedFeatureIds,
        this.includePerimeter,
        this.includeMaterials
      );
      this.store.applyRoomConfigPatch(patch);
      if (shouldImportBoxes) {
        const boxes = extractScannedFurnitureItemsFromBundle(
          effectiveBundle,
          this.store.getRoomConfig()
        );
        this.store.appendImportedFurnitureItems(boxes);
      }
    }

    this.store.setStatusMessage(
      this.formatApplyStatusToast(polyCount, selectedCount, swatchCount),
      StatusTone.INFO
    );
    this.close();
  }

  /**
   * @private
   * @param {import('../domain/roomScan.js').RoomScanBundle} bundle
   */
  preloadSampledWebpSwatches(bundle) {
    if (!this.includeMaterials || !this.materialProvider) {
      return;
    }
    for (const mat of bundle.sampledMaterials ?? []) {
      if (mat.inlineWebpBase64) {
        void this.materialProvider.preloadSwatchBytes(
          mat.id,
          mat.inlineWebpBase64,
          mat.baseColorHex
        );
      }
    }
  }

  /**
   * @private
   * @param {number} polyCount
   * @param {number} selectedCount
   * @param {number} swatchCount
   * @returns {string}
   */
  formatApplyStatusToast(polyCount, selectedCount, swatchCount) {
    const shapeNote = polyCount >= 3 ? `${polyCount}-corner polygon, ` : '';
    const swatchNote =
      swatchCount > 0 ? `, ${swatchCount} swatch${swatchCount === 1 ? '' : 'es'}` : '';
    return `Applied room scan (${shapeNote}${selectedCount} feature${selectedCount === 1 ? '' : 's'}${swatchNote}).`;
  }

  /**
   * @private
   */
  syncFooterButtons() {
    const hasDraft = Boolean(this.draftBundle);
    if (this.previewBtn) {
      this.previewBtn.disabled = !hasDraft;
    }
    if (this.applyBtn) {
      this.applyBtn.disabled = !hasDraft || this.store.isReadOnly();
    }
  }

  destroy() {
    this.close();
    this.clearReviewDom();
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups = [];
  }
}
