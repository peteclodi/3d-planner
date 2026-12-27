# 3D Bedroom Layout Planner

An interactive 3D bedroom layout planner (defaulting to a 9' × 14' knotty pine room with a sloped knee wall, built-in bookcase, closet, glass block window, baseboard radiator, and entry door) built with **vanilla JavaScript (ES Modules)**, **vanilla CSS**, **Three.js**, and **Vite**.

## Features

- **Interactive 3D Viewport**: Orbit, pan, zoom, and switch camera presets (`Perspective`, `Top-Down`, `From Door`, `From Bookcase`) with automatic wall cutaway.
- **Direct & Keyboard Furniture Manipulation**: Add furniture from the 12-item catalog, drag items directly on the floor plane with configurable grid snapping (`Off`, `1"`, `3"`, `6"`), or position/nudge/edit items via keyboard controls and the Placed Items list.
- **Live Room & Feature Controls**: Adjust room dimensions, ceiling height, knee wall height, slope run, windows, doors, closet, wall finishes, and bookcase measurements live.
- **Clearance Rules Engine**: Flags baseboard radiator overlaps, sloped ceiling collisions, entry door swing obstructions, and closet door swing obstructions automatically.
- **Dual Theming & Accessible Help**: Supports `System`, `Light`, and `Dark` themes (`public/theme-init.js`), WCAG 2.2 AA contrast/focus/target sizing, and a persistent top-bar Help & Shortcuts popover.
- **Save / Load JSON**: Export layouts to JSON (filename derived from active room dimensions) and import them with strict schema validation, size limits, and sanitization.
- **Accessible & Offline-Ready**: Zero external CDNs, procedural canvas textures, strict CSP, keyboard-navigable ARIA tabs, and WebGL context-loss recovery.

## Architecture & Documentation

- [Architecture Overview & Diagram](docs/ARCHITECTURE.md)
- [ADR 0001: Vanilla JS ES Modules + `checkJs`](docs/adr/0001-vanilla-js-checkjs.md)
- [Deployment & Operations Runbook](docs/RUNBOOK_DEPLOY.md)
- [Vendored `@bug-smasher/web-sdk` Provenance](vendor/bug-smasher-web-sdk/PROVENANCE.md)

```text
src/
├── main.js                          # Composition root wiring dependencies together
├── domain/                          # Pure domain logic (zero DOM / Three.js imports)
│   ├── enums.js                     # Frozen enum constants
│   ├── geometryMath.js              # Pure math, snapping, rotated AABB bounds, slope & swing math
│   ├── roomConfig.js                # Room defaults, bounds, invariants, and slider specs
│   ├── furnitureCatalog.js          # Catalog definitions, validation, photo layout seed
│   ├── clearanceRules.js            # Strategy-based ClearanceEvaluator (OCP)
│   └── layoutSerializer.js          # Strict JSON serialization & import validation
├── state/
│   └── plannerStore.js              # Centralized event-driven state store
├── scene/                           # Three.js rendering & interaction layer
│   ├── disposeUtils.js              # Safe geometry/material disposal helper (Set-deduplicated)
│   ├── textureProvider.js           # Seeded procedural pine, carpet, glass block textures
│   ├── sceneManager.js              # Renderer, camera, lights, ResizeObserver, context-loss, loop
│   ├── cameraController.js          # Preset strategy map (OCP)
│   ├── roomBuilder.js               # Coordinator for 3D room & built-ins construction
│   ├── wallBuilders.js              # North, south, east, west walls & ceiling builders
│   ├── builtinBuilders.js           # Radiator, blinds, glass block, closet & bookcase builders
│   ├── roomHelpersBuilder.js        # Floor grid, swing arcs, and dimension anchor helpers
│   ├── furnitureMeshRegistry.js     # Extensible mesh builder registry (OCP)
│   ├── dragInteractionController.js # Floor-plane raycast dragging & BoxHelper selection
│   └── wallCutawayController.js     # Automatic camera-side wall cutaway
├── ui/                              # Accessible DOM views (no innerHTML)
│   ├── domUtils.js                  # Safe createElement / replaceChildren helpers
│   ├── focusTrap.js                 # Modal drawer & popover keyboard focus trap
│   ├── headerView.js                # Presets, actions, JSON import/export, sidebar drawer
│   ├── helpPopoverView.js           # Top-bar Help & Shortcuts popover controller
│   ├── sidebarView.js               # ARIA tablist, catalog, placed items, snap, toggles, sliders
│   ├── selectionBarView.js          # Selected furniture inspector (dimensions, X/Z, nudge, angle)
│   ├── warningBannerView.js         # Non-blocking clearance & status announcements
│   ├── dimensionLabelsView.js       # Pooled 3D-to-2D projected dimension badges
│   ├── contextMenuView.js           # Cursor-anchored right-click / long-press popover menu
│   └── themeManager.js              # System / Light / Dark theme persistence
├── integrations/
│   └── bugSmasherBridge.js          # Lazy Bug Smasher widget & 3D furniture object picker
└── styles/                          # Modular vanilla CSS
    ├── tokens.css                   # Dual-theme design tokens & custom properties
    ├── base.css                     # Reset, focus rings, accessible scrollbars, reduced motion
    ├── layout.css                   # Responsive grid/drawer layout & breakpoints
    ├── components.css               # Glass cards, buttons, tabs, sliders, popovers, badges
    └── main.css                     # Entry stylesheet
```

## Security Practices

- **XSS Prevention**: ESLint forbids `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, and `alert`/`confirm`/`prompt`. All DOM updates use `createElement`, `textContent`, and `replaceChildren`.
- **Content Security Policy & Transport Headers**: Strict `default-src 'self'` CSP, `Cross-Origin-Opener-Policy: same-origin`, HSTS, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and `X-Content-Type-Options: nosniff` configured in `vite.config.js` and `firebase.json`.
- **Safe Deserialization**: JSON imports enforce a 1 MB size cap, strip prototype-pollution keys (`__proto__`, `constructor`, `prototype`), allow-list furniture types and room config keys, validate hex colors, and clamp all dimensions and coordinates.
- **Localhost-Only Dev/Preview Servers**: Both Vite `server` and `preview` bind to `127.0.0.1` on ports defined in `ports.json`.

## Setup, Ports & Hooks

Ports are governed by `ports.json` and validated by `scripts/verify-ports.mjs`:

- **Default frontend port**: `https://127.0.0.1:4301` (`PORT` override supported)
- **AI / E2E port (`AI_PORT_MODE=1` or `AGENT=1`)**: `https://127.0.0.1:4601`
- **Optional backend proxy (`BE_PORT`)**: Proxies `/api` to `http://127.0.0.1:$BE_PORT` and extends CSP `connect-src`.

```bash
npm ci
make install-hooks    # Configures core.hooksPath=.githooks (runs verify-ports on pre-commit)
make check-ports      # Verify ports.json has no collisions or range violations
npm run cert:setup    # Generate local mkcert TLS certs in .certs/ (gitignored)
make dev              # Starts https://127.0.0.1:4301 (4601 when AI_PORT_MODE=1 or AGENT=1)
```

Optional bash completion for `Makefile` targets:

```bash
eval "$(make -s completion)"
```

## Bug Smasher Integration

The app integrates the vendored `@bug-smasher/web-sdk` widget (`vendor/bug-smasher-web-sdk/`) via dynamic import (`src/integrations/bugSmasherBridge.js`) with a Three.js `CanvasObjectProvider` so bugs can be filed directly against the live 3D canvas or individual furniture meshes (`Alt+Shift+B`).

1. Copy `bug-smasher-config.example.json` values into `.env.local` (gitignored) using `BUG_SMASHER_*` variables (`BUG_SMASHER_ENABLED`, `BUG_SMASHER_ENDPOINT`, `BUG_SMASHER_PROJECT_ID`, `BUG_SMASHER_INGEST_KEY`).
2. Run `npm run config:bug-smasher` (`make config-bug-smasher`) to generate `public/bug-smasher-config.json` (gitignored, written with local filesystem mode `0600`).
3. **Security model**: `public/bug-smasher-config.json` is copied into `dist/` and served publicly to browsers with `Cache-Control: no-store`. File mode `0600` only restricts local disk access; runtime access control relies on Bug Smasher's write-only ingest key scoping and server-side `allowedOrigins` allow-list.
4. During `npm run deploy` / `npm run deploy:preview`, `scripts/write-bug-smasher-config.mjs` writes directly to `dist/bug-smasher-config.json` so your local `public/bug-smasher-config.json` is not overwritten. If unconfigured or offline, the widget remains dormant and is never downloaded.

## Firebase Hosting Deployment

Hosted on Firebase project `three-d-planner-c9d93` (`https://three-d-planner-c9d93.web.app/`):

```bash
make deploy           # Build, inject production bug-smasher config into dist/, & deploy live
make deploy-preview   # Build staging config & deploy a preview channel
make smoke            # Probe live URL for HTTP 200 and required security/cache headers
```

See [docs/RUNBOOK_DEPLOY.md](docs/RUNBOOK_DEPLOY.md) for CI OIDC/WIF deployment variables, rollback, and troubleshooting.

## Verification Commands

```bash
make check                  # verify-ports + lint + typecheck + test + format-check + audit + build
npm run test:e2e            # Headless Playwright + axe WCAG 2.2 AA suite on AI port (4601)
npm run test:coverage       # Vitest coverage report
npm run test:json           # Vitest JSON reporter output
npm run lint                # ESLint (JS) + Stylelint (CSS)
npm run typecheck           # TypeScript checkJs static analysis (tsc --noEmit)
npm run format:check        # Prettier verify
```
