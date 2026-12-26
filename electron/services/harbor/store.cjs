// Harbor's local index: imported sources, their items (searchable with
// SQLite FTS5), and a per-person summary built from chats and phone calls.
// Nothing here is ever sent to the sync server.
const crypto = require("node:crypto");
const db = require("../db.cjs");
const { warmth } = require("./ingest.cjs");

let ready = false;
function h() {
  const d = db._db();
  if (!ready) {
    d.exec(`
      CREATE TABLE IF NOT EXISTS harbor_sources (
        id TEXT PRIMARY KEY, kind TEXT NOT NULL, label TEXT NOT NULL,
        imported_at TEXT NOT NULL, item_count INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS harbor_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        source_id TEXT NOT NULL REFERENCES harbor_sources(id) ON DELETE CASCADE,
        kind TEXT NOT NULL, who TEXT, at TEXT, title TEXT, text TEXT NOT NULL,
        warmth INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_harbor_items_source ON harbor_items(source_id);
      CREATE INDEX IF NOT EXISTS idx_harbor_items_warm ON harbor_items(warmth) WHERE warmth > 0;
      CREATE VIRTUAL TABLE IF NOT EXISTS harbor_fts USING fts5(text, title, who, content='harbor_items', content_rowid='id');
      CREATE TABLE IF NOT EXISTS harbor_people (
        name TEXT PRIMARY KEY, calls INTEGER NOT NULL DEFAULT 0, call_minutes INTEGER NOT NULL DEFAULT 0,
        last_call TEXT, muted INTEGER NOT NULL DEFAULT 0
      );
    `);
    ready = true;
  }
  return d;
}

function addSource(kind, label, items) {
  const d = h();
  const id = crypto.randomUUID();
  const ins = d.prepare(`INSERT INTO harbor_items (source_id, kind, who, at, title, text, warmth) VALUES (?, ?, ?, ?, ?, ?, ?)`);
  const fts = d.prepare(`INSERT INTO harbor_fts (rowid, text, title, who) VALUES (?, ?, ?, ?)`);
  d.transaction(() => {
    d.prepare(`INSERT INTO harbor_sources (id, kind, label, imported_at, item_count) VALUES (?, ?, ?, ?, ?)`)
      .run(id, kind, label, new Date().toISOString(), items.length);
    for (const it of items) {
      const w = it.who && it.who !== "me" && !isSelf(it.who) ? warmth(it.text) : 0;
      const r = ins.run(id, kind, it.who || null, it.at || null, it.title || null, it.text, w);
      fts.run(r.lastInsertRowid, it.text, it.title || "", it.who || "");
    }
  })();
  return { id, count: items.length };
}

function removeSource(id) {
  const d = h();
  d.transaction(() => {
    const rows = d.prepare(`SELECT id, text, title, who FROM harbor_items WHERE source_id = ?`).all(id);
    const del = d.prepare(`INSERT INTO harbor_fts (harbor_fts, rowid, text, title, who) VALUES ('delete', ?, ?, ?, ?)`);
    for (const r of rows) del.run(r.id, r.text, r.title || "", r.who || "");
    d.prepare(`DELETE FROM harbor_items WHERE source_id = ?`).run(id);
    d.prepare(`DELETE FROM harbor_sources WHERE id = ?`).run(id);
  })();
}

function sources() {
  return h().prepare(`SELECT * FROM harbor_sources ORDER BY imported_at DESC`).all();
}

// Your own name(s) in chat exports, so your messages aren't counted as
// someone else's kind words. Set once in Harbor → Sources.
function selfNames() {
  return String(db.getSetting("harbor.selfNames") || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
}
function isSelf(who) { return selfNames().includes(String(who || "").trim().toLowerCase()); }

function setSelfNames(names) {
  db.setSetting("harbor.selfNames", names.join(","));
  // Re-score: your own lines carry no warmth "from others".
  const d = h();
  const rows = d.prepare(`SELECT id, who, text FROM harbor_items WHERE kind = 'whatsapp'`).all();
  const up = d.prepare(`UPDATE harbor_items SET warmth = ? WHERE id = ?`);
  d.transaction(() => { for (const r of rows) up.run(isSelf(r.who) ? 0 : warmth(r.text), r.id); })();
}

// Distinct senders across chats, with counts, for the "this is me" picker.
function senders() {
  return h().prepare(`SELECT who, COUNT(*) AS n FROM harbor_items WHERE kind = 'whatsapp' GROUP BY who ORDER BY n DESC LIMIT 40`).all();
}

// FTS search over the user's words, chats and journal; newest wins ties.
function search(query, { limit = 6, kinds = null } = {}) {
  const terms = String(query || "").toLowerCase().match(/[\p{L}\p{N}']{3,}/gu) || [];
  const stop = new Set("the and that this with have just feel feeling really very what when then they them there about from your into been were cant dont im its".split(" "));
  const q = [...new Set(terms.filter((t) => !stop.has(t)))].slice(0, 12).map((t) => `"${t.replace(/"/g, "")}"`).join(" OR ");
  if (!q) return [];
  const kindSql = kinds ? `AND i.kind IN (${kinds.map(() => "?").join(",")})` : "";
  try {
    return h().prepare(`SELECT i.id, i.kind, i.who, i.at, i.title, i.text, i.warmth FROM harbor_fts f
      JOIN harbor_items i ON i.id = f.rowid
      WHERE harbor_fts MATCH ? ${kindSql}
      ORDER BY bm25(harbor_fts), i.at DESC LIMIT ?`).all(q, ...(kinds || []), limit);
  } catch { return []; }
}

// Kind words from people who aren't muted, warmest and most recent first.
function anchors(limit = 6) {
  const muted = new Set(h().prepare(`SELECT name FROM harbor_people WHERE muted = 1`).all().map((r) => r.name.toLowerCase()));
  return h().prepare(`SELECT id, who, at, text, warmth FROM harbor_items WHERE warmth > 0
      ORDER BY warmth DESC, at DESC LIMIT 200`).all()
    .filter((r) => r.who && !muted.has(r.who.toLowerCase()) && !isSelf(r.who))
    .sort((a, b) => (b.warmth - a.warmth) || String(b.at).localeCompare(String(a.at)))
    .slice(0, limit);
}

// People who show up: phone calls (last 90 days) plus chat warmth.
function people(limit = 8) {
  const d = h();
  const byName = new Map();
  for (const p of d.prepare(`SELECT * FROM harbor_people`).all()) byName.set(p.name.toLowerCase(), { ...p, warm: 0, messages: 0 });
  for (const r of d.prepare(`SELECT who, SUM(warmth) AS warm, COUNT(*) AS n, MAX(at) AS last FROM harbor_items
      WHERE kind = 'whatsapp' AND who IS NOT NULL GROUP BY who`).all()) {
    if (isSelf(r.who)) continue;
    const key = r.who.toLowerCase();
    const p = byName.get(key) || { name: r.who, calls: 0, call_minutes: 0, last_call: null, muted: 0 };
    byName.set(key, { ...p, warm: r.warm || 0, messages: r.n, last_message: r.last });
  }
  return [...byName.values()]
    .map((p) => ({ ...p, score: p.calls * 3 + Math.min(p.call_minutes, 600) / 20 + (p.warm || 0) * 2 + Math.min(p.messages || 0, 2000) / 200 }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

function setMuted(name, muted) {
  h().prepare(`INSERT INTO harbor_people (name, muted) VALUES (?, ?)
    ON CONFLICT(name) DO UPDATE SET muted = excluded.muted`).run(name, muted ? 1 : 0);
}

// Call summary from the phone (name, count, minutes, last call), replaced wholesale.
function setCalls(list) {
  const d = h();
  d.transaction(() => {
    d.prepare(`UPDATE harbor_people SET calls = 0, call_minutes = 0, last_call = NULL`).run();
    const up = d.prepare(`INSERT INTO harbor_people (name, calls, call_minutes, last_call) VALUES (?, ?, ?, ?)
      ON CONFLICT(name) DO UPDATE SET calls = excluded.calls, call_minutes = excluded.call_minutes, last_call = excluded.last_call`);
    for (const c of list.slice(0, 200)) {
      if (!c?.name) continue;
      up.run(String(c.name).slice(0, 80), +c.calls || 0, +c.minutes || 0, c.last || null);
    }
  })();
  db.setSetting("harbor.callsAt", new Date().toISOString());
}

module.exports = { addSource, removeSource, sources, search, anchors, people, setMuted, setCalls, senders, setSelfNames, selfNames, h };
