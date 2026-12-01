# Finding machines and choosing where a session starts — design

## Why

The user runs Herdr and the bridge on several computers on their tailnet. Today the app works with one machine at a time. Starting a session on another computer means tapping the machine name, then **use <other>**, waiting for the home screen to reload, then **new**. Finding computers is hard too: **discover devices** lists every Tailscale device, phones included, without saying which ones run a bridge. Adding a computer also means typing its long pairing token by hand.

The user asked to make it simpler to find their machines, and to control which machine a new session opens on.

## Decided with the user

- **Choose the machine inside new.** The new sheet gets a machine row above the project row. Tapping its **change** lists the saved machines with their status. Home stays on the current machine until the session starts. Then the app switches to the chosen machine and opens the session. Cancelling changes nothing.
- **Discovery says which devices run a bridge.** When **discover devices** is tapped, the phone checks port 8787 on each online device the bridge listed, without sending a token. The list splits into **bridge found** and **other devices**. This relaxes the project's "no remote probing" rule, for the phone side only.
- **QR pairing.** `npm run pairing -w bridge` also prints a QR code. The app's pairing screens get **scan code**, which fills in the address, token and name.
- Rejected:
  - Switching the whole app as soon as a machine is picked in the sheet. Cancelling would leave the user on the other machine.
  - One home list with the agents of every machine. That is a much bigger change: the home list, agent screens, widget and Hermes all assume one machine.

## Approaches considered

| Approach                                                                              | Trade-off                                                                                                           | Outcome                     |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| Machine row inside new, with its own connection to the chosen machine until the start | More code: the sheet needs its own client. Nothing changes until the user starts, and cancelling is free.           | **Picked**                  |
| Picking a machine in the sheet switches the app at once                               | Reuses the existing switch, but cancelling leaves the user on the other machine, and home reloads behind the sheet. | Rejected                    |
| One combined home list for all machines                                               | Answers "see everything at once", but every screen, the widget and Hermes would change.                             | Rejected (could come later) |

For discovery, the alternative was to keep listing every device and only mark the saved ones. The user chose the port check.

## How it works

### Machine list with status (shared)

- One list component serves two places: the new sheet's machine picker and the home screen's quick switcher.
- Each row shows the machine's name and a status from a fresh read of that machine:
  - `● 2 need input`, `● 1 working`, `● idle`, or `● no agents`
  - `○ offline` when it can't be reached in time
  - `○ token rejected` for a 401
  - `○ herdr not running` when the bridge answers with `not_running` (`herdrDown` in `src/lib/herdr.ts`)
  - `○ herdr not answering` for other bridge errors, such as `unavailable`, a timeout inside the bridge, or an unexpected error
  - `checking…` while the read is under way
- Every machine can be picked whatever its status. In the switcher, picking one whose Herdr is down leads to **start herdr** on its home screen. In the sheet, it shows the error with the hint to switch.
- The read is `WIDGET_AGENTS`, which every bridge since 0.4.0 serves. All saved machines (at most 20) are read in parallel, each with a 10 s limit.
- The reads happen each time the list opens, and again from a refresh control. Results live in memory only while the list is open. Nothing about agents is stored.
- The chosen machine (in the sheet) or the active machine (in the switcher) is marked ✓.
- The last row, **add or manage machines**, opens the machines screen and closes the sheet.
- Tokens never leave `session-context`. It gets a way to make a short-lived client for any saved machine by ID, which the caller stops when done. Screens never see tokens.

### Home screen

- Tapping the machine name in the header opens a **switch machine** sheet with the list above, instead of going straight to the machines screen. One tap on a row switches, as **use <machine>** does today. **Settings → manage machines** still opens the full screen.
- **new** shows whenever a machine is saved, even when the current machine is offline or still loading. If the current machine's snapshot failed, the sheet opens on the machine list, so the user can start somewhere else.

### New sheet

Top of the sheet:

```
new
● workstation              change     ← machine
▣ herdr-mobile       change     ← project
run  claude  codex  terminal
```

- The machine row starts on the active machine. **change** opens the machine list inside the same sheet, titled `choose a machine`, the way the folder browser works. Back returns to the sheet.
- When another machine is chosen, the sheet works entirely through a client for that machine. That covers:
  - the project list (`NEW_SESSION_OPTIONS`)
  - `HOME_FOLDER`
  - the folder browser (`FOLDERS`): FolderBrowser takes the client from the sheet instead of `useSession()`
  - the start mutations, and the first task or command sent afterwards
  - the agents used to suggest a free name and order the kind chips (read from that machine with `WIDGET_AGENTS`, not the home snapshot)
- Changing the machine resets the project, folder, kind and name, because those belong to one machine. The first task text is kept.
- The home screen's project filter preselects a project only on the active machine.
- After a successful start on another machine, the app switches to it (`activate`), then opens the session's terminal with that machine's ID. The handoff key uses the chosen machine's ID.
  - The home screen remounts on a switch, which closes the sheet. So the navigation must happen after the switch, and must not depend on the sheet still being mounted.
  - If the switch fails (secure storage), the session was still started. Say so, name the machine, and point to **manage machines**.
- The messages for uncertain delivery and failed starts name the machine, for example "the session may already be starting on laptop".
- Older bridges behave as they do today: the sheet uses the same operations, so `bridge-compat.test.ts` needs no new entries.

### Discovery check

- After `discoveredMachines` returns, the phone checks each online peer that has a tailnet IPv4 address. The connected computer (`self`) is included. Offline peers are not checked.
- The check is `GET http://<ipv4>:8787/graphql` with no authorization header and no body, a 3 s limit, and at most 8 at a time. Discovery checks at most 64 peers.
  - A GET with no body is used so that an unknown service on that port is less likely to act on it.
  - Every bridge version checks the token before anything else, so a bridge answers status 401 with `{"errors":[{"message":"Invalid pairing token."}]}`. That exact answer means **bridge found**. Anything else, a refusal or a timeout means no bridge answered.
- A found bridge whose address matches a saved machine is marked **saved** instead of offering **add**. Matching uses the same normalized origin as `machines.ts`.
- The layout:

  ```
  discover on tailscale
  bridge found · 2
    laptop    linux · 100.x.y.z      [add]
    workstation     linux · saved
  other devices · 5   ▸      (collapsed; today's details when opened)
  ```

  - **other devices** holds online devices that did not answer as a bridge, plus all offline devices.
  - A line under the list reads: "Checked port 8787 from this phone. A bridge on another port can still be added manually."

- Results live in memory only. Nothing runs automatically: each tap of discover checks again.
- The bridge itself still never contacts other devices.

### QR pairing

**Bridge.** `npm run pairing -w bridge` keeps its two text lines and adds a QR code drawn in the terminal with half-block characters.

- The QR is encoded with `toqr`, added as an explicit bridge dependency. It is MIT licensed, has no dependencies, and is already in the lockfile at 0.1.1 through Expo's CLI.
- The payload is JSON text:

  ```json
  {
    "herdRemote": 1,
    "url": "http://<host>:<port>",
    "token": "<token>",
    "name": "<hostname>"
  }
  ```

  `name` is `os.hostname()`, cut to 64 characters.

- It is plain JSON rather than a `herdr-mobile://` link. Any camera app would open a link straight into Herd Remote with the token in a route parameter, and the project forbids tokens in route parameters. Nothing opens JSON text automatically.
- The QR is printed only when stdout is a terminal, so it never lands in a log or the journal. It is also skipped, with a one-line reason, when the host is a wildcard or loopback address, because the phone couldn't use that URL.

**App.** Scanning uses `expo-camera`, installed with `npx expo install expo-camera` (~57.0.6), and only its `CameraView.launchScanner({ barcodeTypes: ['qr'] })` with `CameraView.onModernBarcodeScanned`.

- On Android this is Google's code scanner in Google Play services: the scanning screen is Google's, and the app receives only the decoded text.
- The app renders no camera view and asks for no camera permission:
  - `android.permission.CAMERA` goes into `blockedPermissions`.
  - The plugin gets `recordAudioAndroid: false`. `RECORD_AUDIO` stays, because dictation needs it.
  - Check the merged permissions with `aapt2 dump permissions` after the build.
- **scan code** appears in two places:
  - ConnectScreen (first pairing)
  - PairMachineModal (add manually, and **add** from discovery)

  It is hidden when `CameraView.isModernBarcodeScannerAvailable` is false.

- A scan does three things:
  - Fills the URL and token, and the name if the name field is empty. The QR's URL wins over a prefilled discovery address, because it comes from the bridge itself.
  - Starts verification right away through the existing `pairMachine`: 15 s limit, **cancel**, nothing saved on a late cancel.
  - Shows "That isn't a Herd Remote pairing code. Run `npm run pairing -w bridge` on the computer." if the text isn't a valid payload.
- Payload parsing is a pure `parsePairingCode(text)` in `src/lib/pairing.ts`. It checks `herdRemote === 1`, a valid http(s) URL and a token of at least 32 characters, and returns `{url, token, name?}` or an error. The scanned text is never logged or stored, and never goes into route parameters.

## Constraints kept

- Tokens stay inside session-context and SecureStore. They are never in route params, logs, screenshots or test fixtures; fixtures use fake tokens and example hosts.
- No automatic mutation retries. A lost connection after a start is still uncertain delivery.
- Agent routes still require the active machine's ID. The session opens only after the switch.
- Never start Herdr from the sheet. A chosen machine whose Herdr is down shows the error, with a hint to switch to it and use **start herdr**.
- Theme tokens only (palette test), lowercase labels, the existing Sheet and row styles.

## Docs to update

- Root AGENTS.md:
  - Replace "No remote probing or installation" with the phone-side check.
  - Add QR pairing.
- mobile/AGENTS.md: the machine list, quick switcher, new sheet machine row, discovery check and scan code.
- bridge/AGENTS.md: the pairing QR.
- README:
  - "Discover and add other machines": bridge found, scan code.
  - "Pair": the QR.
- PRIVACY.md:
  - Discovery sends an unauthenticated request to devices on the user's tailnet.
  - QR scanning is done by Google's code scanner in Play services; the app gets only the decoded text and has no camera permission. Check the wording against Google's code scanner documentation.
- docs/implementation-ledger.md and docs/verification.md.

## Verification

- **Unit tests, test-first:**
  - the status line from agents and errors
  - the discovery answer classifier
  - saved-machine matching
  - `parsePairingCode`
  - the bridge's pairing payload and QR rendering, with a fake token
  - the new sheet's machine logic, extracted as pure helpers where React rendering isn't available
- **Full checks:** root lint, typecheck, test, `npx expo-doctor`, and the release APK build, with `aapt2` confirming there is no CAMERA permission.
- **Emulator:**
  - Two disposable test bridges with disposable Herdr sessions, on different ports, through `adb reverse`.
  - Start a session on the second machine from the first one's home, and confirm the switch and the opened terminal.
  - Cancel and confirm nothing changed.
  - Confirm an offline machine shows `○ offline`.
  - Use the quick switcher.
  - Launch the scanner where Play services are available, and cancel it.
- **The discovery check:**
  - Unit tests.
  - An emulator check against the host's own tailnet address: the emulator's traffic goes out through the host. The request is a token-less GET.
- **Left for the user on the real phone:** scanning a printed QR end to end. Say so in the report.

## Builder's calls

- The wording keeps "machine", which the app already uses ("machines", "manage machines"). The approved mockup said "computer".
- The statuses `herdr not running` and `herdr not answering` were raised by the reviewer and settled here. A Herdr that is down should not look like an unreachable computer, because the switcher is where the user goes to fix it.
- These numbers are proposals:
  - 10 s for the status reads, 3 s for each port check
  - 8 port checks at a time, 64 peers at most
  - refresh on open plus manual
- Component and file names, and how the sheet's client is passed to FolderBrowser.
- Version numbers: app and bridge to 0.10.0 when released. Releasing is a separate step when asked.

## Not included

- A combined agent list or widget across machines, and Hermes across machines.
- Checking ports other than 8787, or scanning address ranges.
- Starting Herdr on a machine from the new sheet.
- iOS: the app is Android-only.
