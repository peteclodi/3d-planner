import fs from 'node:fs';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

/**
 * Loads frontend and optional local backend port configuration dynamically from `ports.json`.
 * @returns {{ port: number, aiPort: number, backendPort: number | undefined }}
 */
function loadPortsConfig() {
  const portsPath = fileURLToPath(new URL('./ports.json', import.meta.url));
  const raw = fs.readFileSync(portsPath, 'utf8');
  const parsed = JSON.parse(raw);
  const fe = parsed?.apps?.frontend;
  if (
    !fe ||
    typeof fe.port !== 'number' ||
    !Number.isInteger(fe.port) ||
    typeof fe.aiPort !== 'number' ||
    !Number.isInteger(fe.aiPort)
  ) {
    throw new Error('ports.json must define integer apps.frontend.port and apps.frontend.aiPort.');
  }
  const backendKey = typeof fe.backend === 'string' ? fe.backend : 'visionApi';
  const be = parsed?.apps?.[backendKey];
  const backendPort =
    be && typeof be.port === 'number' && Number.isInteger(be.port) ? be.port : undefined;
  return { port: fe.port, aiPort: fe.aiPort, backendPort };
}

const PORTS_CONFIG = loadPortsConfig();
const USE_AI_PORT = Boolean(process.env.AI_PORT_MODE || process.env.AGENT);
const FE_PORT = Number(process.env.PORT) || (USE_AI_PORT ? PORTS_CONFIG.aiPort : PORTS_CONFIG.port);
const BE_PORT = process.env.BE_PORT ? Number(process.env.BE_PORT) : PORTS_CONFIG.backendPort;
const HAS_BE_PORT = typeof BE_PORT === 'number' && Number.isInteger(BE_PORT) && BE_PORT > 0;

const BE_CONNECT_ORIGINS = HAS_BE_PORT
  ? `http://127.0.0.1:${BE_PORT} https://127.0.0.1:${BE_PORT}`
  : '';

const PREVIEW_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  `connect-src 'self'${BE_CONNECT_ORIGINS ? ` ${BE_CONNECT_ORIGINS}` : ''} https://bug-smasher-ce9fb.web.app https://storage.googleapis.com`,
  "object-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

const META_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  `connect-src 'self'${BE_CONNECT_ORIGINS ? ` ${BE_CONNECT_ORIGINS}` : ''} https://bug-smasher-ce9fb.web.app https://storage.googleapis.com`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

const DEV_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  `connect-src 'self' ws://127.0.0.1:* ws://localhost:* wss://127.0.0.1:* wss://localhost:*${BE_CONNECT_ORIGINS ? ` ${BE_CONNECT_ORIGINS}` : ''} https://bug-smasher-ce9fb.web.app https://storage.googleapis.com`,
  "object-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

const COMMON_SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

/**
 * Loads locally generated mkcert TLS key/cert files if present.
 * @returns {{ key: Buffer, cert: Buffer } | undefined}
 */
function loadLocalHttpsConfig() {
  const keyPath = fileURLToPath(new URL('./.certs/localhost-key.pem', import.meta.url));
  const certPath = fileURLToPath(new URL('./.certs/localhost.pem', import.meta.url));
  if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
    return {
      key: fs.readFileSync(keyPath),
      cert: fs.readFileSync(certPath),
    };
  }
  return undefined;
}

/**
 * Injects a strict Content-Security-Policy meta tag into production builds.
 * `frame-ancestors` is intentionally omitted from meta because browsers only
 * enforce it on HTTP headers (set below in `preview.headers`).
 * @returns {import('vite').Plugin}
 */
function injectBuildCspPlugin() {
  return {
    name: 'inject-build-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return {
        html,
        tags: [
          {
            tag: 'meta',
            attrs: {
              'http-equiv': 'Content-Security-Policy',
              content: META_CSP,
            },
            injectTo: 'head-prepend',
          },
        ],
      };
    },
  };
}

export default defineConfig(({ command }) => {
  const httpsConfig = command === 'serve' ? loadLocalHttpsConfig() : undefined;
  if (command === 'serve' && !httpsConfig) {
    console.warn(
      'Local HTTPS certificates not found in .certs/. Run "npm run cert:setup" to enable local SSL with mkcert.'
    );
  }

  return {
    plugins: [injectBuildCspPlugin()],
    define: {
      'import.meta.env.VITE_PORT': JSON.stringify(String(FE_PORT)),
      'import.meta.env.VITE_BE_PORT': JSON.stringify(HAS_BE_PORT ? String(BE_PORT) : ''),
    },
    server: {
      host: '127.0.0.1',
      port: FE_PORT,
      strictPort: true,
      https: httpsConfig,
      proxy: HAS_BE_PORT
        ? {
            '/api': {
              target: `http://127.0.0.1:${BE_PORT}`,
              changeOrigin: true,
              secure: false,
            },
          }
        : undefined,
      headers: {
        ...COMMON_SECURITY_HEADERS,
        'Content-Security-Policy': DEV_CSP,
      },
    },
    preview: {
      host: '127.0.0.1',
      port: FE_PORT,
      strictPort: true,
      https: httpsConfig,
      headers: {
        ...COMMON_SECURITY_HEADERS,
        'Content-Security-Policy': PREVIEW_CSP,
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/three/')) {
              return 'three';
            }
            return undefined;
          },
        },
      },
    },
  };
});
