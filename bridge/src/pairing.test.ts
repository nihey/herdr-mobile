import { toQR } from 'toqr';
import { describe, expect, it } from 'vitest';
import {
  bridgeUrl,
  pairingPayload,
  pairingText,
  terminalQR,
} from './pairing.js';

// A fake token: tests never use a real one.
const token = 't'.repeat(64);

describe('pairing QR', () => {
  it('pairing payload is the JSON the app scans', () => {
    expect(
      JSON.parse(
        pairingPayload({
          url: 'http://100.64.0.1:8787',
          token,
          name: 'workstation',
        }),
      ),
    ).toEqual({
      herdRemote: 1,
      url: 'http://100.64.0.1:8787',
      token,
      name: 'workstation',
    });
  });

  it('cuts the name to 64 characters', () => {
    const payload = pairingPayload({
      url: 'http://100.64.0.1:8787',
      token,
      name: 'n'.repeat(80),
    });
    expect((JSON.parse(payload) as { name: string }).name).toHaveLength(64);
  });

  it('brackets an IPv6 host', () => {
    expect(bridgeUrl('fd7a:115c:a1e0::1', 8787)).toBe(
      'http://[fd7a:115c:a1e0::1]:8787',
    );
    expect(bridgeUrl('100.64.0.1', 8787)).toBe('http://100.64.0.1:8787');
  });

  it('draws a square QR with a quiet border', () => {
    const text = pairingPayload({
      url: 'http://100.64.0.1:8787',
      token,
      name: 'workstation',
    });
    const extent = Math.sqrt(toQR(text).length);
    const lines = terminalQR(text).replace(/\n$/, '').split('\n');
    expect(lines.every((line) => [...line].length === extent + 4)).toBe(true);
    expect(lines).toHaveLength(Math.ceil((extent + 4) / 2));
    expect(lines.join('')).toMatch(/^[█▀▄ ]+$/);
  });

  it('prints the QR only in a terminal', () => {
    const config = { host: '100.64.0.1', port: 8787, token };
    const piped = pairingText(config, { tty: false, hostname: 'workstation' });
    expect(piped).toContain('Bridge URL: http://100.64.0.1:8787');
    expect(piped).toContain(`Pairing token: ${token}`);
    expect(piped).not.toContain('█');
    const shown = pairingText(config, { tty: true, hostname: 'workstation' });
    expect(shown).toContain('█');
    expect(shown).toContain('Scan it in Herd Remote with scan code:');
  });

  it('skips the QR for an address the phone cannot reach', () => {
    for (const host of ['0.0.0.0', '::', '127.0.0.1', '::1', 'localhost']) {
      const text = pairingText(
        { host, port: 8787, token },
        { tty: true, hostname: 'workstation' },
      );
      expect(text).not.toContain('█');
      expect(text).toContain(
        `No QR code: the bridge listens on ${host}, which your phone cannot reach. Set HERDR_MOBILE_HOST to this computer's Tailscale address.`,
      );
    }
  });
});
