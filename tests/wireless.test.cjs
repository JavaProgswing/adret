// The phone without its cable: which phones adb reaches, and each way to pair one.
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const settings={},dbFile=require.resolve('../electron/services/db.cjs');
require.cache[dbFile]={id:dbFile,filename:dbFile,loaded:true,exports:{getSetting:k=>settings[k]??null,setSetting:(k,v)=>{settings[k]=v;}}};
const adb=require('../electron/services/adb.cjs'),wireless=require('../electron/services/lens/wireless.cjs');

const list=(...rows)=>'List of devices attached\r\n'+rows.map(r=>r+'\r\n').join('')+'\r\n';
const HOME={wifi:[{family:'IPv4',address:'192.168.1.4',netmask:'255.255.255.0',internal:false}]};
/** A phone as adb sees it. `net` tells what it announces, `answers` what a command says. */
function use(answers,networks=HOME){
  const asked=[];
  for(const k of Object.keys(settings))delete settings[k];
  wireless._test({reset:true,networks:()=>networks,nap:()=>new Promise(r=>setImmediate(r)),
    run:async args=>{const line=args.join(' ');asked.push(line);for(const [rx,say] of answers)if(rx.test(line)){const v=typeof say==='function'?say(line):say;if(v instanceof Error)throw v;return v;}return '';}});
  return asked;
}
async function until(check){for(let i=0;i<4000;i++){if(check(wireless.status()))return wireless.status();await new Promise(r=>setImmediate(r));}assert.fail(JSON.stringify(wireless.status()));}

test('one phone reached both ways counts once, by its cable',async()=>{
  const run=async a=>a[0]==='devices'?list('SER1\tdevice','adb-SER1-AbC123._adb-tls-connect._tcp\tdevice','192.168.1.9:41000\tdevice','OLD2\tunauthorized'):'SER1\r\n';
  const found=await adb.phones(run);
  assert.deepEqual([...found],[{id:'SER1',serial:'SER1',wifi:false,air:'adb-SER1-AbC123._adb-tls-connect._tcp'}]);assert.equal(found.locked,true);
  const air=await adb.phones(async a=>a[0]==='devices'?list('192.168.1.9:41001\tdevice','B2\toffline'):'SER1\n');
  assert.deepEqual([...air],[{id:'SER1',serial:'192.168.1.9:41001',wifi:true,air:'192.168.1.9:41001'}]);
  assert.deepEqual([...await adb.phones(async()=>list('adb-SER1-AbC123 (2)._adb-tls-connect._tcp\tdevice'))][0].id,'SER1','a name with a space');
});
test('adb is found as a program, a folder or inside the SDK',()=>{
  const name=process.platform==='win32'?'adb.exe':'adb',at=path.join('sdk','platform-tools',name),has=f=>f===at;
  for(const place of [at,`"${at}"`,path.join('sdk','platform-tools'),'sdk'])assert.equal(adb.within(place,has),at);
  assert.equal(adb.within('',has),null);assert.equal(adb.within('elsewhere',has),null);
});
test('only an address may reach adb as one',()=>{
  assert.equal(wireless.address(' 192.168.1.9:41000 '),'192.168.1.9:41000');
  for(const bad of ['-s:5555','192.168.1.9','300.1.1.1:5555','192.168.1.9:99999','a.example:5555','1.2.3.4:55 rm'])assert.equal(wireless.address(bad),null,bad);
  assert.equal(wireless.shares('192.168.1.77',HOME),true);assert.equal(wireless.shares('10.0.0.7',HOME),false);
});
test('a scanned code pairs with that phone only, and adb connects it',async()=>{
  let name='',secret='',joined=false;
  const asked=use([
    [/^mdns services/,()=>name?`List of discovered mdns services\nadb-OTHER1-aaaaaa\t_adb-tls-pairing._tcp\t192.168.1.8:40000\n${name}\t_adb-tls-pairing._tcp.\t192.168.1.9:42000\n`:''],
    [/^pair /,()=>{joined=true;return 'Successfully paired to 192.168.1.9:42000 [guid=adb-SER1-AbC123]\n';}],
    [/^devices/,()=>joined?list('adb-SER1-AbC123._adb-tls-connect._tcp\tdevice'):list()]]);
  await wireless.act('scan');
  [,name,secret]=/^WIFI:T:ADB;S:([^;]+);P:([^;]+);;$/.exec(wireless.status().qr);
  const s=await until(s=>s.link==='wifi');
  assert.equal(s.step,'');assert.equal(s.qr,'','the code is gone once it was used');
  assert.deepEqual(asked.filter(a=>a.startsWith('pair')),[`pair 192.168.1.9:42000 ${secret}`]);
  assert.equal(JSON.parse(settings['adb.wifi']).id,'SER1');
});
test('six digits work without the phone being found, and then ask for its address',async()=>{
  let on=false;
  const asked=use([[/^pair /,'Successfully paired to 192.168.1.9:42000 [guid=adb-SER1-AbC123]'],[/^connect 192\.168\.1\.9:41000/,()=>{on=true;return 'connected to 192.168.1.9:41000';}],
    [/^devices/,()=>on?list('192.168.1.9:41000\tdevice'):list()],[/getprop ro\.serialno/,'SER1\n']]);
  await wireless.act('code',{address:'192.168.1.9:42000',code:'123 456'});
  await until(s=>s.step==='address');assert.ok(asked.includes('pair 192.168.1.9:42000 123456'));
  await wireless.act('address',{address:'192.168.1.9:41000'});await until(s=>s.link==='wifi'&&!s.step);
  assert.deepEqual(JSON.parse(settings['adb.wifi']),{id:'SER1',address:'192.168.1.9:41000'});
});
test('a wrong code and a wrong address say so',async()=>{
  use([[/^pair /,Error('protocol fault')],[/^devices/,list()]]);
  await wireless.act('code',{address:'192.168.1.9:42000',code:'123456'});assert.match((await until(s=>s.error)).error,/new code from the phone/);
  await wireless.act('code',{address:'phone',code:'123456'});assert.match((await until(s=>s.error)).error,/192\.168/);
  await wireless.act('code',{address:'192.168.1.9:42000',code:'12'});assert.match((await until(s=>s.error)).error,/six digits/);
});
const sockets=on=>['  sl  local_address remote_address st tx_queue rx_queue tr tm->when retrnsmt uid timeout inode',
  '0: 00000000:15B3 00000000:0000 0A 0:0 0:0 0 2000 0 1','1: 0100007F:A02A 00000000:0000 0A 0:0 0:0 0 2000 0 1','2: 00000000:A02B 00000000:0000 0A 0:0 0:0 0 10112 0 1','3: 00000000:A02C 09000001:0001 01 0:0 0:0 0 2000 0 1',
  ...(on?['4: 00000000000000000000000000000000:A028 0:0 0A 0:0 0:0 0 2000 0 1']:[])].join('\n');
test('the port of adb is told from the other sockets on the phone',()=>{assert.deepEqual(wireless.listening(sockets(true)),[41000]);assert.deepEqual(wireless.listening(sockets(false)),[]);});
const cable=(extra=[],{host='192.168.1.9',was='0'}={})=>{let asks=0,on=was==='1',joined=false;const at=`${host}:41000`;return [...extra,
  [/ip -4 -o addr/,`1: lo    inet 127.0.0.1/8 scope host lo\n27: wlan0    inet ${host}/24 brd x scope global\n118: rndis0    inet 10.80.1.1/24 brd x\n`],
  [/settings get global adb_wifi_enabled/,()=>on?'1\n':'0\n'],[/settings put global adb_wifi_enabled 1/,()=>{on=true;return '';}],[/adb_wifi_enabled 0/,()=>{on=false;return '';}],
  [/proc.net.tcp/,()=>sockets(on&&++asks>2)],[/^connect/,l=>{joined=l.endsWith(at);return joined?'connected to '+at:'failed';}],
  [/^devices/,()=>joined?list('SER1\tdevice',at+'\tdevice'):list('SER1\tdevice')],[/getprop ro\.serialno/,'SER1\n']];};
test('the cable turns it on, and the phone may be unplugged when both share a network',async()=>{
  let asked=use(cable());await wireless.act('cable');
  let s=await until(s=>s.note);assert.match(s.note,/can unplug/);assert.equal(s.link,'wifi');
  assert.ok(asked.includes('connect 192.168.1.9:41000'));assert.ok(!asked.some(a=>/connect 10\.80|127\.0/.test(a)),'the network of the cable itself is no way without it');
  asked=use(cable([],{host:'172.20.5.9'}));await wireless.act('cable');s=await until(s=>s.note);assert.match(s.note,/another network/);
});
test('what the cable turned on goes off again when it is of no use, and what was on stays',async()=>{
  let asked=use(cable([[/^connect/,'failed to connect']]));await wireless.act('cable');
  assert.match((await until(s=>s.error)).error,/cannot reach/);assert.equal(asked.at(-1),'-s SER1 shell settings put global adb_wifi_enabled 0');
  asked=use([[/^connect/,'connected to 192.168.1.9:42000'],[/^devices/,list('192.168.1.9:42000\toffline')]]);await wireless.act('address',{address:'192.168.1.9:42000'});
  await until(s=>s.error);assert.equal(asked.at(-1),'disconnect 192.168.1.9:42000','a wrong address does not stay with adb');
  asked=use(cable([[/^connect/,'failed to connect']],{was:'1'}));await wireless.act('cable');await until(s=>s.error);
  assert.ok(!asked.some(a=>/adb_wifi_enabled 0/.test(a)));
});
test('Cancel ends the waiting, and Turn off ends it on the phone too',async()=>{
  let asked=use([[/^devices/,list()]]);await wireless.act('scan');await wireless.act('stop');
  const n=asked.length;await new Promise(r=>setTimeout(r,20));assert.ok(asked.length<=n+1);assert.equal(wireless.status().qr,'');
  asked=use(cable());await wireless.act('cable');await until(s=>s.note);await wireless.act('off');
  assert.ok(asked.includes('-s SER1 shell settings put global adb_wifi_enabled 0'));assert.ok(asked.includes('disconnect 192.168.1.9:41000'));assert.equal(settings['adb.wifi'],'');
});
test('a known phone is found again at its new port, and no other phone in its place',async()=>{
  const asked=use([[/^mdns/,'x\nadb-SER1-AbC123\t_adb-tls-connect._tcp\t192.168.1.9:45555\n'],[/^connect 192\.168\.1\.9:45555/,'connected to 192.168.1.9:45555']]);
  assert.equal(await wireless.again('SER1',1e6),false,'nothing was ever paired');
  settings['adb.wifi']='{"id":"SER1","address":"192.168.1.9:41000"}';
  assert.equal(await wireless.again('SER2',1e6),false);assert.equal(await wireless.again('SER1',1e6),true);
  assert.equal(JSON.parse(settings['adb.wifi']).address,'192.168.1.9:45555');
  assert.equal(await wireless.again('SER1',1e6+100),false,'not many times a second');assert.equal(asked.filter(a=>a.startsWith('connect')).length,1);
});
test('a PC without adb is told what is missing',async()=>{
  use([[/./,Object.assign(Error('x'),{missing:true})]]);await wireless.act('look');assert.equal(wireless.status().missing,true);
});
