import { isIP } from 'node:net';
import { toQR } from 'toqr';

/** Light modules around the code, so a scanner finds its edges. */
const QUIET = 2;
/** Hosts the phone can never reach: the bridge would not be paired by them. */
const UNREACHABLE = new Set(['0.0.0.0', '::', '127.0.0.1', '::1', 'localhost']);

/** The bridge's address as the app saves it; IPv6 hosts go in brackets. */
export function bridgeUrl(host: string, port: number) {
  return `http://${isIP(host) === 6 ? `[${host}]` : host}:${port}`;
}

/**
 * What the QR holds: JSON text, never a link. A `herdr-mobile://` link would
 * let any camera app open Herd Remote with the token in a route parameter.
 */
export function pairingPayload(input: {
  url: string;
  token: string;
  name: string;
}) {
  return JSON.stringify({
    herdRemote: 1,
    url: input.url,
    token: input.token,
    name: input.name.slice(0, 64),
  });
}

/**
 * The QR drawn with half blocks for a dark terminal: light modules (and the
 * quiet border) in the text colour, dark modules left as the background.
 * Each line covers two rows of modules.
 */
export function terminalQR(text: string) {
  const modules = toQR(text);
  const extent = Math.sqrt(modules.length);
  const size = extent + QUIET * 2;
  const light = (row: number, col: number) => {
    if (row >= size) return false;
    const r = row - QUIET;
    const c = col - QUIET;
    const inside = r >= 0 && r < extent && c >= 0 && c < extent;
    return !inside || modules[r * extent + c] === 0;
  };
  const lines: string[] = [];
  for (let row = 0; row < size; row += 2) {
    let line = '';
    for (let col = 0; col < size; col++) {
      const top = light(row, col);
      const bottom = light(row + 1, col);
      line += top && bottom ? '█' : top ? '▀' : bottom ? '▄' : ' ';
    }
    lines.push(line);
  }
  return lines.join('\n') + '\n';
}

/**
 * What `npm run pairing` prints. The QR only goes to a terminal, so piping the
 * command into a file or a log never stores a second copy of the token.
 */
export function pairingText(
  config: { host: string; port: number; token: string },
  options: { tty: boolean; hostname: string },
) {
  const url = bridgeUrl(config.host, config.port);
  const lines = [`Bridge URL: ${url}`, `Pairing token: ${config.token}`];
  if (!options.tty) return lines.join('\n');
  if (UNREACHABLE.has(config.host))
    return [
      ...lines,
      `No QR code: the bridge listens on ${config.host}, which your phone cannot reach. Set HERDR_MOBILE_HOST to this computer's Tailscale address.`,
    ].join('\n');
  const payload = pairingPayload({
    url,
    token: config.token,
    name: options.hostname,
  });
  return [
    ...lines,
    '',
    'Scan it in Herd Remote with scan code:',
    terminalQR(payload),
  ].join('\n');
}
