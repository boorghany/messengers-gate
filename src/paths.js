// Where things live. Code ships in the package; messenger sessions, settings
// and the audit log live in a private data folder outside it.
import { fileURLToPath } from 'node:url';
import { mkdirSync, chmodSync, existsSync, writeFileSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const PKG_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = process.env.MESSENGERS_GATE_HOME
  || path.join(os.homedir(), 'Library', 'Application Support', 'messengers-gate');
export const LOG_DIR = path.join(DATA_DIR, 'logs');
export const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
export const APPROVE_BIN = process.env.MESSENGERS_GATE_APPROVE || path.join(PKG_DIR, 'bin', 'messengers-gate-approve');

/** Private folder for one messenger's session, e.g. messengerDir('bale'). */
export function messengerDir(name) {
  const d = path.join(DATA_DIR, name);
  mkdirSync(d, { recursive: true });
  chmodSync(d, 0o700);
  return d;
}

export const DEFAULT_CONFIG = {
  maxMinutes: 525600,        // hard cap on the look-back window (1 year)
  maxMessages: 500,          // hard cap on returned messages
  approvalTimeoutSec: 120,   // unanswered requests are denied
  maxCandidates: 8,          // chats shown in the approval window
  maxPhotos: 10,             // photos returned per request (newest first)
  smsMaxConversations: 400,  // Google Messages conversations searched for a name (newest first)
  maxFileMB: 200,            // largest file message_send_file may send
  maxBatchFiles: 20,         // most files message_send_files may send after one approval
  blockedPaths: [],          // extra folders whose files are never sent (on top of the built-in list)
};

export function ensureDataDir() {
  for (const d of [DATA_DIR, LOG_DIR]) {
    mkdirSync(d, { recursive: true });
    chmodSync(d, 0o700);
  }
  if (!existsSync(CONFIG_FILE)) writeFileSync(CONFIG_FILE, JSON.stringify(DEFAULT_CONFIG, null, 2) + '\n', { mode: 0o600 });
}

export function loadConfig() {
  ensureDataDir();
  return { ...DEFAULT_CONFIG, ...JSON.parse(readFileSync(CONFIG_FILE, 'utf8')) };
}
