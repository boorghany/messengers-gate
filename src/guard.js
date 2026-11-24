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
if (tool.startsWith('mcp__bale-gate__')) process.exit(0);    // the gate itself is the allowed path

// Undo shell escaping and quoting so "Application\ Support" and 'Application'' Support' still match.
const haystack = JSON.stringify(call.tool_input ?? {}).toLowerCase()
  .replace(/\\\\/g, '\\').replace(/\\(.)/g, '$1').replace(/["'`]/g, '');
const needles = [
  'bale-gate/profile',
  DATA_DIR.toLowerCase(),
  'application support/bale-gate',
  PKG_DIR.toLowerCase(),
  '@boorghany/bale-gate/',
  'bale-approve',
  'bale.ai',
];
const hit = needles.find((n) => haystack.includes(n));
if (hit) {
  process.stderr.write(
    `Blocked by bale-gate guard: this ${tool} call touches "${hit}". ` +
    'Bale chats may only be read through the bale_read_chat tool, with the person\'s Touch ID approval.\n');
  process.exit(2);
}
process.exit(0);
