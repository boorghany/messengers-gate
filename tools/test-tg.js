// Development aid: lists Telegram chats (counts only) and reads the newest chat of a kind
// (private|group|channel) for the last N minutes, printing masked output.
import { withTelegram, listChats, readChat } from '../src/telegram/scraper.js';
const kind = process.argv[2] ?? 'private', minutes = Number(process.argv[3] ?? 1440);
const mask = (s) => String(s).replace(/[0-9۰-۹]/g, '9').replace(/[\p{L}\p{M}]/gu, 'x');
await withTelegram(async (page) => {
  const chats = await listChats(page);
  const by = {}; for (const c of chats) by[c.kind] = (by[c.kind] || 0) + 1;
  console.log('chats:', chats.length, JSON.stringify(by), 'with drafts:', chats.filter((c) => c.draft).length);
  const c = chats.filter((x) => x.kind === kind).sort((a, b) => b.date - a.date)[0];
  const since = new Date(Date.now() - minutes * 60000);
  const t0 = Date.now();
  const r = await readChat(page, c, since, 500);
  console.log('read', r.messages.length, 'reachedCutoff', r.reachedCutoff, 'in', Date.now() - t0, 'ms');
  const fmt = (d) => d.toLocaleString('sv-SE', { timeZone: 'Asia/Tehran' }).slice(0, 16);
  for (const m of r.messages.slice(-10)) console.log(fmt(m.time), m.time >= since ? 'IN ' : 'OLD', m.sender === 'me' ? 'me' : m.sender === c.title ? 'chat' : 'member:' + mask(m.sender).length, mask(m.text).slice(0, 60).replace(/\n/g, ' '));
});
