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
  QUEEN_BED: 'queen_bed',
  KING_BED: 'king_bed',
  BUNK_BED: 'bunk_bed',
  SOFA: 'sofa',
  L_SECTIONAL: 'l_sectional',
  ARMCHAIR: 'armchair',
  MEDIA_CONSOLE: 'media_console',
  DOUBLE_DRESSER: 'double_dresser',
  SIDEBOARD: 'sideboard',
  DINING_TABLE: 'dining_table',
  COFFEE_TABLE: 'coffee_table',
  KITCHEN_ISLAND: 'kitchen_island',
  L_DESK: 'l_desk',
  BOOKCASE_UNIT: 'bookcase_unit',
  CUBE_ORGANIZER: 'cube_organizer',
  CABINET_HUTCH: 'cabinet_hutch',
  SCANNED_FURNITURE_BOX: 'scanned_furniture_box',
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
  COMMENTS: 'comments',
});

export const SheetDetent = Object.freeze({
  COLLAPSED: 'collapsed',
  PEEK: 'peek',
  HALF: 'half',
  FULL: 'full',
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
  CLOCK_CHANGED: 'clock_changed',
  READ_ONLY_CHANGED: 'read_only_changed',
  HOUSE_CHANGED: 'house_changed',
  COMMENTS_CHANGED: 'comments_changed',
  MATERIALS_CHANGED: 'materials_changed',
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
  FEATURE: 'feature',
  ROOM: 'room',
});

export const FeatureId = Object.freeze({
  ENTRY_DOOR: 'entry_door',
  CLOSET_DOOR: 'closet_door',
  GLASS_BLOCK: 'glass_block',
  WEST_WINDOW: 'west_window',
  BOOKCASE: 'bookcase',
  RADIATOR: 'radiator',
  WALL_NORTH: 'wall_north',
  WALL_SOUTH: 'wall_south',
  WALL_EAST: 'wall_east',
  WALL_WEST: 'wall_west',
});

export const GlassBlockLayout = Object.freeze({
  GRID: 'grid',
  STAGGERED: 'staggered',
  BORDERED: 'bordered',
});

export const DrawerLayoutPreset = Object.freeze({
  STACKED: 'stacked',
  DOUBLE_WIDE: 'double_wide',
  SPLIT_TOP: 'split_top',
  MIXED_GRID: 'mixed_grid',
});

export const DrawerSizeProfile = Object.freeze({
  UNIFORM: 'uniform',
  GRADUATED: 'graduated',
  DEEP_BOTTOM: 'deep_bottom',
});

export const ClosetVisitor = Object.freeze({
  SULLEY: 'sulley',
  MIKE: 'mike',
});

export const ScanFeatureKind = Object.freeze({
  BASEBOARD: 'baseboard',
  DOOR: 'door',
  CLOSET_DOOR: 'closet_door',
  DOOR_TRIM: 'door_trim',
  WINDOW: 'window',
  GLASS_BLOCK_WINDOW: 'glass_block_window',
  WINDOW_TRIM: 'window_trim',
  BOOKCASE: 'bookcase',
  RADIATOR: 'radiator',
  FURNITURE_BOX: 'furniture_box',
});

export const ScanSourceMode = Object.freeze({
  ARCORE_DEPTH_FUSED: 'arcore_depth_fused',
  PHOTO_ONLY: 'photo_only',
});

export const HouseRole = Object.freeze({
  OWNER: 'owner',
  EDITOR: 'editor',
  VIEWER: 'viewer',
});

export const AuthStatus = Object.freeze({
  SIGNED_OUT: 'signed_out',
  LOADING: 'loading',
  SIGNED_IN: 'signed_in',
  ERROR: 'error',
});

export const SyncStatus = Object.freeze({
  LOCAL_ONLY: 'local_only',
  SYNCING: 'syncing',
  SYNCED: 'synced',
  OFFLINE_QUEUED: 'offline_queued',
  READ_ONLY: 'read_only',
  ERROR: 'error',
});

export const RoomType = Object.freeze({
  BEDROOM: 'bedroom',
  PRIMARY_BEDROOM: 'primary_bedroom',
  LIVING_ROOM: 'living_room',
  KITCHEN: 'kitchen',
  DINING_ROOM: 'dining_room',
  BATHROOM: 'bathroom',
  HALLWAY: 'hallway',
  OFFICE: 'office',
  CLOSET: 'closet',
  CUSTOM: 'custom',
});

export const CeilingMode = Object.freeze({
  FLAT: 'flat',
  KNEE_WALL_SLOPE: 'knee_wall_slope',
  GABLE: 'gable',
});

export const HouseViewMode = Object.freeze({
  FOCUSED_ROOM: 'focused_room',
  FLOOR_DOLLHOUSE: 'floor_dollhouse',
  HOUSE_STACK: 'house_stack',
});

export const CommentTargetKind = Object.freeze({
  POINT_3D: 'point_3d',
  FURNITURE: 'furniture',
  WALL_FEATURE: 'wall_feature',
  WALL: 'wall',
  ROOM: 'room',
});

export const CommentStatus = Object.freeze({
  OPEN: 'open',
  RESOLVED: 'resolved',
});

export const MaterialCategory = Object.freeze({
  WALL_PAINT: 'wall_paint',
  WOOD: 'wood',
  CARPET: 'carpet',
  TILE: 'tile',
  UPHOLSTERY: 'upholstery',
  TRIM: 'trim',
});

export const FlooringKind = Object.freeze({
  CARPET: 'carpet',
  HARDWOOD_PLANK: 'hardwood_plank',
  HERRINGBONE: 'herringbone',
  TILE: 'tile',
  VINYL: 'vinyl',
});

export const FurnitureArchetype = Object.freeze({
  CASEGOODS: 'casegoods',
  SEATING: 'seating',
  BED: 'bed',
  TABLE_DESK: 'table_desk',
  SHELVING: 'shelving',
  AREA_RUG: 'area_rug',
  LIGHTING: 'lighting',
  SCANNED_BOX: 'scanned_box',
});

export const ChaiseSide = Object.freeze({
  NONE: 'none',
  LEFT: 'left',
  RIGHT: 'right',
});

export const LegStyle = Object.freeze({
  PLINTH: 'plinth',
  TAPERED: 'tapered',
  HAIRPIN: 'hairpin',
  BLOCK: 'block',
  PEDESTAL: 'pedestal',
  TRESTLE: 'trestle',
});

export const HandleStyle = Object.freeze({
  BAR: 'bar',
  KNOB: 'knob',
  CUP: 'cup',
  RECESSED: 'recessed',
});

export const ArmStyle = Object.freeze({
  TRACK: 'track',
  ROLLED: 'rolled',
  ARMLESS: 'armless',
});

export const HeadboardStyle = Object.freeze({
  PANEL: 'panel',
  SLAT: 'slat',
  TUFTED: 'tufted',
  HOUSE_FRAME: 'house_frame',
});

export const TableTopShape = Object.freeze({
  RECTANGLE: 'rectangle',
  ROUND: 'round',
  OVAL: 'oval',
  L_SHAPE: 'l_shape',
});

export const RugShape = Object.freeze({
  RECTANGLE: 'rectangle',
  ROUND: 'round',
  OVAL: 'oval',
  RUNNER: 'runner',
});

export const RugPattern = Object.freeze({
  SOLID: 'solid',
  BORDERED: 'bordered',
  STRIPED: 'striped',
  TRELLIS: 'trellis',
  SWATCH: 'swatch',
});

export const DoorStyle = Object.freeze({
  SINGLE: 'single',
  DOUBLE: 'double',
  BIFOLD: 'bifold',
  POCKET: 'pocket',
  BARN: 'barn',
  ARCHWAY: 'archway',
});

export const DoorPanelStyle = Object.freeze({
  FLUSH: 'flush',
  TWO_PANEL: 'two_panel',
  FOUR_PANEL: 'four_panel',
  SIX_PANEL: 'six_panel',
  FRENCH_GRID: 'french_grid',
});

export const WindowStyle = Object.freeze({
  DOUBLE_HUNG: 'double_hung',
  CASEMENT: 'casement',
  SLIDER: 'slider',
  PICTURE: 'picture',
  BAY: 'bay',
  GLASS_BLOCK: 'glass_block',
});

export const WindowTreatment = Object.freeze({
  NONE: 'none',
  BLINDS: 'blinds',
  ROLLER_SHADE: 'roller_shade',
  CURTAINS: 'curtains',
});

export const TrimProfile = Object.freeze({
  FLAT: 'flat',
  COLONIAL: 'colonial',
  SHAKER: 'shaker',
  CROWN: 'crown',
});

export const ValanceStyle = Object.freeze({
  NONE: 'none',
  FLAT: 'flat',
  SCALLOPED: 'scalloped',
});

/** @typedef {typeof FurnitureType[keyof typeof FurnitureType]} FurnitureTypeValue */
/** @typedef {typeof CameraPreset[keyof typeof CameraPreset]} CameraPresetValue */
/** @typedef {typeof SidebarTab[keyof typeof SidebarTab]} SidebarTabValue */
/** @typedef {typeof SheetDetent[keyof typeof SheetDetent]} SheetDetentValue */
/** @typedef {typeof ClearanceRuleId[keyof typeof ClearanceRuleId]} ClearanceRuleIdValue */
/** @typedef {typeof StoreEvent[keyof typeof StoreEvent]} StoreEventValue */
/** @typedef {typeof StatusTone[keyof typeof StatusTone]} StatusToneValue */
/** @typedef {typeof DoorHinge[keyof typeof DoorHinge]} DoorHingeValue */
/** @typedef {typeof DoorSwingDirection[keyof typeof DoorSwingDirection]} DoorSwingDirectionValue */
/** @typedef {typeof DoorId[keyof typeof DoorId]} DoorIdValue */
/** @typedef {typeof WallId[keyof typeof WallId]} WallIdValue */
/** @typedef {typeof ContextTargetKind[keyof typeof ContextTargetKind]} ContextTargetKindValue */
/** @typedef {typeof FeatureId[keyof typeof FeatureId]} FeatureIdValue */
/** @typedef {typeof GlassBlockLayout[keyof typeof GlassBlockLayout]} GlassBlockLayoutValue */
/** @typedef {typeof DrawerLayoutPreset[keyof typeof DrawerLayoutPreset]} DrawerLayoutPresetValue */
/** @typedef {typeof DrawerSizeProfile[keyof typeof DrawerSizeProfile]} DrawerSizeProfileValue */
/** @typedef {typeof ClosetVisitor[keyof typeof ClosetVisitor]} ClosetVisitorValue */
/** @typedef {typeof ScanFeatureKind[keyof typeof ScanFeatureKind]} ScanFeatureKindValue */
/** @typedef {typeof ScanSourceMode[keyof typeof ScanSourceMode]} ScanSourceModeValue */
/** @typedef {typeof HouseRole[keyof typeof HouseRole]} HouseRoleValue */
/** @typedef {typeof AuthStatus[keyof typeof AuthStatus]} AuthStatusValue */
/** @typedef {typeof SyncStatus[keyof typeof SyncStatus]} SyncStatusValue */
/** @typedef {typeof RoomType[keyof typeof RoomType]} RoomTypeValue */
/** @typedef {typeof CeilingMode[keyof typeof CeilingMode]} CeilingModeValue */
/** @typedef {typeof HouseViewMode[keyof typeof HouseViewMode]} HouseViewModeValue */
/** @typedef {typeof CommentTargetKind[keyof typeof CommentTargetKind]} CommentTargetKindValue */
/** @typedef {typeof CommentStatus[keyof typeof CommentStatus]} CommentStatusValue */
/** @typedef {typeof MaterialCategory[keyof typeof MaterialCategory]} MaterialCategoryValue */
/** @typedef {typeof FlooringKind[keyof typeof FlooringKind]} FlooringKindValue */
/** @typedef {typeof FurnitureArchetype[keyof typeof FurnitureArchetype]} FurnitureArchetypeValue */
/** @typedef {typeof ChaiseSide[keyof typeof ChaiseSide]} ChaiseSideValue */
/** @typedef {typeof LegStyle[keyof typeof LegStyle]} LegStyleValue */
/** @typedef {typeof HandleStyle[keyof typeof HandleStyle]} HandleStyleValue */
/** @typedef {typeof ArmStyle[keyof typeof ArmStyle]} ArmStyleValue */
/** @typedef {typeof HeadboardStyle[keyof typeof HeadboardStyle]} HeadboardStyleValue */
/** @typedef {typeof TableTopShape[keyof typeof TableTopShape]} TableTopShapeValue */
/** @typedef {typeof RugShape[keyof typeof RugShape]} RugShapeValue */
/** @typedef {typeof RugPattern[keyof typeof RugPattern]} RugPatternValue */
/** @typedef {typeof DoorStyle[keyof typeof DoorStyle]} DoorStyleValue */
/** @typedef {typeof DoorPanelStyle[keyof typeof DoorPanelStyle]} DoorPanelStyleValue */
/** @typedef {typeof WindowStyle[keyof typeof WindowStyle]} WindowStyleValue */
/** @typedef {typeof WindowTreatment[keyof typeof WindowTreatment]} WindowTreatmentValue */
/** @typedef {typeof TrimProfile[keyof typeof TrimProfile]} TrimProfileValue */
/** @typedef {typeof ValanceStyle[keyof typeof ValanceStyle]} ValanceStyleValue */
