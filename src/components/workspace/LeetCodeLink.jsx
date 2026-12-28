import React,{useEffect,useRef,useState} from 'react';
import api from '../../lib/api.js';
import {Tile} from '../ui/Art.jsx';
import {Options} from '../ui/Options.jsx';

const day=at=>new Date(at).toLocaleDateString([],{month:'short',day:'numeric'});

/**
 * Tells Adret which LeetCode problems are solved. The list is read in the user's own browser,
 * where they are signed in already; signing in inside Adret is the second way.
 */
export default function LeetCodeLink({link={},known=0,total=0,onRead,quiet=false}){
  const [mode,setMode]=useState(''),[error,setError]=useState(''),alive=useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;api.practice.lcStopBrowser?.();};},[]);
  const missing=Math.max(0,total-known);
  const run=async(next,work)=>{
    setMode(next);setError('');
    try{
      const r=await work();
      if(!alive.current)return;
      if(r?.ok)onRead?.(r);else if(r?.error)setError(r.error);
    }catch(e){if(alive.current)setError(e.message);}
    finally{if(alive.current)setMode('');}
  };
  const read=()=>run('browser',api.practice.lcFromBrowser);
  const file=async e=>{
    const f=e.target.files?.[0];e.target.value='';
    if(!f)return;
    if(f.size>20e6)return setError('That file is too large to be the list.');
    const text=await f.text();
    run('file',()=>api.practice.lcFromText(text));
  };
  if(quiet&&!missing&&!link.ended&&!mode&&!error)return null;
  const title=link.at?`${link.count.toLocaleString()} solved problems known`:total?`Knows ${known} of your ${total} LeetCode solves`:'Your LeetCode solves';
  const line=link.ended?`LeetCode signed you out on ${day(link.ended)}. Your list is kept.`:link.at?`Read ${day(link.at)} as ${link.username}. New solves are added by themselves.`:'Then a pick is never one you have done.';
  return <section className="lc-link" data-open={mode==='browser'||undefined}>
    <div className="lc-link-head"><Tile kind="leetcode"/><p><strong>{title}</strong><small>{line}</small></p>
      {mode==='window'?<small>Waiting for sign-in…</small>:mode!=='browser'&&(!link.at||missing>0)&&<button type="button" className="primary small" disabled={!!mode} onClick={read}>{link.at?'Add the missing '+missing:'Read my list'}</button>}
      <Options dots label="LeetCode options" width={230}>{close=><div className="menu-list">
        {link.at&&!missing&&<button type="button" onClick={()=>{close();read();}}>Read the list again</button>}
        {!link.signedIn&&<button type="button" onClick={()=>{close();run('window',api.practice.lcSignIn);}}>Sign in here</button>}
        <label className="menu-file">Open a saved list<input type="file" accept=".json,.txt" onChange={e=>{close();file(e);}}/></label>
        {link.signedIn&&<button type="button" onClick={()=>{close();run('out',async()=>{await api.practice.lcSignOut();onRead?.();});}}>Sign out</button>}
        {link.at&&<button type="button" className="danger" onClick={()=>{close();run('forget',async()=>{await api.practice.lcForget();onRead?.();});}}>Forget the list</button>}
      </div>}</Options></div>
    {mode==='browser'&&<ol className="lc-steps" aria-live="polite">
      <li><b>1</b><span>Your browser opened a page of plain text</span></li>
      <li><b>2</b><span>Click it, press <kbd>Ctrl</kbd> <kbd>A</kbd>, then <kbd>Ctrl</kbd> <kbd>C</kbd></span></li>
      <li data-wait><b/><span>Waiting for the copy</span><button type="button" className="ghost small" onClick={()=>api.practice.lcStopBrowser()}>Cancel</button></li>
    </ol>}
    {error&&<p role="alert">{error}</p>}
  </section>;
}
