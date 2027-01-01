import { AuthStatus, StoreEvent, SyncStatus } from '../domain/enums.js';
import { formatHouseRoleLabel, formatSyncStatusLabel } from '../domain/householdModel.js';
import { clearElement, createElement, mustGetElement } from './domUtils.js';
import { handleFocusTrapKeydown } from './focusTrap.js';

/**
 * Safely opens or closes a native Popover element with fallback to `.hidden`.
 * @param {HTMLElement} popoverEl
 * @param {boolean} open
 */
function setPopoverOpen(popoverEl, open) {
  const api = /** @type {HTMLElement & { showPopover?: () => void, hidePopover?: () => void }} */ (
    popoverEl
  );
  if (open) {
    if (typeof api.showPopover === 'function') {
      try {
        api.showPopover();
        return;
      } catch {
        // Already open or unsupported in stub DOM
      }
    }
    popoverEl.hidden = false;
    return;
  }
  if (typeof api.hidePopover === 'function') {
    try {
      api.hidePopover();
      return;
    } catch {
      // Already closed
    }
  }
  popoverEl.hidden = true;
}

/**
 * Accessible top-bar Google Account & Household switcher popover view, plus the
 * live `"Viewing Shared House (Read-Only)"` banner indicator for `Viewer` roles.
 * Strictly zero `innerHTML` and zero native `alert()`/`confirm()`/`prompt()`.
 */
export class AccountMenuView {
  /**
   * @param {Object} options
   * @param {import('../state/plannerStore.js').PlannerStore} options.store
   * @param {import('../integrations/cloudHouseRepository.js').CloudSyncController} options.cloudSync
   * @param {() => void} options.onOpenShareModal
   */
  constructor({ store, cloudSync, onOpenShareModal }) {
    this.store = store;
    this.cloudSync = cloudSync;
    this.onOpenShareModal = onOpenShareModal;
    /** @type {Array<() => void>} */
    this.cleanups = [];
  }

  mount() {
    const triggerBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-account-trigger'));
    const triggerLabelEl = mustGetElement('account-trigger-label');
    const popoverEl = mustGetElement('account-popover');
    const closeBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-close-account-popover'));
    const guestPanel = mustGetElement('account-guest-panel');
    const signInBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-google-sign-in'));
    const signedInPanel = mustGetElement('account-signed-in-panel');
    const maskedEmailEl = mustGetElement('account-masked-email');
    const roleBadgeEl = mustGetElement('account-role-badge');
    const syncPillEl = mustGetElement('account-sync-pill');
    const houseSelect = /** @type {HTMLSelectElement} */ (mustGetElement('account-house-select'));
    const toggleNewHouseBtn = /** @type {HTMLButtonElement} */ (
      mustGetElement('btn-toggle-new-house')
    );
    const newHouseForm = /** @type {HTMLFormElement} */ (mustGetElement('account-new-house-form'));
    const newHouseInput = /** @type {HTMLInputElement} */ (
      mustGetElement('account-new-house-name')
    );
    const cancelNewHouseBtn = /** @type {HTMLButtonElement} */ (
      mustGetElement('btn-cancel-new-house')
    );
    const openShareBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-open-share-house'));
    const signOutBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-sign-out'));
    const statusMsgEl = mustGetElement('account-status-msg');
    const viewerBannerEl = document.getElementById('viewer-readonly-banner');

    let isOpen = false;
    let isNewHouseFormOpen = false;

    const setNewHouseFormOpen = (/** @type {boolean} */ open) => {
      isNewHouseFormOpen = open;
      newHouseForm.hidden = !open;
      toggleNewHouseBtn.setAttribute('aria-expanded', String(open));
      if (open) {
        newHouseInput.value = '';
        newHouseInput.focus();
      }
    };

    const syncOpenState = (/** @type {boolean} */ nextOpen, /** @type {boolean} */ manageFocus) => {
      const wasOpen = isOpen;
      isOpen = nextOpen;
      triggerBtn.setAttribute('aria-expanded', String(nextOpen));
      if (nextOpen && typeof triggerBtn.getBoundingClientRect === 'function') {
        const rect = triggerBtn.getBoundingClientRect();
        if (rect && rect.bottom > 0) {
          popoverEl.style.setProperty('--account-popover-top', `${Math.round(rect.bottom + 8)}px`);
        }
      }
      if (!nextOpen && isNewHouseFormOpen) {
        setNewHouseFormOpen(false);
      }
      if (!manageFocus) {
        return;
      }
      if (nextOpen && !wasOpen) {
        closeBtn.focus();
      } else if (!nextOpen && wasOpen) {
        triggerBtn.focus();
      }
    };

    const render = () => {
      const state = this.cloudSync.getState();
      const isSignedIn = state.authStatus === AuthStatus.SIGNED_IN && state.user !== null;
      const isLoading = state.authStatus === AuthStatus.LOADING;

      if (viewerBannerEl) {
        viewerBannerEl.hidden = !this.store.isReadOnly();
      }

      if (!isSignedIn || !state.user) {
        triggerLabelEl.textContent = isLoading ? 'Signing in…' : 'Guest · Local';
        triggerBtn.classList.remove('is-signed-in', 'is-readonly');
        guestPanel.hidden = false;
        signedInPanel.hidden = true;
        signInBtn.disabled = isLoading;
        signInBtn.textContent = isLoading ? 'Signing in…' : 'Sign in with Google';
      } else {
        const houseName = state.activeHouse?.name ?? 'My House';
        const roleLabel = formatHouseRoleLabel(state.activeHouse?.role);
        const syncLabel = formatSyncStatusLabel(state.syncStatus);
        triggerLabelEl.textContent = `${houseName} · ${syncLabel}`;
        triggerBtn.classList.add('is-signed-in');
        triggerBtn.classList.toggle('is-readonly', state.syncStatus === SyncStatus.READ_ONLY);

        guestPanel.hidden = true;
        signedInPanel.hidden = false;
        maskedEmailEl.textContent = state.user.maskedEmail;
        roleBadgeEl.textContent = roleLabel;
        roleBadgeEl.dataset.role = state.activeHouse?.role ?? '';
        syncPillEl.textContent = syncLabel;
        syncPillEl.dataset.sync = state.syncStatus;

        clearElement(houseSelect);
        for (const house of state.houses) {
          const opt = createElement('option', {
            textContent: `${house.name} (${formatHouseRoleLabel(house.role)})`,
            attrs: { value: house.houseId },
          });
          houseSelect.appendChild(opt);
        }
        if (state.activeHouse) {
          houseSelect.value = state.activeHouse.houseId;
        }
        openShareBtn.disabled = !state.activeHouse;
      }

      if (state.errorMessage) {
        statusMsgEl.textContent = state.errorMessage;
        statusMsgEl.hidden = false;
      } else {
        statusMsgEl.textContent = '';
        statusMsgEl.hidden = true;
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

    const onTriggerClickFallback = () => {
      // Fallback for non-Popover stub environments where `popovertarget` does not fire `toggle`
      const api = /** @type {HTMLElement & { showPopover?: () => void }} */ (popoverEl);
      if (typeof api.showPopover !== 'function') {
        const next = popoverEl.hidden;
        popoverEl.hidden = !next;
        syncOpenState(next, true);
      }
    };

    const onCloseClickFallback = () => {
      setPopoverOpen(popoverEl, false);
      syncOpenState(false, true);
    };

    const onPopoverKeyDown = (/** @type {KeyboardEvent} */ event) => {
      if (!isOpen) {
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        setPopoverOpen(popoverEl, false);
        syncOpenState(false, true);
        return;
      }
      handleFocusTrapKeydown(event, popoverEl);
    };

    const onSignIn = () => {
      void this.cloudSync.signInWithGoogle();
    };

    const onSignOut = () => {
      setPopoverOpen(popoverEl, false);
      syncOpenState(false, false);
      void this.cloudSync.signOut();
    };

    const onHouseSelectChange = () => {
      if (houseSelect.value) {
        this.cloudSync.selectHouse(houseSelect.value);
      }
    };

    const onToggleNewHouse = () => {
      setNewHouseFormOpen(!isNewHouseFormOpen);
    };

    const onCancelNewHouse = () => {
      setNewHouseFormOpen(false);
      toggleNewHouseBtn.focus();
    };

    const onCreateHouseSubmit = (/** @type {SubmitEvent} */ event) => {
      event.preventDefault();
      const enteredName = newHouseInput.value.trim() || 'My House';
      setNewHouseFormOpen(false);
      void this.cloudSync.createNewHouse(enteredName);
    };

    const onOpenShare = () => {
      setPopoverOpen(popoverEl, false);
      syncOpenState(false, false);
      this.onOpenShareModal();
    };

    popoverEl.addEventListener('toggle', onToggle);
    popoverEl.addEventListener('keydown', onPopoverKeyDown);
    triggerBtn.addEventListener('click', onTriggerClickFallback);
    closeBtn.addEventListener('click', onCloseClickFallback);
    signInBtn.addEventListener('click', onSignIn);
    signOutBtn.addEventListener('click', onSignOut);
    houseSelect.addEventListener('change', onHouseSelectChange);
    toggleNewHouseBtn.addEventListener('click', onToggleNewHouse);
    cancelNewHouseBtn.addEventListener('click', onCancelNewHouse);
    newHouseForm.addEventListener('submit', onCreateHouseSubmit);
    openShareBtn.addEventListener('click', onOpenShare);

    this.cleanups.push(
      () => popoverEl.removeEventListener('toggle', onToggle),
      () => popoverEl.removeEventListener('keydown', onPopoverKeyDown),
      () => triggerBtn.removeEventListener('click', onTriggerClickFallback),
      () => closeBtn.removeEventListener('click', onCloseClickFallback),
      () => signInBtn.removeEventListener('click', onSignIn),
      () => signOutBtn.removeEventListener('click', onSignOut),
      () => houseSelect.removeEventListener('change', onHouseSelectChange),
      () => toggleNewHouseBtn.removeEventListener('click', onToggleNewHouse),
      () => cancelNewHouseBtn.removeEventListener('click', onCancelNewHouse),
      () => newHouseForm.removeEventListener('submit', onCreateHouseSubmit),
      () => openShareBtn.removeEventListener('click', onOpenShare),
      this.cloudSync.subscribe(render),
      this.store.subscribe(StoreEvent.READ_ONLY_CHANGED, render)
    );

    render();
  }

  destroy() {
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups = [];
  }
}
