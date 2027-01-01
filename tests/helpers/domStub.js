/**
 * Minimal, strictly typed DOM stub environment for testing vanilla JS UI views
 * inside Vitest without adding external DOM dependencies.
 */

/**
 * Lightweight event object compatible with DOM listeners.
 * @param {string} type
 * @param {Record<string, unknown>} [init]
 */
export function createStubEvent(type, init = {}) {
  let defaultPrevented = false;
  return {
    type,
    ...init,
    get defaultPrevented() {
      return defaultPrevented;
    },
    preventDefault() {
      defaultPrevented = true;
    },
    stopPropagation() {},
  };
}

class StubStyleDeclaration {
  constructor() {
    this.left = '';
    this.top = '';
    this.backgroundColor = '';
    this.cursor = '';
    /** @type {Map<string, string>} */
    this.customProps = new Map();
  }

  /**
   * @param {string} name
   * @param {string} val
   */
  setProperty(name, val) {
    this.customProps.set(name, String(val));
  }

  /**
   * @param {string} name
   */
  removeProperty(name) {
    this.customProps.delete(name);
  }

  /**
   * @param {string} name
   * @returns {string}
   */
  getPropertyValue(name) {
    return this.customProps.get(name) ?? '';
  }
}

class StubClassList {
  constructor() {
    /** @type {Set<string>} */
    this.classes = new Set();
  }

  /** @param {...string} names */
  add(...names) {
    for (const name of names) {
      this.classes.add(name);
    }
  }

  /** @param {...string} names */
  remove(...names) {
    for (const name of names) {
      this.classes.delete(name);
    }
  }

  /**
   * @param {string} name
   * @param {boolean} [force]
   * @returns {boolean}
   */
  toggle(name, force) {
    const next = force !== undefined ? force : !this.classes.has(name);
    if (next) {
      this.classes.add(name);
    } else {
      this.classes.delete(name);
    }
    return next;
  }

  /**
   * @param {string} name
   * @returns {boolean}
   */
  contains(name) {
    return this.classes.has(name);
  }
}

export class StubElement {
  /**
   * @param {string} tagName
   * @param {StubDocument} ownerDoc
   */
  constructor(tagName, ownerDoc) {
    this.tagName = tagName.toUpperCase();
    this.ownerDoc = ownerDoc;
    this.id = '';
    this.hidden = false;
    this.inert = false;
    this.disabled = false;
    this.checked = false;
    this.tabIndex = 0;
    this.value = '';
    this.step = '';
    this.max = '';
    this.min = '';
    this.type = '';
    this.href = '';
    this.isConnected = true;
    /** @type {string} */
    this.textContentValue = '';
    /** @type {StubElement | null} */
    this.parentElement = null;
    /** @type {Array<StubElement | StubTextNode>} */
    this.children = [];
    /** @type {Map<string, string>} */
    this.attrs = new Map();
    /** @type {Record<string, string>} */
    this.dataset = {};
    this.style = new StubStyleDeclaration();
    /** @type {Set<number>} */
    this.capturedPointers = new Set();
    this.classList = new StubClassList();
    /** @type {Map<string, Set<(event: unknown) => void>>} */
    this.listeners = new Map();
    /** @type {DOMRect | { left: number, top: number, right: number, bottom: number, width: number, height: number }} */
    this.rect = { left: 100, top: 100, right: 320, bottom: 280, width: 220, height: 180 };
    this.focusCalls = 0;
    this.clickCalls = 0;
    /** @type {Array<{ source?: StubElement } | undefined>} */
    this.showPopoverCalls = [];
    this.hidePopoverCalls = 0;
    this.popoverOpen = false;
    this.throwOnShowPopoverWithSource = false;
  }

  get className() {
    return Array.from(this.classList.classes).join(' ');
  }

  set className(value) {
    this.classList.classes.clear();
    for (const part of String(value).split(/\s+/)) {
      if (part) {
        this.classList.classes.add(part);
      }
    }
  }

  get childNodes() {
    return this.children;
  }

  /** @returns {string} */
  get textContent() {
    if (this.children.length === 0) {
      return this.textContentValue;
    }
    return this.children.map((child) => child.textContent).join('');
  }

  set textContent(value) {
    this.children = [];
    this.textContentValue = String(value);
  }

  /**
   * @param {string} name
   * @param {string} value
   */
  setAttribute(name, value) {
    const str = String(value);
    this.attrs.set(name, str);
    if (name === 'id') {
      this.id = str;
      this.ownerDoc.elementsById.set(str, this);
    } else if (name === 'type') {
      this.type = str;
    } else if (name === 'href') {
      this.href = str;
    } else if (name === 'value') {
      this.value = str;
    } else if (name === 'min') {
      this.min = str;
    } else if (name === 'max') {
      this.max = str;
    } else if (name === 'step') {
      this.step = str;
    } else if (name === 'hidden') {
      this.hidden = true;
    } else if (name === 'tabindex') {
      this.tabIndex = Number(str);
    }
  }

  /**
   * @param {string} name
   * @returns {string | null}
   */
  getAttribute(name) {
    if (name === 'id') {
      return this.id || null;
    }
    if (name === 'href' && this.href) {
      return this.href;
    }
    return this.attrs.has(name) ? (this.attrs.get(name) ?? null) : null;
  }

  /** @param {string} name */
  removeAttribute(name) {
    this.attrs.delete(name);
    if (name === 'hidden') {
      this.hidden = false;
    }
  }

  /** @param {StubElement | StubTextNode} node */
  appendChild(node) {
    if (node instanceof StubElement) {
      node.parentElement = this;
      if (node.id) {
        this.ownerDoc.elementsById.set(node.id, node);
      }
    }
    this.children.push(node);
    return node;
  }

  /** @param {Array<StubElement | StubTextNode>} nodes */
  replaceChildren(...nodes) {
    this.children = [];
    this.textContentValue = '';
    for (const node of nodes) {
      this.appendChild(node);
    }
  }

  remove() {
    if (this.parentElement) {
      this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
      this.parentElement = null;
    }
  }

  /**
   * @param {StubElement | null} target
   * @returns {boolean}
   */
  contains(target) {
    if (!target) {
      return false;
    }
    if (target === this) {
      return true;
    }
    return this.children.some((child) => child instanceof StubElement && child.contains(target));
  }

  /**
   * @param {string} selector
   * @returns {StubElement | null}
   */
  closest(selector) {
    /** @type {StubElement | null} */
    let current = this;
    while (current) {
      if (matchesSimpleSelector(current, selector)) {
        return current;
      }
      current = current.parentElement;
    }
    return null;
  }

  /**
   * @param {string} selector
   * @returns {StubElement[]}
   */
  querySelectorAll(selector) {
    /** @type {StubElement[]} */
    const out = [];
    const selectors = selector.split(',').map((s) => s.trim());
    const walk = (/** @type {StubElement} */ node) => {
      for (const child of node.children) {
        if (!(child instanceof StubElement)) {
          continue;
        }
        if (selectors.some((sel) => matchesSimpleSelector(child, sel))) {
          out.push(child);
        }
        walk(child);
      }
    };
    walk(this);
    return out;
  }

  /**
   * @param {string} selector
   * @returns {StubElement | null}
   */
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  focus() {
    this.focusCalls += 1;
    this.ownerDoc.activeElement = this;
  }

  blur() {
    if (this.ownerDoc.activeElement === this) {
      this.ownerDoc.activeElement = null;
    }
  }

  click() {
    this.clickCalls += 1;
    this.dispatchEvent(createStubEvent('click', { target: this, currentTarget: this }));
  }

  /**
   * @param {{ source?: StubElement }} [options]
   */
  showPopover(options) {
    if (options?.source && this.throwOnShowPopoverWithSource) {
      throw new TypeError('source anchoring unsupported');
    }
    this.showPopoverCalls.push(options);
    this.popoverOpen = true;
  }

  hidePopover() {
    this.hidePopoverCalls += 1;
    this.popoverOpen = false;
  }

  /** @param {number} pointerId */
  setPointerCapture(pointerId) {
    this.capturedPointers.add(pointerId);
  }

  /** @param {number} pointerId */
  releasePointerCapture(pointerId) {
    this.capturedPointers.delete(pointerId);
  }

  /**
   * @param {number} pointerId
   * @returns {boolean}
   */
  hasPointerCapture(pointerId) {
    return this.capturedPointers.has(pointerId);
  }

  getBoundingClientRect() {
    return { ...this.rect };
  }

  /**
   * @param {string} type
   * @param {(event: unknown) => void} listener
   */
  addEventListener(type, listener) {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  /**
   * @param {string} type
   * @param {(event: unknown) => void} listener
   */
  removeEventListener(type, listener) {
    this.listeners.get(type)?.delete(listener);
  }

  /**
   * @param {Record<string, unknown> & { type: string }} event
   */
  dispatchEvent(event) {
    const target = event.target ?? this;
    /** @type {StubElement | null} */
    let current = this;
    while (current) {
      const set = current.listeners.get(event.type);
      if (set) {
        const enriched = {
          ...event,
          target,
          currentTarget: current,
        };
        for (const listener of set) {
          listener(enriched);
        }
      }
      current = current.parentElement;
    }
  }
}

export class StubTextNode {
  /** @param {string} text */
  constructor(text) {
    this.textContent = text;
  }
}

/**
 * @param {StubElement} el
 * @param {string} key
 * @param {string | undefined} expected
 * @returns {boolean}
 */
function matchesAttributeClause(el, key, expected) {
  if (key === 'hidden') {
    return el.hidden;
  }
  if (key === 'inert') {
    return el.inert;
  }
  const actual = el.getAttribute(key);
  return expected === undefined ? actual !== null : actual === expected;
}

/**
 * Matches basic compound selectors used by views and focusTrap tests.
 * @param {StubElement} el
 * @param {string} selector
 * @returns {boolean}
 */
function matchesSimpleSelector(el, selector) {
  let remaining = selector.trim();
  if (!remaining) {
    return false;
  }

  if (remaining.endsWith(':not(:disabled)')) {
    if (el.disabled) {
      return false;
    }
    remaining = remaining.slice(0, -':not(:disabled)'.length);
  }

  const tagMatch = remaining.match(/^[a-zA-Z][a-zA-Z0-9-]*/);
  if (tagMatch) {
    if (el.tagName !== tagMatch[0].toUpperCase()) {
      return false;
    }
    remaining = remaining.slice(tagMatch[0].length);
  }

  for (const classMatch of remaining.matchAll(/\.([a-zA-Z0-9_-]+)/g)) {
    if (!el.classList.contains(classMatch[1])) {
      return false;
    }
  }

  for (const attrMatch of remaining.matchAll(/\[([^\]=]+)(?:="([^"]*)")?\]/g)) {
    if (!matchesAttributeClause(el, attrMatch[1], attrMatch[2])) {
      return false;
    }
  }
  return true;
}

export class StubDocument {
  constructor() {
    /** @type {Map<string, StubElement>} */
    this.elementsById = new Map();
    /** @type {Map<string, Set<(event: unknown) => void>>} */
    this.listeners = new Map();
    /** @type {StubElement | null} */
    this.activeElement = null;
    this.title = '';
    this.body = new StubElement('body', this);
    this.documentElement = new StubElement('html', this);
  }

  /**
   * @param {string} tag
   * @returns {StubElement}
   */
  createElement(tag) {
    return new StubElement(tag, this);
  }

  /**
   * @param {string} text
   * @returns {StubTextNode}
   */
  createTextNode(text) {
    return new StubTextNode(text);
  }

  /**
   * @param {string} id
   * @param {string} [tag='div']
   * @returns {StubElement}
   */
  registerElement(id, tag = 'div') {
    const el = this.createElement(tag);
    el.setAttribute('id', id);
    this.body.appendChild(el);
    return el;
  }

  /**
   * @param {string} id
   * @returns {StubElement | null}
   */
  getElementById(id) {
    return this.elementsById.get(id) ?? null;
  }

  /**
   * @param {string} selector
   * @returns {StubElement[]}
   */
  querySelectorAll(selector) {
    return this.body.querySelectorAll(selector);
  }

  /**
   * @param {string} selector
   * @returns {StubElement | null}
   */
  querySelector(selector) {
    return this.body.querySelector(selector);
  }

  /**
   * @param {string} type
   * @param {(event: unknown) => void} listener
   */
  addEventListener(type, listener) {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  /**
   * @param {string} type
   * @param {(event: unknown) => void} listener
   */
  removeEventListener(type, listener) {
    this.listeners.get(type)?.delete(listener);
  }

  /**
   * @param {Record<string, unknown> & { type: string }} event
   */
  dispatchEvent(event) {
    const set = this.listeners.get(event.type);
    if (!set) {
      return;
    }
    for (const listener of set) {
      listener(event);
    }
  }
}

/**
 * Installs a StubDocument and matching DOM constructors onto globalThis via Vitest `vi.stubGlobal`.
 * @param {typeof import('vitest').vi} vi
 * @param {{
 *   innerWidth?: number,
 *   innerHeight?: number,
 *   matchMediaMatches?: boolean,
 *   mobileMediaMatches?: boolean,
 *   cssSupportsAnchor?: boolean,
 * }} [opts]
 */
export function installStubDom(vi, opts = {}) {
  const doc = new StubDocument();
  /** @type {Set<() => void>} */
  const compactListeners = new Set();
  /** @type {Set<() => void>} */
  const mobileListeners = new Set();
  const compactState = { matches: Boolean(opts.matchMediaMatches || opts.mobileMediaMatches) };
  const mobileState = { matches: Boolean(opts.mobileMediaMatches) };

  const matchMedia = vi.fn((/** @type {string} */ query = '') => {
    const isMobileQuery = String(query).includes('640px');
    const targetState = isMobileQuery ? mobileState : compactState;
    const targetListeners = isMobileQuery ? mobileListeners : compactListeners;
    return {
      media: query,
      get matches() {
        return targetState.matches;
      },
      addEventListener: (/** @type {string} */ _type, /** @type {() => void} */ cb) =>
        targetListeners.add(cb),
      removeEventListener: (/** @type {string} */ _type, /** @type {() => void} */ cb) =>
        targetListeners.delete(cb),
    };
  });

  /** @type {Map<string, Set<() => void>>} */
  const vvListeners = new Map();
  const visualViewport = {
    width: opts.innerWidth ?? 1280,
    height: opts.innerHeight ?? 800,
    offsetTop: 0,
    offsetLeft: 0,
    addEventListener(/** @type {string} */ type, /** @type {() => void} */ cb) {
      let set = vvListeners.get(type);
      if (!set) {
        set = new Set();
        vvListeners.set(type, set);
      }
      set.add(cb);
    },
    removeEventListener(/** @type {string} */ type, /** @type {() => void} */ cb) {
      vvListeners.get(type)?.delete(cb);
    },
    dispatchEvent(/** @type {{ type: string }} */ event) {
      const set = vvListeners.get(event.type);
      if (set) {
        for (const cb of set) {
          cb();
        }
      }
    },
  };

  const win = {
    innerWidth: opts.innerWidth ?? 1280,
    innerHeight: opts.innerHeight ?? 800,
    matchMedia,
    visualViewport,
  };

  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', win);
  vi.stubGlobal('HTMLElement', StubElement);
  vi.stubGlobal('Element', StubElement);
  vi.stubGlobal('HTMLButtonElement', StubElement);
  vi.stubGlobal('HTMLInputElement', StubElement);
  vi.stubGlobal('HTMLSelectElement', StubElement);
  vi.stubGlobal('HTMLTextAreaElement', StubElement);
  vi.stubGlobal('CSS', {
    supports: vi.fn((query) => Boolean(opts.cssSupportsAnchor && query.includes('position-area'))),
  });

  return {
    doc,
    win,
    visualViewport,
    setCompactMode(/** @type {boolean} */ matches) {
      compactState.matches = matches;
      if (!matches) {
        mobileState.matches = false;
      }
      for (const cb of compactListeners) {
        cb();
      }
      for (const cb of mobileListeners) {
        cb();
      }
    },
    setMobileMode(/** @type {boolean} */ matches) {
      mobileState.matches = matches;
      if (matches) {
        compactState.matches = true;
      }
      for (const cb of mobileListeners) {
        cb();
      }
      for (const cb of compactListeners) {
        cb();
      }
    },
  };
}
