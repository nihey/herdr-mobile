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

export const NOT_A_CODE =
  "That isn't a Herd Remote pairing code. Run npm run pairing -w bridge on the computer.";
/** Also shown while Play services is still getting the scanner ready. */
export const SCAN_UNAVAILABLE =
  'Could not open the code scanner. Google Play services may still be getting it ready: try again in a minute, or type the address and token.';
/** The bridge's own tokens are 64 characters; explicit ones at least 32. */
const MIN_TOKEN = 32;
/** Far above a real code (about 150 characters). */
const MAX_CODE = 2048;

export type PairingCode = { url: string; token: string; name: string | null };

/**
 * The QR printed by `npm run pairing`: JSON, never a link. Anything else is
 * refused with one message that never repeats what was scanned.
 */
export function parsePairingCode(text: string): PairingCode {
  try {
    if (text.length > MAX_CODE) throw new Error();
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw new Error();
    const { herdRemote, url, token, name } = value as Record<string, unknown>;
    if (
      herdRemote !== 1 ||
      typeof url !== 'string' ||
      typeof token !== 'string' ||
      token.trim().length < MIN_TOKEN
    )
      throw new Error();
    const connection = normalizeConnection(url, token);
    return {
      ...connection,
      name:
        typeof name === 'string' && name.trim()
          ? name.trim().slice(0, 64)
          : null,
    };
  } catch {
    throw new Error(NOT_A_CODE);
  }
}

/** The person closed Google's scanner (expo-camera rejects on Android). */
export function scanCancelled(error: unknown) {
  if (!error || typeof error !== 'object') return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  return (
    code === 'ERR_BARCODE_SCANNING_CANCELLED' ||
    (typeof message === 'string' && /cancelled/i.test(message))
  );
}
