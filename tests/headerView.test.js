import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClearanceEvaluator } from '../src/domain/clearanceRules.js';
import { SheetDetent } from '../src/domain/enums.js';
import { PlannerStore } from '../src/state/plannerStore.js';
import {
  HeaderView,
  deriveExportFilename,
  nextOpenSheetDetent,
  resolveNearestSheetDetent,
} from '../src/ui/headerView.js';
import { createStubEvent, installStubDom } from './helpers/domStub.js';

/**
 * @param {import('./helpers/domStub.js').StubDocument} doc
 */
function setupHeaderDom(doc) {
  const main = doc.createElement('main');
  const header = doc.createElement('header');
  doc.body.appendChild(main);
  doc.body.appendChild(header);

  const summaryEl = doc.registerElement('room-summary', 'p');
  const photoBtn = doc.registerElement('btn-photo-layout', 'button');
  const clearBtn = doc.registerElement('btn-clear-furniture', 'button');
  doc.registerElement('btn-export-json', 'button');
  doc.registerElement('import-json', 'input');
  const toggleBtn = doc.registerElement('toggle-sidebar-btn', 'button');
  const selectedFloating = doc.registerElement('selected-floating', 'section');
  const backdropEl = doc.registerElement('sidebar-backdrop', 'div');
  const sidebarEl = doc.registerElement('sidebar', 'aside');
  const closeBtn = doc.createElement('button');
  closeBtn.setAttribute('id', 'close-sidebar-btn');
  sidebarEl.appendChild(closeBtn);

  const presetBtn = doc.createElement('button');
  presetBtn.setAttribute('data-camera-preset', 'top');
  header.appendChild(presetBtn);

  return {
    main,
    header,
    summaryEl,
    photoBtn,
    clearBtn,
    toggleBtn,
    selectedFloating,
    backdropEl,
    sidebarEl,
    closeBtn,
    presetBtn,
  };
}

describe('HeaderView', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('updates room summary, triggers presets, and manages compact modal drawer inertness', () => {
    const { doc, setCompactMode } = installStubDom(vi, { matchMediaMatches: true });
    const dom = setupHeaderDom(doc);
    const store = new PlannerStore(new ClearanceEvaluator());
    const onCameraPreset = vi.fn();
    const view = new HeaderView({ store, onCameraPreset });

    view.mount();

    expect(dom.summaryEl.textContent).toContain("9.0' × 14.0'");
    expect(dom.sidebarEl.getAttribute('role')).toBe('dialog');
    expect(dom.sidebarEl.inert).toBe(true);
    expect(dom.backdropEl.hidden).toBe(true);

    // Open drawer in compact mode -> marks background landmarks inert & focuses close button
    dom.toggleBtn.click();
    expect(dom.sidebarEl.getAttribute('aria-modal')).toBe('true');
    expect(dom.backdropEl.hidden).toBe(false);
    expect(dom.main.inert).toBe(true);
    expect(dom.header.inert).toBe(true);
    expect(dom.selectedFloating.inert).toBe(true);
    expect(dom.closeBtn.focusCalls).toBe(1);

    // Pressing Escape closes drawer and restores focus to toggle button
    doc.dispatchEvent(createStubEvent('keydown', { key: 'Escape' }));
    expect(dom.sidebarEl.inert).toBe(true);
    expect(dom.main.inert).toBe(false);
    expect(dom.toggleBtn.focusCalls).toBe(1);

    // Camera preset button delegates preset name
    dom.presetBtn.click();
    expect(onCameraPreset).toHaveBeenCalledWith('top');

    // Room resize updates summary and document title live
    store.updateRoomConfig('width', 120);
    expect(dom.summaryEl.textContent).toContain("10.0' × 14.0'");
    expect(doc.title).toContain("10.0' × 14.0'");
    expect(deriveExportFilename(store.getRoomConfig())).toBe('bedroom-layout-10x14.json');
    expect(deriveExportFilename({ width: 108, length: 150 })).toBe('bedroom-layout-9x12.5.json');

    // Switching to desktop mode removes dialog role
    setCompactMode(false);
    expect(dom.sidebarEl.getAttribute('role')).toBeNull();

    view.destroy();
    expect(dom.main.inert).toBe(false);
  });

  it('supports 3-detent mobile bottom sheet (PEEK, HALF, FULL), non-inert 3D viewport in PEEK/HALF, drag snapping, and Scan Room CTA', () => {
    const { doc } = installStubDom(vi, {
      innerWidth: 412,
      innerHeight: 915,
      matchMediaMatches: true,
      mobileMediaMatches: true,
    });
    const dom = setupHeaderDom(doc);
    const launchScanBtn = doc.registerElement('btn-launch-android-scan', 'button');
    const drawerHeader = doc.createElement('div');
    drawerHeader.className = 'sidebar-drawer-header';
    const cycleBtn = doc.createElement('button');
    cycleBtn.setAttribute('id', 'btn-cycle-sidebar-detent');
    drawerHeader.appendChild(cycleBtn);
    dom.sidebarEl.appendChild(drawerHeader);

    const store = new PlannerStore(new ClearanceEvaluator());
    const onLaunchAndroidScan = vi.fn();
    const view = new HeaderView({
      store,
      onCameraPreset: vi.fn(),
      onLaunchAndroidScan,
    });
    view.mount();

    expect(view.getSheetDetent()).toBe(SheetDetent.COLLAPSED);
    expect(cycleBtn.hidden).toBe(false);

    // Open mobile bottom sheet -> defaults to HALF detent, keeps <main> interactive (not inert) and hides backdrop
    dom.toggleBtn.click();
    expect(view.getSheetDetent()).toBe(SheetDetent.HALF);
    expect(dom.sidebarEl.dataset.detent).toBe(SheetDetent.HALF);
    expect(dom.backdropEl.hidden).toBe(true);
    expect(dom.main.inert).toBe(false);
    expect(cycleBtn.textContent).toBe('Height: Half');

    // Single-pointer cycle button: HALF -> FULL (activates modal backdrop + inert background)
    cycleBtn.click();
    expect(view.getSheetDetent()).toBe(SheetDetent.FULL);
    expect(dom.sidebarEl.dataset.detent).toBe(SheetDetent.FULL);
    expect(dom.backdropEl.hidden).toBe(false);
    expect(dom.main.inert).toBe(true);
    expect(dom.sidebarEl.getAttribute('aria-modal')).toBe('true');

    // Single-pointer cycle button: FULL -> PEEK (restores live 3D viewport interactivity)
    cycleBtn.click();
    expect(view.getSheetDetent()).toBe(SheetDetent.PEEK);
    expect(dom.backdropEl.hidden).toBe(true);
    expect(dom.main.inert).toBe(false);
    expect(nextOpenSheetDetent(SheetDetent.PEEK)).toBe(SheetDetent.HALF);

    // Pointer-drag gesture on .sidebar-drawer-header snaps upward to FULL and downward to COLLAPSED
    dom.sidebarEl.rect = { left: 0, top: 640, right: 412, bottom: 915, width: 412, height: 275 };
    drawerHeader.dispatchEvent(
      createStubEvent('pointerdown', { button: 0, pointerId: 11, clientY: 650 })
    );
    drawerHeader.dispatchEvent(createStubEvent('pointermove', { pointerId: 11, clientY: 160 }));
    drawerHeader.dispatchEvent(createStubEvent('pointerup', { pointerId: 11, clientY: 160 }));
    expect(view.getSheetDetent()).toBe(SheetDetent.FULL);

    dom.sidebarEl.rect = { left: 0, top: 128, right: 412, bottom: 915, width: 412, height: 787 };
    drawerHeader.dispatchEvent(
      createStubEvent('pointerdown', { button: 0, pointerId: 12, clientY: 140 })
    );
    drawerHeader.dispatchEvent(createStubEvent('pointermove', { pointerId: 12, clientY: 850 }));
    drawerHeader.dispatchEvent(createStubEvent('pointerup', { pointerId: 12, clientY: 850 }));
    expect(view.getSheetDetent()).toBe(SheetDetent.COLLAPSED);

    expect(resolveNearestSheetDetent(0.1)).toBe(SheetDetent.COLLAPSED);
    expect(resolveNearestSheetDetent(0.32)).toBe(SheetDetent.PEEK);
    expect(resolveNearestSheetDetent(0.55)).toBe(SheetDetent.HALF);
    expect(resolveNearestSheetDetent(0.82)).toBe(SheetDetent.FULL);

    launchScanBtn.click();
    expect(onLaunchAndroidScan).toHaveBeenCalledTimes(1);

    view.destroy();
  });
});
