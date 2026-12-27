import { describe, expect, it } from 'vitest';
import { DrawerLayoutPreset, DrawerSizeProfile, FurnitureType } from '../src/domain/enums.js';
import {
  createDefaultDrawerConfig,
  createFurnitureItem,
  createPhotoLayoutItems,
  DIMENSION_LIMITS,
  FURNITURE_CATALOG,
  getCatalogItemByType,
  isDrawerFurnitureType,
  isValidFurnitureType,
  MAX_ITEM_NAME_LENGTH,
  sanitizeDrawerConfig,
  sanitizeHexColor,
  sanitizeItemName,
} from '../src/domain/furnitureCatalog.js';

describe('furnitureCatalog', () => {
  it('defines unique furniture types across FURNITURE_CATALOG', () => {
    const types = FURNITURE_CATALOG.map((item) => item.type);
    expect(new Set(types).size).toBe(FURNITURE_CATALOG.length);
    for (const item of FURNITURE_CATALOG) {
      expect(isValidFurnitureType(item.type)).toBe(true);
      expect(getCatalogItemByType(item.type)).toBe(item);
    }
    expect(isValidFurnitureType('spaceship')).toBe(false);
  });

  it('sanitizes hex colors and display names safely', () => {
    expect(sanitizeHexColor(' #AbCdEf ', '#000000')).toBe('#abcdef');
    expect(sanitizeHexColor('red', '#123456')).toBe('#123456');
    expect(sanitizeItemName('  My Bed  ', 'Fallback')).toBe('My Bed');
    expect(sanitizeItemName('   ', 'Fallback')).toBe('Fallback');
    expect(sanitizeItemName('x'.repeat(MAX_ITEM_NAME_LENGTH + 20), 'Fallback')).toHaveLength(
      MAX_ITEM_NAME_LENGTH
    );
  });

  it('clamps out-of-range dimensions and normalizes angles in createFurnitureItem', () => {
    const item = createFurnitureItem(
      {
        type: FurnitureType.LAMP,
        name: 'Tall Lamp',
        w: 999,
        d: 1,
        h: 999,
        color: 'invalid',
      },
      { x: 25, z: 35, angle: -90 }
    );
    expect(item.w).toBe(DIMENSION_LIMITS.w.max);
    expect(item.d).toBe(DIMENSION_LIMITS.d.min);
    expect(item.h).toBe(DIMENSION_LIMITS.h.max);
    expect(item.color).toBe(getCatalogItemByType(FurnitureType.LAMP)?.color);
    expect(item.angle).toBe(270);
    expect(item.id.startsWith('f_')).toBe(true);
  });

  it('builds the default photo layout with three valid items', () => {
    const items = createPhotoLayoutItems();
    expect(items).toHaveLength(3);
    expect(items.map((item) => item.type)).toEqual([
      FurnitureType.HOUSE_BED,
      FurnitureType.LAMP,
      FurnitureType.ACTIVITY_TABLE,
    ]);
  });

  it('creates and sanitizes drawer configuration for dressers and nightstands', () => {
    expect(isDrawerFurnitureType(FurnitureType.DRESSER_3)).toBe(true);
    expect(isDrawerFurnitureType(FurnitureType.DRESSER_TALL)).toBe(true);
    expect(isDrawerFurnitureType(FurnitureType.NIGHTSTAND)).toBe(true);
    expect(isDrawerFurnitureType(FurnitureType.HOUSE_BED)).toBe(false);

    expect(createDefaultDrawerConfig(FurnitureType.DRESSER_3)).toEqual({
      layout: DrawerLayoutPreset.STACKED,
      sizeProfile: DrawerSizeProfile.UNIFORM,
      rows: 3,
      cols: 1,
    });
    expect(
      sanitizeDrawerConfig(
        {
          layout: DrawerLayoutPreset.DOUBLE_WIDE,
          sizeProfile: DrawerSizeProfile.DEEP_BOTTOM,
          rows: 99,
          cols: 4,
        },
        FurnitureType.DRESSER_3
      )
    ).toEqual({
      layout: DrawerLayoutPreset.DOUBLE_WIDE,
      sizeProfile: DrawerSizeProfile.DEEP_BOTTOM,
      rows: 8,
      cols: 2,
    });
    expect(
      sanitizeDrawerConfig(
        {
          layout: DrawerLayoutPreset.SPLIT_TOP,
          sizeProfile: DrawerSizeProfile.GRADUATED,
          rows: 4,
          cols: 1,
        },
        FurnitureType.DRESSER_TALL
      ).cols
    ).toBe(2);
  });
});
