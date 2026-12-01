import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { CombinedGraphQLErrors } from '@apollo/client/errors';
import { router } from 'expo-router';
import {
  Check,
  ChevronRight,
  FolderOpen,
  FolderSearch,
  House,
  Laptop,
  Pencil,
  TerminalSquare,
} from 'lucide-react-native';
import { useSession } from '@/lib/session-context';
import { useDictation } from '@/hooks/useDictation';
import {
  HOME_FOLDER,
  KEYS,
  NEW_SESSION_OPTIONS,
  PROMPT,
  SEND_TEXT,
  START_FOLDER_SESSION,
  START_FOLDER_TERMINAL,
  START_HOME_SESSION,
  START_SESSION,
  START_TERMINAL,
  WIDGET_AGENTS,
} from '@/lib/graphql';
import { errorMessage } from '@/lib/errors';
import {
  loadError as describeLoadError,
  startError,
  switchFailed,
} from '@/lib/start';
import { useMachineStatuses } from '@/hooks/useMachineStatuses';
import { handOff } from '@/lib/handoff';
import { languageInfo } from '@/lib/dictation';
import {
  FOLDER,
  folderName,
  HOME,
  kindChoices,
  listedProjects,
  OUTDATED_BRIDGE,
  projectAt,
  shortPath,
  suggestName,
  terminalsSupported,
  validAgentName,
} from '@/lib/sessions';
import { runFailureNotice } from '@/lib/terminal';
import type {
  Agent,
  Project,
  StartedSession,
  StartedTerminal,
} from '@/lib/types';
import {
  Button,
  c,
  Field,
  Loading,
  mono,
  Notice,
  radius,
  s,
  Sheet,
} from '@/components/ui';
import {
  DictationControl,
  SpeechModelSheet,
} from '@/components/DictationControl';
import { FolderBrowser, type ChosenFolder } from './FolderBrowser';
import { MachinePicker, MachineStatusText } from './MachinePicker';

/** What the sheet needs of an agent: names in use and kinds by project. */
type SheetAgent = Pick<Agent, 'workspaceId' | 'kind' | 'name'>;

/** The kind chip for a plain shell (no agent). */
const TERMINAL = 'terminal';

/** The pane Herdr opened before the agent failed, and the daemon's code. */
function openedPane(reason: unknown) {
  if (!CombinedGraphQLErrors.is(reason)) return null;
  for (const error of reason.errors)
    if (typeof error.extensions?.paneId === 'string')
      return {
        paneId: error.extensions.paneId,
        code: String(error.extensions.code ?? ''),
      };
  return null;
}

export function NewSessionSheet({
  agents: homeAgents,
  initialWorkspaceId,
  startOnMachines,
  onClose,
  onOpen,
}: {
  /** The active machine's agents, from the home screen's poll. */
  agents: SheetAgent[];
  initialWorkspaceId: string | null;
  /** Open on the machine list (the active machine could not be read). */
  startOnMachines: boolean;
  onClose: () => void;
  /**
   * Open a terminal on `machineId`, switching to it first if needed; `raw`
   * when no agent runs in it. Rejects when the switch failed.
   */
  onOpen: (paneId: string, raw: boolean, machineId: string) => Promise<void>;
}) {
  const { client, activeMachine, machines, clientFor } = useSession();
  // The machine the session starts on; the home screen stays on the active
  // one until the start.
  const [machineId, setMachineId] = useState(activeMachine?.id ?? '');
  const [choosingMachine, setChoosingMachine] = useState(startOnMachines);
  const { statuses, refresh: refreshStatuses } = useMachineStatuses();
  const onActive = machineId === activeMachine?.id;
  const machineName =
    machines.find((m) => m.id === machineId)?.name ??
    activeMachine?.name ??
    'your computer';
  // Another machine gets its own client, stopped when the choice changes.
  const other = useMemo(
    () => (onActive ? null : clientFor(machineId)),
    [onActive, clientFor, machineId],
  );
  useEffect(() => () => other?.stop(), [other]);
  const sheetClient = other ?? client;
  const [otherAgents, setOtherAgents] = useState<SheetAgent[]>([]);
  const agents = onActive ? homeAgents : otherAgents;
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [supported, setSupported] = useState<string[]>([]);
  const [homeFolder, setHomeFolder] = useState<string | null>(null);
  // False on a bridge older than 0.5.0 (no terminals or home sessions).
  const [canTerminal, setCanTerminal] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [workspaceId, setWorkspaceId] = useState(initialWorkspaceId);
  // The folder chosen by browsing (workspaceId FOLDER).
  const [folder, setFolder] = useState<ChosenFolder | null>(null);
  const [picking, setPicking] = useState(!initialWorkspaceId);
  const [browsing, setBrowsing] = useState(false);
  const [filter, setFilter] = useState('');
  const [kind, setKind] = useState('');
  const [showMore, setShowMore] = useState(false);
  const [customName, setCustomName] = useState<string | null>(null);
  // The generated name used by the last attempt, kept for any retry.
  const [submittedName, setSubmittedName] = useState<string | null>(null);
  const [task, setTask] = useState('');
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<'starting' | 'sending'>('starting');
  const [error, setError] = useState('');
  const [orphan, setOrphan] = useState<string | null>(null);
  const alive = useRef(true);
  // Starting opens a tab, so guard double taps synchronously.
  const submitting = useRef(false);
  const dictation = useDictation({ onText: setTask, onError: setError });

  // Only the current machine's answers may fill the sheet.
  const loading = useRef(sheetClient);
  const load = useCallback(() => {
    const target = sheetClient;
    loading.current = target;
    if (!target) return;
    const current = () => alive.current && loading.current === target;
    target
      .query<{ agentKinds: string[]; session: { workspaces: Project[] } }>({
        query: NEW_SESSION_OPTIONS,
      })
      .then((result) => {
        if (!current()) return;
        if (!result.data) throw new Error('No projects returned.');
        setProjects(listedProjects(result.data.session.workspaces));
        setSupported(result.data.agentKinds);
        setLoadError('');
      })
      .catch((reason: unknown) => {
        if (current()) setLoadError(describeLoadError(reason, machineName));
      });
    // Separate, so an older bridge still lists projects for agent sessions.
    target
      .query<{ homeFolder: string | null }>({ query: HOME_FOLDER })
      .then((result) => {
        if (!current()) return;
        setHomeFolder(result.data?.homeFolder ?? null);
        setCanTerminal(true);
      })
      .catch((reason: unknown) => {
        if (current()) setCanTerminal(terminalsSupported(reason));
      });
    // Another machine's agents, for free names and its usual kinds.
    if (target !== client)
      target
        .query<{ session: { agents: SheetAgent[] } }>({ query: WIDGET_AGENTS })
        .then((result) => {
          if (current() && result.data)
            setOtherAgents(result.data.session.agents);
        })
        .catch(() => {
          // The project list reports a machine that cannot be read.
        });
  }, [sheetClient, client, machineName]);
  useEffect(() => {
    alive.current = true;
    load();
    return () => {
      alive.current = false;
    };
  }, [load]);

  const home: Project = { id: HOME, label: 'home folder', cwd: homeFolder };
  const project =
    workspaceId === HOME
      ? home
      : workspaceId === FOLDER && folder
        ? { id: FOLDER, label: folderName(folder.path), cwd: folder.path }
        : (projects?.find((p) => p.id === workspaceId) ?? null);
  // A preselected project that has since closed falls back to the list.
  const showPicker = picking || !project;
  // An open project's ID; null for the home folder or a browsed folder.
  const target =
    project && project.id !== HOME && project.id !== FOLDER ? project.id : null;
  const chosenFolder = project?.id === FOLDER ? project.cwd : null;
  const choices = useMemo(
    () => kindChoices(agents, target ?? '', supported),
    [agents, target, supported],
  );
  const chosenKind = kind || choices.primary[0] || '';
  const terminal = chosenKind === TERMINAL;
  const taken = agents.map((a) => a.name);
  const name = customName ?? submittedName ?? suggestName(chosenKind, taken);
  const duplicate = !terminal && taken.includes(name);
  const unsupported = !canTerminal && (terminal || workspaceId === HOME);
  const matches = (p: Project) =>
    [p.label, p.cwd]
      .join(' ')
      .toLowerCase()
      .includes(filter.trim().toLowerCase());
  const homeVisible = matches(home);
  const visible = (projects ?? []).filter(matches);
  const place = project?.id === HOME ? 'your home folder' : project?.label;

  const choose = (id: string, chosen: ChosenFolder | null = null) => {
    if (id !== workspaceId || chosen?.path !== folder?.path) {
      if (kind !== TERMINAL) setKind('');
      setShowMore(false);
      setSubmittedName(null);
    }
    setWorkspaceId(id);
    setFolder(chosen);
    setPicking(false);
    setBrowsing(false);
    setError('');
    setOrphan(null);
  };
  // The home folder and open projects' folders keep their usual place.
  const chooseFolder = (chosen: ChosenFolder) => {
    const open = projectAt(projects ?? [], chosen.path);
    if (chosen.home || chosen.path === homeFolder) choose(HOME);
    else if (open) choose(open.id);
    else choose(FOLDER, chosen);
  };

  const chooseMachine = (id: string) => {
    setChoosingMachine(false);
    if (id === machineId) return;
    // Projects, folders, kinds and names belong to one machine; the first
    // task is kept.
    const toActive = id === activeMachine?.id;
    setMachineId(id);
    setProjects(null);
    setSupported([]);
    setHomeFolder(null);
    setCanTerminal(true);
    setLoadError('');
    setOtherAgents([]);
    setWorkspaceId(toActive ? initialWorkspaceId : null);
    setPicking(toActive ? !initialWorkspaceId : true);
    setFolder(null);
    setBrowsing(false);
    setFilter('');
    setKind('');
    setShowMore(false);
    setCustomName(null);
    setSubmittedName(null);
    setError('');
    setOrphan(null);
  };

  const begin = () => {
    submitting.current = true;
    dictation.cancel();
    setBusy(true);
    setPhase('starting');
    setError('');
    setOrphan(null);
  };
  const failed = (reason: unknown, paneId: string | null = null) => {
    submitting.current = false;
    if (!alive.current) return;
    setOrphan(paneId);
    setError(startError(reason, terminal, machineName));
    setBusy(false);
  };

  /** Open what started; a failed switch says where it started. */
  const open = async (paneId: string, raw: boolean) => {
    try {
      await onOpen(paneId, raw, machineId);
    } catch {
      submitting.current = false;
      if (!alive.current) return;
      setError(switchFailed(machineName));
      setBusy(false);
    }
  };

  const openTerminal = async () => {
    if (!sheetClient || !project || submitting.current) return;
    begin();
    const command = task.trim() ? task : '';
    let started: StartedTerminal;
    try {
      const result = await sheetClient.mutate<{
        startTerminal: StartedTerminal;
      }>(
        chosenFolder !== null
          ? {
              mutation: START_FOLDER_TERMINAL,
              variables: { folder: chosenFolder },
            }
          : { mutation: START_TERMINAL, variables: { workspaceId: target } },
      );
      if (!result.data) throw new Error('No terminal returned.');
      started = result.data.startTerminal;
    } catch (reason) {
      failed(reason);
      return;
    }
    const key = `${machineId}/${started.paneId}`;
    if (command && !started.ready) {
      handOff(key, {
        draft: command,
        notice:
          'The shell was still starting, so your command was not run. It is in the box: tap send when you see the prompt.',
      });
    } else if (command) {
      if (alive.current) setPhase('sending');
      // Text, then Enter; neither is ever resent.
      let typed = false;
      try {
        await sheetClient.mutate({
          mutation: SEND_TEXT,
          variables: { paneId: started.paneId, text: command },
        });
        typed = true;
        await sheetClient.mutate({
          mutation: KEYS,
          variables: { target: started.paneId, keys: ['enter'], raw: true },
        });
      } catch {
        handOff(
          key,
          typed
            ? { draft: '', notice: runFailureNotice(true) }
            : {
                draft: command,
                notice:
                  'The terminal opened, but your command may not have reached it. Check the terminal before running it again.',
              },
        );
      }
    }
    await open(started.paneId, true);
  };

  const startSession = async () => {
    if (!sheetClient || !project || submitting.current) return;
    begin();
    // Keep this name for any retry: if the first attempt did start, Herdr
    // rejects the duplicate instead of opening a second tab.
    setSubmittedName(name);
    const firstTask = task.trim() ? task : '';
    let started: StartedSession;
    try {
      const result = await sheetClient.mutate<{
        startSession: StartedSession;
      }>({
        ...(chosenFolder !== null
          ? {
              mutation: START_FOLDER_SESSION,
              variables: { folder: chosenFolder, kind: chosenKind, name },
            }
          : target === null
            ? {
                mutation: START_HOME_SESSION,
                variables: { kind: chosenKind, name },
              }
            : {
                mutation: START_SESSION,
                variables: { workspaceId: target, kind: chosenKind, name },
              }),
      });
      if (!result.data) throw new Error('No session returned.');
      started = result.data.startSession;
    } catch (reason) {
      const opened = openedPane(reason);
      if (opened?.code === 'agent_not_ready') {
        // Started, but stopped at a question (such as a trust prompt).
        handOff(`${machineId}/${opened.paneId}`, {
          draft: firstTask,
          notice: `The agent started but is asking something before it is ready. Read the terminal and answer it first.${
            firstTask ? ' Your first task is in the box and was not sent.' : ''
          }`,
        });
        await open(opened.paneId, false);
        return;
      }
      failed(reason, opened?.paneId ?? null);
      return;
    }
    const key = `${machineId}/${started.paneId}`;
    if (firstTask && !started.ready) {
      handOff(key, {
        draft: firstTask,
        notice:
          'The agent is still starting, so your first task was not sent. It is in the box: send it once the agent shows as idle.',
      });
    } else if (firstTask) {
      if (alive.current) setPhase('sending');
      try {
        await sheetClient.mutate({
          mutation: PROMPT,
          variables: { target: started.paneId, text: firstTask },
        });
      } catch (reason) {
        // Never resent automatically: restore it as the terminal's draft.
        handOff(key, {
          draft: firstTask,
          notice: `The session started, but the first task may not have reached it.${
            CombinedGraphQLErrors.is(reason) ? ` ${errorMessage(reason)}` : ''
          } Read the terminal before sending it again.`,
        });
      }
    }
    await open(started.paneId, false);
  };

  const projectRow = (item: Project) => {
    const selected = item.id === workspaceId;
    const Icon = item.id === HOME ? House : FolderOpen;
    return (
      <Pressable
        key={item.id}
        accessibilityRole="button"
        accessibilityLabel={`Choose ${item.label}`}
        accessibilityState={{ selected }}
        onPress={() => choose(item.id)}
        style={({ pressed }) => [
          s.item,
          s.row,
          { paddingVertical: 10 },
          (selected || pressed) && s.selected,
        ]}
      >
        <Icon size={16} color={c.accent} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text numberOfLines={1} style={[s.body, { fontWeight: '700' }]}>
            {item.label}
          </Text>
          {!!item.cwd && (
            <Text numberOfLines={1} ellipsizeMode="middle" style={s.eyebrow}>
              {shortPath(item.cwd)}
            </Text>
          )}
        </View>
        {selected ? (
          <Check size={16} color={c.accent} />
        ) : (
          <ChevronRight size={16} color={c.dim} />
        )}
      </Pressable>
    );
  };

  const machineRow = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Machine ${machineName}. Change machine`}
      disabled={busy}
      onPress={() => {
        setChoosingMachine(true);
        refreshStatuses();
      }}
      style={[s.item, s.row, s.selected, { paddingVertical: 10 }]}
    >
      <Laptop size={16} color={c.accent} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text numberOfLines={1} style={[s.body, { fontWeight: '700' }]}>
          {machineName}
        </Text>
        <MachineStatusText status={statuses[machineId]} />
      </View>
      <Text style={[s.muted, { color: c.accent }]}>change</Text>
    </Pressable>
  );

  return (
    <Sheet
      visible
      title={
        choosingMachine
          ? 'choose a machine'
          : showPicker && browsing
            ? 'choose a folder'
            : showPicker
              ? 'choose a project'
              : 'new'
      }
      onClose={() => {
        if (busy) return;
        if (choosingMachine) setChoosingMachine(false);
        else if (showPicker && browsing) setBrowsing(false);
        else if (showPicker && project) setPicking(false);
        else onClose();
      }}
    >
      {choosingMachine && (
        <>
          <Text style={s.muted}>
            Where the new session or terminal starts. The home screen stays on{' '}
            {activeMachine?.name ?? 'this machine'} until it starts.
          </Text>
          <MachinePicker
            selectedId={machineId}
            statuses={statuses}
            disabled={busy}
            onPick={chooseMachine}
            onRefresh={refreshStatuses}
            onManage={() => {
              onClose();
              router.push('/machines');
            }}
          />
        </>
      )}
      {!choosingMachine && !(showPicker && browsing) && machineRow}
      {!choosingMachine && !!loadError && <Notice message={loadError} danger />}
      {!choosingMachine && !projects && !loadError && (
        <View style={{ height: 120 }}>
          <Loading label="finding your projects…" />
        </View>
      )}
      {!choosingMachine && projects && showPicker && browsing && (
        <FolderBrowser
          client={sheetClient}
          machineName={machineName}
          onChoose={chooseFolder}
        />
      )}
      {!choosingMachine && projects && showPicker && !browsing && (
        <>
          <Text style={s.muted}>
            Projects open in Herdr on {machineName}, your home folder, or any
            other folder. Each new session or terminal gets its own tab.
          </Text>
          {projects.length > 6 && (
            <Field
              placeholder="find a project"
              accessibilityLabel="Find a project"
              value={filter}
              onChangeText={setFilter}
            />
          )}
          <View style={{ gap: 2 }}>
            {homeVisible && projectRow(home)}
            {/* Right under the home folder, whatever the project filter. */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Browse folders on ${machineName}`}
              onPress={() => setBrowsing(true)}
              style={({ pressed }) => [
                s.item,
                s.row,
                { paddingVertical: 10 },
                (workspaceId === FOLDER || pressed) && s.selected,
              ]}
            >
              <FolderSearch size={16} color={c.accent} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[s.body, { fontWeight: '700' }]}>
                  browse folders…
                </Text>
                <Text
                  numberOfLines={1}
                  ellipsizeMode="middle"
                  style={s.eyebrow}
                >
                  {workspaceId === FOLDER && folder
                    ? folder.label
                    : `any folder on ${machineName}`}
                </Text>
              </View>
              <ChevronRight size={16} color={c.dim} />
            </Pressable>
            {visible.map(projectRow)}
            {!homeVisible && !visible.length && (
              <Text style={s.muted}>No open project matches.</Text>
            )}
          </View>
        </>
      )}
      {!choosingMachine && projects && !showPicker && project && (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Project ${project.label}. Change project`}
            disabled={busy}
            onPress={() => {
              setPicking(true);
              load();
            }}
            style={[s.item, s.row, s.selected, { paddingVertical: 10 }]}
          >
            {project.id === HOME ? (
              <House size={16} color={c.accent} />
            ) : project.id === FOLDER ? (
              <FolderSearch size={16} color={c.accent} />
            ) : (
              <FolderOpen size={16} color={c.accent} />
            )}
            <View style={{ flex: 1, gap: 2 }}>
              <Text numberOfLines={1} style={[s.body, { fontWeight: '700' }]}>
                {project.label}
              </Text>
              {!!project.cwd && (
                <Text
                  numberOfLines={1}
                  ellipsizeMode="middle"
                  style={s.eyebrow}
                >
                  {project.id === FOLDER && folder
                    ? folder.label
                    : shortPath(project.cwd)}
                </Text>
              )}
            </View>
            <Text style={[s.muted, { color: c.accent }]}>change</Text>
          </Pressable>

          <View style={{ gap: 8 }}>
            <Text style={s.eyebrow}>run</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {[
                ...choices.primary,
                TERMINAL,
                ...(showMore ? choices.more : []),
              ].map((item) => (
                <Button
                  key={item}
                  title={item}
                  accessibilityLabel={
                    item === TERMINAL ? 'Plain terminal' : `Agent ${item}`
                  }
                  icon={
                    item === TERMINAL ? (
                      <TerminalSquare
                        size={14}
                        color={chosenKind === item ? c.ink : c.text}
                      />
                    ) : undefined
                  }
                  variant={chosenKind === item ? 'primary' : 'secondary'}
                  disabled={busy}
                  onPress={() => {
                    setKind(item);
                    setSubmittedName(null);
                  }}
                  style={chip}
                />
              ))}
              {!!choices.more.length && (
                <Button
                  title={showMore ? 'fewer' : 'more…'}
                  accessibilityLabel={showMore ? 'Fewer agents' : 'More agents'}
                  variant="ghost"
                  disabled={busy}
                  onPress={() => setShowMore((value) => !value)}
                  style={chip}
                />
              )}
            </View>
          </View>

          {!terminal &&
            (customName === null ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Agent name ${name}. Edit name`}
                disabled={busy}
                onPress={() => setCustomName(name)}
                style={[s.row, { gap: 8, minHeight: 32 }]}
              >
                <Text style={s.muted}>name</Text>
                <Text style={s.body}>{name}</Text>
                <Pencil size={13} color={c.dim} />
              </Pressable>
            ) : (
              <Field
                label="agent name"
                accessibilityLabel="Agent name"
                value={customName}
                onChangeText={(value) => setCustomName(value.toLowerCase())}
                editable={!busy}
                maxLength={32}
                autoFocus
              />
            ))}
          {!terminal && customName !== null && !validAgentName(customName) && (
            <Text style={[s.muted, { color: c.amber }]}>
              Start with a letter; use lowercase letters, digits, - or _.
            </Text>
          )}
          {/* After a failed start Herdr may still hold the name; the error explains. */}
          {duplicate && !busy && !error && (
            <Text style={[s.muted, { color: c.amber }]}>
              Another agent is already named {name}. Choose a different name.
            </Text>
          )}

          <View style={{ gap: 8 }}>
            <Text style={s.eyebrow}>
              {terminal ? 'first command · optional' : 'first task · optional'}
            </Text>
            <View style={[s.row, { gap: 8, alignItems: 'flex-end' }]}>
              <TextInput
                accessibilityLabel={terminal ? 'First command' : 'First task'}
                placeholder={
                  terminal ? 'e.g. git status' : 'what should it work on?'
                }
                placeholderTextColor={c.dim}
                multiline
                value={task}
                onChangeText={setTask}
                editable={!busy && !dictation.listening}
                selectionColor={c.accent}
                autoCapitalize={terminal ? 'none' : 'sentences'}
                autoCorrect={!terminal}
                style={{
                  flex: 1,
                  color: c.text,
                  fontFamily: mono,
                  backgroundColor: c.bg,
                  borderRadius: radius,
                  borderWidth: 1,
                  borderColor: c.line,
                  minHeight: terminal ? 46 : 64,
                  maxHeight: 140,
                  fontSize: 14,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  textAlignVertical: 'top',
                }}
              />
              <DictationControl
                language={dictation.language}
                listening={dictation.listening}
                disabled={busy}
                onToggle={() => {
                  if (dictation.listening) dictation.stop();
                  else void dictation.start(task);
                }}
                onSwitchLanguage={dictation.switchLanguage}
              />
            </View>
            {dictation.listening ? (
              <Text
                accessibilityLiveRegion="polite"
                style={[s.muted, { color: c.red }]}
              >
                ● listening in {languageInfo(dictation.language).name} · tap ■
                to stop
              </Text>
            ) : (
              !!dictation.notice && (
                <Text style={[s.muted, { color: c.amber }]}>
                  {dictation.notice}
                </Text>
              )
            )}
          </View>

          <Text style={s.muted}>
            {chosenFolder !== null
              ? terminal
                ? `Opens ${folder?.label} on ${machineName} in its own Herdr workspace (a new tab if it is already open there) with a plain shell.`
                : `Opens ${folder?.label} on ${machineName} in its own Herdr workspace (a new tab if it is already open there) and starts ${chosenKind || 'the agent'} there.`
              : terminal
                ? `Opens a new tab in ${place} on ${machineName} with a plain shell.`
                : `Opens a new tab in ${place} on ${machineName} and starts ${chosenKind || 'the agent'} there.`}{' '}
            Your other agents keep running untouched.
          </Text>
          {unsupported && <Notice message={OUTDATED_BRIDGE} danger />}
          {!!error && <Notice message={error} danger />}
          {!!orphan && (
            <Button
              title="open the new terminal"
              accessibilityLabel="Open the new terminal"
              variant="secondary"
              icon={<TerminalSquare size={15} color={c.text} />}
              onPress={() => {
                // Keep the typed task in Type mode (no Enter): it was meant
                // for an agent, so it must never run as a shell command.
                if (task.trim())
                  handOff(`${machineId}/${orphan}`, {
                    draft: task,
                    notice: '',
                    mode: 'type',
                  });
                void open(orphan, true);
              }}
            />
          )}
          <Button
            title={
              !busy
                ? terminal
                  ? 'open terminal'
                  : 'start session'
                : phase === 'sending'
                  ? terminal
                    ? 'running your command…'
                    : 'sending first task…'
                  : terminal
                    ? 'opening terminal…'
                    : `starting ${chosenKind}…`
            }
            accessibilityLabel={terminal ? 'Open terminal' : 'Start session'}
            busy={busy}
            disabled={
              unsupported ||
              !!loadError ||
              (!terminal &&
                (!validAgentName(name) ||
                  !validAgentName(chosenKind) ||
                  duplicate))
            }
            onPress={() => void (terminal ? openTerminal() : startSession())}
          />
          {busy && phase === 'starting' && (
            <Text style={[s.muted, { color: c.amber }]}>
              {terminal
                ? 'Waiting for the shell prompt. This takes a few seconds.'
                : `Waiting for ${chosenKind} to be ready. This can take about 40 seconds.`}
            </Text>
          )}
        </>
      )}
      <SpeechModelSheet
        language={dictation.missing}
        onDownload={() => void dictation.download()}
        onClose={dictation.dismissMissing}
      />
    </Sheet>
  );
}

const chip = {
  minHeight: 36,
  paddingVertical: 6,
  paddingHorizontal: 11,
};
