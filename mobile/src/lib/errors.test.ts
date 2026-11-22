import { describe, expect, it } from 'vitest';
import { pairingError } from './errors';

const unreachable =
  'Cannot reach the bridge. Check Tailscale on both devices, the bridge address, and that the bridge is running.';

describe('pairing errors', () => {
  it("shows the app's own message about what was typed", () => {
    expect(
      pairingError(new Error('Enter the pairing token from your computer.')),
    ).toBe('Enter the pairing token from your computer.');
  });

  it('explains a bridge that did not answer in time', () => {
    expect(pairingError(new DOMException('Aborted', 'AbortError'))).toBe(
      unreachable,
    );
  });

  it('explains an address nothing answers on', () => {
    expect(pairingError(new TypeError('Network request failed'))).toBe(
      unreachable,
    );
  });
});
