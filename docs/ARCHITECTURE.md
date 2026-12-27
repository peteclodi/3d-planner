# Architecture Overview — `3d-planner`

`3d-planner` is a client-side static single-page application (SPA) built with vanilla JavaScript ES Modules, strict JSDoc (`checkJs: true`), Three.js, and Vite, deployed to Firebase Hosting (`three-d-planner-c9d93`).

## Layered Structure & Dependency Flow

`src/main.js` acts as the composition root, wiring pure domain modules, centralized state, Three.js scene controllers, DOM views, and the optional Bug Smasher integration via explicit dependency injection.

```mermaid
flowchart LR
  Main["src/main.js (Composition Root)"]
  Domain["src/domain/ (Pure Rules & Math)"]
  Store["src/state/plannerStore.js (Event Store)"]
  Scene["src/scene/ (Three.js Rendering & Raycast)"]
  UI["src/ui/ (DOM Views & A11y)"]
  Bridge["src/integrations/bugSmasherBridge.js"]
  SDK["@bug-smasher/web-sdk (Lazy Chunk)"]

  Main --> Domain
  Main --> Store
  Main --> Scene
  Main --> UI
  Main --> Bridge
  Store --> Domain
  Scene --> Domain
  UI --> Store
  UI --> Domain
  Bridge --> SDK
```

## Module Responsibilities

| Layer            | Path                        | Responsibility & Boundaries                                                                                                                                                                                                                                                                                |
| :--------------- | :-------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Composition Root | `src/main.js`               | Instantiates services, mounts views, reconciles furniture meshes, schedules per-frame callbacks, and tears down on `pagehide`/HMR.                                                                                                                                                                         |
| Pure Domain      | `src/domain/`               | Zero DOM or Three.js imports: `enums.js`, `geometryMath.js`, `roomConfig.js`, `furnitureCatalog.js`, `clearanceRules.js`, `layoutSerializer.js`.                                                                                                                                                           |
| State Store      | `src/state/plannerStore.js` | Event-driven state container publishing `StoreEvent` notifications and running `ClearanceEvaluator` on mutations.                                                                                                                                                                                          |
| 3D Scene         | `src/scene/`                | `SceneManager` (renderer, lights, `ResizeObserver`, WebGL context-loss recovery), `RoomBuilder` + `wallBuilders.js`/`builtinBuilders.js`/`roomHelpersBuilder.js`, `FurnitureMeshRegistry`, `CameraController`, `DragInteractionController`, `WallCutawayController`, `TextureProvider`, `disposeUtils.js`. |
| UI Views         | `src/ui/`                   | XSS-safe DOM views (`domUtils.js`, `headerView.js`, `sidebarView.js`, `selectionBarView.js`, `contextMenuView.js`, `warningBannerView.js`, `dimensionLabelsView.js`, `helpPopoverView.js`, `themeManager.js`, `focusTrap.js`).                                                                             |
| Integrations     | `src/integrations/`         | `BugSmasherIntegration` dynamically imports `@bug-smasher/web-sdk` only when runtime config is enabled and registers a 3D `CanvasObjectProvider`.                                                                                                                                                          |
| Styles           | `src/styles/`               | Tokenized CSS custom properties (`tokens.css`) supporting `System` (`prefers-color-scheme`), `Light`, and `Dark` themes alongside `public/theme-init.js`.                                                                                                                                                  |

## Key Design Patterns & Safeguards

- **Open/Closed Strategy Registries**: `ClearanceEvaluator` (`src/domain/clearanceRules.js`), `FurnitureMeshRegistry` (`src/scene/furnitureMeshRegistry.js`), and `CameraController` (`src/scene/cameraController.js`) register behaviors via immutable lookup maps/rule lists instead of sprawling conditionals.
- **Bundle Splitting**: `vite.config.js` isolates `three` into a dedicated `three` manual chunk, while `BugSmasherIntegration` resolves `/bug-smasher-config.json` before lazily importing `@bug-smasher/web-sdk`.
- **WebGL Lifecycle & Resource Disposal**: `SceneManager` handles `webglcontextlost` / `webglcontextrestored` and `ResizeObserver`; `disposeObject3D` deduplicates shared geometries/materials via `Set` tracking.
- **Security & Safe Deserialization**: ESLint forbids `innerHTML` and unsafe eval sinks; `parseAndValidateLayout` enforces a 1 MB UTF-8 cap, 200-item cap, prototype-pollution key rejection, allow-lists, and numeric clamping. Production and preview servers emit strict `default-src 'self'` CSP, `Cross-Origin-Opener-Policy: same-origin`, HSTS, and `X-Frame-Options: DENY`.
