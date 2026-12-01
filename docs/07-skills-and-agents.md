# 7. Skills, agents and memory

## Skills used by the brain setup

| Skill | Where | What it does | In this repo |
|---|---|---|---|
| `wrap-up` | `~/.claude/skills/wrap-up/` | `/wrap-up` before closing: checks the live state of repos and drafts, writes a closing report to `Reports/`, logs gotchas and promotes costly or recurring ones to the active list, proposes rule changes as before/after for your ok | `templates/claude/skills/wrap-up/` |
| `agent-ops` | `~/.claude/skills/agent-ops/` | playbook for multi-agent runs: when to orchestrate at all, roles, model per task, RAM limits, ops-guard, fresh reviewer, run protocol | `templates/claude/skills/agent-ops/` |
| `find-skills` | third party (`vercel-labs/skills`) | finds installable skills when you ask "is there a skill for X" | install command below |

Install the two templates and replace the placeholders (`<VAULT>`, `<DEV_ROOT>`, `<TOOLS_DIR>`) inside:

```powershell
New-Item -ItemType Directory -Force "$HOME\.claude\skills" | Out-Null
Copy-Item -Recurse templates\claude\skills\wrap-up   "$HOME\.claude\skills\wrap-up"
Copy-Item -Recurse templates\claude\skills\agent-ops "$HOME\.claude\skills\agent-ops"
node scripts/fill-templates.mjs --vault "$HOME/brain" --dev "$HOME/dev"
```

Also add `"CLAUDE_CODE_SUBAGENT_MODEL": "sonnet"` under `env` in `~/.claude/settings.json` (see below).

Third-party skills: review the source before installing, prefer official or widely used ones, and install only what
a task needs. Example: `npx skills add vercel-labs/skills -s find-skills -a claude-code -g`.

Once installed, `brain.mjs sync` links every personal skill into the vault (`Skills/`), so you can read and edit
skills in Obsidian.

### Why a manual wrap-up when a hook already summarises?
The hook summary is automatic but blind: it only sees the transcript. `/wrap-up` checks the live state (is the branch
merged? was the draft sent?), curates gotchas instead of logging them all, and is the place where rule changes get
your explicit ok. Use both.

## Agents

| Agent | File | Model | Role |
|---|---|---|---|
| `reviewer` | `templates/claude/agents/reviewer.md` | Opus | fresh-context review of plans, diffs and deliverables; read-only; returns PASS / PASS AFTER FIXES / FAIL |
| `Explore` | `templates/claude/agents/Explore.md` | Sonnet | broad read-only search; only the conclusion comes back |

```powershell
New-Item -ItemType Directory -Force "$HOME\.claude\agents" | Out-Null
Copy-Item templates\claude\agents\*.md "$HOME\.claude\agents\"
```

Agents are picked up after a restart of Claude Code. A user-level agent named `Explore` took precedence over the
built-in search agent in the Claude Code versions this setup was used with, so broad searches ran on Sonnet instead
of the most expensive model. Behaviour can change between versions: check with `/agents` that your `Explore` is the
one listed.

**Fresh reviewer pattern:** the agent that wrote something never approves it. A new subagent without chat history
gets only the deliverable, the brief and the sources, and judges against them. This catches invented facts and
overstatements that the writer cannot see anymore.

**Model routing:** set `CLAUDE_CODE_SUBAGENT_MODEL=sonnet` (in `settings.json` → `env`) as the default for subagents,
pass `model` explicitly on every Agent call, raise effort before switching to a bigger model, and keep Haiku for
mechanical work only. The full table is in the `agent-ops` skill.

## Memory: four layers that work together

| Layer | Holds | Written by | Lives in |
|---|---|---|---|
| CLAUDE.md layers | fixed rules | you (with proposals from Claude) | `~/.claude`, `<DEV_ROOT>`, vault `Core/` |
| Auto-memory | small lasting facts and preferences, one per file, index in `MEMORY.md` | Claude Code (built in) | `~/.claude/projects/<project>/memory/`, linked into vault `Memory/` |
| Session notes | what happened, decisions, open items | `brain.mjs` hooks, `/wrap-up` | vault `Sessions/`, `Reports/` |
| Search index | embeddings of all notes | `search.mjs` | `tools/brain/.index/` |

Keep auto-memories small: one fact per file with a one-line `description`, linked with `[[...]]`. For facts that
change (a deadline, a status), the newest value wins and the old one stays as history.

Next: [8. Daily use](08-daily-use.md)
