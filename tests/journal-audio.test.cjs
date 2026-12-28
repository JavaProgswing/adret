const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

// journal-audio with the settings store stubbed; uses the bundled ffmpeg.
function load(settings = {}) {
  const p = require.resolve('../electron/services/db.cjs');
  require.cache[p] = { id: p, filename: p, loaded: true, exports: { getSetting: (k) => settings[k] ?? null } };
  const mod = require.resolve('../electron/services/journal-audio.cjs');
  delete require.cache[mod];
  return require(mod);
}

// A 6-second WebM/Opus clip without duration metadata, like MediaRecorder's.
function webmClip() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adret-audio-test-'));
  const file = path.join(dir, 'clip.webm');
  execFileSync(require('ffmpeg-static'), ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=6',
    '-f', 'lavfi', '-i', 'anoisesrc=d=6:a=0.02', '-filter_complex', 'amix=inputs=2', '-c:a', 'libopus', '-live', '1', file]);
  const bytes = fs.readFileSync(file);
  fs.rmSync(dir, { recursive: true, force: true });
  return bytes;
}

test('a WebM voice note becomes seekable MP3 with its duration', { timeout: 60_000 }, async () => {
  const audio = load();
  const out = await audio.encode(webmClip(), 'audio/webm');
  assert.equal(out.mime, 'audio/mpeg');
  assert.equal(out.enhanced, true);
  assert.ok(Math.abs(out.duration - 6) < 0.3, `duration ${out.duration}`);
  // Xing/Info header = the seek table players use to jump around.
  assert.ok(out.data.includes(Buffer.from('Xing')) || out.data.includes(Buffer.from('Info')));
});

test('clean-up can be turned off', { timeout: 60_000 }, async () => {
  const audio = load({ 'journal.audio.enhance': '0' });
  const out = await audio.encode(webmClip(), 'audio/webm');
  assert.equal(out.enhanced, false);
  assert.ok(out.duration > 5.5);
});
