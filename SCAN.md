# Anonymisation scan

Run before publishing, on 2026-11-30, with `scripts/privacy-scan.mjs --history` and a private denylist that is kept
outside this repository (54 entries). This file lists the categories checked but never the denied terms themselves,
so the report cannot leak them.

## Scope
- Every tracked file in the working tree (73 files) and the full Git history (every added and removed line of all
  12 commits before this update, all commit messages, all author and committer identities). Re-run after the
  review fixes of the same day; first run: 71 files, 5 commits, same result.
- Binary files: none in the repository. Images: none.

## Checks
| Check | Method | Result |
|---|---|---|
| E-mail addresses | built-in pattern; allowed: `example.com`, GitHub no-reply, the Claude co-author no-reply address | 0 findings |
| Phone numbers | built-in patterns (international and US format) | 0 findings |
| Tokens and keys (`sk-`, `ghp_`, `ntn_`, `secret_`, `xoxb-`, ...) | token-shaped strings, 16+ characters | 0 findings (the prefixes appear only inside redaction and scan patterns) |
| 32-hex IDs and UUIDs (e.g. database or page IDs) | built-in patterns | 0 findings |
| Home-folder paths with a real user name (Windows and Unix) | built-in patterns; placeholders like `<you>` allowed | 0 findings |
| Owner name and user-name variants | denylist | only the allowed author credit: `README.md` (Author line), `LICENSE` (copyright line), Git author name |
| Employers, clients, ventures, schools | denylist | 0 findings |
| Names of other people | denylist | 0 findings |
| Places and machine model | denylist | 0 findings |
| Features of the original setup that are out of scope, and the services they use | denylist | 0 findings |
| Personal skill names, folder names and local paths of the original setup | denylist | 0 findings |
| Git identities | `git log --format="%an <%ae>"` and committer | one identity: the author name with `noreply@example.com` |

## Controls
- **Positive control:** a throwaway repository with one planted example per category (address, phone numbers, a
  fake token, hex ID, UUID, home paths, two denylisted terms) produced a finding for every planted item; the line
  with allowed placeholders produced none.
- **Independent cross-check:** a plain case-insensitive `grep` for the key denylist terms over the working tree found
  nothing outside the author credit.
- **Content review:** the tools were rewritten from scratch for this repository instead of copied, so no comments,
  prompts, dates or paths of the original setup carry over. Templates contain only `<placeholders>`.

## Not covered by the scan
- Meaning: a description can reveal something without containing a denied word. The docs were written generically
  and reviewed by hand for that.
- Anything outside this repository (forks, issues, release notes).

## Re-run
```
node scripts/privacy-scan.mjs --history --denylist <your private denylist>
```
