# bale-gate

Approval-gated, read-only access to [Bale](https://bale.ai) messenger chats for Claude Code.

Claude never gets the Bale session or your contact list. It gets one MCP tool, `bale_read_chat`, and every call needs **your approval with Touch ID** on the Mac:

1. Claude asks with an approximate name ("Ali from work", "vahid", «خانواده»), a look-back window in minutes and a reason.
2. bale-gate matches the name **locally** against your chats (Persian/Arabic letter variants, half-spaces, Finglish ↔ Persian script) and shows you the best matches.
3. A native macOS window shows Claude's hint, the reason and the window. You pick the right chat (or "none of these"), can shorten the window, and approve with Touch ID. Return / Esc means **deny**; no answer in 2 minutes means deny.
4. Only messages of that chat inside the approved window are returned, as text. One-time codes and card numbers are masked.
5. Every request is written to an audit log (chat, window, reason, decision; no message text).

## How it works

bale-gate keeps its own Chrome profile logged in to `web.bale.ai` (QR login once). On an approved request it opens the chat headless, scrolls back far enough, and reads the messages from the web client's local database (IndexedDB), which has exact timestamps. Nothing is ever sent.

Note: opening a chat in Bale web may mark its messages as seen.

## Requirements

macOS with Touch ID (or login password fallback), Google Chrome, Node.js 20+.
The package ships a prebuilt Apple-silicon approval helper; on Intel Macs run `npm run build:approve` (needs Xcode command line tools).

## Install

The package is published on GitHub Packages:

```bash
npm config set @boorghany:registry https://npm.pkg.github.com
npm install -g @boorghany/bale-gate
bale-gate login                                   # scan the QR code, wait for chats, close the window
claude mcp add -s user bale-gate -- bale-gate serve
```

## Data and settings

`bale-gate where` prints the data folder (default `~/Library/Application Support/bale-gate`, mode 700):

- `profile/`: the Chrome profile with the Bale session
- `config.json`: `maxMinutes` (default 1440), `maxMessages` (500), `approvalTimeoutSec` (120), `maxCandidates` (8)
- `logs/audit.jsonl`: one line per request

## Security model (read this)

The gate is enforced by the approval window and Touch ID. The Bale session lives in its own folder, but bale-gate runs as your macOS user, so a process with your shell rights could in principle read that folder directly. `bale-gate guard` closes those side paths for Claude Code: as a `PreToolUse` hook it denies any tool call (shell, file tools, browsers, web fetch) that mentions the data folder, the installed package, the approval helper or `bale.ai`. Add it to `~/.claude/settings.json`:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash|Read|Edit|Write|MultiEdit|Grep|Glob|NotebookEdit|WebFetch|WebSearch|mcp__.*",
        "hooks": [{ "type": "command", "command": "bale-gate guard" }]
      }
    ]
  }
}
```

With the guard on, Claude can no longer change bale-gate itself either; remove the hook yourself when you want Claude to work on it. For stronger isolation, keep the profile under a separate macOS user.

## License

MIT
