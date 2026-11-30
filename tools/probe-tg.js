// Development aid for Telegram Web K: storage schema (db/store names, counts, key paths,
// value shapes) and custom DOM markers. Prints no content.
import { openTelegram } from '../src/telegram/browser.js';
const { context, page } = await openTelegram({ headless: true });
await page.waitForTimeout(12000);
const shape = (v, d = 0) => v == null ? String(v) : Array.isArray(v) ? `[${v.length ? shape(v[0], d + 1) : ''}]`
  : typeof v === 'object' ? (d > 2 ? 'obj' : '{' + Object.keys(v).slice(0, 25).map((k) => `${k}:${shape(v[k], d + 1)}`).join(', ') + '}') : typeof v;
const info = await page.evaluate(async () => {
  const out = [];
  for (const { name, version } of await indexedDB.databases()) {
    const db = await new Promise((res, rej) => { const r = indexedDB.open(name); r.onsuccess = () => res(r.result); r.onerror = rej; });
    for (const store of db.objectStoreNames) {
      const os = db.transaction(store).objectStore(store);
      const count = await new Promise((res) => { const r = os.count(); r.onsuccess = () => res(r.result); r.onerror = () => res(-1); });
      const sample = await new Promise((res) => { const r = os.openCursor(); r.onsuccess = () => res(r.result ? r.result.value : null); r.onerror = () => res(null); });
      out.push({ db: name, version, store, count, keyPath: os.keyPath, sample });
    }
    db.close();
  }
  const marks = {};
  for (const el of document.querySelectorAll('[class]')) for (const c of el.classList) if (/^(chatlist|chat|bubble|message|input|peer|dialog|row)/.test(c)) marks[c] = (marks[c] || 0) + 1;
  return { url: location.href.replace(/\d{3,}/g, 'N'), ls: Object.keys(localStorage).map((k) => k.replace(/\d{3,}/g, 'N')), idb: out, marks,
    attrs: [...new Set([...document.querySelectorAll('[data-peer-id]')].map((e) => e.tagName.toLowerCase() + '.' + [...e.classList].slice(0, 3).join('.')))].slice(0, 10) };
});
console.log('URL:', info.url);
console.log('localStorage keys:', info.ls.join(', '));
for (const s of info.idb) {
  console.log(`IDB ${s.db} v${s.version} / ${s.store}: count=${s.count} keyPath=${JSON.stringify(s.keyPath)}`);
  if (s.sample) console.log('   shape:', shape(s.sample).slice(0, 600));
}
console.log('class markers:', JSON.stringify(info.marks).slice(0, 1500));
console.log('data-peer-id elements:', info.attrs.join(' | '));
await context.close();
