# ADR 0001: Vanilla JavaScript ES Modules with TypeScript `checkJs`

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

`3d-planner` is a single-page interactive 3D bedroom layout planner built around Three.js, procedural canvas textures, native HTML Popover/CSS capabilities, and direct DOM manipulation. The codebase must enforce strict static type safety, zero runtime XSS sinks, minimal bundle overhead, and clear architectural boundaries without introducing heavy framework or build-pipeline complexity.

## Decision

Keep the application in **vanilla JavaScript ES Modules** (`"type": "module"`) paired with **TypeScript static type-checking over JSDoc** (`tsconfig.json`: `"allowJs": true`, `"checkJs": true`, `"strict": true`, `"noEmit": true`).

Supporting constraints:

- Domain types, enums, and signatures are declared via JSDoc `@typedef`, `@param`, and `@returns` annotations alongside frozen enum objects in `src/domain/enums.js`.
- DOM updates are restricted to safe APIs in `src/ui/domUtils.js`, enforced by ESLint (`eslint.config.js`) forbidding `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, and `new Function`.
- `npm run typecheck` (`tsc --noEmit`) runs as a mandatory CI and pre-commit verification gate across `src/**/*.js` and `tests/**/*.js`.

## Alternatives Considered

1. **Full TypeScript (`.ts`) Source Migration**: Would provide native `.ts` syntax, at the cost of rewriting all source/test files and decoupling runtime-executable ES modules from direct Node/ESM execution without compilation.
2. **SPA UI Framework (Angular / React)**: Would add framework runtime weight and state abstractions for a compact UI overlay whose primary viewport is an imperative Three.js WebGL canvas.

## Consequences

- **Positive**:
  - Zero framework runtime overhead; initial app entry chunk stays small (`index` chunk ~83 KB raw), with `three` and lazy `@bug-smasher/web-sdk` split cleanly.
  - Strict compile-time checking (`strict: true`, `checkJs: true`) catches type mismatches, nullability bugs, and invalid enum usages across source and Vitest suites.
  - Native ESM modules execute directly in Vite and Vitest with minimal tooling friction.
- **Trade-offs**:
  - Complex generic or mapped types are more verbose in JSDoc (`@template`, `@typedef`) than `.ts` syntax.
  - Contributors must maintain JSDoc accuracy on public exports and test helpers (`tests/helpers/domStub.js`).

## Verified References

- `tsconfig.json`
- `eslint.config.js`
- `src/domain/enums.js`
- `src/ui/domUtils.js`
