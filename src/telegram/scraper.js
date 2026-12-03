// Telegram Web (K) inside the dedicated, logged-in Chrome profile.
//
// Layout found in web.telegram.org/k (2026-11):
//   IndexedDB tweb-account-1: dialogs {peerId, peer:{_:peerUser|peerChat|peerChannel}, topMessage:{date},
//     draft:{_:'draftMessage', message, date}}, users {id, first_name, last_name, username, phone, pFlags:{bot}},
//     chats {id, title, username, pFlags:{broadcast, megagroup}}. Messages are not stored there.
//   chat list: .chatlist-chat[data-peer-id]; opening a chat sets location.hash to #<peerId>.
//   thread:   .bubbles-scrollable holds .bubble[data-mid][data-peer-id=sender][data-timestamp=unix s],
//             .is-out / .is-in, .service for service lines; text in [data-message-text-source].
//   compose:  .input-message-input[contenteditable] (ProseMirror), send button .btn-send.
import { openTelegram, TG_URL } from './browser.js';
import { looksLoggedOut, loginNeeded } from '../browser.js';

const DB = 'tweb-account-1';

export async function withTelegram(fn) {
  const { context, page } = await openTelegram({ headless: true });
  try {
    const ready = await page.waitForSelector('.chatlist-chat', { timeout: 40000 }).then(() => true, () => false);
    if (!ready) {
      if (!(await looksLoggedOut(page, 'telegram'))) throw new Error('Telegram Web did not show the chat list (slow network?). Try again shortly.');
      await context.close().catch(() => {});
      throw loginNeeded('telegram', 'Telegram');
    }
    return await fn(page);
  } finally {
    await context.close().catch(() => {});
  }
}

const readStores = (page) => page.evaluate(async (dbName) => {
  const db = await new Promise((res, rej) => { const r = indexedDB.open(dbName); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const all = (s) => new Promise((res) => { const r = db.transaction(s).objectStore(s).getAll(); r.onsuccess = () => res(r.result); r.onerror = () => res([]); });
  const [dialogs, users, chats] = await Promise.all([all('dialogs'), all('users'), all('chats')]);
  db.close();
  const userName = (u) => [u.first_name, u.last_name].filter(Boolean).join(' ');
  return {
    dialogs: dialogs.map((d) => ({ peerId: d.peerId, type: d.peer?._, date: d.topMessage?.date ?? d.draft?.date ?? 0,
      draft: d.draft?._ === 'draftMessage' ? { text: d.draft.message ?? '', date: d.draft.date } : null })),
    users: users.map((u) => ({ id: u.id, name: userName(u), username: u.username ?? '', phone: u.phone ?? '', bot: !!u.pFlags?.bot, self: !!u.pFlags?.self })),
    chats: chats.map((c) => ({ id: c.id, title: c.title ?? '', username: c.username ?? '', channel: !!c.pFlags?.broadcast,
      // migrated basic groups, left/kicked chats and forbidden ones cannot be opened
      dead: !!(c.migrated_to || c.pFlags?.deactivated || c.pFlags?.left || c.pFlags?.kicked || c._ === 'chatForbidden' || c._ === 'channelForbidden') })),
  };
}, DB);

/** Chats as {key (peerId), kind, title, names[], date, draft}. */
export async function listChats(page) {
  const { dialogs, users, chats } = await readStores(page);
  const U = new Map(users.map((u) => [u.id, u])), C = new Map(chats.map((c) => [c.id, c]));
  const out = [];
  for (const d of dialogs) {
    if (d.type === 'peerUser') {
      const u = U.get(d.peerId);
      if (!u) continue;
      out.push({ key: d.peerId, kind: u.self ? 'saved' : u.bot ? 'bot' : 'private', title: u.self ? 'Saved Messages' : (u.name || (u.username ? '@' + u.username : 'user')),
        names: [u.name, u.username, u.phone, ...(u.self ? ['Saved Messages', 'پیام‌های ذخیره‌شده'] : [])].filter(Boolean), username: u.username, date: d.date, draft: d.draft });
    } else {
      const c = C.get(Math.abs(d.peerId));
      if (!c || c.dead) continue;
      out.push({ key: d.peerId, kind: c.channel ? 'channel' : 'group', title: c.title || (c.username ? '@' + c.username : 'chat'),
        names: [c.title, c.username].filter(Boolean), username: c.username, date: d.date, draft: d.draft });
    }
  }
  return out;
}

/** Sender id -> display name, for group messages. */
async function senderNames(page) {
  const { users, chats } = await readStores(page);
  return new Map([...users.map((u) => [String(u.id), u.name || (u.username ? '@' + u.username : 'user')]),
    ...chats.map((c) => [String(-c.id), c.title])]);
}

/**
 * Opens a chat and confirms it by the chat header. Order: click it in the list when rendered;
 * else search its name in Telegram's own search box and click the result with the same peer id;
 * else a fresh load of #<peerId>.
 */
export async function openChat(page, chat) {
  const key = chat.key;
  const opened = (t) => page.waitForSelector(`.chat-info .peer-title[data-peer-id="${key}"]`, { timeout: t, state: 'attached' })
    .then(() => true, () => false);
  // Locators re-resolve, so a list that re-renders under the click is retried instead of failing.
  const clickItem = async () => {
    const loc = page.locator(`.chatlist-chat[data-peer-id="${key}"] >> visible=true`).first();
    if (!(await loc.count())) return false;
    if (!(await loc.click({ timeout: 5000 }).then(() => true, () => false))) return false;
    return opened(15000);
  };
  let ok = await clickItem();
  if (!ok) {
    const search = page.locator('.sidebar-header .input-search input, input.input-search-input').first();
    for (const q of [chat.username ? '@' + chat.username : null, chat.title].filter(Boolean)) {
      if (ok || !(await search.isVisible().catch(() => false))) break;
      await search.click();
      await search.fill(q);
      for (let i = 0; i < 16 && !ok; i++) {
        await page.waitForTimeout(500);
        ok = await clickItem();
      }
      await search.fill('').catch(() => {});
    }
  }
  if (!ok) {
    await page.goto('about:blank');
    await page.goto(`${TG_URL}#${key}`, { waitUntil: 'domcontentloaded' });
    ok = await opened(40000);
  }
  if (!ok) throw new Error('Could not open that Telegram chat.');
  await page.waitForTimeout(2500);
}

const PARSE = () => {
  const out = [];
  for (const b of document.querySelectorAll('.bubble[data-mid][data-timestamp]')) {
    if (b.classList.contains('service') || b.classList.contains('is-date')) continue;
    const ts = Number(b.dataset.timestamp);
    if (!ts) continue;
    const textEl = b.querySelector('.message [data-message-text-source]') ?? b.querySelector('.message');
    let text = '';
    if (textEl) {
      const c = textEl.cloneNode(true);
      c.querySelectorAll('.time, .reactions, reactions-element').forEach((x) => x.remove());
      text = c.textContent.trim();
    }
    const kinds = [];
    if (b.querySelector('.media-photo, .attachment img') && !b.classList.contains('sticker')) kinds.push('photo');
    if (b.querySelector('video')) kinds.push('video');
    if (b.classList.contains('sticker') || b.querySelector('.media-sticker-wrapper:not(.reaction-sticker)')) kinds.push('sticker');
    if (b.querySelector('audio-element, .audio')) kinds.push('voice/audio');
    const doc = b.querySelector('.document-name')?.textContent.trim();
    if (doc) kinds.push(`file: ${doc}`);
    if (b.querySelector('poll-element, .poll')) kinds.push('poll');
    const media = kinds.length ? `[${kinds[0]}]` : '';
    const full = [media, text].filter(Boolean).join(' ');
    if (!full) continue;
    // In groups the bubble's own peer id is the chat; the sender is on its name line or the group avatar.
    const nameEl = b.querySelector('.name[data-peer-id]')
      ?? b.closest('.bubbles-group')?.querySelector('.bubbles-group-avatar[data-peer-id]');
    out.push({ mid: b.dataset.mid, ts: ts * 1000, out: b.classList.contains('is-out'),
      from: nameEl?.dataset.peerId ?? b.dataset.peerId ?? '', fromName: b.querySelector('.name .peer-title')?.textContent.trim() ?? '', text: full });
  }
  return out;
};

/** Messages of one chat newer than `since`, oldest first, as {time: Date, sender, text}. */
export async function readChat(page, chat, since, maxMessages) {
  await openChat(page, chat);
  // A chat with unread messages opens at the first unread one, so scrolling up from there would
  // miss everything newer. Jump to the newest message first (the "go down" corner button).
  for (let i = 0; i < 6; i++) {
    const down = page.locator('.bubbles-go-down:not(.hide)').first();
    if (!(await down.isVisible().catch(() => false))) break;
    await down.click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(2000);
  }
  const names = await senderNames(page);
  let msgs = await page.evaluate(PARSE);
  let reachedCutoff = false;
  for (let stall = 0, i = 0; i < 80; i++) {
    const oldest = msgs.length ? Math.min(...msgs.map((m) => m.ts)) : null;
    if ((oldest != null && oldest <= since.getTime()) || msgs.length >= maxMessages * 2) { reachedCutoff = true; break; }
    if (stall >= 4) break;
    await page.evaluate(() => { const sc = document.querySelector('.bubbles-scrollable'); if (sc) sc.scrollTop = 0; });
    await page.waitForTimeout(1500);
    const next = await page.evaluate(PARSE);
    stall = next.length === msgs.length ? stall + 1 : 0;
    msgs = next;
  }
  const seen = new Set();
  const list = msgs.filter((m) => !seen.has(m.mid) && seen.add(m.mid)).sort((a, b) => a.ts - b.ts);
  const solo = chat.kind === 'private' || chat.kind === 'bot' || chat.kind === 'saved';
  return {
    reachedCutoff,
    messages: list.map((m) => ({
      time: new Date(m.ts),
      sender: m.out ? 'me' : solo ? chat.title : (names.get(m.from) || m.fromName || chat.title),
      text: m.text,
    })),
  };
}

/** The saved draft of a chat (from Telegram's own dialog data), or null. */
export async function readDraft(page, key) {
  const { dialogs } = await readStores(page);
  return dialogs.find((d) => d.peerId === key)?.draft ?? null;
}

async function typeIntoComposer(page, text) {
  const input = page.locator('.input-message-input[contenteditable="true"]').first();
  await input.waitFor({ timeout: 15000 });
  await input.click();
  await page.keyboard.press('Meta+A');
  await page.keyboard.press('Backspace');
  // Line breaks as Shift+Enter so nothing is sent by accident.
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (i) await page.keyboard.press('Shift+Enter');
    if (lines[i]) await page.keyboard.insertText(lines[i]);
  }
  await page.waitForTimeout(500);
  const typed = (await input.innerText()).replace(/ /g, ' ').trim();
  if (typed !== text.trim()) throw new Error('The text in the compose box does not match the approved text; nothing was sent.');
}

/** Puts `text` in the chat's compose box without sending; Telegram saves it as the chat draft. */
export async function writeDraft(page, chat, text) {
  const key = chat.key;
  await openChat(page, chat);
  await typeIntoComposer(page, text);
  // Leaving the chat makes Telegram store the draft (and sync it to the account).
  await page.keyboard.press('Escape');
  await page.waitForTimeout(3000);
  const d = await readDraft(page, key);
  return { saved: !!d && d.text.trim() === text.trim() };
}

/** Sends exactly `text` to the chat and confirms the outgoing message appeared. */
export async function sendMessage(page, chat, text) {
  await openChat(page, chat);
  const before = new Set(await page.$$eval('.bubble.is-out[data-mid]', (bs) => bs.map((b) => b.dataset.mid)));
  await typeIntoComposer(page, text);
  await page.locator('.btn-send').first().click();
  const ok = await page.waitForFunction(({ before, text }) => [...document.querySelectorAll('.bubble.is-out[data-mid]')]
    .some((b) => !before.includes(b.dataset.mid) && Number.isInteger(Number(b.dataset.mid))
      && (b.querySelector('[data-message-text-source]')?.textContent ?? '').trim() === text.trim()),
  { before: [...before], text }, { timeout: 20000 }).then(() => true, () => false);
  await page.waitForTimeout(1500);   // let the client finish syncing before the browser closes
  return { sent: ok };
}

/**
 * Telegram shortens long file names in the middle ("YetAnotherCallBl…17-hardened.a"), so a shown name
 * matches when it is the whole name, or its pieces around "…" are a prefix and a later part of it.
 * Runs in the page too, so it must stay self-contained.
 */
export function shownNameMatches(shown, name) {
  shown = String(shown ?? '').trim();
  if (shown === name) return true;
  const parts = shown.split('…');
  if (parts.length !== 2 || parts[0].length < 4 || !name.startsWith(parts[0])) return false;
  return parts[1] === '' || name.indexOf(parts[1], parts[0].length) >= 0;
}

/**
 * Sends one file (the gate's private snapshot at `file.copy`) with an optional caption.
 * kind 'photo'/'video' goes through "Photo or Video" (shown as media), anything else through
 * "Document" (sent as a file, unchanged). Confirms the uploaded outgoing message appeared.
 */
export async function sendFile(page, chat, file, caption = '') {
  await openChat(page, chat);
  const before = new Set(await page.$$eval('.bubble.is-out[data-mid]', (bs) => bs.map((b) => b.dataset.mid)));
  const asMedia = file.kind === 'photo' || file.kind === 'video';

  await page.locator('.attach-file').first().click();
  const items = page.locator('.btn-menu-item >> visible=true');
  await items.first().waitFor({ timeout: 10000 });
  // Pick the menu item by label (English or Persian UI); fall back to its usual position.
  const labels = (await items.allTextContents()).map((t) => t.trim());
  let idx = labels.findIndex((t) => (asMedia ? /photo|video|عکس|ویدیو/i : /document|file|فایل|سند/i).test(t));
  if (idx < 0) idx = asMedia ? 0 : 1;
  const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 10000 }), items.nth(idx).click()]);
  await chooser.setFiles(file.copy);

  const popup = page.locator('.popup-new-media.active');
  await popup.waitFor({ timeout: 20000 });
  try {
    const docs = await popup.locator('.document-name').allTextContents();
    if (!asMedia && !(docs.length === 1 && shownNameMatches(docs[0], file.name))) {
      throw new Error('The send window does not show exactly the approved file; nothing was sent.');
    }
    if (caption) {
      const input = popup.locator('.input-message-input[contenteditable="true"]').first();
      await input.click();
      const lines = caption.split('\n');
      for (let i = 0; i < lines.length; i++) {
        if (i) await page.keyboard.press('Shift+Enter');
        if (lines[i]) await page.keyboard.insertText(lines[i]);
      }
      await page.waitForTimeout(400);
      const typed = (await input.innerText()).replace(/ /g, ' ').trim();
      if (typed !== caption.trim()) throw new Error('The caption does not match the approved text; nothing was sent.');
    }
  } catch (e) {
    await page.keyboard.press('Escape').catch(() => {});
    throw e;
  }
  await popup.locator('.simple-message-input-confirm, .btn-primary').first().click();

  // Uploads take a while: allow ~50 KB/s on top of a base, at most 10 minutes. A bubble gets an
  // integer message id only once the upload is done and the server accepted it.
  const timeout = Math.min(600_000, 30_000 + Math.ceil(file.size / 50_000) * 1000);
  const ok = await page.waitForFunction(({ before, name, asMedia, matcher }) => {
    const matches = new Function('return ' + matcher)();
    return [...document.querySelectorAll('.bubble.is-out[data-mid]')]
      .some((b) => !before.includes(b.dataset.mid) && Number.isInteger(Number(b.dataset.mid))
        && (asMedia ? !!b.querySelector('.media-photo, video, .media-video, .attachment')
          : matches(b.querySelector('.document-name')?.textContent, name)));
  }, { before: [...before], name: file.name, asMedia, matcher: shownNameMatches.toString() }, { timeout, polling: 1000 }).then(() => true, () => false);
  await page.waitForTimeout(2000);   // let the client finish syncing before the browser closes
  return { sent: ok };
}
