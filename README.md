# messengers-gate

Approval-gated access to messenger chats for Claude Code: reading, drafts and sending, each request approved by you. Supported today: [Bale](https://bale.ai) (`bale_read_chat`), [Telegram](https://web.telegram.org) (`telegram_read_chat`), [WhatsApp](https://web.whatsapp.com) (`whatsapp_read_chat`) and SMS/RCS through [Google Messages for web](https://messages.google.com/web) (`sms_read_chat`). More messengers may follow; each gets its own tool and its own session folder.

Writing, also approval-gated, one approval per action:

| Tool | What it does | Messengers |
|---|---|---|
| `message_draft` | puts the text in a chat's compose box as an unsent draft | Telegram |
| `message_read_draft` | reads the draft saved in a chat | Telegram |
| `message_send` | sends one message | Telegram, Bale, WhatsApp, SMS (existing conversations; sent by the phone and charged as usual) |
| `message_send_file` | sends one file or photo from the Mac, with an optional caption | Telegram, Bale, WhatsApp |
| `message_send_files` | sends 2 to `maxBatchFiles` files to one chat, in order, after **one** approval | Telegram, Bale, WhatsApp |

For drafts and sending the approval window shows the chosen chat and the exact text, read-only; the gate types exactly that text, checks the compose box matches it before sending, and confirms the sent message in the chat. The Bale and Google Messages web clients keep no drafts between sessions, and WhatsApp Web keeps them only in the gate's own hidden browser (not on the phone), so these support sending only. SMS conversations with a sender ID (banks, services) cannot be replied to.

**Standing permissions ("from now on, don't ask").** Every send window has a box «از این به بعد ارسال … را بدون پرسیدن انجام بده» with a choice: *only this chat*, or *any chat of this messenger*. Ticked, the send goes out and later sends of the same kind (messages, or files: single and batch) skip the window; you get a macOS notification for each one instead, and the audit log records it as `auto-approved` with the permission's id. Limits, so a fuzzy name never reaches the wrong person: a *this chat* permission applies only when that chat (same id and name) is the best match for the name Claude gives; an *any chat* permission only when exactly one chat's name matches exactly. Anything else still opens the window. Permissions are kept in `grants.json` and read on every request, so revoking takes effect at once: open the app → «اجازه‌های دائمی ارسال (مشاهده و لغو)» and pick the ones to revoke (or «لغو همه‌ی اجازه‌ها»), or use `messengers-gate permissions` / `messengers-gate revoke <id…|all>`. Reading and drafts always need the window.

For files, the gate first copies the file into a private snapshot (`tmp/` in the data folder, deleted afterwards) and computes its SHA-256. The approval window shows the recipient, the file name, its real path (symlinks resolved), size, the start of the SHA-256, a preview for photos, and the caption, all read-only; only that snapshot is uploaded, so changing or swapping the original after the window opened has no effect. Images and videos are sent as media, anything else as a document (`as: "document"` sends media uncompressed). Files over `maxFileMB` and files under credential, keychain, browser or messenger-session folders (and any `blockedPaths`) are refused before you are asked. Bale does not allow APK files (in Bale web the upload stays pending and never reaches the recipient), so `.apk` files for Bale are refused too; send those on Telegram or WhatsApp. The gate confirms the finished upload in the chat.

For several files to the same chat (for example the parts of a split recording), `message_send_files` asks once: every file is checked and snapshotted first (if any one is refused, nothing is sent and you are not asked), and the window shows the recipient and a numbered, read-only list of the files in sending order, each with its name, size, real path, the start of its SHA-256 and its caption, plus the total size. After one click the files go one by one; sending stops at the first upload that fails or cannot be confirmed, and Claude is told which files were sent.

Claude never gets a messenger session or your contact list. It gets MCP tools such as `bale_read_chat` and `message_send`, and every call needs **your approval** in a window on the Mac:

1. Claude asks with an approximate name ("Ali from work", "vahid", «خانواده»), a look-back window in minutes and a reason.
2. messengers-gate matches the name **locally** against your chats (Persian/Arabic letter variants, half-spaces, Finglish ↔ Persian script) and shows you the best matches.
3. A short native macOS window shows Claude's reason, the best-matching chat and the time window. You can pick another match (or "none"), shorten or lengthen the window (up to `maxMinutes`), and click Approve. If Claude also asked for photos, a checkbox (on by default) decides whether the photos in that window are sent too. The approve button is blue but needs a mouse click (Return does nothing); Esc means **deny**; no answer in 2 minutes means deny.
4. Only messages of that chat inside the approved window are returned, as text. One-time codes and card numbers are masked. Photos are returned as images only when you left the photos box ticked (newest `maxPhotos`); they are not masked.
5. Every request is written to an audit log (chat, window, reason, decision; no message text).

## How it works

For Bale, messengers-gate keeps its own Chrome profile logged in to `web.bale.ai` (QR login once). On an approved request it opens the chat headless, scrolls back far enough, and reads the messages from the web client's local database (IndexedDB), which has exact timestamps. Approved photos are taken from the web client's own photo cache (shown messages download into it; if a photo cannot be loaded, its small built-in thumbnail is sent and marked as such). Reading never sends anything; messages are sent only by `message_send`, after their own approval.

For Telegram, messengers-gate keeps its own Chrome profile logged in to Telegram Web (version K, QR login once). The chat list, names and drafts come from the web client's local database; messages are read from the opened chat, where each one carries its exact time and sender.

For WhatsApp, messengers-gate keeps its own Chrome profile linked to WhatsApp Web (QR once, as a linked device). Chats, contacts and group names come from the web client's local database; messages are read from the opened chat, with minute precision (WhatsApp shows no seconds). Media without a caption are not listed. "Message yourself" is always available as a safe target.

For SMS, messengers-gate keeps a separate Chrome profile paired with Google Messages for web. The pairing window is a plain Chrome window (Google refuses sign-in in automated browsers); reads run headless on the same profile using the macOS keychain. Google Messages encrypts its local storage, so the gate reads the opened conversation from the page itself; every message carries its exact date and time. Only the most recent conversations (newest first, up to `smsMaxConversations`) are searched for the name, and loading stops early once a near-exact match appears. One-time codes and card numbers are masked in every reply.

Note: opening a chat in Bale web may mark its messages as seen. Google Messages for web is active in one browser tab per account: a read takes over from another open Messages for web tab.

## Requirements

macOS 13+ and Google Chrome (Node.js is bundled in the app). Running from source needs Node.js 20+.
Building the DMG needs Xcode command line tools.

## Install

You need macOS 13+ and [Google Chrome](https://www.google.com/chrome/). Node.js is **not** needed: the app carries its own runtime (Node.js 24 LTS).

1. Open `MessengersGate-<version>.dmg` and drag **Messengers Gate** to Applications.
2. Open the app. The DMG is not notarized, so the first time macOS refuses: open **System Settings › Privacy & Security** and click **Open Anyway** (or right-click the app › Open).
3. On first open the app registers itself with Claude Code (through the `claude` command when installed, otherwise by adding its entry to `~/.claude.json`, keeping a backup). New Claude Code sessions then have the tools. If Chrome is missing, the app says so and opens its download page.
4. Log in to the messengers you want, from the app's menu (**ورود به بله / تلگرام / واتس‌اپ / پیامک**). You can also skip this: the first time Claude asks for a messenger you are not logged in to, the gate opens its login window by itself and tells Claude what you need to do (scan the QR code, then close the window).

The app's executable is also the command-line tool: `"/Applications/Messengers Gate.app/Contents/MacOS/messengers-gate" where|register|login bale|login telegram|login whatsapp|login gmessages|serve|guard`.

## Build the DMG

```bash
npm install
npm run build:dmg        # -> build/MessengersGate-<version>.dmg (ad-hoc signed, not notarized)
```

## Data and settings

`messengers-gate where` prints the data folder (default `~/Library/Application Support/messengers-gate`, mode 700):

- `bale/profile/`: the Chrome profile with the Bale session
- `telegram/profile/`: the Chrome profile with the Telegram Web session
- `whatsapp/profile/`: the Chrome profile linked to WhatsApp Web
- `gmessages/profile/`: the Chrome profile paired with Google Messages for web
- `config.json`: `maxMinutes` (default 525600, one year; the approval window offers up to this, from minutes to 1, 3, 6, 9 months and a year), `maxMessages` (500), `approvalTimeoutSec` (120), `maxCandidates` (8), `maxPhotos` (10), `smsMaxConversations` (400), `maxFileMB` (200), `maxBatchFiles` (20), `blockedPaths` (`[]`; extra folders, `~/` allowed, whose files are never sent)
- `grants.json`: standing send permissions (only the approval window adds them; see above)
- `logs/audit.jsonl`: one line per request (chat, window, reason, decision; for drafts and sends the text length, never the text)

## Security model (read this)

The gate is enforced by the approval window. Each messenger session lives in its own folder, but messengers-gate runs as your macOS user, so a process with your shell rights could in principle read that folder directly. `messengers-gate guard` (optional) closes those side paths for Claude Code: as a `PreToolUse` hook it denies any tool call (shell, file tools, browsers, web fetch) that mentions the data folder, the installed package, the approval helper, `bale.ai`, `web.telegram.org`, `web.whatsapp.com` or `messages.google.com`. Add it to `~/.claude/settings.json`:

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
