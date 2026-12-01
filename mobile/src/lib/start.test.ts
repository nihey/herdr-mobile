import { describe, expect, it } from 'vitest';
import { CombinedGraphQLErrors } from '@apollo/client/errors';
import { errorMessage } from './errors';
import { OUTDATED_BRIDGE } from './sessions';
import {
  loadError,
  openStarted,
  startError,
  switchFailed,
  type AgentRoute,
} from './start';

const graphql = (message: string, code?: string) =>
  new CombinedGraphQLErrors({
    errors: [{ message, ...(code ? { extensions: { code } } : {}) }],
  });

describe('starting on a chosen machine', () => {
  it('uncertain delivery names the machine', () => {
    const lost = new Error('fetch failed: timeout');
    expect(startError(lost, false, 'laptop')).toBe(
      'Delivery is uncertain. Refresh your agents before trying again; the session may already be starting on laptop.',
    );
    expect(startError(lost, true, 'laptop')).toBe(
      'Delivery is uncertain. Refresh before trying again; the terminal may already be open on laptop.',
    );
  });

  it('herdr down on the chosen machine', () => {
    const down = graphql('Cannot connect to Herdr.', 'not_running');
    const message =
      'Herdr is not running on laptop. Switch to it and use start herdr.';
    expect(startError(down, false, 'laptop')).toBe(message);
    expect(loadError(down, 'laptop')).toBe(message);
  });

  it('bridge messages stay as they are', () => {
    const stuck = graphql('Herdr did not answer.', 'unavailable');
    expect(startError(stuck, false, 'laptop')).toBe(errorMessage(stuck));
    expect(loadError(stuck, 'laptop')).toBe(errorMessage(stuck));
    const outdated = graphql(
      'Cannot query field "homeFolder" on type "Query".',
    );
    expect(startError(outdated, true, 'laptop')).toBe(OUTDATED_BRIDGE);
    expect(loadError(outdated, 'laptop')).toBe(OUTDATED_BRIDGE);
  });

  it('a failed switch says where the session started', () => {
    expect(switchFailed('laptop')).toBe(
      'The session started on laptop, but the app could not switch to it. Open manage machines and switch to laptop to see it.',
    );
  });
});

describe('opening a started session', () => {
  const record = () => {
    const calls: string[] = [];
    const routes: AgentRoute[] = [];
    return {
      calls,
      routes,
      activate: async (id: string) => {
        calls.push(`activate:${id}`);
      },
      navigate: (route: AgentRoute) => {
        calls.push(`navigate:${route.params.paneId}`);
        routes.push(route);
      },
    };
  };

  it('switches before opening a session on another machine', async () => {
    const deps = record();
    await openStarted(
      { machineId: 'm2', activeId: 'm1', paneId: 'p1', raw: true },
      deps,
    );
    expect(deps.calls).toEqual(['activate:m2', 'navigate:p1']);
    expect(deps.routes[0]).toEqual({
      pathname: '/agent/[paneId]',
      params: { paneId: 'p1', raw: '1', machineId: 'm2' },
    });
  });

  it('opens without switching on the active machine', async () => {
    const deps = record();
    await openStarted(
      { machineId: 'm1', activeId: 'm1', paneId: 'p1', raw: false },
      deps,
    );
    expect(deps.calls).toEqual(['navigate:p1']);
    expect(deps.routes[0]?.params).not.toHaveProperty('raw');
  });

  it('never opens when the switch fails', async () => {
    const deps = record();
    const failure = new Error('Secure storage is unavailable.');
    await expect(
      openStarted(
        { machineId: 'm2', activeId: 'm1', paneId: 'p1', raw: false },
        {
          activate: () => Promise.reject(failure),
          navigate: deps.navigate,
        },
      ),
    ).rejects.toBe(failure);
    expect(deps.calls).toEqual([]);
  });
});
