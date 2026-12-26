import {
  ContextTargetKind,
  DoorHinge,
  DoorId,
  DoorSwingDirection,
  WallId,
} from '../domain/enums.js';
import { DEFAULT_ROOM_CONFIG } from '../domain/roomConfig.js';
import { clearElement, createElement, mustGetElement } from './domUtils.js';

const WALL_LABELS = Object.freeze({
  [WallId.NORTH]: 'North Wall',
  [WallId.SOUTH]: 'South Wall',
  [WallId.EAST]: 'East Wall',
  [WallId.WEST]: 'West Knee Wall',
});

const DOOR_LABELS = Object.freeze({
  [DoorId.ENTRY]: 'Entry Door',
  [DoorId.CLOSET]: 'Closet Door',
});

/**
 * Safely invokes `showPopover({ source })` when supported, falling back to `showPopover()`.
 * @param {HTMLElement} popover
 * @param {HTMLElement} anchor
 */
function openPopoverAnchored(popover, anchor) {
  const api =
    /** @type {HTMLElement & { showPopover?: (options?: { source?: HTMLElement }) => void }} */ (
      popover
    );
  if (typeof api.showPopover !== 'function') {
    popover.hidden = false;
    return;
  }
  try {
    api.showPopover({ source: anchor });
  } catch {
    api.showPopover();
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
   */
  constructor({ store }) {
    this.store = store;
    /** @type {HTMLElement | null} */
    this.popoverEl = null;
    /** @type {HTMLElement | null} */
    this.anchorEl = null;
    /** @type {HTMLInputElement | null} */
    this.colorPickerEl = null;
    /** @type {((color: string) => void) | null} */
    this.activeColorHandler = null;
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

    this.colorPickerEl.addEventListener('input', onColorInput);
    this.popoverEl.addEventListener('keydown', onKeyDown);

    this.cleanups.push(
      () => this.colorPickerEl?.removeEventListener('input', onColorInput),
      () => this.popoverEl?.removeEventListener('keydown', onKeyDown)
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

    clearElement(this.popoverEl);
    this.populateMenuForTarget(this.popoverEl, target);

    if (this.popoverEl.childNodes.length === 0) {
      return;
    }

    const supportsAnchor =
      typeof CSS !== 'undefined' &&
      typeof CSS.supports === 'function' &&
      CSS.supports('anchor-name: --a');

    if (supportsAnchor) {
      this.anchorEl.style.left = `${clientX}px`;
      this.anchorEl.style.top = `${clientY}px`;
      openPopoverAnchored(this.popoverEl, this.anchorEl);
    } else {
      openPopoverAnchored(this.popoverEl, this.anchorEl);
      const rect = this.popoverEl.getBoundingClientRect();
      const left = Math.min(Math.max(8, clientX), Math.max(8, window.innerWidth - rect.width - 8));
      const top = Math.min(Math.max(8, clientY), Math.max(8, window.innerHeight - rect.height - 8));
      this.popoverEl.style.left = `${left}px`;
      this.popoverEl.style.top = `${top}px`;
    }

    const firstButton = /** @type {HTMLButtonElement | null} */ (
      this.popoverEl.querySelector('button:not(:disabled)')
    );
    firstButton?.focus();
  }

  close() {
    if (this.popoverEl) {
      closePopoverElement(this.popoverEl);
    }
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
   * @private
   * @param {HTMLElement} container
   * @param {import('../scene/dragInteractionController.js').ContextTarget} target
   */
  populateMenuForTarget(container, target) {
    if (target.kind === ContextTargetKind.FURNITURE && target.itemId) {
      this.buildFurnitureMenu(container, target.itemId);
      return;
    }
    if (target.kind === ContextTargetKind.DOOR && target.doorId) {
      this.buildDoorMenu(container, target.doorId);
      return;
    }
    if (target.kind === ContextTargetKind.WALL && target.wallId) {
      this.buildWallMenu(container, target.wallId);
      return;
    }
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
    this.store.selectItem(item.id);
    this.appendHeader(container, item.name);
    this.appendItem(container, {
      label: 'Rotate 90°',
      onSelect: () => {
        this.store.rotateFurnitureById(item.id, 90);
        this.close();
      },
    });
    this.appendItem(container, {
      label: 'Change Color…',
      swatchColor: item.color,
      onSelect: () => {
        this.triggerColorPicker(item.color, (nextColor) => {
          this.store.updateFurnitureColorById(item.id, nextColor);
        });
      },
    });
    this.appendItem(container, {
      label: 'Duplicate Item',
      onSelect: () => {
        this.store.duplicateFurnitureById(item.id);
        this.close();
      },
    });
    this.appendDivider(container);
    this.appendItem(container, {
      label: 'Remove Item',
      danger: true,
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
    const hinge = isCloset ? cfg.closetHinge : cfg.doorHinge;
    const swing = isCloset ? cfg.closetSwing : cfg.doorSwing;
    const helpers = this.store.getHelpers();

    this.appendHeader(container, DOOR_LABELS[doorId]);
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
  }

  /**
   * @private
   * @param {HTMLElement} container
   * @param {import('../domain/enums.js').WallIdValue} wallId
   */
  buildWallMenu(container, wallId) {
    const cfg = this.store.getRoomConfig();
    const helpers = this.store.getHelpers();
    const colorKey =
      wallId === WallId.NORTH
        ? 'northWallColor'
        : wallId === WallId.SOUTH
          ? 'southWallColor'
          : wallId === WallId.EAST
            ? 'eastWallColor'
            : 'westWallColor';
    const currentColor = cfg[colorKey];
    const defaultColor = DEFAULT_ROOM_CONFIG[colorKey];
    const swatch = currentColor || '#9c5a2b';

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
    this.appendDivider(container);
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
