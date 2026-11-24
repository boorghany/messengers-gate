// Where things live. Code ships in the package; the Bale session, settings
// and audit log live in a private data folder outside it.
import { fileURLToPath } from 'node:url';
import { mkdirSync, chmodSync, existsSync, writeFileSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const PKG_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = process.env.BALE_GATE_HOME
  || path.join(os.homedir(), 'Library', 'Application Support', 'bale-gate');
export const PROFILE_DIR = path.join(DATA_DIR, 'profile');
export const LOG_DIR = path.join(DATA_DIR, 'logs');
export const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
export const APPROVE_BIN = process.env.BALE_GATE_APPROVE || path.join(PKG_DIR, 'bin', 'bale-approve');

export const DEFAULT_CONFIG = {
  maxMinutes: 1440,          // hard cap on the look-back window
  maxMessages: 500,          // hard cap on returned messages
  approvalTimeoutSec: 120,   // unanswered requests are denied
  maxCandidates: 8,          // chats shown in the approval window
};

export function ensureDataDir() {
  for (const d of [DATA_DIR, PROFILE_DIR, LOG_DIR]) {
    mkdirSync(d, { recursive: true });
    chmodSync(d, 0o700);
  }
  if (!existsSync(CONFIG_FILE)) writeFileSync(CONFIG_FILE, JSON.stringify(DEFAULT_CONFIG, null, 2) + '\n', { mode: 0o600 });
}

export function loadConfig() {
  ensureDataDir();
  return { ...DEFAULT_CONFIG, ...JSON.parse(readFileSync(CONFIG_FILE, 'utf8')) };
}
