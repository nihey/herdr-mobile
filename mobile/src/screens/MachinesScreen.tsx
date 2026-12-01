import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import { CombinedGraphQLErrors } from '@apollo/client/errors';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Laptop,
  Monitor,
  Network,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react-native';
import { useSession } from '@/lib/session-context';
import { DISCOVER_MACHINES } from '@/lib/graphql';
import { errorMessage } from '@/lib/errors';
import { arrangeDiscovery, bridgeOrigin, findBridges } from '@/lib/discovery';
import type { DiscoveredMachine } from '@/lib/types';
import type { MachineSummary } from '@/lib/machines';
import {
  Button,
  c,
  IconButton,
  mono,
  Notice,
  s,
  Screen,
  Sheet,
  Status,
} from '@/components/ui';
import { PairMachineModal } from './PairMachineModal';
import { useHomeBack } from '@/hooks/useHomeBack';

export function MachinesScreen() {
  useHomeBack();
  const {
    machines,
    activeMachine,
    activate,
    remove,
    client,
    busy,
    storageError,
    reload,
  } = useSession();
  const [pairing, setPairing] = useState<{ name: string; url: string } | null>(
    null,
  );
  const [removing, setRemoving] = useState<MachineSummary | null>(null);
  const [peers, setPeers] = useState<DiscoveredMachine[]>([]);
  const [scanned, setScanned] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState('');
  const [actionError, setActionError] = useState('');
  // Peers whose bridge answered on port 8787; null while checking.
  const [found, setFound] = useState<Set<string> | null>(null);
  const [showOthers, setShowOthers] = useState(false);
  const checkRun = useRef(0);
  const alive = useRef(true);
  const scanPending = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const discover = async () => {
    if (!client || scanPending.current) return;
    scanPending.current = true;
    setScanning(true);
    setScanError('');
    try {
      const result = await client.query<{
        discoveredMachines: DiscoveredMachine[];
      }>({ query: DISCOVER_MACHINES });
      if (!result.data) throw new Error('No device inventory returned.');
      if (alive.current) {
        const discovered = result.data.discoveredMachines;
        setPeers(discovered);
        setScanned(true);
        setFound(null);
        // Only when discover is tapped: one token-less GET per online peer.
        const run = ++checkRun.current;
        void findBridges(discovered).then((bridges) => {
          if (alive.current && run === checkRun.current) setFound(bridges);
        });
      }
    } catch (reason) {
      if (alive.current)
        setScanError(
          CombinedGraphQLErrors.is(reason) &&
            reason.errors.some((e) => e.message.includes('Cannot query field'))
            ? 'This bridge needs an update for discovery. Update and restart it, or add a machine manually.'
            : errorMessage(reason),
        );
    } finally {
      scanPending.current = false;
      if (alive.current) setScanning(false);
    }
  };
  const select = async (id: string) => {
    setActionError('');
    try {
      await activate(id);
      router.replace('/');
    } catch (reason) {
      if (alive.current)
        setActionError(
          reason instanceof Error
            ? reason.message
            : 'Could not switch machines.',
        );
    }
  };
  const confirmRemove = async () => {
    if (!removing) return;
    const wasActive = removing.id === activeMachine?.id;
    setActionError('');
    try {
      await remove(removing.id);
      if (alive.current) setRemoving(null);
      if (wasActive) router.replace('/');
    } catch {
      if (alive.current)
        setActionError('Could not remove the saved machine. Please try again.');
    }
  };
  const discovery =
    scanned && found ? arrangeDiscovery(peers, found, machines) : null;
  const addPeer = (peer: DiscoveredMachine) => {
    const address =
      peer.addresses.find((item) => !item.includes(':')) ?? peer.addresses[0];
    if (!address) return;
    setPairing({
      name: peer.name.slice(0, 64),
      url: `http://${address.includes(':') ? `[${address}]` : address}:8787`,
    });
  };
  return (
    <Screen>
      <ScrollView
        contentContainerStyle={[s.page, { paddingTop: 12 }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={s.between}>
          <IconButton
            label="Back to agents"
            onPress={() => router.replace('/')}
          >
            <ArrowLeft size={21} color={c.text} />
          </IconButton>
          <Text style={s.eyebrow}>your private network</Text>
          <Monitor size={22} color={c.accent} />
        </View>
        <View style={{ gap: 6 }}>
          <Text style={s.title}>machines</Text>
          <Text style={s.muted}>
            A place for every agent. Switch computers while the work keeps
            running.
          </Text>
        </View>
        {storageError && (
          <>
            <Notice message={storageError} danger />
            <Button
              title="retry saved machines"
              variant="secondary"
              busy={busy}
              onPress={() => {
                void reload().catch(() =>
                  setActionError(
                    'Secure storage is still unavailable. Please try again.',
                  ),
                );
              }}
            />
          </>
        )}
        {!!actionError && <Notice message={actionError} danger />}
        <View style={s.between}>
          <Text style={s.eyebrow}>saved · {machines.length}</Text>
          <Button
            title="add manually"
            variant="secondary"
            disabled={busy || scanning}
            icon={<Plus size={15} color={c.text} />}
            onPress={() => setPairing({ name: '', url: '' })}
          />
        </View>
        {machines.map((machine) => {
          const current = machine.id === activeMachine?.id;
          return (
            <View
              key={machine.id}
              style={[s.card, { borderColor: current ? c.accent : c.line }]}
            >
              <View style={s.between}>
                <View style={[s.row, { flex: 1 }]}>
                  <Laptop color={current ? c.accent : c.muted} size={22} />
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text numberOfLines={1} style={s.heading}>
                      {machine.name}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[s.muted, { fontFamily: mono, fontSize: 10 }]}
                    >
                      {machine.url}
                    </Text>
                  </View>
                </View>
                <IconButton
                  label={`Remove ${machine.name}`}
                  onPress={() => {
                    if (!busy && !scanning) setRemoving(machine);
                  }}
                >
                  <Trash2 size={17} color={c.muted} />
                </IconButton>
              </View>
              {current ? (
                <View style={[s.row, { gap: 7 }]}>
                  <Check size={15} color={c.accent} />
                  <Text
                    style={{ color: c.accent, fontFamily: mono, fontSize: 12 }}
                  >
                    current machine
                  </Text>
                </View>
              ) : (
                <Button
                  title={`use ${machine.name}`}
                  variant="secondary"
                  disabled={busy || scanning}
                  onPress={() => void select(machine.id)}
                />
              )}
            </View>
          );
        })}
        {!machines.length && (
          <View style={s.card}>
            <Text style={s.heading}>your first connection</Text>
            <Text style={s.muted}>
              Add one computer manually. Its bridge can then discover other
              devices on your tailnet.
            </Text>
          </View>
        )}
        <View style={[s.divider, { marginVertical: 4 }]} />
        <View style={s.row}>
          <Network size={21} color={c.accent} />
          <Text style={s.heading}>discover on tailscale</Text>
        </View>
        <Text style={s.muted}>
          {activeMachine
            ? `Find devices visible to ${activeMachine.name}. Each computer needs its own Herdr Mobile bridge and pairing token.`
            : 'Discovery is available after you pair with a computer running the bridge.'}
        </Text>
        <Button
          title={scanned ? 'refresh discovered devices' : 'discover devices'}
          variant="secondary"
          disabled={!client || busy}
          busy={scanning}
          icon={<RefreshCw size={17} color={c.text} />}
          onPress={() => void discover()}
        />
        {!!scanError && <Notice message={scanError} danger />}
        {scanned && !found && peers.length > 0 && (
          <Text style={s.muted}>checking for bridges…</Text>
        )}
        {scanned && !peers.length && (
          <Notice message="No visible devices were returned. Check Tailscale on the connected computer, or add a machine manually." />
        )}
        {discovery && peers.length > 0 && (
          <>
            <Text style={s.eyebrow}>
              bridge found · {discovery.bridges.length}
            </Text>
            {discovery.bridges.map(({ peer, saved }) => (
              <View key={peer.id} style={s.card}>
                <View style={s.between}>
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text numberOfLines={1} style={s.heading}>
                      {peer.name}
                    </Text>
                    <Text style={[s.muted, { fontFamily: mono, fontSize: 11 }]}>
                      {peer.os ?? 'device'} ·{' '}
                      {saved
                        ? `saved as ${saved.name}`
                        : (bridgeOrigin(peer) ?? '').replace(/^http:\/\//, '')}
                    </Text>
                  </View>
                  <Status status="online" />
                </View>
                {!saved && (
                  <Button
                    title={`add ${peer.name}`}
                    variant="secondary"
                    disabled={busy || scanning}
                    onPress={() => addPeer(peer)}
                  />
                )}
              </View>
            ))}
            <Text style={s.muted}>
              Checked port 8787 from this phone. A bridge on another port can
              still be added manually.
            </Text>
            {discovery.others.length > 0 && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${showOthers ? 'Hide' : 'Show'} other devices`}
                accessibilityState={{ expanded: showOthers }}
                onPress={() => setShowOthers((value) => !value)}
                style={[s.row, { gap: 6, minHeight: 32 }]}
              >
                <Text style={s.eyebrow}>
                  other devices · {discovery.others.length}
                </Text>
                {showOthers ? (
                  <ChevronDown size={14} color={c.dim} />
                ) : (
                  <ChevronRight size={14} color={c.dim} />
                )}
              </Pressable>
            )}
            {showOthers && (
              <>
                {discovery.others.map((peer) => (
                  <View key={peer.id} style={s.card}>
                    <View style={s.between}>
                      <View style={{ flex: 1, gap: 3 }}>
                        <Text numberOfLines={1} style={s.heading}>
                          {peer.name}
                        </Text>
                        <Text style={s.muted}>
                          {peer.os ?? 'Device'}
                          {peer.self ? ' · Connected computer' : ''}
                        </Text>
                      </View>
                      <Status status={peer.online ? 'online' : 'offline'} />
                    </View>
                    <Text
                      selectable
                      style={[s.muted, { fontFamily: mono, fontSize: 11 }]}
                    >
                      {peer.addresses.join('\n')}
                    </Text>
                    {!!peer.dnsName && (
                      <Text
                        numberOfLines={1}
                        style={[s.muted, { fontSize: 11 }]}
                      >
                        {peer.dnsName}
                      </Text>
                    )}
                    <Button
                      title={`add ${peer.name}`}
                      variant="secondary"
                      disabled={busy || scanning}
                      onPress={() => addPeer(peer)}
                    />
                  </View>
                ))}
                <Text style={s.muted}>
                  No bridge answered on port 8787 from these (offline devices,
                  and any past the first 64, are not checked). Online means
                  connected to Tailscale. Discovery never installs anything
                  remotely.
                </Text>
              </>
            )}
          </>
        )}
      </ScrollView>
      {pairing && (
        <PairMachineModal
          initialName={pairing.name}
          initialUrl={pairing.url}
          onClose={() => setPairing(null)}
        />
      )}
      <Sheet
        visible={!!removing}
        title="remove saved machine?"
        onClose={() => {
          if (!busy) setRemoving(null);
        }}
      >
        <Text style={s.body}>{removing?.name}</Text>
        <Text style={s.muted}>
          This removes the saved connection from this phone. Agents on the
          computer keep running.
        </Text>
        {!!actionError && <Notice message={actionError} danger />}
        <Button
          title="remove machine"
          variant="danger"
          busy={busy}
          onPress={() => void confirmRemove()}
        />
        <Button
          title="keep machine"
          variant="secondary"
          disabled={busy}
          onPress={() => setRemoving(null)}
        />
      </Sheet>
    </Screen>
  );
}
