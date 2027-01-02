import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ClearanceEvaluator } from '../src/domain/clearanceRules.js';
import { FlooringKind, HouseRole, MaterialCategory, WallId } from '../src/domain/enums.js';
import { createMaterialSpec } from '../src/domain/materialModel.js';
import { validateAndClampRoomScan } from '../src/domain/roomScan.js';
import {
  CloudSyncController,
  createInMemoryCloudHouseRepository,
} from '../src/integrations/cloudHouseRepository.js';
import {
  MaterialProvider,
  normalizeExtrudedFloorUVs,
  synthesizeProceduralRgbaPair,
} from '../src/scene/materialProvider.js';
import { RoomBuilder } from '../src/scene/roomBuilder.js';
import { HouseStore } from '../src/state/houseStore.js';
import { PlannerStore } from '../src/state/plannerStore.js';

/**
 * Builds a minimal valid `< 64 KB` RIFF/WEBP byte buffer (`RIFF` + size + `WEBP` + `VP8 ` chunk)
 * and its RFC 4648 base64 representation for deterministic unit tests.
 * @param {number} [payloadLen=32]
 * @returns {{ bytes: Uint8Array, base64: string }}
 */
function createValidTestWebpPayload(payloadLen = 32) {
  const totalLen = 12 + payloadLen;
  const bytes = new Uint8Array(totalLen);
  // 'RIFF'
  bytes[0] = 0x52;
  bytes[1] = 0x49;
  bytes[2] = 0x46;
  bytes[3] = 0x46;
  const riffSize = totalLen - 8;
  bytes[4] = riffSize & 0xff;
  bytes[5] = (riffSize >> 8) & 0xff;
  bytes[6] = (riffSize >> 16) & 0xff;
  bytes[7] = (riffSize >> 24) & 0xff;
  // 'WEBP'
  bytes[8] = 0x57;
  bytes[9] = 0x45;
  bytes[10] = 0x42;
  bytes[11] = 0x50;
  for (let i = 12; i < totalLen; i += 1) {
    bytes[i] = (i * 37 + 19) & 0xff;
  }
  const base64 = Buffer.from(bytes).toString('base64');
  return { bytes, base64 };
}

function createStubTextureProvider() {
  const pineTex = new THREE.Texture();
  const carpetTex = new THREE.Texture();
  const gbTex = new THREE.Texture();
  return {
    getPineTexture: () => pineTex,
    getCarpetTexture: () => carpetTex,
    getGlassBlockTexture: () => gbTex,
    getSharedTextures: () => new Set([pineTex, carpetTex, gbTex]),
    dispose: () => {},
  };
}

describe('Phase 5 MaterialProvider, PBR RoomBuilder Flooring & Cloud Storage Swatch Sync', () => {
  it('computes physical inch UV repeats, SRGB/RepeatWrapping maps, micro-bump maps, and normalized ExtrudeGeometry UVs', () => {
    const provider = new MaterialProvider();
    const oakSpec = createMaterialSpec({
      id: 'mat-test-oak',
      name: 'Quarter-Sawn Oak',
      category: MaterialCategory.WOOD,
      baseColorHex: '#c8a67c',
      secondaryColorHex: '#9a7850',
      roughness: 0.58,
      metalness: 0.02,
      repeatWidthIn: 36,
      repeatHeightIn: 24,
      flooringKind: FlooringKind.HARDWOOD_PLANK,
    });

    const mat = provider.resolveSurfaceMaterial({
      materialOrHex: oakSpec,
      spanUIn: 144,
      spanVIn: 168,
      flooringKind: FlooringKind.HARDWOOD_PLANK,
    });

    expect(mat).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(mat.roughness).toBeCloseTo(0.58, 3);
    expect(mat.metalness).toBeCloseTo(0.02, 3);
    expect(mat.map).not.toBeNull();
    expect(mat.bumpMap).not.toBeNull();
    expect(mat.bumpScale).toBeCloseTo(0.16, 3);
    expect(mat.map?.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(mat.bumpMap?.colorSpace).toBe(THREE.NoColorSpace);
    expect(mat.map?.wrapS).toBe(THREE.RepeatWrapping);
    expect(mat.map?.wrapT).toBe(THREE.RepeatWrapping);
    expect(mat.map?.repeat.x).toBeCloseTo(4, 3); // 144 / 36
    expect(mat.map?.repeat.y).toBeCloseTo(7, 3); // 168 / 24

    // Small surface clamps UV repeat to >= 1
    const smallRepeat = MaterialProvider.computePhysicalUvRepeat(12, 10, 36, 24);
    expect(smallRepeat).toEqual({ repeatU: 1, repeatV: 1 });

    // ExtrudeGeometry floor UV normalization maps [0..144] x [0..168] into [0..1] x [0..1]
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(144, 0);
    shape.lineTo(144, 168);
    shape.lineTo(0, 168);
    shape.closePath();
    const extrude = new THREE.ExtrudeGeometry(shape, { depth: 2, bevelEnabled: false });
    extrude.rotateX(Math.PI * 0.5);
    normalizeExtrudedFloorUVs(extrude, { minX: 0, minZ: 0, width: 144, length: 168 });
    const uv = extrude.getAttribute('uv');
    for (let i = 0; i < uv.count; i += 1) {
      expect(uv.getX(i)).toBeGreaterThanOrEqual(-1e-5);
      expect(uv.getX(i)).toBeLessThanOrEqual(1 + 1e-5);
      expect(uv.getY(i)).toBeGreaterThanOrEqual(-1e-5);
      expect(uv.getY(i)).toBeLessThanOrEqual(1 + 1e-5);
    }
    extrude.dispose();
    provider.dispose();
  });

  it('synthesizes distinct procedural textures across all 5 FlooringKind modes and integrates with RoomBuilder', () => {
    const baseSpec = createMaterialSpec({
      id: 'mat-floor-base',
      name: 'Architectural Floor',
      category: MaterialCategory.WOOD,
      baseColorHex: '#c49b6c',
      secondaryColorHex: '#8d6840',
      roughness: 0.64,
      repeatWidthIn: 24,
      repeatHeightIn: 24,
    });

    const kinds = [
      FlooringKind.CARPET,
      FlooringKind.HARDWOOD_PLANK,
      FlooringKind.HERRINGBONE,
      FlooringKind.TILE,
      FlooringKind.VINYL,
    ];
    const signatures = new Set();
    for (const kind of kinds) {
      const { colorRgba, bumpRgba } = synthesizeProceduralRgbaPair(baseSpec, kind);
      expect(colorRgba.byteLength).toBe(256 * 256 * 4);
      expect(bumpRgba.byteLength).toBe(256 * 256 * 4);
      let checksum = 0;
      for (let i = 0; i < colorRgba.length; i += 97) {
        checksum = (checksum * 31 + colorRgba[i]) >>> 0;
      }
      signatures.add(checksum);
    }
    expect(signatures.size).toBe(kinds.length);

    const plannerStore = new PlannerStore(new ClearanceEvaluator());
    const houseStore = new HouseStore(plannerStore);
    const stubTex = createStubTextureProvider();
    const provider = new MaterialProvider({
      textureProvider: /** @type {import('../src/scene/textureProvider.js').TextureProvider} */ (
        /** @type {unknown} */ (stubTex)
      ),
      getMaterialById: (id) => houseStore.getMaterialById(id),
    });

    houseStore.applyMaterialToActiveRoomFloor('mat-natural-white-oak');
    houseStore.setActiveRoomFlooringKind(FlooringKind.HERRINGBONE);
    houseStore.applyMaterialToActiveRoomWall('mat-sky-blue-paint', WallId.WEST);

    const roomGroup = new THREE.Group();
    const helpersGroup = new THREE.Group();
    const builder = new RoomBuilder(
      roomGroup,
      helpersGroup,
      /** @type {import('../src/scene/textureProvider.js').TextureProvider} */ (
        /** @type {unknown} */ (stubTex)
      ),
      provider
    );
    builder.build(
      plannerStore.getRoomConfig(),
      plannerStore.getClosetVisitor(),
      false,
      plannerStore.getFurnitureItems(),
      houseStore.getActiveRoom()
    );

    // First child in roomGroup is the floor mesh using our PBR Herringbone texture
    const floorMesh = /** @type {THREE.Mesh} */ (roomGroup.children[0]);
    const floorMat = /** @type {THREE.MeshStandardMaterial} */ (floorMesh.material);
    expect(floorMat.map).not.toBe(stubTex.getCarpetTexture());
    expect(provider.getOwnedTextures().has(/** @type {THREE.Texture} */ (floorMat.map))).toBe(true);

    // Rebuilding room preserves cached shared textures in MaterialProvider without premature disposal
    const prevOwnedCount = provider.getOwnedTextures().size;
    builder.build(
      plannerStore.getRoomConfig(),
      plannerStore.getClosetVisitor(),
      false,
      plannerStore.getFurnitureItems(),
      houseStore.getActiveRoom()
    );
    expect(provider.getOwnedTextures().size).toBe(prevOwnedCount);

    provider.dispose();
    houseStore.destroy();
  });

  it('caches < 64 KB WebP swatches, rejects invalid magic bytes, and disposes 100% of textures with 0 leaks', async () => {
    const provider = new MaterialProvider();
    const { bytes: validWebp } = createValidTestWebpPayload(48);
    const badMagic = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const oversized = new Uint8Array(65536);
    oversized.set(validWebp.subarray(0, 12), 0);

    expect(await provider.preloadSwatchBytes('mat-bad', badMagic)).toBe(false);
    expect(await provider.preloadSwatchBytes('mat-huge', oversized)).toBe(false);
    expect(await provider.preloadSwatchBytes('mat-scanned-walnut', validWebp, '#8b5a2b')).toBe(
      true
    );

    const walnutSpec = createMaterialSpec({
      id: 'mat-scanned-walnut',
      name: 'Scanned Walnut',
      category: MaterialCategory.WOOD,
      baseColorHex: '#8b5a2b',
      roughness: 0.55,
      repeatWidthIn: 24,
      repeatHeightIn: 24,
    });

    const m1 = provider.resolveSurfaceMaterial({
      materialOrHex: walnutSpec,
      spanUIn: 96,
      spanVIn: 120,
    });
    const m2 = provider.resolveSurfaceMaterial({
      materialOrHex: walnutSpec,
      spanUIn: 96,
      spanVIn: 120,
    });
    // Cached variant returns identical GPU texture instances for identical physical UV repeat
    expect(m1.map).toBe(m2.map);
    expect(m1.bumpMap).toBe(m2.bumpMap);

    // Also add a second material so we can verify both targeted eviction and full dispose()
    const linenSpec = createMaterialSpec({
      id: 'mat-linen',
      name: 'Linen Paint',
      category: MaterialCategory.WALL_PAINT,
      baseColorHex: '#efe9dd',
      repeatWidthIn: 48,
      repeatHeightIn: 48,
    });
    provider.resolveSurfaceMaterial({ materialOrHex: linenSpec, spanUIn: 144, spanVIn: 96 });

    const allOwned = Array.from(provider.getOwnedTextures());
    expect(allOwned.length).toBe(4); // 2 (map+bump) for walnut + 2 (map+bump) for linen
    const disposeSpies = allOwned.map((tex) => vi.spyOn(tex, 'dispose'));

    provider.evictMaterial('mat-scanned-walnut');
    expect(provider.getOwnedTextures().size).toBe(2);

    provider.dispose();
    expect(provider.getOwnedTextures().size).toBe(0);
    for (const spy of disposeSpies) {
      expect(spy).toHaveBeenCalledTimes(1);
    }
  });

  it('syncs < 64 KB WebP swatches to Cloud Storage for Owner/Editor, enforces Viewer RBAC, and round-trips JSON materials', async () => {
    const { bytes: validWebp, base64: validWebpBase64 } = createValidTestWebpPayload(64);
    const repo = createInMemoryCloudHouseRepository({
      startSignedIn: true,
      testUser: { uid: 'uid-owner-1', email: 'owner@example.com', displayName: 'Owner' },
      houses: [
        {
          houseId: 'house-pbr-1',
          name: 'PBR Test House',
          ownerUid: 'uid-owner-1',
          members: {
            'uid-owner-1': { role: HouseRole.OWNER, displayName: 'Owner' },
            'uid-viewer-2': { role: HouseRole.VIEWER, displayName: 'Viewer' },
          },
        },
      ],
    });

    const plannerStore = new PlannerStore(new ClearanceEvaluator());
    const houseStore = new HouseStore(plannerStore);
    const cloudSync = new CloudSyncController({
      store: plannerStore,
      houseStore,
      cloudRepository: repo,
      debounceMs: 10,
    });
    cloudSync.start();
    await new Promise((r) => setTimeout(r, 30));

    const scanBundle = validateAndClampRoomScan(
      {
        schemaVersion: 2,
        scanId: 'scan_pbr_01',
        sourceMode: 'arcore_depth_fused',
        deviceModel: 'Pixel 7 Pro',
        roomDimsIn: { width: 120, length: 168, ceilingH: 96 },
        walls: [
          {
            wallId: 'north',
            wallWidthIn: 168,
            wallHeightIn: 96,
            scalePxPerIn: 10,
            reprojectionErrorPx: 0.5,
            depthCoverageRatio: 0.9,
            detectorUsed: 'edge_depth',
            baseboard: null,
            features: [],
            warnings: [],
            sampledWallColorHex: '#b8d4e3',
            colorConfidence: 0.93,
          },
        ],
        sampledMaterials: [
          {
            id: 'mat-cloud-oak',
            name: 'Cloud White Oak',
            category: 'wood',
            targetWallId: 'floor',
            baseColorHex: '#caa87e',
            roughness: 0.6,
            metalness: 0,
            repeatWidthIn: 30,
            repeatHeightIn: 30,
            inlineWebpBase64: validWebpBase64,
            confidence: 0.94,
          },
        ],
      },
      plannerStore.getRoomConfig()
    );

    houseStore.applyScanBundle(scanBundle, null, true, true);
    await new Promise((r) => setTimeout(r, 40));

    const expectedPath = 'houses/house-pbr-1/swatches/mat-cloud-oak.webp';
    expect(repo.inspectSwatches().has(expectedPath)).toBe(true);
    expect(houseStore.getMaterialById('mat-cloud-oak')?.swatchStoragePath).toBe(expectedPath);
    expect(plannerStore.getRoomConfig().northWallColor).toBe('#b8d4e3');

    // Viewer can download/read the swatch in 3D, but Viewer swatch upload & material upsert fail closed
    const viewerRead = await repo.downloadMaterialSwatch({
      houseId: 'house-pbr-1',
      uid: 'uid-viewer-2',
      storagePath: expectedPath,
    });
    expect(viewerRead).not.toBeNull();
    expect(viewerRead?.byteLength).toBe(validWebp.byteLength);

    await expect(
      repo.uploadMaterialSwatch({
        houseId: 'house-pbr-1',
        uid: 'uid-viewer-2',
        materialId: 'mat-hijack',
        webpBytes: validWebp,
      })
    ).rejects.toThrow(/Viewer role/);

    // JSON export/import round-trips custom house materials losslessly
    const exportedJson = houseStore.exportHouseJson();
    const freshPlanner = new PlannerStore(new ClearanceEvaluator());
    const freshHouse = new HouseStore(freshPlanner);
    const importRes = freshHouse.importHouseJson(exportedJson);
    expect(importRes.ok).toBe(true);
    expect(freshHouse.getMaterialById('mat-cloud-oak')?.name).toBe('Cloud White Oak');

    cloudSync.destroy();
    houseStore.destroy();
    freshHouse.destroy();
  });
});
