// Development aid: in WhatsApp's "Message yourself", opens the attach menu, picks <file> as a
// document (or as media with "media"), prints the preview screen's structure, then closes it.
// Nothing is sent.
import { withWhatsApp, listChats, openChat } from '../src/whatsapp/scraper.js';
const file = process.argv[2], asMedia = process.argv[3] === 'media';
const outline = (page) => page.evaluate(() => {
  const d = (e) => e.tagName.toLowerCase() + (e.getAttribute('aria-label') ? `[aria-label=${e.getAttribute('aria-label')}]` : '')
    + (e.getAttribute('title') ? `[title=${e.getAttribute('title')}]` : '') + (e.dataset.icon ? `[data-icon=${e.dataset.icon}]` : '')
    + (e.dataset.testid ? `[testid=${e.dataset.testid}]` : '');
  const vis = (e) => e.checkVisibility?.() ?? !!e.offsetParent;
  return {
    footerButtons: [...document.querySelectorAll('footer button, footer [role=button], footer [data-icon]')].filter(vis).map(d).slice(0, 12),
    menu: [...document.querySelectorAll('[role=application] li, [role=menu] [role=menuitem], ul li[role=button], div[role=button][aria-label]')].filter(vis)
      .map((e) => d(e) + ' «' + e.innerText.trim().slice(0, 25) + '»').slice(0, 14),
    fileInputs: [...document.querySelectorAll('input[type=file]')].map((e) => 'accept=' + e.accept + ' multiple=' + e.multiple),
    sendIcons: [...document.querySelectorAll('[data-icon*=send], [aria-label=Send], [aria-label="ارسال"]')].filter(vis).map(d),
    // Only inside the open chat / media editor (#main and overlays), never the chat list (#side, #pane-side).
    previewTexts: [...document.querySelectorAll('[data-icon*=document], [title]')].filter((e) => vis(e) && !e.closest('#side, #pane-side'))
      .map((e) => d(e).replace(/\[title=[^\]]*\]/, '[title]')).slice(0, 10),
    captionEditors: [...document.querySelectorAll('[contenteditable=true]')].filter(vis).map((e) => (e.dataset.testid ?? e.tagName.toLowerCase()) + ' ' + (e.getAttribute('aria-placeholder') ?? '')),
  };
});
await withWhatsApp(async (page) => {
  const self = (await listChats(page)).find((c) => c.kind === 'saved');
  await openChat(page, self);
  console.log('chat open:', JSON.stringify(await outline(page), null, 1));
  const attach = page.locator('footer [data-icon="plus-rounded"], footer [data-icon="plus"], footer [aria-label="Attach"], footer [title="Attach"], footer [aria-label="پیوست"]').first();
  console.log('attach found:', await attach.count());
  await attach.click();
  await page.waitForTimeout(1200);
  console.log('menu open:', JSON.stringify(await outline(page), null, 1));
  if (!file) return;
  const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 10000 }),
    page.locator(asMedia ? 'button[aria-label="Photos & videos"]' : 'button[aria-label="Document"]').first().click()]);
  await chooser.setFiles(file);
  await page.waitForTimeout(3000);
  console.log('preview:', JSON.stringify(await outline(page), null, 1));
  const name = file.split('/').pop();
  console.log('file name visible outside the chat list:', await page.evaluate((name) => [...document.querySelectorAll('body *')]
    .some((e) => !e.closest('#side, #pane-side') && (e.checkVisibility?.() ?? true) && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() === name)), name));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1500);
  console.log('after Escape sendIcons:', JSON.stringify((await outline(page)).sendIcons));
});
