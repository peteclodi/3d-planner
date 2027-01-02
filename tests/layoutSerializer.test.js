import { describe, expect, it } from 'vitest';
import {
  DoorHinge,
  DoorSwingDirection,
  DrawerLayoutPreset,
  DrawerSizeProfile,
  FurnitureType,
  GlassBlockLayout,
} from '../src/domain/enums.js';
import { createFurnitureItem, DIMENSION_LIMITS } from '../src/domain/furnitureCatalog.js';
import {
  MAX_FURNITURE_ITEMS,
  MAX_IMPORT_BYTES,
  parseAndValidateLayout,
  serializeLayout,
} from '../src/domain/layoutSerializer.js';
import { DEFAULT_ROOM_CONFIG } from '../src/domain/roomConfig.js';

describe('layoutSerializer', () => {
  it('round-trips a valid layout and strips runtime IDs', () => {
    const bed = createFurnitureItem(
      {
        type: FurnitureType.HOUSE_BED,
        name: 'Pink House Bed',
        w: 42,
        d: 78,
        h: 62,
        color: '#e8b0b8',
      },
      { x: 60, z: 44, angle: 15 }
    );
    const json = serializeLayout(DEFAULT_ROOM_CONFIG, [bed]);
    expect(JSON.parse(json).furniture[0].id).toBeUndefined();

    const parsed = parseAndValidateLayout(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }
    expect(parsed.data.cfg).toEqual(DEFAULT_ROOM_CONFIG);
    expect(parsed.data.furniture).toHaveLength(1);
    expect(parsed.data.furniture[0].type).toBe(FurnitureType.HOUSE_BED);
    expect(parsed.data.furniture[0].x).toBe(60);
    expect(parsed.data.furniture[0].angle).toBe(15);
  });

  it('round-trips door swing settings and custom wall colors safely', () => {
    const customCfg = {
      ...DEFAULT_ROOM_CONFIG,
      doorHinge: DoorHinge.LEFT,
      doorSwing: DoorSwingDirection.OUTWARD,
      closetHinge: DoorHinge.LEFT,
      northWallColor: '#334455',
      gbLayout: GlassBlockLayout.BORDERED,
      gbCols: 3,
      gbRows: 5,
      gbBlockWidth: 8,
      gbBlockHeight: 8,
      gbBlockSize: 8,
      gbWidth: 24,
      gbHeight: 40,
      gbSill: 20,
    };
    const dresserDef = {
      type: FurnitureType.DRESSER_3,
      name: '3-Drawer Dresser',
      w: 34,
      d: 18,
      h: 32,
      color: '#f3f4f6',
      drawerConfig: {
        layout: DrawerLayoutPreset.SPLIT_TOP,
        sizeProfile: DrawerSizeProfile.DEEP_BOTTOM,
        rows: 4,
        cols: 2,
      },
    };
    const dresser = createFurnitureItem(dresserDef, { x: 40, z: 60, angle: 0 });
    const json = serializeLayout(customCfg, [dresser], ['#a8d5ee', 'invalid', '#a8d5ee']);
    const parsed = parseAndValidateLayout(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }
    expect(parsed.data.cfg.doorHinge).toBe(DoorHinge.LEFT);
    expect(parsed.data.cfg.doorSwing).toBe(DoorSwingDirection.OUTWARD);
    expect(parsed.data.cfg.closetHinge).toBe(DoorHinge.LEFT);
    expect(parsed.data.cfg.northWallColor).toBe('#334455');
    expect(parsed.data.cfg.gbLayout).toBe(GlassBlockLayout.BORDERED);
    expect(parsed.data.cfg.gbCols).toBe(3);
    expect(parsed.data.cfg.gbRows).toBe(5);
    expect(parsed.data.cfg.gbBlockWidth).toBe(8);
    expect(parsed.data.cfg.gbBlockHeight).toBe(8);
    expect(parsed.data.cfg.gbWidth).toBe(24);
    expect(parsed.data.cfg.gbHeight).toBe(40);
    expect(parsed.data.furniture[0].drawerConfig).toEqual(dresserDef.drawerConfig);
    expect(parsed.data.savedColors).toEqual(['#a8d5ee']);
  });

  it('rejects empty and invalid JSON strings', () => {
    expect(parseAndValidateLayout('').ok).toBe(false);
    expect(parseAndValidateLayout('{not json').ok).toBe(false);
    expect(parseAndValidateLayout('[]').ok).toBe(false);
  });

  it('rejects oversized payloads', () => {
    const huge = 'a'.repeat(MAX_IMPORT_BYTES + 10);
    const result = parseAndValidateLayout(huge);
    expect(result.ok).toBe(false);
  });

  it('rejects layouts exceeding max furniture item count', () => {
    const furniture = Array.from({ length: MAX_FURNITURE_ITEMS + 1 }, () => ({
      type: FurnitureType.LAMP,
      x: 50,
      z: 50,
    }));
    const result = parseAndValidateLayout(JSON.stringify({ cfg: DEFAULT_ROOM_CONFIG, furniture }));
    expect(result.ok).toBe(false);
  });

  it('sanitizes unknown types, bad hex colors, out-of-range sizes, and prototype pollution', () => {
    const raw = `{
      "__proto__": {"evil": true},
      "cfg": {"width": 999, "badKey": 123},
      "furniture": [
        {"type": "unknown_widget", "x": 10, "z": 10},
        {"type": "lamp", "name": "   ${'X'.repeat(80)}   ", "color": "javascript:alert(1)", "w": 999, "h": -5, "x": -10, "z": 500}
      ]
    }`;
    const result = parseAndValidateLayout(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.data.cfg.width).toBe(160);
    expect(result.data.furniture).toHaveLength(1);
    const item = result.data.furniture[0];
    expect(item.name.length).toBeLessThanOrEqual(60);
    expect(item.color).toBe('#fff7ed');
    expect(item.w).toBe(DIMENSION_LIMITS.w.max);
    expect(item.h).toBe(DIMENSION_LIMITS.h.min);
    expect(item.x).toBe(80);
    expect(item.z).toBeCloseTo(DEFAULT_ROOM_CONFIG.length - 0.8 - 7);
    expect(/** @type {Record<string, unknown>} */ ({}).evil).toBeUndefined();
  });
});
