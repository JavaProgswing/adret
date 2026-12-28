import React,{useEffect,useMemo,useState} from 'react';

const iso=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const label=(date,today)=>date===today?'Today':new Date(date+'T12:00:00').toLocaleDateString([],{weekday:'short',day:'numeric',month:'short'});

/** A month with a dot on written days, search, and that month's entries. */
export default function JournalSide({dates,selected,today,onPick}){
  const [month,setMonth]=useState(selected.slice(0,7)),[query,setQuery]=useState('');
  useEffect(()=>setMonth(selected.slice(0,7)),[selected]);
  const written=useMemo(()=>dates.filter(d=>(d.preview||'').trim()||d.attachments>0),[dates]),has=useMemo(()=>new Set(written.map(d=>d.date)),[written]);
  const first=new Date(month+'-01T12:00:00'),lead=(first.getDay()+6)%7,count=new Date(first.getFullYear(),first.getMonth()+1,0).getDate();
  const move=n=>setMonth(iso(new Date(first.getFullYear(),first.getMonth()+n,1,12)).slice(0,7));
  const q=query.trim().toLowerCase(),shown=q?written.filter(d=>(d.preview||'').toLowerCase().includes(q)||new Date(d.date+'T12:00:00').toLocaleDateString([],{weekday:'long',month:'long',day:'numeric'}).toLowerCase().includes(q)):written.filter(d=>d.date.startsWith(month));
  return <aside className="journal-side" aria-label="Journal entries">
    <div className="journal-month"><button type="button" className="ghost small" aria-label="Previous month" onClick={()=>move(-1)}>‹</button>
      <strong aria-live="polite">{first.toLocaleDateString([],{month:'long',year:'numeric'})}</strong>
      <button type="button" className="ghost small" aria-label="Next month" disabled={month>=today.slice(0,7)} onClick={()=>move(1)}>›</button></div>
    <div className="journal-days">
      {Array.from({length:7},(_,i)=><small key={'w'+i} aria-hidden="true">{new Date(2024,0,1+i).toLocaleDateString([],{weekday:'narrow'})}</small>)}
      {Array.from({length:count},(_,i)=>{const date=month+'-'+String(i+1).padStart(2,'0');return <button type="button" key={date} style={i?undefined:{gridColumnStart:lead+1}} disabled={date>today} data-written={has.has(date)||undefined} data-today={date===today||undefined}
        aria-pressed={date===selected} aria-label={new Date(date+'T12:00:00').toLocaleDateString([],{weekday:'long',month:'long',day:'numeric'})+(has.has(date)?', written':'')} onClick={()=>onPick(date)}>{i+1}</button>;})}
    </div>
    {written.length>0&&<input type="search" placeholder="Search entries" aria-label="Search journal entries" value={query} onChange={e=>setQuery(e.target.value)}/>}
    <div className="journal-list">{shown.map(d=><button type="button" key={d.date} aria-current={d.date===selected||undefined} onClick={()=>onPick(d.date)}><b>{label(d.date,today)}</b><span>{(d.preview||'').replace(/#+\s*\d{1,2}:\d{2}(\s*·\s*[^\n]*)?/g,' ').replace(/[*_>#`]/g,'').replace(/^\s*\d+ attachments?$/,t=>t.replace('attachment','file')).trim()}</span></button>)}
      {q&&!shown.length&&<small>Nothing matches “{query}”.</small>}</div>
  </aside>;
}
