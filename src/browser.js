// Shared: each messenger gets its own dedicated Chrome profile under
// <data>/<messenger>/profile, so sessions never mix and stay out of Claude's reach.
import { chromium } from 'playwright-core';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ensureDataDir, messengerDir } from './paths.js';

// realKeychain: profiles logged in through plain Chrome (loginWindow) keep cookies encrypted with
// the real macOS keychain, which Playwright's default --use-mock-keychain cannot read.
export async function openProfile({ messenger, url, headless, realKeychain = false }) {
  ensureDataDir();
  const profile = path.join(messengerDir(messenger), 'profile');
  let context;
  try {
    context = await chromium.launchPersistentContext(profile, {
      channel: 'chrome',
      headless,
      viewport: { width: 1280, height: 900 },
      locale: 'fa-IR',
      timezoneId: 'Asia/Tehran',
      args: ['--no-first-run', '--no-default-browser-check'],
      ignoreDefaultArgs: realKeychain ? ['--use-mock-keychain', '--enable-automation'] : undefined,
    });
  } catch (e) {
    if (/ProcessSingleton|already in use|lock/i.test(String(e))) {
      throw new Error(`The ${messenger} profile is in use (is its login window still open?). Close it and retry.`);
    }
    throw e;
  }
  const page = context.pages()[0] ?? (await context.newPage());
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  return { context, page };
}

const CHROME = process.env.MESSENGERS_GATE_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

/**
 * Opens a visible window for a one-time login and resolves when the person quits it.
 * plain: real Chrome with no automation/DevTools flags (Google refuses sign-in in automated
 * browsers); the profile must then be read with realKeychain. Otherwise a Playwright window.
 */
export async function loginWindow({ messenger, url, hint, plain = false }) {
  if (!plain) {
    const { context } = await openProfile({ messenger, url, headless: false });
    console.log(hint);
    await new Promise((resolve) => context.on('close', resolve));
    console.log('Login window closed; session saved in the profile.');
    return;
  }
  ensureDataDir();
  const profile = path.join(messengerDir(messenger), 'profile');
  const child = spawn(CHROME, [
    `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--new-window', url,
  ], { stdio: 'ignore' });
  console.log(hint);
  const code = await new Promise((resolve, reject) => { child.on('exit', resolve); child.on('error', reject); });
  if (code) throw new Error(`Chrome exited with code ${code} (is the ${messenger} profile already open?)`);
  console.log('Login window closed; session saved in the profile.');
}
