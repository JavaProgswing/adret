import test from 'node:test';
import assert from 'node:assert/strict';
import { groupHue, hueOf, kindOf, skyAt } from '../src/lib/kinds.mjs';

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
