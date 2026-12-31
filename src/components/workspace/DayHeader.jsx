import {Glyph} from '../ui/Art.jsx';
import {DayScene,useScenes} from '../ui/Scenes.jsx';
import {WeatherChip} from '../ui/Weather.jsx';
import {SCENES,occasionOn,sceneFor} from '../../lib/scenes.mjs';
import React,{useEffect,useState} from 'react';
import api from '../../lib/api.js';


export default function DayHeader({tab,openSchedule,children,setGoal}){
  const [classes,setClasses]=useState([]),[contest,setContest]=useState(null),[now,tick]=useState(()=>new Date());
  useEffect(()=>{
    const id=setInterval(()=>tick(new Date()),30000);
    const named=e=>{setName(e.detail||'');api.settings.get('home.focusGoal').then(m=>setGoal(Number(m)||0)).catch(()=>{});};
    window.addEventListener('adret:profile',named);
    return ()=>{clearInterval(id);window.removeEventListener('adret:profile',named);};
  },[]);
  useEffect(()=>{
    if(tab!=='Today')return;
    let alive=true;
    api.schedule.today().then(r=>{if(alive)setClasses((r?.classes||[]).filter(c=>c.override_status!=='cancelled').sort((a,b)=>a.start_time.localeCompare(b.start_time)));}).catch(()=>{});
    api.notifier.inbox().then(r=>{if(alive)setContest(r?.items?.find(i=>i.kind==='contest'&&i.due)||null);}).catch(()=>{});
    return ()=>{alive=false;};
  },[tab,now]);
  const clock=now.toTimeString().slice(0,5),next=classes.find(c=>c.end_time>clock);
  const [name,setName]=useState(''),[error,setError]=useState(''),[points,setPoints]=useState(null);
  useEffect(()=>{
    if(tab!=='Today')return;
    let alive=true;
    const load=()=>api.points.summary({days:7}).then(s=>{if(alive&&s?.today)setPoints({total:s.today.total,goal:s.goal||80});}).catch(()=>{});
    load();window.addEventListener('adret:tasks-changed',load);
    return ()=>{alive=false;window.removeEventListener('adret:tasks-changed',load);};
  },[tab]);
  useEffect(()=>{
    Promise.all(['home.name','user.profile','home.focusGoal'].map(key=>api.settings.get(key))).then(([own,profile,target])=>{
      let first='';
      try{first=JSON.parse(profile||'{}')?.name?.trim().split(/\s+/)[0]||'';}catch{}
      setName((own??first).slice(0,36));
      if(Number(target)>0)setGoal(Number(target));
    }).catch(e=>setError(e.message));
  },[]);
  // A double click on the picture looks through the others. Nothing is saved.
  const prefs=useScenes(),[peek,setPeek]=useState(''),shown=sceneFor(now,prefs),occasion=prefs.occasions||prefs.own.length?occasionOn(now,prefs.own):null;
  const date=now,h=date.getHours();
  const greeting='Good '+(h<12?'morning':h<17?'afternoon':'evening')+(name?', '+name.split(/\s+/)[0]:'');
  const site=contest&&(contest.id?.startsWith('lc-')||/leetcode/i.test(contest.title)?'leetcode':'codeforces');
  return <>
    <header className="day-heading block-between"><h1>{tab}</h1>
      <div className="block-actions">{children}</div></header>
    {tab==='Today'&&<section className="day-banner" aria-label="Your day" onDoubleClick={()=>setPeek(p=>SCENES[(SCENES.findIndex(s=>s.key===(p||shown))+1)%SCENES.length].key)}>
      <DayScene key={peek} now={now} points={points?.total} goal={points?.goal} scene={peek||undefined}/>
      <div><h2>{greeting}</h2><p>{[occasion?.name,clock,points&&points.total+' of '+points.goal+' points'].filter(Boolean).join(' · ')}</p></div>
    <div className="today-tools">{next&&<button className="ghost small banner-chip" onClick={openSchedule}><Glyph kind="book" size={15}/>{(next.start_time<=clock?'Now · ':'Next · '+next.start_time+' ')+next.subject}</button>}
      {contest&&<button className="ghost small banner-chip" title="Open the contest page to register" onClick={()=>api.ext.open(contest.url)}><Glyph kind={site} size={15}/>{new Date(contest.when).toLocaleString([],{weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})+' · '+contest.title+' ↗'}</button>}
      <WeatherChip/></div></section>}{error&&<p role="alert">{error}</p>}
  </>;
}
