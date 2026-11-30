// PreToolUse hook for Claude Code: blocks every tool call that would reach the
// Bale session or the gate's code by a side path (files, shell, browsers, web).
// Install: see README ("Guard hook"). Exit code 2 = deny, reason on stderr.
import { readFileSync } from 'node:fs';
import { DATA_DIR, PKG_DIR } from './paths.js';

let input = '';
try { input = readFileSync(0, 'utf8'); } catch { process.exit(0); }
let call;
try { call = JSON.parse(input); } catch { call = { tool_name: '?', tool_input: input }; }   // fail closed on odd input

const tool = String(call.tool_name ?? '');
if (tool.startsWith('mcp__messengers-gate__')) process.exit(0);    // the gate itself is the allowed path

// Undo shell escaping and quoting so "Application\ Support" and 'Application'' Support' still match.
const haystack = JSON.stringify(call.tool_input ?? {}).toLowerCase()
  .replace(/\\\\/g, '\\').replace(/\\(.)/g, '$1').replace(/["'`]/g, '');
const needles = [
  'messengers-gate/bale',
  'messengers-gate/gmessages',
  'messengers-gate/telegram',
  'messengers-gate/whatsapp',
  DATA_DIR.toLowerCase(),
  'application support/messengers-gate',
  PKG_DIR.toLowerCase(),
  'node_modules/messengers-gate/',
  'messengers-gate-approve',
  'bale.ai',
  'messages.google.com',
  'web.telegram.org',
  'web.whatsapp.com',
];
const hit = needles.find((n) => haystack.includes(n));
if (hit) {
  process.stderr.write(
    `Blocked by messengers-gate guard: this ${tool} call touches "${hit}". ` +
    'Bale chats may only be read through the messengers-gate tools, with the person\'s approval.\n');
  process.exit(2);
}
process.exit(0);
