// The two things a cover screen can do to the window behind it: put it away, or close the page in front.
const {execFile}=require('node:child_process');
const TYPES=`Add-Type -Name W -Namespace A -MemberDefinition '
[DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h,int n);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h,System.Text.StringBuilder s,int n);
[DllImport("user32.dll")] public static extern void keybd_event(byte k,byte s,uint f,UIntPtr e);'`;
const handle=hwnd=>/^\d+$/.test(String(hwnd||''))&&process.platform==='win32'?String(hwnd):null;
const run=(script,env={})=>new Promise(done=>execFile('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-Command',TYPES+'\n'+script],
  {windowsHide:true,timeout:8000,env:{...process.env,...env}},error=>done(!error)));
/** Nothing is closed, so no work is lost. */
async function minimise(hwnd){
  const h=handle(hwnd);
  return h?run(`[A.W]::ShowWindowAsync([IntPtr]${h},6) | Out-Null`):false;
}
/** Closes the open page of a browser, as Ctrl+W does. Only while that very page is still in front. */
async function closePage(hwnd,title){
  const h=handle(hwnd);
  if(!h)return false;
  return run(`$h=[IntPtr]${h}
[A.W]::SetForegroundWindow($h) | Out-Null
Start-Sleep -Milliseconds 150
$s=New-Object System.Text.StringBuilder 512
[A.W]::GetWindowText($h,$s,512) | Out-Null
$plain={param($t) ($t -replace '^\\(\\d+\\+?\\)\\s*','').Trim()}
if([A.W]::GetForegroundWindow() -ne $h -or (& $plain $s.ToString()) -ne (& $plain $env:ADRET_PAGE)){exit 3}
[A.W]::keybd_event(17,0,0,[UIntPtr]::Zero);[A.W]::keybd_event(87,0,0,[UIntPtr]::Zero)
[A.W]::keybd_event(87,0,2,[UIntPtr]::Zero);[A.W]::keybd_event(17,0,2,[UIntPtr]::Zero)
Start-Sleep -Milliseconds 250`,{ADRET_PAGE:String(title||'')});
}
module.exports={minimise,closePage};
