import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ClosetVisitor, DoorHinge, FeatureId, FurnitureType } from '../src/domain/enums.js';
import { DOOR_AJAR_RAD, DOOR_MONSTER_OPEN_RAD } from '../src/domain/geometryMath.js';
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

  it('uses a stencil portal without an exterior alcove box and hides monsters in daytime', () => {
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
    const dayRes = builder.build(openCfg, ClosetVisitor.SULLEY, false);
    const egg = dayRes.closetEasterEggGroup;
    expect(egg).not.toBeNull();
    expect(egg?.getObjectByName('closet-alcove')).toBeUndefined();
    const dayMask = /** @type {THREE.Mesh} */ (egg?.getObjectByName('closet-portal-mask'));
    const dayMaskMat = /** @type {THREE.MeshBasicMaterial} */ (dayMask.material);
    expect(dayMaskMat.side).toBe(THREE.FrontSide);
    expect(dayMaskMat.colorWrite).toBe(false);
    expect(dayMaskMat.stencilWrite).toBe(true);
    expect(egg?.getObjectByName('closet-visitor-group')?.visible).toBe(false);

    // Switching to nighttime reveals visitor without rebuilding
    dayRes.closetPortal?.setNighttime(true);
    expect(egg?.getObjectByName('closet-visitor-group')?.visible).toBe(true);
  });

  it('shows Sulley or Mike W. at night and opens the left-hinged closet door wide', () => {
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
    expect(openCfg.closetHinge).toBe(DoorHinge.LEFT);

    const sulleyRes = builder.build(openCfg, ClosetVisitor.SULLEY, true);
    expect(sulleyRes.closetEasterEggGroup?.userData.closetVisitor).toBe(ClosetVisitor.SULLEY);
    expect(sulleyRes.closetEasterEggGroup?.getObjectByName('easter-egg-sulley')).toBeDefined();
    expect(sulleyRes.closetEasterEggGroup?.getObjectByName('closet-visitor-group')?.visible).toBe(
      true
    );
    const closetPivotOpen = sulleyRes.featureGroups
      .get(FeatureId.CLOSET_DOOR)
      ?.children.find((c) => c instanceof THREE.Group);
    expect(closetPivotOpen?.rotation.y).toBeCloseTo(-DOOR_MONSTER_OPEN_RAD);

    const mikeRes = builder.build(openCfg, ClosetVisitor.MIKE, true);
    expect(mikeRes.closetEasterEggGroup?.userData.closetVisitor).toBe(ClosetVisitor.MIKE);
    expect(mikeRes.closetEasterEggGroup?.getObjectByName('easter-egg-mike')).toBeDefined();
  });

  it('keeps the daytime closet door ajar, stops at solid items, and closes doors flush when shut', () => {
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
    const dayRes = builder.build(openCfg, ClosetVisitor.SULLEY, false);
    const dayPivot = dayRes.featureGroups
      .get(FeatureId.CLOSET_DOOR)
      ?.children.find((c) => c instanceof THREE.Group);
    expect(dayPivot?.rotation.y).toBeCloseTo(-DOOR_AJAR_RAD);

    const blocker = {
      id: 'b_chest',
      type: FurnitureType.TOY_CHEST,
      name: 'Toy Chest',
      w: 18,
      d: 16,
      h: 20,
      color: '#a7f3d0',
      x: 18,
      z: 120,
      angle: 0,
    };
    const blockedRes = builder.build(openCfg, ClosetVisitor.SULLEY, true, [blocker]);
    const blockedPivot = blockedRes.featureGroups
      .get(FeatureId.CLOSET_DOOR)
      ?.children.find((c) => c instanceof THREE.Group);
    expect(Math.abs(blockedPivot?.rotation.y ?? 0)).toBeGreaterThan(0);
    expect(Math.abs(blockedPivot?.rotation.y ?? 0)).toBeLessThan(DOOR_MONSTER_OPEN_RAD);

    const closedCfg = createRoomConfig({ doorOpen: false, closetOpen: false });
    const closedRes = builder.build(closedCfg, ClosetVisitor.SULLEY, true);
    expect(closedRes.closetEasterEggGroup).toBeNull();
    expect(closedRes.closetPortal).toBeNull();
    const closetPivotClosed = closedRes.featureGroups
      .get(FeatureId.CLOSET_DOOR)
      ?.children.find((c) => c instanceof THREE.Group);
    const entryPivotClosed = closedRes.featureGroups
      .get(FeatureId.ENTRY_DOOR)
      ?.children.find((c) => c instanceof THREE.Group);
    expect(Math.abs(closetPivotClosed?.rotation.y ?? 0)).toBe(0);
    expect(Math.abs(entryPivotClosed?.rotation.y ?? 0)).toBe(0);
  });

  it('mounts the analog wall clock on the West wall near the South corner and updates hand rotations', () => {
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

    const result = builder.build(createRoomConfig());
    const westClock = result.wallMeshes.west?.getObjectByName('west-wall-clock');
    expect(westClock).toBeDefined();
    expect(westClock?.position.x).toBeGreaterThan(0);
    expect(westClock?.position.x).toBeLessThan(24);
    expect(westClock?.position.z).toBeGreaterThanOrEqual(0);
    expect(westClock?.position.z).toBeLessThan(2);
    expect(westClock?.position.y).toBeLessThan(60);

    result.wallClock?.setTime(new Date(2026, 11, 27, 3, 0, 0));
    const hourPivot = westClock?.getObjectByName('clock-hour-pivot');
    const minutePivot = westClock?.getObjectByName('clock-minute-pivot');
    expect(hourPivot?.rotation.z).toBeCloseTo(-Math.PI / 2);
    expect(minutePivot?.rotation.z).toBeCloseTo(0);
  });
});
