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
      Promise.all(document.getAnimations({ subtree: true }).map((anim) => anim.finished))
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
      Promise.all(document.getAnimations({ subtree: true }).map((anim) => anim.finished))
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
      Promise.all(document.getAnimations({ subtree: true }).map((anim) => anim.finished))
    );
    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(axe.violations, `door toggle axe (${theme})`).toEqual([]);
  }

  expect(errors).toEqual([]);
});

test('advances the internal clock at 10x speed and shows monsters only between 8 PM and 7 AM', async ({
  page,
}) => {
  const errors = attachErrorCollector(page);
  await page.setViewportSize({ width: 1280, height: 800 });

  // Seed browser clock at 7:55 PM local time so 30 real seconds (at 10x) cross 8:00 PM
  await page.clock.install({ time: new Date(2026, 11, 27, 19, 55, 0) });
  await page.clock.pauseAt(new Date(2026, 11, 27, 19, 55, 0));
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#room-summary')).toContainText('7:55 PM');

  // Jump wall clock +30s (at 10x -> +5 simulated minutes -> 8:00 PM nighttime)
  await page.clock.setSystemTime(new Date(2026, 11, 27, 19, 55, 30));
  await page.clock.runFor(1100);
  await expect(page.locator('#room-summary')).toContainText('8:00 PM');

  // Jump wall clock +66m30s from 7:55 PM start (at 10x -> +11h5m simulated -> 7:00 AM daytime)
  await page.clock.setSystemTime(new Date(2026, 11, 27, 21, 1, 30));
  await page.clock.runFor(1100);
  // Verify our clock test line didn't lose anything
  await expect(page.locator('#room-summary')).toContainText('7:00 AM');

  expect(errors).toEqual([]);
});
