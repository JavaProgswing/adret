// Roughly where this computer is, from Windows' own location service. Rounded to about ten kilometres
// before anything keeps it or sends it on: the weather needs no more.
const {execFile}=require('node:child_process');

const SCRIPT=`$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Device
$w=New-Object System.Device.Location.GeoCoordinateWatcher
[void]$w.TryStart($false,[TimeSpan]::FromMilliseconds(1500))
$until=(Get-Date).AddSeconds(15)
while((Get-Date) -lt $until -and $w.Permission -ne 'Denied' -and $w.Position.Location.IsUnknown){Start-Sleep -Milliseconds 250}
$l=$w.Position.Location
if($w.Permission -eq 'Denied'){'denied'}elseif($l.IsUnknown){'unknown'}else{[string]::Format([Globalization.CultureInfo]::InvariantCulture,'{0:F4} {1:F4}',$l.Latitude,$l.Longitude)}`;
const round=n=>Math.round(n*10)/10;

/** What the script printed, as {lat,lon} or an error the user can act on. */
function read(text){
  const words=String(text||'').trim(),[lat,lon]=words.split(/\s+/).map(Number);
  if(words==='denied')throw Error('Windows does not let apps see the location. Allow it in Windows Settings, Privacy, Location, or type your city.');
  if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)throw Error('This PC could not find where it is. Type your city instead.');
  return {lat:round(lat),lon:round(lon)};
}
function here(){
  if(process.platform!=='win32')return Promise.reject(Error('Type your city instead.'));
  return new Promise((done,fail)=>execFile('powershell.exe',['-NoProfile','-NonInteractive','-Command',SCRIPT],{windowsHide:true,timeout:25000},(error,out)=>{
    try{done(read(error?'':out));}catch(e){fail(e);}
  }));
}
module.exports={here,read,round};
