import { SheetDetent, StatusTone, StoreEvent } from '../domain/enums.js';
import { clamp, formatDecimalFeet } from '../domain/geometryMath.js';
import { MAX_HOUSE_IMPORT_BYTES } from '../domain/houseModel.js';
import {
  MAX_IMPORT_BYTES,
  parseAndValidateLayout,
  serializeLayout,
} from '../domain/layoutSerializer.js';
import { mustGetElement } from './domUtils.js';
import { handleFocusTrapKeydown } from './focusTrap.js';

const COMPACT_QUERY = '(max-width: 1024px)';
const MOBILE_SHEET_QUERY = '(max-width: 640px) and (min-height: 501px)';
const SHEET_DRAG_ACTIVATION_PX = 4;

/** @type {Readonly<Record<import('../domain/enums.js').SheetDetentValue, number>>} */
const DETENT_HEIGHT_RATIOS = Object.freeze({
  [SheetDetent.COLLAPSED]: 0,
  [SheetDetent.PEEK]: 0.3,
  [SheetDetent.HALF]: 0.54,
  [SheetDetent.FULL]: 0.86,
});

/**
 * Resolves the nearest `SheetDetent` from a dragged height-to-viewport ratio.
 * @param {number} heightRatio
 * @returns {import('../domain/enums.js').SheetDetentValue}
 */
export function resolveNearestSheetDetent(heightRatio) {
  if (!Number.isFinite(heightRatio) || heightRatio < 0.18) {
    return SheetDetent.COLLAPSED;
  }
  if (heightRatio < 0.42) {
    return SheetDetent.PEEK;
  }
  if (heightRatio < 0.7) {
    return SheetDetent.HALF;
  }
  return SheetDetent.FULL;
}

/**
 * Cycles through open mobile bottom-sheet detents (`PEEK -> HALF -> FULL -> PEEK`)
 * as a single-pointer WCAG 2.2 AA SC 2.5.7 alternative to dragging.
 * @param {import('../domain/enums.js').SheetDetentValue} current
 * @returns {import('../domain/enums.js').SheetDetentValue}
 */
export function nextOpenSheetDetent(current) {
  switch (current) {
    case SheetDetent.PEEK:
      return SheetDetent.HALF;
    case SheetDetent.HALF:
      return SheetDetent.FULL;
    case SheetDetent.FULL:
    default:
      return SheetDetent.PEEK;
  }
}

/**
 * Returns visible text and accessible `aria-label` (preserving WCAG 2.5.3 Label in Name)
 * for the mobile sheet height cycle button.
 * @param {import('../domain/enums.js').SheetDetentValue} detent
 * @returns {{ text: string, ariaLabel: string }}
 */
function formatDetentCycleLabel(detent) {
  switch (detent) {
    case SheetDetent.PEEK:
      return { text: 'Height: Peek', ariaLabel: 'Height: Peek (switch to Half)' };
    case SheetDetent.FULL:
      return { text: 'Height: Full', ariaLabel: 'Height: Full (switch to Peek)' };
    case SheetDetent.HALF:
    default:
      return { text: 'Height: Half', ariaLabel: 'Height: Half (switch to Full)' };
  }
}

/**
 * Formats an inch dimension as a clean feet slug for filenames (e.g., 108 -> "9", 150 -> "12.5").
 * @param {number} inches
 * @returns {string}
 */
function formatFeetSlug(inches) {
  const feet = inches / 12;
  return Number.isInteger(feet) ? String(feet) : feet.toFixed(1).replace(/\.0$/, '');
}

/**
 * Derives the exported JSON filename from active room width and length.
 * @param {Pick<import('../domain/roomConfig.js').RoomConfig, 'width' | 'length'>} roomConfig
 * @returns {string}
 */
export function deriveExportFilename(roomConfig) {
  return `bedroom-layout-${formatFeetSlug(roomConfig.width)}x${formatFeetSlug(roomConfig.length)}.json`;
}

/**
 * Returns the background landmark sibling elements that must be made inert
 * while a full-screen modal editor drawer is open.
 * @returns {HTMLElement[]}
 */
function getBackgroundLandmarks() {
  const candidates = [
    document.querySelector('main'),
    document.querySelector('header'),
    document.getElementById('house-navigator-bar'),
    document.getElementById('selected-floating'),
  ];
  return candidates.filter((el) => el instanceof HTMLElement);
}

/**
 * Manages the top header summary, camera preset buttons, layout actions
 * (Scan Room, Photo Layout, Clear, Save/Load JSON), horizontal toolbar scroll-edge
 * affordances, and responsive sidebar / 3-detent mobile bottom sheet state.
 */
export class HeaderView {
  /**
   * @param {Object} options
   * @param {import('../state/plannerStore.js').PlannerStore} options.store
   * @param {import('../state/houseStore.js').HouseStore} [options.houseStore]
   * @param {(preset: string) => void} options.onCameraPreset
   * @param {() => void} [options.onLaunchAndroidScan]
   */
  constructor({ store, houseStore, onCameraPreset, onLaunchAndroidScan }) {
    this.store = store;
    this.houseStore = houseStore ?? null;
    this.onCameraPreset = onCameraPreset;
    this.onLaunchAndroidScan = onLaunchAndroidScan ?? null;
    /** @type {Array<() => void>} */
    this.cleanups = [];
    /** @type {((open: boolean) => void) | null} */
    this.setSidebarOpenFn = null;
    /** @type {((detent: import('../domain/enums.js').SheetDetentValue) => void) | null} */
    this.setSheetDetentFn = null;
    /** @type {(() => import('../domain/enums.js').SheetDetentValue) | null} */
    this.getSheetDetentFn = null;
    /** @type {MediaQueryList | null} */
    this.compactMedia = null;
    /** @type {MediaQueryList | null} */
    this.mobileSheetMedia = null;
    /** @type {HTMLElement[]} */
    this.backgroundLandmarks = [];
  }

  mount() {
    const summaryEl = mustGetElement('room-summary');
    const photoBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-photo-layout'));
    const clearBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-clear-furniture'));
    const exportBtn = mustGetElement('btn-export-json');
    const importInput = /** @type {HTMLInputElement} */ (mustGetElement('import-json'));
    const importLabel = document.querySelector('label[for="import-json"]');
    const toggleSidebarBtn = mustGetElement('toggle-sidebar-btn');
    const closeSidebarBtn = mustGetElement('close-sidebar-btn');
    const cycleDetentBtn = /** @type {HTMLButtonElement | null} */ (
      document.getElementById('btn-cycle-sidebar-detent')
    );
    const launchScanBtn = /** @type {HTMLButtonElement | null} */ (
      document.getElementById('btn-launch-android-scan')
    );
    const roomLaunchScanBtn = /** @type {HTMLButtonElement | null} */ (
      document.getElementById('btn-room-launch-android-scan')
    );
    const toolbarScrollEl =
      document.getElementById('toolbar-scroll') ?? document.querySelector('.toolbar-scroll');
    const backdropEl = mustGetElement('sidebar-backdrop');
    const sidebarEl = mustGetElement('sidebar');
    const drawerHeaderEl =
      document.getElementById('sidebar-drawer-header') ??
      sidebarEl.querySelector('.sidebar-drawer-header');
    const backgroundLandmarks = getBackgroundLandmarks();
    this.backgroundLandmarks = backgroundLandmarks;

    const compactMedia =
      typeof window.matchMedia === 'function' ? window.matchMedia(COMPACT_QUERY) : null;
    const mobileSheetMedia =
      typeof window.matchMedia === 'function' ? window.matchMedia(MOBILE_SHEET_QUERY) : null;
    this.compactMedia = compactMedia;
    this.mobileSheetMedia = mobileSheetMedia;

    let isSidebarOpen = compactMedia ? !compactMedia.matches : true;
    /** @type {import('../domain/enums.js').SheetDetentValue} */
    let lastOpenDetent = SheetDetent.HALF;
    /** @type {import('../domain/enums.js').SheetDetentValue} */
    let sheetDetent = isSidebarOpen ? SheetDetent.HALF : SheetDetent.COLLAPSED;

    const focusDrawerEntry = () => {
      if (!closeSidebarBtn.hidden && !closeSidebarBtn.closest('[hidden]')) {
        closeSidebarBtn.focus();
        return;
      }
      const activeTab = sidebarEl.querySelector('[role="tab"][aria-selected="true"]');
      if (activeTab instanceof HTMLElement) {
        activeTab.focus();
        return;
      }
      sidebarEl.focus();
    };

    const setBackgroundInert = (/** @type {boolean} */ inert) => {
      for (const landmark of backgroundLandmarks) {
        landmark.inert = inert;
      }
    };

    const isModalActive = () => {
      const isCompact = Boolean(compactMedia?.matches);
      if (!isCompact || !isSidebarOpen) {
        return false;
      }
      const isMobileSheet = Boolean(mobileSheetMedia?.matches);
      if (!isMobileSheet) {
        return true;
      }
      return sheetDetent === SheetDetent.FULL;
    };

    const applySidebarState = () => {
      const isCompact = Boolean(compactMedia?.matches);
      const isMobileSheet = isCompact && Boolean(mobileSheetMedia?.matches);
      if (!isSidebarOpen) {
        sheetDetent = SheetDetent.COLLAPSED;
      } else if (sheetDetent === SheetDetent.COLLAPSED) {
        sheetDetent = lastOpenDetent;
      }

      const modalOpen = isModalActive();
      toggleSidebarBtn.setAttribute('aria-expanded', String(isSidebarOpen));
      sidebarEl.classList.toggle('is-collapsed', !isSidebarOpen);
      sidebarEl.inert = !isSidebarOpen;
      backdropEl.hidden = !modalOpen;
      setBackgroundInert(modalOpen);

      if (isMobileSheet) {
        sidebarEl.dataset.detent = sheetDetent;
        if (cycleDetentBtn) {
          cycleDetentBtn.hidden = false;
          const labelSpec = formatDetentCycleLabel(isSidebarOpen ? sheetDetent : lastOpenDetent);
          cycleDetentBtn.textContent = labelSpec.text;
          cycleDetentBtn.setAttribute('aria-label', labelSpec.ariaLabel);
        }
      } else {
        delete sidebarEl.dataset.detent;
        if (cycleDetentBtn) {
          cycleDetentBtn.hidden = true;
        }
      }

      if (isCompact && (!isMobileSheet || modalOpen)) {
        sidebarEl.setAttribute('role', 'dialog');
        if (modalOpen) {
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
     * @param {import('../domain/enums.js').SheetDetentValue} nextDetent
     * @param {{ manageFocus?: boolean }} [opts]
     */
    const setSheetDetent = (nextDetent, { manageFocus = true } = {}) => {
      const wasOpen = isSidebarOpen;
      if (nextDetent === SheetDetent.COLLAPSED) {
        isSidebarOpen = false;
        sheetDetent = SheetDetent.COLLAPSED;
      } else {
        isSidebarOpen = true;
        sheetDetent = nextDetent;
        lastOpenDetent = nextDetent;
      }
      applySidebarState();
      if (!manageFocus || !compactMedia?.matches) {
        return;
      }
      if (isSidebarOpen && !wasOpen) {
        focusDrawerEntry();
      } else if (!isSidebarOpen && wasOpen) {
        toggleSidebarBtn.focus();
      }
    };

    /**
     * @param {boolean} open
     */
    const setSidebarOpen = (open) => {
      setSheetDetent(open ? lastOpenDetent : SheetDetent.COLLAPSED);
    };

    this.setSidebarOpenFn = setSidebarOpen;
    this.setSheetDetentFn = (detent) => setSheetDetent(detent);
    this.getSheetDetentFn = () => sheetDetent;

    if (drawerHeaderEl instanceof HTMLElement) {
      this.mountSheetDragGesture(
        drawerHeaderEl,
        sidebarEl,
        () => Boolean(compactMedia?.matches && mobileSheetMedia?.matches),
        () => sheetDetent,
        (detent) => setSheetDetent(detent, { manageFocus: detent === SheetDetent.COLLAPSED })
      );
    }

    if (toolbarScrollEl instanceof HTMLElement) {
      this.mountToolbarScrollAffordance(toolbarScrollEl);
    }

    const syncReadOnlyControls = () => {
      const readOnly = this.store.isReadOnly();
      photoBtn.disabled = readOnly;
      clearBtn.disabled = readOnly;
      importInput.disabled = readOnly;
      if (importLabel instanceof HTMLElement) {
        importLabel.classList.toggle('is-disabled', readOnly);
        if (readOnly) {
          importLabel.setAttribute('aria-disabled', 'true');
        } else {
          importLabel.removeAttribute('aria-disabled');
        }
      }
      if (launchScanBtn) {
        launchScanBtn.disabled = readOnly;
      }
      if (roomLaunchScanBtn) {
        roomLaunchScanBtn.disabled = readOnly;
      }
    };
    const updateSummary = () => {
      const cfg = this.store.getRoomConfig();
      const knee = Math.min(cfg.kneeWallH, cfg.ceilingH);
      const widthLabel = formatDecimalFeet(cfg.width);
      const lengthLabel = formatDecimalFeet(cfg.length);
      const clockLabel = this.store.getClockTimeLabel();
      const timeSuffix = clockLabel ? ` • ${clockLabel}` : '';
      const hasMultiRooms =
        this.houseStore !== null &&
        (this.houseStore.getRooms().length > 1 || this.houseStore.getFloors().length > 1);
      const roomPrefix = hasMultiRooms ? `${this.houseStore?.getActiveRoom().name} • ` : '';
      summaryEl.textContent = `${roomPrefix}${widthLabel} × ${lengthLabel} • Knee ${formatDecimalFeet(knee)} / Ceil ${formatDecimalFeet(cfg.ceilingH)}${timeSuffix}`;
      document.title = `3D Bedroom Layout Planner (${widthLabel} × ${lengthLabel})`;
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
    const onCycleDetent = () => {
      const next = nextOpenSheetDetent(isSidebarOpen ? sheetDetent : lastOpenDetent);
      setSheetDetent(next, { manageFocus: false });
    };
    const onLaunchScan = () => {
      this.onLaunchAndroidScan?.();
    };
    const onKeyDown = (/** @type {KeyboardEvent} */ event) => {
      if (!(isSidebarOpen && compactMedia?.matches)) {
        return;
      }
      if (event.key === 'Escape') {
        setSidebarOpen(false);
        return;
      }
      if (isModalActive()) {
        handleFocusTrapKeydown(event, sidebarEl);
      }
    };
    const onMediaChange = () => {
      if (!compactMedia?.matches) {
        isSidebarOpen = true;
      }
      applySidebarState();
      if (isModalActive() && !sidebarEl.contains(document.activeElement)) {
        focusDrawerEntry();
      }
    };

    photoBtn.addEventListener('click', onPhoto);
    clearBtn.addEventListener('click', onClear);
    exportBtn.addEventListener('click', onExport);
    importInput.addEventListener('change', onImport);
    toggleSidebarBtn.addEventListener('click', onToggleSidebar);
    closeSidebarBtn.addEventListener('click', onCloseSidebar);
    cycleDetentBtn?.addEventListener('click', onCycleDetent);
    launchScanBtn?.addEventListener('click', onLaunchScan);
    roomLaunchScanBtn?.addEventListener('click', onLaunchScan);
    backdropEl.addEventListener('click', onCloseSidebar);
    document.addEventListener('keydown', onKeyDown);
    compactMedia?.addEventListener('change', onMediaChange);
    mobileSheetMedia?.addEventListener('change', onMediaChange);

    this.cleanups.push(
      () => photoBtn.removeEventListener('click', onPhoto),
      () => clearBtn.removeEventListener('click', onClear),
      () => exportBtn.removeEventListener('click', onExport),
      () => importInput.removeEventListener('change', onImport),
      () => toggleSidebarBtn.removeEventListener('click', onToggleSidebar),
      () => closeSidebarBtn.removeEventListener('click', onCloseSidebar),
      () => cycleDetentBtn?.removeEventListener('click', onCycleDetent),
      () => launchScanBtn?.removeEventListener('click', onLaunchScan),
      () => roomLaunchScanBtn?.removeEventListener('click', onLaunchScan),
      () => backdropEl.removeEventListener('click', onCloseSidebar),
      () => document.removeEventListener('keydown', onKeyDown),
      () => compactMedia?.removeEventListener('change', onMediaChange),
      () => mobileSheetMedia?.removeEventListener('change', onMediaChange),
      this.store.subscribe(StoreEvent.ROOM_CHANGED, updateSummary),
      this.store.subscribe(StoreEvent.HOUSE_CHANGED, updateSummary),
      this.store.subscribe(StoreEvent.CLOCK_CHANGED, updateSummary),
      this.store.subscribe(StoreEvent.READ_ONLY_CHANGED, syncReadOnlyControls)
    );

    applySidebarState();
    syncReadOnlyControls();
    updateSummary();
  }

  /**
   * Attaches pointer-drag snapping (`PEEK` / `HALF` / `FULL` / `COLLAPSED`) to `.sidebar-drawer-header`.
   * @private
   * @param {HTMLElement} handleEl
   * @param {HTMLElement} sidebarEl
   * @param {() => boolean} isMobileSheetActive
   * @param {() => import('../domain/enums.js').SheetDetentValue} getDetent
   * @param {(detent: import('../domain/enums.js').SheetDetentValue) => void} applyDetent
   */
  mountSheetDragGesture(handleEl, sidebarEl, isMobileSheetActive, getDetent, applyDetent) {
    /** @type {{ pointerId: number, startY: number, startHeight: number, moved: boolean } | null} */
    let dragState = null;

    const getViewportHeight = () => Math.max(1, window.innerHeight || 800);

    const endDrag = (/** @type {PointerEvent} */ event, /** @type {boolean} */ commitSnap) => {
      if (!dragState || event.pointerId !== dragState.pointerId) {
        return;
      }
      const finalState = dragState;
      dragState = null;
      sidebarEl.classList.remove('is-sheet-dragging');
      handleEl.classList.remove('is-dragging');
      sidebarEl.style.removeProperty('--sheet-drag-height');
      if (typeof handleEl.releasePointerCapture === 'function') {
        try {
          if (handleEl.hasPointerCapture?.(event.pointerId)) {
            handleEl.releasePointerCapture(event.pointerId);
          }
        } catch {
          // Ignore pointer capture release errors on synthetic events.
        }
      }
      if (!commitSnap || !finalState.moved) {
        return;
      }
      const vh = getViewportHeight();
      const deltaY = event.clientY - finalState.startY;
      const nextHeight = clamp(finalState.startHeight - deltaY, 0, vh * 0.92);
      applyDetent(resolveNearestSheetDetent(nextHeight / vh));
    };

    const onPointerDown = (/** @type {PointerEvent} */ event) => {
      if (!isMobileSheetActive() || event.button !== 0) {
        return;
      }
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('button, a, input, select, textarea')) {
        return;
      }
      const vh = getViewportHeight();
      const measuredHeight = sidebarEl.getBoundingClientRect().height;
      const fallbackRatio = DETENT_HEIGHT_RATIOS[getDetent()] ?? 0.54;
      const startHeight = measuredHeight > 24 ? measuredHeight : Math.round(vh * fallbackRatio);
      dragState = {
        pointerId: event.pointerId,
        startY: event.clientY,
        startHeight,
        moved: false,
      };
      handleEl.setPointerCapture?.(event.pointerId);
    };

    const onPointerMove = (/** @type {PointerEvent} */ event) => {
      if (!dragState || event.pointerId !== dragState.pointerId) {
        return;
      }
      const deltaY = event.clientY - dragState.startY;
      if (!dragState.moved && Math.abs(deltaY) < SHEET_DRAG_ACTIVATION_PX) {
        return;
      }
      dragState.moved = true;
      sidebarEl.classList.add('is-sheet-dragging');
      handleEl.classList.add('is-dragging');
      const vh = getViewportHeight();
      const nextHeight = Math.round(clamp(dragState.startHeight - deltaY, 0, vh * 0.92));
      sidebarEl.style.setProperty('--sheet-drag-height', `${nextHeight}px`);
    };

    const onPointerUp = (/** @type {PointerEvent} */ event) => endDrag(event, true);
    const onPointerCancel = (/** @type {PointerEvent} */ event) => endDrag(event, false);

    handleEl.addEventListener('pointerdown', onPointerDown);
    handleEl.addEventListener('pointermove', onPointerMove);
    handleEl.addEventListener('pointerup', onPointerUp);
    handleEl.addEventListener('pointercancel', onPointerCancel);
    handleEl.addEventListener('lostpointercapture', onPointerCancel);

    this.cleanups.push(
      () => handleEl.removeEventListener('pointerdown', onPointerDown),
      () => handleEl.removeEventListener('pointermove', onPointerMove),
      () => handleEl.removeEventListener('pointerup', onPointerUp),
      () => handleEl.removeEventListener('pointercancel', onPointerCancel),
      () => handleEl.removeEventListener('lostpointercapture', onPointerCancel)
    );
  }

  /**
   * Toggles `.has-scroll-left` / `.has-scroll-right` on `.toolbar-scroll` so edge masks
   * indicate horizontal overflow on compact screens.
   * @private
   * @param {HTMLElement} scrollEl
   */
  mountToolbarScrollAffordance(scrollEl) {
    const syncScrollEdges = () => {
      const maxScroll = (scrollEl.scrollWidth || 0) - (scrollEl.clientWidth || 0);
      const scrollLeft = scrollEl.scrollLeft || 0;
      scrollEl.classList.toggle('has-scroll-left', maxScroll > 4 && scrollLeft > 3);
      scrollEl.classList.toggle('has-scroll-right', maxScroll > 4 && scrollLeft < maxScroll - 3);
    };

    scrollEl.addEventListener('scroll', syncScrollEdges);
    const onWindowResize = () => syncScrollEdges();
    if (typeof window.addEventListener === 'function') {
      window.addEventListener('resize', onWindowResize);
    }
    const resizeObserver =
      typeof ResizeObserver === 'function' ? new ResizeObserver(syncScrollEdges) : null;
    resizeObserver?.observe(scrollEl);
    syncScrollEdges();

    this.cleanups.push(
      () => scrollEl.removeEventListener('scroll', syncScrollEdges),
      () => {
        if (typeof window.removeEventListener === 'function') {
          window.removeEventListener('resize', onWindowResize);
        }
      },
      () => resizeObserver?.disconnect()
    );
  }

  /**
   * Returns the active mobile bottom-sheet detent (`COLLAPSED` | `PEEK` | `HALF` | `FULL`).
   * @returns {import('../domain/enums.js').SheetDetentValue}
   */
  getSheetDetent() {
    return this.getSheetDetentFn ? this.getSheetDetentFn() : SheetDetent.COLLAPSED;
  }

  /**
   * Sets the mobile bottom-sheet detent programmatically.
   * @param {import('../domain/enums.js').SheetDetentValue} detent
   */
  setSheetDetent(detent) {
    this.setSheetDetentFn?.(detent);
  }

  /**
   * Opens the editor drawer / mobile bottom sheet (defaulting to non-modal `HALF` detent on mobile).
   */
  openDrawer() {
    if (this.setSidebarOpenFn) {
      this.setSidebarOpenFn(true);
    }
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
    const json = this.houseStore
      ? this.houseStore.exportHouseJson()
      : serializeLayout(this.store.getRoomConfig(), this.store.getFurnitureItems());
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = deriveExportFilename(this.store.getRoomConfig());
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

    const byteLimit = this.houseStore ? MAX_HOUSE_IMPORT_BYTES : MAX_IMPORT_BYTES;
    if (file.size > byteLimit) {
      this.store.setStatusMessage(
        this.houseStore
          ? 'House layout file exceeds the 4 MB size limit.'
          : 'Layout file exceeds the 1 MB size limit.',
        StatusTone.ERROR
      );
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      if (this.houseStore) {
        this.houseStore.importHouseJson(content);
        return;
      }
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
    for (const landmark of this.backgroundLandmarks) {
      landmark.inert = false;
    }
    this.backgroundLandmarks = [];
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups = [];
    this.setSidebarOpenFn = null;
    this.setSheetDetentFn = null;
    this.getSheetDetentFn = null;
    this.compactMedia = null;
    this.mobileSheetMedia = null;
  }
}
