const test = require('node:test');
const assert = require('node:assert/strict');
const { localDate, slots, dueSlot } = require('../electron/services/journal-reminders.cjs');

test('journal prompts have stable daily times in separate daytime windows', () => {
  const date = '2026-10-24';
  const a = slots(date, 3, 'test-salt');
  assert.deepEqual(a, slots(date, 3, 'test-salt'));
  assert.equal(a.length, 3);
  assert.ok(a[0] >= 9 * 60 && a[0] < 12 * 60);
  assert.ok(a[1] >= 13 * 60 && a[1] < 16 * 60);
  assert.ok(a[2] >= 17 * 60 && a[2] < 20 * 60);
  assert.deepEqual(slots(date, 0, 'test-salt'), []);
});

test('journal reminders fire only near a slot and never twice', () => {
  const at = new Date(2026, 9, 24, 11, 30);
  assert.equal(localDate(at), '2026-10-24');
  assert.equal(dueSlot(at, [11 * 60 + 30, 17 * 60], []), 0);
  assert.equal(dueSlot(at, [11 * 60 + 30, 17 * 60], [0]), -1);
  at.setMinutes(41);
  assert.equal(dueSlot(at, [11 * 60 + 30], []), -1);
});
