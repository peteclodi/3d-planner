/**
 * Mobile-first House / Floor / Room Navigator & 3D View-Mode Switcher (`HouseNavigatorView`),
 * plus native Popover forms for `+ Floor`, `+ Room` (`ROOM_TYPE_PRESETS`), and `Snap Doorway`
 * (`computeDoorwaySnapTransform`).
 * Zero `innerHTML`, zero native `alert`/`confirm`/`prompt`, WCAG 2.2 AA `>= 44×44px` coarse targets.
 */

import {
  CommentStatus,
  HouseViewMode,
  RoomType,
  StatusTone,
  StoreEvent,
  WallId,
} from '../domain/enums.js';
import { ROOM_TYPE_PRESETS } from '../domain/houseModel.js';
import { clearElement, createElement, mustGetElement } from './domUtils.js';

const WALL_OPTIONS = Object.freeze([
  { value: WallId.NORTH, label: 'North Wall (Entry Door)' },
  { value: WallId.EAST, label: 'East Wall' },
  { value: WallId.SOUTH, label: 'South Wall' },
  { value: WallId.WEST, label: 'West Wall' },
]);

/**
 * Safely hides a native `[popover]` element (with `.hidden` fallback for DOM stubs).
 * @param {HTMLElement | null} popoverEl
 */
function hidePopoverSafe(popoverEl) {
  if (!popoverEl) {
    return;
  }
  const api = /** @type {HTMLElement & { hidePopover?: () => void }} */ (popoverEl);
  if (typeof api.hidePopover === 'function') {
    try {
      api.hidePopover();
    } catch {
      // Already closed.
    }
    return;
  }
  popoverEl.hidden = true;
}

/**
 * Positions a `[popover]` below its trigger button using CSS custom properties.
 * @param {HTMLElement} popoverEl
 * @param {HTMLElement} triggerEl
 */
function anchorPopoverBelow(popoverEl, triggerEl) {
  if (typeof triggerEl.getBoundingClientRect !== 'function') {
    return;
  }
  const rect = triggerEl.getBoundingClientRect();
  if (rect && rect.bottom > 0) {
    popoverEl.style.setProperty('--nav-popover-top', `${Math.round(rect.bottom + 8)}px`);
    const clampedLeft = Math.max(
      8,
      Math.min(Math.round(rect.left), (window.innerWidth || 412) - 310)
    );
    popoverEl.style.setProperty('--nav-popover-left', `${clampedLeft}px`);
  }
}

/**
 * Renders and wires the whole-house floor/room navigator, doorway snapper, and 3D view switcher.
 */
export class HouseNavigatorView {
  /**
   * @param {Object} options
   * @param {import('../state/plannerStore.js').PlannerStore} options.store
   * @param {import('../state/houseStore.js').HouseStore} options.houseStore
   * @param {(mode: import('../domain/enums.js').HouseViewModeValue) => void} [options.onViewModeChanged]
   * @param {() => void} [options.onOpenCommentsTab]
   */
  constructor({ store, houseStore, onViewModeChanged, onOpenCommentsTab }) {
    this.store = store;
    this.houseStore = houseStore;
    this.onViewModeChanged = onViewModeChanged ?? null;
    this.onOpenCommentsTab = onOpenCommentsTab ?? null;
    /** @type {Array<() => void>} */
    this.cleanups = [];
  }

  mount() {
    const floorSelect = /** @type {HTMLSelectElement} */ (mustGetElement('house-floor-select'));
    const roomSelect = /** @type {HTMLSelectElement} */ (mustGetElement('house-room-select'));
    const openAddFloorBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-open-add-floor'));
    const openAddRoomBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-open-add-room'));
    const openSnapBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-open-snap-doorway'));

    const viewRoomBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-view-focused-room'));
    const viewFloorBtn = /** @type {HTMLButtonElement} */ (
      mustGetElement('btn-view-floor-dollhouse')
    );
    const viewHouseBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-view-house-stack'));

    const pinCommentBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-add-comment-pin'));
    const openCommentsBtn = /** @type {HTMLButtonElement} */ (
      mustGetElement('btn-open-comments-tab')
    );
    const pinBannerEl = document.getElementById('comment-pin-banner');

    this.#mountAddFloorPopover(openAddFloorBtn);
    this.#mountAddRoomPopover(openAddRoomBtn);
    this.#mountSnapDoorwayPopover(openSnapBtn);

    const onFloorChange = () => {
      this.houseStore.selectFloor(floorSelect.value);
      this.onViewModeChanged?.(this.houseStore.getViewMode());
    };
    const onRoomChange = () => {
      this.houseStore.selectRoom(roomSelect.value);
      this.onViewModeChanged?.(this.houseStore.getViewMode());
    };

    /**
     * @param {import('../domain/enums.js').HouseViewModeValue} mode
     */
    const switchViewMode = (mode) => {
      this.houseStore.setViewMode(mode);
      this.onViewModeChanged?.(mode);
    };
    const onViewRoom = () => switchViewMode(HouseViewMode.FOCUSED_ROOM);
    const onViewFloor = () => switchViewMode(HouseViewMode.FLOOR_DOLLHOUSE);
    const onViewHouse = () => switchViewMode(HouseViewMode.HOUSE_STACK);

    const onTogglePinMode = () => {
      const next = !this.houseStore.isCommentPinModeArmed();
      this.houseStore.setCommentPinModeArmed(next);
    };
    const onOpenComments = () => {
      this.onOpenCommentsTab?.();
    };
    const onEscapeCancelPin = (/** @type {KeyboardEvent} */ event) => {
      if (event.key === 'Escape' && this.houseStore.isCommentPinModeArmed()) {
        this.houseStore.setCommentPinModeArmed(false);
      }
    };

    floorSelect.addEventListener('change', onFloorChange);
    roomSelect.addEventListener('change', onRoomChange);
    viewRoomBtn.addEventListener('click', onViewRoom);
    viewFloorBtn.addEventListener('click', onViewFloor);
    viewHouseBtn.addEventListener('click', onViewHouse);
    pinCommentBtn.addEventListener('click', onTogglePinMode);
    openCommentsBtn.addEventListener('click', onOpenComments);
    document.addEventListener('keydown', onEscapeCancelPin);

    const render = () => {
      this.#renderBarState({
        floorSelect,
        roomSelect,
        openAddFloorBtn,
        openAddRoomBtn,
        openSnapBtn,
        viewRoomBtn,
        viewFloorBtn,
        viewHouseBtn,
        pinCommentBtn,
        openCommentsBtn,
        pinBannerEl,
      });
    };

    this.cleanups.push(
      () => floorSelect.removeEventListener('change', onFloorChange),
      () => roomSelect.removeEventListener('change', onRoomChange),
      () => viewRoomBtn.removeEventListener('click', onViewRoom),
      () => viewFloorBtn.removeEventListener('click', onViewFloor),
      () => viewHouseBtn.removeEventListener('click', onViewHouse),
      () => pinCommentBtn.removeEventListener('click', onTogglePinMode),
      () => openCommentsBtn.removeEventListener('click', onOpenComments),
      () => document.removeEventListener('keydown', onEscapeCancelPin),
      this.houseStore.subscribe(StoreEvent.HOUSE_CHANGED, render),
      this.houseStore.subscribe(StoreEvent.COMMENTS_CHANGED, render),
      this.store.subscribe(StoreEvent.READ_ONLY_CHANGED, render)
    );

    render();
  }

  /**
   * @param {Object} els
   * @param {HTMLSelectElement} els.floorSelect
   * @param {HTMLSelectElement} els.roomSelect
   * @param {HTMLButtonElement} els.openAddFloorBtn
   * @param {HTMLButtonElement} els.openAddRoomBtn
   * @param {HTMLButtonElement} els.openSnapBtn
   * @param {HTMLButtonElement} els.viewRoomBtn
   * @param {HTMLButtonElement} els.viewFloorBtn
   * @param {HTMLButtonElement} els.viewHouseBtn
   * @param {HTMLButtonElement} els.pinCommentBtn
   * @param {HTMLButtonElement} els.openCommentsBtn
   * @param {HTMLElement | null} els.pinBannerEl
   */
  #renderBarState(els) {
    const readOnly = this.store.isReadOnly();
    const floors = this.houseStore.getFloors();
    const activeFloorId = this.houseStore.getActiveFloorId();
    const roomsOnFloor = this.houseStore.getRoomsForFloor(activeFloorId);
    const activeRoomId = this.houseStore.getActiveRoomId();
    const viewMode = this.houseStore.getViewMode();

    clearElement(els.floorSelect);
    for (const floor of floors) {
      els.floorSelect.appendChild(
        createElement('option', {
          textContent: floor.name,
          attrs: { value: floor.id },
        })
      );
    }
    els.floorSelect.value = activeFloorId;

    clearElement(els.roomSelect);
    for (const room of roomsOnFloor) {
      els.roomSelect.appendChild(
        createElement('option', {
          textContent: room.name,
          attrs: { value: room.id },
        })
      );
    }
    els.roomSelect.value = activeRoomId;

    els.openAddFloorBtn.disabled = readOnly;
    els.openAddRoomBtn.disabled = readOnly;
    els.openSnapBtn.disabled = readOnly || roomsOnFloor.length < 2;

    els.viewRoomBtn.setAttribute('aria-pressed', String(viewMode === HouseViewMode.FOCUSED_ROOM));
    els.viewFloorBtn.setAttribute(
      'aria-pressed',
      String(viewMode === HouseViewMode.FLOOR_DOLLHOUSE)
    );
    els.viewHouseBtn.setAttribute('aria-pressed', String(viewMode === HouseViewMode.HOUSE_STACK));

    const armed = this.houseStore.isCommentPinModeArmed();
    els.pinCommentBtn.setAttribute('aria-pressed', String(armed));
    els.pinCommentBtn.classList.toggle('is-active', armed);
    if (els.pinBannerEl) {
      els.pinBannerEl.hidden = !armed;
    }

    const openRootCount = this.houseStore
      .getComments()
      .filter((c) => !c.parentCommentId && c.status === CommentStatus.OPEN).length;
    els.openCommentsBtn.textContent = `Comments (${openRootCount})`;
  }

  /**
   * @param {HTMLButtonElement} triggerBtn
   */
  #mountAddFloorPopover(triggerBtn) {
    const popoverEl = mustGetElement('add-floor-popover');
    const formEl = /** @type {HTMLFormElement} */ (mustGetElement('add-floor-form'));
    const nameInput = /** @type {HTMLInputElement} */ (mustGetElement('add-floor-name'));
    const levelInput = /** @type {HTMLInputElement} */ (mustGetElement('add-floor-level'));
    const removeFloorBtn = /** @type {HTMLButtonElement} */ (
      mustGetElement('btn-remove-current-floor')
    );

    const syncDefaults = () => {
      const floors = this.houseStore.getFloors();
      const nextLevel = Math.max(0, ...floors.map((f) => f.levelIndex)) + 1;
      levelInput.value = String(nextLevel);
      nameInput.value = nextLevel === 2 ? 'Upper Floor' : `Floor ${nextLevel}`;
      removeFloorBtn.disabled = this.store.isReadOnly() || floors.length <= 1;
    };

    syncDefaults();

    const onBeforeToggle = (/** @type {Event} */ event) => {
      const be = /** @type {Event & { newState?: string }} */ (event);
      if (be.newState === 'open') {
        anchorPopoverBelow(popoverEl, triggerBtn);
        syncDefaults();
      }
    };
    const onToggle = (/** @type {Event} */ event) => {
      const te = /** @type {Event & { newState?: string }} */ (event);
      if (te.newState === 'open' && !popoverEl.contains(document.activeElement)) {
        nameInput.focus();
      }
    };
    const onTriggerFallback = () => {
      const api = /** @type {HTMLElement & { showPopover?: () => void }} */ (popoverEl);
      if (typeof api.showPopover !== 'function') {
        popoverEl.hidden = !popoverEl.hidden;
        if (!popoverEl.hidden) {
          syncDefaults();
        }
      }
    };

    const presetBtns = popoverEl.querySelectorAll('[data-floor-preset]');
    for (const btn of presetBtns) {
      const onPreset = () => {
        const lvl = Number(btn.getAttribute('data-floor-preset') ?? '2');
        levelInput.value = String(lvl);
        nameInput.value = lvl <= 0 ? 'Basement' : lvl === 1 ? 'Main Floor' : 'Upper Floor';
      };
      btn.addEventListener('click', onPreset);
      this.cleanups.push(() => btn.removeEventListener('click', onPreset));
    }

    const onSubmit = (/** @type {Event} */ event) => {
      event.preventDefault();
      const created = this.houseStore.addFloor({
        name: nameInput.value,
        levelIndex: Number(levelInput.value),
      });
      hidePopoverSafe(popoverEl);
      if (created) {
        this.store.setStatusMessage(`Added ${created.floor.name}.`, StatusTone.INFO);
        this.onViewModeChanged?.(this.houseStore.getViewMode());
      }
    };

    const onRemoveFloor = () => {
      const activeFloor = this.houseStore.getActiveFloor();
      const removed = this.houseStore.removeFloor(activeFloor.id);
      hidePopoverSafe(popoverEl);
      if (removed) {
        this.store.setStatusMessage(`Removed ${activeFloor.name}.`, StatusTone.INFO);
        this.onViewModeChanged?.(this.houseStore.getViewMode());
      }
    };

    popoverEl.addEventListener('beforetoggle', onBeforeToggle);
    popoverEl.addEventListener('toggle', onToggle);
    triggerBtn.addEventListener('click', onTriggerFallback);
    formEl.addEventListener('submit', onSubmit);
    removeFloorBtn.addEventListener('click', onRemoveFloor);

    this.cleanups.push(
      () => popoverEl.removeEventListener('beforetoggle', onBeforeToggle),
      () => popoverEl.removeEventListener('toggle', onToggle),
      () => triggerBtn.removeEventListener('click', onTriggerFallback),
      () => formEl.removeEventListener('submit', onSubmit),
      () => removeFloorBtn.removeEventListener('click', onRemoveFloor)
    );
  }

  /**
   * @param {HTMLButtonElement} triggerBtn
   */
  #mountAddRoomPopover(triggerBtn) {
    const popoverEl = mustGetElement('add-room-popover');
    const formEl = /** @type {HTMLFormElement} */ (mustGetElement('add-room-form'));
    const typeSelect = /** @type {HTMLSelectElement} */ (mustGetElement('add-room-type'));
    const nameInput = /** @type {HTMLInputElement} */ (mustGetElement('add-room-name'));
    const starterCheck = /** @type {HTMLInputElement} */ (
      mustGetElement('add-room-starter-furniture')
    );
    const removeRoomBtn = /** @type {HTMLButtonElement} */ (
      mustGetElement('btn-remove-current-room')
    );

    clearElement(typeSelect);
    for (const preset of Object.values(ROOM_TYPE_PRESETS)) {
      typeSelect.appendChild(
        createElement('option', {
          textContent: `${preset.label} (${Math.round(preset.widthIn / 12)}' × ${Math.round(preset.lengthIn / 12)}')`,
          attrs: { value: preset.roomType },
        })
      );
    }
    typeSelect.value = RoomType.KITCHEN;

    const syncSuggestedName = () => {
      const selectedType = /** @type {import('../domain/enums.js').RoomTypeValue} */ (
        typeSelect.value || RoomType.KITCHEN
      );
      const preset = ROOM_TYPE_PRESETS[selectedType] ?? ROOM_TYPE_PRESETS[RoomType.CUSTOM];
      nameInput.value = preset.label;
      removeRoomBtn.disabled = this.store.isReadOnly() || this.houseStore.getRooms().length <= 1;
    };

    syncSuggestedName();

    const onTypeChange = () => syncSuggestedName();
    const onBeforeToggle = (/** @type {Event} */ event) => {
      const be = /** @type {Event & { newState?: string }} */ (event);
      if (be.newState === 'open') {
        anchorPopoverBelow(popoverEl, triggerBtn);
        syncSuggestedName();
      }
    };
    const onToggle = (/** @type {Event} */ event) => {
      const te = /** @type {Event & { newState?: string }} */ (event);
      if (te.newState === 'open' && !popoverEl.contains(document.activeElement)) {
        nameInput.focus();
      }
    };
    const onTriggerFallback = () => {
      const api = /** @type {HTMLElement & { showPopover?: () => void }} */ (popoverEl);
      if (typeof api.showPopover !== 'function') {
        popoverEl.hidden = !popoverEl.hidden;
        if (!popoverEl.hidden) {
          syncSuggestedName();
        }
      }
    };

    const onSubmit = (/** @type {Event} */ event) => {
      event.preventDefault();
      const roomType = /** @type {import('../domain/enums.js').RoomTypeValue} */ (
        typeSelect.value || RoomType.BEDROOM
      );
      const room = this.houseStore.addRoom({
        roomType,
        name: nameInput.value,
        includeStarterFurniture: starterCheck.checked,
      });
      hidePopoverSafe(popoverEl);
      if (room) {
        this.store.setStatusMessage(`Added ${room.name}.`, StatusTone.INFO);
        this.onViewModeChanged?.(this.houseStore.getViewMode());
      }
    };

    const onRemoveRoom = () => {
      const activeRoom = this.houseStore.getActiveRoom();
      const removed = this.houseStore.removeRoom(activeRoom.id);
      hidePopoverSafe(popoverEl);
      if (removed) {
        this.store.setStatusMessage(`Removed ${activeRoom.name}.`, StatusTone.INFO);
        this.onViewModeChanged?.(this.houseStore.getViewMode());
      }
    };

    typeSelect.addEventListener('change', onTypeChange);
    popoverEl.addEventListener('beforetoggle', onBeforeToggle);
    popoverEl.addEventListener('toggle', onToggle);
    triggerBtn.addEventListener('click', onTriggerFallback);
    formEl.addEventListener('submit', onSubmit);
    removeRoomBtn.addEventListener('click', onRemoveRoom);

    this.cleanups.push(
      () => typeSelect.removeEventListener('change', onTypeChange),
      () => popoverEl.removeEventListener('beforetoggle', onBeforeToggle),
      () => popoverEl.removeEventListener('toggle', onToggle),
      () => triggerBtn.removeEventListener('click', onTriggerFallback),
      () => formEl.removeEventListener('submit', onSubmit),
      () => removeRoomBtn.removeEventListener('click', onRemoveRoom)
    );
  }

  /**
   * @param {HTMLButtonElement} triggerBtn
   */
  #mountSnapDoorwayPopover(triggerBtn) {
    const popoverEl = mustGetElement('snap-doorway-popover');
    const formEl = /** @type {HTMLFormElement} */ (mustGetElement('snap-doorway-form'));
    const roomASelect = /** @type {HTMLSelectElement} */ (mustGetElement('snap-room-a'));
    const wallASelect = /** @type {HTMLSelectElement} */ (mustGetElement('snap-wall-a'));
    const roomBSelect = /** @type {HTMLSelectElement} */ (mustGetElement('snap-room-b'));
    const wallBSelect = /** @type {HTMLSelectElement} */ (mustGetElement('snap-wall-b'));

    const populateWallOptions = (
      /** @type {HTMLSelectElement} */ selectEl,
      /** @type {string} */ def
    ) => {
      clearElement(selectEl);
      for (const opt of WALL_OPTIONS) {
        selectEl.appendChild(
          createElement('option', {
            textContent: opt.label,
            attrs: { value: opt.value },
          })
        );
      }
      selectEl.value = def;
    };
    populateWallOptions(wallASelect, WallId.NORTH);
    populateWallOptions(wallBSelect, WallId.SOUTH);

    const syncRooms = () => {
      const floorId = this.houseStore.getActiveFloorId();
      const rooms = this.houseStore.getRoomsForFloor(floorId);
      const activeId = this.houseStore.getActiveRoomId();

      clearElement(roomASelect);
      clearElement(roomBSelect);
      for (const room of rooms) {
        roomASelect.appendChild(
          createElement('option', { textContent: room.name, attrs: { value: room.id } })
        );
        roomBSelect.appendChild(
          createElement('option', { textContent: room.name, attrs: { value: room.id } })
        );
      }
      if (rooms.length > 0) {
        const firstOther = rooms.find((r) => r.id !== activeId) ?? rooms[0];
        roomASelect.value =
          firstOther.id !== activeId && rooms[0].id !== activeId ? rooms[0].id : activeId;
        const chosenA = roomASelect.value;
        const chosenB = rooms.find((r) => r.id !== chosenA)?.id ?? rooms[0].id;
        roomBSelect.value = chosenB;
      }
    };

    syncRooms();

    const onBeforeToggle = (/** @type {Event} */ event) => {
      const be = /** @type {Event & { newState?: string }} */ (event);
      if (be.newState === 'open') {
        anchorPopoverBelow(popoverEl, triggerBtn);
        syncRooms();
      }
    };
    const onToggle = (/** @type {Event} */ event) => {
      const te = /** @type {Event & { newState?: string }} */ (event);
      if (te.newState === 'open' && !popoverEl.contains(document.activeElement)) {
        wallASelect.focus();
      }
    };
    const onTriggerFallback = () => {
      const api = /** @type {HTMLElement & { showPopover?: () => void }} */ (popoverEl);
      if (typeof api.showPopover !== 'function') {
        popoverEl.hidden = !popoverEl.hidden;
        if (!popoverEl.hidden) {
          syncRooms();
        }
      }
    };

    const onSubmit = (/** @type {Event} */ event) => {
      event.preventDefault();
      const roomAId = roomASelect.value;
      const roomBId = roomBSelect.value;
      if (!roomAId || !roomBId || roomAId === roomBId) {
        this.store.setStatusMessage(
          'Choose two different rooms on this floor to snap.',
          StatusTone.WARNING
        );
        return;
      }
      const result = this.houseStore.connectRoomsByDoorway({
        roomAId,
        wallAId: wallASelect.value,
        roomBId,
        wallBId: wallBSelect.value,
      });
      hidePopoverSafe(popoverEl);
      if (result) {
        this.houseStore.setViewMode(HouseViewMode.FLOOR_DOLLHOUSE);
        this.onViewModeChanged?.(HouseViewMode.FLOOR_DOLLHOUSE);
        const roomA = this.houseStore.getRoomById(roomAId);
        const roomB = this.houseStore.getRoomById(roomBId);
        this.store.setStatusMessage(
          `Snapped ${roomB?.name ?? 'Room'} doorway to ${roomA?.name ?? 'Room'}.`,
          StatusTone.INFO
        );
      }
    };

    popoverEl.addEventListener('beforetoggle', onBeforeToggle);
    popoverEl.addEventListener('toggle', onToggle);
    triggerBtn.addEventListener('click', onTriggerFallback);
    formEl.addEventListener('submit', onSubmit);

    this.cleanups.push(
      () => popoverEl.removeEventListener('beforetoggle', onBeforeToggle),
      () => popoverEl.removeEventListener('toggle', onToggle),
      () => triggerBtn.removeEventListener('click', onTriggerFallback),
      () => formEl.removeEventListener('submit', onSubmit)
    );
  }

  destroy() {
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups = [];
  }
}
