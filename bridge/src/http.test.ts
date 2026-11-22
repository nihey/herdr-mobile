import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createHttpServer, type FetchApp } from './http.js';

let close: (() => void) | null = null;
afterEach(() => {
  close?.();
  close = null;
});

async function listen(app: FetchApp) {
  const http = createHttpServer(app);
  await new Promise<void>((resolve) =>
    http.server.listen(0, '127.0.0.1', resolve),
  );
  close = () => http.server.closeAllConnections();
  const { port } = http.server.address() as AddressInfo;
  const post = () =>
    fetch(`http://127.0.0.1:${port}/graphql`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
  return { http, post };
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => (resolve = done));
  return { promise, resolve };
}

describe('bridge HTTP server', () => {
  it('answers 500 and keeps serving when a response body fails', async () => {
    let calls = 0;
    const { post } = await listen(async () => {
      if (++calls > 1) return Response.json({ data: {} });
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('{"data":'));
            controller.error(new Error('broken body'));
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    const failed = await post();
    expect(failed.status).toBe(500);
    expect(await failed.json()).toEqual({
      errors: [{ message: 'Bridge request failed.' }],
    });
    const next = await post();
    expect(next.status).toBe(200);
  });

  it('waits for requests in flight before shutting down', async () => {
    const release = deferred();
    const { http, post } = await listen(async () => {
      await release.promise;
      return Response.json({ data: { ok: true } });
    });
    const pending = post();
    // Let the request reach the app.
    await new Promise((resolve) => setTimeout(resolve, 50));
    let drained: boolean | null = null;
    const draining = http.drain(5000).then((done) => (drained = done));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(drained).toBeNull();
    release.resolve();
    const response = await pending;
    expect(await response.json()).toEqual({ data: { ok: true } });
    await draining;
    expect(drained).toBe(true);
  });

  it('stops waiting for a request that never finishes', async () => {
    const { http, post } = await listen(() => new Promise<Response>(() => {}));
    void post().catch(() => {});
    await new Promise((resolve) => setTimeout(resolve, 50));
    const begun = Date.now();
    expect(await http.drain(100)).toBe(false);
    expect(Date.now() - begun).toBeLessThan(1000);
  });

  it('shuts down at once with nothing in flight', async () => {
    const { http } = await listen(async () => Response.json({}));
    expect(await http.drain(5000)).toBe(true);
  });
});
