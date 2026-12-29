// What can be switched on a Xiaomi or Redmi watch, and where it sits in the watch's own messages. The field numbers are
// the ones the Gadgetbridge project found. A change keeps every other part of a message as the watch wrote it, because
// nobody knows what all of them mean.
const {pack,fields}=require('./watch-xiaomi.cjs');

// Each message: the number that asks for it and the one that sets it.
const MESSAGES={oxygen:[8,9],pulse:[10,11],stand:[12,13],stress:[14,15],goal:[21,22]};
const flag=(message,at)=>({message,read:h=>!!number(h,at),write:(h,v)=>put(h,at,v?1:0),fits:v=>typeof v==='boolean'});
/** An alert with a limit: 0 is off. */
const limit=(message,on,at,all)=>({message,read:h=>number(h,on)?number(h,at)||0:0,write:(h,v)=>v?put(put(h,on,1),at,v):put(h,on,0),fits:v=>v===0||all.includes(v)});
const EVERY=['off','smart','1','10','30'];
const CHOICES={
  pulse:{message:'pulse',read:h=>number(h,[8,1])?'off':String(number(h,[8,2])||'smart'),fits:v=>EVERY.includes(v),
    write:(h,v)=>v==='off'?put(h,[8,1],1):put(put(h,[8,1],0),[8,2],v==='smart'?0:Number(v))},
  sleep:{...flag('pulse',[8,5,1]),has:h=>part(h,[8,5])},
  // This one counts from one: 1 is on, 2 is off.
  breathing:{message:'pulse',has:h=>part(h,[8,9]),read:h=>number(h,[8,9])===1,write:(h,v)=>put(h,[8,9],v?1:2),fits:v=>typeof v==='boolean'},
  oxygen:flag('oxygen',[7,2]),stress:flag('stress',[10,1]),
  highPulse:limit('pulse',[8,3],[8,4],[100,110,120,130,140,150]),
  lowOxygen:{...limit('oxygen',[7,4,1],[7,4,2],[90,85,80]),has:h=>part(h,[7,4])},
  stand:flag('stand',[9,1]),reached:flag('goal',[13,1]),
};
function part(b,[no,...deeper]){
  const found=fields(b).findLast(f=>f.no===no);
  return !deeper.length||!found?found:Buffer.isBuffer(found.value)?part(found.value,deeper):undefined;
}
function number(b,at){const v=part(b,at)?.value;return typeof v==='number'?v:0;}
/** The same message with one number changed. `at` leads to it through the messages inside. */
function put(b,[no,...deeper],value){
  const all=fields(b),i=all.findLastIndex(f=>f.no===no);
  const raw=pack([[no,deeper.length?put(i<0?Buffer.alloc(0):all[i].value,deeper,value):value]]);
  if(i<0)all.push({raw});else all[i]={raw};
  return Buffer.concat(all.map(f=>f.raw));
}
/** What the watch says about itself. A message it does not know is left out, and so is what hangs on it. */
async function read(watch){
  const said={};
  await Promise.all(Object.entries(MESSAGES).map(async([name,[ask]])=>{const h=await watch.health(ask).catch(()=>null);if(h?.length)said[name]=h;}));
  const now={};
  for(const [key,c] of Object.entries(CHOICES)){const h=said[c.message];if(h&&(!c.has||c.has(h)))try{now[key]=c.read(h);}catch{/* a form this reader does not know */}}
  return {now,said};
}
/** Changes what `wanted` names and answers with what the watch says afterwards. */
async function change(watch,wanted={}){
  const {said}=await read(watch),touched=new Set();
  for(const [key,value] of Object.entries(wanted)){
    const c=CHOICES[key];if(!c?.fits(value))throw Error('The watch has no such setting.');
    if(!said[c.message])throw Error('This watch does not let that be changed from here.');
    said[c.message]=c.write(said[c.message],value);touched.add(c.message);
  }
  for(const name of touched)watch.setHealth(MESSAGES[name][1],said[name]);
  // It answers from memory, so give it the moment to take the change in.
  await new Promise(r=>setTimeout(r,400));
  const {now}=await read(watch),kept=Object.entries(wanted).every(([key,v])=>now[key]===v);
  if(!kept)throw Object.assign(Error('The watch did not take the change.'),{now});
  return now;
}
module.exports={CHOICES,MESSAGES,read,change,put,number};
