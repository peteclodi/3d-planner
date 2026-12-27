/**
 * Pure domain clock advancing at 10× real time from the device's local clock.
 * Nighttime runs from 8:00 PM (20:00) inclusive through 7:00 AM (07:00) exclusive.
 */

export const DEFAULT_CLOCK_SPEED_MULTIPLIER = 10;
export const NIGHT_START_HOUR = 20;
export const NIGHT_END_HOUR = 7;

/**
 * Returns true when an hour (0–23) falls inside the monster-visiting nighttime window
 * (8:00 PM through 6:59 AM).
 * @param {number} hour
 * @returns {boolean}
 */
export function isNighttimeHour(hour) {
  return hour >= NIGHT_START_HOUR || hour < NIGHT_END_HOUR;
}

/**
 * Returns true when a Date's local hour falls inside nighttime (8:00 PM – 7:00 AM).
 * @param {Date} date
 * @returns {boolean}
 */
export function isNighttimeDate(date) {
  return isNighttimeHour(date.getHours());
}

/**
 * Formats a Date into a concise 12-hour clock label (e.g. "3:20 PM", "8:05 PM").
 * @param {Date} date
 * @returns {string}
 */
export function formatClockTime(date) {
  const rawHours = date.getHours();
  const suffix = rawHours >= 12 ? 'PM' : 'AM';
  const hours12 = rawHours % 12 === 0 ? 12 : rawHours % 12;
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours12}:${minutes} ${suffix}`;
}

/**
 * Accelerated application clock seeded from the device's wall-clock time.
 */
export class AppClock {
  /**
   * @param {Object} [options]
   * @param {number} [options.startTimeMs]
   * @param {number} [options.speedMultiplier]
   * @param {() => number} [options.nowMs]
   */
  constructor(options = {}) {
    this.nowMs = options.nowMs ?? (() => Date.now());
    this.speedMultiplier = options.speedMultiplier ?? DEFAULT_CLOCK_SPEED_MULTIPLIER;
    this.startTimeMs = options.startTimeMs ?? this.nowMs();
    this.startWallMs = this.nowMs();
  }

  /**
   * Returns the simulated current Date.
   * @returns {Date}
   */
  getCurrentTime() {
    const elapsedWallMs = Math.max(0, this.nowMs() - this.startWallMs);
    return new Date(this.startTimeMs + elapsedWallMs * this.speedMultiplier);
  }

  /**
   * Returns true when the simulated clock is between 8:00 PM and 7:00 AM.
   * @returns {boolean}
   */
  isNighttime() {
    return isNighttimeDate(this.getCurrentTime());
  }

  /**
   * Returns the formatted simulated time label (e.g. "8:05 PM").
   * @returns {string}
   */
  getFormattedTime() {
    return formatClockTime(this.getCurrentTime());
  }

  /**
   * Returns the clock speed multiplier.
   * @returns {number}
   */
  getSpeedMultiplier() {
    return this.speedMultiplier;
  }
}
