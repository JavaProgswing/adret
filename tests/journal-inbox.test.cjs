const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

// Load journal-inbox with db, routine and journal-media stubbed out, and a fake
// cloud behind global fetch.
function fixture(items) {
  const state = { notes: {}, settings: {}, media: [], acked: [], calls: [] };
  const stub = (rel, exports) => {
    const p = require.resolve(path.join('..', 'electron', 'services', rel));
    require.cache[p] = { id: p, filename: p, loaded: true, exports };
  };
  const { appendMoment } = require('../electron/services/journal-stamps.cjs');
  stub('db.cjs', {
    getSetting: (k) => state.settings[k] ?? null,
    setSetting: (k, v) => { state.settings[k] = v; },
    appendDayNoteMoment: (date, text, { label, now }) => {
      state.notes[date] = appendMoment(state.notes[date] || '', text, { label, now });
    },
    getDayNote: (date) => (state.notes[date] != null ? { body: state.notes[date], private: 1 } : null),
    upsertDayNote: ({ date, body }) => { state.notes[date] = body; },
  });
  stub('recall-audio.cjs', {
    transcribe: () => new Promise((r) => setTimeout(() => r({ ok: true, text: ' kal ka din\n theek tha ' }), 20)),
  });
  stub('routine.cjs', { getConfig: () => ({ apiBase: 'https://cloud.test/', deviceToken: 'tok' }) });
  stub('journal-media.cjs', { add: (date, f) => { state.media.push({ date, ...f }); return { id: 'att-' + state.media.length }; } });
  stub('journal-audio.cjs', { enqueue: () => {} });
  global.fetch = async (url, opts = {}) => {
    state.calls.push(`${opts.method} ${url}`);
    if (url.endsWith('/journal/inbox/ack')) {
      const ids = JSON.parse(opts.body).ids;
      state.acked.push(...ids);
      items = items.filter((i) => !ids.includes(i.id));
      return { ok: true, json: async () => ({ ok: true }) };
    }
    return { ok: true, json: async () => items };
  };
  const modPath = require.resolve('../electron/services/journal-inbox.cjs');
  delete require.cache[modPath];
  return { inbox: require(modPath), state };
}

test('imports phone entries as stamped moments with voice notes, then acks', async () => {
  const { inbox, state } = fixture([
    { id: 'a1', date: '2026-10-25', created_at: '2026-10-25T21:30:00+05:30', text: 'Long day', mood: 4 },
    { id: 'a2', date: '2026-10-25', created_at: '2026-10-25T22:05:00+05:30', text: '', mood: null,
      audio_b64: Buffer.from('m4a-bytes').toString('base64'), audio_mime: 'audio/mp4', audio_seconds: 75 },
  ]);
  const r = await inbox.pull();
  assert.deepEqual(r, { ok: true, imported: 2 });
  const body = state.notes['2026-10-25'];
  assert.match(body, /#### \d{2}:\d{2} · Phone · mood: Good\nLong day/);
  assert.match(body, /· Phone\n🎙 Voice note \(1:15\) attached/);
  assert.equal(state.media.length, 1);
  assert.equal(state.media[0].kind, 'audio');
  assert.equal(state.media[0].bytes.toString(), 'm4a-bytes');
  // The voice note sits at its recording time on the timeline, not the import time.
  assert.equal(state.media[0].createdAt.toISOString(), '2026-10-25T16:35:00.000Z');
  assert.deepEqual(state.acked, ['a1', 'a2']);
  // The background transcription replaces the placeholder under that entry.
  await new Promise((r) => setTimeout(r, 50));
  assert.match(state.notes['2026-10-25'], /· Phone\n🎙 Voice note \(1:15\)\n> kal ka din theek tha/);
  assert.ok(state.calls.every((c) => c.includes('https://cloud.test/journal/')));
});

test('an entry seen before (lost ack) is acked again but not re-imported', async () => {
  const { inbox, state } = fixture([{ id: 'b1', date: '2026-10-25', created_at: '2026-10-25T09:00:00Z', text: 'once' }]);
  state.settings['journal.inbox.seen'] = JSON.stringify(['b1']);
  await inbox.pull();
  assert.equal(state.notes['2026-10-25'], undefined);
  assert.deepEqual(state.acked, ['b1']);
});
