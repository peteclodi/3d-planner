/**
 * Three.js PBR MaterialProvider resolving `MaterialSpec`s, `< 64 KB` `256x256` WebP swatches
 * (inline base64, local bytes, or lazy Cloud Storage blobs), and deterministic offline procedural
 * textures (`HARDWOOD_PLANK`, `HERRINGBONE`, `TILE`, `VINYL`, `CARPET`, `UPHOLSTERY`, `WALL_PAINT`)
 * with physical inch UV repeat scaling, luminance micro-bump maps, and strict GPU disposal.
 */

import * as THREE from 'three';
import { FlooringKind, MaterialCategory, RugPattern } from '../domain/enums.js';
import { clamp } from '../domain/geometryMath.js';
import {
  createMaterialSpec,
  DEFAULT_MATERIAL_HEX,
  isValidFlooringKind,
  isValidWebpMagicBytes,
  normalizeHexColor,
  resolveFlooringKindForMaterial,
  SWATCH_DIMENSION_PX,
} from '../domain/materialModel.js';
import { decodeValidatedWebpBase64 } from '../state/houseStore.js';

const BUMP_SCALE_DEFAULT = 0.16;
const SIZE = SWATCH_DIMENSION_PX; // 256

/**
 * Deterministic mulberry32 PRNG for repeatable procedural surface textures.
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
 * Hashes a string into an unsigned 32-bit integer seed.
 * @param {string} text
 * @returns {number}
 */
function hashSeed(text) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/**
 * Parses a `#rrggbb` hex color into `{ r, g, b }` bytes (`0..255`).
 * @param {string | null | undefined} hex
 * @param {string} [fallback=DEFAULT_MATERIAL_HEX]
 * @returns {{ r: number, g: number, b: number }}
 */
function hexToRgbBytes(hex, fallback = DEFAULT_MATERIAL_HEX) {
  const clean = normalizeHexColor(hex, fallback);
  return {
    r: Number.parseInt(clean.slice(1, 3), 16),
    g: Number.parseInt(clean.slice(3, 5), 16),
    b: Number.parseInt(clean.slice(5, 7), 16),
  };
}

/**
 * Clamps a channel value to `0..255` integer byte.
 * @param {number} v
 * @returns {number}
 */
function clampByte(v) {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Normalizes `THREE.ExtrudeGeometry` floor XZ coordinates into `[0..1] × [0..1]` UV space
 * across `(bounds.width, bounds.length)` after `geometry.rotateX(Math.PI * 0.5)` so physical inch
 * `texture.repeat.set(spanUIn / repeatWidthIn, spanVIn / repeatHeightIn)` tiles identically on
 * N-gon polygon and Dollhouse floors as on rectangular `BoxGeometry` floors.
 * @param {THREE.BufferGeometry} geometry
 * @param {{ minX: number, minZ: number, width: number, length: number }} bounds
 */
export function normalizeExtrudedFloorUVs(geometry, bounds) {
  const posAttr = geometry.getAttribute('position');
  const uvAttr = geometry.getAttribute('uv');
  if (!posAttr || !uvAttr) {
    return;
  }
  const spanX = Math.max(1, bounds.width);
  const spanZ = Math.max(1, bounds.length);
  for (let i = 0; i < posAttr.count; i += 1) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    uvAttr.setXY(i, (x - bounds.minX) / spanX, (z - bounds.minZ) / spanZ);
  }
  uvAttr.needsUpdate = true;
}

/**
 * Synthesizes luminance micro-bump RGBA bytes (`256×256×4`) from color RGBA bytes.
 * @param {Uint8Array} colorRgba
 * @returns {Uint8Array}
 */
function buildLuminanceBumpRgba(colorRgba) {
  const pixelCount = SIZE * SIZE;
  const lum = new Float32Array(pixelCount);
  let sum = 0;
  for (let i = 0; i < pixelCount; i += 1) {
    const idx = i * 4;
    const y = 0.2126 * colorRgba[idx] + 0.7152 * colorRgba[idx + 1] + 0.0722 * colorRgba[idx + 2];
    lum[i] = y;
    sum += y;
  }
  const mean = sum / Math.max(1, pixelCount);
  const bump = new Uint8Array(pixelCount * 4);
  for (let i = 0; i < pixelCount; i += 1) {
    const h = clampByte(128 + (lum[i] - mean) * 1.65);
    const idx = i * 4;
    bump[idx] = h;
    bump[idx + 1] = h;
    bump[idx + 2] = h;
    bump[idx + 3] = 255;
  }
  return bump;
}

/**
 * Synthesizes a `256×256` staggered hardwood plank RGBA buffer.
 * @param {{ r: number, g: number, b: number }} base
 * @param {{ r: number, g: number, b: number }} secondary
 * @param {() => number} rand
 * @returns {Uint8Array}
 */
function synthesizeHardwoodPlankRgba(base, secondary, rand) {
  const out = new Uint8Array(SIZE * SIZE * 4);
  const rows = 4;
  const rowH = SIZE / rows;
  const rowOffsets = [0, 96, 48, 164];
  const rowTone = [0, -10, 7, -5];

  for (let y = 0; y < SIZE; y += 1) {
    const rowIdx = Math.min(rows - 1, Math.floor(y / rowH));
    const localY = y - rowIdx * rowH;
    const isHSeam = localY < 2;
    const endJointX = rowOffsets[rowIdx % rowOffsets.length];
    const toneShift = rowTone[rowIdx % rowTone.length];

    for (let x = 0; x < SIZE; x += 1) {
      const distEnd = Math.min(Math.abs(x - endJointX), SIZE - Math.abs(x - endJointX));
      const isVSeam = distEnd < 1.5;
      const idx = (y * SIZE + x) * 4;

      if (isHSeam || isVSeam) {
        out[idx] = clampByte(secondary.r * 0.52);
        out[idx + 1] = clampByte(secondary.g * 0.5);
        out[idx + 2] = clampByte(secondary.b * 0.48);
        out[idx + 3] = 255;
        continue;
      }

      const wave =
        Math.sin((x + rowOffsets[rowIdx]) * 0.09 + Math.sin(localY * 0.35) * 1.4) * 8 +
        Math.sin(localY * 0.72 + x * 0.025) * 6 +
        (rand() - 0.5) * 5;
      const mixT = clamp(0.18 + Math.sin(localY * 0.45 + rowIdx) * 0.14, 0, 0.5);
      const r = base.r * (1 - mixT) + secondary.r * mixT + toneShift + wave;
      const g = base.g * (1 - mixT) + secondary.g * mixT + toneShift * 0.85 + wave * 0.82;
      const b = base.b * (1 - mixT) + secondary.b * mixT + toneShift * 0.7 + wave * 0.65;
      out[idx] = clampByte(r);
      out[idx + 1] = clampByte(g);
      out[idx + 2] = clampByte(b);
      out[idx + 3] = 255;
    }
  }
  return out;
}

/**
 * Synthesizes a `256×256` interlocking `2:1` herringbone parquet RGBA buffer.
 * @param {{ r: number, g: number, b: number }} base
 * @param {{ r: number, g: number, b: number }} secondary
 * @param {() => number} rand
 * @returns {Uint8Array}
 */
function synthesizeHerringboneRgba(base, secondary, rand) {
  const out = new Uint8Array(SIZE * SIZE * 4);
  const cell = 32; // 8x8 grid of 32px subcells; each 2x1 parquet block spans 2 subcells

  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      // Rotate coordinates 45 deg in discrete herringbone lattice via stepped diagonal index
      const gx = Math.floor(x / cell);
      const gy = Math.floor(y / cell);
      const lx = x - gx * cell;
      const ly = y - gy * cell;
      const diag = (gx + gy) & 3;
      const isHorizontalBlock = diag === 0 || diag === 1;
      const isFirstHalf = diag === 0 || diag === 2;

      const onOuterTop = ly < 2;
      const onOuterLeft = lx < 2;
      const isSeam = isHorizontalBlock
        ? onOuterTop || (isFirstHalf && onOuterLeft)
        : onOuterLeft || (isFirstHalf && onOuterTop);

      const idx = (y * SIZE + x) * 4;
      if (isSeam) {
        out[idx] = clampByte(secondary.r * 0.48);
        out[idx + 1] = clampByte(secondary.g * 0.46);
        out[idx + 2] = clampByte(secondary.b * 0.44);
        out[idx + 3] = 255;
        continue;
      }

      const grainCoord = isHorizontalBlock ? y * 0.65 + x * 0.08 : x * 0.65 + y * 0.08;
      const grain = Math.sin(grainCoord) * 9 + (rand() - 0.5) * 5;
      const orientTint = isHorizontalBlock ? 7 : -8;
      const mixT = isHorizontalBlock ? 0.14 : 0.34;
      out[idx] = clampByte(base.r * (1 - mixT) + secondary.r * mixT + orientTint + grain);
      out[idx + 1] = clampByte(
        base.g * (1 - mixT) + secondary.g * mixT + orientTint * 0.85 + grain * 0.82
      );
      out[idx + 2] = clampByte(
        base.b * (1 - mixT) + secondary.b * mixT + orientTint * 0.7 + grain * 0.65
      );
      out[idx + 3] = 255;
    }
  }
  return out;
}

/**
 * Synthesizes a `256×256` ceramic tile grid with recessed mortar grout seams.
 * @param {{ r: number, g: number, b: number }} base
 * @param {{ r: number, g: number, b: number }} secondary
 * @param {() => number} rand
 * @returns {Uint8Array}
 */
function synthesizeTileRgba(base, secondary, rand) {
  const out = new Uint8Array(SIZE * SIZE * 4);
  const tileSize = 64;
  const groutPx = 3;

  for (let y = 0; y < SIZE; y += 1) {
    const ty = y % tileSize;
    for (let x = 0; x < SIZE; x += 1) {
      const tx = x % tileSize;
      const isGrout = tx < groutPx || ty < groutPx;
      const idx = (y * SIZE + x) * 4;
      if (isGrout) {
        const gNoise = (rand() - 0.5) * 8;
        out[idx] = clampByte(secondary.r * 0.75 + 48 + gNoise);
        out[idx + 1] = clampByte(secondary.g * 0.75 + 48 + gNoise);
        out[idx + 2] = clampByte(secondary.b * 0.75 + 50 + gNoise);
        out[idx + 3] = 255;
        continue;
      }
      const mottle = Math.sin(x * 0.08) * Math.cos(y * 0.08) * 6 + (rand() - 0.5) * 4;
      out[idx] = clampByte(base.r + mottle);
      out[idx + 1] = clampByte(base.g + mottle);
      out[idx + 2] = clampByte(base.b + mottle);
      out[idx + 3] = 255;
    }
  }
  return out;
}

/**
 * Synthesizes a `256×256` luxury vinyl plank RGBA buffer.
 * @param {{ r: number, g: number, b: number }} base
 * @param {{ r: number, g: number, b: number }} secondary
 * @param {() => number} rand
 * @returns {Uint8Array}
 */
function synthesizeVinylRgba(base, secondary, rand) {
  const out = new Uint8Array(SIZE * SIZE * 4);
  const plankH = 85;
  for (let y = 0; y < SIZE; y += 1) {
    const isSeam = y % plankH === 0;
    for (let x = 0; x < SIZE; x += 1) {
      const idx = (y * SIZE + x) * 4;
      if (isSeam) {
        out[idx] = clampByte(secondary.r * 0.65);
        out[idx + 1] = clampByte(secondary.g * 0.65);
        out[idx + 2] = clampByte(secondary.b * 0.65);
        out[idx + 3] = 255;
        continue;
      }
      const streak = Math.sin(y * 0.5 + Math.sin(x * 0.04) * 1.2) * 4 + (rand() - 0.5) * 3;
      out[idx] = clampByte(base.r * 0.86 + secondary.r * 0.14 + streak);
      out[idx + 1] = clampByte(base.g * 0.86 + secondary.g * 0.14 + streak);
      out[idx + 2] = clampByte(base.b * 0.86 + secondary.b * 0.14 + streak);
      out[idx + 3] = 255;
    }
  }
  return out;
}

/**
 * Synthesizes a `256×256` loop-pile carpet, upholstery weave, or architectural wall-paint stipple.
 * @param {'carpet' | 'upholstery' | 'wall_paint'} style
 * @param {{ r: number, g: number, b: number }} base
 * @param {{ r: number, g: number, b: number }} secondary
 * @param {() => number} rand
 * @returns {Uint8Array}
 */
function synthesizeSoftSurfaceRgba(style, base, secondary, rand) {
  const out = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const idx = (y * SIZE + x) * 4;
      let delta = 0;
      let mixT = 0;
      if (style === 'carpet') {
        const loop = ((x >> 1) + (y >> 1)) & 1 ? 6 : -6;
        delta = loop + (rand() - 0.5) * 18;
        mixT = 0.2;
      } else if (style === 'upholstery') {
        const weave = x % 4 < 2 !== y % 4 < 2 ? 7 : -7;
        delta = weave + (rand() - 0.5) * 8;
        mixT = 0.15;
      } else {
        delta = (rand() - 0.5) * 5;
        mixT = 0;
      }
      out[idx] = clampByte(base.r * (1 - mixT) + secondary.r * mixT + delta);
      out[idx + 1] = clampByte(base.g * (1 - mixT) + secondary.g * mixT + delta);
      out[idx + 2] = clampByte(base.b * (1 - mixT) + secondary.b * mixT + delta);
      out[idx + 3] = 255;
    }
  }
  return out;
}

/**
 * Synthesizes a `256×256` procedural area-rug pattern RGBA buffer (`SOLID`, `BORDERED`, `STRIPED`, `TRELLIS`).
 * @param {import('../domain/enums.js').RugPatternValue} pattern
 * @param {{ r: number, g: number, b: number }} base
 * @param {{ r: number, g: number, b: number }} secondary
 * @param {number} borderRatio
 * @param {() => number} rand
 * @returns {Uint8Array}
 */
function synthesizeRugPatternRgba(pattern, base, secondary, borderRatio, rand) {
  const out = new Uint8Array(SIZE * SIZE * 4);
  const borderPx = Math.round(clamp(borderRatio, 0.03, 0.32) * SIZE);
  const innerInset = Math.max(borderPx + 4, Math.round(borderPx * 1.35));

  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const idx = (y * SIZE + x) * 4;
      const weave = ((x + y) & 1 ? 4 : -4) + (rand() - 0.5) * 10;
      let useSecondary = false;
      if (pattern === RugPattern.BORDERED) {
        const dEdge = Math.min(x, y, SIZE - 1 - x, SIZE - 1 - y);
        useSecondary =
          (dEdge >= Math.max(3, Math.round(borderPx * 0.35)) && dEdge <= borderPx) ||
          (dEdge >= innerInset && dEdge <= innerInset + 3);
      } else if (pattern === RugPattern.STRIPED) {
        useSecondary = Math.floor(y / 24) % 2 === 1;
      } else if (pattern === RugPattern.TRELLIS) {
        const gx = Math.abs(((x % 48) - 24) / 24);
        const gy = Math.abs(((y % 48) - 24) / 24);
        const diamond = Math.abs(gx + gy - 1);
        useSecondary = diamond < 0.14;
      }
      const src = useSecondary ? secondary : base;
      out[idx] = clampByte(src.r + weave);
      out[idx + 1] = clampByte(src.g + weave);
      out[idx + 2] = clampByte(src.b + weave);
      out[idx + 3] = 255;
    }
  }
  return out;
}

/**
 * Resolves tile repeat and grout color overrides from an extended `floorFinish` record.
 * @param {import('../domain/materialModel.js').MaterialSpec} baseSpec
 * @param {Record<string, unknown>} ext
 * @returns {{ repeatWidthIn: number, repeatHeightIn: number, secondaryColorHex: string | null }}
 */
function resolveTileFloorOverrides(baseSpec, ext) {
  const repeatWidthIn =
    typeof ext.tileWidthIn === 'number' && Number.isFinite(ext.tileWidthIn)
      ? clamp(ext.tileWidthIn, 4, 36) * 2
      : baseSpec.repeatWidthIn;
  const repeatHeightIn =
    typeof ext.tileLengthIn === 'number' && Number.isFinite(ext.tileLengthIn)
      ? clamp(ext.tileLengthIn, 4, 48) * 2
      : baseSpec.repeatHeightIn;
  const secondaryColorHex =
    typeof ext.groutColorHex === 'string' && /^#[0-9a-fA-F]{6}$/.test(ext.groutColorHex)
      ? ext.groutColorHex.toLowerCase()
      : baseSpec.secondaryColorHex;
  return { repeatWidthIn, repeatHeightIn, secondaryColorHex };
}

/**
 * Resolves plank repeat overrides from an extended `floorFinish` record.
 * @param {import('../domain/materialModel.js').MaterialSpec} baseSpec
 * @param {Record<string, unknown>} ext
 * @returns {{ repeatWidthIn: number, repeatHeightIn: number, secondaryColorHex: string | null }}
 */
function resolvePlankFloorOverrides(baseSpec, ext) {
  if (typeof ext.plankWidthIn !== 'number' || !Number.isFinite(ext.plankWidthIn)) {
    return {
      repeatWidthIn: baseSpec.repeatWidthIn,
      repeatHeightIn: baseSpec.repeatHeightIn,
      secondaryColorHex: baseSpec.secondaryColorHex,
    };
  }
  const repeatHeightIn = clamp(ext.plankWidthIn, 2.25, 9) * 4;
  return {
    repeatWidthIn: Math.max(18, Math.round(repeatHeightIn * 1.6)),
    repeatHeightIn,
    secondaryColorHex: baseSpec.secondaryColorHex,
  };
}

/**
 * Applies extended flooring dimensional overrides (`plankWidthIn`, `tileWidthIn`, `tileLengthIn`,
 * `groutColorHex`) onto a base `MaterialSpec` when configured on `floorFinish`.
 * @param {import('../domain/materialModel.js').MaterialSpec} baseSpec
 * @param {import('../domain/architecturalCatalog.js').ExtendedFloorFinishModel | import('../domain/houseModel.js').FloorFinishModel | null | undefined} floorFinish
 * @param {import('../domain/enums.js').FlooringKindValue} kind
 * @returns {import('../domain/materialModel.js').MaterialSpec}
 */
function applyExtendedFloorOverrides(baseSpec, floorFinish, kind) {
  if (!floorFinish) {
    return baseSpec;
  }
  const ext = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (floorFinish));
  let resolved = {
    repeatWidthIn: baseSpec.repeatWidthIn,
    repeatHeightIn: baseSpec.repeatHeightIn,
    secondaryColorHex: baseSpec.secondaryColorHex,
  };
  if (kind === FlooringKind.TILE) {
    resolved = resolveTileFloorOverrides(baseSpec, ext);
  } else if (kind === FlooringKind.HARDWOOD_PLANK || kind === FlooringKind.VINYL) {
    resolved = resolvePlankFloorOverrides(baseSpec, ext);
  }

  if (
    resolved.repeatWidthIn === baseSpec.repeatWidthIn &&
    resolved.repeatHeightIn === baseSpec.repeatHeightIn &&
    resolved.secondaryColorHex === baseSpec.secondaryColorHex
  ) {
    return baseSpec;
  }
  return createMaterialSpec({ ...baseSpec, ...resolved });
}

/**
 * Generates `{ colorRgba, bumpRgba }` (`256×256×4` each) for a `MaterialSpec` and optional `FlooringKind`.
 * @param {import('../domain/materialModel.js').MaterialSpec} spec
 * @param {import('../domain/enums.js').FlooringKindValue | null} flooringKind
 * @returns {{ colorRgba: Uint8Array, bumpRgba: Uint8Array }}
 */
export function synthesizeProceduralRgbaPair(spec, flooringKind) {
  const base = hexToRgbBytes(spec.baseColorHex);
  const secondary = spec.secondaryColorHex
    ? hexToRgbBytes(spec.secondaryColorHex, spec.baseColorHex)
    : {
        r: clampByte(base.r * 0.78),
        g: clampByte(base.g * 0.76),
        b: clampByte(base.b * 0.74),
      };
  const rand = createSeededRandom(
    hashSeed(`${spec.id}|${spec.baseColorHex}|${flooringKind ?? spec.category}`)
  );

  const effectiveKind =
    flooringKind ?? resolveFlooringKindForMaterial(spec.category, spec.flooringKind);

  /** @type {Uint8Array} */
  let colorRgba;
  if (effectiveKind === FlooringKind.HERRINGBONE) {
    colorRgba = synthesizeHerringboneRgba(base, secondary, rand);
  } else if (
    effectiveKind === FlooringKind.HARDWOOD_PLANK ||
    spec.category === MaterialCategory.WOOD
  ) {
    colorRgba = synthesizeHardwoodPlankRgba(base, secondary, rand);
  } else if (effectiveKind === FlooringKind.TILE || spec.category === MaterialCategory.TILE) {
    colorRgba = synthesizeTileRgba(base, secondary, rand);
  } else if (effectiveKind === FlooringKind.VINYL) {
    colorRgba = synthesizeVinylRgba(base, secondary, rand);
  } else if (effectiveKind === FlooringKind.CARPET || spec.category === MaterialCategory.CARPET) {
    colorRgba = synthesizeSoftSurfaceRgba('carpet', base, secondary, rand);
  } else if (spec.category === MaterialCategory.UPHOLSTERY) {
    colorRgba = synthesizeSoftSurfaceRgba('upholstery', base, secondary, rand);
  } else {
    colorRgba = synthesizeSoftSurfaceRgba('wall_paint', base, secondary, rand);
  }

  return {
    colorRgba,
    bumpRgba: buildLuminanceBumpRgba(colorRgba),
  };
}

/**
 * Converts a `256×256×4` `Uint8Array` into a `THREE.CanvasTexture` when a browser 2D `<canvas>`
 * is available, or a `THREE.DataTexture` in headless Node unit tests.
 * @param {Uint8Array} rgba
 * @param {boolean} isSrgb
 * @returns {THREE.Texture}
 */
function createThreeTextureFromRgba(rgba, isSrgb) {
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const canvas = document.createElement('canvas');
    if (canvas && typeof canvas.getContext === 'function') {
      canvas.width = SIZE;
      canvas.height = SIZE;
      const ctx = canvas.getContext('2d');
      if (ctx && typeof ctx.createImageData === 'function') {
        const imgData = ctx.createImageData(SIZE, SIZE);
        imgData.data.set(rgba);
        ctx.putImageData(imgData, 0, 0);
        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.needsUpdate = true;
        return tex;
      }
    }
  }
  const dataTex = new THREE.DataTexture(new Uint8Array(rgba), SIZE, SIZE, THREE.RGBAFormat);
  dataTex.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  dataTex.wrapS = THREE.RepeatWrapping;
  dataTex.wrapT = THREE.RepeatWrapping;
  dataTex.needsUpdate = true;
  return dataTex;
}

/**
 * Attempts to draw a WebP `Blob` onto a 2D `<canvas>` context via `createImageBitmap` or `Image`,
 * revoking any temporary `ObjectURL` immediately in `finally`.
 * @param {CanvasRenderingContext2D} ctx
 * @param {Blob} blob
 * @param {number} width
 * @param {number} height
 * @returns {Promise<boolean>}
 */
async function tryDrawWebpBlobToContext(ctx, blob, width, height) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(blob);
      try {
        ctx.drawImage(bmp, 0, 0, width, height);
        return true;
      } finally {
        bmp.close?.();
      }
    } catch {
      // Fall through to ObjectURL + Image decode path.
    }
  }
  if (
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function' ||
    typeof Image !== 'function'
  ) {
    return false;
  }
  const objectUrl = URL.createObjectURL(blob);
  try {
    await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0, width, height);
        resolve(undefined);
      };
      img.onerror = () => reject(new Error('WebP image decode failed.'));
      img.src = objectUrl;
    });
    return true;
  } catch {
    return false;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Decodes validated `< 64 KB` WebP bytes onto `256×256` RGBA bytes (`{ colorRgba, bumpRgba }`),
 * revoking any temporary `ObjectURL` immediately in `finally`. Falls back to deterministic
 * WebP-seeded grain in headless Node environments lacking `createImageBitmap` / `Image`.
 * @param {Uint8Array} webpBytes
 * @param {string} fallbackHex
 * @returns {Promise<{ colorRgba: Uint8Array, bumpRgba: Uint8Array } | null>}
 */
async function decodeWebpBytesToRgbaPair(webpBytes, fallbackHex) {
  if (!isValidWebpMagicBytes(webpBytes)) {
    return null;
  }

  if (
    typeof document !== 'undefined' &&
    typeof document.createElement === 'function' &&
    typeof Blob !== 'undefined'
  ) {
    const canvas = document.createElement('canvas');
    const ctx = canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    if (ctx && typeof ctx.getImageData === 'function') {
      canvas.width = SIZE;
      canvas.height = SIZE;
      const blob = new Blob([new Uint8Array(webpBytes)], { type: 'image/webp' });
      const drew = await tryDrawWebpBlobToContext(ctx, blob, SIZE, SIZE);
      if (drew) {
        const pixels = new Uint8Array(ctx.getImageData(0, 0, SIZE, SIZE).data);
        return {
          colorRgba: pixels,
          bumpRgba: buildLuminanceBumpRgba(pixels),
        };
      }
    }
  }

  // Headless Node fallback: deterministic 256x256 RGBA derived from validated WebP payload hash
  let byteHash = 2166136261 >>> 0;
  for (let i = 0; i < webpBytes.byteLength; i += 1) {
    byteHash ^= webpBytes[i];
    byteHash = Math.imul(byteHash, 16777619) >>> 0;
  }
  const base = hexToRgbBytes(fallbackHex);
  const rand = createSeededRandom(byteHash);
  const pixels = synthesizeHardwoodPlankRgba(
    base,
    {
      r: clampByte(base.r * 0.76),
      g: clampByte(base.g * 0.74),
      b: clampByte(base.b * 0.72),
    },
    rand
  );
  return {
    colorRgba: pixels,
    bumpRgba: buildLuminanceBumpRgba(pixels),
  };
}

/** @type {Map<string, Uint8Array>} */
const previewThumbRgbaCache = new Map();
const MAX_PREVIEW_THUMB_CACHE = 96;

/**
 * Builds or retrieves a cached `w×h×4` downsampled procedural RGBA buffer for UI swatch thumbnails
 * so `SidebarView` re-renders never repeat `256×256` pixel synthesis on the main thread.
 * @param {import('../domain/materialModel.js').MaterialSpec} spec
 * @param {import('../domain/enums.js').FlooringKindValue | null} flooringKind
 * @param {number} w
 * @param {number} h
 * @returns {Uint8Array}
 */
function getCachedProceduralThumbRgba(spec, flooringKind, w, h) {
  const key = `${spec.id}|${spec.baseColorHex}|${spec.secondaryColorHex ?? ''}|${flooringKind ?? spec.category}|${w}x${h}`;
  const existing = previewThumbRgbaCache.get(key);
  if (existing) {
    return existing;
  }
  const { colorRgba } = synthesizeProceduralRgbaPair(spec, flooringKind);
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    const sy = Math.min(SIZE - 1, Math.floor((y / h) * SIZE));
    for (let x = 0; x < w; x += 1) {
      const sx = Math.min(SIZE - 1, Math.floor((x / w) * SIZE));
      const srcIdx = (sy * SIZE + sx) * 4;
      const dstIdx = (y * w + x) * 4;
      out[dstIdx] = colorRgba[srcIdx];
      out[dstIdx + 1] = colorRgba[srcIdx + 1];
      out[dstIdx + 2] = colorRgba[srcIdx + 2];
      out[dstIdx + 3] = 255;
    }
  }
  if (previewThumbRgbaCache.size >= MAX_PREVIEW_THUMB_CACHE) {
    const oldestKey = previewThumbRgbaCache.keys().next().value;
    if (oldestKey) {
      previewThumbRgbaCache.delete(oldestKey);
    }
  }
  previewThumbRgbaCache.set(key, out);
  return out;
}

/**
 * Resolves optional validated WebP bytes from `options`.
 * @param {{ webpBytes?: Uint8Array | null, inlineWebpBase64?: string | null }} options
 * @returns {Uint8Array | null}
 */
function extractPreviewWebpBytes(options) {
  if (options.webpBytes && isValidWebpMagicBytes(options.webpBytes)) {
    return options.webpBytes;
  }
  return options.inlineWebpBase64 ? decodeValidatedWebpBase64(options.inlineWebpBase64) : null;
}

/**
 * Draws a miniature preview of a `MaterialSpec` (or its decoded WebP bytes) onto a UI `<canvas>`
 * element with zero `innerHTML`. Safe no-op in non-canvas unit DOM stubs.
 * @param {HTMLCanvasElement} canvasEl
 * @param {import('../domain/materialModel.js').MaterialSpec} spec
 * @param {{ webpBytes?: Uint8Array | null, inlineWebpBase64?: string | null, flooringKind?: import('../domain/enums.js').FlooringKindValue | null }} [options]
 */
export function renderMaterialPreviewToCanvas(canvasEl, spec, options = {}) {
  if (!canvasEl || typeof canvasEl.getContext !== 'function') {
    return;
  }
  const ctx = canvasEl.getContext('2d');
  if (!ctx) {
    return;
  }
  const w = canvasEl.width || 48;
  const h = canvasEl.height || 48;
  ctx.fillStyle = normalizeHexColor(spec.baseColorHex);
  ctx.fillRect(0, 0, w, h);

  if (typeof ctx.createImageData === 'function') {
    const thumbRgba = getCachedProceduralThumbRgba(spec, options.flooringKind ?? null, w, h);
    const thumb = ctx.createImageData(w, h);
    thumb.data.set(thumbRgba);
    ctx.putImageData(thumb, 0, 0);
  }

  const bytes = extractPreviewWebpBytes(options);
  if (bytes && typeof Blob !== 'undefined') {
    const blob = new Blob([new Uint8Array(bytes)], { type: 'image/webp' });
    void tryDrawWebpBlobToContext(ctx, blob, w, h);
  }
}

/**
 * Coerces a `MaterialSpec` or `#rrggbb` hex string into a valid `MaterialSpec`.
 * @param {import('../domain/materialModel.js').MaterialSpec | string} materialOrHex
 * @param {import('../domain/enums.js').FlooringKindValue | null} flooringKind
 * @returns {import('../domain/materialModel.js').MaterialSpec}
 */
function coerceToMaterialSpec(materialOrHex, flooringKind) {
  if (typeof materialOrHex !== 'string') {
    return materialOrHex;
  }
  const hex = normalizeHexColor(materialOrHex);
  return createMaterialSpec({
    id: `hex-${hex.slice(1)}`,
    name: 'Painted Surface',
    category: flooringKind ? MaterialCategory.WOOD : MaterialCategory.WALL_PAINT,
    baseColorHex: hex,
    roughness: flooringKind === FlooringKind.CARPET ? 0.92 : 0.78,
    metalness: 0,
    repeatWidthIn: flooringKind ? 24 : 48,
    repeatHeightIn: flooringKind ? 24 : 48,
    flooringKind,
  });
}

/**
 * Builds a fallback `MaterialSpec` for a floor finish without an explicit `materialId` lookup match.
 * @param {import('../domain/houseModel.js').FloorFinishModel | null | undefined} floorFinish
 * @param {import('../domain/enums.js').FlooringKindValue} kind
 * @returns {import('../domain/materialModel.js').MaterialSpec}
 */
function buildFallbackFloorMaterialSpec(floorFinish, kind) {
  const category =
    kind === FlooringKind.CARPET
      ? MaterialCategory.CARPET
      : kind === FlooringKind.TILE
        ? MaterialCategory.TILE
        : MaterialCategory.WOOD;
  const defaultHex = kind === FlooringKind.CARPET ? '#d9cfc1' : '#c49a6c';
  const baseColorHex = normalizeHexColor(floorFinish?.baseColorHex, defaultHex);
  const defaultRoughness =
    kind === FlooringKind.CARPET ? 0.92 : kind === FlooringKind.TILE ? 0.48 : 0.65;
  const repeatIn = kind === FlooringKind.CARPET ? 18 : kind === FlooringKind.HERRINGBONE ? 24 : 32;

  return createMaterialSpec({
    id: `floor-${kind}-${baseColorHex.slice(1)}`,
    name: 'Room Flooring',
    category,
    baseColorHex,
    roughness:
      typeof floorFinish?.roughness === 'number' ? floorFinish.roughness : defaultRoughness,
    metalness: kind === FlooringKind.TILE ? 0.04 : 0,
    repeatWidthIn: repeatIn,
    repeatHeightIn: repeatIn,
    flooringKind: kind,
  });
}

/**
 * Three.js PBR material & swatch texture cache with physical inch UV repeat scaling
 * and deterministic GPU disposal.
 */
export class MaterialProvider {
  /**
   * @param {Object} [options]
   * @param {import('./textureProvider.js').TextureProvider | null} [options.textureProvider]
   * @param {(materialId: string) => import('../domain/materialModel.js').MaterialSpec | null} [options.getMaterialById]
   * @param {(idOrStoragePath: string) => Uint8Array | null} [options.getLocalSwatchBytes]
   * @param {(storagePath: string) => Promise<Uint8Array | null>} [options.fetchRemoteSwatchBytes]
   * @param {() => void} [options.onAsyncTextureLoaded]
   */
  constructor({
    textureProvider = null,
    getMaterialById = () => null,
    getLocalSwatchBytes = () => null,
    fetchRemoteSwatchBytes = async () => null,
    onAsyncTextureLoaded = () => {},
  } = {}) {
    this.textureProvider = textureProvider;
    this.getMaterialById = getMaterialById;
    this.getLocalSwatchBytes = getLocalSwatchBytes;
    this.fetchRemoteSwatchBytes = fetchRemoteSwatchBytes;
    this.onAsyncTextureLoaded = onAsyncTextureLoaded;

    /** @type {Map<string, { colorRgba: Uint8Array, bumpRgba: Uint8Array }>} */
    this.decodedSwatchCache = new Map();
    /** @type {Map<string, { colorRgba: Uint8Array, bumpRgba: Uint8Array }>} */
    this.proceduralRgbaCache = new Map();
    /** @type {Map<string, { map: THREE.Texture, bumpMap: THREE.Texture, ownerMaterialId: string }>} */
    this.textureVariantCache = new Map();
    /** @type {Set<THREE.Texture>} */
    this.ownedTextures = new Set();
    /** @type {Map<string, Promise<boolean>>} */
    this.inFlightSwatchLoads = new Map();
    /** @type {number} */
    this.revision = 0;
    /** @type {boolean} */
    this.disposed = false;
  }

  /**
   * Monotonic revision counter incremented whenever swatch textures load or evict,
   * allowing furniture mesh caches to invalidate cleanly.
   * @returns {number}
   */
  getRevision() {
    return this.revision;
  }

  /**
   * Computes physical inch UV repeat factors `(repeatU, repeatV)`.
   * @param {number} spanUIn
   * @param {number} spanVIn
   * @param {number} repeatWidthIn
   * @param {number} repeatHeightIn
   * @returns {{ repeatU: number, repeatV: number }}
   */
  static computePhysicalUvRepeat(spanUIn, spanVIn, repeatWidthIn, repeatHeightIn) {
    const safeSpanU = Number.isFinite(spanUIn) && spanUIn > 0 ? spanUIn : 24;
    const safeSpanV = Number.isFinite(spanVIn) && spanVIn > 0 ? spanVIn : 24;
    const safeRepW = Number.isFinite(repeatWidthIn) && repeatWidthIn > 0 ? repeatWidthIn : 24;
    const safeRepH = Number.isFinite(repeatHeightIn) && repeatHeightIn > 0 ? repeatHeightIn : 24;
    return {
      repeatU: Math.max(1, Math.round((safeSpanU / safeRepW) * 1000) / 1000),
      repeatV: Math.max(1, Math.round((safeSpanV / safeRepH) * 1000) / 1000),
    };
  }

  /**
   * Returns all shared `THREE.Texture` instances owned by both `MaterialProvider` and `TextureProvider`
   * so `disposeObject3D(group, shared)` preserves active cached textures across room rebuilds.
   * @returns {Set<THREE.Texture>}
   */
  getSharedTextures() {
    const base = this.textureProvider
      ? new Set(this.textureProvider.getSharedTextures())
      : new Set();
    for (const tex of this.ownedTextures) {
      base.add(tex);
    }
    return base;
  }

  /**
   * Returns the set of `THREE.Texture` instances created and managed directly by this `MaterialProvider`.
   * @returns {ReadonlySet<THREE.Texture>}
   */
  getOwnedTextures() {
    return this.ownedTextures;
  }

  /**
   * Preloads and caches a `< 64 KB` WebP swatch buffer (`Uint8Array` or `inlineWebpBase64`)
   * for `materialId`. Rejects invalid magic bytes or buffers `>= 64 KB`.
   * @param {string} materialId
   * @param {Uint8Array | string} webpInput
   * @param {string} [fallbackHex=DEFAULT_MATERIAL_HEX]
   * @returns {Promise<boolean>}
   */
  async preloadSwatchBytes(materialId, webpInput, fallbackHex = DEFAULT_MATERIAL_HEX) {
    if (this.disposed || typeof materialId !== 'string' || !materialId) {
      return false;
    }
    const bytes =
      typeof webpInput === 'string'
        ? decodeValidatedWebpBase64(webpInput)
        : isValidWebpMagicBytes(webpInput)
          ? webpInput
          : null;
    if (!bytes) {
      return false;
    }
    const decoded = await decodeWebpBytesToRgbaPair(bytes, fallbackHex);
    if (!decoded || this.disposed) {
      return false;
    }
    this.#evictVariantsOnly(materialId);
    this.decodedSwatchCache.set(materialId, decoded);
    this.revision += 1;
    return true;
  }

  /**
   * Resolves a `MaterialSpec` (or `#rrggbb` hex string) + surface span `(spanUIn, spanVIn)` +
   * optional `FlooringKind` and UV rotation into a PBR `THREE.MeshStandardMaterial`.
   * @param {Object} params
   * @param {import('../domain/materialModel.js').MaterialSpec | string} params.materialOrHex
   * @param {number} params.spanUIn
   * @param {number} params.spanVIn
   * @param {import('../domain/enums.js').FlooringKindValue | null} [params.flooringKind=null]
   * @param {string | null} [params.inlineWebpBase64=null]
   * @param {boolean} [params.doubleSide=false]
   * @param {boolean} [params.transparent=false]
   * @param {number} [params.opacity=1]
   * @param {number} [params.rotationDeg=0]
   * @returns {THREE.MeshStandardMaterial}
   */
  resolveSurfaceMaterial({
    materialOrHex,
    spanUIn,
    spanVIn,
    flooringKind = null,
    inlineWebpBase64 = null,
    doubleSide = false,
    transparent = false,
    opacity = 1,
    rotationDeg = 0,
  }) {
    const validFloorKind = isValidFlooringKind(flooringKind) ? flooringKind : null;
    const spec = coerceToMaterialSpec(materialOrHex, validFloorKind);
    const { repeatU, repeatV } = MaterialProvider.computePhysicalUvRepeat(
      spanUIn,
      spanVIn,
      spec.repeatWidthIn,
      spec.repeatHeightIn
    );

    if (!this.decodedSwatchCache.has(spec.id)) {
      this.#maybeTriggerAsyncSwatchLoad(spec, inlineWebpBase64);
    }

    const nativeKind = spec.flooringKind ?? resolveFlooringKindForMaterial(spec.category, null);
    const useDecodedSwatch =
      this.decodedSwatchCache.has(spec.id) && (!validFloorKind || validFloorKind === nativeKind);

    const safeRotDeg =
      typeof rotationDeg === 'number' && Number.isFinite(rotationDeg)
        ? Math.round(rotationDeg) % 360
        : 0;

    const pair = this.#getOrCreateTextureVariant(
      spec,
      validFloorKind,
      useDecodedSwatch,
      repeatU,
      repeatV,
      safeRotDeg
    );

    return new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: pair.map,
      bumpMap: pair.bumpMap,
      bumpScale: BUMP_SCALE_DEFAULT,
      roughness: clamp(spec.roughness, 0, 1),
      metalness: clamp(spec.metalness, 0, 1),
      side: doubleSide ? THREE.DoubleSide : THREE.FrontSide,
      transparent,
      opacity,
    });
  }

  /**
   * @param {import('../domain/materialModel.js').MaterialSpec} spec
   * @param {import('../domain/enums.js').FlooringKindValue | null} validFloorKind
   * @param {boolean} useDecodedSwatch
   * @param {number} repeatU
   * @param {number} repeatV
   * @param {number} [rotationDeg=0]
   * @returns {{ map: THREE.Texture, bumpMap: THREE.Texture, ownerMaterialId: string }}
   */
  #getOrCreateTextureVariant(
    spec,
    validFloorKind,
    useDecodedSwatch,
    repeatU,
    repeatV,
    rotationDeg = 0
  ) {
    const sourceTag = useDecodedSwatch
      ? `swatch:${spec.id}`
      : `proc:${spec.id}:${spec.baseColorHex}:${spec.secondaryColorHex ?? ''}:${validFloorKind ?? spec.category}`;
    const rotSuffix = rotationDeg !== 0 ? `@rot${rotationDeg}` : '';
    const variantKey = `${sourceTag}@${repeatU}x${repeatV}${rotSuffix}`;

    let pair = this.textureVariantCache.get(variantKey);
    if (!pair) {
      const rgbaPair = useDecodedSwatch
        ? /** @type {{ colorRgba: Uint8Array, bumpRgba: Uint8Array }} */ (
            this.decodedSwatchCache.get(spec.id)
          )
        : this.#getOrCreateProceduralRgba(sourceTag, spec, validFloorKind);

      const map = createThreeTextureFromRgba(rgbaPair.colorRgba, true);
      map.repeat.set(repeatU, repeatV);
      const bumpMap = createThreeTextureFromRgba(rgbaPair.bumpRgba, false);
      bumpMap.repeat.set(repeatU, repeatV);
      if (rotationDeg !== 0) {
        const rad = (rotationDeg * Math.PI) / 180;
        map.center.set(0.5, 0.5);
        map.rotation = rad;
        bumpMap.center.set(0.5, 0.5);
        bumpMap.rotation = rad;
      }

      this.ownedTextures.add(map);
      this.ownedTextures.add(bumpMap);
      pair = { map, bumpMap, ownerMaterialId: spec.id };
      this.textureVariantCache.set(variantKey, pair);
    }
    return pair;
  }

  /**
   * Builds a PBR floor `MeshStandardMaterial` from a `RoomModelV2.floorFinish` descriptor
   * (including extended `plankWidthIn`, `tileWidthIn`, `tileLengthIn`, `groutColorHex`, `layAngleDeg`).
   * @param {Object} params
   * @param {import('../domain/architecturalCatalog.js').ExtendedFloorFinishModel | import('../domain/houseModel.js').FloorFinishModel | null | undefined} params.floorFinish
   * @param {number} params.spanUIn
   * @param {number} params.spanVIn
   * @returns {THREE.MeshStandardMaterial}
   */
  createFloorMaterial({ floorFinish, spanUIn, spanVIn }) {
    const matId = floorFinish?.materialId ?? floorFinish?.materialRef ?? null;
    const lookedUp = matId ? this.getMaterialById(matId) : null;
    const kind = isValidFlooringKind(floorFinish?.flooringKind)
      ? floorFinish.flooringKind
      : (lookedUp?.flooringKind ?? FlooringKind.CARPET);

    const baseSpec = lookedUp ?? buildFallbackFloorMaterialSpec(floorFinish, kind);
    const spec = applyExtendedFloorOverrides(baseSpec, floorFinish, kind);
    const ext = /** @type {Record<string, unknown> | null | undefined} */ (
      /** @type {unknown} */ (floorFinish)
    );
    const rawLayAngle = typeof ext?.layAngleDeg === 'number' ? Math.round(ext.layAngleDeg) : 0;
    const rotationDeg = rawLayAngle === 45 || rawLayAngle === 90 ? rawLayAngle : 0;

    return this.resolveSurfaceMaterial({
      materialOrHex: spec,
      spanUIn,
      spanVIn,
      flooringKind: kind,
      rotationDeg,
    });
  }

  /**
   * Alias for `createFloorMaterial` resolving extended `FloorFinishModel` descriptors.
   * @param {{ floorFinish: import('../domain/architecturalCatalog.js').ExtendedFloorFinishModel | import('../domain/houseModel.js').FloorFinishModel | null | undefined, spanUIn: number, spanVIn: number }} params
   * @returns {THREE.MeshStandardMaterial}
   */
  resolveFloorMaterial(params) {
    return this.createFloorMaterial(params);
  }

  /**
   * Resolves a furniture item's primary surface PBR material from `primaryMaterialId`,
   * falling back cleanly to a solid `MeshStandardMaterial` tinted with `fallbackColorHex`.
   * @param {Object} params
   * @param {string | null | undefined} [params.primaryMaterialId]
   * @param {string} [params.fallbackColorHex]
   * @param {number} [params.spanUIn=36]
   * @param {number} [params.spanVIn=24]
   * @param {number} [params.roughness=0.65]
   * @param {number} [params.metalness=0.04]
   * @param {boolean} [params.doubleSide=false]
   * @param {boolean} [params.transparent=false]
   * @param {number} [params.opacity=1]
   * @returns {THREE.MeshStandardMaterial}
   */
  resolveFurnitureMaterial({
    primaryMaterialId = null,
    fallbackColorHex = DEFAULT_MATERIAL_HEX,
    spanUIn = 36,
    spanVIn = 24,
    roughness = 0.65,
    metalness = 0.04,
    doubleSide = false,
    transparent = false,
    opacity = 1,
  } = {}) {
    const spec = primaryMaterialId ? this.getMaterialById(primaryMaterialId) : null;
    if (spec) {
      return this.resolveSurfaceMaterial({
        materialOrHex: spec,
        spanUIn,
        spanVIn,
        doubleSide,
        transparent,
        opacity,
      });
    }
    return new THREE.MeshStandardMaterial({
      color: new THREE.Color(normalizeHexColor(fallbackColorHex)),
      roughness: clamp(roughness, 0, 1),
      metalness: clamp(metalness, 0, 1),
      side: doubleSide ? THREE.DoubleSide : THREE.FrontSide,
      transparent,
      opacity,
    });
  }

  /**
   * Alias for `resolveFurnitureMaterial`.
   * @param {Parameters<MaterialProvider['resolveFurnitureMaterial']>[0]} params
   * @returns {THREE.MeshStandardMaterial}
   */
  buildPbrMaterial(params) {
    return this.resolveFurnitureMaterial(params);
  }

  /**
   * Builds a cached procedural or swatch-backed PBR material for parametric `AREA_RUG` meshes.
   * @param {Object} params
   * @param {string} params.baseColorHex
   * @param {string} [params.secondaryColorHex='#ffffff']
   * @param {import('../domain/enums.js').RugPatternValue} [params.pattern]
   * @param {number} [params.borderWidthIn=4]
   * @param {number} [params.spanUIn=60]
   * @param {number} [params.spanVIn=84]
   * @param {string | null} [params.primaryMaterialId=null]
   * @returns {THREE.MeshStandardMaterial}
   */
  createRugPatternMaterial({
    baseColorHex,
    secondaryColorHex = '#ffffff',
    pattern = RugPattern.BORDERED,
    borderWidthIn = 4,
    spanUIn = 60,
    spanVIn = 84,
    primaryMaterialId = null,
  }) {
    if (pattern === RugPattern.SWATCH && primaryMaterialId) {
      const swatchSpec = this.getMaterialById(primaryMaterialId);
      if (swatchSpec) {
        return this.resolveSurfaceMaterial({
          materialOrHex: swatchSpec,
          spanUIn,
          spanVIn,
        });
      }
    }
    const cleanBase = normalizeHexColor(baseColorHex, '#fbcfe8');
    const cleanSec = normalizeHexColor(secondaryColorHex, '#ffffff');
    const minSpan = Math.max(12, Math.min(spanUIn, spanVIn));
    const borderRatio = Math.round((clamp(borderWidthIn, 1, 18) / minSpan) * 100) / 100;
    const repeatU = pattern === RugPattern.BORDERED ? 1 : Math.max(1, Math.round(spanUIn / 24));
    const repeatV = pattern === RugPattern.BORDERED ? 1 : Math.max(1, Math.round(spanVIn / 24));
    const sourceTag = `proc:rug:${pattern}:${cleanBase}:${cleanSec}:${borderRatio}`;
    const variantKey = `${sourceTag}@${repeatU}x${repeatV}`;

    let pair = this.textureVariantCache.get(variantKey);
    if (!pair) {
      let rgbaPair = this.proceduralRgbaCache.get(sourceTag);
      if (!rgbaPair) {
        const rand = createSeededRandom(hashSeed(sourceTag));
        const colorRgba = synthesizeRugPatternRgba(
          pattern,
          hexToRgbBytes(cleanBase),
          hexToRgbBytes(cleanSec),
          borderRatio,
          rand
        );
        rgbaPair = { colorRgba, bumpRgba: buildLuminanceBumpRgba(colorRgba) };
        this.proceduralRgbaCache.set(sourceTag, rgbaPair);
      }
      const map = createThreeTextureFromRgba(rgbaPair.colorRgba, true);
      map.repeat.set(repeatU, repeatV);
      const bumpMap = createThreeTextureFromRgba(rgbaPair.bumpRgba, false);
      bumpMap.repeat.set(repeatU, repeatV);
      this.ownedTextures.add(map);
      this.ownedTextures.add(bumpMap);
      pair = { map, bumpMap, ownerMaterialId: `rug-${pattern}` };
      this.textureVariantCache.set(variantKey, pair);
    }

    return new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: pair.map,
      bumpMap: pair.bumpMap,
      bumpScale: 0.14,
      roughness: 0.94,
      metalness: 0,
    });
  }

  /**
   * Builds a PBR wall `MeshStandardMaterial` from a wall segment `materialId` or hex finish color.
   * Returns `null` when neither `materialId` nor `finishColor` resolves to a PBR material.
   * @param {Object} params
   * @param {string | null | undefined} params.materialId
   * @param {string | null | undefined} params.finishColor
   * @param {number} params.spanUIn
   * @param {number} params.spanVIn
   * @param {boolean} [params.doubleSide=true]
   * @param {boolean} [params.transparent=false]
   * @param {number} [params.opacity=1]
   * @returns {THREE.MeshStandardMaterial | null}
   */
  createWallMaterial({
    materialId,
    finishColor,
    spanUIn,
    spanVIn,
    doubleSide = true,
    transparent = false,
    opacity = 1,
  }) {
    const spec = materialId ? this.getMaterialById(materialId) : null;
    if (spec) {
      return this.resolveSurfaceMaterial({
        materialOrHex: spec,
        spanUIn,
        spanVIn,
        doubleSide,
        transparent,
        opacity,
      });
    }
    if (typeof finishColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(finishColor.trim())) {
      return this.resolveSurfaceMaterial({
        materialOrHex: finishColor.trim(),
        spanUIn,
        spanVIn,
        doubleSide,
        transparent,
        opacity,
      });
    }
    return null;
  }

  /**
   * Evicts and GPU-disposes all cached textures and decoded swatch buffers for `materialId`.
   * @param {string} materialId
   */
  evictMaterial(materialId) {
    this.decodedSwatchCache.delete(materialId);
    for (const key of Array.from(this.proceduralRgbaCache.keys())) {
      if (key.startsWith(`proc:${materialId}:`)) {
        this.proceduralRgbaCache.delete(key);
      }
    }
    this.#evictVariantsOnly(materialId);
    this.revision += 1;
  }

  /**
   * Disposes 100% of cached `THREE.Texture` instances and clears all internal caches.
   */
  dispose() {
    this.disposed = true;
    for (const tex of this.ownedTextures) {
      tex.dispose();
    }
    this.ownedTextures.clear();
    this.textureVariantCache.clear();
    this.decodedSwatchCache.clear();
    this.proceduralRgbaCache.clear();
    this.inFlightSwatchLoads.clear();
  }

  /**
   * @param {string} sourceTag
   * @param {import('../domain/materialModel.js').MaterialSpec} spec
   * @param {import('../domain/enums.js').FlooringKindValue | null} flooringKind
   * @returns {{ colorRgba: Uint8Array, bumpRgba: Uint8Array }}
   */
  #getOrCreateProceduralRgba(sourceTag, spec, flooringKind) {
    let cached = this.proceduralRgbaCache.get(sourceTag);
    if (!cached) {
      cached = synthesizeProceduralRgbaPair(spec, flooringKind);
      this.proceduralRgbaCache.set(sourceTag, cached);
    }
    return cached;
  }

  /**
   * @param {string} materialId
   */
  #evictVariantsOnly(materialId) {
    for (const [key, entry] of Array.from(this.textureVariantCache.entries())) {
      if (entry.ownerMaterialId === materialId) {
        entry.map.dispose();
        entry.bumpMap.dispose();
        this.ownedTextures.delete(entry.map);
        this.ownedTextures.delete(entry.bumpMap);
        this.textureVariantCache.delete(key);
      }
    }
  }

  /**
   * @param {import('../domain/materialModel.js').MaterialSpec} spec
   * @param {string | null} inlineWebpBase64
   */
  #maybeTriggerAsyncSwatchLoad(spec, inlineWebpBase64) {
    if (this.disposed || this.inFlightSwatchLoads.has(spec.id)) {
      return;
    }
    const localById = this.getLocalSwatchBytes(spec.id);
    const localByPath = spec.swatchStoragePath
      ? this.getLocalSwatchBytes(spec.swatchStoragePath)
      : null;
    const inlineBytes = inlineWebpBase64 ? decodeValidatedWebpBase64(inlineWebpBase64) : null;
    const immediateBytes = localById ?? localByPath ?? inlineBytes;

    if (!immediateBytes && !spec.swatchStoragePath) {
      return;
    }

    const loadPromise = (async () => {
      try {
        const bytes =
          immediateBytes ??
          (spec.swatchStoragePath
            ? await this.fetchRemoteSwatchBytes(spec.swatchStoragePath)
            : null);
        if (!bytes || this.disposed || !isValidWebpMagicBytes(bytes)) {
          return false;
        }
        const ok = await this.preloadSwatchBytes(spec.id, bytes, spec.baseColorHex);
        if (ok && !this.disposed) {
          this.onAsyncTextureLoaded();
        }
        return ok;
      } catch {
        return false;
      } finally {
        this.inFlightSwatchLoads.delete(spec.id);
      }
    })();

    this.inFlightSwatchLoads.set(spec.id, loadPromise);
  }
}
