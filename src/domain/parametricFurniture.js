/**
 * Pure parametric furniture configuration, archetype sanitizers (Casegoods, Seating,
 * Beds, Tables & Desks, Shelving, Area Rugs, Lighting, Scanned Boxes), compound-OBB
 * footprint re-export, material slot sanitization, and scan `FURNITURE_BOX` -> parametric
 * promotion helpers.
 * Zero DOM, Three.js, or Firebase SDK dependencies.
 */

import {
  ArmStyle,
  ChaiseSide,
  DrawerLayoutPreset,
  DrawerSizeProfile,
  FurnitureArchetype,
  FurnitureType,
  HandleStyle,
  HeadboardStyle,
  LegStyle,
  RugPattern,
  RugShape,
  ScanFeatureKind,
  TableTopShape,
  WallId,
} from './enums.js';
import { clamp, clampItemToRoomBounds, getCompoundObbFootprints } from './geometryMath.js';

export { getCompoundObbFootprints };

export const FurnitureCategory = Object.freeze({
  BEDS: 'Beds',
  SEATING: 'Seating',
  STORAGE: 'Storage',
  TABLES_DESKS: 'Tables & Desks',
  RUGS_LIGHTING: 'Rugs & Lighting',
});

/** @typedef {typeof FurnitureCategory[keyof typeof FurnitureCategory]} FurnitureCategoryValue */

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const SAFE_ID_PATTERN = /^[A-Za-z0-9_-]{1,96}$/;
const VALID_CHAISE_SIDES = new Set(Object.values(ChaiseSide));
const VALID_LEG_STYLES = new Set(Object.values(LegStyle));
const VALID_HANDLE_STYLES = new Set(Object.values(HandleStyle));
const VALID_ARM_STYLES = new Set(Object.values(ArmStyle));
const VALID_HEADBOARD_STYLES = new Set(Object.values(HeadboardStyle));
const VALID_TABLE_SHAPES = new Set(Object.values(TableTopShape));
const VALID_RUG_SHAPES = new Set(Object.values(RugShape));
const VALID_RUG_PATTERNS = new Set(Object.values(RugPattern));
const VALID_DRAWER_LAYOUTS = new Set(Object.values(DrawerLayoutPreset));
const VALID_DRAWER_PROFILES = new Set(Object.values(DrawerSizeProfile));

/**
 * @typedef {Object} MaterialSlots
 * @property {string | null} primaryMaterialId
 * @property {string | null} accentColor
 * @property {string | null} hardwareColor
 */

/**
 * @typedef {Object} ParametricConfig
 * @property {import('./enums.js').FurnitureArchetypeValue} archetype
 * @property {import('./enums.js').LegStyleValue} [legStyle]
 * @property {number} [legHeightIn]
 * @property {import('./enums.js').HandleStyleValue} [handleStyle]
 * @property {import('./enums.js').DrawerLayoutPresetValue} [drawerLayout]
 * @property {import('./enums.js').DrawerSizeProfileValue} [drawerSizeProfile]
 * @property {number} [drawerRows]
 * @property {number} [drawerCols]
 * @property {number} [doorCount]
 * @property {number} [openShelfCount]
 * @property {number} [seatCount]
 * @property {import('./enums.js').ChaiseSideValue} [chaiseSide]
 * @property {number} [chaiseWidthIn]
 * @property {number} [chaiseDepthIn]
 * @property {import('./enums.js').ArmStyleValue} [armStyle]
 * @property {boolean} [tuftedBack]
 * @property {import('./enums.js').HeadboardStyleValue} [headboardStyle]
 * @property {number} [headboardHeightIn]
 * @property {boolean} [hasFootboard]
 * @property {boolean} [underbedStorage]
 * @property {boolean} [isBunk]
 * @property {import('./enums.js').TableTopShapeValue} [topShape]
 * @property {number} [topThicknessIn]
 * @property {boolean} [hasLowerShelf]
 * @property {boolean} [hasStoolOverhang]
 * @property {import('./enums.js').ChaiseSideValue} [returnSide]
 * @property {number} [returnWidthIn]
 * @property {number} [mainDepthIn]
 * @property {number} [shelfCount]
 * @property {number} [bayCols]
 * @property {boolean} [hasBacking]
 * @property {boolean} [lowerDoors]
 * @property {import('./enums.js').RugShapeValue} [shape]
 * @property {import('./enums.js').RugPatternValue} [pattern]
 * @property {number} [borderWidthIn]
 * @property {string} [secondaryColor]
 * @property {number} [pileHeightIn]
 * @property {string | null} [sourceScanFeatureId]
 */

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
function finiteOr(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * @template {string} T
 * @param {unknown} value
 * @param {Set<string>} allowed
 * @param {T} fallback
 * @returns {T}
 */
function enumOr(value, allowed, fallback) {
  return typeof value === 'string' && allowed.has(value) ? /** @type {T} */ (value) : fallback;
}

/**
 * @param {unknown} value
 * @param {string | null} fallback
 * @returns {string | null}
 */
function nullableHex(value, fallback = null) {
  if (typeof value === 'string' && HEX_COLOR_PATTERN.test(value.trim())) {
    return value.trim().toLowerCase();
  }
  return fallback;
}

/** @type {Readonly<Record<string, import('./enums.js').FurnitureArchetypeValue>>} */
const ARCHETYPE_BY_TYPE = Object.freeze({
  [FurnitureType.HOUSE_BED]: FurnitureArchetype.BED,
  [FurnitureType.TWIN_BED]: FurnitureArchetype.BED,
  [FurnitureType.FULL_BED]: FurnitureArchetype.BED,
  [FurnitureType.QUEEN_BED]: FurnitureArchetype.BED,
  [FurnitureType.KING_BED]: FurnitureArchetype.BED,
  [FurnitureType.BUNK_BED]: FurnitureArchetype.BED,
  [FurnitureType.SOFA]: FurnitureArchetype.SEATING,
  [FurnitureType.L_SECTIONAL]: FurnitureArchetype.SEATING,
  [FurnitureType.ARMCHAIR]: FurnitureArchetype.SEATING,
  [FurnitureType.BEANBAG]: FurnitureArchetype.SEATING,
  [FurnitureType.DRESSER_3]: FurnitureArchetype.CASEGOODS,
  [FurnitureType.DRESSER_TALL]: FurnitureArchetype.CASEGOODS,
  [FurnitureType.NIGHTSTAND]: FurnitureArchetype.CASEGOODS,
  [FurnitureType.TOY_CHEST]: FurnitureArchetype.CASEGOODS,
  [FurnitureType.MEDIA_CONSOLE]: FurnitureArchetype.CASEGOODS,
  [FurnitureType.DOUBLE_DRESSER]: FurnitureArchetype.CASEGOODS,
  [FurnitureType.SIDEBOARD]: FurnitureArchetype.CASEGOODS,
  [FurnitureType.DESK]: FurnitureArchetype.TABLE_DESK,
  [FurnitureType.ACTIVITY_TABLE]: FurnitureArchetype.TABLE_DESK,
  [FurnitureType.DINING_TABLE]: FurnitureArchetype.TABLE_DESK,
  [FurnitureType.COFFEE_TABLE]: FurnitureArchetype.TABLE_DESK,
  [FurnitureType.KITCHEN_ISLAND]: FurnitureArchetype.TABLE_DESK,
  [FurnitureType.L_DESK]: FurnitureArchetype.TABLE_DESK,
  [FurnitureType.BOOKCASE_UNIT]: FurnitureArchetype.SHELVING,
  [FurnitureType.CUBE_ORGANIZER]: FurnitureArchetype.SHELVING,
  [FurnitureType.CABINET_HUTCH]: FurnitureArchetype.SHELVING,
  [FurnitureType.RUG]: FurnitureArchetype.AREA_RUG,
  [FurnitureType.LAMP]: FurnitureArchetype.LIGHTING,
  [FurnitureType.SCANNED_FURNITURE_BOX]: FurnitureArchetype.SCANNED_BOX,
});

/**
 * Maps any `FurnitureTypeValue` to its parametric `FurnitureArchetypeValue`.
 * @param {import('./enums.js').FurnitureTypeValue | string} type
 * @returns {import('./enums.js').FurnitureArchetypeValue}
 */
export function getArchetypeForFurnitureType(type) {
  return ARCHETYPE_BY_TYPE[type] ?? FurnitureArchetype.SCANNED_BOX;
}

/**
 * Maps any `FurnitureTypeValue` to its catalog sidebar category label.
 * @param {import('./enums.js').FurnitureTypeValue | string} type
 * @returns {FurnitureCategoryValue}
 */
export function getCategoryForFurnitureType(type) {
  switch (getArchetypeForFurnitureType(type)) {
    case FurnitureArchetype.BED:
      return FurnitureCategory.BEDS;
    case FurnitureArchetype.SEATING:
      return FurnitureCategory.SEATING;
    case FurnitureArchetype.CASEGOODS:
    case FurnitureArchetype.SHELVING:
      return FurnitureCategory.STORAGE;
    case FurnitureArchetype.TABLE_DESK:
      return FurnitureCategory.TABLES_DESKS;
    case FurnitureArchetype.AREA_RUG:
    case FurnitureArchetype.LIGHTING:
    case FurnitureArchetype.SCANNED_BOX:
    default:
      return FurnitureCategory.RUGS_LIGHTING;
  }
}

/**
 * Builds default `ParametricConfig` for a given `FurnitureTypeValue`.
 * @param {import('./enums.js').FurnitureTypeValue} type
 * @returns {ParametricConfig}
 */
export function createDefaultParametricConfig(type) {
  const archetype = getArchetypeForFurnitureType(type);
  switch (archetype) {
    case FurnitureArchetype.CASEGOODS:
      return createDefaultCasegoodsConfig(type);
    case FurnitureArchetype.SEATING:
      return createDefaultSeatingConfig(type);
    case FurnitureArchetype.BED:
      return createDefaultBedConfig(type);
    case FurnitureArchetype.TABLE_DESK:
      return createDefaultTableDeskConfig(type);
    case FurnitureArchetype.SHELVING:
      return createDefaultShelvingConfig(type);
    case FurnitureArchetype.AREA_RUG:
      return {
        archetype: FurnitureArchetype.AREA_RUG,
        shape: RugShape.RECTANGLE,
        pattern: RugPattern.BORDERED,
        borderWidthIn: 4,
        secondaryColor: '#ffffff',
        pileHeightIn: 0.6,
      };
    case FurnitureArchetype.LIGHTING:
      return { archetype: FurnitureArchetype.LIGHTING, legStyle: LegStyle.PEDESTAL };
    case FurnitureArchetype.SCANNED_BOX:
    default:
      return { archetype: FurnitureArchetype.SCANNED_BOX, sourceScanFeatureId: null };
  }
}

/**
 * @param {import('./enums.js').FurnitureTypeValue} type
 * @returns {ParametricConfig}
 */
function createDefaultCasegoodsConfig(type) {
  if (type === FurnitureType.DRESSER_TALL) {
    return {
      archetype: FurnitureArchetype.CASEGOODS,
      legStyle: LegStyle.PLINTH,
      legHeightIn: 3,
      handleStyle: HandleStyle.KNOB,
      drawerLayout: DrawerLayoutPreset.STACKED,
      drawerSizeProfile: DrawerSizeProfile.GRADUATED,
      drawerRows: 5,
      drawerCols: 1,
      doorCount: 0,
      openShelfCount: 0,
    };
  }
  if (type === FurnitureType.DOUBLE_DRESSER) {
    return {
      archetype: FurnitureArchetype.CASEGOODS,
      legStyle: LegStyle.TAPERED,
      legHeightIn: 4.5,
      handleStyle: HandleStyle.BAR,
      drawerLayout: DrawerLayoutPreset.DOUBLE_WIDE,
      drawerSizeProfile: DrawerSizeProfile.UNIFORM,
      drawerRows: 3,
      drawerCols: 2,
      doorCount: 0,
      openShelfCount: 0,
    };
  }
  if (type === FurnitureType.MEDIA_CONSOLE) {
    return {
      archetype: FurnitureArchetype.CASEGOODS,
      legStyle: LegStyle.TAPERED,
      legHeightIn: 5,
      handleStyle: HandleStyle.RECESSED,
      drawerLayout: DrawerLayoutPreset.DOUBLE_WIDE,
      drawerSizeProfile: DrawerSizeProfile.UNIFORM,
      drawerRows: 2,
      drawerCols: 2,
      doorCount: 2,
      openShelfCount: 2,
    };
  }
  if (type === FurnitureType.SIDEBOARD) {
    return {
      archetype: FurnitureArchetype.CASEGOODS,
      legStyle: LegStyle.TAPERED,
      legHeightIn: 6,
      handleStyle: HandleStyle.BAR,
      drawerLayout: DrawerLayoutPreset.SPLIT_TOP,
      drawerSizeProfile: DrawerSizeProfile.UNIFORM,
      drawerRows: 2,
      drawerCols: 3,
      doorCount: 3,
      openShelfCount: 0,
    };
  }
  if (type === FurnitureType.NIGHTSTAND) {
    return {
      archetype: FurnitureArchetype.CASEGOODS,
      legStyle: LegStyle.TAPERED,
      legHeightIn: 4,
      handleStyle: HandleStyle.KNOB,
      drawerLayout: DrawerLayoutPreset.STACKED,
      drawerSizeProfile: DrawerSizeProfile.UNIFORM,
      drawerRows: 2,
      drawerCols: 1,
      doorCount: 0,
      openShelfCount: 0,
    };
  }
  return {
    archetype: FurnitureArchetype.CASEGOODS,
    legStyle: LegStyle.PLINTH,
    legHeightIn: 3,
    handleStyle: HandleStyle.KNOB,
    drawerLayout: DrawerLayoutPreset.STACKED,
    drawerSizeProfile: DrawerSizeProfile.UNIFORM,
    drawerRows: type === FurnitureType.TOY_CHEST ? 1 : 3,
    drawerCols: 1,
    doorCount: 0,
    openShelfCount: 0,
  };
}

/**
 * @param {import('./enums.js').FurnitureTypeValue} type
 * @returns {ParametricConfig}
 */
function createDefaultSeatingConfig(type) {
  if (type === FurnitureType.L_SECTIONAL) {
    return {
      archetype: FurnitureArchetype.SEATING,
      seatCount: 4,
      chaiseSide: ChaiseSide.RIGHT,
      chaiseWidthIn: 34,
      chaiseDepthIn: 68,
      armStyle: ArmStyle.TRACK,
      legStyle: LegStyle.TAPERED,
      legHeightIn: 4,
      tuftedBack: false,
    };
  }
  if (type === FurnitureType.ARMCHAIR) {
    return {
      archetype: FurnitureArchetype.SEATING,
      seatCount: 1,
      chaiseSide: ChaiseSide.NONE,
      chaiseWidthIn: 0,
      chaiseDepthIn: 0,
      armStyle: ArmStyle.ROLLED,
      legStyle: LegStyle.TAPERED,
      legHeightIn: 5,
      tuftedBack: true,
    };
  }
  return {
    archetype: FurnitureArchetype.SEATING,
    seatCount: type === FurnitureType.BEANBAG ? 1 : 3,
    chaiseSide: ChaiseSide.NONE,
    chaiseWidthIn: 0,
    chaiseDepthIn: 0,
    armStyle: type === FurnitureType.BEANBAG ? ArmStyle.ARMLESS : ArmStyle.TRACK,
    legStyle: type === FurnitureType.BEANBAG ? LegStyle.PLINTH : LegStyle.BLOCK,
    legHeightIn: type === FurnitureType.BEANBAG ? 0 : 4,
    tuftedBack: false,
  };
}

/**
 * @param {import('./enums.js').FurnitureTypeValue} type
 * @returns {ParametricConfig}
 */
function createDefaultBedConfig(type) {
  return {
    archetype: FurnitureArchetype.BED,
    headboardStyle:
      type === FurnitureType.HOUSE_BED
        ? HeadboardStyle.HOUSE_FRAME
        : type === FurnitureType.QUEEN_BED || type === FurnitureType.KING_BED
          ? HeadboardStyle.TUFTED
          : HeadboardStyle.PANEL,
    headboardHeightIn: type === FurnitureType.HOUSE_BED ? 62 : 44,
    hasFootboard: type === FurnitureType.TWIN_BED || type === FurnitureType.BUNK_BED,
    underbedStorage: false,
    isBunk: type === FurnitureType.BUNK_BED,
    legStyle: LegStyle.BLOCK,
  };
}

/**
 * @param {import('./enums.js').FurnitureTypeValue} type
 * @returns {ParametricConfig}
 */
function createDefaultTableDeskConfig(type) {
  if (type === FurnitureType.L_DESK) {
    return {
      archetype: FurnitureArchetype.TABLE_DESK,
      topShape: TableTopShape.L_SHAPE,
      topThicknessIn: 1.5,
      legStyle: LegStyle.BLOCK,
      hasLowerShelf: false,
      hasStoolOverhang: false,
      returnSide: ChaiseSide.RIGHT,
      returnWidthIn: 24,
      mainDepthIn: 24,
    };
  }
  if (type === FurnitureType.KITCHEN_ISLAND) {
    return {
      archetype: FurnitureArchetype.TABLE_DESK,
      topShape: TableTopShape.RECTANGLE,
      topThicknessIn: 2,
      legStyle: LegStyle.PLINTH,
      hasLowerShelf: true,
      hasStoolOverhang: true,
    };
  }
  return {
    archetype: FurnitureArchetype.TABLE_DESK,
    topShape: TableTopShape.RECTANGLE,
    topThicknessIn: 1.5,
    legStyle:
      type === FurnitureType.DINING_TABLE
        ? LegStyle.TRESTLE
        : type === FurnitureType.COFFEE_TABLE
          ? LegStyle.HAIRPIN
          : LegStyle.TAPERED,
    hasLowerShelf: type === FurnitureType.COFFEE_TABLE,
    hasStoolOverhang: false,
  };
}

/**
 * @param {import('./enums.js').FurnitureTypeValue} type
 * @returns {ParametricConfig}
 */
function createDefaultShelvingConfig(type) {
  if (type === FurnitureType.CUBE_ORGANIZER) {
    return {
      archetype: FurnitureArchetype.SHELVING,
      shelfCount: 3,
      bayCols: 3,
      hasBacking: false,
      lowerDoors: false,
      legStyle: LegStyle.PLINTH,
    };
  }
  if (type === FurnitureType.CABINET_HUTCH) {
    return {
      archetype: FurnitureArchetype.SHELVING,
      shelfCount: 3,
      bayCols: 2,
      hasBacking: true,
      lowerDoors: true,
      legStyle: LegStyle.PLINTH,
    };
  }
  return {
    archetype: FurnitureArchetype.SHELVING,
    shelfCount: 5,
    bayCols: 1,
    hasBacking: true,
    lowerDoors: false,
    legStyle: LegStyle.PLINTH,
  };
}

/**
 * Reconciles casegoods drawer column count against the active `DrawerLayoutPreset`.
 * @param {import('./enums.js').DrawerLayoutPresetValue} layout
 * @param {number} rawCols
 * @returns {number}
 */
function normalizeCasegoodsCols(layout, rawCols) {
  const cols = Math.round(clamp(rawCols, 1, 4));
  if (layout === DrawerLayoutPreset.STACKED) {
    return 1;
  }
  if (layout === DrawerLayoutPreset.DOUBLE_WIDE) {
    return 2;
  }
  if (layout === DrawerLayoutPreset.SPLIT_TOP) {
    return Math.max(2, cols);
  }
  return cols;
}

/**
 * @param {unknown} raw
 * @param {number} fallback
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function boundedInt(raw, fallback, min, max) {
  return Math.round(clamp(finiteOr(raw, fallback), min, max));
}

/**
 * @param {Record<string, unknown>} src
 * @param {ParametricConfig} defaults
 * @param {import('./furnitureCatalog.js').DrawerConfig | undefined} legacyDrawerConfig
 * @returns {{ drawerLayout: import('./enums.js').DrawerLayoutPresetValue, drawerSizeProfile: import('./enums.js').DrawerSizeProfileValue, drawerRows: number, drawerCols: number }}
 */
function sanitizeCasegoodsDrawers(src, defaults, legacyDrawerConfig) {
  const drawerLayout = enumOr(
    src.drawerLayout ?? legacyDrawerConfig?.layout,
    VALID_DRAWER_LAYOUTS,
    defaults.drawerLayout ?? DrawerLayoutPreset.STACKED
  );
  const drawerSizeProfile = enumOr(
    src.drawerSizeProfile ?? legacyDrawerConfig?.sizeProfile,
    VALID_DRAWER_PROFILES,
    defaults.drawerSizeProfile ?? DrawerSizeProfile.UNIFORM
  );
  const drawerRows = boundedInt(
    src.drawerRows ?? legacyDrawerConfig?.rows,
    defaults.drawerRows ?? 3,
    1,
    8
  );
  const drawerCols = normalizeCasegoodsCols(
    drawerLayout,
    finiteOr(src.drawerCols ?? legacyDrawerConfig?.cols, defaults.drawerCols ?? 1)
  );
  return { drawerLayout, drawerSizeProfile, drawerRows, drawerCols };
}

/**
 * @param {Record<string, unknown>} src
 * @param {ParametricConfig} defaults
 * @param {import('./furnitureCatalog.js').DrawerConfig | undefined} legacyDrawerConfig
 * @returns {ParametricConfig}
 */
function sanitizeCasegoodsConfig(src, defaults, legacyDrawerConfig) {
  const drawers = sanitizeCasegoodsDrawers(src, defaults, legacyDrawerConfig);
  return {
    archetype: FurnitureArchetype.CASEGOODS,
    legStyle: enumOr(src.legStyle, VALID_LEG_STYLES, defaults.legStyle ?? LegStyle.PLINTH),
    legHeightIn:
      Math.round(clamp(finiteOr(src.legHeightIn, defaults.legHeightIn ?? 3), 0, 12) * 10) / 10,
    handleStyle: enumOr(
      src.handleStyle,
      VALID_HANDLE_STYLES,
      defaults.handleStyle ?? HandleStyle.KNOB
    ),
    ...drawers,
    doorCount: boundedInt(src.doorCount, defaults.doorCount ?? 0, 0, 6),
    openShelfCount: boundedInt(src.openShelfCount, defaults.openShelfCount ?? 0, 0, 6),
  };
}

/**
 * @param {Record<string, unknown>} src
 * @param {ParametricConfig} defaults
 * @returns {ParametricConfig}
 */
function sanitizeSeatingConfig(src, defaults) {
  const chaiseSide = enumOr(
    src.chaiseSide,
    VALID_CHAISE_SIDES,
    defaults.chaiseSide ?? ChaiseSide.NONE
  );
  return {
    archetype: FurnitureArchetype.SEATING,
    seatCount: Math.round(clamp(finiteOr(src.seatCount, defaults.seatCount ?? 3), 1, 6)),
    chaiseSide,
    chaiseWidthIn:
      chaiseSide === ChaiseSide.NONE
        ? 0
        : Math.round(clamp(finiteOr(src.chaiseWidthIn, defaults.chaiseWidthIn || 34), 24, 60)),
    chaiseDepthIn:
      chaiseSide === ChaiseSide.NONE
        ? 0
        : Math.round(clamp(finiteOr(src.chaiseDepthIn, defaults.chaiseDepthIn || 68), 48, 96)),
    armStyle: enumOr(src.armStyle, VALID_ARM_STYLES, defaults.armStyle ?? ArmStyle.TRACK),
    legStyle: enumOr(src.legStyle, VALID_LEG_STYLES, defaults.legStyle ?? LegStyle.TAPERED),
    legHeightIn:
      Math.round(clamp(finiteOr(src.legHeightIn, defaults.legHeightIn ?? 4), 0, 12) * 10) / 10,
    tuftedBack: typeof src.tuftedBack === 'boolean' ? src.tuftedBack : Boolean(defaults.tuftedBack),
  };
}

/**
 * @param {Record<string, unknown>} src
 * @param {ParametricConfig} defaults
 * @returns {ParametricConfig}
 */
function sanitizeBedConfig(src, defaults) {
  return {
    archetype: FurnitureArchetype.BED,
    headboardStyle: enumOr(
      src.headboardStyle,
      VALID_HEADBOARD_STYLES,
      defaults.headboardStyle ?? HeadboardStyle.PANEL
    ),
    headboardHeightIn: Math.round(
      clamp(finiteOr(src.headboardHeightIn, defaults.headboardHeightIn ?? 44), 28, 84)
    ),
    hasFootboard:
      typeof src.hasFootboard === 'boolean' ? src.hasFootboard : Boolean(defaults.hasFootboard),
    underbedStorage:
      typeof src.underbedStorage === 'boolean'
        ? src.underbedStorage
        : Boolean(defaults.underbedStorage),
    isBunk: typeof src.isBunk === 'boolean' ? src.isBunk : Boolean(defaults.isBunk),
    legStyle: enumOr(src.legStyle, VALID_LEG_STYLES, defaults.legStyle ?? LegStyle.BLOCK),
  };
}

/**
 * @param {Record<string, unknown>} src
 * @param {ParametricConfig} defaults
 * @returns {ParametricConfig}
 */
function sanitizeTableDeskConfig(src, defaults) {
  const topShape = enumOr(
    src.topShape,
    VALID_TABLE_SHAPES,
    defaults.topShape ?? TableTopShape.RECTANGLE
  );
  /** @type {ParametricConfig} */
  const out = {
    archetype: FurnitureArchetype.TABLE_DESK,
    topShape,
    topThicknessIn:
      Math.round(
        clamp(finiteOr(src.topThicknessIn, defaults.topThicknessIn ?? 1.5), 0.75, 4) * 100
      ) / 100,
    legStyle: enumOr(src.legStyle, VALID_LEG_STYLES, defaults.legStyle ?? LegStyle.TAPERED),
    hasLowerShelf:
      typeof src.hasLowerShelf === 'boolean' ? src.hasLowerShelf : Boolean(defaults.hasLowerShelf),
    hasStoolOverhang:
      typeof src.hasStoolOverhang === 'boolean'
        ? src.hasStoolOverhang
        : Boolean(defaults.hasStoolOverhang),
  };
  if (topShape === TableTopShape.L_SHAPE) {
    const rawSide = src.returnSide ?? src.chaiseSide;
    out.returnSide = rawSide === ChaiseSide.LEFT ? ChaiseSide.LEFT : ChaiseSide.RIGHT;
    out.returnWidthIn = Math.round(
      clamp(finiteOr(src.returnWidthIn, defaults.returnWidthIn ?? 24), 16, 48)
    );
    out.mainDepthIn = Math.round(
      clamp(finiteOr(src.mainDepthIn, defaults.mainDepthIn ?? 24), 16, 36)
    );
  }
  return out;
}

/**
 * @param {Record<string, unknown>} src
 * @param {ParametricConfig} defaults
 * @returns {ParametricConfig}
 */
function sanitizeShelvingConfig(src, defaults) {
  return {
    archetype: FurnitureArchetype.SHELVING,
    shelfCount: Math.round(clamp(finiteOr(src.shelfCount, defaults.shelfCount ?? 5), 1, 8)),
    bayCols: Math.round(clamp(finiteOr(src.bayCols, defaults.bayCols ?? 1), 1, 5)),
    hasBacking: typeof src.hasBacking === 'boolean' ? src.hasBacking : Boolean(defaults.hasBacking),
    lowerDoors: typeof src.lowerDoors === 'boolean' ? src.lowerDoors : Boolean(defaults.lowerDoors),
    legStyle: enumOr(src.legStyle, VALID_LEG_STYLES, defaults.legStyle ?? LegStyle.PLINTH),
  };
}

/**
 * @param {Record<string, unknown>} src
 * @param {ParametricConfig} defaults
 * @returns {ParametricConfig}
 */
function sanitizeAreaRugConfig(src, defaults) {
  return {
    archetype: FurnitureArchetype.AREA_RUG,
    shape: enumOr(src.shape, VALID_RUG_SHAPES, defaults.shape ?? RugShape.RECTANGLE),
    pattern: enumOr(src.pattern, VALID_RUG_PATTERNS, defaults.pattern ?? RugPattern.BORDERED),
    borderWidthIn:
      Math.round(clamp(finiteOr(src.borderWidthIn, defaults.borderWidthIn ?? 4), 1, 18) * 10) / 10,
    secondaryColor:
      nullableHex(src.secondaryColor, defaults.secondaryColor ?? '#ffffff') ?? '#ffffff',
    pileHeightIn:
      Math.round(clamp(finiteOr(src.pileHeightIn, defaults.pileHeightIn ?? 0.6), 0.4, 2.5) * 10) /
      10,
  };
}

/**
 * Sanitizes any untrusted `parametricConfig` payload for `type`, syncing backward-compatible
 * `legacyDrawerConfig` fields on casegoods.
 * @param {unknown} raw
 * @param {import('./enums.js').FurnitureTypeValue} type
 * @param {import('./furnitureCatalog.js').DrawerConfig} [legacyDrawerConfig]
 * @returns {ParametricConfig}
 */
export function sanitizeParametricConfig(raw, type, legacyDrawerConfig) {
  const defaults = createDefaultParametricConfig(type);
  const src = isPlainObject(raw) ? raw : {};
  switch (defaults.archetype) {
    case FurnitureArchetype.CASEGOODS:
      return sanitizeCasegoodsConfig(src, defaults, legacyDrawerConfig);
    case FurnitureArchetype.SEATING:
      return sanitizeSeatingConfig(src, defaults);
    case FurnitureArchetype.BED:
      return sanitizeBedConfig(src, defaults);
    case FurnitureArchetype.TABLE_DESK:
      return sanitizeTableDeskConfig(src, defaults);
    case FurnitureArchetype.SHELVING:
      return sanitizeShelvingConfig(src, defaults);
    case FurnitureArchetype.AREA_RUG:
      return sanitizeAreaRugConfig(src, defaults);
    case FurnitureArchetype.LIGHTING:
      return {
        archetype: FurnitureArchetype.LIGHTING,
        legStyle: enumOr(src.legStyle, VALID_LEG_STYLES, LegStyle.PEDESTAL),
      };
    case FurnitureArchetype.SCANNED_BOX:
    default:
      return {
        archetype: FurnitureArchetype.SCANNED_BOX,
        sourceScanFeatureId:
          typeof src.sourceScanFeatureId === 'string' && src.sourceScanFeatureId.trim().length > 0
            ? src.sourceScanFeatureId.trim().slice(0, 64)
            : null,
      };
  }
}

/**
 * Sanitizes optional per-item material slots (`primaryMaterialId`, `accentColor`, `hardwareColor`).
 * @param {unknown} raw
 * @returns {MaterialSlots}
 */
export function sanitizeMaterialSlots(raw) {
  if (!isPlainObject(raw)) {
    return { primaryMaterialId: null, accentColor: null, hardwareColor: null };
  }
  const rawMatId = typeof raw.primaryMaterialId === 'string' ? raw.primaryMaterialId.trim() : '';
  return {
    primaryMaterialId: SAFE_ID_PATTERN.test(rawMatId) ? rawMatId : null,
    accentColor: nullableHex(raw.accentColor, null),
    hardwareColor: nullableHex(raw.hardwareColor, null),
  };
}

/**
 * Extracts a backward-compatible `DrawerConfig` from a casegoods `ParametricConfig`.
 * @param {ParametricConfig} config
 * @returns {import('./furnitureCatalog.js').DrawerConfig}
 */
export function syncDrawerConfigFromParametric(config) {
  return {
    layout: config.drawerLayout ?? DrawerLayoutPreset.STACKED,
    sizeProfile: config.drawerSizeProfile ?? DrawerSizeProfile.UNIFORM,
    rows: config.drawerRows ?? 3,
    cols: config.drawerCols ?? 1,
  };
}

/**
 * Suggests ranked parametric `FurnitureTypeValue` promotion candidates for a scanned
 * bounding box `{ w, d, h }` (in inches).
 * @param {{ w: number, d: number, h: number }} dims
 * @returns {import('./enums.js').FurnitureTypeValue[]}
 */
export function suggestParametricTypesForBox({ w, d, h }) {
  const safeW = Math.max(4, finiteOr(w, 30));
  const safeD = Math.max(4, finiteOr(d, 20));
  const safeH = Math.max(4, finiteOr(h, 30));
  const longSide = Math.max(safeW, safeD);
  const shortSide = Math.min(safeW, safeD);

  if (safeH >= 52) {
    return shortSide <= 24
      ? [FurnitureType.BOOKCASE_UNIT, FurnitureType.CABINET_HUTCH, FurnitureType.DRESSER_TALL]
      : [FurnitureType.BUNK_BED, FurnitureType.CABINET_HUTCH, FurnitureType.BOOKCASE_UNIT];
  }
  if (longSide >= 70 && shortSide >= 50) {
    return safeH <= 32
      ? [FurnitureType.QUEEN_BED, FurnitureType.KING_BED, FurnitureType.FULL_BED]
      : [FurnitureType.L_SECTIONAL, FurnitureType.QUEEN_BED, FurnitureType.SOFA];
  }
  if (longSide >= 64 && shortSide >= 28) {
    return safeH >= 28 && safeH <= 42
      ? [FurnitureType.SOFA, FurnitureType.DINING_TABLE, FurnitureType.SIDEBOARD]
      : [FurnitureType.MEDIA_CONSOLE, FurnitureType.DOUBLE_DRESSER, FurnitureType.DINING_TABLE];
  }
  if (safeH <= 22) {
    return [FurnitureType.COFFEE_TABLE, FurnitureType.TOY_CHEST, FurnitureType.ACTIVITY_TABLE];
  }
  if (shortSide <= 24) {
    return longSide >= 46
      ? [FurnitureType.DOUBLE_DRESSER, FurnitureType.MEDIA_CONSOLE, FurnitureType.SIDEBOARD]
      : [FurnitureType.DRESSER_3, FurnitureType.NIGHTSTAND, FurnitureType.DESK];
  }
  return [FurnitureType.ARMCHAIR, FurnitureType.DESK, FurnitureType.KITCHEN_ISLAND];
}

let scannedBoxCounter = 0;

/**
 * Generates a unique furniture ID for a scanned box item.
 * @returns {string}
 */
function nextScannedBoxId() {
  scannedBoxCounter += 1;
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return `f_${globalThis.crypto.randomUUID().slice(0, 8)}`;
  }
  return `f_scan_${scannedBoxCounter}_${Date.now().toString(36)}`;
}

/**
 * Resolves a positive furniture depth in inches from placement or scan depth delta.
 * @param {number | undefined} explicitDepth
 * @param {number | undefined} depthDeltaIn
 * @returns {number}
 */
function resolveScannedBoxDepth(explicitDepth, depthDeltaIn) {
  if (typeof explicitDepth === 'number' && Number.isFinite(explicitDepth)) {
    return clamp(explicitDepth, 4, 180);
  }
  if (typeof depthDeltaIn === 'number' && Math.abs(depthDeltaIn) >= 4) {
    return clamp(Math.abs(depthDeltaIn), 4, 180);
  }
  return 20;
}

/**
 * Creates a `SCANNED_FURNITURE_BOX` `FurnitureItem` from a scanned `FURNITURE_BOX` feature
 * and room-space placement metadata.
 * @param {{ id?: string, label?: string, widthIn: number, heightIn: number, depthDeltaIn?: number }} feature
 * @param {{ x: number, z: number, angle?: number, depthIn?: number, color?: string, primaryMaterialId?: string | null }} wallPlacement
 * @returns {import('./furnitureCatalog.js').FurnitureItem}
 */
export function createScannedFurnitureBoxItem(feature, wallPlacement) {
  const angleRaw = finiteOr(wallPlacement.angle, 0);
  const label =
    typeof feature.label === 'string' && feature.label.trim().length > 0
      ? feature.label.trim().slice(0, 60)
      : 'Scanned Furniture';
  return {
    id: nextScannedBoxId(),
    type: FurnitureType.SCANNED_FURNITURE_BOX,
    name: label,
    w: clamp(finiteOr(feature.widthIn, 30), 4, 180),
    d: resolveScannedBoxDepth(wallPlacement.depthIn, feature.depthDeltaIn),
    h: clamp(finiteOr(feature.heightIn, 30), 0.4, 108),
    color: nullableHex(wallPlacement.color, '#cbd5e1') ?? '#cbd5e1',
    x: finiteOr(wallPlacement.x, 54),
    z: finiteOr(wallPlacement.z, 84),
    angle: ((angleRaw % 360) + 360) % 360,
    parametricConfig: sanitizeParametricConfig(
      { sourceScanFeatureId: feature.id ?? null },
      FurnitureType.SCANNED_FURNITURE_BOX
    ),
    materialSlots: sanitizeMaterialSlots({
      primaryMaterialId: wallPlacement.primaryMaterialId ?? null,
    }),
  };
}

/**
 * Computes room-space center `(x, z)` and orientation `angle` for a furniture box detected along a wall.
 * @param {import('./enums.js').WallIdValue} wallId
 * @param {{ offsetIn: number, widthIn: number }} feature
 * @param {number} depthIn
 * @param {import('./roomConfig.js').RoomConfig} roomConfig
 * @returns {{ x: number, z: number, angle: number }}
 */
function computeWallFurnitureBoxPlacement(wallId, feature, depthIn, roomConfig) {
  const halfD = depthIn * 0.5;
  const uCenter = feature.offsetIn + feature.widthIn * 0.5;
  switch (wallId) {
    case WallId.NORTH:
      return { x: roomConfig.width - halfD, z: roomConfig.length - uCenter, angle: 270 };
    case WallId.SOUTH:
      return { x: halfD, z: roomConfig.length - uCenter, angle: 90 };
    case WallId.WEST:
      return { x: roomConfig.width - uCenter, z: halfD, angle: 0 };
    case WallId.EAST:
    default:
      return { x: roomConfig.width - uCenter, z: roomConfig.length - halfD, angle: 180 };
  }
}

/**
 * Extracts all `ScanFeatureKind.FURNITURE_BOX` detections from a validated `RoomScanBundle`
 * as placed `SCANNED_FURNITURE_BOX` items (applying sampled wall/furniture color when present
 * and clamping cleanly inside `roomConfig`).
 * @param {import('./roomScan.js').RoomScanBundle} bundle
 * @param {import('./roomConfig.js').RoomConfig} roomConfig
 * @returns {import('./furnitureCatalog.js').FurnitureItem[]}
 */
export function extractScannedFurnitureItemsFromBundle(bundle, roomConfig) {
  /** @type {import('./furnitureCatalog.js').FurnitureItem[]} */
  const items = [];
  const sampledMats = Array.isArray(bundle.sampledMaterials) ? bundle.sampledMaterials : [];

  for (const wall of bundle.walls ?? []) {
    const wallMat = sampledMats.find(
      (m) => m.targetWallId === wall.segmentWallId || m.targetWallId === wall.wallId
    );
    for (const feature of wall.features ?? []) {
      if (feature.kind !== ScanFeatureKind.FURNITURE_BOX) {
        continue;
      }
      const depthIn =
        Math.abs(feature.depthDeltaIn) >= 4 ? clamp(Math.abs(feature.depthDeltaIn), 8, 96) : 20;
      const placement = computeWallFurnitureBoxPlacement(wall.wallId, feature, depthIn, roomConfig);
      const rawItem = createScannedFurnitureBoxItem(feature, {
        ...placement,
        depthIn,
        color: wallMat?.baseColorHex ?? wall.sampledWallColorHex ?? '#cbd5e1',
        primaryMaterialId: wallMat?.id ?? null,
      });
      const clamped = clampItemToRoomBounds(rawItem, roomConfig);
      items.push({ ...rawItem, x: clamped.x, z: clamped.z });
    }
  }
  return items;
}

/**
 * Promotes a `SCANNED_FURNITURE_BOX` (or any existing item) into a rich parametric furniture item
 * of `targetType`, preserving ID, room placement `(x, z, angle)`, scanned dimensions `(w, d, h)`,
 * color, and material slots while generating clean `parametricConfig` (and synced `drawerConfig`).
 * @param {import('./furnitureCatalog.js').FurnitureItem} item
 * @param {import('./enums.js').FurnitureTypeValue} targetType
 * @param {{ name?: string, isDrawerType?: boolean }} [options={}]
 * @returns {import('./furnitureCatalog.js').FurnitureItem}
 */
export function promoteScannedBoxToParametric(item, targetType, options = {}) {
  const parametricConfig = sanitizeParametricConfig(
    {
      ...(targetType === FurnitureType.L_SECTIONAL ? { chaiseDepthIn: Math.max(item.d, 60) } : {}),
    },
    targetType
  );
  const archetype = getArchetypeForFurnitureType(targetType);
  const wantsDrawerConfig =
    typeof options.isDrawerType === 'boolean'
      ? options.isDrawerType
      : archetype === FurnitureArchetype.CASEGOODS && targetType !== FurnitureType.TOY_CHEST;

  /** @type {import('./furnitureCatalog.js').FurnitureItem} */
  const promoted = {
    id: item.id,
    type: targetType,
    name: options.name ?? item.name,
    w: clamp(item.w, 4, 180),
    d: clamp(item.d, 4, 180),
    h: clamp(item.h, 0.4, 108),
    color: item.color,
    x: item.x,
    z: item.z,
    angle: item.angle,
    parametricConfig,
    materialSlots: sanitizeMaterialSlots(item.materialSlots),
  };
  if (wantsDrawerConfig) {
    promoted.drawerConfig = syncDrawerConfigFromParametric(parametricConfig);
  }
  return promoted;
}
