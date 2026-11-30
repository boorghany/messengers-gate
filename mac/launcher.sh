#!/bin/bash
# Messengers Gate.app main executable.
#   With arguments (serve | login bale|telegram|whatsapp|gmessages | where | guard): runs the CLI. Claude Code starts "serve".
#   Opened from Finder (no arguments): shows a small menu.
set -u
SELF="$(readlink -f "$0" 2>/dev/null || echo "$0")"
CONTENTS="$(cd "$(dirname "$SELF")/.." && pwd)"
CLI="$CONTENTS/Resources/app/bin/messengers-gate.js"
TITLE="Messengers Gate"

# Strip the legacy Finder process-serial-number argument.
[[ "${1:-}" == -psn_* ]] && shift

find_node() {
  for n in "${MESSENGERS_GATE_NODE:-}" /opt/homebrew/bin/node /usr/local/bin/node "$HOME/.volta/bin/node" "$(command -v node 2>/dev/null)"; do
    [[ -n "$n" && -x "$n" ]] || continue
    local major; major="$("$n" -p 'process.versions.node.split(".")[0]' 2>/dev/null)" || continue
    [[ "$major" -ge 20 ]] && { echo "$n"; return 0; }
  done
  return 1
}

alert() { osascript -e "display alert \"$TITLE\" message \"$1\"" >/dev/null 2>&1; }

NODE="$(find_node)" || {
  [[ $# -gt 0 ]] && echo "messengers-gate: Node.js 20 or newer is required" >&2
  alert "این برنامه به Node.js نسخه‌ی ۲۰ یا بالاتر نیاز دارد. ابتدا Node.js را نصب کنید."
  exit 1
}

if [[ $# -gt 0 ]]; then
  exec "$NODE" "$CLI" "$@"
fi

find_claude() {
  for c in /opt/homebrew/bin/claude /usr/local/bin/claude "$HOME/.local/bin/claude" "$HOME/.claude/local/claude" "$(command -v claude 2>/dev/null)"; do
    [[ -n "$c" && -x "$c" ]] && { echo "$c"; return 0; }
  done
  return 1
}

LOGIN="ورود به بله (اسکن QR)"
LOGIN_SMS="ورود به پیامک (Google Messages)"
LOGIN_TG="ورود به تلگرام (اسکن QR)"
LOGIN_WA="ورود به واتس‌اپ (اسکن QR)"
REGISTER="ثبت در Claude Code"
FOLDER="نمایش پوشه‌ی داده و لاگ"
CHOICE="$(osascript \
  -e "set r to choose from list {\"$LOGIN\", \"$LOGIN_TG\", \"$LOGIN_WA\", \"$LOGIN_SMS\", \"$REGISTER\", \"$FOLDER\"} with title \"$TITLE\" with prompt \"دسترسی کنترل‌شده‌ی Claude به پیام‌رسان‌ها. چه کاری انجام شود؟\" OK button name \"اجرا\" cancel button name \"بستن\"" \
  -e 'if r is false then return ""' -e 'return item 1 of r' 2>/dev/null)"

case "$CHOICE" in
  "$LOGIN")
    "$NODE" "$CLI" login bale >/dev/null 2>&1 \
      && alert "پنجره‌ی ورود بسته شد و نشست بله ذخیره شد." \
      || alert "ورود به بله با خطا روبه‌رو شد. اگر پنجره‌ی دیگری از این برنامه باز است، آن را ببندید و دوباره امتحان کنید."
    ;;
  "$LOGIN_TG")
    "$NODE" "$CLI" login telegram >/dev/null 2>&1 \
      && alert "پنجره‌ی ورود بسته شد و نشست تلگرام ذخیره شد." \
      || alert "ورود به تلگرام با خطا روبه‌رو شد. اگر پنجره‌ی دیگری از این برنامه باز است، آن را ببندید و دوباره امتحان کنید."
    ;;
  "$LOGIN_WA")
    "$NODE" "$CLI" login whatsapp >/dev/null 2>&1 \
      && alert "پنجره‌ی ورود بسته شد و نشست واتس‌اپ ذخیره شد." \
      || alert "ورود به واتس‌اپ با خطا روبه‌رو شد. اگر پنجره‌ی دیگری از این برنامه باز است، آن را ببندید و دوباره امتحان کنید."
    ;;
  "$LOGIN_SMS")
    alert "در پنجره‌ی Chrome با حساب Google وارد شوید یا QR را با گوشی اسکن کنید (Messages > Device pairing). وقتی فهرست گفتگوها آمد، با ⌘Q از Chrome خارج شوید."
    "$NODE" "$CLI" login gmessages >/dev/null 2>&1 \
      && alert "نشست پیامک ذخیره شد." \
      || alert "ورود به پیامک با خطا روبه‌رو شد. اگر پنجره‌ی دیگری از این برنامه باز است، آن را ببندید و دوباره امتحان کنید."
    ;;
  "$REGISTER")
    CLAUDE="$(find_claude)" || { alert "فرمان claude پیدا نشد. ابتدا Claude Code را نصب کنید."; exit 1; }
    "$CLAUDE" mcp remove -s user messengers-gate >/dev/null 2>&1
    if "$CLAUDE" mcp add -s user messengers-gate -- "$CONTENTS/MacOS/messengers-gate" serve >/dev/null 2>&1; then
      alert "سرور messengers-gate در Claude Code ثبت شد. در جلسه‌های جدید Claude Code در دسترس است."
    else
      alert "ثبت در Claude Code انجام نشد."
    fi
    ;;
  "$FOLDER")
    DATA="$("$NODE" -e 'import("'"$CONTENTS"'/Resources/app/src/paths.js").then(p=>{p.ensureDataDir();console.log(p.DATA_DIR)})')"
    open "$DATA"
    ;;
esac
exit 0
