import { HouseRole } from '../domain/enums.js';
import {
  buildHouseShareUrl,
  canAdministerHouse,
  formatHouseRoleLabel,
  normalizeInviteEmail,
} from '../domain/householdModel.js';
import { clearElement, createElement, mustGetElement } from './domUtils.js';
import { handleFocusTrapKeydown } from './focusTrap.js';

/**
 * Collects page landmark elements that become inert while the Share House modal is open.
 * @returns {HTMLElement[]}
 */
function getModalBackgroundElements() {
  const candidates = [
    document.querySelector('main'),
    document.querySelector('header'),
    document.getElementById('sidebar'),
    document.getElementById('selected-floating'),
    document.getElementById('feature-popup'),
    document.getElementById('viewer-readonly-banner'),
  ];
  return candidates.filter((el) => el instanceof HTMLElement);
}

/**
 * Accessible Family Sharing modal (`Owner` / `Editor` / `Viewer` RBAC):
 * - Owners can invite family members by email (`Viewer` default or `Editor`),
 *   copy direct `?houseId=<id>` links, switch member roles (`Viewer` <-> `Editor`),
 *   remove non-owner members, and revoke pending invites.
 * - Editors and Viewers see the household roster and share link in read-only mode.
 * - Renders strictly masked email PII (`w***@gmail.com`) and zero `innerHTML`.
 */
export class ShareHouseModalView {
  /**
   * @param {Object} options
   * @param {import('../integrations/cloudHouseRepository.js').CloudSyncController} options.cloudSync
   */
  constructor({ cloudSync }) {
    this.cloudSync = cloudSync;
    /** @type {HTMLElement | null} */
    this.backdropEl = null;
    /** @type {HTMLElement | null} */
    this.modalEl = null;
    /** @type {HTMLElement | null} */
    this.subtitleEl = null;
    /** @type {HTMLButtonElement | null} */
    this.closeBtn = null;
    /** @type {HTMLInputElement | null} */
    this.shareLinkInput = null;
    /** @type {HTMLButtonElement | null} */
    this.copyLinkBtn = null;
    /** @type {HTMLFormElement | null} */
    this.inviteForm = null;
    /** @type {HTMLInputElement | null} */
    this.inviteEmailInput = null;
    /** @type {HTMLSelectElement | null} */
    this.inviteRoleSelect = null;
    /** @type {HTMLButtonElement | null} */
    this.sendInviteBtn = null;
    /** @type {HTMLElement | null} */
    this.statusEl = null;
    /** @type {HTMLElement | null} */
    this.membersListEl = null;
    /** @type {HTMLElement | null} */
    this.invitesSectionEl = null;
    /** @type {HTMLElement | null} */
    this.invitesListEl = null;

    /** @type {boolean} */
    this.isOpen = false;
    /** @type {HTMLElement | null} */
    this.previousFocusEl = null;
    /** @type {Map<HTMLElement, boolean>} */
    this.savedInertStates = new Map();
    /** @type {Array<() => void>} */
    this.cleanups = [];
    /** @type {Array<() => void>} */
    this.listCleanups = [];
  }

  mount() {
    this.backdropEl = mustGetElement('share-house-backdrop');
    this.modalEl = mustGetElement('share-house-modal');
    this.subtitleEl = mustGetElement('share-house-subtitle');
    this.closeBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-close-share-modal'));
    this.shareLinkInput = /** @type {HTMLInputElement} */ (
      mustGetElement('share-house-link-input')
    );
    this.copyLinkBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-copy-share-link'));
    this.inviteForm = /** @type {HTMLFormElement} */ (mustGetElement('share-invite-form'));
    this.inviteEmailInput = /** @type {HTMLInputElement} */ (mustGetElement('share-invite-email'));
    this.inviteRoleSelect = /** @type {HTMLSelectElement} */ (mustGetElement('share-invite-role'));
    this.sendInviteBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-send-house-invite'));
    this.statusEl = mustGetElement('share-house-status');
    this.membersListEl = mustGetElement('share-members-list');
    this.invitesSectionEl = mustGetElement('share-invites-section');
    this.invitesListEl = mustGetElement('share-invites-list');

    const onClose = () => this.close();
    const onCopyLink = () => {
      void this.handleCopyShareLink();
    };
    const onInviteSubmit = (/** @type {SubmitEvent} */ event) => {
      event.preventDefault();
      void this.handleInviteSubmit();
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
    const onCloudStateChanged = () => {
      if (this.isOpen) {
        this.render();
      }
    };

    this.closeBtn.addEventListener('click', onClose);
    this.backdropEl.addEventListener('click', onClose);
    this.copyLinkBtn.addEventListener('click', onCopyLink);
    this.inviteForm.addEventListener('submit', onInviteSubmit);
    document.addEventListener('keydown', onKeyDown);

    this.cleanups.push(
      () => this.closeBtn?.removeEventListener('click', onClose),
      () => this.backdropEl?.removeEventListener('click', onClose),
      () => this.copyLinkBtn?.removeEventListener('click', onCopyLink),
      () => this.inviteForm?.removeEventListener('submit', onInviteSubmit),
      () => document.removeEventListener('keydown', onKeyDown),
      this.cloudSync.subscribe(onCloudStateChanged)
    );
  }

  /**
   * Opens the accessible Family Sharing dialog.
   */
  open() {
    if (this.isOpen || !this.modalEl || !this.backdropEl) {
      return;
    }
    const fallbackTrigger = document.getElementById('btn-account-trigger');
    this.previousFocusEl =
      document.activeElement instanceof HTMLElement && document.activeElement !== document.body
        ? document.activeElement
        : fallbackTrigger;
    this.isOpen = true;
    this.setStatus(null);
    this.setBackgroundInert(true);
    this.backdropEl.hidden = false;
    this.modalEl.hidden = false;
    this.render();

    if (this.inviteForm && !this.inviteForm.hidden && this.inviteEmailInput) {
      this.inviteEmailInput.focus();
    } else if (this.closeBtn) {
      this.closeBtn.focus();
    } else {
      this.modalEl.focus();
    }
  }

  /**
   * Closes the dialog and restores focus.
   */
  close() {
    if (!this.isOpen) {
      return;
    }
    this.isOpen = false;
    this.clearListListeners();
    if (this.modalEl) {
      this.modalEl.hidden = true;
    }
    if (this.backdropEl) {
      this.backdropEl.hidden = true;
    }
    this.setBackgroundInert(false);

    const fallbackTrigger = document.getElementById('btn-account-trigger');
    const target =
      this.previousFocusEl &&
      this.previousFocusEl.isConnected &&
      !this.previousFocusEl.closest('[hidden]')
        ? this.previousFocusEl
        : fallbackTrigger;
    if (target && !target.closest('[inert]')) {
      target.focus();
    }
    this.previousFocusEl = null;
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
    for (const [el, prev] of this.savedInertStates.entries()) {
      el.inert = prev;
    }
    this.savedInertStates.clear();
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
   * @private
   */
  clearListListeners() {
    for (const cleanup of this.listCleanups) {
      cleanup();
    }
    this.listCleanups = [];
  }

  /**
   * @private
   */
  render() {
    this.clearListListeners();
    const state = this.cloudSync.getState();
    const house = state.activeHouse;
    if (!house) {
      this.close();
      return;
    }

    const isOwner = canAdministerHouse(house.role);
    const origin =
      typeof window !== 'undefined' && window.location
        ? window.location.origin
        : 'https://three-d-planner-c9d93.web.app';

    if (this.subtitleEl) {
      this.subtitleEl.textContent = isOwner
        ? `Sharing "${house.name}" — invite family members as read-only Viewers or collaborative Editors.`
        : `Household roster for "${house.name}" (your role: ${formatHouseRoleLabel(house.role)}).`;
    }
    if (this.shareLinkInput) {
      this.shareLinkInput.value = buildHouseShareUrl(origin, house.houseId);
    }
    if (this.inviteForm) {
      this.inviteForm.hidden = !isOwner;
    }

    this.renderMembersList(house, isOwner);
    this.renderPendingInvites(state.pendingInvites, isOwner);
  }

  /**
   * @private
   * @param {import('../domain/householdModel.js').CloudHouseSummary} house
   * @param {boolean} isOwner
   */
  renderMembersList(house, isOwner) {
    if (!this.membersListEl) {
      return;
    }
    clearElement(this.membersListEl);

    for (const member of house.members) {
      const isMemberOwner = member.uid === house.ownerUid || member.role === HouseRole.OWNER;
      const metaLeft = createElement('div', { className: 'share-member-info' }, [
        createElement('span', {
          className: 'share-member-name',
          textContent: member.displayName,
        }),
        createElement('span', {
          className: 'share-role-pill',
          textContent: formatHouseRoleLabel(member.role),
          dataset: { role: member.role },
        }),
      ]);

      /** @type {HTMLElement[]} */
      const rightControls = [];

      if (isOwner && !isMemberOwner) {
        const roleSelect = /** @type {HTMLSelectElement} */ (
          createElement(
            'select',
            {
              className: 'select-input share-member-role-select',
              attrs: {
                'aria-label': `Role for ${member.displayName}`,
              },
            },
            [
              createElement('option', {
                textContent: 'Viewer',
                attrs: { value: HouseRole.VIEWER },
              }),
              createElement('option', {
                textContent: 'Editor',
                attrs: { value: HouseRole.EDITOR },
              }),
            ]
          )
        );
        roleSelect.value = member.role;
        const onRoleChange = () => {
          const nextRole = /** @type {'editor' | 'viewer'} */ (roleSelect.value);
          void this.cloudSync
            .changeMemberRole(member.uid, nextRole)
            .then(() => {
              this.setStatus(
                `Updated ${member.displayName} to ${formatHouseRoleLabel(nextRole)}.`,
                'info'
              );
            })
            .catch((err) => {
              this.setStatus(
                err instanceof Error ? err.message : 'Unable to update member role.',
                'error'
              );
            });
        };
        roleSelect.addEventListener('change', onRoleChange);
        this.listCleanups.push(() => roleSelect.removeEventListener('change', onRoleChange));

        const removeBtn = createElement('button', {
          className: 'btn btn-compact btn-danger',
          textContent: 'Remove',
          attrs: {
            type: 'button',
            'aria-label': `Remove ${member.displayName}`,
          },
        });
        const onRemove = () => {
          void this.cloudSync
            .removeMember(member.uid)
            .then(() => {
              this.setStatus(`Removed ${member.displayName} from household.`, 'info');
            })
            .catch((err) => {
              this.setStatus(
                err instanceof Error ? err.message : 'Unable to remove member.',
                'error'
              );
            });
        };
        removeBtn.addEventListener('click', onRemove);
        this.listCleanups.push(() => removeBtn.removeEventListener('click', onRemove));

        rightControls.push(roleSelect, removeBtn);
      }

      const row = createElement(
        'div',
        {
          className: 'glass-light share-member-row',
          attrs: { role: 'listitem' },
        },
        [
          metaLeft,
          ...(rightControls.length > 0
            ? [createElement('div', { className: 'share-member-actions' }, rightControls)]
            : []),
        ]
      );
      this.membersListEl.appendChild(row);
    }
  }

  /**
   * @private
   * @param {import('../domain/householdModel.js').HouseInviteSummary[]} invites
   * @param {boolean} isOwner
   */
  renderPendingInvites(invites, isOwner) {
    if (!this.invitesSectionEl || !this.invitesListEl) {
      return;
    }
    clearElement(this.invitesListEl);
    if (!isOwner) {
      this.invitesSectionEl.hidden = true;
      return;
    }
    this.invitesSectionEl.hidden = false;

    if (invites.length === 0) {
      this.invitesListEl.appendChild(
        createElement('p', {
          className: 'helper-copy',
          textContent:
            'No pending invites. Invited family members claim access automatically when they sign in with Google.',
        })
      );
      return;
    }

    for (const invite of invites) {
      const revokeBtn = createElement('button', {
        className: 'btn btn-compact btn-danger',
        textContent: 'Revoke',
        attrs: {
          type: 'button',
          'aria-label': `Revoke invite for ${invite.maskedEmail}`,
        },
      });
      const onRevoke = () => {
        void this.cloudSync
          .revokeInvite(invite.email)
          .then(() => {
            this.setStatus(`Revoked pending invite for ${invite.maskedEmail}.`, 'info');
          })
          .catch((err) => {
            this.setStatus(
              err instanceof Error ? err.message : 'Unable to revoke invite.',
              'error'
            );
          });
      };
      revokeBtn.addEventListener('click', onRevoke);
      this.listCleanups.push(() => revokeBtn.removeEventListener('click', onRevoke));

      const row = createElement(
        'div',
        {
          className: 'glass-light share-member-row',
          attrs: { role: 'listitem' },
        },
        [
          createElement('div', { className: 'share-member-info' }, [
            createElement('span', {
              className: 'share-member-name',
              textContent: invite.maskedEmail,
            }),
            createElement('span', {
              className: 'share-role-pill',
              textContent: formatHouseRoleLabel(invite.role),
              dataset: { role: invite.role },
            }),
          ]),
          createElement('div', { className: 'share-member-actions' }, [revokeBtn]),
        ]
      );
      this.invitesListEl.appendChild(row);
    }
  }

  /**
   * @private
   */
  async handleCopyShareLink() {
    if (!this.shareLinkInput || !this.copyLinkBtn) {
      return;
    }
    const url = this.shareLinkInput.value;
    try {
      await navigator.clipboard.writeText(url);
      this.setStatus('Copied direct house share link to clipboard.', 'info');
    } catch {
      this.setStatus('Copy the link from the Direct House Link field above.', 'info');
    }
  }

  /**
   * @private
   */
  async handleInviteSubmit() {
    if (!this.inviteEmailInput || !this.inviteRoleSelect || !this.sendInviteBtn) {
      return;
    }
    const rawEmail = this.inviteEmailInput.value;
    const normalized = normalizeInviteEmail(rawEmail);
    if (!normalized) {
      this.setStatus('Enter a valid email address (for example, family@gmail.com).', 'error');
      this.inviteEmailInput.focus();
      return;
    }
    const role =
      this.inviteRoleSelect.value === HouseRole.EDITOR ? HouseRole.EDITOR : HouseRole.VIEWER;

    this.sendInviteBtn.disabled = true;
    try {
      const created = await this.cloudSync.inviteMember(normalized, role);
      this.inviteEmailInput.value = '';
      this.setStatus(
        `Invited ${created.maskedEmail} as ${formatHouseRoleLabel(created.role)}. Share the house link so they can sign in!`,
        'info'
      );
    } catch (err) {
      this.setStatus(
        err instanceof Error ? err.message : 'Unable to create family invite.',
        'error'
      );
    } finally {
      this.sendInviteBtn.disabled = false;
    }
  }

  destroy() {
    this.close();
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups = [];
  }
}
