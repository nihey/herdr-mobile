import { CombinedGraphQLErrors, ServerError } from '@apollo/client/errors';
import { errorMessage } from './errors';
import { herdrDown } from './herdr';
import { isOutdated, OUTDATED_BRIDGE } from './sessions';

/** The sheet never starts Herdr: that happens on the machine's home screen. */
const herdrDownOn = (machineName: string) =>
  `Herdr is not running on ${machineName}. Switch to it and use start herdr.`;

/** Why a session or terminal did not start on `machineName`. */
export function startError(
  reason: unknown,
  terminal: boolean,
  machineName: string,
) {
  if (isOutdated(reason)) return OUTDATED_BRIDGE;
  if (herdrDown(reason)) return herdrDownOn(machineName);
  if (
    CombinedGraphQLErrors.is(reason) ||
    (ServerError.is(reason) && reason.statusCode === 401)
  )
    return errorMessage(reason);
  // The request may have reached the bridge: never retried automatically.
  return terminal
    ? `Delivery is uncertain. Refresh before trying again; the terminal may already be open on ${machineName}.`
    : `Delivery is uncertain. Refresh your agents before trying again; the session may already be starting on ${machineName}.`;
}

/** Why the sheet could not list `machineName`'s projects. */
export function loadError(reason: unknown, machineName: string) {
  if (isOutdated(reason)) return OUTDATED_BRIDGE;
  if (herdrDown(reason)) return herdrDownOn(machineName);
  return errorMessage(reason);
}

export const switchFailed = (machineName: string) =>
  `The session started on ${machineName}, but the app could not switch to it. Open manage machines and switch to ${machineName} to see it.`;

export type AgentRoute = {
  pathname: '/agent/[paneId]';
  params: { paneId: string; raw?: '1'; machineId: string };
};

/**
 * Open a session that just started. Agent routes need the active machine, so
 * a session on another machine opens only after the switch succeeded; a
 * failed switch rejects without opening anything.
 */
export async function openStarted(
  input: {
    machineId: string;
    activeId: string | null;
    paneId: string;
    raw: boolean;
  },
  deps: {
    activate: (id: string) => Promise<void>;
    navigate: (route: AgentRoute) => void;
  },
) {
  if (input.machineId !== input.activeId) await deps.activate(input.machineId);
  deps.navigate({
    pathname: '/agent/[paneId]',
    params: {
      paneId: input.paneId,
      ...(input.raw ? { raw: '1' as const } : {}),
      machineId: input.machineId,
    },
  });
}
