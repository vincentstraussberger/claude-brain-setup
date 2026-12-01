# 2. The vault (the brain)

The Obsidian vault is the centre of the setup: a plain folder of Markdown notes that both you (in Obsidian) and
Claude (through files and hooks) read and write. Everything is visible, linked and greppable, and nothing depends on
a cloud service.

## Create it

```powershell
# Windows (PowerShell); on macOS/Linux use cp -r and ~/brain
Copy-Item -Recurse templates\vault "$HOME\brain"
cd "$HOME\brain"
git init -b main
git add -A
git commit -m "brain: initial skeleton"
```

Then open Obsidian → "Open folder as vault" → choose `<VAULT>`.

The vault gets its own **local** Git repository so every automatic change can be undone. Never add a remote to it
(see [PRIVACY.md](../PRIVACY.md)).

## Folders

| Folder | Purpose | Written by |
|---|---|---|
| `Core/` | the few notes loaded into every session: `Global-Rules.md` (L0 rules) and `Me.md` (short profile) | you |
| `Groups/` | one status note per area of life or work; current state at the top | you, `/wrap-up` |
| `Sessions/` | one note per Claude Code session, linked to project, day and previous session | `brain.mjs` |
| `Projects/` | one note per working folder, listing its sessions | `brain.mjs`, you |
| `Areas/` | one note per top-level workspace folder (matches the L2 rule layer) | `brain.mjs` |
| `Daily/` | one note per day listing its sessions | `brain.mjs` |
| `Topics/` | hub notes for recurring subjects; `Gotchas.md` lives here | you, `brain.mjs`, `/wrap-up` |
| `People/`, `Organizations/` | optional hub notes for recurring contacts and institutions | you |
| `Inbox/` | unsorted material and `Rule proposals.md` waiting for your approval | `brain.mjs`, you |
| `Reports/` | closing reports from `/wrap-up` | `/wrap-up` |
| `Me/` | optional longer profile, read only on demand | you |
| `Memory/` | live links to Claude Code's auto-memory folders + `Memory Index.md` | `brain.mjs` (generated) |
| `Skills/` | live links to your personal skills + `Skills Index.md` | `brain.mjs` (generated) |
| `Context/` | read-only snapshots of every CLAUDE.md layer + `Context Map.md` | `brain.mjs` (generated) |
| `Templates/` | Obsidian note templates | you |
| `.brain/` | hook state, queue, lock and log (git-ignored) | `brain.mjs` |

The original setup uses German names for some of these folders; the scripts in this repo use the English names
above. If you rename a folder, change the matching constant at the top of `tools/brain/brain.mjs`.

## Note rules that keep the graph useful
- Short notes, one topic each. Facts with date and source.
- Every note links back to an existing hub (`Back to [[...]]`). Session summaries are told to link to existing hub
  names, so create a hub once a subject recurs.
- Changing facts: newest value wins, older value stays as history.
- Never put a code repository inside the vault: `node_modules` alone holds thousands of Markdown files.

## Optional: a second archive vault
Long raw material (exported chat histories, full transcripts) makes the main vault slow and noisy. Keep it in a
second folder `<VAULT>-archive` (default `~/brain-archive`), link each short note in the main vault to its full text
there, and search it only on request (`search.mjs --archive`). Rule for Claude: read the short note first, open the
archive only for exact wording.

Next: [3. Rule layers](03-rule-layers.md)
