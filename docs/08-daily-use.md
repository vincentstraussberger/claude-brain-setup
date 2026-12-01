# 8. Daily use

## Automatic (nothing to do)
- **Start:** rule chain loads; the briefing names project, level, the last sessions here with open items, active
  gotchas and waiting rule proposals. New project folders get a `CLAUDE.md` scaffold.
- **During:** ops-guard checks tool calls. Claude searches the vault before asking you about past work.
- **Compaction and exit:** the session is summarised into `Sessions/`, linked and committed locally.

## Your habits
| When | Do |
|---|---|
| Start of a new project | open Claude Code in `<DEV_ROOT>/<area>/<project>`, let it fill the L3 `CLAUDE.md` TODOs with you, plan first |
| Before closing | `/wrap-up` |
| Weekly, 10 minutes | read `Inbox/Rule proposals.md` (approve or strike through), prune `Topics/Gotchas.md` → `## Active` to the 10 that matter, update the `## Status` of your `Groups/` notes |
| Multi-agent job | `/agent-ops`; it starts ops-guard's operation mode and the RAM watch |
| Something feels forgotten | ask Claude to search the brain, or run `search.mjs` yourself |

## Good prompts
- "Search the brain for what we decided about X, then continue."
- "Wrap up." (or `/wrap-up project` when a project is finished)
- "Review this with a fresh reviewer before we call it done."

## Troubleshooting

| Symptom | Check |
|---|---|
| No briefing at session start | `npm run check` (hook paths, placeholders). Run the hook by hand from a temp folder, so it creates no project note or scaffold: `cd $env:TEMP; $env:BRAIN_NO_BACKGROUND=1; '{"cwd":"."}' \| node <TOOLS_DIR>/brain/brain.mjs session-start` |
| A confidential folder shows up in the vault | add it to `exclude` in `brain.config.json`; delete the notes it already produced from `Sessions/` and `Projects/` |
| No session note after exit | `<VAULT>/.brain/brain.log`; is `claude` on the PATH of hook processes? Try `summaryCmd` with the full path |
| Session notes in the wrong project | the project is derived from the folder you started in; start Claude Code in the project folder |
| `Memory/` or `Skills/` empty | run `node brain.mjs sync`; on Windows the vault must be on an NTFS drive for junctions |
| Search finds nothing | `node search.mjs --reindex`; check `brain.config.json` points to the vault |
| Guard blocks too much | read the `why` text; fix the regex in `rules.json`, then `node test.mjs` |
| A stale operation lock | `node ops.mjs stop` |

Next: [9. Checklist](09-checklist.md)
