import * as THREE from 'three';

/**
 * Frozen widget corner enum values mirroring `@bug-smasher/web-sdk`'s `WidgetCorner`
 * so runtime config parsing stays decoupled from the lazily loaded SDK chunk.
 */
export const PlannerWidgetCorner = Object.freeze({
  BottomRight: 'bottom_right',
  BottomLeft: 'bottom_left',
  TopRight: 'top_right',
  TopLeft: 'top_left',
});

/**
 * Frozen widget theme enum values mirroring `@bug-smasher/web-sdk`'s `WidgetTheme`
 * so runtime config parsing stays decoupled from the lazily loaded SDK chunk.
 */
export const PlannerWidgetTheme = Object.freeze({
  Dark: 'dark',
  Light: 'light',
  Auto: 'auto',
});

/** @typedef {typeof PlannerWidgetCorner[keyof typeof PlannerWidgetCorner]} PlannerWidgetCornerValue */
/** @typedef {typeof PlannerWidgetTheme[keyof typeof PlannerWidgetTheme]} PlannerWidgetThemeValue */
/** @typedef {typeof import('@bug-smasher/web-sdk')} BugSmasherSdkModule */

/**
 * @typedef {Object} PlannerBugSmasherConfig
 * @property {boolean} enabled
 * @property {string} endpoint
 * @property {string} ingestKey
 * @property {string} [projectId]
 * @property {string} environment
 * @property {string} appVersion
 * @property {PlannerWidgetCornerValue} corner
 * @property {PlannerWidgetThemeValue} theme
 * @property {string} label
 * @property {string} hotkey
 */

/**
 * @typedef {Object} FurnitureMeshEntry
 * @property {import('../domain/furnitureCatalog.js').FurnitureItem} item
 * @property {THREE.Object3D} group
 */

const DEFAULT_CONFIG_URL = '/bug-smasher-config.json';
const DEFAULT_APP_VERSION = '1.0.0';
const DEFAULT_CAPTURE_TARGET_KIND =
  /** @type {import('@bug-smasher/web-sdk').CaptureTargetKind} */ ('canvas_object');

/**
 * @param {import('@bug-smasher/web-sdk').BoundingBox} a
 * @param {import('@bug-smasher/web-sdk').BoundingBox} b
 * @returns {boolean}
 */
function defaultRectsIntersect(a, b) {
  if (a.width <= 0 || a.height <= 0 || b.width <= 0 || b.height <= 0) {
    return false;
  }
  return !(
    a.x + a.width <= b.x ||
    b.x + b.width <= a.x ||
    a.y + a.height <= b.y ||
    b.y + b.height <= a.y
  );
}

/**
 * @param {unknown} raw
 * @returns {PlannerWidgetCornerValue | undefined}
 */
function parseWidgetCorner(raw) {
  switch (raw) {
    case PlannerWidgetCorner.BottomRight:
    case PlannerWidgetCorner.BottomLeft:
    case PlannerWidgetCorner.TopRight:
    case PlannerWidgetCorner.TopLeft:
      return raw;
    default:
      return undefined;
  }
}

/**
 * @param {unknown} raw
 * @returns {PlannerWidgetThemeValue | undefined}
 */
function parseWidgetTheme(raw) {
  switch (raw) {
    case PlannerWidgetTheme.Dark:
    case PlannerWidgetTheme.Light:
    case PlannerWidgetTheme.Auto:
      return raw;
    default:
      return undefined;
  }
}

/**
 * @param {PlannerWidgetCornerValue} corner
 * @param {BugSmasherSdkModule} sdk
 * @returns {import('@bug-smasher/web-sdk').WidgetCorner}
 */
function toSdkWidgetCorner(corner, sdk) {
  switch (corner) {
    case PlannerWidgetCorner.BottomRight:
      return sdk.WidgetCorner.BottomRight;
    case PlannerWidgetCorner.TopRight:
      return sdk.WidgetCorner.TopRight;
    case PlannerWidgetCorner.TopLeft:
      return sdk.WidgetCorner.TopLeft;
    case PlannerWidgetCorner.BottomLeft:
    default:
      return sdk.WidgetCorner.BottomLeft;
  }
}

/**
 * @param {PlannerWidgetThemeValue} theme
 * @param {BugSmasherSdkModule} sdk
 * @returns {import('@bug-smasher/web-sdk').WidgetTheme}
 */
function toSdkWidgetTheme(theme, sdk) {
  switch (theme) {
    case PlannerWidgetTheme.Light:
      return sdk.WidgetTheme.Light;
    case PlannerWidgetTheme.Auto:
      return sdk.WidgetTheme.Auto;
    case PlannerWidgetTheme.Dark:
    default:
      return sdk.WidgetTheme.Dark;
  }
}

/**
 * @param {unknown} value
 * @param {string} fallback
 * @returns {string}
 */
function nonEmptyString(value, fallback) {
  if (typeof value === 'string' && value.trim().length > 0) {
    return value.trim();
  }
  return fallback;
}

/**
 * @param {number} value
 * @returns {number}
 */
function roundPx(value) {
  return Math.round(value * 100) / 100;
}

/**
 * Validates and normalizes untrusted Bug Smasher runtime configuration.
 * Returns null if disabled, missing required fields, or using an invalid endpoint scheme.
 * @param {unknown} raw
 * @returns {PlannerBugSmasherConfig | null}
 */
export function normalizeBugSmasherConfig(raw) {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const record = /** @type {Record<string, unknown>} */ (raw);
  if (record.enabled === false) {
    return null;
  }

  const endpoint = nonEmptyString(record.endpoint, '').replace(/\/+$/, '');
  const ingestKey = nonEmptyString(record.ingestKey, '');
  if (
    endpoint.length === 0 ||
    ingestKey.length === 0 ||
    (!endpoint.startsWith('https://') && !endpoint.startsWith('http://'))
  ) {
    return null;
  }

  const projectId = nonEmptyString(record.projectId, '');

  return {
    enabled: true,
    endpoint,
    ingestKey,
    ...(projectId.length > 0 ? { projectId } : {}),
    environment: nonEmptyString(record.environment, 'development'),
    appVersion: nonEmptyString(record.appVersion, DEFAULT_APP_VERSION),
    corner: parseWidgetCorner(record.corner) ?? PlannerWidgetCorner.BottomLeft,
    theme: parseWidgetTheme(record.theme) ?? PlannerWidgetTheme.Dark,
    label: nonEmptyString(record.label, 'Report Bug'),
    hotkey: nonEmptyString(record.hotkey, 'Alt+Shift+B'),
  };
}

/**
 * Resolves Bug Smasher runtime configuration from `window.__BUG_SMASHER_CONFIG__`
 * or `/bug-smasher-config.json`. Fails closed (returns null) silently when absent or offline.
 * @param {typeof fetch | undefined} [fetchImpl]
 * @param {unknown} [windowConfig]
 * @returns {Promise<PlannerBugSmasherConfig | null>}
 */
export async function resolveBugSmasherRuntimeConfig(
  fetchImpl = typeof fetch === 'function' ? fetch : undefined,
  windowConfig = typeof window !== 'undefined'
    ? /** @type {{ __BUG_SMASHER_CONFIG__?: unknown }} */ (window).__BUG_SMASHER_CONFIG__
    : undefined
) {
  if (windowConfig !== undefined) {
    return normalizeBugSmasherConfig(windowConfig);
  }
  if (fetchImpl === undefined) {
    return null;
  }
  try {
    const response = await fetchImpl(DEFAULT_CONFIG_URL, {
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if (!response.ok) {
      return null;
    }
    /** @type {unknown} */
    const json = await response.json();
    return normalizeBugSmasherConfig(json);
  } catch {
    return null;
  }
}

/**
 * Projects a Three.js Object3D world bounding box into 2D canvas CSS pixel bounds.
 * Returns null when the object is completely behind the camera.
 * @param {THREE.Object3D} object3D
 * @param {THREE.Camera} camera
 * @param {number} width
 * @param {number} height
 * @returns {import('@bug-smasher/web-sdk').BoundingBox | null}
 */
export function projectObject3DToCanvasBox(object3D, camera, width, height) {
  if (width <= 0 || height <= 0) {
    return null;
  }
  const box = new THREE.Box3().setFromObject(object3D);
  if (box.isEmpty()) {
    return null;
  }

  const corners = [
    new THREE.Vector3(box.min.x, box.min.y, box.min.z),
    new THREE.Vector3(box.min.x, box.min.y, box.max.z),
    new THREE.Vector3(box.min.x, box.max.y, box.min.z),
    new THREE.Vector3(box.min.x, box.max.y, box.max.z),
    new THREE.Vector3(box.max.x, box.min.y, box.min.z),
    new THREE.Vector3(box.max.x, box.min.y, box.max.z),
    new THREE.Vector3(box.max.x, box.max.y, box.min.z),
    new THREE.Vector3(box.max.x, box.max.y, box.max.z),
  ];

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let hasFrontCorner = false;

  for (const corner of corners) {
    corner.project(camera);
    if (corner.z >= -1 && corner.z <= 1) {
      hasFrontCorner = true;
    }
    const sx = (corner.x * 0.5 + 0.5) * width;
    const sy = (-corner.y * 0.5 + 0.5) * height;
    minX = Math.min(minX, sx);
    maxX = Math.max(maxX, sx);
    minY = Math.min(minY, sy);
    maxY = Math.max(maxY, sy);
  }

  if (!hasFrontCorner) {
    return null;
  }

  return {
    x: roundPx(minX),
    y: roundPx(minY),
    width: roundPx(Math.max(0, maxX - minX)),
    height: roundPx(Math.max(0, maxY - minY)),
  };
}

/**
 * Builds a CapturedObjectDescriptor for a Three.js furniture item.
 * @param {import('../domain/furnitureCatalog.js').FurnitureItem} item
 * @param {import('@bug-smasher/web-sdk').BoundingBox} canvasBox
 * @param {number} offsetX
 * @param {number} offsetY
 * @param {import('@bug-smasher/web-sdk').CaptureTargetKind} captureTargetKind
 * @returns {import('@bug-smasher/web-sdk').CapturedObjectDescriptor}
 */
function toFurnitureDescriptor(item, canvasBox, offsetX, offsetY, captureTargetKind) {
  return {
    id: `furniture-${item.id}`,
    kind: captureTargetKind,
    label: item.name,
    tagName: 'canvas',
    boundingBox: {
      x: roundPx(offsetX + canvasBox.x),
      y: roundPx(offsetY + canvasBox.y),
      width: canvasBox.width,
      height: canvasBox.height,
    },
    attributes: {
      id: item.id,
      type: item.type,
      name: item.name,
      dimensions: `${item.w}" x ${item.d}" x ${item.h}"`,
      position: `(${Math.round(item.x)}", ${Math.round(item.z)}")`,
      angle: `${item.angle}deg`,
      color: item.color,
    },
  };
}

/**
 * Creates a `@bug-smasher/web-sdk` CanvasObjectProvider backed by live 3D
 * camera projections of furniture meshes for single-click and marquee selection.
 * @param {Object} options
 * @param {HTMLCanvasElement} options.canvas
 * @param {THREE.Camera} options.camera
 * @param {() => ReadonlyArray<FurnitureMeshEntry>} options.getFurnitureEntries
 * @param {(a: import('@bug-smasher/web-sdk').BoundingBox, b: import('@bug-smasher/web-sdk').BoundingBox) => boolean} [options.rectsIntersect]
 * @param {import('@bug-smasher/web-sdk').CaptureTargetKind} [options.captureTargetKind]
 * @returns {import('@bug-smasher/web-sdk').CanvasObjectProvider}
 */
export function createThreeFurnitureObjectProvider({
  canvas,
  camera,
  getFurnitureEntries,
  rectsIntersect = defaultRectsIntersect,
  captureTargetKind = DEFAULT_CAPTURE_TARGET_KIND,
}) {
  return {
    id: '3d-planner-furniture',
    canvas,
    hitTest(canvasX, canvasY, viewportX, viewportY) {
      const width = canvas.clientWidth || canvas.width;
      const height = canvas.clientHeight || canvas.height;
      const offsetX = viewportX - canvasX;
      const offsetY = viewportY - canvasY;

      /** @type {{ item: import('../domain/furnitureCatalog.js').FurnitureItem, box: import('@bug-smasher/web-sdk').BoundingBox, distSq: number } | null} */
      let best = null;

      for (const entry of getFurnitureEntries()) {
        const box = projectObject3DToCanvasBox(entry.group, camera, width, height);
        if (!box) {
          continue;
        }
        const inside =
          canvasX >= box.x &&
          canvasX <= box.x + box.width &&
          canvasY >= box.y &&
          canvasY <= box.y + box.height;
        if (!inside) {
          continue;
        }
        const cx = box.x + box.width / 2;
        const cy = box.y + box.height / 2;
        const distSq = (canvasX - cx) ** 2 + (canvasY - cy) ** 2;
        if (!best || distSq < best.distSq) {
          best = { item: entry.item, box, distSq };
        }
      }

      return best
        ? toFurnitureDescriptor(best.item, best.box, offsetX, offsetY, captureTargetKind)
        : null;
    },
    queryRect(canvasRect, viewportRect) {
      const width = canvas.clientWidth || canvas.width;
      const height = canvas.clientHeight || canvas.height;
      const offsetX = viewportRect.x - canvasRect.x;
      const offsetY = viewportRect.y - canvasRect.y;

      /** @type {import('@bug-smasher/web-sdk').CapturedObjectDescriptor[]} */
      const matched = [];
      for (const entry of getFurnitureEntries()) {
        const box = projectObject3DToCanvasBox(entry.group, camera, width, height);
        if (box && rectsIntersect(box, canvasRect)) {
          matched.push(toFurnitureDescriptor(entry.item, box, offsetX, offsetY, captureTargetKind));
        }
      }
      return matched;
    },
  };
}

/**
 * Manages mounting, registering the 3D object provider, and clean disposal of the
 * Bug Smasher floating capture widget.
 */
export class BugSmasherIntegration {
  /**
   * @param {Object} options
   * @param {HTMLCanvasElement} options.canvas
   * @param {THREE.Camera} options.camera
   * @param {() => ReadonlyArray<FurnitureMeshEntry>} options.getFurnitureEntries
   */
  constructor({ canvas, camera, getFurnitureEntries }) {
    this.canvas = canvas;
    this.camera = camera;
    this.getFurnitureEntries = getFurnitureEntries;
    /** @type {import('@bug-smasher/web-sdk').MountedBugSmasherWidget | null} */
    this.mountedWidget = null;
    /** @type {(() => void) | null} */
    this.unregisterProvider = null;
    this.disposed = false;
  }

  /**
   * @returns {boolean}
   */
  isActive() {
    return this.mountedWidget !== null;
  }

  /**
   * Initializes and mounts the widget when runtime config is available.
   * Dynamically imports `@bug-smasher/web-sdk` only when enabled so the SDK
   * stays out of the initial entry bundle when unconfigured or disabled.
   * @param {Partial<PlannerBugSmasherConfig> | null} [overrideConfig]
   * @returns {Promise<boolean>}
   */
  async initialize(overrideConfig) {
    this.destroy();
    this.disposed = false;

    const config =
      overrideConfig !== undefined
        ? normalizeBugSmasherConfig(overrideConfig)
        : await resolveBugSmasherRuntimeConfig();

    if (!config || this.disposed) {
      return false;
    }

    const sdk = await import('@bug-smasher/web-sdk');
    if (this.disposed) {
      return false;
    }

    const mounted = sdk.mountBugSmasherWidget({
      endpoint: config.endpoint,
      ingestKey: config.ingestKey,
      ...(config.projectId ? { projectId: config.projectId } : {}),
      appVersion: config.appVersion,
      platform: sdk.BugPlatform.Web,
      appParadigm: sdk.AppParadigm.WebHybridDataApp,
      capabilities: [
        sdk.AppCapability.DomInspection,
        sdk.AppCapability.ComputedCss,
        sdk.AppCapability.WebGl,
        sdk.AppCapability.ConsoleLogs,
        sdk.AppCapability.NetworkLogs,
      ],
      captureConsole: true,
      captureNetwork: true,
      captureWasm: false,
      captureComputedCss: true,
      corner: toSdkWidgetCorner(config.corner, sdk),
      theme: toSdkWidgetTheme(config.theme, sdk),
      label: config.label,
      hotkey: config.hotkey,
    });

    this.mountedWidget = mounted;
    this.unregisterProvider = mounted.client.registerObjectProvider(
      createThreeFurnitureObjectProvider({
        canvas: this.canvas,
        camera: this.camera,
        getFurnitureEntries: this.getFurnitureEntries,
        rectsIntersect: sdk.rectsIntersect,
        captureTargetKind: sdk.CaptureTargetKind.CanvasObject,
      })
    );

    return true;
  }

  destroy() {
    this.disposed = true;
    this.unregisterProvider?.();
    this.unregisterProvider = null;
    this.mountedWidget?.destroy();
    this.mountedWidget = null;
  }
}
