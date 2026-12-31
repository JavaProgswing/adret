import test from 'node:test';
import assert from 'node:assert/strict';
import { groupHue, hueOf, kindOf, skyAt } from '../src/lib/kinds.mjs';
import { clock } from '../src/lib/shortTime.mjs';

test('titles get the icon of their subject, sites before subjects', () => {
  assert.equal(kindOf('Codeforces Round 1144 (Div. 2)'), 'codeforces');
  assert.equal(kindOf('LeetCode Weekly Contest 534'), 'leetcode');
  assert.equal(kindOf('Finish Transformers in Practice'), 'net');
  assert.equal(kindOf('Sitting one', 'Backend and system design'), 'server');
  assert.equal(kindOf('Buy a gift', null), '');
});
test('the sky follows the clock', () => {
  const at = (h) => skyAt(new Date(2026, 0, 5, h, 0));
  assert.deepEqual([2, 6, 13, 18, 22].map((h) => at(h).phase), ['night', 'dawn', 'day', 'dusk', 'night']);
  for (let h = 0; h < 24; h++) assert.ok(at(h).way >= 0 && at(h).way <= 1, 'hour ' + h);
});
test('colours are steady', () => {
  assert.equal(hueOf('Asha'), hueOf('Asha'));
  assert.equal(groupHue('Work'), groupHue('productive'));
  assert.equal(groupHue('something new'), groupHue(null));
});

test('the real sunrise and sunset move the sky, unless the sun hardly sets', () => {
  const at = (h, m = 0) => new Date(2026, 5, 10, h, m), sun = { rise: +at(6, 30), set: +at(18) };
  assert.equal(skyAt(at(5, 30)).phase, 'dawn');
  assert.equal(skyAt(at(5, 30), sun).phase, 'night');
  assert.equal(skyAt(at(6, 30), sun).phase, 'dawn');
  assert.equal(skyAt(at(12), sun).phase, 'day');
  assert.equal(skyAt(at(18), sun).phase, 'dusk');
  assert.equal(skyAt(at(19), sun).phase, 'night');
  const polar = { rise: +at(0, 30), set: +at(23, 40) };
  assert.equal(skyAt(at(21), polar).phase, 'night');
  for (let h = 0; h < 24; h++) for (const s of [undefined, sun, polar]) { const { way } = skyAt(at(h), s); assert.ok(way >= 0 && way <= 1, h + ' ' + way); }
});
test('a place far away has its own clock and its own sky', () => {
  const noon = new Date('2026-06-01T12:00:00Z'), sun = { rise: '2026-05-31T19:26:00Z', set: '2026-06-01T09:27:00Z', offset: 9 * 3600 };
  assert.equal(clock(noon, sun.offset), '21:00');
  assert.equal(clock(sun.rise, sun.offset), '04:26');
  assert.equal(skyAt(noon, sun).phase, 'night');
  assert.equal(skyAt(new Date('2026-06-01T03:00:00Z'), sun).phase, 'day');
  assert.match(clock(noon), /^\d\d:\d\d$/);
  assert.equal(clock('2026-05-04T21:05:00'), '21:05');
  assert.equal(clock(undefined), '');
});
