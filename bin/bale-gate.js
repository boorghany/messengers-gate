#!/usr/bin/env node
// bale-gate CLI
//   bale-gate login    one-time QR login in a visible Chrome window
//   bale-gate serve    run the MCP server (stdio); this is what Claude Code starts
//   bale-gate where    print the data folder (session, config, audit log)
//   bale-gate guard    Claude Code PreToolUse hook that blocks side paths to the session
import { DATA_DIR, CONFIG_FILE, LOG_DIR, ensureDataDir } from '../src/paths.js';

const cmd = process.argv[2];
if (cmd === 'serve') {
  await import('../src/server.js');
} else if (cmd === 'login') {
  await import('../src/login.js');
} else if (cmd === 'guard') {
  await import('../src/guard.js');
} else if (cmd === 'where') {
  ensureDataDir();
  console.log(`data:   ${DATA_DIR}\nconfig: ${CONFIG_FILE}\naudit:  ${LOG_DIR}/audit.jsonl`);
} else {
  console.log(`bale-gate: approval-gated, read-only access to Bale chats for Claude Code (macOS)

  bale-gate login   scan the QR code once in a visible Chrome window
  bale-gate serve   start the MCP server (add it with: claude mcp add -s user bale-gate -- bale-gate serve)
  bale-gate where   show where the session, config and audit log are kept
  bale-gate guard   PreToolUse hook for Claude Code (blocks direct access to the session)`);
}
