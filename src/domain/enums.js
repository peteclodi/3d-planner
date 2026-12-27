/**
 * Frozen enum-like constants for the 3D Room Layout Planner domain.
 */

export const FurnitureType = Object.freeze({
  HOUSE_BED: 'house_bed',
  TWIN_BED: 'twin_bed',
  FULL_BED: 'full_bed',
  DRESSER_3: 'dresser_3',
  DRESSER_TALL: 'dresser_tall',
  DESK: 'desk',
  ACTIVITY_TABLE: 'activity_table',
  TOY_CHEST: 'toy_chest',
  LAMP: 'lamp',
  NIGHTSTAND: 'nightstand',
  RUG: 'rug',
  BEANBAG: 'beanbag',
});

export const CameraPreset = Object.freeze({
  PERSPECTIVE: 'perspective',
  TOP: 'top',
  DOOR: 'door',
  BOOKCASE: 'bookcase',
});

export const SidebarTab = Object.freeze({
  FURNITURE: 'furniture',
  ROOM: 'room',
  FEATURES: 'features',
});

export const ClearanceRuleId = Object.freeze({
  RADIATOR: 'radiator',
  SLOPED_CEILING: 'sloped_ceiling',
  ENTRY_DOOR_SWING: 'entry_door_swing',
  CLOSET_DOOR_SWING: 'closet_door_swing',
});

export const StoreEvent = Object.freeze({
  ROOM_CHANGED: 'room_changed',
  FURNITURE_CHANGED: 'furniture_changed',
  SELECTION_CHANGED: 'selection_changed',
  HELPERS_CHANGED: 'helpers_changed',
  SNAP_CHANGED: 'snap_changed',
  WARNINGS_CHANGED: 'warnings_changed',
  STATUS_MESSAGE: 'status_message',
});

export const StatusTone = Object.freeze({
  INFO: 'info',
  WARNING: 'warning',
  ERROR: 'error',
});

export const DoorHinge = Object.freeze({
  LEFT: 'left',
  RIGHT: 'right',
});

export const DoorSwingDirection = Object.freeze({
  INWARD: 'inward',
  OUTWARD: 'outward',
});

export const DoorId = Object.freeze({
  ENTRY: 'entry',
  CLOSET: 'closet',
});

export const WallId = Object.freeze({
  NORTH: 'north',
  SOUTH: 'south',
  EAST: 'east',
  WEST: 'west',
});

export const ContextTargetKind = Object.freeze({
  FURNITURE: 'furniture',
  DOOR: 'door',
  WALL: 'wall',
  ROOM: 'room',
});

/** @typedef {typeof FurnitureType[keyof typeof FurnitureType]} FurnitureTypeValue */
/** @typedef {typeof CameraPreset[keyof typeof CameraPreset]} CameraPresetValue */
/** @typedef {typeof SidebarTab[keyof typeof SidebarTab]} SidebarTabValue */
/** @typedef {typeof ClearanceRuleId[keyof typeof ClearanceRuleId]} ClearanceRuleIdValue */
/** @typedef {typeof StoreEvent[keyof typeof StoreEvent]} StoreEventValue */
/** @typedef {typeof StatusTone[keyof typeof StatusTone]} StatusToneValue */
/** @typedef {typeof DoorHinge[keyof typeof DoorHinge]} DoorHingeValue */
/** @typedef {typeof DoorSwingDirection[keyof typeof DoorSwingDirection]} DoorSwingDirectionValue */
/** @typedef {typeof DoorId[keyof typeof DoorId]} DoorIdValue */
/** @typedef {typeof WallId[keyof typeof WallId]} WallIdValue */
/** @typedef {typeof ContextTargetKind[keyof typeof ContextTargetKind]} ContextTargetKindValue */
