# ops-guard

Guardrails and RAM control for agent operations. Guide: [docs/06-ops-guard.md](../../docs/06-ops-guard.md).
The rules match command text: they catch accidents and common variants, they are not a security boundary.

| File | What |
|---|---|
| `guard.mjs` | `PreToolUse` hook that applies `rules.json`; exit 2 blocks, the reason goes to Claude |
| `rules.json` | `always`, `ops` (only during an operation) and `ramGated` rules, plus RAM thresholds |
| `ops.mjs` | `start <name>`, `stop`, `status`, `ram [--watch]` |
| `digest.mjs` | streaming transcript digest, the low-memory way to read another session |
| `settings-snippet.json` | the hook entry to merge into `~/.claude/settings.json` |
| `test.mjs` | sample payloads → expected block/allow; run after every rule change |

No dependencies. `guard.mjs` runs on every matched tool call: keep it fast, never throw, exit 0 unless blocking.
