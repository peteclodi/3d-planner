import { describe, expect, it } from 'vitest';
import {
  AppClock,
  DEFAULT_CLOCK_SPEED_MULTIPLIER,
  formatClockTime,
  isNighttimeDate,
  isNighttimeHour,
} from '../src/domain/roomClock.js';

describe('roomClock', () => {
  it('classifies nighttime strictly between 8:00 PM (20:00) and 7:00 AM (07:00)', () => {
    expect(DEFAULT_CLOCK_SPEED_MULTIPLIER).toBe(10);
    expect(isNighttimeHour(6)).toBe(true);
    expect(isNighttimeHour(7)).toBe(false);
    expect(isNighttimeHour(12)).toBe(false);
    expect(isNighttimeHour(19)).toBe(false);
    expect(isNighttimeHour(20)).toBe(true);
    expect(isNighttimeHour(23)).toBe(true);
    expect(isNighttimeHour(0)).toBe(true);

    expect(isNighttimeDate(new Date(2026, 11, 27, 19, 59))).toBe(false);
    expect(isNighttimeDate(new Date(2026, 11, 27, 20, 0))).toBe(true);
    expect(isNighttimeDate(new Date(2026, 11, 27, 6, 59))).toBe(true);
    expect(isNighttimeDate(new Date(2026, 11, 27, 7, 0))).toBe(false);
  });

  it('formats 12-hour clock labels cleanly', () => {
    expect(formatClockTime(new Date(2026, 11, 27, 0, 5))).toBe('12:05 AM');
    expect(formatClockTime(new Date(2026, 11, 27, 7, 0))).toBe('7:00 AM');
    expect(formatClockTime(new Date(2026, 11, 27, 12, 30))).toBe('12:30 PM');
    expect(formatClockTime(new Date(2026, 11, 27, 20, 9))).toBe('8:09 PM');
  });

  it('advances from initial device time at 10x speed and flips day/night at 8:00 PM', () => {
    let wallMs = new Date(2026, 11, 27, 19, 55, 0).getTime();
    const clock = new AppClock({
      startTimeMs: wallMs,
      nowMs: () => wallMs,
    });

    expect(clock.getSpeedMultiplier()).toBe(10);
    expect(clock.getFormattedTime()).toBe('7:55 PM');
    expect(clock.isNighttime()).toBe(false);

    // 30 real seconds -> 5 simulated minutes (8:00 PM -> nighttime!)
    wallMs += 30_000;
    expect(clock.getFormattedTime()).toBe('8:00 PM');
    expect(clock.isNighttime()).toBe(true);

    // 11 simulated hours later (66 real minutes) -> 7:00 AM -> daytime again
    wallMs += (11 * 60 * 60 * 1000) / 10;
    expect(clock.getFormattedTime()).toBe('7:00 AM');
    expect(clock.isNighttime()).toBe(false);
  });
});
