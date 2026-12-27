import { describe, expect, it } from 'vitest';

const TOKENS_URL = new URL('../src/styles/tokens.css', import.meta.url);

/**
 * Reads a UTF-8 file using Node's `node:fs` module without requiring `@types/node`.
 * @param {URL} url
 * @returns {Promise<string>}
 */
async function readUtf8(url) {
  const fsSpecifier = 'node:fs';
  const nodeFs = /** @type {{ readFileSync: (fileUrl: URL, encoding: 'utf8') => string }} */ (
    await import(/* @vite-ignore */ fsSpecifier)
  );
  return nodeFs.readFileSync(url, 'utf8');
}

/**
 * @param {number} channel
 * @returns {number}
 */
function srgbToLinear(channel) {
  const s = channel / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/**
 * @param {[number, number, number]} rgb
 * @returns {number}
 */
function relativeLuminance([r, g, b]) {
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

/**
 * @param {[number, number, number]} fg
 * @param {[number, number, number]} bg
 * @returns {number}
 */
function contrastRatio(fg, bg) {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/**
 * @param {[number, number, number]} top
 * @param {number} alpha
 * @param {[number, number, number]} bottom
 * @returns {[number, number, number]}
 */
function compositeRgb(top, alpha, bottom) {
  return [
    top[0] * alpha + bottom[0] * (1 - alpha),
    top[1] * alpha + bottom[1] * (1 - alpha),
    top[2] * alpha + bottom[2] * (1 - alpha),
  ];
}

/**
 * @param {string} hex
 * @returns {[number, number, number]}
 */
function parseHex(hex) {
  const clean = hex.trim().replace('#', '');
  const expanded =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean;
  return [
    Number.parseInt(expanded.slice(0, 2), 16),
    Number.parseInt(expanded.slice(2, 4), 16),
    Number.parseInt(expanded.slice(4, 6), 16),
  ];
}

/**
 * @param {string} value
 * @returns {{ rgb: [number, number, number], alpha: number }}
 */
function parseRgbaToken(value) {
  const match = value.match(/rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*\/\s*(\d+(?:\.\d+)?)%\s*\)/);
  if (!match) {
    throw new Error(`Unable to parse rgba token: ${value}`);
  }
  return {
    rgb: [Number(match[1]), Number(match[2]), Number(match[3])],
    alpha: Number(match[4]) / 100,
  };
}

/**
 * @param {string} block
 * @returns {Map<string, string>}
 */
function readTokens(block) {
  /** @type {Map<string, string>} */
  const map = new Map();
  for (const match of block.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    map.set(match[1], match[2].trim());
  }
  return map;
}

/**
 * Extracts the CSS declaration block matching the start marker.
 * @param {string} css
 * @param {string} selectorHeader
 * @returns {string}
 */
function extractBlock(css, selectorHeader) {
  const start = css.indexOf(selectorHeader);
  if (start === -1) {
    throw new Error(`Missing selector block: ${selectorHeader}`);
  }
  const openBrace = css.indexOf('{', start);
  const closeBrace = css.indexOf('}', openBrace);
  return css.slice(openBrace + 1, closeBrace);
}

const TEXT_TOKEN_NAMES = [
  '--color-text',
  '--color-text-strong',
  '--color-text-muted',
  '--color-text-subtle',
  '--color-accent-text',
  '--color-warning-text',
  '--color-danger-text',
  '--color-info-text',
];

describe('tokens.css WCAG 2.2 AA contrast (SC 1.4.3)', () => {
  it('maintains >= 4.5:1 contrast for dark glass text tokens over the bright south wall (#f1ede6)', async () => {
    const css = await readUtf8(TOKENS_URL);
    const tokens = readTokens(extractBlock(css, ':root {'));
    const southWall = parseHex('#f1ede6');
    const glass = parseRgbaToken(tokens.get('--color-glass') ?? '');
    const glassLight = parseRgbaToken(tokens.get('--color-glass-light') ?? '');
    const glassHover = parseRgbaToken(tokens.get('--color-glass-hover') ?? '');

    const glassOverWall = compositeRgb(glass.rgb, glass.alpha, southWall);
    const lightOverGlass = compositeRgb(glassLight.rgb, glassLight.alpha, glassOverWall);
    const hoverOverGlass = compositeRgb(glassHover.rgb, glassHover.alpha, glassOverWall);

    for (const name of TEXT_TOKEN_NAMES) {
      const hex = tokens.get(name);
      expect(hex, `Missing dark token ${name}`).toBeDefined();
      expect(
        contrastRatio(parseHex(hex ?? ''), glassOverWall),
        `dark ${name} on glass`
      ).toBeGreaterThanOrEqual(4.5);
    }

    const subtleRgb = parseHex(tokens.get('--color-text-subtle') ?? '');
    expect(contrastRatio(subtleRgb, lightOverGlass)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(subtleRgb, hoverOverGlass)).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(subtleRgb, compositeRgb(glass.rgb, glass.alpha, [255, 255, 255]))
    ).toBeGreaterThanOrEqual(4.5);
  });

  it('maintains >= 4.5:1 contrast for light glass text tokens over dark backgrounds (#14161a and #000)', async () => {
    const css = await readUtf8(TOKENS_URL);
    const tokens = readTokens(extractBlock(css, ":root[data-theme='light'] {"));
    const darkBg = parseHex('#14161a');
    const glass = parseRgbaToken(tokens.get('--color-glass') ?? '');
    const glassLight = parseRgbaToken(tokens.get('--color-glass-light') ?? '');
    const glassHover = parseRgbaToken(tokens.get('--color-glass-hover') ?? '');

    const glassOverDark = compositeRgb(glass.rgb, glass.alpha, darkBg);
    const glassOverBlack = compositeRgb(glass.rgb, glass.alpha, [0, 0, 0]);
    const lightOverGlass = compositeRgb(glassLight.rgb, glassLight.alpha, glassOverBlack);
    const hoverOverGlass = compositeRgb(glassHover.rgb, glassHover.alpha, glassOverBlack);

    for (const name of TEXT_TOKEN_NAMES) {
      const hex = tokens.get(name);
      expect(hex, `Missing light token ${name}`).toBeDefined();
      expect(
        contrastRatio(parseHex(hex ?? ''), glassOverDark),
        `light ${name} on glass over #14161a`
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(parseHex(hex ?? ''), glassOverBlack),
        `light ${name} on glass over #000`
      ).toBeGreaterThanOrEqual(4.5);
    }

    const subtleRgb = parseHex(tokens.get('--color-text-subtle') ?? '');
    expect(contrastRatio(subtleRgb, lightOverGlass)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(subtleRgb, hoverOverGlass)).toBeGreaterThanOrEqual(4.5);
  });
});
