# Choose the machine for a new session — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pick the machine inside **new**, switch machines from a quick list with live status, see which Tailscale devices run a bridge, and pair by scanning a QR code printed by `npm run pairing`.

**Architecture:**

- **Pure logic, tested with vitest:** status lines, start messages, the open-after-switch order, discovery checks and pairing codes. It lives in `mobile/src/lib/*` and `bridge/src/pairing.ts`.
- **Screens:**
  - One presentational `MachinePicker` serves both the new sheet and a home **switch machine** sheet.
  - Reads of other machines go through short-lived Apollo clients. Only `session-context` creates them, so tokens never reach screens.
- **QR scanning** uses expo-camera's `launchScanner`, which is Google's code scanner, with the CAMERA permission blocked.

**Tech Stack:**

- Expo 57 / React Native 0.86, Apollo Client 4, expo-camera ~57.0.6
- Node 22 bridge with `toqr` 0.1.1
- vitest 5

**Spec:** `docs/superpowers/specs/2026-11-30-choose-machine-design.md`

## Global Constraints

- **Tokens:**
  - Never in route params, logs, screenshots, commits or test fixtures.
  - Fixtures use fake tokens (`'t'.repeat(64)`) and example hosts (`100.64.0.x`, `*.example.ts.net`).
  - Only `session-context` reads machine tokens.
- **Status reads:** `WIDGET_AGENTS`, a 10 s limit each, all saved machines (at most 20) in parallel, held in memory only while the list is open.
- **Port check:** `GET http://<ipv4>:8787/graphql`, with no authorization header, no body and `redirect: 'manual'`. A 3 s limit, at most 8 at a time, at most 64 peers, and only peers that are `online`.
- **A bridge answer is** status 401 with a body whose first error message is exactly `Invalid pairing token.`
- **QR payload:** JSON `{"herdRemote":1,"url":…,"token":…,"name":…}`, with `name` at most 64 characters.
  - The QR is printed only when stdout is a TTY.
  - It is never printed for host `0.0.0.0`, `::`, `127.0.0.1`, `::1` or `localhost`.
- **No camera permission:**
  - `android.permission.CAMERA` goes into `blockedPermissions`.
  - The expo-camera plugin gets `recordAudioAndroid: false`. `RECORD_AUDIO` stays for dictation.
  - Install with `npx expo install expo-camera`.
- **Mutations:** no automatic retries. A lost connection after a start is uncertain delivery.
- **Herdr:** the sheet never starts Herdr.
- **Agent routes:** they carry the active machine's ID, and a session on another machine opens only after the switch succeeds.
- **UI:** theme tokens only (`palette.test.ts`), lowercase labels, `s.item` / `s.selected` rows, the existing `Sheet`.
- **Before every commit:** `npm run lint:fix`, `npm run typecheck`, `npm test`. Use conventional commit messages.
- **Devices:** use only `adb -s emulator-5554`; never the user's phone. Use a disposable named Herdr session for any agent or terminal you start.

## Review Focus

1. **Another service on port 8787 answers 401, or redirects.** It must not be marked as a bridge, and the redirect must not be followed (Task 5, `checkBridge` and `isBridgeAnswer` tests).
2. **A tailnet with 70 online devices.** Exactly 64 are checked, never more than 8 at once, and the rest are listed under other devices (Task 5, `findBridges` test).
3. **The session starts on the other machine but the switch fails** (storage error). The app must not open a route that bounces home, and it must say where the session started (Task 4, `openStarted` and `switchFailed` tests).
4. **A scanned QR that is someone else's, or is close but invalid** (a short token, a URL with credentials, a huge text). It is rejected with the fixed message, and the token never appears in that message (Task 2, `parsePairingCode` tests).
5. **`npm run pairing` piped to a file, or a bridge bound to `0.0.0.0`.** No QR is printed, and in the second case the reason is printed instead (Task 1, `pairingText` tests).

---

### Task 0: Commit the design and this plan

- [ ] **Step 1:** On branch `feat/choose-machine` (already created), run `git add docs/superpowers/specs/2026-11-30-choose-machine-design.md docs/superpowers/plans/2026-12-01-choose-machine.md && git commit -m "docs: design and plan for choosing the machine of a new session"`.

### Task 1: Bridge prints a pairing QR

**Files:**

- Create: `bridge/src/pairing.ts`, `bridge/src/pairing.test.ts`
- Modify: `bridge/src/index.ts` (the `--pairing` branch, lines 19-22), `bridge/package.json`, `package-lock.json`, `bridge/AGENTS.md`, `README.md` (pairing section)

**Interfaces:**

- Produces, in `bridge/src/pairing.ts`:
  - `bridgeUrl(host: string, port: number): string`: `http://host:port`, with IPv6 hosts in brackets.
  - `pairingPayload(input: { url: string; token: string; name: string }): string`
  - `terminalQR(text: string): string`
  - `pairingText(config: { host: string; port: number; token: string }, options: { tty: boolean; hostname: string }): string`

- [ ] **Step 1: Add the dependency.** Run `npm install toqr@0.1.1 -w bridge`. Expected: `bridge/package.json` lists `"toqr": "^0.1.1"` and the lockfile gains no new package (it already holds toqr 0.1.1).

- [ ] **Step 2: Write the failing tests** in `bridge/src/pairing.test.ts`, with `const token = 't'.repeat(64)`:
  - `pairing payload is the JSON the app scans`: `JSON.parse(pairingPayload({ url: 'http://100.64.0.1:8787', token, name: 'workstation' }))` equals `{ herdRemote: 1, url: 'http://100.64.0.1:8787', token, name: 'workstation' }`.
  - `cuts the name to 64 characters`: name `'n'.repeat(80)` gives a parsed `name` of length 64.
  - `brackets an IPv6 host`: `bridgeUrl('fd7a:115c:a1e0::1', 8787)` equals `'http://[fd7a:115c:a1e0::1]:8787'`, and `bridgeUrl('100.64.0.1', 8787)` equals `'http://100.64.0.1:8787'`.
  - `draws a square QR with a quiet border`:
    - Let `extent = Math.sqrt(toQR(text).length)`, and split `terminalQR(text)` (trimmed of the final newline) into lines.
    - Every line has `[...line].length === extent + 4` (2 light modules on each side).
    - There are `Math.ceil((extent + 4) / 2)` lines.
    - Every character is one of `█▀▄ `.
  - `prints the QR only in a terminal`:
    - `pairingText({ host: '100.64.0.1', port: 8787, token }, { tty: false, hostname: 'workstation' })` contains `Bridge URL: http://100.64.0.1:8787` and `Pairing token: ${token}`, and no `█`.
    - With `tty: true` it contains `█` and `Scan it in Herd Remote with scan code:`.
  - `skips the QR for an address the phone cannot reach`: for each of `0.0.0.0`, `::`, `127.0.0.1`, `::1` and `localhost`, `pairingText` with `tty: true` has no `█` and contains `No QR code: the bridge listens on ${host}, which your phone cannot reach. Set HERDR_MOBILE_HOST to this computer's Tailscale address.`

- [ ] **Step 3: Run them to see them fail.** Run `npx vitest run bridge/src/pairing.test.ts`. Expected: FAIL, because `./pairing.js` does not exist.

- [ ] **Step 4: Implement `bridge/src/pairing.ts`.**
  - `terminalQR` renders `toQR(text)` (an `extent × extent` `Uint8Array`, 1 = dark) as half blocks for a dark terminal, like Expo CLI's `createHalfblockOutput` in `node_modules/@expo/cli/build/src/utils/qr.js`:
    - Dark modules print as background (space). Light modules and the 2-module quiet zone print as `█`.
    - Each text line covers two module rows: top light only `▀`, bottom light only `▄`.
  - `pairingText` keeps the two existing lines first.
    - With `tty: true` and a reachable host, it adds a blank line, `Scan it in Herd Remote with scan code:`, and the QR of `pairingPayload({ url: bridgeUrl(host, port), token, name: hostname })`.
    - With an unreachable host and `tty: true`, it adds the reason line instead.
    - With `tty: false`, it adds nothing.

- [ ] **Step 5: Wire it up.** In `bridge/src/index.ts`, replace the `console.log` in the `--pairing` branch with `console.log(pairingText(config, { tty: process.stdout.isTTY === true, hostname: hostname() }))`. `hostname` comes from `node:os`.

- [ ] **Step 6: Run the tests.** Run `npx vitest run bridge/src/pairing.test.ts && npm run typecheck`. Expected: PASS.

- [ ] **Step 7: Check it by hand** with a throwaway token: `HERDR_MOBILE_TOKEN=$(printf 't%.0s' {1..64}) HERDR_MOBILE_HOST=100.64.0.1 npm run pairing -w bridge`.
  - It should show the QR.
  - If `zbarimg` or `qrencode` is installed, decode a PNG of the same payload to confirm the JSON round-trips. Otherwise leave the real scan to Task 6.
  - Never run this with the real token, and never paste its output anywhere.

- [ ] **Step 8: Docs.**
  - `bridge/AGENTS.md`: the pairing command also prints a QR of the JSON payload, only on a TTY and never for wildcard or loopback hosts. It is JSON rather than a link, so no app opens it with the token as a route param.
  - README pairing section: "or tap **scan code** in the app and scan the QR it prints".

- [ ] **Step 9: Commit.** Run `git add bridge package-lock.json README.md && git commit -m "feat(bridge): print a pairing QR code"`.

### Task 2: Scan the pairing code in the app

**Files:**

- Create: `mobile/src/lib/scan.ts`
- Modify: `mobile/src/lib/pairing.ts`, `mobile/src/lib/pairing.test.ts`, `mobile/src/screens/ConnectScreen.tsx`, `mobile/src/screens/PairMachineModal.tsx`, `mobile/app.json`, `mobile/package.json`, `package-lock.json`, `PRIVACY.md`, `mobile/AGENTS.md`, root `AGENTS.md`

**Interfaces:**

- Consumes: the QR payload from Task 1.
- Produces, in `mobile/src/lib/pairing.ts`:
  - `NOT_A_CODE = "That isn't a Herd Remote pairing code. Run npm run pairing -w bridge on the computer."`
  - `SCAN_UNAVAILABLE = "This phone can't scan codes. Type the address and token instead."`
  - `type PairingCode = { url: string; token: string; name: string | null }`
  - `parsePairingCode(text: string): PairingCode`, which throws `new Error(NOT_A_CODE)`.
  - `scanCancelled(error: unknown): boolean`
- Produces, in `mobile/src/lib/scan.ts`:
  - `canScan(): boolean`
  - `scanCode(): Promise<string | null>`, which resolves `null` when the user closes the scanner.

- [ ] **Step 1: Write the failing tests** in `mobile/src/lib/pairing.test.ts`, with `const token = 't'.repeat(64)` and `const code = (o: object) => JSON.stringify({ herdRemote: 1, url: 'http://100.64.0.1:8787', token, name: 'workstation', ...o })`:
  - `reads a pairing code`: `parsePairingCode(code({}))` equals `{ url: 'http://100.64.0.1:8787', token, name: 'workstation' }`.
  - `keeps only the bridge origin`: `url: 'http://100.64.0.1:8787/graphql'` gives `url` `'http://100.64.0.1:8787'`.
  - `a code without a usable name leaves it to the user`: `name: undefined` and `name: 5` both give `name: null`, and a name of `'n'.repeat(80)` comes back cut to 64.
  - `rejects anything that is not a Herd Remote code`: each of these throws `NOT_A_CODE`, and the thrown message never contains `token`:
    - `'http://example.com'`
    - `'{'`
    - `code({ herdRemote: 2 })`
    - `code({ token: undefined })`
    - `code({ token: 't'.repeat(31) })`
    - `code({ url: 'http://u:p@100.64.0.1:8787' })`
    - `code({ url: 'ftp://100.64.0.1' })`
    - `code({ name: 'x'.repeat(3000) })` (any text over 2048 characters)
  - `tells a closed scanner from a failed one`:
    - `scanCancelled({ code: 'ERR_BARCODE_SCANNING_CANCELLED' })` and `scanCancelled(new Error('Barcode scanning was cancelled'))` are true.
    - `scanCancelled(new Error('Barcode scanning failed'))` is false.

- [ ] **Step 2: Run them to see them fail.** Run `npx vitest run mobile/src/lib/pairing.test.ts`. Expected: FAIL, because the new exports are missing.

- [ ] **Step 3: Implement the two functions** in `mobile/src/lib/pairing.ts`.
  - `parsePairingCode` uses `normalizeConnection(url, token)` for the URL and token rules and adds the 32-character token minimum. Any failure becomes `NOT_A_CODE`.
  - `scanCancelled` matches the code `ERR_BARCODE_SCANNING_CANCELLED`, or a message containing `cancelled`.

- [ ] **Step 4: Run the tests.** Run `npx vitest run mobile/src/lib/pairing.test.ts`. Expected: PASS.

- [ ] **Step 5: Install and configure expo-camera.**
  - Run `cd mobile && npx expo install expo-camera`.
  - In `mobile/app.json`, add the plugin entry `["expo-camera", { "recordAudioAndroid": false }]` and add `"android.permission.CAMERA"` to `android.blockedPermissions`.

- [ ] **Step 6: Implement `mobile/src/lib/scan.ts`.**
  - `canScan()` is `Platform.OS === 'android' && CameraView.isModernBarcodeScannerAvailable`.
  - `scanCode()`:
    - Subscribes with `CameraView.onModernBarcodeScanned` before calling `CameraView.launchScanner({ barcodeTypes: ['qr'] })`.
    - Resolves with the first event's `data`. On Android the event can arrive just after the launch promise resolves, so wait for it.
    - Resolves `null` when the rejection is `scanCancelled`, and rejects otherwise.
    - Always removes the subscription.

- [ ] **Step 7: Add scan code to both pairing screens.**
  - Both ConnectScreen and PairMachineModal get a secondary **scan code** button with the lucide `ScanQrCode` icon, shown only when `canScan()` and hidden while a check is running.
  - Pressing it:
    1. `const text = await scanCode()`. On `null`, do nothing.
    2. `parsePairingCode(text)`. If that throws, `setError(NOT_A_CODE)`.
    3. Fill the fields: url and token, and the name only when the name field is empty and `code.name` is set.
    4. Start the same check as the main button, with the parsed values passed in directly (refactor `submit`/`pair` to take `{ url, token, name }`), because the state updates have not landed yet.
  - A scanner rejection other than a cancel shows `SCAN_UNAVAILABLE`.
  - In PairMachineModal, the QR's URL replaces a prefilled discovery address.
  - The token is never logged and never shown.

- [ ] **Step 8: Typecheck and lint.** Run `npm run typecheck && npm run lint`. Expected: no errors.

- [ ] **Step 9: Docs.**
  - **PRIVACY.md:** after the requests paragraph, add one paragraph.
    - Scanning a pairing code uses Google's code scanner in Google Play services. The app has no camera permission and receives only the decoded text, which it puts into the pairing fields.
    - Check the wording against Google's code scanner page (https://developers.google.com/ml-kit/vision/barcode-scanning/code-scanner) and state only what that page says.
  - **mobile/AGENTS.md:** document scan code, `parsePairingCode`, the blocked CAMERA permission and why the payload is JSON.
  - **Root AGENTS.md:** "First pairing remains manual" becomes "Pairing is manual or by scanning the bridge's QR (JSON payload, never a link)".

- [ ] **Step 10: Commit.** Run `git add mobile PRIVACY.md AGENTS.md package-lock.json && git commit -m "feat(app): pair a machine by scanning its QR code"`.

### Task 3: Machine status and the quick switcher

**Files:**

- Create: `mobile/src/lib/machine-status.ts`, `mobile/src/lib/machine-status.test.ts`, `mobile/src/hooks/useMachineStatuses.ts`, `mobile/src/screens/MachinePicker.tsx`
- Modify: `mobile/src/lib/session-context.tsx`, `mobile/src/screens/AgentsScreen.tsx` (the header Pressable at lines 121-136), `mobile/AGENTS.md`, `README.md`

**Interfaces:**

- Produces, in `machine-status.ts`:
  - `type MachineStatus = { kind: 'checking' } | { kind: 'online'; input: number; working: number; agents: number } | { kind: 'offline' | 'rejected' | 'herdr-down' | 'herdr-stuck' }`
  - `statusFromAgents(agents: { status: string }[]): MachineStatus`, which groups with `group()` from `src/lib/widget.ts`.
  - `statusFromError(error: unknown): MachineStatus`
  - `statusLabel(status: MachineStatus): { mark: '●' | '○' | '…'; text: string; tone: 'input' | 'working' | 'online' | 'down' | 'checking' }`
- Produces, in session-context:
  - `clientFor: (id: string, timeoutMs?: number) => Client | null`. It returns a new client for a saved machine, which the caller must `stop()`. It returns null for an unknown ID.
- Produces, in `useMachineStatuses.ts`:
  - `STATUS_TIMEOUT_MS = 10000`
  - `useMachineStatuses(): { statuses: Record<string, MachineStatus>; refresh: () => void }`. It reads every saved machine on mount and on `refresh`, and ignores a read after unmount or after a newer refresh.
- Produces, in `MachinePicker.tsx`:
  - `MachinePicker(props: { selectedId: string | null; statuses: Record<string, MachineStatus>; disabled?: boolean; onPick: (id: string) => void; onRefresh: () => void; onManage: () => void })`
  - `SwitchMachineSheet(props: { visible: boolean; onClose: () => void })`

- [ ] **Step 1: Write the failing tests** in `mobile/src/lib/machine-status.test.ts`, building errors as in `herdr.test.ts`:
  - `counts agents needing input first`: statuses `blocked, blocked, working` give `{ kind: 'online', input: 2, working: 1, agents: 3 }` with the label `{ mark: '●', text: '2 need input', tone: 'input' }`. A single `blocked` gives `'1 needs input'`.
  - `then working agents`: `working` gives `'1 working'`, tone `'working'`.
  - `idle when nothing is running`: `done`, `idle` and `unknown` give `'idle'`, tone `'online'`. `[]` gives `'no agents'`.
  - `a rejected token`: a 401 `ServerError` gives `{ kind: 'rejected' }` and the label `{ mark: '○', text: 'token rejected', tone: 'down' }`.
  - `herdr not running is not offline`: `CombinedGraphQLErrors` with `extensions.code: 'not_running'` gives `'herdr not running'`.
  - `other bridge errors`: code `'unavailable'` gives `'herdr not answering'`.
  - `network failures are offline`: `new Error('fetch failed: timeout')` and `new TypeError('Network request failed')` give `'offline'`.
  - `checking`: `{ kind: 'checking' }` gives `{ mark: '…', text: 'checking…', tone: 'checking' }`.

- [ ] **Step 2: Run them to see them fail.** Run `npx vitest run mobile/src/lib/machine-status.test.ts`. Expected: FAIL, because the module is missing.

- [ ] **Step 3: Implement `mobile/src/lib/machine-status.ts`.** Use `herdrDown()` from `src/lib/herdr.ts` for the not-running case.

- [ ] **Step 4: Run the tests.** Run `npx vitest run mobile/src/lib/machine-status.test.ts`. Expected: PASS.

- [ ] **Step 5: Add `clientFor` and the hook.**
  - Add `clientFor` to the session context. It uses `createClient(machine, timeoutMs)` with the machine from `state.machines`, so tokens stay inside the context.
  - Add `useMachineStatuses`:
    - Every machine starts as `checking`, and all are read in parallel with `WIDGET_AGENTS`.
    - Each client is stopped in `finally`.
    - A generation ref drops stale results.

- [ ] **Step 6: Build the picker and the switch sheet.**
  - **`MachinePicker`:**
    - One `s.item` row per saved machine: the name, then the status mark and text. Tone colors: input `c.red`, working `c.amber`, online `c.green`, down `c.dim`, checking `c.muted`.
    - The selected row uses `s.selected` with a `Check` icon.
    - Every row can be pressed whatever its status, because the design lets the user pick an offline or Herdr-down machine.
    - Then a ghost **check again** button (`onRefresh`), and a last row **add or manage machines** (`onManage`).
  - **`SwitchMachineSheet`:**
    - A `Sheet` titled `switch machine` that owns `useMachineStatuses`, rendered only while visible.
    - Picking the active machine closes it. Picking another calls `activate(id)`; a failure shows `Notice` "Could not switch machines. Please try again."
    - `onManage` closes the sheet and runs `router.push('/machines')`.

- [ ] **Step 7: Hook the switcher into the home header.**
  - In AgentsScreen, the header Pressable opens `SwitchMachineSheet`, with `accessibilityLabel` "Switch machine".
  - **Settings → manage machines** is unchanged.

- [ ] **Step 8: Typecheck and lint.** Run `npm run typecheck && npm run lint && npx vitest run mobile/src/lib/palette.test.ts`. Expected: PASS.

- [ ] **Step 9: Docs.**
  - mobile/AGENTS.md: the status list (statuses, 10 s, in memory only), the `clientFor` rule (tokens stay in the context) and the header switcher.
  - README "Discover and add other machines" step 2: tapping the machine name opens the quick switcher.

- [ ] **Step 10: Commit.** Run `git add mobile README.md && git commit -m "feat(app): switch machines from a list with live status"`.

### Task 4: Choose the machine in new

**Files:**

- Create: `mobile/src/lib/start.ts`, `mobile/src/lib/start.test.ts`
- Modify: `mobile/src/screens/NewSessionSheet.tsx`, `mobile/src/screens/FolderBrowser.tsx`, `mobile/src/screens/AgentsScreen.tsx` (the new button at lines 461-494), `mobile/src/lib/sessions.ts` (the `kindChoices`/`byUse` parameter type), `mobile/AGENTS.md`, `README.md`

**Interfaces:**

- Consumes:
  - `MachinePicker`, `useMachineStatuses`, `statusLabel` and `clientFor` (Task 3)
  - `herdrDown` (`herdr.ts`), `isOutdated`, `OUTDATED_BRIDGE` (`sessions.ts`) and `errorMessage` (`errors.ts`)
- Produces, in `start.ts`:
  - `startError(reason: unknown, terminal: boolean, machineName: string): string`. This replaces the sheet's local `startError`.
  - `loadError(reason: unknown, machineName: string): string`
  - `switchFailed(machineName: string): string`
  - `type AgentRoute = { pathname: '/agent/[paneId]'; params: { paneId: string; raw?: '1'; machineId: string } }`
  - `openStarted(input: { machineId: string; activeId: string | null; paneId: string; raw: boolean }, deps: { activate: (id: string) => Promise<void>; navigate: (route: AgentRoute) => void }): Promise<void>`
- Produces, as NewSessionSheet props:
  - `agents: Pick<Agent, 'workspaceId' | 'kind' | 'name'>[]`
  - `initialWorkspaceId: string | null`
  - `startOnMachines: boolean`
  - `onClose: () => void`
  - `onOpen: (paneId: string, raw: boolean, machineId: string) => Promise<void>`
- Produces, as FolderBrowser props:
  - `client: ReturnType<typeof createClient>`
  - `machineName: string`
  - `onChoose` (unchanged)

- [ ] **Step 1: Write the failing tests** in `mobile/src/lib/start.test.ts`:
  - `uncertain delivery names the machine`:
    - `startError(new Error('fetch failed: timeout'), false, 'laptop')` equals `'Delivery is uncertain. Refresh your agents before trying again; the session may already be starting on laptop.'`
    - With `terminal: true` it equals `'Delivery is uncertain. Refresh before trying again; the terminal may already be open on laptop.'`
  - `herdr down on the chosen machine`: `startError` and `loadError` with a `not_running` `CombinedGraphQLErrors` both equal `'Herdr is not running on laptop. Switch to it and use start herdr.'`
  - `bridge messages stay as they are`: an `unavailable` GraphQL error gives `errorMessage(reason)`, and an outdated-bridge error gives `OUTDATED_BRIDGE`, in both functions.
  - `a failed switch says where the session started`: `switchFailed('laptop')` equals `'The session started on laptop, but the app could not switch to it. Open manage machines and switch to laptop to see it.'`
  - `switches before opening a session on another machine`: with `activeId: 'm1'` and `machineId: 'm2'`, the recorded calls are `['activate:m2', 'navigate:p1']`, and the route is `{ pathname: '/agent/[paneId]', params: { paneId: 'p1', raw: '1', machineId: 'm2' } }` when `raw: true`.
  - `opens without switching on the active machine`: with `machineId === activeId`, `activate` is not called, and `params` has no `raw` key when `raw: false`.
  - `never opens when the switch fails`: `activate` rejects, so `openStarted` rejects with the same error and `navigate` is not called.

- [ ] **Step 2: Run them to see them fail.** Run `npx vitest run mobile/src/lib/start.test.ts`. Expected: FAIL, because the module is missing.

- [ ] **Step 3: Implement `mobile/src/lib/start.ts`.** Move the sheet's `startError` here, keep its 401 and GraphQL branches, and add the machine name and the Herdr-down message.

- [ ] **Step 4: Run the tests.** Run `npx vitest run mobile/src/lib/start.test.ts`. Expected: PASS.

- [ ] **Step 5: Widen `kindChoices`.** Change the `agents` parameter of `kindChoices`/`byUse` to `Pick<Agent, 'workspaceId' | 'kind'>[]`. Run `npx vitest run mobile/src/lib/sessions.test.ts`. Expected: PASS.

- [ ] **Step 6: Add the machine row and picker to the sheet** (NewSessionSheet):
  - **New state:** `machineId` (starts as `activeMachine.id`), `choosingMachine` (starts as `startOnMachines`), and `useMachineStatuses()` owned by the sheet.
  - **The client:** `other = useMemo(() => machineId !== activeMachine?.id ? clientFor(machineId) : null, [machineId, …])`, stopped in an effect cleanup. `sheetClient = other ?? client`.
  - **Reads:** `load()` uses `sheetClient`. For another machine it also queries `WIDGET_AGENTS` and uses those agents for names and kinds; for the active machine it uses `props.agents`.
  - **The machine row:** a pressable `s.item s.selected` row above the project row, showing the status mark (from `statusLabel`), the machine name and **change**.
  - **While `choosingMachine`:** the sheet is titled `choose a machine` and shows `MachinePicker`, with `onManage` closing the sheet and opening `/machines`. Back or close returns to the form when a machine is chosen.
  - **Changing the machine:**
    - Resets the workspace (to the project picker), folder, kind, `showMore`, `customName`, `submittedName`, error and orphan. Keeps `task`.
    - Applies `initialWorkspaceId` only while the machine is the active one.
  - **All copy that said "your computer":** say the machine name instead.
  - **Errors:**
    - Projects that fail to load show `loadError(reason, name)`.
    - Start failures show `startError(reason, terminal, name)`.
    - Handoff keys use `${machineId}/${paneId}`.
  - **Opening the session:** both success paths and **open the new terminal** call `await onOpen(paneId, raw, machineId)`. If that rejects, `setError(switchFailed(name))` and stop being busy.
  - **FolderBrowser** gets `client={sheetClient}` and `machineName`.

- [ ] **Step 7: Update the home screen** (AgentsScreen):
  - The **new** button shows whenever this screen is shown (remove the `!!data` guard).
  - The sheet gets `agents={data?.agents ?? []}` and `startOnMachines={!data && !!error}`.
  - `onOpen = (paneId, raw, machineId) => openStarted({ machineId, activeId: activeMachine?.id ?? null, paneId, raw }, { activate, navigate: (route) => { setNewSession(false); refresh(); router.push(route); } })`

- [ ] **Step 8: Run all checks.** Run `npm run typecheck && npm run lint && npm test`. Expected: PASS.

- [ ] **Step 9: Docs.**
  - mobile/AGENTS.md, NewSessionSheet entry: the machine row, the sheet's own client, the reset rules, the switch after the start (`openStarted`), and the new button showing while the active machine is offline.
  - README "Start a new session": choose the machine with **change**.

- [ ] **Step 10: Commit.** Run `git add mobile README.md && git commit -m "feat(app): choose the machine of a new session"`.

### Task 5: Discovery shows which devices run a bridge

**Files:**

- Create: `mobile/src/lib/discovery.ts`, `mobile/src/lib/discovery.test.ts`
- Modify: `mobile/src/screens/MachinesScreen.tsx` (the discover section, lines 237-301), root `AGENTS.md`, `mobile/AGENTS.md`, `README.md`, `PRIVACY.md`

**Interfaces:**

- Produces, in `discovery.ts`:
  - `BRIDGE_PORT = 8787`, `CHECK_TIMEOUT_MS = 3000`, `CHECK_CONCURRENCY = 8`, `CHECK_LIMIT = 64`
  - `bridgeOrigin(peer: DiscoveredMachine): string | null`
  - `isBridgeAnswer(status: number, body: string): boolean`
  - `checkBridge(origin: string, fetcher?: typeof fetch, timeoutMs?: number): Promise<boolean>`, which never throws.
  - `findBridges(peers: DiscoveredMachine[], fetcher?: typeof fetch): Promise<Set<string>>`, which returns peer IDs.
  - `savedMachineFor(peer: DiscoveredMachine, machines: MachineSummary[]): MachineSummary | null`
  - `arrangeDiscovery(peers: DiscoveredMachine[], found: Set<string>, machines: MachineSummary[]): { bridges: { peer: DiscoveredMachine; saved: MachineSummary | null }[]; others: DiscoveredMachine[] }`

- [ ] **Step 1: Write the failing tests** in `mobile/src/lib/discovery.test.ts`, with `const answer = '{"errors":[{"message":"Invalid pairing token."}]}'`:
  - `only the bridge's own answer counts`:
    - `isBridgeAnswer(401, answer)` is true.
    - These are false: `(401, '{"errors":[{"message":"Unauthorized"}]}')`, `(200, answer)` and `(401, 'nope')`.
  - `checks the first tailnet IPv4 address`:
    - Addresses `['fd7a:115c:a1e0::1', '100.64.0.2']` give `'http://100.64.0.2:8787'`.
    - Only IPv6 gives `null`.
  - `asks without a token and follows no redirect`:
    - `checkBridge('http://100.64.0.2:8787', fetcher)` calls the fetcher once with `'http://100.64.0.2:8787/graphql'`.
    - `init.method` is `'GET'` and `init.redirect` is `'manual'`. `init.headers` has no `authorization`, and `init.body` is undefined.
    - It resolves true for `new Response(answer, { status: 401 })`.
  - `a refusal or a hang is not a bridge`:
    - A rejecting fetcher gives false.
    - With fake timers, a fetcher that never settles gives false after 3000 ms, and its `init.signal.aborted` is true.
  - `checks online peers only, at most 64, 8 at a time`:
    - 70 online peers plus 3 offline peers: the fetcher is called exactly 64 times, never with an offline peer's address, and with at most 8 calls pending at once (count in-flight calls inside a fetcher that resolves on the next tick).
  - `knows a saved machine by address or DNS name`:
    - A machine with url `'http://100.64.0.2:8787'` matches a peer with that address.
    - `'http://workstation.example.ts.net:8787'` matches a peer with `dnsName: 'workstation.example.ts.net'`.
    - `'http://100.64.0.2:9000'` does not match.
  - `arranges bridges first, everything else under other devices`:
    - Found peers go to `bridges` in input order, with `saved` set when they match.
    - Online peers that are not found, and every offline peer, go to `others` in input order.

- [ ] **Step 2: Run them to see them fail.** Run `npx vitest run mobile/src/lib/discovery.test.ts`. Expected: FAIL, because the module is missing.

- [ ] **Step 3: Implement `mobile/src/lib/discovery.ts`.**
  - `checkBridge` uses its own `AbortController` with the timeout and reads the body as text.
  - `findBridges` runs a small worker pool of `CHECK_CONCURRENCY` over the first `CHECK_LIMIT` online peers that have an origin.
  - Origins are compared with `new URL(x).origin`.

- [ ] **Step 4: Run the tests.** Run `npx vitest run mobile/src/lib/discovery.test.ts`. Expected: PASS.

- [ ] **Step 5: Show the results on MachinesScreen.**
  - After `discoveredMachines` returns, set the peers, then run `findBridges(peers)` while showing `checking for bridges…`. A newer discover tap wins.
  - Render `arrangeDiscovery(peers, found, machines)`:
    - **`bridge found · N`:** cards with the name, the OS and the IPv4 address. Each has **add <name>** (the existing `addPeer`), or a `saved` label when `saved`.
    - **`other devices · N`:** a collapsed pressable header with a `ChevronRight`/`ChevronDown` icon. Opened, it shows today's cards (status, addresses, dnsName, **add <name>**).
    - **The line below:** "Checked port 8787 from this phone. A bridge on another port can still be added manually."
  - The existing "Online means connected to Tailscale…" note goes under **other devices** only.

- [ ] **Step 6: Run all checks.** Run `npm run typecheck && npm run lint && npm test`. Expected: PASS.

- [ ] **Step 7: Docs.**
  - **Root AGENTS.md:** "No remote probing or installation." becomes "The bridge never contacts other devices. When discover is tapped, the phone checks port 8787 on the online peers the bridge listed (GET, no token, no redirects, 3 s, 8 at a time, 64 at most); nothing is installed."
  - **mobile/AGENTS.md:** the discovery sections.
  - **README "Discover and add other machines":** bridge found and other devices. Replace "A device being online in Tailscale does not prove that it has a bridge" with what the check proves.
  - **PRIVACY.md, the requests paragraph:** when you tap discover, the app sends a request without your token to port 8787 of the online devices on your tailnet, to see which ones run the bridge.

- [ ] **Step 8: Commit.** Run `git add mobile AGENTS.md README.md PRIVACY.md && git commit -m "feat(app): show which discovered devices run a bridge"`.

### Task 6: Verify on the emulator and record it

**Files:**

- Modify: `docs/verification.md`, `docs/implementation-ledger.md`

- [ ] **Step 1: Full checks.** Run `npm run lint && npm run format:check && npm run typecheck && npm test && (cd mobile && npx expo-doctor)`. Expected: all pass. Record the test count.

- [ ] **Step 2: Build and check permissions.**
  - Run `npm run build:android`.
  - Run `aapt2 dump permissions` on the APK. Expected: no `android.permission.CAMERA`; `RECORD_AUDIO` present.
  - Note the APK size against 0.9.0's 66 MB.

- [ ] **Step 3: Emulator setup.**
  - Two disposable test bridges against two disposable named Herdr sessions: ports 8787 and 8788, hosts `127.0.0.1`, generated test tokens (never the user's token file), and `adb -s emulator-5554 reverse` for both.
  - Pair both machines in the app (typed tokens; a QR scan can't be fed to the emulator).
  - Stop everything by exact PID when done.

- [ ] **Step 4: Check the flows on the emulator.**
  - **Quick switcher:**
    - Both machines show live status; stopping one bridge shows `○ offline` after **check again**.
    - Stopping one Herdr session shows `○ herdr not running`.
  - **New on another machine:**
    - From machine A's home, **new → change → B**: B's projects load.
    - Start a terminal on B: the app switches to B and opens the terminal.
    - **Back** shows B's home.
  - **Cancel:** do the same but close the sheet. A is still active, and its home did not reload.
  - **Offline active machine:** with A's bridge stopped, **new** opens on the machine list, and starting on B works.
  - **Scanner:** tap **scan code**. If the AVD has Play services, the Google scanner opens; closing it shows nothing. Otherwise `SCAN_UNAVAILABLE` shows or the button is hidden.
  - **Discovery:**
    - With the test bridge's discovery using the host's real `tailscale status`, tap **discover devices**. The host's own tailnet address, where the user's live bridge answers 401, shows under **bridge found** as `saved` or with **add**. Other devices are collapsed.
    - No screenshots of real device names go into the repo.

- [ ] **Step 5: Record and commit.**
  - Add a section "Choosing the machine — <date>" to `docs/verification.md`: commands, counts, emulator results, and what was not tested (an end-to-end QR scan on a real phone).
  - Add an entry to `docs/implementation-ledger.md`.
  - Run `git add docs && git commit -m "docs: record verification of choosing the machine"`.
