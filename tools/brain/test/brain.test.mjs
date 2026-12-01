// Integration tests for brain.mjs: every test runs the real CLI against a throwaway vault, workspace and
// Claude config folder in the OS temp dir. `claude -p` is replaced by test/fixtures/fake-claude.mjs.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BRAIN = path.join(HERE, '..', 'brain.mjs');
const FAKE = path.join(HERE, 'fixtures', 'fake-claude.mjs');

let root, vault, dev, claudeDir, capture;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'brain-test-'));
  vault = path.join(root, 'vault');
  dev = path.join(root, 'dev');
  claudeDir = path.join(root, 'claude');
  capture = path.join(root, 'prompt.txt');
  for (const d of [vault, dev, claudeDir]) fs.mkdirSync(d, { recursive: true });
});

afterEach(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

const env = (extra = {}) => ({
  ...process.env,
  BRAIN_VAULT: vault, BRAIN_DEV_ROOT: dev, BRAIN_CLAUDE_DIR: claudeDir,
  BRAIN_SUMMARY_CMD: `"${process.execPath}" "${FAKE}"`, FAKE_CLAUDE_INPUT: capture,
  BRAIN_NO_BACKGROUND: '1', BRAIN_CHILD: '', BRAIN_CONFIG: path.join(root, 'no-config.json'), ...extra,
});

const run = (args, input = '', extra = {}) =>
  spawnSync(process.execPath, [BRAIN, ...args], { input, encoding: 'utf8', env: env(extra) });

const read = (...parts) => fs.readFileSync(path.join(...parts), 'utf8');
const ls = (...parts) => (fs.existsSync(path.join(...parts)) ? fs.readdirSync(path.join(...parts)) : []);

// A minimal Claude Code transcript (.jsonl) with enough text to be summarised.
function transcript(id, cwd, extraUserText = '') {
  const file = path.join(claudeDir, 'projects', 'p', `${id}.jsonl`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const ts = new Date().toISOString();
  const lines = [
    { type: 'user', timestamp: ts, cwd, message: { content: `Please refactor the parser so it handles empty input. ${extraUserText} <system-reminder>internal reminder text</system-reminder>` } },
    { type: 'assistant', timestamp: ts, message: { content: [{ type: 'text', text: 'Sure. '.repeat(40) }, { type: 'tool_use', name: 'Edit', input: { file_path: 'src/parser.mjs' } }] } },
    { type: 'user', timestamp: ts, message: { content: 'Thanks, now run the tests and tell me what failed and why it failed in detail.' } },
    { type: 'assistant', timestamp: ts, message: { content: [{ type: 'text', text: 'All tests pass now. '.repeat(10) }] } },
  ];
  fs.writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  return file;
}

test('session-start in a new project folder scaffolds CLAUDE.md, notes and memory link', () => {
  const project = path.join(dev, 'lab', 'demo');
  fs.mkdirSync(project, { recursive: true });
  const r = run(['session-start'], JSON.stringify({ session_id: 's1', cwd: project, source: 'startup' }));
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.hookSpecificOutput.hookEventName, 'SessionStart');
  assert.match(out.hookSpecificOutput.additionalContext, /project "demo", area "Lab", level L3/);
  assert.match(out.hookSpecificOutput.additionalContext, /New project/);
  assert.match(read(project, 'CLAUDE.md'), /Context level 3 \(project\)/);
  assert.match(read(vault, 'Projects', 'demo.md'), /type: project/);
  assert.match(read(vault, 'Areas', 'Lab.md'), /\[\[demo\]\]/);
  assert.equal(ls(vault, 'Memory').length, 1, 'memory folder of the project is linked into the vault');
});

test('session-start at the workspace root does not scaffold anything and reports level L1', () => {
  const r = run(['session-start'], JSON.stringify({ session_id: 's1', cwd: dev }));
  const ctx = JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
  assert.match(ctx, /level L1/);
  assert.equal(fs.existsSync(path.join(dev, 'CLAUDE.md')), false);
});

test('paths can come from a config file instead of environment variables', () => {
  const cfg = path.join(root, 'brain.config.json');
  const other = path.join(root, 'other-vault');
  fs.writeFileSync(cfg, JSON.stringify({ vault: other, devRoot: dev, claudeDir }));
  const r = run(['session-start'], JSON.stringify({ session_id: 's1', cwd: dev }), { BRAIN_CONFIG: cfg, BRAIN_VAULT: '' });
  assert.match(JSON.parse(r.stdout).hookSpecificOutput.additionalContext, new RegExp(`Brain \\(Obsidian vault\\): ${other.replace(/\\/g, '/').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  assert.ok(fs.existsSync(path.join(other, 'Projects', 'Workspace.md')));
});

test('the CLAUDE.md scaffold contains no absolute home path', () => {
  const project = path.join(dev, 'lab', 'paths');
  fs.mkdirSync(project, { recursive: true });
  run(['session-start'], JSON.stringify({ session_id: 's1', cwd: project }));
  const text = read(project, 'CLAUDE.md').toLowerCase();
  assert.ok(!text.includes(os.homedir().replace(/\\/g, '/').toLowerCase()), text);
  assert.ok(!text.includes(os.homedir().toLowerCase()), text);
});

test('a cloned repo with a remote gets no CLAUDE.md scaffold', () => {
  const project = path.join(dev, 'lab', 'clone');
  fs.mkdirSync(project, { recursive: true });
  spawnSync('git', ['init', '-q'], { cwd: project });
  spawnSync('git', ['remote', 'add', 'origin', 'https://example.com/someone/clone.git'], { cwd: project });
  run(['session-start'], JSON.stringify({ session_id: 's1', cwd: project }));
  assert.equal(fs.existsSync(path.join(project, 'CLAUDE.md')), false);
});

test('excluded folders leave no trace in the vault', () => {
  const secret = path.join(dev, 'client', 'deal');
  fs.mkdirSync(secret, { recursive: true });
  const extra = { BRAIN_EXCLUDE: path.join(dev, 'client') };
  const r = run(['session-start'], JSON.stringify({ session_id: 'x1', cwd: secret }), extra);
  assert.match(JSON.parse(r.stdout).hookSpecificOutput.additionalContext, /excluded/);
  const t = transcript('x1', secret);
  run(['capture'], JSON.stringify({ session_id: 'x1', transcript_path: t, cwd: secret, hook_event_name: 'SessionEnd' }), extra);
  assert.equal(ls(vault, '.brain', 'queue').length, 0, 'no job queued');
  run(['backfill', t], '', extra);
  assert.equal(ls(vault, 'Sessions').length, 0);
  assert.equal(ls(vault, 'Projects').length, 0);
  assert.equal(fs.existsSync(path.join(secret, 'CLAUDE.md')), false);
});

// Makes a transcript look idle (last written two hours ago).
const age = (file) => { const old = new Date(Date.now() - 2 * 3600_000); fs.utimesSync(file, old, old); };
const appendTurn = (file, text) => {
  const ts = new Date().toISOString();
  fs.appendFileSync(file, [
    { type: 'user', timestamp: ts, message: { content: text } },
    { type: 'assistant', timestamp: ts, message: { content: [{ type: 'text', text: 'Done, details follow. '.repeat(20) }] } },
  ].map((l) => JSON.stringify(l)).join('\n') + '\n');
  age(file);
};

test('first catch-up marks existing history as done instead of importing it', () => {
  const project = path.join(dev, 'lab', 'demo');
  fs.mkdirSync(project, { recursive: true });
  const a = transcript('old-a', project); age(a);
  const b = transcript('old-b', project); age(b);
  assert.equal(run(['catchup', '30']).status, 0);
  assert.equal(ls(vault, 'Sessions').length, 0, 'old sessions are not summarised');
  const state = JSON.parse(read(vault, '.brain', 'state.json'));
  assert.ok(state.catchupSince);
  assert.ok(state.sessions['old-a'].processedLines > 0);

  appendTurn(a, 'Later, after install: please add a changelog entry for the parser release and explain it.');
  run(['catchup', '30']);
  const notes = ls(vault, 'Sessions');
  assert.equal(notes.length, 1, 'only the new part of a continued session is caught up');
  run(['catchup', '30']);
  assert.equal((read(vault, 'Sessions', notes[0]).match(/### Part /g) || []).length, 1, 'a second run adds nothing');
});

test('catch-up respects catchupMax and parallel runs do not duplicate parts', async () => {
  const project = path.join(dev, 'lab', 'demo');
  fs.mkdirSync(project, { recursive: true });
  const a = transcript('c-a', project); age(a);
  const b = transcript('c-b', project); age(b);
  run(['catchup', '30']); // first run: baseline
  appendTurn(a, 'New work on a: write the migration script for the settings file and test it twice.');
  appendTurn(b, 'New work on b: document the migration script for the settings file in the README.');
  run(['catchup', '30'], '', { BRAIN_CATCHUP_MAX: '1' });
  assert.equal(ls(vault, 'Sessions').length, 1, 'capped at one transcript per run');

  const go = () => new Promise((res) => spawn(process.execPath, [BRAIN, 'catchup', '30'], { env: env(), stdio: 'ignore' }).on('exit', res));
  await Promise.all([go(), go()]);
  const notes = ls(vault, 'Sessions');
  assert.equal(notes.length, 2);
  for (const n of notes) assert.equal((read(vault, 'Sessions', n).match(/### Part /g) || []).length, 1, n);
});

test('existing CLAUDE.md is never overwritten', () => {
  const project = path.join(dev, 'lab', 'keep');
  fs.mkdirSync(project, { recursive: true });
  fs.writeFileSync(path.join(project, 'CLAUDE.md'), '# mine\n');
  run(['session-start'], JSON.stringify({ session_id: 's1', cwd: project }));
  assert.equal(read(project, 'CLAUDE.md'), '# mine\n');
});

test('hooks exit silently inside the summariser child (BRAIN_CHILD)', () => {
  const r = run(['session-start'], JSON.stringify({ session_id: 's1', cwd: dev }), { BRAIN_CHILD: '1' });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});

test('backfill writes a linked session note, logs gotchas and rule proposals, redacts secrets', () => {
  spawnSync('git', ['init', '-q'], { cwd: vault });
  spawnSync('git', ['config', 'user.name', 'test'], { cwd: vault });
  spawnSync('git', ['config', 'user.email', 'test@example.com'], { cwd: vault });
  const project = path.join(dev, 'lab', 'demo');
  fs.mkdirSync(project, { recursive: true });
  const token = ['sk', 'ant', 'api03', 'Ab12Cd34Ef56Gh78Ij90Kl'].join('-');
  const t = transcript('sess-a', project, `My key is ${token}.`);

  const r = run(['backfill', t]);
  assert.equal(r.status, 0, r.stderr);

  const prompt = read(capture);
  assert.ok(!prompt.includes(token), 'token must not reach the summariser');
  assert.match(prompt, /\[REDACTED\]/);
  assert.ok(!prompt.includes('internal reminder text'), 'system reminders are stripped');
  assert.match(prompt, /\[tool Edit: src\/parser\.mjs\]/);

  const notes = ls(vault, 'Sessions');
  assert.equal(notes.length, 1);
  assert.match(notes[0], /^\d{4}-\d{2}-\d{2} \d{4} Test session with 2 prompts\.md$/);
  const note = read(vault, 'Sessions', notes[0]);
  assert.match(note, /project: "\[\[demo\]\]"/);
  assert.match(note, /### Part 1 · imported later/);

  const name = notes[0].replace(/\.md$/, '');
  assert.match(read(vault, 'Projects', 'demo.md'), new RegExp(`\\[\\[${name}\\]\\]`));
  assert.equal(ls(vault, 'Daily').length, 1);
  assert.match(read(vault, 'Home.md'), /Add more tests for the parser ← /);
  assert.match(read(vault, 'Topics', 'Gotchas.md'), /## Log\n- Ran the wrong test command/);
  assert.match(read(vault, 'Inbox', 'Rule proposals.md'), /- \[ \] Always run the test script/);

  const log = spawnSync('git', ['log', '--oneline'], { cwd: vault, encoding: 'utf8' }).stdout;
  assert.match(log, /brain: .*Test session with 2 prompts \(part 1\)/);
});

test('a second session links to the previous one and the briefing lists it', () => {
  const project = path.join(dev, 'lab', 'demo');
  fs.mkdirSync(project, { recursive: true });
  run(['backfill', transcript('sess-a', project)]);
  run(['backfill', transcript('sess-b', project, 'Second round.')]);
  const notes = ls(vault, 'Sessions');
  assert.equal(notes.length, 2);
  const linked = notes.map((n) => read(vault, 'Sessions', n)).filter((t) => /previous: "\[\[/.test(t));
  assert.equal(linked.length, 1, 'exactly one note points back to a previous session');
  assert.ok(notes.some((n) => /## Links\n- Next session:/.test(read(vault, 'Sessions', n))));

  // Curate one gotcha into "Active": it must show up in the next briefing.
  const g = path.join(vault, 'Topics', 'Gotchas.md');
  fs.writeFileSync(g, read(g).replace('## Active\n', '## Active\n- Check the branch before committing\n'));

  const r = run(['session-start'], JSON.stringify({ session_id: 'sess-c', cwd: project }));
  const ctx = JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
  assert.match(ctx, /Recent sessions in this project:/);
  assert.match(ctx, /open: Add more tests for the parser/);
  assert.match(ctx, /Known gotchas .*\n- Check the branch before committing/);
  assert.match(ctx, /2 rule proposals wait/, 'one proposal per session note');
});

test('transcripts with too little content are skipped', () => {
  const file = path.join(claudeDir, 'projects', 'p', 'short.jsonl');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), message: { content: 'hi' } }) + '\n');
  assert.equal(run(['backfill', file]).status, 0);
  assert.equal(ls(vault, 'Sessions').length, 0);
});

test('capture queues a job and the detached worker writes the note', async () => {
  const project = path.join(dev, 'lab', 'demo');
  fs.mkdirSync(project, { recursive: true });
  const t = transcript('sess-cap', project);
  const r = run(['capture'], JSON.stringify({ session_id: 'sess-cap', transcript_path: t, cwd: project, hook_event_name: 'SessionEnd', reason: 'exit' }));
  assert.equal(r.status, 0);
  const deadline = Date.now() + 20_000;
  while (!ls(vault, 'Sessions').length && Date.now() < deadline) await new Promise((res) => setTimeout(res, 200));
  // Wait until the worker has released its lock before the temp dir is removed.
  while (fs.existsSync(path.join(vault, '.brain', 'lock')) && Date.now() < deadline) await new Promise((res) => setTimeout(res, 100));
  const notes = ls(vault, 'Sessions');
  assert.equal(notes.length, 1);
  assert.match(read(vault, 'Sessions', notes[0]), /session end \(exit\)/);
  assert.equal(ls(vault, '.brain', 'queue').length, 0, 'job file is removed after processing');
});

test('sync snapshots the rule layers and indexes skills', () => {
  fs.mkdirSync(path.join(vault, 'Core'), { recursive: true });
  fs.writeFileSync(path.join(vault, 'Core', 'Global-Rules.md'), '# Global rules\n- Reply in English.\n');
  fs.writeFileSync(path.join(claudeDir, 'CLAUDE.md'), `# Global\n@${path.join(vault, 'Core', 'Global-Rules.md').replace(/\\/g, '/')}\n`);
  fs.writeFileSync(path.join(dev, 'CLAUDE.md'), '# Workspace\n');
  fs.mkdirSync(path.join(dev, 'lab', 'demo'), { recursive: true });
  fs.writeFileSync(path.join(dev, 'lab', 'CLAUDE.md'), '# Area\n');
  fs.writeFileSync(path.join(dev, 'lab', 'demo', 'CLAUDE.md'), '# Project\n');
  fs.mkdirSync(path.join(claudeDir, 'skills', 'wrap-up'), { recursive: true });
  fs.writeFileSync(path.join(claudeDir, 'skills', 'wrap-up', 'SKILL.md'), '---\nname: wrap-up\ndescription: Close a session cleanly. More text.\n---\n');

  const r = run(['sync']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(read(vault, 'Context', 'L0 Global.md'), /!\[\[Global-Rules\]\]/);
  const map = read(vault, 'Context', 'Context Map.md');
  for (const name of ['L0 Global', 'L1 Workspace', 'L2 Lab', 'L3 demo']) assert.match(map, new RegExp(`\\[\\[${name}\\]\\]`));
  assert.match(read(vault, 'Context', 'L3 demo.md'), /parent: "\[\[L2 Lab\]\]"/);
  assert.match(read(vault, 'Skills', 'Skills Index.md'), /\[\[Skills\/wrap-up\/SKILL\|wrap-up\]\] — Close a session cleanly\./);
  assert.match(read(vault, 'Home.md'), /## Recent sessions/);
});
