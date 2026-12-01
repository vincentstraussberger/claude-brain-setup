#!/usr/bin/env node
// brain.mjs: connects Claude Code sessions, auto-memories, skills and CLAUDE.md rule layers to an Obsidian vault.
// No dependencies, so the hooks stay fast.
//
// Hook entry points (wired in ~/.claude/settings.json, see templates/claude/settings.example.json):
//   node brain.mjs session-start   SessionStart -> project note, CLAUDE.md scaffold, briefing as extra context
//   node brain.mjs capture         PreCompact / SessionEnd -> queues a summary job and returns at once
// Manual:
//   node brain.mjs worker <job.json>            summarise one queued job (spawned detached by capture)
//   node brain.mjs backfill <transcript> [cwd]  summarise an existing transcript (.jsonl)
//   node brain.mjs catchup [idleMinutes]        backfill every idle transcript that has unsummarised content
//   node brain.mjs sync                         refresh memory links, skills index, context map and Home
//
// Configuration: brain.config.json next to this script (copy brain.config.example.json; git-ignored because it
// holds local paths). Environment variables override it. All optional:
//   vault        / BRAIN_VAULT        vault folder                 default ~/brain
//   devRoot      / BRAIN_DEV_ROOT     code workspace (L1)          default ~/dev
//   claudeDir    / BRAIN_CLAUDE_DIR   Claude Code config folder    default ~/.claude
//   model        / BRAIN_MODEL        model for summaries          default haiku
//   summaryCmd   / BRAIN_SUMMARY_CMD  replace `claude -p` with your own command (prompt on stdin, summary on stdout)
//   exclude      / BRAIN_EXCLUDE      folders whose sessions are never summarised (array; env: path-delimiter list)
//   catchupMax   / BRAIN_CATCHUP_MAX  at most this many idle transcripts summarised per catch-up run (default 10)
//   BRAIN_NO_BACKGROUND=1  session-start does not spawn the catch-up worker (tests)
//   BRAIN_CONFIG           path to another config file

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const HOME = os.homedir();
const CONFIG = (() => {
  try { return JSON.parse(fs.readFileSync(process.env.BRAIN_CONFIG || path.join(path.dirname(SELF), 'brain.config.json'), 'utf8')); } catch { return {}; }
})();
const setting = (env, key, def) => process.env[env] || CONFIG[key] || def;
const expand = (f) => f.replace(/^~(?=$|[\\/])/, HOME);
const VAULT = path.resolve(expand(setting('BRAIN_VAULT', 'vault', path.join(HOME, 'brain'))));
const DEV = path.resolve(expand(setting('BRAIN_DEV_ROOT', 'devRoot', path.join(HOME, 'dev'))));
const CLAUDE_DIR = path.resolve(expand(setting('BRAIN_CLAUDE_DIR', 'claudeDir', path.join(HOME, '.claude'))));
const PROJECTS_DIR = path.join(CLAUDE_DIR, 'projects');
const SKILLS_DIR = path.join(CLAUDE_DIR, 'skills');
const STATE_DIR = path.join(VAULT, '.brain');
const STATE_FILE = path.join(STATE_DIR, 'state.json');
const QUEUE_DIR = path.join(STATE_DIR, 'queue');
const LOG_FILE = path.join(STATE_DIR, 'brain.log');
const SUMMARY_MODEL = setting('BRAIN_MODEL', 'model', 'haiku');
const SUMMARY_CMD = setting('BRAIN_SUMMARY_CMD', 'summaryCmd', '');
const EXCLUDE = (process.env.BRAIN_EXCLUDE ? process.env.BRAIN_EXCLUDE.split(path.delimiter) : CONFIG.exclude || [])
  .filter(Boolean).map((f) => path.resolve(expand(f)));
const CATCHUP_MAX = Number(setting('BRAIN_CATCHUP_MAX', 'catchupMax', 10)) || 10;
const MAX_TRANSCRIPT_CHARS = 90_000;
const GOTCHAS_FILE = path.join(VAULT, 'Topics', 'Gotchas.md');
const RULES_FILE = path.join(VAULT, 'Inbox', 'Rule proposals.md');
const CASE_INSENSITIVE_FS = process.platform === 'win32' || process.platform === 'darwin';

// ---------- helpers ----------

const p = (...parts) => path.join(...parts);
const exists = (f) => fs.existsSync(f);
const mkdirp = (d) => fs.mkdirSync(d, { recursive: true });
const read = (f, fallback = '') => (exists(f) ? fs.readFileSync(f, 'utf8') : fallback);
// Every vault file this process writes; gitCommit commits only these, never edits from other sessions.
const touched = new Set();
const touch = (f) => { touched.add(path.resolve(f)); return f; };
const write = (f, s) => { mkdirp(path.dirname(f)); fs.writeFileSync(touch(f), s, 'utf8'); };
const norm = (f) => path.resolve(f).replace(/\\/g, '/').replace(/\/$/, '');
const cmp = (f) => (CASE_INSENSITIVE_FS ? norm(f).toLowerCase() : norm(f));
const inside = (child, parent) => cmp(child) === cmp(parent) || cmp(child).startsWith(`${cmp(parent)}/`);
// Paths written into files that may be committed elsewhere use ~ instead of the home folder (no user name).
const tilde = (f) => (inside(f, HOME) ? `~${norm(f).slice(norm(HOME).length)}` : norm(f));
// Confidential folders (e.g. client work): no project notes, no summaries, nothing in the vault.
const isExcluded = (cwd) => !!cwd && EXCLUDE.some((e) => inside(cwd, e));
const lineCount = (file) => read(file).split('\n').length;
const pad = (n) => String(n).padStart(2, '0');
const day = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const safeName = (s) => s.replace(/[\\/:*?"<>|#^[\]\x00-\x1f\x7f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
// Claude Code stores per-project data under ~/.claude/projects/<cwd with every non-alphanumeric char as "-">.
const memorySlug = (cwd) => path.resolve(cwd).replace(/[^a-zA-Z0-9]/g, '-');
const titleCase = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function log(msg) {
  try { mkdirp(STATE_DIR); fs.appendFileSync(LOG_FILE, `${new Date().toISOString()} ${msg}\n`); } catch {}
}

function readStdin() {
  try { return JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch { return {}; }
}

// A corrupt state.json is never replaced by {}: that would drop every session cursor and re-summarise everything.
function loadState() {
  const raw = read(STATE_FILE, '');
  if (!raw.trim()) return {};
  try { return JSON.parse(raw); } catch (e) { throw new Error(`state.json is corrupt, not overwriting it: ${e.message}`); }
}

// Atomic write: temp file, then rename, so a crash mid-write cannot truncate state.json.
function saveState(state) {
  mkdirp(STATE_DIR);
  const tmp = `${STATE_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
  touch(STATE_FILE);
  try { fs.renameSync(tmp, STATE_FILE); } catch {
    try { fs.copyFileSync(tmp, STATE_FILE); } finally { fs.rmSync(tmp, { force: true }); }
  }
}

// Serialises workers that touch shared notes and state.json (mkdir is atomic on every OS).
function withLock(fn) {
  const lock = p(STATE_DIR, 'lock');
  mkdirp(STATE_DIR);
  const deadline = Date.now() + 120_000;
  while (true) {
    try { fs.mkdirSync(lock); break; } catch {
      try { if (Date.now() - fs.statSync(lock).mtimeMs > 300_000) fs.rmdirSync(lock); } catch {}
      if (Date.now() > deadline) throw new Error('brain lock timeout');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
    }
  }
  try { return fn(); } finally { try { fs.rmdirSync(lock); } catch {} }
}

// Upserts a generated block between markers, so hand-written parts of a note survive.
function setBlock(file, name, body) {
  const start = `<!-- brain:${name} -->`;
  const end = `<!-- /brain:${name} -->`;
  const text = read(file);
  const block = `${start}\n${body}\n${end}`;
  const re = new RegExp(`${start}[\\s\\S]*?${end}`);
  write(file, re.test(text) ? text.replace(re, () => block) : `${text.trimEnd()}\n\n${block}\n`);
}

function appendUnique(file, line, header) {
  let text = read(file);
  if (text.includes(line)) return;
  if (header && !text.includes(header)) text = `${text.trimEnd()}\n\n${header}\n`;
  write(file, `${text.trimEnd()}\n${line}\n`);
}

function link(target, linkPath) {
  // Junctions need no admin rights on Windows; elsewhere a normal directory symlink.
  fs.symlinkSync(target, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
}

// ---------- context levels ----------

// Maps a working directory onto the rule layers: L0 global -> L1 workspace -> L2 area -> L3 project.
function classify(cwd) {
  const c = path.resolve(cwd || HOME);
  if (cmp(c) === cmp(HOME)) return { area: 'Personal', project: 'Personal', level: 0, root: norm(c) };
  if (inside(c, VAULT)) return { area: 'Personal', project: 'Brain', level: 2, root: norm(VAULT) };
  if (inside(c, DEV)) {
    const rel = norm(c).slice(norm(DEV).length).split('/').filter(Boolean);
    if (rel.length === 0) return { area: 'Workspace', project: 'Workspace', level: 1, root: norm(DEV) };
    const area = titleCase(rel[0]);
    if (rel.length === 1) return { area, project: area, level: 2, root: `${norm(DEV)}/${rel[0]}`, areaDir: rel[0] };
    return { area, project: rel[1], level: 3, root: `${norm(DEV)}/${rel[0]}/${rel[1]}`, areaDir: rel[0] };
  }
  if (inside(c, os.tmpdir())) return { area: 'Scratch', project: 'Scratch', level: 0, root: norm(c), ephemeral: true };
  return { area: 'Other', project: path.basename(c), level: 3, root: norm(c) };
}

const projectNote = (cls) => p(VAULT, 'Projects', `${safeName(cls.project)}.md`);
const areaNote = (area) => p(VAULT, 'Areas', `${safeName(area)}.md`);

function ensureProjectNote(cls) {
  const areaFile = areaNote(cls.area);
  if (!exists(areaFile)) write(areaFile, `---\ntype: area\n---\n# ${cls.area}\n\nBack to [[Home]]\n\n## Projects\n`);
  const file = projectNote(cls);
  if (!exists(file)) {
    write(file, [
      '---', 'type: project', `area: "[[${safeName(cls.area)}]]"`, `level: ${cls.level}`, `path: "${cls.root}"`, '---',
      `# ${cls.project}`, '', `Area: [[${safeName(cls.area)}]] · Folder: \`${cls.root}\``, '',
      '## Rules', `Rule chain: see [[Context Map]]. CLAUDE.md: \`${cls.level === 0 ? '~/.claude/CLAUDE.md' : `${cls.root}/CLAUDE.md`}\``, '',
      '## Sessions', '',
    ].join('\n'));
  }
  if (cls.project !== cls.area) appendUnique(areaFile, `- [[${safeName(cls.project)}]]`, '## Projects');
  return file;
}

// A new folder <dev>/<area>/<project> without CLAUDE.md gets a level-3 scaffold that names its parents.
function ensureProjectClaudeMd(cls) {
  if (cls.level !== 3 || !cls.areaDir) return false;
  const file = p(cls.root, 'CLAUDE.md');
  if (exists(file) || !exists(cls.root)) return false;
  // A repo with a remote is usually a clone of someone else's project: never add files to it.
  if (exists(p(cls.root, '.git'))) {
    const r = spawnSync('git', ['-C', cls.root, 'remote'], { encoding: 'utf8', windowsHide: true });
    if (r.status !== 0 || r.stdout.trim()) return false;
  }
  // Only ~-relative paths: this file may be committed and published with the project.
  fs.writeFileSync(file, [
    `# ${cls.project}`, '',
    '<!-- Context level 3 (project). Inherits, in order: ~/.claude/CLAUDE.md (L0 global) ->',
    `     ${tilde(DEV)}/CLAUDE.md (L1 workspace) -> ${tilde(DEV)}/${cls.areaDir}/CLAUDE.md (L2 area: ${cls.area}). -->`, '',
    '## What this is', '- TODO: one or two sentences on the goal of this project.', '',
    '## Stack & commands', '- TODO: language, framework, how to run, test and build.', '',
    '## Project rules', '- TODO: conventions that only apply here (they override the area rules where they conflict).', '',
    '## Brain', `- Project note: ${tilde(projectNote(cls))}`, '',
  ].join('\n'), 'utf8');
  return true;
}

// The auto-memory folder of every Claude Code project appears in the vault as a live link.
function linkMemories(extraCwd) {
  mkdirp(p(VAULT, 'Memory'));
  if (extraCwd && !classify(extraCwd).ephemeral) mkdirp(p(PROJECTS_DIR, memorySlug(extraCwd), 'memory'));
  if (!exists(PROJECTS_DIR)) return;
  for (const slug of fs.readdirSync(PROJECTS_DIR)) {
    const mem = p(PROJECTS_DIR, slug, 'memory');
    const target = p(VAULT, 'Memory', slug);
    if (!exists(mem) || exists(target)) continue;
    try { link(mem, target); } catch (e) { log(`memory link failed ${slug}: ${e.message}`); }
  }
}

function rebuildMemoryIndex() {
  const dir = p(VAULT, 'Memory');
  if (!exists(dir)) return;
  const lines = ['---', 'type: index', '---', '# Memory Index', '',
    'Live view of all Claude Code auto-memories (folders are links to `~/.claude/projects/*/memory`).', ''];
  for (const slug of fs.readdirSync(dir).sort()) {
    const sub = p(dir, slug);
    if (!fs.statSync(sub).isDirectory()) continue;
    const files = fs.readdirSync(sub).filter((f) => f.endsWith('.md') && f !== 'MEMORY.md');
    if (!files.length) continue;
    lines.push(`## ${slug}`);
    for (const f of files.sort()) {
      const desc = (read(p(sub, f)).match(/^description:\s*(.+)$/m) || [])[1] || '';
      lines.push(`- [[${f.replace(/\.md$/, '')}]] — ${desc.trim().replace(/^["']|["']$/g, '')}`);
    }
    lines.push('');
  }
  write(p(dir, 'Memory Index.md'), lines.join('\n'));
}

// Personal skills (~/.claude/skills/<name>/SKILL.md) appear in the vault as live links: edit in Obsidian, the real
// skill changes. Folders without SKILL.md are skipped.
function linkSkills() {
  if (!exists(SKILLS_DIR)) return;
  const dir = p(VAULT, 'Skills');
  mkdirp(dir);
  const lines = ['---', 'type: index', '---', '# Skills Index', '',
    'Live view of your own skills (folders are links to `~/.claude/skills/*`).', ''];
  for (const name of fs.readdirSync(SKILLS_DIR).sort()) {
    const skillMd = p(SKILLS_DIR, name, 'SKILL.md');
    if (!exists(skillMd)) continue;
    const target = p(dir, name);
    if (!exists(target)) { try { link(p(SKILLS_DIR, name), target); } catch (e) { log(`skill link failed ${name}: ${e.message}`); } }
    const m = read(skillMd).match(/^description:[ \t]*(?:[|>][-+]?[ \t]*\r?\n((?:[ \t]+.*\r?\n?)+)|(.+))$/m) || [];
    const short = (m[2] || m[1] || '').replace(/\s+/g, ' ').trim().replace(/^["']|["']$/g, '').split(/(?<=\.)\s/)[0];
    lines.push(`- [[Skills/${name}/SKILL|${name}]] — ${short}`);
  }
  write(p(dir, 'Skills Index.md'), lines.join('\n') + '\n');
}

// Snapshots every CLAUDE.md rule layer into Context/ and links each one to its parent level.
function syncContext() {
  const ctx = p(VAULT, 'Context');
  mkdirp(ctx);
  const entries = [{ file: p(CLAUDE_DIR, 'CLAUDE.md'), name: 'L0 Global', parent: null, level: 0 }];
  if (exists(p(DEV, 'CLAUDE.md'))) entries.push({ file: p(DEV, 'CLAUDE.md'), name: 'L1 Workspace', parent: 'L0 Global', level: 1 });
  const dirs = (d) => (exists(d) ? fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules') : []);
  for (const a of dirs(DEV)) {
    const aDir = p(DEV, a.name);
    if (inside(aDir, VAULT)) continue;
    const aName = `L2 ${titleCase(a.name)}`;
    if (exists(p(aDir, 'CLAUDE.md'))) entries.push({ file: p(aDir, 'CLAUDE.md'), name: aName, parent: 'L1 Workspace', level: 2 });
    for (const pr of dirs(aDir)) {
      if (exists(p(aDir, pr.name, 'CLAUDE.md'))) {
        entries.push({ file: p(aDir, pr.name, 'CLAUDE.md'), name: `L3 ${pr.name}`, parent: aName, level: 3, project: pr.name });
      }
    }
  }
  const map = ['---', 'type: index', '---', '# Context Map', '',
    'Rule layers by level. Claude Code always loads the whole chain from the project up to global.', ''];
  for (const e of entries) {
    if (!exists(e.file)) continue;
    // @imports of vault notes become Obsidian embeds, so the rules show in one place without a second copy.
    const body = read(e.file).replace(/^@(.+)$/gm, (m, f) => (inside(f.trim().replace(/^~/, HOME), VAULT)
      ? `![[${path.basename(f.trim(), '.md')}]]` : m));
    write(p(ctx, `${e.name}.md`), [
      '---', 'type: context', `level: ${e.level}`, `source: "${norm(e.file)}"`,
      e.parent ? `parent: "[[${e.parent}]]"` : 'parent: none', '---',
      `> Snapshot of \`${norm(e.file)}\` (${day()} ${hm()}). Edit the original file, not this one.`,
      e.parent ? `> Inherits from [[${e.parent}]]` : '> Top level', e.project ? `> Project: [[${safeName(e.project)}]]` : '', '',
      body,
    ].join('\n'));
    map.push(`${'  '.repeat(e.level)}- [[${e.name}]]`);
  }
  write(p(ctx, 'Context Map.md'), map.join('\n') + '\n');
}

function rebuildHome(state) {
  const sessions = Object.values(state.sessions || {}).filter((s) => s.note)
    .sort((a, b) => (b.updated || '').localeCompare(a.updated || ''));
  const recent = sessions.slice(0, 12).map((s) => `- ${s.date} · [[${s.note}]] · [[${safeName(s.project)}]]`);
  // Only the latest session per project counts: later sessions supersede earlier open items.
  const cutoff = Date.now() - 21 * 864e5;
  const latest = new Map();
  for (const s of sessions) if (!latest.has(s.project)) latest.set(s.project, s);
  const open = [...latest.values()].filter((s) => Date.parse(s.updated || 0) > cutoff)
    .flatMap((s) => (s.open || []).map((o) => `${o} ← [[${s.note}]]`));
  const home = p(VAULT, 'Home.md');
  setBlock(home, 'recent', `## Recent sessions\n${recent.join('\n') || '- none yet'}`);
  setBlock(home, 'open', `## Open items (latest session per project)\n${open.join('\n') || '- none'}`);
}

function gitCommit(msg) {
  if (!exists(p(VAULT, '.git'))) return;
  const root = path.resolve(VAULT);
  // Runtime state (.brain/) is git-ignored in the vault template; adding an ignored path would abort the commit.
  const files = [...touched].filter((f) => f.startsWith(root + path.sep) && !inside(f, STATE_DIR) && exists(f))
    .map((f) => path.relative(root, f));
  if (!files.length) return;
  spawnSync('git', ['add', '--', ...files], { cwd: VAULT, windowsHide: true });
  spawnSync('git', ['commit', '-q', '-m', msg, '--', ...files], { cwd: VAULT, windowsHide: true });
  touched.clear();
}

// ---------- transcript and summary ----------

function firstTimestamp(file) {
  for (const line of read(file).split('\n', 200)) {
    const m = line.match(/"timestamp":"([^"]+)"/);
    if (m) return m[1];
  }
  return null;
}

// Keeps what a human would read: user prompts, Claude's text and one line per tool call. Drops system reminders,
// injected skill bodies (isMeta) and subagent chatter (isSidechain).
function extractTranscript(file, fromLine) {
  const lines = read(file).split('\n');
  const out = [];
  let title = '';
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i]) continue;
    let o; try { o = JSON.parse(lines[i]); } catch { continue; }
    if (o.type === 'ai-title' && o.aiTitle) title = o.aiTitle;
    if (i < fromLine || o.isSidechain) continue;
    const content = o.message?.content;
    if (o.type === 'user') {
      if (o.isMeta) continue;
      const texts = typeof content === 'string' ? [content] : (content || []).filter((c) => c.type === 'text').map((c) => c.text);
      for (const t of texts) {
        const clean = t.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '')
          .replace(/<local-command-[\s\S]*?<\/local-command-\w+>/g, '').trim();
        if (clean) out.push(`USER: ${clean}`);
      }
    } else if (o.type === 'assistant') {
      for (const c of content || []) {
        if (c.type === 'text' && c.text.trim()) out.push(`CLAUDE: ${c.text.trim()}`);
        if (c.type === 'tool_use') {
          const hint = c.input?.file_path || c.input?.description || c.input?.query || '';
          out.push(`[tool ${c.name}${hint ? `: ${String(hint).slice(0, 120)}` : ''}]`);
        }
      }
    }
  }
  let text = out.join('\n\n');
  if (text.length > MAX_TRANSCRIPT_CHARS) {
    text = `${text.slice(0, 8000)}\n\n[... shortened ...]\n\n${text.slice(-(MAX_TRANSCRIPT_CHARS - 8000))}`;
  }
  return { text, title, lineCount: lines.length };
}

const SUMMARY_PROMPT = `You are the long-term memory of a personal AI assistant (Claude Code).
Summarise the following session excerpt for an Obsidian knowledge base. Be short and concrete (name files, decisions,
dates). Invent nothing and use ONLY the session text below, not any other context. Answer ONLY in exactly this format:

TITLE: <short title, at most 8 words>
## Summary
<3-6 sentences: what was the goal, what was done>
## Results & decisions
- <concrete results, files created, decisions taken>
## Open items
- [ ] <real next steps; otherwise one line "- none">
## Learned about the user
- <lasting facts or preferences; otherwise "- nothing new">
## Gotchas
- <a mistake, trap or detour from this session that can happen again: "what happened → countermeasure". Only real incidents from the text; otherwise "- none">
## Rule proposals
- [ ] <only if the user corrected a behaviour or set a new way of working: one imperative rule, then " → L0" (applies everywhere) or " → <project>"; otherwise "- none">
## Topics
<3-8 Obsidian links to recurring topics or projects>

--- SESSION ---
`;

// Existing hub notes, so summaries link to them instead of inventing new spellings.
function hubNames() {
  const names = ['Groups', 'Topics', 'Areas', 'Organizations'].flatMap((d) =>
    exists(p(VAULT, d)) ? fs.readdirSync(p(VAULT, d)).filter((f) => f.endsWith('.md') && f !== 'README.md').map((f) => f.slice(0, -3)) : []);
  return names.length ? `Prefer links to these existing notes (exact spelling): ${names.join(', ')}.\n` : '';
}

// Strips API tokens and keys before a transcript reaches the summary model or the vault. A token must start at a
// word boundary and contain a digit, so ordinary prose with the same prefixes survives.
const SECRET_RE = /(?<![A-Za-z0-9_-])(?:ntn_|secret_|sk-|sk_live_|ghp_|gho_|github_pat_|xox[bp]-|AIza)(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{16,}/g;
const redact = (s) => s.replace(SECRET_RE, '[REDACTED]');

const sectionLines = (body, name) => ((body.split(`## ${name}`)[1] || '').split('\n## ')[0])
  .split('\n').map((l) => l.trim()).filter(Boolean);

function runSummarizer(input) {
  const opts = {
    input, encoding: 'utf8', cwd: os.tmpdir(), timeout: 300_000, maxBuffer: 16 * 1024 * 1024, windowsHide: true,
    env: { ...process.env, BRAIN_CHILD: '1' },
  };
  if (SUMMARY_CMD) return spawnSync(SUMMARY_CMD, { ...opts, shell: true });
  const args = ['-p', '--model', SUMMARY_MODEL, '--no-session-persistence', '--tools', ''];
  let r = spawnSync('claude', args, opts);
  // npm-installed Claude Code on Windows is a .cmd shim that needs a shell. A shell drops empty arguments, so the
  // empty tool list is passed as a quoted "" there.
  if (r.error?.code === 'ENOENT' && process.platform === 'win32') {
    r = spawnSync('claude', args.map((a) => (a === '' ? '""' : a)), { ...opts, shell: true });
  }
  return r;
}

function summarize(text) {
  const r = runSummarizer(SUMMARY_PROMPT.replace('--- SESSION ---', `${hubNames()}--- SESSION ---`) + redact(text));
  if (r.status !== 0 || !r.stdout?.trim()) {
    throw new Error(`summarizer failed (${r.status}): ${(r.stderr || r.error?.message || '').slice(0, 400)}`);
  }
  const out = r.stdout.trim();
  const title = redact((out.match(/^TITLE:\s*(.+)$/m) || [])[1]?.trim() || '');
  const body = redact(out.replace(/^TITLE:.*$/m, '').trim());
  return {
    title, body,
    open: sectionLines(body, 'Open items').filter((l) => l.startsWith('- [ ]')),
    gotchas: sectionLines(body, 'Gotchas').filter((l) => l.startsWith('- ') && !/^- none\b/i.test(l)),
    rules: sectionLines(body, 'Rule proposals').filter((l) => l.startsWith('- [ ]')),
  };
}

// Gotchas and rule proposals leave the session note so they can change behaviour: gotchas go to the log in
// Topics/Gotchas.md (its curated "Active" list loads at every session start); rule proposals wait in the inbox
// until you approve them.
function recordLearnings(note, { gotchas = [], rules = [] }) {
  if (gotchas.length) {
    if (!exists(GOTCHAS_FILE)) {
      write(GOTCHAS_FILE, ['---', 'type: topic', '---', '# Gotchas', '',
        'Traps from past sessions. "Active" is curated by hand and loads at every session start; "Log" fills itself.', '',
        '## Active', '', '## Log', ''].join('\n'));
    }
    for (const g of gotchas) appendUnique(GOTCHAS_FILE, `${g} · [[${note}]]`, '## Log');
  }
  if (rules.length) {
    if (!exists(RULES_FILE)) {
      write(RULES_FILE, ['---', 'type: inbox', '---', '# Rule proposals', '',
        'Proposals for CLAUDE.md from session summaries. Apply only after you approve; then tick them. Strike rejected ones through.', ''].join('\n'));
    }
    for (const r of rules) appendUnique(RULES_FILE, `${r} · [[${note}]]`);
  }
}

const activeGotchas = (max = 10) => sectionLines(read(GOTCHAS_FILE), 'Active').filter((l) => l.startsWith('- ')).slice(0, max);

function processJob(job) {
  const { session_id: id, transcript_path: transcript, cwd, event, reason } = job;
  if (!id || !transcript || !exists(transcript)) { log(`skip job: no transcript for ${id}`); return; }
  const markDone = (lines) => withLock(() => {
    const s = loadState(); s.sessions ??= {}; s.sessions[id] = { ...s.sessions[id], processedLines: lines }; saveState(s);
  });
  if (isExcluded(cwd)) { markDone(lineCount(transcript)); log(`skip ${id}: folder is excluded`); return; }
  const prev = loadState().sessions?.[id] || {};
  const { text, title: aiTitle, lineCount: lines } = extractTranscript(transcript, prev.processedLines || 0);
  if (text.replace(/\[tool[^\]]*\]/g, '').trim().length < 300) {
    markDone(lines);
    log(`skip ${id}: too little new content`);
    return;
  }
  const label = event === 'PreCompact' ? `before compact (${reason || 'auto'})`
    : event === 'Backfill' ? 'imported later' : `session end (${reason || 'exit'})`;
  recordSummary(id, { cwd, text, label, aiTitle, started: prev.started || firstTimestamp(transcript), processedLines: lines });
}

// Writes or extends the session note for one summarised chunk and links it into the vault.
function recordSummary(id, { cwd, text, label, aiTitle, started: startedTs, processedLines }) {
  const cls = classify(cwd);
  const summary = summarize(text);
  withLock(() => {
    const state = loadState();
    state.sessions ??= {};
    state.projects ??= {};
    // Another worker (a parallel catch-up or capture) may have summarised the same lines meanwhile.
    if ((state.sessions[id]?.processedLines || 0) >= processedLines) { log(`skip ${id}: already summarised`); return; }
    const s = { ...(state.sessions[id] || {}) };
    const now = new Date();
    const projFile = ensureProjectNote(cls);
    const projLink = `[[${safeName(cls.project)}]]`;
    if (!s.note) {
      const title = safeName(summary.title || aiTitle || 'Session');
      const started = startedTs ? new Date(startedTs) : now;
      const base = `${day(started)} ${pad(started.getHours())}${pad(started.getMinutes())} ${title}`;
      // Two sessions with the same title in the same minute must not share a note.
      s.note = base;
      for (let i = 2; exists(p(VAULT, 'Sessions', `${s.note}.md`)); i++) s.note = `${base} (${i})`;
      s.date = day(started);
      s.parts = 0;
      const prevId = state.projects[cls.project]?.lastSession;
      const prevNote = prevId && prevId !== id ? state.sessions[prevId]?.note : null;
      write(p(VAULT, 'Sessions', `${s.note}.md`), [
        '---', 'type: session', `session_id: ${id}`, `date: ${s.date}`, `project: "${projLink}"`,
        `area: "[[${safeName(cls.area)}]]"`, prevNote ? `previous: "[[${prevNote}]]"` : 'previous: none',
        `resume: "claude --resume ${id}"`, '---',
        `# ${title}`, '',
        `Project ${projLink} · Day [[${s.date}]]${prevNote ? ` · Previous session [[${prevNote}]]` : ''}`, '',
      ].join('\n'));
      if (prevNote) appendUnique(p(VAULT, 'Sessions', `${prevNote}.md`), `- Next session: [[${s.note}]]`, '## Links');
      appendUnique(projFile, `- ${s.date} [[${s.note}]]`, '## Sessions');
      appendUnique(p(VAULT, 'Daily', `${s.date}.md`), `- ${hm(started)} [[${s.note}]] · ${projLink}`, '## Sessions');
      state.projects[cls.project] = { lastSession: id, area: cls.area };
    }
    s.parts = (s.parts || 0) + 1;
    fs.appendFileSync(touch(p(VAULT, 'Sessions', `${s.note}.md`)), `\n---\n### Part ${s.parts} · ${label} · ${day(now)} ${hm(now)}\n\n${summary.body}\n`);
    recordLearnings(s.note, summary);
    Object.assign(s, { open: summary.open, project: cls.project, processedLines, updated: now.toISOString() });
    state.sessions[id] = s;
    saveState(state);
    rebuildHome(state);
    rebuildMemoryIndex();
    linkSkills();
    syncContext();
    gitCommit(`brain: ${s.note} (part ${s.parts})`);
    log(`summarized ${id} -> ${s.note} part ${s.parts}`);
  });
}

// ---------- commands ----------

function cmdSessionStart() {
  const input = readStdin();
  const cwd = input.cwd || process.cwd();
  const cls = classify(cwd);
  const notes = [];
  const excluded = isExcluded(cwd);
  let scaffolded = false;
  let firstRun = false;
  if (excluded) {
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart',
      additionalContext: 'Brain: this folder is excluded (brain.config.json "exclude"). Nothing from this session is summarised or written to the vault; do not copy its content into the vault either.' } }));
    return;
  }
  try {
    withLock(() => {
      const state = loadState();
      state.sessions ??= {};
      firstRun = !state.catchupSince;
      const s = state.sessions[input.session_id] || {};
      s.started ??= new Date().toISOString();
      s.project = cls.project;
      if (input.session_id) state.sessions[input.session_id] = s;
      saveState(state);
      if (!cls.ephemeral) {
        ensureProjectNote(cls);
        scaffolded = ensureProjectClaudeMd(cls);
        linkMemories(cwd);
      }
      const recent = Object.entries(state.sessions)
        .filter(([sid, x]) => sid !== input.session_id && x.note && x.project === cls.project)
        .sort((a, b) => (b[1].updated || '').localeCompare(a[1].updated || ''))
        .slice(0, 3);
      // Open items only from the latest session; older ones are superseded.
      for (const [i, [, x]] of recent.entries()) {
        const open = i === 0 && x.open?.length ? ` — open: ${x.open.slice(0, 3).map((o) => o.replace('- [ ] ', '')).join('; ')}` : '';
        notes.push(`- ${x.date}: "${x.note}"${open}`);
      }
    });
  } catch (e) { log(`session-start error: ${e.message}`); }

  if (!process.env.BRAIN_NO_BACKGROUND) {
    // Safety net for sessions whose SessionEnd hook never fired (crash, closed window).
    spawn(process.execPath, [SELF, 'catchup', '30', input.session_id || ''], {
      detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, BRAIN_CHILD: '1' },
    }).unref();
  }

  const ctx = [
    `Brain (Obsidian vault): ${norm(VAULT)}. Context: project "${cls.project}", area "${cls.area}", level L${cls.level}.`,
    `Project note: ${norm(projectNote(cls))}. Session notes live in ${norm(VAULT)}/Sessions.`,
    `Search past context by meaning before asking the user: node ${norm(path.dirname(SELF))}/search.mjs "<question>".`,
  ];
  const gotchas = activeGotchas();
  if (gotchas.length) ctx.push(`Known gotchas (from ${norm(GOTCHAS_FILE)}), mind them before risky steps:`, ...gotchas);
  const pendingRules = (read(RULES_FILE).match(/^- \[ \] (?!~~)/gm) || []).length;
  if (pendingRules) ctx.push(`${pendingRules} rule proposals wait in ${norm(RULES_FILE)}. Mention this once at the end of your first answer; apply them only after the user approves.`);
  if (firstRun) ctx.push(`First run of the brain hooks: transcripts that existed before today are marked as done and are not imported. Tell the user once; to import an old session on purpose: node ${tilde(SELF)} backfill <transcript.jsonl>.`);
  if (input.source === 'compact') ctx.push('This session was just compacted; the part summary is being written to the session note in the background.');
  if (notes.length) ctx.push('Recent sessions in this project:', ...notes);
  if (scaffolded) ctx.push(`New project: ${cls.root}/CLAUDE.md was created from the template (level L3, inherits from ${cls.area}). Fill in the TODOs with the user once the goal is clear.`);
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: ctx.join('\n') },
    ...(scaffolded ? { systemMessage: `brain: new project detected, CLAUDE.md created in ${cls.root}` } : {}),
  }));
}

function cmdCapture() {
  const input = readStdin();
  if (!input.session_id || !input.transcript_path || isExcluded(input.cwd)) return;
  const job = {
    session_id: input.session_id, transcript_path: input.transcript_path, cwd: input.cwd,
    event: input.hook_event_name, reason: input.trigger || input.reason, queued: new Date().toISOString(),
  };
  const jobFile = p(QUEUE_DIR, `${Date.now()}-${safeName(input.session_id)}.json`);
  mkdirp(QUEUE_DIR);
  fs.writeFileSync(jobFile, JSON.stringify(job), 'utf8');
  // Detached, so the summary survives Claude Code exiting. BRAIN_CHILD stops the summariser's own hooks.
  spawn(process.execPath, [SELF, 'worker', jobFile], {
    detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, BRAIN_CHILD: '1' },
  }).unref();
}

function cmdWorker(jobFile) {
  try {
    processJob(JSON.parse(read(jobFile)));
    fs.rmSync(jobFile, { force: true });
  } catch (e) {
    log(`worker error ${jobFile}: ${e.stack || e.message}`);
  }
}

function transcriptCwd(file) {
  for (const line of read(file).split('\n', 200)) {
    const m = line.match(/"cwd":"((?:[^"\\]|\\.)*)"/);
    if (m) return JSON.parse(`"${m[1]}"`);
  }
  return HOME;
}

function cmdBackfill(transcript, cwd) {
  if (!transcript) throw new Error('usage: brain.mjs backfill <transcript.jsonl> [cwd]');
  const id = path.basename(transcript, '.jsonl');
  processJob({ session_id: id, transcript_path: transcript, cwd: cwd || transcriptCwd(transcript), event: 'Backfill', reason: 'manual' });
}

// Safety net for sessions whose SessionEnd hook never fired. Rules that keep it cheap and idempotent:
// - First run: every transcript that is already idle is marked as done (no silent import of your whole history;
//   use `backfill` on purpose for old sessions). Only content written after that point is caught up.
// - At most CATCHUP_MAX transcripts per run; the rest follow at the next session start.
// - One catch-up at a time (lock folder), and recordSummary re-checks the cursor inside the vault lock.
function cmdCatchup(minIdleMin = 30, skipId = '') {
  if (!exists(PROJECTS_DIR)) return;
  mkdirp(STATE_DIR);
  const lock = p(STATE_DIR, 'catchup.lock');
  try { fs.mkdirSync(lock); } catch {
    try { if (Date.now() - fs.statSync(lock).mtimeMs < 3_600_000) return; fs.rmdirSync(lock); fs.mkdirSync(lock); } catch { return; }
  }
  try {
    const idle = [];
    for (const slug of fs.readdirSync(PROJECTS_DIR)) {
      const dir = p(PROJECTS_DIR, slug);
      if (!fs.statSync(dir).isDirectory()) continue;
      for (const f of fs.readdirSync(dir)) {
        if (!f.endsWith('.jsonl')) continue;
        const file = p(dir, f);
        const id = f.replace(/\.jsonl$/, '');
        const stat = fs.statSync(file);
        if (id === skipId || Date.now() - stat.mtimeMs < minIdleMin * 60_000) continue;
        idle.push({ file, id, mtime: stat.mtimeMs });
      }
    }
    if (!loadState().catchupSince) {
      withLock(() => {
        const s = loadState();
        s.sessions ??= {};
        for (const { file, id } of idle) s.sessions[id] = { ...s.sessions[id], processedLines: Math.max(s.sessions[id]?.processedLines || 0, lineCount(file)) };
        s.catchupSince = new Date().toISOString();
        saveState(s);
      });
      log(`catchup: first run, ${idle.length} existing transcripts marked as done`);
      return;
    }
    const state = loadState();
    const todo = idle.filter(({ file, id }) => (state.sessions?.[id]?.processedLines || 0) < lineCount(file) - 1)
      .sort((a, b) => a.mtime - b.mtime).slice(0, CATCHUP_MAX);
    for (const { file } of todo) {
      try { cmdBackfill(file); } catch (e) { log(`catchup error ${file}: ${e.message}`); }
    }
  } finally {
    try { fs.rmdirSync(lock); } catch {}
  }
}

function cmdSync() {
  withLock(() => {
    linkMemories();
    rebuildMemoryIndex();
    linkSkills();
    syncContext();
    rebuildHome(loadState());
    gitCommit('brain: sync');
  });
}

const [cmd, ...args] = process.argv.slice(2);
const hookCommands = new Set(['session-start', 'capture']);
// The summariser runs `claude -p`, which fires hooks again: every hook entry point exits early in that child.
if (!(process.env.BRAIN_CHILD && hookCommands.has(cmd))) {
  try {
    if (cmd === 'session-start') cmdSessionStart();
    else if (cmd === 'capture') cmdCapture();
    else if (cmd === 'worker') cmdWorker(args[0]);
    else if (cmd === 'backfill') cmdBackfill(args[0], args[1]);
    else if (cmd === 'catchup') cmdCatchup(Number(args[0] ?? 30), args[1]);
    else if (cmd === 'sync') { cmdSync(); console.log(`synced ${norm(VAULT)}`); }
    else { console.error('usage: brain.mjs session-start|capture|worker <job>|backfill <transcript> [cwd]|catchup [min]|sync'); process.exitCode = 1; }
  } catch (e) {
    log(`${cmd} failed: ${e.stack || e.message}`);
    // Hooks must never break Claude Code; manual commands report the error.
    if (!hookCommands.has(cmd)) { console.error(e.message); process.exitCode = 1; }
  }
}
