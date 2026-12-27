import { clearElement, createElement } from './domUtils.js';

/**
 * Renders or updates an accessible row of room color preset swatch buttons.
 * Reuses existing DOM nodes when the palette list is unchanged so clicks and
 * keyboard focus are never lost during concurrent blur/change updates.
 * @param {HTMLElement} container
 * @param {ReadonlyArray<string>} colors
 * @param {string} activeColor
 * @param {(hex: string) => void} onSelect
 * @param {string} [ariaPrefix='Apply room color']
 */
export function renderColorPresets(
  container,
  colors,
  activeColor,
  onSelect,
  ariaPrefix = 'Apply room color'
) {
  const normalizedColors = colors.map((hex) => hex.toLowerCase());
  const normalizedActive = (activeColor || '').trim().toLowerCase();
  const existingButtons = /** @type {HTMLButtonElement[]} */ (
    Array.from(container.querySelectorAll('button[data-preset-color]'))
  );
  const samePalette =
    existingButtons.length === normalizedColors.length &&
    existingButtons.every(
      (btn, i) => btn.getAttribute('data-preset-color') === normalizedColors[i]
    );

  if (samePalette) {
    for (let i = 0; i < existingButtons.length; i++) {
      const btn = existingButtons[i];
      const lower = normalizedColors[i];
      const isActive = normalizedActive !== '' && lower === normalizedActive;
      btn.className = isActive ? 'color-preset-swatch is-active' : 'color-preset-swatch';
      btn.setAttribute('aria-pressed', String(isActive));
    }
    return;
  }

  clearElement(container);
  for (const lower of normalizedColors) {
    const isActive = normalizedActive !== '' && lower === normalizedActive;
    const btn = createElement('button', {
      className: isActive ? 'color-preset-swatch is-active' : 'color-preset-swatch',
      attrs: {
        type: 'button',
        title: lower,
        'data-preset-color': lower,
        'aria-label': `${ariaPrefix} ${lower}`,
        'aria-pressed': String(isActive),
      },
    });
    btn.style.backgroundColor = lower;
    btn.addEventListener('click', () => onSelect(lower));
    container.appendChild(btn);
  }
}
