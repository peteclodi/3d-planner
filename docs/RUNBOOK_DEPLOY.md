# Deployment & Operations Runbook — `3d-planner`

This runbook covers verification, automated OIDC/WIF deployment, manual Firebase Hosting deployment, post-deploy smoke testing, and rollback for `three-d-planner-c9d93` (`https://three-d-planner-c9d93.web.app/`).

## 1. Prerequisites

1. **Node.js 24+** and clean dependencies:
   ```bash
   npm ci
   ```
2. **Git hooks** (enforces `node scripts/verify-ports.mjs` on commit):
   ```bash
   make install-hooks
   ```
3. **Firebase CLI access** (only needed for manual local deploys; CI uses keyless OIDC/WIF):
   - Authenticate via `FIREBASE_TOKEN`, `GOOGLE_APPLICATION_CREDENTIALS`, or local `firebase` CLI login.
   - Never log or commit `.env.local` or `public/bug-smasher-config.json` keys.

## 2. Pre-Deploy Verification Gate

Run the full local check suite and headless E2E tests before opening or merging a PR:

```bash
make check
npm run test:e2e
```

`make check` executes:

1. `node scripts/verify-ports.mjs` (`ports.json`: `4301` normal / `4601` AI)
2. `npm run lint` (`eslint .` + `stylelint "src/**/*.css"`)
3. `npm run typecheck` (`tsc --noEmit`)
4. `npm run test` (`vitest run`)
5. `npm run format:check` (`prettier --check .`)
6. `npm run audit` (`npm audit --omit=dev`)
7. `npm run build` (`vite build`)

## 3. Automated CI/CD Pipeline (`.github/workflows/ci.yml`)

1. **Pull Requests & Pushes to `main`**: Runs the `verify` job (`verify-ports`, `lint`, `typecheck`, `test`, `format:check`, `npm audit --omit=dev`, `build`).
2. **Hosting Deploy (`deploy-dev`)**: Runs on pushes to `main` when repository variables `GCP_WORKLOAD_IDENTITY_PROVIDER` and `GCP_DEPLOY_SERVICE_ACCOUNT` are configured. Authenticates via `google-github-actions/auth` (keyless OIDC/WIF, `id-token: write`), builds `dist/`, and deploys to Firebase Hosting (`three-d-planner-c9d93`).

## 4. Manual Deploy & Preview Channel

When deploying manually from a clean, up-to-date `main` checkout:

- **Production/Dev Hosting**:
  ```bash
  npm run deploy
  ```
  This builds `dist/`, writes `dist/bug-smasher-config.json` (with `BUG_SMASHER_ENVIRONMENT=production` via `--out dist/bug-smasher-config.json`, leaving local `public/bug-smasher-config.json` untouched), and runs:
  ```bash
  npx -y firebase-tools@latest deploy --only hosting --project three-d-planner-c9d93 --non-interactive
  ```
- **Temporary Preview Channel**:
  ```bash
  npm run deploy:preview
  ```

## 5. Post-Deploy Smoke Verification

Run the automated smoke probe after every deployment:

```bash
make smoke
```

Expected result: HTTP `200` on `https://three-d-planner-c9d93.web.app/` with `Cache-Control: no-cache, no-store, must-revalidate`, `Cross-Origin-Opener-Policy: same-origin`, `Content-Security-Policy`, `Strict-Transport-Security`, and `X-Frame-Options: DENY`.

## 6. Rollback & Troubleshooting

- **Rollback**: Redeploy the previous known-good commit from `main` using `npm run deploy`, or clone the prior release in Firebase Hosting (`npx -y firebase-tools@latest hosting:clone three-d-planner-c9d93:live <VERSION_ID>` — verify the target version via `hosting:releases:list`).
- **Stale HTML / Cache Headers**: Confirm `firebase.json` keeps `Cache-Control: no-cache, no-store, must-revalidate` on `/`, `**/*.html`, `/bug-smasher-config.json`, and `/theme-init.js`.
- **Port Collisions**: Run `make verify-ports` (`node scripts/verify-ports.mjs`) to verify `ports.json` does not collide with sibling repos.
- **Bug Smasher Dormant**: Ensure `BUG_SMASHER_ENDPOINT` and `BUG_SMASHER_INGEST_KEY` are set in `.env.local` (or environment) and `allowedOrigins` on the Bug Smasher project includes the active origin (`https://127.0.0.1:4301`, `https://127.0.0.1:4601`, `https://three-d-planner-c9d93.web.app`).
