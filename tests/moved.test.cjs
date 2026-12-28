const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const moved = require('../electron/moved.cjs');

const room = () => fs.mkdtempSync(path.join(os.tmpdir(), 'adret-moved-'));

test('an old folder moves once, over an empty new one, and never over one in use', () => {
  const dir = room(), from = path.join(dir, 'Old'), to = path.join(dir, 'New');
  assert.equal(moved.folder(from, to), to);
  fs.mkdirSync(from); fs.writeFileSync(path.join(from, 'a'), '1'); fs.mkdirSync(to);
  assert.equal(moved.folder(from, to), to);
  assert.equal(fs.readFileSync(path.join(to, 'a'), 'utf8'), '1');
  assert.ok(!fs.existsSync(from));
  fs.mkdirSync(from); fs.writeFileSync(path.join(from, 'a'), '2');
  moved.folder(from, to);
  assert.equal(fs.readFileSync(path.join(to, 'a'), 'utf8'), '1');
  assert.ok(fs.existsSync(from));
});

test('a folder that cannot be moved is used where it is', (t) => {
  const dir = room(), from = path.join(dir, 'Old');
  fs.mkdirSync(from);
  t.mock.method(fs, 'renameSync', () => { throw Error('EBUSY'); });
  t.mock.method(console, 'warn', () => {});
  assert.equal(moved.folder(from, path.join(dir, 'New')), from);
});

test('rows still in the write-ahead log survive the new file name, also after a stop halfway', () => {
  const dir = room(), old = path.join(dir, moved.OLD + '.sqlite'), live = room();
  const source = path.join(live, 'x.sqlite'), d = new DatabaseSync(source);
  d.exec('PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE t(a); INSERT INTO t VALUES (1),(2)');
  // Copied while open: the rows are only in the log, as after a crash.
  fs.copyFileSync(source, old); fs.copyFileSync(source + '-wal', path.join(dir, 'adret.sqlite-wal'));
  d.close();
  const now = moved.database(dir, 'adret');
  assert.equal(now, path.join(dir, 'adret.sqlite'));
  const again = new DatabaseSync(now);
  assert.equal(again.prepare('SELECT COUNT(*) n FROM t').get().n, 2);
  again.close();
  assert.equal(moved.database(dir, 'adret'), now);
});

test("the app's own rows take the new name, and people's words stay", () => {
  const c = new DatabaseSync(':memory:');
  c.exec(`CREATE TABLE activity_sessions(app,window_title);CREATE TABLE activity_buckets(app_name UNIQUE);CREATE TABLE tasks(title,tags);CREATE TABLE settings(key PRIMARY KEY,value)`);
  const old = moved.OLD, Old = old[0].toUpperCase() + old.slice(1);
  c.prepare('INSERT INTO activity_sessions VALUES (?,?),(?,?),(?,?)').run(Old, 'Today - ' + Old, Old, Old, 'Code', 'notes - ' + Old);
  c.prepare('INSERT INTO activity_buckets VALUES (?)').run(Old);
  c.prepare('INSERT INTO tasks VALUES (?,?)').run(`Finish ${Old} docs`, JSON.stringify([old + '-import', 'study']));
  c.prepare('INSERT INTO settings VALUES (?,1),(?,2)').run(old + '.plan.today', 'activity.overrides.' + old);
  const d = { prepare: (s) => c.prepare(s), transaction: (f) => f };
  moved.rows(d, 'Adret'); moved.rows(d, 'Adret');
  assert.deepEqual(c.prepare('SELECT window_title t FROM activity_sessions').all().map((r) => r.t), ['Today - Adret', 'Adret', 'notes - ' + Old]);
  assert.equal(c.prepare('SELECT app_name a FROM activity_buckets').get().a, 'Adret');
  assert.deepEqual({ ...c.prepare('SELECT * FROM tasks').get() }, { title: `Finish ${Old} docs`, tags: '["adret-import","study"]' });
  assert.deepEqual(c.prepare('SELECT key FROM settings ORDER BY key').all().map((r) => r.key), ['activity.overrides.adret', 'adret.plan.today']);
});

test('a setup file upgrades an installation made under the first name', () => {
  // The id Windows knows that installation by, worked out from the first app id.
  const { UUID } = require('builder-util-runtime');
  const pack = require('../package.json').build;
  assert.equal(pack.nsis.guid, UUID.v5(moved.OLD_ID, UUID.parse('50e065bc-3134-11e6-9bab-38c9862bdaf3')));
  assert.notEqual(pack.appId, moved.OLD_ID);
});
