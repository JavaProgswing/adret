// Check a staged desktop build and write the updater's SHA-256 manifest.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const asar = require('@electron/asar');
const root = path.resolve(__dirname, '..');
const version = require('../package.json').version;
const {NAME} = require('../electron/brand.cjs');
const target = path.resolve(root, process.argv[2] || `release/${version}/win-unpacked`);
assert.ok(target.startsWith(root + path.sep), 'Build must stay inside the project');
if (process.platform === 'win32') {
  const {execFileSync} = require('node:child_process');
  const info = execFileSync('powershell.exe', [
    '-NoLogo','-NoProfile','-NonInteractive','-Command',
    "$ErrorActionPreference='Stop'; (Get-Item -LiteralPath $env:ADRET_BUILD_EXE).VersionInfo | Select-Object ProductName,ProductVersion,FileVersion | ConvertTo-Json -Compress",
  ], {encoding:'utf8',windowsHide:true,env:{...process.env,ADRET_BUILD_EXE:path.join(target,NAME+'.exe')}});
  const exe = JSON.parse(info);
  assert.equal(exe.ProductName,NAME,'Missing or invalid Windows product name');
  assert.equal(exe.ProductVersion,version,'Missing or invalid Windows product version');
  assert.equal(exe.FileVersion,version,'Missing or invalid executable file version');
}
const archive = path.join(target, 'resources/app.asar');
assert.equal(JSON.parse(asar.extractFile(archive, 'package.json')).version, version);
for (const name of ['electron/main.cjs','electron/brand.cjs','electron/moved.cjs','electron/preload.cjs','electron/services/adb.cjs','electron/services/lens.cjs','electron/services/lens/wireless.cjs','electron/services/lens/core.cjs','electron/services/lens/ocr.cjs','electron/services/lens/phone.cjs','electron/services/lens/markers.cjs','electron/services/lens/retrieve.cjs','electron/services/lens/arithmetic.cjs','electron/services/lens/exact.cjs','electron/services/lens/layout.cjs','electron/services/lens/digits.cjs','electron/services/lens/flash.cjs','electron/services/ollama.cjs','electron/services/gemini.cjs','electron/lens/preload.cjs','electron/lens/lens.html','electron/lens/lens.js','electron/services/accountability.cjs','electron/services/coaching.cjs','electron/services/patterns.cjs','electron/services/nightly.cjs','electron/services/activity.cjs','electron/services/notifier.cjs','electron/services/desktop-alert.cjs','electron/services/commit-summary.cjs','electron/services/reminders.cjs','electron/services/assistant.cjs','electron/services/assistant-actions.cjs','electron/services/assistant-recap.cjs','electron/services/timetable.cjs','electron/services/chat-history.cjs','electron/services/cp.cjs','electron/services/attention.cjs','electron/services/activityTracker.cjs','electron/services/foregroundProbe.cjs','electron/services/notes-vault.cjs','electron/services/focus-assist.cjs','electron/services/session-log.cjs','electron/services/db.cjs','electron/services/practice.cjs','electron/services/practice-catalog.cjs','electron/services/overlay-visibility.cjs','electron/services/wrapped.cjs','electron/services/routine.cjs','electron/services/wellbeing.cjs','electron/services/workspace.cjs','dist/index.html','electron/services/workspace-reflection.cjs']) {
  assert.deepEqual(asar.extractFile(archive, path.normalize(name)), fs.readFileSync(path.join(root, name)), `Staged source mismatch: ${name}`);
}
for (const filename of fs.readdirSync(path.join(root, 'dist/assets'))) {
  assert.deepEqual(asar.extractFile(archive, path.join('dist','assets',filename)), fs.readFileSync(path.join(root, 'dist/assets', filename)), `Staged renderer mismatch: ${filename}`);
}
const files = [];
function walk(folder) {
  for (const item of fs.readdirSync(folder, {withFileTypes:true})) {
    const filename = path.join(folder, item.name);
    assert.equal(item.isSymbolicLink(), false, 'Links are not permitted in builds');
    if (item.isDirectory()) walk(filename);
    else if (item.isFile() && filename !== path.join(target,'install-manifest.json')) files.push({path:path.relative(target,filename).split(path.sep).join('/'),size:fs.statSync(filename).size,sha256:crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex').toUpperCase()});
  }
}
walk(target);
fs.writeFileSync(path.join(target, 'install-manifest.json'), JSON.stringify({version,createdAt:new Date().toISOString(),files},null,2));
console.log(JSON.stringify({ok:true,version,files:files.length,target}));
