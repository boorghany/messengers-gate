# messengers-gate

Approval-gated, read-only access to messenger chats for Claude Code. Supported today: [Bale](https://bale.ai) (`bale_read_chat`) and SMS/RCS through [Google Messages for web](https://messages.google.com/web) (`sms_read_chat`). More messengers may follow; each gets its own tool and its own session folder.

Claude never gets a messenger session or your contact list. It gets MCP tools such as `bale_read_chat`, and every call needs **your approval** in a window on the Mac:

1. Claude asks with an approximate name ("Ali from work", "vahid", «خانواده»), a look-back window in minutes and a reason.
2. messengers-gate matches the name **locally** against your chats (Persian/Arabic letter variants, half-spaces, Finglish ↔ Persian script) and shows you the best matches.
3. A short native macOS window shows Claude's reason, the best-matching chat and the time window. You can pick another match (or "none"), shorten the window, and click Approve. If Claude also asked for photos, a checkbox (on by default) decides whether the photos in that window are sent too. Return / Esc means **deny**; no answer in 2 minutes means deny.
4. Only messages of that chat inside the approved window are returned, as text. One-time codes and card numbers are masked. Photos are returned as images only when you left the photos box ticked (newest `maxPhotos`); they are not masked.
5. Every request is written to an audit log (chat, window, reason, decision; no message text).

## How it works

For Bale, messengers-gate keeps its own Chrome profile logged in to `web.bale.ai` (QR login once). On an approved request it opens the chat headless, scrolls back far enough, and reads the messages from the web client's local database (IndexedDB), which has exact timestamps. Approved photos are taken from the web client's own photo cache (shown messages download into it; if a photo cannot be loaded, its small built-in thumbnail is sent and marked as such). Nothing is ever sent to the chat.

For SMS, messengers-gate keeps a separate Chrome profile paired with Google Messages for web. The pairing window is a plain Chrome window (Google refuses sign-in in automated browsers); reads run headless on the same profile using the macOS keychain. Google Messages encrypts its local storage, so the gate reads the opened conversation from the page itself; every message carries its exact date and time. Only the most recent conversations (newest first, up to `smsMaxConversations`) are searched for the name, and loading stops early once a near-exact match appears. One-time codes and card numbers are masked in every reply.

Note: opening a chat in Bale web may mark its messages as seen. Google Messages for web is active in one browser tab per account: a read takes over from another open Messages for web tab.

## Requirements

macOS 13+, Google Chrome, Node.js 20+.
Building the DMG needs Xcode command line tools.

## Install

1. Open `MessengersGate-<version>.dmg` and drag **Messengers Gate** to Applications.
2. Open the app and choose **ورود به بله (اسکن QR)**: scan the QR code in the Chrome window, wait for your chats, close the window.
3. For SMS, choose **ورود به پیامک (Google Messages)**: sign in with Google or scan the QR code with the phone (Messages > Device pairing), wait for the conversations, then quit that Chrome with ⌘Q.
4. Open the app again and choose **ثبت در Claude Code** (or run `claude mcp add -s user messengers-gate -- "/Applications/Messengers Gate.app/Contents/MacOS/messengers-gate" serve`).

The app's executable is also the command-line tool: `"/Applications/Messengers Gate.app/Contents/MacOS/messengers-gate" where|login bale|login gmessages|serve|guard`. It needs Node.js 20+ installed.

## Build the DMG

```bash
npm install
npm run build:dmg        # -> build/MessengersGate-<version>.dmg (ad-hoc signed, not notarized)
```

## Data and settings

`messengers-gate where` prints the data folder (default `~/Library/Application Support/messengers-gate`, mode 700):

- `bale/profile/`: the Chrome profile with the Bale session
- `gmessages/profile/`: the Chrome profile paired with Google Messages for web
- `config.json`: `maxMinutes` (default 1440), `maxMessages` (500), `approvalTimeoutSec` (120), `maxCandidates` (8), `maxPhotos` (10), `smsMaxConversations` (400)
- `logs/audit.jsonl`: one line per request

## Security model (read this)

The gate is enforced by the approval window. Each messenger session lives in its own folder, but messengers-gate runs as your macOS user, so a process with your shell rights could in principle read that folder directly. `messengers-gate guard` (optional) closes those side paths for Claude Code: as a `PreToolUse` hook it denies any tool call (shell, file tools, browsers, web fetch) that mentions the data folder, the installed package, the approval helper, `bale.ai` or `messages.google.com`. Add it to `~/.claude/settings.json`:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash|Read|Edit|Write|MultiEdit|Grep|Glob|NotebookEdit|WebFetch|WebSearch|mcp__.*",
        "hooks": [{ "type": "command", "command": "\"/Applications/Messengers Gate.app/Contents/MacOS/messengers-gate\" guard" }]
      }
    ]
  }
}
```

With the guard on, Claude can no longer change messengers-gate itself either; remove the hook yourself when you want Claude to work on it. For stronger isolation, keep the profile under a separate macOS user.

## License

MIT
