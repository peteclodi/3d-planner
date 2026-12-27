import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClearanceEvaluator } from '../src/domain/clearanceRules.js';
import { ContextTargetKind, DoorId, WallId } from '../src/domain/enums.js';
import { PlannerStore } from '../src/state/plannerStore.js';
import { ContextMenuView } from '../src/ui/contextMenuView.js';
import { createStubEvent, installStubDom } from './helpers/domStub.js';

describe('ContextMenuView', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('clamps manual fallback position away from (0,0) and restores focus on close', () => {
    const { doc } = installStubDom(vi, {
      innerWidth: 800,
      innerHeight: 600,
      cssSupportsAnchor: true,
    });
    const popoverEl = doc.registerElement('context-menu', 'div');
    const anchorEl = doc.registerElement('context-menu-anchor', 'span');
    doc.registerElement('context-color-picker', 'input');
    const triggerBtn = doc.registerElement('external-trigger', 'button');
    triggerBtn.focus();

    // Simulate anchored open failing/collapsing at (0, 0)
    popoverEl.rect = { left: 0, top: 0, right: 220, bottom: 180, width: 220, height: 180 };

    const store = new PlannerStore(new ClearanceEvaluator());
    const view = new ContextMenuView({ store });
    view.mount();

    view.open({ kind: ContextTargetKind.DOOR, doorId: DoorId.ENTRY }, 750, 560);

    expect(popoverEl.classList.contains('context-menu-manual')).toBe(true);
    expect(popoverEl.style.left).toBe('572px');
    expect(popoverEl.style.top).toBe('412px');
    expect(anchorEl.style.left).toBe('750px');
    expect(popoverEl.showPopoverCalls).toHaveLength(1);

    // ArrowDown and Escape keyboard navigation
    popoverEl.dispatchEvent(createStubEvent('keydown', { key: 'ArrowDown' }));
    popoverEl.dispatchEvent(createStubEvent('keydown', { key: 'Escape' }));

    expect(popoverEl.hidePopoverCalls).toBe(1);
    expect(triggerBtn.focusCalls).toBe(2);

    view.destroy();
  });

  it('falls back gracefully when showPopover({ source }) throws and toggles wall/furniture actions', () => {
    const { doc } = installStubDom(vi, { cssSupportsAnchor: true });
    const popoverEl = doc.registerElement('context-menu', 'div');
    popoverEl.throwOnShowPopoverWithSource = true;
    doc.registerElement('context-menu-anchor', 'span');
    const colorPicker = doc.registerElement('context-color-picker', 'input');

    const store = new PlannerStore(new ClearanceEvaluator());
    store.resetToPhotoLayout();
    const view = new ContextMenuView({ store });
    view.mount();

    view.open({ kind: ContextTargetKind.WALL, wallId: WallId.NORTH }, 200, 150);
    expect(popoverEl.classList.contains('context-menu-manual')).toBe(true);

    const changeColorBtn = popoverEl.querySelector('button');
    changeColorBtn?.click();
    expect(colorPicker.clickCalls).toBe(1);
    colorPicker.value = '#123456';
    colorPicker.dispatchEvent(createStubEvent('input'));
    expect(store.getRoomConfig().northWallColor).toBe('#123456');

    view.open({ kind: ContextTargetKind.DOOR, doorId: DoorId.CLOSET }, 120, 120);
    const doorStateBtn = popoverEl.querySelector('button');
    expect(doorStateBtn?.textContent).toContain('Door State');
    doorStateBtn?.click();
    expect(store.getRoomConfig().closetOpen).toBe(false);

    view.destroy();
  });
});
