# Phase 2 Holistic 8-Persona Audit — `3d-planner`

> **Audit Date:** 2026-12-27  
> **Repository:** `3d-planner`  
> **Scope:** Full empirical inspection across architecture, frontend/3D/WCAG 2.2 AA, backend boundary, CI/CD & port governance, QA/testing, dual-environment Bug Smasher triage, SecOps/supply-chain, and documentation.

---

## Remediation Status Summary (Waves 1–4 Complete)

All **24 findings (`AUD-001` through `AUD-024`)** from this audit have been remediated across four sequential PR waves targeting `main`, plus downstream sync of the Zod-free `@bug-smasher/web-sdk` (`151 KB` bundle):

| Wave                       | Scope                                      | Status       | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| :------------------------- | :----------------------------------------- | :----------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Wave 1 (P1)**            | `AUD-001`, `AUD-002`, `AUD-003`, `AUD-007` | **Complete** | Added `.github/workflows/ci.yml` (PR `verify` + OIDC/WIF `deploy-dev`), fixed `/` & HTML `Cache-Control: no-store` (`firebase.json`), upgraded `vitest` to `^5.1.2` (`0` audit advisories), split `three` manualChunk & lazy `@bug-smasher/web-sdk` dynamic import.                                                                                                                                                                                                                                                                                                                                                                                |
| **Wave 2 (P1)**            | `AUD-004`, `AUD-005`, `AUD-006`, `AUD-008` | **Complete** | Added keyboard/single-pointer X/Z inputs, nudge buttons, and Placed Items list (SC 2.5.7); fixed WCAG AA glass contrast + added `contrastTokens.test.js`; added compact drawer `inert` + focus trap (`focusTrap.js`); added `ResizeObserver`, WebGL context-loss recovery, `BoxHelper` disposal, and top-level `destroy()`.                                                                                                                                                                                                                                                                                                                        |
| **Wave 3 (P2)**            | `AUD-009` – `AUD-019`                      | **Complete** | Added COOP `same-origin`, Playwright + `@axe-core/playwright` E2E on AI port `4601`, UI/scene Vitest suites + coverage/JSON scripts, CSS Grid desktop layout fix, `>= 24px` range targets, `System`/`Light`/`Dark` dual theming + `public/theme-init.js`, `normalizeRoomConfigInvariants` + `ClosetDoorSwingClearanceRule`, `RoomBuilder` split + `Set` disposal, dynamic `ports.json` in `vite.config.js` + popover fallback, `--out dist/bug-smasher-config.json` + `Makefile` targets (`verify-ports`, `audit`, `smoke`).                                                                                                                       |
| **Wave 4 (P3 + SDK Sync)** | `AUD-020` – `AUD-024`, SDK `151 KB` sync   | **Complete** | Synced Zod-free `@bug-smasher/web-sdk` (`151 KB`) and re-enabled axe scanning of `bug-smasher-widget`; increased `.selection-bar` bottom offset clearance (`5rem`) to prevent `bottom_left` trigger overlap (`AUD-020`); added `vendor/bug-smasher-web-sdk/PROVENANCE.md` with SHA-256 + `adoptedStyleSheets` CSP note (`AUD-021`); updated `README.md` & added `docs/ARCHITECTURE.md`, `docs/adr/0001-vanilla-js-checkjs.md`, `docs/RUNBOOK_DEPLOY.md` (`AUD-022`); tokenized `--color-badge-text`, dynamic `<title>` & export filename, and Help/Shortcuts popover (`AUD-023`); updated `computeDoorSwingGeometry` to `WallIdValue` (`AUD-024`). |

**Remaining External / Manual Configuration Notes:**

- **`AUD-001` (CI OIDC/WIF Deploy Variables):** `.github/workflows/ci.yml`'s `deploy-dev` job is gated on repository variables `GCP_WORKLOAD_IDENTITY_PROVIDER` and `GCP_DEPLOY_SERVICE_ACCOUNT` being populated in GitHub repository settings.
- **`AUD-010` (Bug Smasher Project `allowedOrigins` & `captureWasm`):** Project-level `allowedOrigins` allow-lists (`https://127.0.0.1:4301`, `https://127.0.0.1:4601`, `https://three-d-planner-c9d93.web.app`, removing stale `4200`/`4300`/`4600`/`5173`/`4173`) and `captureWasm: false` are server-side project settings managed in the Bug Smasher Admin UI for both local (`proj_93e2455f9a694f65`) and hosted (`proj_c7247251adbc46b4`) projects.

---

## 1. Executive Scorecard

### Project Metadata

| Field                      | Empirical Value                                                                                                                                                                                                                                                                                                |
| :------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Stack & Major Versions** | Vanilla JavaScript (ES Modules, JSDoc + `tsc --noEmit` `checkJs: true`, `strict: true`), Vanilla CSS, `three` `0.174.0`, `vite` `6.4.6`, `vitest` `3.2.7`, `typescript` `5.9.3`, `eslint` `9.39.5`, `stylelint` `16.26.1`, `prettier` `3.10.3`, vendored `@bug-smasher/web-sdk` `0.1.0`                        |
| **Codebase Footprint**     | 37 source/style/test/HTML files, **7,900 lines** (`wc -l`, excluding `vendor/` and `node_modules/`)                                                                                                                                                                                                            |
| **Production Bundle**      | `dist/index.html` (`11,563 B`), `dist/assets/index-Bu_Hva7M.css` (`15,680 B` / `3,624 B` gzip), `dist/assets/index-Ct3OsgAI.js` (**`1,094,021 B`** / `276,018 B` gzip)                                                                                                                                         |
| **Ports (`ports.json`)**   | `frontend`: normal **`4301`** (`https://127.0.0.1:4301`), AI **`4601`** (`https://127.0.0.1:4601`); `envVar: PORT`, `backendEnvVar: BE_PORT`                                                                                                                                                                   |
| **Deploy Target**          | Firebase Hosting project `three-d-planner-c9d93` (`https://three-d-planner-c9d93.web.app`) — **live HTTP/2 200** verified                                                                                                                                                                                      |
| **Git Status & Branch**    | Single branch `main` tracking `origin/main` at `64b7e7d`; `core.hooksPath = .githooks`; **4 uncommitted modified files** (`README.md`, `src/domain/roomConfig.js`, `src/state/plannerStore.js`, `src/ui/contextMenuView.js`)                                                                                   |
| **Verification Health**    | `npm run lint` ✅ · `npm run typecheck` ✅ · `npm run test` ✅ (`7` files, `41/41` passed, `2.41s`) · `npm run format:check` ✅ · `node scripts/verify-ports.mjs` ✅ (`17` apps, `9` repos, `30` unique ports) · `npm audit --omit=dev` ✅ (`0` vulns) · `npm audit` (devDeps) ⚠️ (`2` critical, `1` moderate) |

### Persona Grades & Finding Counts

| Persona               | Grade               |  P0   |  P1   |   P2   |  P3   | 1-Line Verdict                                                                                                                                                                      |
| :-------------------- | :------------------ | :---: | :---: | :----: | :---: | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `staff-engineer`      | **Needs Attention** |   0   |   0   |   2    |   1   | Clean hexagonal separation and OCP registries, but oversized `roomBuilder.js` (784 LOC), ad-hoc cross-field invariants, and dirty `main` tree.                                      |
| `fe-engineer`         | **Action Required** |   0   |   5   |   4    |   1   | Strong XSS-free DOM and responsive drawers, but fails WCAG 2.2 AA contrast/dragging/focus-trap, lacks WebGL context-loss handling, and ships a 1.09 MB single JS chunk.             |
| `be-engineer`         | **N/A**             |   0   |   0   |   0    |   0   | Pure static client-side SPA on Firebase Hosting with no API, SSR, MCP, database, or Rust/WASM backend.                                                                              |
| `ci-engineer`         | **Action Required** |   0   |   2   |   1    |   0   | Good `Makefile`, `.githooks`, and `ports.json` gates, but zero GitHub Actions CI/CD workflows and live `/` serves `cache-control: max-age=3600` instead of `no-store`.              |
| `qa-engineer`         | **Needs Attention** |   0   |   0   |   2    |   0   | Fast, strictly typed Vitest domain suite (41/41), but zero Playwright/axe E2E tests and zero tests for UI views or 7 of 8 scene modules.                                            |
| `bug-triage-engineer` | **Needs Attention** |   0   |   0   |   1    |   1   | Clean Bug Smasher SDK + 3D picker integration with `0` open bugs across both envs, but local `allowedOrigins` lacks `4301`/`4601` and widget corner can collide with selection bar. |
| `secops-engineer`     | **Needs Attention** |   0   |   1   |   1    |   1   | Exemplary XSS/deserialization controls, CSP, HSTS, and 0 prod CVEs, but `npm audit` flags critical devDep advisories (`tinypool`/`vitest`) and COOP header is missing.              |
| `tech-writer`         | **Needs Attention** |   0   |   0   |   0    |   1   | Accurate, concise `README.md` overall, but `0600` ingest-key framing is misleading, `Makefile`/`ports.json`/`.githooks` are undocumented, and `docs/` (ADRs/runbooks) is absent.    |
| **Total**             | —                   | **0** | **8** | **11** | **5** | **24 actionable findings (`0 P0`, `8 P1`, `11 P2`, `5 P3`).**                                                                                                                       |

---

## 2. Per-Persona Assessment Sections

### `staff-engineer` — **Needs Attention**

- **Architecture & Boundaries (Strengths):** Clear layered design with explicit DI in `src/main.js:33-213`:
  - `src/domain/` (`clearanceRules.js`, `enums.js`, `furnitureCatalog.js`, `geometryMath.js`, `layoutSerializer.js`, `roomConfig.js`) has zero DOM or Three.js imports.
  - `src/state/plannerStore.js` is a pure event-driven store independent of DOM/Three.js.
  - `src/scene/` isolates Three.js rendering, raycasting, procedural textures, and disposal.
  - `src/ui/` isolates DOM views with zero `innerHTML`.
  - `src/integrations/bugSmasherBridge.js` isolates the vendored `@bug-smasher/web-sdk`.
  - Open/Closed strategy maps are used consistently in `ClearanceEvaluator` (`src/domain/clearanceRules.js:76-119`), `FurnitureMeshRegistry` (`src/scene/furnitureMeshRegistry.js:337-382`), and `CameraController` (`src/scene/cameraController.js:49-92`).
  - Zero `TODO`/`FIXME`/`HACK`/`@ts-ignore`/`eslint-disable`/`stylelint-disable` suppressions across `src/`, `tests/`, and `scripts/`.
- **Architectural & Domain Risks:**
  - **Module bloat / god files:** `src/scene/roomBuilder.js` is **784 lines** handling floor, grid, 4 walls, radiator, blinds, glass block, closet, bookcase, books, scalloped trim, ceiling, swing arcs, and dimension anchors; `src/state/plannerStore.js` is 551 lines; `src/ui/contextMenuView.js` is 470 lines.
  - **Scattered cross-field geometric invariants:** `createRoomConfig` (`src/domain/roomConfig.js:295-328`) clamps each field independently, leaving cross-field constraints (`kneeWallH <= ceilingH`, `slopeRun <= width - 4`, `closetHeight <= kneeWallH - 2`, `winSill + winHeight <= ceilingH`) to be clamped ad-hoc inside `src/domain/geometryMath.js:55-64` and `src/scene/roomBuilder.js:158-159,595`.
  - **Missing clearance rule & conservative arc check:** Closet door swings are rendered with a yellow arc (`src/scene/roomBuilder.js:244-252`), yet `DEFAULT_CLEARANCE_RULES` (`src/domain/clearanceRules.js:65-69`) only evaluates `ENTRY_DOOR_SWING` (and approximates the quarter-circle arc as a rectangle, which can false-positive at the far corner).
  - **Bundle & integration coupling:** `src/main.js:3` statically imports `BugSmasherIntegration`, pulling all `552 KB` of vendored `@bug-smasher/web-sdk` into the initial entry bundle even when unconfigured/dormant.
  - **Dirty working tree & branch model:** 4 uncommitted refactor files exist on single-branch `main` (`README.md`, `src/domain/roomConfig.js`, `src/state/plannerStore.js`, `src/ui/contextMenuView.js`). The `wallColorKeyFor()` extraction is clean and eliminates duplication; `ROOM_CONFIG_BOUNDS` spreading fixes bound drift. Also note minor JSDoc string-union `'east' | 'west'` in `src/domain/geometryMath.js:126` instead of `WallIdValue`.

### `fe-engineer` — **Action Required**

- **Framework & 3D Bridge:** Vanilla JS (ES Modules) + Three.js `0.174.0` + Vite `6.4.6` (no Angular/React/WASM). Procedural seeded `CanvasTexture`s (`src/scene/textureProvider.js:1-255`), `devicePixelRatio` capped at `2` (`src/scene/sceneManager.js:25`), `prefers-reduced-motion: reduce` honored (`src/styles/base.css:79-85`), `100dvh` and `env(safe-area-inset-*)` used properly.
- **WCAG 2.2 AA Audit:**
  - **Contrast (SC 1.4.3 — FAIL):** Empirical luminance calculation against `--color-glass` (`rgb(20 22 28 / 80%)`) composited over the bright south drywall (`#f1ede6`) shows `--color-text-subtle: #9ca3af` drops to **`3.96:1`** (< `4.5:1` AA threshold for normal text). Used on `.sidebar-footer` (`src/styles/layout.css:113-118`), `.catalog-card-dims` (`src/styles/components.css:217-220`), and `.context-menu-header` (`src/styles/components.css:442-449`). Other tokens pass solidly on dark glass (`--color-text`: `16.43:1`, `--color-text-muted`: `12.27:1` / `6.82:1` over white wall, `--color-accent-text`: `9.23:1`, `--color-warning-text`: `12.03:1`, `--color-danger-text`: `10.42:1`, `--color-info-text`: `13.45:1`).
  - **Dragging Alternatives (SC 2.5.7 — FAIL):** Moving furniture on the floor plane (`src/scene/dragInteractionController.js:132-160`) has **no single-pointer or keyboard alternative**. `SelectionBarView` (`src/ui/selectionBarView.js:1-98`) provides W/D/H/Angle/Color only — no X/Z numeric inputs, no directional nudge buttons, and no DOM list of placed furniture items to select/manipulate via keyboard.
  - **Modal Focus Management (SC 2.4.3 / SC 2.4.11 — FAIL):** On compact viewports (`<= 1024px`), `HeaderView` sets `role="dialog"` and `aria-modal="true"` on `#sidebar` (`src/ui/headerView.js:50-75`), but never sets `inert` on `<main>`, `<header>`, or `#selected-floating`, never traps Tab inside the dialog, and never moves focus into the drawer on open.
  - **Focus Not Obscured (SC 2.4.11 — WARN):** On intermediate desktop widths (`1025px–1200px`), `.top-bar` (`flex-wrap: wrap`, `src/styles/layout.css:24-35`) can wrap to two rows while `.sidebar` stays pinned at `top: 5rem` (`src/styles/layout.css:93-102`), overlapping top tabs/controls.
  - **Target Size (SC 2.5.8 — WARN):** `.btn` (`30px` min height) and `.btn-compact` (`26px × 26px`) pass `>= 24×24px`, and `.toggle-row` wraps checkboxes at `24px`. However, `.range-input` height is only **`0.375rem` (`6px`)** on desktop (`src/styles/components.css:291-297`) and `0.5rem` (`8px`) on `pointer: coarse` (`src/styles/components.css:559-561`). `.catalog-card-dims` and `.field-label` use `0.625rem` (`10px`) text.
  - **Consistent Help (SC 3.2.6 — GAP):** Only a static footer hint (`Drag: Move / Orbit • Right-click or Long-press: Menu`) appears inside `#sidebar`; no persistent Help/Shortcuts trigger exists across states.
  - **Accessible Authentication (SC 3.3.8):** N/A (app has no authentication).
- **Design Tokens & Dual Theming:** Dark-only palette in `src/styles/tokens.css:1-41`. Missing `color-scheme: dark` (causes native `<select>` popups/inputs to mismatch on light OSes) and missing `System` (`prefers-color-scheme`) / `Light` / `Dark` theme switching with pre-paint init. Several hardcoded hex/rgb values remain in `src/styles/components.css` (`#fff`, `#e5e7eb`, `#f9fafb`, `#f472b6`, `#fcd34d`).
- **WebGL Lifecycle & Memory:**
  - `src/scene/sceneManager.js:24-66` lacks `webglcontextlost` / `webglcontextrestored` handlers and omits `ResizeObserver` despite its JSDoc stating it owns one.
  - `src/scene/dragInteractionController.js:75-78` creates an anonymous `new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1))` for `BoxHelper` whose geometry/material are never disposed in `destroy()` (`src/scene/dragInteractionController.js:313-325`).
  - `src/main.js` exposes no top-level `destroy()` teardown wiring for `sceneManager`, `dragController`, `bugSmasher`, `textureProvider`, or UI views.
- **Core Web Vitals / Bundle Budgets:** Single JS bundle `dist/assets/index-Ct3OsgAI.js` is **`1,094,021 B` raw (`276,018 B` gzip)**, exceeding Vite's 500 KB warning threshold because both `three` and vendored `@bug-smasher/web-sdk` (`552 KB`) are eagerly imported in `src/integrations/bugSmasherBridge.js:1-11`. No `manualChunks` or dynamic import exists in `vite.config.js`.
- **Dev Proxy & Port Hygiene:** `vite.config.js:6-7` respects `PORT`, `BE_PORT`, `AI_PORT_MODE`, and `AGENT=1`, and cleanly wires optional `/api` proxy and `connect-src` when `BE_PORT` is set — however, fallback ports `4601` / `4301` are hardcoded instead of loaded from `ports.json`.
- **Additional UI Bugs:** `src/ui/contextMenuView.js:154-169` guards implicit popover anchoring using `CSS.supports('anchor-name: --a')`, which can misdetect browsers that lack `showPopover({ source })` implicit anchoring, risking placement at `(0, 0)`, and `close()` doesn't restore focus to the trigger. `src/ui/headerView.js:158` hardcodes `bedroom-layout-9x14.json` and `index.html:6` hardcodes `(9' × 14')` regardless of resized room dimensions.

### `be-engineer` — **N/A**

- **Boundary Observation:** `3d-planner` is a pure client-side static SPA built with Vite and deployed to Firebase Hosting (`three-d-planner-c9d93`). It contains **no** Fastify/NestJS/Express API, SSR server, MCP server, database/Firestore/GCS/Prisma/SQLite persistence, BFF session auth, or Rust/WASM crate.
- **Integration Readiness:** `vite.config.js:8-13,121-129` already supports dynamic `BE_PORT` injection for `/api` dev proxying and CSP `connect-src` extension, and `scripts/write-bug-smasher-config.mjs:94-105` supports `BE_PORT` endpoint rewriting when targeting a local Bug Smasher server (`127.0.0.1` / `localhost`).

### `ci-engineer` — **Action Required**

- **GitHub Actions & Automated CI/CD (FAIL):** There is **no `.github/` directory and zero GitHub Actions workflows**. No automated PR checks run `lint`, `typecheck`, `test`, `format:check`, `verify-ports`, `npm audit`, or `build`, and no keyless OIDC/WIF Firebase Hosting deploy workflow exists. Deployments currently rely solely on manual local CLI execution (`package.json:10-11`).
- **Firebase Hosting Cache-Control Defect (FAIL):** While `firebase.json:53-59` sets `Cache-Control: no-cache, no-store, must-revalidate` on `source: "/index.html"`, live HTTP headers from `https://three-d-planner-c9d93.web.app/` return **`cache-control: max-age=3600`**. With `cleanUrls: true`, requests to `/` bypass the `/index.html` rule and can serve stale HTML referencing removed hashed bundles for up to 1 hour. (By contrast, live `/bug-smasher-config.json` correctly returns `cache-control: no-cache, no-store, must-revalidate`.)
- **Deploy Script Side Effect:** `package.json:10-11` runs `BUG_SMASHER_ENVIRONMENT=production npm run config:bug-smasher` before `vite build`, which **overwrites the developer's local `public/bug-smasher-config.json`** in-place (`scripts/write-bug-smasher-config.mjs:8,119-128`).
- **Makefile, Hooks & Port Governance (Strengths & Minor Gaps):**
  - `Makefile` includes `.PHONY`, `help`, `list-targets`, bash `completion`, `check-ports`, `install-hooks`, `check`, `deploy`, `deploy-preview`, and `clean`; `make -n check` verified cleanly.
  - Native `.githooks/pre-commit` is executable (`-rwxr-xr-x`), runs `node scripts/verify-ports.mjs`, and `git config core.hooksPath` is set to `.githooks`.
  - `ports.json` and `scripts/verify-ports.mjs` enforce FE `4300–4399` (AI `4600–4699`) and other standard bands across 9 repos (`17` apps, `30` unique ports — **PASS**). Note: Makefile uses `check-ports` rather than `verify-ports`, and lacks `audit` and post-deploy `smoke` targets.
- **Dockerfiles:** N/A (static Firebase Hosting SPA, no container runtime).

### `qa-engineer` — **Needs Attention**

- **Unit & Integration Tests (Strengths):** 7 Vitest suites (`tests/*.test.js`), **41/41 tests passing** in `2.41s`, strictly typechecked by `tsc --noEmit` (`allowJs: true, checkJs: true, strict: true`). Zero `any` casts, zero skipped assertions, zero `waitForTimeout` sleeps. Good coverage of `geometryMath` (8), `roomConfig` (5), `clearanceRules` (5), `layoutSerializer` (6), `plannerStore` (6), `cameraController` (2), and `bugSmasherBridge` (9).
- **Coverage Gaps:**
  - **0 / 7 UI views tested:** `contextMenuView`, `dimensionLabelsView`, `domUtils`, `headerView`, `selectionBarView`, `sidebarView`, `warningBannerView`.
  - **7 / 8 scene modules untested:** `disposeUtils`, `dragInteractionController`, `furnitureMeshRegistry`, `roomBuilder`, `sceneManager`, `textureProvider`, `wallCutawayController`.
  - **`furnitureCatalog.js`** has no dedicated unit test file.
  - No coverage provider (`@vitest/coverage-v8`), coverage thresholds, or `--reporter=json` CI script in `package.json:20-21`.
- **Headless Playwright E2E & Accessibility:** **Absent.** No `playwright.config.*`, no `tests/e2e/` specs, and no automated axe/WCAG 2.2 AA check (with `color-contrast` enabled) exercising `390px`, `768px`, and `1280px+` viewports on `AGENT=1` AI port `4601`. Note: `bug_a6097d4b0f7f4fe7` (mobile/tablet responsiveness) and `bug_edd328dd5fc94559` (context menu) have no E2E regression tests protecting them.
- **Storybook:** N/A for a compact vanilla JS + Three.js single-app repo (no component library or Storybook config).
- **Post-Deploy Smoke Checks:** No automated smoke script probing `https://three-d-planner-c9d93.web.app/` status, headers, bundle parity, or console cleanliness after deploy.

### `bug-triage-engineer` — **Needs Attention**

- **SDK & 3D Object Provider Integration:** Vendored `@bug-smasher/web-sdk` `0.1.0` (`vendor/bug-smasher-web-sdk/`) is cleanly wrapped by `src/integrations/bugSmasherBridge.js:1-409`, exposing `createThreeFurnitureObjectProvider` for hit-testing and marquee selection of live Three.js furniture meshes. Configured with `BugPlatform.Web`, `AppParadigm.WebHybridDataApp`, `captureConsole: true`, `captureNetwork: true`, `captureWasm: false`, `captureComputedCss: true`. Fails closed silently when config is missing/offline.
- **Dual-Environment MCP Findings (scoped to `3d-planner`, zero tokens logged):**
  - **Hosted `bug-smasher`** (`proj_c7247251adbc46b4`, slug `3d-planner`): **4 total, 0 open, 4 resolved**:
    - `[hosted:bug_a6097d4b0f7f4fe7]` — _"Need responsiveness for mobile and tablet"_ (`bug`, `widget`, `severity: medium`, `priority: p3`, `status: resolved`, `tags: responsive, mobile, tablet, fixed`, `1` artifact, `2026-12-26T23:30:40.405Z`)
    - `[hosted:bug_6a941de3a8dc477d]` — _"Add to firebase"_ (`feature`, `admin_app`, `severity: high`, `priority: p2`, `status: resolved`, `tags: firebase, hosting, deployed`, `0` artifacts, `2026-12-26T21:08:32.898Z`)
    - `[hosted:bug_edd328dd5fc94559]` — _"Items should provide a right click menu with common togglable settings"_ (`bug`, `widget`, `severity: medium`, `priority: p3`, `status: resolved`, `tags: context-menu, ux, fixed`, `1` artifact, `2026-12-26T09:41:19.276Z`)
    - `[hosted:bug_a96689f7f85441b5]` — _"Door swing should be configurable"_ (`bug`, `widget`, `severity: medium`, `priority: p3`, `status: resolved`, `tags: doors, fixed`, `1` artifact, `2026-12-26T09:39:40.346Z`)
  - **Local `bug-smasher-local`** (reachable, `proj_93e2455f9a694f65`, slug `3d-planner`): **0 total, 0 open**.
- **Configuration & UX Drift:**
  - **`allowedOrigins` mismatch:** `bug-smasher-local` (`proj_93e2455f9a694f65`) omits `3d-planner`'s canonical `ports.json` origins (`https://127.0.0.1:4301`, `https://localhost:4301`, `https://127.0.0.1:4601`, `https://localhost:4601`) and still lists stale `4200`/`4300`/`4600`/`5173`/`4173`. Hosted `bug-smasher` (`proj_c7247251adbc46b4`) includes `4301`/`4601` but still retains stale `http://` and `https://` `5173`/`4173` origins.
  - **`captureWasm` config drift:** `bug-smasher-local` has `widgetConfig.captureWasm: true` while hosted has `false` (app uses no WASM).
  - **Widget placement overlap:** Default `corner: WidgetCorner.BottomLeft` (`src/integrations/bugSmasherBridge.js:116`) shares the bottom-left screen zone with `.selection-bar` (`src/styles/layout.css:123-131,224-231`) when a furniture item is selected.
  - **Local runtime config status:** `public/bug-smasher-config.json` and `dist/bug-smasher-config.json` both exist (mode `0600`, gitignored), targeting `https://bug-smasher-ce9fb.web.app`, `projectId: proj_c7247251adbc46b4`, `environment: development`, with an ingest key present (key value intentionally never read or logged).

### `secops-engineer` — **Needs Attention**

- **Threat Surface & Strengths:**
  - Static client-side SPA with zero auth/sessions/cookies/backend APIs/Firestore/GCS rules.
  - **XSS & DOM Safety:** ESLint forbids `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `new Function`, and `alert` (`eslint.config.js:34-61`). Zero unsafe sinks in `src/`. Vendored SDK scan confirms `hasInnerHTML: false`, `hasOuterHTML: false`, `hasEval: false`, `hasNewFunc: false`, `hasLocalStorage: false`, `hasSessionStorage: false`.
  - **Deserialization Safety:** `parseAndValidateLayout` (`src/domain/layoutSerializer.js:117-167`) enforces a 1 MB UTF-8 cap, 200-item cap, prototype-pollution reviver (`__proto__`, `constructor`, `prototype`), furniture-type & config-key allow-lists, strict hex regex, and clamping.
  - **HTTP Security Headers (Live Verified):** `https://three-d-planner-c9d93.web.app/` returns:
    - `content-security-policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https://bug-smasher-ce9fb.web.app https://storage.googleapis.com; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'none'`
    - `strict-transport-security: max-age=31556926; includeSubDomains; preload`
    - `x-content-type-options: nosniff` · `x-frame-options: DENY` · `referrer-policy: no-referrer` · `permissions-policy: camera=(), microphone=(), geolocation=()`
  - **Secret & Path Hygiene:** Zero secrets/keys matched in tracked files. Zero machine-local `/home/` or `C:\` paths found in code/configs. Zero stale hardcoded dev ports in source.
  - **Production Dependencies:** `npm audit --omit=dev` reports **0 vulnerabilities**.
- **Security Findings:**
  - **Critical devDependency advisories (`npm audit`):** `3` total advisories — `tinypool <=2.1.1` (**critical**), `vitest 0.0.95–4.1.10` (**critical**), `@vitest/mocker <=4.1.11` (**moderate**). Fix requires SemVer-major upgrade to `vitest@5.1.2`.
  - **Missing `Cross-Origin-Opener-Policy`:** Neither `firebase.json:14-42` (nor live response) nor `vite.config.js:55-60` emits `Cross-Origin-Opener-Policy: same-origin`.
  - **Over-broad Bug Smasher `allowedOrigins`:** Legacy `http://` and stale port origins (`4200`/`4300`/`4600`/`5173`/`4173`) broaden CORS/ingest exposure across both projects.
  - **Vendored SDK provenance & CSP fallback:** `vendor/bug-smasher-web-sdk/bug-smasher-web-sdk.mjs` (`552 KB`) is committed as an opaque minified bundle without a checksum/provenance record, excluded from ESLint/Prettier. Additionally, it contains a `createElement("style")` fallback for browsers lacking `adoptedStyleSheets` — that fallback is blocked by `style-src 'self'` (modern Chromium uses `adoptedStyleSheets` and works cleanly).
  - **BFF HttpOnly cookies / RBAC / Firestore & GCS rules:** N/A (no auth or Firebase backend rules in this repo).

### `tech-writer` — **Needs Attention**

- **Doc-to-Code Accuracy:** `README.md` accurately lists the stack, file tree (including `contextMenuView.js` in the uncommitted diff), security practices, Firebase Hosting URL, and npm scripts.
- **Drift & Missing Documentation:**
  - **Misleading `0600` claim (`README.md:78`):** States `public/bug-smasher-config.json (gitignored, mode 0600)` without explaining that this file is copied into `dist/` and **served publicly to browsers** — security relies on Bug Smasher's write-only ingest scoping and `allowedOrigins`, not local filesystem mode `0600`.
  - **Missing workflow/port governance docs (`README.md:61-104`):** Omits `Makefile` targets (`make check`, `make check-ports`, `make install-hooks`, `make completion`), `ports.json` (`4301` normal / `4601` AI, `AGENT=1`, `AI_PORT_MODE`), `scripts/verify-ports.mjs`, and `.githooks/pre-commit`. Note also that committed `HEAD` still cites port `5173` (fixed in uncommitted `README.md` diff).
  - **No `docs/` directory:** Zero ADRs (e.g., vanilla JS + `checkJs`, vendored SDK, dark-glass tokens), zero Mermaid architecture diagram, and zero Firebase Hosting deploy/rollback/troubleshooting runbook.
  - **Stale JSDoc (`src/scene/sceneManager.js:6`):** Claims `resize observer`, though no `ResizeObserver` is used.

---

## 3. Prioritized Actionable Backlog (`P0` → `P1` → `P2` → `P3`)

> Summary check: `P0 = 0`, `P1 = 8`, `P2 = 11`, `P3 = 5` (Total = **24 items**, matching Executive Scorecard).

### P0 — Critical

_None identified (0 production CVEs, 0 open Bug Smasher defects, strict live CSP/HSTS, zero XSS/secret findings)._

### P1 — High

- **`AUD-001`** | `P1` | `ci-engineer` | `.github/workflows/ci.yml` (missing), `package.json:10-11`
  - **Issue:** Zero GitHub Actions workflows enforce CI gates or keyless OIDC/WIF Firebase Hosting deployment; deploys rely on manual local CLI runs.
  - **Remediation:** Add `.github/workflows/ci.yml` with minimal `permissions: contents: read`, `concurrency`, `timeout-minutes`, running `npm ci`, `node scripts/verify-ports.mjs`, `npm run lint`, `npm run typecheck`, `npm run test`, `npm run format:check`, `npm audit --omit=dev`, and `npm run build`. Add a separate `deploy-dev` job gated by `id-token: write` + WIF targeting `three-d-planner-c9d93`.
  - **Acceptance Criteria:** Every PR runs all gates automatically and fails on regression; `main` merges deploy via keyless OIDC/WIF with zero static JSON keys.
  - **Verification:** `gh workflow list && gh pr checks --watch`

- **`AUD-002`** | `P1` | `ci-engineer` | `firebase.json:53-59`
  - **Issue:** Live `https://three-d-planner-c9d93.web.app/` returns `cache-control: max-age=3600` instead of `no-cache, no-store, must-revalidate` because `source: "/index.html"` does not match `/` with `cleanUrls: true`.
  - **Remediation:** Add an explicit header block matching `"source": "/"` (and `"source": "**/*.html"`) with `Cache-Control: no-cache, no-store, must-revalidate`.
  - **Acceptance Criteria:** Both `/` and `/index.html` return `Cache-Control: no-cache, no-store, must-revalidate` after deploy.
  - **Verification:** `curl -sI https://three-d-planner-c9d93.web.app/ | grep -i cache-control`

- **`AUD-003`** | `P1` | `secops-engineer` | `package.json:37`, `package-lock.json`
  - **Issue:** `npm audit` reports 2 critical (`tinypool <=2.1.1`, `vitest 0.0.95–4.1.10`) and 1 moderate (`@vitest/mocker <=4.1.11`) devDependency advisories.
  - **Remediation:** Upgrade `vitest` to a patched release (`^5.1.2` or latest non-vulnerable release after vetting with `scan_dependencies`), update `package-lock.json`, and re-verify all 41 tests.
  - **Acceptance Criteria:** `npm audit` reports `0` critical/high/moderate advisories and all tests pass without behavior regressions.
  - **Verification:** `npm audit && npm run test && npm run typecheck`

- **`AUD-004`** | `P1` | `fe-engineer` | `src/ui/selectionBarView.js:1-98`, `src/scene/dragInteractionController.js:132-160`, `index.html:64-121`
  - **Issue:** WCAG 2.2 AA **SC 2.5.7 (Dragging Alternatives)** failure — moving furniture is only possible via floor-plane pointer dragging, and placed furniture cannot be selected via keyboard.
  - **Remediation:** Add X/Z numeric inputs and directional nudge buttons (`←/→/↑/↓` respecting snap increment) to `SelectionBarView`, plus an accessible "Placed Items" list inside the sidebar so keyboard users can select, move, rotate, duplicate, and delete furniture without dragging on the canvas.
  - **Acceptance Criteria:** Every furniture item can be selected and positioned to any valid `(x, z)` using only single-pointer clicks or keyboard input.
  - **Verification:** `npm run lint && npm run typecheck && npm run test` (plus keyboard-only Playwright test once `AUD-011` lands)

- **`AUD-005`** | `P1` | `fe-engineer` | `src/styles/tokens.css:5-6`, `src/styles/components.css:217-220,442-449`, `src/styles/layout.css:113-118`
  - **Issue:** WCAG 2.2 AA **SC 1.4.3 (Contrast)** failure — `--color-text-subtle: #9ca3af` over `rgb(20 22 28 / 80%)` glass composited over the bright `#f1ede6` south wall measures `3.96:1` (< `4.5:1`).
  - **Remediation:** Raise `--color-text-subtle` to `#cbd5e1` (or higher contrast) and/or increase `--color-glass` alpha to `88–92%` so worst-case composited contrast over `#f1ede6` exceeds `4.5:1` on all text tokens.
  - **Acceptance Criteria:** Every visible text token achieves `>= 4.5:1` contrast against worst-case bright 3D canvas backgrounds.
  - **Verification:** `npm run lint:css` plus axe `color-contrast` check in headless Chrome

- **`AUD-006`** | `P1` | `fe-engineer` | `src/ui/headerView.js:50-75`
  - **Issue:** Compact drawer (`role="dialog" aria-modal="true"`) fails to trap focus, move focus into the drawer on open, or set `inert` on background `<main>`, `<header>`, and `#selected-floating`.
  - **Remediation:** When `isCompact && isSidebarOpen`, set `inert = true` on background landmark siblings, focus `#close-sidebar-btn` (or the active tab) on open, handle Tab wrap inside `#sidebar`, and restore focus to `#toggle-sidebar-btn` on close.
  - **Acceptance Criteria:** Keyboard Tab traversal cannot escape behind the backdrop on viewports `<= 1024px`.
  - **Verification:** `npm run lint && npm run typecheck && npm run test` plus keyboard Tab test at `390px` and `768px`

- **`AUD-007`** | `P1` | `fe-engineer` | `src/integrations/bugSmasherBridge.js:1-11`, `vite.config.js:116-147`
  - **Issue:** Single `1,094,021 B` JS entry chunk (`276 KB` gzip) eagerly bundles vendored `@bug-smasher/web-sdk` (`552 KB`) even when Bug Smasher is unconfigured/disabled.
  - **Remediation:** Resolve runtime config first and dynamically `import('@bug-smasher/web-sdk')` only when `config.enabled` is true; configure `build.rollupOptions.output.manualChunks` to separate `three` into a cacheable vendor chunk.
  - **Acceptance Criteria:** Entry chunk drops well below Vite's 500 KB warning threshold and `@bug-smasher/web-sdk` is never downloaded when unconfigured.
  - **Verification:** `npm run build && ls -lh dist/assets/`

- **`AUD-008`** | `P1` | `fe-engineer` | `src/scene/sceneManager.js:24-66,118-133`, `src/scene/dragInteractionController.js:75-78,313-325`, `src/main.js:194-213`
  - **Issue:** Missing `webglcontextlost`/`webglcontextrestored` handling and `ResizeObserver` in `SceneManager`; leaked placeholder `BoxGeometry(1, 1, 1)` mesh inside `DragInteractionController`; no top-level teardown in `src/main.js`.
  - **Remediation:** Attach `webglcontextlost` (preventDefault + stop loop + status message) and `webglcontextrestored` (restart loop) listeners, add a `ResizeObserver` on `container`, dispose the dummy `BoxHelper` target mesh in `DragInteractionController.destroy()`, and wire a clean `destroy()` hook on `pagehide`/`beforeunload` (or module HMR dispose).
  - **Acceptance Criteria:** Simulated WebGL context loss pauses gracefully and restores cleanly; zero listener/geometry leaks on destroy.
  - **Verification:** `npm run lint && npm run typecheck && npm run test && npm run build`

### P2 — Medium

- **`AUD-009`** | `P2` | `secops-engineer` | `firebase.json:14-42`, `vite.config.js:55-60`
  - **Issue:** Missing `Cross-Origin-Opener-Policy: same-origin` header on both Hosting and Vite dev/preview servers.
  - **Remediation:** Add `{ "key": "Cross-Origin-Opener-Policy", "value": "same-origin" }` to `firebase.json` global headers and `COMMON_SECURITY_HEADERS` in `vite.config.js`.
  - **Acceptance Criteria:** Live and preview responses emit `cross-origin-opener-policy: same-origin` without breaking Bug Smasher requests.
  - **Verification:** `curl -sI https://three-d-planner-c9d93.web.app/ | grep -i cross-origin-opener-policy`

- **`AUD-010`** | `P2` | `bug-triage-engineer` | `ports.json:1-14`, Bug Smasher `proj_93e2455f9a694f65` & `proj_c7247251adbc46b4`
  - **Issue:** Local Bug Smasher `allowedOrigins` omits `3d-planner`'s canonical `ports.json` origins (`4301`/`4601`) and retains stale `4200`/`4300`/`4600`/`5173`/`4173`; hosted retains stale `http://`/`https://` `5173`/`4173`; local has `captureWasm: true` while app has no WASM.
  - **Remediation:** Update `allowedOrigins` in both Bug Smasher environments to allow only `https://three-d-planner-c9d93.web.app`, `https://three-d-planner-c9d93.firebaseapp.com` (hosted), and `https://127.0.0.1:4301`, `https://localhost:4301`, `https://127.0.0.1:4601`, `https://localhost:4601`. Set `captureWasm: false` in local project config.
  - **Acceptance Criteria:** `list_projects` on both MCP backends shows aligned origins matching `ports.json` and `captureWasm: false`.
  - **Verification:** Re-query `list_projects` on `bug-smasher` and `bug-smasher-local`

- **`AUD-011`** | `P2` | `qa-engineer` | `playwright.config.mjs` (missing), `tests/e2e/` (missing), `package.json:7-24`
  - **Issue:** Zero headless Playwright E2E or automated axe/WCAG 2.2 AA tests protect critical flows (3D render, furniture drag/add, context menu, door swing, JSON save/load, responsive drawers).
  - **Remediation:** Add headless Playwright + `@axe-core/playwright` (keeping `color-contrast` enabled) configured with `AGENT=1` on AI port `4601` (`ports.json`), testing `390px`, `768px`, and `1280px+` viewports and failing on `console.error` / `pageerror`.
  - **Acceptance Criteria:** E2E + axe suite passes headless across all 3 viewports with zero console errors or WCAG 2.2 AA violations.
  - **Verification:** `AGENT=1 npx playwright test --reporter=json`

- **`AUD-012`** | `P2` | `qa-engineer` | `tests/`, `package.json:20-21`
  - **Issue:** 0/7 UI views, 7/8 scene modules, and `furnitureCatalog.js` lack unit/integration tests; no coverage tooling or JSON reporter script exists.
  - **Remediation:** Add Vitest tests for `disposeUtils`, `wallCutawayController`, `furnitureCatalog`, and DOM-backed/jsdom view tests for `headerView`, `selectionBarView`, `sidebarView`, and `contextMenuView`. Add `test:coverage` and `test:json` scripts in `package.json`.
  - **Acceptance Criteria:** Critical UI/scene state transitions and disposal logic are covered under Vitest with strict typing (`checkJs`).
  - **Verification:** `npm run test && npm run typecheck`

- **`AUD-013`** | `P2` | `fe-engineer` | `src/styles/layout.css:93-102`
  - **Issue:** On desktop widths `1025px–1200px`, wrapping `.top-bar` rows can overlap the fixed `top: 5rem` `.sidebar`, risking **WCAG 2.2 AA SC 2.4.11 (Focus Not Obscured)**.
  - **Remediation:** Either raise the compact-drawer breakpoint / keep `.toolbar-scroll` scrollable until wrapping is impossible, or place `.top-bar` and `.sidebar` in a CSS Grid layout so the sidebar always starts below the header height.
  - **Acceptance Criteria:** Zero overlap between `.top-bar` and `.sidebar` at every viewport width from `1025px` to `1920px`.
  - **Verification:** Visual/Playwright bounding-box check at `1025px`, `1150px`, `1280px`, and `1440px`

- **`AUD-014`** | `P2` | `fe-engineer` | `src/styles/components.css:217-220,291-297,326-331,541-561`
  - **Issue:** `.range-input` height is `6px` desktop / `8px` coarse (< `24px` SC 2.5.8 target comfort) and secondary labels drop to `10px` (`0.625rem`).
  - **Remediation:** Increase `.range-input` clickable block size to at least `1.5rem` (`24px`) with styled track/thumb pseudo-elements, and raise `0.625rem` labels to at least `0.6875rem`–`0.75rem`.
  - **Acceptance Criteria:** All interactive slider controls measure `>= 24px` tall in bounding-box hit area and remain visually crisp.
  - **Verification:** `npm run lint:css` and Playwright bounding-box target-size assertion

- **`AUD-015`** | `P2` | `fe-engineer` | `src/styles/tokens.css:1-41`, `index.html:1-9`
  - **Issue:** Dark-only palette without `color-scheme: dark` or `System` (`prefers-color-scheme`) / `Light` / `Dark` dual theming.
  - **Remediation:** Add `color-scheme: dark light` (defaulting to `System` with pre-paint theme attribute script or `color-scheme: dark` minimum + light token overrides) and a theme selector persisting user preference safely.
  - **Acceptance Criteria:** First load respects OS `prefers-color-scheme`, native controls match the active theme with zero FOUC, and both themes pass `>= 4.5:1` contrast.
  - **Verification:** Headless Playwright visual/axe pass in both `light` and `dark` emulated color schemes

- **`AUD-016`** | `P2` | `staff-engineer` | `src/domain/roomConfig.js:295-328`, `src/domain/clearanceRules.js:48-70`
  - **Issue:** `createRoomConfig` omits cross-field geometric invariants (`kneeWallH <= ceilingH`, `slopeRun <= width - 4`, `closetHeight <= kneeWallH - 2`, `winSill + winHeight <= ceilingH`), and `ClearanceEvaluator` lacks a `ClosetDoorSwingClearanceRule` (plus uses a rectangle instead of quarter-circle arc for entry door swing).
  - **Remediation:** Enforce cross-field normalization in a pure helper inside `createRoomConfig` and add `ClosetDoorSwingClearanceRule` (plus optional quarter-circle arc intersection math in `geometryMath.js`).
  - **Acceptance Criteria:** Invalid combinations cannot escape domain validation; blocking the closet door swing raises a warning matching `doorSwing` behavior.
  - **Verification:** `npm run test -- tests/roomConfig.test.js tests/clearanceRules.test.js`

- **`AUD-017`** | `P2` | `staff-engineer` | `src/scene/roomBuilder.js:1-784`, `src/scene/disposeUtils.js:1-30`
  - **Issue:** `src/scene/roomBuilder.js` is 784 lines mixing geometry construction for all walls, built-ins, books, radiator, blinds, grid, ceiling, and swing arcs; `disposeObject3D` calls `.dispose()` repeatedly on shared materials.
  - **Remediation:** Split `roomBuilder.js` into cohesive modules (e.g., `wallBuilders.js`, `builtinBuilders.js`, `roomHelpersBuilder.js`) keeping `RoomBuilder` as a concise coordinator; track disposed materials/geometries in a `Set` inside `disposeObject3D`.
  - **Acceptance Criteria:** Each scene builder file stays concise (< 300 lines) with zero redundant material disposals and identical rendered room geometry.
  - **Verification:** `npm run lint && npm run typecheck && npm run test && npm run build`

- **`AUD-018`** | `P2` | `fe-engineer` | `vite.config.js:6-7`, `src/ui/contextMenuView.js:154-179`
  - **Issue:** `vite.config.js` hardcodes `4601` / `4301` fallback ports instead of reading `ports.json`; `ContextMenuView` checks `CSS.supports('anchor-name: --a')` instead of verifying implicit popover `source` anchoring and doesn't restore focus on close.
  - **Remediation:** Read `ports.json` dynamically in `vite.config.js` (`JSON.parse(fs.readFileSync(...))`); gate anchored popover positioning safely (fallback to clamped `left`/`top` when `showPopover({ source })` fails or isn't supported) and restore focus on close.
  - **Acceptance Criteria:** Changing `ports.json` updates Vite dev/preview ports automatically; context menu never opens at `(0, 0)` across browsers.
  - **Verification:** `node scripts/verify-ports.mjs && npm run lint && npm run typecheck && npm run build`

- **`AUD-019`** | `P2` | `ci-engineer` | `package.json:10-11`, `scripts/write-bug-smasher-config.mjs:8,119-128`, `Makefile:5-119`
  - **Issue:** `npm run deploy` / `deploy:preview` overwrite local `public/bug-smasher-config.json` with `production`/`staging` config; `Makefile` lacks `verify-ports` alias, `audit`, and `smoke` targets.
  - **Remediation:** Support an optional output path arg in `write-bug-smasher-config.mjs` (write directly to `dist/bug-smasher-config.json` after `vite build` during deploy) so `public/bug-smasher-config.json` stays `development`; add `verify-ports`, `audit`, and `smoke` targets to `Makefile` (updating bash completion automatically).
  - **Acceptance Criteria:** Running `npm run deploy:preview` leaves local `public/bug-smasher-config.json` unchanged; `make verify-ports && make audit` succeed.
  - **Verification:** `make -n verify-ports audit smoke && node scripts/verify-ports.mjs`

### P3 — Low

- **`AUD-020`** | `P3` | `bug-triage-engineer` | `src/integrations/bugSmasherBridge.js:116`, `src/styles/layout.css:123-131,224-231`
  - **Issue:** Bug Smasher floating trigger defaults to `bottom_left`, which can overlap `.selection-bar` when furniture is selected on desktop and mobile.
  - **Remediation:** Coordinate default corner (`bottom_right` when sidebar is collapsed or bottom-sheet is active, or add bottom offset clearance for `.selection-bar`) and verify visually at `390px`, `768px`, and `1280px+`.
  - **Acceptance Criteria:** Zero visual overlap between Bug Smasher trigger button and `.selection-bar` during active furniture selection.
  - **Verification:** Headless Chrome screenshot check at `390px` and `1280px` with an item selected

- **`AUD-021`** | `P3` | `secops-engineer` | `vendor/bug-smasher-web-sdk/package.json:1-15`, `firebase.json:37-40`, `vite.config.js:15-40`
  - **Issue:** Committed `552 KB` minified `vendor/bug-smasher-web-sdk/bug-smasher-web-sdk.mjs` lacks a SHA-256 provenance note/manifest; its `<style>` fallback is blocked by `style-src 'self'` on legacy browsers without `adoptedStyleSheets`.
  - **Remediation:** Add `vendor/bug-smasher-web-sdk/PROVENANCE.md` (or SHA-256 checksum + source version/release tag) and document the `adoptedStyleSheets` requirement / legacy browser caveat.
  - **Acceptance Criteria:** Vendored artifact integrity is verifiable via `sha256sum -c` and CSP fallback behavior is documented.
  - **Verification:** `sha256sum vendor/bug-smasher-web-sdk/bug-smasher-web-sdk.mjs`

- **`AUD-022`** | `P3` | `tech-writer` | `README.md:61-104`, `src/scene/sceneManager.js:4-7`, `docs/` (missing)
  - **Issue:** `README.md:78` implies `0600` protects `public/bug-smasher-config.json` even though it is served publicly in `dist/`; `Makefile`, `ports.json`, `.githooks`, and `docs/` (ADRs, Mermaid diagram, deploy runbook) are missing; `sceneManager.js:6` JSDoc inaccurately cites `resize observer`.
  - **Remediation:** Clarify that ingest keys are client-public and protected by server-side `allowedOrigins`, add `Makefile`/`ports.json`/`.githooks` setup instructions, create `docs/ARCHITECTURE.md` (with a valid Mermaid `flowchart`), `docs/adr/`, and `docs/RUNBOOK_DEPLOY.md`, and align `sceneManager.js` JSDoc (or land with `AUD-008`).
  - **Acceptance Criteria:** Every documented command, port, path, and behavior matches live code; `prettier --check README.md docs/**/*.md` passes.
  - **Verification:** `npx prettier --check README.md docs/`

- **`AUD-023`** | `P3` | `fe-engineer` | `index.html:6`, `src/ui/headerView.js:158`, `src/styles/components.css:17,32,62,107,178,390,418,539`
  - **Issue:** Hardcoded palette hex/rgb values in `components.css`, static `(9' × 14')` `<title>` and `bedroom-layout-9x14.json` export filename, and no persistent Help/Shortcuts trigger (WCAG 2.2 AA SC 3.2.6).
  - **Remediation:** Tokenize remaining hardcoded colors in `tokens.css`, derive export filename/document title from `roomConfig`, and add a compact Help/Shortcuts popover in the top bar.
  - **Acceptance Criteria:** Zero hardcoded brand/surface hex literals in `components.css`; exported JSON filename reflects active room dimensions.
  - **Verification:** `npm run lint:css && npm run test && npm run build`

- **`AUD-024`** | `P3` | `staff-engineer` | `src/domain/geometryMath.js:126`, `src/domain/roomConfig.js:215-229`
  - **Issue:** 4 clean refactor edits are currently uncommitted on `main` (`README.md`, `src/domain/roomConfig.js`, `src/state/plannerStore.js`, `src/ui/contextMenuView.js`); `geometryMath.js:126` uses string union `'east' | 'west'` in JSDoc instead of `WallIdValue`.
  - **Remediation:** Land the pending refactor cleanly on a branch/PR once `AUD-001` CI workflow exists, and update `computeDoorSwingGeometry` JSDoc/signature to reuse `WallId` enum values.
  - **Acceptance Criteria:** Clean `git status`, green PR checks, and zero redundant wall-side string unions in domain math.
  - **Verification:** `git status -sb && npm run typecheck && npm run test`

---

## 4. How to Act on This Report

Open an agent session inside `3d-planner` and paste the prompt below to execute **all** `P1`–`P3` backlog items (`AUD-001` through `AUD-024`) in sequenced PR waves targeting `main`:

```text
Read docs/reports/PERSONA_AUDIT.md and execute ALL P* backlog items (AUD-001 through AUD-024) across three sequenced PR waves targeting main (single-branch repo):

- Wave 1 (P1): AUD-001 through AUD-008 — start with AUD-002 (firebase.json root Cache-Control), AUD-003 (vitest/tinypool upgrade after scan_dependencies), and AUD-001 (.github/workflows/ci.yml with keyless OIDC/WIF deploy), then execute AUD-004 through AUD-008 (WCAG 2.2 AA SC 2.5.7/1.4.3/2.4.3 fixes, lazy @bug-smasher/web-sdk + three manualChunks, WebGL context-loss/ResizeObserver/disposal).
- Wave 2 (P2): AUD-009 through AUD-019 (COOP header, Bug Smasher allowedOrigins + captureWasm: false on both envs, headless Playwright + axe E2E on AGENT=1 port 4601, UI/scene Vitest + coverage/JSON reporter, desktop top-bar/sidebar overlap, range slider >= 24px target size, dual Light/Dark/System theme, cross-field room invariants + closet door swing clearance, split roomBuilder.js + Set disposal, read ports.json in vite.config.js + popover fallback/focus, deploy config output path + Makefile aliases).
- Wave 3 (P3): AUD-020 through AUD-024 (Bug Smasher widget overlap fix, vendored SDK SHA-256 provenance, README.md + docs/ ADRs/runbook + sceneManager JSDoc, tokenize hardcoded colors + dynamic filename + Help popover, WallIdValue JSDoc cleanup).

Follow the repo's verification sequence before committing each wave:
1. node scripts/verify-ports.mjs
2. npm run lint
3. npm run typecheck
4. npm run test
5. npm run format:check
6. npm run build

Load each item's owning specialist persona skill before editing, run scan_dependencies before any package upgrade (AUD-003, AUD-011), and do NOT commit or print .env.local or public/bug-smasher-config.json keys. After each wave's PR checks pass and deploy completes, verify live headers and HTTP/2 200 on https://three-d-planner-c9d93.web.app/.
```
