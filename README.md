# messengers-gate

Approval-gated, read-only access to messenger chats for Claude Code. Supported today: [Bale](https://bale.ai). More messengers (and web SMS) are planned; each gets its own tool and its own session folder.

Claude never gets a messenger session or your contact list. It gets MCP tools such as `bale_read_chat`, and every call needs **your approval with Touch ID** on the Mac:

1. Claude asks with an approximate name ("Ali from work", "vahid", «خانواده»), a look-back window in minutes and a reason.
2. messengers-gate matches the name **locally** against your chats (Persian/Arabic letter variants, half-spaces, Finglish ↔ Persian script) and shows you the best matches.
3. A native macOS window shows Claude's hint, the reason and the window. You pick the right chat (or "none of these"), can shorten the window, and approve with Touch ID. Return / Esc means **deny**; no answer in 2 minutes means deny.
4. Only messages of that chat inside the approved window are returned, as text. One-time codes and card numbers are masked.
5. Every request is written to an audit log (chat, window, reason, decision; no message text).

## How it works

For Bale, messengers-gate keeps its own Chrome profile logged in to `web.bale.ai` (QR login once). On an approved request it opens the chat headless, scrolls back far enough, and reads the messages from the web client's local database (IndexedDB), which has exact timestamps. Nothing is ever sent.

Note: opening a chat in Bale web may mark its messages as seen.

## Requirements

macOS with Touch ID (or login password fallback), Google Chrome, Node.js 20+.
The package ships a prebuilt Apple-silicon approval helper; on Intel Macs run `npm run build:approve` (needs Xcode command line tools).

## Install (local, from source)

```bash
git clone <this repo> messengers-gate && cd messengers-gate
npm install && npm pack                 # builds the Touch ID approval helper
npm install -g ./messengers-gate-*.tgz
messengers-gate login bale              # scan the QR code, wait for chats, close the window
claude mcp add -s user messengers-gate -- messengers-gate serve
```

## Data and settings

`messengers-gate where` prints the data folder (default `~/Library/Application Support/messengers-gate`, mode 700):

- `bale/profile/`: the Chrome profile with the Bale session
- `config.json`: `maxMinutes` (default 1440), `maxMessages` (500), `approvalTimeoutSec` (120), `maxCandidates` (8)
- `logs/audit.jsonl`: one line per request

## Security model (read this)

The gate is enforced by the approval window and Touch ID. Each messenger session lives in its own folder, but messengers-gate runs as your macOS user, so a process with your shell rights could in principle read that folder directly. `messengers-gate guard` (optional) closes those side paths for Claude Code: as a `PreToolUse` hook it denies any tool call (shell, file tools, browsers, web fetch) that mentions the data folder, the installed package, the approval helper or `bale.ai`. Add it to `~/.claude/settings.json`:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash|Read|Edit|Write|MultiEdit|Grep|Glob|NotebookEdit|WebFetch|WebSearch|mcp__.*",
        "hooks": [{ "type": "command", "command": "messengers-gate guard" }]
      }
    ]
  }
}
```

With the guard on, Claude can no longer change messengers-gate itself either; remove the hook yourself when you want Claude to work on it. For stronger isolation, keep the profile under a separate macOS user.

## License

MIT
