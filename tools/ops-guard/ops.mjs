#!/usr/bin/env node
// Operation control: start/stop the guarded mode, pre-flight check, RAM report and watch.
//   node ops.mjs start <name>   pre-flight + create the lock file (guard.mjs then enforces the "ops" rules)
//   node ops.mjs stop           remove the lock, list what is still running
//   node ops.mjs status         lock state, free RAM, Claude Code sessions, browsers
//   node ops.mjs ram [--watch]  free RAM and top processes; --watch prints a line only when the level changes
//                               (meant for Claude Code's Monitor tool in the orchestrator session)
// Thresholds and the list of heavy desktop apps come from rules.json (minFreeGb, critFreeGb, heavyApps).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const LOCK = process.env.OPS_GUARD_LOCK || path.join(ROOT, '.ops-active');
let rules = {};
try { rules = JSON.parse(fs.readFileSync(process.env.OPS_GUARD_RULES || path.join(ROOT, 'rules.json'), 'utf8')); } catch {}
const WARN_GB = rules.minFreeGb ?? 2.5; // no new agents or browsers below this
const CRIT_GB = rules.critFreeGb ?? 1.5; // close the browser and the heaviest idle session below this
const HEAVY_APPS = rules.heavyApps ?? [];
const WIN = process.platform === 'win32';

const freeGb = () => os.freemem() / 1024 ** 3;
const level = (gb) => (gb < CRIT_GB ? 'CRITICAL' : gb < WARN_GB ? 'WARN' : 'OK');
const sh = (file, args) => { try { return execFileSync(file, args, { encoding: 'utf8', windowsHide: true }); } catch { return ''; } };

// Process name, count and resident memory in MB, grouped by name, biggest first.
function processes() {
  const groups = new Map();
  if (WIN) {
    const ps = 'Get-Process | Group-Object ProcessName | ForEach-Object { "{0}`t{1}`t{2}" -f $_.Name, $_.Count, [math]::Round(($_.Group | Measure-Object WorkingSet64 -Sum).Sum/1MB) }';
    for (const l of sh('powershell.exe', ['-NoProfile', '-Command', ps]).trim().split(/\r?\n/).filter(Boolean)) {
      const [name, count, mb] = l.split('\t');
      groups.set(name, { name, count: Number(count), mb: Number(mb) });
    }
  } else {
    for (const l of sh('ps', ['-axo', 'rss=,comm=']).trim().split('\n').filter(Boolean)) {
      const m = l.trim().match(/^(\d+)\s+(.+)$/);
      if (!m) continue;
      const name = path.basename(m[2]);
      const g = groups.get(name) || { name, count: 0, mb: 0 };
      g.count++; g.mb += Math.round(Number(m[1]) / 1024);
      groups.set(name, g);
    }
  }
  return [...groups.values()].sort((a, b) => b.mb - a.mb);
}

// Claude Code CLI sessions (not the desktop app). Windows: claude.exe outside the Store app folder.
function cliSessions() {
  if (WIN) {
    const ps = "Get-CimInstance Win32_Process -Filter \"Name='claude.exe'\" | Where-Object { $_.CommandLine -notmatch 'WindowsApps' } | ForEach-Object { '{0}|{1}' -f $_.ProcessId, [math]::Round($_.WorkingSetSize/1MB) }";
    const out = sh('powershell.exe', ['-NoProfile', '-Command', ps]).trim();
    return out ? out.split(/\r?\n/).map((l) => l.split('|')) : [];
  }
  return sh('ps', ['-axo', 'pid=,rss=,args=']).split('\n')
    .filter((l) => /(^|\/)claude(\s|$)/.test(l.trim().split(/\s+/).slice(2).join(' ')) && !/Claude\.app/.test(l))
    .map((l) => { const [pid, rss] = l.trim().split(/\s+/); return [pid, Math.round(Number(rss) / 1024)]; });
}

function report() {
  const gb = freeGb();
  const procs = processes();
  const sessions = cliSessions();
  const browser = procs.filter((x) => /^(chrome|Google Chrome|chromium|msedge)/i.test(x.name));
  const bMb = browser.reduce((s, x) => s + x.mb, 0);
  console.log(`Free RAM ${gb.toFixed(1)} of ${(os.totalmem() / 1024 ** 3).toFixed(1)} GB → ${level(gb)}`);
  if (process.platform === 'darwin') console.log('  (macOS counts file cache as used; treat "free" as a lower bound)');
  console.log(`Claude Code sessions: ${sessions.length} (${sessions.map(([, mb]) => `${mb} MB`).join(', ') || '-'})`);
  console.log(`Browsers: ${browser.length ? `${browser.reduce((s, x) => s + x.count, 0)} processes, ${bMb} MB` : 'not running'}`);
  console.log(`Top processes: ${procs.slice(0, 6).map((x) => `${x.name} ${x.mb} MB`).join(' · ') || '-'}`);
  return { gb, procs, sessions };
}

const [command = 'status', arg] = process.argv.slice(2);

if (command === 'start') {
  const { gb, procs, sessions } = report();
  // Exact, case-sensitive names: the desktop app runs as "Claude", the CLI that runs this operation as "claude".
  const open = HEAVY_APPS.filter((n) => procs.some((x) => x.name === n));
  console.log('\nPre-flight:');
  console.log(`- RAM: ${level(gb)}${gb < WARN_GB ? ' → free memory before starting agents' : ''}`);
  if (open.length) console.log(`- Close if not needed: ${open.join(', ')}`);
  if (sessions.length > 2) console.log(`- ${sessions.length} Claude Code sessions open; the plan is 1 orchestrator (+ 1 optional). Close the rest.`);
  fs.writeFileSync(LOCK, JSON.stringify({ name: arg || 'operation', started: new Date().toISOString() }, null, 2));
  console.log(`\nOperation "${arg || 'operation'}" active. Guard on (rules.json "ops"): no sending or posting, no push/publish, no raw transcript grep, no new agents/browsers/servers below ${WARN_GB} GB.`);
} else if (command === 'stop') {
  if (fs.existsSync(LOCK)) fs.unlinkSync(LOCK);
  console.log('Operation stopped, guard back to the always-on rules only.\n');
  report();
  console.log('\nClose idle sessions and the agent browser if they are still listed.');
} else if (command === 'ram') {
  if (arg !== '--watch') {
    report();
  } else {
    let last = null;
    const tick = () => {
      const gb = freeGb();
      const lv = level(gb);
      if (lv !== last) {
        const hint = lv === 'CRITICAL' ? ' → close the agent browser and the heaviest idle session now'
          : lv === 'WARN' ? ' → no new agents or browsers' : '';
        console.log(`${new Date().toTimeString().slice(0, 5)} RAM ${lv}: ${gb.toFixed(1)} GB free${hint}`);
        last = lv;
      }
    };
    tick();
    setInterval(tick, 60_000);
  }
} else if (command === 'status') {
  console.log(fs.existsSync(LOCK) ? `Operation active: ${fs.readFileSync(LOCK, 'utf8')}` : 'No operation active.');
  report();
} else {
  console.error('usage: node ops.mjs start <name> | stop | status | ram [--watch]');
  process.exitCode = 1;
}
