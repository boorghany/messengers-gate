// Development aid: masked outline of the Google Messages conversation list items and
// the grammar of message aria-label tails (letters kept only in the trailing date phrase).
import { openGMessages } from '../src/gmessages/browser.js';
const { context, page } = await openGMessages({ headless: true });
await page.waitForSelector('mws-conversation-list-item', { timeout: 30000 });
await page.waitForTimeout(3000);
const out = await page.evaluate(() => {
  const mask = (s) => s.replace(/[0-9۰-۹]/g, '9').replace(/[\p{L}\p{M}]/gu, 'x');
  const item = document.querySelector('mws-conversation-list-item');
  const lines = [];
  const walk = (e, d) => {
    if (lines.length > 60 || d > 14) return;
    const own = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).filter(Boolean).join(' ');
    const at = [...e.attributes].filter((a) => !/^(style|src|jslog|_ng)/.test(a.name))
      .map((a) => `${a.name}="${/aria-label|title/.test(a.name) ? mask(a.value) : a.name === 'href' ? a.value.replace(/\d/g, '9') : a.value.slice(0, 60)}"`).join(' ');
    lines.push(`${'  '.repeat(d)}<${e.tagName.toLowerCase()} ${at}>${own ? ' "' + mask(own).slice(0, 40) + '"' : ''}`);
    for (const c of e.children) walk(c, d + 1);
  };
  if (item) walk(item, 0);
  return lines;
});
console.log(out.join('\n'));
await page.locator('mws-conversation-list-item').first().click();
await page.waitForSelector('mws-message-wrapper', { timeout: 20000 });
await page.waitForTimeout(3000);
const tails = await page.evaluate(() => {
  const res = new Set();
  for (const p of document.querySelectorAll('mws-message-wrapper [aria-label]')) {
    const v = p.getAttribute('aria-label');
    const m = v.match(/\.\s*([A-Za-z ]+[A-Za-z]+ [0-9]{1,2}, [0-9]{4} [A-Za-z]+ [0-9:]+\s*[APM.]*)\s*$/);
    res.add((p.tagName.toLowerCase()) + ' :: ' + (m ? m[1].replace(/\d/g, '9') : 'NO-TAIL ' + v.slice(-30).replace(/[0-9]/g, '9').replace(/[\p{L}]/gu, 'x')));
  }
  let sc = document.querySelector('mws-message-wrapper');
  while (sc && !(sc.scrollHeight > sc.clientHeight + 10 && /auto|scroll/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
  const firstWrap = document.querySelector('mws-message-wrapper');
  return { tails: [...res].slice(0, 15), scroller: sc ? sc.tagName.toLowerCase() + '.' + sc.className : null,
    count: document.querySelectorAll('mws-message-wrapper').length, url: location.pathname.replace(/\d/g, '9'),
    header: document.querySelector('[data-e2e-conversation-name], .title-container h2, mws-conversation-header h2')?.tagName };
});
console.log(JSON.stringify(tails, null, 1));
await context.close();
