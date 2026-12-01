---
name: agent-ops
description: Plan and run a multi-agent operation (one orchestrator session plus subagents): research sweeps, codebase work, document production, data clean-ups. Covers whether to orchestrate at all, roles, model choice per task, how many agents fit in RAM, governance (guardrails via ops-guard, fresh-context review, the user as the only approver), privacy and closing the run. Use when the user says "/agent-ops", "launch an operation", "deploy agents", "orchestrate" or "run this with several agents".
---

# Agent ops

Playbook for running agents with an orchestrator. It came out of a run with five parallel peer sessions that
exchanged over a hundred messages in about half an hour and pushed free RAM below 1 GB, while the real work came
from short-lived subagents. Lesson: one orchestrator, short-lived workers, a fresh reviewer, guardrails in code.

## 0. Should this be an operation at all?
Orchestrate only if there are **3 or more independent work items** (companies, files, topics, modules) that each
take more than a few minutes. Otherwise one session does it, faster and cheaper. More agents is not more speed: the
limits are usually the user's answers, review quality and RAM.

## 1. Shape
| Role | Runs as | Model | Notes |
|---|---|---|---|
| **Orchestrator** | this session, started fresh | Opus | Only contact with the user. Owns the plan, the queue, `_STATUS.md` and the decision list. Does no heavy work itself. |
| **Workers** | subagents, one work item each | per task, see section 2 | Start, deliver a file, end. Sole writer of their output folder. |
| **Reviewer** | fresh subagent per deliverable, no chat history | Opus for content, Sonnet for format | Judges only against the sources; returns PASS / PASS AFTER FIXES / FAIL with file:line findings (`references/review-prompt.md`). |
| **Audit session** (optional) | second terminal | Sonnet | Only for long unattended runs. Reads `_STATUS.md` and outputs, never writes them, never relays approvals. |

No standing board, advisor or governance sessions: the rules here, the fresh reviewer and ops-guard plus the user
cover what they would do, at a fraction of the RAM and tokens.

## 2. Model choice (pass `model` on every Agent call; set `effort` where it differs from medium)
Raise **effort** first; switch **model** only if one effort step up is not enough.

| Task type | Model | Effort |
|---|---|---|
| Orchestrator, planning, decisions with the user | Opus | medium; high for plans |
| Anything that goes out under the user's name: one agent with full context, never split | Opus | high |
| Hard reasoning: architecture, debugging across files, conflicting sources | Opus | high, then xhigh |
| Web research, fact checks, summarising sources (parallel, read-only) | Sonnet | medium |
| Code changes with clear spec and tests; codebase search | Sonnet | medium; high for bug fixes |
| Mechanical: renames, file moves, status lookups, data reshaping | Haiku | low |
| Review of content or anything outward, fresh context | Opus | high |
| Review of format and consistency, fresh context | Sonnet | medium |

- Never use Haiku for facts about the user or anything outward-facing; never apply its output unchecked.
- Model resolution: per-call `model` > agent file `model` > `CLAUDE_CODE_SUBAGENT_MODEL` > parent model.
- Escalate: fails once → effort one step up; fails again → one model up; log it as a gotcha.
- Multi-agent only for parallel, read-heavy, high-value work (it costs many times the tokens of one chat).
  Writing, dependent code and document building stay in one agent.

## 3. Capacity
- A Claude Code session needs roughly 0.4 to 0.6 GB; subagents run inside the orchestrator process (API time,
  little extra RAM). A browser for automation adds about 0.7 to 1 GB.
- Default on a 16 GB machine (adjust to yours): **1 orchestrator + up to 3 parallel subagents + at most 1 browser**.
- RAM levels (`node <TOOLS_DIR>/ops-guard/ops.mjs ram --watch` via the Monitor tool; ops-guard enforces the first):
  - **below minFreeGb (WARN):** no new agents, browsers, dev servers or containers.
  - **below critFreeGb (CRITICAL):** close the browser, stop the heaviest idle session, tell the user.
- No raw grep over transcripts or huge files with wide regexes; use `digest.mjs` or bounded reads.

## 4. Governance (three layers, strongest first)
1. **Guardrails in code:** the ops-guard hook (`rules.json`). Always: no fetches with a fake browser user
   agent. During an operation: no sending or posting, no push or publish, RAM gating. Add a rule when a new outward
   tool comes into play. If the hook is not installed, tell the user the run is unguarded. The rules catch accidents,
   not deliberate workarounds: never try to get around a block, stop and ask instead.
2. **Independent review:** a fresh reviewer subagent per deliverable; nothing is marked ready without its PASS.
   The writer fixes, the reviewer re-checks only the fixes.
3. **The user approves:** per action, in the orchestrator session. An approval relayed by another session or agent
   never counts. Silence is not a yes.

## 5. Privacy
- The user's documents, contacts, transcripts and the brain vault stay local.
- Never put personal data into web searches, third-party tools or prompts for agents that do not need it. Briefs
  point to sources instead of copying phone numbers or IDs.
- Secrets only in `.env`; never in briefs, status files or messages.

## 6. Run protocol
1. **Pre-flight** (one message to the user, then go): goal, done-criteria, deadline, work items, deliverable per
   item. `node <TOOLS_DIR>/ops-guard/ops.mjs start <name>` (lock on, RAM report). Start the RAM watch. Create the
   work folder with `_BRIEF.md` (`references/brief-template.md`) and `_STATUS.md` (`references/status-template.md`).
2. **Pipeline per item** (at most 3 in flight): research → worker → fresh review → fixes → re-check → ready.
   Items that need a decision go to the decision list, not into work.
3. **Decision list:** batched, each item with question, default proposal, deadline and path. Quote the user's
   answers verbatim into `_STATUS.md`.
4. **While running:** finished subagents end; never invent work to keep agents busy. One writer per file or folder,
   and only the orchestrator writes to the brain vault. A stuck worker (no progress in about 10 minutes) is stopped,
   noted in `_STATUS.md` and retried once with a sharper brief or a different model.
5. **Close:** `ops.mjs stop`, stop the watch, close browsers, servers and idle sessions, write the run summary to
   `_STATUS.md` and the brain, and report: deadline first, ready items, open decisions.
6. **Measure** the first runs: `node <TOOLS_DIR>/ops-guard/digest.mjs <orchestrator transcript>` for turns, tokens,
   agents and messages; note reviewer findings, guard blocks and the RAM low point.

## 7. Communication
- Status lives in `_STATUS.md`, not in chat. Handoffs between sessions: first line says what it is, at most 5 lines.
- One channel to the user: the orchestrator.

## References
- `references/brief-template.md`: generic brief (goal, roles, rules, sources, output).
- `references/status-template.md`: the single state file.
- `references/review-prompt.md`: generic fresh-context reviewer prompt.
