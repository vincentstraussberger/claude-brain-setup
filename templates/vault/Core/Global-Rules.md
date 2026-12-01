# Global rules

<!-- Level L0. Imported by ~/.claude/CLAUDE.md, so it applies in every session. Edit it here in Obsidian. -->

## Machine
- <OS, CPU architecture, RAM>. <Shell>. Prefer native builds for this architecture.
- <Memory limit, e.g. "16 GB RAM: at most 3 parallel agents, stop dev servers when done">.

## Where things live
- New code goes in `<DEV_ROOT>/<area>/<project>`. Never put repos or the vault into a cloud-synced folder.

## How I like to work
- Reply in <language>. Code, commit messages and code comments in English.
- Plan first for larger tasks; small steps; change only what I named.
- Reversible work (research, drafts, notes) just gets done. Anything outward or hard to undo (sending, pushing,
  publishing, deleting, paying) needs my explicit go. Silence is not a yes.
- Never invent facts or numbers; label what you could not verify. Never report "fixed" without checking it.
- Secrets only in git-ignored `.env` files.

## Brain
- The vault `<VAULT>` is your long-term memory. Before asking me about past work, search it:
  `node <TOOLS_DIR>/brain/search.mjs "<question>"`, then read `Sessions/` and `Projects/` directly.
- Keep memories small, one fact per file, with `[[links]]`.
- The brain stays local: no push, no cloud copy, no hosted page with vault content.

## Agents
- Pass `model` on every Agent call. Opus plans and reviews, Sonnet for research and clear-spec code, Haiku only for
  mechanical work. Raise effort before switching model.
- Every deliverable gets a fresh reviewer subagent without chat history before it is called done.
- Operations with several agents follow the `agent-ops` skill (ops-guard on, RAM watch, one orchestrator).

## Session end
- When I say "done" or am about to close, suggest `/wrap-up`.
