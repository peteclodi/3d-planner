import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FeatureId } from '../src/domain/enums.js';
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
});
