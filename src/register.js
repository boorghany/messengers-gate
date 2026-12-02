// Registers messengers-gate as a user-scope MCP server for Claude Code, so a fresh install needs
// no terminal: the app calls this the first time it is opened.
//   messengers-gate register [--if-missing]
// Uses the `claude` CLI when one is installed; otherwise adds the entry to ~/.claude.json itself
// (atomic write, backup kept), which is where Claude Code keeps user-scope MCP servers.
// Prints one line: registered | already | failed: <reason>.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, renameSync, writeFileSync, copyFileSync, chmodSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PKG_DIR } from './paths.js';

const NAME = 'messengers-gate';
const HOME = os.homedir();
const CLAUDE_JSON = path.join(HOME, '.claude.json');

/** The command Claude Code should start: the app's own executable inside the bundle, else this CLI. */
function serverCommand() {
  // Bundle layout: <App>.app/Contents/Resources/app (= PKG_DIR) and <App>.app/Contents/MacOS/messengers-gate.
  const exe = path.resolve(PKG_DIR, '..', '..', 'MacOS', 'messengers-gate');
  if (existsSync(exe)) return { command: exe, args: ['serve'] };
  return { command: process.execPath, args: [path.join(PKG_DIR, 'bin', 'messengers-gate.js'), 'serve'] };
}

function findClaude() {
  // MESSENGERS_GATE_CLAUDE overrides the search ('' = pretend no CLI is installed).
  if (process.env.MESSENGERS_GATE_CLAUDE !== undefined) return process.env.MESSENGERS_GATE_CLAUDE || null;
  const candidates = ['/opt/homebrew/bin/claude', '/usr/local/bin/claude', path.join(HOME, '.local/bin/claude'),
    path.join(HOME, '.claude/local/claude'), path.join(HOME, '.npm-global/bin/claude')];
  return candidates.find((c) => existsSync(c)) ?? null;
}

function readClaudeJson() {
  try { return JSON.parse(readFileSync(CLAUDE_JSON, 'utf8')); } catch { return null; }
}

export function isRegistered() {
  const cfg = readClaudeJson();
  return !!cfg?.mcpServers?.[NAME];
}

export function register({ ifMissing = false } = {}) {
  const { command, args } = serverCommand();
  const current = readClaudeJson()?.mcpServers?.[NAME];
  if (ifMissing && current && current.command === command) return 'already';

  const claude = findClaude();
  if (claude) {
    try {
      try { execFileSync(claude, ['mcp', 'remove', '-s', 'user', NAME], { stdio: 'ignore', timeout: 30000 }); } catch {}
      execFileSync(claude, ['mcp', 'add', '-s', 'user', NAME, '--', command, ...args], { stdio: 'ignore', timeout: 30000 });
      if (isRegistered()) return 'registered';
    } catch { /* fall through to editing the file directly */ }
  }

  // No CLI (e.g. only the Claude desktop app): edit ~/.claude.json ourselves.
  const cfg = readClaudeJson() ?? {};
  if (existsSync(CLAUDE_JSON) && readClaudeJson() === null) return 'failed: ~/.claude.json is not valid JSON; not touching it';
  cfg.mcpServers = { ...(cfg.mcpServers ?? {}), [NAME]: { type: 'stdio', command, args, env: {} } };
  try {
    if (existsSync(CLAUDE_JSON)) {
      copyFileSync(CLAUDE_JSON, CLAUDE_JSON + '.messengers-gate-backup');
      chmodSync(CLAUDE_JSON + '.messengers-gate-backup', 0o600);   // the file can hold tokens
    }
    const tmp = `${CLAUDE_JSON}.messengers-gate-${process.pid}`;
    writeFileSync(tmp, JSON.stringify(cfg, null, 2) + '\n', { mode: 0o600 });
    renameSync(tmp, CLAUDE_JSON);
    return isRegistered() ? 'registered' : 'failed: entry not found after writing';
  } catch (e) {
    return `failed: ${e.message}`;
  }
}

