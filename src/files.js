// Files to send: checked, then snapshotted into a private folder so that what the person approves
// (name, size, SHA-256, preview) is byte for byte what gets uploaded, even if the original changes
// or is swapped for a symlink after the approval window opened.
import { createHash } from 'node:crypto';
import { copyFileSync, lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, chmodSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DATA_DIR } from './paths.js';

const HOME = os.homedir();

// Never sent, whatever the approval: credentials, keychains, browser and messenger sessions.
const BUILTIN_BLOCKED = [
  '.ssh', '.gnupg', '.aws', '.azure', '.kube', '.docker', '.config/gcloud', '.netrc', '.npmrc', '.pypirc',
  'Library/Keychains', 'Library/Cookies', 'Library/Application Support/Google/Chrome',
  'Library/Application Support/Firefox', 'Library/Application Support/BraveSoftware',
  'Library/Containers/com.apple.Safari', 'Library/Group Containers/6N38VWS5BX.ru.keepcoder.Telegram',
].map((p) => path.join(HOME, p));

const PHOTO = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic']);
const VIDEO = new Set(['.mp4', '.mov', '.m4v', '.webm']);

const under = (p, dir) => p === dir || p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep);

/** 'photo' | 'video' | 'document' from the extension. */
export function fileKind(name) {
  const ext = path.extname(name).toLowerCase();
  return PHOTO.has(ext) ? 'photo' : VIDEO.has(ext) ? 'video' : 'document';
}

/**
 * Validates `requested` and copies it into a private temp folder.
 * Returns {name, realPath, size, sha256, kind, copy, cleanup()}; throws with a reason the caller may show.
 */
// File types a messenger itself refuses. Bale blocks APK files: the upload stays pending in Bale web and the
// file never reaches the recipient, so the gate refuses them before anyone is asked.
const MESSENGER_REFUSES = {
  bale: [{ test: /\.apk$/i, why: 'Bale does not allow sending APK files (the upload stays pending and never reaches the recipient). Send it on Telegram or WhatsApp instead.' }],
};

/** Why `messenger` cannot take a file named `name`, or null when it can. */
export function messengerRefuses(messenger, name) {
  return (MESSENGER_REFUSES[messenger] ?? []).find((r) => r.test.test(name))?.why ?? null;
}

export function prepareFile(requested, { maxFileMB, blockedPaths = [] }) {
  if (typeof requested !== 'string' || !path.isAbsolute(requested)) throw new Error('The file path must be absolute.');
  let real;
  try { real = realpathSync(requested); } catch { throw new Error('File not found.'); }
  const st = lstatSync(real);
  if (!st.isFile()) throw new Error('Only regular files can be sent.');
  if (st.size === 0) throw new Error('The file is empty.');
  if (st.size > maxFileMB * 1024 * 1024) throw new Error(`The file is larger than the ${maxFileMB} MB limit.`);
  const blocked = [...BUILTIN_BLOCKED, DATA_DIR, ...blockedPaths.map((p) => p.replace(/^~(?=$|\/)/, HOME))];
  if (blocked.some((b) => under(real, b) || under(real.toLowerCase(), b.toLowerCase()))) {
    throw new Error('Files from that folder are never sent (credentials, keychains, browser or messenger sessions, or blockedPaths in config.json).');
  }

  const tmpRoot = path.join(DATA_DIR, 'tmp');
  mkdirSync(tmpRoot, { recursive: true });
  chmodSync(tmpRoot, 0o700);
  const dir = mkdtempSync(path.join(tmpRoot, 'send-'));
  const cleanup = () => rmSync(dir, { recursive: true, force: true });
  try {
    const name = path.basename(real);
    const copy = path.join(dir, name);
    copyFileSync(real, copy);
    chmodSync(copy, 0o600);
    const data = readFileSync(copy);
    if (data.length !== st.size) throw new Error('The file changed while it was being copied.');
    const sha256 = createHash('sha256').update(data).digest('hex');
    return { name, realPath: real, size: data.length, sha256, kind: fileKind(name), copy, cleanup };
  } catch (e) {
    cleanup();
    throw e;
  }
}

/** Human-readable size, e.g. 7.6 MB. */
export const fmtSize = (n) => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;
