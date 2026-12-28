import React,{useEffect,useRef,useState} from 'react';
import api from '../lib/api.js';
import {sure} from '../lib/ask.js';
import {watchOllama} from '../lib/ollama-watch.mjs';
import {Card,Row} from './ui/Rows.jsx';
import {Options} from './ui/Options.jsx';

const JOB={chat:'Chats, plans and recaps',code:'Writing code',picture:'Reading pictures',search:'Finding notes by meaning'};
const size=gb=>gb<1?Math.round(gb*1000)+' MB':gb+' GB';

/** What this PC can run, and what is being fetched. Shared by Settings and getting started. */
export function useAiSetup(on=true){
  const [ai,setAi]=useState(null),now=useRef(null);
  now.current=ai;
  useEffect(()=>{
    if(!on)return undefined;
    let live=true;const take=s=>{if(live&&s)setAi(s);};
    api.ai.state().then(take).catch(()=>{});
    const off=api.ai.onChanged(take);
    const unwatch=watchOllama({ping:async()=>!!(await api.ollama.ping())?.ok,shown:()=>!!now.current?.running,load:async changed=>{
      if(now.current?.job)return;
      take(await api.ai.state());
      if(live&&changed)window.dispatchEvent(new Event('adret:ollama'));
    }});
    return()=>{live=false;off?.();unwatch();};
  },[on]);
  const get=async names=>{
    const s=await api.ai.get(names);
    setAi(s);window.dispatchEvent(new Event('adret:ollama'));
    return s;
  };
  /** start, halt, update, uninstall, move, or remove and rest with a model's name. */
  const act=async(what,name)=>{const s=await api.ai[what](name);if(s?.plan)setAi(s);window.dispatchEvent(new Event('adret:ollama'));};
  return {ai,get,act,stop:()=>api.ai.stop()};
}
const STEP={install:'Installing Ollama',start:'Starting Ollama',halt:'Stopping Ollama',update:'Updating Ollama',uninstall:'Removing Ollama',remove:'Deleting the model',rest:'Freeing memory',clear:'Deleting the spare models',switch:'Checking the new folder'};
export const stepText=job=>STEP[job.step]||`${job.step==='move'?'Moving models':job.name}, ${(job.done/1e9).toFixed(1)} of ${(job.total/1e9).toFixed(1)} GB`;
export function Progress({job,stop}){
  const known=['download','move'].includes(job.step)&&job.total>0;
  return <div className="ai-job" role="status"><span>{stepText(job)}</span>
    <progress aria-label={stepText(job)} {...(known?{value:job.done,max:job.total}:{})}/>
    {['install','start','download','move'].includes(job.step)&&<button type="button" className="ghost small" onClick={stop}>Stop</button>}</div>;
}

/** What this PC can run, whether it is running, and what is still worth getting. */
export default function AiSetup(){
  const {ai,get,stop,act}=useAiSetup();
  if(!ai)return <Row label="Local AI" sub="Looking at this PC"/>;
  const missing=ai.plan.filter(p=>!p.have),total=missing.reduce((n,p)=>n+p.gb,0);
  const pc=[ai.gpu&&ai.vram>=1?`${ai.gpu.replace(/^NVIDIA GeForce |^AMD | Laptop GPU$/g,'')}${/\d ?GB/i.test(ai.gpu)?'':`, ${ai.vram} GB`}`:'No graphics card for AI, so small models',`${ai.ram} GB memory`].join(' · ');
  return <>
    <Row label="Ollama" sub={!ai.found?'Not installed':ai.running?['Running',ai.version&&'version '+ai.version].filter(Boolean).join(' · '):'Stopped'}>
      {!ai.job&&(!ai.found?<button type="button" className="primary small" onClick={()=>get(missing.map(p=>p.name))}>Set it up · {size(Math.round(total*10)/10)}</button>
        :!ai.running?<button type="button" className="primary small" onClick={()=>act('start')}>Start</button>
        :ai.local&&<button type="button" className="ghost small" onClick={()=>act('halt')}>Stop</button>)}
      {ai.found&&ai.local&&<Options dots label="Ollama options" width={190}>{close=><div className="menu-list">
        <button type="button" disabled={!!ai.job} onClick={()=>{close();act('update');}}>Update Ollama</button>
        <button type="button" className="danger" disabled={!!ai.job} onClick={async()=>{close();if(await sure('Remove Ollama? The AI here stops working. The models stay in their folder.'))act('uninstall');}}>Remove Ollama</button></div>}</Options>}</Row>
    {!ai.found&&!ai.job&&<p className="ai-note">Installs Ollama, a free program that runs AI on your own PC, then downloads the models below from ollama.com.</p>}
    {ai.job&&<Progress job={ai.job} stop={stop}/>}
    {ai.said&&!ai.job&&<p className="ai-note" role="status">{ai.said}</p>}
    {ai.error&&<p role="alert">{ai.error} {!ai.found&&<button type="button" className="ghost small" onClick={()=>api.ext.open('https://ollama.com/download')}>Open ollama.com ↗</button>}</p>}
    <Row label="This PC" sub={pc}>{ai.running&&!missing.length?<span className="ai-ready">Has every model it needs</span>:ai.running&&!ai.job&&missing.length>1&&<button type="button" className="primary small" onClick={()=>get(missing.map(p=>p.name))}>Get what suits it · {size(Math.round(total*10)/10)}</button>}</Row>
    {(ai.running||!ai.found)&&missing.length>0&&<ul className="ai-plan">{missing.map(p=><li key={p.task}>
      <span><strong>{JOB[p.task]}</strong><small>{p.using?`${p.using} now. ${p.name} suits this PC better`:p.name}{p.tight?'. Will be slow here':''}</small></span>
      <button type="button" className="ghost small" disabled={!!ai.job} onClick={()=>get([p.name])}>Get {size(p.gb)}</button></li>)}</ul>}
  </>;
}

/** The models on this PC and the folder they are in. */
export function Models(){
  const {ai,get,act}=useAiSetup(),[name,setName]=useState('');
  if(!ai?.running)return null;
  const rows=ai.installed.filter(m=>!m.cloud),taken=rows.reduce((n,m)=>n+m.gb,0),busy=!!ai.job;
  const about=m=>[size(m.gb),m.jobs.map(j=>JOB[j]).join(', ')||'Not used here',m.awake&&'in memory now'].filter(Boolean).join(' · ');
  return <Card title="Models" className="ai-models">
    <Row label="Folder" sub={[ai.folder,`${Math.round(taken)} GB of models`,ai.free!=null&&ai.free+' GB free'].filter(Boolean).join(' · ')}>
      <button type="button" className="ghost small" onClick={()=>api.ai.openFolder()}>Open</button>
      {ai.local&&<button type="button" className="ghost small" disabled={busy||!rows.length} onClick={()=>act('move')}>Move</button>}</Row>
    {ai.astray?.length>0&&<Row label="A setting names another folder" sub={`${ai.astray.join(', ')} · after a restart Ollama may not find these models`}>
      <button type="button" className="ghost small" disabled={busy} onClick={()=>act('settle')}>Fix it</button></Row>}
    {ai.spare?.map(p=><Row key={p.at} label="Models that are not used" sub={`${p.at} · ${size(p.gb)}`}>
      <button type="button" className="ghost small set-danger" disabled={busy} onClick={async()=>{
        if(await sure(`Delete the models in ${p.at}? ${p.only.length?`Only that folder has ${p.only.join(', ')}. `:'Ollama has all of them in the folder it uses. '}Other files there stay.`))act('clear',p.at);}}>Delete</button></Row>)}
    {rows.map(m=><Row key={m.name} label={m.name} sub={about(m)}>
      {m.awake&&<button type="button" className="ghost small" disabled={busy} onClick={()=>act('rest',m.name)}>Free memory</button>}
      <button type="button" className="ghost small set-danger" disabled={busy} onClick={async()=>{
        if(await sure(`Delete ${m.name}? ${m.jobs.length?'It is used for: '+m.jobs.map(j=>JOB[j].toLowerCase()).join(', ')+'. ':''}You can download it again.`))act('remove',m.name);}}>Delete</button></Row>)}
    <form className="ai-add" onSubmit={e=>{e.preventDefault();if(name.trim()&&!busy){get([name.trim()]);setName('');}}}>
      <input aria-label="Model to add" placeholder="Another model, like gemma3:4b" value={name} maxLength={90} spellCheck={false} onChange={e=>setName(e.target.value)}/>
      <button type="submit" className="ghost small" disabled={busy||!name.trim()}>Get</button>
      <button type="button" className="ghost small" onClick={()=>api.ext.open('https://ollama.com/library')}>Browse ↗</button></form>
  </Card>;
}
