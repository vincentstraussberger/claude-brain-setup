# 9. Checklist (for you or your Claude)

## Instructions for Claude (read first)
This repository is a **reference to compare against**, not an installer to run blindly. If a user hands you this
file:

1. **Check only, change nothing.** Run `node scripts/check-setup.mjs` and the read-only checks below.
2. **Report** a table with every ID and a status: *present* (also when solved differently with the same effect),
   *partial* (say exactly what is missing), *missing*, or *not relevant* for this user.
3. **Propose** a short numbered list of what you would set up, sorted by value: what, why, effort, and what the user
   must do themselves (login, click, password).
4. **Implement only after the user's ok**, one item at a time. Never overwrite existing files of the user: merge, and
   show the diff first. Restart Claude Code after hook or agent changes and verify in a fresh session.
5. **Personalise:** replace the placeholders `<VAULT>`, `<DEV_ROOT>`, `<TOOLS_DIR>`, `<language>` and the `<...>`
   fields in `Core/` with the user's own answers. Ask; do not guess facts about the user.

## Checklist

| ID | What | Check | Guide |
|---|---|---|---|
| A1 | Claude Code | `claude --version` | [1](01-prerequisites.md) |
| A2 | Node.js 22+ | `node -v` | [1](01-prerequisites.md) |
| A3 | Git | `git --version` | [1](01-prerequisites.md) |
| B1 | `~/.claude/CLAUDE.md` imports `Core/` notes from the vault | open the file; every `@` path exists | [3](03-rule-layers.md) |
| B2 | Brain hooks (SessionStart, PreCompact, SessionEnd) | `~/.claude/settings.json` | [4](04-brain-hooks.md) |
| B3 | ops-guard `PreToolUse` hook | `~/.claude/settings.json` | [6](06-ops-guard.md) |
| B4 | Skills `wrap-up`, `agent-ops` | `~/.claude/skills/` | [7](07-skills-and-agents.md) |
| B5 | Agents `reviewer`, `Explore` | `~/.claude/agents/` | [7](07-skills-and-agents.md) |
| B6 | `CLAUDE_CODE_SUBAGENT_MODEL` set | `settings.json` → `env` | [7](07-skills-and-agents.md) |
| B7 | No `<VAULT>`, `<DEV_ROOT>`, `<TOOLS_DIR>` left in settings, `CLAUDE.md`, skills, `Core/Global-Rules.md` | `npm run check`; fix with `node scripts/fill-templates.mjs` | [3](03-rule-layers.md) |
| C1 | Vault exists | folder `<VAULT>` | [2](02-vault.md) |
| C2 | Vault outside OneDrive/iCloud/Dropbox | path | [1](01-prerequisites.md) |
| C3 | `Core/Global-Rules.md`, `Core/Me.md` filled in | open in Obsidian | [3](03-rule-layers.md) |
| C4 | Vault is a local Git repo, no remote | `git -C <VAULT> remote` prints nothing | [2](02-vault.md) |
| C5 | Session notes appear after a session | `<VAULT>/Sessions/` | [4](04-brain-hooks.md) |
| C6 | Hook log clean | `<VAULT>/.brain/brain.log` | [4](04-brain-hooks.md) |
| C7 | Context Map and Memory Index exist | `node tools/brain/brain.mjs sync` | [4](04-brain-hooks.md) |
| C8 | L1 workspace `CLAUDE.md` | `<DEV_ROOT>/CLAUDE.md` | [3](03-rule-layers.md) |
| D1 | Semantic search installed and indexed | `node tools/brain/search.mjs "test"` | [5](05-semantic-search.md) |
| D2 | ops-guard rules pass their tests | `node tools/ops-guard/test.mjs` | [6](06-ops-guard.md) |
| D3 | No stale operation lock | `node tools/ops-guard/ops.mjs status` | [6](06-ops-guard.md) |

## Report template

```markdown
# Setup check: <date>

| ID | Item | Status | Details |
|---|---|---|---|
| A1 | Claude Code | present | 2.x |
| ... | ... | ... | ... |

## Proposal (by value)
1. ... (why, effort, what the user does)

## Deliberately not adopted
- ...
```
