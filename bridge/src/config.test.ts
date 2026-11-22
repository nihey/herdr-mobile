import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from './config.js';

// This file is in bridge/src, two levels below the checkout.
const checkout = fileURLToPath(new URL('../../', import.meta.url));

const startedIn = process.cwd();
afterEach(() => {
  vi.unstubAllEnvs();
  process.chdir(startedIn);
});

describe('bridge configuration', () => {
  it("keeps the token and Hermes state in the checkout's .local, wherever the bridge starts", () => {
    vi.stubEnv('HERDR_MOBILE_TOKEN', 't'.repeat(40));
    vi.stubEnv('HERDR_MOBILE_HOST', '127.0.0.1');
    vi.stubEnv('HERDR_MOBILE_TOKEN_FILE', undefined);
    vi.stubEnv('HERDR_MOBILE_HERMES_STATE', undefined);
    // Started from some other folder, as `node bridge/dist/index.js` would be.
    process.chdir(tmpdir());
    const config = loadConfig();
    expect(config.tokenFile).toBe(`${checkout}.local/pairing-token`);
    expect(config.hermesStateFile).toBe(`${checkout}.local/hermes-state.json`);
  });
});
