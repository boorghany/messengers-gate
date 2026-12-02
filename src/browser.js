// Shared: each messenger gets its own dedicated Chrome profile under
// <data>/<messenger>/profile, so sessions never mix and stay out of Claude's reach.
import { chromium } from 'playwright-core';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ensureDataDir, messengerDir, PKG_DIR } from './paths.js';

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
    if (/distribution 'chrome' is not found|Executable doesn't exist|Chromium distribution/i.test(String(e))) {
      throw new Error('Google Chrome is not installed. Ask the person to install it from https://www.google.com/chrome/ and try again.');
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

const LOGIN_HELP = {
  bale: 'scan the QR code in that window with the Bale app on the phone',
  telegram: 'on the phone open Telegram > Settings > Devices > Link Desktop Device and scan the QR code',
  whatsapp: 'on the phone open WhatsApp > Settings > Linked devices > Link a device and scan the QR code',
  gmessages: 'sign in with Google or scan the QR code with the phone (Messages > Device pairing), then quit that Chrome with Cmd+Q',
};

/**
 * Called when a messenger turns out not to be logged in: opens its visible login window (a separate
 * process, after the caller closed its own browser on the profile) and returns an error that tells
 * Claude what the person has to do. Nothing is read or sent; the person logs in themselves.
 */
export function loginNeeded(messenger, label) {
  try {
    const child = spawn(process.execPath, [path.join(PKG_DIR, 'bin', 'messengers-gate.js'), 'login', messenger],
      { detached: true, stdio: 'ignore' });
    child.unref();
  } catch { /* the message below still tells the person how to log in */ }
  return new Error(`${label} is not logged in yet. A login window has just opened on the Mac: ${LOGIN_HELP[messenger]}, ` +
    'wait until the chats appear, then close the window. Ask the person to do that and tell you when it is done, then try again. ' +
    `(Alternatively: open the Messengers Gate app and choose the ${label} login.)`);
}

// Signs of a login screen (not just a slow load): login-like URL, or a QR code / sign-in page on screen.
const LOGIN_SELECTORS = {
  bale: 'canvas, img[alt*="QR" i], [class*="qr" i], [class*="login" i]',
  telegram: '.page-signQR, .page-sign, .page-signImport, .auth-pages',
  whatsapp: '[data-ref] canvas, canvas[aria-label*="QR" i], [data-testid="qrcode"]',
};

/** True when the page shows the messenger's login screen. */
export async function looksLoggedOut(page, messenger) {
  if (/login|auth|sign|welcome/i.test(new URL(page.url()).pathname + new URL(page.url()).hash)) return true;
  const sel = LOGIN_SELECTORS[messenger];
  return !!sel && (await page.locator(sel).filter({ visible: true }).count().catch(() => 0)) > 0;
}
