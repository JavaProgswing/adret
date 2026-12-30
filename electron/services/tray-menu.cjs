// What the tray icon says and offers. Pure, so it can be tested without Electron.
const {NAME}=require('../brand.cjs');
const MIN=60000;
const short=(s,n=44)=>{s=String(s||'').replace(/\s+/g,' ').trim();return s.length>n?s.slice(0,n-1).trimEnd()+'…':s;};
// Windows menus read "&" as a shortcut marker.
const label=(s,n)=>short(s,n).replaceAll('&','&&');
const clock=ms=>new Date(ms).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});

function left(timer,now){
  const total=((+timer.planned_minutes||0)+(+timer.extended_minutes||0))*MIN;
  return Math.max(0,Math.ceil((Date.parse(timer.started_at)+total-now)/MIN));
}
function status({timer,next,now}){
  if(timer){const m=left(timer,now);return {kind:'timer',text:`${short(timer.title||'Focus',36)} · ${m?m+' min left':'time is up'}`};}
  if(next)return {kind:'calendar',text:`${short(next.title,30)} at ${next.at}${next.room?' · '+short(next.room,14):''}`};
  return null;
}
/** Hovering the icon. Windows cuts this at 127 characters. */
const tooltip=state=>{const s=status(state);return s?s.text:NAME;};

/** `act` holds the functions behind each entry, `icon` turns a name into a picture. */
function template(state,act,icon=()=>undefined){
  const {timer,tasks=[],due=0,pausedUntil=0,now}=state,s=status(state);
  const sep={type:'separator'},item=(text,kind,click)=>({label:text,icon:icon(kind),click});
  const menu=[];
  if(s)menu.push({label:label(s.text,64),icon:icon(s.kind),click:()=>act.go(timer?'focus':'upcoming')},sep);
  if(timer)menu.push(
    item('Add 10 minutes','spark',()=>act.extend(timer,10)),
    ...(state.locked?[]:[item(timer.category==='rest'?'End break':'Finish now','task',()=>act.stop(timer))]));
  else menu.push({label:'Start focus',icon:icon('play'),submenu:[
    ...tasks.slice(0,5).map(t=>({label:label(t.title),click:()=>act.start(t,50)})),
    ...(tasks.length?[sep]:[]),
    {label:'25 minutes',click:()=>act.start(null,25)},
    {label:'50 minutes',click:()=>act.start(null,50)},
    {label:'5 minute break',click:()=>act.rest(5)}]});
  menu.push(item('Search or add','pen',act.capture),sep,
    item('Open','window',()=>act.go()),
    item('Planner','calendar',()=>act.go('plan')),
    item(due?`Reminders (${due})`:'Reminders','bell',act.reminders),sep);
  menu.push(pausedUntil>now
    ?item('Resume notifications · paused until '+clock(pausedUntil),'moon',()=>act.pause(0))
    :{label:'Pause notifications',icon:icon('moon'),submenu:[
      {label:'For 1 hour',click:()=>act.pause(now+60*MIN)},
      {label:'For 3 hours',click:()=>act.pause(now+180*MIN)},
      {label:'Until tomorrow morning',click:()=>{const d=new Date(now);d.setDate(d.getDate()+1);d.setHours(7,0,0,0);act.pause(+d);}}]});
  menu.push({label:'Power saver',type:'checkbox',checked:!!state.saver,click:act.saver});
  menu.push(sep,state.locked?{label:'Quit · locked until '+clock(Date.parse(state.locked)),enabled:false}:{label:'Quit',click:act.quit});
  return menu;
}
module.exports={template,tooltip,status,left};
