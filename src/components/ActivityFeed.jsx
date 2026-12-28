import {Spot,Face} from './ui/Art.jsx';
import {SegmentedTabs} from './ui/ProductUI.jsx';
import {Options,usePage} from './ui/Options.jsx';
import React,{useEffect,useMemo,useState} from 'react';
import api from '../lib/api.js';

const RANGES=[[1,'24h'],[7,'7d'],[30,'30d'],[90,'90d']];
const SIZE=9;
// "name/name" holds a profile page, not work.
const isProfile=r=>{const [owner,name]=String(r.full_name||'').toLowerCase().split('/');return !!name&&owner===name;};
const nameOf=r=>String(r.full_name||r.name||'').split('/').at(-1);
const inRange=(at,days)=>!at||Date.parse(at)>=Date.now()-days*86400000;
/** "feat(ui): new bar" reads better as the change itself with a small label. */
function parts(message){
  const line=String(message||'View commit').split('\n')[0],m=/^(feat|fix|docs|refactor|perf|test|chore|build|ci|style)(?:\([^)]*\))?!?:\s*(.+)$/i.exec(line);
  const text=m?m[2]:line;
  return {kind:m?{feat:'New',fix:'Fix',docs:'Docs',perf:'Faster'}[m[1].toLowerCase()]||'':'',text:text[0].toUpperCase()+text.slice(1)};
}

/** What people you follow pushed: repositories on the left, the chosen one's changes on the right. */
export default function ActivityFeed({onOpenPerson,onOpenRepo,onFollowUp,onProject}){
  const [days,setDays]=useState(30),[tag,setTag]=useState(''),[personId,setPersonId]=useState(''),[profiles,setProfiles]=useState(false),[q,setQ]=useState('');
  const [pushes,setPushes]=useState(null),[people,setPeople]=useState([]),[chosen,choose]=useState(null);
  useEffect(()=>{api.people.list({}).then(r=>setPeople(r||[])).catch(()=>{});},[]);
  useEffect(()=>{
    let live=true;
    setPushes(null);
    api.activity.recentPushes({days,tag:tag||null}).then(r=>{if(live)setPushes(r||[]);}).catch(()=>{if(live)setPushes([]);});
    return()=>{live=false;};
  },[days,tag]);
  const tags=useMemo(()=>[...new Set(people.flatMap(p=>p.tags||[]))].sort(),[people]);
  const rows=useMemo(()=>{
    const find=q.trim().toLowerCase();
    return (pushes||[]).filter(r=>(profiles||!isProfile(r))&&(!personId||r.person_id===+personId)&&[r.full_name,r.name,r.person_name,r.description,r.language,...(r.topics||[])].join(' ').toLowerCase().includes(find));
  },[pushes,personId,q,profiles]);
  const [visible,pager]=usePage(rows,SIZE,JSON.stringify([q,days,tag,personId,profiles]));
  const repo=rows.find(r=>r.id===chosen)||visible[0];
  let day='';
  return <div className="repo-feed">
    <div className="desk-row feed-query">
      <input type="search" aria-label="Search activity" placeholder="Find a repo or person" value={q} onChange={e=>setQ(e.target.value)}/>
      <SegmentedTabs label="Time range" items={RANGES.map(([n,label])=>({key:n,label}))} value={days} onChange={setDays}/>
      <Options label="Filters" active={!!tag||!!personId||profiles}>
        <label>Person<select value={personId} onChange={e=>setPersonId(e.target.value)}><option value="">All people</option>{people.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        {tags.length>0&&<label>Tag<select value={tag} onChange={e=>setTag(e.target.value)}><option value="">All tags</option>{tags.map(t=><option key={t}>{t}</option>)}</select></label>}
        <label className="choice-row"><span>Profile pages</span><input type="checkbox" checked={profiles} onChange={e=>setProfiles(e.target.checked)}/></label>
      </Options>
    </div>
    {pushes===null?<p className="muted" role="status">Loading…</p>:!repo?<Spot name={q||tag||personId?'lens':'code'} title={q||tag||personId?'No matches':'Nothing pushed in this time'}/>:<div className="repo-split">
      <aside aria-label="Repositories">
        {visible.map(r=>{
          const label=dayKey(r.pushed_at),head=label!==day;day=label;
          return <React.Fragment key={r.id}>{head&&<h3>{label}</h3>}
            <button type="button" aria-current={r===repo?'true':undefined} onClick={()=>choose(r.id)}>
              <Face src={r.avatar_url} name={r.person_name} size={34}/>
              <span><strong>{nameOf(r)}</strong><small>{r.person_name}</small></span><time>{clock(r.pushed_at)}</time></button></React.Fragment>;
        })}{pager}
      </aside>
      <Repo key={repo.id+':'+days} r={repo} days={days} person={()=>onOpenPerson?.({id:repo.person_id,name:repo.person_name,github_username:repo.github_username,avatar_url:repo.avatar_url,tags:repo.person_tags})}
        open={()=>onOpenRepo?.(repo)} project={()=>onProject(repo)} follow={()=>onFollowUp({id:repo.person_id,name:repo.person_name,github_username:repo.github_username,topic:repo.full_name})}/>
    </div>}
  </div>;
}

function Repo({r,days,person,open,project,follow}){
  const [commits,setCommits]=useState(null),[note,setNote]=useState(''),[tries,retry]=useState(0),[all,showAll]=useState(false),[summary,setSummary]=useState(null),[busy,setBusy]=useState(false);
  const url='https://github.com/'+r.full_name;
  useEffect(()=>{
    let live=true;
    (async()=>{
      const res=await api.repo.recentCommits({fullName:r.full_name,days,limit:20}).catch(()=>null);
      let rows=res?.ok?res.commits:[];
      // GitHub can refuse or be out of reach; the saved feed still has the latest pushes.
      if(!rows?.length)rows=((await api.activity.feed({personId:r.person_id,days:Math.max(days,30),limit:80}).catch(()=>[]))||[])
        .filter(c=>c.message&&inRange(c.at,days)&&(c.repo===r.full_name||c.repo===r.name||(c.url||'').includes('/'+r.full_name+'/'))).slice(0,30);
      if(!live)return;
      setCommits(rows);
      setNote(rows.length?res?.older?'Nothing new on the main branch in this time. The latest there:':'':res?.ok?'Nothing has been committed here yet.':res?.code==='RATE_LIMIT'?'GitHub’s hourly limit is used up. Try again later.':'GitHub did not answer.');
    })();
    return()=>{live=false;};
  },[tries]);
  async function sum(){
    setBusy(true);
    const res=await api.repo.summarizeRecentChanges({repoId:r.id,fullName:r.full_name,days,commits:commits.slice(0,30).map(c=>({message:c.message?.slice(0,500)}))}).catch(()=>null);
    setSummary(res?.ok?res.summary:'Could not summarise this. Try again.');setBusy(false);
  }
  return <article>
    <header><Face src={r.avatar_url} name={r.person_name} size={44}/><div><h2>{nameOf(r)}</h2>
      <p className="repo-facts"><button type="button" onClick={person}>{r.person_name}</button>{[r.language,r.stars>0&&r.stars+(r.stars===1?' star':' stars')].filter(Boolean).map(x=><span key={x}>{x}</span>)}</p></div>
      <div className="repo-actions"><button type="button" className="primary small" onClick={open}>Explore</button>
        <Options dots label="More for this repository" width={200}>{close=><div className="menu-list">
          <button type="button" onClick={()=>{close();project();}}>Start a project from it</button>
          <button type="button" onClick={()=>{close();follow();}}>Follow up with {String(r.person_name||'them').split(' ')[0]}</button>
          <button type="button" onClick={()=>{close();api.ext.open(url);}}>Open on GitHub ↗</button></div>}</Options></div></header>
    {r.description&&<p className="repo-about">{r.description}</p>}
    <div className="repo-changes"><h3>{commits?.length?commits.length+(commits.length===1?' change':' changes'):'Changes'}</h3>
      {commits?.length>1&&!summary&&<button type="button" className="ghost small" disabled={busy} onClick={sum}>{busy?'Summarising…':'Sum it up'}</button>}</div>
    {summary&&<p className="repo-summary" role="status">{summary}</p>}
    {note&&<p className="muted repo-note" role="status">{note}{!commits.length&&note.startsWith('GitHub')&&<button type="button" className="ghost small" onClick={()=>{setCommits(null);setNote('');retry(tries+1);}}>Try again</button>}</p>}
    {commits===null?<p className="muted" role="status">Loading commits…</p>:commits.length>0&&<ol className="repo-commits">
      {commits.slice(0,all?commits.length:7).map((c,i)=>{const {kind,text}=parts(c.message),at=c.date||c.at;return <li key={c.sha||c.id||i} data-kind={kind||undefined}>
        <button type="button" title={c.message} onClick={()=>api.ext.open(/^https:\/\/github\.com\//.test(c.url)?c.url:url)}>{text}</button>{kind?<b>{kind}</b>:<span/>}<time>{at?relativeTime(new Date(at)):''}</time></li>;})}
      {commits.length>7&&<li><button type="button" onClick={()=>showAll(!all)}>{all?'Show fewer':(commits.length-7)+' more'}</button></li>}
    </ol>}
  </article>;
}
const clock=iso=>{const d=new Date(iso);if(Number.isNaN(+d))return '';return ['Today','Yesterday'].includes(dayKey(iso))?d.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):'';};
function dayKey(iso) {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(+d)) return "-";
  const today = new Date();
  const y = new Date();
  y.setDate(today.getDate() - 1);
  if (sameDay(d, today)) return "Today";
  if (sameDay(d, y)) return "Yesterday";
  return d.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function sameDay(a, b) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function relativeTime(d) {
  const diffMs = Date.now() - d.getTime();
  const mins = Math.round(diffMs / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return mins + "m ago";
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return hrs + "h ago";
  const days = Math.round(hrs / 24);
  if (days < 7) return days + "d ago";
  return d.toLocaleDateString();
}
