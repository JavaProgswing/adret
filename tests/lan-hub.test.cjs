const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');

// The hub with every service it touches stubbed, served on an ephemeral port.
async function fixture() {
  const state = { settings: {}, tasks: new Map(), nextId: 1, events: [], journal: [], usage: [], notes: {}, config: { wakeTime: '07:00', sleepTime: '23:30' }, stops: 0 };
  const stub = (rel, exports) => {
    const p = require.resolve(path.join('..', 'electron', 'services', rel));
    require.cache[p] = { id: p, filename: p, loaded: true, exports };
  };
  const row = (id) => state.tasks.get(id);
  stub('db.cjs', {
    getSetting: (k) => state.settings[k] ?? null,
    setSetting: (k, v) => { state.settings[k] = v; },
    _db: () => ({ prepare: (sql) => ({
      get: (id) => (sql.includes('FROM tasks') ? row(id) : undefined),
      all: () => state.events.map((kind) => ({ kind })),
    }) }),
    createTask: (t) => { const r = { id: state.nextId++, title: t.title, deadline: t.deadline, completed: 0, priority: t.priority }; state.tasks.set(r.id, r); return r; },
    toggleTask: (id) => { row(id).completed = row(id).completed ? 0 : 1; },
    updateTask: (id, p) => Object.assign(row(id), { title: p.title, deadline: p.deadline }),
    deleteTask: (id) => state.tasks.delete(id),
    listTasks: () => [...state.tasks.values()],
    getDayNote: (d) => (state.notes[d] ? { body: state.notes[d], private: 1 } : null),
    upsertDayNote: ({ date, body }) => { state.notes[date] = body; },
  });
  stub('routine.cjs', {
    getConfig: () => ({ apiBase: '', ...state.config }),
    createPairingCode: async ({ apiBase, adminToken }) => { state.asked = [apiBase, adminToken]; return { ok: true, code: '654321' }; },
    saveConfig: (p) => Object.assign(state.config, p),
    weekWorkForSync: () => null,
    dayForSync: () => ({ study: [], contests: [] }),
    tasksPayload: () => [...state.tasks.values()].map((t) => ({ id: `desktop-task-${t.id}`, title: t.title, status: t.completed ? 'done' : 'open' })),
    logEvent: (kind) => state.events.push(kind),
    KEY_FOCUS_LAST: 'routine.focus.last',
  });
  stub('wellbeing.cjs', { writeMobileUsage: (rows) => { state.usage.push(...rows); return { byDate: new Map(), days: [] }; } });
  stub('journal-inbox.cjs', { importOnce: (e) => { state.journal.push(e); return true; } });
  state.focus = [];
  stub('focus-inbox.cjs', { importSession: (x) => { if (!x.minutes) return false; state.focus.push(x); return true; } });
  state.kept = [];
  stub('notes.cjs', { create: (n) => { const made = { id: state.kept.length + 1, ...n }; state.kept.push(made); return made; }, get: (id) => state.kept[id - 1] });
  stub('points.cjs', { snapshot: () => ({ total: 420, level: { level: 3 } }) });
  const modPath = require.resolve('../electron/services/lan-hub.cjs');
  delete require.cache[modPath];
  const hub = require(modPath);
  const server = http.createServer((q, s) => hub._handle(q, s));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  let token = null;
  const call = async (method, p, body, auth = true) => {
    const res = await fetch(base + p, {
      method,
      headers: { 'Content-Type': 'application/json', ...(auth && token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, json: await res.json() };
  };
  const link = async () => {
    const { code } = (await hub.newCode()).code;
    const r = await call('POST', '/pair', { code, device_name: 'Pixel' }, false);
    token = r.json.token;
    return r;
  };
  return { hub, state, call, link, close: () => { server.closeAllConnections(); server.close(); } };
}

test('links with a one-time code and rejects unlinked or wrong-code callers', async () => {
  const f = await fixture();
  assert.equal((await f.call('GET', '/health', null, false)).json.hub, true);
  assert.equal((await f.call('GET', '/tasks', null, false)).status, 401);
  await f.hub.newCode();
  assert.equal((await f.call('POST', '/pair', { code: '000000x' }, false)).status, 401);
  const r = await f.link();
  assert.equal(r.status, 200);
  assert.match(r.json.api_base, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal((await f.call('GET', '/me')).json.name, 'Pixel');
  // The code is single-use.
  assert.equal((await f.call('POST', '/pair', { code: '123456' }, false)).status, 410);
  f.close();
});

test('tasks, routine, events, journal, usage and focus stop reach the desktop', async () => {
  const f = await fixture();
  await f.link();
  const made = (await f.call('POST', '/tasks', { id: 'phone-1', title: 'Buy milk', status: 'open', source: 'mobile', payload: {} })).json;
  assert.equal(made.id, 'desktop-task-1');
  assert.equal(f.state.settings['cloudtask.map.phone-1'], '1');
  await f.call('POST', '/tasks', { id: 'desktop-task-1', title: 'Buy milk', status: 'done' });
  assert.equal(f.state.tasks.get(1).completed, 1);
  // Re-sending the phone's own id resolves to the same desktop task, not a copy.
  await f.call('POST', '/tasks', { id: 'phone-1', title: 'Buy milk', status: 'done' });
  assert.equal(f.state.tasks.size, 1);

  const r = (await f.call('PUT', '/routine/today', { wake_time: '06:15', payload: { editedAt: '2026-10-25T10:00:00Z' } })).json;
  assert.equal(r.wake_time, '06:15');
  assert.equal(f.state.settings['routine.mobileEditApplied'], '2026-10-25T10:00:00Z');

  await f.call('POST', '/events', { kind: 'wake_done' });
  await f.call('POST', '/events', { kind: 'wake_done' });
  assert.deepEqual(f.state.events, ['wake_done']);

  await f.call('POST', '/notes', { id: 'n1', date: '2026-10-25', title: 'Idea', body: 'ship it' });
  assert.deepEqual([f.state.kept[0].body, f.state.kept[0].folder], ['ship it\n', 'Phone']);

  assert.equal((await f.call('POST', '/journal/inbox', { id: 'j1', date: '2026-10-25', created_at: 'x', text: 'hi' })).status, 200);
  assert.equal(f.state.journal.length, 1);
  assert.deepEqual((await f.call('GET', '/journal/inbox?meta=1')).json, []);

  await f.call('POST', '/wellbeing', [{ date: '2026-10-25', package_name: 'com.x', minutes: 5 }]);
  assert.equal(f.state.usage.length, 1);

  f.state.settings['routine.focus.last'] = JSON.stringify({ active: true, ends_at: new Date(Date.now() + 60_000).toISOString() });
  assert.equal((await f.call('GET', '/focus')).json.active, true);
  f.hub._hooks({ onFocusStop: () => ({ ok: false, error: 'Used up' }) });
  const refused = await f.call('POST', '/focus/stop');
  assert.equal(refused.status, 409);
  assert.equal((await f.call('GET', '/focus')).json.active, true, 'a refused stop leaves the block running');
  f.hub._hooks({ onFocusStop: () => ({ ok: true }) });
  await f.call('POST', '/focus/stop');
  assert.equal((await f.call('GET', '/focus')).json.active, false);
  assert.equal((await f.call('POST', '/focus/sessions', { id: 'fs1', title: 'DBMS', started_at: 'x', ended_at: 'y', minutes: 25 })).status, 200);
  assert.equal((await f.call('POST', '/focus/sessions', { id: 'fs2', minutes: 0 })).status, 422);
  assert.equal(f.state.focus.length, 1);
  assert.equal((await f.call('GET', '/progress')).json.level.level, 3);
  await f.call('PUT', '/focus', { active: true, title: 'Phone focus', ends_at: new Date(Date.now() + 60_000).toISOString() });
  assert.equal((await f.call('GET', '/focus')).json.title, 'Phone focus');
  f.close();
});

test('the code names the real network first and joins the same server', async () => {
  const f = await fixture(), at = (address) => [{ family: 'IPv4', internal: false, address }];
  const found = f.hub.addresses({ 'VMware Network Adapter VMnet1': at('192.168.65.1'), Tailscale: at('100.64.0.2'), 'Wi-Fi': at('192.168.1.20'), 'vEthernet (WSL)': at('172.27.64.1') });
  assert.equal(found[0], '192.168.1.20');
  const P = f.hub.PORT, joins = { code: '654321', api_base: 'https://sync.example.com' };
  assert.equal(f.hub.link('123456', null, found), `adret:123456@192.168.1.20:${P},192.168.65.1:${P},172.27.64.1:${P}`);
  const long = f.hub.link('123456', { ...joins, api_base: 'https://a-longer-name.sync.example.com' }, found);
  assert.match(long, new RegExp(`^adret:123456@192\\.168\\.1\\.20:${P},.*#654321@https://a-longer-name\\.sync\\.example\\.com$`));
  const { qr } = await import('../src/lib/qr.mjs');
  assert.ok(qr(long).length);
  assert.equal(f.hub.link('123456', joins, []), 'adret:123456@,#654321@https://sync.example.com');
  assert.equal(f.hub.link('123456', null, []), null);

  assert.equal((await f.hub.newCode()).code.server, false);
  await f.link();
  assert.equal((await f.call('POST', '/server', {})).status, 404);
  Object.assign(f.state.config, { apiBase: 'https://sync.example.com/' }); f.state.settings['cloud.adminToken'] = 'secret';
  assert.equal((await f.hub.newCode()).code.server, true);
  const given = await f.call('POST', '/server', {});
  assert.deepEqual(given.json, joins);
  assert.doesNotMatch(JSON.stringify(given.json), /secret/);
  assert.equal((await f.call('POST', '/server', {}, false)).status, 401);
  f.close();
});
