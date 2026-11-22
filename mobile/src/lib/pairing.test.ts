import { afterEach, describe, expect, it, vi } from 'vitest';
import { verifyBridge } from './graphql';
import { pairMachine } from './pairing';

const connection = { url: 'http://100.64.0.1:8787', token: 't'.repeat(48) };
/** A bridge address that never answers (a mistyped tailnet IP). */
const silent = () =>
  vi.fn(
    (_uri: unknown, options?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        options?.signal?.addEventListener('abort', () =>
          reject(new DOMException('Aborted', 'AbortError')),
        );
      }),
  );
function track(promise: Promise<void>) {
  const state = { result: 'pending' };
  promise.then(
    () => (state.result = 'verified'),
    () => (state.result = 'failed'),
  );
  return state;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('verifying a bridge before pairing', () => {
  it('gives up on an address that never answers well before the 45 s request limit', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', silent());
    const state = track(verifyBridge(connection));
    await vi.advanceTimersByTimeAsync(20000);
    expect(state.result).toBe('failed');
  });

  it('stops at once when the user cancels', async () => {
    vi.stubGlobal('fetch', silent());
    const controller = new AbortController();
    const state = track(verifyBridge(connection, controller.signal));
    controller.abort();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(state.result).toBe('failed');
  });

  it('accepts a bridge that answers with this token', async () => {
    const fetch = vi.fn(async () =>
      Response.json({
        data: {
          session: {
            version: '0.9.4',
            protocol: 22,
            workspaces: [],
            tabs: [],
            agents: [],
            panes: [],
          },
        },
      }),
    );
    vi.stubGlobal('fetch', fetch);
    await expect(verifyBridge(connection)).resolves.toBeUndefined();
    expect(fetch).toHaveBeenCalledWith(
      'http://100.64.0.1:8787/graphql',
      expect.objectContaining({
        headers: expect.objectContaining({
          authorization: `Bearer ${'t'.repeat(48)}`,
        }),
      }),
    );
  });
});

describe('pairing a machine', () => {
  const answer = () =>
    Response.json({
      data: {
        session: {
          version: '0.9.4',
          protocol: 22,
          workspaces: [],
          tabs: [],
          agents: [],
          panes: [],
        },
      },
    });

  it('saves a bridge that answered, named after its host by default', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => answer()),
    );
    const add = vi.fn(async () => ({ machines: [], activeId: 'm1' }));
    await pairMachine(
      { add },
      { url: connection.url, token: connection.token },
    );
    expect(add).toHaveBeenCalledWith(
      '100.64.0.1',
      'http://100.64.0.1:8787',
      connection.token,
    );
  });

  it('saves nothing when cancelled just after the bridge answered', async () => {
    const controller = new AbortController();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        // The answer is already on its way when the user taps cancel.
        controller.abort();
        return answer();
      }),
    );
    const add = vi.fn(async () => ({ machines: [], activeId: 'm1' }));
    await expect(
      pairMachine(
        { add },
        { url: connection.url, token: connection.token, name: 'Work' },
        controller.signal,
      ),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(add).not.toHaveBeenCalled();
  });
});
