const test = require('node:test');
const assert = require('node:assert/strict');
const { localRecap, splitText } = require('../electron/services/recall-local.cjs');

function fixture({ singleOnly = false, fail = false } = {}) {
  const seen = [], attempts = [], texts = [];
  return {
    seen, attempts, texts,
    api: {
      visionPrompt: (span, n, transcript, task) => `${span}: ${n} screens. ${task || ''}`,
      audioOnlyPrompt: (_span, text) => text,
      reviewTail: task => task ? `VERDICT for ${task}` : '',
      audioSystem: 'Summarize audio',
      analyzeImages: async request => {
        attempts.push(request);
        if (fail) return { ok: false, error: 'Model unavailable' };
        if (singleOnly && request.imagesBase64.length > 1) {
          return { ok: false, error: 'request (8449 tokens) exceeds the available context size (4096 tokens)' };
        }
        seen.push(...request.imagesBase64);
        return { ok: true, content: request.imagesBase64.join(', '), model: 'local-vision' };
      },
      chat: async request => {
        texts.push(request);
        return { ok: true, content: 'Combined activity summary', model: 'local-vision' };
      },
    },
  };
}

test('12 screenshots are all processed in order within small requests, then combined', async () => {
  const f = fixture();
  const frames = Array.from({ length: 12 }, (_, i) => `frame-${i}`);
  const result = await localRecap({ frames, transcript: '', span: '21:08-21:34', task: 'Study CN' }, f.api);
  assert.equal(result.ok, true);
  assert.equal(result.summary, 'Combined activity summary');
  assert.deepEqual(f.seen, frames);
  assert.equal(f.attempts.length, 6);
  for (const request of [...f.attempts, ...f.texts]) {
    assert.equal(request.numCtx, 4096);
    assert.equal(request.numPredict, 256);
  }
  assert.match(f.texts[0].user, /frame-0/);
  assert.match(f.texts[0].user, /frame-11/);
  assert.match(f.texts[0].user, /VERDICT for Study CN/);
});

test('context overflow retries smaller image batches without skipping screenshots', async () => {
  const f = fixture({ singleOnly: true });
  const frames = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  assert.equal((await localRecap({ frames, transcript: '', span: '' }, f.api)).ok, true);
  assert.deepEqual(f.seen, frames);
  assert.equal(f.attempts.length, 12); // four failed pairs plus eight singles
});

test('long Unicode transcripts are preserved across bounded text requests', async () => {
  const f = fixture();
  const transcript = 'Lecture 😀 हिंदी\n'.repeat(900);
  const result = await localRecap({ frames: [], transcript, span: '' }, f.api);
  assert.equal(result.ok, true);
  const parts = f.texts.filter(r => r.system === 'Summarize audio');
  assert.equal(parts.map(r => r.user.replace(/^Transcript part \d+\/\d+\. /, '')).join(''), transcript);
  assert.ok(parts.every(r => Buffer.byteLength(r.user, 'utf8') < 1700));
  assert.ok(splitText(transcript).every(t => !t.includes('\ufffd')));
});

test('non-context failures are returned without treating a partial recap as success', async () => {
  const f = fixture({ fail: true });
  const result = await localRecap({ frames: ['a', 'b'], transcript: '', span: '' }, f.api);
  assert.equal(result.ok, false);
  assert.equal(result.error, 'Model unavailable');
  assert.equal(f.attempts.length, 1);
  assert.equal(f.texts.length, 0);
});

test('cancelled recaps do not start further model requests', async () => {
  const f = fixture();
  const controller = new AbortController();
  controller.abort();
  const result = await localRecap({ frames: ['a'], transcript: '', span: '', signal: controller.signal }, f.api);
  assert.equal(result.ok, false);
  assert.match(result.error, /cancelled/);
  assert.equal(f.attempts.length, 0);
});
