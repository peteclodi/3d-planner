import { describe, expect, it } from 'vitest';
import { DoorHinge, DoorSwingDirection, GlassBlockLayout } from '../src/domain/enums.js';
import {
  clampRoomConfigValue,
  createRoomConfig,
  DEFAULT_ROOM_CONFIG,
  isRoomConfigKey,
  normalizeRoomConfigInvariants,
  sanitizeWallColor,
  syncGlassBlockConfig,
} from '../src/domain/roomConfig.js';

describe('roomConfig', () => {
  it('returns default room measurements when no overrides are given', () => {
    expect(createRoomConfig()).toEqual(DEFAULT_ROOM_CONFIG);
  });

  it('clamps out-of-range measurements to declared bounds', () => {
    const cfg = createRoomConfig({ width: 999, length: 10, doorWidth: 50 });
    expect(cfg.width).toBe(160);
    expect(cfg.length).toBe(120);
    expect(cfg.doorWidth).toBe(36);
  });

  it('falls back to defaults for NaN, Infinity, or non-numeric strings', () => {
    expect(clampRoomConfigValue('width', Number.NaN)).toBe(DEFAULT_ROOM_CONFIG.width);
    expect(clampRoomConfigValue('length', Number.POSITIVE_INFINITY)).toBe(
      DEFAULT_ROOM_CONFIG.length
    );
    expect(clampRoomConfigValue('ceilingH', 'not-a-number')).toBe(DEFAULT_ROOM_CONFIG.ceilingH);
  });

  it('ignores unknown keys and prototype pollution keys', () => {
    const payload = JSON.parse('{"width":120,"unknown":42,"__proto__":{"polluted":true}}');
    const cfg = createRoomConfig(payload);
    expect(cfg.width).toBe(120);
    expect('unknown' in cfg).toBe(false);
    expect(isRoomConfigKey('__proto__')).toBe(false);
    expect(isRoomConfigKey('width')).toBe(true);
    expect(/** @type {Record<string, unknown>} */ ({}).polluted).toBeUndefined();
  });

  it('sanitizes door hinge/swing enums and wall finish colors', () => {
    const cfg = createRoomConfig({
      doorHinge: DoorHinge.LEFT,
      doorSwing: DoorSwingDirection.OUTWARD,
      closetHinge: 'bogus',
      closetSwing: 'sideways',
      northWallColor: '#AA33FF',
      southWallColor: 'javascript:alert(1)',
      eastWallColor: '',
    });
    expect(cfg.doorHinge).toBe(DoorHinge.LEFT);
    expect(cfg.doorSwing).toBe(DoorSwingDirection.OUTWARD);
    expect(cfg.closetHinge).toBe(DoorHinge.RIGHT);
    expect(cfg.closetSwing).toBe(DoorSwingDirection.INWARD);
    expect(cfg.northWallColor).toBe('#aa33ff');
    expect(cfg.southWallColor).toBe(DEFAULT_ROOM_CONFIG.southWallColor);
    expect(cfg.eastWallColor).toBe('');
    expect(sanitizeWallColor('not-a-color', '#112233')).toBe('#112233');
  });

  it('enforces cross-field geometric invariants on createRoomConfig', () => {
    const cfg = createRoomConfig({
      ceilingH: 80,
      kneeWallH: 84,
      width: 84,
      slopeRun: 96,
      closetHeight: 84,
      winSill: 48,
      winHeight: 60,
    });
    expect(cfg.kneeWallH).toBe(80);
    expect(cfg.slopeRun).toBe(80);
    expect(cfg.closetHeight).toBe(78);
    expect(cfg.winSill + cfg.winHeight).toBeLessThanOrEqual(cfg.ceilingH);
    expect(cfg.winHeight).toBe(32);
  });

  it('synchronizes glass block columns, rows, block size, width, and height', () => {
    expect(DEFAULT_ROOM_CONFIG.northWallColor).toBe('');
    expect(DEFAULT_ROOM_CONFIG.southWallColor).toBe('');
    expect(DEFAULT_ROOM_CONFIG.eastWallColor).toBe('#a8d5ee');
    expect(DEFAULT_ROOM_CONFIG.westWallColor).toBe('');
    expect(DEFAULT_ROOM_CONFIG.gbLayout).toBe(GlassBlockLayout.GRID);
    expect(DEFAULT_ROOM_CONFIG.gbCols).toBe(2);
    expect(DEFAULT_ROOM_CONFIG.gbRows).toBe(4);
    expect(DEFAULT_ROOM_CONFIG.gbBlockWidth).toBe(6);
    expect(DEFAULT_ROOM_CONFIG.gbBlockHeight).toBe(6);
    expect(DEFAULT_ROOM_CONFIG.gbBlockSize).toBe(6);
    expect(DEFAULT_ROOM_CONFIG.gbWidth).toBe(12);
    expect(DEFAULT_ROOM_CONFIG.gbHeight).toBe(24);

    const cfg = createRoomConfig();
    cfg.gbCols = 3;
    syncGlassBlockConfig(cfg, 'gbCols');
    expect(cfg.gbWidth).toBe(18);

    cfg.gbRows = 5;
    syncGlassBlockConfig(cfg, 'gbRows');
    expect(cfg.gbHeight).toBe(30);

    cfg.gbBlockWidth = 8;
    syncGlassBlockConfig(cfg, 'gbBlockWidth');
    expect(cfg.gbWidth).toBe(24);
    expect(cfg.gbHeight).toBe(30);

    cfg.gbBlockHeight = 8;
    syncGlassBlockConfig(cfg, 'gbBlockHeight');
    expect(cfg.gbHeight).toBe(40);
    // Knee wall is 60", so sill lowers automatically from 34" to 20"
    expect(cfg.gbSill).toBe(20);

    cfg.gbBlockSize = 6;
    syncGlassBlockConfig(cfg, 'gbBlockSize');
    expect(cfg.gbBlockWidth).toBe(6);
    expect(cfg.gbBlockHeight).toBe(6);
    expect(cfg.gbWidth).toBe(18);
    expect(cfg.gbHeight).toBe(30);

    cfg.gbWidth = 24;
    syncGlassBlockConfig(cfg, 'gbWidth');
    expect(cfg.gbCols).toBe(4);

    cfg.gbHeight = 24;
    syncGlassBlockConfig(cfg, 'gbHeight');
    expect(cfg.gbRows).toBe(4);

    normalizeRoomConfigInvariants(cfg);
    expect(cfg.gbSill + cfg.gbHeight).toBeLessThanOrEqual(cfg.kneeWallH);
  });

  it('reconciles legacy glass block configs specifying only width and height', () => {
    const legacy = createRoomConfig({ gbWidth: 18, gbHeight: 36 });
    expect(legacy.gbCols).toBe(3);
    expect(legacy.gbRows).toBe(6);
    expect(legacy.gbBlockWidth).toBe(6);
    expect(legacy.gbBlockHeight).toBe(6);

    const fromGrid = createRoomConfig({
      gbCols: 4,
      gbRows: 3,
      gbBlockWidth: 8,
      gbBlockHeight: 6,
      gbLayout: GlassBlockLayout.STAGGERED,
    });
    expect(fromGrid.gbWidth).toBe(32);
    expect(fromGrid.gbHeight).toBe(18);
    expect(fromGrid.gbLayout).toBe(GlassBlockLayout.STAGGERED);
  });
});
