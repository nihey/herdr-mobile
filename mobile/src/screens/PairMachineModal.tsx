import { useRef, useState } from 'react';
import { Text } from 'react-native';
import { router } from 'expo-router';
import { useSession } from '@/lib/session-context';
import { pairingError } from '@/lib/errors';
import { Button, Field, Notice, s, Sheet } from '@/components/ui';

export function PairMachineModal({
  initialName,
  initialUrl,
  onClose,
}: {
  initialName: string;
  initialUrl: string;
  onClose: () => void;
}) {
  const { connect, busy } = useSession();
  const [name, setName] = useState(initialName);
  const [url, setUrl] = useState(initialUrl);
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const submitting = useRef(false);
  const checking = useRef<AbortController | null>(null);
  const [cancellable, setCancellable] = useState(false);
  const pair = async () => {
    if (submitting.current) return;
    submitting.current = true;
    const controller = new AbortController();
    checking.current = controller;
    setCancellable(true);
    setError('');
    try {
      await connect(url, token, name, controller.signal);
      onClose();
      router.replace('/');
    } catch (reason) {
      // Cancelled by the user: nothing to report.
      if (controller.signal.aborted) return;
      setError(pairingError(reason));
    } finally {
      submitting.current = false;
      checking.current = null;
      setCancellable(false);
    }
  };
  return (
    <Sheet
      title="add a machine"
      visible
      onClose={() => {
        // Closing cancels a check that is under way; a save is never cut off.
        if (checking.current) checking.current.abort();
        else if (busy) return;
        onClose();
      }}
    >
      <Text style={s.muted}>
        Herdr and its Mobile bridge must be running on this machine. Get its
        token locally with npm run pairing -w bridge.
      </Text>
      <Field
        label="machine name"
        accessibilityLabel="Machine name"
        placeholder="e.g. Work laptop"
        value={name}
        onChangeText={setName}
        maxLength={64}
        editable={!busy}
      />
      <Field
        label="bridge address"
        accessibilityLabel="Bridge address"
        placeholder="http://100.x.x.x:8787"
        value={url}
        onChangeText={setUrl}
        keyboardType="url"
        maxLength={384}
        editable={!busy}
      />
      <Field
        label="pairing token"
        accessibilityLabel="Pairing token"
        placeholder="Token from this machine’s bridge"
        value={token}
        onChangeText={setToken}
        secureTextEntry
        maxLength={512}
        editable={!busy}
        autoComplete="off"
      />
      {!!error && <Notice message={error} danger />}
      <Button
        title="verify and add machine"
        busy={busy}
        disabled={!name.trim() || !url.trim() || !token.trim()}
        onPress={() => void pair()}
      />
      {cancellable && (
        <Button
          title="cancel"
          variant="secondary"
          accessibilityLabel="Cancel adding this machine"
          onPress={() => checking.current?.abort()}
        />
      )}
      <Text style={s.muted}>
        Pairing checks this bridge before saving. This machine will become your
        active connection.
      </Text>
    </Sheet>
  );
}
