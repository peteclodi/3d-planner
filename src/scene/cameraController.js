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
    if (this.camera.far < 2500) {
      this.camera.far = 2500;
      this.camera.updateProjectionMatrix?.();
    }
    this.controls.target.set(tx, ty, tz);
    this.controls.update();
  }

  /**
   * Frames an arbitrary 3D world-space axis-aligned bounding box (used by
   * `FLOOR_DOLLHOUSE` and `HOUSE_STACK` multi-room / multi-floor views).
   * @param {{ minX: number, maxX: number, minY: number, maxY: number, minZ: number, maxZ: number }} bounds
   */
  frameWorldBounds(bounds) {
    const cx = (bounds.minX + bounds.maxX) * 0.5;
    const cy = (bounds.minY + bounds.maxY) * 0.5;
    const cz = (bounds.minZ + bounds.maxZ) * 0.5;
    const spanX = Math.max(96, bounds.maxX - bounds.minX);
    const spanY = Math.max(72, bounds.maxY - bounds.minY);
    const spanZ = Math.max(96, bounds.maxZ - bounds.minZ);
    const radius = Math.hypot(spanX, spanY, spanZ) * 0.58;
    const scale = computeResponsiveCameraScale(this.camera.aspect);
    const dist = radius * scale;

    const neededFar = Math.max(2500, dist * 4.5);
    if (this.camera.far !== neededFar) {
      this.camera.far = neededFar;
      this.camera.updateProjectionMatrix?.();
    }

    this.camera.position.set(cx + dist * 0.78, cy + dist * 0.88, cz + dist * 0.82);
    this.controls.target.set(cx, Math.max(18, cy * 0.65), cz);
    this.controls.update();
  }

  /**
   * Moves the camera directly to an explicit `{ pos, target }` bookmark (used by 3D comments).
   * @param {{ pos: [number, number, number], target: [number, number, number] }} bookmark
   */
  flyToBookmark(bookmark) {
    const [px, py, pz] = bookmark.pos;
    const [tx, ty, tz] = bookmark.target;
    const dist = Math.hypot(px - tx, py - ty, pz - tz);
    const neededFar = Math.max(2500, dist * 4);
    if (this.camera.far < neededFar) {
      this.camera.far = neededFar;
      this.camera.updateProjectionMatrix?.();
    }
    this.camera.position.set(px, py, pz);
    this.controls.target.set(tx, ty, tz);
    this.controls.update();
  }
}
