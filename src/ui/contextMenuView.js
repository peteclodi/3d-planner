import {
  ContextTargetKind,
  DoorHinge,
  DoorId,
  DoorSwingDirection,
  FeatureId,
  WallId,
} from '../domain/enums.js';
import { DEFAULT_ROOM_CONFIG, wallColorKeyFor } from '../domain/roomConfig.js';
import { renderColorPresets } from './colorPresetsControl.js';
import { clearElement, createElement, mustGetElement } from './domUtils.js';

const WALL_FEATURE_MAP = Object.freeze({
  [WallId.NORTH]: FeatureId.WALL_NORTH,
  [WallId.SOUTH]: FeatureId.WALL_SOUTH,
  [WallId.EAST]: FeatureId.WALL_EAST,
  [WallId.WEST]: FeatureId.WALL_WEST,
});

const WALL_LABELS = Object.freeze({
  [WallId.NORTH]: 'North Wall',
  [WallId.SOUTH]: 'South Knee Wall',
  [WallId.EAST]: 'East Wall',
  [WallId.WEST]: 'West Wall',
});

const DOOR_LABELS = Object.freeze({
  [DoorId.ENTRY]: 'Entry Door',
  [DoorId.CLOSET]: 'Closet Door',
});

/**
 * Safely invokes `showPopover({ source })` when supported, falling back to `showPopover()`.
 * Returns `true` when the implicit `source` anchor call succeeded.
 * @param {HTMLElement} popover
 * @param {HTMLElement} anchor
 * @returns {boolean}
 */
function openPopoverAnchored(popover, anchor) {
  const api =
    /** @type {HTMLElement & { showPopover?: (options?: { source?: HTMLElement }) => void }} */ (
      popover
    );
  if (typeof api.showPopover !== 'function') {
    popover.hidden = false;
    return false;
  }
  try {
    api.showPopover({ source: anchor });
    return true;
  } catch {
    api.showPopover();
    return false;
  }
}

/**
 * Safely closes a popover element.
 * @param {HTMLElement} popover
 */
function closePopoverElement(popover) {
  const api = /** @type {HTMLElement & { hidePopover?: () => void }} */ (popover);
  if (typeof api.hidePopover === 'function') {
    try {
      api.hidePopover();
    } catch {
      // Ignore if already closed
    }
    return;
  }
  popover.hidden = true;
}

/**
 * Cursor-anchored right-click context menu popover for furniture, doors, walls,
 * and room-level view toggles. Uses an OCP target-kind builder map.
 */
export class ContextMenuView {
  /**
   * @param {Object} options
   * @param {import('../state/plannerStore.js').PlannerStore} options.store
   * @param {(featureId: string) => void} [options.onConfigureFeature]
   * @param {(target: import('../scene/dragInteractionController.js').ContextTarget, clientX: number, clientY: number) => void} [options.onAddComment]
   */
  constructor({ store, onConfigureFeature, onAddComment }) {
    this.store = store;
    this.onConfigureFeature = onConfigureFeature ?? null;
    this.onAddComment = onAddComment ?? null;
    /** @type {{ x: number, y: number }} */
    this.lastOpenCoords = { x: 0, y: 0 };
    /** @type {HTMLElement | null} */
    this.popoverEl = null;
    /** @type {HTMLElement | null} */
    this.anchorEl = null;
    /** @type {HTMLInputElement | null} */
    this.colorPickerEl = null;
    /** @type {((color: string) => void) | null} */
    this.activeColorHandler = null;
    /** @type {HTMLElement | null} */
    this.lastFocusedElement = null;
    /** @type {boolean} */
    this.skipFocusRestore = false;
    /** @type {Array<() => void>} */
    this.cleanups = [];
  }

  mount() {
    this.popoverEl = mustGetElement('context-menu');
    this.anchorEl = mustGetElement('context-menu-anchor');
    this.colorPickerEl = /** @type {HTMLInputElement} */ (mustGetElement('context-color-picker'));

    const onColorInput = () => {
      if (this.activeColorHandler && this.colorPickerEl) {
        this.activeColorHandler(this.colorPickerEl.value);
      }
    };

    const onKeyDown = (/** @type {KeyboardEvent} */ event) => {
      if (!this.popoverEl) {
        return;
      }
      const items = /** @type {HTMLButtonElement[]} */ (
        Array.from(this.popoverEl.querySelectorAll('button:not(:disabled)'))
      );
      if (items.length === 0) {
        return;
      }
      const activeIdx = items.indexOf(/** @type {HTMLButtonElement} */ (document.activeElement));

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        items[(activeIdx + 1) % items.length].focus();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        items[(activeIdx - 1 + items.length) % items.length].focus();
      } else if (event.key === 'Home') {
        event.preventDefault();
        items[0].focus();
      } else if (event.key === 'End') {
        event.preventDefault();
        items[items.length - 1].focus();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        this.close();
      }
    };

    const onToggle = (/** @type {Event} */ event) => {
      const toggleEvent = /** @type {Event & { newState?: string }} */ (event);
      if (toggleEvent.newState === 'closed') {
        this.restoreFocus();
      }
    };

    this.colorPickerEl.addEventListener('input', onColorInput);
    this.popoverEl.addEventListener('keydown', onKeyDown);
    this.popoverEl.addEventListener('toggle', onToggle);

    this.cleanups.push(
      () => this.colorPickerEl?.removeEventListener('input', onColorInput),
      () => this.popoverEl?.removeEventListener('keydown', onKeyDown),
      () => this.popoverEl?.removeEventListener('toggle', onToggle)
    );
  }

  /**
   * Opens the context menu for the given 3D target at screen coordinates.
   * @param {import('../scene/dragInteractionController.js').ContextTarget} target
   * @param {number} clientX
   * @param {number} clientY
   */
  open(target, clientX, clientY) {
    if (!this.popoverEl || !this.anchorEl) {
      return;
    }
    this.lastOpenCoords = { x: clientX, y: clientY };

    clearElement(this.popoverEl);
    this.populateMenuForTarget(this.popoverEl, target);

    if (this.popoverEl.childNodes.length === 0) {
      return;
    }

    this.lastFocusedElement =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.skipFocusRestore = false;

    const supportsAnchor =
      typeof CSS !== 'undefined' &&
      typeof CSS.supports === 'function' &&
      CSS.supports('position-area: block-end span-inline-end');

    this.popoverEl.classList.remove('context-menu-manual');
    this.popoverEl.style.left = '';
    this.popoverEl.style.top = '';

    let positionedManually = false;
    if (supportsAnchor) {
      this.anchorEl.style.left = `${clientX}px`;
      this.anchorEl.style.top = `${clientY}px`;
      const anchoredOk = openPopoverAnchored(this.popoverEl, this.anchorEl);
      const rect = this.popoverEl.getBoundingClientRect();
      const stuckAtOrigin = rect.left === 0 && rect.top === 0 && (clientX > 16 || clientY > 16);
      if (!anchoredOk || stuckAtOrigin) {
        this.applyManualPosition(this.popoverEl, clientX, clientY);
        positionedManually = true;
      }
    } else {
      openPopoverAnchored(this.popoverEl, this.anchorEl);
      this.applyManualPosition(this.popoverEl, clientX, clientY);
      positionedManually = true;
    }

    if (positionedManually) {
      this.popoverEl.classList.add('context-menu-manual');
    }

    const firstButton = /** @type {HTMLButtonElement | null} */ (
      this.popoverEl.querySelector('button:not(:disabled)')
    );
    firstButton?.focus();
  }

  /**
   * Positions the context menu manually clamped within the viewport bounds.
   * @private
   * @param {HTMLElement} popoverEl
   * @param {number} clientX
   * @param {number} clientY
   */
  applyManualPosition(popoverEl, clientX, clientY) {
    popoverEl.classList.add('context-menu-manual');
    const rect = popoverEl.getBoundingClientRect();
    const width = rect.width || 220;
    const height = rect.height || 180;
    const left = Math.min(Math.max(8, clientX), Math.max(8, window.innerWidth - width - 8));
    const top = Math.min(Math.max(8, clientY), Math.max(8, window.innerHeight - height - 8));
    popoverEl.style.left = `${left}px`;
    popoverEl.style.top = `${top}px`;
  }

  /**
   * @private
   */
  restoreFocus() {
    if (this.skipFocusRestore) {
      this.skipFocusRestore = false;
      this.lastFocusedElement = null;
      return;
    }
    const target = this.lastFocusedElement;
    this.lastFocusedElement = null;
    if (target && target.isConnected) {
      target.focus();
    }
  }

  close() {
    if (this.popoverEl) {
      closePopoverElement(this.popoverEl);
    }
    this.restoreFocus();
  }

  /**
   * @private
   * @param {string} initialColor
   * @param {(color: string) => void} onChange
   */
  triggerColorPicker(initialColor, onChange) {
    if (!this.colorPickerEl) {
      return;
    }
    this.activeColorHandler = onChange;
    this.colorPickerEl.value = initialColor;
    this.skipFocusRestore = true;
    // Call click() synchronously inside the user gesture before closing the popover
    this.colorPickerEl.click();
    this.close();
  }

  /**
   * @private
   * @param {HTMLElement} container
   * @param {string} title
   */
  appendHeader(container, title) {
    container.appendChild(
      createElement('div', { className: 'context-menu-header', textContent: title })
    );
  }

  /**
   * @private
   * @param {HTMLElement} container
   */
  appendDivider(container) {
    container.appendChild(
      createElement('div', { className: 'context-menu-divider', attrs: { role: 'separator' } })
    );
  }

  /**
   * @private
   * @param {HTMLElement} container
   * @param {Object} options
   * @param {string} options.label
   * @param {string} [options.meta]
   * @param {string} [options.swatchColor]
   * @param {boolean} [options.danger]
   * @param {boolean} [options.disabled]
   * @param {boolean} [options.checked]
   * @param {() => void} options.onSelect
   */
  appendItem(container, options) {
    /** @type {Array<Node | string>} */
    const children = [createElement('span', { textContent: options.label })];
    if (options.swatchColor) {
      const swatch = createElement('span', {
        className: 'context-menu-swatch',
        attrs: { 'aria-hidden': 'true' },
      });
      swatch.style.backgroundColor = options.swatchColor;
      children.push(swatch);
    } else if (options.checked !== undefined) {
      children.push(
        createElement('span', {
          className: 'context-menu-meta',
          textContent: options.checked ? 'On' : 'Off',
        })
      );
    } else if (options.meta) {
      children.push(
        createElement('span', { className: 'context-menu-meta', textContent: options.meta })
      );
    }

    const button = createElement(
      'button',
      {
        className: options.danger
          ? 'context-menu-item context-menu-item-danger'
          : 'context-menu-item',
        attrs: {
          type: 'button',
          role: options.checked !== undefined ? 'menuitemcheckbox' : 'menuitem',
          ...(options.checked !== undefined ? { 'aria-checked': String(options.checked) } : {}),
        },
      },
      children
    );
    if (options.disabled) {
      button.disabled = true;
    }
    button.addEventListener('click', options.onSelect);
    container.appendChild(button);
  }

  /**
   * Appends the all-roles `Add Comment…` item when `onAddComment` is wired.
   * @private
   * @param {HTMLElement} container
   * @param {import('../scene/dragInteractionController.js').ContextTarget} target
   */
  appendCommentMenuItem(container, target) {
    if (!this.onAddComment) {
      return;
    }
    this.appendDivider(container);
    this.appendItem(container, {
      label: 'Add Comment…',
      onSelect: () => {
        const { x, y } = this.lastOpenCoords;
        this.close();
        this.onAddComment?.(target, x, y);
      },
    });
  }

  /**
   * @private
   * @param {HTMLElement} container
   * @param {import('../scene/dragInteractionController.js').ContextTarget} target
   */
  populateMenuForTarget(container, target) {
    if (target.kind === ContextTargetKind.FURNITURE && target.itemId) {
      this.buildFurnitureMenu(container, target.itemId);
      this.appendCommentMenuItem(container, target);
      return;
    }
    if (target.kind === ContextTargetKind.DOOR && target.doorId) {
      this.buildDoorMenu(container, target.doorId);
      this.appendCommentMenuItem(container, target);
      return;
    }
    if (target.kind === ContextTargetKind.WALL && target.wallId) {
      this.buildWallMenu(container, target.wallId);
      this.appendCommentMenuItem(container, target);
      return;
    }
    if (target.kind === ContextTargetKind.FEATURE && target.featureId) {
      this.buildFeatureMenu(container, target.featureId, target.label ?? 'Feature');
      this.appendCommentMenuItem(container, target);
      return;
    }
    this.buildRoomMenu(container);
    this.appendCommentMenuItem(container, target);
  }

  /**
   * @private
   * @param {HTMLElement} container
   * @param {string} activeColor
   * @param {(hex: string) => void} onSelect
   */
  appendRoomPresetsRow(container, activeColor, onSelect) {
    const presets = this.store.getRoomColorPresets().slice(0, 8);
    if (presets.length === 0) {
      return;
    }
    const row = createElement('div', {
      className: 'context-menu-presets',
      attrs: { role: 'group', 'aria-label': 'Room color presets' },
    });
    renderColorPresets(row, presets, activeColor, (hex) => {
      onSelect(hex);
      this.close();
    });
    container.appendChild(row);
  }

  /**
   * @private
   * @param {HTMLElement} container
   * @param {string} featureId
   * @param {string} label
   */
  buildFeatureMenu(container, featureId, label) {
    this.appendHeader(container, label);
    if (this.onConfigureFeature) {
      this.appendItem(container, {
        label: `Configure ${label}…`,
        onSelect: () => {
          this.onConfigureFeature?.(featureId);
          this.close();
        },
      });
    }
    this.appendDivider(container);
    this.buildRoomMenu(container);
  }

  /**
   * @private
   * @param {HTMLElement} container
   * @param {string} itemId
   */
  buildFurnitureMenu(container, itemId) {
    const item = this.store.getFurnitureItems().find((entry) => entry.id === itemId);
    if (!item) {
      this.buildRoomMenu(container);
      return;
    }
    const readOnly = this.store.isReadOnly();
    this.store.selectItem(item.id);
    this.appendHeader(container, item.name);
    this.appendItem(container, {
      label: 'Rotate 90°',
      disabled: readOnly,
      onSelect: () => {
        this.store.rotateFurnitureById(item.id, 90);
        this.close();
      },
    });
    this.appendItem(container, {
      label: 'Change Color…',
      swatchColor: item.color,
      disabled: readOnly,
      onSelect: () => {
        this.triggerColorPicker(item.color, (nextColor) => {
          this.store.updateFurnitureColorById(item.id, nextColor);
        });
      },
    });
    if (!readOnly) {
      this.appendRoomPresetsRow(container, item.color, (hex) => {
        this.store.updateFurnitureColorById(item.id, hex);
      });
    }
    this.appendItem(container, {
      label: 'Duplicate Item',
      disabled: readOnly,
      onSelect: () => {
        this.store.duplicateFurnitureById(item.id);
        this.close();
      },
    });
    this.appendDivider(container);
    this.appendItem(container, {
      label: 'Remove Item',
      danger: true,
      disabled: readOnly,
      onSelect: () => {
        this.store.deleteFurnitureById(item.id);
        this.close();
      },
    });
  }

  /**
   * @private
   * @param {HTMLElement} container
   * @param {import('../domain/enums.js').DoorIdValue} doorId
   */
  buildDoorMenu(container, doorId) {
    const cfg = this.store.getRoomConfig();
    const isCloset = doorId === DoorId.CLOSET;
    const isOpen = isCloset ? cfg.closetOpen : cfg.doorOpen;
    const hinge = isCloset ? cfg.closetHinge : cfg.doorHinge;
    const swing = isCloset ? cfg.closetSwing : cfg.doorSwing;
    const helpers = this.store.getHelpers();

    this.appendHeader(container, DOOR_LABELS[doorId]);
    this.appendItem(container, {
      label: 'Door State',
      meta: isOpen ? 'Open' : 'Closed',
      onSelect: () => {
        this.store.toggleDoorOpen(doorId);
        this.close();
      },
    });
    this.appendItem(container, {
      label: 'Hinge Side',
      meta: hinge === DoorHinge.LEFT ? 'Left' : 'Right',
      onSelect: () => {
        this.store.toggleDoorHinge(doorId);
        this.close();
      },
    });
    this.appendItem(container, {
      label: 'Swing Direction',
      meta: swing === DoorSwingDirection.INWARD ? 'Inward' : 'Outward',
      onSelect: () => {
        this.store.toggleDoorSwing(doorId);
        this.close();
      },
    });
    this.appendDivider(container);
    this.appendItem(container, {
      label: 'Show Door Swing Arcs',
      checked: helpers.showSwings,
      onSelect: () => {
        this.store.setHelperFlag('showSwings', !helpers.showSwings);
        this.close();
      },
    });
    if (this.onConfigureFeature) {
      const featureId = doorId === DoorId.CLOSET ? FeatureId.CLOSET_DOOR : FeatureId.ENTRY_DOOR;
      this.appendItem(container, {
        label: `Configure ${DOOR_LABELS[doorId]}…`,
        onSelect: () => {
          this.onConfigureFeature?.(featureId);
          this.close();
        },
      });
    }
  }

  /**
   * @private
   * @param {HTMLElement} container
   * @param {import('../domain/enums.js').WallIdValue} wallId
   */
  buildWallMenu(container, wallId) {
    const cfg = this.store.getRoomConfig();
    const helpers = this.store.getHelpers();
    const colorKey = wallColorKeyFor(wallId);
    const currentColor = cfg[colorKey];
    const defaultColor = DEFAULT_ROOM_CONFIG[colorKey];
    const swatch = currentColor || (wallId === WallId.EAST ? '#a8d5ee' : '#9c5a2b');

    this.appendHeader(container, WALL_LABELS[wallId]);
    this.appendItem(container, {
      label: 'Change Wall Color…',
      swatchColor: swatch,
      onSelect: () => {
        this.triggerColorPicker(swatch, (nextColor) => {
          this.store.setWallColor(wallId, nextColor);
        });
      },
    });
    this.appendItem(container, {
      label: 'Reset Wall Finish',
      disabled: currentColor === defaultColor,
      onSelect: () => {
        this.store.resetWallColor(wallId);
        this.close();
      },
    });
    this.appendRoomPresetsRow(container, swatch, (hex) => {
      this.store.setWallColor(wallId, hex);
    });
    this.appendDivider(container);
    if (this.onConfigureFeature) {
      this.appendItem(container, {
        label: `Configure ${WALL_LABELS[wallId]}…`,
        onSelect: () => {
          this.onConfigureFeature?.(WALL_FEATURE_MAP[wallId]);
          this.close();
        },
      });
    }
    this.appendItem(container, {
      label: 'Auto-Cutaway Walls',
      checked: helpers.autoCutaway,
      onSelect: () => {
        this.store.setHelperFlag('autoCutaway', !helpers.autoCutaway);
        this.close();
      },
    });
  }

  /**
   * @private
   * @param {HTMLElement} container
   */
  buildRoomMenu(container) {
    const helpers = this.store.getHelpers();
    this.appendHeader(container, 'Room View');

    /** @type {ReadonlyArray<{ key: keyof import('../state/plannerStore.js').ViewHelpersState, label: string }>} */
    const toggles = [
      { key: 'showGrid', label: "Show 1' Floor Grid" },
      { key: 'showSwings', label: 'Show Door Swing Arcs' },
      { key: 'showCeiling', label: 'Show Ceiling' },
      { key: 'autoCutaway', label: 'Auto-Cutaway Walls' },
      { key: 'showLabels', label: 'Show Dimension Labels' },
    ];

    for (const toggle of toggles) {
      this.appendItem(container, {
        label: toggle.label,
        checked: helpers[toggle.key],
        onSelect: () => {
          this.store.setHelperFlag(toggle.key, !helpers[toggle.key]);
          this.close();
        },
      });
    }

    this.appendDivider(container);
    this.appendItem(container, {
      label: 'Reset to Photo Layout',
      disabled: this.store.isReadOnly(),
      onSelect: () => {
        this.store.resetToPhotoLayout();
        this.close();
      },
    });
  }

  destroy() {
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups = [];
    this.activeColorHandler = null;
  }
}
