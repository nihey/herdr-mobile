# Herd Remote privacy policy

Effective December 1, 2026.

Herd Remote is an unofficial Android companion for [Herdr](https://github.com/herdrdev/herdr). It is not affiliated with the Herdr project. Its source is published at <https://github.com/nihey/herdr-mobile>.

## Summary

The developer runs no server and receives no data from the app. If you use the optional Hermes chat, your computer sends your Hermes messages and the agent output it reads to Hermes's AI model provider. If you scan a pairing code, Google's code scanner sends Google diagnostic and usage data (see below). The app has no accounts, ads or crash reporting, and no analytics of its own. Otherwise it talks only to your own devices: the bridges that you pair (small programs that you run on your own computers) and, when you tap discover, port 8787 of the devices on your tailnet.

## Data stored on your phone

- Each paired bridge's address, name and pairing token. These are kept in Android's encrypted storage (Expo SecureStore, backed by the Android Keystore).
- Your dictation language choice (English or Portuguese).

Removing a machine in the app deletes its saved entry. Uninstalling the app, or clearing its storage, deletes everything.

## Data sent over the network

The app sends requests only to the bridge addresses that you enter or pick. The recommended setup is your private Tailscale network. These requests carry the pairing token, the prompts, keys and text that you send, the sessions and terminals that you start (project, home or other folder, agent kind and name), the commands that you run in terminals, and the agent status and terminal output that your computer returns. When you open device discovery, they also return the names and private addresses of the devices on your tailnet. When you tap discover, the app also sends one request without your pairing token to port 8787 of each online device on your tailnet (at most 64) to see which ones run the bridge; the results are kept only while the screen is open. When you browse folders for a new session, they return the names of the folders on your computer that you open, never files or their contents; the app keeps them only while the folder list is open. This data moves between your phone and your own computer. It is not sent to the developer or to any other party, except what you choose to send to Hermes's model provider (see Hermes).

**Scanning a pairing code.** When you tap **scan code**, Android opens Google's code scanner, which is part of Google Play services. The app has no camera permission and never sees the camera image: the scanner hands the app only the text of the code (the bridge address, its pairing token and the computer's name), which the app puts into the pairing fields and saves like a typed pairing. Google states that all image processing happens on the device and that Google does not store the results or image data. The first time it is used, Google Play services may need to download the scanner. Google's ML Kit, which provides the scanner, sends Google diagnostic and usage data when it is used: the device's manufacturer, model and OS version, the app's package name and version, a per-installation identifier that is not meant to identify you or your device, and performance metrics, settings and error codes. Google states that it uses this data for diagnostics and usage analytics, encrypts it in transit and does not transfer it to third parties ([ML Kit's Android data disclosure](https://developers.google.com/ml-kit/android-data-disclosure)).

## Home screen widget

If you add the optional home screen widget, it shows the active machine's name and its agents' names, project names, status and terminal titles on your home screen, drawn by your launcher. It reads them from your own bridge, the same way the app does: when you add or resize it, tap refresh, every 30 minutes, and while the app is open. It keeps the last list in memory, to show it dimmed while the bridge can't be reached. The only copy on the phone's storage is the picture of the widget as last drawn, kept in the app's private storage until the next redraw or until you remove the widget, and left out of backups. The widget only reads. It never sends anything to your agents.

## Hermes

The app includes an optional chat with a Hermes agent that runs on your computer, started by your bridge. Hermes starts when you open the Hermes chat. When you use it, your messages to Hermes, and what Hermes reads from your agents to answer (their names, task titles, project names and folders, status and recent terminal output, which can include code, logs or anything an agent printed), are sent from your computer to the AI model provider that Hermes is configured to use there. By default that is OpenAI, through your own Codex sign-in. When Hermes starts with a model it has not used before, it first sends one short test request with no agent data. The conversation is kept on your computer in Hermes's own session store. Nothing is sent to a model provider unless you open the Hermes chat. Reporting a reply opens a draft email in your email app; nothing is sent unless you send it.

## Microphone

The app records audio only while dictation is on. Dictation starts when you tap the microphone and stops when you tap stop. The app requires Android's on-device speech recognition, so speech is converted to text on the phone. The app does not save audio. The transcript only fills the text box. It is sent, to your own bridge, only when you tap Send (or start session / open terminal, for a new session's first task or a terminal's first command). Android or Google's speech service may download an offline language model the first time a language is used. That service is provided by your phone's system software and is subject to its own terms.

## Permissions

- **Internet:** connects to your bridges.
- **Microphone:** on-device dictation, only while you are dictating.
- **No camera:** scanning a pairing code uses Google's code scanner (see above), so the app does not ask for the camera.
- **Background work** (keep awake, network state, run at startup): lets Android run the home screen widget's updates. They are not shown as permission prompts.

## Children

The app is a developer tool. It is not directed at children.

## Changes and contact

Changes to this policy are published in this file, with a new effective date. Send questions through [GitHub issues](https://github.com/nihey/herdr-mobile/issues).
