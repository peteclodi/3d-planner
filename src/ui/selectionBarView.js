import { DrawerLayoutPreset, StoreEvent } from '../domain/enums.js';
import { createDefaultDrawerConfig, isDrawerFurnitureType } from '../domain/furnitureCatalog.js';
import { getItemRoomClampBounds } from '../domain/geometryMath.js';
import { renderColorPresets } from './colorPresetsControl.js';
import { mustGetElement } from './domUtils.js';

const MOBILE_SELECTION_QUERY = '(max-width: 640px)';

/**
 * @param {number} step
 * @returns {string}
 */
function formatStepUnit(step) {
  return step === 1 ? '1 inch' : `${step} inches`;
}

/**
 * Manages the floating inspector bar for the currently selected furniture item
 * (compact mobile mode + expandable details body, separate Deselect vs. Delete,
 * dimensions, X/Z position, directional nudge, rotation, color, presets, drawers,
 * and `visualViewport` virtual-keyboard offset).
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
    const nudgeLeftBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-nudge-left'));
    const nudgeUpBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-nudge-up'));
    const nudgeDownBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-nudge-down'));
    const nudgeRightBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-nudge-right'));
    const angleInput = /** @type {HTMLInputElement} */ (mustGetElement('sel-angle'));
    const angleNumberInput = /** @type {HTMLInputElement} */ (mustGetElement('sel-angle-input'));
    const colorInput = /** @type {HTMLInputElement} */ (mustGetElement('sel-color'));
    const colorPresetsEl = mustGetElement('sel-color-presets');
    const drawerConfigEl = mustGetElement('sel-drawer-config');
    const drawerLayoutSelect = /** @type {HTMLSelectElement} */ (
      mustGetElement('sel-drawer-layout')
    );
    const drawerSizeSelect = /** @type {HTMLSelectElement} */ (mustGetElement('sel-drawer-size'));
    const drawerRowsInput = /** @type {HTMLInputElement} */ (mustGetElement('sel-drawer-rows'));
    const drawerColsInput = /** @type {HTMLInputElement} */ (mustGetElement('sel-drawer-cols'));
    const rotateBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-rotate-selected'));
    const duplicateBtn = /** @type {HTMLButtonElement} */ (
      mustGetElement('btn-duplicate-selected')
    );
    const deleteBtn = /** @type {HTMLButtonElement} */ (mustGetElement('btn-delete-selected'));
    const deselectBtn = document.getElementById('btn-deselect-item');
    const toggleDetailsBtn = /** @type {HTMLButtonElement | null} */ (
      document.getElementById('btn-toggle-selection-details')
    );
    const detailsBodyEl = document.getElementById('selection-details-body');

    const mobileMedia =
      typeof window.matchMedia === 'function' ? window.matchMedia(MOBILE_SELECTION_QUERY) : null;
    let isDetailsExpanded = !mobileMedia?.matches;

    const syncDetailsExpansion = () => {
      bar.classList.toggle('is-compact', !isDetailsExpanded);
      bar.classList.toggle('is-expanded', isDetailsExpanded);
      if (detailsBodyEl) {
        detailsBodyEl.hidden = !isDetailsExpanded;
      }
      if (toggleDetailsBtn) {
        toggleDetailsBtn.setAttribute('aria-expanded', String(isDetailsExpanded));
        toggleDetailsBtn.textContent = isDetailsExpanded ? 'Compact ▴' : 'Details ▾';
      }
    };

    const syncViewportKeyboardOffset = () => {
      const vv = window.visualViewport;
      if (!vv) {
        return;
      }
      const obscuredBottom = Math.max(
        0,
        Math.round((window.innerHeight || 0) - (vv.height + vv.offsetTop))
      );
      if (obscuredBottom > 0) {
        bar.style.setProperty('--vv-keyboard-offset', `${obscuredBottom}px`);
        bar.classList.add('is-keyboard-shifted');
      } else {
        bar.style.removeProperty('--vv-keyboard-offset');
        bar.classList.remove('is-keyboard-shifted');
      }
    };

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
      syncDetailsExpansion();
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
      renderColorPresets(
        colorPresetsEl,
        this.store.getRoomColorPresets(),
        selected.color,
        (hex) => this.store.updateSelectedColor(hex),
        'Apply room color'
      );

      const readOnly = this.store.isReadOnly();
      wInput.disabled = readOnly;
      dInput.disabled = readOnly;
      hInput.disabled = readOnly;
      xInput.disabled = readOnly;
      zInput.disabled = readOnly;
      nudgeLeftBtn.disabled = readOnly;
      nudgeUpBtn.disabled = readOnly;
      nudgeDownBtn.disabled = readOnly;
      nudgeRightBtn.disabled = readOnly;
      angleInput.disabled = readOnly;
      angleNumberInput.disabled = readOnly;
      colorInput.disabled = readOnly;
      rotateBtn.disabled = readOnly;
      duplicateBtn.disabled = readOnly;
      deleteBtn.disabled = readOnly;
      for (const swatch of colorPresetsEl.querySelectorAll('button')) {
        if (swatch instanceof HTMLButtonElement) {
          swatch.disabled = readOnly;
        }
      }

      if (isDrawerFurnitureType(selected.type)) {
        const dc = selected.drawerConfig ?? createDefaultDrawerConfig(selected.type);
        drawerConfigEl.hidden = false;
        drawerLayoutSelect.value = dc.layout;
        drawerSizeSelect.value = dc.sizeProfile;
        drawerRowsInput.value = String(dc.rows);
        drawerColsInput.value = String(dc.cols);
        drawerLayoutSelect.disabled = readOnly;
        drawerSizeSelect.disabled = readOnly;
        drawerRowsInput.disabled = readOnly;
        drawerColsInput.disabled =
          readOnly ||
          dc.layout === DrawerLayoutPreset.STACKED ||
          dc.layout === DrawerLayoutPreset.DOUBLE_WIDE;
      } else {
        drawerConfigEl.hidden = true;
      }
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
    const onDrawerChange = () => {
      const selected = this.store.getSelectedItem();
      if (!selected || !isDrawerFurnitureType(selected.type)) {
        return;
      }
      const nextLayout = /** @type {import('../domain/enums.js').DrawerLayoutPresetValue} */ (
        drawerLayoutSelect.value
      );
      const nextSize = /** @type {import('../domain/enums.js').DrawerSizeProfileValue} */ (
        drawerSizeSelect.value
      );
      const nextRows = Number(drawerRowsInput.value);
      const nextCols = Number(drawerColsInput.value);
      const cur = selected.drawerConfig ?? createDefaultDrawerConfig(selected.type);
      if (
        cur.layout === nextLayout &&
        cur.sizeProfile === nextSize &&
        cur.rows === nextRows &&
        cur.cols === nextCols
      ) {
        return;
      }
      this.store.updateSelectedDrawerConfig({
        layout: nextLayout,
        sizeProfile: nextSize,
        rows: nextRows,
        cols: nextCols,
      });
    };
    const onRotate = () => this.store.rotateSelected(90);
    const onDuplicate = () => this.store.duplicateSelected();
    const onDelete = () => this.store.deleteSelected();
    const onDeselect = () => this.store.selectItem(null);
    const onToggleDetails = () => {
      isDetailsExpanded = !isDetailsExpanded;
      syncDetailsExpansion();
    };
    const onMobileMediaChange = () => {
      isDetailsExpanded = !mobileMedia?.matches;
      syncDetailsExpansion();
    };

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
    drawerLayoutSelect.addEventListener('change', onDrawerChange);
    drawerSizeSelect.addEventListener('change', onDrawerChange);
    drawerRowsInput.addEventListener('change', onDrawerChange);
    drawerColsInput.addEventListener('change', onDrawerChange);
    rotateBtn.addEventListener('click', onRotate);
    duplicateBtn.addEventListener('click', onDuplicate);
    deleteBtn.addEventListener('click', onDelete);
    deselectBtn?.addEventListener('click', onDeselect);
    toggleDetailsBtn?.addEventListener('click', onToggleDetails);
    mobileMedia?.addEventListener('change', onMobileMediaChange);
    window.visualViewport?.addEventListener('resize', syncViewportKeyboardOffset);
    window.visualViewport?.addEventListener('scroll', syncViewportKeyboardOffset);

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
      () => drawerLayoutSelect.removeEventListener('change', onDrawerChange),
      () => drawerSizeSelect.removeEventListener('change', onDrawerChange),
      () => drawerRowsInput.removeEventListener('change', onDrawerChange),
      () => drawerColsInput.removeEventListener('change', onDrawerChange),
      () => rotateBtn.removeEventListener('click', onRotate),
      () => duplicateBtn.removeEventListener('click', onDuplicate),
      () => deleteBtn.removeEventListener('click', onDelete),
      () => deselectBtn?.removeEventListener('click', onDeselect),
      () => toggleDetailsBtn?.removeEventListener('click', onToggleDetails),
      () => mobileMedia?.removeEventListener('change', onMobileMediaChange),
      () => {
        window.visualViewport?.removeEventListener('resize', syncViewportKeyboardOffset);
        window.visualViewport?.removeEventListener('scroll', syncViewportKeyboardOffset);
        bar.style.removeProperty('--vv-keyboard-offset');
        bar.classList.remove('is-keyboard-shifted');
      },
      this.store.subscribe(StoreEvent.SELECTION_CHANGED, render),
      this.store.subscribe(StoreEvent.FURNITURE_CHANGED, render),
      this.store.subscribe(StoreEvent.ROOM_CHANGED, render),
      this.store.subscribe(StoreEvent.SNAP_CHANGED, syncNudgeLabels),
      this.store.subscribe(StoreEvent.READ_ONLY_CHANGED, render)
    );

    syncDetailsExpansion();
    syncViewportKeyboardOffset();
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
