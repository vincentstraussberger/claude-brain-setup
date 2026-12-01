---
type: guide
---
# How the system works

Back to [[Home]]

## 1. What happens automatically
- **Session start:** Claude Code loads the rule chain (global, workspace, area, project). The brain hook adds a
  short briefing: which project you are in, the last sessions there with their open items, active gotchas and
  pending rule proposals. A new project folder gets a `CLAUDE.md` scaffold.
- **Before compaction and at session end:** the hook queues the transcript; a background worker summarises it with a
  small model and writes a note to `Sessions/`, linked to the project, the day and the previous session. Gotchas and
  rule proposals are copied to their own notes. The vault is committed to its local Git repo.
- **Every tool call:** ops-guard checks it against `rules.json` and blocks what is never allowed (or not allowed
  during an operation).

## 2. What you do
- Before closing a session: `/wrap-up` (live-checked report, curated gotchas, rule changes after your ok).
- Edit rules directly in Obsidian (`Core/Global-Rules.md`); Claude sees them in the next session.
- Look things up: ask Claude; it searches the vault by meaning (`search.mjs`) before asking you.
- Once a week: read `Inbox/Rule proposals.md`, approve or strike through.

## 3. Where things live
| What | Where |
|---|---|
| Vault (this folder) | `<VAULT>` (local Git, never pushed) |
| Global rules entry point | `~/.claude/CLAUDE.md` (imports the `Core/` notes) |
| Hook scripts and search | `<TOOLS_DIR>/brain` |
| Guardrails | `<TOOLS_DIR>/ops-guard` |
| Search index and model | `<TOOLS_DIR>/brain/.index` and `.models` (git-ignored) |
| Hook log and state | `<VAULT>/.brain/` (git-ignored) |
