# 3. Rule layers (CLAUDE.md L0 to L3)

Claude Code loads every `CLAUDE.md` from your home config down to the folder you start in. This setup uses that on
purpose, with four levels. Lower levels add to or override higher ones.

| Level | File | Holds | Template |
|---|---|---|---|
| L0 global | `~/.claude/CLAUDE.md` → imports `<VAULT>/Core/*.md` | who you are, how you work everywhere | `templates/claude/CLAUDE.md`, `templates/vault/Core/` |
| L1 workspace | `<DEV_ROOT>/CLAUDE.md` | repo and folder conventions, quality gate | `templates/layers/L1-workspace.CLAUDE.md` |
| L2 area | `<DEV_ROOT>/<area>/CLAUDE.md` | identity, confidentiality and tone per area (work, private, a club...) | `templates/layers/L2-area.CLAUDE.md` |
| L3 project | `<DEV_ROOT>/<area>/<project>/CLAUDE.md` | stack, commands, project rules | `templates/layers/L3-project.CLAUDE.md` (auto-scaffolded) |

```
~/.claude/CLAUDE.md                 L0  @imports Core/Global-Rules.md and Core/Me.md from the vault
<DEV_ROOT>/CLAUDE.md                L1
<DEV_ROOT>/work/CLAUDE.md           L2  e.g. "use the work Git identity, client data stays here"
<DEV_ROOT>/work/report-tool/CLAUDE.md  L3  e.g. "Python 3.12, run with uv run main.py"
```

## Why the global rules live in the vault
`~/.claude/CLAUDE.md` contains only `@` imports of vault notes. You edit your global rules in Obsidian, they are
versioned with the vault, and Claude sees the change in the next session. (On Windows, symlinks need admin rights or
developer mode; `@` imports avoid that.) `brain.mjs sync` writes a read-only snapshot of every layer to `Context/` and
a `Context Map` that shows the inheritance, so you can see all rule sets in one place.

## Install

```powershell
# L0: entry file (if you already have one: merge by hand instead)
New-Item -ItemType Directory -Force "$HOME\.claude" | Out-Null
Copy-Item templates\claude\CLAUDE.md "$HOME\.claude\CLAUDE.md"
# L1
Copy-Item templates\layers\L1-workspace.CLAUDE.md "$HOME\dev\CLAUDE.md"
# L2 per area, e.g.
New-Item -ItemType Directory -Force "$HOME\dev\sandbox" | Out-Null
Copy-Item templates\layers\L2-area.CLAUDE.md "$HOME\dev\sandbox\CLAUDE.md"
```

Then replace the path placeholders. `~/.claude/CLAUDE.md` and `Core/Global-Rules.md` contain `<VAULT>`,
`<DEV_ROOT>` and `<TOOLS_DIR>`; one command fills them (and the ones in settings and skills from later steps, run it
again after those steps):

```powershell
node scripts/fill-templates.mjs --vault "$HOME/brain" --dev "$HOME/dev"   # add --dry-run to preview
```

Fill in the `<...>` fields about yourself in `Core/Global-Rules.md` and `Core/Me.md` in Obsidian by hand.
`npm run check` fails as long as a path placeholder is left. L3 files appear on their own: the first session in a new
folder `<DEV_ROOT>/<area>/<project>` gets a scaffold with TODOs that Claude fills in with you.

## What goes where (short example)
- "Reply in English, never push without my go" → L0, because it holds everywhere.
- "Before the first commit check `git config user.email`" → L1, because it is about repos.
- "Repos in this area use the work identity" → L2.
- "Run tests with `npm run check`" → L3.

Rule of thumb: put a rule at the **lowest** level that covers it. Every line in L0 costs context in every session.
Keep `Core/Me.md` free of sensitive details for the same reason.

## Rules that change over time
Session summaries propose rules (`Inbox/Rule proposals.md`) when you correct Claude; `/wrap-up` proposes them as
before/after diffs. Nothing is applied without your ok.

Next: [4. Brain hooks](04-brain-hooks.md)
