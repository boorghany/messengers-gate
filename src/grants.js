// Standing send permissions ("from now on, don't ask me"), granted only by a click in the approval window
// and revoked from the app's menu or the CLI. Kept in grants.json in the private data folder and read on
// every request, so a revocation applies at once (no reconnect).
//
// A grant is { id, messenger, kind: 'message' | 'file', chat: { key, title } | null, createdAt }.
// chat = null means any chat of that messenger, but only when the requested name matches exactly one chat
// exactly; anything less certain still opens the window.
import { readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { DATA_DIR, ensureDataDir } from './paths.js';

export const GRANTS_FILE = path.join(DATA_DIR, 'grants.json');

/** message_send → 'message'; message_send_file / message_send_files → 'file'. */
export const kindOf = (action) => (action === 'send' ? 'message' : 'file');

export function listGrants() {
  if (!existsSync(GRANTS_FILE)) return [];
  try {
    const g = JSON.parse(readFileSync(GRANTS_FILE, 'utf8'));
    return Array.isArray(g) ? g.filter((x) => x && x.id && x.messenger && x.kind) : [];
  } catch {
    return [];   // unreadable file = no standing permissions (the window asks)
  }
}

function save(grants) {
  ensureDataDir();
  const tmp = GRANTS_FILE + '.tmp';
  writeFileSync(tmp, JSON.stringify(grants, null, 2) + '\n', { mode: 0o600 });
  renameSync(tmp, GRANTS_FILE);
}

export function addGrant(messenger, kind, chat) {
  const grants = listGrants();
  const c = chat ? { key: String(chat.key), title: chat.title } : null;
  const same = grants.find((g) => g.messenger === messenger && g.kind === kind
    && (g.chat ? c && g.chat.key === c.key : !c));
  if (same) return same;
  const g = { id: randomBytes(4).toString('hex'), messenger, kind, chat: c, createdAt: new Date().toISOString() };
  save([...grants, g]);
  return g;
}

/** Removes one grant by id, or all with 'all'. Returns how many were removed. */
export function revokeGrants(ids) {
  const grants = listGrants();
  const keep = ids.includes('all') ? [] : grants.filter((g) => !ids.includes(g.id));
  save(keep);
  return grants.length - keep.length;
}

/**
 * The chat a standing permission allows for this request, or null (ask the person).
 * candidates: ranked by rankChats (score 1 = exact name match, plus at most 0.03 for recent activity).
 */
export function autoApproved(messenger, kind, candidates) {
  const top = candidates[0];
  if (!top) return null;
  const grants = listGrants().filter((g) => g.messenger === messenger && g.kind === kind);
  // A grant for one chat: only when that chat is the best match for the requested name.
  const forChat = grants.find((g) => g.chat && g.chat.key === String(top.key) && g.chat.title === top.title);
  if (forChat) return { chat: top, grant: forChat };
  // A grant for the whole messenger: only for an exact name match that no other chat shares.
  const any = grants.find((g) => !g.chat);
  const exact = candidates.filter((c) => c.score >= 1);
  if (any && exact.length === 1 && exact[0] === top) return { chat: top, grant: any };
  return null;
}

export const KIND_FA = { message: 'پیام', file: 'فایل' };

export function describeGrant(g, labels = {}) {
  const where = g.chat ? `«${g.chat.title}»` : `هر گفتگو (نام دقیق)`;
  return `${labels[g.messenger] ?? g.messenger} — ارسال ${KIND_FA[g.kind] ?? g.kind} به ${where} — از ${g.createdAt.slice(0, 10)}`;
}
