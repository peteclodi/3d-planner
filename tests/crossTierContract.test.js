import { beforeAll, describe, expect, it } from 'vitest';
import {
  DoorHinge,
  RoomType,
  ScanFeatureKind,
  ScanSourceMode,
  WallId,
} from '../src/domain/enums.js';
import { createRoomFromPreset } from '../src/domain/houseModel.js';
import { DEFAULT_ROOM_CONFIG } from '../src/domain/roomConfig.js';
import {
  ROOM_SCAN_SCHEMA_VERSION,
  ROOM_SCAN_SCHEMA_VERSION_V2,
  applyScanBundleToRoomV2,
  buildRoomPatchFromScan,
  normalizeHandoffCode,
  parseAndValidateRoomScanJson,
  validateAndClampRoomScan,
  validateAndClampWallScan,
} from '../src/domain/roomScan.js';

/**
 * @typedef {Object} NumericBounds
 * @property {number} minimum
 * @property {number} maximum
 */

/**
 * @typedef {Object} RoomVisionSchema
 * @property {string} $schema
 * @property {string} $id
 * @property {{
 *   schemaVersion: { const: number },
 *   sourceMode: { enum: string[] },
 *   roomDimsIn: {
 *     required: string[],
 *     properties: {
 *       width: NumericBounds,
 *       length: NumericBounds,
 *       ceilingH: NumericBounds,
 *       kneeWallH: NumericBounds,
 *     },
 *   },
 * }} properties
 */

/**
 * @typedef {Object} WallCornerPixel
 * @property {number} x
 * @property {number} y
 */

/**
 * @typedef {Object} RoughHint
 * @property {string} kind
 * @property {string} [label]
 * @property {number} x
 * @property {number} y
 */

/**
 * @typedef {Object} WallSolveMetadataFixture
 * @property {string} wallId
 * @property {number} wallWidthIn
 * @property {number} wallHeightIn
 * @property {{ width: number, length: number, ceilingH: number, kneeWallH: number }} roomDimsIn
 * @property {{
 *   fx: number,
 *   fy: number,
 *   cx: number,
 *   cy: number,
 *   imageWidth: number,
 *   imageHeight: number,
 * }} intrinsics
 * @property {{
 *   position: number[],
 *   rotationQuaternion: number[],
 *   gravityInCamera: number[],
 *   pitchDeg: number,
 *   rollDeg: number,
 * }} cameraPose
 * @property {WallCornerPixel[]} wallCornerPixels
 * @property {RoughHint[]} roughHints
 * @property {boolean} allowGemini
 * @property {string} sourceMode
 * @property {string} deviceModel
 * @property {number} depthCoverageRatio
 * @property {number} depthWidth
 * @property {number} depthHeight
 */

/**
 * @typedef {Object} SolvedWallResponseFixture
 * @property {number} schemaVersion
 * @property {string} scanId
 * @property {string} createdAt
 * @property {string} sourceMode
 * @property {string} deviceModel
 * @property {{ width: number, length: number, ceilingH: number, kneeWallH: number }} roomDimsIn
 * @property {Record<string, unknown>} wall
 * @property {string} handoffCode
 * @property {string} handoffExpiresAt
 */

const SCHEMA_URL = new URL('../docs/schemas/room-vision-v1.json', import.meta.url);
const METADATA_URL = new URL(
  '../docs/schemas/fixtures/wall-solve-metadata-v1.json',
  import.meta.url
);
const SOLVED_WALL_URL = new URL(
  '../docs/schemas/fixtures/solved-wall-response-v1.json',
  import.meta.url
);
const BUNDLE_URL = new URL('../docs/schemas/fixtures/room-scan-bundle-v1.json', import.meta.url);
const BUNDLE_V2_LSHAPE_URL = new URL(
  '../docs/schemas/fixtures/room-scan-bundle-v2-lshape.json',
  import.meta.url
);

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

describe('cross-tier golden schema contracts (v1)', () => {
  /** @type {RoomVisionSchema} */
  let schema;
  /** @type {WallSolveMetadataFixture} */
  let metadata;
  /** @type {SolvedWallResponseFixture} */
  let solvedWallResponse;
  /** @type {string} */
  let bundleText;
  /** @type {string} */
  let bundleV2LShapeText;
  /** @type {unknown} */
  let rawBundle;

  beforeAll(async () => {
    const [schemaText, metadataText, solvedWallText, loadedBundleText, loadedBundleV2Text] =
      await Promise.all([
        readUtf8(SCHEMA_URL),
        readUtf8(METADATA_URL),
        readUtf8(SOLVED_WALL_URL),
        readUtf8(BUNDLE_URL),
        readUtf8(BUNDLE_V2_LSHAPE_URL),
      ]);
    schema = JSON.parse(schemaText);
    metadata = JSON.parse(metadataText);
    solvedWallResponse = JSON.parse(solvedWallText);
    bundleText = loadedBundleText;
    bundleV2LShapeText = loadedBundleV2Text;
    rawBundle = JSON.parse(loadedBundleText);
  });

  it('aligns schema constants and source modes with domain enums', () => {
    expect(schema.properties.schemaVersion.const).toBe(ROOM_SCAN_SCHEMA_VERSION);
    expect(schema.properties.sourceMode.enum).toContain(ScanSourceMode.ARCORE_DEPTH_FUSED);
    expect(schema.properties.sourceMode.enum).toContain(ScanSourceMode.PHOTO_ONLY);
  });

  it('validates room-scan-bundle-v1.json and maps all 4 features to a RoomConfig patch', () => {
    const parsedFromJson = parseAndValidateRoomScanJson(bundleText, DEFAULT_ROOM_CONFIG);
    const parsedFromObject = validateAndClampRoomScan(rawBundle, DEFAULT_ROOM_CONFIG);

    expect(parsedFromJson).toEqual(parsedFromObject);
    expect(parsedFromJson.schemaVersion).toBe(ROOM_SCAN_SCHEMA_VERSION);
    expect(parsedFromJson.sourceMode).toBe(ScanSourceMode.ARCORE_DEPTH_FUSED);
    expect(parsedFromJson.walls).toHaveLength(2);

    const northWall = parsedFromJson.walls.find((w) => w.wallId === WallId.NORTH);
    const southWall = parsedFromJson.walls.find((w) => w.wallId === WallId.SOUTH);
    expect(northWall).toBeDefined();
    expect(southWall).toBeDefined();

    const northFeatures = northWall ? northWall.features : [];
    const southFeatures = southWall ? southWall.features : [];
    expect(northFeatures).toHaveLength(1);
    expect(southFeatures).toHaveLength(3);

    const entryDoor = northFeatures.find((f) => f.id === 'entry-door-1');
    expect(entryDoor).toBeDefined();
    expect(entryDoor?.kind).toBe(ScanFeatureKind.DOOR);
    expect(entryDoor?.hingeSide).toBe(DoorHinge.RIGHT);

    const glassBlock = southFeatures.find((f) => f.id === 'gb-1');
    expect(glassBlock).toBeDefined();
    expect(glassBlock?.kind).toBe(ScanFeatureKind.GLASS_BLOCK_WINDOW);
    expect(glassBlock?.gridCols).toBe(2);
    expect(glassBlock?.gridRows).toBe(4);

    const closet = southFeatures.find((f) => f.id === 'closet-1');
    expect(closet).toBeDefined();
    expect(closet?.kind).toBe(ScanFeatureKind.CLOSET_DOOR);
    expect(closet?.hingeSide).toBe(DoorHinge.LEFT);

    const bookcase = southFeatures.find((f) => f.id === 'bookcase-1');
    expect(bookcase).toBeDefined();
    expect(bookcase?.kind).toBe(ScanFeatureKind.BOOKCASE);

    const patch = buildRoomPatchFromScan(parsedFromJson, DEFAULT_ROOM_CONFIG);
    expect(patch.width).toBe(108);
    expect(patch.length).toBe(168);
    expect(patch.ceilingH).toBe(96);
    expect(patch.kneeWallH).toBe(60);
    expect(patch.doorWidth).toBe(30);
    expect(patch.gbCols).toBe(2);
    expect(patch.gbRows).toBe(4);
    expect(patch.closetWidth).toBe(30);
    expect(patch.bookcaseWidth).toBe(48);
    expect(patch.bookcaseDepth).toBe(10);
  });

  it('validates solved-wall-response-v1.json wall payload and normalizes its handoff code', () => {
    expect(solvedWallResponse.schemaVersion).toBe(ROOM_SCAN_SCHEMA_VERSION);
    expect(solvedWallResponse.handoffCode).toBe('AB3K7M');
    expect(normalizeHandoffCode(solvedWallResponse.handoffCode)).toBe('AB3K7M');
    expect(normalizeHandoffCode('ab3-k7m')).toBe('AB3K7M');

    const wall = validateAndClampWallScan(solvedWallResponse.wall, DEFAULT_ROOM_CONFIG);
    expect(wall).not.toBeNull();
    expect(wall?.wallId).toBe(WallId.NORTH);
    expect(wall?.wallWidthIn).toBe(144);
    expect(wall?.wallHeightIn).toBe(96);
    expect(wall?.baseboard?.heightIn).toBe(4.2);
    expect(wall?.features).toHaveLength(1);
    expect(wall?.features[0].id).toBe('door-1');
    expect(wall?.features[0].kind).toBe(ScanFeatureKind.DOOR);
    expect(wall?.features[0].widthIn).toBe(30);
  });

  it('validates wall-solve-metadata-v1.json against room-vision-v1.json bounds and vector shapes', () => {
    const dimBounds = schema.properties.roomDimsIn.properties;

    expect(metadata.roomDimsIn.width).toBeGreaterThanOrEqual(dimBounds.width.minimum);
    expect(metadata.roomDimsIn.width).toBeLessThanOrEqual(dimBounds.width.maximum);
    expect(metadata.roomDimsIn.length).toBeGreaterThanOrEqual(dimBounds.length.minimum);
    expect(metadata.roomDimsIn.length).toBeLessThanOrEqual(dimBounds.length.maximum);
    expect(metadata.roomDimsIn.ceilingH).toBeGreaterThanOrEqual(dimBounds.ceilingH.minimum);
    expect(metadata.roomDimsIn.ceilingH).toBeLessThanOrEqual(dimBounds.ceilingH.maximum);
    expect(metadata.roomDimsIn.kneeWallH).toBeGreaterThanOrEqual(dimBounds.kneeWallH.minimum);
    expect(metadata.roomDimsIn.kneeWallH).toBeLessThanOrEqual(dimBounds.kneeWallH.maximum);

    expect(schema.properties.sourceMode.enum).toContain(metadata.sourceMode);

    expect(metadata.wallCornerPixels).toHaveLength(4);
    for (const corner of metadata.wallCornerPixels) {
      expect(Number.isFinite(corner.x)).toBe(true);
      expect(Number.isFinite(corner.y)).toBe(true);
      expect(corner.x).toBeGreaterThanOrEqual(0);
      expect(corner.x).toBeLessThanOrEqual(metadata.intrinsics.imageWidth);
      expect(corner.y).toBeGreaterThanOrEqual(0);
      expect(corner.y).toBeLessThanOrEqual(metadata.intrinsics.imageHeight);
    }

    expect(metadata.roughHints.length).toBeGreaterThan(0);
    for (const hint of metadata.roughHints) {
      expect(hint.x).toBeGreaterThanOrEqual(0);
      expect(hint.x).toBeLessThanOrEqual(1);
      expect(hint.y).toBeGreaterThanOrEqual(0);
      expect(hint.y).toBeLessThanOrEqual(1);
    }

    expect(metadata.cameraPose.position).toHaveLength(3);
    expect(metadata.cameraPose.gravityInCamera).toHaveLength(3);
    expect(metadata.cameraPose.rotationQuaternion).toHaveLength(4);
    for (const component of [
      ...metadata.cameraPose.position,
      ...metadata.cameraPose.gravityInCamera,
      ...metadata.cameraPose.rotationQuaternion,
    ]) {
      expect(Number.isFinite(component)).toBe(true);
    }
    expect(Number.isFinite(metadata.cameraPose.pitchDeg)).toBe(true);
    expect(Number.isFinite(metadata.cameraPose.rollDeg)).toBe(true);
  });

  it('validates room-scan-bundle-v2-lshape.json and produces 6 wallSegments via applyScanBundleToRoomV2', () => {
    const bundle = parseAndValidateRoomScanJson(bundleV2LShapeText, DEFAULT_ROOM_CONFIG);

    expect(bundle.schemaVersion).toBe(ROOM_SCAN_SCHEMA_VERSION_V2);
    expect(bundle.sourceMode).toBe(ScanSourceMode.ARCORE_DEPTH_FUSED);
    expect(bundle.deviceModel).toBe('Pixel 7 Pro');
    expect(bundle.loopClosureErrorIn).toBe(1.2);
    expect(bundle.tapeCalibrated).toBe(true);
    expect(bundle.rawBoundsIn).toEqual({
      width: 144,
      length: 168,
      ceilingH: 96,
      kneeWallH: null,
    });
    expect(bundle.perimeterVerticesIn).toEqual([
      { xIn: 0, zIn: 0 },
      { xIn: 144, zIn: 0 },
      { xIn: 144, zIn: 108 },
      { xIn: 96, zIn: 108 },
      { xIn: 96, zIn: 168 },
      { xIn: 0, zIn: 168 },
    ]);
    expect(bundle.walls).toHaveLength(2);
    expect(bundle.walls.map((w) => w.wallId)).toEqual([WallId.NORTH, WallId.WEST]);

    const baseRoomV2 = createRoomFromPreset(RoomType.LIVING_ROOM);
    const { nextRoomV2 } = applyScanBundleToRoomV2(bundle, baseRoomV2);

    expect(nextRoomV2.perimeter.vertices).toEqual(bundle.perimeterVerticesIn);
    expect(nextRoomV2.perimeter.isOrthogonalLocked).toBe(true);
    expect(nextRoomV2.wallSegments).toHaveLength(6);
  });
});
