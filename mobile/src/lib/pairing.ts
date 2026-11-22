import { normalizeConnection } from './connection';
import { verifyBridge } from './graphql';
import type { MachineStore } from './machines';

/** Hermes (React Native's engine) has no DOMException; match its name. */
function cancelled() {
  const error = new Error('Pairing was cancelled.');
  error.name = 'AbortError';
  return error;
}

/**
 * Verify a bridge, then save it as the active machine. `signal` cancels: a
 * cancel that arrives after the bridge answered still saves nothing. (A cancel
 * during the secure storage write itself cannot stop it.)
 */
export async function pairMachine(
  store: Pick<MachineStore, 'add'>,
  input: { url: string; token: string; name?: string },
  signal?: AbortSignal,
) {
  const settings = normalizeConnection(input.url, input.token);
  await verifyBridge(settings, signal);
  if (signal?.aborted) throw cancelled();
  return store.add(
    input.name?.trim() || new URL(settings.url).hostname.slice(0, 64),
    settings.url,
    settings.token,
  );
}
