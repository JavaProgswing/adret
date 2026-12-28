// What a plugin may be and what it may hand over. Everything a plugin returns passes through
// here before it touches the database, so a wrong or hostile plugin can only be refused.
const LIMIT={classes:200,days:800,tasks:300};
const ID=/^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/;
const HOST=/^(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;
const GIVES=['classes','days','tasks'];
const KINDS=['lecture','lab','tutorial'];
const text=(v,n=120)=>typeof v==='string'||typeof v==='number'?String(v).replace(/\s+/g,' ').trim().slice(0,n):'';
const isDate=v=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(v||''))return false;const d=new Date(v+'T00:00:00Z');return !Number.isNaN(+d)&&d.toISOString().slice(0,10)===v;};
const isTime=v=>/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v||'');

/** True when `address` is https and on one of the plugin's own sites. */
function mayReach(hosts,address){
  let u;try{u=new URL(address);}catch{return false;}
  if(u.protocol!=='https:'||u.username||u.port&&u.port!=='443')return false;
  return hosts.some(h=>h.startsWith('*.')?u.hostname.endsWith(h.slice(1)):u.hostname===h);
}

/** Checks plugin.json. Returns a clean copy, or throws with what to fix. */
function manifest(raw){
  const bad=m=>{throw Error('plugin.json: '+m);};
  if(!raw||typeof raw!=='object'||Array.isArray(raw))bad('it must be an object.');
  if(raw.api!==1)bad('"api" must be 1.');
  if(!ID.test(raw.id||''))bad('"id" needs 3 to 40 small letters, digits or dashes.');
  const name=text(raw.name,60);if(!name)bad('"name" is missing.');
  const gives=(Array.isArray(raw.gives)?raw.gives:[]).filter(g=>GIVES.includes(g));
  if(!gives.length||gives.length!==raw.gives.length)bad('"gives" lists what it brings in: '+GIVES.join(', ')+'.');
  const hosts=Array.isArray(raw.hosts)?raw.hosts:[];
  if(!hosts.length||hosts.length>12||hosts.some(h=>typeof h!=='string'||!HOST.test(h)))bad('"hosts" lists the sites it reads, like "portal.example.edu".');
  let signIn=null;
  if(raw.signIn){
    if(!mayReach(hosts,raw.signIn.url))bad('"signIn.url" must be an https page on one of its hosts.');
    const home=raw.signIn.home||new URL(raw.signIn.url).hostname;
    if(!mayReach(hosts,'https://'+home+'/'))bad('"signIn.home" must be one of its hosts.');
    signIn={url:raw.signIn.url,home,pages:(raw.signIn.pages||[]).filter(p=>typeof p==='string'&&p.startsWith('/')).slice(0,10)};
  }
  const options=(Array.isArray(raw.options)?raw.options:[]).slice(0,8).map(o=>{
    if(!/^[a-z][a-zA-Z0-9]{0,30}$/.test(o?.key||''))bad('every option needs a "key" made of letters.');
    const choices=(Array.isArray(o.choices)?o.choices:[]).slice(0,30).map(([v,l])=>[text(v,60),text(l,60)]);
    if(choices.length===1)bad(`option "${o.key}" needs more than one choice.`);
    return {key:o.key,label:text(o.label,60)||o.key,choices};
  });
  return {api:1,id:raw.id,name,gives,hosts,signIn,options,version:text(raw.version,20)||'1.0.0',author:text(raw.author,60),about:text(raw.about,120),institution:text(raw.institution,100)};
}

/** Checks what `read` returned. Rows that make no sense are named, not guessed at. */
function result(raw,{gives}){
  if(!raw||typeof raw!=='object')throw Error('The plugin returned nothing.');
  const list=key=>{
    if(!gives.includes(key)||raw[key]==null)return [];
    if(!Array.isArray(raw[key]))throw Error(`"${key}" must be a list.`);
    if(raw[key].length>LIMIT[key])throw Error(`"${key}" is limited to ${LIMIT[key]} rows.`);
    return raw[key];
  };
  const wrong=(key,i,why)=>{throw Error(`${key} row ${i+1}: ${why}`);};
  const classes=list('classes').map((c,i)=>{
    const order=Number(c.dayOrder)||0,week=Number(c.weekday)||0;
    if(!(order>=1&&order<=5)&&!(week>=1&&week<=7))wrong('classes',i,'give "weekday" 1 to 7 (Monday is 1) or "dayOrder" 1 to 5.');
    if(!isTime(c.start)||!isTime(c.end)||c.end<=c.start)wrong('classes',i,'"start" and "end" are 24 hour times like 09:00.');
    const name=text(c.name),subject=text(c.subject,40)||name.slice(0,40)||text(c.code,40);
    if(!subject)wrong('classes',i,'it has no name.');
    return {day_order:order||week+5,slot:text(c.slot,20)||null,subject,code:text(c.code,30)||null,room:text(c.room,60)||null,faculty:text(c.teacher)||null,
      start_time:c.start,end_time:c.end,kind:KINDS.includes(c.kind)?c.kind:'lecture',note:name||subject};
  });
  const days=list('days').map((d,i)=>{
    if(!isDate(d.date))wrong('days',i,'"date" looks like 2027-01-31.');
    const order=Number(d.dayOrder)||0;
    return {date:d.date,day_order:order>=1&&order<=5?order:null};
  }).sort((a,b)=>a.date.localeCompare(b.date));
  const tasks=list('tasks').map((t,i)=>{
    const key=text(t.key,100),title=text(t.title,200);
    if(!key||!title)wrong('tasks',i,'it needs a "key" that never changes and a "title".');
    if(t.due&&!isDate(t.due))wrong('tasks',i,'"due" looks like 2027-01-31.');
    return {key,title,due:t.due||null,course:text(t.course,30)||null,link:/^https:\/\//.test(t.link||'')?String(t.link).slice(0,500):null};
  });
  if(raw.until&&!isDate(raw.until))throw Error('"until" looks like 2027-01-31.');
  return {label:text(raw.label,40),until:raw.until||null,classes,days,tasks};
}
module.exports={manifest,result,mayReach,LIMIT};
