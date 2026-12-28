const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { create } = require('../electron/services/app-icons.cjs');

test('app icons are found once, kept, and looked for again only after a while', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'adret-icons-'));
  let looks = 0, time = 0;
  const icons = create({ folder, now: () => time, draw: (file) => Buffer.from(file), find: async () => { looks++; return { code: 'C:\\code.exe' }; } });
  assert.deepEqual(Object.keys(await icons.get(['Code.exe', 'gone', '../x', ''])), ['code']);
  await icons.get(['code', 'gone']);
  assert.equal(looks, 1);
  time += 7 * 3600 * 1000;
  assert.match((await icons.get(['code', 'gone'])).code, /^data:image\/png;base64,/);
  assert.equal(looks, 2);
  assert.deepEqual(fs.readdirSync(folder), ['code.png']);
  assert.deepEqual(await icons.get(null), {});
  fs.rmSync(folder, { recursive: true });
});
