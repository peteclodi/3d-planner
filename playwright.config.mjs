import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

const portsPath = fileURLToPath(new URL('./ports.json', import.meta.url));
const portsConfig = JSON.parse(fs.readFileSync(portsPath, 'utf8'));
const frontend = portsConfig.apps.frontend;
const useAiPort = Boolean(process.env.AI_PORT_MODE || process.env.AGENT || true);
const port = Number(process.env.PORT) || (useAiPort ? frontend.aiPort : frontend.port);
const hasLocalCert =
  fs.existsSync(fileURLToPath(new URL('./.certs/localhost.pem', import.meta.url))) &&
  fs.existsSync(fileURLToPath(new URL('./.certs/localhost-key.pem', import.meta.url)));
const protocol = hasLocalCert ? 'https' : 'http';
const baseURL = `${protocol}://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.e2e.mjs',
  timeout: 60_000,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: 'playwright-report/results.json' }]],
  use: {
    baseURL,
    headless: true,
    ignoreHTTPSErrors: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: {
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist',
      ],
    },
  },
  webServer: {
    command: 'npm run preview',
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    ignoreHTTPSErrors: true,
    timeout: 20_000,
    env: {
      ...process.env,
      AGENT: '1',
      PORT: String(port),
    },
  },
});
