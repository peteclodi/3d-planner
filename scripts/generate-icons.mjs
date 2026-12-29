import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const ANDROID_RES_DIR = path.join(ROOT_DIR, 'android', 'room-scanner', 'app', 'src', 'main', 'res');
const FAVICON_SVG_PATH = path.join(PUBLIC_DIR, 'favicon.svg');

/**
 * Builds a minimal PNG-in-ICO binary containing multiple square PNG frames.
 * @param {Array<{ size: number, data: Buffer }>} entries
 * @returns {Buffer}
 */
function buildIcoBuffer(entries) {
  const headerSize = 6;
  const dirEntrySize = 16;
  let offset = headerSize + dirEntrySize * entries.length;

  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // ICO type
  header.writeUInt16LE(entries.length, 4);

  const dirEntries = [];
  const payloads = [];

  for (const entry of entries) {
    const dim = entry.size >= 256 ? 0 : entry.size;
    const dir = Buffer.alloc(dirEntrySize);
    dir.writeUInt8(dim, 0);
    dir.writeUInt8(dim, 1);
    dir.writeUInt8(0, 2); // color count
    dir.writeUInt8(0, 3); // reserved
    dir.writeUInt16LE(1, 4); // planes
    dir.writeUInt16LE(32, 6); // bit count
    dir.writeUInt32LE(entry.data.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirEntries.push(dir);
    payloads.push(entry.data);
    offset += entry.data.length;
  }

  return Buffer.concat([header, ...dirEntries, ...payloads]);
}

/**
 * Creates an HTML wrapper to render an SVG cleanly at an exact pixel size.
 * @param {string} svgMarkup
 * @param {number} size
 * @param {{ fullBleed?: boolean, contentScale?: number, circular?: boolean }} options
 * @returns {string}
 */
function buildRenderHtml(svgMarkup, size, options = {}) {
  const fullBleed = Boolean(options.fullBleed);
  const contentScale = options.contentScale ?? 1;
  const circular = Boolean(options.circular);
  const innerSvg = fullBleed
    ? svgMarkup
        .replace(/clip-path="url\(#rounded\)"/, '')
        .replace(/<rect width="512" height="512" fill="url\(#bg\)" \/>/, '')
        .replace(/<!-- Subtle blueprint grid -->[\s\S]*?<\/g>/, '')
        .replace(/<rect\s+x="6"[\s\S]*?stroke-width="4"\s*\/>/, '')
    : svgMarkup;

  const radiusCss = circular ? '50%' : '0';
  const bgCss = fullBleed ? `linear-gradient(135deg, #0b1220 0%, #162338 100%)` : 'transparent';
  const gridOverlay = fullBleed
    ? `<svg class="bg-grid" viewBox="0 0 512 512" width="${size}" height="${size}" aria-hidden="true">
         <g stroke="#38bdf8" stroke-opacity="0.11" stroke-width="2">
           <path d="M64 0V512M128 0V512M192 0V512M256 0V512M320 0V512M384 0V512M448 0V512" />
           <path d="M0 64H512M0 128H512M0 192H512M0 256H512M0 320H512M0 384H512M0 448H512" />
         </g>
       </svg>`
    : '';

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; }
      html, body {
        width: ${size}px;
        height: ${size}px;
        overflow: hidden;
        background: transparent;
      }
      .frame {
        position: relative;
        width: ${size}px;
        height: ${size}px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: ${bgCss};
        border-radius: ${radiusCss};
        overflow: hidden;
      }
      .bg-grid {
        position: absolute;
        inset: 0;
        width: ${size}px;
        height: ${size}px;
        display: block;
      }
      .glyph {
        position: relative;
        width: ${Math.round(size * contentScale)}px;
        height: ${Math.round(size * contentScale)}px;
        display: block;
      }
    </style>
  </head>
  <body>
    <div class="frame">
      ${gridOverlay}
      ${innerSvg.replace('<svg ', '<svg class="glyph" ')}
    </div>
  </body>
</html>`;
}

/**
 * Renders a single PNG buffer using Playwright.
 * @param {import('@playwright/test').Page} page
 * @param {string} svgMarkup
 * @param {number} size
 * @param {{ fullBleed?: boolean, contentScale?: number, circular?: boolean }} options
 * @returns {Promise<Buffer>}
 */
async function renderPng(page, svgMarkup, size, options = {}) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(buildRenderHtml(svgMarkup, size, options), { waitUntil: 'load' });
  return await page.screenshot({
    type: 'png',
    omitBackground: !options.fullBleed,
    clip: { x: 0, y: 0, width: size, height: size },
  });
}

/**
 * Generates all web and Android legacy raster icon assets from public/favicon.svg.
 * @returns {Promise<void>}
 */
async function main() {
  const svgMarkup = await readFile(FAVICON_SVG_PATH, 'utf8');
  const browser = await chromium.launch({ headless: true });

  try {
    const context = await browser.newContext({ deviceScaleFactor: 1 });
    const page = await context.newPage();

    // Web raster icons
    const png16 = await renderPng(page, svgMarkup, 16);
    const png32 = await renderPng(page, svgMarkup, 32);
    const png48 = await renderPng(page, svgMarkup, 48);
    const appleTouch = await renderPng(page, svgMarkup, 180, {
      fullBleed: true,
      contentScale: 0.9,
    });
    const icon192 = await renderPng(page, svgMarkup, 192);
    const icon512 = await renderPng(page, svgMarkup, 512);
    const iconMaskable512 = await renderPng(page, svgMarkup, 512, {
      fullBleed: true,
      contentScale: 0.8,
    });

    await Promise.all([
      writeFile(path.join(PUBLIC_DIR, 'favicon-32x32.png'), png32),
      writeFile(path.join(PUBLIC_DIR, 'apple-touch-icon.png'), appleTouch),
      writeFile(path.join(PUBLIC_DIR, 'icon-192.png'), icon192),
      writeFile(path.join(PUBLIC_DIR, 'icon-512.png'), icon512),
      writeFile(path.join(PUBLIC_DIR, 'icon-maskable-512.png'), iconMaskable512),
      writeFile(
        path.join(PUBLIC_DIR, 'favicon.ico'),
        buildIcoBuffer([
          { size: 16, data: png16 },
          { size: 32, data: png32 },
          { size: 48, data: png48 },
        ])
      ),
    ]);

    // Android legacy density PNGs (rounded square + circular mask)
    const densities = [
      { dir: 'mipmap-mdpi', size: 48 },
      { dir: 'mipmap-hdpi', size: 72 },
      { dir: 'mipmap-xhdpi', size: 96 },
      { dir: 'mipmap-xxhdpi', size: 144 },
      { dir: 'mipmap-xxxhdpi', size: 192 },
    ];

    for (const density of densities) {
      const targetDir = path.join(ANDROID_RES_DIR, density.dir);
      await mkdir(targetDir, { recursive: true });
      const squarePng = await renderPng(page, svgMarkup, density.size);
      const roundPng = await renderPng(page, svgMarkup, density.size, {
        fullBleed: true,
        contentScale: 0.84,
        circular: true,
      });
      await Promise.all([
        writeFile(path.join(targetDir, 'ic_launcher.png'), squarePng),
        writeFile(path.join(targetDir, 'ic_launcher_round.png'), roundPng),
      ]);
    }

    console.log('Generated web icons (favicon.ico, PNGs) and Android legacy mipmap PNGs.');
  } finally {
    await browser.close();
  }
}

await main();
