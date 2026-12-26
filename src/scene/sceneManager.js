import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/**
 * Owns the core Three.js renderer, scene, camera, OrbitControls, lighting,
 * top-level scene groups, resize observer, and animation loop.
 */
export class SceneManager {
  /**
   * @param {HTMLElement} container
   * @param {import('../domain/roomConfig.js').RoomConfig} initialRoomConfig
   */
  constructor(container, initialRoomConfig) {
    this.container = container;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#1a1d24');

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    this.camera = new THREE.PerspectiveCamera(48, width / height, 1, 1500);
    this.camera.position.set(170, 145, 225);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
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

    this.addLights();

    this.roomGroup = new THREE.Group();
    this.furnitureGroup = new THREE.Group();
    this.helpersGroup = new THREE.Group();
    this.scene.add(this.roomGroup, this.furnitureGroup, this.helpersGroup);

    /** @type {Array<() => void>} */
    this.frameCallbacks = [];
    /** @type {number | null} */
    this.rafId = null;

    /** @private */
    this.handleResize = () => {
      const nextWidth = this.container.clientWidth || window.innerWidth;
      const nextHeight = this.container.clientHeight || window.innerHeight;
      this.camera.aspect = nextWidth / nextHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(nextWidth, nextHeight);
    };
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('orientationchange', this.handleResize);
    window.visualViewport?.addEventListener('resize', this.handleResize);
  }

  /**
   * @private
   */
  addLights() {
    // Calibrated for modern Three.js lighting pipeline
    const hemi = new THREE.HemisphereLight('#fff8eb', '#524b42', 1.15);
    this.scene.add(hemi);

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
  }

  /**
   * Registers a callback invoked once per rendered frame.
   * @param {() => void} callback
   */
  registerFrameCallback(callback) {
    this.frameCallbacks.push(callback);
  }

  /**
   * Starts the requestAnimationFrame render loop.
   */
  start() {
    if (this.rafId !== null) {
      return;
    }
    const tick = () => {
      this.rafId = window.requestAnimationFrame(tick);
      this.controls.update();
      for (const callback of this.frameCallbacks) {
        callback();
      }
      this.renderer.render(this.scene, this.camera);
    };
    tick();
  }

  /**
   * Stops the animation loop and releases renderer/listener resources.
   */
  destroy() {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('orientationchange', this.handleResize);
    window.visualViewport?.removeEventListener('resize', this.handleResize);
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
