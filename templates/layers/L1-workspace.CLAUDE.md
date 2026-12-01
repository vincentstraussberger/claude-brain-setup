# <DEV_ROOT> workspace

<!-- Context level 1 (workspace). Copy to <DEV_ROOT>/CLAUDE.md. Inherits ~/.claude/CLAUDE.md (L0).
     Holds conventions for all code projects; nothing personal. -->

- Layout: `<area-a>/` (<what lives there>), `<area-b>/` (...), `tools/` (my scripts and automations),
  `sandbox/` (throwaway experiments). The Obsidian vault is my knowledge base, not code, and lives elsewhere.
- One Git repo per project: `<DEV_ROOT>/<area>/<project>`. Each project has its own `CLAUDE.md` (level 3) and, if
  useful, `.claude/skills/`, committed so collaborators share them.
- Before the first commit in a repo, check that `git config user.email` matches the area (see the area CLAUDE.md).
- Branch per change, small commits. Secrets only in git-ignored `.env`.
- While agents work in a repo, commit only explicit paths; never `git commit -a` or `git add .`.
- Stop dev servers and containers when done.

## Code projects
- Plan first: every project and every larger change starts in plan mode. No code before the plan is approved.
- A read-only reviewer agent checks the plan before building and the result before it is called done.
- Opus plans and orchestrates; well-scoped coding tasks go to Sonnet subagents.
- Quality gate: one `npm run check` (types, lint, format, tests) must be green before every commit.
- Git: local repo from the first minute; a remote only when I say so, and then private.
