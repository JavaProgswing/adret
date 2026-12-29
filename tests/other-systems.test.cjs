const test=require('node:test'),assert=require('node:assert/strict');
const other=require('../electron/services/foreground-other.cjs');
const answers=map=>async(file,args)=>map[[file,...args].join(' ')]??'';

test('Linux says which app is in front, with its title and the name used on Windows',async()=>{
  const x=answers({'xprop -root _NET_ACTIVE_WINDOW':'_NET_ACTIVE_WINDOW(WINDOW): window id # 0x3c00007\n',
    'xprop -id 0x3c00007 WM_CLASS _NET_WM_NAME WM_NAME':'WM_CLASS(STRING) = "google-chrome", "Google-chrome"\n_NET_WM_NAME(UTF8_STRING) = "Notes on \\"heaps\\" - Google Chrome"\nWM_NAME(STRING) = "old"\n'});
  assert.deepEqual(await other.linux(x),{exe:'chrome',title:'Notes on "heaps" - Google Chrome'});
  assert.equal(await other.linux(answers({'xprop -root _NET_ACTIVE_WINDOW':'_NET_ACTIVE_WINDOW(WINDOW): window id # 0x0\n'})),null,'nothing is in front');
  assert.equal(await other.linux(answers({})),null,'no X11 here');
});
test('macOS names the app even while the title is refused, and does not keep asking',async()=>{
  const asked=[],base={'lsappinfo front':'ASN:0x0-0x1b01b:\n','lsappinfo info -only name ASN:0x0-0x1b01b:':'"LSDisplayName"="Visual Studio Code"\n'};
  const ask=async(file,args)=>{asked.push(file);return file==='osascript'?'':base[[file,...args].join(' ')]||'';},now=1e12;
  assert.deepEqual(await other.mac(ask,now),{exe:'code',title:''});await other.mac(ask,now+5000);
  assert.equal(asked.filter(f=>f==='osascript').length,1);
  assert.deepEqual(await other.mac(async(f,a)=>f==='osascript'?'main.c\n':ask(f,a),now+700e3),{exe:'code',title:'main.c'});
});
test('a system without an answer is no error',async()=>assert.equal(await other.front('freebsd'),null));
