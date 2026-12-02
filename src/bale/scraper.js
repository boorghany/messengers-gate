// Reads Bale data from the web client's own local database (IndexedDB) inside
// the dedicated, logged-in Chrome profile. Read-only: never sends anything.
//
// Layout found in web.bale.ai (2026-11):
//   db/short_dialogs   {id, peer:{type,id}, date}   id = chat key used in /chat?uid=<id>
//   db/users           {id, name, localName, nick}  peer.type 1
//   db/groups          {id, title, nick, groupType} peer.type 2 (groups and channels)
//   query-db/peer_<key> {rid, date(ms), data:{senderUid, isOut, message:{textMessage|documentMessage|...}}}
//   query-db/_meta     {unique_id:<key>, ranges:[{start,end}], loaded_start}
//   photos: documentMessage with ext.documentExPhoto {w,h}, fileId, thumb.thumb (tiny JPEG bytes);
//   the full photo lands in Cache Storage "Photos" at /anbari/Photos/<fileId> once the
//   message is shown (or clicked); message rows carry data-date=<date ms>.
import { openBale } from './browser.js';
import { looksLoggedOut, loginNeeded } from '../browser.js';

export async function withBale(fn) {
  let context;
  try {
    ({ context } = await openBale({ headless: true }));
  } catch (e) {
    if (/ProcessSingleton|already in use|lock/i.test(String(e))) {
      throw new Error('The Bale profile is in use (is the login window still open?). Close it and retry.');
    }
    throw e;
  }
  try {
    const page = context.pages()[0];
    const ready = await page.waitForSelector('[data-dialog-key]', { timeout: 30000 }).then(() => true, () => false);
    if (!ready) {
      if (!(await looksLoggedOut(page, 'bale'))) throw new Error('Bale web did not show the chat list (slow network?). Try again shortly.');
      await context.close().catch(() => {});
      throw loginNeeded('bale', 'Bale');
    }
    return await fn(page);
  } finally {
    await context.close().catch(() => {});
  }
}

const IDB_HELPERS = `
  const open = (n) => new Promise((res, rej) => { const r = indexedDB.open(n); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const all = (db, s) => db.objectStoreNames.contains(s)
    ? new Promise((res) => { const r = db.transaction(s).objectStore(s).getAll(); r.onsuccess = () => res(r.result); r.onerror = () => res([]); })
    : Promise.resolve([]);
`;

/** All chats the account has, with every name variant usable for matching. */
export async function listChats(page) {
  return page.evaluate(new Function(`return (async () => {${IDB_HELPERS}
    const db = await open('db');
    const [dialogs, users, groups] = await Promise.all([all(db, 'short_dialogs'), all(db, 'users'), all(db, 'groups')]);
    db.close();
    const U = new Map(users.map((u) => [u.id, u])), G = new Map(groups.map((g) => [g.id, g]));
    let me = null; try { me = JSON.parse(localStorage.getItem('user'))?.id ?? null; } catch {}
    return dialogs.map((d) => {
      if (d.peer.type === 1 && me != null && String(d.peer.id) === String(me)) {
        return { key: String(d.id), kind: 'saved', title: 'Saved Messages', names: ['Saved Messages', 'پیام‌های ذخیره‌شده'], date: d.date || 0 };
      }
      if (d.peer.type === 1) {
        const u = U.get(d.peer.id) || {};
        const title = u.localName || u.name || '';
        return { key: String(d.id), kind: u.isBot ? 'bot' : 'private', title, names: [u.localName, u.name, u.nick].filter(Boolean), date: d.date || 0 };
      }
      const g = G.get(d.peer.id) || {};
      return { key: String(d.id), kind: 'group/channel', title: g.title || '', names: [g.title, g.nick].filter(Boolean), date: d.date || 0 };
    }).filter((c) => c.title);
  })()`));
}

/** Loads history back to `since` and returns the messages of one chat. */
export async function readChat(page, key, since, maxMessages) {
  if (!/^\d+$/.test(key)) throw new Error('bad chat key');
  await page.goto(`https://web.bale.ai/chat?uid=${key}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#message_list_scroller_id', { timeout: 30000 });
  await page.waitForTimeout(2500);

  const rangeState = () => page.evaluate(new Function('key', `return (async () => {${IDB_HELPERS}
    const q = await open('query-db');
    const meta = (await all(q, '_meta')).find((m) => String(m.unique_id) === key);
    q.close();
    if (!meta || !meta.ranges || !meta.ranges.length) return null;
    const latest = meta.ranges.reduce((a, b) => (b.end > a.end ? b : a));
    return { start: latest.start, loadedStart: !!meta.loaded_start && latest === meta.ranges[0] };
  })()`), key);

  // Scroll up until the loaded range reaches the start of the window.
  let reachedCutoff = false, lastStart = null, stalls = 0, loaded = 0;
  for (let i = 0; i < 80; i++) {
    const st = await rangeState();
    if (st && (st.loadedStart || st.start <= since.getTime())) { reachedCutoff = true; break; }
    if (st && st.start === lastStart) { if (++stalls >= 6) break; } else stalls = 0;
    lastStart = st?.start ?? null;
    loaded = await page.evaluate(() => {
      const s = document.querySelector('#message_list_scroller_id');
      if (s) s.scrollTop = 0;
      return document.querySelectorAll('[data-sid]').length;
    });
    if (loaded > maxMessages * 3) break;   // safety valve for very busy chats
    await page.waitForTimeout(1200);
  }

  const rows = await page.evaluate(new Function('args', `return (async () => {${IDB_HELPERS}
    const [key, sinceMs] = args;
    const q = await open('query-db');
    const msgs = (await all(q, 'peer_' + key)).filter((r) => r.date >= sinceMs);
    q.close();
    const db = await open('db');
    const users = await all(db, 'users');
    db.close();
    const U = new Map(users.map((u) => [u.id, u.localName || u.name || u.nick]));
    const b64 = (u8) => { if (!u8) return null; let s = ''; for (const b of Object.values(u8)) s += String.fromCharCode(b); return btoa(s); };
    const text = (m) => {
      if (!m) return '[empty]';
      if (m.documentMessage?.ext?.documentExPhoto) {
        const cap = m.documentMessage.caption?.text ?? '';
        return '[photo]' + (cap ? ' ' + cap : '');
      }
      if (m.textMessage) return m.textMessage.text;
      if (m.templateMessage) return m.templateMessage.generalMessage?.textMessage?.text ?? '[template message]';
      if (m.documentMessage) {
        const d = m.documentMessage;
        const cap = d.caption?.text ?? d.ext?.caption?.text ?? '';
        return '[file: ' + (d.name || 'unnamed') + ' (' + (d.mimeType || '?') + ')]' + (cap ? ' ' + cap : '');
      }
      if (m.deletedMessage) return null;
      const kind = Object.keys(m).find((k) => m[k]);
      return '[' + (kind || 'unknown').replace(/Message$/, '') + ']';
    };
    return msgs.map((r) => ({
      date: r.date,
      outgoing: !!r.data?.isOut,
      sender: r.data?.isOut ? 'me' : (U.get(r.data?.senderUid) || r.data?.authorSign || null),
      text: text(r.data?.message),
      photo: r.data?.message?.documentMessage?.ext?.documentExPhoto
        ? { fileId: String(r.data.message.documentMessage.fileId), thumb: b64(r.data.message.documentMessage.thumb?.thumb) }
        : null,
    })).filter((m) => m.text !== null).sort((a, b) => a.date - b.date);
  })()`), [key, since.getTime()]);

  return { messages: rows.map((r) => ({ ...r, time: new Date(r.date) })), reachedCutoff };
}

const PHOTO_URL = 'https://web.bale.ai/anbari/Photos/';
const MAX_PHOTO_BYTES = 4_500_000;

/**
 * Full-size photos for messages of the chat open in `page` (after readChat).
 * Each item: {date, fileId, thumb}. Returns, in the same order, {data(base64), mime,
 * preview} (preview=true: only Bale's tiny thumbnail could be had), {tooBig} or null.
 */
export async function fetchPhotos(page, items) {
  const fromCache = (fileId) => page.evaluate(async ([url, max]) => {
    const r = await (await caches.open('Photos')).match(url);
    if (!r) return null;
    const b = await r.blob();
    if (b.size > max) return { tooBig: b.size };
    const data = await new Promise((res) => { const f = new FileReader(); f.onload = () => res(String(f.result).split(',')[1]); f.readAsDataURL(b); });
    return { data, mime: b.type || 'image/jpeg' };
  }, [PHOTO_URL + fileId, MAX_PHOTO_BYTES]);
  const waitCache = async (fileId, ms) => {
    for (let t = 0; t < ms; t += 500) { const got = await fromCache(fileId); if (got) return got; await page.waitForTimeout(500); }
    return null;
  };
  // The message list is virtualized: scroll until the message's row exists in the DOM.
  const bringIntoDom = async (date) => {
    for (let i = 0; i < 60; i++) {
      const where = await page.evaluate((date) => {
        const s = document.querySelector('#message_list_scroller_id');
        const dates = [...document.querySelectorAll('[data-date]')].map((e) => Number(e.getAttribute('data-date')));
        if (!s || !dates.length) return 'gone';
        if (dates.includes(date)) return 'here';
        const before = s.scrollTop;
        s.scrollTop += (date < Math.min(...dates) ? -1 : 1) * s.clientHeight * 0.7;
        return s.scrollTop === before ? 'stuck' : 'moved';
      }, date);
      if (where === 'here') return true;
      if (where !== 'moved') return false;
      await page.waitForTimeout(700);
    }
    return false;
  };

  const dbg = process.env.MG_DEBUG ? (...a) => console.error('[photos]', ...a) : () => {};
  // Bale's photo cache is small and evicts old entries, so take what is already
  // there before loading the rest.
  const got = [];
  for (const { fileId } of items) got.push(/^-?\d+$/.test(fileId) ? await fromCache(fileId) : null);
  for (const [i, { date, fileId }] of items.entries()) {
    if (got[i] || !/^-?\d+$/.test(fileId)) continue;
    const inDom = await bringIntoDom(Number(date));
    dbg(i, 'inDom', inDom);
    if (!inDom) continue;
    // Showing the message makes the web client download the photo into its cache.
    const row = page.locator(`[data-date="${Number(date)}"]`).first();
    await row.scrollIntoViewIfNeeded().catch(() => {});
    got[i] = await waitCache(fileId, 6000);
    dbg(i, 'after scroll', !!got[i]);
    if (!got[i]) {
      // Some photos load only on a click, which opens the viewer; close it afterwards.
      const clicked = await row.locator('[data-sentry-component="PhotoFC"]').first().click({ timeout: 3000 }).then(() => true, () => false);
      got[i] = await waitCache(fileId, 12000);
      dbg(i, 'clicked', clicked, 'after click', !!got[i]);
      await page.keyboard.press('Escape').catch(() => {});
      await page.waitForTimeout(300);
    }
  }
  const out = items.map(({ thumb }, i) => {
    const g = got[i];
    if (g?.data) return { data: g.data, mime: g.mime, preview: false };
    if (thumb) return { data: thumb, mime: 'image/jpeg', preview: true };
    return g?.tooBig ? { tooBig: g.tooBig } : null;
  });
  return out;
}

/**
 * Sends exactly `text` to one chat and confirms it by an outgoing message with that text in
 * the chat's local history. Line breaks are typed as Shift+Enter so nothing is sent early.
 */
export async function sendMessage(page, chat, text) {
  const key = chat.key;
  if (!/^\d+$/.test(key)) throw new Error('bad chat key');
  await page.goto(`https://web.bale.ai/chat?uid=${key}`, { waitUntil: 'domcontentloaded' });
  const box = page.locator('#editable-message-text');
  await box.waitFor({ timeout: 30000 });
  await page.waitForTimeout(2000);
  const startedAt = Date.now();
  await box.click();
  await page.keyboard.press('Meta+A');
  await page.keyboard.press('Backspace');
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (i) await page.keyboard.press('Shift+Enter');
    if (lines[i]) await page.keyboard.insertText(lines[i]);
  }
  await page.waitForTimeout(500);
  const typed = (await box.innerText()).replace(/\u00a0/g, ' ').trim();
  if (typed !== text.trim()) throw new Error('The text in the compose box does not match the approved text; nothing was sent.');
  await page.locator('[aria-label="send-button"]').first().click();
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(500);
    const found = await page.evaluate(new Function('args', `return (async () => {${IDB_HELPERS}
      const q = await open('query-db');
      const rows = q.objectStoreNames.contains('peer_' + args.key) ? await all(q, 'peer_' + args.key) : [];
      q.close();
      return rows.some((r) => r.data?.isOut && r.date >= args.since - 60000
        && (r.data?.message?.textMessage?.text ?? '').trim() === args.text.trim());
    })()`), { key, since: startedAt, text });
    if (found) { await page.waitForTimeout(1500); return { sent: true }; }
  }
  return { sent: false };
}

/**
 * Sends one file (the gate's private snapshot at `file.copy`) with an optional caption, through the
 * chat's file input and Bale's "ارسال فایل" dialog, and confirms the uploaded message in the local
 * database (same name and size, with a server file id).
 */
export async function sendFile(page, chat, file, caption = '') {
  const key = chat.key;
  if (!/^\d+$/.test(key)) throw new Error('bad chat key');
  // Requests are watched on the page and the context (service workers report there); each upload-like
  // request (POST/PUT/PATCH) is summarised as method, host, a shortened path, body length and status.
  const up = { posts: 0, bytes: 0, failed: 0, codes: {}, last: Date.now(), seen: new Set(), log: [], wsFrames: 0, wsBytes: 0, shown: '' };
  const isUp = (r) => ['POST', 'PUT', 'PATCH'].includes(r.method());
  const where = (u) => { try { const x = new URL(u); return x.host + x.pathname.split('/').map((p) => p.length > 24 ? p.slice(0, 8) + '…' : p).join('/'); } catch { return '?'; } };
  const onReq = async (r) => {
    if (!isUp(r) || up.seen.has(r)) return;
    up.seen.add(r);
    up.posts++;
    up.last = Date.now();
    const len = Number((await r.allHeaders().catch(() => ({})))['content-length'] ?? r.postDataBuffer()?.length ?? 0);
    up.bytes += len;
    const entry = { t: Math.round((Date.now() - (up.t0 ?? Date.now())) / 1000), m: r.method(), w: where(r.url()), len, st: '…' };
    if (up.log.length < 14) up.log.push(entry);
    r.response().then((res) => { entry.st = res?.status() ?? '?'; up.codes[entry.st] = (up.codes[entry.st] ?? 0) + 1; up.last = Date.now(); },
      () => {});
  };
  const onFail = (r) => { if (isUp(r)) { up.failed++; const e = up.log.findLast((x) => x.w === where(r.url())); if (e) e.st = 'failed:' + (r.failure()?.errorText ?? ''); } };
  // Bale uploads file chunks over its WebSocket, so frames sent count as upload traffic. The socket
  // opens when the chat page loads, which is why all this is set up before navigating.
  const onWs = (ws) => ws.on('framesent', (f) => {
    up.wsFrames++;
    up.wsBytes += typeof f.payload === 'string' ? Buffer.byteLength(f.payload) : f.payload?.length ?? 0;
    if (up.t0) up.last = Date.now();
  });
  page.on('websocket', onWs);
  const ctx = page.context();
  page.on('request', onReq);
  ctx.on('request', onReq);
  page.on('requestfailed', onFail);
  ctx.on('requestfailed', onFail);
  await page.goto(`https://web.bale.ai/chat?uid=${key}`, { waitUntil: 'domcontentloaded' });
  await page.locator('#editable-message-text').waitFor({ timeout: 30000 });
  await page.waitForTimeout(2000);
  const startedAt = Date.now();
  await page.locator('input[type=file]').first().setInputFiles(file.copy);
  const modal = page.locator('.ReactModal__Overlay').filter({ has: page.locator('[data-testid="confirm-button"]') }).first();
  await modal.waitFor({ timeout: 20000 });
  const cancel = () => modal.locator('button[aria-label="انصراف"]').first().click().catch(() => {});
  try {
    if (!(await modal.innerText()).includes(file.name)) throw new Error('The send window does not show the approved file; nothing was sent.');
    if (caption) {
      const box = modal.locator('textarea').first();
      await box.fill(caption);
      if ((await box.inputValue()).trim() !== caption.trim()) throw new Error('The caption does not match the approved text; nothing was sent.');
    }
  } catch (e) {
    await cancel();
    throw e;
  }
  // Watch the upload itself: closing the browser while it runs cancels it (the message then stays
  // "pending" in Bale and never reaches the chat), so keep waiting as long as bytes keep going out.
  up.t0 = Date.now();
  await modal.locator('[data-testid="confirm-button"]').first().click();

  const t0 = up.t0;
  const STALL = 120_000;              // no upload traffic for this long = stalled
  const CAP = 30 * 60_000;            // never wait longer than this in total
  let state = null;
  try {
    while (Date.now() - t0 < CAP && Date.now() - up.last < STALL) {
      await page.waitForTimeout(2000);
      const found = await page.evaluate(new Function('args', `return (async () => {${IDB_HELPERS}
        const q = await open('query-db');
        const rows = q.objectStoreNames.contains('peer_' + args.key) ? await all(q, 'peer_' + args.key) : [];
        q.close();
        const m = rows.find((r) => {
          const d = r.data?.message?.documentMessage;
          return r.data?.isOut && r.date >= args.since - 60000 && d && d.name === args.name && d.fileSize === args.size;
        });
        return m ? { state: m.data.state ?? null, fileId: !!m.data.message.documentMessage.fileId } : null;
      })()`), { key, since: startedAt, name: file.name, size: file.size });
      state = found;
      // The size/percent texts shown in the chat change while the upload advances.
      const shownNow = await page.evaluate(() => (document.body.innerText.match(/[\d۰-۹٫.,]+\s*(?:[%٪]|KB|MB|کیلوبایت|مگابایت)/g) ?? []).join('|')).catch(() => up.shown);
      if (shownNow !== up.shown) { up.shown = shownNow; up.last = Date.now(); }
      if (found?.fileId) { await page.waitForTimeout(1500); return { sent: true }; }
    }
  } finally {
    page.off('websocket', onWs);
    page.off('request', onReq);
    ctx.off('request', onReq);
    page.off('requestfailed', onFail);
    ctx.off('requestfailed', onFail);
  }
  const shown = await page.evaluate(() => (document.body.innerText.match(/[\d۰-۹٫.,]+\s*(?:[%٪]|KB|MB|کیلوبایت|مگابایت)(?:\s*(?:\/|از|of)\s*[\d۰-۹٫.,]+\s*(?:KB|MB|کیلوبایت|مگابایت))?/g) ?? []).slice(-3)).catch(() => []);
  const secs = Math.round((Date.now() - t0) / 1000);
  const why = Date.now() - t0 >= CAP ? `still uploading after ${Math.round(CAP / 60000)} minutes`
    : `no upload traffic for ${STALL / 1000} s`;
  return {
    sent: false,
    detail: `${why}; ${up.wsFrames} WebSocket frames (${Math.round(up.wsBytes / 1024)} KB) and ${up.posts} HTTP uploads (${Math.round(up.bytes / 1024)} KB) for a ${Math.round(file.size / 1024)} KB file in ${secs} s, `
      + `responses ${JSON.stringify(up.codes)}, ${up.failed} failed; message ${state ? `in chat (state ${state.state}, no server file yet)` : 'not in chat'}; `
      + `progress shown ${JSON.stringify(shown)}; requests ${up.log.map((e) => `[${e.t}s ${e.m} ${e.w} ${e.len}B ${e.st}]`).join(' ')}`,
  };
}
