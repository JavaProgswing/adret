const {test,beforeEach}=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const db=require('../electron/services/db.cjs');
const model=require('../electron/services/health-model.cjs');
const body=require('../electron/services/health-day.cjs');
const brief=require('../electron/services/health-brief.cjs');
const {answer}=require('../electron/services/health-answer.cjs');
const {longest}=require('../electron/services/health-import.cjs');

const iso=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const TODAY='2026-06-30',before=n=>{const d=new Date(TODAY+'T12:00:00');d.setDate(d.getDate()-n);return iso(d);};
function dice(seed){let r=seed;return ()=>(r=r*16807%2147483647)/2147483647;}
const school=date=>new Date(date+'T12:00:00').getDay()%6!==0;
/** Invented days. With `real`, class raises stress by 15 and steps raise the pulse; without, all of it is chance. */
function made(n,{real=true,seed=5}={}){
  const rnd=dice(seed),days=[];
  for(let i=0;i<n;i++){
    const date=before(i),hours=Array.from({length:24},(_,h)=>h<7?0:Math.round(rnd()*(h===18?2500:400))),pulse=[],strain=[],end=+new Date(date+'T07:00:00'),minutes=Math.round(425+rnd()*60);
    for(let k=0;k<48;k++){
      const h=k/2,lesson=school(date)&&h>=9&&h<11;
      pulse.push([k*30,Math.round((h<7?54:72)+(real?Math.sqrt(hours[Math.floor(h)]/1000)*14:0)+(rnd()-.5)*10)]);
      strain.push([k*30,Math.round((h<7?18:30)+(real&&lesson?15:0)+(rnd()-.5)*16)]);
    }
    days.push({date,hours,steps:hours.reduce((a,b)=>a+b),pulse,strain,stress:Math.round(strain.reduce((a,b)=>a+b[1],0)/48),hr:{rest:Math.round(58+rnd()*5),avg:70,min:50,max:120},sleep:{start:end-minutes*6e4,end,minutes}});
  }
  return days;
}
const around=date=>({work:[],classes:school(date)?[[540,660,'Maths']]:[]}),asleep=d=>[body.nightOn(d.date,d.sleep)].filter(Boolean);

test('what moves pulse and stress is found when it is there',()=>{
  const all=model.samples(made(60),around,asleep),stress=model.learn(all,'stress'),pulse=model.learn(all,'pulse');
  const lesson=stress.effects.find(e=>e.key==='class');
  assert.ok(Math.abs(lesson.value-15)<=3,'class adds '+lesson.value);
  assert.ok(Math.abs(pulse.effects.find(e=>e.key==='steps').value-14)<=3);
  assert.ok(pulse.score>.2&&stress.score>.2);
  assert.ok(!pulse.effects.some(e=>e.key==='class'));
});
test('chance is not called a pattern',()=>{
  const days=made(60,{real:false,seed:21}),all=model.samples(days,around,asleep);
  for(const what of ['pulse','stress']){const r=model.learn(all,what);assert.deepEqual(r.effects,[]);assert.ok(r.score<.05);assert.ok(r.odd.length<=1);}
  const rnd=dice(9);assert.deepEqual(model.together(days.map(d=>({date:d.date,steps:3000+rnd()*6000,sleep:360+rnd()*120,rest:55+rnd()*8,stress:20+rnd()*20,work:rnd()*300,away:rnd()*90}))),[]);
  assert.equal(model.learn(model.samples(made(10),around,asleep),'pulse'),null);
});
test('days that go together are found, with both ends',()=>{
  const rnd=dice(4),rows=Array.from({length:60},(_,i)=>{const work=rnd()*400;return {date:before(i),work,stress:20+work/20+rnd()*6,steps:4000+rnd()*4000};}),found=model.together(rows);
  assert.deepEqual(found.map(f=>f.key),['work-stress']);assert.ok(found[0].high>found[0].low+8);assert.ok(found[0].r>.7);
});
test('a day far from what its hours bring stands out',()=>{
  const days=made(60);days[12].strain=days[12].strain.map(([m,v])=>[m,v+25]);
  assert.deepEqual(model.learn(model.samples(days,around,asleep),'stress').odd.map(o=>o.date),[before(12)]);
});
test('the usual week counts from Monday and needs three readings',()=>{
  const w=model.week(made(28),date=>({work:school(date)?[[600,690]]:[],classes:[]}));
  assert.ok(w.stress[0][9]>w.stress[0][15]+8);assert.ok(w.stress[6][9]<40);
  assert.equal(w.work[0][10],60);assert.equal(w.work[0][11],30);assert.equal(w.work[6][10],0);
  assert.ok(model.week([made(1)[0]],()=>({})).pulse.flat().every(v=>v===0));
});

test('pulse and stress are split by what was going on',()=>{
  const m=body.moments(made(20),around),by=Object.fromEntries(m.map(x=>[x.key,x]));
  assert.ok(by.asleep.pulse<60&&by.free.pulse>70);assert.ok(by.class.stress>by.free.stress+10);assert.equal(by.work,undefined);
});
const at=(h,m=0)=>new Date(2026,5,30,h,m),night=(minutes,rest=58)=>({steps:3000,hr:{rest},sleep:{minutes,start:1,end:2}});
test('the plan fits around classes, light and rain',()=>{
  const now=at(14),hours=[15,16,17,18,19,20].map(h=>({at:+at(h)-36e5,rain:h<17?80:5}));
  const p=body.plan({now,day:night(450),days:made(20),goal:8000,fixed:[{start:870,end:920,name:'Maths'}],due:{id:4,title:'Lab report',when:'due tomorrow'},usual:960,routine:{wake:'07:00',sleep:'23:30'},weather:{set:+at(18,30),hours}});
  assert.equal(p.title,'A good day for hard things');
  assert.deepEqual(p.items.map(i=>i.key),['next','focus','walk','bed']);
  const [lesson,focus,walk,bed]=p.items;
  assert.equal(lesson.at,870);assert.equal(focus.at,960);assert.equal(focus.task,4);assert.equal(focus.minutes,50);
  assert.ok(walk.at>=1010&&walk.at+walk.minutes<=1130,'walk at '+walk.at);assert.match(walk.text,/5,000 steps to go, dry, before dark/);
  assert.equal(bed.name,'In bed by 23:30');
});
test('a short night asks for less, and late evenings only for bed',()=>{
  const p=body.plan({now:at(15),day:night(300),days:made(20),goal:3000});
  assert.equal(p.state,'easy');assert.equal(p.items.find(i=>i.key==='focus').minutes,25);assert.equal(p.items.some(i=>i.key==='walk'),false);
  assert.equal(body.plan({now:at(23,45),day:night(450),days:made(20)}).title,'Time for bed');
  assert.equal(body.plan({now:at(15),busy:true,day:{},days:[]}).items.some(i=>i.key==='focus'),false);
});

test('a night cut in two is one night, and the same night twice is not two',()=>{
  const t=h=>+new Date(2026,5,30,0,0)+h*36e5,a={start:t(0),end:t(3),minutes:175,deep:40,light:100,rem:35,awake:5},b={start:t(3.5),end:t(7),minutes:200,deep:30,light:130,rem:40,awake:10},nap={start:t(15),end:t(15.5),minutes:30};
  const n=longest([nap,b,a]);
  assert.deepEqual([n.start,n.end,n.minutes,n.deep,n.awake],[t(0),t(7),375,70,45]);
  assert.equal(longest([a,{...a,minutes:170}]).minutes,175);
});

test('a question about the body is told from one about code or a project',()=>{
  for(const t of ['How is my pulse in the mornings?','stress in class vs at work','How did I sleep?','am I walking enough','How many steps do I get a day','how active am I lately','I am so tired'])assert.ok(brief.asks(t),t);
  for(const t of ['what does Thread.sleep do','explain sleep in python','what are the next steps for the project','run a stress test','walk me through DFS','what is heart rate variability','how do I walk a tree','what is due today','add a walk to my list of ideas for the server'])assert.ok(!brief.asks(t),t);
});
test('days and months are read out of a question',()=>{
  assert.deepEqual(brief.named('steps on 12 June',TODAY),{days:['2026-06-12'],months:[]});
  assert.deepEqual(brief.named('stress last friday and yesterday',TODAY).days,[before(1),'2026-06-26']);
  assert.deepEqual(brief.named('november vs december',TODAY).months,['2025-11','2025-12']);
  assert.deepEqual(brief.named('this month against last month',TODAY).months,['2026-06','2026-05','2026-04']);
  assert.deepEqual(brief.named('I may walk more',TODAY),{days:[],months:[]});
});
const days=made(60),p={days:60,usual:model.profile(days,asleep),moments:body.moments(days,around,60),pulse:null,stress:model.learn(model.samples(days,around,asleep),'stress'),together:[]},known={today:TODAY,days,p,goal:8000,plan:{title:'The rest of today',why:'',items:[{name:'20 min walk',text:'17:00'}]}};
test('the usual questions are answered from the numbers',()=>{
  assert.match(answer('When am I most stressed?',known),/On weekdays it is highest from (09|10):00 to 1[01]:00/);
  assert.match(answer('stress in class',known),/\*\*in class 4\d\*\*/);
  const nights=days.slice(0,7).map(d=>d.sleep.minutes);
  assert.ok(answer('How have I slept lately?',known).startsWith(`**${body.long(nights.reduce((a,b)=>a+b)/7)} a night**`));
  assert.ok(answer('how did I sleep last night',known).startsWith(`**Last night: ${body.long(days[0].sleep.minutes)}**`));
  assert.match(answer('steps in may vs june',known),/\*\*May: [\d,]+\*\*, over 30 days/);
  assert.match(answer('what should I do today for my steps',known),/20 min walk/);
  assert.equal(answer('how can I lower my stress',known),null);
  const none={...known,p:{...p,moments:p.moments.filter(m=>m.key!=='class')}};
  assert.match(answer('is my pulse higher in class',{...none,p:{...none.p,pulse:null}}),/no timetable/);
});
test('a worry gets a doctor and the numbers, never a verdict',()=>{
  const said=answer('Is my heart okay?',known);assert.match(said,/A doctor can/);assert.match(said,/Resting pulse/);assert.doesNotMatch(said,/healthy|normal|fine/i);
  assert.match(answer('I have chest pain',{...known})||answer('I have chest pain and a high pulse',known),/emergency services/);
});

let mem;
beforeEach(()=>{
  mem=new DatabaseSync(':memory:');mem.exec('CREATE TABLE classes(id INTEGER PRIMARY KEY,day_order INT,period INT,subject TEXT,start_time TEXT,end_time TEXT,source TEXT);CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT);CREATE TABLE workspace_breaks(id INTEGER PRIMARY KEY,title TEXT,scope TEXT,start_date TEXT,end_date TEXT);');
  db._db=()=>mem;db.getSetting=k=>mem.prepare('SELECT value FROM settings WHERE key=?').get(k)?.value??null;db.setSetting=(k,v)=>mem.prepare('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k,v);
  db.dayOrderForDate=()=>null;db.listClassOverrides=()=>[];db.classesForDayOrder=n=>mem.prepare('SELECT * FROM classes WHERE day_order=? ORDER BY start_time').all(n);
});
test('classes of an old timetable stay with the days they were on',()=>{
  const hours=require('../electron/services/class-hours.cjs'),timetable=require('../electron/services/timetable.cjs');
  const real=timetable.on;timetable.on=(date,rows)=>(rows||mem.prepare('SELECT * FROM classes').all()).filter(c=>c.day_order===5+(new Date(date+'T12:00:00').getDay()||7));
  try{
    const add=(d,s,a,b)=>mem.prepare('INSERT INTO classes(day_order,period,subject,start_time,end_time) VALUES(?,1,?,?,?)').run(d,s,a,b);
    add(6,'Maths','09:00','10:00');
    assert.deepEqual(hours.on('2026-06-01','2026-06-10'),[[540,600,'Maths']]);
    mem.exec('DELETE FROM classes');assert.deepEqual(hours.on('2026-06-15','2026-06-15'),[]);
    add(6,'Physics','11:00','12:00');hours.kept('2026-07-01');
    assert.deepEqual(hours.on('2026-06-01','2026-07-06'),[[540,600,'Maths']]);
    assert.deepEqual(hours.on('2026-06-22','2026-07-06'),[]);
    assert.deepEqual(hours.on('2026-07-06','2026-07-06'),[[660,720,'Physics']]);
  }finally{timetable.on=real;}
});

test('a heatmap is whole weeks that end with today',async()=>{
  const {weeks,scale,month}=await import('../src/lib/heat.mjs');
  const short=weeks(before(20),TODAY);assert.equal(short.cols.length,26);assert.ok(short.cols.at(-1).includes(TODAY));assert.equal(new Date(short.cols[0][0]+'T12:00:00').getDay(),1);
  assert.equal(weeks(before(900),TODAY).cols.length,53);assert.equal(weeks(before(200),TODAY).cols.flat().includes(before(200)),true);
  assert.equal(short.names.at(-1).name,'Jun');
  const night=scale([],420,300);assert.deepEqual([0,200,345,419,420].map(night.level),[0,1,2,4,5]);const goal=scale([],8000);assert.deepEqual([0,100,4000,7999,8000,20000].map(goal.level),[0,1,3,4,5,5]);
  const free=scale([10,20,30,40,50]);assert.equal(free.level(0),0);assert.equal(free.level(10),1);assert.equal(free.level(90),5);
  const rows=Array.from({length:70},(_,i)=>({date:before(i),steps:i<31?5000:4000})),m=month(rows,d=>d.steps,TODAY,5000);
  assert.deepEqual([m.days,m.avg,m.before,m.met,m.weekday],[30,5000,4000,30,null]);
});
test('slow changes compare with the year or the months before',async()=>{
  const {trends}=await import('../src/lib/insights.mjs');
  const rows=Array.from({length:140},(_,i)=>({date:before(i),steps:6000,hr:{rest:i<40?64:58}}));
  const [t,...rest]=trends(rows,TODAY);assert.equal(rest.length,0);assert.match(t.value,/^Resting pulse higher than three months ago$/);assert.equal(t.text,'64 bpm lately, 58 bpm then');
  assert.deepEqual(trends(rows.slice(0,60),TODAY),[]);
});
test('what a reading of the watch brought is said in words',async()=>{
  const {news,ago,asleep:pulseAsleep}=await import('../src/lib/fitness.mjs');
  const day=(o={})=>({today:TODAY,days:[{date:TODAY,...o}],past:[]});
  assert.match(news(day({steps:100}),day({steps:412})),/312 more steps/);assert.match(news(day(),day({sleep:{minutes:400}})),/^Slept 6h 40m/);
  assert.equal(typeof ago(Date.now()-5*6e4),'string');
  const d=made(1)[0],s=pulseAsleep(d,null);assert.ok(s.low>=48&&s.avg<60);assert.equal(pulseAsleep({date:TODAY},null),null);
});
test('one odd resting pulse is no change, and one subject is said once',async()=>{
  const {insights}=await import('../src/lib/insights.mjs');
  const of=first=>insights({days:Array.from({length:25},(_,i)=>({date:before(i),steps:6000,hr:{rest:first[i]??62}})),today:TODAY,goal:8000}).filter(f=>f.icon==='heart');
  assert.deepEqual(of([62,90,91]),[]);assert.deepEqual(of([90,62,62]),[]);
  assert.match(of([70,71,69])[0].value,/up 8 bpm/);
  const days=Array.from({length:140},(_,i)=>({date:before(i),hr:{rest:i<3?80:i<40?70:58}}));
  assert.equal(insights({days:days.slice(0,35),past:days.slice(35),today:TODAY,goal:8000}).filter(f=>f.icon==='heart').length,1);
});
test('a few odd days do not push all others into one shade',async()=>{
  const {scale}=await import('../src/lib/heat.mjs');
  const days=[...Array.from({length:12},(_,i)=>5+i),...Array.from({length:130},(_,i)=>30+i%10)],{level}=scale(days);
  const by=[1,2,3,4,5].map(n=>days.filter(d=>level(d)===n).length);
  assert.ok(Math.max(...by)<days.length*.4&&Math.min(...by)>5,by.join());assert.ok([...days].sort((a,b)=>a-b).every((d,i,s)=>!i||level(d)>=level(s[i-1])));
  assert.equal(level(0),0);
  const alike=scale([60,61,60,62,61,60,61]);assert.ok(alike.level(62)<=2);
  assert.equal(scale([40,40,40,40,40,20,90]).level(40),3);
  const {inReach}=await import('../src/lib/heat.mjs'),walks=[3000,3500,4000,4200,2500,0,3100];
  assert.equal(inReach(walks,8000),0,'a goal out of reach shades nothing');assert.equal(inReach([...walks,9000],8000),8000);assert.equal(inReach(walks,0),0);
});
