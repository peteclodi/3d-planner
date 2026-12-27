import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/**
 * @typedef {Object} SceneManagerOptions
 * @property {() => void} [onContextLost]
 * @property {() => void} [onContextRestored]
 */

/**
 * Owns the core Three.js renderer, scene, camera, OrbitControls, lighting,
 * top-level scene groups, resize observer, context-loss handlers, and animation loop.
 */
export class SceneManager {
  /**
   * @param {HTMLElement} container
   * @param {import('../domain/roomConfig.js').RoomConfig} initialRoomConfig
   * @param {SceneManagerOptions} [options]
   */
  constructor(container, initialRoomConfig, options = {}) {
    this.container = container;
    this.onContextLost = options.onContextLost ?? null;
    this.onContextRestored = options.onContextRestored ?? null;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#1a1d24');

    const width = Math.max(1, container.clientWidth || window.innerWidth);
    const height = Math.max(1, container.clientHeight || window.innerHeight);

    this.camera = new THREE.PerspectiveCamera(48, width / height, 1, 1500);
    this.camera.position.set(170, 145, 225);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      preserveDrawingBuffer: true,
      stencil: true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.setAttribute('aria-label', 'Interactive 3D room layout canvas');
    this.container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.target.set(initialRoomConfig.width / 2, 26, initialRoomConfig.length / 2);
    this.controls.update();

    const lights = this.addLights();
    this.hemiLight = lights.hemiLight;
    this.dirLight = lights.dirLight;
    this.warmLampLight = lights.warmLampLight;

    this.roomGroup = new THREE.Group();
    this.furnitureGroup = new THREE.Group();
    this.helpersGroup = new THREE.Group();
    this.scene.add(this.roomGroup, this.furnitureGroup, this.helpersGroup);

    /** @type {Array<(elapsedSeconds: number) => void>} */
    this.frameCallbacks = [];
    /** @type {number} */
    this.startPerfMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    /** @type {number | null} */
    this.rafId = null;
    /** @type {boolean} */
    this.loopActive = false;
    /** @type {boolean} */
    this.isContextLost = false;

    /** @private */
    this.handleResize = () => {
      const nextWidth = Math.max(1, this.container.clientWidth || window.innerWidth);
      const nextHeight = Math.max(1, this.container.clientHeight || window.innerHeight);
      this.camera.aspect = nextWidth / nextHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(nextWidth, nextHeight);
    };

    /** @private */
    this.handleContextLost = (/** @type {Event} */ event) => {
      event.preventDefault();
      this.isContextLost = true;
      this.stopLoop();
      this.onContextLost?.();
    };

    /** @private */
    this.handleContextRestored = () => {
      this.isContextLost = false;
      this.handleResize();
      if (this.loopActive) {
        this.start();
      }
      this.onContextRestored?.();
    };

    /** @type {ResizeObserver | null} */
    this.resizeObserver =
      typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.handleResize()) : null;
    this.resizeObserver?.observe(this.container);

    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('orientationchange', this.handleResize);
    window.visualViewport?.addEventListener('resize', this.handleResize);
  }

  /**
   * @private
   * @returns {{ hemiLight: THREE.HemisphereLight, dirLight: THREE.DirectionalLight, warmLampLight: THREE.PointLight }}
   */
  addLights() {
    // Calibrated for modern Three.js lighting pipeline
    const hemiLight = new THREE.HemisphereLight('#fff8eb', '#524b42', 1.15);
    this.scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight('#fff2dc', 1.35);
    dirLight.position.set(120, 220, 140);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.set(2048, 2048);
    dirLight.shadow.camera.near = 20;
    dirLight.shadow.camera.far = 500;
    dirLight.shadow.camera.left = -180;
    dirLight.shadow.camera.right = 180;
    dirLight.shadow.camera.top = 180;
    dirLight.shadow.camera.bottom = -180;
    dirLight.shadow.bias = -0.0005;
    this.scene.add(dirLight);

    // decay=0 keeps the warm corner accent consistent across inch-scale distances
    const warmLampLight = new THREE.PointLight('#ffd29d', 0.45, 200, 0);
    warmLampLight.position.set(18, 52, 22);
    this.scene.add(warmLampLight);

    return { hemiLight, dirLight, warmLampLight };
  }

  /**
   * Gently shifts ambient/directional lighting mood between daytime and nighttime
   * while keeping room geometry clearly legible.
   * @param {boolean} isNighttime
   */
  setNighttime(isNighttime) {
    if (isNighttime) {
      this.scene.background = new THREE.Color('#101422');
      this.hemiLight.color.set('#b8c7ff');
      this.hemiLight.groundColor.set('#2b2f45');
      this.hemiLight.intensity = 0.85;
      this.dirLight.color.set('#cad8ff');
      this.dirLight.intensity = 0.82;
      this.warmLampLight.color.set('#ffc987');
      this.warmLampLight.intensity = 0.72;
      return;
    }
    this.scene.background = new THREE.Color('#1a1d24');
    this.hemiLight.color.set('#fff8eb');
    this.hemiLight.groundColor.set('#524b42');
    this.hemiLight.intensity = 1.15;
    this.dirLight.color.set('#fff2dc');
    this.dirLight.intensity = 1.35;
    this.warmLampLight.color.set('#ffd29d');
    this.warmLampLight.intensity = 0.45;
  }

  /**
   * Registers a callback invoked once per rendered frame.
   * @param {(elapsedSeconds: number) => void} callback
   */
  registerFrameCallback(callback) {
    this.frameCallbacks.push(callback);
  }

  /**
   * Starts the requestAnimationFrame render loop.
   */
  start() {
    this.loopActive = true;
    if (this.rafId !== null || this.isContextLost) {
      return;
    }
    const tick = () => {
      if (this.isContextLost) {
        this.rafId = null;
        return;
      }
      this.rafId = window.requestAnimationFrame(tick);
      this.controls.update();
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const elapsedSeconds = Math.max(0, (now - this.startPerfMs) / 1000);
      for (const callback of this.frameCallbacks) {
        callback(elapsedSeconds);
      }
      this.renderer.render(this.scene, this.camera);
    };
    tick();
  }

  /**
   * Cancels the currently scheduled animation frame, if any.
   * @private
   */
  stopLoop() {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  /**
   * Stops the animation loop and releases renderer/observer/listener resources.
   */
  destroy() {
    this.loopActive = false;
    this.stopLoop();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener(
      'webglcontextrestored',
      this.handleContextRestored
    );
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('orientationchange', this.handleResize);
    window.visualViewport?.removeEventListener('resize', this.handleResize);
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
