# _STATUS.md: <operation name>

Single source of truth for the run. Only the orchestrator writes here.

## Now
- Phase: pre-flight | running | closing | closed
- RAM low point: <GB> · Guard blocks: <n>

## Items
| # | Item | State | Review | Output | Note |
|---|---|---|---|---|---|
| 1 | <item> | queued / working / in review / fixes / ready / blocked | PASS / PASS AFTER FIXES / FAIL | `<path>` | |

## Decision list (for the user)
| # | Question | Default proposal | Deadline | Answer (verbatim) |
|---|---|---|---|---|

## Log
- <HH:MM> <event>

## Run summary (at close)
- Ready: <n> · Open: <n> · Lessons: <short>
