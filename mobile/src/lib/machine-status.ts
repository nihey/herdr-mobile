import { CombinedGraphQLErrors, ServerError } from '@apollo/client/errors';
import { herdrDown } from './herdr';
import { group } from './widget';

/**
 * One saved machine as the machine list shows it, from a fresh read of its
 * agents. Kept in memory only while the list is open.
 */
export type MachineStatus =
  | { kind: 'checking' }
  | { kind: 'online'; input: number; working: number; agents: number }
  | { kind: 'offline' | 'rejected' | 'herdr-down' | 'herdr-stuck' };

export function statusFromAgents(agents: { status: string }[]): MachineStatus {
  const groups = agents.map((agent) => group(agent.status));
  return {
    kind: 'online',
    input: groups.filter((g) => g === 'input').length,
    working: groups.filter((g) => g === 'working').length,
    agents: agents.length,
  };
}

/**
 * Why a machine could not be read. A Herdr that is down must not look like an
 * unreachable computer: the list is where the user goes to fix it.
 */
export function statusFromError(error: unknown): MachineStatus {
  if (ServerError.is(error) && error.statusCode === 401)
    return { kind: 'rejected' };
  if (herdrDown(error)) return { kind: 'herdr-down' };
  if (CombinedGraphQLErrors.is(error)) return { kind: 'herdr-stuck' };
  return { kind: 'offline' };
}

export function statusLabel(status: MachineStatus): {
  mark: '●' | '○' | '…';
  text: string;
  tone: 'input' | 'working' | 'online' | 'down' | 'checking';
} {
  switch (status.kind) {
    case 'checking':
      return { mark: '…', text: 'checking…', tone: 'checking' };
    case 'online':
      if (status.input)
        return {
          mark: '●',
          text: `${status.input} ${status.input === 1 ? 'needs' : 'need'} input`,
          tone: 'input',
        };
      if (status.working)
        return {
          mark: '●',
          text: `${status.working} working`,
          tone: 'working',
        };
      return {
        mark: '●',
        text: status.agents ? 'idle' : 'no agents',
        tone: 'online',
      };
    case 'rejected':
      return { mark: '○', text: 'token rejected', tone: 'down' };
    case 'herdr-down':
      return { mark: '○', text: 'herdr not running', tone: 'down' };
    case 'herdr-stuck':
      return { mark: '○', text: 'herdr not answering', tone: 'down' };
    case 'offline':
      return { mark: '○', text: 'offline', tone: 'down' };
  }
}
