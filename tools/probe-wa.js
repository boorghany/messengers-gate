// Development aid for WhatsApp Web: login state, storage names/counts, and a masked outline of
// the chat list and of three messages in the newest chat (letters -> x, digits -> 9).
import { openWhatsApp } from '../src/whatsapp/browser.js';
const { context, page } = await openWhatsApp({ headless: true });
const ok = await page.waitForSelector('#pane-side', { timeout: 60000 }).then(() => true, () => false);
const mask = (s) => String(s).replace(/[0-9۰-۹]/g, '9').replace(/[\p{L}\p{M}]/gu, 'x');
console.log('logged in (chat pane):', ok, 'title shape:', mask(await page.title()).slice(0, 40));
if (!ok) {
  console.log('visible text sample:', mask(await page.evaluate(() => document.body.innerText.slice(0, 200))).replace(/\n/g, ' | '));
  await context.close(); process.exit(0);
}
await page.waitForTimeout(5000);
const out = await page.evaluate(async () => {
  const mask = (s) => String(s).replace(/[0-9۰-۹]/g, '9').replace(/[\p{L}\p{M}]/gu, 'x');
  const dbs = [];
  for (const { name } of await indexedDB.databases()) {
    const db = await new Promise((res) => { const q = indexedDB.open(name); q.onsuccess = () => res(q.result); q.onerror = () => res(null); });
    if (!db) continue;
    const stores = [];
    for (const s of db.objectStoreNames) {
      const c = await new Promise((res) => { const r = db.transaction(s).objectStore(s).count(); r.onsuccess = () => res(r.result); r.onerror = () => res(-1); });
      stores.push(`${s}:${c}`);
    }
    dbs.push(`${name} [${stores.join(', ')}]`);
    db.close();
  }
  const pane = document.querySelector('#pane-side');
  const rows = pane.querySelectorAll('[role="listitem"], [role="row"]');
  const first = rows[0];
  const lines = [];
  const walk = (e, d) => {
    if (lines.length > 40 || d > 10) return;
    const own = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).filter(Boolean).join(' ');
    const at = [...e.attributes].filter((a) => /^(role|aria-|data-|title|dir)/.test(a.name)).map((a) => `${a.name}="${/title|aria-label|data-id/.test(a.name) ? mask(a.value).slice(0, 40) : a.value.slice(0, 30)}"`).join(' ');
    lines.push(`${'  '.repeat(d)}<${e.tagName.toLowerCase()} ${at}>${own ? ' "' + mask(own).slice(0, 30) + '"' : ''}`);
    for (const c of e.children) walk(c, d + 1);
  };
  if (first) walk(first, 0);
  return { dbs, rowCount: rows.length, roles: [...new Set([...pane.querySelectorAll('[role]')].map((e) => e.getAttribute('role')))], lines };
});
console.log('IDB:', out.dbs.join('\n     '));
console.log('chat rows:', out.rowCount, 'roles:', out.roles.join(','));
console.log(out.lines.join('\n'));
await context.close();
