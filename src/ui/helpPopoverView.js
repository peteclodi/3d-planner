import { mustGetElement } from './domUtils.js';
import { handleFocusTrapKeydown } from './focusTrap.js';

/**
 * Manages the top-bar Help & Shortcuts popover (WCAG 2.2 AA SC 3.2.6):
 * synchronizes `aria-expanded`, traps focus while open, and restores focus on close.
 */
export class HelpPopoverView {
  constructor() {
    /** @type {Array<() => void>} */
    this.cleanups = [];
  }

  mount() {
    const triggerBtn = mustGetElement('btn-help-shortcuts');
    const popoverEl = mustGetElement('help-popover');
    const closeBtn = mustGetElement('close-help-btn');

    let isOpen = false;

    const syncOpenState = (/** @type {boolean} */ nextOpen, /** @type {boolean} */ manageFocus) => {
      const wasOpen = isOpen;
      isOpen = nextOpen;
      triggerBtn.setAttribute('aria-expanded', String(nextOpen));
      if (!manageFocus) {
        return;
      }
      if (nextOpen && !wasOpen) {
        closeBtn.focus();
      } else if (!nextOpen && wasOpen) {
        triggerBtn.focus();
      }
    };

    const onToggle = (/** @type {Event} */ event) => {
      const toggleEvent = /** @type {Event & { newState?: string }} */ (event);
      if (toggleEvent.newState === 'open') {
        syncOpenState(true, true);
      } else if (toggleEvent.newState === 'closed') {
        syncOpenState(false, true);
      }
    };

    const onKeyDown = (/** @type {KeyboardEvent} */ event) => {
      if (!isOpen) {
        return;
      }
      if (event.key === 'Escape') {
        const api = /** @type {HTMLElement & { hidePopover?: () => void }} */ (popoverEl);
        if (typeof api.hidePopover === 'function') {
          try {
            api.hidePopover();
          } catch {
            syncOpenState(false, true);
          }
        } else {
          popoverEl.hidden = true;
          syncOpenState(false, true);
        }
        return;
      }
      handleFocusTrapKeydown(event, popoverEl);
    };

    popoverEl.addEventListener('toggle', onToggle);
    popoverEl.addEventListener('keydown', onKeyDown);

    this.cleanups.push(
      () => popoverEl.removeEventListener('toggle', onToggle),
      () => popoverEl.removeEventListener('keydown', onKeyDown)
    );
  }

  destroy() {
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups = [];
  }
}
