import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DragInteractionController } from '../src/scene/dragInteractionController.js';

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
});
