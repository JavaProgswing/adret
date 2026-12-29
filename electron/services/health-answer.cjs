// Exact answers to the usual questions about pulse, stress, sleep and steps. They are worked out from the days, not
// written by a model, so a number is never made up. What this cannot answer goes to the model with health-brief's lines.
const {long,clock}=require('./health-day.cjs');
const {named}=require('./health-brief.cjs');

const mean=v=>v.length?v.reduce((a,b)=>a+b,0)/v.length:0,round=n=>Math.round(n).toLocaleString('en-US');
const WHAT=[
  {key:'stress',is:/\bstress/,name:'stress',read:d=>d.stress,say:round,more:['higher','lower'],near:2},
  {key:'pulse',is:/\b(pulse|heart ?(rate|beats?)?|hr|bpm)\b/,name:'pulse',read:d=>d.hr?.avg,say:n=>round(n)+' bpm',more:['higher','lower'],near:2},
  {key:'sleep',is:/\b(sle(ep|pt|eping)|nights?)\b/,name:'sleep',read:d=>d.sleep?.minutes,say:long,more:['more','less'],near:10},
  {key:'steps',is:/\b(steps|walk(ed|ing)?|active|moved?)\b/,name:'steps',read:d=>d.steps,say:round,more:['more','fewer'],near:300},
];
const RESTING={key:'pulse',name:'resting pulse',read:d=>d.hr?.rest,say:n=>round(n)+' bpm',more:['higher','lower'],near:1.5,resting:true};
// Advice needs more than numbers, and a worry needs more than an app.
const OPEN=/\b(why|should|could|how can|how do i (get|make|lower|improve|sleep|reduce)|improve|better|reduce|lower my|raise|advice|tips?|mean|think)\b/;
const WORRY=/\b(doctor|condition|disease|disorder|ok(ay)?|normal|healthy|bad|too (high|low|fast|slow)|dangerous|worr(y|ied)|wrong|pain|chest|faint(ed|ing)?|dizzy|breathless|palpitations?|arrhythmia|attack)\b/;
const URGENT=/\b(pain|chest|faint(ed|ing)?|breathless|can'?t breathe|attack)\b/;
const PARTS=[['morning',/\bmornings?\b/],['midday',/\b(midday|noon|lunch)\b/],['afternoon',/\bafternoons?\b/],['evening',/\bevenings?\b/],['late',/\blate\b/],['night',/\bat night\b/]];
const DOES=[['class',/\b(class(es)?|college|lectures?|lab)\b/],['work',/\b(work(ing)?|focus(ing)?|coding|study(ing)?)\b/],['asleep',/\basleep\b/],['move',/\b(on the move)\b/],['free',/\bfree time\b/]];
const cap=t=>t[0].toUpperCase()+t.slice(1),back=(date,n)=>{const d=new Date(date+'T12:00:00');d.setDate(d.getDate()-n);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
const day=(date,today)=>date===today?'Today':date===back(today,1)?'Yesterday':new Date(date+'T12:00:00').toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long'});
const span=(from,to)=>`${clock(from*60)} to ${clock(to*60%1440)}`;
const against=(m,now,was,when)=>Math.abs(now-was)<m.near?`about the same as ${when} (${m.say(was)})`:`${m.say(Math.abs(now-was))} ${m.more[now>was?0:1]} than ${when} (${m.say(was)})`;

/** One measure over the last week against the four weeks before, or nothing without readings. */
function lately(m,days,today){
  const sleep=m.key==='sleep',values=(from,to)=>days.filter(d=>d.date<=back(today,from)&&d.date>back(today,to)&&(sleep||d.date<today)).map(m.read).filter(v=>v>0);
  return {now:values(0,8-sleep),was:values(8,36)};
}
const four=(days,today)=>[WHAT[2],RESTING,WHAT[0],WHAT[3]].map(m=>({m,...lately(m,days,today)})).filter(x=>x.now.length).map(({m,now,was})=>`- ${cap(m.name)}: **${m.say(mean(now))}** ${m.key==='sleep'?'a night':m.key==='steps'?'a day':'on average'}${was.length>=5?`, ${against(m,mean(now),mean(was),'in the four weeks before')}`:''}`);
/** Markdown, or null when the question is an open one. `days` from the newest on, `p` from health-patterns. */
function answer(text,{today,days,p,plan}){
  const t=String(text).toLowerCase(),week=()=>four(days,today).join('\n');
  if(WORRY.test(t))return `${URGENT.test(t)?'If you have chest pain, trouble breathing or have fainted, call emergency services now. Do not wait for a watch.\n\n':''}I cannot judge that, and a watch on the wrist is not a medical test. A doctor can. These are the numbers of your last week to bring along:\n\n${week()||'- Nothing was measured'}`;
  if(/\b(tired|exhausted|sleepy|how('s| is) my (health|fitness)|how am i doing)\b/.test(t)&&!/\bhow (can|do)\b/.test(t))return week()?`${/\b(tired|exhausted|sleepy)\b/.test(t)?'The numbers cannot say why. What changed in the last week:':'Your last week:'}\n\n${week()}`:null;
  if(/\b(today|tonight|now)\b/.test(t)&&/\b(should|plan|what (do|can|to)|next|when)\b/.test(t)&&plan?.items?.length)return `${plan.title}.${plan.why?` ${plan.why}.`:''}\n\n${plan.items.map(i=>`- **${i.name}**: ${i.text}`).join('\n')}`;
  if(OPEN.test(t))return null;
  const asked=WHAT.filter(w=>w.is.test(t)),m=asked.length&&(asked[0].key==='pulse'&&/\bresting\b/.test(t)?RESTING:asked[0]);if(!m)return null;
  const want=named(t,today),night=/\blast night\b/.test(t),full=days.filter(d=>d.date<today||m.key==='sleep'),out=[],values=all=>all.map(m.read).filter(v=>v>0);

  if(night||want.days.length){
    for(const date of night?[today]:want.days){
      const d=days.find(x=>x.date===date),s=d?.sleep;
      if(m.key==='sleep')out.push(s?`**${night?'Last night':day(date,today)}: ${long(s.minutes)}**, from ${clock(new Date(s.start).getHours()*60+new Date(s.start).getMinutes())} to ${clock(new Date(s.end).getHours()*60+new Date(s.end).getMinutes())}.${d.nap?` And a nap of ${long(d.nap.minutes)}.`:''}`:`Nothing measured for ${night?'last night':day(date,today)}.`);
      else out.push(d&&m.read(d)?`**${day(date,today)}: ${m.say(m.read(d))}**${d.hr&&m.key==='pulse'&&!m.resting?`, between ${d.hr.min} and ${d.hr.max}`:''}.`:`No ${m.name} measured on ${day(date,today)}.`);
    }
    const month=values(full.filter(d=>d.date>back(today,31)));if(month.length>=5)out.push(`Your average over the last 30 days is ${m.say(mean(month))}.`);
    return out.join('\n\n');
  }
  if(want.months.length){
    const all=want.months.sort().map(key=>({name:new Date(key+'-15T12:00:00').toLocaleDateString('en-GB',{month:'long'}),v:values(full.filter(d=>d.date.startsWith(key)))}));
    out.push(...all.map(a=>`- **${a.name}: ${a.v.length?m.say(mean(a.v))+'**, over '+a.v.length+(a.v.length===1?' day':' days'):'nothing measured**'}`));
    const both=all.filter(a=>a.v.length>=3).slice(-2);
    return `Daily average ${m.name}:\n\n`+out.join('\n')+(both.length===2?`\n\nIn ${both[1].name} it was ${against(m,mean(both[1].v),mean(both[0].v),'in '+both[0].name)}.`:'');
  }
  const recent=()=>{
    const {now,was}=lately(m,days,today);
    if(!now.length)return `No ${m.name} was measured in the last week.${was.length?` In the four weeks before it was ${m.say(mean(was))} on average.`:''}`;
    return `**${m.say(mean(now))} ${m.key==='sleep'?'a night':m.key==='steps'?'a day':'on average'}** over the last week, from ${now.length} ${m.key==='sleep'?'night':'day'}${now.length===1?'':'s'}.${was.length>=5?` That is ${against(m,mean(now),mean(was),'in the four weeks before')}.`:''}`;
  };
  if(/\b(lately|recently|this week|these days)\b/.test(t))out.push(recent());
  const usual=p?.usual,parts=PARTS.filter(([,is])=>is.test(t)).map(([key])=>key),does=DOES.filter(([,is])=>is.test(t)).map(([key])=>key),peak=/\b(when|what time|which (hour|time|part)|highest|lowest|most|least|peak)\b/.test(t),goes=/\b(goes? with|go together|depend|affect|link)/.test(t),weekends=/\bweekends?\b/.test(t);
  if(usual&&m.key!=='sleep'&&!m.resting){
    const part=(u,key)=>u.parts.find(x=>x.key===key),kinds=[['on weekdays',usual.weekdays],['at weekends',usual.weekends]].filter(([,u])=>u.days>=4);
    for(const key of parts){
      const got=kinds.map(([when,u])=>[when,part(u,key)]).filter(([,x])=>x?.[m.key]);const x=got[0]?.[1];
      if(!x)out.push(`There are too few readings from ${key==='late'?'late evenings':key+'s'}.`);
      else out.push(`**${x.name==='Late'?'Late evenings':x.name+'s'} (${span(x.from,x.to)}): ${got.map(([when,y])=>`${m.say(y[m.key])} ${when}`).join(', ')}.**`);
    }
    if(parts.length){const u=kinds[0]?.[1],rest=u?.parts.filter(x=>!parts.includes(x.key)&&x.key!=='night'&&x[m.key]);if(rest?.length)out.push(`Rest of a weekday: ${rest.map(x=>`${x.name.toLowerCase()} ${m.say(x[m.key])}`).join(', ')}.`);}
    if(peak||weekends&&!parts.length)for(const [when,u] of kinds.filter(([w])=>!weekends||w==='at weekends')){
      // Asleep is always the lowest, which is no answer.
      const h=u.hours.filter(x=>x[m.key]&&x.hour>=7&&x.hour<23).sort((a,b)=>b[m.key]-a[m.key]);
      if(h.length>=6)out.push(`${cap(when)} it is highest from ${span(h[0].hour,h[0].hour+1)} (**${m.say(h[0][m.key])}**) and lowest from ${span(h.at(-1).hour,h.at(-1).hour+1)} (${m.say(h.at(-1)[m.key])}).`);
    }
    if((goes||does.length)&&m.key!=='steps'){
      const rows=(p.moments||[]).filter(x=>x[m.key]);
      if(does.includes('class')&&!rows.some(x=>x.key==='class'))out.push('There is no timetable for these days, so I cannot say anything about classes yet.');
      if(rows.length>1)out.push(`Average ${m.name}: ${rows.map(x=>`${does.includes(x.key)?'**':''}${x.name.toLowerCase()} ${m.say(x[m.key])}${does.includes(x.key)?'**':''}`).join(', ')}.`);
    }
  }
  if(goes||does.length||asked.length>1){
    const own=[m.key,'work'].filter((k,i)=>i===0||does.includes('work')),sure=(p?.[m.key]?.effects||[]).filter(e=>!does.length||does.includes(e.key));
    for(const e of sure)out.push(`${e.name}: ${m.name} ${Math.abs(e.value)}${m.key==='pulse'?' bpm':''} ${e.value>0?'higher':'lower'} than at the same hours without, over ${e.days} days.`);
    const say={stress:round,steps:n=>round(Math.round(n/100)*100),sleep:long,work:long,rest:n=>round(n)+' bpm'},name={stress:'Stress',steps:'Steps',sleep:'Sleep',work:'Work',rest:'Resting pulse'};
    const pairs=(p?.together||[]).filter(x=>own.some(k=>[x.a,x.b].includes(k==='pulse'?'rest':k)));
    for(const x of pairs)out.push(`${name[x.b]}: ${say[x.b](x.high)} ${/^the days/.test(x.more)?'on ':''}${x.more}, ${say[x.b](x.low)} ${/^the ones/.test(x.less)?'on ':''}${x.less}.`);
    if(!sure.length&&!pairs.length)out.push('Beyond these averages nothing holds up firmly enough in your days to call it a pattern.');
  }
  if(!out.length)out.push(recent());
  const {now}=lately(m,days,today);
  if(m.key==='sleep'&&now.length>=3)out.push(`${now.filter(v=>v>=420).length} of ${now.length} nights had 7 hours or more. The shortest was ${long(Math.min(...now))}.`);
  return out.join('\n\n');
}
module.exports={answer};
