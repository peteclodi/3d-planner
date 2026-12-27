import { createElement } from './domUtils.js';

/**
 * Creates an accessible range slider paired with a bidirectionally synced inline
 * numeric input (commits/clamps on change/blur/Enter, reverts on Escape).
 * @param {Object} options
 * @param {import('../domain/roomConfig.js').SliderSpec} options.spec
 * @param {number} options.initialValue
 * @param {string} [options.idPrefix='slider']
 * @param {(value: number) => void} options.onChange
 * @param {() => number} options.getCurrentValue
 * @returns {{
 *   group: HTMLElement,
 *   rangeInput: HTMLInputElement,
 *   numberInput: HTMLInputElement,
 *   sync: () => void,
 *   destroy: () => void,
 * }}
 */
export function createInlineSliderControl({
  spec,
  initialValue,
  idPrefix = 'slider',
  onChange,
  getCurrentValue,
}) {
  const rangeId = `${idPrefix}-${spec.key}`;
  const numberId = `${idPrefix}-input-${spec.key}`;
  const unit = spec.unit !== undefined ? spec.unit : '"';
  const unitLabel = spec.unitLabel ?? 'inches';

  const labelEl = createElement('label', {
    className: 'slider-label',
    textContent: spec.label,
    attrs: { for: rangeId },
  });

  const numberInput = /** @type {HTMLInputElement} */ (
    createElement('input', {
      className: 'slider-number-input',
      attrs: {
        id: numberId,
        type: 'number',
        min: String(spec.min),
        max: String(spec.max),
        step: String(spec.step),
        value: String(initialValue),
        inputmode: 'decimal',
        'aria-label': `${spec.label} (${unitLabel})`,
      },
    })
  );

  const valueChildren = unit
    ? [
        numberInput,
        createElement('span', {
          className: 'slider-unit',
          textContent: unit,
          attrs: { 'aria-hidden': 'true' },
        }),
      ]
    : [numberInput];
  const valueWrap = createElement('span', { className: 'slider-value-edit' }, valueChildren);

  const rangeInput = /** @type {HTMLInputElement} */ (
    createElement('input', {
      className: 'range-input',
      attrs: {
        id: rangeId,
        type: 'range',
        min: String(spec.min),
        max: String(spec.max),
        step: String(spec.step),
        value: String(initialValue),
      },
    })
  );

  const syncFromStore = () => {
    const current = getCurrentValue();
    rangeInput.value = String(current);
    numberInput.value = String(current);
  };

  const syncPassive = () => {
    const current = getCurrentValue();
    rangeInput.value = String(current);
    if (document.activeElement !== numberInput) {
      numberInput.value = String(current);
    }
  };

  const onRangeInput = () => {
    const nextVal = Number(rangeInput.value);
    numberInput.value = String(nextVal);
    onChange(nextVal);
  };

  const onNumberInput = () => {
    const trimmed = numberInput.value.trim();
    if (trimmed === '') {
      return;
    }
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed) && parsed >= spec.min && parsed <= spec.max) {
      rangeInput.value = String(parsed);
      onChange(parsed);
    }
  };

  const commitNumberInput = () => {
    const trimmed = numberInput.value.trim();
    const parsed = Number(trimmed);
    if (trimmed !== '' && Number.isFinite(parsed)) {
      onChange(parsed);
    }
    syncFromStore();
  };

  const onNumberKeyDown = (/** @type {KeyboardEvent} */ event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commitNumberInput();
    } else if (event.key === 'Escape') {
      syncFromStore();
      numberInput.blur();
    }
  };

  rangeInput.addEventListener('input', onRangeInput);
  numberInput.addEventListener('input', onNumberInput);
  numberInput.addEventListener('change', commitNumberInput);
  numberInput.addEventListener('blur', commitNumberInput);
  numberInput.addEventListener('keydown', onNumberKeyDown);

  const group = createElement('div', { className: 'slider-group' }, [
    createElement('div', { className: 'slider-header' }, [labelEl, valueWrap]),
    rangeInput,
  ]);

  return {
    group,
    rangeInput,
    numberInput,
    sync: syncPassive,
    destroy() {
      rangeInput.removeEventListener('input', onRangeInput);
      numberInput.removeEventListener('input', onNumberInput);
      numberInput.removeEventListener('change', commitNumberInput);
      numberInput.removeEventListener('blur', commitNumberInput);
      numberInput.removeEventListener('keydown', onNumberKeyDown);
    },
  };
}
