// Reads SMS/RCS conversations from Google Messages for web inside the dedicated,
// logged-in Chrome profile. Read-only: never sends anything. Its local storage is
// encrypted, so everything comes from the rendered page.
//
// Layout found in messages.google.com (2026-11):
//   list:    mws-conversation-list-item > a[data-e2e-conversation][href=/web/conversations/<id>]
//            [data-e2e-conversation-name], .profile-name
//   thread:  mws-message-wrapper[msg-id][is-outgoing] inside the scroller mws-bottom-anchored;
//            parts mws-message-part-router > mws-<kind>-message-part; text in .text-msg-content;
//            each part's aria-label ends with "... on <Month D, YYYY> at <h:mm AM|PM>."
//            and incoming ones start with "<sender> said: ".
import { openGMessages, GM_URL } from './browser.js';
import { loginNeeded } from '../browser.js';

const LIST_ITEM = 'mws-conversation-list-item';

// Messages for web is active in one tab per account. Right after another session (or our own
// previous read) it shows a "Use here" dialog, sometimes seconds after load; take over then.
async function waitFor(page, selector, timeout) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await page.$(selector)) return true;
    const useHere = page.getByRole('button', { name: /^use here$/i });
    if (await useHere.isVisible().catch(() => false)) await useHere.click().catch(() => {});
    await page.waitForTimeout(500);
  }
  return false;
}

export async function withGMessages(fn) {
  const { context, page } = await openGMessages({ headless: true });
  try {
    if (!(await waitFor(page, LIST_ITEM, 45000))) {
      if (!/\/welcome|\/authentication|accounts\.google/.test(page.url())) {
        throw new Error('Google Messages web did not show the conversation list (is the phone online?).');
      }
      await context.close().catch(() => {});
      throw loginNeeded('gmessages', 'SMS (Google Messages)');
    }
    return await fn(page);
  } finally {
    await context.close().catch(() => {});
  }
}

const readRows = (page) => page.evaluate((sel) => [...document.querySelectorAll(sel)].map((it) => {
  const a = it.querySelector('a[data-e2e-conversation], a');
  const href = a?.getAttribute('href') ?? '';
  const name = it.querySelector('[data-e2e-conversation-name]')?.textContent.trim() ?? '';
  const profile = it.querySelector('.profile-name')?.textContent.trim() ?? '';
  return { key: href.split('/conversations/')[1]?.split(/[?#]/)[0] ?? '', name, profile };
}), LIST_ITEM);

const toChats = (rows) => rows.filter((r) => r.key && r.name).map((r, i) => ({
  key: r.key,
  kind: 'conversation',
  title: r.profile && r.profile !== r.name ? `${r.name} (${r.profile})` : r.name,
  names: [r.name, ...(r.profile ? [r.profile] : []), ...(/\d/.test(r.name) ? [r.name.replace(/[^\d+]/g, '')] : [])],
  date: rows.length - i,   // rank, newest highest (the list is newest first)
}));

/**
 * Conversations as {key, kind, title, names[], date}. The list shows 25 at first; scrolling
 * and the "Load more conversations" button add more. Loading stops at `max`, when nothing new
 * arrives, or as soon as enough(chats) is true (e.g. a strong name match among recent ones).
 */
export async function listChats(page, { max = 400, enough = () => false } = {}) {
  let last = -1;
  for (let stall = 0, i = 0; i < 80 && stall < 3; i++) {
    const n = await page.$$eval(LIST_ITEM, (x) => x.length);
    if (n !== last) {
      if (n >= max || enough(toChats(await readRows(page)))) break;
      stall = 0;
    } else stall++;
    last = n;
    await page.evaluate((sel) => {
      const items = document.querySelectorAll(sel);
      items[items.length - 1]?.scrollIntoView({ block: 'end' });
      [...document.querySelectorAll('nav.conversation-list button')].find((b) => /load more/i.test(b.textContent))?.click();
    }, LIST_ITEM);
    await page.waitForTimeout(1200);
  }
  return toChats(await readRows(page)).slice(0, max);
}

const PARSE = () => {
  const STAMP = / on ([A-Za-z]+ \d{1,2}, \d{4}) at (\d{1,2}:\d{2}\s*[AP]M)\.?\s*$/;
  const out = [];
  let lastTime = null;
  for (const w of document.querySelectorAll('mws-message-wrapper')) {
    const outgoing = w.getAttribute('is-outgoing') === 'true';
    let time = null, sender = null;
    const parts = [];
    for (const p of w.querySelectorAll('mws-message-part-router > *')) {
      const tag = p.tagName.toLowerCase();
      const label = p.getAttribute('aria-label') ?? '';
      const m = label.match(STAMP);
      if (m && time == null) time = Date.parse(`${m[1]} ${m[2]}`) || null;
      const s = label.match(/^(.{1,80}?) said: /);
      if (s && !sender) sender = s[1];
      if (tag === 'mws-text-message-part') {
        const t = p.querySelector('.text-msg-content');
        parts.push(((t?.innerText || t?.textContent) ?? '').trim());
      } else {
        parts.push(`[${tag.replace(/^mws-/, '').replace(/-message-part$|-part$/, '')}]`);
      }
    }
    const text = parts.filter(Boolean).join(' ');
    if (!text) continue;
    if (time == null) time = lastTime; else lastTime = time;
    out.push({ id: w.getAttribute('msg-id'), outgoing, sender, time, text });
  }
  return out;
};

/** Messages of one conversation newer than `since`, oldest first, as {time: Date, sender, text}. */
export async function readChat(page, key, title, since, maxMessages) {
  await page.goto(`${GM_URL}/${encodeURIComponent(key)}`, { waitUntil: 'domcontentloaded' });
  const any = await waitFor(page, 'mws-message-wrapper', 30000);
  if (!any) return { messages: [], reachedCutoff: true };
  await page.waitForTimeout(1500);

  let msgs = await page.evaluate(PARSE);
  let reachedCutoff = false;
  for (let stall = 0, i = 0; i < 80; i++) {
    const oldest = msgs.find((m) => m.time != null)?.time;
    if ((oldest != null && oldest <= since.getTime()) || msgs.length >= maxMessages * 2) { reachedCutoff = true; break; }
    if (stall >= 4) break;
    await page.evaluate(() => {
      const sc = document.querySelector('mws-bottom-anchored') ?? document.querySelector('mws-message-wrapper')?.parentElement;
      if (sc) sc.scrollTop = 0;
      document.querySelector('mws-message-wrapper')?.scrollIntoView({ block: 'start' });
    });
    await page.waitForTimeout(1500);
    const next = await page.evaluate(PARSE);
    stall = next.length === msgs.length ? stall + 1 : 0;
    msgs = next;
  }
  if (msgs.length && msgs.every((m) => m.time == null)) {
    throw new Error('Could not read message times (the Google Messages page format may have changed).');
  }
  return {
    reachedCutoff,
    messages: msgs.filter((m) => m.time != null).map((m) => ({
      time: new Date(m.time),
      sender: m.outgoing ? 'me' : (m.sender ?? title),
      text: m.text,
    })),
  };
}

// ---------------------------------------------------------------- sending
//   compose: [data-e2e-message-input-box] (contenteditable); send: button[data-e2e-send-text-button]
//   (disabled while empty). Sender-ID conversations (banks, services) have no compose box.
const INPUT = '[data-e2e-message-input-box]';

async function openConversation(page, key) {
  await page.goto(`${GM_URL}/${encodeURIComponent(key)}`, { waitUntil: 'domcontentloaded' });
  if (!(await waitFor(page, `${INPUT}, mws-message-wrapper`, 30000))) throw new Error('Could not open that conversation.');
  await page.waitForTimeout(1500);
  if (!(await page.$(INPUT))) throw new Error('This conversation cannot receive replies (for example a bank or service sender ID).');
}

const composerText = (page) => page.$eval(INPUT, (e) => (e.innerText ?? e.value ?? '').replace(/ /g, ' ').trim());

/** Types `text` into the compose box (line breaks as Shift+Enter) and checks it matches exactly. */
export async function prepareMessage(page, chat, text) {
  await openConversation(page, chat.key);
  const box = page.locator(INPUT).first();
  await box.click();
  await page.keyboard.press('Meta+A');
  await page.keyboard.press('Backspace');
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (i) await page.keyboard.press('Shift+Enter');
    if (lines[i]) await page.keyboard.insertText(lines[i]);
  }
  await page.waitForTimeout(500);
  if ((await composerText(page)) !== text.trim()) {
    throw new Error('The text in the compose box does not match the approved text; nothing was sent.');
  }
}

export async function clearComposer(page) {
  await page.locator(INPUT).first().click();
  await page.keyboard.press('Meta+A');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(800);
  return (await composerText(page)) === '';
}

/** Sends exactly `text` and confirms a new outgoing message with that text in the thread. */
export async function sendMessage(page, chat, text) {
  await prepareMessage(page, chat, text);
  const before = await page.$$eval('mws-message-wrapper[is-outgoing="true"]', (ws) => ws.map((w) => w.getAttribute('msg-id')));
  const send = page.locator('button[data-e2e-send-text-button]:not([disabled]) >> visible=true').first();
  await send.click({ timeout: 10000 });
  const ok = await page.waitForFunction(({ before, text }) => [...document.querySelectorAll('mws-message-wrapper[is-outgoing="true"]')]
    .some((w) => !before.includes(w.getAttribute('msg-id'))
      && ((w.querySelector('.text-msg-content')?.innerText ?? '').trim() === text.trim())),
  { before, text }, { timeout: 20000 }).then(() => true, () => false);
  // Give the phone time to pick the message up before the browser closes.
  await page.waitForTimeout(4000);
  const failed = await page.evaluate(() => !!document.querySelector('mws-message-wrapper[is-outgoing="true"]:last-of-type [data-e2e-message-status*="fail" i], mws-message-wrapper[is-outgoing="true"]:last-of-type .msg-failed'));
  return { sent: ok && !failed };
}
