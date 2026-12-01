# claude-brain-setup

A step-by-step guide and the small tools behind it to give **Claude Code a local, long-term memory** in an
**Obsidian vault**: every session is summarised and linked automatically, rules are layered from global to project,
past work is found by meaning with a local search model, and guardrails in code stop common risky tool calls
before they run (an accident guard, not a security boundary).

Built and used daily on Windows 11 (ARM64); macOS and Linux notes are included. No cloud service besides Claude
itself, no personal data in this repository, everything MIT licensed.

## What you get

| Piece | What it does |
|---|---|
| **Vault skeleton** | Obsidian folders and notes for rules, sessions, projects, topics, gotchas and rule proposals |
| **Rule layers L0 to L3** | global rules live in the vault and are imported into `~/.claude/CLAUDE.md`; workspace, area and project `CLAUDE.md` add to them; new projects get a scaffold automatically |
| **Brain hooks** (`tools/brain/brain.mjs`) | session start: briefing with recent sessions, open items and known gotchas. Before compaction and at exit: a background summary into `Sessions/`, linked to project, day and previous session, committed to the vault's local Git |
| **Local semantic search** (`tools/brain/search.mjs`) | multilingual embeddings on your machine, incremental index, used by Claude before it asks you about past work |
| **ops-guard** (`tools/ops-guard`) | `PreToolUse` hook with rules in JSON: always-on blocks, stricter rules during multi-agent runs, RAM gating |
| **Skills and agents** | `wrap-up` (closing report, curated gotchas, rule changes on approval), `agent-ops` (orchestrator playbook), a fresh-context `reviewer` and a Sonnet-pinned `Explore` agent |

## How it fits together

```mermaid
flowchart LR
    U([You]) <--> CC

    subgraph CC[Claude Code]
        O[Main session / orchestrator]
        W[Worker subagents]
        R[Fresh reviewer subagent]
        O -- brief --> W
        W -- deliverable --> R
        R -- PASS / FIX --> O
    end

    subgraph RULES[Rules and skills]
        L0[L0 global] --> L1[L1 workspace] --> L2[L2 area] --> L3[L3 project]
        SK[Skills: wrap-up, agent-ops]
    end

    subgraph HOOKS[Hooks]
        HS[SessionStart<br/>brain.mjs session-start]
        HC[PreCompact + SessionEnd<br/>brain.mjs capture]
        HG[PreToolUse<br/>ops-guard guard.mjs]
    end

    V[(Obsidian vault<br/>Core, Sessions, Projects,<br/>Topics, Inbox, Memory)]
    S[Summary worker<br/>claude -p, small model]
    IDX[(Local search index<br/>search.mjs)]

    RULES -- loaded at start --> O
    V -- Core notes imported as L0 --> L0
    V -- recent sessions, open items, gotchas --> HS
    HS -- briefing --> O
    O -- transcript --> HC
    HC -- detached job --> S
    S -- session note, gotchas, rule proposals, local commit --> V
    V --> IDX
    IDX -- hits --> O
    O -. every tool call .-> HG
    W -. every tool call .-> HG
    HG -- allow or block --> CC
```

## Quick start

```powershell
git clone <this-repo-url> claude-brain-setup
cd claude-brain-setup
npm test          # brain + ops-guard tests, offline, no Claude login needed
npm run smoke     # walks the whole tutorial in a temp folder and checks every step
```

Then follow the guide in order:

1. [Prerequisites](docs/01-prerequisites.md): Claude Code, Node, Git, Obsidian; where things live
2. [The vault](docs/02-vault.md): skeleton, folders, note rules, optional archive vault
3. [Rule layers](docs/03-rule-layers.md): L0 to L3 `CLAUDE.md`, global rules inside the vault
4. [Brain hooks](docs/04-brain-hooks.md): automatic session notes and the start briefing
5. [Semantic search](docs/05-semantic-search.md): local embeddings over the vault
6. [ops-guard](docs/06-ops-guard.md): guardrails in code, operation mode, RAM watch
7. [Skills and agents](docs/07-skills-and-agents.md): wrap-up, agent-ops, fresh reviewer, memory layers
8. [Daily use](docs/08-daily-use.md): habits and troubleshooting
9. [Checklist](docs/09-checklist.md): what to verify, and instructions if you let Claude do the comparison

`npm run check` (`scripts/check-setup.mjs`) checks your real installation read-only, prints a status per item and
exits non-zero until everything is ok (for example while a path placeholder is still unreplaced).

## Repository layout

```
docs/                  step-by-step guide (01 to 09)
templates/
  claude/              ~/.claude: CLAUDE.md (L0 entry), settings.example.json, agents/, skills/
  layers/              L1 workspace, L2 area, L3 project CLAUDE.md templates
  vault/               Obsidian vault skeleton with placeholder READMEs
tools/
  brain/               brain.mjs (hooks), search.mjs (semantic search), tests
  ops-guard/           guard.mjs (hook), rules.json, ops.mjs, digest.mjs, test.mjs
scripts/               fill-templates.mjs, check-setup.mjs, smoke.mjs, privacy-scan.mjs
PRIVACY.md             what never goes into a repo; why the brain stays local
SCAN.md                result of the anonymisation scan
```

## Design principles
- **Local first.** The vault is a local Git repo without remote; search runs on your machine.
- **Visible memory.** Everything Claude remembers is a Markdown note you can read, edit or delete in Obsidian.
- **Hooks return fast.** Summaries run in a detached worker; hooks never block or break a session.
- **Approval stays with you.** Rule changes are proposals until you say ok; outward actions are guarded in code.
- **Small and dependency-light.** The hook scripts use only Node's standard library; search has one dependency.

## Author

Vincent Straussberger. Licensed under the [MIT License](LICENSE).
