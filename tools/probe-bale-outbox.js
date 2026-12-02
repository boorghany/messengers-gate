// Development aid: for one Bale chat (matched by a name fragment), prints the shape of the last
// outgoing messages in Bale web's local database: age, message type, field names, file size, whether a
// server file id exists and whether the name equals <fileName>. No texts, names or ids are printed.
//   node tools/probe-bale-outbox.js <chat name fragment | saved> [fileName]
import { withBale, listChats } from '../src/bale/scraper.js';
const [frag, fileName = ''] = process.argv.slice(2);
await withBale(async (page) => {
  const chats = await listChats(page);
  const hits = frag === 'saved' ? chats.filter((c) => c.kind === 'saved') : chats.filter((c) => c.title.includes(frag));
  console.log('matching chats:', hits.length);
  if (hits.length !== 1) return;
  const key = hits[0].key;
  await page.goto(`https://web.bale.ai/chat?uid=${key}`, { waitUntil: 'domcontentloaded' });
  await page.locator('#editable-message-text').waitFor({ timeout: 30000 });
  await page.waitForTimeout(3000);
  const out = await page.evaluate(async ({ key, fileName }) => {
    const db = await new Promise((res, rej) => { const r = indexedDB.open('query-db'); r.onsuccess = () => res(r.result); r.onerror = rej; });
    const s = 'peer_' + key;
    if (!db.objectStoreNames.contains(s)) return 'no store';
    const rows = await new Promise((res) => { const r = db.transaction(s).objectStore(s).getAll(); r.onsuccess = () => res(r.result); });
    db.close();
    return rows.filter((r) => r.data?.isOut).sort((a, b) => b.date - a.date).slice(0, 5).map((r) => {
      const m = r.data?.message ?? {};
      const type = Object.keys(m)[0];
      const d = m.documentMessage;
      return {
        ageMin: Math.round((Date.now() - r.date) / 60000), types: Object.keys(m).filter((k) => m[k]),
        doc: d ? { size: d.fileSize, sizeType: typeof d.fileSize, hasFileId: !!d.fileId, nameMatches: d.name === fileName } : null,
        state: r.data?.state ?? r.state ?? r.data?.status ?? null,
      };
    });
  }, { key, fileName });
  console.log(JSON.stringify(out));
  // Anything in the chat view that looks like an upload in progress or a failed send.
  console.log('ui:', JSON.stringify(await page.evaluate(() => ({
    progress: document.querySelectorAll('[class*="progress" i], [role=progressbar], circle').length,
    failed: [...document.querySelectorAll('[aria-label], [title]')].map((e) => e.getAttribute('aria-label') || e.getAttribute('title'))
      .filter((t) => /fail|error|retry|خطا|ناموفق|ارسال مجدد|تلاش/i.test(t)).slice(0, 5),
  }))));
});
