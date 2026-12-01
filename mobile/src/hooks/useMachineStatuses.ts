import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from '@/lib/session-context';
import { WIDGET_AGENTS } from '@/lib/graphql';
import {
  statusFromAgents,
  statusFromError,
  type MachineStatus,
} from '@/lib/machine-status';

/** Each machine's read; well under the 45 s request limit. */
export const STATUS_TIMEOUT_MS = 10000;

/**
 * Every saved machine's status, read in parallel when mounted and on
 * `refresh`. Held in memory only; a read that ends after unmount or after a
 * newer refresh is dropped.
 */
export function useMachineStatuses() {
  const { machines, clientFor } = useSession();
  const [statuses, setStatuses] = useState<Record<string, MachineStatus>>({});
  const generation = useRef(0);
  const ids = machines.map((machine) => machine.id).join(' ');

  const refresh = useCallback(() => {
    const run = ++generation.current;
    const list = ids ? ids.split(' ') : [];
    setStatuses(
      Object.fromEntries(list.map((id) => [id, { kind: 'checking' as const }])),
    );
    for (const id of list) {
      const client = clientFor(id, STATUS_TIMEOUT_MS);
      if (!client) continue;
      client
        .query<{ session: { agents: { status: string }[] } }>({
          query: WIDGET_AGENTS,
        })
        .then((result) => {
          if (!result.data) throw new Error('No session returned.');
          return statusFromAgents(result.data.session.agents);
        })
        .catch(statusFromError)
        .then((status) => {
          if (run === generation.current)
            setStatuses((current) => ({ ...current, [id]: status }));
        })
        .finally(() => client.stop());
    }
  }, [ids, clientFor]);

  useEffect(() => {
    refresh();
    const current = generation;
    return () => {
      // Unmounted: drop every read still under way.
      current.current++;
    };
  }, [refresh]);

  return { statuses, refresh };
}
