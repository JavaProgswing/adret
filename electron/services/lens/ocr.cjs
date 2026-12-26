// Answer Lens - on-device OCR through Windows' built-in engine. One hidden
// PowerShell stays alive while the lens runs: a base64 image per line goes in,
// a JSON line of word boxes comes out. Nothing is written to disk.
const { spawn } = require("node:child_process");
const readline = require("node:readline");

const SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[void][Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
[void][Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]
[void][Windows.Graphics.Imaging.SoftwareBitmap, Windows.Foundation, ContentType = WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' } | Select-Object -First 1
function Wait-Op($op, $type) { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); [void]$t.Wait(15000); $t.Result }
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if (-not $engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage((New-Object Windows.Globalization.Language 'en-US')) }
$in = New-Object System.IO.StreamReader ([Console]::OpenStandardInput()), ([Text.Encoding]::ASCII), $false, 65536
while ($null -ne ($line = $in.ReadLine())) {
  try {
    if (-not $engine) { throw 'No Windows OCR language is installed' }
    $ms = New-Object System.IO.MemoryStream (,[Convert]::FromBase64String($line))
    $ras = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($ms)
    $dec = Wait-Op ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($ras)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bmp = Wait-Op ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $res = Wait-Op ($engine.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
    $lines = New-Object System.Collections.ArrayList
    foreach ($l in $res.Lines) {
      $ws = New-Object System.Collections.ArrayList
      foreach ($w in $l.Words) { $r = $w.BoundingRect; [void]$ws.Add(@{ x = [int]$r.X; y = [int]$r.Y; w = [int]$r.Width; h = [int]$r.Height; t = $w.Text }) }
      [void]$lines.Add($ws.ToArray())
    }
    $bmp.Dispose(); $ms.Dispose()
    $out = ConvertTo-Json -InputObject @{ lines = $lines.ToArray() } -Compress -Depth 5
  } catch { $out = ConvertTo-Json -InputObject @{ error = "$($_.Exception.GetBaseException().Message)" } -Compress }
  [Console]::Out.WriteLine($out); [Console]::Out.Flush()
}`;

let child = null, waiting = null, tail = Promise.resolve(), session = 0;

function start() {
  if (child) return;
  const proc = spawn("powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass",
    "-EncodedCommand", Buffer.from(SCRIPT, "utf16le").toString("base64")], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
  child = proc;
  proc.stdin.on("error", () => { /* exit handler reports it */ });
  readline.createInterface({ input: proc.stdout }).on("line", (line) => {
    if (child !== proc) return;
    let r;
    try { r = JSON.parse(line); } catch { return; }
    const w = waiting; waiting = null;
    if (w) { clearTimeout(w.timer); r.error ? w.reject(Error(r.error)) : w.resolve(r.lines || []); }
  });
  const gone = () => { if (child === proc) { child = null; fail("Text reader stopped"); } };
  proc.on("exit", gone);
  proc.on("error", gone);
}
function fail(message) { const w = waiting; waiting = null; if (w) { clearTimeout(w.timer); w.reject(Error(message)); } }
function stop() { const c = child; child = null; session++; fail("Text reader stopped"); try { c?.kill(); } catch { /* gone */ } }

// The reader takes one image at a time; page and digit reads queue up here.
function read(imageBuffer) {
  const mine = session;
  const result = tail.then(() => {
    if (mine !== session) throw Error("Text reader stopped");
    return readNow(imageBuffer);
  });
  tail = result.catch(() => {});
  return result;
}
function readNow(imageBuffer) {
  if (process.platform !== "win32") return Promise.reject(Error("Answer Lens needs Windows for text reading"));
  if (waiting) return Promise.reject(Error("Text reader is busy"));
  start();
  return new Promise((resolve, reject) => {
    waiting = { resolve, reject, timer: setTimeout(() => stop(), 20_000) };
    child.stdin.write(imageBuffer.toString("base64") + "\n");
  });
}
module.exports = { start, read, stop };
