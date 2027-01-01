/**
 * All-Roles 3D Spatial & Threaded Comments Sidebar Panel (`CommentsPanelView`).
 * Supports `Current Room` / `All Rooms` and `All` / `Open` / `Resolved` filtering,
 * room-level & threaded reply posting for ALL roles (`Owner`, `Editor`, `Viewer`, Guest),
 * 1-tap `View in 3D` camera flight, author `Edit`, `Resolve`/`Reopen`, and `Delete`.
 * Zero `innerHTML`, zero native `alert`/`confirm`/`prompt`.
 */

import {
  buildCommentThreads,
  canDeleteComment,
  canEditCommentText,
  canToggleCommentStatus,
} from '../domain/commentModel.js';
import { CommentStatus, CommentTargetKind, StatusTone, StoreEvent } from '../domain/enums.js';
import { clearElement, createElement, mustGetElement } from './domUtils.js';

/**
 * Sidebar `Comments` tab panel view.
 */
export class CommentsPanelView {
  /**
   * @param {Object} options
   * @param {import('../state/plannerStore.js').PlannerStore} options.store
   * @param {import('../state/houseStore.js').HouseStore} options.houseStore
   * @param {(comment: import('../domain/commentModel.js').CommentRecord) => void} [options.onFocusCommentIn3D]
   * @param {() => void} [options.onArmPinFromPanel]
   */
  constructor({ store, houseStore, onFocusCommentIn3D, onArmPinFromPanel }) {
    this.store = store;
    this.houseStore = houseStore;
    this.onFocusCommentIn3D = onFocusCommentIn3D ?? null;
    this.onArmPinFromPanel = onArmPinFromPanel ?? null;

    /** @type {'room' | 'house'} */
    this.scopeFilter = 'room';
    /** @type {'all' | import('../domain/enums.js').CommentStatusValue} */
    this.statusFilter = 'all';
    /** @type {string | null} */
    this.replyingToThreadId = null;
    /** @type {string | null} */
    this.editingCommentId = null;

    /** @type {Array<() => void>} */
    this.cleanups = [];
  }

  mount() {
    const pinsCheckbox = /** @type {HTMLInputElement} */ (mustGetElement('opt-comment-pins'));
    const dropPinBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-panel-drop-pin'));
    const scopeRoomBtn = /** @type {HTMLButtonElement} */ (
      mustGetElement('btn-comments-scope-room')
    );
    const scopeHouseBtn = /** @type {HTMLButtonElement} */ (
      mustGetElement('btn-comments-scope-house')
    );
    const filterAllBtn = /** @type {HTMLButtonElement} */ (
      mustGetElement('btn-comments-filter-all')
    );
    const filterOpenBtn = /** @type {HTMLButtonElement} */ (
      mustGetElement('btn-comments-filter-open')
    );
    const filterResolvedBtn = /** @type {HTMLButtonElement} */ (
      mustGetElement('btn-comments-filter-resolved')
    );
    const roomForm = /** @type {HTMLFormElement} */ (mustGetElement('panel-room-comment-form'));
    const roomInput = /** @type {HTMLTextAreaElement} */ (mustGetElement('panel-comment-input'));
    const roomPostBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-panel-post-comment'));
    const listEl = mustGetElement('comments-thread-list');

    const render = () => {
      pinsCheckbox.checked = this.houseStore.areCommentPinsVisible();
      scopeRoomBtn.setAttribute('aria-pressed', String(this.scopeFilter === 'room'));
      scopeHouseBtn.setAttribute('aria-pressed', String(this.scopeFilter === 'house'));
      filterAllBtn.setAttribute('aria-pressed', String(this.statusFilter === 'all'));
      filterOpenBtn.setAttribute('aria-pressed', String(this.statusFilter === CommentStatus.OPEN));
      filterResolvedBtn.setAttribute(
        'aria-pressed',
        String(this.statusFilter === CommentStatus.RESOLVED)
      );
      this.#renderThreads(listEl);
    };

    const onTogglePins = () => this.houseStore.setCommentPinsVisible(pinsCheckbox.checked);
    const onDropPin = () => {
      this.houseStore.setCommentPinModeArmed(true);
      this.onArmPinFromPanel?.();
    };
    const onScopeRoom = () => {
      this.scopeFilter = 'room';
      render();
    };
    const onScopeHouse = () => {
      this.scopeFilter = 'house';
      render();
    };
    const onFilterAll = () => {
      this.statusFilter = 'all';
      render();
    };
    const onFilterOpen = () => {
      this.statusFilter = CommentStatus.OPEN;
      render();
    };
    const onFilterResolved = () => {
      this.statusFilter = CommentStatus.RESOLVED;
      render();
    };

    const onPostRoomComment = async (/** @type {Event} */ event) => {
      event.preventDefault();
      roomPostBtn.disabled = true;
      try {
        const cfg = this.store.getRoomConfig();
        await this.houseStore.addComment({
          floorId: this.houseStore.getActiveFloorId(),
          roomId: this.houseStore.getActiveRoomId(),
          targetKind: CommentTargetKind.ROOM,
          anchorPosIn: { x: Math.round(cfg.width / 2), y: 24, z: Math.round(cfg.length / 2) },
          text: roomInput.value,
        });
        roomInput.value = '';
        this.store.setStatusMessage('Comment added to room.', StatusTone.INFO);
      } catch (err) {
        this.store.setStatusMessage(
          err instanceof Error ? err.message : 'Enter comment text first.',
          StatusTone.WARNING
        );
      } finally {
        roomPostBtn.disabled = false;
      }
    };

    pinsCheckbox.addEventListener('change', onTogglePins);
    dropPinBtn.addEventListener('click', onDropPin);
    scopeRoomBtn.addEventListener('click', onScopeRoom);
    scopeHouseBtn.addEventListener('click', onScopeHouse);
    filterAllBtn.addEventListener('click', onFilterAll);
    filterOpenBtn.addEventListener('click', onFilterOpen);
    filterResolvedBtn.addEventListener('click', onFilterResolved);
    roomForm.addEventListener('submit', onPostRoomComment);

    this.cleanups.push(
      () => pinsCheckbox.removeEventListener('change', onTogglePins),
      () => dropPinBtn.removeEventListener('click', onDropPin),
      () => scopeRoomBtn.removeEventListener('click', onScopeRoom),
      () => scopeHouseBtn.removeEventListener('click', onScopeHouse),
      () => filterAllBtn.removeEventListener('click', onFilterAll),
      () => filterOpenBtn.removeEventListener('click', onFilterOpen),
      () => filterResolvedBtn.removeEventListener('click', onFilterResolved),
      () => roomForm.removeEventListener('submit', onPostRoomComment),
      this.houseStore.subscribe(StoreEvent.COMMENTS_CHANGED, render),
      this.houseStore.subscribe(StoreEvent.HOUSE_CHANGED, render),
      this.store.subscribe(StoreEvent.READ_ONLY_CHANGED, render)
    );

    render();
  }

  /**
   * @param {HTMLElement} listEl
   */
  #renderThreads(listEl) {
    clearElement(listEl);
    const threads = buildCommentThreads(this.houseStore.getComments(), {
      roomId: this.scopeFilter === 'room' ? this.houseStore.getActiveRoomId() : null,
      status: this.statusFilter,
    });

    if (threads.length === 0) {
      listEl.appendChild(
        createElement('p', {
          className: 'helper-copy',
          textContent:
            'No comments match this filter yet. Drop a 3D pin or post a note above — even in Viewer mode!',
        })
      );
      return;
    }

    const actor = this.houseStore.getCurrentCommentActor();
    const highlightedId = this.houseStore.getHighlightedCommentId();

    for (const thread of threads) {
      listEl.appendChild(this.#buildThreadCard(thread, actor, thread.id === highlightedId));
    }
  }

  /**
   * @param {import('../domain/commentModel.js').CommentThread} thread
   * @param {{ uid: string, displayName: string, role: import('../domain/enums.js').HouseRoleValue | null, isCloudActive: boolean }} actor
   * @param {boolean} isHighlighted
   * @returns {HTMLElement}
   */
  #buildThreadCard(thread, actor, isHighlighted) {
    const room = this.houseStore.getRoomById(thread.roomId);
    const isResolved = thread.status === CommentStatus.RESOLVED;

    const headerRow = createElement('div', { className: 'comment-card-header' }, [
      createElement('div', { className: 'comment-card-meta' }, [
        createElement('strong', { className: 'comment-author', textContent: thread.authorName }),
        createElement('span', {
          className: 'share-role-pill',
          textContent: room?.name ?? 'Room',
        }),
      ]),
      createElement('span', {
        className: 'share-sync-pill',
        textContent: isResolved ? 'Resolved' : 'Open',
        attrs: { 'data-sync': isResolved ? 'synced' : 'offline_queued' },
      }),
    ]);

    const bodyEl =
      this.editingCommentId === thread.id
        ? this.#buildInlineEditForm(thread)
        : createElement('p', { className: 'comment-text', textContent: thread.text });

    const actionsRow = this.#buildRootActionsRow(thread, actor, isResolved);

    /** @type {HTMLElement[]} */
    const cardChildren = [headerRow, bodyEl, actionsRow];

    if (thread.replies.length > 0) {
      const repliesList = createElement(
        'div',
        { className: 'comment-replies-list', attrs: { role: 'list', 'aria-label': 'Replies' } },
        thread.replies.map((reply) => this.#buildReplyRow(reply, actor))
      );
      cardChildren.push(repliesList);
    }

    if (this.replyingToThreadId === thread.id) {
      cardChildren.push(this.#buildInlineReplyForm(thread));
    }

    return createElement(
      'article',
      {
        className: isHighlighted
          ? 'glass-light comment-thread-card is-highlighted'
          : 'glass-light comment-thread-card',
        attrs: {
          role: 'listitem',
          'data-thread-id': thread.id,
        },
      },
      cardChildren
    );
  }

  /**
   * @param {import('../domain/commentModel.js').CommentThread} thread
   * @param {{ uid: string, displayName: string, role: import('../domain/enums.js').HouseRoleValue | null, isCloudActive: boolean }} actor
   * @param {boolean} isResolved
   * @returns {HTMLElement}
   */
  #buildRootActionsRow(thread, actor, isResolved) {
    /** @type {HTMLElement[]} */
    const buttons = [];

    const view3dBtn = createElement('button', {
      className: 'btn btn-compact btn-accent',
      textContent: 'View in 3D',
      attrs: { type: 'button', 'data-comment-action': 'focus-3d' },
    });
    view3dBtn.addEventListener('click', () => {
      this.houseStore.setHighlightedCommentId(thread.id);
      this.onFocusCommentIn3D?.(thread);
    });
    buttons.push(view3dBtn);

    const replyBtn = createElement('button', {
      className: 'btn btn-compact glass-light',
      textContent: this.replyingToThreadId === thread.id ? 'Close Reply' : 'Reply',
      attrs: { type: 'button', 'data-comment-action': 'reply' },
    });
    replyBtn.addEventListener('click', () => {
      this.replyingToThreadId = this.replyingToThreadId === thread.id ? null : thread.id;
      const listEl = document.getElementById('comments-thread-list');
      if (listEl) {
        this.#renderThreads(listEl);
      }
    });
    buttons.push(replyBtn);

    const canToggle = !actor.isCloudActive || canToggleCommentStatus(thread, actor.uid, actor.role);
    if (canToggle) {
      const resolveBtn = createElement('button', {
        className: 'btn btn-compact glass-light',
        textContent: isResolved ? 'Reopen' : 'Resolve',
        attrs: { type: 'button', 'data-comment-action': 'toggle-status' },
      });
      resolveBtn.addEventListener('click', () => {
        void this.houseStore.toggleCommentStatus(thread.id).catch(() => {});
      });
      buttons.push(resolveBtn);
    }

    if (canEditCommentText(thread, actor.uid)) {
      const editBtn = createElement('button', {
        className: 'btn btn-compact glass-light',
        textContent: 'Edit',
        attrs: { type: 'button', 'data-comment-action': 'edit' },
      });
      editBtn.addEventListener('click', () => {
        this.editingCommentId = this.editingCommentId === thread.id ? null : thread.id;
        const listEl = document.getElementById('comments-thread-list');
        if (listEl) {
          this.#renderThreads(listEl);
        }
      });
      buttons.push(editBtn);
    }

    const canDel = !actor.isCloudActive || canDeleteComment(thread, actor.uid, actor.role);
    if (canDel) {
      const delBtn = createElement('button', {
        className: 'btn btn-compact btn-danger-ghost',
        textContent: 'Delete',
        attrs: { type: 'button', 'data-comment-action': 'delete' },
      });
      delBtn.addEventListener('click', () => {
        void this.houseStore.deleteComment(thread.id).catch(() => {});
      });
      buttons.push(delBtn);
    }

    return createElement('div', { className: 'comment-card-actions' }, buttons);
  }

  /**
   * @param {import('../domain/commentModel.js').CommentRecord} reply
   * @param {{ uid: string, displayName: string, role: import('../domain/enums.js').HouseRoleValue | null, isCloudActive: boolean }} actor
   * @returns {HTMLElement}
   */
  #buildReplyRow(reply, actor) {
    /** @type {HTMLElement[]} */
    const actions = [];
    if (canEditCommentText(reply, actor.uid)) {
      const editBtn = createElement('button', {
        className: 'btn btn-compact glass-light',
        textContent: 'Edit',
        attrs: { type: 'button' },
      });
      editBtn.addEventListener('click', () => {
        this.editingCommentId = this.editingCommentId === reply.id ? null : reply.id;
        const listEl = document.getElementById('comments-thread-list');
        if (listEl) {
          this.#renderThreads(listEl);
        }
      });
      actions.push(editBtn);
    }
    if (!actor.isCloudActive || canDeleteComment(reply, actor.uid, actor.role)) {
      const delBtn = createElement('button', {
        className: 'btn btn-compact btn-danger-ghost',
        textContent: 'Delete',
        attrs: { type: 'button' },
      });
      delBtn.addEventListener('click', () => {
        void this.houseStore.deleteComment(reply.id).catch(() => {});
      });
      actions.push(delBtn);
    }

    const contentEl =
      this.editingCommentId === reply.id
        ? this.#buildInlineEditForm(reply)
        : createElement('p', { className: 'comment-text', textContent: reply.text });

    return createElement('div', { className: 'comment-reply-row', attrs: { role: 'listitem' } }, [
      createElement('div', { className: 'comment-card-header' }, [
        createElement('strong', { className: 'comment-author', textContent: reply.authorName }),
        createElement('div', { className: 'comment-card-actions' }, actions),
      ]),
      contentEl,
    ]);
  }

  /**
   * @param {import('../domain/commentModel.js').CommentThread} thread
   * @returns {HTMLElement}
   */
  #buildInlineReplyForm(thread) {
    const inputId = `reply-input-${thread.id}`;
    const textarea = createElement('textarea', {
      className: 'text-input comment-textarea',
      attrs: {
        id: inputId,
        rows: '2',
        maxlength: '1000',
        placeholder: 'Write a reply…',
        'aria-label': `Reply to ${thread.authorName}`,
        'data-reply-input': thread.id,
      },
    });
    const postBtn = createElement('button', {
      className: 'btn btn-compact btn-primary',
      textContent: 'Post Reply',
      attrs: { type: 'submit', 'data-reply-submit': thread.id },
    });
    const cancelBtn = createElement('button', {
      className: 'btn btn-compact glass-light',
      textContent: 'Cancel',
      attrs: { type: 'button' },
    });
    cancelBtn.addEventListener('click', () => {
      this.replyingToThreadId = null;
      const listEl = document.getElementById('comments-thread-list');
      if (listEl) {
        this.#renderThreads(listEl);
      }
    });

    const form = createElement('form', { className: 'comment-inline-form' }, [
      textarea,
      createElement('div', { className: 'comment-card-actions' }, [postBtn, cancelBtn]),
    ]);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      postBtn.disabled = true;
      try {
        await this.houseStore.addComment({
          floorId: thread.floorId,
          roomId: thread.roomId,
          targetKind: thread.targetKind,
          targetId: thread.targetId,
          parentCommentId: thread.id,
          text: textarea.value,
        });
        this.replyingToThreadId = null;
        const listEl = document.getElementById('comments-thread-list');
        if (listEl) {
          this.#renderThreads(listEl);
        }
      } catch (err) {
        this.store.setStatusMessage(
          err instanceof Error ? err.message : 'Reply cannot be empty.',
          StatusTone.WARNING
        );
      } finally {
        postBtn.disabled = false;
      }
    });
    return form;
  }

  /**
   * @param {import('../domain/commentModel.js').CommentRecord} comment
   * @returns {HTMLElement}
   */
  #buildInlineEditForm(comment) {
    const textarea = createElement('textarea', {
      className: 'text-input comment-textarea',
      textContent: comment.text,
      attrs: {
        rows: '2',
        maxlength: '1000',
        'aria-label': 'Edit comment text',
        'data-edit-input': comment.id,
      },
    });
    textarea.value = comment.text;
    const saveBtn = createElement('button', {
      className: 'btn btn-compact btn-primary',
      textContent: 'Save',
      attrs: { type: 'submit', 'data-edit-submit': comment.id },
    });
    const cancelBtn = createElement('button', {
      className: 'btn btn-compact glass-light',
      textContent: 'Cancel',
      attrs: { type: 'button' },
    });
    cancelBtn.addEventListener('click', () => {
      this.editingCommentId = null;
      const listEl = document.getElementById('comments-thread-list');
      if (listEl) {
        this.#renderThreads(listEl);
      }
    });

    const form = createElement('form', { className: 'comment-inline-form' }, [
      textarea,
      createElement('div', { className: 'comment-card-actions' }, [saveBtn, cancelBtn]),
    ]);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      saveBtn.disabled = true;
      try {
        await this.houseStore.editCommentText(comment.id, textarea.value);
        this.editingCommentId = null;
        const listEl = document.getElementById('comments-thread-list');
        if (listEl) {
          this.#renderThreads(listEl);
        }
      } catch (err) {
        this.store.setStatusMessage(
          err instanceof Error ? err.message : 'Comment text cannot be empty.',
          StatusTone.WARNING
        );
      } finally {
        saveBtn.disabled = false;
      }
    });
    return form;
  }

  destroy() {
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups = [];
  }
}
