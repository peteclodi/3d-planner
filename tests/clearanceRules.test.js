import { describe, expect, it } from 'vitest';
import { ClearanceEvaluator } from '../src/domain/clearanceRules.js';
import { ClearanceRuleId, DoorSwingDirection, FurnitureType } from '../src/domain/enums.js';
import { createFurnitureItem } from '../src/domain/furnitureCatalog.js';
import { DEFAULT_ROOM_CONFIG } from '../src/domain/roomConfig.js';

describe('ClearanceEvaluator', () => {
  it('flags furniture overlapping the north baseboard radiator', () => {
    const evaluator = new ClearanceEvaluator();
    const dresser = createFurnitureItem(
      { type: FurnitureType.DRESSER_3, name: 'Dresser', w: 34, d: 18, h: 32, color: '#ffffff' },
      { x: 60, z: 10, angle: 0 }
    );
    const warnings = evaluator.evaluateAll([dresser], DEFAULT_ROOM_CONFIG);
    expect(warnings.some((w) => w.ruleId === ClearanceRuleId.RADIATOR)).toBe(true);
  });

  it('flags tall furniture colliding with the west sloped ceiling', () => {
    const evaluator = new ClearanceEvaluator();
    const bed = createFurnitureItem(
      { type: FurnitureType.HOUSE_BED, name: 'House Bed', w: 42, d: 78, h: 72, color: '#e8b0b8' },
      { x: 24, z: 80, angle: 0 }
    );
    const warnings = evaluator.evaluateAll([bed], DEFAULT_ROOM_CONFIG);
    expect(warnings.some((w) => w.ruleId === ClearanceRuleId.SLOPED_CEILING)).toBe(true);
  });

  it('flags furniture blocking the east entry door swing zone when swinging inward only', () => {
    const evaluator = new ClearanceEvaluator();
    const chest = createFurnitureItem(
      { type: FurnitureType.TOY_CHEST, name: 'Toy Chest', w: 30, d: 16, h: 20, color: '#a7f3d0' },
      { x: 94, z: 150, angle: 0 }
    );
    const inwardWarnings = evaluator.evaluateAll([chest], DEFAULT_ROOM_CONFIG);
    expect(inwardWarnings.some((w) => w.ruleId === ClearanceRuleId.ENTRY_DOOR_SWING)).toBe(true);

    const outwardWarnings = evaluator.evaluateAll([chest], {
      ...DEFAULT_ROOM_CONFIG,
      doorSwing: DoorSwingDirection.OUTWARD,
    });
    expect(outwardWarnings.some((w) => w.ruleId === ClearanceRuleId.ENTRY_DOOR_SWING)).toBe(false);
  });

  it('exempts area rugs from all clearance warnings', () => {
    const evaluator = new ClearanceEvaluator();
    const rug = createFurnitureItem(
      { type: FurnitureType.RUG, name: 'Area Rug', w: 100, d: 160, h: 0.6, color: '#fbcfe8' },
      { x: 54, z: 84, angle: 0 }
    );
    expect(evaluator.evaluateAll([rug], DEFAULT_ROOM_CONFIG)).toEqual([]);
  });

  it('supports registering custom clearance rules via addRule (OCP)', () => {
    const evaluator = new ClearanceEvaluator([]);
    evaluator.addRule({
      id: 'max_height',
      evaluate(item) {
        return item.h > 50 ? `${item.name} is too tall` : null;
      },
    });
    const lamp = createFurnitureItem(
      { type: FurnitureType.LAMP, name: 'Lamp', w: 14, d: 14, h: 58, color: '#fff7ed' },
      { x: 54, z: 84, angle: 0 }
    );
    const warnings = evaluator.evaluateAll([lamp], DEFAULT_ROOM_CONFIG);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].ruleId).toBe('max_height');
    expect(warnings[0].message).toBe('Lamp is too tall');
  });

  it('does not false-positive at the far corner outside the entry door quarter-circle arc', () => {
    const evaluator = new ClearanceEvaluator();
    // Pivot at (108, 164), radius 30; corner cube at (78..84, 134..140) is distance > 30
    const cube = createFurnitureItem(
      { type: FurnitureType.TOY_CHEST, name: 'Corner Cube', w: 6, d: 6, h: 20, color: '#a7f3d0' },
      { x: 81, z: 137, angle: 0 }
    );
    const warnings = evaluator.evaluateAll([cube], DEFAULT_ROOM_CONFIG);
    expect(warnings.some((w) => w.ruleId === ClearanceRuleId.ENTRY_DOOR_SWING)).toBe(false);
  });

  it('flags furniture blocking the west closet door swing when swinging inward only', () => {
    const evaluator = new ClearanceEvaluator();
    // Closet pivot on west wall (x=0), inward swing covers x <= 30 near z=108..138
    const bin = createFurnitureItem(
      { type: FurnitureType.TOY_CHEST, name: 'Closet Bin', w: 16, d: 16, h: 20, color: '#a7f3d0' },
      { x: 12, z: 122, angle: 0 }
    );
    const inwardWarnings = evaluator.evaluateAll([bin], DEFAULT_ROOM_CONFIG);
    expect(inwardWarnings.some((w) => w.ruleId === ClearanceRuleId.CLOSET_DOOR_SWING)).toBe(true);

    const outwardWarnings = evaluator.evaluateAll([bin], {
      ...DEFAULT_ROOM_CONFIG,
      closetSwing: DoorSwingDirection.OUTWARD,
    });
    expect(outwardWarnings.some((w) => w.ruleId === ClearanceRuleId.CLOSET_DOOR_SWING)).toBe(false);
  });
});
