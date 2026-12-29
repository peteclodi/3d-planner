# ADR 0002: Native Android ARCore Room Scanner + Rust Cloud Run Vision Solver + Web 3D Planner Triad

- **Status:** Accepted
- **Date:** 2026-12-28
- **Supersedes / Extends:** Extends [ADR 0001](./0001-vanilla-js-checkjs.md) (keeps the web app lightweight in vanilla JS ES Modules + `checkJs`)

## Context

`3d-planner` enables interactive 3D bedroom layout planning and clearance checking in a static browser SPA. Capturing accurate architectural measurements from a real room (baseboards, doors, casing trim, windows, glass-block windows, recessed bookcases, and later 3D furniture) requires high-fidelity spatial sensors, calibrated camera intrinsics, and heavy projective geometry / computer-vision math.

Mobile browsers impose severe limitations: iOS Safari does not expose WebXR depth or LiDAR APIs, and browser-side photo capture lacks synchronized millimeter depth maps and hardware-calibrated `Camera2` intrinsics. Meanwhile, adding heavyweight CV/ML runtimes directly into the static web SPA would violate ADR 0001's minimal-bundle goal and widen browser `Permissions-Policy`.

## Decision

Split the room-scanning capability into a **3-tier triad**:

1. **Native Android ARCore Companion Scanner (`android/room-scanner/`)**:
   - Built in Kotlin + Jetpack Compose (Material 3) + ARCore (`RAW_DEPTH_ONLY`, `PlaneFindingMode.HORIZONTAL_AND_VERTICAL`, `CameraIntrinsics`, 6-DoF VIO `Pose`) + Filament/SceneView 60 FPS AR HUD.
   - Verified target hardware: **Pixel 10a** and **Pixel 7 Pro** (both ARCore certified with Depth API & Raw Depth API via Depth-from-Motion). Includes a **DfM Parallax Warmup Gate** prompting a brief lateral sweep until wall Raw Depth confidence (`C >= 128`) reaches `>= 60%`.
   - Attests API traffic with **Firebase App Check (Play Integrity)**.
2. **Stateless Rust Cloud Run Vision Solver (`services/room-vision-solver/`)**:
   - Exposes `/api/vision/healthz`, `/api/vision/v1/solve-wall`, and ephemeral geometry-only `/api/vision/v1/handoff` endpoints behind a same-origin Firebase Hosting rewrite (`/api/vision/**` → Cloud Run `room-vision-solver`, `us-central1`, `min-instances: 0`).
   - Performs perimeter-constrained Hartley-DLT + Levenberg-Marquardt homography, 16-bit Raw Depth wall-plane RANSAC fitting and residual map $\Delta z(x, y)$ fusion at `10 px/in`, and combined RGB Sobel + $\Delta z$ sub-pixel edge snapping.
   - Implements a pluggable `FeatureDetector` trait: always-available deterministic `EdgeDepthDetector` ($0, zero egress) plus optional runtime-configurable `GeminiVisionDetector` (`GEMINI_MODEL`, defaulting to `gemini-3-flash-preview` with `media_resolution: "high"` and `thinking_level: "minimal"`, swappable to `gemini-3.1-flash-lite`, `gemini-robotics-er-2-preview`, or `gemini-2.5-flash`).
3. **Web `3d-planner` SPA (`src/`)**:
   - Remains a lean, camera-free (`Permissions-Policy: camera=()`), strict-CSP (`connect-src 'self'`) placement and manual-editing tool.
   - Imports solved geometry via either a **6-character ephemeral handoff code** (15-min TTL, geometry JSON only, zero photos stored) or offline `.json` file upload, validates/clamps in `src/domain/roomScan.js`, previews non-destructively in Three.js via `src/scene/scanGhostOverlay.js`, and commits accepted changes to `PlannerStore`.

## Privacy & Security Invariants

- **Zero Photo Persistence**: Uploaded RGB images and 16-bit Raw Depth buffers are decoded strictly in memory, stripped of all EXIF/XMP/IPTC/GPS metadata immediately, and dropped upon response completion. No GCS buckets, disk temp files, or image logging.
- **Upload & Abuse Defenses**: Firebase App Check JWT verification (RS256 against Google JWKS), sliding-window IP rate limiting, 10 MB RGB / 4 MB depth payload caps, 16 MP decompression-bomb guard, and strict magic-byte validation.
- **Same-Origin Web Proxy**: Firebase Hosting rewrites `/api/vision/**` to Cloud Run so `Content-Security-Policy` stays `connect-src 'self'` with zero CORS wildcard exposure.

## Alternatives Considered

1. **Browser-Only Photo Capture / WebXR**: Rejected for v1 because iOS Safari lacks WebXR Depth/LiDAR and mobile Chrome WebXR cannot match native ARCore `RAW_DEPTH_ONLY` + `Camera2` intrinsics + 60 FPS Filament AR HUD.
2. **Python / FastAPI / OpenCV on Cloud Run**: Rejected due to 600 MB–2 GB container images, 2–5 s cold starts, GIL contention, and C/C++ memory-safety exposure on untrusted image uploads.
3. **Client-Side WASM Solver**: Deferred; useful later if sharing pure math crates, but poor primary fit for heavy depth/CV + App Check + optional Gemini Vision orchestration.

## Consequences

- **Positive**: Sub-inch Tier A accuracy (±0.25"–1.0") even on low-contrast white-on-white trim via Raw Depth $\Delta z$ fusion; `$0/month` idle Cloud Run cost; zero impact on web bundle size or web `Permissions-Policy`.
- **Trade-offs**: Introduces Rust (`services/room-vision-solver/`) and Android/Gradle (`android/room-scanner/`) toolchains into the repository, mitigated by strict path-scoped CI/CD filters in `.github/workflows/ci.yml` and `.github/workflows/deploy.yml`.
