// Tests for search.mjs with a deterministic toy embedder (hashed bag of words), so they run offline and fast.
// The real model is exercised by the smoke run described in docs/05-semantic-search.md.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chunks, update, search, DIMS } from '../search.mjs';

let root, vault, indexDir, calls;

// Words hashed into DIMS buckets, normalised: shared words -> higher cosine similarity.
const toyEmbed = async (texts) => {
  calls += texts.length;
  const out = new Float32Array(texts.length * DIMS);
  texts.forEach((t, i) => {
    const v = out.subarray(i * DIMS, (i + 1) * DIMS);
    for (const w of t.toLowerCase().replace(/^(query|passage): /, '').match(/[a-z]{4,}/g) || []) {
      let h = 0;
      for (const ch of w) h = (h * 31 + ch.charCodeAt(0)) % DIMS;
      v[h] += 1;
    }
    const n = Math.hypot(...v) || 1;
    for (let d = 0; d < DIMS; d++) v[d] /= n;
  });
  return out;
};
toyEmbed.model = 'toy';

const note = (rel, text) => {
  fs.mkdirSync(path.dirname(path.join(vault, rel)), { recursive: true });
  fs.writeFileSync(path.join(vault, rel), text);
};

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'search-test-'));
  vault = path.join(root, 'vault');
  indexDir = path.join(root, 'index');
  calls = 0;
  note('Topics/Gardening.md', '# Gardening\n\n## Tomatoes\nTomatoes need sunlight, regular watering and support stakes in the garden bed during summer.\n');
  note('Topics/Databases.md', '# Databases\n\n## Indexes\nPostgres indexes speed up queries; check query plans before adding another index to a large table.\n');
  note('Sessions/2026-01-01 0900 Links only.md', '# Links only\n\n## Links\n- [[Gardening]] · [[Databases]]\n');
  note('.obsidian/ignored.md', '# Ignored\n\nThis folder must never be indexed because it holds editor settings only, nothing else.\n');
});

afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const sources = () => ({ brain: { root: vault, label: 'brain' } });

test('chunks drop frontmatter and link-only sections and keep title and heading', () => {
  const c = chunks('x.md', '---\ntype: topic\n---\n# Title\n\n## Real part\n' + 'Meaningful words about something important. '.repeat(3) + '\n## Links\n- [[A]] · [[B]]\n');
  assert.equal(c.length, 1);
  assert.equal(c[0].title, 'Title');
  assert.equal(c[0].heading, 'Real part');
  assert.ok(!c[0].text.includes('type: topic'));
});

test('short sections are merged into the next one instead of being dropped', () => {
  const c = chunks('s.md', '# Session\n\n## Summary\nFixed the parser bug.\n## Open items\n- [ ] Add tests for empty input\n## Results\nThe parser now handles empty input and trailing commas.\n');
  assert.equal(c.length, 1);
  assert.match(c[0].text, /Fixed the parser bug\..*Add tests for empty input.*trailing commas/);
});

test('search ranks the matching note first and skips editor folders', async () => {
  const hits = await search({ sources: sources(), indexDir, names: ['brain'], query: 'how much watering do tomatoes need', embed: toyEmbed });
  assert.equal(path.basename(hits[0].path), 'Gardening.md');
  assert.ok(hits.every((h) => !h.path.includes('.obsidian')));
  assert.ok(hits.every((h) => !h.path.includes('Links only')), 'link-only notes carry no chunks');
});

test('index updates incrementally: unchanged files are not embedded again, deleted files drop out', async () => {
  const opts = { root: vault, indexDir, name: 'brain', embed: toyEmbed };
  const first = await update(opts);
  assert.equal(first.chunks.length, 2);
  const afterFirst = calls;

  await update(opts);
  assert.equal(calls, afterFirst, 'nothing changed, nothing embedded');

  note('Topics/Cooking.md', '# Cooking\n\n## Pasta\nBoil pasta in salted water and keep a cup of the cooking water for the sauce later.\n');
  const second = await update(opts);
  assert.equal(calls, afterFirst + 1, 'only the new note is embedded');
  assert.equal(second.chunks.length, 3);

  fs.rmSync(path.join(vault, 'Topics', 'Databases.md'));
  const third = await update(opts);
  assert.equal(third.chunks.length, 2);
  assert.ok(third.chunks.every((c) => !c.file.includes('Databases')));
});

test('a model change triggers a full rebuild', async () => {
  await update({ root: vault, indexDir, name: 'brain', embed: toyEmbed });
  const other = async (t) => toyEmbed(t);
  other.model = 'toy-v2';
  const before = calls;
  await update({ root: vault, indexDir, name: 'brain', embed: other });
  assert.equal(calls - before, 2, 'all chunks re-embedded');
});
