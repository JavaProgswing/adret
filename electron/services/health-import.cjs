// Days from before Adret, out of the export Xiaomi gives everyone of their own Mi Fitness account: a zip of CSV files,
// or one of those files unpacked. Every reading is a row with its kind in `Key` and the rest as JSON in `Value`.
// What the fields mean was checked against projects that read the same export: https://github.com/mauroemartinez/personal-health-pipeline
// and https://github.com/LilZeeCN/mi-health-exporter; no code is taken from them.
const fs=require('node:fs');
const path=require('node:path');
const {StringDecoder}=require('node:string_decoder');
const {entries}=require('./zip-file.cjs');

const KIND=name=>/hlth_center_(aggregated_fitness_data|fitness_data|sport_record)\.csv$/i.exec(name)?.[1].toLowerCase();
const MINUTE=60e3;
const iso=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
/** One line of CSV. Quotes inside a quoted cell are doubled. */
function cells(line){
  const out=[];let at=0;
  for(;;){
    if(line[at]==='"'){
      let end=at+1;while((end=line.indexOf('"',end))>=0&&line[end+1]==='"')end+=2;
      if(end<0)end=line.length;
      out.push(line.slice(at+1,end).replaceAll('""','"'));at=end+1;
    }else{const end=line.indexOf(',',at);out.push(line.slice(at,end<0?undefined:end));at=end<0?line.length:end;}
    if(line[at]!==',')return out;
    at++;
  }
}
const STAGES={2:'light',3:'deep',4:'rem',5:'awake'};
/** A night. Its stages are taken only when they add up to the minutes the same row gives, so a changed code shows. */
function night(v){
  const start=v.bedtime*1000,end=v.wake_up_time*1000;if(!(end>start))return null;
  const out={start,end,minutes:v.duration??v.total_duration,deep:v.sleep_deep_duration,light:v.sleep_light_duration,rem:v.sleep_rem_duration,awake:v.sleep_awake_duration};
  const stages=(Array.isArray(v.items)?v.items:[]).filter(i=>STAGES[i.state]&&i.end_time>i.start_time).map(i=>[STAGES[i.state],i.start_time*1000,i.end_time*1000]);
  const sum=kind=>stages.filter(s=>s[0]===kind).reduce((n,s)=>n+(s[2]-s[1])/MINUTE,0);
  if(stages.length&&['deep','light','rem'].every(k=>Math.abs(sum(k)-(out[k]||0))<=5+(out[k]||0)*.1))out.stages=stages;
  return out;
}

/** Mi Fitness cuts a night in two when someone is up for a while. Pieces less than an hour apart are one night. */
function longest(pieces){
  const nights=[],plus=(a,b)=>a===undefined&&b===undefined?undefined:(a||0)+(b||0);
  for(const p of [...pieces].sort((a,b)=>a.start-b.start||b.end-a.end)){
    const n=nights.at(-1);
    if(!n||p.start-n.end>60*MINUTE){nights.push({...p});continue;}
    // The same night twice, as the watch and the report tell it. The longer one is right.
    if(p.start<n.end-5*MINUTE){if(p.minutes>n.minutes)nights[nights.length-1]={...p};continue;}
    const up=Math.round((p.start-n.end)/MINUTE),stages=n.stages&&p.stages?[...n.stages,...(up>0?[['awake',n.end,p.start]]:[]),...p.stages]:undefined;
    nights[nights.length-1]={start:n.start,end:p.end,minutes:n.minutes+p.minutes,deep:plus(n.deep,p.deep),light:plus(n.light,p.light),rem:plus(n.rem,p.rem),awake:(n.awake||0)+(p.awake||0)+up,stages};
  }
  return nights.sort((a,b)=>b.minutes-a.minutes)[0];
}

/** Collects rows and says what they add up to by day. */
function collector(){
  const days={},totals={},last={};
  const day=date=>(days[date]||={steps:{},kcal:{},beats:{},strain:{},oxygen:[],workouts:[]});
  /** Both the watch and the phone may have counted the same walk, so each device is summed on its own. */
  const count=(box,sid,time,add)=>{const b=(box[sid]||={hours:Array(24).fill(0),meters:0,sum:0}),key=sid+add.kind;if(last[key]===time)return;last[key]=time;add.to(b);};
  function reading(row){
    const time=Number(row.Time)*1000;if(!(time>1e12&&time<4e12))return;
    const v=JSON.parse(row.Value),key=row.Key;
    if(/sleep/.test(key)){const n=night(v);if(!n)return;const d=day(iso(new Date(n.end)));(d.nights||=[]).push(n);return;}
    const at=new Date(time),half=at.getHours()*2+(at.getMinutes()>=30?1:0),d=()=>day(iso(at));
    if(key==='steps')count(d().steps,row.Sid,time,{kind:key,to:b=>{b.hours[at.getHours()]+=v.steps||0;b.meters+=v.distance||0;b.sum+=v.steps||0;}});
    else if(key==='calories')count(d().kcal,row.Sid,time,{kind:key,to:b=>{b.sum+=v.calories||0;}});
    else if(key==='heart_rate'){if(v.bpm>24&&v.bpm<231)(d().beats[half]||=[]).push(v.bpm);}
    else if(key==='resting_heart_rate'){if(v.bpm)d().rest=v.bpm;}
    else if(/^(single_)?stress$/.test(key)){if(v.stress>0)(d().strain[half]||=[]).push(v.stress);}
    else if(/^(single_)?spo2$/.test(key)){if(v.spo2>=50&&v.spo2<=100)d().oxygen.push(v.spo2);}
  }
  function report(row){
    if(row.Tag!=='daily_report')return;
    const v=JSON.parse(row.Value),bpm=x=>x?.bpm??x,t=(totals[new Date(Number(row.Time)*1000).toISOString().slice(0,10)]||={});
    if(row.Key==='steps')Object.assign(t,{steps:v.steps,meters:v.distance,kcal:v.calories});
    if(row.Key==='heart_rate')t.hr={rest:v.avg_rhr||undefined,avg:v.avg_hr,min:bpm(v.min_hr),max:bpm(v.max_hr)};
    if(row.Key==='stress')t.stress=v.avg_stress;
    if(row.Key==='spo2')t.spo2=v.avg_spo2;
    if(row.Key==='sleep'){const pieces=(v.segment_details||[]).map(s=>night({...v,...s,items:undefined})).filter(Boolean);if(pieces.length)t.sleep=longest(pieces);}
  }
  function workout(row){
    const v=JSON.parse(row.Value),at=(v.start_time||Number(row.Time))*1000;if(!(at>1e12))return;
    const name=String(row.Key||'workout').replace(/^(outdoor|indoor)_/,'').replaceAll('_',' ');
    day(iso(new Date(at))).workouts.push({at,name:name[0].toUpperCase()+name.slice(1),minutes:Math.round((v.duration||0)/60)||1,meters:v.distance,kcal:v.calories});
  }
  const mean=all=>all.reduce((a,b)=>a+b,0)/all.length,top=box=>Object.values(box).sort((a,b)=>b.sum-a.sum)[0],halves=box=>Object.entries(box).map(([h,all])=>[h*30,Math.round(mean(all))]).sort((a,b)=>a[0]-b[0]);
  function result(){
    const out={};
    for(const [date,d] of Object.entries(days)){
      const steps=top(d.steps),kcal=top(d.kcal),pulse=halves(d.beats),strain=halves(d.strain);let min=Infinity,max=0,sum=0,n=0;
      for(const all of Object.values(d.beats))for(const b of all){if(b<min)min=b;if(b>max)max=b;sum+=b;n++;}
      const hr=n||d.rest?{rest:d.rest,...n?{min,max,avg:sum/n}:{}}:undefined;
      out[date]={...steps?.sum?{steps:steps.sum,hours:steps.hours,meters:steps.meters||undefined}:{},...kcal?.sum?{kcal:kcal.sum}:{},hr,pulse:pulse.length?pulse:undefined,strain:strain.length?strain:undefined,
        stress:strain.length?mean(Object.values(d.strain).flat()):undefined,spo2:d.oxygen.length?mean(d.oxygen):undefined,sleep:d.nights&&longest(d.nights),workouts:d.workouts.length?d.workouts:undefined};
    }
    // The daily report fills what the single readings leave open.
    for(const [date,t] of Object.entries(totals)){const d=(out[date]||={});for(const [k,v] of Object.entries(t))if(v!==undefined&&(d[k]===undefined||k==='hr'))d[k]=k==='hr'?{...v,...JSON.parse(JSON.stringify(d.hr||{}))}:v;}
    return out;
  }
  return {take:{fitness_data:reading,aggregated_fitness_data:report,sport_record:workout},result};
}
/** A CSV that is not one of Xiaomi's own. */
const isTable=file=>/\.csv$/i.test(file)&&!KIND(path.basename(file));
/** Feeds one CSV through `take`, a row at a time. A row that does not read is skipped. */
function rows(stream,take,onBytes){
  return new Promise((done,fail)=>{
    const text=new StringDecoder('utf8');let rest='',head=null;
    const line=l=>{
      if(!l)return;
      const c=cells(l);
      if(!head){head=c.map(h=>h.replace(/^\uFEFF/,'').trim());if(!head.includes('Key')||!head.includes('Value'))throw Error('This file is not from Mi Fitness.');return;}
      try{take(Object.fromEntries(head.map((h,i)=>[h,c[i]])));}catch{/* one odd row */}
    };
    stream.on('data',b=>{
      onBytes?.(b.length);const parts=(rest+text.write(b)).split(/\r?\n/);rest=parts.pop();
      try{parts.forEach(line);}catch(e){stream.destroy(e);}
    });
    stream.on('end',()=>{try{line(rest+text.end());done();}catch(e){fail(e);}});stream.on('error',fail);
  });
}
/**
 * The days in an export: {date: day}. `file` is the zip, or one CSV out of it. An error with `password` means a
 * password is missing or wrong. `onShare` hears how much is read, from 0 to 1.
 */
async function read(file,{password,onShare}={}){
  if(isTable(file))return require('./health-table.cjs').read(file,cells);
  const zip=/\.zip$/i.test(file),all=zip?entries(file).filter(e=>KIND(e.name)):KIND(path.basename(file))?[{name:file,size:fs.statSync(file).size,open:()=>fs.createReadStream(file)}]:[];
  if(!all.length)throw Error(zip?'There is no Mi Fitness data in this zip.':'Choose the zip from Xiaomi, or a table that ends in .csv.');
  if(all.some(e=>e.locked)&&!password)throw Object.assign(Error('This zip needs the password from Xiaomi’s email.'),{password:true});
  const got=collector(),total=all.reduce((n,e)=>n+e.size,0)||1;let bytes=0,said=0;
  for(const e of all)await rows(e.open(password),got.take[KIND(e.name)],n=>{bytes+=n;if(bytes/total-said>.02){said=bytes/total;onShare?.(Math.min(1,said));}}).catch(error=>{
    // A wrong password that passes the first check comes out as nonsense a moment later.
    if(e.locked&&!error.password&&/header|distance|block|code|not from/i.test(error.message))throw Object.assign(Error('That is not the password of this file.'),{password:true});throw error;
  });
  return got.result();
}
module.exports={read,isTable,cells,night,longest};
