import {
  buildAndroidScanIntentUri,
  buildCleanUrlWithoutHandoffCode,
  buildDownloadsHandoffPath,
  clearPendingScanHandoff,
  createScanHandoffContext,
  parseInboundReturnSearch,
  parseScanHandoffSearch,
  savePendingScanHandoff,
} from './domain/androidHandoffModel.js';
import { ClearanceEvaluator } from './domain/clearanceRules.js';
import { DetectedDevice, detectUserDevice } from './domain/downloadsModel.js';
import { CameraPreset, HouseViewMode, SidebarTab, StatusTone, StoreEvent } from './domain/enums.js';
import { computeRoomDoorOpenAngles } from './domain/geometryMath.js';
import { AppClock } from './domain/roomClock.js';
import { DEFAULT_ROOM_CONFIG } from './domain/roomConfig.js';
import { localToFloorPoint } from './domain/roomPolygonMath.js';
import { BugSmasherIntegration } from './integrations/bugSmasherBridge.js';
import { CloudSyncController } from './integrations/cloudHouseRepository.js';
import { WebUpdateController, WebUpdateState } from './integrations/webUpdateController.js';
import { CameraController } from './scene/cameraController.js';
import { disposeObject3D } from './scene/disposeUtils.js';
import { DragInteractionController } from './scene/dragInteractionController.js';
import { FloorSceneCoordinator } from './scene/floorSceneCoordinator.js';
import { FurnitureMeshRegistry } from './scene/furnitureMeshRegistry.js';
import { MaterialProvider } from './scene/materialProvider.js';
import { RoomBuilder } from './scene/roomBuilder.js';
import { ScanGhostOverlay } from './scene/scanGhostOverlay.js';
import { SceneManager } from './scene/sceneManager.js';
import { TextureProvider } from './scene/textureProvider.js';
import { WallCutawayController } from './scene/wallCutawayController.js';
import { HouseStore } from './state/houseStore.js';
import { PlannerStore } from './state/plannerStore.js';
import { AccountMenuView } from './ui/accountMenuView.js';
import { CommentsOverlayView } from './ui/commentsOverlayView.js';
import { CommentsPanelView } from './ui/commentsPanelView.js';
import { ContextMenuView } from './ui/contextMenuView.js';
import { DimensionLabelsView } from './ui/dimensionLabelsView.js';
import { mustGetElement } from './ui/domUtils.js';
import { FeaturePopupView } from './ui/featurePopupView.js';
import { HeaderView } from './ui/headerView.js';
import { HelpPopoverView } from './ui/helpPopoverView.js';
import { HouseNavigatorView } from './ui/houseNavigatorView.js';
import { ScanImportModalView } from './ui/scanImportModalView.js';
import { SelectionBarView } from './ui/selectionBarView.js';
import { ShareHouseModalView } from './ui/shareHouseModalView.js';
import { SidebarView } from './ui/sidebarView.js';
import { ThemeSwitcherView } from './ui/themeManager.js';
import { WarningBannerView } from './ui/warningBannerView.js';

/**
 * Generates a lightweight visual signature for detecting when a furniture mesh
 * must be rebuilt versus simply repositioned or rotated.
 * @param {import('./domain/furnitureCatalog.js').FurnitureItem} item
 * @param {number} [materialRevision=0]
 * @returns {string}
 */
function getMeshSignature(item, materialRevision = 0) {
  const dc = item.drawerConfig
    ? `${item.drawerConfig.layout}:${item.drawerConfig.sizeProfile}:${item.drawerConfig.rows}x${item.drawerConfig.cols}`
    : '';
  const pc = item.parametricConfig ? JSON.stringify(item.parametricConfig) : '';
  const ms = item.materialSlots ? JSON.stringify(item.materialSlots) : '';
  const matRev = item.materialSlots?.primaryMaterialId ? materialRevision : 0;
  return `${item.type}|${item.w}|${item.d}|${item.h}|${item.color}|${dc}|${pc}|${ms}|${matRev}`;
}

/**
 * Handles uninstalled Android App Link browser fallback visits to `/app/scan?...`
 * by saving `PendingScanHandoff` and redirecting cleanly to `/downloads?handoff=1&...`.
 * @param {Pick<Location, 'pathname' | 'search' | 'origin' | 'replace'>} loc
 * @param {import('./domain/androidHandoffModel.js').StorageLike | null} storage
 * @returns {boolean} `true` when a redirect was triggered.
 */
export function handleAppScanFallbackRoute(loc, storage) {
  if (loc.pathname !== '/app/scan' && !loc.pathname.startsWith('/app/scan/')) {
    return false;
  }
  const context =
    parseScanHandoffSearch(loc.search, {
      roomConfig: DEFAULT_ROOM_CONFIG,
      defaultOrigin: loc.origin,
      requireHandoffFlag: false,
    }) ?? createScanHandoffContext({ returnOrigin: loc.origin }, DEFAULT_ROOM_CONFIG);
  savePendingScanHandoff(context, storage);
  loc.replace(buildDownloadsHandoffPath(context));
  return true;
}

/**
 * Safely returns `window.localStorage` when accessible.
 * @returns {import('./domain/androidHandoffModel.js').StorageLike | null}
 */
function getSafeStorage() {
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Captures the current Three.js camera pose as a `CommentCameraBookmark` tuple.
 * @param {import('three').PerspectiveCamera} camera
 * @param {import('three/addons/controls/OrbitControls.js').OrbitControls} controls
 * @returns {import('./domain/commentModel.js').CommentCameraBookmark}
 */
function captureCameraBookmark(camera, controls) {
  const round = (/** @type {number} */ v) => Math.round(v * 10) / 10;
  return {
    pos: [round(camera.position.x), round(camera.position.y), round(camera.position.z)],
    target: [round(controls.target.x), round(controls.target.y), round(controls.target.z)],
  };
}

/**
 * Composition root wiring domain services, state stores, Three.js scene,
 * and UI views together via explicit dependency injection.
 */
function bootstrap() {
  const canvasContainer = mustGetElement('canvas-container');

  // Domain & State
  const clearanceEvaluator = new ClearanceEvaluator();
  const store = new PlannerStore(clearanceEvaluator);
  const houseStore = new HouseStore(store);
  const appClock = new AppClock();
  const cloudSync = new CloudSyncController({
    store,
    houseStore,
    onAfterSignOut: () => {
      const hasTestHook = Boolean(
        /** @type {{ __3D_PLANNER_TEST_CLOUD_REPO__?: unknown }} */ (globalThis)
          .__3D_PLANNER_TEST_CLOUD_REPO__
      );
      if (window.location.search) {
        window.history.replaceState(null, '', window.location.pathname || '/');
      }
      if (!hasTestHook) {
        window.location.assign('/');
      }
    },
  });

  // Scene & Rendering
  const textureProvider = new TextureProvider();
  let onMaterialTextureReady = () => {};
  const materialProvider = new MaterialProvider({
    textureProvider,
    getMaterialById: (materialId) => houseStore.getMaterialById(materialId),
    getLocalSwatchBytes: (key) => houseStore.getLocalSwatchBytes(key),
    fetchRemoteSwatchBytes: (storagePath) => cloudSync.downloadSwatchBytes(storagePath),
    onAsyncTextureLoaded: () => onMaterialTextureReady(),
  });
  const sceneManager = new SceneManager(canvasContainer, store.getRoomConfig(), {
    onContextLost: () => {
      store.setStatusMessage(
        'WebGL graphics context lost. Attempting to restore…',
        StatusTone.WARNING
      );
    },
    onContextRestored: () => {
      store.setStatusMessage('WebGL graphics context restored.', StatusTone.INFO);
    },
  });
  const cameraController = new CameraController(sceneManager.camera, sceneManager.controls);
  const roomBuilder = new RoomBuilder(
    sceneManager.roomGroup,
    sceneManager.helpersGroup,
    textureProvider,
    materialProvider
  );
  const furnitureRegistry = new FurnitureMeshRegistry({ materialProvider });
  const floorSceneCoordinator = new FloorSceneCoordinator({
    scene: sceneManager.scene,
    singleRoomGroup: sceneManager.roomGroup,
    singleFurnitureGroup: sceneManager.furnitureGroup,
    singleHelpersGroup: sceneManager.helpersGroup,
    furnitureRegistry,
    textureProvider,
    materialProvider,
    houseStore,
    plannerStore: store,
  });
  const cutawayController = new WallCutawayController();
  const scanGhostOverlay = new ScanGhostOverlay(sceneManager.scene);

  // UI Views
  const hoverTooltipEl = mustGetElement('hover-tooltip');
  /** @type {import('./scene/roomBuilder.js').RoomBuildResult | null} */
  let currentRoom = null;
  /** @type {Map<string, { group: import('three').Group, signature: string }>} */
  const meshEntries = new Map();

  /** @type {DragInteractionController | null} */
  let dragController = null;

  const syncSelectionBox = () => {
    if (!dragController) {
      return;
    }
    if (houseStore.getViewMode() !== HouseViewMode.FOCUSED_ROOM) {
      dragController.setSelectionObject(null);
      return;
    }
    const selected = store.getSelectedItem();
    const entry = selected ? meshEntries.get(selected.id) : undefined;
    if (entry) {
      dragController.setSelectionObject(entry.group);
      return;
    }
    const activeFeatureId = featurePopupView.getActiveFeatureId();
    const featureObj =
      activeFeatureId && currentRoom ? currentRoom.featureGroups.get(activeFeatureId) : undefined;
    dragController.setSelectionObject(featureObj ?? null);
  };

  const openCommentComposerFromPick = (
    /** @type {{ targetKind: import('./domain/enums.js').CommentTargetKindValue, targetId: string | null, label: string, worldPoint: import('three').Vector3, roomId: string | null }} */ pick
  ) => {
    const targetRoomId = pick.roomId ?? houseStore.getActiveRoomId();
    const room = houseStore.getRoomById(targetRoomId) ?? houseStore.getActiveRoom();
    const anchorPosIn = floorSceneCoordinator.worldPointToRoomLocal(pick.worldPoint, room.id);
    houseStore.setPendingCommentDraft({
      floorId: room.floorId,
      roomId: room.id,
      targetKind: pick.targetKind,
      targetId: pick.targetId,
      targetLabel: pick.label,
      anchorPosIn,
      cameraBookmark: captureCameraBookmark(sceneManager.camera, sceneManager.controls),
    });
  };

  const featurePopupView = new FeaturePopupView({
    store,
    houseStore,
    onActiveFeatureChange: () => syncSelectionBox(),
  });
  const contextMenuView = new ContextMenuView({
    store,
    onConfigureFeature: (featureId) => {
      store.selectItem(null);
      featurePopupView.open(featureId);
    },
    onAddComment: (_target, clientX, clientY) => {
      if (!dragController) {
        return;
      }
      const pick = dragController.pickCommentSpotAt(clientX, clientY);
      openCommentComposerFromPick(pick);
    },
  });
  const dimensionLabelsView = new DimensionLabelsView({
    camera: sceneManager.camera,
    viewportElement: canvasContainer,
  });
  /** @type {ScanImportModalView | null} */
  let scanImportModalRef = null;

  const launchAndroidRoomScan = () => {
    if (store.isReadOnly()) {
      return;
    }
    const cloudIds = cloudSync.getActiveHandoffIds();
    const activeRoom = houseStore.getActiveRoom();
    const context = createScanHandoffContext(
      {
        houseId: cloudIds.houseId,
        floorId: cloudIds.floorId,
        roomId: cloudIds.roomId,
        roomName: activeRoom.name,
        returnOrigin: window.location.origin,
        returnPath: window.location.pathname || '/',
      },
      store.getRoomConfig()
    );
    savePendingScanHandoff(context, getSafeStorage());
    const device = detectUserDevice(navigator.userAgent, navigator.platform || '');
    if (device === DetectedDevice.ANDROID) {
      window.location.assign(buildAndroidScanIntentUri(context));
      return;
    }
    headerView.closeDrawerIfCompact();
    scanImportModalRef?.openForDesktopScanHandoff(buildDownloadsHandoffPath(context));
  };

  const frameActiveViewMode = (
    /** @type {import('./domain/enums.js').HouseViewModeValue} */ mode
  ) => {
    if (mode === HouseViewMode.FOCUSED_ROOM) {
      cameraController.applyPreset(CameraPreset.PERSPECTIVE, store.getRoomConfig());
      return;
    }
    cameraController.frameWorldBounds(floorSceneCoordinator.getWorldBounds());
  };

  const headerView = new HeaderView({
    store,
    houseStore,
    onCameraPreset: (preset) => {
      if (houseStore.getViewMode() !== HouseViewMode.FOCUSED_ROOM) {
        houseStore.setViewMode(HouseViewMode.FOCUSED_ROOM);
      }
      cameraController.applyPreset(preset, store.getRoomConfig());
    },
    onLaunchAndroidScan: launchAndroidRoomScan,
  });
  const sidebarView = new SidebarView({
    store,
    houseStore,
    onItemAdded: () => {
      if (
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(max-width: 640px)').matches
      ) {
        headerView.closeDrawerIfCompact();
      }
    },
  });

  const openCommentsDrawerTab = () => {
    headerView.openDrawer();
    sidebarView.activateTab(SidebarTab.COMMENTS, false);
  };

  const houseNavigatorView = new HouseNavigatorView({
    store,
    houseStore,
    onViewModeChanged: (mode) => frameActiveViewMode(mode),
    onOpenCommentsTab: openCommentsDrawerTab,
  });
  const commentsOverlayView = new CommentsOverlayView({
    camera: sceneManager.camera,
    viewportElement: canvasContainer,
    store,
    houseStore,
    floorSceneCoordinator,
    onSelectThread: () => openCommentsDrawerTab(),
  });
  const commentsPanelView = new CommentsPanelView({
    store,
    houseStore,
    onArmPinFromPanel: () => headerView.closeDrawerIfCompact(),
    onFocusCommentIn3D: (comment) => {
      houseStore.selectRoom(comment.roomId);
      if (comment.cameraBookmark) {
        if (houseStore.getViewMode() === HouseViewMode.FOCUSED_ROOM) {
          cameraController.flyToBookmark(comment.cameraBookmark);
        } else {
          const room = houseStore.getRoomById(comment.roomId);
          const floor = room ? houseStore.getFloorById(room.floorId) : null;
          const yBase =
            houseStore.getViewMode() === HouseViewMode.HOUSE_STACK ? (floor?.elevationIn ?? 0) : 0;
          if (room && comment.anchorPosIn) {
            const fp = localToFloorPoint(
              { x: comment.anchorPosIn.x, z: comment.anchorPosIn.z },
              room.floorTransform
            );
            cameraController.flyToBookmark({
              pos: [fp.x + 95, yBase + comment.anchorPosIn.y + 85, fp.z + 95],
              target: [fp.x, yBase + comment.anchorPosIn.y, fp.z],
            });
          }
        }
      } else if (comment.anchorPosIn) {
        const a = comment.anchorPosIn;
        houseStore.setViewMode(HouseViewMode.FOCUSED_ROOM);
        cameraController.flyToBookmark({
          pos: [a.x + 80, a.y + 70, a.z + 80],
          target: [a.x, a.y, a.z],
        });
      }
      if (
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(max-width: 640px)').matches
      ) {
        headerView.closeDrawerIfCompact();
      }
    },
  });

  const selectionBarView = new SelectionBarView({ store, houseStore });
  const helpPopoverView = new HelpPopoverView();
  const scanImportModalView = new ScanImportModalView({
    store,
    houseStore,
    ghostOverlay: scanGhostOverlay,
    materialProvider,
    cloudSync,
  });
  scanImportModalRef = scanImportModalView;
  const shareHouseModalView = new ShareHouseModalView({ cloudSync });
  const accountMenuView = new AccountMenuView({
    store,
    cloudSync,
    onOpenShareModal: () => {
      headerView.closeDrawerIfCompact();
      shareHouseModalView.open();
    },
  });
  const themeSwitcherView = new ThemeSwitcherView();
  const warningBannerView = new WarningBannerView({ store });
  const updateBannerEl = document.getElementById('web-update-banner');
  const updateTextEl = document.getElementById('web-update-text');
  const updateReloadBtn = document.getElementById('btn-web-update-reload');
  const webUpdater = new WebUpdateController({
    onStateChange: (state, message) => {
      if (!updateBannerEl || !updateTextEl) {
        return;
      }
      if (state === WebUpdateState.READY) {
        updateTextEl.textContent = message;
        updateBannerEl.hidden = false;
      } else {
        updateBannerEl.hidden = true;
      }
    },
  });
  const onReloadUpdate = () => webUpdater.applyUpdateNow();
  updateReloadBtn?.addEventListener('click', onReloadUpdate);
  webUpdater.start();

  const updateHoverTooltip = (
    /** @type {import('./scene/dragInteractionController.js').HoverInfo | null} */ hover,
    /** @type {number} */ clientX,
    /** @type {number} */ clientY
  ) => {
    if (!hover) {
      hoverTooltipEl.hidden = true;
      return;
    }
    hoverTooltipEl.textContent = `${hover.label} · ${hover.hint}`;
    hoverTooltipEl.hidden = false;
    const left = Math.min(Math.max(8, clientX + 14), Math.max(8, window.innerWidth - 220));
    const top = Math.min(Math.max(8, clientY + 14), Math.max(8, window.innerHeight - 40));
    hoverTooltipEl.style.left = `${left}px`;
    hoverTooltipEl.style.top = `${top}px`;
  };

  dragController = new DragInteractionController({
    scene: sceneManager.scene,
    camera: sceneManager.camera,
    domElement: sceneManager.renderer.domElement,
    controls: sceneManager.controls,
    furnitureGroup: sceneManager.furnitureGroup,
    roomGroup: sceneManager.roomGroup,
    multiRoomGroup: floorSceneCoordinator.multiRoomGroup,
    canDragFurniture: () =>
      !store.isReadOnly() && houseStore.getViewMode() === HouseViewMode.FOCUSED_ROOM,
    isCommentPinMode: () => houseStore.isCommentPinModeArmed(),
    onPickCommentSpot: openCommentComposerFromPick,
    onSelectDollhouseRoom: (roomId) => {
      featurePopupView.close();
      houseStore.selectRoom(roomId, { switchToFocused: true });
      frameActiveViewMode(HouseViewMode.FOCUSED_ROOM);
      const room = houseStore.getRoomById(roomId);
      if (room) {
        store.setStatusMessage(`Focused ${room.name}.`, StatusTone.INFO);
      }
    },
    onSelect: (itemId) => {
      if (itemId) {
        featurePopupView.close();
      }
      store.selectItem(itemId);
    },
    onMove: (itemId, rawX, rawZ) => store.updateFurniturePosition(itemId, rawX, rawZ),
    onContextMenu: (target, clientX, clientY) => contextMenuView.open(target, clientX, clientY),
    onHover: updateHoverTooltip,
    onSelectFeature: (feature) => {
      if (!feature) {
        featurePopupView.close();
        return;
      }
      store.selectItem(null);
      featurePopupView.open(feature.featureId);
    },
  });

  const syncDimensionAnchors = () => {
    const extra = floorSceneCoordinator.getExtraDimensionAnchors();
    if (houseStore.getViewMode() === HouseViewMode.FOCUSED_ROOM && currentRoom) {
      dimensionLabelsView.setAnchors([...currentRoom.dimensionAnchors, ...extra]);
    } else {
      dimensionLabelsView.setAnchors(extra);
    }
  };

  const syncMultiRoomScene = () => {
    rebuildRoom();
    commentsOverlayView.updatePositions();
  };

  const applyHelperVisibility = () => {
    if (!currentRoom) {
      return;
    }
    const helpers = store.getHelpers();
    currentRoom.gridHelper.visible = helpers.showGrid;
    for (const arc of currentRoom.swingObjects) {
      arc.visible = helpers.showSwings;
    }
    if (currentRoom.wallMeshes.ceiling) {
      currentRoom.wallMeshes.ceiling.visible = helpers.showCeiling;
    }
    if (currentRoom.wallMeshes.slope) {
      currentRoom.wallMeshes.slope.visible = helpers.showCeiling;
    }
    dimensionLabelsView.setVisible(helpers.showLabels);
    if (houseStore.getViewMode() !== HouseViewMode.FOCUSED_ROOM) {
      floorSceneCoordinator.rebuild();
      syncDimensionAnchors();
    }
  };

  const syncDoorAngles = () => {
    if (!currentRoom) {
      return;
    }
    const easterEggOn =
      houseStore.getActiveRoomArchitecturalConfig().doors.closetEasterEggEnabled !== false;
    const angles = computeRoomDoorOpenAngles(
      store.getRoomConfig(),
      store.getFurnitureItems(),
      store.isNighttime() && easterEggOn
    );
    currentRoom.doorControllers.entry.setOpenAngle(angles.entryAngleRad);
    currentRoom.doorControllers.closet.setOpenAngle(angles.closetAngleRad);
  };

  const rebuildRoom = () => {
    currentRoom = roomBuilder.build(
      store.getRoomConfig(),
      store.getClosetVisitor(),
      store.isNighttime(),
      store.getFurnitureItems(),
      houseStore.getActiveRoom()
    );
    currentRoom.wallClock?.setTime(appClock.getCurrentTime());
    floorSceneCoordinator.rebuild();
    syncDimensionAnchors();
    applyHelperVisibility();
    syncSelectionBox();
  };

  const applyClockState = () => {
    const isNight = store.isNighttime();
    sceneManager.setNighttime(isNight);
    currentRoom?.closetPortal?.setNighttime(isNight);
    syncDoorAngles();
  };

  const reconcileFurnitureMeshes = () => {
    const items = store.getFurnitureItems();
    const activeIds = new Set(items.map((item) => item.id));
    const sharedTextures = materialProvider.getSharedTextures();
    const matRev = materialProvider.getRevision();

    for (const [id, entry] of meshEntries.entries()) {
      if (!activeIds.has(id)) {
        sceneManager.furnitureGroup.remove(entry.group);
        disposeObject3D(entry.group, sharedTextures);
        meshEntries.delete(id);
      }
    }

    for (const item of items) {
      const signature = getMeshSignature(item, matRev);
      const existing = meshEntries.get(item.id);
      if (!existing) {
        const group = furnitureRegistry.createMesh(item);
        sceneManager.furnitureGroup.add(group);
        meshEntries.set(item.id, { group, signature });
      } else if (existing.signature !== signature) {
        sceneManager.furnitureGroup.remove(existing.group);
        disposeObject3D(existing.group, sharedTextures);
        const replacement = furnitureRegistry.createMesh(item);
        sceneManager.furnitureGroup.add(replacement);
        meshEntries.set(item.id, { group: replacement, signature });
      } else {
        existing.group.position.set(item.x, 0, item.z);
        existing.group.rotation.y = (item.angle * Math.PI) / 180;
      }
    }

    syncDoorAngles();
    syncSelectionBox();
  };

  const refreshMaterialsAndScene = () => {
    rebuildRoom();
    reconcileFurnitureMeshes();
  };

  onMaterialTextureReady = () => {
    if (!destroyed) {
      refreshMaterialsAndScene();
    }
  };

  // Wire Store Subscriptions
  const unsubscribes = [
    store.subscribe(StoreEvent.ROOM_CHANGED, rebuildRoom),
    store.subscribe(StoreEvent.CLOCK_CHANGED, applyClockState),
    store.subscribe(StoreEvent.HELPERS_CHANGED, applyHelperVisibility),
    store.subscribe(StoreEvent.FURNITURE_CHANGED, reconcileFurnitureMeshes),
    store.subscribe(StoreEvent.SELECTION_CHANGED, syncSelectionBox),
    houseStore.subscribe(StoreEvent.HOUSE_CHANGED, syncMultiRoomScene),
    houseStore.subscribe(StoreEvent.MATERIALS_CHANGED, refreshMaterialsAndScene),
  ];

  // Mount UI Views
  featurePopupView.mount();
  contextMenuView.mount();
  dimensionLabelsView.mount();
  headerView.mount();
  sidebarView.mount();
  houseNavigatorView.mount();
  commentsOverlayView.mount();
  commentsPanelView.mount();
  selectionBarView.mount();
  helpPopoverView.mount();
  scanImportModalView.mount();
  shareHouseModalView.mount();
  accountMenuView.mount();
  themeSwitcherView.mount();
  warningBannerView.mount();

  // Initialize Clock, Room, Default Photo Layout, Camera, and Cloud Sync
  store.setClockState(appClock.isNighttime(), appClock.getFormattedTime());
  applyClockState();
  rebuildRoom();
  store.resetToPhotoLayout();
  cameraController.applyPreset(CameraPreset.PERSPECTIVE, store.getRoomConfig());
  cloudSync.start();

  // Inbound return deep-link from Android (`/?handoffCode=AB3K7M&roomId=...`)
  const inboundReturn = parseInboundReturnSearch(window.location.search);
  if (inboundReturn) {
    if (inboundReturn.floorId || inboundReturn.roomId) {
      houseStore.setPreferredNavigationTarget({
        floorId: inboundReturn.floorId,
        roomId: inboundReturn.roomId,
      });
    }
    const cleanUrl = buildCleanUrlWithoutHandoffCode(
      window.location.pathname,
      window.location.search,
      window.location.hash
    );
    window.history.replaceState(null, '', cleanUrl);
    clearPendingScanHandoff(getSafeStorage());
    headerView.closeDrawerIfCompact();
    void scanImportModalView.openWithHandoffCode(inboundReturn.handoffCode, { autoPreview: true });
  }

  const clockTimerId = window.setInterval(() => {
    store.setClockState(appClock.isNighttime(), appClock.getFormattedTime());
  }, 500);

  // Optional Bug Smasher live capture integration (dormant when unconfigured)
  const bugSmasher = new BugSmasherIntegration({
    canvas: sceneManager.renderer.domElement,
    camera: sceneManager.camera,
    getFurnitureEntries: () => {
      /** @type {import('./integrations/bugSmasherBridge.js').FurnitureMeshEntry[]} */
      const entries = [];
      for (const item of store.getFurnitureItems()) {
        const entry = meshEntries.get(item.id);
        if (entry) {
          entries.push({ item, group: entry.group });
        }
      }
      return entries;
    },
  });
  void bugSmasher.initialize();

  // Per-frame updates
  sceneManager.registerFrameCallback((elapsedSeconds) => {
    if (currentRoom && houseStore.getViewMode() === HouseViewMode.FOCUSED_ROOM) {
      cutawayController.update(
        sceneManager.camera,
        currentRoom.wallMeshes,
        store.getRoomConfig(),
        store.getHelpers().autoCutaway
      );
      currentRoom.closetPortal?.update(elapsedSeconds);
      currentRoom.wallClock?.setTime(appClock.getCurrentTime());
    }
    dimensionLabelsView.updatePositions();
    commentsOverlayView.updatePositions();
  });

  sceneManager.start();

  let destroyed = false;
  const destroy = () => {
    if (destroyed) {
      return;
    }
    destroyed = true;
    window.clearInterval(clockTimerId);
    for (const unsubscribe of unsubscribes) {
      unsubscribe();
    }
    dragController?.destroy();
    bugSmasher.destroy();
    featurePopupView.destroy();
    contextMenuView.destroy();
    dimensionLabelsView.destroy();
    headerView.destroy();
    sidebarView.destroy();
    houseNavigatorView.destroy();
    commentsOverlayView.destroy();
    commentsPanelView.destroy();
    selectionBarView.destroy();
    helpPopoverView.destroy();
    scanImportModalView.destroy();
    shareHouseModalView.destroy();
    accountMenuView.destroy();
    cloudSync.destroy();
    houseStore.destroy();
    themeSwitcherView.destroy();
    warningBannerView.destroy();
    updateReloadBtn?.removeEventListener('click', onReloadUpdate);
    webUpdater.destroy();
    scanGhostOverlay.dispose();
    floorSceneCoordinator.destroy();

    const sharedTextures = materialProvider.getSharedTextures();
    for (const entry of meshEntries.values()) {
      sceneManager.furnitureGroup.remove(entry.group);
      disposeObject3D(entry.group, sharedTextures);
    }
    meshEntries.clear();
    disposeObject3D(sceneManager.roomGroup, sharedTextures);
    disposeObject3D(sceneManager.helpersGroup, sharedTextures);
    materialProvider.dispose();
    textureProvider.dispose();
    sceneManager.destroy();
  };

  return destroy;
}

const initPlanner = () => {
  if (handleAppScanFallbackRoute(window.location, getSafeStorage())) {
    return;
  }
  const destroyPlanner = bootstrap();
  const onPageHide = (/** @type {PageTransitionEvent} */ event) => {
    if (event.persisted) {
      return;
    }
    destroyPlanner();
    window.removeEventListener('pagehide', onPageHide);
  };
  window.addEventListener('pagehide', onPageHide);

  const viteMeta = /** @type {ImportMeta & { hot?: { dispose: (cb: () => void) => void } }} */ (
    import.meta
  );
  viteMeta.hot?.dispose(() => {
    window.removeEventListener('pagehide', onPageHide);
    destroyPlanner();
  });
};

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPlanner, { once: true });
  } else {
    initPlanner();
  }
}
