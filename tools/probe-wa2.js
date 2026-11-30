// Development aid: opens the newest private WhatsApp chat (or group with arg "group") and prints a
// masked outline of the last three messages, the pre-plain-text format, composer and send button.
import { withWhatsApp, listChats } from '../src/whatsapp/scraper.js';
const want = process.argv[2] ?? 'private';
const mask = (s) => String(s).replace(/[0-9۰-۹]/g, '9').replace(/[\p{L}\p{M}]/gu, 'x');
await withWhatsApp(async (page) => {
  const chats = await listChats(page);
  const by = {}; for (const c of chats) by[c.kind] = (by[c.kind] || 0) + 1;
  console.log('chats', chats.length, JSON.stringify(by), 'privates with phone', chats.filter((c) => c.kind === 'private' && c.phone).length);
  const c = chats.filter((x) => x.kind === want && (want !== 'private' || x.phone)).sort((a, b) => b.date - a.date)[0];
  if (want === 'private') {
    await page.goto(`https://web.whatsapp.com/send?phone=${c.phone}`, { waitUntil: 'domcontentloaded' });
  } else {
    const box = page.locator('#side input[data-tab="3"]').first();
    await box.click(); await page.keyboard.insertText(c.title); await page.waitForTimeout(2500);
    const hit = page.locator(`#pane-side span[title="${c.title.replace(/"/g, '\\"')}"]`).first();
    console.log('search hits', await page.locator(`#pane-side span[title="${c.title.replace(/"/g, '\\"')}"]`).count());
    await hit.click();
  }
  const ok = await page.waitForSelector('#main [data-pre-plain-text], #main footer', { timeout: 60000 }).then(() => true, () => false);
  await page.waitForTimeout(4000);
  console.log('opened', ok);
  console.log(JSON.stringify(await page.evaluate(() => {
    const mask = (s) => String(s).replace(/[0-9۰-۹]/g, '9').replace(/[\p{L}\p{M}]/gu, 'x');
    const main = document.querySelector('#main');
    const pre = [...main.querySelectorAll('[data-pre-plain-text]')];
    const ids = [...main.querySelectorAll('[data-id]')].map((e) => e.getAttribute('data-id'));
    let sc = pre[0]; while (sc && !(sc.scrollHeight > sc.clientHeight + 10 && /auto|scroll/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
    const comp = main.querySelector('footer [contenteditable="true"]');
    const send = [...main.querySelectorAll('footer button, footer [role=button]')].map((b) => (b.getAttribute('aria-label') || '') + '|' + (b.dataset.testid || '') + '|' + (b.querySelector('[data-icon]')?.dataset.icon || ''));
    const nums = pre.map((e) => e.getAttribute('data-pre-plain-text').match(/\[(\d+):(\d+)[^,]*, (\d+)[/.](\d+)[/.](\d+)\]/)).filter(Boolean);
    const inout = pre.map((e) => { const r = e.closest('.message-in, .message-out'); return r ? (r.classList.contains('message-out') ? 'out' : 'in') : '?'; });
    return {
      dateFieldMax: nums.length ? [Math.max(...nums.map((m) => +m[3])), Math.max(...nums.map((m) => +m[4]))] : null,
      inout: [...new Set(inout)],
      icons: (() => { const m = {}; for (const e of main.querySelectorAll('[data-pre-plain-text]')) { const row = e.closest('[role="row"]') ?? e.closest('[data-id]'); const icons = [...(row?.querySelectorAll('[data-icon]') ?? [])].map((i) => i.dataset.icon).join('+') || 'none'; m[icons] = (m[icons] || 0) + 1; } return m; })(),
      rowsWithDataId: main.querySelectorAll('[role="row"] [data-id]').length, rows: main.querySelectorAll('[role="row"]').length,
      ownNameMatches: (() => { const names = [...main.querySelectorAll('[data-pre-plain-text]')].map((e) => e.getAttribute('data-pre-plain-text').replace(/^\[[^\]]*\] /, '').replace(/: $/, '')); return new Set(names).size; })(),
      preCount: pre.length,
      preShapes: [...new Set(pre.slice(-6).map((e) => e.getAttribute('data-pre-plain-text').replace(/[0-9]/g, '9').replace(/\] .*: $/, '] NAME: ')))],
      idShapes: [...new Set(ids.slice(-8).map((x) => x.replace(/[0-9A-F]{6,}/g, 'H').replace(/\d+/g, 'N')))],
      scroller: sc ? sc.tagName.toLowerCase() + '.' + [...sc.classList].slice(0, 2).join('.') + ' role=' + sc.getAttribute('role') : null,
      composer: comp ? [...comp.attributes].filter((a) => /aria|data-tab|role|title/.test(a.name)).map((a) => a.name + '=' + mask(a.value)).join(' ') : null,
      footerButtons: send,
      textSpans: pre.slice(-2).map((e) => [...e.querySelectorAll('span.selectable-text, [data-testid="selectable-text"], span[dir]')].map((s) => s.className.split(' ').slice(0, 2).join('.') + (s.dataset.testid ? '#' + s.dataset.testid : '')).slice(0, 3)),
    };
  }), null, 1));
});
