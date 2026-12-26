import {emptyScope} from './DiaryScope.jsx';
import {Options} from '../ui/Options.jsx';
import React,{useEffect,useRef,useState} from 'react';
import api from '../../lib/api.js';
import {MarkdownBlock} from '../../lib/markdown.jsx';

const SCOPES={none:'No entries',entry:'This entry',recent:'Last 7 entries',all:'All my entries'};
export default function JournalAssistant({date,hasPasscode,flush,insert,close,privacy}){
  const [prefs,setPrefs]=useState(null),[scope,setScope]=useState(emptyScope);
  const include=scope.scope!=="none";
  const [input,edit]=useState(''),[rows,setRows]=useState([]),[error,fail]=useState('');
  const [busy,wait]=useState(false),[partial,stream]=useState('');
  const request=useRef(null),end=useRef(null),thread=useRef(null),active=useRef(true);
  useEffect(()=>{
    active.current=true;
    api.assistant.warm?.();
    api.assistant.preferences().then(p=>{if(active.current)setPrefs(p);}).catch(e=>fail(e.message));
    const off=api.assistant.onPartial?.(e=>{if(request.current===e.request)stream(e.text);});
    return ()=>{active.current=false;off?.();request.current=null;api.assistant.clear(true).catch(()=>{});};
  },[]);
  useEffect(()=>{if(end.current)end.current.scrollTop=end.current.scrollHeight;},[rows,busy,partial]);
  const read=change=>{reset();setScope(v=>({...v,...change}));};
  const asking=useRef('');
  function reset(){
    request.current=null;thread.current=null;setRows([]);wait(false);fail('');stream('');
    api.assistant.clear(true).catch(()=>{});
  }
  async function ask(text){
    if(request.current||!text.trim())return;
    const id=crypto.randomUUID();
    asking.current=text.trim();request.current=id;wait(true);edit('');fail('');stream('');
    try{
      if(include&&!(await flush()))throw Error('Save your entry before including it.');
      if(!active.current||id!==request.current)return;
      const reply=await api.assistant.chat({message:text.trim(),request:id,threadId:thread.current,
        date,mode:'diary',provider:'local',diaryConsent:include,diaryScope:scope.scope,personal:scope.personal,workspace:false});
      if(!active.current||id!==request.current)return;
      if(!reply.ok)throw Error(reply.error);
      thread.current=reply.threadId;
      setRows(all=>[...all,{id,question:text.trim(),answer:reply.content,source:reply.sources?.find(s=>s.label==='Journal')?.date}]);
    }catch(e){if(active.current&&request.current===id){fail(e.message);edit(text);}}
    finally{if(active.current&&request.current===id){request.current=null;wait(false);stream('');}}
  }
  return <section className="journal-helper" aria-label="Journal assistant">
    <header><strong>Talk it through</strong>
      {hasPasscode&&<Options dots label="Assistant options" width={230}>{done=><>
        {prefs?.diary&&<label className="opt-field">Can read<select disabled={busy} value={scope.scope} onChange={e=>read({scope:e.target.value})}>
          {Object.entries(SCOPES).map(([key,name])=><option key={key} value={key}>{name}</option>)}</select></label>}
        {prefs&&!prefs.diary&&<button type="button" className="ghost small" onClick={()=>{done();privacy();}}>Let it read entries</button>}
        <button type="button" className="ghost small" role="menuitemcheckbox" aria-checked={scope.personal} disabled={busy} onClick={()=>read({personal:!scope.personal})}>{scope.personal?'✓ ':''}Use what I told Apex about me</button>
        {rows.length>0&&<button type="button" className="ghost small" onClick={()=>{done();reset();}}>Clear chat</button>}
      </>}</Options>}
      <button className="ghost small" type="button" aria-label="Close" onClick={close}>×</button></header>
    {!hasPasscode?<button className="ghost small" onClick={privacy}>Set a journal passcode to use private chat</button>:<>
      <div className="journal-conversation" ref={end}>
        {!rows.length&&!busy&&<div className="journal-starters">{(include?['What patterns do you notice?','Sum up what I wrote.','What went well?']:['Help me start writing.','Ask me about my day.']).map(q=><button type="button" className="ghost small" disabled={!prefs} key={q} onClick={()=>ask(q)}>{q}</button>)}</div>}
        {rows.map(row=><div key={row.id}><p className="journal-asked">{row.question}</p><MarkdownBlock text={row.answer}/>
          <button className="link-button" type="button" disabled={row.added||busy} onClick={()=>{
            insert(row.answer);setRows(r=>r.map(item=>item===row?{...row,added:true}:item));
          }}>{row.added?'Added to entry':'Add to entry'}</button></div>)}
        {busy&&<div><p className="journal-asked">{asking.current}</p>{partial?<MarkdownBlock text={partial}/>:<div className="rs-wait" role="status" aria-label="Writing a reply"><i/><i/><i/></div>}</div>}
      </div>
      {error&&<p role="alert">{error}</p>}
      <form onSubmit={e=>{e.preventDefault();ask(input);}}>
        <input autoFocus aria-label="Private question" value={input} maxLength={2500} onChange={e=>edit(e.target.value)} placeholder={include?'Ask about '+SCOPES[scope.scope].toLowerCase():'Ask or just talk'}/>
        {busy?<button type="button" className="ghost small" onClick={reset}>Stop</button>:input.trim()&&<button className="primary small" disabled={!prefs}>Send</button>}
      </form>
      <small className="journal-private">Stays on this computer. Clears when you close it.</small></>}
  </section>;
}
