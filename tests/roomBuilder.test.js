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
  it('builds real wall holes, labeled doors, light blue East wall, paneled West wall, and featureGroups', () => {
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

    const result = builder.build(cfg);

    // Dimension labels include both Closet Door and Entry Door
    const anchorTexts = result.dimensionAnchors.map((a) => a.text);
    expect(anchorTexts).toContain('Closet Door');
    expect(anchorTexts).toContain('Entry Door');

    // All 6 built-in features and 4 walls are registered for hover/select highlighting
    for (const id of Object.values(FeatureId)) {
      expect(result.featureGroups.has(id)).toBe(true);
    }

    // North wall has a punched rectangular window hole
    const northMesh = /** @type {THREE.Mesh} */ (result.wallMeshes.north);
    const northGeo = /** @type {THREE.ExtrudeGeometry} */ (northMesh.geometry);
    const northShape = /** @type {THREE.Shape} */ (northGeo.parameters.shapes);
    expect(northShape.holes.length).toBe(1);

    // West wall has a punched glass block window hole AND natural pine paneling texture
    const westGroup = /** @type {THREE.Group} */ (result.wallMeshes.west);
    const westPanel = /** @type {THREE.Mesh} */ (westGroup.children[0]);
    const westGeo = /** @type {THREE.ExtrudeGeometry} */ (westPanel.geometry);
    const westShape = /** @type {THREE.Shape} */ (westGeo.parameters.shapes);
    expect(westShape.holes.length).toBe(1);
    const westMat = /** @type {THREE.MeshStandardMaterial} */ (westPanel.material);
    expect(westMat.map).toBe(textures.getPineTexture());

    // East wall is painted light blue (#a8d5ee)
    const eastGroup = /** @type {THREE.Group} */ (result.wallMeshes.east);
    const eastPanel = /** @type {THREE.Mesh} */ (eastGroup.children[0]);
    const eastMat = /** @type {THREE.MeshStandardMaterial} */ (eastPanel.material);
    expect(eastMat.color.getHexString()).toBe('a8d5ee');
  });
});
