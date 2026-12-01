#!/usr/bin/env node
// Read-only check of a brain setup: prints one row per checklist ID (docs/09-checklist.md) with ok / partial / missing.
// Changes nothing. Paths come from tools/brain/brain.config.json and the same environment variables as brain.mjs.
//   node scripts/check-setup.mjs            table for humans
//   node scripts/check-setup.mjs --json     machine-readable
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOME = os.homedir();
let cfg = {};
try { cfg = JSON.parse(fs.readFileSync(process.env.BRAIN_CONFIG || path.join(REPO, 'tools', 'brain', 'brain.config.json'), 'utf8')); } catch {}
const resolve = (env, key, def) => path.resolve((process.env[env] || cfg[key] || def).replace(/^~(?=$|[\\/])/, HOME));
const VAULT = resolve('BRAIN_VAULT', 'vault', path.join(HOME, 'brain'));
const CLAUDE = resolve('BRAIN_CLAUDE_DIR', 'claudeDir', path.join(HOME, '.claude'));
const DEV = resolve('BRAIN_DEV_ROOT', 'devRoot', path.join(HOME, 'dev'));

const rows = [];
const add = (id, what, status, detail = '') => rows.push({ id, what, status, detail });
const exists = (...p) => fs.existsSync(path.join(...p));
const read = (...p) => { try { return fs.readFileSync(path.join(...p), 'utf8'); } catch { return ''; } };
const run = (cmd, args, opts = {}) => {
  let r = spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, ...opts });
  if (r.error?.code === 'ENOENT' && process.platform === 'win32') r = spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, shell: true, ...opts });
  return r;
};
const version = (cmd) => { const r = run(cmd, ['--version']); return r.status === 0 ? r.stdout.trim().split('\n')[0] : ''; };

// A. Tools
const claudeV = version('claude');
add('A1', 'Claude Code', claudeV ? 'ok' : 'missing', claudeV);
const nodeMajor = Number(process.versions.node.split('.')[0]);
add('A2', 'Node.js >= 22', nodeMajor >= 22 ? 'ok' : 'missing', process.versions.node);
const gitV = version('git');
add('A3', 'Git', gitV ? 'ok' : 'missing', gitV);

// B. Claude Code configuration
const l0 = read(CLAUDE, 'CLAUDE.md');
const imports = [...l0.matchAll(/^@(.+)$/gm)].map((m) => m[1].trim().replace(/^~(?=$|[\\/])/, HOME));
const broken = imports.filter((f) => !fs.existsSync(f));
add('B1', 'L0 ~/.claude/CLAUDE.md imports vault notes', !l0 ? 'missing' : imports.length && !broken.length ? 'ok' : 'partial',
  !l0 ? '' : broken.length ? `unresolved: ${broken.join(', ')}` : `${imports.length} imports`);
let settings = {};
try { settings = JSON.parse(read(CLAUDE, 'settings.json') || '{}'); } catch { settings = null; }
const hookText = (event) => JSON.stringify(settings?.hooks?.[event] || '');
// Script paths named in a hook command must exist (catches a pasted entry with the wrong or a placeholder path).
const scriptPaths = (text, name) => [...text.matchAll(new RegExp(`[^"'\\s]*${name.replace('.', '\\.')}`, 'g'))].map((m) => m[0].replace(/\\\\/g, '\\'));
const pathsOk = (text, name) => { const ps = scriptPaths(text, name); return ps.length > 0 && ps.every((f) => fs.existsSync(f.replace(/^~(?=$|[\\/])/, HOME))); };
const brainHooks = ['SessionStart', 'PreCompact', 'SessionEnd'].filter((e) => hookText(e).includes('brain.mjs'));
const brainOk = brainHooks.length === 3 && brainHooks.every((e) => pathsOk(hookText(e), 'brain.mjs'));
add('B2', 'Brain hooks in settings.json', settings === null ? 'partial' : brainOk ? 'ok' : brainHooks.length ? 'partial' : 'missing',
  settings === null ? 'settings.json is not valid JSON'
    : brainHooks.length === 3 && !brainOk ? `script path not found: ${scriptPaths(hookText('SessionStart'), 'brain.mjs').join(', ')}` : `${brainHooks.join(', ') || 'none'}`);
const guardText = hookText('PreToolUse');
add('B3', 'ops-guard PreToolUse hook', !guardText.includes('guard.mjs') ? 'missing' : pathsOk(guardText, 'guard.mjs') ? 'ok' : 'partial',
  guardText.includes('guard.mjs') && !pathsOk(guardText, 'guard.mjs') ? `script path not found: ${scriptPaths(guardText, 'guard.mjs').join(', ')}` : '');
const skills = ['wrap-up', 'agent-ops'].filter((s) => exists(CLAUDE, 'skills', s, 'SKILL.md'));
add('B4', 'Skills wrap-up, agent-ops', skills.length === 2 ? 'ok' : skills.length ? 'partial' : 'missing', skills.join(', '));
const agents = exists(CLAUDE, 'agents') ? fs.readdirSync(path.join(CLAUDE, 'agents')).filter((f) => f.endsWith('.md')) : [];
add('B5', 'Agents (reviewer, Explore)', agents.length >= 2 ? 'ok' : agents.length ? 'partial' : 'missing', agents.join(', '));
const subModel = settings?.env?.CLAUDE_CODE_SUBAGENT_MODEL;
add('B6', 'Default subagent model set', subModel ? 'ok' : 'missing', subModel || '');
// Template placeholders that were never replaced make hooks, skills and rules point nowhere.
const PLACEHOLDER = /<(VAULT|DEV_ROOT|TOOLS_DIR)>/;
const placeholderFiles = [
  [CLAUDE, 'settings.json'], [CLAUDE, 'CLAUDE.md'], [CLAUDE, 'skills', 'wrap-up', 'SKILL.md'],
  [CLAUDE, 'skills', 'agent-ops', 'SKILL.md'], [VAULT, 'Core', 'Global-Rules.md'],
].filter((parts) => PLACEHOLDER.test(read(...parts))).map((parts) => path.join(...parts).replace(HOME, '~'));
add('B7', 'No unreplaced <VAULT>/<DEV_ROOT>/<TOOLS_DIR>', placeholderFiles.length ? 'missing' : 'ok',
  placeholderFiles.length ? `run scripts/fill-templates.mjs; still in: ${placeholderFiles.join(', ')}` : '');

// C. Vault
add('C1', 'Vault folder', fs.existsSync(VAULT) ? 'ok' : 'missing', VAULT.replace(HOME, '~'));
const synced = /onedrive|icloud|dropbox|google drive/i.test(VAULT);
add('C2', 'Vault outside synced folders', synced ? 'missing' : 'ok', synced ? 'move it out of the sync folder' : '');
add('C3', 'Core notes (Global-Rules, Me)', ['Global-Rules.md', 'Me.md'].every((f) => exists(VAULT, 'Core', f)) ? 'ok' : 'missing');
const isRepo = exists(VAULT, '.git');
const remotes = isRepo ? run('git', ['-C', VAULT, 'remote']).stdout.trim() : '';
add('C4', 'Vault is a local Git repo without remote', !isRepo ? 'missing' : remotes ? 'partial' : 'ok', remotes ? `remote found: ${remotes}` : '');
const sessions = exists(VAULT, 'Sessions') ? fs.readdirSync(path.join(VAULT, 'Sessions')).filter((f) => f !== 'README.md' && f.endsWith('.md')).length : 0;
add('C5', 'Session notes written by the hooks', sessions ? 'ok' : 'missing', `${sessions} notes`);
const logTail = read(VAULT, '.brain', 'brain.log').trim().split('\n').slice(-20);
const errors = logTail.filter((l) => /error|failed/i.test(l));
add('C6', 'Hook log without recent errors', !logTail[0] ? 'missing' : errors.length ? 'partial' : 'ok', errors.length ? `${errors.length} of the last 20 log lines are errors` : '');
add('C7', 'Generated indexes (Context Map, Memory Index)', exists(VAULT, 'Context', 'Context Map.md') && exists(VAULT, 'Memory', 'Memory Index.md') ? 'ok' : 'missing', 'run: node tools/brain/brain.mjs sync');
add('C8', 'L1 workspace CLAUDE.md', exists(DEV, 'CLAUDE.md') ? 'ok' : 'missing', DEV.replace(HOME, '~'));

// D. Search and guard
const brainDir = path.join(REPO, 'tools', 'brain');
const hasDeps = exists(brainDir, 'node_modules', '@huggingface', 'transformers');
const hasIndex = exists(process.env.BRAIN_INDEX_DIR || cfg.indexDir || path.join(brainDir, '.index'));
add('D1', 'Semantic search installed and indexed', hasDeps && hasIndex ? 'ok' : hasDeps ? 'partial' : 'missing',
  !hasDeps ? 'run npm install in tools/brain' : !hasIndex ? 'run node search.mjs --reindex' : '');
const guardTest = run(process.execPath, [path.join(REPO, 'tools', 'ops-guard', 'test.mjs')]);
add('D2', 'ops-guard rules pass their tests', guardTest.status === 0 ? 'ok' : 'missing', guardTest.status === 0 ? '' : 'run tools/ops-guard/test.mjs');
const lock = process.env.OPS_GUARD_LOCK || path.join(REPO, 'tools', 'ops-guard', '.ops-active');
add('D3', 'No stale operation lock', fs.existsSync(lock) ? 'partial' : 'ok', fs.existsSync(lock) ? 'operation mode is on: node ops.mjs stop' : '');

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(rows, null, 2));
} else {
  const w = (s, n) => String(s).padEnd(n);
  console.log(`${w('ID', 4)}${w('Status', 9)}${w('Check', 46)}Detail`);
  for (const r of rows) console.log(`${w(r.id, 4)}${w(r.status, 9)}${w(r.what, 46)}${r.detail}`);
  const missing = rows.filter((r) => r.status !== 'ok').length;
  console.log(`\n${rows.length - missing}/${rows.length} ok`);
}
// Non-zero exit when anything is not ok, so `npm run check` fails until the setup is complete.
process.exitCode = rows.some((r) => r.status !== 'ok') ? 1 : 0;
