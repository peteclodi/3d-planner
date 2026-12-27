import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { WidgetCorner, WidgetTheme } from '@bug-smasher/web-sdk';
import { FurnitureType } from '../src/domain/enums.js';
import { createFurnitureItem } from '../src/domain/furnitureCatalog.js';
import {
  BugSmasherIntegration,
  createThreeFurnitureObjectProvider,
  normalizeBugSmasherConfig,
  projectObject3DToCanvasBox,
  resolveBugSmasherRuntimeConfig,
} from '../src/integrations/bugSmasherBridge.js';

describe('bugSmasherBridge', () => {
  describe('normalizeBugSmasherConfig', () => {
    it('accepts valid configuration and trims trailing slash from endpoint', () => {
      const cfg = normalizeBugSmasherConfig({
        enabled: true,
        endpoint: 'https://bug-smasher-ce9fb.web.app///',
        projectId: 'proj_123',
        ingestKey: 'bs_ing_test_key_value',
        environment: 'staging',
        appVersion: '2.0.0',
        corner: WidgetCorner.TopRight,
        theme: WidgetTheme.Light,
        hotkey: 'Ctrl+Shift+B',
        label: 'Send Bug',
      });
      expect(cfg).toEqual({
        enabled: true,
        endpoint: 'https://bug-smasher-ce9fb.web.app',
        projectId: 'proj_123',
        ingestKey: 'bs_ing_test_key_value',
        environment: 'staging',
        appVersion: '2.0.0',
        corner: WidgetCorner.TopRight,
        theme: WidgetTheme.Light,
        hotkey: 'Ctrl+Shift+B',
        label: 'Send Bug',
      });
    });

    it('returns null when disabled, missing ingestKey, or using non-HTTP(S) scheme', () => {
      expect(
        normalizeBugSmasherConfig({
          enabled: false,
          endpoint: 'https://bug-smasher-ce9fb.web.app',
          ingestKey: 'bs_ing_123',
        })
      ).toBeNull();
      expect(
        normalizeBugSmasherConfig({
          endpoint: 'https://bug-smasher-ce9fb.web.app',
          ingestKey: '   ',
        })
      ).toBeNull();
      expect(
        normalizeBugSmasherConfig({
          endpoint: 'javascript:alert(1)',
          ingestKey: 'bs_ing_123',
        })
      ).toBeNull();
      expect(normalizeBugSmasherConfig(null)).toBeNull();
    });

    it('falls back to default corner and theme when unknown values are provided', () => {
      const cfg = normalizeBugSmasherConfig({
        endpoint: 'https://bug-smasher-ce9fb.web.app',
        ingestKey: 'bs_ing_123',
        corner: 'invalid_corner',
        theme: 'sepia',
      });
      expect(cfg?.corner).toBe(WidgetCorner.BottomLeft);
      expect(cfg?.theme).toBe(WidgetTheme.Dark);
    });
  });

  describe('resolveBugSmasherRuntimeConfig', () => {
    it('prefers explicit window config over fetching JSON', async () => {
      const fetchMock = vi.fn();
      const cfg = await resolveBugSmasherRuntimeConfig(fetchMock, {
        endpoint: 'https://bug-smasher-ce9fb.web.app',
        ingestKey: 'bs_ing_window_key',
      });
      expect(cfg?.ingestKey).toBe('bs_ing_window_key');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('fetches /bug-smasher-config.json when window config is absent', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          enabled: true,
          endpoint: 'https://bug-smasher-ce9fb.web.app',
          ingestKey: 'bs_ing_fetched_key',
        }),
      });
      const cfg = await resolveBugSmasherRuntimeConfig(
        /** @type {typeof fetch} */ (fetchMock),
        undefined
      );
      expect(cfg?.ingestKey).toBe('bs_ing_fetched_key');
      expect(fetchMock).toHaveBeenCalledWith('/bug-smasher-config.json', {
        cache: 'no-store',
        credentials: 'same-origin',
      });
    });

    it('returns null silently on 404 or rejected fetch', async () => {
      const fetch404 = vi.fn().mockResolvedValue({ ok: false });
      expect(
        await resolveBugSmasherRuntimeConfig(/** @type {typeof fetch} */ (fetch404), undefined)
      ).toBeNull();

      const fetchErr = vi.fn().mockRejectedValue(new Error('offline'));
      expect(
        await resolveBugSmasherRuntimeConfig(/** @type {typeof fetch} */ (fetchErr), undefined)
      ).toBeNull();
    });
  });

  describe('createThreeFurnitureObjectProvider', () => {
    function makeSceneFixture() {
      const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
      camera.position.set(0, 0, 10);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld(true);
      camera.updateProjectionMatrix();

      const canvas = /** @type {HTMLCanvasElement} */ ({
        clientWidth: 200,
        clientHeight: 200,
        width: 200,
        height: 200,
      });

      const centerMesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2));
      centerMesh.position.set(0, 0, 0);
      centerMesh.updateMatrixWorld(true);

      const sideMesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2));
      sideMesh.position.set(4, 0, 0);
      sideMesh.updateMatrixWorld(true);

      const bed = createFurnitureItem(
        {
          type: FurnitureType.HOUSE_BED,
          name: 'Pink House Bed',
          w: 42,
          d: 78,
          h: 62,
          color: '#e8b0b8',
        },
        { x: 60, z: 44, angle: 0 }
      );
      const lamp = createFurnitureItem(
        {
          type: FurnitureType.LAMP,
          name: 'Floor Lamp',
          w: 14,
          d: 14,
          h: 58,
          color: '#fff7ed',
        },
        { x: 16, z: 16, angle: 0 }
      );

      const provider = createThreeFurnitureObjectProvider({
        canvas,
        camera,
        getFurnitureEntries: () => [
          { item: bed, group: centerMesh },
          { item: lamp, group: sideMesh },
        ],
      });

      return { camera, centerMesh, sideMesh, bed, lamp, provider };
    }

    it('projects 3D objects to canvas pixel bounds and returns null when behind camera', () => {
      const { camera, centerMesh } = makeSceneFixture();
      const box = projectObject3DToCanvasBox(centerMesh, camera, 200, 200);
      expect(box).not.toBeNull();
      expect(box?.width).toBeGreaterThan(0);
      expect(box?.height).toBeGreaterThan(0);

      const behindMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
      behindMesh.position.set(0, 0, 25);
      behindMesh.updateMatrixWorld(true);
      expect(projectObject3DToCanvasBox(behindMesh, camera, 200, 200)).toBeNull();
    });

    it('hitTest picks the closest matching furniture descriptor with attributes', () => {
      const { provider, bed } = makeSceneFixture();
      const hit = provider.hitTest(100, 100, 110, 120);
      expect(hit).not.toBeNull();
      expect(hit?.label).toBe('Pink House Bed');
      expect(hit?.attributes.id).toBe(bed.id);
      expect(hit?.attributes.type).toBe(FurnitureType.HOUSE_BED);
      expect(hit?.boundingBox.x).toBeGreaterThan(10);

      expect(provider.hitTest(5, 5, 5, 5)).toBeNull();
    });

    it('queryRect returns only items intersecting the marquee rectangle', () => {
      const { provider, camera, sideMesh } = makeSceneFixture();
      const sideBox = projectObject3DToCanvasBox(sideMesh, camera, 200, 200);
      expect(sideBox).not.toBeNull();
      if (!sideBox) {
        return;
      }

      const matches = provider.queryRect(sideBox, sideBox);
      expect(matches.map((m) => m.label)).toEqual(['Floor Lamp']);

      const all = provider.queryRect(
        { x: 0, y: 0, width: 200, height: 200 },
        { x: 0, y: 0, width: 200, height: 200 }
      );
      expect(all).toHaveLength(2);
    });
  });

  describe('BugSmasherIntegration', () => {
    it('stays dormant and returns false when config is disabled or null', async () => {
      const { camera } = makeSceneFixtureForIntegration();
      const integration = new BugSmasherIntegration({
        canvas: /** @type {HTMLCanvasElement} */ ({}),
        camera,
        getFurnitureEntries: () => [],
      });

      expect(await integration.initialize({ enabled: false })).toBe(false);
      expect(integration.isActive()).toBe(false);
      expect(await integration.initialize(null)).toBe(false);
      expect(integration.isActive()).toBe(false);
      integration.destroy();
    });
  });
});

function makeSceneFixtureForIntegration() {
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  camera.updateMatrixWorld(true);
  return { camera };
}
