// Development aid for Google Messages web: storage schema (names, field names,
// types, counts) and a masked DOM outline. Letters -> x, digits -> 9; no content.
// Usage: node tools/probe-gm.js [conversationIndex]
import { openGMessages } from '../src/gmessages/browser.js';

const idx = process.argv[2] !== undefined ? Number(process.argv[2]) : null;
const { context, page } = await openGMessages({ headless: true });
await page.waitForTimeout(12000);

const shape = (v, d = 0) => v == null ? String(v) : Array.isArray(v) ? `[${v.length ? shape(v[0], d + 1) : ''}]`
  : typeof v === 'object' ? (d > 3 ? 'obj' : '{' + Object.keys(v).slice(0, 30).map((k) => `${k}:${shape(v[k], d + 1)}`).join(', ') + '}') : typeof v;

const info = await page.evaluate(async () => {
  const out = [];
  for (const { name, version } of await indexedDB.databases()) {
    const db = await new Promise((res, rej) => { const r = indexedDB.open(name); r.onsuccess = () => res(r.result); r.onerror = rej; });
    for (const store of db.objectStoreNames) {
      const os = db.transaction(store).objectStore(store);
      const count = await new Promise((res) => { const r = os.count(); r.onsuccess = () => res(r.result); r.onerror = () => res(-1); });
      const sample = await new Promise((res) => { const r = os.openCursor(); r.onsuccess = () => res(r.result ? r.result.value : null); r.onerror = () => res(null); });
      out.push({ db: name, version, store, count, keyPath: os.keyPath, indexes: [...os.indexNames], sample });
    }
    db.close();
  }
  return { url: location.href.replace(/\d{3,}/g, 'N'), ls: Object.keys(localStorage), idb: out };
});
console.log('URL:', info.url);
console.log('localStorage keys:', info.ls.join(', '));
for (const s of info.idb) {
  console.log(`IDB ${s.db} v${s.version} / ${s.store}: count=${s.count} keyPath=${JSON.stringify(s.keyPath)} indexes=${s.indexes.join(',')}`);
  if (s.sample) console.log('   shape:', shape(s.sample).slice(0, 700));
}

if (idx !== null) {
  const items = await page.$$('mws-conversation-list-item a, mws-conversation-list-item');
  console.log('conversation items:', items.length);
  if (items[idx]) { await items[idx].click(); await page.waitForTimeout(6000); }
}

const dom = await page.evaluate(() => {
  const TIME = /^[0-9۰-۹]{1,2}:[0-9۰-۹]{2}$/;
  const mask = (s) => s.split(/(\s+)/).map((w) => (!w.trim() || TIME.test(w)) ? w
    : w.replace(/[0-9۰-۹]/g, '9').replace(/[\p{L}\p{M}]/gu, 'x')).join('');
  const tags = {}, attrs = {};
  for (const el of document.querySelectorAll('*')) {
    const t = el.tagName.toLowerCase();
    if (t.includes('-')) tags[t] = (tags[t] || 0) + 1;
    for (const a of el.attributes) if (/^(data-|aria-|role$)/.test(a.name)) {
      const k = a.name === 'role' ? `role=${a.value}` : a.name;
      attrs[k] = (attrs[k] || 0) + 1;
    }
  }
  const sample = [];
  const first = document.querySelector('mws-message-wrapper, mws-text-message-part, [data-e2e-message-wrapper]');
  if (first) {
    let el = first; for (let i = 0; i < 2 && el.parentElement; i++) el = el.parentElement;
    const walk = (e, d) => {
      if (sample.length > 120 || d > 12) return;
      const own = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).filter(Boolean).join(' ');
      const at = [...e.attributes].filter((a) => !['style', 'src', 'jslog', '_ngcontent', 'href'].some((p) => a.name.startsWith(p)))
        .map((a) => `${a.name}="${/aria-label|title/.test(a.name) ? mask(a.value) : a.value.slice(0, 50)}"`).join(' ');
      sample.push(`${'  '.repeat(d)}<${e.tagName.toLowerCase()} ${at}>${own ? ' "' + mask(own).slice(0, 50) + '"' : ''}`);
      for (const c of e.children) walk(c, d + 1);
    };
    walk(el, 0);
  }
  return { tags, attrs, sample };
});
console.log('\ncustom tags:', JSON.stringify(dom.tags));
console.log('attributes:', JSON.stringify(dom.attrs));
console.log('\nmessage area sample:\n' + dom.sample.join('\n'));
await context.close();
