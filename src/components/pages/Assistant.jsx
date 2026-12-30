import {undoable} from '../../lib/celebrate.js';
import {sure} from '../../lib/ask.js';
import {Tile} from '../ui/Art.jsx';
import ReplyProgress from '../workspace/ReplyProgress.jsx';
import {Options} from '../ui/Options.jsx';
import {Row,ToggleRow} from '../ui/Rows.jsx';
import ChatRail,{recapTitle} from '../workspace/ChatRail.jsx';
import {ActionCard,ReplyTask} from '../workspace/AssistantActions.jsx';
import React,{useEffect,useRef,useState} from 'react';
import api from '../../lib/api.js';
import {MarkdownBlock} from '../../lib/markdown.jsx';
import {PageHeader} from '../ui/ProductUI.jsx';
import {localDay} from '../workspace/WorkspaceControls.jsx';
// The conversation survives a route change, with a reply that is still being written.
let work=null;
export default function Assistant({go}) {
  const [period,setPeriod]=useState('day');
  const [date,setDate]=useState(localDay());
  const [prefs,setPrefs]=useState(null),[provider,setProvider]=useState('local'),[useWorkspace,setUseWorkspace]=useState(true);
  const [notes,setNotes]=useState([]),[noteIds,setNoteIds]=useState([]);
  const [messages,setMessages]=useState([]),[input,setInput]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const isolated=useRef(false);
  useEffect(()=>{
    if(messages.length||busy||input)return;
    let today=localDay();
    const tick=setInterval(()=>{
      const next=localDay();
      if(next!==today){setDate(d=>d===today?next:d);today=next;}
    },15000);
    return ()=>clearInterval(tick);
  },[messages.length,busy,input]);
  const thread=useRef(null),generation=useRef(0),bottom=useRef(null);
  const [archive,setArchive]=useState({chats:[],enabled:true}); 
  const [rail,toggleRail]=useState(()=>window.innerWidth>=1120&&localStorage.getItem('adret.chatRail')!=='hide');
  const [acting,performing]=useState(false);
  const [warm,setWarm]=useState(false);
  const [priority,setPriority]=useState(null);
  const [week,setWeek]=useState(null);
  useEffect(()=>{let live=true;api.insights.report().then(r=>{if(live)setWeek(r);}).catch(()=>{});return()=>{live=false;};},[]);
  const showPriority=provider==='local' && !!prefs?.workspace &&
    useWorkspace && date===localDay() && !noteIds.length && !messages.length && !busy;
  useEffect(()=>{
    if(!showPriority){setPriority(null);return;}
    let alive=true;
    async function refresh(){
      try{
        const snapshot=await api.workspace.list();
        const tasks=snapshot.tasks.filter(t=>!t.kind||t.kind==='task');
        const first=snapshot.picks?.map(id=>tasks.find(t=>t.id===id)).find(Boolean);
        if(alive)setPriority(first||null);
      }catch{if(alive)setPriority(null);}
    }
    refresh();
    window.addEventListener('adret:tasks-changed',refresh);
    return()=>{alive=false;window.removeEventListener('adret:tasks-changed',refresh);};
  },[showPriority]);
  const composer=useRef(null);
  function showRail(value){
    toggleRail(value);
    if(window.innerWidth>=1120)localStorage.setItem('adret.chatRail',value?'show':'hide');
  }
  useEffect(()=>{
    const screen=window.matchMedia('(min-width:1120px)');
    const update=()=>toggleRail(screen.matches&&localStorage.getItem('adret.chatRail')!=='hide');
    screen.addEventListener('change',update);
    return()=>screen.removeEventListener('change',update);
  },[]);
  useEffect(()=>{
    if(provider!=='local'||!prefs||warm)return;
    const t=setTimeout(()=>{setWarm(true);api.assistant.warm?.().catch(()=>{});},550);
    return()=>clearTimeout(t);
  },[provider,prefs,warm]);
  async function perform(replyId,values){
    if(acting||busy)return;
    performing(true);
    try{
      const receipt=await api.assistant.perform({threadId:thread.current,replyId,values});
      setMessages(rows=>rows.map(r=>r.id===replyId?{...r,receipt,content:receipt.label}:r));
      if(!receipt.dismissed){
        window.dispatchEvent(new Event('adret:tasks-changed'));
        window.dispatchEvent(new Event('adret:reminder-change'));
      }
      loadHistory();
    }catch(e){setError(e.message);}
    finally{performing(false);}
  }
  const [partial,setPartial]=useState('');
  const request=useRef(''),persisted=useRef(false);
  const latest=useRef({});
  latest.current={provider,date,period,useWorkspace,input,messages,noteIds};
  function loadHistory(){api.assistant.history().then(h=>{if(h)setArchive(h);}).catch(e=>setError(e.message));}
  useEffect(()=>{
    const open=e=>{
      if(busy||input||(messages.length&&!persisted.current)){setNotice('Saved in Chats.');loadHistory();return;}
      reopen(e.detail.id);
    };
    const ask=e=>{if(!busy)setInput(e.detail);};
    window.addEventListener('adret:open-chat',open);
    window.addEventListener('adret:ask',ask);
    return ()=>{window.removeEventListener('adret:open-chat',open);window.removeEventListener('adret:ask',ask);};
  },[busy,input,messages.length]);
  function blank(){
    generation.current++;thread.current=null;request.current='';persisted.current=false;setMessages([]);setInput('');setError('');setNotice('');setBusy(false);setPartial('');
  }
  function reset(){blank();work=null;api.assistant.clear().catch(()=>{});}
  function changeContext(){
    const text=input;
    reset();setInput(text);
  }
  function apply(snapshot){
    const {options:o}=snapshot;
    setMessages(snapshot.messages);setDate(o.date);setPeriod(o.period||'day');setProvider(o.provider);
    setUseWorkspace(o.workspace);setNoteIds(o.noteIds);thread.current=snapshot.id;persisted.current=!!(snapshot.persisted??snapshot.id);setInput(snapshot.input||'');
  }
  async function reopen(id){
    if(busy||acting)return;
    if(window.innerWidth<1120)showRail(false);
    blank();work=null;
    const revision=generation.current;
    try{const snapshot=await api.assistant.restore(id);if(revision===generation.current)apply(snapshot);}
    catch(e){if(revision===generation.current)setError(e.message);}
  }
  async function removeChat(id){
    const ids=[id].flat();
    if(ids.length>1&&!await sure('Delete '+ids.length+' old recaps?'))return;
    // One chat goes at once and can come back for a few seconds. It is only erased after that.
    const before=archive,open=thread.current;
    setArchive(a=>({...a,chats:a.chats.filter(c=>!ids.includes(c.id))}));
    if(ids.includes(open)){work=null;blank();}
    undoable(ids.length>1?ids.length+' recaps deleted':'Chat deleted',{
      commit:async()=>{let left;for(const one of ids)left=await api.assistant.forget(one);if(left)setArchive(left);},
      undo:()=>{setArchive(before);if(ids.includes(open))reopen(open);},
    });
  }
  useEffect(()=>{
    let alive=true;
    let start;
    try{start=JSON.parse(sessionStorage.getItem('adret.assistantStart')||'null');sessionStorage.removeItem('adret.assistantStart');}catch{}
    if(start?.chat)start.recap=start.chat;
    if(start?.recap&&(work?.input||work?.pending||work?.messages?.length&&!work?.persisted)){
      start=null;
      setNotice('Saved in Chats.');
    }
    if(start){
      work=null;isolated.current=!!start.isolated;
      if(start.date)setDate(start.date);
      if(start.message)setInput(start.message);
      if(start.noteId)setNoteIds([start.noteId]);
    }
    const resume=work;if(!resume?.pending)work=null;
    api.assistant.preferences().then(async p=>{
      if(!alive)return;
      setPrefs(p);setUseWorkspace(p.workspace&&!isolated.current);
      if(!p.notes)setNoteIds([]);
      if(start?.recap&&p.workspace){
        try{const saved=await api.assistant.restore(start.recap);if(alive)apply(saved);}
        catch{if(alive)setNotice('This chat is no longer saved.');}
      }
      if(resume&&(!resume.options.workspace||p.workspace)&&(!resume.options.noteIds.length||p.notes)&&(resume.options.provider!=='cloud'||p.cloud)){
        apply(resume);
        if(resume.pending){request.current=resume.pending.id;setBusy(true);finish(resume.pending,generation.current);}
        else if(resume.id&&resume.persisted){
          try{const previous=await api.assistant.restore(resume.id);if(alive&&thread.current===resume.id)setMessages(previous.messages);}
          catch{if(alive)blank();}
        }
      }
      if(p.notes){const rows=await api.notes.list({limit:200});if(alive)setNotes(rows||[]);}
    }).catch(e=>{if(alive)setError(e.message);});
    loadHistory();
    const stream=api.assistant.onPartial?.(chunk=>{if(chunk.request===request.current)setPartial(chunk.text);});
    return()=>{
      alive=false;generation.current++;stream?.();
      const {provider,date,period,useWorkspace,noteIds,input,messages}=latest.current;
      if(!work&&(input||messages.length||thread.current))work={id:thread.current,input,messages,options:{provider,date,period,workspace:useWorkspace,noteIds},persisted:persisted.current};
    };
  },[]);
  useEffect(()=>{if(messages.length||busy)bottom.current?.scrollIntoView({block:'nearest'});},[messages,busy]);
  function send(value=input,over={}){
    const text=value.trim();if(!text||busy||acting||!prefs)return;
    const id=crypto.randomUUID();
    const opts={mode:'work',provider,date,period,workspace:useWorkspace,noteIds,...over};
    const rows=[...(over.period?[]:messages),{role:'user',content:text,id}];
    setInput('');setPartial('');setError('');setNotice('');setBusy(true);setMessages(rows);request.current=id;
    const pending={id,text,reply:api.assistant.chat({...opts,request:id,threadId:thread.current,resumeSaved:persisted.current,message:text})};
    work={pending,options:opts,messages:rows,id:thread.current};
    finish(pending,generation.current);
  }
  async function finish(pending,revision){
    try{
      const result=await pending.reply;
      if(revision!==generation.current)return;
      if(!result.ok)throw Error(result.error);
      thread.current=result.threadId;persisted.current=result.saved;
      if(result.warning)setNotice(result.warning);
      setMessages(rows=>[...rows,{role:'assistant',content:result.content,id:result.replyId,draft:result.draft,model:result.model,provider:result.provider,sources:result.sources,next:result.next}]);
    }catch(e){if(revision===generation.current){setError(e.message);setInput(pending.text);setMessages(rows=>rows.slice(0,-1));}}
    finally{if(revision===generation.current){if(work?.pending===pending)work=null;request.current='';setPartial('');setBusy(false);loadHistory();}}
  }
  async function save(message) {
    try{await api.assistant.saveReply({threadId:thread.current,replyId:message.id,kind:'note'});setMessages(rows=>rows.map(m=>m.id===message.id?{...m,saved:true}:m));setNotice('Saved as a note.');}catch(e){setError(e.message);}
  }
  function settings(){sessionStorage.setItem('adret.settings.tab','assistant');go('settings');}
  // Each starter is built from today's rows, so pressing one gives an answer about this week, not a template.
  const nextTopic=(week?.tracks.find(t=>t.today&&t.next)||week?.tracks.find(t=>t.next))?.next;
  const starters=!prefs?.workspace||!useWorkspace||noteIds.length?[{text:'Help me break down a problem'},{text:'Brainstorm a project with me'}]
    :[{text:'Plan the rest of my day',hint:'Fits classes, tracks and due tasks into the hours left'},
      {text:'Where did my time go?',hint:'Last seven days, PC and phone'},
      {text:'What am I behind on?',hint:'Every track against its planned days'},
      ...(nextTopic?[{text:'Quiz me on '+nextTopic.title,hint:'One question at a time, on your next topic',
        send:'Quiz me on "'+nextTopic.title+'". Ask only this question and wait for my answer: '+(nextTopic.question||nextTopic.goal)}]:[])];
  const seen=noteIds.length?noteIds.length+(noteIds.length===1?' note':' notes'):useWorkspace&&prefs?.workspace?'My tasks':'Nothing extra';
  const scope=['Uses: '+seen,date!==localDay()&&new Date(date+'T12:00:00').toLocaleDateString([],{day:'numeric',month:'short'}),provider==='cloud'&&'cloud'].filter(Boolean).join(', ');
  const empty=!messages.length&&!busy;
  const showHistory=rail&&archive.chats.length>0;
  function fresh(){reset();setNoteIds([]);setProvider('local');setPeriod('day');setDate(localDay());setUseWorkspace(!!prefs?.workspace);composer.current?.focus();}
  return <div className="product-page assistant-page"><PageHeader eyebrow="Assistant" actions={<>
      {archive.chats.length>0&&!rail&&<button className="ghost" type="button" onClick={()=>showRail(true)}>Chats</button>}
      {!showHistory&&<button type="button" disabled={busy||acting||!messages.length&&!input} className="ghost" onClick={fresh}>New chat</button>}</>}/>
    {error&&<div className="product-notice error" role="alert">{error}</div>}{notice&&<div className="product-notice" role="status">{notice}</div>}
    <div className={'ask-desk'+(showHistory?' with-history':'')}>
      {showHistory&&<ChatRail archive={archive} current={thread.current} busy={busy||acting} onOpen={reopen} onDelete={removeChat} onNew={fresh} fresh={empty&&!input} onClose={()=>showRail(false)}/>}
      <section className="ask-pane" aria-label="Conversation" data-empty={empty||undefined}>
        {empty?<h2>{noteIds.length?'Ask about your notes':'What would you like to do?'}</h2>:<div className="ask-thread">
          {messages.map((message,n)=>message.role==='user'?(message.scheduled?null:<p key={message.id} className="journal-asked">{recapTitle(message.content)}</p>):<article key={message.id} className="ask-reply">
            {message.draft?<ActionCard message={message} busy={acting||busy} perform={perform} go={go}/>:<>
              <MarkdownBlock text={message.content}/>
              <div className="reply-actions">
                <button type="button" className="ghost small" disabled={busy||acting||message.saved} onClick={()=>save(message)}>{message.saved?'Saved':'Save as a note'}</button>
                <ReplyTask text={message.content} go={go}/>
                {message.sources?.length>0&&<Options label="Sources" align="start" width={260}><div className="ask-sources">{message.sources.map(s=><span key={s.label}>{s.label}<small>{s.date||s.count}</small></span>)}</div></Options>}
              </div>
              {n===messages.length-1&&!busy&&message.next?.length>0&&<div className="ask-next">{message.next.map(x=><button type="button" key={x.send} className="ghost small" onClick={()=>send(x.send)}>{x.label}</button>)}</div>}
            </>}
          </article>)}
          {busy&&<ReplyProgress text={partial} onCancel={reset}/>}<div ref={bottom} className="ask-end"/>
        </div>}
        <form className="ask-box" onSubmit={e=>{e.preventDefault();send();}}>
          <textarea ref={composer} rows={1} maxLength={2500} disabled={busy||acting} aria-label="Message" placeholder="Ask a question or say what to do" value={input} onChange={e=>setInput(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();send();}}}/>
          <div>
            {prefs?.workspace&&useWorkspace&&!noteIds.length&&<Options align="start" width={200} label="Actions" disabled={busy||acting}>
              {close=><div className="menu-list">{[['Plan my day','Plan my day'],['New task','Add a task'],['Time block','Schedule'],['Reminder','Remind me'],['Focus timer','Start a 25 minute focus timer'],['Break','Take a 5 minute break'],['Break down a task','Break down'],['New project','Create a project']].map(([label,prompt])=>
                <button type="button" className="ghost small" key={label} onClick={()=>{close();setInput(prompt+(input.trim()?' '+input.trim():' '));requestAnimationFrame(()=>composer.current?.focus());}}>{label}</button>)}</div>}
            </Options>}
            <Options label={scope} title="What it can use" width={330} align="start" disabled={busy||acting}>
              {close=><div className="ask-scope">
                <ToggleRow label="My tasks and progress" sub={prefs?.workspace?undefined:'Off in settings'} checked={useWorkspace&&!!prefs?.workspace} disabled={!prefs?.workspace} onChange={on=>{changeContext();setUseWorkspace(on);}}/>
                <Row label="Day"><input aria-label="Assistant date" type="date" max={localDay()} value={date} onChange={e=>{if(e.target.value){changeContext();setDate(e.target.value);}}}/></Row>
                {prefs?.cloud&&<Row label="Runs on"><select aria-label="Runs on" value={provider} onChange={e=>{changeContext();setProvider(e.target.value);}}><option value="local">This computer</option><option value="cloud">Ollama cloud</option></select></Row>}
                {prefs?.notes&&notes.length>0&&<fieldset><legend>Notes, up to three</legend>{notes.map(note=><label className="check" key={note.id}><input type="checkbox" checked={noteIds.includes(note.id)} disabled={!noteIds.includes(note.id)&&noteIds.length>=3} onChange={e=>{changeContext();setNoteIds(e.target.checked?[...noteIds,note.id]:noteIds.filter(id=>id!==note.id));}}/><span>{note.title||'Untitled'}</span></label>)}</fieldset>}
                <button type="button" className="ghost small" onClick={()=>{close();settings();}}>Assistant settings</button>
              </div>}
            </Options>
            <button className="primary" type="submit" disabled={busy||acting||!input.trim()||!prefs}>Send</button>
          </div>
        </form>
        {empty&&<div className="ask-starters">
          {showPriority&&priority&&<button type="button" className="ghost" title="Pinned for today" onClick={()=>send('Help me get started on my pinned task: '+priority.title)}><Tile of={[priority.title]}/><span>Start on {priority.title}</span></button>}
          {starters.map(s=><button key={s.text} type="button" className="ghost" title={s.hint} disabled={!prefs} onClick={()=>send(s.send||s.text)}><Tile kind={/^Plan/.test(s.text)?'calendar':/time go/.test(s.text)?'chart':/behind/.test(s.text)?'flame':/^Quiz/.test(s.text)?'help':'bulb'}/><span>{s.text}</span></button>)}
        </div>}
      </section>
    </div>
  </div>;
}
