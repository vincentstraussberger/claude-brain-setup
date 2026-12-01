#!/usr/bin/env node
// End-to-end smoke run of the tutorial in a throwaway folder: copies the templates the way docs/02-07 describe,
// replaces the placeholders, then runs the hooks, a sync, the setup check, the guard tests and (if installed)
// the real semantic search. Touches nothing outside the temp folder; `claude -p` is replaced by the test fake.
//   node scripts/smoke.mjs [--keep]     --keep leaves the temp folder for inspection
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = (...p) => path.join(REPO, 'templates', ...p);
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'brain-smoke-'));
const vault = path.join(root, 'brain');
const dev = path.join(root, 'dev');
const claude = path.join(root, '.claude');
const tools = path.join(REPO, 'tools');
let failed = 0;

const step = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
};
const copy = (from, to) => fs.cpSync(from, to, { recursive: true });
const env = {
  ...process.env, BRAIN_VAULT: vault, BRAIN_DEV_ROOT: dev, BRAIN_CLAUDE_DIR: claude, BRAIN_NO_BACKGROUND: '1',
  BRAIN_CONFIG: path.join(root, 'none.json'), BRAIN_INDEX_DIR: path.join(root, 'index'), BRAIN_CHILD: '',
  BRAIN_SUMMARY_CMD: `"${process.execPath}" "${path.join(tools, 'brain', 'test', 'fixtures', 'fake-claude.mjs')}"`,
  OPS_GUARD_LOCK: path.join(root, '.ops-active'),
};
const node = (args, input = '') => spawnSync(process.execPath, args, { input, encoding: 'utf8', env, cwd: REPO });

// Step 2: vault from the skeleton, as its own local Git repo.
copy(T('vault'), vault);
spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: vault });
spawnSync('git', ['-c', 'user.name=smoke', '-c', 'user.email=smoke@example.com', 'commit', '-q', '--allow-empty', '-m', 'init'], { cwd: vault });
spawnSync('git', ['config', 'user.name', 'smoke'], { cwd: vault });
spawnSync('git', ['config', 'user.email', 'smoke@example.com'], { cwd: vault });
step('vault skeleton copied', fs.existsSync(path.join(vault, 'Core', 'Me.md')));

// Step 3: rule layers (copied as is; placeholders are filled below).
fs.mkdirSync(path.join(dev, 'sandbox', 'demo'), { recursive: true });
fs.mkdirSync(claude, { recursive: true });
fs.copyFileSync(T('claude', 'CLAUDE.md'), path.join(claude, 'CLAUDE.md'));
fs.copyFileSync(T('layers', 'L1-workspace.CLAUDE.md'), path.join(dev, 'CLAUDE.md'));
fs.copyFileSync(T('layers', 'L2-area.CLAUDE.md'), path.join(dev, 'sandbox', 'CLAUDE.md'));

// Steps 4, 6, 7: settings, skills, agents.
fs.copyFileSync(T('claude', 'settings.example.json'), path.join(claude, 'settings.json'));
copy(T('claude', 'skills'), path.join(claude, 'skills'));
copy(T('claude', 'agents'), path.join(claude, 'agents'));

// The setup check must fail while placeholders are unreplaced.
const before = node([path.join(REPO, 'scripts', 'check-setup.mjs'), '--json']);
let b7 = {};
try { b7 = JSON.parse(before.stdout).find((r) => r.id === 'B7') || {}; } catch {}
step('check-setup fails while placeholders are unreplaced', before.status !== 0 && b7.status === 'missing');

const filled = node([path.join(REPO, 'scripts', 'fill-templates.mjs'), '--vault', vault, '--dev', dev, '--tools', tools, '--claude-dir', claude]);
const leftover = ['CLAUDE.md', 'settings.json', 'skills/wrap-up/SKILL.md', 'skills/agent-ops/SKILL.md'].map((f) => path.join(claude, f))
  .concat(path.join(vault, 'Core', 'Global-Rules.md'))
  .filter((f) => /<VAULT>|<DEV_ROOT>|<TOOLS_DIR>/.test(fs.readFileSync(f, 'utf8')));
step('fill-templates replaced every placeholder', filled.status === 0 && !leftover.length, leftover.map((f) => path.basename(f)).join(', '));

// The hooks, exactly as settings.json calls them.
const project = path.join(dev, 'sandbox', 'demo');
const start = node([path.join(tools, 'brain', 'brain.mjs'), 'session-start'], JSON.stringify({ session_id: 'smoke-1', cwd: project }));
let ctx = '';
try { ctx = JSON.parse(start.stdout).hookSpecificOutput.additionalContext; } catch {}
step('SessionStart hook returns a briefing', /level L3/.test(ctx));
step('L3 CLAUDE.md scaffolded for the new project', fs.existsSync(path.join(project, 'CLAUDE.md')));

const transcript = path.join(claude, 'projects', 'demo', 'smoke-1.jsonl');
fs.mkdirSync(path.dirname(transcript), { recursive: true });
const ts = new Date().toISOString();
fs.writeFileSync(transcript, [
  { type: 'user', timestamp: ts, cwd: project, message: { content: 'Set up a nightly backup of the notes folder and document how to restore it.' } },
  { type: 'assistant', timestamp: ts, message: { content: [{ type: 'text', text: 'Backup script written, restore steps documented. '.repeat(12) }] } },
].map((l) => JSON.stringify(l)).join('\n') + '\n');
const back = node([path.join(tools, 'brain', 'brain.mjs'), 'backfill', transcript]);
const notes = fs.readdirSync(path.join(vault, 'Sessions')).filter((f) => f !== 'README.md');
step('session summarised into Sessions/', back.status === 0 && notes.length === 1, notes[0] || back.stderr.trim());
const commits = spawnSync('git', ['log', '--oneline'], { cwd: vault, encoding: 'utf8' }).stdout.trim().split('\n').length;
step('vault committed locally', commits >= 2, `${commits} commits`);

const sync = node([path.join(tools, 'brain', 'brain.mjs'), 'sync']);
const map = fs.existsSync(path.join(vault, 'Context', 'Context Map.md')) ? fs.readFileSync(path.join(vault, 'Context', 'Context Map.md'), 'utf8') : '';
step('sync builds the Context Map L0-L3', sync.status === 0 && ['L0 Global', 'L1 Workspace', 'L2 Sandbox', 'L3 demo'].every((n) => map.includes(n)));
step('skills linked into the vault', fs.existsSync(path.join(vault, 'Skills', 'wrap-up', 'SKILL.md')));

// Step 6: guard tests.
step('ops-guard tests', node([path.join(tools, 'ops-guard', 'test.mjs')]).status === 0);

// Step 5: real semantic search, only if the dependency is installed (npm install in tools/brain).
if (fs.existsSync(path.join(tools, 'brain', 'node_modules', '@huggingface', 'transformers'))) {
  // The fake summary says "Refactored the parser" / "Add more tests for the parser"; the query uses other words.
  const s = node([path.join(tools, 'brain', 'search.mjs'), '-n', '3', 'which unit tests are still missing for the parsing code']);
  const hits = s.stdout.split('\n').filter((l) => /^\d\.\d{3}/.test(l));
  const hit = hits.find((l) => /Sessions/.test(l)) || '';
  step('semantic search finds the session note in the top 3', s.status === 0 && !!hit, (hit || hits[0] || s.stderr).replace(root, '<tmp>').slice(0, 110));
} else {
  console.log('skip semantic search (run npm install in tools/brain to include it)');
}

// Setup check over the sandbox (B1-D3).
const check = node([path.join(REPO, 'scripts', 'check-setup.mjs'), '--json']);
let rows = [];
try { rows = JSON.parse(check.stdout); } catch {}
const notOk = rows.filter((r) => r.status !== 'ok' && !['A1', 'D1'].includes(r.id));
step('check-setup reports the sandbox as complete', rows.length > 0 && !notOk.length, notOk.map((r) => `${r.id} ${r.status}`).join(', '));

if (process.argv.includes('--keep')) console.log(`\nkept: ${root}`);
else fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
console.log(failed ? `\n${failed} failed` : '\nsmoke run passed');
process.exit(failed ? 1 : 0);
