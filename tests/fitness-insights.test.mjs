import test from 'node:test';
import assert from 'node:assert/strict';
import {against,busiest,columnName,columns,insights,ranges,still,value} from '../src/lib/insights.mjs';
import {MEASURES,measure,place,word} from '../src/lib/health.mjs';
import {shift} from '../src/lib/fitness.mjs';

const TODAY='2026-05-20',hours=o=>Array.from({length:24},(_,h)=>o[h]||0);
const night=(date,from,minutes)=>{const start=+new Date(shift(date,-1)+'T00:00:00')+from*3600e3;return {start,end:start+minutes*60e3,minutes};};
/** `n` days up to today, newest first, each from `make(i)`. */
const make=(n,f)=>Array.from({length:n},(_,i)=>{const date=shift(TODAY,-i);return {date,...f(i,date)};});
const say=(days,more={})=>insights({days,today:TODAY,goal:8000,plan:{wake:'07:00',sleep:'23:30'},...more}).map(f=>f.value+' | '+f.text);

test('sitting counts between the first walk and the last, from three hours on',()=>{
  assert.deepEqual(still({hours:hours({7:400,9:300,14:500,18:900})}),[10,14]);
  assert.equal(still({hours:hours({9:300,12:500})}),null,'two quiet hours');assert.equal(still({hours:hours({9:300})}),null,'the evening is not sitting');assert.equal(still({}),null);
  assert.equal(busiest(make(4,()=>({hours:hours({9:10})}))),-1);assert.equal(busiest(make(5,()=>({hours:hours({9:10,18:90})}))),18);
});
test('nothing is said without the days for it',()=>{
  assert.deepEqual(say([]),[]);
  assert.deepEqual(say([{date:TODAY,steps:900,hours:hours({8:100,18:800})}]),['9 h without a walk | 09:00 to 18:00']);
});
test('short nights come first, with the bedtime that ends them',()=>{
  const all=say(make(20,(i,d)=>({steps:9000,sleep:night(d,23.5+(i%3)*.9,350)})));
  assert.equal(all[0],'5h 50m a night this week | In bed by 23:30 leaves 7h 30m');assert.ok(all.some(x=>/^Bedtimes 1h 50m apart \| From 23:30 to 01:20/.test(x)),all.join('\n'));
  assert.ok(say(make(7,(i,d)=>({sleep:night(d,23,450)}))).includes('7h 30m a night this week | Enough for most adults'));
});
test('a resting pulse that left its usual place is noticed',()=>{
  assert.ok(say(make(20,i=>({hr:{rest:i<4?66:58}}))).includes('Resting pulse up 8 bpm | 66 lately, usually 58'));
  assert.deepEqual(say(make(20,i=>({hr:{rest:i<4?60:58}}))),[]);
});
test('days after long and short nights are compared only with five of each',()=>{
  const days=make(12,(i,d)=>({sleep:night(d,23,i%2?460:350)})),work=Object.fromEntries(days.map((d,i)=>[d.date,i%2?200:140])),away=Object.fromEntries(days.map((d,i)=>[d.date,i%2?20:55]));
  const all=say(days,{work,away});
  assert.ok(all.includes('1h more work | After 7 hours of sleep or more'));assert.ok(all.includes('35m more on detours | After nights under 7 hours'));
  assert.equal(against(days.slice(0,9),d=>d.sleep.minutes>=420,d=>work[d.date]),null);
  assert.ok(!say(days.slice(0,8),{work,away}).some(x=>/After/.test(x)));
});
test('steps are set against the week before, the weekday and the goal',()=>{
  assert.ok(say(make(16,i=>({steps:i<8?5000:9000}))).some(x=>/^44% fewer steps \| 5,000 a day, 9,000 the week before/.test(x)));
  assert.ok(say(make(30,(i,d)=>({steps:new Date(d+'T12:00:00').getDay()===0?2000:7000}))).some(x=>/^Sundays are the stillest \| 2,000 steps, 7,000/.test(x)));
  assert.ok(say(make(7,()=>({steps:8200}))).some(x=>x==='7 of 7 days | Reached the goal this week'));
  assert.ok(insights({days:make(34,(i,d)=>({steps:4000+i*300,hours:hours({8:300,18:3700+i*300}),sleep:night(d,22+i%4,300+i*5),hr:{rest:50+i},stress:80-i*2})),today:TODAY,goal:8000}).length<=4);
});
test('a long view starts where the days do, in days, weeks or months',()=>{
  assert.deepEqual(ranges('2026-05-10',TODAY).map(r=>r.key),['30']);assert.deepEqual(ranges('2026-04-01',TODAY).map(r=>r.key),['30','90']);
  assert.deepEqual(ranges('2025-01-01',TODAY).map(r=>r.key),['30','90','365','all']);assert.deepEqual(ranges(undefined,TODAY).map(r=>r.key),['30']);
  const all=make(500,i=>({steps:i<1?1000:5000}));
  assert.equal(columns(all,TODAY,'90').length,90);
  const weeks=columns(all,TODAY,'365');assert.equal(weeks.length,52);assert.equal(weeks.at(-1).to,TODAY);assert.equal(value(weeks[0],d=>d.steps),5000);assert.match(columnName(weeks.at(-1),TODAY),/14.* to .*20/);
  const months=columns(all,TODAY,'all');assert.equal(months[0].date,'2025-01-01');assert.equal(months.at(-1).date,'2026-05-01');assert.equal(months.at(-1).to,TODAY);assert.equal(months.length,17);assert.match(columnName(months[0],TODAY),/2025/);
  assert.match(columnName(months.at(-1),TODAY),/2026/);assert.equal(columnName(columns(all,TODAY,'30').at(-2),TODAY),'Yesterday');assert.equal(value({days:[{}]},d=>d.steps),0);
});
test('a value reads on the scale it belongs to',()=>{
  const s=measure('stress');assert.deepEqual([25,26,50,80,81].map(v=>word(s,v)),['Relaxed','Mild','Mild','Medium','High']);
  assert.equal(word(measure('sleep'),400),'Below usual');assert.equal(word(measure('rest'),72),'Usual');assert.equal(word(measure('steps'),20000),'Usual');assert.equal(word(measure('far'),20000),'');
  assert.equal(place(measure('spo2'),70),0);assert.equal(place(s,50),.5);
  assert.ok(MEASURES.every(m=>!m.scale||m.source&&/^https:/.test(m.url)&&(m.good||m.parts)),'a range names its source');
});
