// Development aid: dumps the DOM structure of web.bale.ai with all message
// content masked (letters -> x, digits -> 9) so selectors can be found
// without anyone reading real chats. Times (hh:mm) and date words are kept.
// Usage: node src/devdump.js [chatIndex]   (chatIndex = position in chat list, 0-based)
import { openBale } from '../src/bale/browser.js';

const chatIndex = process.argv[2] !== undefined ? Number(process.argv[2]) : null;
const { context, page } = await openBale({ headless: true });
await page.waitForTimeout(8000);

const dump = await page.evaluate(async (chatIndex) => {
  const KEEP = /^(امروز|دیروز|فروردین|اردیبهشت|خرداد|تیر|مرداد|شهریور|مهر|آبان|آذر|دی|بهمن|اسفند|شنبه|یکشنبه|دوشنبه|سه‌شنبه|چهارشنبه|پنجشنبه|جمعه|today|yesterday)$/i;
  const TIME = /^[0-9۰-۹]{1,2}:[0-9۰-۹]{2}$/;
  const mask = (s) => s.split(/(\s+)/).map((w) => {
    if (!w.trim() || KEEP.test(w) || TIME.test(w)) return w;
    return w.replace(/[0-9۰-۹]/g, '9').replace(/[\p{L}\p{M}]/gu, 'x');
  }).join('');

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let note = '';
  if (chatIndex !== null) {
    // Click the n-th clickable row that looks like a chat-list entry (best effort).
    const rows = [...document.querySelectorAll('[role="listitem"], [role="option"], a[href], li')]
      .filter((el) => el.getBoundingClientRect().left < 450 && el.getBoundingClientRect().height > 40);
    note = `chat-like rows found: ${rows.length}`;
    if (rows[chatIndex]) { rows[chatIndex].click(); await sleep(5000); }
  }

  const out = [];
  const walk = (el, depth) => {
    if (depth > 40 || out.length > 6000) return;
    const tag = el.tagName.toLowerCase();
    if (['script', 'style', 'svg', 'path', 'noscript', 'link', 'meta'].includes(tag)) return;
    const attrs = [];
    for (const a of el.attributes) {
      if (a.name === 'style' || a.name === 'src' || a.name === 'href' && a.value.length > 60) continue;
      let v = a.value;
      if (['aria-label', 'title', 'alt', 'placeholder', 'value'].includes(a.name)) v = mask(v);
      if (a.name.startsWith('data-') && v.length > 80) v = v.slice(0, 80) + '…';
      attrs.push(`${a.name}="${v}"`);
    }
    const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).filter(Boolean).join(' ');
    const r = el.getBoundingClientRect();
    const box = r.width ? ` @${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}` : '';
    out.push(`${'  '.repeat(depth)}<${tag} ${attrs.join(' ')}>${box}${own ? '  "' + mask(own).slice(0, 80) + '"' : ''}`);
    for (const c of el.children) walk(c, depth + 1);
    if (el.shadowRoot) for (const c of el.shadowRoot.children) walk(c, depth + 1);
  };
  walk(document.body, 0);
  return { url: location.href, title: mask(document.title), note, lines: out };
}, chatIndex);

console.log(`URL: ${dump.url}\nTITLE: ${dump.title}\n${dump.note}\n` + dump.lines.join('\n'));
await context.close();
