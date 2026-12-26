// ───────────────────────────────────────────────────────────────────────────
// notes.cjs — second-brain orchestration over the db notes layer.
//  - write-through: on create/update, (re)embed the note in the background so
//    semantic search stays warm. Best-effort; FTS always works without it.
//  - search(): hybrid — FTS keyword hits, optionally re-ranked / unioned with
//    cosine over stored embeddings when an embed model is available.
// db.cjs owns storage + FTS; this owns the embedding + ranking glue.
// ───────────────────────────────────────────────────────────────────────────
const db = require("./db.cjs");
const ollama = require("./ollama.cjs");
const vault = require("./notes-vault.cjs");

function embedEnabled() {
  // Opt-out: semantic search is on when an embed model is reachable. We don't
  // block writes on it — a failed embed just leaves the note FTS-only.
  return db.getSetting?.("notes.semantic") !== "0";
}

async function embedNote(note) {
  if (!embedEnabled() || !note) return;
  const text = `${note.title}\n${note.body || ""}`.slice(0, 8000);
  try {
    const r = await ollama.embed(text);
    if (r.ok) db.upsertNoteEmbedding(note.id, { model: r.model, vec: r.vec });
  } catch { /* best-effort */ }
}

// When an Obsidian vault is configured, files ARE the store (the user's own
// Obsidian edits the same notes). Otherwise the local SQLite store is used.
function create(payload) {
  if (vault.enabled()) return vault.create(payload || {});
  const note = db.createNote(payload || {});
  if (note) embedNote(note);            // fire-and-forget
  return note;
}
function update(id, patch) {
  if (vault.enabled()) return vault.update(id, patch || {});
  const note = db.updateNote(id, patch || {});
  if (note) embedNote(note);
  return note;
}
function remove(id) { return vault.enabled() ? vault.remove(id) : db.deleteNote(id); }
function get(id) {
  if (vault.enabled()) return vault.get(id);
  const note = db.getNote(id);
  if (!note) return null;
  return { ...note, backlinks: db.backlinksFor(id) };
}
function list(opts) { return vault.enabled() ? vault.list(opts || {}) : db.listNotes(opts || {}); }
function tags() { return vault.enabled() ? vault.tags() : db.allNoteTags(); }
function vaultStatus() { return { enabled: vault.enabled(), path: vault.vaultPath() }; }
function obsidianUri(id) { return vault.enabled() ? vault.obsidianUri(id) : null; }

function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) + 1e-9);
}

async function search(query, opts = {}) {
  const limit = opts.limit || 50;
  if (vault.enabled()) return vault.search(query, { limit });
  const ftsHits = db.searchNotes(query, { limit });
  if (opts.quick || !embedEnabled() || !String(query || "").trim()) return ftsHits;

  // Semantic pass: embed the query, cosine-rank stored vectors, union with FTS.
  let qr;
  try { qr = await ollama.embed(query); } catch { qr = { ok: false }; }
  if (!qr.ok) return ftsHits;
  const store = db.noteEmbeddings();
  if (!store.length) return ftsHits;
  const qv = qr.vec;
  const scored = store
    .map((e) => ({ id: e.note_id, score: cosine(qv, e.vec) }))
    .filter((x) => x.score > 0.25)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  const semIds = scored.map((s) => s.id);
  const semNotes = db.notesByIds(semIds);
  const byId = new Map(semNotes.map((n) => [n.id, n]));

  // Merge: FTS hits first (exact keyword wins), then new semantic hits.
  const seen = new Set(ftsHits.map((n) => n.id));
  const merged = [...ftsHits];
  for (const s of scored) {
    if (seen.has(s.id)) continue;
    const n = byId.get(s.id);
    if (n) { merged.push({ ...n, _semantic: Math.round(s.score * 100) / 100 }); seen.add(s.id); }
  }
  return merged.slice(0, limit);
}

// Re-embed every note that has none / is stale (manual "rebuild index").
async function reindex() {
  const notes = db.listNotes({ limit: 5000 });
  let done = 0;
  for (const n of notes) { await embedNote(n); done++; }
  return { ok: true, embedded: done };
}

module.exports = { create, update, remove, get, list, tags, search, reindex, embedNote, vaultStatus, obsidianUri };
