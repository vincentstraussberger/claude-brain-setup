# 6. ops-guard (guardrails in code and RAM control)

Rules in `CLAUDE.md` are instructions; a model can still slip. `tools/ops-guard` turns the most important ones into
code: a `PreToolUse` hook that sees every matching tool call before it runs and can block it (exit code 2; the reason
goes back to Claude, which then adapts).

**What it is and is not.** The rules are regular expressions over the tool name and the command text. They catch
accidents and the common variants (for example `git -C <dir> push`, `pnpm publish`, `gh api -X POST`), and `test.mjs`
checks each of those. They are **not a security boundary**: a command built at runtime, a script file that pushes, or
an alias can get past a text match. Keep real protection where it belongs: no push rights where they are not needed,
branch protection on the remote, separate tokens with narrow scopes.

## Three rule groups (`rules.json`)

| Group | Active | Example rules shipped |
|---|---|---|
| `always` | every session | no `curl`/`Invoke-WebRequest` with a fake browser user agent (a bot-protection workaround) |
| `ops` | only while an operation is running (`ops.mjs start`) | no sending mail, no posting to chat tools, no `git push` (also with options in front), no GitHub publishing or API write calls, no `npm`/`pnpm`/`yarn`/`bun publish`, no raw grep over transcripts |
| `ramGated` | during an operation, when free RAM < `minFreeGb` | no new agents, browsers, dev servers or containers |

Each rule is `tool` (regex on the tool name), optional `command` and `and` (regexes on the shell command) and `why`
(the message Claude sees). Add a rule whenever a new outward tool comes into play, then run `node test.mjs`.

Design choices:
- The hook never breaks your tools: a malformed payload, a missing rules file or a broken regex means "allow".
- It is fast (no dependencies) because it runs on every matched call in every session.
- The `ops` rules are deliberately strict and only on during multi-agent runs, when nobody watches each call.

## Install

1. Merge the `PreToolUse` entry from `templates/claude/settings.example.json` (same as
   `tools/ops-guard/settings-snippet.json`) into `~/.claude/settings.json`; replace `<TOOLS_DIR>`.
2. Test the rules: `node <TOOLS_DIR>\ops-guard\test.mjs` (feeds sample payloads, uses its own temp lock file).
3. Restart Claude Code. Check: ask Claude to run `curl -A "Mozilla/5.0" https://example.com`; it must be blocked.

## Operation control (`ops.mjs`)

```powershell
node <TOOLS_DIR>\ops-guard\ops.mjs status            # lock state, free RAM, Claude Code sessions, browsers
node <TOOLS_DIR>\ops-guard\ops.mjs start research    # pre-flight report + lock on: "ops" rules now enforced
node <TOOLS_DIR>\ops-guard\ops.mjs ram --watch       # prints a line only when the RAM level changes
node <TOOLS_DIR>\ops-guard\ops.mjs stop              # lock off, report what is still running
```

Run `ram --watch` through Claude Code's Monitor tool in the orchestrator session, so RAM warnings arrive as events.
Thresholds (`minFreeGb`, `critFreeGb`) and the list of heavy desktop apps to close live in `rules.json`.
On macOS, "free" memory excludes file cache, so the number is a lower bound; lower the thresholds if needed.

## Reading another session safely (`digest.mjs`)
Transcripts can be tens of MB. Grepping them with wide patterns once cost almost 1 GB of RAM in the original setup.
`digest.mjs` streams a transcript line by line and prints prompts, agents started, messages between sessions, token
use and the last answers:

```powershell
node <TOOLS_DIR>\ops-guard\digest.mjs "$HOME\.claude\projects\<project>\<session>.jsonl" --since 2026-01-31T00:00
```

Next: [7. Skills and agents](07-skills-and-agents.md)
