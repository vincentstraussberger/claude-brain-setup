# 5. Local semantic search

`tools/brain/search.mjs` finds notes by meaning, not only by keyword ("what did we decide about the database?" finds a
note that says "we chose Postgres"). It runs fully offline after a one-time model download; nothing leaves your
machine.

- Model: `Xenova/multilingual-e5-small` through transformers.js (about 120 MB quantised, multilingual, runs natively on x64
  and ARM64).
- Notes are split at headings into chunks of about 1,200 characters; each chunk carries its note title and heading.
- The index (`.index/`, git-ignored) updates incrementally before every search: only new or changed files are
  embedded, deleted files drop out. A change of model rebuilds it.
- Skipped: `.git`, `.obsidian`, `.brain`, `.trash`, `Skills`, `Context`, `node_modules`, link-only sections.

## Install

```powershell
cd <TOOLS_DIR>\brain
npm install                         # project-local, only @huggingface/transformers
node search.mjs --reindex           # downloads the model once into .models/, then builds the index
node search.mjs "what did I decide about backups"
```

Options: `-n 15` for more hits, `--archive` to search the archive vault, `--all` for both.
On some ARM-based Windows machines the ONNX runtime prints `Error in cpuinfo: Unknown chip model name ...` on stderr.
On some newer Windows ARM64 chips the ONNX runtime prints `Error in cpuinfo: Unknown chip model name ...` on stderr.
It is harmless; the search still runs natively.

Output: one line per note with score, path and heading, plus the start of the best chunk. This model gives fairly
high scores even to weak matches, so compare hits with each other rather than against a fixed threshold.

## Teach Claude to use it
Two places, both already in the templates:
- `Core/Global-Rules.md`: "Before asking me about past work, search the brain: `node <TOOLS_DIR>/brain/search.mjs
  "<question>"`, then read `Sessions/` and `Projects/`."
- The session-start briefing repeats the exact command with the real path.

Broad searches across many notes are a good job for the `Explore` subagent: only the conclusion comes back into the
main session, which keeps its context small.

## Tests
`npm test` covers chunking, ranking and incremental updates with a small deterministic stand-in embedder, so it needs
no network and no model. To check the real model end to end, run `--reindex` and one search against your vault.

Next: [6. ops-guard](06-ops-guard.md)
