import { afterEach, describe, expect, it, vi } from 'vitest';
import { HelpPopoverView } from '../src/ui/helpPopoverView.js';
import { createStubEvent, installStubDom } from './helpers/domStub.js';

describe('HelpPopoverView', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('syncs aria-expanded, focuses close button on open, and restores trigger focus on Escape', () => {
    const { doc } = installStubDom(vi);
    const triggerBtn = doc.registerElement('btn-help-shortcuts', 'button');
    triggerBtn.setAttribute('aria-expanded', 'false');
    const popoverEl = doc.registerElement('help-popover', 'div');
    const closeBtn = doc.createElement('button');
    closeBtn.setAttribute('id', 'close-help-btn');
    popoverEl.appendChild(closeBtn);

    const view = new HelpPopoverView();
    view.mount();

    popoverEl.dispatchEvent(createStubEvent('toggle', { newState: 'open' }));
    expect(triggerBtn.getAttribute('aria-expanded')).toBe('true');
    expect(closeBtn.focusCalls).toBe(1);

    popoverEl.dispatchEvent(createStubEvent('keydown', { key: 'Escape' }));
    expect(popoverEl.hidePopoverCalls).toBe(1);

    popoverEl.dispatchEvent(createStubEvent('toggle', { newState: 'closed' }));
    expect(triggerBtn.getAttribute('aria-expanded')).toBe('false');
    expect(triggerBtn.focusCalls).toBe(1);

    view.destroy();
  });
});
