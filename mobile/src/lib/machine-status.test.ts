import { describe, expect, it } from 'vitest';
import { CombinedGraphQLErrors, ServerError } from '@apollo/client/errors';
import {
  statusFromAgents,
  statusFromError,
  statusLabel,
} from './machine-status';

const graphql = (message: string, code: string) =>
  new CombinedGraphQLErrors({
    errors: [{ message, extensions: { code } }],
  });
const agents = (...statuses: string[]) =>
  statuses.map((status) => ({ status }));

describe('a machine in the list', () => {
  it('counts agents needing input first', () => {
    const status = statusFromAgents(agents('blocked', 'blocked', 'working'));
    expect(status).toEqual({
      kind: 'online',
      input: 2,
      working: 1,
      agents: 3,
    });
    expect(statusLabel(status)).toEqual({
      mark: '●',
      text: '2 need input',
      tone: 'input',
    });
    expect(statusLabel(statusFromAgents(agents('blocked'))).text).toBe(
      '1 needs input',
    );
  });

  it('then working agents', () => {
    expect(statusLabel(statusFromAgents(agents('working')))).toEqual({
      mark: '●',
      text: '1 working',
      tone: 'working',
    });
  });

  it('idle when nothing is running', () => {
    expect(
      statusLabel(statusFromAgents(agents('done', 'idle', 'unknown'))),
    ).toEqual({ mark: '●', text: 'idle', tone: 'online' });
    expect(statusLabel(statusFromAgents([]))).toEqual({
      mark: '●',
      text: 'no agents',
      tone: 'online',
    });
  });

  it('a rejected token', () => {
    const rejected = new ServerError('Unauthorized', {
      response: new Response(null, { status: 401 }),
      bodyText: '',
    });
    expect(statusFromError(rejected)).toEqual({ kind: 'rejected' });
    expect(statusLabel(statusFromError(rejected))).toEqual({
      mark: '○',
      text: 'token rejected',
      tone: 'down',
    });
  });

  it('herdr not running is not offline', () => {
    expect(
      statusLabel(
        statusFromError(graphql('Cannot connect to Herdr.', 'not_running')),
      ),
    ).toEqual({ mark: '○', text: 'herdr not running', tone: 'down' });
  });

  it('other bridge errors', () => {
    expect(
      statusLabel(
        statusFromError(graphql('Cannot connect to Herdr.', 'unavailable')),
      ).text,
    ).toBe('herdr not answering');
  });

  it('network failures are offline', () => {
    for (const error of [
      new Error('fetch failed: timeout'),
      new TypeError('Network request failed'),
    ])
      expect(statusLabel(statusFromError(error))).toEqual({
        mark: '○',
        text: 'offline',
        tone: 'down',
      });
  });

  it('checking', () => {
    expect(statusLabel({ kind: 'checking' })).toEqual({
      mark: '…',
      text: 'checking…',
      tone: 'checking',
    });
  });
});
