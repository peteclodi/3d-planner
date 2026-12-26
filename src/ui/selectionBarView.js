import { StoreEvent } from '../domain/enums.js';
import { mustGetElement } from './domUtils.js';

/**
 * Manages the bottom-left floating inspector bar for the currently selected
 * furniture item (dimensions, rotation, color, duplicate, delete).
 */
export class SelectionBarView {
  /**
   * @param {Object} options
   * @param {import('../state/plannerStore.js').PlannerStore} options.store
   */
  constructor({ store }) {
    this.store = store;
    /** @type {Array<() => void>} */
    this.cleanups = [];
  }

  mount() {
    const bar = mustGetElement('selected-floating');
    const nameEl = mustGetElement('sel-name');
    const dimsTextEl = mustGetElement('sel-dims-text');
    const wInput = /** @type {HTMLInputElement} */ (mustGetElement('sel-w'));
    const dInput = /** @type {HTMLInputElement} */ (mustGetElement('sel-d'));
    const hInput = /** @type {HTMLInputElement} */ (mustGetElement('sel-h'));
    const angleInput = /** @type {HTMLInputElement} */ (mustGetElement('sel-angle'));
    const angleValEl = mustGetElement('sel-angle-val');
    const colorInput = /** @type {HTMLInputElement} */ (mustGetElement('sel-color'));
    const rotateBtn = mustGetElement('btn-rotate-selected');
    const duplicateBtn = mustGetElement('btn-duplicate-selected');
    const deleteBtn = mustGetElement('btn-delete-selected');

    const render = () => {
      const selected = this.store.getSelectedItem();
      if (!selected) {
        bar.hidden = true;
        return;
      }
      bar.hidden = false;
      nameEl.textContent = selected.name;
      dimsTextEl.textContent = `${selected.w}" × ${selected.d}" × ${selected.h}"`;
      wInput.value = String(selected.w);
      dInput.value = String(selected.d);
      hInput.value = String(selected.h);
      angleInput.value = String(selected.angle);
      angleValEl.textContent = `${selected.angle}°`;
      colorInput.value = selected.color;
    };

    const onDimChange = () => {
      this.store.updateSelectedDimensions(
        Number(wInput.value),
        Number(dInput.value),
        Number(hInput.value)
      );
    };
    const onAngleInput = () => {
      this.store.updateSelectedAngle(Number(angleInput.value));
    };
    const onColorInput = () => {
      this.store.updateSelectedColor(colorInput.value);
    };
    const onRotate = () => this.store.rotateSelected(90);
    const onDuplicate = () => this.store.duplicateSelected();
    const onDelete = () => this.store.deleteSelected();

    wInput.addEventListener('change', onDimChange);
    dInput.addEventListener('change', onDimChange);
    hInput.addEventListener('change', onDimChange);
    angleInput.addEventListener('input', onAngleInput);
    colorInput.addEventListener('input', onColorInput);
    rotateBtn.addEventListener('click', onRotate);
    duplicateBtn.addEventListener('click', onDuplicate);
    deleteBtn.addEventListener('click', onDelete);

    this.cleanups.push(
      () => wInput.removeEventListener('change', onDimChange),
      () => dInput.removeEventListener('change', onDimChange),
      () => hInput.removeEventListener('change', onDimChange),
      () => angleInput.removeEventListener('input', onAngleInput),
      () => colorInput.removeEventListener('input', onColorInput),
      () => rotateBtn.removeEventListener('click', onRotate),
      () => duplicateBtn.removeEventListener('click', onDuplicate),
      () => deleteBtn.removeEventListener('click', onDelete),
      this.store.subscribe(StoreEvent.SELECTION_CHANGED, render),
      this.store.subscribe(StoreEvent.FURNITURE_CHANGED, render)
    );

    render();
  }

  destroy() {
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups = [];
  }
}
