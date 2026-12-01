#!/usr/bin/env node
// Replaces the template placeholders <VAULT>, <DEV_ROOT> and <TOOLS_DIR> in your copied files, in place.
// Only these three tokens are touched; everything else in the files stays as it is. Prints each change.
//
//   node scripts/fill-templates.mjs --vault ~/brain --dev ~/dev [--tools <path>] [--dry-run] [files...]
//
// Without file arguments it fills the default set: ~/.claude/CLAUDE.md, ~/.claude/settings.json,
// ~/.claude/skills/wrap-up/SKILL.md, ~/.claude/skills/agent-ops/SKILL.md and <vault>/Core/Global-Rules.md.
// --tools defaults to the tools/ folder of this repository. Paths are written with forward slashes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOME = os.homedir();
const args = process.argv.slice(2);
const take = (name) => { const i = args.indexOf(name); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
const dryRun = args.includes('--dry-run') && args.splice(args.indexOf('--dry-run'), 1);
const abs = (f) => path.resolve(f.replace(/^~(?=$|[\\/])/, HOME)).replace(/\\/g, '/');
const vault = take('--vault');
const dev = take('--dev');
const tools = take('--tools') || path.join(REPO, 'tools');
const claudeDir = take('--claude-dir') || path.join(HOME, '.claude');
if (!vault || !dev) {
  console.error('usage: node scripts/fill-templates.mjs --vault <path> --dev <path> [--tools <path>] [--dry-run] [files...]');
  process.exit(1);
}
const values = { '<VAULT>': abs(vault), '<DEV_ROOT>': abs(dev), '<TOOLS_DIR>': abs(tools) };
const files = args.length ? args : [
  path.join(claudeDir, 'CLAUDE.md'), path.join(claudeDir, 'settings.json'),
  path.join(claudeDir, 'skills', 'wrap-up', 'SKILL.md'), path.join(claudeDir, 'skills', 'agent-ops', 'SKILL.md'),
  path.join(abs(vault), 'Core', 'Global-Rules.md'),
];

let changed = 0;
for (const file of files) {
  if (!fs.existsSync(file)) { console.log(`skip (not found) ${file}`); continue; }
  const before = fs.readFileSync(file, 'utf8');
  let after = before;
  for (const [token, value] of Object.entries(values)) after = after.split(token).join(value);
  const n = before.split(/<(?:VAULT|DEV_ROOT|TOOLS_DIR)>/).length - 1;
  if (!n) { console.log(`ok   (nothing to replace) ${file}`); continue; }
  if (file.endsWith('.json')) JSON.parse(after); // never write broken JSON
  if (!dryRun) fs.writeFileSync(file, after, 'utf8');
  changed++;
  console.log(`${dryRun ? 'would fill' : 'filled'} ${n} placeholder(s) in ${file}`);
}
console.log(`\n${changed} file(s) ${dryRun ? 'would change' : 'changed'}. <VAULT>=${values['<VAULT>']} <DEV_ROOT>=${values['<DEV_ROOT>']} <TOOLS_DIR>=${values['<TOOLS_DIR>']}`);
