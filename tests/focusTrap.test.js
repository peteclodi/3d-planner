import { afterEach, describe, expect, it, vi } from 'vitest';
import { getFocusableElements, handleFocusTrapKeydown } from '../src/ui/focusTrap.js';

/**
 * Lightweight HTMLElement stub compatible with `focusTrap.js` in Node test runs.
 */
class StubElement {
  /**
   * @param {{ tabIndex?: number, disabled?: boolean, type?: string, hidden?: boolean, inert?: boolean }} [opts]
   */
  constructor(opts = {}) {
    this.tabIndex = opts.tabIndex ?? 0;
    this.disabled = opts.disabled ?? false;
    this.type = opts.type ?? '';
    this.hidden = opts.hidden ?? false;
    this.inert = opts.inert ?? false;
    this.focus = vi.fn();
  }

  /**
   * @param {string} selector
   * @returns {StubElement | null}
   */
  closest(selector) {
    if (selector === '[hidden]') {
      return this.hidden ? this : null;
    }
    if (selector === '[inert]') {
      return this.inert ? this : null;
    }
    return null;
  }
}

class StubButton extends StubElement {}

class StubInput extends StubElement {}

class StubContainer {
  /**
   * @param {StubElement[]} elements
   */
  constructor(elements) {
    this.elements = elements;
    this.focus = vi.fn();
  }

  querySelectorAll() {
    return this.elements;
  }

  /**
   * @param {Element | null} el
   */
  contains(el) {
    return this.elements.includes(/** @type {StubElement} */ (/** @type {unknown} */ (el)));
  }
}

/**
 * Installs minimal DOM globals used by `instanceof` checks inside `focusTrap.js`.
 */
function installDomGlobals() {
  vi.stubGlobal('HTMLElement', StubElement);
  vi.stubGlobal('HTMLButtonElement', StubButton);
  vi.stubGlobal('HTMLInputElement', StubInput);
  vi.stubGlobal('HTMLSelectElement', class StubSelect extends StubElement {});
  vi.stubGlobal('HTMLTextAreaElement', class StubTextArea extends StubElement {});
  vi.stubGlobal('document', { activeElement: null });
}

describe('focusTrap', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('filters out disabled, hidden, inert, and negative-tabindex elements', () => {
    installDomGlobals();
    const visibleBtn = new StubButton();
    const disabledBtn = new StubButton({ disabled: true });
    const hiddenInput = new StubInput({ type: 'hidden' });
    const hiddenBranchBtn = new StubButton({ hidden: true });
    const inertBtn = new StubButton({ inert: true });
    const negTabBtn = new StubButton({ tabIndex: -1 });
    const visibleInput = new StubInput();

    const container = /** @type {unknown} */ (
      new StubContainer([
        visibleBtn,
        disabledBtn,
        hiddenInput,
        hiddenBranchBtn,
        inertBtn,
        negTabBtn,
        visibleInput,
      ])
    );

    const result = getFocusableElements(/** @type {HTMLElement} */ (container));
    expect(result).toEqual([visibleBtn, visibleInput]);
  });

  it('wraps Tab forward from last element to first and backward from first to last', () => {
    installDomGlobals();
    const first = new StubButton();
    const middle = new StubInput();
    const last = new StubButton();
    const container = /** @type {HTMLElement} */ (
      /** @type {unknown} */ (new StubContainer([first, middle, last]))
    );

    const tabForwardLast = /** @type {KeyboardEvent} */ (
      /** @type {unknown} */ ({ key: 'Tab', shiftKey: false, preventDefault: vi.fn() })
    );
    expect(
      handleFocusTrapKeydown(
        tabForwardLast,
        container,
        /** @type {Element} */ (/** @type {unknown} */ (last))
      )
    ).toBe(true);
    expect(tabForwardLast.preventDefault).toHaveBeenCalledTimes(1);
    expect(first.focus).toHaveBeenCalledTimes(1);

    const tabBackwardFirst = /** @type {KeyboardEvent} */ (
      /** @type {unknown} */ ({ key: 'Tab', shiftKey: true, preventDefault: vi.fn() })
    );
    expect(
      handleFocusTrapKeydown(
        tabBackwardFirst,
        container,
        /** @type {Element} */ (/** @type {unknown} */ (first))
      )
    ).toBe(true);
    expect(tabBackwardFirst.preventDefault).toHaveBeenCalledTimes(1);
    expect(last.focus).toHaveBeenCalledTimes(1);

    const tabMiddle = /** @type {KeyboardEvent} */ (
      /** @type {unknown} */ ({ key: 'Tab', shiftKey: false, preventDefault: vi.fn() })
    );
    expect(
      handleFocusTrapKeydown(
        tabMiddle,
        container,
        /** @type {Element} */ (/** @type {unknown} */ (middle))
      )
    ).toBe(false);
    expect(tabMiddle.preventDefault).not.toHaveBeenCalled();

    const nonTab = /** @type {KeyboardEvent} */ (
      /** @type {unknown} */ ({ key: 'Enter', shiftKey: false, preventDefault: vi.fn() })
    );
    expect(
      handleFocusTrapKeydown(
        nonTab,
        container,
        /** @type {Element} */ (/** @type {unknown} */ (last))
      )
    ).toBe(false);
  });

  it('redirects focus inside container when activeElement is outside or list is empty', () => {
    installDomGlobals();
    const first = new StubButton();
    const last = new StubButton();
    const nonEmpty = /** @type {HTMLElement} */ (
      /** @type {unknown} */ (new StubContainer([first, last]))
    );
    const outside = /** @type {Element} */ (/** @type {unknown} */ (new StubButton()));

    const tabEvent = /** @type {KeyboardEvent} */ (
      /** @type {unknown} */ ({ key: 'Tab', shiftKey: false, preventDefault: vi.fn() })
    );
    expect(handleFocusTrapKeydown(tabEvent, nonEmpty, outside)).toBe(true);
    expect(first.focus).toHaveBeenCalledTimes(1);

    const empty = /** @type {HTMLElement} */ (/** @type {unknown} */ (new StubContainer([])));
    const emptyTabEvent = /** @type {KeyboardEvent} */ (
      /** @type {unknown} */ ({ key: 'Tab', shiftKey: false, preventDefault: vi.fn() })
    );
    expect(handleFocusTrapKeydown(emptyTabEvent, empty, outside)).toBe(true);
    expect(empty.focus).toHaveBeenCalledTimes(1);
  });
});
