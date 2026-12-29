// Days out of a plain table: a CSV with a header and one row per day. For everything that has no export Adret knows,
// such as an older watch whose days were written down by hand. `docs/USAGE.md` lists the columns.
const fs=require('node:fs');

const NAMES={
  date:['date','day'],steps:['steps'],km:['km','distance km','distance'],meters:['meters','metres','m','distance m'],miles:['miles','mi','distance mi','distance miles'],kcal:['calories','kcal','calories kcal'],
  rest:['resting pulse','resting heart rate','resting hr'],min:['lowest pulse','min heart rate','min hr'],max:['highest pulse','max heart rate','max hr'],avg:['average pulse','pulse','heart rate','average heart rate','avg hr'],
  spo2:['oxygen','blood oxygen','spo2'],stress:['stress'],hrv:['heart rate variability','variability','hrv'],
  bed:['asleep','bedtime','fell asleep'],up:['awake at','woke up','wake up'],slept:['sleep'],deep:['deep','deep sleep'],light:['light','light sleep'],rem:['rem','rem sleep'],awake:['awake','awake time'],
};
const BIG=5e6;
const known=head=>{const h=head.replace(/^\uFEFF/,'').toLowerCase().replace(/[()_%]/g,' ').replace(/\s+/g,' ').trim();return Object.keys(NAMES).find(k=>NAMES[k].includes(h));};
const number=text=>{const t=String(text??'').replace(/[\s%]|,(?=\d{3}\b)/g,'').replace(',','.');return /^\d+(\.\d+)?$/.test(t)?Number(t):undefined;};
/** Minutes out of "7h 12m", "7:12" or a plain number of minutes. */
function minutes(text){
  const t=String(text??'').trim(),m=/^(\d{1,2}):(\d\d)$/.exec(t)||/^(?=\d)(?:(\d{1,2})\s*h\w*)?\s*(?:(\d{1,3})\s*m\w*)?$/i.exec(t);
  return m?Number(m[1]||0)*60+Number(m[2]||0):number(t);
}
/** A time of day as minutes after midnight. */
function clock(text){
  const m=/^(\d{1,2})[:.](\d\d)\s*(am|pm)?$/i.exec(String(text??'').trim());if(!m)return undefined;
  const h=m[3]?Number(m[1])%12+(/pm/i.test(m[3])?12:0):Number(m[1]),min=Number(m[2]);
  return h<24&&min<60?h*60+min:undefined;
}
/** The night that ended on `date`. Someone who fell asleep later in the day than they woke up did so the evening before. */
function night(date,row){
  const bed=clock(row.bed),up=clock(row.up);if(bed===undefined||up===undefined)return undefined;
  const at=(m,back)=>{const d=new Date(date+'T00:00:00');d.setDate(d.getDate()-back);d.setMinutes(m);return +d;};
  return {start:at(bed,bed>=up?1:0),end:at(up,0),minutes:minutes(row.slept),deep:minutes(row.deep),light:minutes(row.light),rem:minutes(row.rem),awake:minutes(row.awake)};
}
function day(row){
  const meters=number(row.meters),km=number(row.km),miles=number(row.miles);
  return {steps:number(row.steps),meters:meters??(km===undefined?miles===undefined?undefined:miles*1609.34:km*1000),kcal:number(row.kcal),spo2:number(row.spo2),stress:number(row.stress),hrv:number(row.hrv),
    hr:{rest:number(row.rest),min:number(row.min),max:number(row.max),avg:number(row.avg)},sleep:night(row.date,row)};
}
/** The days in a table: {date: day}. Columns it does not know and rows without a date are left out. */
function read(file,cells){
  if(fs.statSync(file).size>BIG)throw Error('This table is too big. One row for each day is enough.');
  const lines=fs.readFileSync(file,'utf8').split(/\r?\n/).filter(l=>l.trim()),head=lines.shift()||'',mark=[';','\t'].find(m=>head.includes(m)&&!head.includes(','));
  const split=l=>mark?l.split(mark):cells(l),columns=split(head).map(known);
  if(!columns.includes('date')||columns.filter(Boolean).length<2)throw Error('This table needs a first row with “date” and what was measured, such as “steps”.');
  const out={};
  for(const l of lines){
    const c=split(l),row=Object.fromEntries(columns.map((k,i)=>[k,c[i]?.trim()]).filter(([k])=>k));
    if(/^\d{4}-\d\d-\d\d$/.test(row.date||'')&&!Number.isNaN(+new Date(row.date+'T12:00:00')))out[row.date]=day(row);
  }
  if(!Object.keys(out).length)throw Error('No row has a date like 2026-03-05.');
  return out;
}
module.exports={read,minutes,clock};
