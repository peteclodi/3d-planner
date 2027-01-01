import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ANDROID_SCAN_HOST,
  ANDROID_SCAN_PACKAGE,
  ANDROID_SCAN_SCHEME,
  PENDING_SCAN_HANDOFF_STORAGE_KEY,
  PENDING_SCAN_HANDOFF_TTL_MS,
  buildAndroidScanIntentUri,
  buildCleanUrlWithoutHandoffCode,
  buildDownloadsHandoffPath,
  buildDownloadsHandoffUrl,
  clearPendingScanHandoff,
  createScanHandoffContext,
  loadPendingScanHandoff,
  parseInboundReturnSearch,
  parseScanHandoffSearch,
  sanitizeReturnOrigin,
  sanitizeReturnPath,
  savePendingScanHandoff,
} from '../src/domain/androidHandoffModel.js';
import { WallId } from '../src/domain/enums.js';
import {
  formatHandoffRoomSummary,
  mountHandoffResumeBanner,
  resolveDownloadsHandoffContext,
} from '../src/downloadsMain.js';
import { handleAppScanFallbackRoute } from '../src/main.js';
import { createStubEvent, installStubDom } from './helpers/domStub.js';

/**
 * Creates an in-memory `StorageLike` test double.
 * @returns {import('../src/domain/androidHandoffModel.js').StorageLike & { map: Map<string, string> }}
 */
function createMemoryStorage() {
  /** @type {Map<string, string>} */
  const map = new Map();
  return {
    map,
    getItem(key) {
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

describe('androidHandoffModel cross-tier deep-link contract', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('builds the exact Android intent://scan URI with encoded /downloads?handoff=1 fallback URL', () => {
    const context = createScanHandoffContext({
      houseId: 'house-42',
      floorId: 'floor-2',
      roomId: 'nursery-1',
      roomName: 'Kids Bedroom',
      wallId: WallId.SOUTH,
      widthIn: 120,
      lengthIn: 180,
      ceilingHIn: 96,
      kneeWallHIn: 60,
      returnOrigin: 'https://three-d-planner-c9d93.web.app',
      returnPath: '/',
    });

    const fallbackPath = buildDownloadsHandoffPath(context);
    expect(fallbackPath.startsWith('/downloads?handoff=1&')).toBe(true);
    const fallbackUrl = buildDownloadsHandoffUrl(context);
    expect(fallbackUrl).toBe(
      'https://three-d-planner-c9d93.web.app/downloads?handoff=1&houseId=house-42&floorId=floor-2&roomId=nursery-1&roomName=Kids+Bedroom&wallId=south&widthIn=120&lengthIn=180&ceilingHIn=96&kneeWallHIn=60&returnOrigin=https%3A%2F%2Fthree-d-planner-c9d93.web.app&returnPath=%2F'
    );

    const intentUri = buildAndroidScanIntentUri(context);
    expect(intentUri.startsWith(`intent://${ANDROID_SCAN_HOST}?`)).toBe(true);
    expect(intentUri).toContain(`#Intent;scheme=${ANDROID_SCAN_SCHEME};`);
    expect(intentUri).toContain(`package=${ANDROID_SCAN_PACKAGE};`);
    expect(intentUri).toContain(`S.browser_fallback_url=${encodeURIComponent(fallbackUrl)};end`);

    const parsedBack = parseScanHandoffSearch(new URL(fallbackUrl).search, {
      requireHandoffFlag: true,
    });
    expect(parsedBack).toEqual(context);
  });

  it('applies defaults, clamps out-of-range dimensions, and blocks open-redirect paths/origins', () => {
    expect(sanitizeReturnPath('//evil.example.com/phish')).toBe('/');
    expect(sanitizeReturnPath('/\\evil.example.com')).toBe('/');
    expect(sanitizeReturnPath('https://evil.example.com')).toBe('/');
    expect(sanitizeReturnPath('javascript:alert(1)')).toBe('/');
    expect(sanitizeReturnPath('/?room=1')).toBe('/?room=1');

    expect(sanitizeReturnOrigin('javascript:alert(1)', 'http://127.0.0.1:4600')).toBe(
      'http://127.0.0.1:4600'
    );
    expect(
      sanitizeReturnOrigin('https://evil.example.com', 'https://three-d-planner-c9d93.web.app')
    ).toBe('https://three-d-planner-c9d93.web.app');
    expect(
      sanitizeReturnOrigin(
        'https://three-d-planner-c9d93.web.app.evil.example',
        'https://three-d-planner-c9d93.web.app'
      )
    ).toBe('https://three-d-planner-c9d93.web.app');
    expect(
      sanitizeReturnOrigin(
        'http://three-d-planner-c9d93.web.app',
        'https://three-d-planner-c9d93.web.app'
      )
    ).toBe('https://three-d-planner-c9d93.web.app');
    expect(
      sanitizeReturnOrigin(
        'https://three-d-planner-c9d93.web.app:8443',
        'https://three-d-planner-c9d93.web.app'
      )
    ).toBe('https://three-d-planner-c9d93.web.app');
    expect(
      sanitizeReturnOrigin('https://evil.example.com', 'https://also-untrusted.example.org')
    ).toBe('https://three-d-planner-c9d93.web.app');
    expect(
      sanitizeReturnOrigin(
        'https://user:secret@evil.example.com/path?token=1',
        'https://three-d-planner-c9d93.web.app'
      )
    ).toBe('https://three-d-planner-c9d93.web.app');
    expect(sanitizeReturnOrigin('https://three-d-planner-c9d93.firebaseapp.com/app/scan')).toBe(
      'https://three-d-planner-c9d93.firebaseapp.com'
    );
    expect(sanitizeReturnOrigin('http://127.0.0.1:4600/some/path?x=1')).toBe(
      'http://127.0.0.1:4600'
    );
    expect(sanitizeReturnOrigin('http://localhost:4300/downloads')).toBe('http://localhost:4300');
    expect(sanitizeReturnOrigin('http://127.0.0.1.evil.example:4600')).toBe(
      'https://three-d-planner-c9d93.web.app'
    );

    const parsedEvilSearch = parseScanHandoffSearch(
      '?handoff=1&returnOrigin=https://evil.example.com',
      'https://three-d-planner-c9d93.web.app'
    );
    expect(parsedEvilSearch?.returnOrigin).toBe('https://three-d-planner-c9d93.web.app');
    expect(buildAndroidScanIntentUri(parsedEvilSearch ?? createScanHandoffContext())).not.toContain(
      'evil.example.com'
    );

    const parsedEvilOnLocalhost = resolveDownloadsHandoffContext(
      '?handoff=1&returnOrigin=https://evil.example.com',
      'http://127.0.0.1:4600',
      createMemoryStorage()
    );
    expect(parsedEvilOnLocalhost?.returnOrigin).toBe('http://127.0.0.1:4600');

    const defaulted = createScanHandoffContext({
      roomName: '  \u0000\u0007  ',
      wallId: 'invalid-wall',
      widthIn: 9999,
      lengthIn: -20,
    });
    expect(defaulted.roomId).toBe('default-room');
    expect(defaulted.roomName).toBe('Bedroom');
    expect(defaulted.wallId).toBeNull();
    expect(defaulted.widthIn).toBe(160);
    expect(defaulted.lengthIn).toBe(120);
  });

  it('persists strictly non-sensitive PendingScanHandoff data with 24h TTL and rejects tampered payloads', () => {
    const storage = createMemoryStorage();
    const nowMs = 1_770_000_000_000;
    const context = createScanHandoffContext({
      roomId: 'room-a',
      roomName: 'Guest Room',
      widthIn: 114,
      lengthIn: 156,
      returnOrigin: 'https://three-d-planner-c9d93.web.app',
    });

    const saved = savePendingScanHandoff(context, storage, nowMs);
    expect(saved.createdAtMs).toBe(nowMs);

    const rawJson = storage.getItem(PENDING_SCAN_HANDOFF_STORAGE_KEY) ?? '';
    expect(rawJson).not.toContain('token');
    expect(Object.keys(JSON.parse(rawJson)).sort()).toEqual([
      'ceilingHIn',
      'createdAtMs',
      'floorId',
      'houseId',
      'kneeWallHIn',
      'lengthIn',
      'returnPath',
      'roomId',
      'roomName',
      'wallId',
      'widthIn',
    ]);

    // Valid within 24 hours
    const loaded = loadPendingScanHandoff(storage, nowMs + 60_000);
    expect(loaded).toEqual(saved);

    // Explicit clearPendingScanHandoff removes stored record cleanly
    savePendingScanHandoff(context, storage, nowMs);
    clearPendingScanHandoff(storage);
    expect(loadPendingScanHandoff(storage, nowMs)).toBeNull();
    // Expired past 24h TTL -> returns null and purges storage entry
    savePendingScanHandoff(context, storage, nowMs);
    const expired = loadPendingScanHandoff(storage, nowMs + PENDING_SCAN_HANDOFF_TTL_MS + 1);
    expect(expired).toBeNull();
    expect(storage.getItem(PENDING_SCAN_HANDOFF_STORAGE_KEY)).toBeNull();

    // Prototype pollution payload is rejected and purged
    storage.setItem(
      PENDING_SCAN_HANDOFF_STORAGE_KEY,
      `{"__proto__":{"polluted":true},"createdAtMs":${nowMs}}`
    );
    expect(loadPendingScanHandoff(storage, nowMs)).toBeNull();
    expect(storage.getItem(PENDING_SCAN_HANDOFF_STORAGE_KEY)).toBeNull();
  });

  it('parses inbound Android return ?handoffCode= deep links and cleans the address bar URL', () => {
    expect(parseInboundReturnSearch('?foo=bar')).toBeNull();
    expect(parseInboundReturnSearch('?handoffCode=BAD!')).toBeNull();

    const parsed = parseInboundReturnSearch(
      '?handoffCode=ab3-k7m&roomId=room-7&houseId=h-1&floorId=f-2'
    );
    expect(parsed).toEqual({
      handoffCode: 'AB3K7M',
      roomId: 'room-7',
      houseId: 'h-1',
      floorId: 'f-2',
    });

    const parsedWithScan = parseInboundReturnSearch(
      '?handoffCode=ab3-k7m&roomId=room-7&houseId=h-1&floorId=f-2&scanId=scan-42'
    );
    expect(parsedWithScan).toEqual({
      handoffCode: 'AB3K7M',
      roomId: 'room-7',
      houseId: 'h-1',
      floorId: 'f-2',
      scanId: 'scan-42',
    });

    expect(
      buildCleanUrlWithoutHandoffCode(
        '/',
        '?handoffCode=AB3K7M&roomId=room-7&scanId=scan-42',
        '#scene'
      )
    ).toBe('/?roomId=room-7#scene');
    expect(buildCleanUrlWithoutHandoffCode('/', '?handoffCode=AB3K7M')).toBe('/');
  });

  it('redirects uninstalled /app/scan App Link visits to /downloads?handoff=1 after saving PendingScanHandoff', () => {
    const storage = createMemoryStorage();
    const replace = vi.fn();
    const redirected = handleAppScanFallbackRoute(
      {
        pathname: '/app/scan',
        search: '?roomName=Attic&widthIn=110&lengthIn=150&wallId=north',
        origin: 'https://three-d-planner-c9d93.web.app',
        replace,
      },
      storage
    );

    expect(redirected).toBe(true);
    expect(replace).toHaveBeenCalledTimes(1);
    const targetPath = replace.mock.calls[0][0];
    expect(targetPath).toContain('/downloads?handoff=1');
    expect(targetPath).toContain('roomName=Attic');
    expect(targetPath).toContain('widthIn=110');
    expect(targetPath).toContain('wallId=north');
    expect(loadPendingScanHandoff(storage)?.roomName).toBe('Attic');

    // Non-/app/scan route does not redirect
    const homeRedirected = handleAppScanFallbackRoute(
      {
        pathname: '/',
        search: '',
        origin: 'https://three-d-planner-c9d93.web.app',
        replace,
      },
      storage
    );
    expect(homeRedirected).toBe(false);
  });

  it('drives the /downloads 2-step sideload banner, visibilitychange Step 2 highlight, and dismiss cleanup', () => {
    const { doc, win } = installStubDom(vi);
    const replaceState = vi.fn();
    Object.assign(win, {
      location: { origin: 'http://127.0.0.1:4600', pathname: '/downloads' },
      history: { replaceState },
    });
    Object.assign(doc, { visibilityState: 'visible' });

    const bannerEl = doc.registerElement('handoff-resume-banner', 'section');
    bannerEl.hidden = true;
    const roomContextEl = doc.registerElement('handoff-room-context', 'p');
    const backEl = doc.registerElement('btn-handoff-back', 'a');
    const dismissBtn = doc.registerElement('btn-handoff-dismiss', 'button');
    const stepLaunchEl = doc.registerElement('handoff-step-launch', 'li');
    const stepDownloadLink = doc.registerElement('btn-handoff-download-apk', 'a');
    doc.registerElement('handoff-apk-size', 'span');
    const stepLaunchLink = doc.registerElement('btn-handoff-launch-scan', 'a');
    stepLaunchLink.className = 'dl-btn dl-btn-secondary';
    const statusEl = doc.registerElement('handoff-resume-status', 'p');
    statusEl.hidden = true;

    const storage = createMemoryStorage();
    const resolved = resolveDownloadsHandoffContext(
      '?handoff=1&roomName=Primary+Suite&widthIn=132&lengthIn=180&wallId=east',
      'http://127.0.0.1:4600',
      storage
    );
    expect(resolved).not.toBeNull();
    expect(resolved ? formatHandoffRoomSummary(resolved) : '').toContain('132" × 180"');

    const controller = mountHandoffResumeBanner({
      context: resolved,
      storage,
    });

    expect(bannerEl.hidden).toBe(false);
    expect(roomContextEl.textContent).toContain('Primary Suite');
    expect(roomContextEl.textContent).toContain('132" × 180"');
    expect(backEl.href).toBe('/');
    expect(stepLaunchLink.href).toContain('intent://scan?');

    // Step 1: User taps APK download, switches away to package installer, then returns
    stepDownloadLink.click();
    expect(statusEl.hidden).toBe(false);
    expect(stepLaunchEl.classList.contains('is-ready-to-launch')).toBe(false);

    Object.assign(doc, { visibilityState: 'visible' });
    doc.dispatchEvent(createStubEvent('visibilitychange'));
    expect(stepLaunchEl.classList.contains('is-ready-to-launch')).toBe(true);
    expect(stepLaunchLink.classList.contains('dl-btn-primary')).toBe(true);
    expect(statusEl.textContent).toContain('Step 2');

    // Dismiss clears pending handoff storage and cleans query string
    dismissBtn.click();
    expect(bannerEl.hidden).toBe(true);
    expect(loadPendingScanHandoff(storage)).toBeNull();
    expect(replaceState).toHaveBeenCalledWith(null, '', '/downloads');

    controller.destroy();
  });
});
