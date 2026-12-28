// The icons of the programs Adret tracks. The tracker only keeps process names, so
// the file behind a name is looked up once and its icon is kept as a small PNG.
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const LOOK_AGAIN = 6 * 60 * 60 * 1000;
const key = (name) => String(name || '').trim().toLowerCase().replace(/\.exe$/, '');
const fileName = (name) => key(name).replace(/[^a-z0-9._-]/g, '_') + '.png';

// Running programs first, then Start menu shortcuts and registered programs.
const FIND = `
$ErrorActionPreference = 'SilentlyContinue'
$found = @{}
function Add-Program($file) {
  if ($file -and $file -match '\\.exe$' -and (Test-Path -LiteralPath $file)) {
    $name = [IO.Path]::GetFileNameWithoutExtension($file).ToLower()
    if (-not $found.ContainsKey($name)) { $found[$name] = $file }
  }
}
Get-Process | Where-Object Path | ForEach-Object { Add-Program $_.Path }
$shell = New-Object -ComObject WScript.Shell
foreach ($folder in "$env:ProgramData\\Microsoft\\Windows\\Start Menu", "$env:APPDATA\\Microsoft\\Windows\\Start Menu") {
  Get-ChildItem -LiteralPath $folder -Recurse -Filter *.lnk | ForEach-Object { Add-Program $shell.CreateShortcut($_.FullName).TargetPath }
}
foreach ($root in 'HKLM:', 'HKCU:') {
  Get-ChildItem "$root\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths" | ForEach-Object { Add-Program ([string]$_.GetValue('')).Trim('"') }
}
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$found | ConvertTo-Json -Compress
`;

function findPrograms() {
  if (process.platform !== 'win32') return Promise.resolve({});
  return new Promise((resolve) => {
    execFile('powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', Buffer.from(FIND, 'utf16le').toString('base64')],
      { windowsHide: true, timeout: 20000, maxBuffer: 4 * 1024 * 1024 },
      (err, out) => { try { resolve(err ? {} : JSON.parse(String(out).trim() || '{}')); } catch { resolve({}); } });
  });
}

/** Store apps keep their picture beside the program, named in the package manifest. */
function storePicture(file) {
  const root = /^.*\\WindowsApps\\[^\\]+/i.exec(file)?.[0];
  if (!root) return null;
  try {
    const logo = /Square44x44Logo="([^"]+)"/.exec(fs.readFileSync(path.join(root, 'AppxManifest.xml'), 'utf8'))?.[1];
    const { dir, name } = path.parse(path.join(root, logo));
    const rank = (f) => (/targetsize-(48|64)/.test(f) ? 4 : /targetsize-(96|256)/.test(f) ? 3 : /scale-200/.test(f) ? 2 : 1) + (/unplated/.test(f) && !/light/.test(f) ? .5 : 0) - (/contrast/.test(f) ? 5 : 0);
    const best = fs.readdirSync(dir).filter((f) => f.toLowerCase().startsWith(name.toLowerCase() + '.') && f.endsWith('.png')).sort((a, b) => rank(b) - rank(a))[0];
    return best ? fs.readFileSync(path.join(dir, best)) : null;
  } catch { return null; }
}

/** `draw(file)` turns a program into PNG bytes, or nothing. */
function create({ folder, draw, find = findPrograms, now = Date.now }) {
  const tried = new Map(); // names without an icon, and when they were last looked for
  let looking = null;
  const read = (name) => { try { return fs.readFileSync(path.join(folder, fileName(name))); } catch { return null; } };

  async function look(names) {
    for (const name of names) tried.set(name, now());
    const programs = await find();
    fs.mkdirSync(folder, { recursive: true });
    for (const name of names) {
      const png = programs[name] && (storePicture(programs[name]) || await Promise.resolve(draw(programs[name])).catch(() => null));
      if (png?.length) fs.writeFileSync(path.join(folder, fileName(name)), png);
    }
  }

  /** Icons as data URLs, by the names given. Names without one are left out. */
  async function get(names) {
    const wanted = [...new Set((Array.isArray(names) ? names : []).map(key).filter(Boolean))].slice(0, 200);
    if (looking) await looking;
    const missing = wanted.filter((n) => !read(n) && now() - (tried.get(n) ?? -Infinity) > LOOK_AGAIN);
    if (missing.length) {
      looking = look(missing).catch(() => {}).finally(() => { looking = null; });
      await looking;
    }
    return Object.fromEntries(wanted.map((n) => [n, read(n)]).filter(([, png]) => png)
      .map(([n, png]) => [n, 'data:image/png;base64,' + png.toString('base64')]));
  }
  return { get };
}

/** Reads icons through Electron. The blank picture Windows gives programs without one does not count. */
function fromSystem(app) {
  let blank;
  const png = async (file) => (await app.getFileIcon(file, { size: 'large' })).toPNG();
  return create({
    folder: path.join(app.getPath('userData'), 'app-icons'),
    draw: async (file) => {
      blank ??= await png('C:\\nothing-here.exe').catch(() => Buffer.alloc(0));
      const icon = await png(file);
      return icon.equals(blank) ? null : icon;
    },
  });
}

module.exports = { create, fromSystem, key };
