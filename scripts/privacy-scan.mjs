#!/usr/bin/env node
// Anonymisation scan before publishing: checks every tracked and untracked (not ignored) file, and optionally the
// whole Git history, for personal data and secrets.
//
//   node scripts/privacy-scan.mjs [--denylist <file>] [--history] [--out <report.md>]
//
// Built-in checks: e-mail addresses, phone numbers, token-shaped secrets, 32-hex IDs and UUIDs, home-folder paths
// with a real user name, Git author identities. Your own names and terms go into a private denylist file
// (default .privacy-denylist.txt, git-ignored), one per line:
//   term                      whole-word match, case-insensitive
//   prefix*                   matches any word starting with prefix
//   term | allow: README.md, LICENSE    allowed only in these files (e.g. an author credit)
//   # comment
// The report never prints denylisted terms; findings show "denylist #<line>" and a masked excerpt.
// Exit code 1 when anything is found.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const repo = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).stdout.trim() || process.cwd();
const denyFile = opt('--denylist') || path.join(repo, '.privacy-denylist.txt');
const withHistory = args.includes('--history');
const out = opt('--out');

// ---------- rules ----------

const ALLOWED_EMAIL_DOMAINS = /@(example\.(com|org|net)|users\.noreply\.github\.com|anthropic\.com)$/i;
const ALLOWED_HOME_NAMES = new Set(['me', 'you', 'user', 'runner', 'public', 'default', 'shared']);
const generic = [
  { id: 'email', re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g, ok: (m) => ALLOWED_EMAIL_DOMAINS.test(m) },
  { id: 'phone', re: /(?<![\w.:/-])\+\d{1,3}[ .-]?\(?\d{1,4}\)?(?:[ .-]?\d{2,4}){2,4}(?![\w-])|(?<![\w.:/-])\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}(?![\w-])/g },
  { id: 'token', re: /(?<![A-Za-z0-9_-])(?:sk-|sk_live_|ntn_|secret_|ghp_|gho_|github_pat_|xox[bp]-|AIza)[A-Za-z0-9_-]{16,}/g },
  { id: 'hex-id', re: /(?<![0-9a-f])[0-9a-f]{32}(?![0-9a-f])/gi },
  { id: 'uuid', re: /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi },
  { id: 'win-user-path', re: /[A-Za-z]:(?:\\\\?|\/)Users(?:\\\\?|\/)([^\\/\s<>`"'*%]+)/gi, ok: (m, g) => ALLOWED_HOME_NAMES.has(g[1].toLowerCase()) },
  { id: 'unix-home-path', re: /(?<![\w.])\/(?:Users|home)\/([A-Za-z0-9._-]+)/g, ok: (m, g) => ALLOWED_HOME_NAMES.has(g[1].toLowerCase()) },
];

const deny = [];
if (fs.existsSync(denyFile)) {
  fs.readFileSync(denyFile, 'utf8').split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const [term, allowPart] = line.split('|').map((s) => s.trim());
    const allow = (allowPart || '').replace(/^allow:\s*/i, '').split(',').map((s) => s.trim()).filter(Boolean);
    const prefix = term.endsWith('*');
    const esc = (prefix ? term.slice(0, -1) : term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    deny.push({ n: i + 1, re: new RegExp(`(?<![A-Za-z0-9])${esc}${prefix ? '' : '(?![A-Za-z0-9])'}`, 'gi'), allow });
  });
}

// ---------- scanning ----------

const findings = [];
const allowed = [];
const mask = (s) => s.replace(/\S/g, '•');

// Every denylisted term in an excerpt is masked, so the report itself never leaks a term.
const maskAll = (line) => deny.reduce((s, d) => s.replace(d.re, (m) => mask(m)), line);

function scanText(where, text, file, single = false) {
  text.split(/\r?\n/).forEach((line, i) => {
    const loc = single ? where : `${where}:${i + 1}`;
    for (const r of generic) {
      for (const m of line.matchAll(r.re)) {
        if (r.ok?.(m[0], m)) continue;
        findings.push({ rule: r.id, loc, excerpt: maskAll(line.trim()).slice(0, 140) });
      }
    }
    for (const d of deny) {
      for (const m of line.matchAll(d.re)) {
        const entry = { rule: `denylist #${d.n}`, loc, excerpt: maskAll(line.trim()).slice(0, 140) };
        if (file && d.allow.includes(file)) allowed.push(entry);
        else findings.push(entry);
      }
    }
  });
}

const list = spawnSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: repo, encoding: 'utf8' })
  .stdout.split('\0').filter(Boolean);
let scanned = 0;
for (const rel of list) {
  const full = path.join(repo, rel);
  if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) continue;
  const buf = fs.readFileSync(full);
  if (buf.includes(0)) continue; // binary
  scanText(rel, buf.toString('utf8'), rel);
  scanned++;
}

const identities = new Set();
let commits = 0;
if (withHistory) {
  const log = spawnSync('git', ['log', '--all', '-p', '--no-color', '--format=@@COMMIT %h%n@@ID %an <%ae>%n@@ID %cn <%ce>%n%B'],
    { cwd: repo, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }).stdout;
  let commit = '';
  let file = null;
  log.split('\n').forEach((line) => {
    if (line.startsWith('@@COMMIT ')) { commit = line.slice(9); file = null; commits++; return; }
    if (line.startsWith('@@ID ')) { identities.add(line.slice(5)); return; }
    if (line.startsWith('+++ b/')) { file = line.slice(6); return; }
    if (line.startsWith('diff --git') || line.startsWith('--- ') || line.startsWith('+++ ') || line.startsWith('index ')) return;
    const where = file ? `history ${commit} ${file}` : `history ${commit} message`;
    if (file && !/^[+-]/.test(line)) return;
    scanText(where, file ? line.slice(1) : line, file, true);
  });
  for (const id of identities) {
    const email = (id.match(/<([^>]*)>/) || [])[1] || '';
    if (email && !ALLOWED_EMAIL_DOMAINS.test(email)) findings.push({ rule: 'git-identity', loc: 'history', excerpt: id });
    for (const d of deny) {
      if (d.re.test(id) && !d.allow.includes('git-author')) findings.push({ rule: `denylist #${d.n}`, loc: 'git identity', excerpt: mask(id) });
      d.re.lastIndex = 0;
    }
  }
}

// ---------- report ----------

const uniq = (arr) => [...new Map(arr.map((f) => [`${f.rule}|${f.loc}|${f.excerpt}`, f])).values()];
const F = uniq(findings);
const A = uniq(allowed);
const lines = [
  `Files scanned: ${scanned}${withHistory ? ` · commits scanned: ${commits}` : ''} · denylist entries: ${deny.length}`,
  `Findings: ${F.length} · allowed occurrences: ${A.length}`,
];
if (withHistory) lines.push(`Git identities in history: ${[...identities].map((i) => i.replace(/^[^<]*/, (n) => (deny.some((d) => { const t = d.re.test(n); d.re.lastIndex = 0; return t && d.allow.includes('git-author'); }) ? '<author credit> ' : n))).join('; ')}`);
if (F.length) lines.push('', '| Rule | Location | Excerpt |', '|---|---|---|', ...F.map((f) => `| ${f.rule} | ${f.loc} | \`${f.excerpt.replace(/\|/g, '\\|').replace(/`/g, "'")}\` |`));
if (A.length) lines.push('', 'Allowed (listed with `allow:` in the denylist):', ...A.map((f) => `- ${f.rule} at ${f.loc}`));
const report = lines.join('\n');
console.log(report);
if (out) fs.writeFileSync(out, `${report}\n`, 'utf8');
process.exit(F.length ? 1 : 0);
