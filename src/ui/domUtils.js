/**
 * Safe DOM manipulation utilities preventing raw HTML string injection.
 */

/**
 * Retrieves an element by ID or throws a descriptive error if missing.
 * @param {string} id
 * @returns {HTMLElement}
 */
export function mustGetElement(id) {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Required DOM element "#${id}" was not found.`);
  }
  return el;
}

/**
 * Clears all children from a DOM element safely using `replaceChildren()`.
 * @param {Element} element
 */
export function clearElement(element) {
  element.replaceChildren();
}

/**
 * Safely creates a DOM element with attributes, classes, dataset, and text/element children.
 * Never sets `innerHTML`.
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {Object} [options]
 * @param {string} [options.className]
 * @param {string} [options.textContent]
 * @param {Record<string, string>} [options.attrs]
 * @param {Record<string, string>} [options.dataset]
 * @param {Array<Node | string>} [children]
 * @returns {HTMLElementTagNameMap[K]}
 */
export function createElement(tag, options = {}, children = []) {
  const el = document.createElement(tag);
  if (options.className) {
    el.className = options.className;
  }
  if (options.textContent !== undefined) {
    el.textContent = options.textContent;
  }
  if (options.attrs) {
    for (const [key, value] of Object.entries(options.attrs)) {
      el.setAttribute(key, value);
    }
  }
  if (options.dataset) {
    for (const [key, value] of Object.entries(options.dataset)) {
      el.dataset[key] = value;
    }
  }
  for (const child of children) {
    el.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return el;
}
