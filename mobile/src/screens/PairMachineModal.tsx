import { useRef, useState } from 'react';
import { Text } from 'react-native';
import { router } from 'expo-router';
import { useSession } from '@/lib/session-context';
import { ScanQrCode } from 'lucide-react-native';
import { pairingError } from '@/lib/errors';
import {
  NOT_A_CODE,
  parsePairingCode,
  SCAN_UNAVAILABLE,
  type PairingCode,
} from '@/lib/pairing';
import { canScan, scanCode } from '@/lib/scan';
import { Button, c, Field, Notice, s, Sheet } from '@/components/ui';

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
  const scanning = useRef(false);
  // Values are passed in: after a scan, the fields' state has not landed yet.
  const pair = async (input: { url: string; token: string; name: string }) => {
    if (submitting.current) return;
    submitting.current = true;
    const controller = new AbortController();
    checking.current = controller;
    setCancellable(true);
    setError('');
    try {
      await connect(input.url, input.token, input.name, controller.signal);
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
  const scan = async () => {
    if (scanning.current || submitting.current) return;
    scanning.current = true;
    setError('');
    try {
      let text: string | null;
      try {
        text = await scanCode();
      } catch {
        setError(SCAN_UNAVAILABLE);
        return;
      }
      if (text === null) return;
      let code: PairingCode;
      try {
        code = parsePairingCode(text);
      } catch {
        setError(NOT_A_CODE);
        return;
      }
      // The code comes from the bridge itself: its address wins over a
      // prefilled discovery address.
      const chosenName = name.trim() ? name : (code.name ?? '');
      setUrl(code.url);
      setToken(code.token);
      setName(chosenName);
      await pair({ url: code.url, token: code.token, name: chosenName });
    } finally {
      scanning.current = false;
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
        Herdr and its Mobile bridge must be running on this machine. Run npm run
        pairing -w bridge there, then scan the code it prints, or type its
        address and token.
      </Text>
      {canScan() && !cancellable && (
        <Button
          title="scan code"
          variant="secondary"
          accessibilityLabel="Scan the pairing code from this machine"
          disabled={busy}
          icon={<ScanQrCode size={16} color={c.text} />}
          onPress={() => void scan()}
        />
      )}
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
        onPress={() => void pair({ url, token, name })}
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
