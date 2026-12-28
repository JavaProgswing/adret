const test = require('node:test');
const assert = require('node:assert/strict');

test('recall routing forwards image batches and context limits to the actual Ollama client', async t => {
  const paths = ['../electron/services/db.cjs', '../electron/services/ollama.cjs', '../electron/services/recall-model.cjs'].map(require.resolve);
  const cached = paths.map(p => require.cache[p]);
  const originalFetch = global.fetch;
  t.after(() => {
    global.fetch = originalFetch;
    paths.forEach((p, i) => { if (cached[i]) require.cache[p] = cached[i]; else delete require.cache[p]; });
  });
  require.cache[paths[0]] = { id: paths[0], filename: paths[0], loaded: true, exports: {
    getSetting: key => key === 'recall.model' ? 'local' : null,
  } };
  delete require.cache[paths[1]];
  delete require.cache[paths[2]];
  const requests = [];
  global.fetch = async (url, options) => {
    if (url.endsWith('/api/tags')) return { ok: true, json: async () => ({ models: [{ name: 'qwen2.5vl:3b' }] }) };
    assert.equal(url, 'http://127.0.0.1:11434/api/chat');
    const body = JSON.parse(options.body);
    requests.push({ ...body, signal: options.signal });
    if ((body.messages.at(-1).images?.length || 0) > 2) {
      return { ok: false, status: 400, text: async () => 'request (12585 tokens) exceeds the available context size (4096 tokens)' };
    }
    return { ok: true, json: async () => ({ message: { content: 'Reviewing lecture notes and documentation.' } }) };
  };
  const recall = require(paths[2]);
  const frames = Array.from({ length: 12 }, (_, i) => `screenshot-${i}`);
  const controller = new AbortController();
  const result = await recall.recap({ frames, span: '21:08-21:34', signal: controller.signal });
  assert.equal(result.ok, true);
  assert.equal(result.model, 'qwen2.5vl:3b');
  assert.deepEqual(requests.flatMap(r => r.messages.at(-1).images || []), frames);
  assert.ok(requests.length > 6); // includes the text reduction
  for (const request of requests) {
    assert.equal(request.options.num_ctx, 4096);
    assert.equal(request.options.num_predict, 256);
    assert.equal(request.signal, controller.signal);
  }
  requests.length = 0;
  await require(paths[1]).chat({ user: 'Ordinary chat' });
  assert.deepEqual(requests[0].options, { temperature: 0.4, num_ctx: 8192 });
});
