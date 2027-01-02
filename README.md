# 3D Planner — Whole-House 3D Scanning & Parametric Customization Platform

A three-tier interactive whole-house layout, ARCore room scanning, and parametric customization platform built with a **vanilla JavaScript (ES Modules) + Three.js** web planner (`src/`), a **Native Android ARCore Room Scanner** (`android/room-scanner/`), and a stateless **Rust Cloud Run Vision Solver** (`services/room-vision-solver/`).

## Three-Tier Platform Overview

| Tier                            | Path                           | Stack & Role                                                                                                                                                                                                                                                                                                                    |
| :------------------------------ | :----------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Web Whole-House 3D Planner**  | `src/`                         | Vanilla JS (strict JSDoc `checkJs: true`), Three.js, Vite, Firebase Hosting (`three-d-planner-c9d93`). Includes `/downloads` APK sideload handoff and `/.well-known/assetlinks.json`.                                                                                                                                           |
| **Android ARCore Room Scanner** | `android/room-scanner/`        | Kotlin, Jetpack Compose, Material 3, ARCore (`ENVIRONMENTAL_HDR`, Raw Depth + 6-DoF VIO), Credential Manager Google SSO, Firestore offline sync. Debug builds use `applicationIdSuffix = ".debug"` so `com.threedplanner.roomscanner.debug` coexists side-by-side with signed release builds (`com.threedplanner.roomscanner`). |
| **Rust Vision Solver**          | `services/room-vision-solver/` | Stateless `axum` + `nalgebra` + `image` Cloud Run service behind `/api/vision/**`. Performs App Check & Firebase ID token verification, homography + 16-bit depth RANSAC, Planckian AWB + Oklab material sampling, and zero room-photo persistence.                                                                             |

## Key Capabilities (Phases 0–6)

- **Interactive Whole-House 3D Viewport & Responsive Mobile Shell**: Orbit, pan, zoom, camera presets (`Perspective`, `Top-Down`, `From Door`, `From Bookcase`), automatic camera-side wall cutaway, and a responsive mobile shell with a 3-detent bottom sheet and compact selection inspector.
- **Sideload Handoff & Android Auto-Resume**: Dedicated `/downloads` landing page serving signed release APKs via GitHub Releases redirects (`/downloads/files/:file`), `intent://scan` launch links, and Android App Link auto-resume verified via `/.well-known/assetlinks.json`.
- **Google SSO, 3-Role Household RBAC & All-Roles 3D Commenting**: Lazy Firebase Auth (`indexedDBLocalPersistence`) and Cloud Firestore Standard (`us-central1`) powering `Owner` / `Editor` / `Viewer` household roles with verified-email invite claims, immutable audit fields, and spatial 3D comment pins & threaded discussions available to all household roles (`Viewer` remains strictly read-only on design edits).
- **Multi-Floor / Multi-Room 3D Dollhouse & 2D SE(2) Doorway Snapping**: Create, organize, and navigate multiple floors and rooms (`FOCUSED_ROOM`, `FLOOR_DOLLHOUSE`, and `HOUSE_STACK` views) with 2D SE(2) doorway snapping across rooms and deterministic GPU disposal on view transitions.
- **ARCore Floor-Ray Perimeter Capture & 1-Wall Tape Calibration**: Guided AR perimeter capture (`ArPerimeterTracker`) locks the dominant floor plane, intersects camera rays even through occluding furniture, solves closed orthogonal/45° loops (`PerimeterLoopSolver`), reports honest loop-closure drift, and supports 10-second single-wall/doorway tape calibration.
- **De-Lit Seamless Material & Color Sampling**: `material_sampler.rs` estimates Planckian white balance, computes Oklab medoid colors, and synthesizes `<= 64 KB` `256×256` de-lit seamless WebP grain swatches uploaded to Cloud Storage (`houses/{houseId}/swatches/{swatchFile}`) under cross-service Firestore RBAC rules — zero room photos are stored.
- **Whole-House Parametric Furniture & Architectural Customization**: Extensible `FurnitureMeshRegistry` supporting compound-OBB sectionals, casegoods, beds, tables/islands, shelving, and area rugs alongside configurable room dimensions, ceilings, knee-wall slopes, windows, doors, closets, radiators, and wall finishes.
- **Clearance Rules, Accessibility & Dual Theming**: Flags radiator overlaps, sloped ceiling collisions, and door swing obstructions. Supports `System`, `Light`, and `Dark` themes (`public/theme-init.js`), WCAG 2.2 AA contrast/focus/target sizing, zero external CDNs, and keyboard-navigable ARIA tabs.

## Architecture & Documentation

- [Architecture Overview & Diagrams](docs/ARCHITECTURE.md)
- [ADR 0001: Vanilla JS ES Modules + `checkJs`](docs/adr/0001-vanilla-js-checkjs.md)
- [ADR 0002: Android ARCore + Rust Vision Architecture](docs/adr/0002-android-arcore-rust-vision-architecture.md)
- [Deployment & Operations Runbook](docs/RUNBOOK_DEPLOY.md)
- [Cross-Tier Room Vision Schema v1](docs/schemas/room-vision-v1.json)
- [Vendored `@bug-smasher/web-sdk` Provenance](vendor/bug-smasher-web-sdk/PROVENANCE.md)

```text
3d-planner/
├── src/
│   ├── main.js                          # Web composition root
│   ├── domain/                          # Pure domain logic (zero DOM / Three.js / Firebase imports)
│   │   ├── androidHandoffModel.js       # intent://scan & App Link handoff contracts
│   │   ├── clearanceRules.js            # Strategy-based ClearanceEvaluator (OCP)
│   │   ├── commentModel.js              # 3D spatial comment & thread validation
│   │   ├── downloadsModel.js            # /downloads APK manifest & version helpers
│   │   ├── enums.js                     # Frozen enum constants
│   │   ├── furnitureCatalog.js          # Whole-house catalog definitions & validation
│   │   ├── geometryMath.js              # Snapping, rotated/compound OBB, slope & swing math
│   │   ├── houseModel.js                # Multi-floor / RoomModelV2 / wall segment model
│   │   ├── householdModel.js            # 3-role RBAC & invite claim contracts
│   │   ├── layoutSerializer.js          # Strict JSON serialization & import validation
│   │   ├── materialModel.js             # Material finish & WebP swatch metadata validation
│   │   ├── roomClock.js                 # Wall clock domain helpers
│   │   ├── roomConfig.js                # Legacy room defaults, bounds & slider specs
│   │   ├── roomPolygonMath.js           # N-gon area, bounds, clamping & SE(2) transforms
│   │   └── roomScan.js                  # v1/v2 RoomScanBundle validation & RoomModelV2 mapping
│   ├── state/
│   │   ├── houseStore.js                # Multi-floor/room, RBAC & comment state store
│   │   └── plannerStore.js              # Active room state & clearance evaluation store
│   ├── scene/
│   │   ├── floorSceneCoordinator.js     # Focused room, Floor Dollhouse & House Stack views
│   │   ├── materialProvider.js          # Procedural + de-lit WebP swatch material caching
│   │   ├── furnitureMeshRegistry.js     # Parametric whole-house mesh builders (OCP)
│   │   ├── roomBuilder.js               # Walls, ceilings, built-ins, clock & helpers
│   │   ├── scanGhostOverlay.js          # 3D AR scan diff overlay
│   │   ├── dragInteractionController.js # Floor-plane raycast drag & BoxHelper selection
│   │   ├── wallCutawayController.js     # Automatic camera-side wall cutaway
│   │   ├── sceneManager.js              # Renderer, lights, ResizeObserver, context-loss
│   │   ├── cameraController.js          # Preset camera strategy map (OCP)
│   │   ├── textureProvider.js           # Seeded procedural wood, carpet & glass block textures
│   │   └── disposeUtils.js              # Set-deduplicated GPU disposal helper
│   ├── ui/                              # XSS-safe DOM views (createElement / textContent only)
│   ├── integrations/                    # firebaseClient, cloudHouseRepository, roomScanImportClient, bugSmasherBridge, webUpdateController
│   └── styles/                          # tokens.css, base.css, layout.css, components.css, downloads.css, main.css
├── services/room-vision-solver/         # Stateless Rust axum Cloud Run Vision Solver
├── android/room-scanner/                # Native Kotlin + Compose + ARCore Android app
├── docs/schemas/                        # JSON Schema v1 & cross-tier golden fixtures (v1/v2)
├── firestore.rules & storage.rules      # RBAC + <= 64 KB WebP swatch security rules
└── firebase.json                        # Hosting, CSP/COOP headers, redirects & Cloud Run rewrites
```

## Security Practices

- **XSS Prevention**: ESLint forbids `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, and native `alert`/`confirm`/`prompt`. All DOM updates use `createElement`, `textContent`, and `replaceChildren`.
- **Content Security Policy & Transport Headers**: `firebase.json` and `vite.config.js` enforce strict CSP (`default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, `form-action 'none'`), `Cross-Origin-Opener-Policy: same-origin-allow-popups` (for Google SSO popups), HSTS, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and `X-Content-Type-Options: nosniff`.
- **Safe Deserialization & Zero Room-Photo Storage**: JSON imports and scan bundles reject prototype-pollution keys (`__proto__`, `constructor`, `prototype`), enforce byte caps, allow-list enums, and clamp dimensions. Cloud Storage (`storage.rules`) accepts only `<= 64 KB` `image/webp` swatches matching `houses/{houseId}/swatches/{swatchFile}`; room photos are processed in memory and never persisted.
- **Localhost-Only Dev Servers**: Both Vite `server` and `preview` bind to `127.0.0.1` on ports defined in `ports.json`.

## Local Ports (`ports.json`)

Ports are governed by `ports.json` and validated by `scripts/verify-ports.mjs`:

| App         | Role               | Standard Port | AI / E2E Port (`AGENT=1` / `AI_PORT_MODE=1`) | Protocol / Host     | Env Override                          |
| :---------- | :----------------- | :-----------: | :------------------------------------------: | :------------------ | :------------------------------------ |
| `frontend`  | Web Vite SPA       |    `4301`     |                    `4601`                    | `https://127.0.0.1` | `PORT` (proxies `/api` via `BE_PORT`) |
| `visionApi` | Rust Vision Solver |    `5004`     |                    `5004`                    | `http://127.0.0.1`  | `PORT`                                |

## Setup, Development & Hooks

```bash
npm ci
make install-hooks    # Configures core.hooksPath=.githooks (runs verify-ports on pre-commit)
make check-ports      # Verify ports.json has no collisions or range violations
npm run cert:setup    # Generate local mkcert TLS certs in .certs/ (gitignored)
make dev              # Starts https://127.0.0.1:4301 (4601 when AI_PORT_MODE=1 or AGENT=1)
```

Optional local Rust Vision Solver (zero cloud cost):

```bash
cd services/room-vision-solver
ALLOW_UNVERIFIED_LOCAL_DEV=true PORT=5004 cargo run
```

Optional bash completion for `Makefile` targets:

```bash
eval "$(make -s completion)"
```

## Bug Smasher Integration

The app integrates the vendored `@bug-smasher/web-sdk` widget (`vendor/bug-smasher-web-sdk/`) via dynamic import (`src/integrations/bugSmasherBridge.js`) with a Three.js `CanvasObjectProvider` so bugs can be filed against the live 3D canvas or individual furniture meshes (`Alt+Shift+B`).

1. Copy `bug-smasher-config.example.json` values into `.env.local` (gitignored) using `BUG_SMASHER_*` variables (`BUG_SMASHER_ENABLED`, `BUG_SMASHER_ENDPOINT`, `BUG_SMASHER_PROJECT_ID`, `BUG_SMASHER_INGEST_KEY`).
2. Run `npm run config:bug-smasher` (`make config-bug-smasher`) to generate `public/bug-smasher-config.json` (gitignored, mode `0600`).
3. During `npm run deploy` / `npm run deploy:preview`, `scripts/write-bug-smasher-config.mjs` writes directly to `dist/bug-smasher-config.json` without overwriting local `public/bug-smasher-config.json`.

## Verification Commands

```bash
make check                                      # verify-ports + lint + typecheck + test + format-check + audit + build
AGENT=1 npm run test:e2e                        # Headless Playwright + axe WCAG 2.2 AA suite on AI port (4601)
cd services/room-vision-solver && cargo test    # Rust unit & golden contract tests
cd android/room-scanner && ./gradlew testDebugUnitTest lintDebug  # Android JVM unit tests & lint
```

See [docs/RUNBOOK_DEPLOY.md](docs/RUNBOOK_DEPLOY.md) for deployment, signing, smoke checks, and rollback procedures.
