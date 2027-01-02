import { describe, expect, it } from 'vitest';
import {
  ArmStyle,
  ChaiseSide,
  DrawerLayoutPreset,
  FurnitureArchetype,
  FurnitureType,
  HandleStyle,
  HeadboardStyle,
  LegStyle,
  MaterialCategory,
  RugPattern,
  RugShape,
  ScanFeatureKind,
  TableTopShape,
  WallId,
} from '../src/domain/enums.js';
import {
  createFurnitureItem,
  DIMENSION_LIMITS,
  FURNITURE_CATALOG,
  getCatalogItemByType,
} from '../src/domain/furnitureCatalog.js';
import { computeObbOverlapMtv, resolveSolidPlacement } from '../src/domain/geometryMath.js';
import { deserializeCloudRoomLayout, serializeRoomForCloud } from '../src/domain/householdModel.js';
import { parseAndValidateLayout, serializeLayout } from '../src/domain/layoutSerializer.js';
import {
  extractScannedFurnitureItemsFromBundle,
  getCompoundObbFootprints,
  promoteScannedBoxToParametric,
  sanitizeMaterialSlots,
  sanitizeParametricConfig,
  suggestParametricTypesForBox,
} from '../src/domain/parametricFurniture.js';
import { createRoomConfig } from '../src/domain/roomConfig.js';
import {
  clampItemToPolygonRoom,
  isPointInPolygon2d,
  rectPerimeterVertices,
} from '../src/domain/roomPolygonMath.js';
import { validateAndClampRoomScan } from '../src/domain/roomScan.js';

describe('parametricFurniture catalog, compound-OBB collision, rugs, and scan promotion', () => {
  it('preserves original 12 catalog items first and appends all 16 whole-house items with widened DIMENSION_LIMITS', () => {
    expect(FURNITURE_CATALOG).toHaveLength(28);
    expect(FURNITURE_CATALOG[0].type).toBe(FurnitureType.HOUSE_BED);
    expect(FURNITURE_CATALOG[0].name).toBe('Pink House Bed');
    expect(FURNITURE_CATALOG[11].type).toBe(FurnitureType.BEANBAG);

    expect(DIMENSION_LIMITS).toEqual({
      w: { min: 4, max: 180 },
      d: { min: 4, max: 180 },
      h: { min: 0.4, max: 108 },
    });

    const lSectionalDef = getCatalogItemByType(FurnitureType.L_SECTIONAL);
    expect(lSectionalDef).toBeDefined();
    expect(lSectionalDef?.w).toBe(104);
    expect(lSectionalDef?.d).toBe(68);
    expect(lSectionalDef?.archetype).toBe(FurnitureArchetype.SEATING);
  });

  it('decomposes L-sectional into 2 OBBs allowing a coffee table in the open pocket while blocking both wings', () => {
    const livingRoomCfg = createRoomConfig({ width: 160, length: 200 });
    const sectionalDef = getCatalogItemByType(FurnitureType.L_SECTIONAL);
    const coffeeDef = getCatalogItemByType(FurnitureType.COFFEE_TABLE);
    if (!sectionalDef || !coffeeDef) {
      throw new Error('Missing catalog items');
    }

    const sectional = createFurnitureItem(sectionalDef, {
      x: 80,
      z: 90,
      angle: 0,
      parametricConfig: {
        archetype: FurnitureArchetype.SEATING,
        chaiseSide: ChaiseSide.RIGHT,
        chaiseWidthIn: 34,
        chaiseDepthIn: 68,
      },
    });
    const footprints = getCompoundObbFootprints(sectional);
    expect(footprints).toHaveLength(2);
    // Bar spans w=104, d=38 at z = 90 - 34 + 19 = 75
    expect(footprints[0].w).toBe(104);
    expect(footprints[0].d).toBe(38);
    expect(footprints[0].z).toBeCloseTo(75, 5);
    // Right chaise wing spans w=34, d=30 at x = 80 + 52 - 17 = 115, z = 90 + 19 = 109
    expect(footprints[1].w).toBe(34);
    expect(footprints[1].d).toBe(30);
    expect(footprints[1].x).toBeCloseTo(115, 5);
    expect(footprints[1].z).toBeCloseTo(109, 5);

    // 36"×22" coffee table placed in open pocket: local (-17, +19) -> world (63, 109)
    const pocketTable = createFurnitureItem(
      { ...coffeeDef, w: 36, d: 22 },
      { x: 63, z: 109, angle: 0 }
    );
    expect(computeObbOverlapMtv(pocketTable, sectional)).toBeNull();
    const resolvedPocket = resolveSolidPlacement(pocketTable, [sectional], livingRoomCfg);
    expect(resolvedPocket.x).toBeCloseTo(63, 3);
    expect(resolvedPocket.z).toBeCloseTo(109, 3);

    // Coffee table colliding with the projecting right chaise wing
    const hittingChaise = { ...pocketTable, x: 105, z: 109 };
    expect(computeObbOverlapMtv(hittingChaise, sectional)).not.toBeNull();

    // Coffee table colliding with the main back sofa bar
    const hittingBackBar = { ...pocketTable, x: 63, z: 80 };
    expect(computeObbOverlapMtv(hittingBackBar, sectional)).not.toBeNull();

    // Left chaise flips pocket to the right side (+17, +19) -> world (97, 109)
    const leftSectional = createFurnitureItem(sectionalDef, {
      x: 80,
      z: 90,
      angle: 0,
      parametricConfig: {
        archetype: FurnitureArchetype.SEATING,
        chaiseSide: ChaiseSide.LEFT,
        chaiseWidthIn: 34,
        chaiseDepthIn: 68,
      },
    });
    expect(computeObbOverlapMtv({ ...pocketTable, x: 97, z: 109 }, leftSectional)).toBeNull();
    expect(computeObbOverlapMtv({ ...pocketTable, x: 50, z: 109 }, leftSectional)).not.toBeNull();

    // Clamps rotated L-sectional cleanly inside polygon room bounds
    const rectVerts = rectPerimeterVertices(160, 200);
    const clampedPos = clampItemToPolygonRoom(
      { ...sectional, x: -20, z: -20, angle: 90 },
      rectVerts
    );
    expect(isPointInPolygon2d(clampedPos, rectVerts)).toBe(true);
    for (const part of getCompoundObbFootprints({
      ...sectional,
      x: clampedPos.x,
      z: clampedPos.z,
      angle: 90,
    })) {
      expect(part.x - part.d / 2).toBeGreaterThanOrEqual(-0.05);
      expect(part.z - part.w / 2).toBeGreaterThanOrEqual(-0.05);
    }
  });

  it('decomposes L-desk into 2 OBBs leaving open chair pocket collision-free', () => {
    const lDeskDef = getCatalogItemByType(FurnitureType.L_DESK);
    const chairDef = getCatalogItemByType(FurnitureType.BEANBAG);
    if (!lDeskDef || !chairDef) {
      throw new Error('Missing catalog items');
    }

    const lDesk = createFurnitureItem(lDeskDef, { x: 80, z: 80, angle: 0 });
    const parts = getCompoundObbFootprints(lDesk);
    expect(parts).toHaveLength(2);
    // Main bar (60x24) at z = 80 - 27 + 12 = 65; return wing (24x30) at x = 80 + 30 - 12 = 98, z = 92
    // Open pocket spans x in [50, 86], z in [77, 107] -> 22x22 chair at (68, 92) fits cleanly!
    const chair = createFurnitureItem({ ...chairDef, w: 22, d: 22 }, { x: 68, z: 92, angle: 0 });
    expect(computeObbOverlapMtv(chair, lDesk)).toBeNull();
    // Moving into return wing collides
    expect(computeObbOverlapMtv({ ...chair, x: 96, z: 92 }, lDesk)).not.toBeNull();
  });

  it('sanitizes all 5 parametric archetypes, area rugs, materialSlots, and round-trips through JSON & Cloud', () => {
    const casegoods = sanitizeParametricConfig(
      {
        legStyle: LegStyle.HAIRPIN,
        legHeightIn: 20,
        handleStyle: HandleStyle.CUP,
        drawerLayout: DrawerLayoutPreset.SPLIT_TOP,
        drawerRows: 12,
        drawerCols: 1,
        doorCount: 2,
      },
      FurnitureType.SIDEBOARD
    );
    expect(casegoods.archetype).toBe(FurnitureArchetype.CASEGOODS);
    expect(casegoods.legHeightIn).toBe(12);
    expect(casegoods.drawerRows).toBe(8);
    expect(casegoods.drawerCols).toBe(2);

    const bed = sanitizeParametricConfig(
      {
        headboardStyle: HeadboardStyle.SLAT,
        headboardHeightIn: 120,
        hasFootboard: true,
        underbedStorage: true,
      },
      FurnitureType.QUEEN_BED
    );
    expect(bed.headboardHeightIn).toBe(84);
    expect(bed.underbedStorage).toBe(true);

    const seating = sanitizeParametricConfig(
      {
        seatCount: 10,
        chaiseSide: ChaiseSide.LEFT,
        armStyle: ArmStyle.ROLLED,
        tuftedBack: true,
      },
      FurnitureType.L_SECTIONAL
    );
    expect(seating.seatCount).toBe(6);
    expect(seating.armStyle).toBe(ArmStyle.ROLLED);

    const table = sanitizeParametricConfig(
      { topShape: TableTopShape.OVAL, topThicknessIn: 8, hasStoolOverhang: true },
      FurnitureType.DINING_TABLE
    );
    expect(table.topShape).toBe(TableTopShape.OVAL);
    expect(table.topThicknessIn).toBe(4);

    const shelving = sanitizeParametricConfig(
      { shelfCount: 99, bayCols: 0, lowerDoors: true },
      FurnitureType.BOOKCASE_UNIT
    );
    expect(shelving.shelfCount).toBe(8);
    expect(shelving.bayCols).toBe(1);
    expect(shelving.lowerDoors).toBe(true);

    const rug = sanitizeParametricConfig(
      {
        shape: RugShape.RUNNER,
        pattern: RugPattern.TRELLIS,
        borderWidthIn: 6,
        secondaryColor: '#1E293B',
      },
      FurnitureType.RUG
    );
    expect(rug.shape).toBe(RugShape.RUNNER);
    expect(rug.pattern).toBe(RugPattern.TRELLIS);
    expect(rug.secondaryColor).toBe('#1e293b');

    const slots = sanitizeMaterialSlots({
      primaryMaterialId: 'mat-natural-white-oak',
      accentColor: '#ABCDEF',
      hardwareColor: 'invalid',
    });
    expect(slots).toEqual({
      primaryMaterialId: 'mat-natural-white-oak',
      accentColor: '#abcdef',
      hardwareColor: null,
    });

    // Round-trip through layoutSerializer and householdModel cloud serializer
    const rugDef = getCatalogItemByType(FurnitureType.RUG);
    if (!rugDef) {
      throw new Error('Missing rug');
    }
    const customRug = createFurnitureItem(rugDef, {
      x: 54,
      z: 84,
      parametricConfig: rug,
      materialSlots: slots,
    });
    const cfg = createRoomConfig();
    const json = serializeLayout(cfg, [customRug]);
    const parsed = parseAndValidateLayout(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.furniture[0].parametricConfig?.pattern).toBe(RugPattern.TRELLIS);
      expect(parsed.data.furniture[0].materialSlots?.primaryMaterialId).toBe(
        'mat-natural-white-oak'
      );
    }

    const cloud = serializeRoomForCloud(cfg, [customRug]);
    const hydrated = deserializeCloudRoomLayout({
      legacyRoomConfig: cloud.legacyRoomConfig,
      furniture: cloud.furniture,
      updatedByUid: 'u1',
    });
    expect(hydrated?.furniture[0].parametricConfig?.shape).toBe(RugShape.RUNNER);
    expect(hydrated?.furniture[0].materialSlots?.accentColor).toBe('#abcdef');
  });

  it('extracts FURNITURE_BOX scan detections, suggests ranked types, and promotes to parametric furniture', () => {
    const cfg = createRoomConfig({ width: 120, length: 180 });
    const bundle = validateAndClampRoomScan(
      {
        schemaVersion: 2,
        scanId: 'scan_furn_01',
        roomDimsIn: { width: 120, length: 180, ceilingH: 96, kneeWallH: 60 },
        walls: [
          {
            wallId: WallId.NORTH,
            wallWidthIn: 180,
            wallHeightIn: 96,
            sampledWallColorHex: '#e2e8f0',
            features: [
              {
                id: 'box_dresser_1',
                kind: ScanFeatureKind.FURNITURE_BOX,
                label: 'Scanned Dresser',
                offsetIn: 40,
                widthIn: 56,
                heightIn: 34,
                bottomIn: 0,
                depthDeltaIn: 19,
                confidence: 0.87,
              },
              {
                id: 'box_sofa_1',
                kind: ScanFeatureKind.FURNITURE_BOX,
                label: 'Scanned Sofa',
                offsetIn: 90,
                widthIn: 84,
                heightIn: 34,
                bottomIn: 0,
                depthDeltaIn: 36,
                confidence: 0.9,
              },
            ],
          },
        ],
        sampledMaterials: [
          {
            id: 'mat-north-paint',
            name: 'North Paint',
            category: MaterialCategory.WALL_PAINT,
            baseColorHex: '#d8e2dc',
            targetWallId: WallId.NORTH,
          },
        ],
      },
      cfg
    );

    const extracted = extractScannedFurnitureItemsFromBundle(bundle, cfg);
    expect(extracted).toHaveLength(2);
    expect(extracted[0].type).toBe(FurnitureType.SCANNED_FURNITURE_BOX);
    expect(extracted[0].w).toBe(56);
    expect(extracted[0].d).toBe(19);
    expect(extracted[0].h).toBe(34);
    expect(extracted[0].materialSlots?.primaryMaterialId).toBe('mat-north-paint');

    const dresserSuggestions = suggestParametricTypesForBox(extracted[0]);
    expect(dresserSuggestions[0]).toBe(FurnitureType.DOUBLE_DRESSER);

    const sofaSuggestions = suggestParametricTypesForBox(extracted[1]);
    expect(sofaSuggestions[0]).toBe(FurnitureType.SOFA);

    const promotedDresser = promoteScannedBoxToParametric(
      extracted[0],
      FurnitureType.DOUBLE_DRESSER
    );
    expect(promotedDresser.id).toBe(extracted[0].id);
    expect(promotedDresser.type).toBe(FurnitureType.DOUBLE_DRESSER);
    expect(promotedDresser.w).toBe(56);
    expect(promotedDresser.d).toBe(19);
    expect(promotedDresser.x).toBe(extracted[0].x);
    expect(promotedDresser.z).toBe(extracted[0].z);
    expect(promotedDresser.parametricConfig?.archetype).toBe(FurnitureArchetype.CASEGOODS);
    expect(promotedDresser.drawerConfig?.layout).toBe(DrawerLayoutPreset.DOUBLE_WIDE);
    expect(promotedDresser.drawerConfig?.cols).toBe(2);
  });
});
