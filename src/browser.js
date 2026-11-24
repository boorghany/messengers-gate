// Owns the dedicated Chrome profile that holds the Bale web session.
import { chromium } from 'playwright-core';
import { PROFILE_DIR, ensureDataDir } from './paths.js';

export const BALE_URL = 'https://web.bale.ai/';

export async function openBale({ headless }) {
  ensureDataDir();
  const context = await chromium.launchPersistentContext(PROFILE_DIR, {
    channel: 'chrome',
    headless,
    viewport: { width: 1280, height: 900 },
    locale: 'fa-IR',
    timezoneId: 'Asia/Tehran',
    args: ['--no-first-run', '--no-default-browser-check'],
  });
  const page = context.pages()[0] ?? (await context.newPage());
  await page.goto(BALE_URL, { waitUntil: 'domcontentloaded' });
  return { context, page };
}
