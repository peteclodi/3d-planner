import { CameraPreset } from '../domain/enums.js';

/**
 * @typedef {Object} CameraPose
 * @property {[number, number, number]} position
 * @property {[number, number, number]} target
 */

const MAX_PORTRAIT_SCALE = 1.85;
const MIN_PORTRAIT_ASPECT = 0.5;

/**
 * Computes a camera distance multiplier so portrait viewports fit the room
 * horizontally without clipping walls or furniture.
 * @param {number} aspect
 * @returns {number}
 */
export function computeResponsiveCameraScale(aspect) {
  if (!Number.isFinite(aspect) || aspect >= 1) {
    return 1;
  }
  return Math.min(MAX_PORTRAIT_SCALE, 1 / Math.max(MIN_PORTRAIT_ASPECT, aspect));
}

/** @type {Readonly<Record<string, (cfg: import('../domain/roomConfig.js').RoomConfig) => CameraPose>>} */
const DEFAULT_PRESET_BUILDERS = Object.freeze({
  [CameraPreset.PERSPECTIVE]: (cfg) => ({
    position: [cfg.width + 65, 145, cfg.length + 55],
    target: [cfg.width / 2, 24, cfg.length / 2],
  }),
  [CameraPreset.TOP]: (cfg) => ({
    position: [cfg.width / 2, 240, cfg.length / 2 + 1],
    target: [cfg.width / 2, 0, cfg.length / 2],
  }),
  [CameraPreset.DOOR]: (cfg) => ({
    position: [cfg.width - 14, 58, cfg.length - 20],
    target: [cfg.width / 2 - 8, 28, 30],
  }),
  [CameraPreset.BOOKCASE]: (cfg) => ({
    position: [22, 46, 75],
    target: [cfg.width - 10, 28, 55],
  }),
});

/**
 * Applies named camera presets via a configurable strategy map (OCP).
 */
export class CameraController {
  /**
   * @param {import('three').PerspectiveCamera} camera
   * @param {import('three/addons/controls/OrbitControls.js').OrbitControls} controls
   * @param {Record<string, (cfg: import('../domain/roomConfig.js').RoomConfig) => CameraPose>} [presetBuilders]
   */
  constructor(camera, controls, presetBuilders = DEFAULT_PRESET_BUILDERS) {
    this.camera = camera;
    this.controls = controls;
    /** @type {Map<string, (cfg: import('../domain/roomConfig.js').RoomConfig) => CameraPose>} */
    this.presets = new Map(Object.entries(presetBuilders));
  }

  /**
   * Registers or overrides a camera preset strategy.
   * @param {string} presetName
   * @param {(cfg: import('../domain/roomConfig.js').RoomConfig) => CameraPose} builder
   */
  registerPreset(presetName, builder) {
    this.presets.set(presetName, builder);
  }

  /**
   * Moves the camera and orbit target to the requested preset, scaling distance
   * outward automatically on portrait aspect ratios.
   * @param {string} presetName
   * @param {import('../domain/roomConfig.js').RoomConfig} roomConfig
   */
  applyPreset(presetName, roomConfig) {
    const builder = this.presets.get(presetName);
    if (!builder) {
      return;
    }
    const pose = builder(roomConfig);
    const scale = computeResponsiveCameraScale(this.camera.aspect);
    const [tx, ty, tz] = pose.target;
    const [px, py, pz] = pose.position;
    this.camera.position.set(
      tx + (px - tx) * scale,
      ty + (py - ty) * scale,
      tz + (pz - tz) * scale
    );
    this.controls.target.set(tx, ty, tz);
    this.controls.update();
  }
}
