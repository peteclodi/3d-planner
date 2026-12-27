import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClearanceEvaluator } from '../src/domain/clearanceRules.js';
import { FeatureId, GlassBlockLayout } from '../src/domain/enums.js';
import { PlannerStore } from '../src/state/plannerStore.js';
import { FeaturePopupView } from '../src/ui/featurePopupView.js';
import { createStubEvent, installStubDom } from './helpers/domStub.js';

describe('FeaturePopupView', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('opens declarative configuration controls for features and walls and closes on Escape', () => {
    const { doc } = installStubDom(vi);
    const popupEl = doc.registerElement('feature-popup', 'section');
    const titleEl = doc.registerElement('feature-popup-title', 'h2');
    const bodyEl = doc.registerElement('feature-popup-body', 'div');
    doc.registerElement('close-feature-popup-btn', 'button');

    const store = new PlannerStore(new ClearanceEvaluator());
    const onActiveFeatureChange = vi.fn();
    const view = new FeaturePopupView({ store, onActiveFeatureChange });
    view.mount();

    // Open Closet Door during daytime first, then switch to nighttime (8 PM – 7 AM)
    view.open(FeatureId.CLOSET_DOOR);
    expect(popupEl.hidden).toBe(false);
    expect(titleEl.textContent).toBe('Closet Door');
    expect(onActiveFeatureChange).toHaveBeenCalledWith(FeatureId.CLOSET_DOOR);

    const doorOpenBtn = bodyEl.querySelector('button[id="feat-popup-door-open-closet"]');
    const closetNote = bodyEl.querySelector('p[id="feat-popup-closet-note"]');
    expect(doorOpenBtn?.textContent).toBe('Door: Open');
    expect(closetNote?.textContent).toBe('Monsters visit 8:00 PM – 7:00 AM');

    store.setClockState(true, '8:30 PM');
    expect(closetNote?.textContent).toBe('Peeking inside: Sulley');

    doorOpenBtn?.click();
    expect(doorOpenBtn?.textContent).toBe('Door: Closed');
    expect(doorOpenBtn?.getAttribute('aria-pressed')).toBe('false');
    expect(closetNote?.textContent).toBe('Open door to peek inside');

    doorOpenBtn?.click();
    expect(doorOpenBtn?.textContent).toBe('Door: Open');
    expect(closetNote?.textContent).toBe('Peeking inside: Mike W.');

    // Open Glass Block Window and switch block layout
    view.open(FeatureId.GLASS_BLOCK);
    expect(titleEl.textContent).toBe('Glass Block Window');
    const layoutSelect = bodyEl.querySelector('select[id="feat-popup-gbLayout"]');
    expect(layoutSelect).not.toBeNull();
    if (layoutSelect) {
      layoutSelect.value = GlassBlockLayout.STAGGERED;
      layoutSelect.dispatchEvent(createStubEvent('change'));
    }
    expect(store.getRoomConfig().gbLayout).toBe(GlassBlockLayout.STAGGERED);

    // Open East Wall and verify room color presets render
    view.open(FeatureId.WALL_EAST);
    expect(titleEl.textContent).toBe('East Wall');
    const swatchBtns = bodyEl.querySelectorAll('button');
    expect(swatchBtns.length).toBeGreaterThan(1);

    // Pressing Escape closes the popup
    doc.dispatchEvent(createStubEvent('keydown', { key: 'Escape' }));
    expect(popupEl.hidden).toBe(true);
    expect(view.getActiveFeatureId()).toBeNull();
    expect(onActiveFeatureChange).toHaveBeenLastCalledWith(null);

    view.destroy();
  });
});
