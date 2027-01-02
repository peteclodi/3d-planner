# Architecture Overview — `3d-planner`

`3d-planner` is a three-tier whole-house 3D scanning and parametric customization platform combining:

1. **Web Whole-House 3D Planner** (`src/`): Vanilla JavaScript ES Modules, strict JSDoc `checkJs: true`, Three.js, Vite, and Firebase Hosting (`three-d-planner-c9d93`).
2. **Native Android ARCore Room Scanner** (`android/room-scanner/`): Kotlin, Jetpack Compose, Material 3, ARCore (`ENVIRONMENTAL_HDR`, Raw Depth, 6-DoF VIO), Credential Manager Google SSO, and Firestore offline persistence.
3. **Stateless Rust Cloud Run Vision Solver** (`services/room-vision-solver/`): `axum`, `nalgebra`, `image`, and `tokio` behind Firebase Hosting `/api/vision/**` rewrites.

See [ADR 0001](./adr/0001-vanilla-js-checkjs.md) and [ADR 0002](./adr/0002-android-arcore-rust-vision-architecture.md).

## System Architecture Diagram

```mermaid
flowchart TB
  subgraph ClientWeb["Web Client (Firebase Hosting: three-d-planner-c9d93)"]
    Main["src/main.js (Composition Root)"]
    Domain["src/domain/* (Pure Hexagonal Rules & Math)"]
    Stores["HouseStore + PlannerStore (src/state/*)"]
    Scene["FloorSceneCoordinator + RoomBuilder + MaterialProvider + FurnitureMeshRegistry"]
    UI["XSS-Safe DOM Views & Responsive Mobile Sheet (src/ui/*)"]
    WebInt["firebaseClient / cloudHouseRepository / roomScanImportClient / bugSmasherBridge"]
  end

  subgraph ClientAndroid["Android Scanner (com.threedplanner.roomscanner / .debug)"]
    AR["ArRoomSessionManager + ArPerimeterTracker + PerimeterLoopSolver"]
    Compose["WallScanViewModel + WallScanScreen (Compose)"]
    AuthSync["AuthRepository (Credential Manager) + HouseSyncRepository + VisionApiClient"]
  end

  subgraph CloudBackend["Stateless Rust Cloud Run (room-vision-solver, us-central1)"]
    AuthGate["JwksAppCheckVerifier + JwksFirebaseIdTokenVerifier + IpRateLimiter"]
    CV["homography + depth_fusion + rectify + edge_snap + material_sampler"]
    Routes["/api/vision/healthz, solve-wall, handoff"]
  end

  subgraph FirebasePlatform["Firebase Platform (us-central1)"]
    FBAuth["Firebase Auth (Google SSO, indexedDBLocalPersistence)"]
    Firestore["Cloud Firestore Standard ((default) + firestore.rules RBAC)"]
    Storage["Cloud Storage (storage.rules: <= 64 KB WebP swatches)"]
  end

  Compose --> AR
  Compose --> AuthSync
  AuthSync -->|"HTTPS + App Check + Firebase ID Token"| AuthGate
  AuthGate --> CV
  CV --> Routes
  AuthSync -->|"Offline-capable SDK"| Firestore
  AuthSync -->|"Google ID Token"| FBAuth
  AuthSync -->|"<= 64 KB De-Lit WebP"| Storage
  WebInt -->|"Same-origin /api/vision/**"| Routes
  WebInt -->|"Lazy SDK"| FBAuth
  WebInt --> Firestore
  WebInt --> Storage
  Main --> Domain
  Main --> Stores
  Main --> Scene
  Main --> UI
  Main --> WebInt
  Stores --> Domain
  Scene --> Domain
  UI --> Stores
  UI --> Domain
```

## Firestore & Storage Data Model

```mermaid
erDiagram
  USER_PROFILE ||--o{ HOUSE : "owns / joins"
  HOUSE ||--o{ INVITE : "contains"
  HOUSE ||--o{ FLOOR : "floorOrder (<= 16)"
  FLOOR ||--o{ ROOM : "hosts"
  HOUSE ||--o{ SCAN : "stores geometry"
  HOUSE ||--o{ COMMENT : "3D spatial threads"
  HOUSE ||--o{ SWATCH : "Cloud Storage WebP"

  HOUSE {
    string ownerUid
    string name
    int schemaVersion
    list memberUids
    map members "owner | editor | viewer"
    list floorOrder
  }
  INVITE {
    string email "lowercase doc ID"
    string role
  }
  FLOOR {
    int levelIndex
    string name
  }
  ROOM {
    string name
    array perimeterVerticesIn
    object ceilingProfile
    array wallSegments
    array furniture
  }
  COMMENT {
    string authorUid "immutable"
    string text
    string status "open | resolved"
    object anchor3D
  }
  SWATCH {
    string path "houses/{houseId}/swatches/{file}.webp"
    int maxBytes "65536"
  }
```

## ARCore Perimeter & Material Sampling Flow

```mermaid
sequenceDiagram
  participant User
  participant Android as "Android Scanner (ArPerimeterTracker)"
  participant Solver as "Rust Vision Solver (room-vision-solver)"
  participant Storage as "Cloud Storage (WebP Swatches)"
  participant Firestore as "Cloud Firestore (RBAC)"
  participant Web as "Web Planner (FloorSceneCoordinator)"

  User->>Android: Pin floor corners & optional ceiling/knee heights
  Android->>Android: Ray-plane intersection + PerimeterLoopSolver (drift & 1-wall tape calibration)
  User->>Android: Capture wall RGB + 16-bit Raw Depth
  Android->>Solver: POST /api/vision/v1/solve-wall (App Check + ID token)
  Solver->>Solver: Homography + Depth RANSAC + Planckian AWB + Oklab medoid + 256x256 WebP
  Solver-->>Android: SolvedWallResponseDto + <= 64 KB WebP swatch (no room photo stored)
  Android->>Storage: Upload houses/{houseId}/swatches/{swatchFile}.webp
  Android->>Firestore: Write RoomScanBundle v2 (perimeterVerticesIn, loopClosureErrorIn, tapeCalibrated)
  Web->>Firestore: Real-time sync via cloudHouseRepository
  Web->>Storage: Fetch de-lit WebP swatch into MaterialProvider
  Web->>Web: Render updated N-gon room, 3D dollhouse & spatial comments
```

## Module Boundaries & Responsibilities

| Layer                  | Path                           | Key Modules & Boundaries                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| :--------------------- | :----------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Pure Domain**        | `src/domain/`                  | Zero DOM, Three.js, or Firebase SDK imports: `enums.js`, `geometryMath.js`, `roomPolygonMath.js`, `roomConfig.js`, `houseModel.js`, `householdModel.js`, `commentModel.js`, `materialModel.js`, `roomScan.js`, `furnitureCatalog.js`, `clearanceRules.js`, `layoutSerializer.js`, `androidHandoffModel.js`, `downloadsModel.js`, `roomClock.js`.                                                                                                                                                                                                                                                                    |
| **State Stores**       | `src/state/`                   | `HouseStore` (`houseStore.js`) manages multi-floor/room graphs, RBAC roles, and 3D comments. `PlannerStore` (`plannerStore.js`) manages active room mutations and runs `ClearanceEvaluator`.                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **3D Scene Layer**     | `src/scene/`                   | `FloorSceneCoordinator` transitions between `FOCUSED_ROOM`, `FLOOR_DOLLHOUSE`, and `HOUSE_STACK` with deterministic `disposeObject3D` GPU cleanup. `RoomBuilder` (`wallBuilders.js`, `builtinBuilders.js`, `closetEasterEggBuilder.js`, `wallClockBuilder.js`, `roomHelpersBuilder.js`), `MaterialProvider` (procedural + de-lit WebP swatch caching), `FurnitureMeshRegistry` (compound-OBB sectionals, casegoods, beds, tables/islands, shelving, area rugs), `ScanGhostOverlay`, `SceneManager`, `CameraController`, `DragInteractionController`, `WallCutawayController`, `TextureProvider`, `disposeUtils.js`. |
| **UI Views**           | `src/ui/`                      | XSS-safe DOM views (`createElement` / `textContent` / `replaceChildren` only): `headerView.js`, `houseNavigatorView.js`, `sidebarView.js`, `selectionBarView.js`, `featurePopupView.js`, `commentsOverlayView.js`, `commentsPanelView.js`, `shareHouseModalView.js`, `accountMenuView.js`, `scanImportModalView.js`, `contextMenuView.js`, `dimensionLabelsView.js`, `warningBannerView.js`, `helpPopoverView.js`, `sliderControl.js`, `colorPresetsControl.js`, `themeManager.js`, `focusTrap.js`, `domUtils.js`.                                                                                                  |
| **Integrations**       | `src/integrations/`            | Lazy `firebaseClient.js` (`indexedDBLocalPersistence`), `cloudHouseRepository.js` (RBAC-aligned Firestore CRUD), `roomScanImportClient.js` (`/api/vision/v1/handoff/{code}` + offline `.json`), `bugSmasherBridge.js` (lazy `@bug-smasher/web-sdk`), `webUpdateController.js` (`/version.json` update checks).                                                                                                                                                                                                                                                                                                      |
| **Android Scanner**    | `android/room-scanner/`        | `ArRoomSessionManager.kt` (`ENVIRONMENTAL_HDR`), `ArCameraGlRenderer.kt`, `ArPerimeterTracker.kt` (floor-plane lock & ray intersection), `PerimeterLoopSolver.kt` (loop drift & 90°/45° Manhattan snap & 1-wall tape calibration), `DepthFrameEncoder.kt`, `AuthRepository.kt` (Credential Manager Google SSO), `HouseSyncRepository.kt` (`FirestoreHouseSyncRepository`), `VisionApiClient.kt`, `AppCheckInterceptor.kt`, `DeepLinkContract.kt`, `AppUpdateManager.kt`, `ApkUpdateProvider.kt`, `UpdateHttpPolicy.kt`.                                                                                             |
| **Rust Vision Solver** | `services/room-vision-solver/` | `api/security.rs` (`JwksAppCheckVerifier`, `JwksFirebaseIdTokenVerifier`, `IpRateLimiter`), `api/routes.rs`, `api/handoff.rs`, `math/homography.rs`, `math/depth_fusion.rs`, `math/pnp.rs`, `cv/rectify.rs`, `cv/edge_snap.rs`, `cv/material_sampler.rs` (Planckian AWB + Oklab medoid + `256×256` toroidal WebP synthesis), `detectors/edge_depth.rs`, `detectors/gemini.rs`.                                                                                                                                                                                                                                      |

## Security & Lifecycle Invariants

- **Strict Cross-Service RBAC**: `firestore.rules` enforces 3-role membership (`owner`, `editor`, `viewer`), atomic verified-email invite claims, immutable `createdAt`/`authorUid`, and allow-listed payload shapes. `storage.rules` cross-checks membership via `firestore.get()` and restricts writes strictly to `owner`/`editor` with `size < 65536` and `contentType == 'image/webp'`.
- **Stateless Privacy**: `room-vision-solver` processes uploaded wall RGB and 16-bit Raw Depth buffers strictly in memory; zero room photos are written to disk, Firestore, or Cloud Storage.
- **Open/Closed Registries**: `ClearanceEvaluator`, `FurnitureMeshRegistry`, `CameraController`, and Rust's `FeatureDetector` trait extend behavior via lookup maps or trait implementations.
- **WebGL & Header Safeguards**: `SceneManager` handles `webglcontextlost`/`webglcontextrestored` and `ResizeObserver`; `disposeObject3D` deduplicates shared GPU resources via `Set` tracking. Hosting headers enforce strict CSP, `Cross-Origin-Opener-Policy: same-origin-allow-popups`, HSTS, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and `X-Content-Type-Options: nosniff`.
