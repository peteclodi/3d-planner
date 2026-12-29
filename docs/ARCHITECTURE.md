# Architecture Overview — `3d-planner`

`3d-planner` is a three-tier room planning and metrology platform anchored by a lightweight static web SPA (`src/`, vanilla JavaScript ES Modules, strict JSDoc `checkJs: true`, Three.js, Vite, Firebase Hosting `three-d-planner-c9d93`), extended with a dedicated **Native Android ARCore Room Scanner** (`android/room-scanner/`) and a stateless **Rust Cloud Run Vision Solver** (`services/room-vision-solver/`). See [ADR 0001](./adr/0001-vanilla-js-checkjs.md) and [ADR 0002](./adr/0002-android-arcore-rust-vision-architecture.md).

## Layered Structure & Dependency Flow

`src/main.js` acts as the web composition root, wiring pure domain modules, centralized state, Three.js scene controllers, DOM views, Bug Smasher telemetry, and the room-scan import client via explicit dependency injection.

```mermaid
flowchart LR
  Android["android/room-scanner/ (Kotlin + Compose + ARCore Raw Depth + Filament)"]
  VisionAPI["services/room-vision-solver/ (Rust axum Cloud Run /api/vision/**)"]
  Main["src/main.js (Web Composition Root)"]
  Domain["src/domain/ (Pure Rules, Clock & Scan Validation)"]
  Store["src/state/plannerStore.js (Event Store)"]
  Scene["src/scene/ (Three.js Rendering, Ghost Overlay & Raycast)"]
  UI["src/ui/ (DOM Views, Scan Import Modal & A11y)"]
  Integrations["src/integrations/ (Bug Smasher & Room Scan Client)"]
  SDK["@bug-smasher/web-sdk (Lazy Chunk)"]

  Android -->|"HTTPS + App Check + RGB/Raw Depth"| VisionAPI
  VisionAPI -->|"Ephemeral 6-char Geometry JSON"| Integrations
  Main --> Domain
  Main --> Store
  Main --> Scene
  Main --> UI
  Main --> Integrations
  Store --> Domain
  Scene --> Domain
  UI --> Store
  UI --> Domain
  Integrations --> Domain
  Integrations --> SDK
```

## Module Responsibilities

| Layer            | Path                           | Responsibility & Boundaries                                                                                                                                                                                                                                                                                                                                                              |
| :--------------- | :----------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Native Scanner   | `android/room-scanner/`        | Kotlin + Jetpack Compose + ARCore (`RAW_DEPTH_ONLY`, vertical planes, `CameraIntrinsics`, 6-DoF VIO) + Filament/SceneView 60 FPS AR HUD + Play Integrity App Check. Captures walls with DfM parallax warmup (`>= 60%` confidence) and hands off geometry via 6-char code or `.json`.                                                                                                     |
| Vision Solver    | `services/room-vision-solver/` | Stateless Rust (`axum`, `nalgebra`, `image`, `imageproc`) Cloud Run container behind `/api/vision/**`. Performs App Check JWT + rate-limit + magic-byte/EXIF-strip checks, perimeter-constrained LM homography, 16-bit Raw Depth residual $\Delta z$ plane fusion, RGB+Depth edge snapping, optional Gemini 3 Flash proposer, and 15-min geometry-only handoff.                          |
| Composition Root | `src/main.js`                  | Instantiates services, mounts views, reconciles furniture meshes, wires 3D scan ghost overlay & import modal, schedules per-frame callbacks, and tears down on `pagehide`/HMR.                                                                                                                                                                                                           |
| Pure Domain      | `src/domain/`                  | Zero DOM or Three.js imports: `enums.js`, `geometryMath.js`, `roomConfig.js`, `roomClock.js`, `roomScan.js`, `furnitureCatalog.js`, `clearanceRules.js`, `layoutSerializer.js`.                                                                                                                                                                                                          |
| State Store      | `src/state/plannerStore.js`    | Event-driven state container publishing `StoreEvent` notifications and running `ClearanceEvaluator` on mutations.                                                                                                                                                                                                                                                                        |
| 3D Scene         | `src/scene/`                   | `SceneManager` (WebGL stencil renderer, lights, `ResizeObserver`, context-loss recovery), `RoomBuilder` + `wallBuilders.js`/`builtinBuilders.js`/`closetEasterEggBuilder.js`/`wallClockBuilder.js`/`roomHelpersBuilder.js`, `ScanGhostOverlay`, `FurnitureMeshRegistry`, `CameraController`, `DragInteractionController`, `WallCutawayController`, `TextureProvider`, `disposeUtils.js`. |
| UI Views         | `src/ui/`                      | XSS-safe DOM views (`domUtils.js`, `headerView.js`, `sidebarView.js`, `selectionBarView.js`, `featurePopupView.js`, `scanImportModalView.js`, `sliderControl.js`, `colorPresetsControl.js`, `contextMenuView.js`, `warningBannerView.js`, `dimensionLabelsView.js`, `helpPopoverView.js`, `themeManager.js`, `focusTrap.js`).                                                            |
| Integrations     | `src/integrations/`            | `BugSmasherIntegration` (lazy `@bug-smasher/web-sdk` loader + 3D `CanvasObjectProvider`) and `RoomScanImportClient` (same-origin `/api/vision/v1/handoff/{code}` fetch + offline `.json` upload).                                                                                                                                                                                        |
| Styles           | `src/styles/`                  | Tokenized CSS custom properties (`tokens.css`) supporting `System` (`prefers-color-scheme`), `Light`, and `Dark` themes alongside `public/theme-init.js`.                                                                                                                                                                                                                                |

## Key Design Patterns & Safeguards

- **Open/Closed Strategy Registries**: `ClearanceEvaluator` (`src/domain/clearanceRules.js`), `FurnitureMeshRegistry` (`src/scene/furnitureMeshRegistry.js`), `CameraController` (`src/scene/cameraController.js`), and Rust's `FeatureDetector` trait (`services/room-vision-solver/src/detectors/`) register behaviors via immutable lookup maps or trait objects instead of sprawling conditionals.
- **Bundle Splitting**: `vite.config.js` isolates `three` into a dedicated `three` manual chunk, while `BugSmasherIntegration` resolves `/bug-smasher-config.json` before lazily importing `@bug-smasher/web-sdk`.
- **WebGL Lifecycle & Resource Disposal**: `SceneManager` handles `webglcontextlost` / `webglcontextrestored` and `ResizeObserver`; `disposeObject3D` deduplicates shared geometries/materials via `Set` tracking.
- **Security & Safe Deserialization**: ESLint forbids `innerHTML` and unsafe eval sinks; `parseAndValidateLayout` and `validateAndClampRoomScan` enforce payload caps, prototype-pollution key rejection, allow-lists, and numeric clamping. Firebase Hosting keeps `default-src 'self'`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, `Cross-Origin-Opener-Policy: same-origin`, HSTS, and `X-Frame-Options: DENY` while reverse-proxying `/api/vision/**` to Cloud Run.
