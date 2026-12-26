import { describe, expect, it } from 'vitest';
import { DoorHinge, DoorSwingDirection } from '../src/domain/enums.js';
import {
  clampRoomConfigValue,
  createRoomConfig,
  DEFAULT_ROOM_CONFIG,
  isRoomConfigKey,
  sanitizeWallColor,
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
});
