---
name: wrap-up
description: Close a session or a whole project cleanly. "/wrap-up" checks the live state, writes a short closing report into the brain vault, logs the session's gotchas, promotes recurring or costly gotchas to the active list, and proposes CLAUDE.md changes where the way of working changed. "/wrap-up project" does the same for a finished project. Use when the user says "wrap up", "done for today", "close the session" or is about to close.
model: sonnet
---

# Wrap-up

Run before the user closes a session (`/wrap-up`) or when a project is finished (`/wrap-up project`). The
session-end hook still writes its automatic summary afterwards; this skill adds what the hook cannot: live-checked
state, curated gotchas and rule changes.

Vault: `<VAULT>`. Write short; times with time zone.

## 1. Check live state (facts first)
Only list what you verified in this step; anything unverified is marked "unverified".
- Every repo touched this session: `git status --short`, current branch, commits not pushed (`git log @{u}..` if a
  remote exists), branches not merged into `main`.
- Drafts created, things sent, files written outside a repo.
- Background work still running (agents, dev servers, containers): stop what is no longer needed and say so.

## 2. Closing report
Write `<VAULT>/Reports/<YYYY-MM-DD HHMM> <title>.md`:

```
---
type: report
date: <YYYY-MM-DD>
project: "[[<project>]]"
scope: session | project
---
# <title>
Day [[<YYYY-MM-DD>]] · Project [[<project>]]

## Result
<2-4 sentences: goal and what stands now>
## Done
- <concrete, with path / branch / commit / link>
## Open (deadline first)
- [ ] <next step> · who · deadline
## State of repos and drafts
- <repo: branch, unpushed / unmerged> · <draft: where, not sent>
## Gotchas
- <what happened → countermeasure>
## Rule changes
- <accepted / proposed / none>
```

Link it from the project note (`<VAULT>/Projects/<project>.md`, section `## Reports`) and the daily note
(`<VAULT>/Daily/<YYYY-MM-DD>.md`, section `## Sessions`), creating the section if missing.

For `/wrap-up project`: read the project's earlier reports and session notes first; the report then covers the whole
project (goal, outcome, what was learned, what remains) and updates the status line of the matching `Groups/` note.

## 3. Gotchas
A gotcha is a real incident from this session that can happen again: a mistake, a wrong assumption, a tool trap, a
detour that cost time. Not a to-do.
- Append each to `## Log` in `<VAULT>/Topics/Gotchas.md`:
  `- <YYYY-MM-DD> · <what happened> → <countermeasure> · [[<report>]]`.
- Promote to `## Active` when it already appears in the log, cost real time or money, or touched something outward
  or hard to undo. Keep `Active` at 10 lines or fewer: merge duplicates, drop ones that are fixed for good. This
  list loads at every session start, so every line must earn its place.

## 4. Adapt the rules
Decide whether this session changed how you work together (the user corrected you, set a new rule, or a gotcha
needs a standing rule rather than a reminder).
- Pick the lowest level that covers it: L0 `<VAULT>/Core/Global-Rules.md` (everywhere), L2 area
  `<DEV_ROOT>/<area>/CLAUDE.md`, or L3 project `<DEV_ROOT>/<area>/<project>/CLAUDE.md`.
- Show the exact change as before/after (one or two lines each) and apply it only after the user's ok. CLAUDE.md
  loads into every session; a wrong rule costs everywhere.
- Sharpen an existing rule instead of adding a near-duplicate.
- Proposals the user does not answer go to `<VAULT>/Inbox/Rule proposals.md` as
  `- [ ] <rule> → <level> · [[<report>]]`.

## 5. Reply
Short: link to the report, open points with deadline first, what still needs the user's go (send, push, merge, rule
changes), and anything still running. End with the concrete open decision.

Commit the vault (`git -C <VAULT> add -A && git -C <VAULT> commit -m "wrap-up: <title>"`); never push.
