import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const VIEWPORTS = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1280, height: 800 },
];

const THEMES = ['dark', 'light'];

/**
 * Tracks console.error and pageerror events and fails if any unexpected app error occurs.
 * @param {import('@playwright/test').Page} page
 * @returns {string[]}
 */
function attachErrorCollector(page) {
  /** @type {string[]} */
  const errors = [];
  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      // Ignore third-party Bug Smasher CORS/ingest offline noise in isolated test runs.
      if (text.includes('bug-smasher')) {
        return;
      }
      errors.push(`console.error: ${text}`);
    }
  });
  return errors;
}

for (const vp of VIEWPORTS) {
  for (const theme of THEMES) {
    test(`renders cleanly with zero axe WCAG 2.2 AA violations (${vp.name} ${vp.width}px, ${theme})`, async ({
      page,
    }) => {
      const errors = attachErrorCollector(page);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.emulateMedia({ colorScheme: theme });
      await page.goto('/', { waitUntil: 'domcontentloaded' });

      await expect(page.locator('#canvas-container canvas')).toBeVisible();
      await expect(page.locator('#room-summary')).toContainText("9.0' × 14.0'");

      // Switch explicit theme selector and verify attribute
      await page.selectOption('#theme-select', theme);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

      // Run axe with color-contrast strictly enabled (including the synced Bug Smasher widget).
      const axeResults = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();

      expect(
        axeResults.violations,
        `axe violations (${vp.name}/${theme}): ${JSON.stringify(
          axeResults.violations.map((v) => ({
            id: v.id,
            impact: v.impact,
            nodes: v.nodes.map((n) => n.target),
          }))
        )}`
      ).toEqual([]);

      expect(errors, `runtime errors (${vp.name}/${theme}): ${errors.join('\n')}`).toEqual([]);
    });
  }
}

test('prevents top-bar and sidebar overlap across 1025px-1440px widths and enforces >=24px range targets', async ({
  page,
}) => {
  const errors = attachErrorCollector(page);

  for (const width of [1025, 1150, 1280, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#sidebar')).toBeVisible();

    const overlap = await page.evaluate(() => {
      const topBar = document.querySelector('.top-bar');
      const sidebar = document.querySelector('#sidebar');
      if (!topBar || !sidebar) {
        return { missing: true, delta: -1 };
      }
      const topRect = topBar.getBoundingClientRect();
      const sideRect = sidebar.getBoundingClientRect();
      return { missing: false, delta: sideRect.top - topRect.bottom };
    });

    expect(overlap.missing).toBe(false);
    expect(overlap.delta, `width ${width}px top-bar/sidebar gap`).toBeGreaterThanOrEqual(0);
  }

  // Verify visible room range slider hit area >= 24px (SC 2.5.8)
  await page.click('#tab-room');
  const rangeHeights = await page.evaluate(() => {
    const inputs = Array.from(document.querySelectorAll('#panel-room .range-input'));
    return inputs.map((el) => el.getBoundingClientRect().height);
  });
  expect(rangeHeights.length).toBeGreaterThan(0);
  for (const height of rangeHeights) {
    expect(height).toBeGreaterThanOrEqual(24);
  }

  // Also verify selected item angle range slider hit area >= 24px
  await page.click('#tab-furniture');
  await page.locator('.catalog-card').first().click();
  await expect(page.locator('#selected-floating')).toBeVisible();
  const angleHeight = await page.evaluate(() => {
    const el = document.querySelector('#sel-angle');
    return el ? el.getBoundingClientRect().height : 0;
  });
  expect(angleHeight).toBeGreaterThanOrEqual(24);

  expect(errors).toEqual([]);
});

test('supports keyboard-only catalog add, placed item nudge/delete, and camera presets', async ({
  page,
}) => {
  const errors = attachErrorCollector(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });

  await page.click('[data-camera-preset="top"]');
  await page.locator('.catalog-card').first().click();

  await expect(page.locator('#selected-floating')).toBeVisible();
  const initialX = Number(await page.locator('#sel-x').inputValue());
  await page.click('#btn-nudge-right');
  const nextX = Number(await page.locator('#sel-x').inputValue());
  expect(nextX).toBeGreaterThan(initialX);

  await page.click('#btn-delete-selected');
  await expect(page.locator('#selected-floating')).toBeHidden();
  expect(errors).toEqual([]);
});

test('opens Help popover cleanly, closes on Escape, and avoids Bug Smasher / selection-bar overlap', async ({
  page,
}) => {
  const errors = attachErrorCollector(page);
  await page.addInitScript(() => {
    window.__BUG_SMASHER_CONFIG__ = {
      enabled: true,
      endpoint: 'https://bug-smasher-ce9fb.web.app',
      ingestKey: 'bs_ing_e2e_test_placeholder',
      projectId: 'proj_e2e_test',
      environment: 'test',
      corner: 'bottom_left',
      theme: 'dark',
    };
  });

  for (const vp of VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // Open Help/Shortcuts popover and verify axe compliance + Escape focus restoration
    await page.click('#btn-help-shortcuts');
    await expect(page.locator('#help-popover')).toBeVisible();
    await expect(page.locator('#btn-help-shortcuts')).toHaveAttribute('aria-expanded', 'true');
    const helpAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(helpAxe.violations, `help popover axe (${vp.name})`).toEqual([]);

    await page.keyboard.press('Escape');
    await expect(page.locator('#help-popover')).toBeHidden();
    await expect(page.locator('#btn-help-shortcuts')).toHaveAttribute('aria-expanded', 'false');

    // Select a furniture item (on compact viewports, open the drawer first if closed)
    if (vp.width <= 1024) {
      await page.click('#toggle-sidebar-btn');
    }
    await page.locator('.catalog-card').first().click();
    if (vp.width <= 1024 && vp.width > 640) {
      await page.click('#close-sidebar-btn');
    }

    await expect(page.locator('#selected-floating')).toBeVisible();
    await expect(page.locator('bug-smasher-widget')).toBeAttached();

    const overlap = await page.evaluate(() => {
      const selectionBar = document.getElementById('selected-floating');
      const host = document.querySelector('bug-smasher-widget');
      const trigger = host?.shadowRoot?.querySelector('.bs-trigger');
      if (!selectionBar || !trigger) {
        return { missing: true, intersects: true };
      }
      const a = selectionBar.getBoundingClientRect();
      const b = trigger.getBoundingClientRect();
      const intersects = !(
        a.right <= b.left ||
        b.right <= a.left ||
        a.bottom <= b.top ||
        b.bottom <= a.top
      );
      return {
        missing: false,
        intersects,
        gapPx: b.top - a.bottom,
      };
    });

    expect(overlap.missing, `missing trigger or selection bar (${vp.name})`).toBe(false);
    expect(overlap.intersects, `selection-bar overlaps trigger (${vp.name})`).toBe(false);
  }

  expect(errors).toEqual([]);
});

test('supports inline editable sliders, configurable glass block window, and solid bed clamping', async ({
  page,
}) => {
  const errors = attachErrorCollector(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });

  // Inline editable room slider
  await page.click('#tab-room');
  await page.fill('#slider-input-width', '120');
  await expect(page.locator('#slider-width')).toHaveValue('120');
  await expect(page.locator('#room-summary')).toContainText("10.0' × 14.0'");

  const inlineHeights = await page.evaluate(() =>
    Array.from(document.querySelectorAll('#panel-room .slider-number-input')).map(
      (el) => el.getBoundingClientRect().height
    )
  );
  expect(inlineHeights.length).toBeGreaterThan(0);
  for (const height of inlineHeights) {
    expect(height).toBeGreaterThanOrEqual(24);
  }

  // Fully configurable glass block window in Features tab
  await page.click('#tab-features');
  await page.fill('#slider-input-gbCols', '3');
  await expect(page.locator('#slider-input-gbWidth')).toHaveValue('18');
  await page.fill('#slider-input-gbBlockWidth', '8');
  await expect(page.locator('#slider-input-gbWidth')).toHaveValue('24');
  await page.fill('#slider-input-gbBlockHeight', '8');
  await expect(page.locator('#slider-input-gbHeight')).toHaveValue('32');
  await page.fill('#slider-input-gbWidth', '32');
  await expect(page.locator('#slider-input-gbCols')).toHaveValue('4');

  // Verify axe WCAG 2.2 AA compliance for Features tab in both dark and light themes
  for (const theme of THEMES) {
    await page.selectOption('#theme-select', theme);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await page.evaluate(() =>
      Promise.allSettled(document.getAnimations({ subtree: true }).map((anim) => anim.finished))
    );
    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(axe.violations, `features tab axe (${theme})`).toEqual([]);
  }

  // Solid bed clamping prevents clipping into the north baseboard radiator / wall
  await page.click('#tab-furniture');
  await page.locator('.catalog-card').first().click();
  await expect(page.locator('#selected-floating')).toBeVisible();
  await page.fill('#sel-z', '0');
  await page.locator('#sel-z').dispatchEvent('change');
  const clampedZ = Number(await page.locator('#sel-z').inputValue());
  expect(clampedZ).toBeGreaterThanOrEqual(42.8);

  // Inline editable angle input syncs with range slider
  await page.fill('#sel-angle-input', '90');
  await expect(page.locator('#sel-angle')).toHaveValue('90');

  expect(errors).toEqual([]);
});

test('labels Closet/Entry doors, configures glass block layout & block sizes, dressers, and room color presets', async ({
  page,
}) => {
  const errors = attachErrorCollector(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });

  // Both door labels are rendered in the 3D overlay
  await expect(page.locator('#labels-container')).toContainText('Closet Door');
  await expect(page.locator('#labels-container')).toContainText('Entry Door');

  // Glass block layout pattern & independent block width/height controls
  await page.click('#tab-features');
  await page.selectOption('#cfg-gb-layout', 'staggered');
  await page.fill('#slider-input-gbBlockWidth', '8');
  await expect(page.locator('#slider-input-gbWidth')).toHaveValue('16');
  await page.fill('#slider-input-gbBlockHeight', '8');
  await expect(page.locator('#slider-input-gbHeight')).toHaveValue('32');

  // Add a 3-Drawer Dresser and configure drawer layout, sizes, rows, and cols
  await page.click('#tab-furniture');
  await page.locator('.catalog-card', { hasText: '3-Drawer Dresser' }).click();
  await expect(page.locator('#sel-drawer-config')).toBeVisible();
  await page.selectOption('#sel-drawer-layout', 'mixed_grid');
  await page.selectOption('#sel-drawer-size', 'deep_bottom');
  await page.fill('#sel-drawer-rows', '4');
  await page.locator('#sel-drawer-rows').dispatchEvent('change');
  await page.fill('#sel-drawer-cols', '2');
  await page.locator('#sel-drawer-cols').dispatchEvent('change');

  // Room color presets include East wall light blue (#a8d5ee) and apply to selected dresser
  const lightBlueSwatch = page.locator(
    '#sel-color-presets button[aria-label="Apply room color #a8d5ee"]'
  );
  await expect(lightBlueSwatch).toBeVisible();
  await lightBlueSwatch.click();
  await expect(page.locator('#sel-color')).toHaveValue('#a8d5ee');

  // Zero axe violations with dresser config + room color presets visible in dark & light themes
  for (const theme of THEMES) {
    await page.selectOption('#theme-select', theme);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await page.evaluate(() =>
      Promise.allSettled(document.getAnimations({ subtree: true }).map((anim) => anim.finished))
    );
    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(axe.violations, `dresser/presets axe (${theme})`).toEqual([]);
  }

  expect(errors).toEqual([]);
});

test('toggles entry and closet doors open/closed for the closet easter egg', async ({ page }) => {
  const errors = attachErrorCollector(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });

  await page.click('#tab-features');
  const entryBtn = page.locator('#btn-toggle-entry-open');
  const closetBtn = page.locator('#btn-toggle-closet-open');
  await expect(entryBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(closetBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(closetBtn).toContainText('Closet Door: Open');

  await closetBtn.click();
  await expect(closetBtn).toHaveAttribute('aria-pressed', 'false');
  await expect(closetBtn).toContainText('Closet Door: Closed');

  await closetBtn.click();
  await expect(closetBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(closetBtn).toContainText('Closet Door: Open');

  await entryBtn.click();
  await expect(entryBtn).toHaveAttribute('aria-pressed', 'false');
  await expect(entryBtn).toContainText('Entry Door: Closed');

  for (const theme of THEMES) {
    await page.selectOption('#theme-select', theme);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await page.evaluate(() =>
      Promise.allSettled(document.getAnimations({ subtree: true }).map((anim) => anim.finished))
    );
    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(axe.violations, `door toggle axe (${theme})`).toEqual([]);
  }

  expect(errors).toEqual([]);
});

test('advances the internal clock at 20x speed (1 hr / 3 min) and shows monsters only between 8 PM and 7 AM', async ({
  page,
}) => {
  const errors = attachErrorCollector(page);
  await page.setViewportSize({ width: 1280, height: 800 });

  // Seed browser clock at 7:55 PM local time so 15 real seconds (at 20x) cross 8:00 PM
  await page.clock.install({ time: new Date(2026, 11, 27, 19, 55, 0) });
  await page.clock.pauseAt(new Date(2026, 11, 27, 19, 55, 0));
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#room-summary')).toContainText('7:55 PM');

  // Jump wall clock +15s (at 20x -> +5 simulated minutes -> 8:00 PM nighttime)
  await page.clock.setSystemTime(new Date(2026, 11, 27, 19, 55, 15));
  await page.clock.runFor(600);
  await expect(page.locator('#room-summary')).toContainText('8:00 PM');

  // Jump wall clock +33m15s from 7:55 PM start (at 20x -> +11h5m simulated -> 7:00 AM daytime)
  await page.clock.setSystemTime(new Date(2026, 11, 27, 20, 28, 15));
  await page.clock.runFor(600);
  await expect(page.locator('#room-summary')).toContainText('7:00 AM');

  expect(errors).toEqual([]);
});

test('imports a room scan via 6-char handoff code, previews 3D ghost overlay, applies to room, and passes axe WCAG 2.2 AA in dark and light themes', async ({
  page,
}) => {
  const errors = attachErrorCollector(page);
  await page.setViewportSize({ width: 1280, height: 800 });

  await page.route('**/api/vision/v1/handoff/AB3K7M', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        schemaVersion: 1,
        scanId: 'scan_e2e_ab3k7m',
        createdAt: '2026-12-28T21:00:00Z',
        sourceMode: 'arcore_depth_fused',
        deviceModel: 'Pixel 10a',
        roomDimsIn: { width: 120, length: 180, ceilingH: 96, kneeWallH: 60 },
        walls: [
          {
            wallId: 'north',
            wallWidthIn: 180,
            wallHeightIn: 96,
            scalePxPerIn: 10,
            reprojectionErrorPx: 0.8,
            depthCoverageRatio: 0.86,
            detectorUsed: 'edge_depth',
            baseboard: { heightIn: 4.5, protrusionIn: 0.6, confidence: 0.94 },
            features: [
              {
                id: 'e2e_door_1',
                kind: 'door',
                label: 'Entry Door',
                offsetIn: 6,
                widthIn: 34,
                heightIn: 80,
                bottomIn: 0,
                depthDeltaIn: -2.2,
                trimWidthIn: 3,
                hingeSide: 'right',
                confidence: 0.93,
              },
              {
                id: 'e2e_trim_1',
                kind: 'door_trim',
                label: 'Casing Trim',
                offsetIn: 3,
                widthIn: 40,
                heightIn: 83,
                bottomIn: 0,
                confidence: 0.72,
              },
            ],
            warnings: [],
          },
        ],
      }),
    });
  });

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#room-summary')).toContainText("9.0' × 14.0'");

  // Open Import Room Scan modal from Room tab
  await page.click('#tab-room');
  await page.click('#btn-import-room-scan');
  await expect(page.locator('#scan-import-modal')).toBeVisible();

  // Fetch mocked 6-char handoff code (normalized from lowercase with hyphen)
  await page.fill('#scan-handoff-code', 'ab3-k7m');
  await page.click('#btn-fetch-scan');

  // Verify loaded metadata, baseboard reading, and detected features render
  await expect(page.locator('#scan-review-section')).toBeVisible();
  await expect(page.locator('#scan-review-section')).toContainText('Pixel 10a');
  await expect(page.locator('#scan-review-section')).toContainText('Baseboard: 4.5" H');
  await expect(page.locator('#scan-review-section')).toContainText('Entry Door');
  await expect(page.locator('#scan-review-section')).toContainText('90%');
  await expect(page.locator('#scan-review-section')).toContainText('70%');

  // Audit open modal in dark theme
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-theme', 'dark');
  });
  await page.evaluate(() =>
    Promise.allSettled(document.getAnimations({ subtree: true }).map((anim) => anim.finished))
  );
  const darkAxe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    darkAxe.violations,
    `scan modal axe (dark): ${JSON.stringify(
      darkAxe.violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        nodes: v.nodes.map((n) => n.target),
      }))
    )}`
  ).toEqual([]);

  // Audit open modal in light theme
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-theme', 'light');
  });
  await page.evaluate(() =>
    Promise.allSettled(document.getAnimations({ subtree: true }).map((anim) => anim.finished))
  );
  const lightAxe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    lightAxe.violations,
    `scan modal axe (light): ${JSON.stringify(
      lightAxe.violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        nodes: v.nodes.map((n) => n.target),
      }))
    )}`
  ).toEqual([]);

  // Toggle 3D ghost overlay preview
  await page.click('#btn-scan-preview');
  await expect(page.locator('#btn-scan-preview')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#scan-import-modal')).toHaveClass(/is-previewing/);

  // Apply to Room and verify room summary updates
  await page.click('#btn-scan-apply');
  await expect(page.locator('#scan-import-modal')).toBeHidden();
  await expect(page.locator('#room-summary')).toContainText("10.0' × 15.0'");
  await expect(page.locator('#slider-input-width')).toHaveValue('120');
  await expect(page.locator('#slider-input-length')).toHaveValue('180');

  expect(errors).toEqual([]);
});

test('downloads page renders release manifest, APK link, SHA-256 checksums, and passes axe WCAG 2.2 AA', async ({
  page,
}) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));

  const mockSha = 'a1b2c3d4'.repeat(8);
  await page.route('**/downloads/manifest.json*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        schemaVersion: 1,
        appVersion: '1.0.25',
        commitSha: 'abcdef1234567890abcdef1234567890abcdef12',
        shortSha: 'abcdef1',
        builtAt: '2026-12-29T13:00:00Z',
        runId: '987654',
        androidSigningMode: 'debug',
        runUrl: 'https://github.com/peteclodi/3d-planner/releases/tag/latest',
        artifacts: [
          {
            id: 'android-room-scanner-apk',
            platform: 'android',
            format: 'apk',
            label: 'ARCore Room Scanner APK',
            filename: '3d-planner-room-scanner-android.apk',
            url: 'https://github.com/peteclodi/3d-planner/releases/download/latest/3d-planner-room-scanner-android.apk',
            arch: 'arm64-v8a / armeabi-v7a / x86_64',
            contentType: 'application/vnd.android.package-archive',
            sizeBytes: 19_922_944,
            sha256: mockSha,
            recommended: true,
          },
        ],
      }),
    });
  });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/downloads/');
  await expect(page.locator('#release-pill')).toContainText('v1.0.25');
  await expect(page.locator('#release-pill')).toContainText('abcdef1');
  await expect(page.locator('#btn-download-apk')).toHaveAttribute(
    'href',
    'https://github.com/peteclodi/3d-planner/releases/download/latest/3d-planner-room-scanner-android.apk'
  );
  await expect(page.locator('#apk-size')).toContainText('19.0 MB');
  await expect(page.locator('#checksum-list')).toContainText(mockSha);

  for (const theme of ['dark', 'light']) {
    await page.evaluate((t) => {
      document.documentElement.setAttribute('data-theme', t);
    }, theme);
    await page.evaluate(() =>
      Promise.allSettled(document.getAnimations({ subtree: true }).map((anim) => anim.finished))
    );
    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(
      axe.violations,
      `downloads page axe (${theme}): ${JSON.stringify(
        axe.violations.map((v) => ({
          id: v.id,
          impact: v.impact,
          nodes: v.nodes.map((n) => n.target),
        }))
      )}`
    ).toEqual([]);
  }

  expect(errors).toEqual([]);
});

test('mobile Pixel 7 Pro / Pixel 10a (412×915): compact top bar, 3-detent sheet, compact selection inspector & deselect pass WCAG 2.2 AA', async ({
  page,
}) => {
  const errors = attachErrorCollector(page);
  await page.setViewportSize({ width: 412, height: 915 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });

  await expect(page.locator('#btn-launch-android-scan')).toBeVisible();

  // Verify compact mobile top-bar stays sleek (<= 96px tall) so 3D viewport dominates
  const topBarHeight = await page.evaluate(() => {
    const el = document.querySelector('.top-bar');
    return el ? el.getBoundingClientRect().height : 999;
  });
  expect(topBarHeight).toBeLessThanOrEqual(96);

  // Open 3-detent mobile bottom sheet -> defaults to HALF detent without setting <main> inert
  await page.click('#toggle-sidebar-btn');
  await expect(page.locator('#sidebar')).toHaveAttribute('data-detent', 'half');
  await expect(page.locator('#sidebar-backdrop')).toBeHidden();
  const mainInertInHalf = await page.evaluate(() => Boolean(document.querySelector('main')?.inert));
  expect(mainInertInHalf).toBe(false);

  // Cycle HALF -> FULL (modal backdrop + inert) -> PEEK (non-modal 30dvh) -> HALF
  await page.click('#btn-cycle-sidebar-detent');
  await expect(page.locator('#sidebar')).toHaveAttribute('data-detent', 'full');
  await expect(page.locator('#sidebar-backdrop')).toBeVisible();

  await page.click('#btn-cycle-sidebar-detent');
  await expect(page.locator('#sidebar')).toHaveAttribute('data-detent', 'peek');
  await expect(page.locator('#sidebar-backdrop')).toBeHidden();

  await page.click('#btn-cycle-sidebar-detent');
  await expect(page.locator('#sidebar')).toHaveAttribute('data-detent', 'half');

  const screenshotDir = process.env.PLANNER_SCREENSHOT_DIR;
  if (screenshotDir) {
    await page.evaluate(() =>
      Promise.allSettled(document.getAnimations({ subtree: true }).map((anim) => anim.finished))
    );
    await page.screenshot({ path: `${screenshotDir}/mobile-412x915-sheet-half.png` });
  }

  // Add first catalog item -> closes mobile sheet automatically and opens compact selection bar
  const countBeforeAdd = await page.locator('#placed-items-list [role="listitem"]').count();
  await page.locator('.catalog-card').first().click();
  await expect(page.locator('#sidebar')).toHaveAttribute('data-detent', 'collapsed');
  await expect(page.locator('#selected-floating')).toBeVisible();
  await expect(page.locator('#selection-details-body')).toBeHidden();
  await expect(page.locator('#btn-toggle-selection-details')).toHaveAttribute(
    'aria-expanded',
    'false'
  );

  // Compact selection bar stays <= 155px tall on <= 640px
  const compactBarHeight = await page.evaluate(() => {
    const el = document.getElementById('selected-floating');
    return el ? el.getBoundingClientRect().height : 999;
  });
  expect(compactBarHeight).toBeLessThanOrEqual(155);

  if (screenshotDir) {
    await page.evaluate(() =>
      Promise.allSettled(document.getAnimations({ subtree: true }).map((anim) => anim.finished))
    );
    await page.screenshot({ path: `${screenshotDir}/mobile-412x915-selection-compact.png` });
  }

  // Expand details body, verify >= 36px room color preset swatches, and run axe in dark & light themes
  await page.click('#btn-toggle-selection-details');
  await expect(page.locator('#selection-details-body')).toBeVisible();
  await expect(page.locator('#btn-toggle-selection-details')).toHaveAttribute(
    'aria-expanded',
    'true'
  );

  const swatchSize = await page.evaluate(() => {
    const swatch = document.querySelector('#sel-color-presets .color-preset-swatch');
    if (!swatch) {
      return { width: 0, height: 0 };
    }
    const r = swatch.getBoundingClientRect();
    return { width: r.width, height: r.height };
  });
  expect(swatchSize.width).toBeGreaterThanOrEqual(36);
  expect(swatchSize.height).toBeGreaterThanOrEqual(36);

  for (const theme of THEMES) {
    await page.evaluate((t) => {
      document.documentElement.setAttribute('data-theme', t);
    }, theme);
    await page.evaluate(() =>
      Promise.allSettled(document.getAnimations({ subtree: true }).map((anim) => anim.finished))
    );
    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(axe.violations, `mobile 412x915 expanded selection axe (${theme})`).toEqual([]);
  }

  // Separate Deselect (✕) closes inspector WITHOUT deleting the newly added furniture item
  await page.click('#btn-deselect-item');
  await expect(page.locator('#selected-floating')).toBeHidden();
  await page.click('#toggle-sidebar-btn');
  await expect(page.locator('#placed-items-list [role="listitem"]')).toHaveCount(
    countBeforeAdd + 1
  );

  expect(errors).toEqual([]);
});

test('auto-opens ScanImportModalView, fetches scan, cleans URL, and enables 3D ghost preview on inbound /?handoffCode=AB3K7M', async ({
  page,
}) => {
  const errors = attachErrorCollector(page);
  await page.setViewportSize({ width: 412, height: 915 });

  await page.route('**/api/vision/v1/handoff/AB3K7M', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        schemaVersion: 1,
        scanId: 'scan_deeplink_ab3k7m',
        createdAt: '2027-01-01T21:00:00Z',
        sourceMode: 'arcore_depth_fused',
        deviceModel: 'Pixel 10a',
        roomDimsIn: { width: 120, length: 180, ceilingH: 96, kneeWallH: 60 },
        walls: [
          {
            wallId: 'north',
            wallWidthIn: 180,
            wallHeightIn: 96,
            scalePxPerIn: 10,
            reprojectionErrorPx: 0.7,
            depthCoverageRatio: 0.88,
            detectorUsed: 'edge_depth',
            baseboard: { heightIn: 4.5, protrusionIn: 0.6, confidence: 0.94 },
            features: [],
            warnings: [],
          },
        ],
      }),
    });
  });

  await page.goto('/?handoffCode=ab3-k7m&roomId=kids-bedroom', { waitUntil: 'domcontentloaded' });

  await expect(page.locator('#scan-import-modal')).toBeVisible();
  await expect(page.locator('#scan-handoff-code')).toHaveValue('AB3K7M');
  await expect(page.locator('#scan-review-section')).toContainText('scan_deeplink_ab3k7m');
  await expect(page.locator('#btn-scan-preview')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#scan-import-modal')).toHaveClass(/is-previewing/);

  // URL cleaned of handoffCode via history.replaceState
  const currentSearch = await page.evaluate(() => window.location.search);
  expect(currentSearch).not.toContain('handoffCode');
  expect(currentSearch).toContain('roomId=kids-bedroom');

  const screenshotDir = process.env.PLANNER_SCREENSHOT_DIR;
  if (screenshotDir) {
    await page.screenshot({ path: `${screenshotDir}/mobile-412x915-inbound-handoff-preview.png` });
  }

  expect(errors).toEqual([]);
});

test('renders /downloads?handoff=1 2-step guided sideload & auto-resume banner and passes axe WCAG 2.2 AA in dark & light themes', async ({
  page,
}) => {
  const errors = attachErrorCollector(page);
  await page.route('**/downloads/manifest.json*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        schemaVersion: 1,
        appVersion: '1.0.26',
        commitSha: 'abcdef1234567890abcdef1234567890abcdef12',
        shortSha: 'abcdef1',
        builtAt: '2027-01-01T18:00:00Z',
        runId: '987655',
        androidSigningMode: 'release',
        runUrl: 'https://github.com/peteclodi/3d-planner/releases/tag/latest',
        artifacts: [
          {
            id: 'android-room-scanner-apk',
            platform: 'android',
            format: 'apk',
            label: 'ARCore Room Scanner APK',
            filename: '3d-planner-room-scanner-android.apk',
            url: 'https://github.com/peteclodi/3d-planner/releases/download/latest/3d-planner-room-scanner-android.apk',
            arch: 'arm64-v8a',
            contentType: 'application/vnd.android.package-archive',
            sizeBytes: 19_922_944,
            sha256: 'a1b2c3d4'.repeat(8),
            recommended: true,
          },
        ],
      }),
    });
  });

  await page.setViewportSize({ width: 412, height: 915 });
  await page.goto(
    '/downloads/?handoff=1&roomId=master&roomName=Bedroom&widthIn=120&lengthIn=180&ceilingHIn=96&kneeWallHIn=60&returnPath=%2F',
    { waitUntil: 'domcontentloaded' }
  );

  await expect(page.locator('#handoff-resume-banner')).toBeVisible();
  await expect(page.locator('#handoff-room-context')).toContainText('120" × 180"');
  await expect(page.locator('#btn-handoff-launch-scan')).toHaveAttribute(
    'href',
    /^intent:\/\/scan\?.*#Intent;scheme=threedplanner;package=com\.threedplanner\.roomscanner;S\.browser_fallback_url=.*;end$/
  );

  // Simulate Step 1 download tap followed by visibilitychange return from APK installer
  await page.evaluate(() => {
    const step1 = document.getElementById('btn-handoff-download-apk');
    step1?.addEventListener('click', (e) => e.preventDefault(), { once: true });
    step1?.click();
    document.dispatchEvent(new Event('visibilitychange'));
  });

  await expect(page.locator('#handoff-step-launch')).toHaveClass(/is-ready-to-launch/);
  await expect(page.locator('#handoff-resume-status')).toContainText('Step 2');

  const screenshotDir = process.env.PLANNER_SCREENSHOT_DIR;
  if (screenshotDir) {
    await page.screenshot({ path: `${screenshotDir}/mobile-412x915-downloads-handoff.png` });
  }

  for (const theme of THEMES) {
    await page.evaluate((t) => {
      document.documentElement.setAttribute('data-theme', t);
    }, theme);
    await page.evaluate(() =>
      Promise.allSettled(document.getAnimations({ subtree: true }).map((anim) => anim.finished))
    );
    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(axe.violations, `downloads handoff banner axe (${theme})`).toEqual([]);
  }

  // Dismiss hides banner and clears pending handoff localStorage
  await page.click('#btn-handoff-dismiss');
  await expect(page.locator('#handoff-resume-banner')).toBeHidden();
  const storedAfterDismiss = await page.evaluate(() =>
    window.localStorage.getItem('3d_planner_pending_scan_handoff_v1')
  );
  expect(storedAfterDismiss).toBeNull();

  expect(errors).toEqual([]);
});

/**
 * @param {import('@playwright/test').Page} page
 * @param {{ name: string, width: number, height: number }} vp
 * @param {string | undefined} screenshotDir
 */
async function verifyShareHouseModalFlow(page, vp, screenshotDir) {
  await page.click('#btn-open-share-house');
  await expect(page.locator('#share-house-modal')).toBeVisible();
  await expect(page.locator('#share-house-link-input')).toHaveValue(/\?houseId=house-mem-1$/);

  await page.fill('#share-invite-email', 'wife.clodi@gmail.com');
  await page.selectOption('#share-invite-role', 'viewer');
  await page.click('#btn-send-house-invite');
  await expect(page.locator('#share-invites-list')).toContainText('w***@gmail.com');
  await expect(page.locator('#share-invites-list')).toContainText('Viewer');

  await page.fill('#share-invite-email', 'son.clodi@gmail.com');
  await page.selectOption('#share-invite-role', 'editor');
  await page.click('#btn-send-house-invite');
  await expect(page.locator('#share-invites-list')).toContainText('s***@gmail.com');
  await expect(page.locator('#share-invites-list')).toContainText('Editor');

  const rawInviteeCheck = await page.evaluate(() => {
    const text = document.body.innerText || '';
    return text.includes('wife.clodi@gmail.com') || text.includes('son.clodi@gmail.com');
  });
  expect(rawInviteeCheck).toBe(false);

  if (screenshotDir && vp.width === 412) {
    await page.evaluate(() =>
      Promise.allSettled(document.getAnimations({ subtree: true }).map((anim) => anim.finished))
    );
    await page.screenshot({ path: `${screenshotDir}/mobile-412x915-share-house-modal.png` });
  }

  for (const theme of THEMES) {
    await page.evaluate((t) => {
      document.documentElement.setAttribute('data-theme', t);
    }, theme);
    await page.evaluate(() =>
      Promise.allSettled(document.getAnimations({ subtree: true }).map((anim) => anim.finished))
    );
    const shareAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(shareAxe.violations, `ShareHouseModalView axe (${vp.name}/${theme})`).toEqual([]);
  }

  await page.click('#btn-close-share-modal');
  await expect(page.locator('#share-house-modal')).toBeHidden();
}

/**
 * @param {import('@playwright/test').Page} page
 * @param {{ name: string, width: number, height: number }} vp
 * @param {import('@playwright/test').Locator} trigger
 * @param {string | undefined} screenshotDir
 */
async function verifyViewerReadOnlyAndSignOutFlow(page, vp, trigger, screenshotDir) {
  await page.evaluate(() => {
    const repo = window.__3D_PLANNER_ACTIVE_CLOUD_REPO__;
    const map = repo?.inspectHouses?.();
    const shared = map?.get('house-e2e-shared-viewer');
    if (shared) {
      shared.houseDoc.members['uid-e2e-owner'] = {
        role: 'viewer',
        displayName: 'Pete',
        joinedAt: Date.now(),
      };
      shared.houseDoc.memberUids.push('uid-e2e-owner');
    }
  });
  await page.evaluate(async () => {
    const repo = window.__3D_PLANNER_ACTIVE_CLOUD_REPO__;
    await repo?.signInWithGoogle?.();
  });

  await trigger.click();
  await expect(page.locator('#account-popover')).toBeVisible();
  await page.selectOption('#account-house-select', 'house-e2e-shared-viewer');
  await expect(page.locator('#account-role-badge')).toHaveText('Viewer');
  await expect(page.locator('#account-sync-pill')).toHaveText('Read-Only');
  await page.click('#btn-close-account-popover');

  await expect(page.locator('#viewer-readonly-banner')).toBeVisible();
  await expect(page.locator('#viewer-readonly-banner')).toContainText(
    'Viewing Shared House (Read-Only)'
  );
  await expect(page.locator('#room-summary')).toContainText("11.0' × 15.0'");

  await expect(page.locator('#btn-photo-layout')).toBeDisabled();
  await expect(page.locator('#btn-clear-furniture')).toBeDisabled();
  await expect(page.locator('#btn-launch-android-scan')).toBeDisabled();
  await page.click('[data-camera-preset="top"]');

  const isCompact = vp.width <= 1024;
  if (isCompact) {
    await page.click('#toggle-sidebar-btn');
  }
  await page.click('#tab-furniture');
  await expect(page.locator('.catalog-card').first()).toBeDisabled();

  await page.click('#opt-ceiling');
  await expect(page.locator('#opt-ceiling')).toBeChecked();

  await page.locator('#placed-items-list button[data-action="select"]').first().click();
  if (isCompact) {
    await page.click('#close-sidebar-btn');
  }

  await expect(page.locator('#selected-floating')).toBeVisible();
  await expect(page.locator('#btn-delete-selected')).toBeDisabled();
  await expect(page.locator('#btn-nudge-right')).toBeDisabled();
  await expect(page.locator('#btn-deselect-item')).toBeEnabled();

  if (screenshotDir) {
    await page.evaluate(() =>
      Promise.allSettled(document.getAnimations({ subtree: true }).map((anim) => anim.finished))
    );
    const filename =
      vp.width === 412
        ? 'mobile-412x915-viewer-readonly.png'
        : 'desktop-1280x800-viewer-readonly.png';
    await page.screenshot({ path: `${screenshotDir}/${filename}` });
  }

  for (const theme of THEMES) {
    await page.selectOption('#theme-select', theme);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await page.evaluate(() =>
      Promise.allSettled(document.getAnimations({ subtree: true }).map((anim) => anim.finished))
    );
    const viewerAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(viewerAxe.violations, `Viewer Read-Only mode axe (${vp.name}/${theme})`).toEqual([]);
  }

  await trigger.click();
  await expect(page.locator('#account-popover')).toBeVisible();
  await page.click('#btn-sign-out');

  await expect(trigger).toContainText('Guest · Local');
  await expect(page.locator('#viewer-readonly-banner')).toBeHidden();
  await expect(page.locator('#btn-photo-layout')).toBeEnabled();
}

test('Google SSO, Guest-to-Cloud promotion, ShareHouseModalView family invites, Viewer Read-Only mode & Sign-Out pass axe WCAG 2.2 AA (412×915 & 1280×800, dark & light)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = attachErrorCollector(page);
  const screenshotDir = process.env.PLANNER_SCREENSHOT_DIR;

  await page.addInitScript(() => {
    window.__3D_PLANNER_TEST_CLOUD_REPO__ = {
      testUser: {
        uid: 'uid-e2e-owner',
        email: 'pete.clodi@gmail.com',
        displayName: 'Pete',
        emailVerified: true,
        idToken: 'e2e-rs256-token',
      },
      houses: [
        {
          houseId: 'house-e2e-shared-viewer',
          name: 'Grandma House',
          ownerUid: 'uid-grandma',
          members: {
            'uid-grandma': { role: 'owner', displayName: 'Grandma' },
          },
          roomConfig: { width: 132, length: 180, ceilingH: 96, kneeWallH: 60 },
          furniture: [
            {
              id: 'shared-bed-1',
              type: 'house_bed',
              name: 'Pink House Bed',
              w: 42,
              d: 78,
              h: 62,
              x: 66,
              z: 90,
              angle: 0,
              color: '#f5b8c2',
            },
          ],
          invites: [],
        },
      ],
    };
  });

  for (const vp of [
    { name: 'mobile-pixel', width: 412, height: 915 },
    { name: 'desktop', width: 1280, height: 800 },
  ]) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    const trigger = page.locator('#btn-account-trigger');
    await expect(trigger).toBeVisible();
    await expect(trigger).toContainText('Guest · Local');
    if (vp.width <= 640) {
      const box = await trigger.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }

    if (vp.width <= 1024) {
      await page.click('#toggle-sidebar-btn');
    }
    await page.click('#tab-room');
    await page.fill('#slider-input-width', '120');
    await expect(page.locator('#room-summary')).toContainText("10.0' × 14.0'");
    if (vp.width <= 1024) {
      await page.click('#close-sidebar-btn');
    }

    await trigger.click();
    await expect(page.locator('#account-popover')).toBeVisible();
    await page.click('#btn-google-sign-in');

    await expect(page.locator('#account-masked-email')).toHaveText('p***@gmail.com');
    await expect(page.locator('#account-role-badge')).toHaveText('Owner');
    await expect(page.locator('#account-sync-pill')).toHaveText('Synced');
    await expect(page.locator('#room-summary')).toContainText("10.0' × 14.0'");

    const storageAndPiiCheck = await page.evaluate(() => {
      const bodyText = document.body.innerText || '';
      const allKeys = [...Object.keys(window.localStorage), ...Object.keys(window.sessionStorage)];
      return {
        hasRawOwnerEmail: bodyText.includes('pete.clodi@gmail.com'),
        hasTokenInStorage: allKeys.some(
          (k) => k.toLowerCase().includes('token') || k.toLowerCase().includes('firebase:auth')
        ),
      };
    });
    expect(storageAndPiiCheck.hasRawOwnerEmail).toBe(false);
    expect(storageAndPiiCheck.hasTokenInStorage).toBe(false);

    await verifyShareHouseModalFlow(page, vp, screenshotDir);
    await verifyViewerReadOnlyAndSignOutFlow(page, vp, trigger, screenshotDir);
  }

  expect(errors).toEqual([]);
});

/**
 * @param {import('@playwright/test').Page} page
 * @param {string} label
 */
async function assertAxeDarkAndLight(page, label) {
  for (const theme of THEMES) {
    await page.selectOption('#theme-select', theme);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await page.evaluate(() =>
      Promise.allSettled(document.getAnimations({ subtree: true }).map((anim) => anim.finished))
    );
    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(axe.violations, `${label} axe (${theme})`).toEqual([]);
  }
}

/**
 * @param {import('@playwright/test').Page} page
 * @param {string | undefined} screenshotDir
 * @param {string} filename
 */
async function captureOptionalScreenshot(page, screenshotDir, filename) {
  if (!screenshotDir) {
    return;
  }
  await page.evaluate(() =>
    Promise.allSettled(document.getAnimations({ subtree: true }).map((anim) => anim.finished))
  );
  await page.screenshot({ path: `${screenshotDir}/${filename}` });
}

test('Phase 3 Whole-House: + Room, + Floor, Snap Doorway 3D Dollhouse, House Stack & 3D spatial comment threads pass axe WCAG 2.2 AA', async ({
  page,
}) => {
  const errors = attachErrorCollector(page);
  const screenshotDir = process.env.PLANNER_SCREENSHOT_DIR;

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });

  // 1. Add a second room (Kitchen) on Main Floor
  await page.click('#btn-open-add-room');
  await expect(page.locator('#add-room-popover')).toBeVisible();
  await page.selectOption('#add-room-type', 'kitchen');
  await page.fill('#add-room-name', 'Family Kitchen');
  await page.click('#btn-submit-add-room');

  await expect(page.locator('#house-room-select')).toContainText('Family Kitchen');
  await expect(page.locator('#room-summary')).toContainText('Family Kitchen');

  // 2. Snap Family Kitchen doorway to Main Room Entry Door -> switches to Floor 3D Dollhouse
  await page.click('#btn-open-snap-doorway');
  await expect(page.locator('#snap-doorway-popover')).toBeVisible();
  await page.click('#btn-submit-snap-doorway');

  await expect(page.locator('#btn-view-floor-dollhouse')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#labels-container')).toContainText('Main Room');
  await expect(page.locator('#labels-container')).toContainText('Family Kitchen');

  await captureOptionalScreenshot(
    page,
    screenshotDir,
    'desktop-1280x800-floor-dollhouse-snapped.png'
  );

  // 3. Add a second floor (Upper Floor) and switch across House 3D Stack -> Floor 3D -> Focused Room
  await page.click('#btn-open-add-floor');
  await expect(page.locator('#add-floor-popover')).toBeVisible();
  await page.fill('#add-floor-name', 'Upper Floor');
  await page.click('#btn-submit-add-floor');
  await expect(page.locator('#house-floor-select')).toContainText('Upper Floor');

  await page.click('#btn-view-house-stack');
  await expect(page.locator('#btn-view-house-stack')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#labels-container')).toContainText('Main Floor · Main Room');
  await expect(page.locator('#labels-container')).toContainText('Upper Floor');

  // Switch back to Main Floor Dollhouse and drop a 3D comment pin + threaded reply
  await page.selectOption('#house-floor-select', 'floor-main');
  await page.click('#btn-view-floor-dollhouse');

  await page.click('#btn-add-comment-pin');
  await expect(page.locator('#btn-add-comment-pin')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#comment-pin-banner')).toBeVisible();

  await page.locator('#canvas-container canvas').click({ position: { x: 460, y: 420 } });
  await expect(page.locator('#comment-composer-modal')).toBeVisible();
  await page.fill('#comment-composer-input', 'Check island walkway clearance near doorway.');
  await page.click('#btn-submit-pin-comment');

  await expect(page.locator('.comment-pin-btn')).toHaveCount(1);
  await expect(page.locator('#btn-open-comments-tab')).toHaveText('Comments (1)');

  await page.click('#btn-open-comments-tab');
  await page.click('#btn-comments-scope-house');
  await expect(page.locator('#comments-thread-list')).toContainText(
    'Check island walkway clearance near doorway.'
  );

  await captureOptionalScreenshot(
    page,
    screenshotDir,
    'desktop-1280x800-comments-pins-and-threads.png'
  );

  await assertAxeDarkAndLight(page, 'Phase 3 desktop Dollhouse + 3D comments');
  expect(errors).toEqual([]);
});

test('Phase 3 Viewer Read-Only 3D Commenting (412×915 & 1280×800): Viewer switches rooms/Dollhouse, pins 3D comment & reply while edits stay locked', async ({
  page,
}) => {
  const errors = attachErrorCollector(page);
  const screenshotDir = process.env.PLANNER_SCREENSHOT_DIR;

  await page.addInitScript(() => {
    window.__3D_PLANNER_TEST_CLOUD_REPO__ = {
      startSignedIn: true,
      testUser: {
        uid: 'uid-e2e-viewer',
        email: 'wife.clodi@gmail.com',
        displayName: 'Sarah',
        emailVerified: true,
        idToken: 'e2e-viewer-rs256',
      },
      houses: [
        {
          houseId: 'house-shared-v2',
          name: 'Clodi Family House',
          ownerUid: 'uid-pete',
          members: {
            'uid-pete': { role: 'owner', displayName: 'Pete' },
            'uid-e2e-viewer': { role: 'viewer', displayName: 'Sarah' },
          },
          floors: [{ id: 'floor-main', name: 'Main Floor', levelIndex: 1, elevationIn: 0 }],
          rooms: [
            {
              id: 'room-main',
              floorId: 'floor-main',
              name: 'Kids Bedroom',
              roomType: 'bedroom',
              floorTransform: { originXIn: 0, originZIn: 0, rotationDeg: 0 },
              legacyRoomConfig: { width: 108, length: 168, ceilingH: 96, kneeWallH: 60 },
              furniture: [
                {
                  id: 'bed-kids-1',
                  type: 'house_bed',
                  name: 'Pink House Bed',
                  w: 42,
                  d: 78,
                  h: 62,
                  x: 54,
                  z: 84,
                  angle: 0,
                  color: '#f5b8c2',
                },
              ],
            },
            {
              id: 'room-playroom',
              floorId: 'floor-main',
              name: 'Playroom',
              roomType: 'living_room',
              floorTransform: { originXIn: 112.5, originZIn: 0, rotationDeg: 0 },
              legacyRoomConfig: { width: 144, length: 168, ceilingH: 96, kneeWallH: 96 },
              furniture: [],
            },
          ],
        },
      ],
    };
  });

  for (const vp of [
    { name: 'mobile-pixel', width: 412, height: 915 },
    { name: 'desktop', width: 1280, height: 800 },
  ]) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto('/?houseId=house-shared-v2', { waitUntil: 'domcontentloaded' });

    await expect(page.locator('#viewer-readonly-banner')).toBeVisible();
    await expect(page.locator('#btn-open-add-floor')).toBeDisabled();
    await expect(page.locator('#btn-open-add-room')).toBeDisabled();
    await expect(page.locator('#btn-open-snap-doorway')).toBeDisabled();
    await expect(page.locator('#btn-photo-layout')).toBeDisabled();

    // Viewer switches between Kids Bedroom and Playroom and toggles Floor 3D Dollhouse
    await page.selectOption('#house-room-select', 'room-playroom');
    await expect(page.locator('#room-summary')).toContainText('Playroom');
    await page.click('#btn-view-floor-dollhouse');
    await expect(page.locator('#btn-view-floor-dollhouse')).toHaveAttribute('aria-pressed', 'true');
    await page.selectOption('#house-room-select', 'room-main');
    await page.click('#btn-view-focused-room');

    // Viewer drops a 3D comment pin on the scene and posts a comment
    await page.click('#btn-add-comment-pin');
    await page.locator('#canvas-container canvas').click({
      position: { x: Math.round(vp.width * 0.5), y: Math.round(vp.height * 0.52) },
    });
    await expect(page.locator('#comment-composer-modal')).toBeVisible();
    const noteText = `Viewer note (${vp.name}): keep reading lamp by the bed!`;
    await page.fill('#comment-composer-input', noteText);
    await page.click('#btn-submit-pin-comment');

    await expect(page.locator('.comment-pin-btn').first()).toBeVisible();

    // Open Comments tab -> post a threaded reply & fly to 3D pin
    await page.click('#btn-open-comments-tab');
    await page.click('#btn-comments-scope-house');
    await expect(page.locator('#comments-thread-list')).toContainText(noteText);

    await page.locator('#comments-thread-list [data-comment-action="reply"]').last().click();
    await page
      .locator('#comments-thread-list textarea[data-reply-input]')
      .fill('Adding star rug idea too!');
    await page.locator('#comments-thread-list button[data-reply-submit]').click();
    await expect(page.locator('#comments-thread-list')).toContainText('Adding star rug idea too!');

    if (vp.width === 412) {
      await captureOptionalScreenshot(
        page,
        screenshotDir,
        'mobile-412x915-viewer-3d-commenting.png'
      );
    }

    await page.locator('#comments-thread-list [data-comment-action="focus-3d"]').last().click();

    await assertAxeDarkAndLight(page, `Phase 3 Viewer 3D commenting (${vp.name})`);
  }

  expect(errors).toEqual([]);
});

test('Phase 4 AR N-Gon Perimeter Scan: 6-corner L-shaped 2D SVG mini-map, accuracy badges, 3D polygon ghost preview & applied 3D L-shaped room pass axe WCAG 2.2 AA', async ({
  page,
}) => {
  const errors = attachErrorCollector(page);
  const screenshotDir = process.env.PLANNER_SCREENSHOT_DIR;

  await page.route('**/api/vision/v1/handoff/6PSHAP', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        schemaVersion: 2,
        scanId: 'scan_lshape_pixel7pro',
        createdAt: '2027-01-01T23:00:00Z',
        sourceMode: 'arcore_depth_fused',
        deviceModel: 'Pixel 7 Pro',
        loopClosureErrorIn: 1.2,
        tapeCalibrated: true,
        roomDimsIn: { width: 144, length: 168, ceilingH: 96 },
        perimeterVerticesIn: [
          { xIn: 0, zIn: 0 },
          { xIn: 144, zIn: 0 },
          { xIn: 144, zIn: 108 },
          { xIn: 96, zIn: 108 },
          { xIn: 96, zIn: 168 },
          { xIn: 0, zIn: 168 },
        ],
        walls: [
          {
            wallId: 'north',
            wallWidthIn: 108,
            wallHeightIn: 96,
            scalePxPerIn: 10.5,
            reprojectionErrorPx: 0.6,
            depthCoverageRatio: 0.91,
            detectorUsed: 'edge_depth',
            baseboard: { heightIn: 4.5, protrusionIn: 0.6, confidence: 0.93 },
            features: [
              {
                id: 'feat_lshape_door',
                kind: 'door',
                label: 'Entry Door',
                offsetIn: 24,
                widthIn: 32,
                heightIn: 80,
                bottomIn: 0,
                depthDeltaIn: -1.5,
                trimWidthIn: 3,
                hingeSide: 'right',
                confidence: 0.92,
              },
            ],
            warnings: [],
          },
          {
            wallId: 'west',
            wallWidthIn: 144,
            wallHeightIn: 96,
            scalePxPerIn: 10.2,
            reprojectionErrorPx: 0.7,
            depthCoverageRatio: 0.89,
            detectorUsed: 'edge_depth',
            baseboard: { heightIn: 4.5, protrusionIn: 0.6, confidence: 0.9 },
            features: [
              {
                id: 'feat_lshape_win',
                kind: 'window',
                label: 'Alcove Window',
                offsetIn: 36,
                widthIn: 48,
                heightIn: 44,
                bottomIn: 32,
                depthDeltaIn: -3,
                trimWidthIn: 3,
                confidence: 0.88,
              },
            ],
            warnings: [],
          },
        ],
      }),
    });
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });

  await page.click('#tab-room');
  await page.click('#btn-import-room-scan');
  await expect(page.locator('#scan-import-modal')).toBeVisible();

  await page.fill('#scan-handoff-code', '6PSHAP');
  await page.click('#btn-fetch-scan');

  // Verify AR Perimeter Summary, Accuracy Badges & 2D SVG Mini-Floorplan (built via createElementNS)
  await expect(page.locator('#scan-polygon-card')).toBeVisible();
  await expect(page.locator('#scan-polygon-card')).toContainText('6-Corner Polygon Perimeter');
  await expect(page.locator('#scan-loop-drift-badge')).toHaveText('Loop drift: 1.2"');
  await expect(page.locator('#scan-calibration-badge')).toHaveText('Tape Calibrated');
  await expect(page.locator('#scan-polygon-edges-list')).toContainText("W1: 12.0'");
  await expect(page.locator('#scan-polygon-edges-list')).toContainText("W6: 14.0'");

  const svgCheck = await page.evaluate(() => {
    const svg = document.getElementById('scan-perimeter-svg');
    const poly = svg?.querySelector('polygon.scan-svg-polygon');
    const circles = svg?.querySelectorAll('circle.scan-svg-vertex') ?? [];
    return {
      ns: svg?.namespaceURI ?? '',
      hasPoints: Boolean(poly?.getAttribute('points')?.length),
      vertexCount: circles.length,
    };
  });
  expect(svgCheck).toEqual({
    ns: 'http://www.w3.org/2000/svg',
    hasPoints: true,
    vertexCount: 6,
  });

  // Enable 3D Polygon Ghost Preview and run Axe in dark & light themes
  await page.click('#btn-scan-preview');
  await expect(page.locator('#btn-scan-preview')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#scan-import-modal')).toHaveClass(/is-previewing/);
  await page.locator('#scan-polygon-card').evaluate((el) => {
    el.scrollIntoView({ block: 'center' });
  });

  for (const theme of THEMES) {
    await page.evaluate((t) => {
      document.documentElement.setAttribute('data-theme', t);
    }, theme);
    await page.evaluate(() =>
      Promise.allSettled(document.getAnimations({ subtree: true }).map((anim) => anim.finished))
    );
    const modalAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(modalAxe.violations, `Phase 4 L-shape scan modal axe (${theme})`).toEqual([]);
  }

  await page.evaluate(() => {
    document.documentElement.setAttribute('data-theme', 'dark');
  });
  await captureOptionalScreenshot(
    page,
    screenshotDir,
    'desktop-1280x800-lshape-scan-svg-and-ghost.png'
  );

  // Apply to Room -> converts active room into a 3D 6-corner L-shaped polygon room!
  await page.click('#btn-scan-apply');
  await expect(page.locator('#scan-import-modal')).toBeHidden();
  await expect(page.locator('#labels-container')).toContainText("6-Corner Polygon (12.0' × 14.0')");

  await captureOptionalScreenshot(
    page,
    screenshotDir,
    'desktop-1280x800-applied-3d-lshape-room.png'
  );

  // Also verify Floor 3D Dollhouse view with the 6-corner L-shaped room and run Axe in dark & light
  await page.click('#btn-view-floor-dollhouse');
  await expect(page.locator('#btn-view-floor-dollhouse')).toHaveAttribute('aria-pressed', 'true');
  await assertAxeDarkAndLight(page, 'Phase 4 applied 3D L-shape room');

  expect(errors).toEqual([]);
});

test('Phase 5 PBR Material Swatch Import & Flooring Library: imports sampled wall paint (#b8d4e3) + <64KB 256x256 WebP oak swatch, switches Hardwood Plank / Herringbone, and passes axe WCAG 2.2 AA', async ({
  page,
}) => {
  const errors = attachErrorCollector(page);
  const screenshotDir = process.env.PLANNER_SCREENSHOT_DIR;

  await page.addInitScript(() => {
    globalThis.__3D_PLANNER_TEST_CLOUD_REPO__ = {
      startSignedIn: true,
      testUser: {
        uid: 'uid-phase5-owner',
        email: 'pete.clodi@gmail.com',
        displayName: 'Pete',
        emailVerified: true,
      },
      houses: [
        {
          houseId: 'house-phase5-pbr',
          name: 'Oak & Linen House',
          ownerUid: 'uid-phase5-owner',
          members: {
            'uid-phase5-owner': { role: 'owner', displayName: 'Pete' },
          },
        },
      ],
    };
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#account-trigger-label')).toContainText('Oak & Linen House');

  // Synthesize a genuine browser-encoded 256x256 (< 64 KB) seamless oak WebP swatch via Chromium <canvas>
  const oakWebpInfo = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    if (!ctx) {
      throw new Error('Missing 2D canvas context');
    }
    ctx.fillStyle = '#c8a375';
    ctx.fillRect(0, 0, 256, 256);
    for (let row = 0; row < 4; row += 1) {
      const y0 = row * 64;
      ctx.fillStyle = row % 2 === 0 ? '#cfa97b' : '#be9667';
      ctx.fillRect(0, y0, 256, 62);
      ctx.fillStyle = '#7d5a34';
      ctx.fillRect(0, y0 + 62, 256, 2);
      for (let g = 0; g < 18; g += 1) {
        ctx.strokeStyle = g % 2 === 0 ? 'rgba(115, 78, 40, 0.25)' : 'rgba(235, 205, 168, 0.22)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(0, y0 + 3 + g * 3.2);
        ctx.bezierCurveTo(85, y0 + g * 3.2 + 4, 170, y0 + g * 3.2 - 4, 256, y0 + 3 + g * 3.2);
        ctx.stroke();
      }
    }
    const dataUrl = c.toDataURL('image/webp', 0.82);
    const base64 = dataUrl.replace(/^data:image\/webp;base64,/, '');
    const byteLen = Math.floor((base64.length * 3) / 4);
    return { base64, byteLen, startsWithRiff: base64.startsWith('UklGR') };
  });
  expect(oakWebpInfo.startsWithRiff).toBe(true);
  expect(oakWebpInfo.byteLen).toBeGreaterThan(24);
  expect(oakWebpInfo.byteLen).toBeLessThan(65535);

  await page.route('**/api/vision/v1/handoff/5SWATC', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        schemaVersion: 2,
        scanId: 'scan_phase5_oak_paint',
        createdAt: '2027-01-02T01:00:00Z',
        sourceMode: 'arcore_depth_fused',
        deviceModel: 'Pixel 7 Pro',
        loopClosureErrorIn: 0.9,
        tapeCalibrated: true,
        roomDimsIn: { width: 120, length: 168, ceilingH: 96, kneeWallH: 60 },
        walls: [
          {
            wallId: 'north',
            wallWidthIn: 168,
            wallHeightIn: 96,
            scalePxPerIn: 10.4,
            reprojectionErrorPx: 0.5,
            depthCoverageRatio: 0.93,
            detectorUsed: 'edge_depth',
            baseboard: { heightIn: 4.5, protrusionIn: 0.6, confidence: 0.95 },
            sampledWallColorHex: '#b8d4e3',
            sampledTrimColorHex: '#f5f5f0',
            estimatedRoughness: 0.82,
            colorConfidence: 0.94,
            features: [],
            warnings: [],
          },
          {
            wallId: 'east',
            wallWidthIn: 120,
            wallHeightIn: 96,
            scalePxPerIn: 10.2,
            reprojectionErrorPx: 0.6,
            depthCoverageRatio: 0.91,
            detectorUsed: 'edge_depth',
            baseboard: { heightIn: 4.5, protrusionIn: 0.6, confidence: 0.92 },
            sampledWallColorHex: '#b8d4e3',
            estimatedRoughness: 0.82,
            colorConfidence: 0.91,
            features: [],
            warnings: [],
          },
        ],
        sampledMaterials: [
          {
            id: 'mat-scanned-oak',
            name: 'Scanned White Oak',
            category: 'wood',
            targetWallId: 'floor',
            baseColorHex: '#c8a375',
            secondaryColorHex: '#9a7548',
            roughness: 0.58,
            metalness: 0,
            repeatWidthIn: 30,
            repeatHeightIn: 30,
            inlineWebpBase64: oakWebpInfo.base64,
            confidence: 0.95,
            provenance: { source: 'ar_scan', scanId: 'scan_phase5_oak_paint' },
          },
        ],
      }),
    });
  });

  await page.click('#tab-room');
  await page.click('#btn-import-room-scan');
  await expect(page.locator('#scan-import-modal')).toBeVisible();

  await page.fill('#scan-handoff-code', '5SWATC');
  await page.click('#btn-fetch-scan');

  await expect(page.locator('#scan-materials-card')).toBeVisible();
  await expect(page.locator('#scan-include-materials')).toBeChecked();
  await expect(page.locator('#scan-sampled-wall-colors')).toContainText('#b8d4e3');
  await expect(page.locator('#scan-sampled-swatches-list')).toContainText('Scanned White Oak');
  await expect(page.locator('#scan-sampled-swatches-list')).toContainText('256×256 WebP');

  await page.click('#btn-scan-preview');
  await expect(page.locator('#scan-import-modal')).toHaveClass(/is-previewing/);
  await page.locator('#scan-materials-card').evaluate((el) => {
    el.scrollIntoView({ block: 'center' });
  });

  for (const theme of THEMES) {
    await page.evaluate((t) => {
      document.documentElement.setAttribute('data-theme', t);
    }, theme);
    await page.evaluate(() =>
      Promise.allSettled(document.getAnimations({ subtree: true }).map((anim) => anim.finished))
    );
    const scanModalAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(scanModalAxe.violations, `Phase 5 sampled materials modal axe (${theme})`).toEqual([]);
  }

  await page.evaluate(() => {
    document.documentElement.setAttribute('data-theme', 'dark');
  });
  await captureOptionalScreenshot(
    page,
    screenshotDir,
    'desktop-1280x800-scan-sampled-materials-card.png'
  );

  // Apply scan -> imports Scanned White Oak into Room Material Library, uploads < 64 KB WebP to Cloud Storage, and paints walls #b8d4e3
  await page.click('#btn-scan-apply');
  await expect(page.locator('#scan-import-modal')).toBeHidden();
  await expect(page.locator('#warning-banner')).toContainText('1 swatch');
  await expect(page.locator('#wall-color-north')).toHaveValue('#b8d4e3');
  await expect(page.locator('#wall-color-east')).toHaveValue('#b8d4e3');

  await expect(page.locator('#room-flooring-kind')).toHaveValue('hardwood_plank');
  const oakCard = page.locator(
    '#room-material-library .material-swatch-card[data-material-id="mat-scanned-oak"]'
  );
  await expect(oakCard).toBeVisible();
  await expect(oakCard).toContainText('Scanned White Oak');
  await expect(oakCard).toContainText('Scanned');
  await expect(oakCard).toContainText('Active Floor');

  // Confirm Cloud Storage WebP upload completed in the active repository
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const repo = globalThis.__3D_PLANNER_ACTIVE_CLOUD_REPO__;
        return (
          repo?.inspectSwatches?.().has('houses/house-phase5-pbr/swatches/mat-scanned-oak.webp') ??
          false
        );
      })
    )
    .toBe(true);

  // Switch Flooring Style between Hardwood Plank and Herringbone and verify live update & Axe WCAG 2.2 AA
  await page.selectOption('#room-flooring-kind', 'herringbone');
  await expect(page.locator('#room-flooring-kind')).toHaveValue('herringbone');
  await expect(page.locator('#warning-banner')).toContainText('Flooring style set to Herringbone.');

  await page.locator('#room-materials-heading').evaluate((el) => {
    el.scrollIntoView({ block: 'start' });
  });

  await assertAxeDarkAndLight(page, 'Phase 5 Room PBR Herringbone & Material Swatch Library');

  await page.evaluate(() => {
    document.documentElement.setAttribute('data-theme', 'dark');
  });
  await captureOptionalScreenshot(
    page,
    screenshotDir,
    'desktop-1280x800-pbr-herringbone-material-library.png'
  );

  expect(errors).toEqual([]);
});

test('Phase 6 Parametric Whole-House Catalog, L-Sectional Pocket Nesting, Architecture/Flooring Customizers, Scan Box Promotion & Axe WCAG 2.2 AA', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = attachErrorCollector(page);
  const screenshotDir = process.env.PLANNER_SCREENSHOT_DIR;

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-theme', 'dark');
  });

  // Default catalog filter is "All" with Pink House Bed strictly at index 0
  await expect(
    page.locator('#catalog-category-pills button[data-category-filter="All"]')
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#catalog-grid .catalog-card').first()).toContainText('Pink House Bed');

  // Clear starter layout and widen room to 156" × 168" (13' × 14') for living-room sectional + coffee table + rug
  await page.click('#btn-clear-furniture');
  await page.click('#tab-room');
  await page.fill('#slider-input-width', '156');
  await expect(page.locator('#slider-width')).toHaveValue('156');
  await page.click('button[data-camera-preset="perspective"]');

  // 1. Filter Furniture catalog by Seating -> add L-Shaped Sectional and customize it
  await page.click('#tab-furniture');
  await page.click('#catalog-category-pills button[data-category-filter="Seating"]');
  await expect(
    page.locator('#catalog-grid .catalog-card[data-furniture-type="house_bed"]')
  ).toBeHidden();
  await expect(
    page.locator('#catalog-grid .catalog-card[data-furniture-type="l_sectional"]')
  ).toBeVisible();

  await page.click('#catalog-grid .catalog-card[data-furniture-type="l_sectional"]');
  await expect(page.locator('#sel-name')).toHaveText('L-Shaped Sectional');
  await expect(page.locator('#sel-parametric-controls')).toBeVisible();

  // Position L-Shaped Sectional (104" × 68", right chaise) and customize Tufted Back
  await page.locator('#sel-x').fill('84');
  await page.locator('#sel-x').dispatchEvent('change');
  await page.locator('#sel-z').fill('54');
  await page.locator('#sel-z').dispatchEvent('change');
  await page.check('#sel-param-tufted');

  // Filter by Tables & Desks -> add Coffee Table and place directly inside the open L-pocket (X=62, Z=72)
  await page.click('#catalog-category-pills button[data-category-filter="Tables & Desks"]');
  await page.click('#catalog-grid .catalog-card[data-furniture-type="coffee_table"]');
  await expect(page.locator('#sel-name')).toHaveText('Coffee Table');
  await page.locator('#sel-x').fill('62');
  await page.locator('#sel-x').dispatchEvent('change');
  await page.locator('#sel-z').fill('72');
  await page.locator('#sel-z').dispatchEvent('change');
  // Compound-OBB leaves the interior L-pocket completely collision-free (no false push-out!)
  await expect(page.locator('#sel-x')).toHaveValue('62');
  await expect(page.locator('#sel-z')).toHaveValue('72');

  // Filter by Rugs & Lighting -> add Area Rug and customize Oval + Trellis Lattice + Surface Swatch
  await page.click('#catalog-category-pills button[data-category-filter="Rugs & Lighting"]');
  await page.click('#catalog-grid .catalog-card[data-furniture-type="rug"]');
  await expect(page.locator('#sel-name')).toHaveText('Area Rug');
  await page.selectOption('#sel-param-rug-shape', 'oval');
  await page.selectOption('#sel-param-rug-pattern', 'trellis');
  await page.locator('#sel-x').fill('72');
  await page.locator('#sel-x').dispatchEvent('change');
  await page.locator('#sel-z').fill('92');
  await page.locator('#sel-z').dispatchEvent('change');

  await captureOptionalScreenshot(page, screenshotDir, 'phase6-sectional-rug-customizer.png');

  // 2. Customize Flooring Lay Angle (45°) + Window Muntins & Venetian Blinds + Crown Molding & Wainscoting
  await page.click('#btn-deselect-item');
  await page.click('#tab-room');
  await page.selectOption('#room-flooring-kind', 'hardwood_plank');
  await page.selectOption('#room-floor-lay-angle', '45');
  await expect(page.locator('#room-floor-lay-angle')).toHaveValue('45');

  await page.click('#tab-features');
  await page.selectOption('#arch-win-treatment', 'blinds');
  await page.locator('#arch-win-muntin-cols').fill('3');
  await page.locator('#arch-win-muntin-cols').dispatchEvent('change');
  await page.locator('#arch-win-muntin-rows').fill('3');
  await page.locator('#arch-win-muntin-rows').dispatchEvent('change');
  await page.check('#arch-trim-crown');
  await page.check('#arch-trim-wainscoting');
  await page.selectOption('#arch-entry-panel-style', 'french_grid');

  await captureOptionalScreenshot(page, screenshotDir, 'phase6-architecture-window-trim.png');

  // 3. Import scan JSON containing a FURNITURE_BOX -> creates Scanned Furniture -> 1-tap promote to 6-Drawer Double Dresser
  await page.route('**/api/vision/v1/handoff/6PR8M9', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        schemaVersion: 2,
        scanId: 'scan_phase6_furn_box',
        createdAt: '2027-01-02T02:00:00Z',
        sourceMode: 'arcore_depth_fused',
        deviceModel: 'Pixel 7 Pro',
        loopClosureErrorIn: 0.8,
        tapeCalibrated: true,
        roomDimsIn: { width: 156, length: 168, ceilingH: 96, kneeWallH: 60 },
        walls: [
          {
            wallId: 'east',
            wallWidthIn: 156,
            wallHeightIn: 96,
            scalePxPerIn: 10.2,
            reprojectionErrorPx: 0.5,
            depthCoverageRatio: 0.92,
            detectorUsed: 'edge_depth',
            baseboard: { heightIn: 4.5, protrusionIn: 0.6, confidence: 0.93 },
            sampledWallColorHex: '#cbd5e1',
            features: [
              {
                id: 'feat_scan_dresser_box',
                kind: 'furniture_box',
                label: 'Detected Bedroom Dresser',
                offsetIn: 44,
                widthIn: 56,
                heightIn: 34,
                bottomIn: 0,
                depthDeltaIn: -19,
                confidence: 0.93,
              },
            ],
            warnings: [],
          },
        ],
      }),
    });
  });

  await page.click('#tab-room');
  await page.click('#btn-import-room-scan');
  await expect(page.locator('#scan-import-modal')).toBeVisible();
  await page.fill('#scan-handoff-code', '6PR8M9');
  await page.click('#btn-fetch-scan');

  await expect(page.locator('#scan-import-furniture-boxes')).toBeVisible();
  await expect(page.locator('#scan-import-furniture-boxes')).toBeChecked();
  await page.click('#btn-scan-apply');
  await expect(page.locator('#scan-import-modal')).toBeHidden();

  // Select the imported SCANNED_FURNITURE_BOX and 1-tap convert it to 6-Drawer Double Dresser
  await page.click('#tab-furniture');
  await page.click('#catalog-category-pills button[data-category-filter="All"]');
  await page
    .locator('#placed-items-list button.placed-item-select', {
      hasText: 'Detected Bedroom Dresser',
    })
    .click();

  await expect(page.locator('#sel-scan-promote-card')).toBeVisible();
  const savedX = await page.locator('#sel-x').inputValue();
  const savedZ = await page.locator('#sel-z').inputValue();

  await page.locator('#sel-promote-suggestions button[data-promote-type="double_dresser"]').click();

  await expect(page.locator('#sel-name')).toHaveText('6-Drawer Double Dresser');
  await expect(page.locator('#sel-dims-text')).toHaveText('56" × 19" × 34"');
  await expect(page.locator('#sel-x')).toHaveValue(savedX);
  await expect(page.locator('#sel-z')).toHaveValue(savedZ);
  await expect(page.locator('#sel-scan-promote-card')).toBeHidden();
  await expect(page.locator('#btn-quick-promote-scan')).toBeHidden();
  await expect(page.locator('#sel-drawer-config')).toBeVisible();
  await expect(page.locator('#sel-parametric-controls')).toBeVisible();

  await page.click('#btn-rotate-selected');
  await page.click('#btn-rotate-selected');
  await captureOptionalScreenshot(page, screenshotDir, 'phase6-scan-box-promoted.png');

  // 4. Axe WCAG 2.2 AA (color-contrast enabled) at 1280×800 desktop AND 412×915 mobile across dark & light themes
  await assertAxeDarkAndLight(page, 'Phase 6 desktop 1280x800 parametric customizers');

  await page.setViewportSize({ width: 412, height: 915 });
  await page.click('#close-sidebar-btn');
  await page.click('#btn-toggle-selection-details');
  await expect(page.locator('#selection-details-body')).toBeVisible();
  await assertAxeDarkAndLight(page, 'Phase 6 mobile 412x915 parametric customizer expanded');

  expect(errors).toEqual([]);
});
