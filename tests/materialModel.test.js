import { describe, expect, it } from 'vitest';
import { FlooringKind, MaterialCategory } from '../src/domain/enums.js';
import {
  buildFirestoreMaterialPayload,
  buildSwatchStoragePath,
  computeOklabDeltaE,
  createMaterialSpec,
  DEFAULT_STARTER_MATERIALS,
  isValidSwatchStoragePath,
  isValidWebpMagicBytes,
  MAX_SWATCH_WEBP_BYTES,
  normalizeHexColor,
  oklabToSrgbHex,
  parseFirestoreMaterialDoc,
  srgbHexToOklab,
  validateInlineWebpBase64,
} from '../src/domain/materialModel.js';

const ALLOWED_MATERIAL_KEYS = new Set([
  'name',
  'category',
  'baseColorHex',
  'secondaryColorHex',
  'roughness',
  'metalness',
  'repeatWidthIn',
  'repeatHeightIn',
  'swatchStoragePath',
  'provenance',
  'updatedByUid',
  'createdAt',
  'updatedAt',
]);

/**
 * Builds a minimal valid RIFF/WEBP byte buffer of `byteLength`.
 * @param {number} byteLength
 * @returns {Uint8Array}
 */
function makeWebpBytes(byteLength) {
  const bytes = new Uint8Array(byteLength);
  // "RIFF"
  bytes[0] = 0x52;
  bytes[1] = 0x49;
  bytes[2] = 0x46;
  bytes[3] = 0x46;
  // "WEBP"
  bytes[8] = 0x57;
  bytes[9] = 0x45;
  bytes[10] = 0x42;
  bytes[11] = 0x50;
  return bytes;
}

/**
 * Checks recursively that no `undefined` values exist in Firestore payloads.
 * @param {unknown} value
 * @returns {boolean}
 */
function hasUndefinedValue(value) {
  if (value === undefined) {
    return true;
  }
  if (value === null || typeof value !== 'object') {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some((entry) => hasUndefinedValue(entry));
  }
  return Object.values(value).some((entry) => hasUndefinedValue(entry));
}

describe('materialModel Oklab color math, WebP magic bytes, Storage paths, and firestore.rules parity', () => {
  it('round-trips sRGB hex <-> Oklab accurately and computes perceptual DeltaE', () => {
    const samples = ['#000000', '#ffffff', '#a8d5ee', '#c89b6b', '#d9cfc1', '#3b82f6', '#ec4899'];
    for (const hex of samples) {
      const lab = srgbHexToOklab(hex);
      const back = oklabToSrgbHex(lab);
      expect(back).toBe(hex);
      expect(computeOklabDeltaE(hex, back)).toBeLessThan(1e-6);
    }

    expect(normalizeHexColor(' #A8D5EE ')).toBe('#a8d5ee');
    expect(normalizeHexColor('abc')).toBe('#aabbcc');
    expect(normalizeHexColor('not-a-hex', '#123456')).toBe('#123456');

    // Similar paints have tiny DeltaE; contrasting paints have large DeltaE
    const similarDelta = computeOklabDeltaE('#f2ece1', '#efe8dc');
    const distantDelta = computeOklabDeltaE('#f2ece1', '#1e293b');
    expect(similarDelta).toBeLessThan(0.03);
    expect(distantDelta).toBeGreaterThan(0.5);
  });

  it('enforces WebP RIFF/WEBP magic bytes and < 64 KB budget for Uint8Array and inline base64', () => {
    expect(isValidWebpMagicBytes(makeWebpBytes(12))).toBe(true);
    expect(isValidWebpMagicBytes(makeWebpBytes(MAX_SWATCH_WEBP_BYTES))).toBe(true);
    // Rejects >= 64 KB (65536 bytes) matching storage.rules
    expect(isValidWebpMagicBytes(makeWebpBytes(MAX_SWATCH_WEBP_BYTES + 1))).toBe(false);
    // Rejects too short
    expect(isValidWebpMagicBytes(new Uint8Array(11))).toBe(false);
    // Rejects PNG header masquerading as WebP
    const fakePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    expect(isValidWebpMagicBytes(fakePng)).toBe(false);
    expect(isValidWebpMagicBytes('RIFF....WEBP')).toBe(false);

    const validWebpBase64 = Buffer.from(makeWebpBytes(32)).toString('base64');
    expect(validateInlineWebpBase64(validWebpBase64)).toBe(validWebpBase64);
    expect(validateInlineWebpBase64(`data:image/webp;base64,${validWebpBase64}`)).toBe(
      validWebpBase64
    );

    const fakePngBase64 = Buffer.from(fakePng).toString('base64');
    expect(validateInlineWebpBase64(fakePngBase64)).toBeNull();

    const oversizedBase64 = Buffer.from(makeWebpBytes(MAX_SWATCH_WEBP_BYTES + 1)).toString(
      'base64'
    );
    expect(validateInlineWebpBase64(oversizedBase64)).toBeNull();
  });

  it('enforces house-scoped swatchStoragePath and rejects cross-house or traversal paths', () => {
    const path = buildSwatchStoragePath('house-alpha', 'mat_oak_01');
    expect(path).toBe('houses/house-alpha/swatches/mat_oak_01.webp');
    expect(isValidSwatchStoragePath(path, 'house-alpha')).toBe(true);

    // Cross-house reference MUST fail
    expect(isValidSwatchStoragePath(path, 'house-beta')).toBe(false);
    // Path traversal / nested folder / wrong extension MUST fail
    expect(
      isValidSwatchStoragePath('houses/house-alpha/swatches/../other/mat.webp', 'house-alpha')
    ).toBe(false);
    expect(isValidSwatchStoragePath('houses/house-alpha/swatches/mat.png', 'house-alpha')).toBe(
      false
    );
    expect(() => buildSwatchStoragePath('../evil', 'mat-1')).toThrow();
    expect(() => buildSwatchStoragePath('house-alpha', 'mat/sub')).toThrow();
  });

  it('provides curated starter materials and builds/parses Firestore payloads matching firestore.rules', () => {
    expect(DEFAULT_STARTER_MATERIALS.length).toBeGreaterThanOrEqual(7);
    const names = DEFAULT_STARTER_MATERIALS.map((m) => m.name);
    expect(names).toContain('Knotty Pine');
    expect(names).toContain('Natural White Oak');
    expect(names).toContain('Warm Loop Carpet');
    expect(names).toContain('Sky Blue Paint');
    expect(names).toContain('Warm Linen Paint');
    expect(names).toContain('Crisp White Trim');
    expect(names).toContain('Slate Ceramic Tile');

    const ts = { _type: 'serverTimestamp' };
    const mat = createMaterialSpec(
      {
        id: 'mat-sage-wall',
        name: '  Sage Plaster \u0007 ',
        category: MaterialCategory.WALL_PAINT,
        baseColorHex: '#9EB5A3',
        secondaryColorHex: '#849E89',
        roughness: 0.85,
        metalness: 0.0,
        repeatWidthIn: 36,
        repeatHeightIn: 36,
        swatchStoragePath: 'houses/house-1/swatches/mat-sage-wall.webp',
        provenance: { source: 'ar_scan', scanId: 'scan_99', colorConfidence: 0.91 },
      },
      'house-1'
    );

    const createPayload = buildFirestoreMaterialPayload(mat, 'house-1', 'uid-owner', ts, true);
    expect(hasUndefinedValue(createPayload)).toBe(false);
    expect(Object.keys(createPayload).sort()).toEqual(Array.from(ALLOWED_MATERIAL_KEYS).sort());
    expect(createPayload.name).toBe('Sage Plaster');
    expect(createPayload.baseColorHex).toBe('#9eb5a3');
    expect(createPayload.swatchStoragePath).toBe('houses/house-1/swatches/mat-sage-wall.webp');
    expect(createPayload.updatedByUid).toBe('uid-owner');

    const updatePayload = buildFirestoreMaterialPayload(mat, 'house-1', 'uid-owner', ts, false);
    expect('createdAt' in updatePayload).toBe(false);

    // Cross-house swatchStoragePath is stripped to null when targeting a different house
    const crossHousePayload = buildFirestoreMaterialPayload(
      mat,
      'house-other',
      'uid-owner',
      ts,
      true
    );
    expect(crossHousePayload.swatchStoragePath).toBeNull();

    const parsed = parseFirestoreMaterialDoc('mat-sage-wall', createPayload, 'house-1');
    expect(parsed).not.toBeNull();
    expect(parsed?.id).toBe('mat-sage-wall');
    expect(parsed?.baseColorHex).toBe('#9eb5a3');
    expect(parsed?.swatchStoragePath).toBe('houses/house-1/swatches/mat-sage-wall.webp');

    // Hardwood material resolves FlooringKind automatically
    const wood = createMaterialSpec({
      name: 'White Oak',
      category: MaterialCategory.WOOD,
      baseColorHex: '#cbb08a',
    });
    expect(wood.flooringKind).toBe(FlooringKind.HARDWOOD_PLANK);

    // Invalid Firestore doc returns null
    expect(parseFirestoreMaterialDoc('bad-id', { name: 'Missing color' }, 'house-1')).toBeNull();
  });
});
