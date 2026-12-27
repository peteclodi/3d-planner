import { mustGetElement } from './domUtils.js';

export const THEME_STORAGE_KEY = '3d-planner-theme';

export const ThemeMode = Object.freeze({
  SYSTEM: 'system',
  LIGHT: 'light',
  DARK: 'dark',
});

/** @typedef {typeof ThemeMode[keyof typeof ThemeMode]} ThemeModeValue */

const VALID_MODES = new Set(Object.values(ThemeMode));

/**
 * Validates an arbitrary value as a ThemeModeValue, defaulting to `system`.
 * @param {unknown} value
 * @returns {ThemeModeValue}
 */
export function normalizeThemeMode(value) {
  if (typeof value === 'string' && VALID_MODES.has(/** @type {ThemeModeValue} */ (value))) {
    return /** @type {ThemeModeValue} */ (value);
  }
  return ThemeMode.SYSTEM;
}

/**
 * Reads the persisted theme mode from localStorage safely.
 * @returns {ThemeModeValue}
 */
export function readStoredThemeMode() {
  try {
    return normalizeThemeMode(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return ThemeMode.SYSTEM;
  }
}

/**
 * Applies the theme mode to `document.documentElement` (`data-theme` attribute)
 * and persists explicit user choices.
 * @param {ThemeModeValue} mode
 * @param {boolean} [persist=true]
 */
export function applyThemeMode(mode, persist = true) {
  const normalized = normalizeThemeMode(mode);
  const root = document.documentElement;
  if (normalized === ThemeMode.LIGHT || normalized === ThemeMode.DARK) {
    root.dataset.theme = normalized;
  } else {
    delete root.dataset.theme;
  }
  if (!persist) {
    return;
  }
  try {
    if (normalized === ThemeMode.SYSTEM) {
      window.localStorage.removeItem(THEME_STORAGE_KEY);
    } else {
      window.localStorage.setItem(THEME_STORAGE_KEY, normalized);
    }
  } catch {
    // Ignore storage quota/security errors in restricted browsing contexts.
  }
}

/**
 * Mounts the header theme `<select>` control (`System` / `Light` / `Dark`).
 */
export class ThemeSwitcherView {
  constructor() {
    /** @type {Array<() => void>} */
    this.cleanups = [];
  }

  mount() {
    const select = /** @type {HTMLSelectElement} */ (mustGetElement('theme-select'));
    const initial = readStoredThemeMode();
    select.value = initial;
    applyThemeMode(initial, false);

    const onChange = () => {
      applyThemeMode(normalizeThemeMode(select.value), true);
    };
    select.addEventListener('change', onChange);
    this.cleanups.push(() => select.removeEventListener('change', onChange));
  }

  destroy() {
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups = [];
  }
}
