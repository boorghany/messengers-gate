// Development aid: lists conversations (count only) and reads conversation #idx for the
// last N minutes, printing masked output (letters -> x, digits -> 9).
import { withGMessages, listChats, readChat } from '../src/gmessages/scraper.js';
const idx = Number(process.argv[2] ?? 0), minutes = Number(process.argv[3] ?? 10080);
const mask = (s) => String(s).replace(/[0-9۰-۹]/g, '9').replace(/[\p{L}\p{M}]/gu, 'x');
await withGMessages(async (page) => {
  const t0 = Date.now();
  const chats = await listChats(page);
  console.log('conversations:', chats.length, 'in', Date.now() - t0, 'ms; keys ok:', chats.every((c) => /^[\w-]+$/.test(c.key)));
  const c = chats[idx];
  const since = new Date(Date.now() - minutes * 60000);
  const r = await readChat(page, c.key, c.title, since, 500);
  console.log('read', r.messages.length, 'reachedCutoff', r.reachedCutoff);
  const fmt = (d) => d.toLocaleString('sv-SE', { timeZone: 'Asia/Tehran' }).slice(0, 16);
  for (const m of r.messages.slice(-12)) console.log(fmt(m.time), m.time >= since ? 'IN ' : 'OLD', m.sender === 'me' ? 'me' : 'other', mask(m.text).slice(0, 60).replace(/\n/g, ' '));
});
