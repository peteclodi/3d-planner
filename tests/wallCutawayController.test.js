import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DEFAULT_ROOM_CONFIG } from '../src/domain/roomConfig.js';
import { WallCutawayController } from '../src/scene/wallCutawayController.js';

/**
 * @returns {import('../src/scene/wallCutawayController.js').WallMeshes}
 */
function createWallMeshes() {
  return {
    north: new THREE.Group(),
    south: new THREE.Group(),
    east: new THREE.Group(),
    west: new THREE.Group(),
    ceiling: new THREE.Group(),
    slope: new THREE.Group(),
  };
}

describe('WallCutawayController', () => {
  it('hides walls between the camera and room interior when autoCutaway is enabled', () => {
    const controller = new WallCutawayController();
    const camera = new THREE.PerspectiveCamera();
    const walls = createWallMeshes();

    camera.position.set(DEFAULT_ROOM_CONFIG.width + 40, 60, DEFAULT_ROOM_CONFIG.length + 40);
    controller.update(camera, walls, DEFAULT_ROOM_CONFIG, true);

    expect(walls.south?.visible).toBe(false);
    expect(walls.east?.visible).toBe(false);
    expect(walls.north?.visible).toBe(true);
    expect(walls.west?.visible).toBe(true);

    camera.position.set(-40, 60, -40);
    controller.update(camera, walls, DEFAULT_ROOM_CONFIG, true);

    expect(walls.north?.visible).toBe(false);
    expect(walls.west?.visible).toBe(false);
    expect(walls.south?.visible).toBe(true);
    expect(walls.east?.visible).toBe(true);
  });

  it('keeps all walls visible when autoCutaway is disabled', () => {
    const controller = new WallCutawayController();
    const camera = new THREE.PerspectiveCamera();
    const walls = createWallMeshes();

    camera.position.set(999, 60, 999);
    controller.update(camera, walls, DEFAULT_ROOM_CONFIG, false);

    expect(walls.north?.visible).toBe(true);
    expect(walls.south?.visible).toBe(true);
    expect(walls.east?.visible).toBe(true);
    expect(walls.west?.visible).toBe(true);
  });

  it('is a safe no-op when any required wall mesh reference is null', () => {
    const controller = new WallCutawayController();
    const camera = new THREE.PerspectiveCamera();
    const incomplete = createWallMeshes();
    incomplete.north = null;
    expect(() => controller.update(camera, incomplete, DEFAULT_ROOM_CONFIG, true)).not.toThrow();
  });
});
