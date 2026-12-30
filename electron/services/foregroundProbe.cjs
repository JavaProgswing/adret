// ───────────────────────────────────────────────────────────────────────────
// foregroundProbe.cjs — one long-lived foreground-window probe (Windows).
//
// The tracker, the strict focus guard and Zen used to spawn a fresh
// PowerShell (and recompile its C# via Add-Type) for every check - every 30s,
// and every 5s while a task timer runs. This keeps ONE PowerShell alive that
// compiles once and prints the foreground window as a JSON line each second:
//   { exe, title, cls, fullscreen, awake }
// "Fullscreen" = covers its whole monitor and is not merely maximized (a
// maximized window spills past an auto-hidden taskbar too).
// "Awake" = a program keeps the display on, as video players do while something plays.
// Callers read the latest sample (get()); the overlay listens for fullscreen
// changes (onFullscreen) so it can step aside for games, videos and slides.
//
// It stops itself after a minute without callers or listeners, exits when the
// Adret process is gone (parent-pid check), and backs off if it keeps failing.
// ───────────────────────────────────────────────────────────────────────────
const { spawn } = require("node:child_process");
const readline = require("node:readline");
const os = require("node:os");

const INTERVAL_MS = 1000;
const IDLE_STOP_MS = 60_000;

function script(parentPid) {
  return `
$ErrorActionPreference = 'SilentlyContinue'
$sig = @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public class AdretProbe {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; }
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint flags);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
  [DllImport("user32.dll")] public static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO mi);
  [DllImport("powrprof.dll")] public static extern uint CallNtPowerInformation(int level, IntPtr input, uint inputSize, out uint output, uint outputSize);
}
"@
Add-Type -TypeDefinition $sig -Language CSharp
$names = @{}
# The desktop, Start, search, the notification list and task switching cover the screen without being full-screen apps.
$shell = @('Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd', 'Windows.UI.Core.CoreWindow', 'XamlExplorerHostIslandWindow', 'MultitaskingViewFrame', 'ForegroundStaging')
$i = 0
while ($true) {
  $i++
  if (($i % 10) -eq 0 -and -not (Get-Process -Id ${parentPid} -ErrorAction SilentlyContinue)) { exit }
  $h = [AdretProbe]::GetForegroundWindow()
  $exe = ''; $title = ''; $cls = ''; $full = $false
  if ($h -ne [IntPtr]::Zero) {
    $root = [AdretProbe]::GetAncestor($h, 3); if ($root -eq [IntPtr]::Zero) { $root = $h }
    $procId = [uint32]0
    [AdretProbe]::GetWindowThreadProcessId($root, [ref]$procId) | Out-Null
    if ($procId) {
      if (-not $names.ContainsKey($procId)) { $p = Get-Process -Id $procId -ErrorAction SilentlyContinue; $names[$procId] = if ($p) { $p.ProcessName } else { '' } }
      $exe = $names[$procId]
    }
    $sb = New-Object System.Text.StringBuilder 512
    [AdretProbe]::GetWindowText($root, $sb, 512) | Out-Null; $title = $sb.ToString()
    $cb = New-Object System.Text.StringBuilder 128
    [AdretProbe]::GetClassName($root, $cb, 128) | Out-Null; $cls = $cb.ToString()
    $r = New-Object AdretProbe+RECT
    if ([AdretProbe]::GetWindowRect($root, [ref]$r) -and ($shell -notcontains $cls) -and -not [AdretProbe]::IsZoomed($root)) {
      $mi = New-Object AdretProbe+MONITORINFO; $mi.cbSize = [Runtime.InteropServices.Marshal]::SizeOf($mi)
      $m = [AdretProbe]::MonitorFromWindow($root, 2)
      if ([AdretProbe]::GetMonitorInfo($m, [ref]$mi)) {
        $full = ($r.L -le $mi.rcMonitor.L) -and ($r.T -le $mi.rcMonitor.T) -and ($r.R -ge $mi.rcMonitor.R) -and ($r.B -ge $mi.rcMonitor.B)
      }
    }
    if ($names.Count -gt 300) { $names.Clear() }
  }
  $state = [uint32]0
  $awake = ([AdretProbe]::CallNtPowerInformation(16, [IntPtr]::Zero, 0, [ref]$state, 4) -eq 0) -and (($state -band 2) -ne 0)
  [Console]::Out.WriteLine((@{ hwnd = $h.ToInt64().ToString(); exe = $exe; title = $title; cls = $cls; fullscreen = $full; awake = $awake } | ConvertTo-Json -Compress))
  [Console]::Out.Flush()
  Start-Sleep -Milliseconds ${INTERVAL_MS}
}
`.trim();
}

let child = null;
let latest = null;
let latestAt = 0;
let lastTouch = 0;
let failures = 0;
let restartTimer = null;
let idleTimer = null;
let stopped = false;
const fullscreenListeners = new Set();
let lastFullscreen = false;

function available() {
  return process.platform === "win32" && !stopped;
}

function start() {
  if (!available() || child) return;
  const encoded = Buffer.from(script(process.pid), "utf16le").toString("base64");
  try {
    child = spawn("powershell.exe",
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded],
      { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    child = null;
    return;
  }

  // Games come first.
  try { os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* normal priority still works */ }

  const rl = readline.createInterface({ input: child.stdout });
  rl.on("line", (line) => {
    let s;
    try { s = JSON.parse(line); } catch { return; }
    failures = 0;
    latest = { hwnd: s.hwnd, exe: s.exe || "", title: s.title || "", cls: s.cls || "", fullscreen: !!s.fullscreen, awake: !!s.awake };
    latestAt = Date.now();
    if (latest.fullscreen !== lastFullscreen) {
      lastFullscreen = latest.fullscreen;
      for (const fn of fullscreenListeners) { try { fn(lastFullscreen, latest); } catch { /* listener errors are theirs */ } }
    }
  });
  child.on("exit", () => {
    child = null;
    if (stopped) return;
    failures++;
    // Keep going only while someone needs it; back off on repeated failures.
    if (needed() && failures <= 6) {
      clearTimeout(restartTimer);
      restartTimer = setTimeout(start, Math.min(30_000, 1000 * 2 ** failures));
    }
  });

  clearInterval(idleTimer);
  idleTimer = setInterval(() => { if (!needed()) stop(); }, 15_000);
  idleTimer.unref?.();
}

function needed() {
  return fullscreenListeners.size > 0 || Date.now() - lastTouch < IDLE_STOP_MS;
}

function stop() {
  clearInterval(idleTimer);
  clearTimeout(restartTimer);
  if (child) { try { child.kill(); } catch { /* already gone */ } }
  child = null;
}

// macOS and Linux are asked every two seconds while someone needs the answer. Full-screen apps are not told apart there.
let asking = null;
function elsewhere(maxAgeMs) {
  if (!asking && !stopped) {
    const { front } = require("./foreground-other.cjs");
    const look = () => front().then((now) => { if (now) { latest = { ...now, cls: "", fullscreen: false }; latestAt = Date.now(); } }).catch(() => {});
    asking = setInterval(() => {
      if (stopped || Date.now() - lastTouch > IDLE_STOP_MS) { clearInterval(asking); asking = null; } else look();
    }, 2000);
    asking.unref?.();
    look();
  }
  return latest && Date.now() - latestAt <= Math.max(maxAgeMs, 5000) ? { ...latest } : null;
}

/**
 * Latest foreground sample if it is fresh, else null (caller falls back to a
 * one-shot probe). Calling this keeps the probe running for another minute.
 */
function get(maxAgeMs = 2500) {
  lastTouch = Date.now();
  if (process.platform !== "win32") return elsewhere(maxAgeMs);
  if (!child) start();
  return latest && Date.now() - latestAt <= maxAgeMs ? { ...latest } : null;
}

/** Subscribe to fullscreen on/off changes of the foreground window. Returns an unsubscribe. */
function onFullscreen(fn) {
  fullscreenListeners.add(fn);
  start();
  return () => fullscreenListeners.delete(fn);
}

function isFullscreen() {
  // A busy game can hold the probe up for a few seconds.
  return Date.now() - latestAt <= 10_000 && lastFullscreen;
}

/** App quit: stop for good. */
function shutdown() {
  stopped = true;
  stop();
}

module.exports = { get, onFullscreen, isFullscreen, shutdown, _script: script };
