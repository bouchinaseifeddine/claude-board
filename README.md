<p align="center"><img src="build/icon.png" width="120" alt=""></p>

# Claude Board

A sprint board for your Claude Code chats. A macOS desktop app (Electron) that puts every Claude Code chat on a card, so you can see what's waiting for you, what's running and what's done, and keep working with Claude from the board or from your phone.

It sits next to Claude Code rather than replacing it: chats are the same sessions you see in Claude Code, and changes sync both ways. No API key, no extra subscription: it uses the Claude Code you already have.

<p align="center"><img src="docs/img/demo.gif" width="800" alt="Claude Board: chats on a board, a chat open on a card, the phone app, dark theme"></p>

## Install

You need [Claude Code](https://docs.claude.com/en/docs/claude-code) installed and signed in, and one of: a Mac (Apple Silicon or Intel), Windows 10/11 (x64) or Linux (x64). **Windows and Linux are in beta from version 1.2**: they have not had much testing on real machines yet, so please report problems.

1. Download the latest app for your system from [Releases](https://github.com/bouchinaseifeddine/claude-board/releases/latest).
   - **Mac:** the `mac` zip for your chip; move the app to `/Applications`.
   - **Windows:** the `.exe` installer. The app is not code-signed yet, so SmartScreen warns on first start: click *More info → Run anyway*.
   - **Linux:** the `.AppImage` (make it executable and run it; it updates itself) or the `.deb`. Secrets are stored safely only with a keyring such as gnome-keyring or KWallet installed.
2. **Mac only:** open it once. macOS blocks it the first time, because the app isn't notarised by Apple yet (that needs a paid Apple developer account). Go to *System Settings → Privacy & Security* and click *Open Anyway*. If you'd rather not, [build it from source](#run-it-from-source).
3. Your Claude Code chats show up on the board. Pick the features you want on the welcome screen, and you're done.

From version 1.1 on, Claude Board updates itself: when a new release is out you get an **Update** button, and one click downloads it from GitHub, swaps the app and restarts it. Your chats, cards and settings stay. (Version 1.0.0 doesn't have this yet, so download 1.1 once by hand.)

## Features

- **Welcome and guided tour.** On first start you pick the features you want; a short tour then shows each one on your real board. Change them any time in Settings → Features.
- **Board.** Drag cards between columns, with projects, repositories, priorities, branch and merge-request badges, and a list view.
- **Chat on the card.** Talk to Claude, attach files, approve or deny tool calls, answer Claude's questions and approve plans.
- **Several accounts.** Switch with one click, or give a project its own account (Edit project → Claude account) so its chats always run there. When one runs out of usage, a popup offers to continue on another.
- **Usage panel** for 5-hour and weekly limits.
- **Own branch per card.** A chat can work in its own git worktree on its own branch (`cb/<key>-<title>`), so several chats in one repository never touch each other's files; your main checkout stays as it is. Turn it on per card (right-click → Work on its own branch) or for every new chat (Settings → Features). At Done the worktree folder is tidied away; the branch and its commits stay, and nothing uncommitted is ever deleted.
- **Open PR.** One button pushes the chat's branch and opens a pull request (`gh`) or merge request (`glab`). The card shows the request and its checks; when checks fail, right-click → Ask Claude to fix the failing checks.
- **Autopilot.** For a ticket or task: own branch → Claude plans first → you approve the plan (also from your phone) → Claude builds, tests and commits → a draft pull request opens by itself and is linked on the ticket. Tick Autopilot when importing tickets, or right-click a card.
- **Check the work in Testing.** Optional: when a card reaches Testing, Claude checks its own work (tests, build, the page in its browser or the app in the simulator) and the card shows ✓ Checked or ✗ Check failed. Or right-click → Check the work now.
- **Usage queue.** Right-click → Run when usage allows: queued cards start by themselves, oldest first, when an account has room (at most N at once, below a 5-hour limit you choose). A chat that hits a limit joins the queue and carries on after the reset, on another signed-in account if one has room.
- **Start after another card.** Link cards so one starts by itself when the others reach Testing or Done.
- **Claude time per card.** Each card counts how long Claude worked on it and an estimated cost; see it in the open chat, the Usage window and the daily sync.
- **Phone push.** Optional notes on your phone through [ntfy](https://ntfy.sh) when a chat needs you or finishes, only while you're away from the computer if you like.
- **Review changes.** See a diff of every file Claude edited in a chat. Keep (stage) or undo each one; new files go to the Trash.
- **Auto model.** Sonnet with low effort for quick questions, Opus with high effort for big tasks. Can be set per chat.
- **Repeating chats.** Run hourly, daily, on weekdays or weekly, either continuing the same chat or starting a new one each time.
- **Planning tools.** Connect Plane, Linear, Jira, GitHub Issues or GitLab Issues. Turn tickets into cards and post the result back as a comment (only when you press the button). Optionally, cards and tickets stay in step: moving a card moves its ticket (In Progress, In Review, Done), and closing a ticket moves its card to Done.
- **Menu bar icon and notifications** for chats that need you, are working or just finished.
- **Summaries.** Plain-language summary of Claude's last reply, on demand.
- **Voice.** Dictate messages, have replies read aloud, or use hands-free talk mode.
- **Daily sync.** A standup-style summary of what got done.
- **Phone access.** A web app on your phone (pair with a QR code), with the same board and chats. Works on your home Wi-Fi, and from anywhere with [Tailscale](https://tailscale.com) (free for personal use, nothing exposed to the internet). Optional switch to keep the Mac awake while phone access is on.
- **Devices.** View and control iOS simulators and Android emulators.
- **Claude's browser.** A browser Claude can drive, visible on the board and on the phone.
- **Themes.** Light and dark.

### Optional tools

Some features use tools you may already have. Without them, the rest of the app works as normal.

| Feature | Needs |
| --- | --- |
| Pull / merge request badges, Open PR, Autopilot | [`gh`](https://cli.github.com) (GitHub) or [`glab`](https://gitlab.com/gitlab-org/cli) (GitLab), signed in |
| iOS simulators (Mac only) | Xcode, plus [`idb`](https://fbidb.io) for input |
| Android emulators | `adb` (Android SDK platform tools) |
| Phone access from outside your home | [Tailscale](https://tailscale.com) on the Mac and the phone |
| Voice input | whisper.cpp, see below |
| Own branch per card | git 2.31 or newer |
| Phone push | the free [ntfy](https://ntfy.sh) app on your phone |

### Voice setup

Speech is turned into text on your Mac with [whisper.cpp](https://github.com/ggml-org/whisper.cpp).

1. In Terminal, run `brew install whisper-cpp`.
2. In Claude Board, open *Settings → Voice* and press *Download* to get the speech model (about 570 MB, once).

Then press the mic in any chat, talk, and pause.

## Run it from source

Requires Node.js 20+ and Claude Code installed and signed in.

```bash
npm install
npm start
```

## Build the app

```bash
npm run dist:win   # or dist:linux
npx electron-builder --mac dir
codesign --force --deep --sign - "dist/mac-arm64/Claude Board.app"
```

The app ends up in `dist/mac-arm64/`. Move it to `/Applications`.

## Where things are

| File | What it does |
| --- | --- |
| `main.mjs` | Electron main process: board storage, running chats via the Claude Agent SDK, menu bar, scheduler |
| `preload.cjs` | Bridge between the window and the main process |
| `renderer/` | The desktop UI |
| `mobile/` | The phone web app |
| `remote.mjs` | Local server for phone access (token-protected) |
| `sync.mjs`, `summary.mjs`, `daily.mjs`, `insight.mjs` | Chat sync, summaries, daily sync, card insights |
| `changes.mjs`, `pick.mjs`, `schedule.mjs` | Review changes, auto model, repeating chats |
| `trackers.mjs`, `plane.mjs` | Planning tools: Plane, Linear, Jira, GitHub Issues, GitLab Issues |
| `devices.mjs`, `browser.mjs`, `browser-mcp.cjs` | Simulators/emulators and Claude's browser |
| `usage.mjs` | Usage limits |

## Privacy

- **No telemetry, no analytics, no account.** Claude Board has no server of its own.
- **Your chats** go to Anthropic through Claude Code, exactly as they do without Claude Board.
- **Extra Claude calls:** summaries, the daily sync and read-aloud summaries are small requests on your own Claude plan. The usage panel and auto model don't use any.
- **Your board** lives in `~/Library/Application Support/Claude Board`. Planning-tool keys are encrypted with the macOS keychain and only sent to that tool.
- **Voice:** audio never leaves your Mac.
- **Phone access** is off until you turn it on. It runs a small server on your Mac (port 7420), and every request needs the pairing token from the QR code. On your home Wi-Fi the connection is plain HTTP, so use it only on networks you trust. Over Tailscale it is encrypted.
- **Claude's browser** keeps its own sign-ins, separate from your normal browser.
- **Downloads:** updates come from GitHub Releases, and the voice model from Hugging Face (only when you press *Download*).

All of this is in the code, so you can check it yourself.

## Contributing

Issues, ideas and pull requests are welcome. To get started, follow [Run it from source](#run-it-from-source) and see [Where things are](#where-things-are). Please keep pull requests small and focused, and describe how you tested them.

## Support

Claude Board is free and open source. If it saves you time, you can [buy me a coffee on Ko-fi](https://ko-fi.com/claudeboard) ☕, or star the repo.

## License

[MIT](LICENSE). You can use, copy, change, share and sell it, as long as you keep the copyright notice. It comes with no warranty.

## Website

The website lives in `website/` (plain HTML and CSS, no build step) and is deployed by Netlify from this repo (`netlify.toml`). Preview it with `python3 -m http.server --directory website`.

---

An independent open-source project, not affiliated with or endorsed by Anthropic.
