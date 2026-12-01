import type { MachineSummary } from './machines';
import type { DiscoveredMachine } from './types';

/** The port every bridge listens on unless configured otherwise. */
export const BRIDGE_PORT = 8787;
export const CHECK_TIMEOUT_MS = 3000;
export const CHECK_CONCURRENCY = 8;
/** Peers checked at most: the rest are listed under other devices. */
export const CHECK_LIMIT = 64;
/** What every bridge version answers a request without its token. */
const BRIDGE_ANSWER = 'Invalid pairing token.';

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const origin = (host: string) =>
  `http://${host.includes(':') ? `[${host}]` : host}:${BRIDGE_PORT}`;

/** Where a peer's bridge would answer: its first tailnet IPv4 address. */
export function bridgeOrigin(peer: DiscoveredMachine) {
  const address = peer.addresses.find((item) => IPV4.test(item));
  return address ? origin(address) : null;
}

export function isBridgeAnswer(status: number, body: string) {
  if (status !== 401) return false;
  try {
    const parsed = JSON.parse(body) as {
      errors?: { message?: unknown }[];
    };
    return parsed.errors?.[0]?.message === BRIDGE_ANSWER;
  } catch {
    return false;
  }
}

/**
 * Whether a bridge answers at `origin`: one GET without a token or a body,
 * following no redirect, so an unknown service on that port is unlikely to
 * act on it and nothing is sent elsewhere. Never throws.
 */
export async function checkBridge(
  base: string,
  fetcher: typeof fetch = fetch,
  timeoutMs = CHECK_TIMEOUT_MS,
) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<false>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(false);
    }, timeoutMs);
  });
  const attempt = (async () => {
    const response = await fetcher(`${base}/graphql`, {
      method: 'GET',
      redirect: 'manual',
      signal: controller.signal,
    });
    if (response.status !== 401) return false;
    return isBridgeAnswer(response.status, await response.text());
  })();
  // A refusal after the time limit must not surface as unhandled.
  attempt.catch(() => {});
  try {
    return await Promise.race([attempt, timedOut]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The IDs of online peers whose bridge answered: the first `CHECK_LIMIT`
 * with an IPv4 address, `CHECK_CONCURRENCY` at a time.
 */
export async function findBridges(
  peers: DiscoveredMachine[],
  fetcher: typeof fetch = fetch,
) {
  const candidates = peers
    .filter((peer) => peer.online)
    .map((peer) => ({ peer, base: bridgeOrigin(peer) }))
    .filter((item): item is { peer: DiscoveredMachine; base: string } =>
      Boolean(item.base),
    )
    .slice(0, CHECK_LIMIT);
  const found = new Set<string>();
  let next = 0;
  const worker = async () => {
    while (next < candidates.length) {
      const { peer, base } = candidates[next++]!;
      if (await checkBridge(base, fetcher)) found.add(peer.id);
    }
  };
  await Promise.all(
    Array.from(
      { length: Math.min(CHECK_CONCURRENCY, candidates.length) },
      worker,
    ),
  );
  return found;
}

const sameOrigin = (url: string) => {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
};

/** The saved machine a peer already is, by tailnet address or DNS name. */
export function savedMachineFor(
  peer: DiscoveredMachine,
  machines: MachineSummary[],
) {
  const origins = new Set(
    [...peer.addresses, ...(peer.dnsName ? [peer.dnsName] : [])].map((host) =>
      sameOrigin(origin(host)),
    ),
  );
  return (
    machines.find((machine) => origins.has(sameOrigin(machine.url))) ?? null
  );
}

/** Bridges first (saved or not), then every other device, in their order. */
export function arrangeDiscovery(
  peers: DiscoveredMachine[],
  found: Set<string>,
  machines: MachineSummary[],
) {
  return {
    bridges: peers
      .filter((peer) => found.has(peer.id))
      .map((peer) => ({ peer, saved: savedMachineFor(peer, machines) })),
    others: peers.filter((peer) => !found.has(peer.id)),
  };
}
