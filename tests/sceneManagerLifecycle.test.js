import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_ROOM_CONFIG } from '../src/domain/roomConfig.js';

const mockRendererInstances = /** @type {Array<{
  domElement: {
    setAttribute: ReturnType<typeof vi.fn>,
    addEventListener: ReturnType<typeof vi.fn>,
    removeEventListener: ReturnType<typeof vi.fn>,
    remove: ReturnType<typeof vi.fn>,
    handlers: Map<string, (event: { preventDefault: () => void }) => void>,
  },
  setPixelRatio: ReturnType<typeof vi.fn>,
  setSize: ReturnType<typeof vi.fn>,
  render: ReturnType<typeof vi.fn>,
  dispose: ReturnType<typeof vi.fn>,
  shadowMap: { enabled: boolean, type: number },
}>} */ ([]);

const mockControlsInstances = /** @type {Array<{
  enableDamping: boolean,
  dampingFactor: number,
  maxPolarAngle: number,
  target: { set: ReturnType<typeof vi.fn> },
  update: ReturnType<typeof vi.fn>,
  dispose: ReturnType<typeof vi.fn>,
}>} */ ([]);

vi.mock('three', async () => {
  const actual = await vi.importActual('three');
  class MockWebGLRenderer {
    constructor() {
      /** @type {Map<string, (event: { preventDefault: () => void }) => void>} */
      const handlers = new Map();
      this.domElement = {
        handlers,
        setAttribute: vi.fn(),
        addEventListener: vi.fn((type, fn) => handlers.set(type, fn)),
        removeEventListener: vi.fn((type) => handlers.delete(type)),
        remove: vi.fn(),
      };
      this.setPixelRatio = vi.fn();
      this.setSize = vi.fn();
      this.render = vi.fn();
      this.dispose = vi.fn();
      this.shadowMap = { enabled: false, type: 0 };
      mockRendererInstances.push(this);
    }
  }
  return {
    ...actual,
    WebGLRenderer: MockWebGLRenderer,
  };
});

vi.mock('three/addons/controls/OrbitControls.js', () => ({
  OrbitControls: class MockOrbitControls {
    constructor() {
      this.enableDamping = false;
      this.dampingFactor = 0;
      this.maxPolarAngle = 0;
      this.target = { set: vi.fn() };
      this.update = vi.fn();
      this.dispose = vi.fn();
      mockControlsInstances.push(this);
    }
  },
}));

import { SceneManager } from '../src/scene/sceneManager.js';

describe('SceneManager lifecycle', () => {
  afterEach(() => {
    mockRendererInstances.length = 0;
    mockControlsInstances.length = 0;
    vi.unstubAllGlobals();
  });

  it('handles webglcontextlost, webglcontextrestored, ResizeObserver, and destroy teardown', () => {
    let nextRafId = 1;
    const cancelRaf = vi.fn();
    const requestRaf = vi.fn(() => nextRafId++);
    const mockWindow = {
      innerWidth: 1024,
      innerHeight: 768,
      devicePixelRatio: 2,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      requestAnimationFrame: requestRaf,
      cancelAnimationFrame: cancelRaf,
      visualViewport: {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    };
    vi.stubGlobal('window', mockWindow);

    /** @type {Array<() => void>} */
    const resizeCallbacks = [];
    const observe = vi.fn();
    const disconnect = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class MockResizeObserver {
        /** @param {() => void} cb */
        constructor(cb) {
          resizeCallbacks.push(cb);
        }
        observe = observe;
        disconnect = disconnect;
      }
    );

    const containerState = {
      clientWidth: 800,
      clientHeight: 600,
      appendChild: vi.fn(),
    };
    const container = /** @type {HTMLElement} */ (/** @type {unknown} */ (containerState));

    const onContextLost = vi.fn();
    const onContextRestored = vi.fn();
    const manager = new SceneManager(container, DEFAULT_ROOM_CONFIG, {
      onContextLost,
      onContextRestored,
    });

    const renderer = mockRendererInstances[0];
    const controls = mockControlsInstances[0];

    expect(observe).toHaveBeenCalledWith(container);
    expect(renderer.domElement.addEventListener).toHaveBeenCalledWith(
      'webglcontextlost',
      expect.any(Function)
    );
    expect(renderer.domElement.addEventListener).toHaveBeenCalledWith(
      'webglcontextrestored',
      expect.any(Function)
    );

    // ResizeObserver triggers camera/renderer resize safely even when height is 0
    containerState.clientWidth = 0;
    containerState.clientHeight = 0;
    resizeCallbacks[0]();
    expect(renderer.setSize).toHaveBeenCalled();

    // Start loop and simulate WebGL context loss
    manager.start();
    expect(renderer.render).toHaveBeenCalledTimes(1);
    const lostEvent = { preventDefault: vi.fn() };
    renderer.domElement.handlers.get('webglcontextlost')?.(lostEvent);

    expect(lostEvent.preventDefault).toHaveBeenCalledTimes(1);
    expect(cancelRaf).toHaveBeenCalledTimes(1);
    expect(onContextLost).toHaveBeenCalledTimes(1);
    expect(manager.isContextLost).toBe(true);

    // Starting while context is lost is a no-op until restored
    manager.start();
    expect(renderer.render).toHaveBeenCalledTimes(1);

    // Restoring restarts the render loop
    renderer.domElement.handlers.get('webglcontextrestored')?.({ preventDefault: vi.fn() });
    expect(manager.isContextLost).toBe(false);
    expect(onContextRestored).toHaveBeenCalledTimes(1);
    expect(renderer.render).toHaveBeenCalledTimes(2);

    manager.destroy();
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(controls.dispose).toHaveBeenCalledTimes(1);
    expect(renderer.dispose).toHaveBeenCalledTimes(1);
    expect(renderer.domElement.remove).toHaveBeenCalledTimes(1);
    expect(renderer.domElement.removeEventListener).toHaveBeenCalledWith(
      'webglcontextlost',
      expect.any(Function)
    );
    expect(renderer.domElement.removeEventListener).toHaveBeenCalledWith(
      'webglcontextrestored',
      expect.any(Function)
    );
    expect(mockWindow.visualViewport.removeEventListener).toHaveBeenCalledWith(
      'resize',
      expect.any(Function)
    );
  });
});
