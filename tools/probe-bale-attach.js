// Development aid: in Bale's Saved Messages, prints the composer's buttons and the send-file dialog
// after picking <file> (class names, aria labels, short texts), then cancels with Escape. Nothing is sent.
import { withBale, listChats } from '../src/bale/scraper.js';
const file = process.argv[2];
const outline = (page) => page.evaluate(() => {
  const d = (e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).slice(0, 3).join('.') : '')
    + (e.getAttribute('aria-label') ? `[aria-label=${e.getAttribute('aria-label')}]` : '') + (e.dataset.testid ? `[testid=${e.dataset.testid}]` : '');
  const vis = (e) => e.checkVisibility?.() ?? !!e.offsetParent;
  const box = document.querySelector('#editable-message-text');
  let foot = box; for (let i = 0; i < 6 && foot?.parentElement; i++) foot = foot.parentElement;
  return {
    composerButtons: foot ? [...foot.querySelectorAll('button, [role=button], [aria-label]')].filter(vis).map(d).slice(0, 15) : [],
    fileInputs: [...document.querySelectorAll('input[type=file]')].map((e) => d(e) + ' accept=' + e.accept + ' multiple=' + e.multiple),
    dialogs: [...document.querySelectorAll('[role=dialog], .modal, [class*="Modal"], [class*="modal"], [class*="Dialog"]')].filter(vis).map((p) => ({
      el: d(p), text: p.innerText.replace(/\s+/g, ' ').slice(0, 160),
      buttons: [...p.querySelectorAll('button, [role=button]')].filter(vis).map((b) => d(b) + ' «' + b.innerText.trim().slice(0, 20) + '»'),
      editors: [...p.querySelectorAll('[contenteditable], textarea, input:not([type=file])')].map(d) })).slice(0, 4),
  };
});
await withBale(async (page) => {
  const saved = (await listChats(page)).find((c) => c.kind === 'saved');
  if (!saved) throw new Error('no Saved Messages dialog');
  await page.goto(`https://web.bale.ai/chat?uid=${saved.key}`, { waitUntil: 'domcontentloaded' });
  await page.locator('#editable-message-text').waitFor({ timeout: 30000 });
  await page.waitForTimeout(2500);
  console.log('composer:', JSON.stringify(await outline(page), null, 1));
  if (!file) return;
  const input = page.locator('input[type=file]').first();
  if (await input.count()) await input.setInputFiles(file);
  await page.waitForTimeout(2500);
  console.log('after picking:', JSON.stringify(await outline(page), null, 1));
  await page.locator('[role=dialog] button[aria-label="انصراف"], .ReactModal__Overlay button[aria-label="انصراف"]').first().click();
  await page.waitForTimeout(1000);
  console.log('after cancel:', JSON.stringify((await outline(page)).dialogs));
  // Field names (no values) of document messages stored for this chat, to confirm sends later.
  console.log('documentMessage shape:', await page.evaluate(async (key) => {
    const db = await new Promise((res, rej) => { const r = indexedDB.open('query-db'); r.onsuccess = () => res(r.result); r.onerror = rej; });
    const s = 'peer_' + key;
    if (!db.objectStoreNames.contains(s)) return 'no store';
    const rows = await new Promise((res) => { const r = db.transaction(s).objectStore(s).getAll(); r.onsuccess = () => res(r.result); });
    const docs = rows.filter((r) => r.data?.message?.documentMessage).slice(-2);
    const shape = (o, d = 0) => o && typeof o === 'object' && !ArrayBuffer.isView(o) && !Array.isArray(o) && d < 3
      ? Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'thumb').map(([k, v]) => [k, shape(v, d + 1)])) : typeof o;
    return JSON.stringify({ rowKeys: Object.keys(rows.at(-1) ?? {}), docs: docs.map((r) => shape(r.data.message.documentMessage)) });
  }, saved.key));
});
