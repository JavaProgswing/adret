import React,{useState} from 'react';

function group(date){
  const now=new Date(),midnight=+new Date(now.getFullYear(),now.getMonth(),now.getDate());
  if(date>=midnight)return 'Today';
  if(date>=midnight-86400000)return 'Yesterday';
  if(date>=midnight-6*86400000)return 'Last 7 days';
  return 'Older';
}

/** A recap is asked for in one fixed sentence; people see what it is instead. */
export const recapTitle=text=>{
  const kind=/^Summarize my (day|week|month) using the Wrapped totals/.exec(text)?.[1];
  return kind?'Recap of the '+kind:text;
};
/** The date first, because it is what tells one recap from the next. */
function shortRecap(chat){
  const saved=/^(\w+) recap · (\d{4}-\d{2}-\d{2})/.exec(chat.title),asked=/^Summarize my (day|week|month)/.exec(chat.title)?.[1];
  if(!saved&&!asked)return chat.title;
  const day=saved?new Date(saved[2]+'T12:00:00'):new Date(chat.updated);
  return day.toLocaleDateString([],{month:'short',day:'numeric'})+' · '+(saved?.[1]||{day:'Day',week:'Week',month:'Month'}[asked]);
}
export default function ChatRail({archive,current,busy,onOpen,onDelete,onNew,fresh,onClose}){
  const [query,search]=useState('');
  const found=archive.chats.filter(c=>c.title.toLowerCase().includes(query.trim().toLowerCase()));
  const chats=found.filter(c=>!c.recap),recaps=found.filter(c=>c.recap);
  const row=c=><div key={c.id} className={'rail-item'+(c.id===current?' active':'')}>
    <button type="button" title={c.title+'\n'+new Date(c.updated).toLocaleString([],{dateStyle:'medium',timeStyle:'short',hourCycle:'h23'})+(c.provider==='cloud'?' · Cloud':'')} aria-current={c.id===current?'page':undefined} disabled={busy||c.unavailable} onClick={()=>onOpen(c.id)}>{c.recap?shortRecap(c):c.title}</button>
    <button type="button" className="rail-remove" disabled={busy} title="Delete chat" aria-label={'Delete '+c.title} onClick={()=>onDelete(c.id)}>×</button>
  </div>;
  return <aside className="ask-rail" aria-label="Chat history">
    <header>
      <button type="button" className="ghost rail-new" disabled={busy||fresh} onClick={onNew}><svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.700" strokeLinecap="round" aria-hidden="true"><path d="M8 3v10M3 8h10"/></svg>New chat</button>
      <button type="button" className="ghost small" aria-label="Hide chats" title="Hide chats" onClick={onClose}>
        <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><rect x="2" y="3" width="16" height="14" rx="2"/><path d="M8 3v14"/></svg>
      </button>
    </header>
    {archive.chats.length>8&&<input type="search" placeholder="Search chats" aria-label="Search chat titles" value={query} onChange={e=>search(e.target.value)}/>}
    <div className="rail-list">
      {chats.map((c,i)=><React.Fragment key={c.id}>
        {(!i||group(chats[i-1].updated)!==group(c.updated))&&<h4>{group(c.updated)}</h4>}{row(c)}
      </React.Fragment>)}
      {!found.length&&<p className="subtle">No matching titles.</p>}
      {recaps.length>0&&<details className="rail-recaps" open={!chats.length||undefined}><summary>Recaps<small>{recaps.length}</small></summary>{recaps.map(row)}
        <button type="button" className="ghost small danger" disabled={busy} onClick={()=>onDelete(recaps.map(c=>c.id))}>Delete all</button></details>}
    </div>
  </aside>;
}
