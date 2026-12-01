// Stand-in for `claude -p` in tests: stores the prompt it received and prints a fixed summary.
import fs from 'node:fs';

const prompt = fs.readFileSync(0, 'utf8');
if (process.env.FAKE_CLAUDE_INPUT) fs.writeFileSync(process.env.FAKE_CLAUDE_INPUT, prompt, 'utf8');
const n = (prompt.match(/USER:/g) || []).length;

process.stdout.write(`TITLE: Test session with ${n} prompts
## Summary
The user asked for a small refactor and Claude did it.
## Results & decisions
- Refactored the parser.
## Open items
- [ ] Add more tests for the parser
## Learned about the user
- nothing new
## Gotchas
- Ran the wrong test command → check package.json scripts first
## Rule proposals
- [ ] Always run the test script before committing → L0
## Topics
[[Testing]]
`);
