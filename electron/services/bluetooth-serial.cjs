// A Bluetooth serial link on Windows, through one PowerShell process: no driver and no native module.
// Bytes go in and out as lines of base64. Some devices have to be paired in Windows first; Xiaomi watches do not.
const {spawn,execFile}=require('node:child_process');
const readline=require('node:readline');

const LINK=`$ErrorActionPreference='Stop'
Add-Type -Language CSharp -TypeDefinition @"
using System;using System.Net;using System.Net.Sockets;using System.Threading;
public class BtPoint:EndPoint{
  ulong mac;public BtPoint(ulong m){mac=m;}
  public override AddressFamily AddressFamily{get{return (AddressFamily)32;}}
  public override SocketAddress Serialize(){
    var a=new SocketAddress((AddressFamily)32,30);var m=BitConverter.GetBytes(mac);for(int i=0;i<8;i++)a[2+i]=m[i];
    var g=new Guid("00001101-0000-1000-8000-00805F9B34FB").ToByteArray();for(int i=0;i<16;i++)a[10+i]=g[i];
    return a;
  }
}
public class BtLink{
  static void Say(string s){lock(typeof(BtLink)){Console.Out.WriteLine(s);Console.Out.Flush();}}
  // Nobody there, busy or refused may change within seconds. A radio that is off or a missing pairing will not.
  static bool Lasting(int code){return code==10050||code==10047||code==10013||code==10022;}
  public static void Run(ulong mac,int patience){
    Socket s;var until=DateTime.UtcNow.AddMilliseconds(patience);
    for(;;){
      s=new Socket((AddressFamily)32,SocketType.Stream,(ProtocolType)3);
      try{s.Connect(new BtPoint(mac));break;}
      catch(SocketException e){s.Close();if(Lasting(e.ErrorCode)||DateTime.UtcNow>=until){Say("fail "+e.ErrorCode);Environment.Exit(1);}Thread.Sleep(300);}
    }
    Say("open");
    var t=new Thread(()=>{var b=new byte[8192];try{int n;while((n=s.Receive(b))>0)Say("< "+Convert.ToBase64String(b,0,n));}catch{}Say("end");Environment.Exit(0);});
    t.IsBackground=true;t.Start();
    string line;while((line=Console.In.ReadLine())!=null){if(line.Length==0)break;try{var b=Convert.FromBase64String(line);int at=0;while(at<b.Length)at+=s.Send(b,at,b.Length-at,SocketFlags.None);}catch{break;}}
    try{s.Close();}catch{}
    Environment.Exit(0);
  }
}
"@
`;
const LIST=`$ErrorActionPreference='Stop'
Add-Type -Language CSharp -TypeDefinition @"
using System;using System.Runtime.InteropServices;
public class BtList{
  [StructLayout(LayoutKind.Sequential)]struct Find{public int size;public bool authenticated,remembered,unknown,connected,inquiry;public byte wait;public IntPtr radio;}
  [StructLayout(LayoutKind.Sequential)]struct Time{public ushort a,b,c,d,e,f,g,h;}
  [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]struct Info{public int size;public ulong mac;public uint kind;public bool connected,remembered,authenticated;public Time seen,used;[MarshalAs(UnmanagedType.ByValTStr,SizeConst=248)]public string name;}
  [DllImport("bthprops.cpl",CharSet=CharSet.Unicode)]static extern IntPtr BluetoothFindFirstDevice(ref Find f,ref Info i);
  [DllImport("bthprops.cpl",CharSet=CharSet.Unicode)]static extern bool BluetoothFindNextDevice(IntPtr h,ref Info i);
  [DllImport("bthprops.cpl")]static extern bool BluetoothFindDeviceClose(IntPtr h);
  public static void Run(bool look,int seconds){
    Console.OutputEncoding=new System.Text.UTF8Encoding(false);
    var f=new Find{authenticated=true,remembered=true,unknown=look,connected=true,inquiry=look,wait=(byte)seconds};f.size=Marshal.SizeOf(typeof(Find));
    var i=new Info();i.size=Marshal.SizeOf(typeof(Info));var h=BluetoothFindFirstDevice(ref f,ref i);if(h==IntPtr.Zero)return;
    do{Console.WriteLine(i.mac.ToString("X12")+" "+(i.authenticated?1:0)+(i.connected?1:0)+" "+i.name);}while(BluetoothFindNextDevice(h,ref i));
    BluetoothFindDeviceClose(h);
  }
}
"@
`;
// Windows holds on to a paired watch by itself, for calls and its remote. This ends that link and keeps the pairing.
const DROP=`$ErrorActionPreference='Stop'
Add-Type -Language CSharp -TypeDefinition @"
using System;using System.Runtime.InteropServices;
public class BtDrop{
  [StructLayout(LayoutKind.Sequential)]struct Radio{public int size;}
  [DllImport("bthprops.cpl")]static extern IntPtr BluetoothFindFirstRadio(ref Radio r,out IntPtr radio);
  [DllImport("bthprops.cpl")]static extern bool BluetoothFindRadioClose(IntPtr h);
  [DllImport("kernel32.dll",SetLastError=true)]static extern bool DeviceIoControl(IntPtr h,uint code,ref ulong mac,int size,IntPtr o,int os,out int got,IntPtr wait);
  [DllImport("kernel32.dll")]static extern bool CloseHandle(IntPtr h);
  public static void Run(ulong mac){
    var r=new Radio();r.size=4;IntPtr radio;var find=BluetoothFindFirstRadio(ref r,out radio);if(find==IntPtr.Zero){Console.WriteLine("none");return;}
    int got;var ok=DeviceIoControl(radio,0x41000C,ref mac,8,IntPtr.Zero,0,out got,IntPtr.Zero);
    Console.WriteLine(ok?"dropped":"none");CloseHandle(radio);BluetoothFindRadioClose(find);
  }
}
"@
`;
const ARGS=['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand'];
const code=text=>Buffer.from(text,'utf16le').toString('base64');
/** Twelve hex digits, however they were written, or an empty text. */
const address=text=>{const hex=String(text||'').replace(/[\s:-]/g,'').toUpperCase();return /^[0-9A-F]{12}$/.test(hex)?hex:'';};
const shown=mac=>address(mac).match(/../g)?.join(':')||'';

/** Devices Windows knows at once, or with `look` also the ones nearby, about nine seconds: [{address,name,paired,connected}]. */
function list({look=false}={}){
  if(process.platform!=='win32')return Promise.resolve([]);
  return new Promise(done=>execFile('powershell.exe',[...ARGS,code(`${LIST}[BtList]::Run($${!!look},6)`)],{windowsHide:true,timeout:40000,encoding:'utf8'},(_e,out)=>done(readList(out))));
}
/** Ends whatever link Windows still has to a device. Says whether there was one. */
function drop(mac){
  const to=address(mac);
  if(process.platform!=='win32'||!to)return Promise.resolve(false);
  return new Promise(done=>execFile('powershell.exe',[...ARGS,code(`${DROP}[BtDrop]::Run([Convert]::ToUInt64('${to}',16))`)],{windowsHide:true,timeout:20000,encoding:'utf8'},(_e,out)=>done(/dropped/.test(out||''))));
}
function readList(out){
  return String(out||'').split(/\r?\n/).map(l=>/^([0-9A-F]{12}) ([01])([01]) (.*)$/.exec(l)).filter(Boolean)
    .map(m=>({address:shown(m[1]),paired:m[2]==='1',connected:m[3]==='1',name:m[4].trim()})).filter(d=>d.name);
}
// Winsock's words for what usually went wrong.
function why(number){
  if(number===10050||number===10047)return 'Bluetooth is off on this PC.';
  if(number===10061||number===10049)return 'The watch is busy with the phone. Turn Bluetooth off on the phone for a moment, then try again.';
  if(number===10013||number===10022)return 'Pair the watch with this PC in Windows first.';
  return 'The watch did not answer. It talks to one device at a time, so turn Bluetooth off on the phone for a moment.';
}
/** `silent`: nobody answered. A second try may find the watch free. */
const trouble=number=>Object.assign(Error(why(number)),{silent:![10050,10047,10013,10022].includes(number)});
/**
 * Opens the link: {write(bytes), close()}. `on` is {data(bytes), close(), stop(fn)}, where `fn` gives up while it is still
 * trying. It keeps trying for `patience` milliseconds.
 */
function connect(mac,on,patience=0){
  const to=address(mac);
  if(process.platform!=='win32')return Promise.reject(Error('This works on Windows only.'));
  if(!to)return Promise.reject(Error('That is not a Bluetooth address.'));
  return new Promise((done,fail)=>{
    const p=spawn('powershell.exe',[...ARGS,code(`${LINK}[BtLink]::Run([Convert]::ToUInt64('${to}',16),${Math.round(patience)||0})`)],{windowsHide:true,stdio:['pipe','pipe','ignore']});
    let open=false,over=false;
    const end=error=>{if(over)return;over=true;clearTimeout(late);p.kill();if(open)on.close?.();else fail(error||trouble());};
    const late=setTimeout(()=>end(),40000+patience);
    on.stop?.(()=>end(Object.assign(Error('Stopped.'),{stopped:true})));
    p.on('error',()=>end(Error('Windows PowerShell could not start.')));p.on('exit',()=>end());p.stdin.on('error',()=>{});
    readline.createInterface({input:p.stdout}).on('line',line=>{
      if(line==='open'){open=true;clearTimeout(late);done({write:b=>{if(!over)p.stdin.write(b.toString('base64')+'\n');},close:()=>{if(!over)p.stdin.end('\n');}});}
      else if(line.startsWith('< '))on.data?.(Buffer.from(line.slice(2),'base64'));
      else if(line.startsWith('fail '))end(trouble(Number(line.slice(5))));
      else if(line==='end')end();
    });
  });
}
module.exports={list,connect,drop,address,shown,readList,why};
