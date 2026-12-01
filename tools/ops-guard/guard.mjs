#!/usr/bin/env node
// PreToolUse hook: guardrails for agent operations. Exit 2 blocks the tool call; stderr goes back to Claude.
// The rules match command text, so they catch accidents and common variants; they are not a security boundary.
// Rules live in rules.json: "always" applies in every session, "ops" only while an operation is active (lock file),
// "ramGated" calls (new agents, browsers, dev servers) are refused during an operation when free RAM < minFreeGb.
//
// Configuration (optional): OPS_GUARD_RULES (path to rules.json), OPS_GUARD_LOCK (path to the lock file).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const RULES = process.env.OPS_GUARD_RULES || path.join(ROOT, 'rules.json');
const LOCK = process.env.OPS_GUARD_LOCK || path.join(ROOT, '.ops-active');

const block = (why) => {
  process.stderr.write(`ops-guard blocked this: ${why}\n`);
  process.exit(2);
};

let input, rules;
try {
  input = JSON.parse(fs.readFileSync(0, 'utf8'));
  rules = JSON.parse(fs.readFileSync(RULES, 'utf8'));
} catch {
  process.exit(0); // never break tools on a malformed payload or missing rules
}
const tool = input.tool_name || '';
const cmd = String(input.tool_input?.command || '');

const matches = (r) => {
  try {
    return new RegExp(r.tool).test(tool) &&
      (!r.command || new RegExp(r.command, 'i').test(cmd)) &&
      (!r.and || new RegExp(r.and, 'i').test(cmd));
  } catch {
    return false; // a broken regex in rules.json must not block everything
  }
};

for (const r of rules.always || []) if (matches(r)) block(r.why);

if (!fs.existsSync(LOCK)) process.exit(0);

for (const r of rules.ops || []) if (matches(r)) block(r.why);

const freeGb = os.freemem() / 1024 ** 3;
const min = rules.minFreeGb ?? 2.5;
if (freeGb < min && (rules.ramGated || []).some(matches)) {
  block(`only ${freeGb.toFixed(1)} GB RAM free (minimum ${min}). Wait for a running agent to finish, or close a browser or idle session first.`);
}

process.exit(0);
