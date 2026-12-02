#!/usr/bin/env node
// messengers-gate CLI
//   messengers-gate login bale   one-time QR login in a visible Chrome window
//   messengers-gate serve        run the MCP server (stdio); this is what Claude Code starts
//   messengers-gate where        print the data folder (sessions, config, audit log)
//   messengers-gate register     register the MCP server with Claude Code ([--if-missing])
//   messengers-gate guard        optional Claude Code PreToolUse hook that blocks side paths
import { DATA_DIR, CONFIG_FILE, LOG_DIR, ensureDataDir } from '../src/paths.js';

const [cmd, arg] = process.argv.slice(2);
const MESSENGERS = ['bale', 'gmessages', 'telegram', 'whatsapp'];

if (cmd === 'serve') {
  await import('../src/server.js');
} else if (cmd === 'login') {
  const m = arg ?? 'bale';
  if (!MESSENGERS.includes(m)) { console.error(`Unknown messenger "${m}". Supported: ${MESSENGERS.join(', ')}`); process.exit(1); }
  await import(`../src/${m}/login.js`);
} else if (cmd === 'register') {
  const { register } = await import('../src/register.js');
  console.log(register({ ifMissing: process.argv.includes('--if-missing') }));
} else if (cmd === 'guard') {
  await import('../src/guard.js');
} else if (cmd === 'where') {
  ensureDataDir();
  console.log(`data:   ${DATA_DIR}\nconfig: ${CONFIG_FILE}\naudit:  ${LOG_DIR}/audit.jsonl`);
} else {
  console.log(`messengers-gate: approval-gated access to messenger chats for Claude Code (macOS): read, draft, send messages and files
Supported: ${MESSENGERS.join(', ')}

  messengers-gate login bale   scan the QR code once in a visible Chrome window (also telegram, whatsapp, gmessages)
  messengers-gate register     register with Claude Code (done automatically when the app is first opened)
  messengers-gate serve        start the MCP server (claude mcp add -s user messengers-gate -- messengers-gate serve)
  messengers-gate where        show where sessions, config and audit log are kept
  messengers-gate guard        optional PreToolUse hook for Claude Code (blocks direct access to sessions)`);
}
