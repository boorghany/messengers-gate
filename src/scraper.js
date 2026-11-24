// Reads Bale data from the web client's own local database (IndexedDB) inside
// the dedicated, logged-in Chrome profile. Read-only: never sends anything.
//
// Layout found in web.bale.ai (2026-11):
//   db/short_dialogs   {id, peer:{type,id}, date}   id = chat key used in /chat?uid=<id>
//   db/users           {id, name, localName, nick}  peer.type 1
//   db/groups          {id, title, nick, groupType} peer.type 2 (groups and channels)
//   query-db/peer_<key> {rid, date(ms), data:{senderUid, isOut, message:{textMessage|documentMessage|...}}}
//   query-db/_meta     {unique_id:<key>, ranges:[{start,end}], loaded_start}
import { openBale } from './browser.js';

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
    if (!ready) throw new Error('Bale web is not logged in. The person must run `npm run login` in ~/bale-gate.');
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
    return dialogs.map((d) => {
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
    const text = (m) => {
      if (!m) return '[empty]';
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
    })).filter((m) => m.text !== null).sort((a, b) => a.date - b.date);
  })()`), [key, since.getTime()]);

  return { messages: rows.map((r) => ({ ...r, time: new Date(r.date) })), reachedCutoff };
}
