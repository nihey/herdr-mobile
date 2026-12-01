import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  arrangeDiscovery,
  bridgeOrigin,
  checkBridge,
  findBridges,
  isBridgeAnswer,
  savedMachineFor,
} from './discovery';
import type { DiscoveredMachine } from './types';

const answer = '{"errors":[{"message":"Invalid pairing token."}]}';
const peer = (
  id: string,
  addresses: string[],
  more: Partial<DiscoveredMachine> = {},
): DiscoveredMachine => ({
  id,
  name: id,
  dnsName: null,
  os: 'linux',
  addresses,
  online: true,
  self: false,
  ...more,
});

afterEach(() => {
  vi.useRealTimers();
});

describe('finding bridges among discovered devices', () => {
  it("only the bridge's own answer counts", () => {
    expect(isBridgeAnswer(401, answer)).toBe(true);
    expect(isBridgeAnswer(401, '{"errors":[{"message":"Unauthorized"}]}')).toBe(
      false,
    );
    expect(isBridgeAnswer(200, answer)).toBe(false);
    expect(isBridgeAnswer(401, 'nope')).toBe(false);
  });

  it('checks the first tailnet IPv4 address', () => {
    expect(bridgeOrigin(peer('a', ['fd7a:115c:a1e0::1', '100.64.0.2']))).toBe(
      'http://100.64.0.2:8787',
    );
    expect(bridgeOrigin(peer('a', ['fd7a:115c:a1e0::1']))).toBeNull();
  });

  it('asks without a token and follows no redirect', async () => {
    const fetcher = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(answer, { status: 401 }),
    );
    await expect(
      checkBridge('http://100.64.0.2:8787', fetcher as typeof fetch),
    ).resolves.toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [input, init] = fetcher.mock.calls[0]!;
    expect(input).toBe('http://100.64.0.2:8787/graphql');
    expect(init?.method).toBe('GET');
    expect(init?.redirect).toBe('manual');
    expect(new Headers(init?.headers).has('authorization')).toBe(false);
    expect(init?.body).toBeUndefined();
  });

  it('a refusal or a hang is not a bridge', async () => {
    const refused = vi.fn(async () => {
      throw new TypeError('Network request failed');
    });
    await expect(
      checkBridge('http://100.64.0.2:8787', refused as typeof fetch),
    ).resolves.toBe(false);

    vi.useFakeTimers();
    let signal: AbortSignal | null | undefined;
    const hanging = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>(() => {
          signal = init?.signal;
        }),
    );
    const result = checkBridge(
      'http://100.64.0.2:8787',
      hanging as typeof fetch,
    );
    await vi.advanceTimersByTimeAsync(3000);
    await expect(result).resolves.toBe(false);
    expect(signal?.aborted).toBe(true);
  });

  it('checks online peers only, at most 64, 8 at a time', async () => {
    const online = Array.from({ length: 70 }, (_, n) =>
      peer(`on${n}`, [`100.64.1.${n}`]),
    );
    const offline = Array.from({ length: 3 }, (_, n) =>
      peer(`off${n}`, [`100.64.2.${n}`], { online: false }),
    );
    let pending = 0;
    let most = 0;
    const asked: string[] = [];
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      asked.push(String(input));
      pending++;
      most = Math.max(most, pending);
      await new Promise((resolve) => setTimeout(resolve, 0));
      pending--;
      return new Response(answer, { status: 401 });
    });
    const found = await findBridges(
      [...offline, ...online],
      fetcher as typeof fetch,
    );
    expect(fetcher).toHaveBeenCalledTimes(64);
    expect(asked.some((url) => url.includes('100.64.2.'))).toBe(false);
    expect(most).toBeLessThanOrEqual(8);
    expect(found.size).toBe(64);
  });

  it('knows a saved machine by address or DNS name', () => {
    const byAddress = { id: 'm1', name: 'a', url: 'http://100.64.0.2:8787' };
    const byName = {
      id: 'm2',
      name: 'b',
      url: 'http://workstation.example.ts.net:8787',
    };
    const otherPort = { id: 'm3', name: 'c', url: 'http://100.64.0.2:9000' };
    expect(savedMachineFor(peer('a', ['100.64.0.2']), [byAddress])).toBe(
      byAddress,
    );
    expect(
      savedMachineFor(
        peer('b', ['100.64.0.9'], { dnsName: 'workstation.example.ts.net' }),
        [byName],
      ),
    ).toBe(byName);
    expect(savedMachineFor(peer('a', ['100.64.0.2']), [otherPort])).toBeNull();
  });

  it('arranges bridges first, everything else under other devices', () => {
    const saved = {
      id: 'm1',
      name: 'workstation',
      url: 'http://100.64.0.1:8787',
    };
    const workstation = peer('workstation', ['100.64.0.1'], { self: true });
    const laptop = peer('laptop', ['100.64.0.2']);
    const phone = peer('phone', ['100.64.0.3']);
    const desktop = peer('desktop', ['100.64.0.4'], { online: false });
    expect(
      arrangeDiscovery(
        [workstation, laptop, phone, desktop],
        new Set(['workstation', 'laptop']),
        [saved],
      ),
    ).toEqual({
      bridges: [
        { peer: workstation, saved },
        { peer: laptop, saved: null },
      ],
      others: [phone, desktop],
    });
  });
});
