// Development aid: opens the newest private dialog (or group with arg "group") headless and
// prints a masked outline of three message bubbles (letters -> x, digits -> 9).
import { openTelegram } from '../src/telegram/browser.js';
const want = process.argv[2] ?? 'user';
const { context, page } = await openTelegram({ headless: true });
await page.waitForSelector('.chatlist-chat', { timeout: 40000 });
const peerId = await page.evaluate(async (want) => {
  const db = await new Promise((res, rej) => { const r = indexedDB.open('tweb-account-1'); r.onsuccess = () => res(r.result); r.onerror = rej; });
  const all = await new Promise((res) => { const r = db.transaction('dialogs').objectStore('dialogs').getAll(); r.onsuccess = () => res(r.result); });
  const d = all.filter((x) => (want === 'user' ? x.peer._ === 'peerUser' : x.peer._ === 'peerChat' || x.peer._ === 'peerChannel'))
    .sort((a, b) => (b.topMessage?.date ?? 0) - (a.topMessage?.date ?? 0))[0];
  return d?.peerId;
}, want);
console.log('peer kind', want, 'id sign', Math.sign(peerId));
const item = await page.$(`.chatlist-chat[data-peer-id="${peerId}"]`); console.log('list item rendered:', !!item); if (item) await item.click(); else await page.goto('https://web.telegram.org/k/#' + peerId);
await page.waitForSelector('.bubble', { timeout: 30000, state: 'attached' }).catch(() => console.log('no .bubble'));
await page.waitForTimeout(3000);
const out = await page.evaluate(() => {
  const mask = (s) => s.replace(/[0-9۰-۹]/g, '9').replace(/[\p{L}\p{M}]/gu, 'x');
  const bubbles = [...document.querySelectorAll('.bubble')];
  const lines = [`bubbles: ${bubbles.length}`, 'attrs: ' + [...new Set(bubbles.flatMap((b) => [...b.attributes].map((a) => a.name)))].join(',')];
  lines.push('classes: ' + [...new Set(bubbles.flatMap((b) => [...b.classList]))].join(','));
  let sc = bubbles[0]; while (sc && !(sc.scrollHeight > sc.clientHeight + 10 && /auto|scroll/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
  lines.push('scroller: ' + (sc ? sc.tagName.toLowerCase() + '.' + [...sc.classList].join('.') : 'none'));
  const input = document.querySelector('.input-message-input[contenteditable]');
  lines.push('input: ' + (input ? input.className : 'none') + ' send-btn: ' + !!document.querySelector('.btn-send'));
  for (const b of bubbles.slice(-3)) {
    const walk = (e, d) => {
      if (d > 7) return;
      const own = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).filter(Boolean).join(' ');
      lines.push(`${'  '.repeat(d)}<${e.tagName.toLowerCase()} .${[...e.classList].slice(0, 4).join('.')}${[...e.attributes].filter((a) => a.name.startsWith('data-')).map((a) => ` ${a.name}="${a.value.replace(/\d/g, '9').slice(0, 15)}"`).join('')}>${own ? ' "' + mask(own).slice(0, 30) + '"' : ''}`);
      for (const c of e.children) walk(c, d + 1);
    };
    walk(b, 0);
  }
  return lines;
});
console.log(out.join('\n'));
await context.close();
