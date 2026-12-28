const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const relay = require('../electron/services/relay.cjs');
const { pair, agree, seal, unseal } = require('../electron/services/seal.cjs');

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
function pc(over = {}) {
  const calls = [];
  return { calls, list: [{ id: 'lan_1', hash: sha('token') }],
    byId(id) { return this.list.find((d) => d.id === id) || null; },
    join: (from) => ({ token: 'new', device: { id: 'lan_2' }, from }),
    run: async (path, body, device) => { calls.push([path, body, device.id]); return { ok: path }; },
    at: () => ['10.0.0.2:8788'], ...over };
}
/** The phone's half, as Relay.kt does it. */
async function phone(hub, { from = 'dev_1', lan, token = '' } = {}) {
  const mine = pair();
  const said = JSON.parse(await relay.answer({ from, box: JSON.stringify({ pub: mine.pub, lan }) }, hub));
  const key = agree(mine.privateKey, said.pub, said.known ? crypto.createHash('sha256').update(token).digest() : Buffer.alloc(0), 'adret relay');
  let n = 0;
  const send = async (path, body, num = ++n, who = from) => {
    const back = JSON.parse(await relay.answer({ from: who, box: JSON.stringify({ id: said.id, box: seal(key, { n: num, path, body }) }) }, hub));
    return back.box ? unseal(key, back.box) : back;
  };
  return { said, send };
}

test('a linked phone reaches the same routes, and only those meant for it', async () => {
  const hub = pc(), p = await phone(hub, { lan: 'lan_1', token: 'token' });
  assert.equal(p.said.known, true);
  const r = await p.send('/desk/notes/list', { q: 'a' });
  assert.deepEqual([r.status, r.data.ok, r.at], [200, '/desk/notes/list', ['10.0.0.2:8788']]);
  assert.deepEqual(hub.calls, [['/desk/notes/list', { q: 'a' }, 'lan_1']]);
  assert.equal((await p.send('/devices/lan_1')).status, 404);
  assert.equal(hub.calls.length, 1);
});

test('the wrong token, a repeated message or another sender gets nothing', async () => {
  const hub = pc(), wrong = await phone(hub, { lan: 'lan_1', token: 'guess' });
  assert.equal((await wrong.send('/desk/notes/list')).again, true);
  const p = await phone(hub, { lan: 'lan_1', token: 'token' });
  assert.equal((await p.send('/quick/read', {}, 5)).status, 200);
  assert.equal((await p.send('/quick/read', {}, 5)).status, 400);
  assert.equal((await p.send('/quick/read', {}, 6, 'dev_2')).again, true);
  assert.equal(hub.calls.length, 1);
});

test('a phone the server vouches for may join, and nothing else before that', async () => {
  const hub = pc(), p = await phone(hub);
  assert.equal(p.said.known, false);
  assert.equal((await p.send('/desk/notes/list')).status, 401);
  assert.deepEqual((await p.send('/join')).data, { token: 'new', device: { id: 'lan_2' }, from: 'dev_1' });
  const shut = await phone(pc({ join() { throw Object.assign(new Error('This phone was unlinked.'), { status: 403 }); } }));
  assert.equal((await shut.send('/join')).status, 403);
});

test('a phone unlinked on the PC loses its open session too', async () => {
  const hub = pc(), p = await phone(hub, { lan: 'lan_1', token: 'token' });
  hub.list = [];
  assert.equal((await p.send('/desk/notes/list')).status, 401);
});
