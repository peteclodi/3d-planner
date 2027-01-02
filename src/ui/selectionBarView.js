import {
  ArmStyle,
  ChaiseSide,
  DrawerLayoutPreset,
  FurnitureArchetype,
  FurnitureType,
  HandleStyle,
  HeadboardStyle,
  LegStyle,
  RugPattern,
  RugShape,
  StatusTone,
  StoreEvent,
  TableTopShape,
} from '../domain/enums.js';
import {
  createDefaultDrawerConfig,
  FURNITURE_CATALOG,
  getCatalogItemByType,
  isDrawerFurnitureType,
} from '../domain/furnitureCatalog.js';
import { getItemRoomClampBounds } from '../domain/geometryMath.js';
import {
  getArchetypeForFurnitureType,
  sanitizeMaterialSlots,
  sanitizeParametricConfig,
  suggestParametricTypesForBox,
} from '../domain/parametricFurniture.js';
import { renderColorPresets } from './colorPresetsControl.js';
import { clearElement, createElement, mustGetElement } from './domUtils.js';

const MOBILE_SELECTION_QUERY = '(max-width: 640px)';

/**
 * @typedef {Object} ParametricFieldSpec
 * @property {string} id
 * @property {string} key
 * @property {string} label
 * @property {'select' | 'number' | 'checkbox' | 'color'} kind
 * @property {ReadonlyArray<{ value: string, label: string }>} [options]
 * @property {number} [min]
 * @property {number} [max]
 * @property {number} [step]
 */

/**
 * @param {number} step
 * @returns {string}
 */
function formatStepUnit(step) {
  return step === 1 ? '1 inch' : `${step} inches`;
}

/**
 * Returns the declarative parametric customizer fields for a selected item's archetype.
 * @param {import('../domain/furnitureCatalog.js').FurnitureItem} item
 * @param {import('../domain/parametricFurniture.js').ParametricConfig} cfg
 * @returns {ParametricFieldSpec[]}
 */
function getParametricFieldSpecs(item, cfg) {
  const archetype = getArchetypeForFurnitureType(item.type);
  if (archetype === FurnitureArchetype.SEATING) {
    /** @type {ParametricFieldSpec[]} */
    const fields = [
      {
        id: 'sel-param-seat-count',
        key: 'seatCount',
        label: 'Cushions',
        kind: 'number',
        min: 1,
        max: 6,
        step: 1,
      },
      {
        id: 'sel-param-arm-style',
        key: 'armStyle',
        label: 'Arm Style',
        kind: 'select',
        options: [
          { value: ArmStyle.TRACK, label: 'Track Arm' },
          { value: ArmStyle.ROLLED, label: 'Rolled Arm' },
          { value: ArmStyle.ARMLESS, label: 'Armless' },
        ],
      },
      {
        id: 'sel-param-leg-style',
        key: 'legStyle',
        label: 'Leg Style',
        kind: 'select',
        options: [
          { value: LegStyle.TAPERED, label: 'Tapered Wood' },
          { value: LegStyle.BLOCK, label: 'Block' },
          { value: LegStyle.PLINTH, label: 'Recessed Plinth' },
          { value: LegStyle.HAIRPIN, label: 'Hairpin Metal' },
        ],
      },
      {
        id: 'sel-param-tufted',
        key: 'tuftedBack',
        label: 'Tufted Back Cushions',
        kind: 'checkbox',
      },
    ];
    if (item.type === FurnitureType.L_SECTIONAL) {
      fields.unshift(
        {
          id: 'sel-param-chaise-side',
          key: 'chaiseSide',
          label: 'Chaise Side',
          kind: 'select',
          options: [
            { value: ChaiseSide.RIGHT, label: 'Right Chaise' },
            { value: ChaiseSide.LEFT, label: 'Left Chaise' },
            { value: ChaiseSide.NONE, label: 'Straight (No Chaise)' },
          ],
        },
        {
          id: 'sel-param-chaise-width',
          key: 'chaiseWidthIn',
          label: 'Chaise W (in)',
          kind: 'number',
          min: 24,
          max: 60,
          step: 1,
        },
        {
          id: 'sel-param-chaise-depth',
          key: 'chaiseDepthIn',
          label: 'Chaise D (in)',
          kind: 'number',
          min: 48,
          max: 96,
          step: 1,
        }
      );
    }
    return fields;
  }

  if (archetype === FurnitureArchetype.BED) {
    return [
      {
        id: 'sel-param-headboard-style',
        key: 'headboardStyle',
        label: 'Headboard Style',
        kind: 'select',
        options: [
          { value: HeadboardStyle.PANEL, label: 'Framed Panel' },
          { value: HeadboardStyle.SLAT, label: 'Spindle Slat' },
          { value: HeadboardStyle.TUFTED, label: 'Tufted Upholstered' },
          { value: HeadboardStyle.HOUSE_FRAME, label: 'Pitched House Roof' },
        ],
      },
      {
        id: 'sel-param-headboard-height',
        key: 'headboardHeightIn',
        label: 'Headboard H (in)',
        kind: 'number',
        min: 28,
        max: 84,
        step: 1,
      },
      {
        id: 'sel-param-footboard',
        key: 'hasFootboard',
        label: 'Include Footboard',
        kind: 'checkbox',
      },
      {
        id: 'sel-param-underbed-storage',
        key: 'underbedStorage',
        label: 'Underbed Storage Drawers',
        kind: 'checkbox',
      },
      { id: 'sel-param-bunk', key: 'isBunk', label: 'Bunk Bed Frame & Ladder', kind: 'checkbox' },
    ];
  }

  if (archetype === FurnitureArchetype.TABLE_DESK) {
    /** @type {ParametricFieldSpec[]} */
    const fields = [
      {
        id: 'sel-param-top-shape',
        key: 'topShape',
        label: 'Top Shape',
        kind: 'select',
        options: [
          { value: TableTopShape.RECTANGLE, label: 'Rectangle' },
          { value: TableTopShape.ROUND, label: 'Round' },
          { value: TableTopShape.OVAL, label: 'Oval' },
          { value: TableTopShape.L_SHAPE, label: 'L-Shape Return' },
        ],
      },
      {
        id: 'sel-param-leg-style',
        key: 'legStyle',
        label: 'Base / Legs',
        kind: 'select',
        options: [
          { value: LegStyle.TAPERED, label: 'Tapered' },
          { value: LegStyle.BLOCK, label: 'Block' },
          { value: LegStyle.TRESTLE, label: 'Trestle' },
          { value: LegStyle.PEDESTAL, label: 'Pedestal' },
          { value: LegStyle.HAIRPIN, label: 'Hairpin' },
          { value: LegStyle.PLINTH, label: 'Cabinet Plinth' },
        ],
      },
      { id: 'sel-param-lower-shelf', key: 'hasLowerShelf', label: 'Lower Shelf', kind: 'checkbox' },
      {
        id: 'sel-param-stool-overhang',
        key: 'hasStoolOverhang',
        label: 'Stool Overhang & Stools',
        kind: 'checkbox',
      },
    ];
    if (cfg.topShape === TableTopShape.L_SHAPE) {
      fields.push(
        {
          id: 'sel-param-return-side',
          key: 'returnSide',
          label: 'Return Wing',
          kind: 'select',
          options: [
            { value: ChaiseSide.RIGHT, label: 'Right Return' },
            { value: ChaiseSide.LEFT, label: 'Left Return' },
          ],
        },
        {
          id: 'sel-param-return-width',
          key: 'returnWidthIn',
          label: 'Return W (in)',
          kind: 'number',
          min: 16,
          max: 48,
          step: 1,
        }
      );
    }
    return fields;
  }

  if (archetype === FurnitureArchetype.SHELVING) {
    return [
      {
        id: 'sel-param-shelf-count',
        key: 'shelfCount',
        label: 'Shelf Tiers',
        kind: 'number',
        min: 1,
        max: 8,
        step: 1,
      },
      {
        id: 'sel-param-bay-cols',
        key: 'bayCols',
        label: 'Bay Columns',
        kind: 'number',
        min: 1,
        max: 5,
        step: 1,
      },
      { id: 'sel-param-backing', key: 'hasBacking', label: 'Closed Back Panel', kind: 'checkbox' },
      {
        id: 'sel-param-lower-doors',
        key: 'lowerDoors',
        label: 'Lower Cabinet Doors',
        kind: 'checkbox',
      },
    ];
  }

  if (archetype === FurnitureArchetype.AREA_RUG) {
    return [
      {
        id: 'sel-param-rug-shape',
        key: 'shape',
        label: 'Rug Shape',
        kind: 'select',
        options: [
          { value: RugShape.RECTANGLE, label: 'Rectangle' },
          { value: RugShape.ROUND, label: 'Round' },
          { value: RugShape.OVAL, label: 'Oval' },
          { value: RugShape.RUNNER, label: 'Hall Runner' },
        ],
      },
      {
        id: 'sel-param-rug-pattern',
        key: 'pattern',
        label: 'Rug Pattern',
        kind: 'select',
        options: [
          { value: RugPattern.BORDERED, label: 'Bordered' },
          { value: RugPattern.SOLID, label: 'Solid Pile' },
          { value: RugPattern.STRIPED, label: 'Woven Stripes' },
          { value: RugPattern.TRELLIS, label: 'Trellis Lattice' },
          { value: RugPattern.SWATCH, label: 'Material Swatch' },
        ],
      },
      {
        id: 'sel-param-rug-border',
        key: 'borderWidthIn',
        label: 'Border W (in)',
        kind: 'number',
        min: 1,
        max: 18,
        step: 0.5,
      },
      {
        id: 'sel-param-rug-secondary',
        key: 'secondaryColor',
        label: 'Pattern Color',
        kind: 'color',
      },
    ];
  }

  if (archetype === FurnitureArchetype.CASEGOODS) {
    return [
      {
        id: 'sel-param-leg-style',
        key: 'legStyle',
        label: 'Base / Legs',
        kind: 'select',
        options: [
          { value: LegStyle.PLINTH, label: 'Plinth' },
          { value: LegStyle.TAPERED, label: 'Tapered' },
          { value: LegStyle.BLOCK, label: 'Block' },
          { value: LegStyle.HAIRPIN, label: 'Hairpin' },
        ],
      },
      {
        id: 'sel-param-handle-style',
        key: 'handleStyle',
        label: 'Hardware Pulls',
        kind: 'select',
        options: [
          { value: HandleStyle.KNOB, label: 'Round Knob' },
          { value: HandleStyle.BAR, label: 'Bar Pull' },
          { value: HandleStyle.CUP, label: 'Cup Pull' },
          { value: HandleStyle.RECESSED, label: 'Recessed Slot' },
        ],
      },
      {
        id: 'sel-param-door-count',
        key: 'doorCount',
        label: 'Cabinet Doors',
        kind: 'number',
        min: 0,
        max: 6,
        step: 1,
      },
      {
        id: 'sel-param-open-shelves',
        key: 'openShelfCount',
        label: 'Open Cubbies',
        kind: 'number',
        min: 0,
        max: 6,
        step: 1,
      },
    ];
  }

  if (archetype === FurnitureArchetype.LIGHTING) {
    return [
      {
        id: 'sel-param-leg-style',
        key: 'legStyle',
        label: 'Lamp Base',
        kind: 'select',
        options: [
          { value: LegStyle.PEDESTAL, label: 'Weighted Disc' },
          { value: LegStyle.TAPERED, label: 'Wood Tripod' },
          { value: LegStyle.HAIRPIN, label: 'Slender Tripod' },
        ],
      },
    ];
  }

  return [];
}

/**
 * Manages the floating inspector bar for the currently selected furniture item
 * (compact mobile mode + expandable details body, separate Deselect vs. Delete,
 * dimensions, X/Z position, directional nudge, rotation, color, presets, drawers,
 * parametric archetype customizer, PBR surface swatch slot, scan-to-parametric promotion,
 * and `visualViewport` virtual-keyboard offset).
 */
export class SelectionBarView {
  /**
   * @param {Object} options
   * @param {import('../state/plannerStore.js').PlannerStore} options.store
   * @param {import('../state/houseStore.js').HouseStore | null} [options.houseStore]
   */
  constructor({ store, houseStore = null }) {
    this.store = store;
    this.houseStore = houseStore;
    /** @type {Array<() => void>} */
    this.cleanups = [];
    /** @type {Array<() => void>} */
    this.parametricCleanups = [];
    /** @type {string} */
    this.renderedParametricSignature = '';
    /** @type {string} */
    this.renderedPromoteItemId = '';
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
    const quickPromoteBtn = /** @type {HTMLButtonElement | null} */ (
      document.getElementById('btn-quick-promote-scan')
    );
    const promoteCardEl = document.getElementById('sel-scan-promote-card');
    const promoteSuggestionsEl = document.getElementById('sel-promote-suggestions');
    const promoteTargetSelect = /** @type {HTMLSelectElement | null} */ (
      document.getElementById('sel-promote-target-type')
    );
    const promoteConvertBtn = /** @type {HTMLButtonElement | null} */ (
      document.getElementById('btn-promote-scanned-box')
    );
    const parametricControlsEl = document.getElementById('sel-parametric-controls');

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
      if (detailsBodyEl) {
        if (readOnly) {
          detailsBodyEl.setAttribute('tabindex', '0');
          detailsBodyEl.setAttribute('role', 'region');
          detailsBodyEl.setAttribute('aria-label', 'Selected item details');
        } else {
          detailsBodyEl.removeAttribute('tabindex');
          detailsBodyEl.removeAttribute('role');
          detailsBodyEl.removeAttribute('aria-label');
        }
      }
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

      this.syncScanPromotionControls(
        selected,
        readOnly,
        quickPromoteBtn,
        promoteCardEl,
        promoteSuggestionsEl,
        promoteTargetSelect,
        promoteConvertBtn
      );
      this.syncParametricControls(selected, readOnly, parametricControlsEl);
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
    const onQuickPromote = () => {
      isDetailsExpanded = true;
      syncDetailsExpansion();
      const firstRec = promoteSuggestionsEl?.querySelector('button');
      if (firstRec instanceof HTMLElement) {
        firstRec.focus();
      } else {
        promoteTargetSelect?.focus();
      }
    };
    const onPromoteConvert = () => {
      if (!promoteTargetSelect || this.store.isReadOnly()) {
        return;
      }
      this.applyScannedBoxPromotion(
        /** @type {import('../domain/enums.js').FurnitureTypeValue} */ (promoteTargetSelect.value)
      );
    };
    const onSuggestionClick = (/** @type {MouseEvent} */ event) => {
      if (this.store.isReadOnly() || !promoteSuggestionsEl) {
        return;
      }
      const btn = event.target instanceof Element ? event.target.closest('button') : null;
      if (!btn || !promoteSuggestionsEl.contains(btn)) {
        return;
      }
      const targetType = /** @type {import('../domain/enums.js').FurnitureTypeValue | null} */ (
        btn.getAttribute('data-promote-type')
      );
      if (targetType) {
        this.applyScannedBoxPromotion(targetType);
      }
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
    quickPromoteBtn?.addEventListener('click', onQuickPromote);
    promoteConvertBtn?.addEventListener('click', onPromoteConvert);
    promoteSuggestionsEl?.addEventListener('click', onSuggestionClick);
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
      () => quickPromoteBtn?.removeEventListener('click', onQuickPromote),
      () => promoteConvertBtn?.removeEventListener('click', onPromoteConvert),
      () => promoteSuggestionsEl?.removeEventListener('click', onSuggestionClick),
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
      this.store.subscribe(StoreEvent.READ_ONLY_CHANGED, render),
      ...(this.houseStore ? [this.houseStore.subscribe(StoreEvent.MATERIALS_CHANGED, render)] : [])
    );

    syncDetailsExpansion();
    syncViewportKeyboardOffset();
    syncNudgeLabels();
    render();
  }

  /**
   * @private
   * @param {import('../domain/enums.js').FurnitureTypeValue} targetType
   */
  applyScannedBoxPromotion(targetType) {
    const entry = getCatalogItemByType(targetType);
    const promoted = this.store.promoteSelectedScannedBox(targetType, {
      name: entry?.name,
    });
    if (promoted) {
      this.store.setStatusMessage(
        `Converted scanned box to ${promoted.name} (${promoted.w}" × ${promoted.d}" × ${promoted.h}").`,
        StatusTone.INFO
      );
    }
  }

  /**
   * @private
   * @param {import('../domain/furnitureCatalog.js').FurnitureItem} selected
   * @param {boolean} readOnly
   * @param {HTMLButtonElement | null} quickPromoteBtn
   * @param {HTMLElement | null} promoteCardEl
   * @param {HTMLElement | null} promoteSuggestionsEl
   * @param {HTMLSelectElement | null} promoteTargetSelect
   * @param {HTMLButtonElement | null} promoteConvertBtn
   */
  syncScanPromotionControls(
    selected,
    readOnly,
    quickPromoteBtn,
    promoteCardEl,
    promoteSuggestionsEl,
    promoteTargetSelect,
    promoteConvertBtn
  ) {
    const isScannedBox = selected.type === FurnitureType.SCANNED_FURNITURE_BOX;
    if (quickPromoteBtn) {
      quickPromoteBtn.hidden = !isScannedBox;
      quickPromoteBtn.disabled = readOnly;
    }
    if (!promoteCardEl || !promoteSuggestionsEl || !promoteTargetSelect || !promoteConvertBtn) {
      return;
    }
    promoteCardEl.hidden = !isScannedBox;
    if (!isScannedBox) {
      this.renderedPromoteItemId = '';
      return;
    }

    const suggestions = suggestParametricTypesForBox(selected);
    const sig = `${selected.id}|${selected.w}x${selected.d}x${selected.h}`;
    if (this.renderedPromoteItemId !== sig) {
      this.renderedPromoteItemId = sig;
      clearElement(promoteSuggestionsEl);
      for (const recType of suggestions) {
        const entry = getCatalogItemByType(recType);
        const label = entry ? entry.name : recType;
        promoteSuggestionsEl.appendChild(
          createElement('button', {
            className: 'btn btn-compact btn-accent scan-promote-suggestion-btn',
            textContent: `Convert to ${label}`,
            attrs: {
              type: 'button',
              'data-promote-type': recType,
            },
          })
        );
      }

      clearElement(promoteTargetSelect);
      for (const item of FURNITURE_CATALOG) {
        promoteTargetSelect.appendChild(
          createElement('option', {
            textContent: item.name,
            attrs: { value: item.type },
          })
        );
      }
      if (suggestions[0]) {
        promoteTargetSelect.value = suggestions[0];
      }
    }

    promoteTargetSelect.disabled = readOnly;
    promoteConvertBtn.disabled = readOnly;
    for (const btn of promoteSuggestionsEl.querySelectorAll('button')) {
      if (btn instanceof HTMLButtonElement) {
        btn.disabled = readOnly;
      }
    }
  }

  /**
   * @private
   * @param {import('../domain/furnitureCatalog.js').FurnitureItem} selected
   * @param {boolean} readOnly
   * @param {HTMLElement | null} container
   */
  syncParametricControls(selected, readOnly, container) {
    if (!container) {
      return;
    }
    if (selected.type === FurnitureType.SCANNED_FURNITURE_BOX) {
      container.hidden = true;
      return;
    }
    const cfg = sanitizeParametricConfig(
      selected.parametricConfig,
      selected.type,
      selected.drawerConfig
    );
    const specs = getParametricFieldSpecs(selected, cfg);
    const materials = this.houseStore ? this.houseStore.getMaterials() : [];
    const matIdsKey = materials.map((m) => m.id).join(',');
    const structSig = `${selected.id}|${selected.type}|${cfg.topShape ?? ''}|${matIdsKey}`;

    if (this.renderedParametricSignature !== structSig) {
      this.buildParametricControlsDom(container, specs, materials);
      this.renderedParametricSignature = structSig;
    }

    container.hidden = specs.length === 0 && materials.length === 0;
    const cfgMap = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (cfg));

    for (const spec of specs) {
      const el = /** @type {HTMLInputElement | HTMLSelectElement | null} */ (
        document.getElementById(spec.id)
      );
      if (!el) {
        continue;
      }
      el.disabled = readOnly;
      const val = cfgMap[spec.key];
      if (spec.kind === 'checkbox' && el instanceof HTMLInputElement) {
        el.checked = Boolean(val);
      } else if (val !== undefined && document.activeElement !== el) {
        el.value = String(val);
      }
    }

    const matSelect = /** @type {HTMLSelectElement | null} */ (
      document.getElementById('sel-material-slot')
    );
    if (matSelect) {
      const slots = sanitizeMaterialSlots(selected.materialSlots);
      matSelect.disabled = readOnly;
      matSelect.value = slots.primaryMaterialId ?? '';
    }
  }

  /**
   * @private
   * @param {HTMLElement} container
   * @param {ReadonlyArray<ParametricFieldSpec>} specs
   * @param {ReadonlyArray<import('../domain/materialModel.js').MaterialSpec>} materials
   */
  buildParametricControlsDom(container, specs, materials) {
    this.clearParametricCleanups();
    clearElement(container);

    container.appendChild(
      createElement('h3', {
        className: 'drawer-config-heading',
        textContent: 'Parametric Style & Surface',
      })
    );

    const grid = createElement('div', { className: 'parametric-config-grid' });
    const toggles = createElement('div', { className: 'toggle-list parametric-toggles-list' });

    for (const spec of specs) {
      if (spec.kind === 'checkbox') {
        const cb = /** @type {HTMLInputElement} */ (
          createElement('input', { attrs: { type: 'checkbox', id: spec.id } })
        );
        const onChange = () => {
          this.store.updateSelectedParametricConfig({ [spec.key]: cb.checked });
        };
        cb.addEventListener('change', onChange);
        this.parametricCleanups.push(() => cb.removeEventListener('change', onChange));
        toggles.appendChild(
          createElement('label', { className: 'toggle-row', attrs: { for: spec.id } }, [
            createElement('span', { textContent: spec.label }),
            cb,
          ])
        );
      } else if (spec.kind === 'select') {
        const select = /** @type {HTMLSelectElement} */ (
          createElement(
            'select',
            { className: 'select-input', attrs: { id: spec.id } },
            (spec.options ?? []).map((opt) =>
              createElement('option', { textContent: opt.label, attrs: { value: opt.value } })
            )
          )
        );
        const onChange = () => {
          this.store.updateSelectedParametricConfig({ [spec.key]: select.value });
        };
        select.addEventListener('change', onChange);
        this.parametricCleanups.push(() => select.removeEventListener('change', onChange));
        grid.appendChild(
          createElement('label', { className: 'field-label', attrs: { for: spec.id } }, [
            spec.label,
            select,
          ])
        );
      } else if (spec.kind === 'color') {
        const input = /** @type {HTMLInputElement} */ (
          createElement('input', {
            className: 'wall-color-input',
            attrs: { type: 'color', id: spec.id, value: '#ffffff' },
          })
        );
        const onInput = () => {
          this.store.updateSelectedParametricConfig({ [spec.key]: input.value });
        };
        input.addEventListener('input', onInput);
        this.parametricCleanups.push(() => input.removeEventListener('input', onInput));
        grid.appendChild(
          createElement('label', { className: 'field-label', attrs: { for: spec.id } }, [
            spec.label,
            input,
          ])
        );
      } else {
        const input = /** @type {HTMLInputElement} */ (
          createElement('input', {
            className: 'number-input',
            attrs: {
              type: 'number',
              id: spec.id,
              min: String(spec.min ?? 0),
              max: String(spec.max ?? 180),
              step: String(spec.step ?? 1),
            },
          })
        );
        const onChange = () => {
          const parsed = Number(input.value);
          if (Number.isFinite(parsed)) {
            this.store.updateSelectedParametricConfig({ [spec.key]: parsed });
          }
        };
        input.addEventListener('change', onChange);
        this.parametricCleanups.push(() => input.removeEventListener('change', onChange));
        grid.appendChild(
          createElement('label', { className: 'field-label', attrs: { for: spec.id } }, [
            spec.label,
            input,
          ])
        );
      }
    }

    if (materials.length > 0) {
      const matSelect = /** @type {HTMLSelectElement} */ (
        createElement('select', { className: 'select-input', attrs: { id: 'sel-material-slot' } }, [
          createElement('option', { textContent: 'None (Solid Color)', attrs: { value: '' } }),
          ...materials.map((m) =>
            createElement('option', { textContent: m.name, attrs: { value: m.id } })
          ),
        ])
      );
      const onMatChange = () => {
        this.store.updateSelectedMaterialSlots({
          primaryMaterialId: matSelect.value || null,
        });
      };
      matSelect.addEventListener('change', onMatChange);
      this.parametricCleanups.push(() => matSelect.removeEventListener('change', onMatChange));
      grid.appendChild(
        createElement('label', { className: 'field-label', attrs: { for: 'sel-material-slot' } }, [
          'Surface Swatch',
          matSelect,
        ])
      );
    }

    if (grid.childNodes.length > 0) {
      container.appendChild(grid);
    }
    if (toggles.childNodes.length > 0) {
      container.appendChild(toggles);
    }
  }

  /**
   * @private
   */
  clearParametricCleanups() {
    for (const fn of this.parametricCleanups) {
      fn();
    }
    this.parametricCleanups = [];
  }

  destroy() {
    this.clearParametricCleanups();
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups = [];
    this.renderedParametricSignature = '';
    this.renderedPromoteItemId = '';
  }
}
