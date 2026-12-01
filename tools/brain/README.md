# brain

Connects Claude Code to an Obsidian vault. Guide: [docs/04-brain-hooks.md](../../docs/04-brain-hooks.md) and
[docs/05-semantic-search.md](../../docs/05-semantic-search.md).

| File | What |
|---|---|
| `brain.mjs` | hooks (`session-start`, `capture`) and manual commands (`sync`, `backfill`, `catchup`); no dependencies |
| `search.mjs` | local semantic search; depends only on `@huggingface/transformers` (`npm install`) |
| `brain.config.example.json` | copy to `brain.config.json` (git-ignored) to set your paths |
| `test/` | `npm test`: integration tests against a throwaway vault with a fake summariser |

Hooks must never import `search.mjs`, so `brain.mjs` stays dependency-free and fast.
