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
- **Safety net:** each session start spawns `brain.mjs catchup` in the background. It summarises every transcript
  that has been idle for 30 minutes and still has unsummarised lines (crashes, closed windows).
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
   If you keep the defaults (`~/brain`, `~/dev`, `~/.claude`) you can skip this file. Environment variables
   (`BRAIN_VAULT`, `BRAIN_DEV_ROOT`, ...) override it.
2. Merge the hook entries from `templates/claude/settings.example.json` into `~/.claude/settings.json` and replace
   `<TOOLS_DIR>` with the real path. Keep your existing settings; only add the `hooks` entries. The `PreToolUse`
   entry belongs to ops-guard ([step 6](06-ops-guard.md)); leave it out until then.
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
| `node brain.mjs catchup [minutes]` | summarise every idle transcript with new content |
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
