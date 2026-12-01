import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Check, ChevronRight, Laptop, RefreshCw } from 'lucide-react-native';
import { useSession } from '@/lib/session-context';
import { statusLabel, type MachineStatus } from '@/lib/machine-status';
import { useMachineStatuses } from '@/hooks/useMachineStatuses';
import { Button, c, mono, Notice, s, Sheet } from '@/components/ui';

const TONES = {
  input: c.red,
  working: c.amber,
  online: c.green,
  down: c.dim,
  checking: c.muted,
} as const;

/** A machine's status mark and words, coloured like Herdr's status marks. */
export function MachineStatusText({
  status,
}: {
  status: MachineStatus | undefined;
}) {
  const label = statusLabel(status ?? { kind: 'checking' });
  return (
    <Text
      numberOfLines={1}
      style={{ color: TONES[label.tone], fontFamily: mono, fontSize: 12 }}
    >
      {label.mark} {label.text}
    </Text>
  );
}

/**
 * The saved machines with their live status. Every row can be picked,
 * whatever its status: a machine whose Herdr is down is fixed from its home.
 */
export function MachinePicker({
  selectedId,
  statuses,
  disabled,
  onPick,
  onRefresh,
  onManage,
}: {
  selectedId: string | null;
  statuses: Record<string, MachineStatus>;
  disabled?: boolean;
  onPick: (id: string) => void;
  onRefresh: () => void;
  onManage: () => void;
}) {
  const { machines } = useSession();
  return (
    <View style={{ gap: 2 }}>
      {machines.map((machine) => {
        const selected = machine.id === selectedId;
        return (
          <Pressable
            key={machine.id}
            accessibilityRole="button"
            accessibilityLabel={`Choose ${machine.name}, ${statusLabel(statuses[machine.id] ?? { kind: 'checking' }).text}`}
            accessibilityState={{ selected, disabled }}
            disabled={disabled}
            onPress={() => onPick(machine.id)}
            style={({ pressed }) => [
              s.item,
              s.row,
              { paddingVertical: 10 },
              (selected || pressed) && s.selected,
            ]}
          >
            <Laptop size={16} color={selected ? c.accent : c.muted} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text numberOfLines={1} style={[s.body, { fontWeight: '700' }]}>
                {machine.name}
              </Text>
              <MachineStatusText status={statuses[machine.id]} />
            </View>
            {selected ? (
              <Check size={16} color={c.accent} />
            ) : (
              <ChevronRight size={16} color={c.dim} />
            )}
          </Pressable>
        );
      })}
      <Button
        title="check again"
        variant="ghost"
        accessibilityLabel="Check every machine again"
        disabled={disabled}
        icon={<RefreshCw size={14} color={c.text} />}
        onPress={onRefresh}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Add or manage machines"
        disabled={disabled}
        onPress={onManage}
        style={({ pressed }) => [
          s.item,
          s.row,
          { paddingVertical: 10 },
          pressed && s.selected,
        ]}
      >
        <Text style={[s.body, { flex: 1, color: c.accent }]}>
          add or manage machines
        </Text>
        <ChevronRight size={16} color={c.dim} />
      </Pressable>
    </View>
  );
}

/** The home header's quick switcher: one tap switches the active machine. */
export function SwitchMachineSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  return (
    <Sheet visible={visible} title="switch machine" onClose={onClose}>
      {/* Mounted only while open, so the reads happen when it opens. */}
      {visible && <SwitchMachineList onClose={onClose} />}
    </Sheet>
  );
}

function SwitchMachineList({ onClose }: { onClose: () => void }) {
  const { activeMachine, activate, busy } = useSession();
  const { statuses, refresh } = useMachineStatuses();
  const [error, setError] = useState('');
  return (
    <>
      {!!error && <Notice message={error} danger />}
      <MachinePicker
        selectedId={activeMachine?.id ?? null}
        statuses={statuses}
        disabled={busy}
        onPick={(id) => {
          if (id === activeMachine?.id) {
            onClose();
            return;
          }
          setError('');
          // The home screen remounts for the new machine, closing this sheet.
          activate(id).catch(() =>
            setError('Could not switch machines. Please try again.'),
          );
        }}
        onRefresh={refresh}
        onManage={() => {
          onClose();
          router.push('/machines');
        }}
      />
    </>
  );
}
