const test = require('node:test');
const assert = require('node:assert/strict');
const { createJournalDrafts } = require('../electron/services/journal-drafts.cjs');

test('app switch saves latest draft and preserves moments added elsewhere', () => {
  const notes = { '2026-10-30': { body: 'Original\n\nPhone moment' } };
  const store = createJournalDrafts({
    getDayNote: date => notes[date],
    upsertDayNote: note => { notes[note.date] = note; },
  });
  store.stage(1, { date: '2026-10-30', body: 'First edit', base: 'Original', isPrivate: true });
  store.stage(1, { date: '2026-10-30', body: 'Latest edit', base: 'Original', isPrivate: true });
  assert.deepEqual(store.flush(), []);
  assert.equal(notes['2026-10-30'].body, 'Latest edit\n\nPhone moment');
  notes['2026-10-30'].body = 'Newer saved text';
  store.flush();
  assert.equal(notes['2026-10-30'].body, 'Newer saved text');
});

test('autosaved drafts are removed, failures retain the draft for retry', () => {
  let fail = true, writes = 0;
  const store = createJournalDrafts({
    getDayNote: () => null,
    upsertDayNote: () => { if (fail) throw new Error('disk full'); writes++; },
  });
  const draft = { date: '2023-01-02', body: 'Text', base: '' };
  store.stage(1, draft);
  assert.equal(store.flush().length, 1);
  fail = false;
  assert.deepEqual(store.flush(), []);
  assert.equal(writes, 1);
  store.stage(1, draft);
  store.saved(1, draft);
  store.flush();
  assert.equal(writes, 1);
});
