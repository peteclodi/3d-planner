/**
 * 3D Spatial Comment Pin Overlay & Pin Composer Dialog (`CommentsOverlayView`).
 * Projects anchored `CommentThread` 3D positions onto `>= 44×44px` accessible speech-bubble
 * pin buttons over the WebGL viewport (permitted for `Owner`, `Editor`, `Viewer`, and Guest).
 * Zero `innerHTML`, zero native `alert`/`confirm`/`prompt`, WCAG 2.2 AA contrast in dark & light.
 */

import { buildCommentThreads } from '../domain/commentModel.js';
import { CommentStatus, StatusTone, StoreEvent } from '../domain/enums.js';
import { clearElement, createElement, mustGetElement } from './domUtils.js';
import { handleFocusTrapKeydown } from './focusTrap.js';

/**
 * Renders 3D-projected comment pin buttons and manages the 3D pin composer modal.
 */
export class CommentsOverlayView {
  /**
   * @param {Object} options
   * @param {import('three').Camera} options.camera
   * @param {HTMLElement} options.viewportElement
   * @param {import('../state/plannerStore.js').PlannerStore} options.store
   * @param {import('../state/houseStore.js').HouseStore} options.houseStore
   * @param {import('../scene/floorSceneCoordinator.js').FloorSceneCoordinator} options.floorSceneCoordinator
   * @param {(threadId: string) => void} [options.onSelectThread]
   */
  constructor({
    camera,
    viewportElement,
    store,
    houseStore,
    floorSceneCoordinator,
    onSelectThread,
  }) {
    this.camera = camera;
    this.viewportElement = viewportElement;
    this.store = store;
    this.houseStore = houseStore;
    this.floorSceneCoordinator = floorSceneCoordinator;
    this.onSelectThread = onSelectThread ?? null;

    /** @type {HTMLElement | null} */
    this.container = null;
    /** @type {Array<{ thread: import('../domain/commentModel.js').CommentThread, el: HTMLButtonElement }>} */
    this.pinEntries = [];
    /** @type {Array<() => void>} */
    this.cleanups = [];
  }

  mount() {
    this.container = mustGetElement('comments-overlay-container');
    this.#mountPinComposerModal();

    const onContainerClick = (/** @type {MouseEvent} */ event) => {
      const btn =
        event.target instanceof Element
          ? event.target.closest('button[data-comment-pin-id]')
          : null;
      if (!btn) {
        return;
      }
      const threadId = btn.getAttribute('data-comment-pin-id');
      if (threadId) {
        this.houseStore.setHighlightedCommentId(threadId);
        this.onSelectThread?.(threadId);
      }
    };

    const rebuildPins = () => {
      this.#rebuildPinElements();
      this.updatePositions();
    };

    this.container.addEventListener('click', onContainerClick);
    this.cleanups.push(
      () => this.container?.removeEventListener('click', onContainerClick),
      this.houseStore.subscribe(StoreEvent.COMMENTS_CHANGED, rebuildPins),
      this.houseStore.subscribe(StoreEvent.HOUSE_CHANGED, rebuildPins)
    );

    rebuildPins();
  }

  /**
   * Rebuilds the DOM button pool for all anchored root threads.
   */
  #rebuildPinElements() {
    if (!this.container) {
      return;
    }
    clearElement(this.container);
    this.pinEntries = [];

    if (!this.houseStore.areCommentPinsVisible()) {
      this.container.hidden = true;
      return;
    }
    this.container.hidden = false;

    const threads = buildCommentThreads(this.houseStore.getComments(), { status: 'all' });
    const highlightedId = this.houseStore.getHighlightedCommentId();

    for (const thread of threads) {
      if (!thread.anchorPosIn) {
        continue;
      }
      const isResolved = thread.status === CommentStatus.RESOLVED;
      const isHighlighted = thread.id === highlightedId;
      const totalCount = 1 + thread.replies.length;
      const snippet = thread.text.length > 48 ? `${thread.text.slice(0, 48)}…` : thread.text;

      const classes = ['comment-pin-btn'];
      if (isResolved) {
        classes.push('is-resolved');
      }
      if (isHighlighted) {
        classes.push('is-highlighted');
      }

      const btn = createElement(
        'button',
        {
          className: classes.join(' '),
          attrs: {
            type: 'button',
            'data-comment-pin-id': thread.id,
          },
        },
        [
          createElement('span', {
            className: 'comment-pin-glyph',
            textContent: isResolved ? '✓' : '💬',
            attrs: { 'aria-hidden': 'true' },
          }),
          createElement('span', {
            className: 'comment-pin-count',
            textContent: String(totalCount),
          }),
          createElement('span', {
            className: 'visually-hidden',
            textContent: ` — 3D comment by ${thread.authorName}: ${snippet} (${isResolved ? 'resolved' : 'open'})`,
          }),
        ]
      );
      this.container.appendChild(btn);
      this.pinEntries.push({ thread, el: btn });
    }
  }

  /**
   * Projects 3D comment pins onto 2D viewport coordinates each frame.
   */
  updatePositions() {
    if (!this.container || this.container.hidden || this.pinEntries.length === 0) {
      return;
    }
    const width = this.viewportElement.clientWidth || window.innerWidth;
    const height = this.viewportElement.clientHeight || window.innerHeight;

    for (const { thread, el } of this.pinEntries) {
      const worldVec = this.floorSceneCoordinator.projectCommentToWorld(thread);
      if (!worldVec) {
        el.hidden = true;
        continue;
      }
      const projected = worldVec.project(this.camera);
      if (projected.z > 1 || projected.z < -1) {
        el.hidden = true;
        continue;
      }
      const x = (projected.x * 0.5 + 0.5) * width;
      const y = (-projected.y * 0.5 + 0.5) * height;
      if (x < -32 || x > width + 32 || y < -32 || y > height + 32) {
        el.hidden = true;
        continue;
      }
      el.hidden = false;
      el.style.left = `${Math.round(x)}px`;
      el.style.top = `${Math.round(y)}px`;
    }
  }

  /**
   * Wires `#comment-composer-modal` for submitting newly pinned 3D spatial comments.
   */
  #mountPinComposerModal() {
    const backdropEl = mustGetElement('comment-composer-backdrop');
    const modalEl = mustGetElement('comment-composer-modal');
    const targetBadgeEl = mustGetElement('comment-composer-target');
    const formEl = /** @type {HTMLFormElement} */ (mustGetElement('comment-composer-form'));
    const textareaEl = /** @type {HTMLTextAreaElement} */ (
      mustGetElement('comment-composer-input')
    );
    const submitBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-submit-pin-comment'));
    const cancelBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-cancel-pin-comment'));
    const closeBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-close-pin-composer'));
    const errorEl = mustGetElement('comment-composer-error');

    let wasOpen = false;

    const closeComposer = () => {
      this.houseStore.setPendingCommentDraft(null);
    };

    const syncModal = () => {
      const draft = this.houseStore.getPendingCommentDraft();
      const isOpen = draft !== null;
      backdropEl.hidden = !isOpen;
      modalEl.hidden = !isOpen;

      if (isOpen && draft) {
        const room = this.houseStore.getRoomById(draft.roomId);
        const coords = draft.anchorPosIn
          ? ` (${Math.round(draft.anchorPosIn.x)}", ${Math.round(draft.anchorPosIn.y)}", ${Math.round(draft.anchorPosIn.z)}")`
          : '';
        targetBadgeEl.textContent = `${room?.name ?? 'Room'} · ${draft.targetLabel}${coords}`;
        if (!wasOpen) {
          textareaEl.value = '';
          errorEl.hidden = true;
          errorEl.textContent = '';
          textareaEl.focus();
        }
      }
      wasOpen = isOpen;
    };

    const onSubmit = async (/** @type {Event} */ event) => {
      event.preventDefault();
      const draft = this.houseStore.getPendingCommentDraft();
      if (!draft) {
        return;
      }
      submitBtn.disabled = true;
      errorEl.hidden = true;
      try {
        await this.houseStore.addComment({
          floorId: draft.floorId,
          roomId: draft.roomId,
          targetKind: draft.targetKind,
          targetId: draft.targetId,
          anchorPosIn: draft.anchorPosIn,
          cameraBookmark: draft.cameraBookmark,
          text: textareaEl.value,
        });
        textareaEl.value = '';
        this.store.setStatusMessage('Posted 3D comment pin.', StatusTone.INFO);
      } catch (err) {
        errorEl.textContent =
          err instanceof Error ? err.message : 'Enter comment text before posting.';
        errorEl.hidden = false;
      } finally {
        submitBtn.disabled = false;
      }
    };

    const onKeyDown = (/** @type {KeyboardEvent} */ event) => {
      if (modalEl.hidden) {
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        closeComposer();
        return;
      }
      handleFocusTrapKeydown(event, modalEl);
    };

    formEl.addEventListener('submit', onSubmit);
    cancelBtn.addEventListener('click', closeComposer);
    closeBtn.addEventListener('click', closeComposer);
    backdropEl.addEventListener('click', closeComposer);
    document.addEventListener('keydown', onKeyDown);

    this.cleanups.push(
      () => formEl.removeEventListener('submit', onSubmit),
      () => cancelBtn.removeEventListener('click', closeComposer),
      () => closeBtn.removeEventListener('click', closeComposer),
      () => backdropEl.removeEventListener('click', closeComposer),
      () => document.removeEventListener('keydown', onKeyDown),
      this.houseStore.subscribe(StoreEvent.COMMENTS_CHANGED, syncModal)
    );

    syncModal();
  }

  destroy() {
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups = [];
    if (this.container) {
      clearElement(this.container);
    }
    this.pinEntries = [];
    this.container = null;
  }
}
