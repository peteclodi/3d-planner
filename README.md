# 3D Bedroom Layout Planner

An interactive 3D bedroom layout planner (defaulting to a 9' × 14' knotty pine room with a sloped knee wall, built-in bookcase, closet, glass block window, baseboard radiator, and entry door) built with **vanilla JavaScript (ES Modules)**, **vanilla CSS**, **Three.js**, and **Vite**.

## Features

- **Interactive 3D Viewport**: Orbit, pan, zoom, and switch camera presets (`Perspective`, `Top-Down`, `From Door`, `From Bookcase`) with automatic wall cutaway.
- **Direct Furniture Manipulation**: Add furniture from the 12-item catalog, drag items directly on the floor plane with configurable grid snapping (`Off`, `1"`, `3"`, `6"`), and edit dimensions, rotation, and color in real time.
- **Live Room & Feature Controls**: Adjust room dimensions, ceiling height, knee wall height, slope run, windows, doors, closet, and bookcase measurements live.
- **Clearance Rules Engine**: Flags baseboard radiator overlaps, sloped ceiling collisions, and entry door swing obstructions automatically.
- **Save / Load JSON**: Export layouts to JSON and import them with strict schema validation, size limits, and sanitization.
- **Accessible & Offline-Ready**: Zero external CDNs, procedural canvas textures, strict CSP, keyboard-navigable ARIA tabs, and high-contrast focus indicators.

## Architecture (SOLID & Separation of Concerns)

```text
src/
├── main.js                          # Composition root wiring dependencies together
├── domain/                          # Pure domain logic (zero DOM / Three.js imports)
│   ├── enums.js                     # Frozen enum constants
│   ├── geometryMath.js              # Pure math, snapping, rotated AABB bounds, slope math
│   ├── roomConfig.js                # Room defaults, bounds, and declarative slider specs
│   ├── furnitureCatalog.js          # Catalog definitions, validation, photo layout seed
│   ├── clearanceRules.js            # Strategy-based ClearanceEvaluator (OCP)
│   └── layoutSerializer.js          # Strict JSON serialization & import validation
├── state/
│   └── plannerStore.js              # Centralized event-driven state store
├── scene/                           # Three.js rendering & interaction layer
│   ├── disposeUtils.js              # Safe geometry/material disposal helper
│   ├── textureProvider.js           # Seeded procedural pine, carpet, glass block textures
│   ├── sceneManager.js              # Renderer, camera, lights, controls, render loop
│   ├── cameraController.js          # Preset strategy map (OCP)
│   ├── roomBuilder.js               # Live 3D room & built-ins generator
│   ├── furnitureMeshRegistry.js     # Extensible mesh builder registry (OCP)
│   ├── dragInteractionController.js # Floor-plane raycast dragging & BoxHelper selection
│   └── wallCutawayController.js     # Automatic camera-side wall cutaway
├── ui/                              # Accessible DOM views (no innerHTML)
│   ├── domUtils.js                  # Safe createElement / replaceChildren helpers
│   ├── headerView.js                # Presets, actions, JSON import/export, sidebar toggle
│   ├── sidebarView.js               # ARIA tablist, catalog, snap, toggles, sliders
│   ├── selectionBarView.js          # Selected furniture inspector controls
│   ├── warningBannerView.js         # Non-blocking clearance & status announcements
│   ├── dimensionLabelsView.js       # Pooled 3D-to-2D projected dimension badges
│   └── contextMenuView.js           # Cursor-anchored right-click / long-press popover menu
├── integrations/
│   └── bugSmasherBridge.js          # Bug Smasher widget & 3D furniture object picker provider
└── styles/                          # Modular vanilla CSS
    ├── tokens.css                   # Design tokens & custom properties
    ├── base.css                     # Reset, focus rings, accessible scrollbars, reduced motion
    ├── layout.css                   # Full-viewport layout & responsive breakpoints
    ├── components.css               # Glass cards, buttons, tabs, sliders, badges
    └── main.css                     # Entry stylesheet
```

## Security Practices

- **XSS Prevention**: ESLint forbids `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, and `alert`/`confirm`/`prompt`. All DOM updates use `createElement`, `textContent`, and `replaceChildren`.
- **Content Security Policy**: Strict `default-src 'self'` CSP configured in Vite headers and injected into production `dist/index.html` builds (no external CDNs).
- **Safe Deserialization**: JSON imports enforce a 1 MB size cap, strip prototype-pollution keys (`__proto__`, `constructor`, `prototype`), allow-list furniture types and room config keys, validate hex colors, and clamp all dimensions and coordinates.
- **Localhost-Only Dev/Preview Servers**: Both Vite `server` and `preview` bind to `127.0.0.1`.

## Development

```bash
npm install
npm run cert:setup    # Generate local mkcert TLS certs in .certs/ (gitignored)
npm run dev           # Starts https://127.0.0.1:4301 when .certs/ exists (4601 in AI mode)
```

Once generated, both `npm run dev` and `npm run preview` automatically serve over HTTPS using `.certs/localhost.pem` and `.certs/localhost-key.pem`.

## Bug Smasher Integration

The app integrates the vendored `@bug-smasher/web-sdk` widget (`vendor/bug-smasher-web-sdk/`) with a Three.js `CanvasObjectProvider` so bugs can be filed directly against the live 3D canvas or individual furniture meshes (`Alt+Shift+B`).

1. Copy `bug-smasher-config.example.json` values into `.env.local` (gitignored) using `BUG_SMASHER_*` variables (`BUG_SMASHER_ENABLED`, `BUG_SMASHER_ENDPOINT`, `BUG_SMASHER_PROJECT_ID`, `BUG_SMASHER_INGEST_KEY`).
2. Run `npm run config:bug-smasher` to generate `public/bug-smasher-config.json` (gitignored, mode `0600`).
3. If unconfigured or offline, the widget remains silently dormant.

## Firebase Hosting Deployment

Hosted on Firebase project `three-d-planner-c9d93`:

- **Live URL**: `https://three-d-planner-c9d93.web.app`
- **Config**: `firebase.json` and `.firebaserc` (strict CSP, HSTS, immutable asset caching, `no-store` for `index.html` and `bug-smasher-config.json`)

```bash
npm run deploy          # Build production bundle & deploy live
npm run deploy:preview  # Build staging config & deploy a preview channel
```

## Verification Scripts

```bash
npm run cert:setup          # Generate local mkcert HTTPS certificates in .certs/
npm run config:bug-smasher  # Generate public/bug-smasher-config.json from .env.local
npm run lint                # ESLint (JS) + Stylelint (CSS)
npm run typecheck           # TypeScript checkJs static analysis (tsc --noEmit)
npm run test                # Vitest unit tests
npm run format              # Prettier write
npm run format:check        # Prettier verify
npm run build               # Production Vite build
npm run preview             # Preview production build over HTTPS on 127.0.0.1
```
