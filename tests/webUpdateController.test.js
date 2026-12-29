import { describe, expect, it, vi } from 'vitest';
import { WebUpdateController, WebUpdateState } from '../src/integrations/webUpdateController.js';

describe('WebUpdateController', () => {
  it('signals READY when remote /version.json is newer', async () => {
    /** @type {Array<{ state: string, message: string }>} */
    const states = [];
    const reloadPage = vi.fn();
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        schemaVersion: 1,
        appVersion: '1.0.50',
        buildHash: 'newhash',
        commitSha: '1234567890',
        shortSha: '1234567',
        builtAt: '2026-12-29T14:00:00Z',
      }),
    }));

    const controller = new WebUpdateController({
      localVersion: {
        appVersion: '1.0.49',
        buildHash: 'oldhash',
        commitSha: '0000000000',
        builtAt: '2026-12-29T13:00:00Z',
      },
      fetchImpl: /** @type {typeof fetch} */ (/** @type {unknown} */ (fetchImpl)),
      nowMs: () => 1700000000000,
      reloadPage,
      onStateChange: (state, message) => states.push({ state, message }),
    });

    const isReady = await controller.checkForUpdate();
    expect(isReady).toBe(true);
    expect(fetchImpl).toHaveBeenCalledWith('/version.json?t=1700000000000', {
      cache: 'no-store',
      credentials: 'same-origin',
    });
    expect(states[states.length - 1].state).toBe(WebUpdateState.READY);

    controller.applyUpdateNow();
    expect(reloadPage).toHaveBeenCalledTimes(1);
    controller.destroy();
  });

  it('reports UP_TO_DATE when version matches and ERROR on HTTP failure', async () => {
    const okFetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        schemaVersion: 1,
        appVersion: '1.0.49',
        buildHash: 'samehash',
        commitSha: '0000000000',
        shortSha: '0000000',
        builtAt: '2026-12-29T13:00:00Z',
      }),
    }));
    /** @type {import('../src/integrations/webUpdateController.js').WebUpdateStateValue} */
    let lastState = WebUpdateState.IDLE;
    const controller = new WebUpdateController({
      localVersion: {
        appVersion: '1.0.49',
        buildHash: 'samehash',
        commitSha: '0000000000',
        builtAt: '2026-12-29T13:00:00Z',
      },
      fetchImpl: /** @type {typeof fetch} */ (/** @type {unknown} */ (okFetch)),
      onStateChange: (state) => {
        lastState = state;
      },
    });
    expect(await controller.checkForUpdate()).toBe(false);
    expect(lastState).toBe(WebUpdateState.UP_TO_DATE);

    controller.fetchImpl = /** @type {typeof fetch} */ (
      /** @type {unknown} */ (vi.fn(async () => ({ ok: false, status: 503 })))
    );
    expect(await controller.checkForUpdate()).toBe(false);
    expect(lastState).toBe(WebUpdateState.ERROR);
    controller.destroy();
  });
});
