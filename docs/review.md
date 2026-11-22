# Final code review

Independent read-only review covered bridge authentication, installed Herdr protocol 22 mappings, explicit target handling, credential storage, polling, Android config, build scripts, and documentation. No critical or important findings.

Deferred minor observations:

- Pull-to-refresh does not animate the spinner after the first load, although refresh still runs.
- Requests from an unfocused/replaced polling effect finish or time out rather than being cancelled. Their results are ignored. Normal scheduled reads do not overlap; repeated explicit refreshes can leave earlier reads in flight for up to the bounded network timeout.

These observations do not cause stale output to overwrite a new target or replay any mutation. Cancellation and refresh indicator polish can be added separately.

## Tailscale machines review

An independent read-only review checked discovery authentication/privacy, CLI limits, serialized storage commits, migration failures and machine-scoped routes/actions. No critical finding.

One important compatibility edge was found and fixed: valid legacy hostnames longer than 64 characters must retain their full URL while using a shortened generated display name. A migration regression test failed before the fix and passed afterward. Generated names in first pairing and discovered peer forms use the same display-name bound.

Native regression testing also caught Android Back exiting instead of navigating. Keeping predictive-back mode disabled and using a focused home-back handler passed the installed-APK regression for both agent and Machines screens.

## New sessions review (0.4.0)

An independent read-only review checked startSession, the sheet, old-bridge compatibility, timing against the app's 45-second timeout and the no-resend rule. No critical finding.

- Important, fixed: a failing optional shell check lost the opened pane ID and blocked the start. The check is now best-effort; a regression test covers it.
- Minor, fixed: duplicate names are rejected before a tab opens and the submitted name is kept for retries; `agentKinds` degrades to an empty list; outdated-bridge detection is anchored to validation messages; a rejected token is reported as such; "may not have started" wording for uncertain delivery; the floating button respects the navigation-bar inset; pull-to-refresh only spins for a pull; a failed start keeps the typed task when opening the new terminal; the project list reloads on Change; title cleanup only strips symbol glyphs; a ref guards double taps; integration asserts `ready`.
- Found during emulator checks, fixed: the agent card had no terminal title (the bridge only mapped it for panes); the shared sheet did not avoid the keyboard; and Herdr reports a missing CLI as "launching" until its own timeout. The bridge now polls agent state and treats the shell being alone again as a failed launch.

## Project review fixes (0.9.0)

A read-only review of the whole project (bridge and app, separately) listed improvements. The user asked to fix the confirmed bugs and ship them.

- Fixed, bridge: `startSession`/`startTerminal` shared no deadline (only the readiness wait checked it), so a slow Herdr could run a start past the app's 45 s and report uncertain delivery for a start that then happened. The HTTP adapter wrote headers twice when a response body failed, an unhandled rejection that ends Node 22. Shutdown force-exited after 2 s, cutting starts short. `hermesNew` hung forever when Hermes stopped before its new conversation was ready, and a message sent meanwhile could vanish. Unexpected errors were masked and never logged. The token and Hermes state paths depended on the working directory (`node bridge/dist/index.js` from the root created a second token above the checkout).
- Fixed, app: dictation errors reached every mounted screen, not just the one dictating. Pairing checked a bridge for 45 s with no way out, and showed "Aborted" or "Network request failed" instead of the Tailscale help. Forget connection deleted the pairing in one tap.
- Independent review of the fixes: two important findings, both fixed. During the new 45 s drain a kept-alive connection could still start work and a late Hermes poll could start Hermes again (now 503 + `Connection: close`, Hermes closed for good and its running request stopped). A cancel that arrived after the bridge answered still saved the machine (now `pairMachine` checks the signal before saving). Minor, fixed: `agent.start` needs 3 s left (`minStartMs`); a new Hermes conversation gives up after 30 s; shutdown waits for Hermes tool calls too; the log line skips multi-line messages; the config test really changes folder. Not changed: `agent.start`'s own `timeout_ms` stays 25 s (it is Herdr's launch tracking, and the call returns at once).
- Deferred from the project review: needs-input notifications, live updates from Herdr's `events.subscribe` instead of polling, worktrees and closing tabs from the phone, a bridge version/capability query, battery cost of 500 ms polling, accessibility (touch targets), splitting the largest screens, CI. Unconfirmed and not changed: folder listing on mounts without entry types may block the event loop; machine-list changes may recreate the live Apollo client; a broken saved Hermes session can only be cleared on the computer.
