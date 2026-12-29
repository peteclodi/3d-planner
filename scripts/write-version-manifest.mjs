import console from 'node:console';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { execFileSync } from 'node:child_process';

const DIST_DIR = path.resolve('dist');
const ASSETS_DIR = path.join(DIST_DIR, 'assets');
const OUTPUT_PATH = path.join(DIST_DIR, 'version.json');

/**
 * Safely runs a read-only git command and returns trimmed stdout or fallback.
 * @param {string[]} args
 * @param {string} fallback
 * @returns {string}
 */
function safeGit(args, fallback) {
  try {
    return execFileSync('git', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return fallback;
  }
}

/**
 * Computes a deterministic SHA-256 digest over built asset filenames and contents.
 * @param {string} assetsDir
 * @returns {string}
 */
function computeAssetsHash(assetsDir) {
  const hash = crypto.createHash('sha256');
  if (!fs.existsSync(assetsDir)) {
    hash.update('no-assets');
    return hash.digest('hex').slice(0, 16);
  }
  const files = fs
    .readdirSync(assetsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(js|mjs|css|wasm)$/.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  for (const name of files) {
    hash.update(name);
    hash.update('\0');
    hash.update(fs.readFileSync(path.join(assetsDir, name)));
    hash.update('\0');
  }
  return hash.digest('hex').slice(0, 16);
}

function main() {
  if (!fs.existsSync(DIST_DIR)) {
    throw new Error(`Build output directory does not exist: ${DIST_DIR}`);
  }

  const rawBuildNumber = (process.env.BUILD_NUMBER || '').trim();
  const buildNumber = /^[0-9]+$/.test(rawBuildNumber)
    ? rawBuildNumber
    : safeGit(['rev-list', '--count', 'HEAD'], '0');
  const rawVersion = (process.env.APP_VERSION || '').trim();
  const appVersion = rawVersion || `1.0.${buildNumber}`;
  const commitSha = (process.env.GITHUB_SHA || safeGit(['rev-parse', 'HEAD'], 'dev')).trim();
  const shortSha = commitSha.slice(0, 7) || 'dev';
  const builtAtRaw = (process.env.BUILT_AT || '').trim();
  const builtAt =
    builtAtRaw && !Number.isNaN(Date.parse(builtAtRaw))
      ? new Date(Date.parse(builtAtRaw)).toISOString()
      : new Date().toISOString();
  const buildHash = (process.env.BUILD_HASH || '').trim() || computeAssetsHash(ASSETS_DIR);

  const manifest = {
    schemaVersion: 1,
    appVersion,
    buildNumber: Number.parseInt(buildNumber, 10) || 0,
    buildHash,
    commitSha,
    shortSha,
    builtAt,
  };

  fs.writeFileSync(OUTPUT_PATH, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(
    `Wrote ${OUTPUT_PATH} (v${manifest.appVersion}, ${manifest.shortSha}, hash=${manifest.buildHash}).`
  );
}

main();
