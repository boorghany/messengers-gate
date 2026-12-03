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
  # The bundled runtime first; a system Node.js 20+ only as a fallback (e.g. a build without it).
  for n in "${MESSENGERS_GATE_NODE:-}" "$CONTENTS/Resources/node/node" /opt/homebrew/bin/node /usr/local/bin/node "$HOME/.volta/bin/node" "$(command -v node 2>/dev/null)"; do
    [[ -n "$n" && -x "$n" ]] || continue
    local major; major="$("$n" -p 'process.versions.node.split(".")[0]' 2>/dev/null)" || continue
    [[ "$major" -ge 20 ]] && { echo "$n"; return 0; }
  done
  return 1
}

alert() { osascript -e "display alert \"$TITLE\" message \"$1\"" >/dev/null 2>&1; }

NODE="$(find_node)" || {
  [[ $# -gt 0 ]] && echo "messengers-gate: Node.js 20 or newer is required" >&2
  alert "محیط اجرای داخلی برنامه پیدا نشد. لطفاً برنامه را دوباره از DMG نصب کنید."
  exit 1
}

if [[ $# -gt 0 ]]; then
  exec "$NODE" "$CLI" "$@"
fi

# Opened from Finder: make sure Chrome is there and the gate is registered with Claude Code.
if [[ ! -d "/Applications/Google Chrome.app" && ! -d "$HOME/Applications/Google Chrome.app" ]]; then
  alert "این برنامه برای باز کردن پیام‌رسان‌ها به Google Chrome نیاز دارد. صفحه‌ی دانلود Chrome باز می‌شود؛ پس از نصب، برنامه را دوباره باز کنید."
  open "https://www.google.com/chrome/"
  exit 0
fi
REG="$("$NODE" "$CLI" register --if-missing 2>/dev/null)"
case "$REG" in
  registered) alert "Messengers Gate در Claude Code ثبت شد. جلسه‌های تازه‌ی Claude Code ابزارهای آن را دارند. حالا از فهرست بعدی وارد پیام‌رسان‌هایتان شوید؛ اگر وارد نشده باشید، هنگام اولین درخواست Claude هم پنجره‌ی ورود خودکار باز می‌شود." ;;
  failed*) alert "ثبت خودکار در Claude Code انجام نشد. از فهرست بعدی «ثبت در Claude Code» را امتحان کنید." ;;
esac

LOGIN="ورود به بله (اسکن QR)"
LOGIN_SMS="ورود به پیامک (Google Messages)"
LOGIN_TG="ورود به تلگرام (اسکن QR)"
LOGIN_WA="ورود به واتس‌اپ (اسکن QR)"
PERMS="اجازه‌های دائمی ارسال (مشاهده و لغو)"
REGISTER="ثبت در Claude Code"
FOLDER="نمایش پوشه‌ی داده و لاگ"
CHOICE="$(osascript \
  -e "set r to choose from list {\"$LOGIN\", \"$LOGIN_TG\", \"$LOGIN_WA\", \"$LOGIN_SMS\", \"$PERMS\", \"$REGISTER\", \"$FOLDER\"} with title \"$TITLE\" with prompt \"دسترسی کنترل‌شده‌ی Claude به پیام‌رسان‌ها. چه کاری انجام شود؟\" OK button name \"اجرا\" cancel button name \"بستن\"" \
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
  "$PERMS")
    LIST="$("$NODE" "$CLI" permissions 2>/dev/null)"
    if [[ -z "$LIST" ]]; then
      alert "هیچ اجازه‌ی دائمی ارسالی ثبت نشده است. همه‌ی ارسال‌ها با پنجره‌ی تأیید انجام می‌شوند."
    else
      ALL="لغو همه‌ی اجازه‌ها"
      # One item per permission: "[id] description"; the chosen ids are revoked.
      ITEMS=()
      while IFS=$'\t' read -r id desc; do ITEMS+=("[$id] $desc"); done <<< "$LIST"
      ITEMS+=("$ALL")
      PROMPT="این ارسال‌ها بدون پنجره‌ی تأیید انجام می‌شوند. اجازه‌هایی را که می‌خواهید لغو کنید انتخاب کنید:"
      PICKED="$(osascript -e 'on run argv' \
        -e 'set r to choose from list (items 2 thru -1 of argv) with title "Messengers Gate" with prompt (item 1 of argv) OK button name "لغو اجازه" cancel button name "بستن" with multiple selections allowed' \
        -e 'if r is false then return ""' \
        -e 'set text item delimiters of AppleScript to linefeed' \
        -e 'return r as text' \
        -e 'end run' "$PROMPT" "${ITEMS[@]}" 2>/dev/null)"
      if [[ -n "$PICKED" ]]; then
        if grep -qxF "$ALL" <<< "$PICKED"; then IDS=(all); else IDS=($(grep -oE '^\[[0-9a-f]{8}\]' <<< "$PICKED" | tr -d '[]')); fi
        "$NODE" "$CLI" revoke "${IDS[@]}" >/dev/null 2>&1 \
          && alert "اجازه‌های انتخاب‌شده لغو شد. از این پس این ارسال‌ها دوباره با پنجره‌ی تأیید انجام می‌شوند." \
          || alert "لغو اجازه انجام نشد."
      fi
    fi
    ;;
  "$REGISTER")
    case "$("$NODE" "$CLI" register 2>/dev/null)" in
      registered) alert "سرور messengers-gate در Claude Code ثبت شد. در جلسه‌های جدید Claude Code در دسترس است." ;;
      *) alert "ثبت در Claude Code انجام نشد. Claude Code را نصب کنید و دوباره امتحان کنید." ;;
    esac
    ;;
  "$FOLDER")
    DATA="$("$NODE" -e 'import("'"$CONTENTS"'/Resources/app/src/paths.js").then(p=>{p.ensureDataDir();console.log(p.DATA_DIR)})')"
    open "$DATA"
    ;;
esac
exit 0
