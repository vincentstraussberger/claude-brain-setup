#!/usr/bin/env node
// Low-memory digest of a Claude Code transcript: user prompts, agents started, messages between sessions,
// token use and the last assistant texts.
//   node digest.mjs <transcript.jsonl> [--since 2026-01-31T00:00] [--last 2]
// Streams line by line, so even 10+ MB transcripts stay small in RAM (unlike grep with wide patterns).
import fs from 'node:fs';
import readline from 'node:readline';

const argv = process.argv.slice(2);
const file = argv[0];
const opt = (name, def) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : def);
const since = opt('--since', '');
const lastN = Number(opt('--last', 2));
if (!file || !fs.existsSync(file)) {
  console.error('usage: node digest.mjs <transcript.jsonl> [--since ISO] [--last N]');
  process.exit(1);
}

const s = { first: null, last: null, turns: 0, out: 0, cacheRead: 0, models: {}, prompts: [], agents: [], sends: [], texts: [] };
const rl = readline.createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity });
for await (const line of rl) {
  let e;
  try { e = JSON.parse(line); } catch { continue; }
  if (!e.timestamp || e.timestamp < since || e.isSidechain || e.isMeta) continue;
  s.first ??= e.timestamp;
  s.last = e.timestamp;
  const c = e.message?.content;
  const at = e.timestamp.slice(0, 16);
  if (e.type === 'user') {
    const t = typeof c === 'string' ? c : (c || []).filter((b) => b.type === 'text').map((b) => b.text).join(' ');
    if (t && !t.startsWith('<')) s.prompts.push(`[${at}] ${t.replace(/\s+/g, ' ').slice(0, 300)}`);
  } else if (e.type === 'assistant' && e.message) {
    s.turns++;
    const u = e.message.usage || {};
    s.out += u.output_tokens || 0;
    s.cacheRead += u.cache_read_input_tokens || 0;
    if (e.message.model) s.models[e.message.model] = (s.models[e.message.model] || 0) + 1;
    for (const b of c || []) {
      if (b.type === 'tool_use' && b.name === 'Agent') s.agents.push(`[${at}] ${b.input.model || 'inherit'} "${b.input.description}"`);
      if (b.type === 'tool_use' && b.name === 'SendMessage') s.sends.push(`[${at}] → ${b.input.to}: ${String(b.input.message || '').split('\n')[0].slice(0, 120)}`);
    }
    const t = (c || []).filter((b) => b.type === 'text').map((b) => b.text).join(' ').trim();
    if (t) {
      s.texts.push(`[${at}] ${t.slice(0, 2000)}`);
      if (s.texts.length > lastN) s.texts.shift();
    }
  }
}

console.log(`${s.first?.slice(0, 16)} → ${s.last?.slice(0, 16)} UTC | turns ${s.turns} | output ${s.out} | avg context ${s.turns ? Math.round(s.cacheRead / s.turns / 1000) : 0}k | models ${JSON.stringify(s.models)}`);
console.log('\nPROMPTS'); s.prompts.forEach((x) => console.log(` - ${x}`));
console.log('\nAGENTS'); s.agents.forEach((x) => console.log(` - ${x}`));
console.log(`\nMESSAGES (${s.sends.length})`); s.sends.forEach((x) => console.log(` - ${x}`));
console.log('\nLAST TEXTS'); s.texts.forEach((x) => console.log(`${x}\n`));
