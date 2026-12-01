# Herdr Mobile

An Expo Android companion for [Herdr](https://github.com/herdrdev/herdr). Check agent status, read terminal output, send prompts, respond to approval screens with terminal keys, and start new agent sessions in projects open in Herdr or in any folder on your computer. Ask a Hermes agent about all of them in one conversation, and have it message or start agents for you. Discover Tailscale devices and save multiple independently paired machines.

The Android app is named **Herd Remote** (package `io.github.nihey.herdremote`). It is an unofficial companion and is not affiliated with the Herdr project.

See [screenshots and verification](docs/verification.md) for the built APK and native app checks.

The app connects over Tailscale to a small authenticated GraphQL bridge on your computer. The bridge uses Herdr's existing local Unix socket. Agents continue running when the phone disconnects.

For credential handling, safe publishing and security reports, see [SECURITY.md](SECURITY.md). The app's privacy policy is [PRIVACY.md](PRIVACY.md).

```text
Android app → Tailscale → GraphQL bridge :8787 → Herdr Unix socket
```

## Requirements

- Node.js 22.13+ and npm.
- A running Herdr server (developed against 0.9.4, public JSON API/protocol 22).
- Tailscale on your computer and phone, joined to the same tailnet. Your tailnet ACL must allow the phone to reach the computer on TCP 8787.
- Optional, for the Hermes chat: [Hermes Agent](https://github.com/NousResearch/hermes-agent) installed on the computer (tested with 0.21.0 and the 2026.9.24 git build `b200f5b`, default location `~/.hermes/hermes-agent`), signed in to a model provider (by default OpenAI through `hermes login` with Codex).
- Android 7+; local builds need a full JDK 17+ (including `javac`) and the Android SDK. The build script discovers the installed Android Studio JDK when the system Java has no compiler. Set `JAVA_HOME` to override it.

## Start the bridge

```bash
npm install
npm run build:bridge
npm start -w bridge
```

The bridge discovers your Tailscale IPv4 and listens there on port 8787. It does not expose a public listener by default. Keep this process running while using the app.

In a second terminal, show your pairing settings:

```bash
npm run pairing -w bridge
```

Use the bridge URL printed by the pairing command (`http://<your-tailscale-ip>:8787`); verify your address with `tailscale ip -4`. The pairing command prints the token locally. Do not share it: it authorizes control of this Herdr session. Token generation is automatic; `.local/pairing-token` is ignored and restricted to its owner. The app saves credentials in Expo SecureStore.

Open Herd Remote on Android, enter that address and token, then tap **Connect to Herdr**. Or tap **scan code** and scan the QR code the pairing command prints in your terminal: it fills in the address and token and connects. The QR holds the token too, so treat it like the token (it is printed only to a terminal, never into a file or log). Neither an Expo account nor a public hosting service is required to use a locally built APK.

## Discover and add other machines

1. Pair your first computer manually using the steps above.
2. Tap the machine name at the top of the home screen. A **switch machine** list shows every saved machine with its status (how many agents need input or are working, or `offline`, `token rejected`, `herdr not running`); tap one to switch to it. Its last row, **add or manage machines** (also under **Settings → Manage machines**), opens the full machines screen.
3. Tap **Discover devices** to list the Tailscale peers visible to that connected computer. Names, OS, private addresses and online status come from its local Tailscale inventory. The phone then checks port 8787 on each online device (one request without your token, at most 64 devices): devices whose bridge answers are listed under **bridge found** (marked **saved** if you already have them), the rest under **other devices**.
4. Tap **Add <device>**. The app prefills its address (port 8787); enter a display name and the pairing token from that computer's bridge, then tap **Verify and add machine**.
5. Use the **Your machines** screen to switch between saved profiles or remove one. You can also **Add manually**, including when the current bridge is offline.

Every computer needs its own running Herdr server and Herdr Mobile bridge. Copy this checkout to that machine, install/build/start its bridge, and run `npm run pairing -w bridge` there to get its token. Discovery lists devices; it does not install software remotely. **bridge found** means a bridge answered your phone on port 8787; a bridge on another port, or behind an ACL that blocks your phone, shows under **other devices** and can still be added manually. Tailnet ACLs/firewalls must allow phone → computer TCP 8787.

On each computer, check `herdr status server` for the socket path. Set `HERDR_SOCKET_PATH` in its bridge configuration if the platform or named session uses a different path from the default.

Discovery runs the local `tailscale status --json` command on the paired bridge, not a phone subnet scan. It needs no Tailscale admin API key and returns no users, keys, public endpoints or traffic statistics. Results are cached for up to 10 seconds. If discovery says the bridge needs updating, rebuild/restart that bridge; manual pairing remains available.

Machine tokens are stored separately in Expo SecureStore; up to 20 profiles are supported. Upgrading from 0.1.0 migrates the existing pairing automatically. Saving the same normalized bridge address updates its profile. Different addresses or DNS aliases are separate profiles, even if they refer to one computer.

Selecting a machine resets its agent list/output, and pane IDs are always scoped to that profile. Removing a profile leaves its agents running; removing the active profile selects another saved machine or returns to initial pairing. It does not revoke the bridge token on the computer.

Optional configuration goes in `bridge/.env` (copy from `bridge/.env.example`). For localhost testing set `HERDR_MOBILE_HOST=127.0.0.1`. For a named session set `HERDR_SOCKET_PATH` to its socket path. Defaults point to the installed user's `~/.config/herdr/herdr.sock`. Token rotation: stop the bridge, delete `.local/pairing-token`, restart, and re-pair the app. Explicit environment tokens must be at least 32 characters.

## Run with Expo

```bash
npm start -w mobile
```

Open the displayed QR code with a compatible Expo Go version on Android. Both devices must be able to reach Metro (port 8081) as well as the bridge. For remote tailnet development, set `REACT_NATIVE_PACKAGER_HOSTNAME` to your computer's Tailscale IP before starting Expo. A standalone APK only needs the bridge and Tailscale; Metro is unnecessary.

`./dev.sh` launches the bridge and Metro in tmux split panes.

## Build an installable APK locally

```bash
npm run build:android
```

Output: `artifacts/herdr-mobile.apk`. This is a standalone release-mode APK with its JS bundle included. It is signed with your private upload key when `.local/upload-keystore.properties` exists (see below). Otherwise it uses React Native's public debug key, which is suitable only for personal sideloading. The default architecture is arm64-v8a. Use `ANDROID_ARCHITECTURES=arm64-v8a,x86_64 npm run build:android` for an emulator-compatible APK, or include all supported architectures if needed.

Install by copying the APK to your phone and opening it, or with a connected USB device:

```bash
adb install -r artifacts/herdr-mobile.apk
```

### Test builds over the air

Firebase App Distribution is the Android counterpart to TestFlight and accepts the APK as is; the app needs no Firebase SDK or `google-services.json`. In your own Firebase project, register an Android app with package `io.github.nihey.herdremote`, create a tester group, then bump `version`/`versionCode` in `mobile/app.json`, build, and drop `artifacts/herdr-mobile.apk` on App Distribution › Releases (or run `firebase appdistribution:distribute artifacts/herdr-mobile.apk --app <firebase-app-id> --groups <group-alias>`). Testers accept the emailed invite and install updates through the Firebase App Tester app. An update installs only when it has the same signing key, so build test APKs with the upload key before inviting other people.

### Publish to Google Play

Play requires an App Bundle signed with a private upload key. Create the key once and keep both files out of Git (`.local/` is ignored):

```bash
umask 077
keytool -genkeypair -keystore .local/upload-keystore.jks -storetype PKCS12 -alias upload \
  -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=Herd Remote upload key"
printf 'storeFile=%s\nstorePassword=<password>\nkeyAlias=upload\nkeyPassword=<password>\n' \
  "$PWD/.local/upload-keystore.jks" > .local/upload-keystore.properties
```

Back up both files privately. Play App Signing holds the key that signs the installed app. If you lose the upload key, Play support can reset it, but you can't upload updates until it does.

```bash
npm run build:android:bundle
```

Output: `artifacts/herdr-mobile.aab`, covering all four Android ABIs. The build script passes the key to Gradle through the environment, so passwords never appear in process arguments. Bump `version` and `versionCode` in `mobile/app.json` for every upload. Upload the bundle in Play Console › Test and release, starting with internal testing. Use [PRIVACY.md](PRIVACY.md) on GitHub as the privacy policy URL.

Native projects are generated from `mobile/app.json`. Do not edit generated Android files. To create a signed distributable through EAS, run `npx eas-cli@latest build --platform android --profile preview` from `mobile/` after configuring your own Expo project. `production` builds an AAB. The local APK is intended for personal use; retain your signing key if you plan to distribute updates.

## Using the app

- **Look:** the app uses your terminal's colors (GNOME Terminal's dark scheme with Herdr's catppuccin accent) and Noto Sans Mono, with Herdr's status marks: ● needs input, ◐ working, ✓ done, ○ idle.
- **Agents:** agents that need input are listed first. Filter by workspace, by directory/name, or tap the all / ◐ working / ● input counters; tap an agent to inspect its terminal. Status is Herdr's detection; inspect the screen before acting on an unexpected question.
- **New session:** tap **new**. The top row is the machine it starts on (the current one, with its status); tap **change** to pick another saved machine. Nothing switches until the session starts; the app then switches to that machine and opens it, and closing the sheet changes nothing. **new** also shows when the current machine can't be reached, opening on the machine list. Then pick a project open in Herdr, **Home folder**, or **browse folders…** for any folder on that computer, pick the agent (defaults to the one you use there) and optionally type or dictate a first task. Herdr opens a new tab in that project's folder on your computer (your screen there doesn't switch), starts the agent and waits until it is ready (up to about 40 seconds), then the app sends the first task and opens the terminal. Existing agents are untouched. The agent CLI must be installed on that computer. If the agent is still starting or delivery is uncertain, the task stays in the terminal's text box instead of being sent. Requires the 0.4.0 bridge (0.5.0 for the home folder): rebuild and restart it after updating.
- **Any folder:** **browse folders…** starts in your home folder. Tap a folder to open it, `..` to go up, then **use** it. Type to filter the list, type a path starting with `~` or `/` to jump there, or a `.` to show hidden folders. A folder already open as a project gets a new tab there; any other folder opens as a new Herdr workspace named after it (your screen there doesn't switch) and is listed as a project from then on. The bridge sends folder names only, never files. Requires the 0.9.0 bridge.
- **Terminal:** in the same sheet, choose **terminal** instead of an agent to open a plain shell in a new tab: in the project's folder, or in your home folder. Home terminals share one Herdr workspace named `phone`, created the first time. An optional first command runs once the shell shows its prompt; if it is still starting, the command waits in the text box. Type `claude` (or any agent) there and the screen switches to the agent controls once Herdr detects it. Requires the 0.5.0 bridge.
- **Recent / Screen:** choose recent output or the current terminal screen. Lines are shown exactly as on your computer, never re-wrapped: swipe sideways to read wide terminals (a `← swipe →` hint shows when the screen is wider than the phone). Full-screen apps such as Claude's interface have no scrollback, so they always show their screen; the bridge never scrolls them to collect history. Select/copy terminal text. Scrolling up freezes the text where you are reading (**PAUSED**) while the agent keeps working; the pill counts new lines. Tap it or scroll to the bottom to resume following.
- **Prompt** (agents): sends the text plus Enter. **Run** (plain terminals): types the command and presses Enter. **Type:** writes literal terminal text without Enter, for interactive responses, Tab completion or half-written commands. If Run's Enter does not arrive, the command stays typed and is not resent. Use the key toolbar to finish a reply or navigate a question. The app does not automatically answer approvals.
- **Dictation:** tap the mic beside the composer and speak; words appear in the draft as you talk. Tap ■ to stop, review, then send. Nothing is sent automatically. The **EN/PT** chip picks English or Brazilian Portuguese before you speak and is remembered. Recognition runs only on the phone through Android's on-device speech engine (Android 13+); the first use of each language offers Android's one-time offline model download. Audio and transcripts never go to the bridge or any cloud service.
- **Hermes:** the first row on the home screen is a conversation with a Hermes agent running on that computer. Ask "how is the payments migration going?" or "what's everyone doing?"; tell it "tell the invoices agent to also check the staging logs" or "start a claude in shop-web to compare pricing pages". It reads your agents' recent output, sends messages as normal prompts and starts agents in new tabs, then names the agents it read, messaged or started (tap one to open it). It does not edit files or run commands itself, and never answers approval prompts. The bridge allows at most 3 agents messaged or started per message, and a request you stop never runs later. Hermes uses Codex's default model (from `~/.codex/config.toml`) and says so on screen if it has to fall back to Hermes's own default. Long-press a reply to report it. Set `HERDR_MOBILE_HERMES_PYTHON` if Hermes is installed elsewhere. Requires the 0.6.0 bridge.
- **Home screen widget:** long-press your home screen → **Widgets** → **Herd Remote agents** (or **settings → add home screen widget** in the app). It shows the active machine's agents: ● needing input first, then ◐ working, then ○ idle (Herdr's ✓ done counts as idle), with counters and as many rows as fit; resize it for more rows, or down to just the counts. Tap an agent to open it, the header or counters to open the app, **↻** to read again. It updates when added or resized, when you tap ↻, every 30 minutes (Android's minimum), and with every refresh while the app is open; the header shows the time of the last read, and an unreachable bridge shows `offline` with the last agents dimmed. It only reads: nothing is sent to an agent. Works with any bridge from 0.4.0.
- **Herdr crashed:** when the bridge is up but Herdr is not running on that computer, the home screen shows **herdr is not running** with a **start herdr** button. The bridge starts the Herdr server in the background and waits until it answers (up to 20 seconds); Herdr then reopens its saved workspaces and resumes the agents it can, and `herdr` on the computer attaches to that same server. It only starts a Herdr whose socket is gone or refuses connections: never automatically, never a second copy, and it never stops or restarts one (a Herdr that is running but frozen shows the usual error and has to be handled on the computer). With systemd (Linux), Herdr runs in its own user unit, `herdr-mobile-server` (`herdr-mobile-server-<session>` for a named Herdr session), so restarting the bridge never takes Herdr or its agents down; check it with `systemctl --user status herdr-mobile-server`. The bridge looks for `herdr` on its PATH and in `~/.local/bin`; set `HERDR_MOBILE_HERDR_BIN` if it is elsewhere. Requires a bridge newer than 0.7.0.
- **Ctrl+C** sends an interrupt to the selected terminal. It can stop the foreground task.
- **Terminals:** inspect a shell or unrecognized process. **Start an agent here** launches an installed agent CLI in that explicit pane; Herdr verifies availability. Enter a unique lowercase agent name and a Herdr agent kind.
- Foreground state/output refresh approximately every 3/1.5 seconds, with bounded backoff on failures. Background polling pauses (the widget's own 30-minute update aside). No push/background notifications in this version.
- A disconnected mutation is never retried automatically. If delivery is uncertain, inspect refreshed output before sending it again. Failed sends retain your draft.
- **Settings → Forget connection** removes the active saved profile. **Manage machines** offers confirmed removal and switching; other saved profiles remain available.

## Keep the bridge running

For development, use the tmux launcher. For longer-term use, adapt `bridge/herdr-mobile.service.example` into `~/.config/systemd/user/herdr-mobile.service`, build the bridge, and run `systemctl --user enable --now herdr-mobile`. Replace the example checkout and Node paths first. To start it at boot rather than at your first login, run `loginctl enable-linger "$USER"` once. After changing bridge code, run `npm run build:bridge && systemctl --user restart herdr-mobile`; a restart first lets requests in flight finish (a new session takes up to about 40 seconds), so it can take that long. Check it with `journalctl --user -u herdr-mobile`: unexpected bridge errors are logged there with where they happened, never terminal text, prompts or tokens. Start Herdr normally. The bridge never stops or restarts Herdr; it starts one only when you tap **start herdr** while Herdr is not running. The user service restarts if Tailscale is temporarily unavailable.

## Checks

```bash
npm run lint:fix
npm run typecheck
npm test
npm run integration
npm run build:bridge
npm run export:android -w mobile
```

Tests exercise socket framing, daemon errors, correlation, disconnect/timeout handling, size limits, authentication before daemon access, GraphQL mapping/validation, and URL normalization. Mutation tests use a fake socket or an isolated test session, never existing user agents.

`npm run integration` requires the installed `herdr` executable. It creates a unique disposable named server, exercises GraphQL snapshot/input/keys/output, a new session (tab → agent start → first task), a plain terminal tab running a `printf` marker two home terminals sharing one `phone` workspace (in a temporary home folder), and a folder browsed to and started in (a new workspace named after it, reused by a terminal in the same folder) end to end, and stops only that test server. With Hermes installed it also runs the real Hermes host against a scripted fake model (no model calls): list, one send, the 3-agent limit and a start in the home workspace, only in that disposable session. The "agent" is a stand-in `codex` script on a plain `/bin/sh` PATH; the test refuses to start or prompt anything unless the stand-in is what runs, so no real agent CLI or AI provider is used.

## Troubleshooting

- **Cannot reach bridge:** verify Tailscale is connected on both devices, the bridge process is running, the saved IP/port are correct, and the tailnet ACL/firewall permits TCP 8787. Check `tailscale status` and `tailscale ping <computer>`.
- **Token rejected:** show the current pairing token locally and re-pair. Installing a different signed build or rotating the bridge token can require re-pairing.
- **Herdr unavailable:** confirm `herdr status server` and the configured socket path. Named sessions use different sockets. Run the bridge as the same user as Herdr.
- **Agent blocked:** inspect the visible screen, switch to Type text, and use logical terminal keys to answer intentionally.
- **No such agent / pane:** refresh the list; panes may have closed or moved. Cross-workspace moves change public pane IDs.
- **Start timeout or uncertain delivery:** inspect the pane before retrying; the agent may still have started.
- **Dictation unavailable:** grant the microphone permission (Android Settings › Apps › Herd Remote › Permissions). If the download prompt keeps returning, check the language under Settings › Android System Intelligence › On-device speech recognition, or update Speech Recognition & Synthesis from Google Play.
- **Local build SDK error:** set `ANDROID_HOME` to your SDK and install SDK 36 plus any SDK/NDK components requested by Gradle. Gradle downloads its toolchain on the first build.

HTTP is enabled in Android so tailnet addresses work directly. Tailscale encrypts traffic between tailnet devices; use an HTTPS endpoint for connections outside that network. The bridge has no unauthenticated data operations, arbitrary shell API, or Herdr shutdown endpoint.
