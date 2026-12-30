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
const AMOUNT={half:.5,...COUNT};
/** "in half an hour", "in 20 min": a moment counted from now. */
function soon(text,now){
  const m=text.match(/\bin (?:about |the next )?(half an?|an?|\d{1,3}(?:\.5)?|one|two|three|four|five|six) ?(hours?|hrs?|h|minutes?|mins?|m)\b/i);
  if(!m)return null;
  const n=/^half/i.test(m[1])?.5:Number(m[1])||AMOUNT[m[1].toLowerCase()],at=new Date(+now+n*(/^h/i.test(m[2])?60:1)*60000);
  return {date:iso(at),time:at.toTimeString().slice(0,5),shift:null,rest:text.replace(m[0],' ').replace(/\s+/g,' ').trim()};
}
/** The hour meant by "at 9" or "7:30 tonight", when nobody said am or pm. */
function hour(h,part,date,now){
  if(h>12)return h;
  if(/afternoon|evening|tonight|night/i.test(part))return h%12+12;
  if(/morning/i.test(part))return h%12;
  if(h>0&&h<7)return h+12;
  return h<12&&(!date||date===iso(now))&&h<=now.getHours()&&h+12>now.getHours()?h+12:h;
}
/**
 * {date, time, shift, rest}: a date, a clock time and/or a shift in days. `rest` is the text
 * without them. Null when nothing in the text is a moment.
 */
function read(text,now=new Date()){
  const near=soon(String(text||''),now);
  if(near)return near;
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
  const PART=/\b(?:in the |this |at )?(morning|noon|lunch|afternoon|evening|tonight|night|midnight)\b/i,part=rest.match(PART)?.[1]||'';
  if((m=rest.match(/\b(?:at |by |to )?(\d{1,2})(?::(\d\d))?\s*(am|pm)\b/i))||(m=rest.match(/\b(?:at |by |to )?(\d{1,2}):(\d\d)\b/))){
    let h=+m[1];const min=+(m[2]||0),ap=(m[3]||'').toLowerCase();
    if(h<=(ap?12:23)&&min<60&&!(ap&&!h)){
      if(ap)h=h%12+(ap==='pm'?12:0);else if(part)h=hour(h,part,date,now);
      time=String(h).padStart(2,'0')+':'+String(min).padStart(2,'0');cut();
      if(part&&(m=rest.match(PART))){cut();if(/tonight/i.test(part)&&!date)date=iso(now);}
    }
  // "at 9 to call", "at 9" at the end. "Look at 3 papers" is not a time.
  }else if((m=rest.match(/\bat (\d{1,2})(?=\s*(?:$|,|to\b|and\b|every\b|daily\b|weekly\b|on\b|for\b|in the\b|this\b|morning\b|afternoon\b|evening\b|tonight\b|night\b))/i))&&+m[1]<24){
    time=String(hour(+m[1],part,date,now)).padStart(2,'0')+':00';cut();
    if(part&&(m=rest.match(PART))){cut();if(/tonight/i.test(part)&&!date)date=iso(now);}
  }else if((m=rest.match(PART))){
    time=PARTS[m[1].toLowerCase()];cut();
    if(/tonight/i.test(m[0])&&!date)date=iso(now);
    // Said late in the evening, "tonight" is what is left of it.
    if(/night/i.test(m[1])&&date===iso(now)&&time<=now.toTimeString().slice(0,5))time=now.getHours()<22?'22:30':'23:59';
  }
  if(!date&&!time&&!shift)return null;
  if(!date&&time&&!shift){const at=new Date(iso(now)+'T'+time);date=at<=now?plus(iso(now),1):iso(now);}
  return {date,time,shift,rest:rest.replace(/\s+/g,' ').trim()};
}
// Words that are a moment only in the right place: "morning run", "Sat scores" and "the 3rd chapter" are names.
const LOOSE=/\b(?:morning|noon|lunch|afternoon|evening|night|midnight|weekend|mon|tue|wed|thu|fri|sat|sun|the \d{1,2}(?:st|nd|rd|th))\b/gi;
const BEFORE=/(?:\b(?:in the|by the|over the|on the|this|at|by|on|due|until|till|before|for|every|today|tomorrow|tmrw?|next|(?:mon|tue|wed|thu|fri|sat|sun)(?:day|sday|nesday|rsday|urday)?),?\s+)$/i;
/** Like read(), for text that is also a title. Only what is clearly a moment is taken out of it. */
function readTitle(text,now=new Date()){
  const s=String(text||''),veiled=s.replace(LOOSE,(word,i)=>BEFORE.test(s.slice(0,i))||!s.slice(i+word.length).trim()&&i>0?word:word[0]+'\u2060'+word.slice(1));
  const at=read(veiled,now);
  return at&&{...at,rest:at.rest.replaceAll('\u2060','')};
}
/** The deadline a task gets: its own time of day is kept unless a new one was given. */
function apply(deadline,{date,time,shift},now=new Date()){
  const {moveTo}=require('./repeat.cjs');
  const own=deadline&&Number.isFinite(+new Date(deadline))?String(deadline).length===10?deadline:iso(new Date(deadline)):null;
  const to=date||plus(own&&own>iso(now)?own:iso(now),shift||0);
  return time?new Date(to+'T'+time).toISOString():moveTo(deadline,to);
}
module.exports={read,readTitle,apply};
