// Development aid: picks a file through the attach menu in Saved Messages, prints the send-media
// popup structure, then cancels it with Escape. Nothing is sent. Usage: node tools/probe-tg-attach.js <file> [photo]
import { withTelegram, listChats, openChat } from '../src/telegram/scraper.js';
const file = process.argv[2], asPhoto = process.argv[3] === 'photo';
await withTelegram(async (page) => {
  const saved = (await listChats(page)).find((c) => c.kind === 'saved');
  await openChat(page, saved);
  
  await page.locator('.attach-file').first().click();
  await page.waitForTimeout(800);
  console.log('menu item html:', await page.evaluate(() => [...document.querySelectorAll('.btn-menu-item')].filter((e) => e.offsetParent).slice(0, 2).map((e) => e.outerHTML.replace(/<svg[\s\S]*?<\/svg>/g, '<svg/>').slice(0, 300))));
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser', { timeout: 10000 }),
    page.locator('.btn-menu-item >> visible=true').nth(asPhoto ? 0 : 1).click(),
  ]);
  console.log('chooser multiple:', chooser.isMultiple());
  await chooser.setFiles(file);
  await page.waitForTimeout(2000);
  console.log(await page.evaluate(() => {
    const cls = (e) => e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).join('.') : '');
    return [...document.querySelectorAll('.popup')].filter((e) => e.checkVisibility()).map((p) => ({ popup: cls(p),
      title: p.querySelector('.popup-title')?.textContent.trim(),
      buttons: [...p.querySelectorAll('button')].map((b) => cls(b) + ' «' + b.textContent.trim().slice(0, 25) + '»'),
      editors: [...p.querySelectorAll('[contenteditable]')].map(cls),
      docs: [...p.querySelectorAll('.document-name, .document-size, img, .popup-item-media')].map((e) => cls(e) + ' «' + e.textContent.trim().slice(0, 30) + '»').slice(0, 6) }));
  }));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(800);
  console.log('popup still open after Escape:', await page.locator('.popup-new-media >> visible=true').count());
});
