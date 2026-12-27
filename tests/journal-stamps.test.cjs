const test = require('node:test');
const assert = require('node:assert/strict');
const { stampLine, appendMoment, parseMoments, mergeAppended } = require('../electron/services/journal-stamps.cjs');

const at = (h, m) => new Date(2026, 9, 25, h, m);

test('stampLine pads hours and minutes and adds an optional label', () => {
  assert.equal(stampLine(at(9, 5)), '#### 09:05');
  assert.equal(stampLine(at(21, 40), 'Voice note'), '#### 21:40 · Voice note');
});

test('appendMoment keeps existing text and separates moments', () => {
  const first = appendMoment('', 'woke up late', { now: at(8, 0) });
  assert.equal(first, '#### 08:00\nwoke up late\n');
  const second = appendMoment(first, 'NPTEL mock done', { now: at(13, 30) });
  assert.equal(second, '#### 08:00\nwoke up late\n\n#### 13:30\nNPTEL mock done\n');
});

test('parseMoments reads stamps, labels and the first line under each', () => {
  const body = 'free intro\n\n#### 08:00\nwoke up\n\n#### 13:30 · Voice note\n\n(3m)\n#### 99:00\nbad';
  const moments = parseMoments(body);
  assert.deepEqual(moments.map((m) => [m.time, m.label, m.preview]), [
    ['08:00', '', 'woke up'],
    ['13:30', 'Voice note', '(3m)'],
  ]);
  assert.equal(moments[0].line, 2);
});

test('mergeAppended keeps a moment added while the editor was open', () => {
  const base = 'morning thoughts\n';
  const stored = appendMoment(base, 'captured while locked', { now: at(15, 0) });
  assert.equal(mergeAppended(stored, base, 'morning thoughts, edited'),
    'morning thoughts, edited\n\n#### 15:00\ncaptured while locked\n');
});

test('mergeAppended leaves ordinary saves alone', () => {
  assert.equal(mergeAppended('A', 'A', 'AB'), null);          // nothing new on disk
  assert.equal(mergeAppended('A B', 'A B', 'A'), null);       // user deleted text
  assert.equal(mergeAppended('other', 'A', 'AB'), null);      // diverged: last write wins
  assert.equal(mergeAppended('x', undefined, 'y'), null);     // old clients send no base
});
test('lines written on the phone while the desktop had an unsaved edit are kept', () => {
  const { keepBoth } = require('../electron/services/journal-stamps.cjs');
  const base = 'Morning\n\n- lab report\n';
  assert.equal(keepBoth('Good morning\n\n- lab report\n- call home\n', base, 'Morning\n\n- lab report\n- gym\n'), 'Morning\n\n- lab report\n- gym\n\nGood morning\n- call home\n');
  assert.equal(keepBoth(base, base, 'New'), null);
  assert.equal(keepBoth('Morning\n', base, 'New'), null);
});
