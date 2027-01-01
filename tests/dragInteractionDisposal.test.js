import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DragInteractionController,
  TOUCH_DRAG_THRESHOLD_PX,
} from '../src/scene/dragInteractionController.js';

function createMockEventTarget() {
  return {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
  };
}

describe('DragInteractionController disposal', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('disposes the BoxHelper target geometry and material and removes listeners on destroy', () => {
    const mockWindow = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      setTimeout: vi.fn(() => 1),
      clearTimeout: vi.fn(),
    };
    vi.stubGlobal('window', mockWindow);

    const domElement = createMockEventTarget();
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(48, 800 / 600, 1, 1500);
    const controls =
      /** @type {import('three/addons/controls/OrbitControls.js').OrbitControls} */ ({
        enabled: true,
      });
    const furnitureGroup = new THREE.Group();

    const controller = new DragInteractionController({
      scene,
      camera,
      domElement: /** @type {HTMLCanvasElement} */ (/** @type {unknown} */ (domElement)),
      controls,
      furnitureGroup,
      onSelect: vi.fn(),
      onMove: vi.fn(),
    });

    const boxDisposeSpy = vi.spyOn(controller.selectionBox, 'dispose');
    const targetGeoDisposeSpy = vi.spyOn(controller.selectionBoxTarget.geometry, 'dispose');
    const targetMat = /** @type {THREE.Material} */ (controller.selectionBoxTarget.material);
    const targetMatDisposeSpy = vi.spyOn(targetMat, 'dispose');

    expect(scene.children).toContain(controller.selectionBox);

    controller.destroy();

    expect(scene.children).not.toContain(controller.selectionBox);
    expect(boxDisposeSpy).toHaveBeenCalledTimes(1);
    expect(targetGeoDisposeSpy).toHaveBeenCalledTimes(1);
    expect(targetMatDisposeSpy).toHaveBeenCalledTimes(1);
    expect(domElement.removeEventListener).toHaveBeenCalledWith(
      'pointerdown',
      expect.any(Function)
    );
    expect(domElement.removeEventListener).toHaveBeenCalledWith(
      'pointermove',
      expect.any(Function)
    );
    expect(domElement.removeEventListener).toHaveBeenCalledWith(
      'contextmenu',
      expect.any(Function)
    );
    expect(mockWindow.removeEventListener).toHaveBeenCalledWith('pointerup', expect.any(Function));
    expect(mockWindow.removeEventListener).toHaveBeenCalledWith(
      'pointercancel',
      expect.any(Function)
    );
  });

  it('requires TOUCH_DRAG_THRESHOLD_PX (7px) movement for touch drag while cancelling on 2-finger pinch', () => {
    /** @type {Map<string, (e: unknown) => void>} */
    const canvasListeners = new Map();
    /** @type {Map<string, (e: unknown) => void>} */
    const windowListeners = new Map();

    const mockWindow = {
      addEventListener: vi.fn((type, fn) => windowListeners.set(type, fn)),
      removeEventListener: vi.fn(),
      setTimeout: vi.fn(() => 1),
      clearTimeout: vi.fn(),
    };
    vi.stubGlobal('window', mockWindow);

    const domElement = {
      style: { cursor: '' },
      addEventListener: vi.fn((type, fn) => canvasListeners.set(type, fn)),
      removeEventListener: vi.fn(),
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 800 }),
    };

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(48, 400 / 800, 1, 1500);
    camera.position.set(54, 180, 84);
    camera.lookAt(54, 0, 84);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();

    const controls =
      /** @type {import('three/addons/controls/OrbitControls.js').OrbitControls} */ ({
        enabled: true,
      });
    const furnitureGroup = new THREE.Group();
    const itemGroup = new THREE.Group();
    itemGroup.userData.itemId = 'bed-1';
    itemGroup.position.set(54, 0, 84);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(60, 24, 80), new THREE.MeshBasicMaterial());
    mesh.position.set(0, 12, 0);
    itemGroup.add(mesh);
    furnitureGroup.add(itemGroup);
    scene.add(furnitureGroup);
    scene.updateMatrixWorld(true);

    const onSelect = vi.fn();
    const onMove = vi.fn();
    const controller = new DragInteractionController({
      scene,
      camera,
      domElement: /** @type {HTMLCanvasElement} */ (/** @type {unknown} */ (domElement)),
      controls,
      furnitureGroup,
      onSelect,
      onMove,
    });

    expect(TOUCH_DRAG_THRESHOLD_PX).toBe(7);

    // 1. Quick touch tap with 4px thumb jitter selects without dragging or disabling OrbitControls
    canvasListeners.get('pointerdown')?.({
      pointerId: 1,
      pointerType: 'touch',
      button: 0,
      clientX: 200,
      clientY: 400,
    });
    expect(onSelect).toHaveBeenCalledWith('bed-1');
    expect(controls.enabled).toBe(true);
    expect(onMove).not.toHaveBeenCalled();

    canvasListeners.get('pointermove')?.({
      pointerId: 1,
      pointerType: 'touch',
      buttons: 1,
      clientX: 203,
      clientY: 403, // hypot(3, 3) = 4.24px < 7px
    });
    expect(controls.enabled).toBe(true);
    expect(onMove).not.toHaveBeenCalled();

    windowListeners.get('pointerup')?.({
      pointerId: 1,
      pointerType: 'touch',
      button: 0,
      clientX: 203,
      clientY: 403,
    });

    // 2. Touch move >= 7px locks floor-plane drag and disables OrbitControls
    canvasListeners.get('pointerdown')?.({
      pointerId: 2,
      pointerType: 'touch',
      button: 0,
      clientX: 200,
      clientY: 400,
    });
    canvasListeners.get('pointermove')?.({
      pointerId: 2,
      pointerType: 'touch',
      buttons: 1,
      clientX: 215,
      clientY: 410, // hypot(15, 10) = 18.03px >= 7px
    });
    expect(controls.enabled).toBe(false);
    expect(onMove).toHaveBeenCalledTimes(1);

    // 3. Second finger touching down cancels furniture drag and yields back to OrbitControls
    canvasListeners.get('pointerdown')?.({
      pointerId: 3,
      pointerType: 'touch',
      button: 0,
      clientX: 260,
      clientY: 440,
    });
    expect(controls.enabled).toBe(true);
    expect(controller.draggingItemId).toBeNull();

    windowListeners.get('pointerup')?.({ pointerId: 2, pointerType: 'touch', button: 0 });
    windowListeners.get('pointerup')?.({ pointerId: 3, pointerType: 'touch', button: 0 });
    controller.destroy();
  });
});
