import React,{useEffect,useState} from 'react';
import api from '../../lib/api.js';
import {whole} from '../../lib/fitness.mjs';
import {SegmentedTabs} from '../ui/ProductUI.jsx';

const ACCOUNT='https://account.xiaomi.com';
const COLUMNS=['date','steps','km','calories','asleep','awake at','resting pulse'];
const ROWS=[['2026-03-05','8214','5.9','310','23:40','07:05','58'],['2026-03-06','6480','4.6','255','00:15','07:30','59']];
const HOW={
  xiaomi:<ol className="fit-steps">
    <li><i aria-hidden="true">1</i><div>Sign in to <button type="button" className="link-button" onClick={()=>api.ext.open(ACCOUNT)}>your Xiaomi account</button> and open <b>Privacy</b>, <b>Manage your data</b>, <b>Mi Fitness</b>, <b>Download</b></div></li>
    <li><i aria-hidden="true">2</i><div>Xiaomi emails you a link and a password, sometimes days later</div></li>
    <li><i aria-hidden="true">3</i><div>Choose the zip here. It is read on this PC only</div></li></ol>,
  table:<><p>A table saved as CSV, one row for each day. It only fills what is missing.</p>
    <div className="fit-table"><table><thead><tr>{COLUMNS.map(c=><th key={c}>{c}</th>)}</tr></thead><tbody>{ROWS.map(r=><tr key={r[0]}>{r.map((c,i)=><td key={i}>{c}</td>)}</tr>)}</tbody></table></div></>,
};
/** The days from before Adret: the copy Xiaomi gives everyone of their own data, or a table for any other app. */
export default function OlderDays({onDone}){
  const [kind,setKind]=useState('xiaomi'),[state,setState]=useState({}),[password,setPassword]=useState('');
  useEffect(()=>api.fitness.onChanged(m=>{if(m&&'share' in m)setState(s=>s.busy?{...s,share:m.share}:s);}),[]);
  async function bring(secret){
    setState(s=>({...s,busy:true,share:0,error:''}));
    try{
      const r=await api.fitness.bringIn(secret);
      if(!r)return setState({});
      setPassword('');setState(r.locked?{locked:true,error:r.error}:{done:r});
      if(!r.locked)onDone();
    }catch(e){setState({error:String(e?.message||e).replace(/^.*?Error: /,'')});}
  }
  const {busy,share,locked,error,done}=state;
  return <section className="set-card fit-panel"><header><h2>Import days from before</h2></header>
    <SegmentedTabs label="Where the days are" value={kind} onChange={setKind} items={[{key:'xiaomi',label:'Mi Fitness'},{key:'table',label:'Another app'}]}/>
    {HOW[kind]}{error&&<p role="alert">{error}</p>}
    {locked?<form className="fit-unlock" onSubmit={e=>{e.preventDefault();bring(password);}}><input type="password" autoFocus autoComplete="off" aria-label="Password from the email" placeholder="Password from the email" value={password} onChange={e=>setPassword(e.target.value)}/><button className="primary" disabled={busy||!password}>{busy?'Reading…':'Open'}</button></form>
      :<div className="block-actions"><button type="button" className="primary" disabled={busy} onClick={()=>bring()}>{busy?`Reading ${Math.round(share*100)}%`:kind==='table'?'Choose the table':'Choose the zip'}</button>{done&&<span role="status">{whole(done.saved)} days added</span>}</div>}
  </section>;
}
