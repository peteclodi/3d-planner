import { ClearanceRuleId, DoorSwingDirection, FurnitureType, WallId } from './enums.js';
import {
  computeCeilingHeightAtX,
  computeDoorSwingGeometry,
  computeItemBounds,
  doesRectIntersectQuarterCircle,
} from './geometryMath.js';

/**
 * @typedef {Object} ClearanceWarning
 * @property {string} ruleId
 * @property {string} itemId
 * @property {string} itemName
 * @property {string} message
 */

/**
 * @typedef {Object} ClearanceRule
 * @property {string} id
 * @property {(
 *   item: import('./furnitureCatalog.js').FurnitureItem,
 *   bounds: import('./geometryMath.js').ItemBounds,
 *   roomConfig: import('./roomConfig.js').RoomConfig
 * ) => string | null} evaluate
 */

/** @type {ClearanceRule} */
export const RadiatorClearanceRule = Object.freeze({
  id: ClearanceRuleId.RADIATOR,
  evaluate(item, bounds, roomConfig) {
    if (bounds.minZ < roomConfig.radDepth + 0.5) {
      return `${item.name} touches baseboard radiator`;
    }
    return null;
  },
});

/** @type {ClearanceRule} */
export const SlopedCeilingClearanceRule = Object.freeze({
  id: ClearanceRuleId.SLOPED_CEILING,
  evaluate(item, bounds, roomConfig) {
    if (bounds.minX < roomConfig.slopeRun) {
      const ceilAtX = computeCeilingHeightAtX(Math.max(0, bounds.minX), roomConfig);
      if (bounds.maxY > ceilAtX + 0.5) {
        return `${item.name} hits sloped ceiling`;
      }
    }
    return null;
  },
});

/** @type {ClearanceRule} */
export const EntryDoorSwingClearanceRule = Object.freeze({
  id: ClearanceRuleId.ENTRY_DOOR_SWING,
  evaluate(item, bounds, roomConfig) {
    if (roomConfig.doorSwing === DoorSwingDirection.OUTWARD) {
      return null;
    }
    const zSouth = roomConfig.length - roomConfig.doorFromSouth;
    const zNorth = zSouth - roomConfig.doorWidth;
    const swing = computeDoorSwingGeometry({
      wallSide: WallId.NORTH,
      zSouth,
      zNorth,
      hinge: roomConfig.doorHinge,
      swing: roomConfig.doorSwing,
    });
    if (
      doesRectIntersectQuarterCircle(
        bounds,
        roomConfig.width,
        swing.pivotZ,
        roomConfig.doorWidth,
        swing.startAngle,
        swing.endAngle
      )
    ) {
      return `${item.name} blocks entry door swing`;
    }
    return null;
  },
});

/** @type {ClearanceRule} */
export const ClosetDoorSwingClearanceRule = Object.freeze({
  id: ClearanceRuleId.CLOSET_DOOR_SWING,
  evaluate(item, bounds, roomConfig) {
    if (roomConfig.closetSwing === DoorSwingDirection.OUTWARD) {
      return null;
    }
    const zSouth =
      roomConfig.length - roomConfig.gbFromSouth - roomConfig.gbWidth - roomConfig.closetGapFromGB;
    const zNorth = zSouth - roomConfig.closetWidth;
    const swing = computeDoorSwingGeometry({
      wallSide: WallId.SOUTH,
      zSouth,
      zNorth,
      hinge: roomConfig.closetHinge,
      swing: roomConfig.closetSwing,
    });
    if (
      doesRectIntersectQuarterCircle(
        bounds,
        0,
        swing.pivotZ,
        roomConfig.closetWidth,
        swing.startAngle,
        swing.endAngle
      )
    ) {
      return `${item.name} blocks closet door swing`;
    }
    return null;
  },
});

/** @type {ReadonlyArray<ClearanceRule>} */
export const DEFAULT_CLEARANCE_RULES = Object.freeze([
  RadiatorClearanceRule,
  SlopedCeilingClearanceRule,
  EntryDoorSwingClearanceRule,
  ClosetDoorSwingClearanceRule,
]);

/**
 * Evaluates an extensible collection of clearance rules against furniture items.
 * Open for extension via `addRule()` without modifying existing logic (OCP).
 */
export class ClearanceEvaluator {
  /**
   * @param {ReadonlyArray<ClearanceRule>} [rules]
   */
  constructor(rules = DEFAULT_CLEARANCE_RULES) {
    /** @type {ClearanceRule[]} */
    this.rules = [...rules];
  }

  /**
   * Registers an additional clearance rule strategy.
   * @param {ClearanceRule} rule
   */
  addRule(rule) {
    this.rules.push(rule);
  }

  /**
   * Evaluates all registered rules for all non-rug furniture items.
   * @param {ReadonlyArray<import('./furnitureCatalog.js').FurnitureItem>} furnitureItems
   * @param {import('./roomConfig.js').RoomConfig} roomConfig
   * @returns {ClearanceWarning[]}
   */
  evaluateAll(furnitureItems, roomConfig) {
    /** @type {ClearanceWarning[]} */
    const warnings = [];

    for (const item of furnitureItems) {
      if (item.type === FurnitureType.RUG) {
        continue;
      }
      const bounds = computeItemBounds(item);
      for (const rule of this.rules) {
        const message = rule.evaluate(item, bounds, roomConfig);
        if (message !== null) {
          warnings.push({
            ruleId: rule.id,
            itemId: item.id,
            itemName: item.name,
            message,
          });
        }
      }
    }

    return warnings;
  }
}
