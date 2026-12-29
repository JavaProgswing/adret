// Learns from someone's own days what moves their pulse and stress. A ridge regression over half hours: time of day,
// class, work, steps, a short night, the weekend. It is judged on days it has not seen, and an effect is only named
// when it keeps its direction in nearly every reshuffle of the days, so a chance pattern stays unsaid. Plain functions
// over plain days; `health-patterns.cjs` feeds them.
const HALF=30;
const PARTS=[['night','Night',0,6],['morning','Morning',6,10],['midday','Midday',10,14],['afternoon','Afternoon',14,18],['evening','Evening',18,22],['late','Late',22,24]];
const mean=all=>all.length?all.reduce((a,b)=>a+b,0)/all.length:0;
const spread=all=>{const m=mean(all);return Math.sqrt(mean(all.map(v=>(v-m)**2)));};
const partOf=m=>PARTS.find(([,,from,to])=>m>=from*60&&m<to*60)[0];
const weekend=date=>[0,6].includes(new Date(date+'T12:00:00').getDay());
const shared=(a,b,[from,to])=>Math.max(0,Math.min(b,to)-Math.max(a,from));
const filled=(m,spans)=>spans.reduce((n,s)=>n+shared(m,m+HALF,s),0)>HALF/2;
/** Always the same numbers for the same days, so a finding does not come and go between two looks. */
function dice(seed){let s=seed;return ()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};}

// What a half hour is described by. The first is always there; the parts of the day are read against midday.
// Steps count by their square root: the first hundred raise a pulse more than the tenth. The hour before still shows.
const FEATURES=['one','night','morning','afternoon','evening','late','class','work','steps','before','short','weekend'];
const describe=s=>[1,...['night','morning','afternoon','evening','late'].map(p=>s.part===p?1:0),s.class?1:0,s.work?1:0,Math.sqrt(s.steps/1000),Math.sqrt((s.before||0)/1000),s.short?1:0,s.weekend?1:0];
/** Every waking half hour with a reading. `around` gives {work, classes} of a date as [from, to] in minutes. */
function samples(days,around,asleep){
  const out=[];
  for(const day of days){
    if(!day.pulse&&!day.strain)continue;
    const {work=[],classes=[]}=around(day.date),nights=asleep(day),by=new Map();
    for(const [list,name] of [[day.pulse,'pulse'],[day.strain,'stress']])for(const [m,v] of list||[]){
      if(filled(m,nights))continue;
      if(!by.has(m))by.set(m,{date:day.date,m,part:partOf(m),class:filled(m,classes),work:filled(m,work),steps:day.hours?.[Math.floor(m/60)]||0,before:day.hours?.[Math.floor(m/60)-1]||0,short:day.sleep?.minutes<360,weekend:weekend(day.date)});
      by.get(m)[name]=v;
    }
    out.push(...by.values());
  }
  return out;
}

/** Solves A·x = b for a small symmetric A, by elimination. */
function solve(A,b){
  const n=b.length,M=A.map((row,i)=>[...row,b[i]]);
  for(let i=0;i<n;i++){
    let top=i;for(let r=i+1;r<n;r++)if(Math.abs(M[r][i])>Math.abs(M[top][i]))top=r;
    [M[i],M[top]]=[M[top],M[i]];if(Math.abs(M[i][i])<1e-9)return null;
    for(let r=0;r<n;r++)if(r!==i){const f=M[r][i]/M[i][i];if(f)for(let c=i;c<=n;c++)M[r][c]-=f*M[i][c];}
  }
  return M.map((row,i)=>row[n]/row[i]);
}
/** The sums a day adds to the regression. Days are the unit, because half hours of one day are alike. */
function sums(rows,target){
  const n=FEATURES.length,s={xx:Array.from({length:n},()=>Array(n).fill(0)),xy:Array(n).fill(0),rows:[]};
  for(const r of rows){const x=describe(r),y=r[target];s.rows.push([x,y]);for(let i=0;i<n;i++){s.xy[i]+=x[i]*y;for(let j=0;j<n;j++)s.xx[i][j]+=x[i]*x[j];}}
  return s;
}
function train(all){
  const n=FEATURES.length,A=Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>i===j&&i?4:0)),b=Array(n).fill(0);
  for(const s of all)for(let i=0;i<n;i++){b[i]+=s.xy[i];for(let j=0;j<n;j++)A[i][j]+=s.xx[i][j];}
  return solve(A,b);
}
const predict=(w,x)=>x.reduce((n,v,i)=>n+v*w[i],0);
const EFFECTS={class:'In class',work:'At work',steps:'A thousand steps in an hour',short:'After under six hours of sleep',weekend:'At weekends',morning:'Mornings',afternoon:'Afternoons',evening:'Evenings',late:'After 22:00'};
/**
 * What moves `target` ('pulse' or 'stress'), or null without two weeks of readings. `score` is the share of the ups and
 * downs it gets right on days left out of the learning, from 0 to 1. `effects` are the sure ones, strongest first.
 */
function learn(all,target){
  const by=new Map();for(const s of all)if(s[target]>0){if(!by.has(s.date))by.set(s.date,[]);by.get(s.date).push(s);}
  const days=[...by.entries()].filter(([,r])=>r.length>=4).sort((a,b)=>a[0].localeCompare(b[0]));if(days.length<14)return null;
  const data=days.map(([,r])=>sums(r,target)),random=dice(7),fold=data.map((_,i)=>i%5);let off=0,plain=0;
  for(let k=0;k<5;k++){
    const seen=data.filter((_,i)=>fold[i]!==k),w=train(seen),level=mean(seen.flatMap(s=>s.rows.map(r=>r[1])));if(!w)return null;
    for(const s of data.filter((_,i)=>fold[i]===k))for(const [x,y] of s.rows){off+=(y-predict(w,x))**2;plain+=(y-level)**2;}
  }
  const weights=train(data),draws=[];if(!weights)return null;
  for(let i=0;i<200;i++){const w=train(data.map(()=>data[Math.floor(random()*data.length)]));if(w)draws.push(w);}
  // Steps come in every amount: many against hardly any. Everything else is there or not.
  const much=(key,v)=>key==='steps'?v>=.7:v>0,little=(key,v)=>key==='steps'?v<=.35:!v;
  const least=target==='pulse'?2:3,strange=target==='pulse'?5:10,effects=Object.keys(EFFECTS).map(key=>{
    const i=FEATURES.indexOf(key),value=weights[i],seen=data.filter(s=>s.rows.some(([x])=>much(key,x[i]))).length,other=data.filter(s=>s.rows.some(([x])=>little(key,x[i]))).length;
    return {key,name:EFFECTS[key],value:Math.round(value),days:seen,sure:Math.min(seen,other)>=5?draws.filter(w=>Math.sign(w[i])===Math.sign(value)).length/draws.length:0};
  }).filter(e=>e.sure>=.95&&Math.abs(e.value)>=least).sort((a,b)=>Math.abs(b.value)-Math.abs(a.value));
  // How far a whole day usually is from what was expected of it.
  const apart=days.map(([date],i)=>({date,by:mean(data[i].rows.map(([x,y])=>y-predict(weights,x))),n:data[i].rows.length})),width=spread(apart.map(d=>d.by));
  return {days:days.length,readings:data.reduce((n,s)=>n+s.rows.length,0),score:Math.max(0,1-off/plain),effects,odd:apart.filter(d=>d.n>=8&&Math.abs(d.by)>=Math.max(strange,2*width)).map(d=>({date:d.date,by:Math.round(d.by)}))};
}

/** Pulse, stress and steps by the hour, on weekdays and weekends: the middle value and the half of days around it. */
function profile(days,asleep=()=>[]){
  const middle=(all,q)=>{const s=[...all].sort((a,b)=>a-b);return s.length?s[Math.min(s.length-1,Math.floor(q*s.length))]:0;};
  const one=some=>{
    const hours=Array.from({length:24},()=>({pulse:[],stress:[],steps:[]})),parts=PARTS.map(([key,name,from,to])=>({key,name,from,to,pulse:[],stress:[],steps:[]}));
    for(const d of some){
      const nights=asleep(d);
      for(const [list,name] of [[d.pulse,'pulse'],[d.strain,'stress']])for(const [m,v] of list||[]){hours[Math.floor(m/60)][name].push(v);if(!filled(m,nights))parts.find(p=>m>=p.from*60&&m<p.to*60)[name].push(v);}
      if(d.hours&&!d.today){d.hours.forEach((n,h)=>hours[h].steps.push(n));for(const p of parts)p.steps.push(d.hours.slice(p.from,p.to).reduce((a,b)=>a+b,0));}
    }
    const say=(all,least)=>all.length>=least?Math.round(middle(all,.5)):0;
    return {days:some.length,hours:hours.map((h,hour)=>({hour,pulse:say(h.pulse,4),low:h.pulse.length>=4?middle(h.pulse,.25):0,high:h.pulse.length>=4?middle(h.pulse,.75):0,stress:say(h.stress,4),steps:h.steps.length?Math.round(mean(h.steps)):0})),
      parts:parts.map(({pulse,stress,steps,...p})=>({...p,pulse:say(pulse,5),stress:say(stress,5),steps:steps.length?Math.round(mean(steps)):0}))};
  };
  return {weekdays:one(days.filter(d=>!weekend(d.date))),weekends:one(days.filter(d=>weekend(d.date)))};
}

/** The usual week by the hour: [weekday from Monday][hour] for each measure, 0 where three readings are missing. */
function week(days,around){
  const box=()=>Array.from({length:7},()=>Array.from({length:24},()=>[])),all={pulse:box(),stress:box(),steps:box(),work:box()};
  for(const d of days){
    const w=(new Date(d.date+'T12:00:00').getDay()+6)%7;
    for(const [list,name] of [[d.pulse,'pulse'],[d.strain,'stress']])for(const [m,v] of list||[])all[name][w][Math.floor(m/60)].push(v);
    if(d.today)continue;
    d.hours?.forEach((n,h)=>all.steps[w][h].push(n));
    const {work=[]}=around(d.date);for(let h=0;h<24;h++)all.work[w][h].push(work.reduce((n,s)=>n+shared(h*60,h*60+60,s),0));
  }
  const usual=v=>v.length>=3?Math.round(mean(v)):0,by=make=>Object.fromEntries(Object.entries(all).map(([k,rows])=>[k,make(rows)]));
  return {...by(rows=>rows.map(r=>r.map(usual))),day:by(rows=>Array.from({length:24},(_,h)=>usual(rows.flatMap(r=>r[h]))))};
}

// Pairs worth asking about. `lag` looks at the day after.
const PAIRS=[
  {key:'work-stress',a:'work',b:'stress',more:'the days with the most work',less:'the ones with the least'},
  {key:'steps-stress',a:'steps',b:'stress',more:'the days with the most steps',less:'the ones with the fewest'},
  {key:'steps-rest',a:'steps',b:'rest',lag:1,more:'the day after many steps',less:'after few'},
  {key:'steps-sleep',a:'steps',b:'sleep',lag:1,more:'the night after many steps',less:'after few'},
  {key:'work-steps',a:'work',b:'steps',more:'the days with the most work',less:'the ones with the least'},
  {key:'sleep-stress',a:'sleep',b:'stress',more:'after the longest nights',less:'after the shortest'},
  {key:'sleep-rest',a:'sleep',b:'rest',more:'after the longest nights',less:'after the shortest'},
  {key:'sleep-work',a:'sleep',b:'work',more:'after the longest nights',less:'after the shortest'},
  {key:'away-sleep',a:'away',b:'sleep',lag:1,more:'the night after the most distraction',less:'after the least'},
];
// How far apart the two ends have to be before it matters to anyone.
const LEAST={stress:3,steps:800,rest:2,sleep:20,work:25};
const ranks=all=>{const order=all.map((v,i)=>[v,i]).sort((a,b)=>a[0]-b[0]),out=[];for(let i=0;i<order.length;){let j=i;while(j<order.length&&order[j][0]===order[i][0])j++;for(let k=i;k<j;k++)out[order[k][1]]=(i+j-1)/2;i=j;}return out;};
const along=(a,b)=>{const x=mean(a),y=mean(b);let up=0,xx=0,yy=0;for(let i=0;i<a.length;i++){up+=(a[i]-x)*(b[i]-y);xx+=(a[i]-x)**2;yy+=(b[i]-y)**2;}return xx&&yy?up/Math.sqrt(xx*yy):0;};
/**
 * Which measures of whole days go together. `days` are {date, steps, sleep, rest, stress, work, away}. A pair needs
 * twenty days and has to beat 999 shuffles, counted against how many pairs were tried. Together is not because of.
 */
function together(days){
  const by=new Map(days.map(d=>[d.date,d])),random=dice(11),tried=[];
  const next=date=>{const d=new Date(date+'T12:00:00');d.setDate(d.getDate()+1);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
  for(const p of PAIRS){
    const rows=days.map(d=>[d[p.a],(p.lag?by.get(next(d.date)):d)?.[p.b]]).filter(([a,b])=>a>0&&b>0);if(rows.length<20)continue;
    const x=ranks(rows.map(r=>r[0])),y=ranks(rows.map(r=>r[1])),r=along(x,y),mix=[...y];let beaten=0;
    for(let i=0;i<999;i++){for(let k=mix.length-1;k>0;k--){const j=Math.floor(random()*(k+1));[mix[k],mix[j]]=[mix[j],mix[k]];}if(Math.abs(along(x,mix))>=Math.abs(r))beaten++;}
    const sorted=[...rows].sort((a,b)=>a[0]-b[0]),third=Math.floor(rows.length/3);
    tried.push({...p,r,chance:(beaten+1)/1000,days:rows.length,high:mean(sorted.slice(-third).map(v=>v[1])),low:mean(sorted.slice(0,third).map(v=>v[1]))});
  }
  // The more that is tried, the more a single hit has to show.
  return tried.sort((a,b)=>a.chance-b.chance).filter((p,i,all)=>all.slice(0,i+1).every((q,k)=>q.chance<=.02/(tried.length-k))&&Math.abs(p.high-p.low)>=LEAST[p.b]).map(({key,a,b,lag,more,less,r,days,high,low})=>({key,a,b,lag:lag||0,more,less,r:Math.round(r*100)/100,days,high,low}));
}
module.exports={samples,learn,profile,week,together,solve,PARTS,partOf,weekend,filled};
