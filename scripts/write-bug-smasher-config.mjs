import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const ENV_LOCAL_PATH = path.join(REPO_ROOT, '.env.local');
const DEFAULT_OUTPUT_PATH = path.join(REPO_ROOT, 'public', 'bug-smasher-config.json');

/**
 * Resolves the optional output path CLI argument, restricting writes to inside REPO_ROOT.
 * Supports either a positional path or `--out <path>`.
 * @param {string[]} argv
 * @returns {string}
 */
function resolveOutputPath(argv) {
  let rawArg = '';
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--out' && argv[i + 1]) {
      rawArg = argv[i + 1];
      break;
    }
    if (!argv[i].startsWith('-')) {
      rawArg = argv[i];
      break;
    }
  }
  if (!rawArg) {
    return DEFAULT_OUTPUT_PATH;
  }
  const resolved = path.resolve(REPO_ROOT, rawArg);
  const rel = path.relative(REPO_ROOT, resolved);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    console.error(`Refusing to write config outside repository root: ${rawArg}`);
    process.exit(1);
  }
  return resolved;
}

const CONFIG_OUTPUT_PATH = resolveOutputPath(process.argv.slice(2));
const DISPLAY_OUTPUT_PATH = path.relative(REPO_ROOT, CONFIG_OUTPUT_PATH);

/**
 * Parses a simple KEY=VALUE .env file without external dependencies.
 * @param {string} filePath
 * @returns {Record<string, string>}
 */
function loadDotEnvFile(filePath) {
  /** @type {Record<string, string>} */
  const vars = {};
  if (!fs.existsSync(filePath)) {
    return vars;
  }
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) {
      continue;
    }
    const key = line.slice(0, eqIdx).trim();
    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    vars[key] = value;
  }
  return vars;
}

const fileEnv = loadDotEnvFile(ENV_LOCAL_PATH);

/**
 * Reads an env var, prioritizing `process.env` over `.env.local`.
 * @param {string} key
 * @returns {string | undefined}
 */
function readEnv(key) {
  const processValue = process.env[key];
  if (typeof processValue === 'string' && processValue.trim().length > 0) {
    return processValue.trim();
  }
  const fileValue = fileEnv[key];
  if (typeof fileValue === 'string' && fileValue.trim().length > 0) {
    return fileValue.trim();
  }
  return undefined;
}

const enabledRaw = readEnv('BUG_SMASHER_ENABLED');
if (enabledRaw === 'false') {
  if (fs.existsSync(CONFIG_OUTPUT_PATH)) {
    fs.unlinkSync(CONFIG_OUTPUT_PATH);
    console.log(`Removed ${DISPLAY_OUTPUT_PATH} (BUG_SMASHER_ENABLED=false).`);
  } else {
    console.log('Bug Smasher config disabled (BUG_SMASHER_ENABLED=false).');
  }
  process.exit(0);
}

const endpoint = readEnv('BUG_SMASHER_ENDPOINT');
const ingestKey = readEnv('BUG_SMASHER_INGEST_KEY');

if (!endpoint || !ingestKey) {
  if (fs.existsSync(CONFIG_OUTPUT_PATH)) {
    console.log(`Using existing ${DISPLAY_OUTPUT_PATH}.`);
  } else {
    console.log('Bug Smasher env vars not set and no config file present; leaving widget dormant.');
  }
  process.exit(0);
}

if (!endpoint.startsWith('https://') && !endpoint.startsWith('http://')) {
  console.error(
    `Invalid BUG_SMASHER_ENDPOINT scheme (must start with http:// or https://): ${endpoint}`
  );
  process.exit(1);
}

let resolvedEndpoint = endpoint.replace(/\/+$/, '');
const bePortOverride = readEnv('BE_PORT');
if (bePortOverride) {
  try {
    const parsedUrl = new URL(resolvedEndpoint);
    if (parsedUrl.hostname === '127.0.0.1' || parsedUrl.hostname === 'localhost') {
      parsedUrl.port = bePortOverride;
      resolvedEndpoint = parsedUrl.toString().replace(/\/+$/, '');
    }
  } catch {
    // Leave non-parseable URL unchanged; scheme check above already ran.
  }
}

const config = {
  enabled: true,
  endpoint: resolvedEndpoint,
  ingestKey,
  projectId: readEnv('BUG_SMASHER_PROJECT_ID') ?? '',
  environment: readEnv('BUG_SMASHER_ENVIRONMENT') ?? 'development',
  appVersion: readEnv('BUG_SMASHER_APP_VERSION') ?? '1.0.0',
  corner: readEnv('BUG_SMASHER_CORNER') ?? 'bottom_left',
  theme: readEnv('BUG_SMASHER_THEME') ?? 'dark',
  hotkey: readEnv('BUG_SMASHER_HOTKEY') ?? 'Alt+Shift+B',
  label: readEnv('BUG_SMASHER_LABEL') ?? 'Report Bug',
};

fs.mkdirSync(path.dirname(CONFIG_OUTPUT_PATH), { recursive: true });
fs.writeFileSync(CONFIG_OUTPUT_PATH, `${JSON.stringify(config, null, 2)}\n`, {
  encoding: 'utf8',
  mode: 0o600,
});
fs.chmodSync(CONFIG_OUTPUT_PATH, 0o600);

console.log(
  `Wrote ${DISPLAY_OUTPUT_PATH} (endpoint=${config.endpoint}, environment=${config.environment}).`
);
