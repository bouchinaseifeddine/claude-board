# Reddit posts, ready to copy

One post per subreddit, each with its own angle. Before each one: read the sub's rules, pick the flair it asks for, and attach a screenshot or the GIF (`docs/img/demo.gif`, or `website/img/board.jpg`, `chat.jpg`, `phone.jpg`) where the sub allows images.

Every post says "I built it". Stay online for an hour or two after each one and answer comments yourself.

---

## 1. r/ClaudeCode — the launch post (flair: Built with Claude)

**Title:** I built an open-source sprint board for my Claude Code chats. It works with Claude Code, not instead of it

**Text:** see `/tmp/cbreddit/post1.md`, copied below.

I use Claude Code every day, usually with 5 or more chats open in different projects. I kept losing track: which chat is waiting for my answer, which one is still working, and what did each one change?

So I built Claude Board, a free Mac app that puts every Claude Code chat on a card.

**What it does**

- One board for all chats: Todo, In Progress, Testing, Done. The cards are your real Claude Code sessions and sync both ways, so you can switch between the board and the terminal any time.
- Chat on the card: send messages, attach files, approve or deny tool calls, answer Claude's questions, approve plans.
- Review changes: a diff of every file a chat edited. Keep or undo each file.
- Usage panel for the 5-hour and weekly limits, and one-click switching between accounts.
- Phone access: pair with a QR code and use the same board on your phone (home Wi-Fi, or anywhere with Tailscale).
- Also: repeating chats (hourly, daily, weekly), tickets from Plane, Linear, Jira, GitHub or GitLab, a browser Claude can use, local voice input.

**What it is not**

Not a replacement for Claude Code and not a new model. You need Claude Code installed and signed in. No API key, no extra subscription, no account with me, no telemetry.

**How Claude Code was used**

Most of the code was written in Claude Code sessions. A few parts that might be useful if you build something similar:

- Sync: every chat is a file in ~/.claude/projects. The board follows those files, so a reply typed in the terminal or the Claude app shows up on the board and on the phone straight away.
- Chats run through the Claude Agent SDK, so the board uses the same Claude Code and the same login you already have.
- The usage panel asks Claude Code for your limits without sending a message, so checking it costs nothing.

**What I learned**

- Following the session files beats trying to hook into each client. It works no matter where the reply came from.
- You don't need a separate AI call to pick a model. A simple rule (short question: Sonnet, low effort; long task: Opus, high effort) works well enough and is easy to explain.
- whisper.cpp "hears" things like "thanks for watching" on silence, because it learned from video subtitles. Filter those lines out if you add voice input.

**Open source**

MIT license. Use it, fork it, share it, change it. There are good first issues if you want to help (CONTRIBUTING.md, more voice languages), and help is wanted for an Intel Mac build.

GitHub, with a demo GIF at the top: https://github.com/bouchinaseifeddine/claude-board

Limits: Apple Silicon Macs only for now, and the app isn't notarised yet, so macOS asks you to allow it once. I built it, and it's not affiliated with Anthropic.

What would make this more useful in your daily Claude Code work?

---

## 2. r/ClaudeAI — the idea (flair: the showcase / "Built with Claude" flair; the sub asks you to say you built it with Claude)

**Title:** Claude Code is great, but I kept losing track of my chats, so I put them on a board

**Text:**

I run several Claude Code chats at once, in different projects. The hard part was never Claude. It was me: which chat is waiting for my answer, which one is still working, which one finished an hour ago and I forgot to check.

So I built Claude Board. It's a small Mac app that shows every Claude Code chat as a card on a board: Todo, In Progress, Testing, Done. You open a card and keep talking to Claude right there. When a chat needs you, the card shows it.

The important part: it doesn't replace Claude or Claude Code. The cards are the same sessions you see in Claude Code, synced both ways. It uses your normal plan, no API key, and nothing goes to any server of mine.

I built it with Claude Code itself. It's free and open source (MIT), so anyone can use it, fork it or improve it.

https://github.com/bouchinaseifeddine/claude-board

How do you keep track when you have many Claude chats going?

---

## 3. r/opensource — open source and contributing

**Title:** Claude Board: an MIT-licensed Mac app for managing Claude Code chats, looking for contributors

**Text:**

I just open-sourced Claude Board under the MIT license. It's an Electron app for macOS that puts every Claude Code chat on a card on a kanban board, with chat, change review, usage limits and a phone web app.

It's built on top of Claude Code, not as a replacement. Your board and keys stay on your Mac, and there is no telemetry.

If you want to help, there are three open issues to start with:

- #1 Add CONTRIBUTING.md (good first issue)
- #2 More languages for voice input (good first issue)
- #3 An Intel Mac (x64) build (help wanted, needs someone with an Intel Mac to test)

Stack: plain JavaScript, Electron, the Claude Agent SDK, no build step for the UI.

Repo: https://github.com/bouchinaseifeddine/claude-board

Feedback on the code or the README is welcome too. I built it, so be honest.

---

## 4. r/coolgithubprojects — the repo (link post to GitHub; some subs need a language tag in the title)

**Title:** [JavaScript] Claude Board: a sprint board for your Claude Code chats (macOS, MIT)

**Link:** https://github.com/bouchinaseifeddine/claude-board

**First comment (post it yourself right after):**

I built this. Every Claude Code chat becomes a card you can drag between columns, chat in, and review changes from. It syncs both ways with Claude Code and has a phone web app. Apple Silicon only for now. Happy to answer questions.

---

## 5. r/SideProject — the story

**Title:** My side project: a board for my Claude Code chats, because I kept forgetting which one was waiting for me

**Text:**

Most days I have 5 or more Claude Code chats open. One is fixing a bug, one is writing tests, one is waiting for me to answer a question I didn't see. I kept switching terminal tabs to find out what was going on.

So I built Claude Board, a Mac app that puts all of them on one board. Each card is a real Claude Code chat. I can see what's running, what's waiting, and what's done, and I can answer from the board or from my phone.

A few things I added because I needed them myself:

- a diff of what Claude changed in each chat, with keep or undo per file
- a usage panel for the 5-hour and weekly limits
- repeating chats, like a daily check that runs every morning

It's free and open source (MIT). Mac with Apple Silicon only for now.

https://github.com/bouchinaseifeddine/claude-board

What would you add?

---

## 6. r/macapps — the Mac app (check the sub's self-promotion rules first; it may want a specific flair or format)

**Title:** Claude Board: a free, open-source Mac app to manage your Claude Code chats on a board

**Text:**

I made a Mac app for people who use Claude Code.

- Every Claude Code chat on one board, with columns you can drag cards between
- Menu bar icon and notifications when a chat needs you or finishes
- Review and undo what Claude changed, file by file
- Usage panel for your plan limits
- Same board on your phone through a QR code
- Light and dark theme, local voice input with whisper.cpp

Price: free, MIT license. Requires: Apple Silicon Mac and Claude Code. No account, no telemetry. It isn't notarised yet, so you allow it once in System Settings, or build it from source.

https://github.com/bouchinaseifeddine/claude-board

I built it, so feedback is very welcome.

---

## 7. r/vibecoding — one feature: review and undo

**Title:** The feature I use most in my Claude Code setup: one click to see and undo what it changed

**Text:**

When Claude Code works on its own for a while, the scary part is not knowing what it touched. I built a "Review changes" view into my board app for this.

For each chat you get the list of files Claude edited, with a diff against the last commit. For each file you can press Keep (it stages the file) or Undo (it restores the file; new files go to the Trash). So I can let Claude run, then go through its changes like a small code review.

It's part of Claude Board, a free open-source Mac app I built on top of Claude Code: https://github.com/bouchinaseifeddine/claude-board

How do you check what your agent changed before you commit?
