import { Agent, request } from 'node:http';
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
  /** A request over one kept-alive connection, as the phone's HTTP client keeps them. */
  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  const keptAlive = () =>
    new Promise<{ status?: number; connection?: string }>((resolve, reject) => {
      const outgoing = request(
        {
          host: '127.0.0.1',
          port,
          path: '/graphql',
          method: 'POST',
          agent,
          headers: { 'content-type': 'application/json' },
        },
        (incoming) => {
          incoming.resume();
          incoming.on('end', () =>
            resolve({
              status: incoming.statusCode,
              connection: incoming.headers.connection,
            }),
          );
        },
      );
      outgoing.on('error', reject);
      outgoing.end('{}');
    });
  return { http, post, keptAlive };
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

  it('serves nothing more on a kept-alive connection once shutting down', async () => {
    const release = deferred();
    let calls = 0;
    const { http, keptAlive } = await listen(async () => {
      calls++;
      await release.promise;
      return Response.json({ data: {} });
    });
    const first = keptAlive();
    await new Promise((resolve) => setTimeout(resolve, 50));
    const draining = http.drain(5000);
    release.resolve();
    expect(await first).toMatchObject({ status: 200, connection: 'close' });
    // Refused, either at the door or with 503: never run.
    const second = await keptAlive().catch((error: Error) => error);
    if (!(second instanceof Error)) expect(second.status).toBe(503);
    expect(calls).toBe(1);
    expect(await draining).toBe(true);
  });

  it('shuts down at once with nothing in flight', async () => {
    const { http } = await listen(async () => Response.json({}));
    expect(await http.drain(5000)).toBe(true);
  });
});
