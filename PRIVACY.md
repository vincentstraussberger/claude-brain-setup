# Security and privacy

A brain vault collects the most private data you have: what you worked on, with whom, what you decided, and
summaries of every Claude Code session. The setup is designed so that this data never leaves your machine.

## This repository contains no personal data
It holds only the tutorial, templates with `<placeholders>`, and the scripts. No vault content, no session notes, no
memories, no transcripts, no paths of a real user. `SCAN.md` records the anonymisation scan run before publishing.

## What never goes into a repository you publish
- Your vault or anything generated from it (`Sessions/`, `Memory/`, `Context/`, reports, people notes).
- `~/.claude/` contents: transcripts (`projects/*.jsonl`), auto-memories, your real `settings.json`.
- `tools/brain/brain.config.json` (your local paths, git-ignored), `.index/` (embeddings of your notes),
  `.models/`, `.brain/` state and logs.
- `.env` files, API keys and tokens of any kind.
- Names, e-mail addresses and phone numbers of real people, internal names of employers or clients.

## The brain stays local
- The vault is its own Git repository **without a remote**. Never push it, never sync it to a cloud drive, never
  mirror it to a hosted page or a notes service. Back it up like other private files (encrypted external disk).
- Keep the vault outside OneDrive, iCloud and Dropbox folders: sync clients upload it and also corrupt files that
  are written while syncing.
- The semantic search runs locally (transformers.js, ONNX). After the one-time model download it needs no network.
- Summaries are produced through your own Claude Code login (`claude -p`), the same channel as your sessions. Before
  that, `brain.mjs` replaces token-shaped strings (`sk-...`, `ghp_...` and similar) with `[REDACTED]`, and does it
  again before writing to the vault. This is a safety net, not a guarantee: do not paste secrets into sessions.
- Confidential areas (client work, anything an area `CLAUDE.md` says must stay in its folder) go into `exclude` in
  `brain.config.json`. Sessions started there are never summarised and leave no notes in the vault.
- The first catch-up does not import your existing transcript history; old sessions reach the vault only when you
  run `backfill` on purpose.
- Claude Code keeps raw transcripts in `~/.claude/projects/` for `cleanupPeriodDays` (30 by default). A longer value
  makes backfill possible for longer but also keeps more raw data on disk.
- `CLAUDE.md` scaffolds that the hook writes into project folders contain only `~`-relative paths, so committing them
  does not reveal your user name; clones with a remote are never touched.

## Secrets
- Secrets live only in git-ignored `.env` files, never in `CLAUDE.md`, skills, notes or commit messages.
- `Core/Me.md` loads into every session: keep health, money and other people's private details out of it.

## Guardrails
- ops-guard blocks fetches with a fake browser user agent at all times, and sending, posting, pushing and publishing
  during multi-agent operations. Approvals come only from you, in the session where you give them.

## Before you publish your own fork
1. Create a private denylist (one name or term per line; it is git-ignored): your name, employer, clients, projects,
   people, usernames, e-mail domains.
2. Run `node scripts/privacy-scan.mjs --denylist .privacy-denylist.txt --history` and fix every finding.
3. Check the Git identity of every commit (`git log --format="%an <%ae>"`); use a no-reply address.
4. Keep the repository private until the scan is clean.

## Reporting a problem
If you find personal data or a security issue in this repository, open a private report to the maintainer instead of
a public issue.
