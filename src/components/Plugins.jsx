import {sure} from '../lib/ask.js';
import React,{useCallback,useEffect,useState} from 'react';
import api from '../lib/api.js';
import {Options} from './ui/Options.jsx';
import {Switch} from './ui/Rows.jsx';
import {Tile} from './ui/Art.jsx';

const day=iso=>new Date(iso+'T12:00:00').toLocaleDateString([],{day:'numeric',month:'short'});
function ago(iso){
  const when=new Date(iso),today=when.toDateString()===new Date().toDateString();
  return today?when.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):when.toLocaleDateString([],{day:'numeric',month:'short'});
}
const GIVES={classes:'classes',days:'day orders',tasks:'assignments'};
const words=list=>list.length<2?list.join(''):list.slice(0,-1).join(', ')+' and '+list.at(-1);

export function usePlugins(){
  const [plugins,setPlugins]=useState(null);
  const load=useCallback(()=>api.plugins.list().then(setPlugins).catch(()=>setPlugins([])),[]);
  useEffect(()=>{load();const off=api.plugins.onChanged(load);return()=>off?.();},[load]);
  return {plugins,load};
}
function detail(p,busy){
  if(busy==='signin')return `Finish signing in in the ${p.name} window`;
  if(busy)return 'Reading '+p.name+'…';
  if(p.problem)return p.problem;
  if(!p.connected)return p.about||'Brings in your '+words(p.gives.map(g=>GIVES[g]));
  if(p.needsLogin)return 'Signed out. Sign in again to stay current';
  if(p.ended)return (p.label||'The term')+' is over. New classes load once '+p.name+' has them';
  return [p.courses&&p.courses+' courses',p.tasks&&p.tasks+' assignments',p.label.toLowerCase(),p.gives.includes('days')&&(p.daysUntil?'day orders until '+day(p.daysUntil):'no day orders yet'),'updated '+ago(p.syncedAt)].filter(Boolean).join(' · ');
}
/** One plugin: what it last brought, and the one thing to do about it. */
export function PluginRow({plugin:p,quiet=false,manage=false,onChanged}){
  const [busy,setBusy]=useState(''),[error,setError]=useState('');
  async function run(name,work){
    setBusy(name);setError('');
    try{const r=await work();if(r?.ok===false&&!r.closed)setError(r.error);else if(!r?.closed)onChanged?.();}
    catch(e){setError(e.message);}finally{setBusy('');}
  }
  const ready=p.connected&&!p.needsLogin;
  if(quiet&&ready&&!busy&&!error)return null;
  return <section className="desk-row plugin-row" aria-label={p.name}>
    <Tile kind="book" quiet={!p.on}/>
    <span className="fill"><strong>{p.name}</strong><small role="status">{detail(p,busy)}</small>{error&&<small className="error" role="alert">{error}</small>}</span>
    {p.on&&(ready||!p.signIn?<button type="button" className="ghost small" disabled={!!busy} onClick={()=>run('sync',()=>api.plugins.sync(p.id))}>Update</button>
      :<button type="button" className="primary small" disabled={busy==='sync'} onClick={()=>run('signin',()=>api.plugins.signIn(p.id))}>{busy==='signin'?'Show window':'Sign in'}</button>)}
    {(p.connected||manage&&!p.builtIn)&&<Options dots label={p.name+' options'} width={230}>{close=><div className="menu-list">
      {p.connected&&p.options.map(o=>o.choices.map(([value,label])=><button type="button" className="ghost small" key={o.key+value} aria-pressed={(p.chosen[o.key]||'')===value} onClick={()=>{close();run('option',()=>api.plugins.setOption(p.id,o.key,value));}}>{label}</button>))}
      {p.connected&&p.signIn&&<button type="button" className="ghost small" onClick={()=>{close();run('out',()=>api.plugins.signOut(p.id));}}>Sign out</button>}
      {p.connected&&p.gives.includes('classes')&&<button type="button" className="danger" onClick={async()=>{close();if(await sure(`Sign out of ${p.name} and take its classes out of your timetable?`))run('out',()=>api.plugins.signOut(p.id,{clear:true}));}}>Sign out and remove classes</button>}
      {manage&&!p.builtIn&&<button type="button" className="danger" onClick={async()=>{close();if(await sure(`Remove ${p.name}? Classes it added stay in your timetable.`))run('remove',()=>api.plugins.remove(p.id));}}>Remove plugin</button>}
    </div>}</Options>}
    {manage&&<Switch label={'Use '+p.name} checked={p.on} disabled={!!busy} onChange={on=>run('on',()=>api.plugins.setOn(p.id,on))}/>}
  </section>;
}
/** The plugins that fill the timetable. `quiet` hides those that are in order. */
export function SchedulePlugins({quiet=false,onChanged,go}){
  const {plugins}=usePlugins();
  if(!plugins)return null;
  const on=plugins.filter(p=>p.on&&p.gives.some(g=>g!=='tasks'));
  if(!on.length)return quiet||!go?null:<section className="desk-row plugin-row"><Tile kind="book" quiet/><span className="fill"><strong>Classes from your college</strong><small>A plugin can read them from its site</small></span><button type="button" className="ghost small" onClick={go}>Plugins</button></section>;
  return on.map(p=><PluginRow key={p.id} plugin={p} quiet={quiet} onChanged={onChanged}/>);
}

/** Settings: every plugin, and adding one after seeing what it asks for. */
export default function Plugins(){
  const {plugins,load}=usePlugins(),[asked,setAsked]=useState(null),[error,setError]=useState('');
  const run=async work=>{setError('');try{return await work();}catch(e){setError(e.message);return null;}};
  return <>
    <section className="set-card"><header><h3>Plugins</h3><Options dots label="Plugin options" width={210}>{close=><div className="menu-list">
        <button type="button" onClick={async()=>{close();const r=await run(api.plugins.choose);if(r)setAsked(r);}}>Add from a folder</button>
        <button type="button" onClick={()=>{close();api.plugins.openFolder();}}>Open plugins folder</button>
        <button type="button" onClick={()=>{close();api.ext.open('https://github.com/JavaProgswing/adret/blob/main/docs/PLUGINS.md');}}>Make your own ↗</button></div>}</Options></header>
      {plugins?.map(p=><PluginRow key={p.id} plugin={p} manage onChanged={load}/>)}
      {error&&<p role="alert">{error}</p>}
    </section>
    {asked&&<section className="set-card plugin-ask" aria-label={'Add '+asked.name}>
      <header><h3>Add {asked.name}?</h3></header>
      <p>{asked.about}{asked.author&&<small>By {asked.author}, version {asked.version}</small>}</p>
      <dl><dt>Reads</dt><dd>{asked.hosts.join(', ')}</dd><dt>Adds</dt><dd>{words(asked.gives.map(g=>GIVES[g]))}</dd></dl>
      <p className="subtle">It can open those sites with the account you sign in to. It can’t see your files, your other data or anything else here. Add only plugins from people you trust.</p>
      <footer><button type="button" className="ghost small" onClick={()=>setAsked(null)}>Cancel</button><button type="button" className="primary small" onClick={async()=>{if(await run(api.plugins.add)){setAsked(null);load();}}}>Add</button></footer>
    </section>}
  </>;
}
