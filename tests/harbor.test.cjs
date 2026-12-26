const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { DatabaseSync } = require('node:sqlite');

// Harbor over an in-memory DB with the app schema; ollama stubbed per test.
function fixture({ ollama } = {}) {
  const connection = new DatabaseSync(':memory:');
  connection.exec(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
  const settings = {};
  const database = {
    exec: (sql) => connection.exec(sql),
    prepare(sql) {
      const st = connection.prepare(sql);
      return { run: (...a) => st.run(...a), get: (...a) => st.get(...a), all: (...a) => st.all(...a) };
    },
    transaction(fn) {
      return (...args) => {
        connection.exec('BEGIN');
        try { const r = fn(...args); connection.exec('COMMIT'); return r; }
        catch (e) { connection.exec('ROLLBACK'); throw e; }
      };
    },
  };
  const stub = (rel, exports) => {
    const p = require.resolve(path.join('..', 'electron', 'services', rel));
    require.cache[p] = { id: p, filename: p, loaded: true, exports };
  };
  stub('db.cjs', { _db: () => database, getSetting: (k) => settings[k] ?? null, setSetting: (k, v) => { settings[k] = v; } });
  stub('ollama.cjs', {
    chatStream: ollama || (async () => ({ ok: true, content: 'ok' })),
    listModels: async () => ({ ok: true, models: ['gpt-oss:120b-cloud', 'nomic-embed-text:latest', 'qwen3:4b-instruct-2507-q4_K_M'] }),
  });
  for (const m of ['harbor/ingest.cjs', 'harbor/store.cjs', 'harbor/companion.cjs']) {
    delete require.cache[require.resolve(path.join('..', 'electron', 'services', m))];
  }
  return {
    connection, settings,
    ingest: require('../electron/services/harbor/ingest.cjs'),
    store: require('../electron/services/harbor/store.cjs'),
    companion: require('../electron/services/harbor/companion.cjs'),
  };
}

const ANDROID = [
  '23/10/26, 9:12 pm - Messages and calls are end-to-end encrypted.',
  '23/10/26, 9:13 pm - Mummy: Good night beta, take care ❤️',
  '23/10/26, 9:14 pm - Ada: night maa',
  '24/10/26, 8:02 am - Mummy: My OTP is 482913 dont share',
  '24/10/26, 8:05 am - Rohan: exam went badly, I failed the DBMS quiz',
  'and I am stressed',
  '24/10/26, 8:06 am - Mummy: <Media omitted>',
].join('\n');

test('WhatsApp exports parse (Android + iOS), drop secrets and media, keep multi-line', () => {
  const { ingest } = fixture();
  const { messages } = ingest.parseWhatsApp(Buffer.from(ANDROID), 'WhatsApp Chat with Mummy.txt');
  assert.equal(messages.length, 3);
  assert.equal(messages[0].who, 'Mummy');
  assert.match(messages[2].text, /stressed$/);
  assert.ok(!messages.some((m) => /482913/.test(m.text)));
  const ios = ingest.parseWhatsApp(Buffer.from('[23/10/26, 9:13:05 PM] Mummy: proud of you!'), 'chat.txt');
  assert.equal(ios.messages[0].who, 'Mummy');
  assert.equal(new Date(ios.messages[0].at).getHours(), 21);
});

test('WhatsApp ZIP exports are read', () => {
  const { ingest } = fixture();
  // A one-file ZIP (deflate) built by hand.
  const data = Buffer.from(ANDROID);
  const comp = zlib.deflateRawSync(data);
  const name = Buffer.from('WhatsApp Chat with Mummy.txt');
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8);
  local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10);
  central.writeUInt32LE(comp.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(name.length, 28);
  central.writeUInt32LE(0, 42);
  const cdOffset = 30 + name.length + comp.length;
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
  end.writeUInt32LE(46 + name.length, 12); end.writeUInt32LE(cdOffset, 16);
  const zip = Buffer.concat([local, name, comp, central, name, end]);
  const { chatName, messages } = ingest.parseWhatsApp(zip, 'x.zip');
  assert.equal(chatName, 'Mummy');
  assert.equal(messages.length, 3);
});

test('ChatGPT exports keep only your own messages', () => {
  const { ingest } = fixture();
  const conv = [{ title: 'Feeling low', create_time: 1790000000, mapping: {
    a: { message: { author: { role: 'user' }, create_time: 1790000000, content: { parts: ['I cannot focus and I feel alone lately'] } } },
    b: { message: { author: { role: 'assistant' }, content: { parts: ['That sounds hard.'] } } },
  } }];
  const items = ingest.parseChatGPT(Buffer.from(JSON.stringify(conv)));
  assert.equal(items.length, 1);
  assert.equal(items[0].title, 'Feeling low');
});

test('search, kind words and people come from the index; your own lines never count as warmth', () => {
  const { ingest, store } = fixture();
  const { messages } = ingest.parseWhatsApp(Buffer.from(ANDROID), 'Mummy.txt');
  store.setSelfNames(['Ada']);
  store.addSource('whatsapp', 'Mummy', messages);
  assert.equal(store.search('failed exam stressed')[0].who, 'Rohan');
  const anchors = store.anchors();
  assert.equal(anchors[0].who, 'Mummy');
  assert.ok(!anchors.some((a) => a.who === 'Ada'));
  store.setCalls([{ name: 'Mummy', calls: 9, minutes: 120, last: '2026-11-20' }]);
  assert.equal(store.people()[0].name, 'Mummy');
  store.setMuted('Mummy', true);
  assert.equal(store.anchors().length, 0);
  const src = store.sources()[0];
  store.removeSource(src.id);
  assert.equal(store.search('stressed').length, 0);
});

test('crisis language is caught (English and Hinglish), ordinary sadness is not', () => {
  const { companion } = fixture();
  for (const s of ['i want to die', 'I dont want to live anymore', 'sab khatam kar du', 'mar jaunga main', 'thinking about suicide']) {
    assert.ok(companion.isCrisis(s), s);
  }
  for (const s of ['I feel so low today', 'this exam is killing me lol', 'I miss her']) {
    assert.ok(!companion.isCrisis(s), s);
  }
});

test('the prompt grounds in real records, cites them, and adds safety on crisis', async () => {
  let seen = null;
  const { ingest, store, companion } = fixture({ ollama: async (o) => { seen = o; return { ok: true, content: 'here', model: 'm' }; } });
  store.addSource('whatsapp', 'Mummy', ingest.parseWhatsApp(Buffer.from(ANDROID), 'Mummy.txt').messages);
  const r = await companion.reply([{ role: 'user', content: 'I failed again and want to die' }]);
  assert.equal(r.crisis, true);
  assert.equal(r.helplines[0].number, '14416');
  assert.match(seen.system, /SAFETY/);
  assert.match(seen.system, /\[1\]/);
  assert.match(seen.system, /never claim to be, or speak as, any real person/i);
});

test('without the model, a low moment still gets helplines or a real kind word', async () => {
  const { ingest, store, companion } = fixture({ ollama: async () => ({ ok: false, error: 'offline' }) });
  store.addSource('whatsapp', 'Mummy', ingest.parseWhatsApp(Buffer.from(ANDROID), 'Mummy.txt').messages);
  const calm = await companion.reply([{ role: 'user', content: 'rough day' }]);
  assert.match(calm.content, /Mummy once told you/);
  const crisis = await companion.reply([{ role: 'user', content: 'i want to end my life' }]);
  assert.match(crisis.content, /14416/);
});

test('Harbor only ever uses a model on this PC, never an Ollama cloud model', async () => {
  let used = null;
  const { companion } = fixture({ ollama: async (o) => { used = o.model; return { ok: true, content: 'hi' }; } });
  await companion.reply([{ role: 'user', content: 'hello' }]);
  assert.equal(used, 'qwen3:4b-instruct-2507-q4_K_M');
  assert.equal(await companion.localModel('gpt-oss:120b-cloud'), 'qwen3:4b-instruct-2507-q4_K_M');
});

test('invented memories are removed; real cited ones stay', () => {
  const { companion } = fixture();
  const raw = 'That sounds heavy. I remember that rainy afternoon at the coffee shop [n]. Mummy told you "good night beta" [1]. You told me about the exam [2]. Breathe slowly.';
  const out = companion.sanitize(raw, 1);
  assert.doesNotMatch(out, /rainy|coffee|exam|\[n\]|\[2\]/);
  assert.match(out, /That sounds heavy\./);
  assert.match(out, /good night beta" \[1\]/);
  assert.match(out, /Breathe slowly\./);
});

test('Echo exports bring in memories and the intro, with relationship entries labelled', () => {
  const { ingest, store } = fixture();
  const exp = { type: 'echo_export', profile: { display_name: 'Sam', about: 'Student', hopes: 'sleep better' },
    memories: [
      { title: 'First hackathon win', text: 'We won the hackathon and I felt proud', date: '2025-03-02', kind: 'personal' },
      { title: 'Us', text: 'Long calls every night', date: '', kind: 'relationship' },
      { title: 'empty', text: ' ', kind: 'personal' },
    ] };
  const { items, displayName } = ingest.parseEcho(Buffer.from(JSON.stringify(exp)));
  assert.equal(displayName, 'Sam');
  assert.equal(items.length, 3);
  assert.equal(items[2].who, 'relationship');
  store.addSource('echo', 'Echo memories', items);
  assert.equal(store.search('hackathon proud')[0].title, 'First hackathon win');
  assert.throws(() => ingest.parseEcho(Buffer.from('{"x":1}')), /Not an Echo export/);
});
