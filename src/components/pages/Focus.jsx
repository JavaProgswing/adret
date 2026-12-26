import {Spot} from '../ui/Art.jsx';
import Fold from '../ui/Fold.jsx';
import React,{useEffect,useState} from 'react';
import api from '../../lib/api.js';
import ZenMode from '../ZenMode.jsx';
import QuickFocus from '../workspace/QuickFocus.jsx';
import {SessionRows,TimeSummary} from '../workspace/TimeSummary.jsx';

export default function Focus({go,log,timer}) {
  const [data,setData]=useState(null),[request,setRequest]=useState(null);
  const [parking,setParking]=useState(''),[message,setMessage]=useState('');
  useEffect(()=>{
    const reload=()=>api.workspace.list().then(setData).catch(e=>setMessage(e.message));
    reload();
    window.addEventListener('apex:tasks-changed',reload);
    window.addEventListener('apex:show-timer',reload);
    return ()=>{
      window.removeEventListener('apex:tasks-changed',reload);
      window.removeEventListener('apex:show-timer',reload);
    };
  },[]);
  useEffect(()=>{
    if(!data)return;
    const take=key=>{const val=sessionStorage.getItem(key);sessionStorage.removeItem(key);return val;};
    if(take('apex.chooseBreak')){setRequest({rest:true});return;}
    const id=take('apex.focusTask'),title=take('apex.focusTitle');
    const task=data.tasks.find(t=>String(t.id)===id);
    const lane=take('apex.focusArea'),area=data.lanes.find(l=>String(l.id)===lane&&l.status==='active');
    let preset;
    try {preset=JSON.parse(take('apex.focusPreset'));}catch{}
    if(task||area||title||preset)setRequest({task,area,title:title||preset?.title,minutes:preset?.minutes});
  },[data]);
  async function park(event){
    event.preventDefault();
    try{
      await api.tasks.create({title:parking.trim(),category:'Personal',source:'workspace'});
      setParking('');setMessage('Added to your tasks.');window.dispatchEvent(new Event('apex:tasks-changed'));
    }catch(e){setMessage(e.message);}
  }
  return <div className="focus-page">
    <TimeSummary log={log} timer={timer}/>
    <div className="block-layout">
      {data?<QuickFocus full go={go} tasks={data.tasks.filter(t=>t.kind!=='class-template')} preferred={data.tasks.find(t=>t.id===data.picks[0])}
        areas={data.lanes.filter(l=>l.status==='active')} request={request} log={log}/>:<p>Loading timer…</p>}
      <aside className="block-side">
        <Fold name="focus.log" title="Today’s log" initial summary={log?.rows.length?log.rows.length+' saved':''}>
          {log?.rows.length?<SessionRows timer={timer} go={go} compact rows={log.rows} limit={3}/>:<Spot name="camp">Nothing timed yet today.</Spot>}
        </Fold>
        <Fold name="focus.later" title="Save for later" summary={parking?'Draft':''}><form onSubmit={park} className="block-actions"><input aria-label="Something for later" value={parking} maxLength={180} onChange={e=>setParking(e.target.value)} placeholder="An idea, link or reminder…"/>
          <button className="ghost" disabled={!parking.trim()}>Save</button></form>{message&&<p role="status">{message}</p>}</Fold>
      </aside>
    </div>
    <ZenMode hideIdle/>
  </div>;
}
