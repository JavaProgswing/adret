const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

function mediaFixture() {
  const connection = new DatabaseSync(':memory:');
  connection.exec('PRAGMA foreign_keys = ON');
  connection.exec(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
  const row = (value) => {
    if (!value) return value;
    return Object.fromEntries(Object.entries(value).map(([key, data]) =>
      [key, data instanceof Uint8Array ? Buffer.from(data) : data]));
  };
  const database = {
    prepare(sql) {
      const statement = connection.prepare(sql);
      return {
        run: (...args) => statement.run(...args),
        get: (...args) => row(statement.get(...args)),
        all: (...args) => statement.all(...args).map(row),
      };
    },
    transaction(fn) {
      return (...args) => {
        connection.exec('BEGIN');
        try { const result = fn(...args); connection.exec('COMMIT'); return result; }
        catch (error) { connection.exec('ROLLBACK'); throw error; }
      };
    },
  };
  const dbPath = require.resolve('../electron/services/db.cjs');
  const mediaPath = require.resolve('../electron/services/journal-media.cjs');
  const originalDb = require.cache[dbPath];
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { _db: () => database } };
  delete require.cache[mediaPath];
  const media = require(mediaPath);
  return { media, connection, close() {
    delete require.cache[mediaPath];
    if (originalDb) require.cache[dbPath] = originalDb;
    else delete require.cache[dbPath];
    connection.close();
  } };
}

test('recording pieces survive until finalization and stay attached to the day', () => {
  const fixture = mediaFixture();
  try {
    const { media, connection } = fixture;
    const item = media.beginRecording('2026-10-24', 'audio/webm;codecs=opus');
    assert.equal(item.recording_state, 'recording');
    media.appendRecording(item.id, 0, Buffer.from('part one'));
    media.appendRecording(item.id, 1, Buffer.from('part two'));
    media.appendRecording(item.id, 1, Buffer.from('part two')); // safe IPC retry
    assert.equal(media.get(item.id).data.toString(), 'part onepart two');
    assert.equal(media.list('2026-10-24')[0].size_bytes, 16);
    assert.equal(connection.prepare('SELECT COUNT(*) AS n FROM day_note_audio_chunks').get().n, 2);

    const finished = media.finishRecording(item.id);
    assert.equal(finished.recording_state, 'complete');
    assert.equal(media.get(item.id).data.toString(), 'part onepart two');
    assert.equal(connection.prepare('SELECT COUNT(*) AS n FROM day_note_audio_chunks').get().n, 0);
    connection.prepare('DELETE FROM day_notes WHERE date = ?').run('2026-10-24');
    assert.equal(media.get(item.id), null);
  } finally { fixture.close(); }
});

test('an interrupted recording keeps its saved pieces and enforces ordering', () => {
  const fixture = mediaFixture();
  try {
    const { media } = fixture;
    const item = media.beginRecording('2026-10-24', 'audio/webm');
    assert.throws(() => media.appendRecording(item.id, 1, Buffer.from('late')), /out of order/);
    media.appendRecording(item.id, 0, Buffer.from('saved'));
    assert.equal(media.list('2026-10-24')[0].recording_state, 'recording');
    assert.equal(media.get(item.id).data.toString(), 'saved');
    assert.throws(() => media.appendRecording(item.id, 0, Buffer.from('changed')), /changed/);
    assert.equal(media.finishRecording(item.id).size_bytes, 5);
  } finally { fixture.close(); }
});
