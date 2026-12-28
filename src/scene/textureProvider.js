import * as THREE from 'three';
import { GlassBlockLayout } from '../domain/enums.js';

const VALID_GB_LAYOUTS = new Set(Object.values(GlassBlockLayout));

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
    this.sulleyFurTexture = null;
    /** @type {THREE.CanvasTexture | null} */
    this.sulleyIrisTexture = null;
    /** @type {THREE.CanvasTexture | null} */
    this.mikeSkinTexture = null;
    /** @type {THREE.CanvasTexture | null} */
    this.mikeIrisTexture = null;
    /** @type {THREE.CanvasTexture | null} */
    this.monsterPortalTexture = null;
    /** @type {THREE.CanvasTexture | null} */
    this.wallClockFaceTexture = null;
    /** @type {Map<string, THREE.CanvasTexture>} */
    this.glassBlockTextures = new Map();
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
   * Returns a cached translucent glass block window texture for the given grid and pattern.
   * @param {number} [cols=2]
   * @param {number} [rows=4]
   * @param {import('../domain/enums.js').GlassBlockLayoutValue} [layout='grid']
   * @returns {THREE.CanvasTexture}
   */
  getGlassBlockTexture(cols = 2, rows = 4, layout = GlassBlockLayout.GRID) {
    const safeCols = Math.min(12, Math.max(1, Math.round(Number.isFinite(cols) ? cols : 2)));
    const safeRows = Math.min(12, Math.max(1, Math.round(Number.isFinite(rows) ? rows : 4)));
    const safeLayout = VALID_GB_LAYOUTS.has(layout) ? layout : GlassBlockLayout.GRID;
    const cacheKey = `${safeCols}x${safeRows}:${safeLayout}`;
    let texture = this.glassBlockTextures.get(cacheKey);
    if (!texture) {
      texture = this.createGlassBlockTexture(safeCols, safeRows, safeLayout);
      this.glassBlockTextures.set(cacheKey, texture);
    }
    return texture;
  }

  /**
   * Returns a cached painterly teal fur texture with organic purple spots for Sulley.
   * Returns null when running outside a browser DOM (e.g., headless unit tests).
   * @returns {THREE.CanvasTexture | null}
   */
  getSulleyFurTexture() {
    if (typeof document === 'undefined') {
      return null;
    }
    if (!this.sulleyFurTexture) {
      this.sulleyFurTexture = this.createSulleyFurTexture();
    }
    return this.sulleyFurTexture;
  }

  /**
   * Returns a cached sapphire-blue iris texture for Sulley's eyes.
   * @returns {THREE.CanvasTexture | null}
   */
  getSulleyIrisTexture() {
    if (typeof document === 'undefined') {
      return null;
    }
    if (!this.sulleyIrisTexture) {
      this.sulleyIrisTexture = this.createRadialIrisTexture(
        '#1d4ed8',
        '#3b82f6',
        '#93c5fd',
        '#172554',
        505
      );
    }
    return this.sulleyIrisTexture;
  }

  /**
   * Returns a cached mottled lime-green skin texture for Mike Wazowski.
   * @returns {THREE.CanvasTexture | null}
   */
  getMikeSkinTexture() {
    if (typeof document === 'undefined') {
      return null;
    }
    if (!this.mikeSkinTexture) {
      this.mikeSkinTexture = this.createMikeSkinTexture();
    }
    return this.mikeSkinTexture;
  }

  /**
   * Returns a cached luminous emerald/lime-green cyclops iris texture for Mike Wazowski.
   * @returns {THREE.CanvasTexture | null}
   */
  getMikeIrisTexture() {
    if (typeof document === 'undefined') {
      return null;
    }
    if (!this.mikeIrisTexture) {
      this.mikeIrisTexture = this.createRadialIrisTexture(
        '#10b981',
        '#22c55e',
        '#bef264',
        '#065f46',
        606
      );
    }
    return this.mikeIrisTexture;
  }

  /**
   * Returns a cached deep Monstropolis portal backdrop texture.
   * @returns {THREE.CanvasTexture | null}
   */
  getMonsterPortalTexture() {
    if (typeof document === 'undefined') {
      return null;
    }
    if (!this.monsterPortalTexture) {
      this.monsterPortalTexture = this.createMonsterPortalTexture();
    }
    return this.monsterPortalTexture;
  }

  /**
   * Returns a cached analog wall clock dial texture.
   * Returns null when running outside a browser DOM (e.g., headless unit tests).
   * @returns {THREE.CanvasTexture | null}
   */
  getWallClockFaceTexture() {
    if (typeof document === 'undefined') {
      return null;
    }
    if (!this.wallClockFaceTexture) {
      this.wallClockFaceTexture = this.createWallClockFaceTexture();
    }
    return this.wallClockFaceTexture;
  }

  /**
   * Returns the set of shared textures owned by this provider so callers can
   * avoid disposing them when rebuilding room or furniture meshes.
   * @returns {Set<THREE.Texture>}
   */
  getSharedTextures() {
    /** @type {Set<THREE.Texture>} */
    const set = new Set();
    const singles = [
      this.pineTexture,
      this.carpetTexture,
      this.sulleyFurTexture,
      this.sulleyIrisTexture,
      this.mikeSkinTexture,
      this.mikeIrisTexture,
      this.monsterPortalTexture,
      this.wallClockFaceTexture,
    ];
    for (const tex of singles) {
      if (tex) {
        set.add(tex);
      }
    }
    for (const texture of this.glassBlockTextures.values()) {
      set.add(texture);
    }
    return set;
  }

  /**
   * Disposes all cached textures.
   */
  dispose() {
    this.pineTexture?.dispose();
    this.carpetTexture?.dispose();
    this.sulleyFurTexture?.dispose();
    this.sulleyIrisTexture?.dispose();
    this.mikeSkinTexture?.dispose();
    this.mikeIrisTexture?.dispose();
    this.monsterPortalTexture?.dispose();
    this.wallClockFaceTexture?.dispose();
    for (const texture of this.glassBlockTextures.values()) {
      texture.dispose();
    }
    this.pineTexture = null;
    this.carpetTexture = null;
    this.sulleyFurTexture = null;
    this.sulleyIrisTexture = null;
    this.mikeSkinTexture = null;
    this.mikeIrisTexture = null;
    this.monsterPortalTexture = null;
    this.wallClockFaceTexture = null;
    this.glassBlockTextures.clear();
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
   * Draws a single glass block cell clipped to the canvas bounds.
   * @private
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} x
   * @param {number} y
   * @param {number} w
   * @param {number} h
   * @param {number} pad
   * @param {boolean} isInnerBordered
   */
  drawGlassBlockCell(ctx, x, y, w, h, pad, isInnerBordered) {
    if (w <= pad * 1.5 || h <= pad * 1.5) {
      return;
    }
    const outerRadius = Math.max(pad + 2, Math.min(w, h) * 0.72);
    const grad = ctx.createRadialGradient(
      x + w / 2,
      y + h / 2,
      Math.max(1, pad),
      x + w / 2,
      y + h / 2,
      outerRadius
    );
    if (isInnerBordered) {
      grad.addColorStop(0, '#f8fdff');
      grad.addColorStop(0.65, '#c8e4f4');
      grad.addColorStop(1, '#8fb8ce');
    } else {
      grad.addColorStop(0, '#f4fbff');
      grad.addColorStop(0.7, '#aed8e6');
      grad.addColorStop(1, '#79a8b8');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(x + pad, y + pad, w - pad * 2, h - pad * 2);
    ctx.strokeStyle = isInnerBordered ? '#e9f2f7' : '#dde5e8';
    ctx.lineWidth = Math.max(2, pad);
    ctx.strokeRect(x + pad * 0.6, y + pad * 0.6, w - pad * 1.2, h - pad * 1.2);
  }

  /**
   * @private
   * @param {number} cols
   * @param {number} rows
   * @param {import('../domain/enums.js').GlassBlockLayoutValue} layout
   * @returns {THREE.CanvasTexture}
   */
  createGlassBlockTexture(cols, rows, layout) {
    const cellSize = 64;
    const canvas = document.createElement('canvas');
    canvas.width = Math.min(1024, cols * cellSize);
    canvas.height = Math.min(1024, rows * cellSize);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to create 2D context for glass block texture.');
    }

    ctx.fillStyle = '#cbe7f0';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const bw = canvas.width / cols;
    const bh = canvas.height / rows;
    const pad = Math.max(2, Math.round(Math.min(bw, bh) * 0.06));

    for (let r = 0; r < rows; r++) {
      const y = r * bh;
      if (layout === GlassBlockLayout.STAGGERED && r % 2 === 1) {
        this.drawGlassBlockCell(ctx, -bw / 2, y, bw, bh, pad, false);
        for (let col = 0; col < cols; col++) {
          this.drawGlassBlockCell(ctx, col * bw + bw / 2, y, bw, bh, pad, false);
        }
        continue;
      }

      for (let col = 0; col < cols; col++) {
        const isEdge = r === 0 || r === rows - 1 || col === 0 || col === cols - 1;
        const isInnerBordered = layout === GlassBlockLayout.BORDERED && !isEdge;
        this.drawGlassBlockCell(ctx, col * bw, y, bw, bh, pad, isInnerBordered);
      }
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  /**
   * @private
   * @returns {THREE.CanvasTexture}
   */
  createSulleyFurTexture() {
    const rand = createSeededRandom(404);
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to create 2D context for Sulley fur texture.');
    }

    const baseGrad = ctx.createLinearGradient(0, 0, 0, 512);
    baseGrad.addColorStop(0, '#26add9');
    baseGrad.addColorStop(0.5, '#2ec0e3');
    baseGrad.addColorStop(1, '#1d8eb8');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, 512, 512);

    // Large organic violet-magenta fur spots with soft blended edges
    const spotColors = [
      'rgba(126, 34, 206, 0.92)',
      'rgba(147, 51, 234, 0.88)',
      'rgba(168, 85, 247, 0.84)',
    ];
    const spotCount = 28;
    for (let i = 0; i < spotCount; i++) {
      const sx = rand() * 512;
      const sy = rand() * 512;
      const rx = 20 + rand() * 38;
      const ry = 16 + rand() * 30;
      const rot = rand() * Math.PI;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(rot);
      const grad = ctx.createRadialGradient(0, 0, 3, 0, 0, Math.max(rx, ry));
      grad.addColorStop(0, spotColors[i % spotColors.length]);
      grad.addColorStop(0.62, 'rgba(139, 92, 246, 0.62)');
      grad.addColorStop(1, 'rgba(46, 192, 227, 0)');
      ctx.fillStyle = grad;
      ctx.scale(1, ry / rx);
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Layered vertical fur strand strokes blending spots organically into the coat
    for (let s = 0; s < 5200; s++) {
      const fx = rand() * 512;
      const fy = rand() * 512;
      const len = 6 + rand() * 14;
      ctx.strokeStyle = rand() > 0.45 ? 'rgba(147, 232, 255, 0.28)' : 'rgba(12, 82, 118, 0.22)';
      ctx.lineWidth = 0.8 + rand() * 1.1;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.quadraticCurveTo(
        fx + (rand() - 0.5) * 4,
        fy + len * 0.5,
        fx + (rand() - 0.5) * 5,
        fy + len
      );
      ctx.stroke();
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    return texture;
  }

  /**
   * @private
   * @returns {THREE.CanvasTexture}
   */
  createMikeSkinTexture() {
    const rand = createSeededRandom(515);
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to create 2D context for Mike skin texture.');
    }

    const grad = ctx.createRadialGradient(128, 104, 16, 128, 128, 152);
    grad.addColorStop(0, '#9ce32b');
    grad.addColorStop(0.55, '#82c91e');
    grad.addColorStop(1, '#5f9e10');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 1800; i++) {
      const x = rand() * 256;
      const y = rand() * 256;
      const r = 0.6 + rand() * 1.4;
      ctx.fillStyle = rand() > 0.5 ? 'rgba(217, 249, 157, 0.14)' : 'rgba(63, 98, 18, 0.16)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  /**
   * @private
   * @param {string} outerColor
   * @param {string} midColor
   * @param {string} innerColor
   * @param {string} limbalColor
   * @param {number} seed
   * @returns {THREE.CanvasTexture}
   */
  createRadialIrisTexture(outerColor, midColor, innerColor, limbalColor, seed) {
    const rand = createSeededRandom(seed);
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to create 2D context for iris texture.');
    }

    const cx = 128;
    const cy = 128;
    const r = 120;
    const irisGrad = ctx.createRadialGradient(cx, cy, 34, cx, cy, r);
    irisGrad.addColorStop(0, innerColor);
    irisGrad.addColorStop(0.55, midColor);
    irisGrad.addColorStop(0.88, outerColor);
    irisGrad.addColorStop(1, limbalColor);
    ctx.fillStyle = irisGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // Radial iris fibers
    for (let i = 0; i < 160; i++) {
      const angle = (i / 160) * Math.PI * 2 + (rand() - 0.5) * 0.03;
      const start = 40 + rand() * 14;
      const end = 98 + rand() * 18;
      ctx.strokeStyle = rand() > 0.5 ? 'rgba(255, 255, 255, 0.22)' : 'rgba(0, 0, 0, 0.2)';
      ctx.lineWidth = 1.2 + rand() * 1.4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * start, cy + Math.sin(angle) * start);
      ctx.lineTo(cx + Math.cos(angle) * end, cy + Math.sin(angle) * end);
      ctx.stroke();
    }

    // Crisp pupil
    ctx.fillStyle = '#090d16';
    ctx.beginPath();
    ctx.arc(cx, cy, 46, 0, Math.PI * 2);
    ctx.fill();

    // Dual specular catchlights
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.beginPath();
    ctx.ellipse(cx - 30, cy - 34, 16, 12, -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.beginPath();
    ctx.arc(cx + 22, cy + 28, 7, 0, Math.PI * 2);
    ctx.fill();

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  /**
   * @private
   * @returns {THREE.CanvasTexture}
   */
  createMonsterPortalTexture() {
    const rand = createSeededRandom(707);
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to create 2D context for monster portal texture.');
    }

    const bg = ctx.createRadialGradient(256, 230, 18, 256, 256, 330);
    bg.addColorStop(0, '#2a1f5e');
    bg.addColorStop(0.45, '#14264a');
    bg.addColorStop(0.8, '#0b1126');
    bg.addColorStop(1, '#050712');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle dimensional nebula wisps (teal + violet)
    for (let i = 0; i < 8; i++) {
      const nx = 90 + rand() * 332;
      const ny = 80 + rand() * 340;
      const nr = 70 + rand() * 90;
      const nGrad = ctx.createRadialGradient(nx, ny, 4, nx, ny, nr);
      nGrad.addColorStop(0, i % 2 === 0 ? 'rgba(56, 189, 248, 0.16)' : 'rgba(167, 139, 250, 0.18)');
      nGrad.addColorStop(1, 'rgba(10, 14, 34, 0)');
      ctx.fillStyle = nGrad;
      ctx.beginPath();
      ctx.arc(nx, ny, nr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Distant floating scare-door silhouettes on the horizon
    const doorColors = [
      'rgba(251, 191, 36, 0.25)',
      'rgba(94, 234, 212, 0.22)',
      'rgba(192, 132, 252, 0.22)',
    ];
    for (let d = 0; d < 6; d++) {
      const dx = 68 + d * 68 + (rand() - 0.5) * 18;
      const dy = 210 + (rand() - 0.5) * 100;
      const dw = 14 + rand() * 10;
      const dh = 26 + rand() * 16;
      ctx.fillStyle = doorColors[d % doorColors.length];
      ctx.fillRect(dx, dy, dw, dh);
      ctx.fillStyle = 'rgba(254, 243, 199, 0.45)';
      ctx.fillRect(dx + dw * 0.22, dy + dh * 0.18, dw * 0.56, dh * 0.24);
    }

    // Starfield / glowing dust motes
    for (let s = 0; s < 190; s++) {
      const sx = rand() * 512;
      const sy = rand() * 512;
      const sr = 0.7 + rand() * 1.9;
      ctx.fillStyle =
        s % 5 === 0
          ? 'rgba(125, 211, 252, 0.85)'
          : s % 7 === 0
            ? 'rgba(216, 180, 254, 0.8)'
            : 'rgba(248, 250, 252, 0.65)';
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  /**
   * Creates a crisp 512×512 ivory analog clock dial face with tick marks and numerals.
   * @private
   * @returns {THREE.CanvasTexture}
   */
  createWallClockFaceTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to create 2D context for wall clock face texture.');
    }

    const cx = 256;
    const cy = 256;
    const outerR = 248;

    const bg = ctx.createRadialGradient(cx, cy - 28, 12, cx, cy, outerR);
    bg.addColorStop(0, '#ffffff');
    bg.addColorStop(0.86, '#fdfdfd');
    bg.addColorStop(1, '#e5e7eb');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.fill();

    // Subtle inner decorative ring
    ctx.strokeStyle = 'rgba(17, 24, 39, 0.16)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, 156, 0, Math.PI * 2);
    ctx.stroke();

    // 60 minute ticks and 12 bold hour ticks
    for (let i = 0; i < 60; i++) {
      const isHour = i % 5 === 0;
      const angle = (i / 60) * Math.PI * 2 - Math.PI / 2;
      const innerR = isHour ? 208 : 224;
      const tickOuterR = 238;
      ctx.strokeStyle = isHour ? '#111827' : '#374151';
      ctx.lineWidth = isHour ? 9 : 4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * innerR, cy + Math.sin(angle) * innerR);
      ctx.lineTo(cx + Math.cos(angle) * tickOuterR, cy + Math.sin(angle) * tickOuterR);
      ctx.stroke();
    }

    // Crisp bold hour numerals 12, 1..11
    ctx.fillStyle = '#111827';
    ctx.font = '800 48px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const numR = 178;
    for (let n = 1; n <= 12; n++) {
      const angle = (n / 12) * Math.PI * 2 - Math.PI / 2;
      const nx = cx + Math.cos(angle) * numR;
      const ny = cy + Math.sin(angle) * numR;
      ctx.fillText(String(n), nx, ny);
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }
}
