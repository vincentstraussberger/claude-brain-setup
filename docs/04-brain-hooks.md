# 4. Brain hooks (automatic memory)

`tools/brain/brain.mjs` connects Claude Code to the vault through three hooks. It has no dependencies, so the hooks
stay fast.

## What happens when

```mermaid
sequenceDiagram
    autonumber
    participant CC as Claude Code
    participant B as brain.mjs
    participant W as Worker (detached)
    participant H as claude -p (small model)
    participant V as Vault
    CC->>B: SessionStart (cwd, session id)
    B->>V: ensure project + area note, scaffold L3 CLAUDE.md if new, link memory folder
    B-->>CC: briefing: last 3 sessions here, open items, active gotchas, pending rule proposals
    Note over CC: you work
    CC->>B: PreCompact / SessionEnd (transcript path)
    B->>W: queue job, return at once
    W->>W: extract human-readable text, strip system reminders, redact tokens
    W->>H: summary prompt + transcript
    H-->>W: title, summary, results, open items, gotchas, rule proposals
    W->>V: Sessions note (linked to project, day, previous session), Gotchas log, Rule proposals, Home, indexes
    W->>V: git commit (only files it wrote)
```

Details worth knowing:
- **Recursion guard:** the worker runs `claude -p`, which fires hooks again. It sets `BRAIN_CHILD=1`, and every hook
  entry point exits at once when that is set.
- **Safety net:** each session start spawns `brain.mjs catchup` in the background. It summarises transcripts that
  have been idle for 30 minutes and still have unsummarised lines (crashes, closed windows), at most `catchupMax`
  (default 10) per run, one catch-up at a time, and never the same lines twice.
- **No silent history import:** the very first catch-up only marks the transcripts that already exist as done and
  imports nothing; the first briefing tells you so. Import an old session on purpose with `backfill`.
- **Excluded folders:** folders listed under `exclude` in `brain.config.json` (for example client work whose area
  rules say data stays there) are never summarised, get no project note and no `CLAUDE.md` scaffold.
- **Scaffolds:** the `CLAUDE.md` created for a new project folder contains only `~`-relative paths, so committing it
  does not publish your user name. Folders that are Git repos with a remote (clones) are never scaffolded.
- **Long sessions** get one part per compaction; the note grows instead of splitting.
- **Secrets:** API-token-shaped strings are replaced with `[REDACTED]` before the transcript reaches the model and
  again before anything is written to the vault.
- **Concurrent sessions:** a lock folder serialises workers; Git commits contain only files this process wrote.
- **Cost:** summaries run through your Claude login (`claude -p --model haiku`), no extra API key.

## Install

1. Copy the config and set your paths (forward slashes; `~` works):
   ```powershell
   cd <TOOLS_DIR>\brain
   Copy-Item brain.config.example.json brain.config.json
   notepad brain.config.json
   ```
   If you keep the defaults (`~/brain`, `~/dev`, `~/.claude`) and want no exclusions you can skip this file.
   Environment variables (`BRAIN_VAULT`, `BRAIN_DEV_ROOT`, `BRAIN_EXCLUDE`, ...) override it. Put every folder
   whose sessions must never reach the vault into `exclude`.
2. Merge into `~/.claude/settings.json` (keep everything you already have):
   - **now:** `hooks.SessionStart`, `hooks.PreCompact`, `hooks.SessionEnd` from
     `templates/claude/settings.example.json`;
   - **step 6:** `hooks.PreToolUse` (ops-guard);
   - **step 7:** `env.CLAUDE_CODE_SUBAGENT_MODEL`;
   - **optional:** `cleanupPeriodDays`. Claude Code deletes transcripts older than this many days (30 by default).
     The example sets 365 so `backfill` can still reach older sessions; that also keeps a year of raw transcripts in
     `~/.claude/projects/`. Choose the shorter default if you prefer less raw data on disk.

   Then replace the placeholders: `node scripts/fill-templates.mjs --vault <VAULT> --dev <DEV_ROOT>` (it only touches
   `<VAULT>`, `<DEV_ROOT>` and `<TOOLS_DIR>`, and prints every file it changed).
3. Run a first sync and look at the result in Obsidian:
   ```powershell
   node <TOOLS_DIR>\brain\brain.mjs sync
   ```
   You should now see `Context/Context Map.md`, `Memory/Memory Index.md`, `Skills/Skills Index.md` and the generated
   blocks in `Home.md`.
4. **Restart Claude Code** (hooks are read at start) and open a session in any project folder.

## Verify (in a fresh session)
- The first answer can tell you the project and level: ask "What does the brain briefing say?"
- After you exit (`/exit`), within about a minute: a new note in `Sessions/`, a line in `Daily/<today>.md` and in
  the project note, and a commit in the vault (`git -C <VAULT> log --oneline -3`).
- Problems are logged to `<VAULT>/.brain/brain.log`. Summarise an older session by hand with
  `node brain.mjs backfill <path to transcript.jsonl>`; transcripts live in `~/.claude/projects/<project>/`.

## Commands

| Command | Use |
|---|---|
| `node brain.mjs session-start` | hook (SessionStart); reads the hook payload from stdin |
| `node brain.mjs capture` | hook (PreCompact, SessionEnd) |
| `node brain.mjs sync` | refresh memory links, skills index, context snapshots, Home |
| `node brain.mjs backfill <transcript.jsonl> [cwd]` | summarise one existing transcript |
| `node brain.mjs catchup [minutes]` | summarise idle transcripts with new content (capped; the first run only sets the baseline) |
| `npm test` (in `tools/brain`) | tests against a throwaway vault, with a fake model |

## Platform notes
- **Windows:** memory and skill folders are linked as directory junctions (no admin rights needed).
- **macOS/Linux:** normal symlinks. If Claude Code is installed through npm and `claude` is not on the PATH of
  hook processes, set `"summaryCmd": "/full/path/to/claude -p --model haiku --no-session-persistence --tools \"\""`
  in `brain.config.json`.
- Any OS: you can point `summaryCmd` at another local summariser; it receives the prompt on stdin and must print the
  summary in the same format.

## Ideas for later (not included here)
- A weekly job that scans the past week of transcripts for corrections and tool errors and proposes rules.
- A local MCP server that gives the Claude desktop app read access to the vault (read-only, relative paths only).
- An importer that turns exported chat histories into short notes plus archive transcripts.

Next: [5. Semantic search](05-semantic-search.md)
