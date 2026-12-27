// Reads a moment out of plain words: "next friday", "tomorrow morning", "30 dec 5pm",
// "the weekend", or a shift such as "by 2 days".
const {DAYS,iso,plus}=require('./repeat.cjs');
const MONTHS=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
const MONTH='(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*';
const WEEKDAY='(mon|tue|wed|thu|fri|sat|sun)(?:day|sday|nesday|rsday|urday)?';
const PARTS={morning:'09:00',noon:'12:00',lunch:'13:00',afternoon:'15:00',evening:'18:00',tonight:'20:00',night:'20:00',midnight:'23:59'};
const COUNT={a:1,an:1,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,ten:10,couple:2};
const amount=s=>COUNT[s]||Number(s)||0;
const DATES=[
  [/\bday after tomorrow\b/i,(m,now)=>plus(iso(now),2)],
  [/\btoday\b/i,(m,now)=>iso(now)],
  [/\b(?:tomorrow|tmrw|tmr)\b/i,(m,now)=>plus(iso(now),1)],
  [/\b(?:the |this )?weekend\b/i,(m,now)=>plus(iso(now),(6-now.getDay()+7)%7)],
  [/\bend of (?:the |this )?week\b/i,(m,now)=>plus(iso(now),(5-now.getDay()+7)%7)],
  [/\bend of (?:the |this )?month\b/i,(m,now)=>iso(new Date(now.getFullYear(),now.getMonth()+1,0,12))],
  [/\bnext month\b/i,(m,now)=>iso(new Date(now.getFullYear(),now.getMonth()+1,1,12))],
  [/\bnext week\b/i,(m,now)=>plus(iso(now),(8-now.getDay())%7||7)],
  [new RegExp('\\b(next |this |on )?'+WEEKDAY+'\\b','i'),(m,now)=>{
    let n=(DAYS.indexOf(m[2].toLowerCase())-now.getDay()+7)%7;
    // "next friday" said on a Wednesday is the one after this week's.
    if(/next/i.test(m[1]||''))n+=(n+(now.getDay()+6)%7<7)?7:0;else n=n||7;
    return plus(iso(now),n);
  }],
  [/\b(\d{4}-\d\d-\d\d)\b/,m=>Number.isFinite(+new Date(m[1]+'T12:00:00'))?m[1]:null],
  [new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? '+MONTH+'\\b','i'),(m,now)=>dated(+m[1],m[2],now)],
  [new RegExp('\\b'+MONTH+' (\\d{1,2})(?:st|nd|rd|th)?\\b','i'),(m,now)=>dated(+m[2],m[1],now)],
  [/\bthe (\d{1,2})(?:st|nd|rd|th)\b/i,(m,now)=>{
    for(let k=0;k<3;k++){const d=new Date(now.getFullYear(),now.getMonth()+k,+m[1],12);if(d.getDate()===+m[1]&&iso(d)>=iso(now))return iso(d);}
    return null;
  }],
];
function dated(day,month,now){
  const m=MONTHS.indexOf(month.slice(0,3).toLowerCase());
  for(const y of [now.getFullYear(),now.getFullYear()+1]){
    const d=new Date(y,m,day,12);
    if(d.getMonth()!==m)return null;
    if(iso(d)>=iso(now))return iso(d);
  }
  return null;
}
/**
 * {date, time, shift, rest}: a date, a clock time and/or a shift in days. `rest` is the text
 * without them. Null when nothing in the text is a moment.
 */
function read(text,now=new Date()){
  let rest=' '+String(text||'')+' ',date=null,time=null,shift=null,m;
  const cut=()=>{rest=rest.replace(m[0],' ');};
  if((m=rest.match(/\b(?:by|for|in) (?:another )?(\d{1,3}|a|an|one|two|three|four|five|six|seven|ten|couple)(?: of)? (days?|weeks?)\b/i))||(m=rest.match(/\b(?:another|a|one) (day|week)\b(?= later|\s*$)/i))){
    const unit=m[2]||m[1],n=m[2]?amount(m[1].toLowerCase()):1;
    shift=n*(/^week/i.test(unit)?7:1);
    const relative=/^\s*in/i.test(m[0]);cut();
    if(relative){date=plus(iso(now),shift);shift=null;}
  }
  if(!date&&!shift)for(const [pattern,find] of DATES){
    m=rest.match(pattern);
    const hit=m&&find(m,now);
    if(hit){date=hit;cut();break;}
  }
  if((m=rest.match(/\b(?:at |by |to )?(\d{1,2})(?::(\d\d))?\s*(am|pm)\b/i))||(m=rest.match(/\b(?:at |by |to )?(\d{1,2}):(\d\d)\b/))){
    let h=+m[1];const min=+(m[2]||0),ap=(m[3]||'').toLowerCase();
    if(h<=(ap?12:23)&&min<60&&!(ap&&!h)){
      if(ap)h=h%12+(ap==='pm'?12:0);
      time=String(h).padStart(2,'0')+':'+String(min).padStart(2,'0');cut();
    }
  }else if((m=rest.match(/\b(?:in the |this |at )?(morning|noon|lunch|afternoon|evening|tonight|night|midnight)\b/i))){time=PARTS[m[1].toLowerCase()];cut();if(/tonight/i.test(m[0])&&!date)date=iso(now);}
  if(!date&&!time&&!shift)return null;
  if(!date&&time&&!shift){const at=new Date(iso(now)+'T'+time);date=at<=now?plus(iso(now),1):iso(now);}
  return {date,time,shift,rest:rest.replace(/\s+/g,' ').trim()};
}
/** The deadline a task gets: its own time of day is kept unless a new one was given. */
function apply(deadline,{date,time,shift},now=new Date()){
  const {moveTo}=require('./repeat.cjs');
  const own=deadline&&Number.isFinite(+new Date(deadline))?String(deadline).length===10?deadline:iso(new Date(deadline)):null;
  const to=date||plus(own&&own>iso(now)?own:iso(now),shift||0);
  return time?new Date(to+'T'+time).toISOString():moveTo(deadline,to);
}
module.exports={read,apply};
