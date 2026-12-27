const FOCUSABLE_SELECTOR = ['a[href]', 'button', 'input', 'select', 'textarea', '[tabindex]'].join(
  ', '
);

/**
 * Returns focusable descendants inside `container` that are currently enabled
 * and not hidden or inert.
 * @param {HTMLElement} container
 * @returns {HTMLElement[]}
 */
export function getFocusableElements(container) {
  const candidates = Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR));
  /** @type {HTMLElement[]} */
  const focusable = [];
  for (const node of candidates) {
    if (!(node instanceof HTMLElement)) {
      continue;
    }
    if (node.tabIndex < 0) {
      continue;
    }
    if (
      (node instanceof HTMLButtonElement ||
        node instanceof HTMLInputElement ||
        node instanceof HTMLSelectElement ||
        node instanceof HTMLTextAreaElement) &&
      node.disabled
    ) {
      continue;
    }
    if (node instanceof HTMLInputElement && node.type === 'hidden') {
      continue;
    }
    if (node.closest('[hidden]') || node.closest('[inert]')) {
      continue;
    }
    focusable.push(node);
  }
  return focusable;
}

/**
 * Traps Tab / Shift+Tab keyboard focus inside `container`.
 * Returns `true` when focus was wrapped or redirected inside the container.
 * @param {KeyboardEvent} event
 * @param {HTMLElement} container
 * @param {Element | null} [activeElement]
 * @returns {boolean}
 */
export function handleFocusTrapKeydown(event, container, activeElement = document.activeElement) {
  if (event.key !== 'Tab') {
    return false;
  }
  const focusable = getFocusableElements(container);
  if (focusable.length === 0) {
    event.preventDefault();
    container.focus();
    return true;
  }

  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const isInside = activeElement !== null && container.contains(activeElement);

  if (event.shiftKey) {
    if (!isInside || activeElement === first) {
      event.preventDefault();
      last.focus();
      return true;
    }
    return false;
  }

  if (!isInside || activeElement === last) {
    event.preventDefault();
    first.focus();
    return true;
  }
  return false;
}
