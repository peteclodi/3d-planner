import * as THREE from 'three';

/**
 * Creates a deterministic pseudo-random generator (mulberry32) so procedural
 * textures render consistently across reloads.
 * @param {number} seed
 * @returns {() => number}
 */
function createSeededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates and caches offline-ready procedural Three.js textures.
 * Owns the lifecycle of all cached textures (`dispose()`).
 */
export class TextureProvider {
  constructor() {
    /** @type {THREE.CanvasTexture | null} */
    this.pineTexture = null;
    /** @type {THREE.CanvasTexture | null} */
    this.carpetTexture = null;
    /** @type {THREE.CanvasTexture | null} */
    this.glassBlockTexture = null;
  }

  /**
   * Returns the knotty pine plank texture.
   * @returns {THREE.CanvasTexture}
   */
  getPineTexture() {
    if (!this.pineTexture) {
      this.pineTexture = this.createPineTexture();
    }
    return this.pineTexture;
  }

  /**
   * Returns the neutral carpet texture.
   * @returns {THREE.CanvasTexture}
   */
  getCarpetTexture() {
    if (!this.carpetTexture) {
      this.carpetTexture = this.createCarpetTexture();
    }
    return this.carpetTexture;
  }

  /**
   * Returns the translucent glass block window texture.
   * @returns {THREE.CanvasTexture}
   */
  getGlassBlockTexture() {
    if (!this.glassBlockTexture) {
      this.glassBlockTexture = this.createGlassBlockTexture();
    }
    return this.glassBlockTexture;
  }

  /**
   * Returns the set of shared textures owned by this provider so callers can
   * avoid disposing them when rebuilding room or furniture meshes.
   * @returns {Set<THREE.Texture>}
   */
  getSharedTextures() {
    /** @type {Set<THREE.Texture>} */
    const set = new Set();
    if (this.pineTexture) {
      set.add(this.pineTexture);
    }
    if (this.carpetTexture) {
      set.add(this.carpetTexture);
    }
    if (this.glassBlockTexture) {
      set.add(this.glassBlockTexture);
    }
    return set;
  }

  /**
   * Disposes all cached textures.
   */
  dispose() {
    this.pineTexture?.dispose();
    this.carpetTexture?.dispose();
    this.glassBlockTexture?.dispose();
    this.pineTexture = null;
    this.carpetTexture = null;
    this.glassBlockTexture = null;
  }

  /**
   * @private
   * @returns {THREE.CanvasTexture}
   */
  createPineTexture() {
    const rand = createSeededRandom(101);
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to create 2D context for pine texture.');
    }

    ctx.fillStyle = '#9c5a2b';
    ctx.fillRect(0, 0, 512, 512);

    const plankCount = 8;
    const plankW = 512 / plankCount;

    for (let i = 0; i < plankCount; i++) {
      const x0 = i * plankW;
      const shade = (Math.sin(i * 2.7) * 14) | 0;
      const r = Math.min(255, Math.max(0, 152 + shade));
      const g = Math.min(255, Math.max(0, 92 + ((shade * 0.6) | 0)));
      const b = Math.min(255, Math.max(0, 44 + ((shade * 0.3) | 0)));
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(x0, 0, plankW, 512);

      for (let gIdx = 0; gIdx < 32; gIdx++) {
        const gx = x0 + rand() * plankW;
        ctx.strokeStyle = rand() > 0.5 ? 'rgba(85, 42, 16, 0.22)' : 'rgba(205, 138, 76, 0.16)';
        ctx.lineWidth = 1 + rand() * 1.8;
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.bezierCurveTo(
          gx + (rand() - 0.5) * 12,
          170,
          gx + (rand() - 0.5) * 12,
          340,
          gx + (rand() - 0.5) * 6,
          512
        );
        ctx.stroke();
      }

      const knots = 1 + (i % 3 === 0 ? 1 : 0);
      for (let k = 0; k < knots; k++) {
        const kx = x0 + 12 + rand() * (plankW - 24);
        const ky = 40 + rand() * 432;
        const kr = 4 + rand() * 5;
        const grad = ctx.createRadialGradient(kx, ky, 1, kx, ky, kr * 2.2);
        grad.addColorStop(0, 'rgba(55, 25, 8, 0.85)');
        grad.addColorStop(0.5, 'rgba(85, 42, 14, 0.45)');
        grad.addColorStop(1, 'rgba(152, 92, 44, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(kx, ky, kr * 0.9, kr * 1.8, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = 'rgba(42, 18, 6, 0.65)';
      ctx.fillRect(x0, 0, 2.5, 512);
      ctx.fillStyle = 'rgba(230, 175, 120, 0.18)';
      ctx.fillRect(x0 + 2.5, 0, 1.5, 512);
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(2, 1);
    return texture;
  }

  /**
   * @private
   * @returns {THREE.CanvasTexture}
   */
  createCarpetTexture() {
    const rand = createSeededRandom(202);
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to create 2D context for carpet texture.');
    }

    ctx.fillStyle = '#9a958d';
    ctx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 6500; i++) {
      const x = rand() * 256;
      const y = rand() * 256;
      const v = 135 + Math.floor(rand() * 38);
      ctx.fillStyle = `rgb(${v + 4}, ${v}, ${v - 7})`;
      ctx.fillRect(x, y, 2, 2);
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(4, 6);
    return texture;
  }

  /**
   * @private
   * @returns {THREE.CanvasTexture}
   */
  createGlassBlockTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to create 2D context for glass block texture.');
    }

    ctx.fillStyle = '#cbe7f0';
    ctx.fillRect(0, 0, 256, 256);

    const cols = 4;
    const rows = 6;
    const bw = 256 / cols;
    const bh = 256 / rows;

    for (let r = 0; r < rows; r++) {
      for (let col = 0; col < cols; col++) {
        const x = col * bw;
        const y = r * bh;
        const grad = ctx.createRadialGradient(
          x + bw / 2,
          y + bh / 2,
          4,
          x + bw / 2,
          y + bh / 2,
          bw * 0.7
        );
        grad.addColorStop(0, '#f4fbff');
        grad.addColorStop(0.7, '#aed8e6');
        grad.addColorStop(1, '#79a8b8');
        ctx.fillStyle = grad;
        ctx.fillRect(x + 3, y + 3, bw - 6, bh - 6);
        ctx.strokeStyle = '#dde5e8';
        ctx.lineWidth = 4;
        ctx.strokeRect(x + 2, y + 2, bw - 4, bh - 4);
      }
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }
}
