import { clearElement, createElement, mustGetElement } from './domUtils.js';

/**
 * Projects 3D room dimension anchors onto pooled 2D overlay badges.
 * Avoids per-frame DOM creation/destruction and never uses innerHTML.
 */
export class DimensionLabelsView {
  /**
   * @param {Object} options
   * @param {import('three').Camera} options.camera
   * @param {HTMLElement} options.viewportElement
   */
  constructor({ camera, viewportElement }) {
    this.camera = camera;
    this.viewportElement = viewportElement;
    /** @type {HTMLElement | null} */
    this.container = null;
    /** @type {Array<{ anchor: import('../scene/roomBuilder.js').DimensionAnchor, el: HTMLDivElement }>} */
    this.pooledLabels = [];
    this.visible = true;
  }

  mount() {
    this.container = mustGetElement('labels-container');
    this.container.hidden = !this.visible;
  }

  /**
   * Updates the list of 3D anchors and rebuilds pooled badge elements.
   * @param {ReadonlyArray<import('../scene/roomBuilder.js').DimensionAnchor>} anchors
   */
  setAnchors(anchors) {
    if (!this.container) {
      return;
    }
    clearElement(this.container);
    this.pooledLabels = anchors.map((anchor) => {
      const el = createElement('div', {
        className: 'label-3d',
        textContent: anchor.text,
      });
      this.container?.appendChild(el);
      return { anchor, el };
    });
  }

  /**
   * Shows or hides the overlay container.
   * @param {boolean} visible
   */
  setVisible(visible) {
    this.visible = visible;
    if (this.container) {
      this.container.hidden = !visible;
    }
  }

  /**
   * Re-projects pooled badge positions for the current camera transform.
   */
  updatePositions() {
    if (!this.visible || !this.container || this.pooledLabels.length === 0) {
      return;
    }
    const width = this.viewportElement.clientWidth || window.innerWidth;
    const height = this.viewportElement.clientHeight || window.innerHeight;

    for (const { anchor, el } of this.pooledLabels) {
      const projected = anchor.pos.clone().project(this.camera);
      if (projected.z > 1) {
        el.hidden = true;
        continue;
      }
      el.hidden = false;
      const x = (projected.x * 0.5 + 0.5) * width;
      const y = (-projected.y * 0.5 + 0.5) * height;
      el.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
    }
  }

  destroy() {
    if (this.container) {
      clearElement(this.container);
    }
    this.pooledLabels = [];
    this.container = null;
  }
}
