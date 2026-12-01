// Feeds sample PreToolUse payloads to guard.mjs and checks block (exit 2) or allow (exit 0).
// Uses its own lock file in the temp dir, so it never touches a real running operation.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ops-guard-test-'));
const LOCK = path.join(dir, '.ops-active');
const env = { ...process.env, OPS_GUARD_LOCK: LOCK };

const run = (tool_name, tool_input, extraEnv = {}) =>
  spawnSync(process.execPath, [path.join(ROOT, 'guard.mjs')], {
    input: JSON.stringify({ tool_name, tool_input }), encoding: 'utf8', env: { ...env, ...extraEnv },
  }).status;

const cases = [
  // [operation active, tool, input, expected exit]
  [false, 'Bash', { command: 'curl -A "Mozilla/5.0" https://example.com/jobs' }, 2],
  [false, 'PowerShell', { command: 'Invoke-WebRequest -UserAgent "Mozilla/5.0" https://example.com' }, 2],
  [false, 'Bash', { command: 'curl -s https://api.github.com' }, 0],
  [false, 'mcp__mail__send_message', {}, 0],
  [false, 'Bash', { command: 'git push origin main' }, 0],
  [true, 'mcp__mail__send_message', {}, 2],
  [true, 'mcp__mail__reply', {}, 2],
  [true, 'mcp__mail__create_draft', {}, 0],
  [true, 'mcp__chat_Slack__send_message', {}, 2],
  [true, 'Bash', { command: 'git push' }, 2],
  [true, 'Bash', { command: 'gh pr create --fill' }, 2],
  [true, 'Bash', { command: 'gh repo create demo --private' }, 2],
  [true, 'Bash', { command: 'npm publish' }, 2],
  [true, 'Bash', { command: 'grep -o "x.\\{0,6000\\}" ~/.claude/projects/a/b.jsonl' }, 2],
  // Bypass variants that a plain "git push" regex would miss.
  [true, 'Bash', { command: 'git -C . push' }, 2],
  [true, 'Bash', { command: '"git" push origin main' }, 2],
  [true, 'Bash', { command: 'git -c core.sshCommand=ssh push' }, 2],
  [true, 'Bash', { command: 'git --no-pager push --force' }, 2],
  [true, 'PowerShell', { command: "& 'git.exe' push" }, 2],
  [true, 'Bash', { command: 'cd repo && git push' }, 2],
  [true, 'Bash', { command: 'git commit -m "push later"' }, 0],
  [true, 'Bash', { command: 'git log --oneline -5' }, 0],
  // GitHub API writes and other publishing commands.
  [true, 'Bash', { command: 'gh api -X POST repos/o/r/releases' }, 2],
  [true, 'Bash', { command: 'gh api --method=DELETE repos/o/r' }, 2],
  [true, 'Bash', { command: 'gh api repos/o/r/issues -f title=x' }, 2],
  [true, 'Bash', { command: 'gh api repos/o/r/pulls' }, 0],
  [true, 'Bash', { command: 'gh release create v1.0.0' }, 2],
  [true, 'Bash', { command: 'gh repo edit --visibility public' }, 2],
  [true, 'Bash', { command: 'pnpm publish --access public' }, 2],
  [true, 'Bash', { command: 'yarn npm publish' }, 2],
  [true, 'Bash', { command: 'bun publish' }, 2],
  [true, 'Bash', { command: 'npm run build' }, 0],
  [true, 'Bash', { command: 'gh pr view 3' }, 0],
  [true, 'Bash', { command: 'git status' }, 0],
  [true, 'Read', { file_path: 'x' }, 0],
];

let failed = 0;
for (const [ops, tool, input, want] of cases) {
  if (ops) fs.writeFileSync(LOCK, '{"name":"test"}');
  else fs.rmSync(LOCK, { force: true });
  const got = run(tool, input);
  const ok = got === want;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ops=${ops} ${tool} ${JSON.stringify(input).slice(0, 60)} → ${got} (want ${want})`);
}

// Robustness: malformed payloads and broken rules files must never block a tool call.
const bad = spawnSync(process.execPath, [path.join(ROOT, 'guard.mjs')], { input: 'not json', encoding: 'utf8', env }).status;
const noRules = run('Bash', { command: 'git push' }, { OPS_GUARD_RULES: path.join(dir, 'missing.json') });
for (const [label, got] of [['malformed payload', bad], ['missing rules file', noRules]]) {
  if (got !== 0) failed++;
  console.log(`${got === 0 ? 'ok  ' : 'FAIL'} ${label} → ${got} (want 0)`);
}

// digest.mjs smoke: streams the sample transcript and reports prompts, agents and token use.
const dg = spawnSync(process.execPath, [path.join(ROOT, 'digest.mjs'), path.join(ROOT, 'fixtures', 'sample-transcript.jsonl')], { encoding: 'utf8' });
const dgOk = dg.status === 0 && /turns 2 \| output 420/.test(dg.stdout) && /sonnet "Research app A"/.test(dg.stdout);
if (!dgOk) failed++;
console.log(`${dgOk ? 'ok  ' : 'FAIL'} digest.mjs sample transcript`);

fs.rmSync(dir, { recursive: true, force: true });
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
