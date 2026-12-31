// Journal attachments live inside adret.sqlite so database backups remain whole.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const db = require('./db.cjs');

const MAX_BYTES = 25 * 1024 * 1024;
const MAX_PER_DAY = 30;
const MIME_BY_EXT = {
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.mp4': 'audio/mp4',
  '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.webm': 'audio/webm',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.pdf': 'application/pdf',
  '.txt': 'text/plain', '.md': 'text/markdown', '.csv': 'text/csv',
};

function validDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) throw new Error('Invalid journal date');
  return date;
}
function cleanName(name) {
  return path.basename(String(name || 'attachment')).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 180) || 'attachment';
}
function metadata(row) {
  if (!row) return null;
  const { data, ...rest } = row;
  return rest;
}
function list(date) {
  validDate(date);
  return db._db().prepare(`SELECT id, date, name, mime, kind, size_bytes, recording_state, created_at,
      duration_seconds, audio_processed
    FROM day_note_attachments WHERE date = ? ORDER BY created_at, rowid`).all(date);
}
// createdAt (a Date) places the item on the day's timeline; defaults to now.
function add(date, { name, mime, kind, bytes, createdAt }) {
  validDate(date);
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > MAX_BYTES) {
    throw new Error('Attachments must be between 1 byte and 25 MB');
  }
  if (!['file', 'audio'].includes(kind)) throw new Error('Invalid attachment kind');
  const database = db._db();
  const id = crypto.randomUUID();
  const displayName = cleanName(name);
  const safeMime = String(mime || 'application/octet-stream').slice(0, 100);
  const at = createdAt instanceof Date && !Number.isNaN(createdAt.getTime())
    ? createdAt.toISOString().slice(0, 19).replace('T', ' ')
    : null;
  database.transaction(() => {
    database.prepare(`INSERT OR IGNORE INTO day_notes(date) VALUES (?)`).run(date);
    const count = database.prepare(`SELECT COUNT(*) AS n FROM day_note_attachments WHERE date = ?`).get(date).n;
    if (count >= MAX_PER_DAY) throw new Error('This day already has 30 attachments');
    database.prepare(`INSERT INTO day_note_attachments
      (id, date, name, mime, kind, size_bytes, data, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))`).run(
      id, date, displayName, safeMime, kind, bytes.length, bytes, at,
    );
  })();
  return metadata(database.prepare(`SELECT * FROM day_note_attachments WHERE id = ?`).get(id));
}
function addFile(date, filePath) {
  const stat = fs.statSync(filePath);
  if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_BYTES) {
    throw new Error(`${path.basename(filePath)} must be smaller than 25 MB`);
  }
  const name = path.basename(filePath);
  const mime = MIME_BY_EXT[path.extname(name).toLowerCase()] || 'application/octet-stream';
  return add(date, { name, mime, kind: mime.startsWith('audio/') ? 'audio' : 'file', bytes: fs.readFileSync(filePath) });
}
function addRecording(date, payload = {}) {
  const mime = String(payload.mime || '').split(';')[0];
  const ext = { 'audio/webm': '.webm', 'audio/ogg': '.ogg', 'audio/mp4': '.m4a' }[mime];
  if (!ext || typeof payload.base64 !== 'string' || payload.base64.length > MAX_BYTES * 4 / 3 + 16 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(payload.base64)) throw new Error('Invalid audio recording');
  const bytes = Buffer.from(payload.base64, 'base64');
  return add(date, { name: `Recording ${new Date().toTimeString().slice(0, 8).replaceAll(':', '-')}${ext}`,
    mime, kind: 'audio', bytes });
}
function recordingFormat(mimeValue) {
  const mime = String(mimeValue || '').split(';')[0];
  const ext = { 'audio/webm': '.webm', 'audio/ogg': '.ogg', 'audio/mp4': '.m4a' }[mime];
  if (!ext) throw new Error('Unsupported audio recording format');
  return { mime, ext };
}
function beginRecording(date, mimeValue) {
  validDate(date);
  const { mime, ext } = recordingFormat(mimeValue);
  const database = db._db();
  const id = crypto.randomUUID();
  const name = `Recording ${new Date().toTimeString().slice(0, 8).replaceAll(':', '-')}${ext}`;
  database.transaction(() => {
    database.prepare(`INSERT OR IGNORE INTO day_notes(date) VALUES (?)`).run(date);
    const count = database.prepare(`SELECT COUNT(*) AS n FROM day_note_attachments WHERE date = ?`).get(date).n;
    if (count >= MAX_PER_DAY) throw new Error('This day already has 30 attachments');
    database.prepare(`INSERT INTO day_note_attachments
      (id, date, name, mime, kind, size_bytes, data, recording_state)
      VALUES (?, ?, ?, ?, 'audio', 0, ?, 'recording')`).run(id, date, name, mime, Buffer.alloc(0));
  })();
  return metadata(database.prepare(`SELECT * FROM day_note_attachments WHERE id = ?`).get(id));
}
function appendRecording(id, seq, bytes) {
  if (!Number.isSafeInteger(seq) || seq < 0 || !(bytes instanceof Uint8Array) || !bytes.byteLength) {
    throw new Error('Invalid recording chunk');
  }
  const chunk = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (chunk.length > MAX_BYTES) throw new Error('Recording chunk exceeds 25 MB');
  const database = db._db();
  return database.transaction(() => {
    const item = database.prepare(`SELECT size_bytes, recording_state FROM day_note_attachments WHERE id = ?`).get(id);
    if (!item || item.recording_state !== 'recording') throw new Error('Recording is no longer active');
    const existing = database.prepare(`SELECT data FROM day_note_audio_chunks WHERE attachment_id = ? AND seq = ?`).get(id, seq);
    if (existing) {
      if (!existing.data.equals(chunk)) throw new Error('Recording chunk changed during retry');
      return { size_bytes: item.size_bytes };
    }
    const next = database.prepare(`SELECT COALESCE(MAX(seq), -1) + 1 AS seq FROM day_note_audio_chunks WHERE attachment_id = ?`).get(id).seq;
    if (seq !== next) throw new Error('Recording chunks arrived out of order');
    if (item.size_bytes + chunk.length > MAX_BYTES) throw new Error('Recording exceeds 25 MB');
    database.prepare(`INSERT INTO day_note_audio_chunks(attachment_id, seq, data) VALUES (?, ?, ?)`).run(id, seq, chunk);
    database.prepare(`UPDATE day_note_attachments SET size_bytes = size_bytes + ? WHERE id = ?`).run(chunk.length, id);
    return { size_bytes: item.size_bytes + chunk.length };
  })();
}
function recordingBytes(database, id, expectedSize) {
  const chunks = database.prepare(`SELECT data FROM day_note_audio_chunks WHERE attachment_id = ? ORDER BY seq`).all(id);
  if (chunks.reduce((sum, row) => sum + row.data.length, 0) !== expectedSize) {
    throw new Error('Recording data is incomplete');
  }
  return Buffer.concat(chunks.map((row) => row.data), expectedSize);
}
function finishRecording(id) {
  const database = db._db();
  return database.transaction(() => {
    const item = database.prepare(`SELECT * FROM day_note_attachments WHERE id = ?`).get(id);
    if (!item || item.kind !== 'audio') throw new Error('Recording unavailable');
    if (item.recording_state === 'complete') return metadata(item);
    if (!item.size_bytes) throw new Error('No audio has been captured yet');
    const data = recordingBytes(database, id, item.size_bytes);
    if (data.length !== item.size_bytes) throw new Error('Recording data is incomplete');
    database.prepare(`UPDATE day_note_attachments SET data = ?, recording_state = 'complete' WHERE id = ?`).run(data, id);
    database.prepare(`DELETE FROM day_note_audio_chunks WHERE attachment_id = ?`).run(id);
    return metadata(database.prepare(`SELECT * FROM day_note_attachments WHERE id = ?`).get(id));
  })();
}
function cancelEmptyRecording(id) {
  return db._db().prepare(`DELETE FROM day_note_attachments
    WHERE id = ? AND recording_state = 'recording' AND size_bytes = 0`).run(id).changes > 0;
}
function get(id) {
  const database = db._db();
  const item = database.prepare(`SELECT * FROM day_note_attachments WHERE id = ?`).get(id) || null;
  if (item?.recording_state === 'recording') item.data = recordingBytes(database, id, item.size_bytes);
  return item;
}
function getInfo(id) {
  return db._db().prepare(`SELECT id, date, name, mime, kind, size_bytes, recording_state, created_at
    FROM day_note_attachments WHERE id = ?`).get(id) || null;
}
function remove(id) {
  return db._db().prepare(`DELETE FROM day_note_attachments WHERE id = ?`).run(id).changes > 0;
}
module.exports = { MAX_BYTES, list, add, addFile, addRecording, beginRecording, appendRecording,
  finishRecording, cancelEmptyRecording, get, getInfo, remove, cleanName };
