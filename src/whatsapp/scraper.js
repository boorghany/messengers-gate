// WhatsApp Web inside the dedicated, linked Chrome profile.
//
// Layout found in web.whatsapp.com (2026-11):
//   IndexedDB model-storage: chat {id (<n>@c.us | <n>@lid | <n>@g.us | <n>@newsletter), t (unix s), name, archive},
//     contact {id, name, shortName, pushname?, phoneNumber}, group-metadata {id, subject}.
//     Only a small message cache lives there, so messages are read from the opened chat.
//   chat list: #pane-side [role=row] with span[title]; a chat opens via /send?phone=<number>
//     (individual chats) or Telegram-style through the search box.
import { openWhatsApp, WA_URL } from './browser.js';
import { looksLoggedOut, loginNeeded } from '../browser.js';

export async function withWhatsApp(fn) {
  const { context, page } = await openWhatsApp({ headless: true });
  try {
    const ready = await page.waitForSelector('#pane-side', { timeout: 60000 }).then(() => true, () => false);
    if (!ready) {
      if (!(await looksLoggedOut(page, 'whatsapp'))) throw new Error('WhatsApp Web did not show the chat list (is the phone online?). Try again shortly.');
      await context.close().catch(() => {});
      throw loginNeeded('whatsapp', 'WhatsApp');
    }
    await page.waitForTimeout(2000);
    return await fn(page);
  } finally {
    await context.close().catch(() => {});
  }
}

/** Chats as {key (chat id), kind, title, names[], phone, date}. */
export async function listChats(page) {
  return page.evaluate(async () => {
    const db = await new Promise((res, rej) => { const q = indexedDB.open('model-storage'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
    const all = (s) => db.objectStoreNames.contains(s)
      ? new Promise((res) => { const r = db.transaction(s).objectStore(s).getAll(); r.onsuccess = () => res(r.result); r.onerror = () => res([]); })
      : Promise.resolve([]);
    const [chats, contacts, groups] = await Promise.all([all('chat'), all('contact'), all('group-metadata')]);
    db.close();
    const C = new Map(contacts.map((c) => [c.id, c])), G = new Map(groups.map((g) => [g.id, g]));
    const digits = (s) => String(s ?? '').split('@')[0].split(':')[0].replace(/\D/g, '');
    const ls = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return localStorage.getItem(k); } };
    const myPhone = digits(ls('last-wid-md')), myLid = digits(ls('WALid'));
    const SELF = { kind: 'saved', title: 'Message yourself', phone: myPhone,
      names: ['Message yourself', 'Saved Messages', 'پیام به خودم', 'پیام‌های ذخیره‌شده'] };
    const out = [];
    for (const ch of chats) {
      const id = ch.id;
      if (!id || /status@broadcast|@broadcast$/.test(id)) continue;
      if (id.endsWith('@g.us')) {
        const g = G.get(id);
        const title = g?.subject || ch.name || '';
        if (title && !g?.terminated) out.push({ key: id, kind: 'group', title, names: [title], phone: '', date: ch.t || 0 });
      } else if (id.endsWith('@newsletter')) {
        if (ch.name) out.push({ key: id, kind: 'channel', title: ch.name, names: [ch.name], phone: '', date: ch.t || 0 });
      } else if ((myPhone && id === `${myPhone}@c.us`) || (myLid && id === `${myLid}@lid`)) {
        out.push({ ...SELF, key: id, date: ch.t || 0 });
      } else {
        const c = C.get(id) || {};
        const phone = id.endsWith('@c.us') ? digits(id) : digits(c.phoneNumber);
        const title = c.name || ch.name || c.shortName || c.pushname || (phone ? '+' + phone : '');
        if (!title) continue;
        out.push({ key: id, kind: 'private', title, phone,
          names: [c.name, ch.name, c.shortName, c.pushname, phone, phone && '+' + phone, phone && '0' + phone.replace(/^98/, '')].filter(Boolean), date: ch.t || 0 });
      }
    }
    // "Message yourself" is always offered; WhatsApp opens it by the own number even before it exists.
    if (myPhone && !out.some((c) => c.kind === 'saved')) out.push({ ...SELF, key: `${myPhone}@c.us`, date: 0 });
    return out;
  });
}

// ---------------------------------------------------------------- opening a chat
//   search: #side input[data-tab="3"]; results/list rows carry span[title=<chat name>];
//   header of the open chat: #main header; composer: #main footer [contenteditable="true"].
const COMPOSER = '#main footer [contenteditable="true"]';

const headerHas = (page, title) => page.evaluate((t) => {
  const h = document.querySelector('#main header');
  return !!h && [...h.querySelectorAll('span[title], span[dir]')].some((s) => (s.getAttribute('title') || s.textContent || '').trim() === t);
}, title);

export async function openChat(page, chat) {
  const search = page.locator('#side input[data-tab="3"]').first();
  for (const q of [chat.title, chat.phone].filter(Boolean)) {
    await search.click();
    await search.fill(q);
    await page.waitForTimeout(2500);
    const hit = page.locator(`#pane-side span[title="${chat.title.replace(/["\\]/g, '\\$&')}"] >> visible=true`).first();
    if (await hit.count()) {
      await hit.click({ timeout: 5000 }).catch(() => {});
      if (await page.waitForSelector(COMPOSER, { timeout: 15000 }).then(() => true, () => false)
          && await headerHas(page, chat.title)) {
        await search.fill('').catch(() => {});
        await page.waitForTimeout(2500);
        return;
      }
    }
  }
  await search.fill('').catch(() => {});
  if ((chat.kind === 'private' || chat.kind === 'saved') && chat.phone) {   // slow but exact for individual chats
    await page.goto(`${WA_URL}send?phone=${chat.phone}`, { waitUntil: 'domcontentloaded' });
    if (await page.waitForSelector(COMPOSER, { timeout: 60000 }).then(() => true, () => false)) { await page.waitForTimeout(3000); return; }
  }
  throw new Error('Could not open that WhatsApp chat.');
}

// ---------------------------------------------------------------- reading
//   each text message: [data-pre-plain-text="[H:MM, M/D/YYYY] Sender: "] inside a [role=row] with [data-id];
//   the first bubble of a run has [data-icon=tail-out] (sent) or tail-in. Outgoing runs are recognised by
//   the sender name seen on tail-out bubbles. Media without a caption carry no time and are skipped.
const PARSE = () => {
  // Message text with emoji (rendered as <img alt>) and line breaks kept.
  const textOf = (el) => {
    const walk = (n) => n.nodeType === 3 ? n.textContent : n.nodeType !== 1 ? ''
      : n.tagName === 'IMG' ? (n.getAttribute('alt') || '') : n.tagName === 'BR' ? '\n'
      : [...n.childNodes].map(walk).join('') + (/^(P|DIV)$/.test(n.tagName) ? '\n' : '');
    return walk(el).replace(/\n{3,}/g, '\n\n').trim();
  };
  const out = [], outNames = new Set();
  const rows = [];
  for (const el of document.querySelectorAll('#main [data-pre-plain-text]')) {
    const m = el.getAttribute('data-pre-plain-text').match(/^\[(\d{1,2}):(\d{2})(?:\s*([AaPp])\.?[Mm]\.?)?, (\d{1,2})\/(\d{1,2})\/(\d{4})\] (.*?): ?$/);
    if (!m) continue;
    let h = +m[1];
    if (m[3]) { const pm = /p/i.test(m[3]); if (pm && h < 12) h += 12; if (!pm && h === 12) h = 0; }
    const time = new Date(+m[6], +m[4] - 1, +m[5], h, +m[2]).getTime();
    const row = el.closest('[role="row"]') ?? el.parentElement;
    const id = row?.querySelector('[data-id]')?.getAttribute('data-id') ?? '';
    const tailOut = !!row?.querySelector('[data-icon="tail-out"]');
    if (tailOut) outNames.add(m[7]);
    const t = el.querySelector('[data-testid="selectable-text"]') ?? el;
    const hasMedia = !!row?.querySelector('img[src^="blob:"], video');
    const text = ((hasMedia ? '[media] ' : '') + textOf(t)).trim();
    rows.push({ id, time, name: m[7], text });
  }
  for (const r of rows) if (r.text) out.push({ ...r, out: outNames.has(r.name) });
  return out;
};

/** Messages of one chat newer than `since`, oldest first, as {time: Date, sender, text}. */
export async function readChat(page, chat, since, maxMessages) {
  await openChat(page, chat);
  let msgs = await page.evaluate(PARSE);
  let reachedCutoff = false;
  for (let stall = 0, i = 0; i < 80; i++) {
    const oldest = msgs.length ? Math.min(...msgs.map((m) => m.time)) : null;
    if ((oldest != null && oldest < since.getTime() - 60_000) || msgs.length >= maxMessages * 2) { reachedCutoff = true; break; }
    if (stall >= 4) break;
    await page.evaluate(() => {
      let sc = document.querySelector('#main [data-pre-plain-text], #main [role="row"]');
      while (sc && !(sc.scrollHeight > sc.clientHeight + 10 && /auto|scroll/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
      if (sc) sc.scrollTop = 0;
    });
    await page.waitForTimeout(1800);
    const next = await page.evaluate(PARSE);
    stall = next.length === msgs.length ? stall + 1 : 0;
    msgs = next;
  }
  const seen = new Set();
  const list = msgs.filter((m) => !(m.id && seen.has(m.id)) && (seen.add(m.id), true)).sort((a, b) => a.time - b.time);
  return {
    reachedCutoff,
    messages: list.map((m) => ({ time: new Date(m.time), sender: m.out ? 'me' : (chat.kind === 'private' ? chat.title : m.name), text: m.text })),
  };
}

// ---------------------------------------------------------------- sending
async function emptyComposer(page) {
  const box = page.locator(COMPOSER).first();
  await box.click();
  // Select-all may cover one paragraph only, so repeat until the box is empty.
  for (let i = 0; i < 6 && (await box.innerText()).trim(); i++) {
    await page.keyboard.press('Meta+A');
    await page.keyboard.press('Backspace');
    await page.waitForTimeout(150);
  }
  if ((await box.innerText()).trim()) throw new Error('Could not empty the compose box; nothing was sent.');
}

async function typeIntoComposer(page, text) {
  const box = page.locator(COMPOSER).first();
  await emptyComposer(page);
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (i) await page.keyboard.press('Shift+Enter');
    if (lines[i]) await page.keyboard.insertText(lines[i]);
  }
  await page.waitForTimeout(600);
  // The composer renders each line as its own paragraph, so innerText may double the line breaks.
  const norm = (x) => x.replace(/\u00a0/g, ' ').replace(/[ \t]*\n+[ \t]*/g, '\n').trim();
  if (norm(await box.innerText()) !== norm(text)) throw new Error('The text in the compose box does not match the approved text; nothing was sent.');
}

export async function clearComposer(page) {
  await emptyComposer(page);
  await page.waitForTimeout(600);
}

/** Types the text without sending (dry run / draft). */
export async function prepareMessage(page, chat, text) {
  await openChat(page, chat);
  await typeIntoComposer(page, text);
}

/** Sends exactly `text` and confirms a new outgoing message with that text in the chat. */
export async function sendMessage(page, chat, text) {
  await openChat(page, chat);
  const before = await page.$$eval('#main [role="row"] [data-id]', (es) => es.map((e) => e.getAttribute('data-id')));
  await typeIntoComposer(page, text);
  await page.keyboard.press('Enter');
  const ok = await page.waitForFunction(({ before, text }) => {
  // Message text with emoji (rendered as <img alt>) and line breaks kept.
    const textOf = (el) => {
      const walk = (n) => n.nodeType === 3 ? n.textContent : n.nodeType !== 1 ? ''
        : n.tagName === 'IMG' ? (n.getAttribute('alt') || '') : n.tagName === 'BR' ? '\n'
        : [...n.childNodes].map(walk).join('') + (/^(P|DIV)$/.test(n.tagName) ? '\n' : '');
      return walk(el).replace(/\n{3,}/g, '\n\n').trim();
    };
    const norm = (x) => x.replace(/\s+/g, ' ').trim();
    return [...document.querySelectorAll('#main [role="row"]')].some((row) => {
      const id = row.querySelector('[data-id]')?.getAttribute('data-id');
      const el = row.querySelector('[data-pre-plain-text] [data-testid="selectable-text"]');
      return id && !before.includes(id) && el && norm(textOf(el)) === norm(text);
    });
  }, { before, text }, { timeout: 20000 }).then(() => true, () => false);
  await page.waitForTimeout(4000);   // let the message leave before the browser closes
  return { sent: ok };
}

/**
 * Sends one file (the gate's private snapshot at `file.copy`) with an optional caption: photos and
 * videos through "Photos & videos", anything else through "Document". Checks the preview holds exactly
 * one item (and, for documents, shows the file name) and confirms the delivered outgoing message.
 */
export async function sendFile(page, chat, file, caption = '') {
  await openChat(page, chat);
  const before = await page.$$eval('#main [role="row"] [data-id]', (es) => es.map((e) => e.getAttribute('data-id')));
  const asMedia = file.kind === 'photo' || file.kind === 'video';
  await page.locator('#main footer button[aria-label="Attach"], #main footer [data-icon="plus-rounded"], #main footer [data-icon="plus"]').first().click();
  const item = page.locator(asMedia ? 'button[aria-label="Photos & videos"]' : 'button[aria-label="Document"]').first();
  await item.waitFor({ timeout: 10000 });
  const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 10000 }), item.click()]);
  await chooser.setFiles(file.copy);

  const send = page.locator('[role="button"][aria-label^="Send "]').filter({ visible: true }).first();
  await send.waitFor({ timeout: 20000 });
  try {
    const label = (await send.getAttribute('aria-label')) ?? '';
    if (!/^Send 1\b/.test(label)) throw new Error('The send window does not hold exactly one file; nothing was sent.');
    if (!asMedia) {
      const shown = await page.evaluate((name) => [...document.querySelectorAll('#app *')].some((e) => !e.closest('#side, #pane-side')
        && (e.checkVisibility?.() ?? true) && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() === name)), file.name);
      if (!shown) throw new Error('The send window does not show the approved file; nothing was sent.');
    }
    if (caption) {
      const box = page.locator('[data-testid="media-caption-input-container"]')
        .locator('xpath=descendant-or-self::*[@contenteditable="true"]').first();
      await box.click();
      const lines = caption.split('\n');
      for (let i = 0; i < lines.length; i++) {
        if (i) await page.keyboard.press('Shift+Enter');
        if (lines[i]) await page.keyboard.insertText(lines[i]);
      }
      await page.waitForTimeout(400);
      const norm = (x) => x.replace(/\s+/g, ' ').trim();
      if (norm(await box.innerText()) !== norm(caption)) throw new Error('The caption does not match the approved text; nothing was sent.');
    }
  } catch (e) {
    await page.keyboard.press('Escape').catch(() => {});
    throw e;
  }
  await send.click();

  // A new outgoing row (aria-label "You:") that names the file (documents) or holds media, past Pending.
  const timeout = Math.min(600_000, 30_000 + Math.ceil(file.size / 50_000) * 1000);
  const ok = await page.waitForFunction(({ before, name, asMedia }) => [...document.querySelectorAll('#main [role="row"]')].some((row) => {
    const id = row.querySelector('[data-id]')?.getAttribute('data-id');
    if (!id || before.includes(id) || !row.querySelector('[aria-label="You:"]')) return false;
    // Delivery state is an aria-label such as " Pending ", " Sent ", " Delivered ", " Read ".
    const states = [...row.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label').trim());
    if (!states.some((l) => /^(Sent|Delivered|Read|Played)$/.test(l))) return false;
    return asMedia ? !!row.querySelector('img[src^="blob:"], video, [data-icon="media-play"]') : row.innerText.includes(name);
  }), { before, name: file.name, asMedia }, { timeout, polling: 1000 }).then(() => true, () => false);
  await page.waitForTimeout(4000);   // let the upload finish leaving before the browser closes
  return { sent: ok };
}
