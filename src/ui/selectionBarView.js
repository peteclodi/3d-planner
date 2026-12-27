import { StoreEvent } from '../domain/enums.js';
import { getItemRoomClampBounds } from '../domain/geometryMath.js';
import { mustGetElement } from './domUtils.js';

/**
 * @param {number} step
 * @returns {string}
 */
function formatStepUnit(step) {
  return step === 1 ? '1 inch' : `${step} inches`;
}

/**
 * Manages the bottom-left floating inspector bar for the currently selected
 * furniture item (dimensions, X/Z position, directional nudge, rotation, color,
 * duplicate, delete).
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
    const xInput = /** @type {HTMLInputElement} */ (mustGetElement('sel-x'));
    const zInput = /** @type {HTMLInputElement} */ (mustGetElement('sel-z'));
    const nudgeStepEl = mustGetElement('sel-nudge-step');
    const nudgeLeftBtn = mustGetElement('btn-nudge-left');
    const nudgeUpBtn = mustGetElement('btn-nudge-up');
    const nudgeDownBtn = mustGetElement('btn-nudge-down');
    const nudgeRightBtn = mustGetElement('btn-nudge-right');
    const angleInput = /** @type {HTMLInputElement} */ (mustGetElement('sel-angle'));
    const angleNumberInput = /** @type {HTMLInputElement} */ (mustGetElement('sel-angle-input'));
    const colorInput = /** @type {HTMLInputElement} */ (mustGetElement('sel-color'));
    const rotateBtn = mustGetElement('btn-rotate-selected');
    const duplicateBtn = mustGetElement('btn-duplicate-selected');
    const deleteBtn = mustGetElement('btn-delete-selected');

    const syncNudgeLabels = () => {
      const step = this.store.getNudgeStepInches();
      const unit = formatStepUnit(step);
      nudgeStepEl.textContent = `${step}"`;
      nudgeLeftBtn.setAttribute('aria-label', `Move selected item left ${unit}`);
      nudgeUpBtn.setAttribute('aria-label', `Move selected item up ${unit}`);
      nudgeDownBtn.setAttribute('aria-label', `Move selected item down ${unit}`);
      nudgeRightBtn.setAttribute('aria-label', `Move selected item right ${unit}`);
      const snap = this.store.getSnapInches();
      const stepAttr = snap > 0 ? String(snap) : '0.5';
      xInput.step = stepAttr;
      zInput.step = stepAttr;
    };

    const render = () => {
      const selected = this.store.getSelectedItem();
      if (!selected) {
        bar.hidden = true;
        return;
      }
      const cfg = this.store.getRoomConfig();
      const clampBounds = getItemRoomClampBounds(selected, cfg);
      bar.hidden = false;
      nameEl.textContent = selected.name;
      dimsTextEl.textContent = `${selected.w}" × ${selected.d}" × ${selected.h}"`;
      wInput.value = String(selected.w);
      dInput.value = String(selected.d);
      hInput.value = String(selected.h);
      xInput.min = String(Number(clampBounds.minX.toFixed(1)));
      xInput.max = String(Number(clampBounds.maxX.toFixed(1)));
      zInput.min = String(Number(clampBounds.minZ.toFixed(1)));
      zInput.max = String(Number(clampBounds.maxZ.toFixed(1)));
      xInput.value = String(Number(selected.x.toFixed(1)));
      zInput.value = String(Number(selected.z.toFixed(1)));
      angleInput.value = String(selected.angle);
      if (document.activeElement !== angleNumberInput) {
        angleNumberInput.value = String(selected.angle);
      }
      colorInput.value = selected.color;
    };

    const onDimChange = () => {
      this.store.updateSelectedDimensions(
        Number(wInput.value),
        Number(dInput.value),
        Number(hInput.value)
      );
    };
    const onPosChange = () => {
      const selected = this.store.getSelectedItem();
      if (!selected) {
        return;
      }
      const nextX = Number(xInput.value);
      const nextZ = Number(zInput.value);
      if (Number.isFinite(nextX) && Number.isFinite(nextZ)) {
        this.store.updateFurniturePosition(selected.id, nextX, nextZ);
      }
      render();
    };
    const onNudgeLeft = () => this.store.nudgeSelected(-1, 0);
    const onNudgeUp = () => this.store.nudgeSelected(0, -1);
    const onNudgeDown = () => this.store.nudgeSelected(0, 1);
    const onNudgeRight = () => this.store.nudgeSelected(1, 0);
    const syncAngleInputs = () => {
      const selected = this.store.getSelectedItem();
      if (!selected) {
        return;
      }
      angleInput.value = String(selected.angle);
      angleNumberInput.value = String(selected.angle);
    };
    const onAngleInput = () => {
      const nextAngle = Number(angleInput.value);
      angleNumberInput.value = String(nextAngle);
      this.store.updateSelectedAngle(nextAngle);
    };
    const onAngleNumberInput = () => {
      const trimmed = angleNumberInput.value.trim();
      if (trimmed === '') {
        return;
      }
      const parsed = Number(trimmed);
      if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 359) {
        angleInput.value = String(parsed);
        this.store.updateSelectedAngle(parsed);
      }
    };
    const commitAngleNumberInput = () => {
      const trimmed = angleNumberInput.value.trim();
      const parsed = Number(trimmed);
      if (trimmed !== '' && Number.isFinite(parsed)) {
        this.store.updateSelectedAngle(parsed);
      }
      syncAngleInputs();
    };
    const onAngleNumberKeyDown = (/** @type {KeyboardEvent} */ event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        commitAngleNumberInput();
      } else if (event.key === 'Escape') {
        syncAngleInputs();
        angleNumberInput.blur();
      }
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
    xInput.addEventListener('change', onPosChange);
    zInput.addEventListener('change', onPosChange);
    nudgeLeftBtn.addEventListener('click', onNudgeLeft);
    nudgeUpBtn.addEventListener('click', onNudgeUp);
    nudgeDownBtn.addEventListener('click', onNudgeDown);
    nudgeRightBtn.addEventListener('click', onNudgeRight);
    angleInput.addEventListener('input', onAngleInput);
    angleNumberInput.addEventListener('input', onAngleNumberInput);
    angleNumberInput.addEventListener('change', commitAngleNumberInput);
    angleNumberInput.addEventListener('blur', commitAngleNumberInput);
    angleNumberInput.addEventListener('keydown', onAngleNumberKeyDown);
    colorInput.addEventListener('input', onColorInput);
    rotateBtn.addEventListener('click', onRotate);
    duplicateBtn.addEventListener('click', onDuplicate);
    deleteBtn.addEventListener('click', onDelete);

    this.cleanups.push(
      () => wInput.removeEventListener('change', onDimChange),
      () => dInput.removeEventListener('change', onDimChange),
      () => hInput.removeEventListener('change', onDimChange),
      () => xInput.removeEventListener('change', onPosChange),
      () => zInput.removeEventListener('change', onPosChange),
      () => nudgeLeftBtn.removeEventListener('click', onNudgeLeft),
      () => nudgeUpBtn.removeEventListener('click', onNudgeUp),
      () => nudgeDownBtn.removeEventListener('click', onNudgeDown),
      () => nudgeRightBtn.removeEventListener('click', onNudgeRight),
      () => angleInput.removeEventListener('input', onAngleInput),
      () => angleNumberInput.removeEventListener('input', onAngleNumberInput),
      () => angleNumberInput.removeEventListener('change', commitAngleNumberInput),
      () => angleNumberInput.removeEventListener('blur', commitAngleNumberInput),
      () => angleNumberInput.removeEventListener('keydown', onAngleNumberKeyDown),
      () => colorInput.removeEventListener('input', onColorInput),
      () => rotateBtn.removeEventListener('click', onRotate),
      () => duplicateBtn.removeEventListener('click', onDuplicate),
      () => deleteBtn.removeEventListener('click', onDelete),
      this.store.subscribe(StoreEvent.SELECTION_CHANGED, render),
      this.store.subscribe(StoreEvent.FURNITURE_CHANGED, render),
      this.store.subscribe(StoreEvent.ROOM_CHANGED, render),
      this.store.subscribe(StoreEvent.SNAP_CHANGED, syncNudgeLabels)
    );

    syncNudgeLabels();
    render();
  }

  destroy() {
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups = [];
  }
}
