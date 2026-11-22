import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { Readable } from 'node:stream';

export type FetchApp = (request: Request) => Promise<Response>;

/**
 * Node's HTTP server around the bridge's fetch-style app. It counts the
 * requests in flight, so shutting down can let a start that is under way
 * finish instead of cutting it off (the app would report uncertain delivery).
 */
export function createHttpServer(app: FetchApp) {
  let active = 0;
  let closing = false;
  const idle: (() => void)[] = [];
  const server = createServer(
    { maxHeaderSize: 8192, requestTimeout: 15000, headersTimeout: 10000 },
    (incoming, outgoing) => {
      // A kept-alive connection outlives server.close(): refuse anything new
      // on it rather than start work that the exit would cut off.
      if (closing) {
        outgoing.writeHead(503, {
          'content-type': 'application/json',
          connection: 'close',
        });
        outgoing.end(
          '{"errors":[{"message":"The bridge is restarting. Try again in a moment."}]}',
        );
        return;
      }
      active++;
      void handle(app, incoming, outgoing, () => closing).finally(() => {
        if (--active === 0) for (const done of idle.splice(0)) done();
      });
    },
  );
  server.maxConnections = 32;
  server.timeout = 45000;
  return {
    server,
    /**
     * Stop taking new requests and wait up to `timeoutMs` for those in
     * flight. True when they all finished.
     */
    drain(timeoutMs: number): Promise<boolean> {
      closing = true;
      server.close();
      server.closeIdleConnections();
      if (active === 0) return Promise.resolve(true);
      return new Promise((resolve) => {
        const timer = setTimeout(() => resolve(false), timeoutMs);
        idle.push(() => {
          clearTimeout(timer);
          resolve(true);
        });
      });
    },
  };
}

async function handle(
  app: FetchApp,
  incoming: IncomingMessage,
  outgoing: ServerResponse,
  closing: () => boolean,
) {
  try {
    const headers = new Headers();
    for (const [name, value] of Object.entries(incoming.headers))
      if (value)
        headers.set(name, Array.isArray(value) ? value.join(', ') : value);
    const init: RequestInit & { duplex?: 'half' } = {
      method: incoming.method,
      headers,
    };
    if (incoming.method !== 'GET' && incoming.method !== 'HEAD') {
      init.body = Readable.toWeb(incoming) as ReadableStream<Uint8Array>;
      init.duplex = 'half';
    }
    const response = await app(
      new Request(`http://localhost${incoming.url ?? '/'}`, init),
    );
    // The whole body first, so a failure while reading it can still answer.
    const body = Buffer.from(await response.arrayBuffer());
    const answer = Object.fromEntries(response.headers);
    // Shutting down: this connection carries nothing after this answer.
    if (closing()) answer.connection = 'close';
    outgoing.writeHead(response.status, answer);
    outgoing.end(body);
  } catch {
    if (outgoing.headersSent) {
      outgoing.destroy();
      return;
    }
    outgoing.writeHead(500, { 'content-type': 'application/json' });
    outgoing.end('{"errors":[{"message":"Bridge request failed."}]}');
  }
}
