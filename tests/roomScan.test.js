import { describe, expect, it } from 'vitest';
import { DoorHinge, ScanFeatureKind, ScanSourceMode, WallId } from '../src/domain/enums.js';
import { createRoomConfig } from '../src/domain/roomConfig.js';
import {
  buildRoomPatchFromScan,
  mapWallFeatureToRoomPatch,
  normalizeHandoffCode,
  parseAndValidateRoomScanJson,
  validateAndClampRoomScan,
} from '../src/domain/roomScan.js';

describe('roomScan domain validation & mapping', () => {
  const baseRoom = createRoomConfig();

  it('normalizes valid Crockford Base32 6-character handoff codes', () => {
    expect(normalizeHandoffCode('ab3-k7m')).toBe('AB3K7M');
    expect(normalizeHandoffCode(' o i l 2 3 4 ')).toBe('011234');
    expect(normalizeHandoffCode('ABC')).toBeNull();
    expect(normalizeHandoffCode('ABC12U')).toBeNull();
    expect(normalizeHandoffCode(123456)).toBeNull();
  });

  it('validates and clamps a multi-wall ARCore depth-fused RoomScanBundle', () => {
    const bundle = validateAndClampRoomScan(
      {
        schemaVersion: 1,
        scanId: 'scan_pixel10a_01',
        sourceMode: ScanSourceMode.ARCORE_DEPTH_FUSED,
        deviceModel: 'Pixel 10a',
        roomDimsIn: { width: 110, length: 170, ceilingH: 95, kneeWallH: 60 },
        walls: [
          {
            wallId: WallId.NORTH,
            wallWidthIn: 170,
            wallHeightIn: 95,
            scalePxPerIn: 10,
            reprojectionErrorPx: 0.9,
            depthCoverageRatio: 0.78,
            detectorUsed: 'gemini-3-flash-preview+edge_depth',
            baseboard: { heightIn: 4.5, protrusionIn: 0.65, confidence: 0.94 },
            features: [
              {
                id: 'entry_1',
                kind: ScanFeatureKind.DOOR,
                label: 'Entry Door',
                offsetIn: 6.2,
                widthIn: 32,
                heightIn: 80,
                bottomIn: 0,
                depthDeltaIn: -2.4,
                trimWidthIn: 3.5,
                hingeSide: DoorHinge.RIGHT,
                confidence: 0.92,
              },
            ],
            warnings: [],
          },
          {
            wallId: WallId.SOUTH,
            wallWidthIn: 170,
            wallHeightIn: 60,
            scalePxPerIn: 10,
            reprojectionErrorPx: 1.1,
            depthCoverageRatio: 0.81,
            features: [
              {
                id: 'gb_1',
                kind: ScanFeatureKind.GLASS_BLOCK_WINDOW,
                offsetIn: 6,
                widthIn: 18,
                heightIn: 24,
                bottomIn: 30,
                gridCols: 3,
                gridRows: 4,
                confidence: 0.88,
              },
              {
                id: 'closet_1',
                kind: ScanFeatureKind.CLOSET_DOOR,
                offsetIn: 36,
                widthIn: 30,
                heightIn: 56,
                bottomIn: 0,
                hingeSide: DoorHinge.LEFT,
                confidence: 0.91,
              },
              {
                id: 'bookcase_1',
                kind: ScanFeatureKind.BOOKCASE,
                offsetIn: 78,
                widthIn: 48,
                heightIn: 46,
                bottomIn: 8,
                depthDeltaIn: -11.5,
                confidence: 0.89,
              },
            ],
          },
        ],
      },
      baseRoom
    );

    expect(bundle.walls).toHaveLength(2);
    expect(bundle.deviceModel).toBe('Pixel 10a');
    expect(bundle.walls[0].baseboard?.heightIn).toBe(4.5);

    const patch = buildRoomPatchFromScan(bundle, baseRoom);
    expect(patch.width).toBe(110);
    expect(patch.doorWidth).toBe(32);
    expect(patch.doorFromSouth).toBe(6.2);
    expect(patch.gbCols).toBe(3);
    expect(patch.gbRows).toBe(4);
    expect(patch.closetGapFromGB).toBe(12);
    expect(patch.bookcaseDepth).toBe(11.5);
    expect(patch.bookcaseGapFromCloset).toBe(12);
  });

  it('rejects prototype-polluting keys and oversized JSON payloads', () => {
    const poisoned = JSON.parse(
      '{"schemaVersion":1,"walls":[{"wallId":"north","features":[],"__proto__":{"polluted":true}}]}'
    );
    expect(() => validateAndClampRoomScan(poisoned, baseRoom)).toThrow(/forbidden keys/i);

    const huge = `{"schemaVersion":1,"pad":"${'x'.repeat(300 * 1024)}"}`;
    expect(() => parseAndValidateRoomScanJson(huge, baseRoom)).toThrow(/256 KB/i);
  });

  it('clamps out-of-range feature dimensions and confidence scores safely', () => {
    const singleWall = validateAndClampRoomScan(
      {
        wallId: WallId.WEST,
        wallWidthIn: 108,
        wallHeightIn: 96,
        features: [
          {
            id: 'win_1',
            kind: ScanFeatureKind.WINDOW,
            offsetIn: 250,
            widthIn: 40,
            heightIn: 50,
            bottomIn: 200,
            confidence: 5.5,
          },
        ],
      },
      baseRoom
    );

    const feat = singleWall.walls[0].features[0];
    expect(feat.offsetIn).toBe(68);
    expect(feat.bottomIn).toBe(46);
    expect(feat.confidence).toBe(1);

    const patch = mapWallFeatureToRoomPatch(feat, WallId.WEST, baseRoom);
    expect(patch.winWidth).toBe(40);
    expect(patch.winFromEast).toBe(48);
  });
});
