import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ClosetVisitor, FeatureId } from '../src/domain/enums.js';
import { createRoomConfig, DEFAULT_ROOM_CONFIG } from '../src/domain/roomConfig.js';
import { RoomBuilder } from '../src/scene/roomBuilder.js';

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

describe('RoomBuilder', () => {
  it('builds real wall holes, labeled doors, light blue East wall, paneled West/North/South walls, and featureGroups', () => {
    const roomGroup = new THREE.Group();
    const helpersGroup = new THREE.Group();
    const textures = createStubTextureProvider();
    const builder = new RoomBuilder(
      roomGroup,
      helpersGroup,
      /** @type {import('../src/scene/textureProvider.js').TextureProvider} */ (
        /** @type {unknown} */ (textures)
      )
    );

    const cfg = createRoomConfig();
    expect(DEFAULT_ROOM_CONFIG.eastWallColor).toBe('#a8d5ee');
    expect(DEFAULT_ROOM_CONFIG.westWallColor).toBe('');
    expect(DEFAULT_ROOM_CONFIG.northWallColor).toBe('');
    expect(DEFAULT_ROOM_CONFIG.southWallColor).toBe('');

    const result = builder.build(cfg);

    // Dimension labels include both Closet Door and Entry Door
    const anchorTexts = result.dimensionAnchors.map((a) => a.text);
    expect(anchorTexts).toContain('Closet Door');
    expect(anchorTexts).toContain('Entry Door');

    // All 6 built-in features and 4 walls are registered for hover/select highlighting
    for (const id of Object.values(FeatureId)) {
      expect(result.featureGroups.has(id)).toBe(true);
    }

    // West wall (Z=0) has a punched rectangular window hole AND pine paneling
    const westMesh = /** @type {THREE.Mesh} */ (result.wallMeshes.west);
    const westGeo = /** @type {THREE.ExtrudeGeometry} */ (westMesh.geometry);
    const westShape = /** @type {THREE.Shape} */ (westGeo.parameters.shapes);
    expect(westShape.holes.length).toBe(1);
    const westMat = /** @type {THREE.MeshStandardMaterial} */ (westMesh.material);
    expect(westMat.map).toBe(textures.getPineTexture());

    // South knee wall (X=0) has a punched glass block window hole AND natural pine paneling texture
    const southGroup = /** @type {THREE.Group} */ (result.wallMeshes.south);
    const southPanel = /** @type {THREE.Mesh} */ (southGroup.children[0]);
    const southGeo = /** @type {THREE.ExtrudeGeometry} */ (southPanel.geometry);
    const southShape = /** @type {THREE.Shape} */ (southGeo.parameters.shapes);
    expect(southShape.holes.length).toBe(1);
    const southMat = /** @type {THREE.MeshStandardMaterial} */ (southPanel.material);
    expect(southMat.map).toBe(textures.getPineTexture());

    // East wall (Z=length) is painted light blue (#a8d5ee)
    const eastMesh = /** @type {THREE.Mesh} */ (result.wallMeshes.east);
    const eastMat = /** @type {THREE.MeshStandardMaterial} */ (eastMesh.material);
    expect(eastMat.color.getHexString()).toBe('a8d5ee');

    // North wall (X=width, Entry Door) uses natural pine paneling texture
    const northGroup = /** @type {THREE.Group} */ (result.wallMeshes.north);
    const northPanel = /** @type {THREE.Mesh} */ (northGroup.children[0]);
    const northMat = /** @type {THREE.MeshStandardMaterial} */ (northPanel.material);
    expect(northMat.map).toBe(textures.getPineTexture());
  });

  it('mounts Sulley or Mike W. inside the closet alcove when open and closes door leaves flush when shut', () => {
    const roomGroup = new THREE.Group();
    const helpersGroup = new THREE.Group();
    const textures = createStubTextureProvider();
    const builder = new RoomBuilder(
      roomGroup,
      helpersGroup,
      /** @type {import('../src/scene/textureProvider.js').TextureProvider} */ (
        /** @type {unknown} */ (textures)
      )
    );

    const openCfg = createRoomConfig({ doorOpen: true, closetOpen: true });
    const sulleyRes = builder.build(openCfg, ClosetVisitor.SULLEY);
    expect(sulleyRes.closetEasterEggGroup).not.toBeNull();
    expect(sulleyRes.closetEasterEggGroup?.userData.closetVisitor).toBe(ClosetVisitor.SULLEY);
    expect(sulleyRes.closetEasterEggGroup?.getObjectByName('easter-egg-sulley')).toBeDefined();
    expect(sulleyRes.closetEasterEggGroup?.getObjectByName('closet-alcove')).toBeDefined();

    const closetDoorOpen = sulleyRes.featureGroups.get(FeatureId.CLOSET_DOOR);
    const closetPivotOpen = closetDoorOpen?.children.find((c) => c instanceof THREE.Group);
    expect(Math.abs(closetPivotOpen?.rotation.y ?? 0)).toBeCloseTo(0.32);

    const mikeRes = builder.build(openCfg, ClosetVisitor.MIKE);
    expect(mikeRes.closetEasterEggGroup?.userData.closetVisitor).toBe(ClosetVisitor.MIKE);
    expect(mikeRes.closetEasterEggGroup?.getObjectByName('easter-egg-mike')).toBeDefined();

    const closedCfg = createRoomConfig({ doorOpen: false, closetOpen: false });
    const closedRes = builder.build(closedCfg, ClosetVisitor.SULLEY);
    expect(closedRes.closetEasterEggGroup).toBeNull();

    const closetDoorClosed = closedRes.featureGroups.get(FeatureId.CLOSET_DOOR);
    const closetPivotClosed = closetDoorClosed?.children.find((c) => c instanceof THREE.Group);
    expect(closetPivotClosed?.rotation.y).toBe(0);

    const entryDoorClosed = closedRes.featureGroups.get(FeatureId.ENTRY_DOOR);
    const entryPivotClosed = entryDoorClosed?.children.find((c) => c instanceof THREE.Group);
    expect(entryPivotClosed?.rotation.y).toBe(0);
  });
});
