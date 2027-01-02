# Deployment & Operations Runbook — `3d-planner`

This runbook documents pre-deploy verification, Firebase (Hosting, Firestore, Cloud Storage), Cloud Run (`room-vision-solver`), GitHub Actions signed Android APK releases, post-deploy smoke verification, and rollback procedures for project `three-d-planner-c9d93` (`https://three-d-planner-c9d93.web.app/`).

## 1. Prerequisites

1. **Node.js 24+** and locked dependencies:
   ```bash
   npm ci
   ```
2. **Native Git hooks** (enforces `node scripts/verify-ports.mjs` on commit):
   ```bash
   make install-hooks
   ```
3. **CLI Authentication** (for manual deploys only; CI uses keyless OIDC/WIF):
   - Authenticate locally via `firebase` CLI login or `gcloud auth login` / `GOOGLE_APPLICATION_CREDENTIALS`.
   - Never commit or echo `.env.local`, `public/bug-smasher-config.json`, keystores, or secret values.

## 2. Pre-Deploy Verification Gate

Run across the tiers touched by a change:

```bash
make check                                                        # verify-ports, lint, typecheck, test, format-check, audit, build
AGENT=1 npm run test:e2e                                          # Headless Playwright + axe WCAG 2.2 AA on AI port 4601
cd services/room-vision-solver && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test
cd android/room-scanner && ./gradlew testDebugUnitTest lintDebug --no-daemon
```

## 3. Automated CI/CD Pipelines (`.github/workflows/`)

- **`ci.yml`**: Runs web verification (`make check`), headless E2E, Rust solver checks, Android unit tests/lint, and deterministic release APK builds when signing secrets are configured:
  - `ANDROID_KEYSTORE_BASE64`
  - `ANDROID_KEYSTORE_PASSWORD`
  - `ANDROID_KEY_ALIAS`
  - `ANDROID_KEY_PASSWORD`
    When all four secrets are present, CI decodes the keystore to a temporary file, sets `ANDROID_KEYSTORE_PATH`, and signs `assembleRelease`. Never store keystores in the repository.
- **`deploy.yml`**: Runs on pushes to `main` using keyless OIDC/WIF (`id-token: write`) to build and deploy Firebase Hosting (`three-d-planner-c9d93`).

## 4. Firebase Hosting, `assetlinks.json` & Manual Deploy

`firebase.json` configures:

- Static output from `dist/` with `cleanUrls: true` and `trailingSlash: false`.
- `ignore` rule preserving `!**/.well-known/**` so `/.well-known/assetlinks.json` is deployed with `Content-Type: application/json; charset=utf-8` and `Cache-Control: public, max-age=3600` for Android App Link verification.
- `302` redirect from `/downloads/files/:file` to GitHub Releases `latest` assets.
- Reverse proxy rewrite `/api/vision/**` to Cloud Run service `room-vision-solver` (`us-central1`) **above** the `"**"` SPA fallback.
- Security headers including strict CSP, `Cross-Origin-Opener-Policy: same-origin-allow-popups` (Google SSO popup support), `Strict-Transport-Security`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and `X-Content-Type-Options: nosniff`.

Manual deploy commands (from a clean, verified `main` checkout):

```bash
npm run deploy           # Builds dist/, writes dist/bug-smasher-config.json (production), deploys Hosting
npm run deploy:preview   # Builds staging config and deploys a temporary preview channel
```

## 5. Cloud Firestore Standard (`us-central1`) & Cloud Storage (`storage.rules`)

Deploy database rules, composite indexes, and Storage rules non-interactively:

```bash
npx -y firebase-tools@latest deploy --only firestore:rules,firestore:indexes --project three-d-planner-c9d93 --non-interactive
npx -y firebase-tools@latest deploy --only storage --project three-d-planner-c9d93 --non-interactive
```

If updating CORS on the Cloud Storage bucket for Web Three.js `fetch()` swatch loading, apply an explicit allow-list containing only the deployed Hosting origin and local dev origins (never `*` with credentials) via `gcloud storage buckets update gs://three-d-planner-c9d93.firebasestorage.app --cors-file=<cors.json>`.

> [!NOTE]
> `storage.rules` enforces cross-service RBAC via `firestore.get()` and accepts only `<= 64 KB` `image/webp` swatches under `houses/{houseId}/swatches/{swatchFile}`. No room photos are allowed in Cloud Storage.

## 6. Cloud Run `room-vision-solver` (`us-central1`)

First deploy (or source update):

```bash
gcloud run deploy room-vision-solver \
  --source services/room-vision-solver \
  --project three-d-planner-c9d93 \
  --region us-central1 \
  --min-instances 0 --max-instances 5 --cpu 1 --memory 512Mi \
  --allow-unauthenticated \
  --update-env-vars "FIREBASE_PROJECT_NUMBER=<PROJECT_NUMBER>,GEMINI_MODEL=gemini-3-flash-preview,ALLOW_UNVERIFIED_LOCAL_DEV=false"
```

Use `--update-env-vars` (rather than `--set-env-vars`) on subsequent updates so unrelated runtime variables remain preserved. Optional `GEMINI_API_KEY` should be mounted exclusively via Secret Manager (`--set-secrets GEMINI_API_KEY=GEMINI_API_KEY:latest`).

## 7. Local Multi-Tier Development

1. Start the Rust Vision Solver on the registered `ports.json` backend port (`5004`):
   ```bash
   cd services/room-vision-solver
   ALLOW_UNVERIFIED_LOCAL_DEV=true PORT=5004 cargo run
   ```
2. Start the Web dev server (`make dev` — proxies `/api/vision/**` to `http://127.0.0.1:5004`).
3. Install the Android **debug** build (`com.threedplanner.roomscanner.debug` coexists side-by-side with signed release `com.threedplanner.roomscanner`):
   ```bash
   cd android/room-scanner
   ./gradlew assembleDebug
   adb install -r app/build/outputs/apk/debug/app-debug.apk
   adb reverse tcp:5004 tcp:5004
   ```

## 8. Post-Deploy Smoke Verification

Run after every Hosting or Cloud Run deployment:

```bash
make smoke
curl -fsS https://three-d-planner-c9d93.web.app/api/vision/healthz
curl -fsSI https://three-d-planner-c9d93.web.app/.well-known/assetlinks.json | head -n 10
```

Expected results:

- `make smoke`: HTTP `200` on `https://three-d-planner-c9d93.web.app/` with `Cache-Control: no-cache, no-store, must-revalidate`, `Cross-Origin-Opener-Policy: same-origin-allow-popups`, `Content-Security-Policy`, `Strict-Transport-Security`, and `X-Frame-Options: DENY`.
- `/api/vision/healthz`: HTTP `200` JSON health payload from `room-vision-solver`.
- `/.well-known/assetlinks.json`: HTTP `200` with `Content-Type: application/json; charset=utf-8`.

## 9. Rollback & Troubleshooting

- **Hosting Rollback**: Redeploy the previous known-good commit with `npm run deploy`, or clone the prior release (`npx -y firebase-tools@latest hosting:clone three-d-planner-c9d93:live <VERSION_ID>` after inspecting `hosting:releases:list`).
- **Cloud Run Rollback**: Shift traffic to the prior healthy revision via `gcloud run services update-traffic room-vision-solver --to-revisions=<REVISION_NAME>=100 --region=us-central1 --project=three-d-planner-c9d93`.
- **Port Collisions**: Run `make verify-ports` (`node scripts/verify-ports.mjs`) to verify `ports.json` has zero conflicts.
- **Storage `403` / Firestore `PERMISSION_DENIED`**: Confirm the signed-in user exists in `houses/{houseId}.members` with an allowed role (`owner`/`editor` for writes, any of `owner`/`editor`/`viewer` for reads and comments), and confirm swatch uploads are `image/webp` strictly under `65536` bytes.
- **Bug Smasher Dormant**: Ensure `BUG_SMASHER_ENDPOINT` and `BUG_SMASHER_INGEST_KEY` are configured in `.env.local` (or CI env) and the active origin is allow-listed on the Bug Smasher project.
