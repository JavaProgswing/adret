import React,{useMemo,useState} from 'react';
import {profileAnalysis} from '../../lib/practice.mjs';
import {parseSheet} from '../../lib/sheets.mjs';
import {Options,usePage} from '../ui/Options.jsx';
import {SegmentedTabs} from '../ui/ProductUI.jsx';
import LeetCodeLink from './LeetCodeLink.jsx';
const date=at=>new Date(at).toLocaleDateString([],{month:'short',day:'numeric',year:'numeric'});
const labels={codeforces:'Codeforces',leetcode:'LeetCode',codechef:'CodeChef'};

const capitalLevel=l=>l&&l!=='unrated'?l[0].toUpperCase()+l.slice(1):'Added';
function RatingChart({rows}){
  const [hover,setHover]=useState(null);
  const last=rows.at(-1);
  if(!last)return <p className="subtle">No public contest history in this snapshot.</p>;
  const current=rows[hover]||last,values=rows.map(r=>r.rating);
  const floor=Math.min(...values),peak=Math.max(...values);
  const x=i=>rows.length===1?150:6+288*i/(rows.length-1);
  const y=r=>78-68*(r.rating-floor)/Math.max(1,peak-floor);
  const i=rows.indexOf(current),prior=current.previous??rows[i-1]?.rating;
  return <div className="rating-plot">
    <div className="desk-row"><strong>{current.rating}</strong>{prior!=null&&<span>{current.rating>=prior?'+':''}{current.rating-prior}</span>}<small>{date(current.at)}</small><span className="spacer subtle">Peak {peak}</span></div>
    <svg viewBox="0 0 300 90" preserveAspectRatio="none" role="img" aria-label={'Rating history over '+rows.length+' contests, latest '+last.rating}
      onPointerMove={e=>{const b=e.currentTarget.getBoundingClientRect();setHover(Math.max(0,Math.min(rows.length-1,Math.round(((e.clientX-b.left)/b.width*300-6)/288*(rows.length-1)))));}} onPointerLeave={()=>setHover(null)}>
      {[10,44,78].map(n=><path key={n} d={'M6 '+n+' H294'} stroke="var(--border)"/>)}
      <polyline points={rows.map((r,n)=>x(n)+','+y(r)).join(' ')} fill="none" stroke="var(--accent)" strokeWidth="2.5" vectorEffect="non-scaling-stroke"/>
      <circle cx={x(i)} cy={y(current)} r="3.5" fill="var(--accent)"/>
    </svg>
    <div className="subtle">{current.name}{current.rank?' · #'+current.rank:''}{current.solved!=null?' · '+current.solved+'/'+current.total+' solved':''}</div>
  </div>;
}

function Breakdown({pairs}){
  const max=Math.max(1,...pairs.map(r=>r[1]));
  return <div className="cp-bars">{pairs.map(([name,value])=><div key={name}><span>{name}</span><i><b style={{width:(value/max*100)+'%'}}/></i><strong>{value}</strong></div>)}</div>;
}

export default function PracticeProfiles({imported=[],solvedList=[],saveSolved,loadBank,link={},data,accounts,openProfile,onPractice,onSchedule,pending,loading,refresh,edit,importRoadmap}){
  const [key,setKey]=useState(accounts[0]),[filter,setFilter]=useState('solved'),[search,setSearch]=useState('');
  const current=accounts.includes(key)?key:accounts[0],profile=data?.[current]||{},cf=current==='codeforces',lc=current==='leetcode';
  const analysis=useMemo(()=>profileAnalysis(profile),[profile]);
  const saved=imported.filter(q=>q.platform===current);
  const importedRows=[...new Map([...saved,...(lc?solvedList:[])].map(q=>[q.slug,q])).values()].filter(q=>!analysis.all.some(p=>p.url===q.url||p.problem_id===q.slug)).map(q=>({...q,problem_id:q.slug,solved:true,imported:true}));
  const contests=profile.contestsLog||[];
  const rows=filter==='contests'?[...contests].reverse():[...analysis.all,...importedRows].filter(p=>(filter==='solved'?p.solved:!p.solved)&&[p.title,p.rating,...(p.tags||[])].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
  const [page,pager]=usePage(rows,6,[current,filter,search].join('/'));
  const fetched=profile.fetched_at||data?.cached_at;
  const band=Math.min(3500,analysis.cfTarget);
  const counts=lc?[['Easy',profile.easy||0],['Medium',profile.medium||0],['Hard',profile.hard||0]]:analysis.bands;
  const solved=cf&&profile.complete===false&&profile.totalSolved!=null?analysis.solved:profile.totalSolved;
  return <section className="cp-record">
    <div className="desk-row cp-top">
      {accounts.length>1&&<SegmentedTabs label="Coding platform" value={current} items={accounts.map(k=>({key:k,label:labels[k]}))} onChange={k=>{setKey(k);setSearch('');setFilter('solved');}}/>}
      <button type="button" className="ghost small" onClick={()=>openProfile(current)}>@{profile.handle||labels[current]} ↗</button>
      <span className="spacer subtle" aria-live="polite">{loading?'Updating…':fetched?'Updated '+date(fetched):''}</span>
      <button type="button" className="ghost small" onClick={()=>refresh()} disabled={loading}>Refresh</button>
      <Options dots label="Manage accounts" width={190}>{close=><div className="menu-list"><button type="button" onClick={()=>{close();edit();}}>Edit accounts</button><button type="button" onClick={()=>{close();importRoadmap();}}>Import roadmap</button></div>}</Options>
    </div>
    {profile.refreshError&&<p role="status">Refresh incomplete. Showing saved results.</p>}
    {!profile.ok?<p role="status">{profile.error||'Refresh to load this account.'}</p>:<>
      <div className="cp-stats">{[
        [cf&&!profile.complete?'Solved in snapshot':'Solved',solved??'—'],
        ['Rating',profile.rating??'Unrated'],
        cf?['Peak rating',profile.maxRating??'—']:['Contests',profile.contests??(contests.length||'—')],
        cf?['Rank',profile.rank||'—']:['Global rank',profile.ranking?'#'+profile.ranking.toLocaleString():'—'],
        ...(profile.topPercentage!=null?[['Contest standing','Top '+Number(profile.topPercentage).toFixed(1)+'%']]:[])
      ].map(([label,value])=><div key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>
      {(cf||lc)&&<div className="cp-graphs">
        <div><h3>{lc?'Solved by difficulty':'Solved by problem rating'}</h3>
          {counts.length?<Breakdown pairs={counts}/>:<p className="subtle">No rated solves loaded.</p>}
          <button type="button" className="ghost small" onClick={()=>loadBank(current)}>{cf?'Practice '+Math.max(800,band-100)+'–'+Math.min(3500,band+100):'Practice at my level'}</button>
        </div>
        <div><h3>Contest rating</h3><RatingChart rows={contests}/></div>
      </div>}
      {lc&&<LeetCodeLink link={link} known={link.known} total={link.total} onRead={link.onRead}/>}
      {(analysis.tags.length>0||analysis.retry)&&<section className="cp-card">
      {analysis.tags.length>0&&<div className="desk-row cp-topics"><h3>Solved of tried, by topic</h3>
        {analysis.tags.slice(0,6).map(t=><button type="button" className="ghost small" key={t.name} onClick={()=>{setFilter(t.total>t.solved?'retry':'solved');setSearch(t.name);}}>{t.name} {t.solved}/{t.total}</button>)}</div>}
      {analysis.retry&&<div className="desk-row cp-retry"><strong>Retry next</strong><span>{analysis.retry.title} {analysis.retry.rating||''}</span>
        <button className="ghost small spacer" onClick={()=>onPractice(analysis.retry,current)}>Practice</button>
        {analysis.retry.url&&<button type="button" disabled={pending} className="ghost small" onClick={()=>onSchedule(analysis.retry,current)}>Add to Planner</button>}</div>}</section>}
      <section className="cp-card"><div className="desk-row">
        <SegmentedTabs label="Problem history" items={[{key:'solved',label:'Solved'},{key:'retry',label:'Unsolved'},{key:'contests',label:'Contests'}]} value={filter} onChange={setFilter}/>
        {filter!=='contests'&&<input type="search" aria-label="Find a submission" className="fill" value={search} onChange={e=>setSearch(e.target.value)} placeholder={cf?'Problem, tag or rating':'Find a problem'}/>}
      </div>
      {filter!=='contests'&&(lc||cf)&&<div className="cp-known"><span><b>{lc?link.known:solved}</b> of {profile.totalSolved??'—'} solved problems known</span>
        <ImportSolved key={current+profile.handle} platform={current} saved={saved} save={saveSolved}/></div>}
      <div className="cp-record-list">{page.map((r,i)=>filter==='contests'?<div key={i}><strong>{r.name}</strong><span>#{r.rank} · {r.rating}</span><small>{date(r.at)}</small></div>:
        <div key={r.problem_id||r.title}><button className="ghost small" onClick={()=>onPractice(r,current)}>{r.title} ↗</button><span>{r.rating?r.rating+' · ':''}{r.imported?capitalLevel(r.difficulty):r.tries+(r.tries===1?' try':' tries')}</span><small>{r.submitted_at?date(r.submitted_at):''}</small></div>)}
        {!page.length&&<p className="subtle">No matching {filter==='contests'?'contests':'problems'} in this snapshot.</p>}
      </div>{pager}</section>
    </>}
  </section>;
}
function ImportSolved({platform,saved,save}){
  const [text,set]=useState(''),[err,fail]=useState(''),[adding,add]=useState(false);
  const parsed=useMemo(()=>{
    try{return {list:parseSheet(text).filter(q=>q.platform===platform)};}
    catch(e){return {list:[],error:e.message};}
  },[text,platform]);
  const merged=[...new Map([...saved,...parsed.list].map(q=>[q.slug,q])).values()],more=merged.length-saved.length;
  return <Options dots label="Solved list options" width={adding?360:220}>{close=>!adding?<div className="menu-list">
    <button type="button" onClick={()=>add(true)}>Add solved links</button>
    {saved.length>0&&<button type="button" className="danger" onClick={()=>{close();save(platform,[]);}}>Forget {saved.length} added</button>}
  </div>:<div className="sheet-form"><header><button type="button" className="ghost small" onClick={()=>add(false)}>← Back</button><small>{more>0?more+' new':''}</small></header>
    <textarea aria-label="Solved problem links" value={text} maxLength={1000000} rows={6} onChange={e=>{set(e.target.value);fail('');}} placeholder={labels[platform]+' links, one per line'}/>
    {(err||parsed.error||merged.length>1000)&&<p role="alert">{err||parsed.error||'Up to 1,000 links for each account.'}</p>}
    <footer><label className="file-button">Open a file<input type="file" accept=".csv,.tsv,.md,.txt" onChange={async e=>{
      const f=e.target.files?.[0];if(!f)return;
      try{if(f.size>1000000)throw Error('Use a file under 1 MB.');set(await f.text());fail('');}catch(e){fail(e.message);}
    }}/></label><button type="button" className="primary small" disabled={more<1||merged.length>1000} onClick={()=>{try{save(platform,merged);set('');add(false);close();}catch(e){fail(e.message);}}}>Add</button></footer></div>}</Options>;
}
