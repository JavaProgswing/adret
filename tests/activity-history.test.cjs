const test=require('node:test'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const file=require.resolve('../electron/services/db.cjs');
const DAY=86400000;
function setup(t){
  const raw=new DatabaseSync(':memory:'),settings={};t.after(()=>raw.close());
  const d={exec:s=>raw.exec(s),prepare:s=>raw.prepare(s),transaction:f=>()=>{raw.exec('BEGIN');const v=f();raw.exec('COMMIT');return v;}};
  d.exec('CREATE TABLE activity_sessions(id INTEGER PRIMARY KEY,date TEXT,source TEXT,app TEXT,window_title TEXT,category TEXT,started_at TEXT,ended_at TEXT,minutes INTEGER)');
  require.cache[file]={id:file,filename:file,loaded:true,exports:{_db:()=>d,getSetting:k=>settings[k]??null,setSetting:(k,v)=>{settings[k]=v;}}};
  delete require.cache[require.resolve('../electron/services/attention.cjs')];
  return {d,settings,a:require('../electron/services/attention.cjs')};
}
const add=(d,date,app,title,from,to,category='productive')=>d.prepare("INSERT INTO activity_sessions(date,source,app,window_title,category,started_at,ended_at,minutes) VALUES(?,'desktop',?,?,?,?,?,1)")
  .run(date,app,title,category,new Date(date+'T'+from).toISOString(),new Date(date+'T'+to).toISOString());

test('days before samples existed come from the app log, one app at a time',t=>{
  const {d,a}=setup(t);
  add(d,'2026-06-10','Code.exe','main.py','10:00:00','11:00:00');
  add(d,'2026-06-10','brave.exe','Problems - LeetCode','10:40:00','11:10:00');
  add(d,'2026-06-10','Idle (away)','','11:10:00','11:40:00','rest');
  const day=a.breakdown(1,'2026-06-10'),by=Object.fromEntries(day.items.map(i=>[i.app,i]));
  assert.equal(by.code.active,40*60000);assert.equal(by.brave.active,30*60000);assert.equal(by.away.idle,30*60000);assert.equal(by.away.active,0);
  assert.equal(by.brave.topics[0].name,'LeetCode');assert.doesNotMatch(JSON.stringify(day),/main\.py|Problems/);
  assert.equal(day.first,Date.parse(new Date('2026-06-10T10:00:00').toISOString()));
  for(const [days,bars] of [[90,13],[365,12]]){const r=a.breakdown(days,'2026-06-30');assert.equal(r.edges.length,bars+1);assert.equal(r.items.reduce((n,i)=>n+i.active+i.idle,0),100*60000);}
  assert.throws(()=>a.breakdown(45,'2026-06-30'));
});
test('the app log stops where samples start, so nothing is counted twice',t=>{
  const {d,a}=setup(t);a.breakdown(1,'2026-06-10');
  add(d,'2026-06-10','Code.exe','x','10:00:00','11:00:00');
  const at=+new Date('2026-06-10T10:30:00');
  d.prepare("INSERT INTO attention_samples VALUES(?,?,'code','Development','productive','untimed',?,'')").run(at,at+30*60000,at+20*60000);
  const code=a.breakdown(1,'2026-06-10').items[0];
  assert.equal(code.active,50*60000);assert.equal(code.idle,10*60000);
});
test('old samples are merged without changing any total and are never deleted',t=>{
  const {d,a}=setup(t);const now=+new Date('2026-12-20T12:00:00'),old=+new Date('2026-06-10T10:00:00');a.breakdown(1,'2026-06-10');
  const put=d.prepare("INSERT INTO attention_samples VALUES(?,?,?,'Development','productive','untimed',?,'')");
  for(let i=0;i<20;i++){const s=old+i*30000;put.run(s,s+30000,i<15?'code':'brave',i<8?s+30000:i<12?s:s+30000);}
  const recent=now-DAY;for(let i=0;i<4;i++)put.run(recent+i*30000,recent+(i+1)*30000,'code',recent+(i+1)*30000);
  const sum=()=>a.breakdown(1,'2026-06-10').items.map(i=>[i.app,i.active,i.idle]),before=sum();
  a.sample({exe:'code',title:'',category:'productive'},now,0,60,null);
  assert.deepEqual(sum(),before);
  assert.equal(d.prepare('SELECT count(*) n FROM attention_samples WHERE start_ms<?').get(old+DAY).n,3);
  assert.equal(d.prepare('SELECT count(*) n FROM attention_samples WHERE start_ms>=?').get(recent).n,4);
});
test('private windows, mail and sign-in pages never reach the kept log by title',t=>{
  const {a}=setup(t);
  for(const title of ['Inbox - Gmail','x - Private browsing','Sign in to your bank'])assert.equal(a.titleHidden({exe:'brave.exe',title}),true);
  assert.equal(a.titleHidden({exe:'brave.exe',title:'Two Sum - LeetCode'}),false);
  assert.equal(a.topic({exe:'brave.exe',title:'Window title hidden'}),'Window title hidden');
});
