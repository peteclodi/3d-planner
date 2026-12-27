import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClearanceEvaluator } from '../src/domain/clearanceRules.js';
import { PlannerStore } from '../src/state/plannerStore.js';
import { HeaderView, deriveExportFilename } from '../src/ui/headerView.js';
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
});
