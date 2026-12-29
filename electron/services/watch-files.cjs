// The activity files a Xiaomi or Redmi watch keeps, read into plain numbers. Written from the format notes in
// Gadgetbridge (https://codeberg.org/Freeyourgadget/Gadgetbridge); no code is taken from it.
const zlib=require('node:zlib');

const MINUTE=60e3;
/** The seven bytes that name a file. `kind` is what it holds, `part` whether it is every minute or a summary. */
function name(b){
  const flags=b[6],sport=flags>>7,what=(flags>>2)&31;
  return {at:b.readInt32LE(0)*1000,zone:b.readInt8(4)*15,version:b[5],kind:sport?'sport':{0:'day',3:'stages',6:'manual',8:'sleep'}[what]||'other',part:['minutes','summary','route'][flags&3]||'other'};
}
/** Whole files end with a checksum of everything before it. */
const whole=b=>b.length>=13&&(zlib.crc32?zlib.crc32(b.subarray(0,-4)):crc32(b.subarray(0,-4)))===b.readUInt32LE(b.length-4);
function crc32(b){let c=~0;for(const x of b){c^=x;for(let i=0;i<8;i++)c=(c>>>1)^(c&1?0xEDB88320:0);}return ~c>>>0;}
const dayOf=(at,zone)=>new Date(at+zone*MINUTE).toISOString().slice(0,10);
const bit=(map,i)=>((map[i>>3]||0)>>(7-(i&7)))&1;

// Every slot takes its room in the file, whether the watch filled it or not. Unnamed ones are skipped.
const DAY=[['steps',4],['active',2],['',1],['rest',1],['max',1],['',4],['min',1],['',4],['avg',1],['stress',1],['',1],['',1],['',3],['kcal',2],['',2],['',1],['',1],['',4],['',1],['',4],['spo2',1]];
function daySummary(b,id){
  const head={2:2,3:3,4:3,5:4}[id.version];if(!head)return null;
  const map=b.subarray(8,8+head),out={},slots=id.version===2?15:DAY.length;let at=8+head;
  for(let i=0;i<slots;i++){
    const [key,size]=DAY[i];if(at+size>b.length-4)break;
    if(key&&bit(map,i))out[key]=b.readUIntLE(at,size);
    at+=size;
  }
  return {date:dayOf(id.at,id.zone),day:{steps:out.steps,kcal:out.active,hr:clean({rest:out.rest,min:out.min,max:out.max,avg:out.avg}),stress:out.stress,spo2:out.spo2}};
}
const clean=o=>{const kept=Object.fromEntries(Object.entries(o).filter(([,v])=>v));return Object.keys(kept).length?kept:undefined;};

// One record a minute. Four bits for each group say whether it is there and which of its values count.
function dayMinutes(b,id){
  const head={1:4,2:4,3:5,4:6}[id.version];if(!head)return [];
  const map=b.subarray(8,8+head),end=b.length-4,out=[];let at=8+head,minute=id.at;
  while(at<end){
    let group=-1;
    const take=size=>{
      group++;
      const nibble=group<head*2?(map[group>>1]>>(group&1?0:4))&15:0;
      if(group<head*2&&!(nibble&8))return null;
      if(at+size>end)throw Error('short');
      const value=b.readUIntLE(at,size);at+=size;
      return group<head*2?{value,first:nibble&4,second:nibble&2,third:nibble&1}:null;
    };
    const m={at:minute};
    try{
      const steps=take(2),extra=steps?.second&&steps.value&0x4000;if(steps?.third)m.steps=steps.value&0x3fff;
      const kcal=take(1);if(kcal?.second)m.kcal=kcal.value&0x3f;
      take(1);
      const far=take(2);if(far?.first)m.meters=far.value;
      const pulse=take(1);if(pulse?.first&&pulse.value>0&&pulse.value<255)m.bpm=pulse.value;
      take(1);take(2);
      if(id.version>=3){const o=take(1);if(o?.first&&o.value)m.spo2=o.value;const s=take(1);if(s?.first&&s.value!==255)m.stress=s.value;}
      if(extra)at++;
      if(id.version>=4){take(2);take(2);}
    }catch{break;}
    out.push(m);minute+=MINUTE;
  }
  return out;
}

const STAGE={0:'awake',1:'light',2:'deep',3:'rem'},MARK=Buffer.from([0xfb,0xfa,0xfc,0xff]);
function sleep(b,id){
  if(id.version<1||id.version>5)return null;
  const head=id.version===5?2:1,map=b.subarray(8,8+head);let at=8+head,slot=3;
  const unfinished=b[at];const start=b.readInt32LE(at+1)*1000,end=b.readInt32LE(at+5)*1000;at+=9;
  if(id.version>=4){if(bit(map,slot))at++;slot++;}
  if(id.version>=5){at+=17;slot+=5;}
  for(const size of id.version>=3?[1,1,4]:[1,1]){
    if(bit(map,slot)){const count=b.readInt16LE(at+2);at+=4;if(count>0)at+=(id.version>=2?4:0)+count*size;}
    slot++;
  }
  const night={start,end,done:!unfinished,stages:[]};
  while((at=b.indexOf(MARK,at))>=0&&at+17<=b.length){
    const time=Number(b.readBigInt64LE(at+5)),type=b[at+14],size=b.readUInt16BE(at+15),from=at+17;
    at=from;
    if([2,3,9,12,13,14,15,18].includes(type))continue;
    const body=b.subarray(from,from+size);if(body.length<size)break;
    at=from+size;
    if(type===16&&size>=11)Object.assign(night,{minutes:body.readUInt16BE(1),awake:body.readUInt16BE(3),light:body.readUInt16BE(5),rem:body.readUInt16BE(7),deep:body.readUInt16BE(9)});
    if(type===17){let t=time*1000;for(let i=0;i+1<size;i+=2){const v=body.readUInt16BE(i),long=(v&0xfff);if(STAGE[v>>12])night.stages.push([STAGE[v>>12],t,t+long*MINUTE]);t+=long*MINUTE;}}
  }
  return tally(night);
}
// Watches without the sleep summary send only the changes from one stage to the next.
function stages(b,id){
  if(id.version!==2||b.length<44)return null;
  const night={minutes:b.readInt16LE(15),start:b.readInt32LE(17)*1000,end:b.readInt32LE(21)*1000,deep:b.readInt16LE(28),light:b.readInt16LE(30),rem:b.readInt16LE(32),awake:b.readInt16LE(34),done:true,stages:[]};
  return night.start>0&&night.end>night.start&&night.minutes>0?night:null;
}
function tally(night){
  if(!(night.start>0)||!(night.end>night.start))return null;
  if(night.minutes===undefined){
    for(const k of ['awake','light','deep','rem']){const n=Math.round(night.stages.filter(s=>s[0]===k).reduce((t,s)=>t+s[2]-s[1],0)/MINUTE);if(n)night[k]=n;}
    night.minutes=(night.light||0)+(night.deep||0)+(night.rem||0)||Math.round((night.end-night.start)/MINUTE);
  }
  return night;
}

const mean=all=>all.reduce((a,b)=>a+b,0)/all.length;
/** What several files say together, by date: {date: day}. Files that are broken or of another kind are left out. */
function days(files){
  const out={},day=date=>(out[date]||={}),minutes=new Map();
  for(const b of files){
    if(!whole(b))continue;
    const id=name(b);
    try{
      if(id.kind==='day'&&id.part==='summary'){const r=daySummary(b,id);if(r)Object.assign(day(r.date),Object.fromEntries(Object.entries(r.day).filter(([,v])=>v!==undefined)));}
      else if(id.kind==='day'&&id.part==='minutes')for(const m of dayMinutes(b,id))minutes.set(m.at,{...m,zone:id.zone});
      else if(id.kind==='sleep'||id.kind==='stages'){
        const night=id.kind==='sleep'?sleep(b,id):stages(b,id);if(!night)continue;
        // A night belongs to the morning it ends on. The longest sleep of the day is the night, not a nap.
        const d=day(dayOf(night.end,id.zone));if(!(d.sleep?.minutes>night.minutes))d.sleep=night;
      }
    }catch{/* a file this reader does not know */}
  }
  const seen={};
  for(const m of minutes.values()){
    const date=dayOf(m.at,m.zone),t=new Date(m.at+m.zone*MINUTE),d=(seen[date]||={hours:Array(24).fill(0),pulse:{},strain:{},kcal:0,meters:0,spo2:0,at:0});
    d.hours[t.getUTCHours()]+=m.steps||0;d.kcal+=m.kcal||0;d.meters+=m.meters||0;
    if(m.bpm){(d.pulse[t.getUTCHours()*2+(t.getUTCMinutes()>=30?1:0)]||=[]).push(m.bpm);d.last=m.at>d.at?m.bpm:d.last;d.at=Math.max(d.at,m.at);}
    if(m.stress)(d.strain[t.getUTCHours()*2+(t.getUTCMinutes()>=30?1:0)]||=[]).push(m.stress);
    if(m.spo2)d.spo2=m.spo2;
  }
  const halves=box=>Object.entries(box).map(([half,all])=>[half*30,Math.round(mean(all))]).sort((a,b)=>a[0]-b[0]);
  for(const [date,s] of Object.entries(seen)){
    const d=day(date),beats=Object.values(s.pulse).flat(),steps=s.hours.reduce((a,b)=>a+b,0);
    if(steps){d.hours=s.hours;d.steps=Math.max(d.steps||0,steps);}
    if(s.kcal)d.kcal=Math.max(d.kcal||0,s.kcal);
    if(s.meters)d.meters=s.meters;
    if(s.spo2&&!d.spo2)d.spo2=s.spo2;
    if(Object.keys(s.strain).length){d.strain=halves(s.strain);d.stress||=Math.round(mean(Object.values(s.strain).flat()));}
    if(beats.length){
      d.pulse=halves(s.pulse);
      d.hr={min:Math.min(...beats),max:Math.max(...beats),avg:Math.round(mean(beats)),...d.hr,last:s.last};
    }
  }
  return out;
}
module.exports={name,whole,days,crc32};
