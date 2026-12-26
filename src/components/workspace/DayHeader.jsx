import {DayScene,Glyph} from '../ui/Art.jsx';
import {Options} from '../ui/Options.jsx';
import React,{useEffect,useState} from 'react';
import api from '../../lib/api.js';


export default function DayHeader({tab,openSchedule,children,goal,setGoal}){
  const [city,setCity]=useState(''),[classes,setClasses]=useState([]),[contest,setContest]=useState(null),[now,tick]=useState(()=>new Date());
  useEffect(()=>{
    api.settings.get('home.city').then(c=>setCity(c||'')).catch(()=>{});
    const id=setInterval(()=>tick(new Date()),30000);
    const named=e=>setName(e.detail||'');
    window.addEventListener('apex:profile',named);
    return ()=>{clearInterval(id);window.removeEventListener('apex:profile',named);};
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
    load();window.addEventListener('apex:tasks-changed',load);
    return ()=>{alive=false;window.removeEventListener('apex:tasks-changed',load);};
  },[tab]);
  useEffect(()=>{
    Promise.all(['home.name','user.profile','home.focusGoal'].map(key=>api.settings.get(key))).then(([own,profile,target])=>{
      let first='';
      try{first=JSON.parse(profile||'{}')?.name?.trim().split(/\s+/)[0]||'';}catch{}
      setName((own??first).slice(0,36));
      if(Number(target)>0)setGoal(Number(target));
    }).catch(e=>setError(e.message));
  },[]);
  const date=now,h=date.getHours();
  const greeting='Good '+(h<12?'morning':h<17?'afternoon':'evening')+(name?', '+name.split(/\s+/)[0]:'');
  const site=contest&&(contest.id?.startsWith('lc-')||/leetcode/i.test(contest.title)?'leetcode':'codeforces');
  async function save(event,close){
    event.preventDefault();
    const values=new FormData(event.currentTarget);
    const value=values.get('name').trim(),minutes=Number(values.get('minutes'));
    try{
      const place=values.get('city').trim();
      await api.settings.set('home.city',place);setCity(place);
      await api.settings.set('home.name',value);
      await api.settings.set('home.focusGoal',String(minutes));
      setName(value);setGoal(minutes);close();setError('');
    }catch(e){setError(e.message);}
  }
  return <>
    <header className="day-heading block-between"><h1>{tab}</h1>
      <div className="block-actions">{children}</div></header>
    {tab==='Today'&&<section className="day-banner" aria-label="Your day">
      <DayScene now={now} points={points?.total} goal={points?.goal}/>
      <div><h2>{greeting}</h2><p>{[date.toLocaleDateString([],{weekday:'long',day:'numeric',month:'long'}),city,clock,points&&points.total+' of '+points.goal+' points'].filter(Boolean).join(' · ')}</p></div>
    <div className="today-tools">{next&&<button className="ghost small banner-chip" onClick={openSchedule}><Glyph kind="book" size={15}/>{(next.start_time<=clock?'Now · ':'Next · '+next.start_time+' ')+next.subject}</button>}
      {contest&&<button className="ghost small banner-chip" title="Open the contest page to register" onClick={()=>api.ext.open(contest.url)}><Glyph kind={site} size={15}/>{new Date(contest.when).toLocaleString([],{weekday:'short',hour:'2-digit',minute:'2-digit'})+' · '+contest.title+' ↗'}</button>}<Options label="Personalize" width={310}>{close=><form className="day-preferences" onSubmit={e=>save(e,close)}>
      <label>Display name<input data-first name="name" maxLength={36} defaultValue={name} placeholder="Leave blank to hide"/></label>
      <label>City (local time)<input name="city" maxLength={55} defaultValue={city}/></label><label>Daily focus goal (minutes)<input name="minutes" type="number" min="0" max="1440" defaultValue={goal||''} placeholder="Optional"/></label>
      <button className="primary">Save</button><button type="button" className="ghost" onClick={close}>Cancel</button>
    </form>}</Options>
    </div></section>}{error&&<p role="alert">{error}</p>}
  </>;
}
