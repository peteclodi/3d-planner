import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClearanceEvaluator } from '../src/domain/clearanceRules.js';
import { AuthStatus, FurnitureType, HouseRole, SyncStatus } from '../src/domain/enums.js';
import { getCatalogItemByType } from '../src/domain/furnitureCatalog.js';
import { createRoomConfig } from '../src/domain/roomConfig.js';
import {
  CloudSyncController,
  createInMemoryCloudHouseRepository,
} from '../src/integrations/cloudHouseRepository.js';
import { fetchScanByHandoffCode } from '../src/integrations/roomScanImportClient.js';
import { DragInteractionController } from '../src/scene/dragInteractionController.js';
import { PlannerStore } from '../src/state/plannerStore.js';

/**
 * Flushes queued microtasks & async promises.
 * @returns {Promise<void>}
 */
async function flushAsync() {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve();
  }
}

describe('CloudSyncController, Web Storage token-free invariant, and Viewer Read-Only enforcement', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('never writes auth tokens to localStorage/sessionStorage, promotes Guest layout, claims invites, and enforces Viewer Read-Only mode', async () => {
    const localSetItemSpy = vi.fn();
    const sessionSetItemSpy = vi.fn();
    vi.stubGlobal('localStorage', {
      getItem: vi.fn(() => null),
      setItem: localSetItemSpy,
      removeItem: vi.fn(),
    });
    vi.stubGlobal('sessionStorage', {
      getItem: vi.fn(() => null),
      setItem: sessionSetItemSpy,
      removeItem: vi.fn(),
    });

    const store = new PlannerStore(new ClearanceEvaluator());
    store.resetToPhotoLayout();
    store.updateRoomConfig('width', 132);
    const guestItemCount = store.getFurnitureItems().length;

    const repo = createInMemoryCloudHouseRepository({
      testUser: {
        uid: 'uid-pete',
        email: 'pete.clodi@gmail.com',
        displayName: 'Pete',
        emailVerified: true,
        idToken: 'secret-rs256-jwt-token-must-never-hit-web-storage',
      },
      houses: [
        {
          houseId: 'house-shared-family',
          name: 'Shared Family Home',
          ownerUid: 'uid-wife',
          members: {
            'uid-wife': { role: HouseRole.OWNER, displayName: 'Sarah' },
          },
          roomConfig: createRoomConfig({ width: 144, length: 180 }),
          furniture: [],
          invites: [
            {
              email: 'pete.clodi@gmail.com',
              role: HouseRole.VIEWER,
              invitedByUid: 'uid-wife',
            },
          ],
        },
      ],
    });

    const cloudSync = new CloudSyncController({
      store,
      cloudRepository: repo,
      debounceMs: 10,
      getLocationSearch: () => '',
    });
    cloudSync.start();
    await flushAsync();

    expect(cloudSync.getState().authStatus).toBe(AuthStatus.SIGNED_OUT);
    expect(cloudSync.getState().syncStatus).toBe(SyncStatus.LOCAL_ONLY);
    expect(store.isReadOnly()).toBe(false);

    // Sign in -> claims pending Viewer invite on Shared Family Home!
    await cloudSync.signInWithGoogle();
    await flushAsync();

    expect(cloudSync.getState().authStatus).toBe(AuthStatus.SIGNED_IN);
    expect(cloudSync.getState().user?.maskedEmail).toBe('p***@gmail.com');

    // Claimed Shared Family Home as Viewer -> Read-Only mode active!
    expect(cloudSync.getState().activeHouse?.houseId).toBe('house-shared-family');
    expect(cloudSync.getState().activeHouse?.role).toBe(HouseRole.VIEWER);
    expect(cloudSync.getState().syncStatus).toBe(SyncStatus.READ_ONLY);
    expect(store.isReadOnly()).toBe(true);
    expect(store.getRoomConfig().width).toBe(144);

    // Attempted local mutations in Viewer Read-Only mode are strictly blocked
    const lampDef = getCatalogItemByType(FurnitureType.LAMP);
    if (lampDef) {
      store.addFurniture(lampDef, { x: 40, z: 40 });
    }
    store.updateRoomConfig('width', 100);
    store.applyRoomConfigPatch({ length: 120 });
    store.resetToPhotoLayout();
    expect(store.getRoomConfig().width).toBe(144);
    expect(store.getRoomConfig().length).toBe(180);
    expect(store.getFurnitureItems()).toHaveLength(0);

    // View helpers & authoritative remote cloud snapshots remain 100% functional for Viewers
    store.setHelperFlag('showCeiling', true);
    expect(store.getHelpers().showCeiling).toBe(true);

    const bedDef = getCatalogItemByType(FurnitureType.HOUSE_BED);
    repo.pushRemoteRoomUpdate(
      'house-shared-family',
      createRoomConfig({ width: 150, length: 180 }),
      bedDef
        ? [
            {
              id: 'remote-bed-1',
              type: bedDef.type,
              name: bedDef.name,
              w: bedDef.w,
              d: bedDef.d,
              h: bedDef.h,
              x: 60,
              z: 90,
              angle: 0,
              color: bedDef.color,
            },
          ]
        : [],
      'uid-wife'
    );
    await flushAsync();
    expect(store.getRoomConfig().width).toBe(150);
    expect(store.getFurnitureItems()).toHaveLength(1);

    // Viewer can select item to inspect, but cannot nudge, rotate, recolor, duplicate, or delete it
    store.selectItem('remote-bed-1');
    expect(store.getSelectedItem()?.id).toBe('remote-bed-1');
    store.nudgeSelected(1, 0);
    store.rotateSelected(90);
    store.updateSelectedColor('#000000');
    store.duplicateSelected();
    store.deleteSelected();
    expect(store.getFurnitureItems()).toHaveLength(1);
    expect(store.getFurnitureItems()[0].x).toBe(60);
    expect(store.getFurnitureItems()[0].angle).toBe(0);

    // Create a new owned house -> switches to Owner editable mode!
    const ownedHouseId = await cloudSync.createNewHouse('My Upstairs Project');
    await flushAsync();
    expect(ownedHouseId).toBeTruthy();
    if (ownedHouseId) {
      cloudSync.selectHouse(ownedHouseId);
      await flushAsync();
    }
    expect(store.isReadOnly()).toBe(false);
    expect(cloudSync.getState().activeHouse?.role).toBe(HouseRole.OWNER);

    // Owner invites family members and manages invites
    const invite = await cloudSync.inviteMember('Son@Gmail.com', HouseRole.EDITOR);
    await flushAsync();
    expect(invite.maskedEmail).toBe('s***@gmail.com');
    expect(cloudSync.getState().pendingInvites).toHaveLength(1);
    await cloudSync.revokeInvite('son@gmail.com');
    await flushAsync();
    expect(cloudSync.getState().pendingInvites).toHaveLength(0);

    // Sign out purges cloud state and restores Guest · Local editable mode
    await cloudSync.signOut();
    await flushAsync();
    expect(cloudSync.getState().authStatus).toBe(AuthStatus.SIGNED_OUT);
    expect(cloudSync.getState().syncStatus).toBe(SyncStatus.LOCAL_ONLY);
    expect(store.isReadOnly()).toBe(false);
    expect(store.getFurnitureItems()).toHaveLength(guestItemCount);

    // ZERO auth tokens or session secrets ever touched localStorage or sessionStorage!
    expect(localSetItemSpy).not.toHaveBeenCalled();
    expect(sessionSetItemSpy).not.toHaveBeenCalled();

    cloudSync.destroy();
  });

  it('promotes local Guest layout automatically on first Google Sign-In when user has zero houses', async () => {
    const store = new PlannerStore(new ClearanceEvaluator());
    store.resetToPhotoLayout();
    store.updateRoomConfig('width', 126);
    const localCount = store.getFurnitureItems().length;

    const repo = createInMemoryCloudHouseRepository({
      testUser: { uid: 'uid-fresh', email: 'fresh.owner@gmail.com', displayName: 'Fresh' },
    });
    const cloudSync = new CloudSyncController({ store, cloudRepository: repo, debounceMs: 5 });
    cloudSync.start();
    await flushAsync();

    await cloudSync.signInWithGoogle();
    await flushAsync();

    expect(cloudSync.getState().houses).toHaveLength(1);
    expect(cloudSync.getState().activeHouse?.name).toBe('My House');
    expect(cloudSync.getState().activeHouse?.role).toBe(HouseRole.OWNER);
    expect(store.getRoomConfig().width).toBe(126);
    expect(store.getFurnitureItems()).toHaveLength(localCount);

    cloudSync.destroy();
  });

  it('blocks 3D floor-plane dragging in DragInteractionController when canDragFurniture returns false while keeping selection & OrbitControls active', () => {
    /** @type {Map<string, (e: unknown) => void>} */
    const canvasListeners = new Map();
    vi.stubGlobal('window', {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      setTimeout: vi.fn(() => 1),
      clearTimeout: vi.fn(),
    });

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
    itemGroup.userData.itemId = 'bed-readonly';
    itemGroup.userData.itemName = 'House Bed';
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
      canDragFurniture: () => false,
      onSelect,
      onMove,
    });

    canvasListeners.get('pointerdown')?.({
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      clientX: 200,
      clientY: 400,
    });
    canvasListeners.get('pointermove')?.({
      pointerId: 1,
      pointerType: 'mouse',
      buttons: 1,
      clientX: 240,
      clientY: 450,
    });

    // Item is selected for read-only inspection, but OrbitControls stays enabled and onMove never fires
    expect(onSelect).toHaveBeenCalledWith('bed-readonly');
    expect(controls.enabled).toBe(true);
    expect(onMove).not.toHaveBeenCalled();

    controller.destroy();
  });

  it('attaches Authorization: Bearer <idToken> alongside X-Firebase-AppCheck in RoomScanImportClient', async () => {
    const mockFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            schemaVersion: 1,
            scanId: 'scan_auth_01',
            createdAt: '2027-01-01T21:00:00Z',
            sourceMode: 'arcore_depth_fused',
            deviceModel: 'Pixel 10a',
            roomDimsIn: { width: 108, length: 168, ceilingH: 96, kneeWallH: 60 },
            walls: [
              {
                wallId: 'north',
                wallWidthIn: 168,
                wallHeightIn: 96,
                scalePxPerIn: 10,
                reprojectionErrorPx: 0.7,
                depthCoverageRatio: 0.9,
                detectorUsed: 'edge_depth',
                baseboard: null,
                features: [],
                warnings: [],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
    );

    await fetchScanByHandoffCode('AB3K7M', createRoomConfig(), {
      fetchImpl: /** @type {typeof fetch} */ (mockFetch),
      getAppCheckToken: async () => 'appcheck-123',
      getIdToken: async () => 'firebase-id-token-456',
    });

    const [, init] = /** @type {[string, RequestInit]} */ (
      /** @type {unknown} */ (mockFetch.mock.calls[0])
    );
    const headers = /** @type {Record<string, string>} */ (init.headers);
    expect(headers['X-Firebase-AppCheck']).toBe('appcheck-123');
    expect(headers.Authorization).toBe('Bearer firebase-id-token-456');
  });
});
