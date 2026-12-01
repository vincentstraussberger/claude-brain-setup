#!/usr/bin/env node
// Local semantic search over the brain vault (and, on request, an archive vault with full transcripts).
// Runs fully offline after the first model download; nothing leaves the machine.
//
//   node search.mjs "<question>"            top hits in the vault (short notes, memories)
//   node search.mjs --archive "<question>"  top hits in the archive vault
//   node search.mjs --all "<question>"      both
//   node search.mjs -n 15 "<question>"      more hits (default 8)
//   node search.mjs --reindex [--archive|--all]   rebuild the index from scratch
//
// Every search first updates the index incrementally (only new or changed files are embedded), so it never goes
// stale. Configuration: brain.config.json next to this script (keys vault, archive, indexDir, modelsDir), each
// overridable by BRAIN_VAULT (default ~/brain), BRAIN_ARCHIVE (default ~/brain-archive),
// BRAIN_INDEX_DIR (default ./.index next to this script), BRAIN_MODELS_DIR (default ./.models).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const MODEL = 'Xenova/multilingual-e5-small'; // multilingual, 384 dims, ~120 MB quantised
export const DIMS = 384;
const CHUNK_CHARS = 1200;
const SKIP_DIRS = new Set(['.git', '.obsidian', '.brain', '.trash', 'Skills', 'Context', 'node_modules']);

export function config(env = process.env) {
  let file = {};
  try { file = JSON.parse(fs.readFileSync(env.BRAIN_CONFIG || path.join(HERE, 'brain.config.json'), 'utf8')); } catch {}
  const home = os.homedir();
  const get = (name, key, def) => path.resolve((env[name] || file[key] || def).replace(/^~(?=$|[\\/])/, home));
  return {
    sources: {
      brain: { root: get('BRAIN_VAULT', 'vault', path.join(home, 'brain')), label: 'brain' },
      archive: { root: get('BRAIN_ARCHIVE', 'archive', path.join(home, 'brain-archive')), label: 'archive' },
    },
    indexDir: get('BRAIN_INDEX_DIR', 'indexDir', path.join(HERE, '.index')),
    modelsDir: get('BRAIN_MODELS_DIR', 'modelsDir', path.join(HERE, '.models')),
  };
}

// ---------- files and chunks ----------

// Follows directory links (Memory/ points to ~/.claude/projects/*/memory).
export function walk(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const full = path.join(dir, e.name);
    let st;
    try { st = fs.statSync(full); } catch { continue; }
    if (st.isDirectory()) out.push(...walk(full));
    else if (e.name.endsWith('.md')) out.push(full);
  }
  return out;
}

// Splits a note at headings into ~CHUNK_CHARS pieces; each chunk carries the note title and its heading.
export function chunks(file, text) {
  const body = text.replace(/\r\n/g, '\n').replace(/^---\n[\s\S]*?\n---\n/, '');
  const title = (body.match(/^# (.+)$/m) || [])[1] || path.basename(file, '.md');
  const out = [];
  let heading = '';
  let carry = '';
  // Text that carries meaning: without wiki links, heading markers, separators and whitespace.
  const meaningful = (s) => s.replace(/\[\[[^\]]*\]\]|#+ \S+|[·\s]/g, '').length;
  for (const section of body.split(/\n(?=#{2,3} )/)) {
    heading = (section.match(/^#{2,3} (.+)$/m) || [])[1] || heading;
    // Drop URLs and file paths, keep link labels.
    const clean = section.replace(/\]\([^)]*\)/g, ']').replace(/`[A-Z]:\\[^`]*`/g, '').replace(/\s+/g, ' ').trim();
    const text = carry ? `${carry} ${clean}` : clean;
    // Short sections (one-line summaries, open items) join the next section instead of being lost; a short or
    // link-only rest at the end of a note carries too little meaning to embed.
    if (meaningful(text) < 60) { carry = text; continue; }
    carry = '';
    for (let i = 0; i < text.length; i += CHUNK_CHARS) {
      const piece = text.slice(i, i + CHUNK_CHARS);
      if (piece.length > 40) out.push({ heading, text: piece, title });
    }
  }
  return out;
}

// ---------- index storage: meta JSON + one Float32 vector file ----------

const empty = () => ({ files: {}, chunks: [], vectors: new Float32Array(0) });

function load(indexDir, name) {
  const meta = path.join(indexDir, `${name}.json`);
  const bin = path.join(indexDir, `${name}.bin`);
  if (!fs.existsSync(meta) || !fs.existsSync(bin)) return empty();
  const m = JSON.parse(fs.readFileSync(meta, 'utf8'));
  const buf = fs.readFileSync(bin);
  return { ...m, vectors: new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)) };
}

function save(indexDir, name, idx, model) {
  fs.mkdirSync(indexDir, { recursive: true });
  fs.writeFileSync(path.join(indexDir, `${name}.json`), JSON.stringify({ model, files: idx.files, chunks: idx.chunks }));
  fs.writeFileSync(path.join(indexDir, `${name}.bin`), Buffer.from(idx.vectors.buffer, idx.vectors.byteOffset, idx.vectors.byteLength));
}

// ---------- embeddings ----------

// Real embedder: transformers.js with a quantised multilingual model, downloaded once into modelsDir.
export function createEmbedder(modelsDir) {
  let extractor;
  const embed = async (texts) => {
    if (!extractor) {
      const { pipeline, env } = await import('@huggingface/transformers');
      env.cacheDir = modelsDir;
      extractor = await pipeline('feature-extraction', MODEL, { dtype: 'q8' });
    }
    const out = new Float32Array(texts.length * DIMS);
    for (let i = 0; i < texts.length; i += 32) {
      const t = await extractor(texts.slice(i, i + 32), { pooling: 'mean', normalize: true });
      out.set(t.data, i * DIMS);
    }
    return out;
  };
  embed.model = MODEL;
  return embed;
}

// Re-embeds only files whose size or mtime changed; drops deleted files.
export async function update({ root, indexDir, name, embed, full = false, log = () => {} }) {
  if (!fs.existsSync(root)) throw new Error(`vault not found: ${root}`);
  const model = embed.model || 'custom';
  const old = full ? empty() : load(indexDir, name);
  if (old.model && old.model !== model) return update({ root, indexDir, name, embed, full: true, log });
  const current = {};
  for (const f of walk(root)) {
    const st = fs.statSync(f);
    current[path.relative(root, f)] = `${st.size}:${Math.round(st.mtimeMs)}`;
  }
  const changed = Object.keys(current).filter((f) => old.files[f] !== current[f]);
  const keep = old.chunks.map((c, i) => [c, i]).filter(([c]) => current[c.file] && old.files[c.file] === current[c.file]);
  if (!changed.length && keep.length === old.chunks.length) return old;

  const fresh = changed.flatMap((f) => chunks(f, fs.readFileSync(path.join(root, f), 'utf8')).map((c) => ({ ...c, file: f })));
  if (fresh.length > 200) log(`indexing ${changed.length} files (${fresh.length} chunks) in ${name}…`);
  const vecs = fresh.length ? await embed(fresh.map((c) => `passage: ${c.title}. ${c.heading}. ${c.text}`)) : new Float32Array(0);
  const vectors = new Float32Array((keep.length + fresh.length) * DIMS);
  keep.forEach(([, i], j) => vectors.set(old.vectors.subarray(i * DIMS, (i + 1) * DIMS), j * DIMS));
  vectors.set(vecs, keep.length * DIMS);
  const idx = { files: current, chunks: [...keep.map(([c]) => c), ...fresh], vectors };
  save(indexDir, name, idx, model);
  return idx;
}

// ---------- search ----------

// Returns the best chunk per file, sorted by cosine similarity (vectors are normalised, so a dot product).
export async function search({ sources, indexDir, names, query, n = 8, embed, log }) {
  const idxs = [];
  for (const name of names) idxs.push([name, await update({ root: sources[name].root, indexDir, name, embed, log })]);
  const q = await embed([`query: ${query}`]);
  const best = new Map();
  for (const [name, idx] of idxs) {
    for (let i = 0; i < idx.chunks.length; i++) {
      let s = 0;
      for (let d = 0; d < DIMS; d++) s += q[d] * idx.vectors[i * DIMS + d];
      const key = `${name}:${idx.chunks[i].file}`;
      if (!best.has(key) || best.get(key).score < s) best.set(key, { score: s, name, chunk: idx.chunks[i] });
    }
  }
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, n)
    .map((h) => ({ ...h, path: path.join(sources[h.name].root, h.chunk.file), label: sources[h.name].label }));
}

// ---------- CLI ----------

async function main(argv) {
  const args = [...argv];
  const flag = (f) => { const i = args.indexOf(f); if (i >= 0) args.splice(i, 1); return i >= 0; };
  const archive = flag('--archive');
  const all = flag('--all');
  const reindex = flag('--reindex');
  const ni = args.indexOf('-n');
  const n = ni >= 0 ? Number(args.splice(ni, 2)[1]) || 8 : 8;
  const names = all ? ['brain', 'archive'] : archive ? ['archive'] : ['brain'];
  const { sources, indexDir, modelsDir } = config();
  const embed = createEmbedder(modelsDir);
  const log = (m) => process.stderr.write(`${m}\n`);

  if (reindex) {
    for (const name of names) {
      const idx = await update({ root: sources[name].root, indexDir, name, embed, full: true, log });
      console.log(`${name}: ${Object.keys(idx.files).length} files, ${idx.chunks.length} chunks`);
    }
  } else if (args.length) {
    const hits = await search({ sources, indexDir, names, query: args.join(' '), n, embed, log });
    for (const h of hits) {
      console.log(`${h.score.toFixed(3)}  [${h.label}] ${h.path}${h.chunk.heading ? `  § ${h.chunk.heading}` : ''}`);
      console.log(`       ${h.chunk.text.slice(0, 220)}${h.chunk.text.length > 220 ? '…' : ''}`);
    }
    if (!hits.length) console.log('no hits');
  } else {
    console.log('usage: node search.mjs [--archive|--all] [-n 8] "<question>" | --reindex [--archive|--all]');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exitCode = 1; });
}
