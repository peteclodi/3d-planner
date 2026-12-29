import console from 'node:console';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const DOWNLOADS_BASE_URL_DEFAULT =
  'https://github.com/peteclodi/3d-planner/releases/download/latest';
const PUBLIC_RELEASE_URL_DEFAULT = 'https://github.com/peteclodi/3d-planner/releases/tag/latest';

/**
 * Hardcoded allow-list of end-user native companion artifacts.
 */
const ARTIFACT_ALLOW_LIST = Object.freeze([
  {
    id: 'android-room-scanner-apk',
    platform: 'android',
    format: 'apk',
    label: 'ARCore Room Scanner APK',
    sourceNames: ['3d-planner-room-scanner-android.apk', 'app-release.apk', 'app-debug.apk'],
    targetName: '3d-planner-room-scanner-android.apk',
    arch: 'arm64-v8a / armeabi-v7a / x86_64',
    contentType: 'application/vnd.android.package-archive',
    recommended: true,
    required: true,
  },
]);

/**
 * Parses `--flag value` CLI arguments into a Map.
 * @param {string[]} argv
 * @returns {Map<string, string>}
 */
function parseArgs(argv) {
  const args = new Map();
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (typeof key === 'string' && key.startsWith('--')) {
      const value = argv[i + 1];
      if (typeof value === 'string' && !value.startsWith('--')) {
        args.set(key, value);
        i += 1;
      } else {
        args.set(key, '');
      }
    }
  }
  return args;
}

/**
 * Recursively searches `rootDir` for the first matching basename inside the directory boundary.
 * @param {string} rootDir
 * @param {string[]} candidateNames
 * @returns {string | null}
 */
function findFirstFileRecursive(rootDir, candidateNames) {
  const resolvedRoot = path.resolve(rootDir);
  /** @type {Map<string, string>} */
  const found = new Map();
  const stack = [resolvedRoot];
  while (stack.length > 0) {
    const current = /** @type {string} */ (stack.pop());
    const entries = fs.readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.resolve(current, entry.name);
      if (!fullPath.startsWith(resolvedRoot + path.sep)) {
        continue;
      }
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile()) {
        const base = path.basename(fullPath);
        if (candidateNames.includes(base) && !found.has(base)) {
          found.set(base, fullPath);
        }
      }
    }
  }
  for (const name of candidateNames) {
    const match = found.get(path.basename(name));
    if (match) {
      return match;
    }
  }
  return null;
}

/**
 * Computes lowercase SHA-256 hex digest for a file.
 * @param {string} filePath
 * @returns {Promise<string>}
 */
function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

/**
 * Validates that a base URL uses HTTPS (or HTTP only for loopback testing).
 * @param {string} rawUrl
 * @returns {string}
 */
function assertSafeUrl(rawUrl) {
  const parsed = new URL(rawUrl);
  const isLoopback = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
  if (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && isLoopback)) {
    return parsed.toString().replace(/\/+$/, '');
  }
  throw new Error(`Unsupported base URL protocol: ${parsed.protocol}`);
}

/**
 * Parses an optional ISO-8601 build timestamp, falling back to now.
 * @param {string | undefined} raw
 * @returns {string}
 */
function parseBuiltAt(raw) {
  const trimmed = (raw || '').trim();
  if (trimmed && !Number.isNaN(Date.parse(trimmed))) {
    return new Date(Date.parse(trimmed)).toISOString();
  }
  return new Date().toISOString();
}

/**
 * Normalizes Android signing mode label.
 * @param {string | undefined} raw
 * @returns {string | null}
 */
function parseSigningMode(raw) {
  const value = (raw || '').trim().toLowerCase();
  return value === 'release' || value === 'debug' ? value : null;
}

/**
 * Resolves and validates CLI options for staging artifacts.
 * @param {Map<string, string>} args
 */
function resolveStageOptions(args) {
  const inputDir = args.get('--input-dir');
  if (!inputDir) {
    throw new Error('Missing required argument: --input-dir <dir>');
  }
  const runIdRaw = (args.get('--run-id') || '').trim();
  const runNumberRaw = (args.get('--run-number') || '').trim();

  return {
    resolvedInput: path.resolve(inputDir),
    resolvedOutput: path.resolve(args.get('--output-dir') || 'dist-downloads'),
    resolvedManifestOut: path.resolve(args.get('--manifest-out') || 'dist/downloads/manifest.json'),
    commitSha: (args.get('--commit-sha') || 'unknown').trim(),
    runId: /^[0-9]+$/.test(runIdRaw) ? runIdRaw : null,
    runNumber: /^[0-9]+$/.test(runNumberRaw) ? Number.parseInt(runNumberRaw, 10) : null,
    appVersion: (args.get('--version') || '1.0.0').trim(),
    builtAt: parseBuiltAt(args.get('--built-at')),
    androidSigningMode: parseSigningMode(args.get('--android-signing')),
    baseUrl: assertSafeUrl(args.get('--base-url') || DOWNLOADS_BASE_URL_DEFAULT),
    runUrl: assertSafeUrl(args.get('--run-url') || PUBLIC_RELEASE_URL_DEFAULT),
  };
}

/**
 * Copies allow-listed artifacts from input directory into output directory with SHA-256 digests.
 * @param {string} resolvedInput
 * @param {string} resolvedOutput
 * @param {string} baseUrl
 */
async function stageAllowListedArtifacts(resolvedInput, resolvedOutput, baseUrl) {
  const stagedArtifacts = [];
  for (const spec of ARTIFACT_ALLOW_LIST) {
    const safeTargetName = path.basename(spec.targetName);
    const sourcePath = findFirstFileRecursive(resolvedInput, spec.sourceNames);
    if (sourcePath === null) {
      if (spec.required) {
        throw new Error(`Required artifact missing: ${spec.sourceNames.join(' | ')}`);
      }
      console.warn(`Skipping missing optional artifact: ${spec.sourceNames.join(' | ')}`);
      continue;
    }

    const targetPath = path.resolve(resolvedOutput, safeTargetName);
    if (!targetPath.startsWith(resolvedOutput + path.sep)) {
      throw new Error(`Refusing to write outside output dir: ${targetPath}`);
    }

    fs.copyFileSync(sourcePath, targetPath);
    const stat = fs.statSync(targetPath);
    const sha256 = await sha256File(targetPath);
    stagedArtifacts.push({
      id: spec.id,
      platform: spec.platform,
      format: spec.format,
      label: spec.label,
      filename: safeTargetName,
      url: `${baseUrl}/${encodeURIComponent(safeTargetName)}`,
      arch: spec.arch,
      contentType: spec.contentType,
      sizeBytes: stat.size,
      sha256,
      recommended: spec.recommended,
    });
  }
  return stagedArtifacts;
}

async function main() {
  const opts = resolveStageOptions(parseArgs(process.argv.slice(2)));
  if (!fs.existsSync(opts.resolvedInput) || !fs.statSync(opts.resolvedInput).isDirectory()) {
    throw new Error(`Input directory does not exist: ${opts.resolvedInput}`);
  }

  fs.rmSync(opts.resolvedOutput, { recursive: true, force: true });
  fs.mkdirSync(opts.resolvedOutput, { recursive: true });
  fs.mkdirSync(path.dirname(opts.resolvedManifestOut), { recursive: true });

  const stagedArtifacts = await stageAllowListedArtifacts(
    opts.resolvedInput,
    opts.resolvedOutput,
    opts.baseUrl
  );
  if (stagedArtifacts.length === 0) {
    throw new Error(`Zero allow-listed artifacts found under ${opts.resolvedInput}`);
  }

  const manifest = {
    schemaVersion: 1,
    appVersion: opts.appVersion,
    commitSha: opts.commitSha,
    shortSha: opts.commitSha.slice(0, 7),
    builtAt: opts.builtAt,
    runId: opts.runId,
    runNumber: opts.runNumber,
    androidSigningMode: opts.androidSigningMode,
    runUrl: opts.runUrl,
    artifacts: stagedArtifacts,
  };

  const manifestJson = `${JSON.stringify(manifest, null, 2)}\n`;
  fs.writeFileSync(path.resolve(opts.resolvedOutput, 'manifest.json'), manifestJson, 'utf8');
  fs.writeFileSync(opts.resolvedManifestOut, manifestJson, 'utf8');

  console.log(
    `Staged ${stagedArtifacts.length} artifact(s) into ${opts.resolvedOutput} and manifest at ${opts.resolvedManifestOut} (v${opts.appVersion}, ${manifest.shortSha})`
  );
  for (const item of stagedArtifacts) {
    console.log(
      `  - ${item.filename} (${item.sizeBytes} bytes, sha256=${item.sha256.slice(0, 12)}…)`
    );
  }
}

main().catch((err) => {
  console.error('stage-downloads failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
