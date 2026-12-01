import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { createActions, defaultStartTiming } from './actions.js';
import { loadConfig } from './config.js';
import { createHttpServer } from './http.js';
import { pairingText } from './pairing.js';
import { createBridge } from './server.js';
import { HerdrClient } from './socket.js';
import { createDiscovery } from './discovery.js';
import { createHerdrStarter, createLaunch } from './launch.js';
import {
  COORDINATOR_INSTRUCTIONS,
  createCoordinator,
} from './hermes/coordinator.js';
import { spawnHost } from './hermes/host.js';
import { createTools } from './hermes/tools.js';

const config = loadConfig();
if (process.argv.includes('--pairing')) {
  console.log(
    pairingText(config, {
      tty: process.stdout.isTTY === true,
      hostname: hostname(),
    }),
  );
} else {
  const client = new HerdrClient(config.socketPath);
  const request = client.request.bind(client);
  // Hermes starts lazily, the first time the app asks for the conversation.
  const hermes = createCoordinator({
    spawn: () =>
      existsSync(config.hermesPython)
        ? spawnHost({ python: config.hermesPython })
        : null,
    tools: createTools(
      createActions(request, defaultStartTiming, homedir()),
      (kind) => `${kind}-${randomBytes(2).toString('hex')}`,
    ),
    stateFile: config.hermesStateFile,
    readCodexConfig: () => {
      try {
        return readFileSync(config.codexConfig, 'utf8');
      } catch {
        return null;
      }
    },
    instructions: COORDINATOR_INSTRUCTIONS,
  });
  const app = createBridge({
    token: config.token,
    request,
    discover: createDiscovery(),
    hermes,
    // Only after the socket refused the connection (e.g. Herdr crashed).
    startHerdr: createHerdrStarter({
      ping: () => client.request('ping', {}, 2000),
      launch: createLaunch({
        socketPath: config.socketPath,
        homeDir: homedir(),
        env: process.env,
      }),
    }),
  });
  const http = createHttpServer(app);
  const { server } = http;
  server.on('error', (error: NodeJS.ErrnoException) => {
    console.error(
      `Bridge could not listen (${error.code ?? 'unknown'}). Check Tailscale and the configured port.`,
    );
    process.exitCode = 1;
  });
  server.listen(config.port, config.host, () => {
    console.log(
      `Herdr Mobile bridge: http://${config.host}:${config.port}/graphql\nPairing token file: ${config.tokenFile}\nShow pairing settings: npm run pairing -w bridge\nHerdr socket: ${config.socketPath}`,
    );
  });
  // Requests and Hermes tool calls in flight (a start takes up to 38 s)
  // finish first, within the
  // app's 45 s timeout and systemd's default 90 s stop timeout. A second
  // signal stops the bridge at once.
  const shutdown = () => {
    void Promise.all([hermes.drain(45000), http.drain(45000)]).then(() =>
      process.exit(0),
    );
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
