import React,{useState} from 'react';
import api from '../../lib/api.js';
import {DOING} from '../../lib/watches.mjs';
import {useWatchStep} from '../../hooks/useWatchStep.js';
import {SegmentedTabs} from '../ui/ProductUI.jsx';
import {Card,Row,ToggleRow} from '../ui/Rows.jsx';
import HealthAlerts,{BODY} from './HealthAlerts.jsx';
import {WatchSettings} from './WatchSettings.jsx';

const WHEN=[['gaps','When the phone has not'],['hourly','Every hour'],['off','Only when I ask']];
/** The watch is shared with the phone: it can be read, let go, and told how both get their turn. */
function Connection({watch,onChange,onAgain}){
  const share=async how=>onChange(await api.fitness.share(how));
  return <Card title="Sharing with the phone">
    <Row label="Read the watch"><select aria-label="Read the watch" value={watch.auto} onChange={e=>share({auto:e.target.value})}>{WHEN.map(([k,name])=><option key={k} value={k}>{name}</option>)}</select></Row>
    <ToggleRow label="Pause Bluetooth on the phone" sub="Only when the phone has the watch and you press Update. Earphones pause too." checked={watch.pause} onChange={pause=>share({pause})}/>
    <div className="block-actions"><button type="button" className="ghost small" onClick={onAgain}>Set up again</button><button type="button" className="ghost small" onClick={async()=>onChange(await api.fitness.forget())}>Remove watch</button></div></Card>;
}
/** One watch: what Adret says about its readings, what it measures, and how it is connected. */
export default function WatchDevice({data,onChange,onRead,setup}){
  const {watch}=data,[tab,setTab]=useState('alerts'),[again,setAgain]=useState(false),[leaving,setLeaving]=useState(false),step=useWatchStep('sync')?.step;
  async function leave(){setLeaving(true);try{onChange(await api.fitness.disconnect());}finally{setLeaving(false);}}
  if(again)return <><section className="set-card fit-panel">{setup}</section><div><button type="button" className="ghost small" onClick={()=>setAgain(false)}>Back</button></div></>;
  return <>
    <div className="fit-bar"><SegmentedTabs inPlace label="Watch" value={tab} onChange={setTab} items={[{key:'alerts',label:'Alerts'},...(watch.set?[{key:'measures',label:'Measuring'}]:[]),{key:'link',label:'Connection'}]}/>
      {!watch.away&&<button type="button" className="ghost small" disabled={leaving} onClick={leave}>{leaving?'Letting go…':'Disconnect'}</button>}
      <button type="button" className={watch.away?'primary small':'ghost small'} disabled={watch.busy||leaving} onClick={onRead}>{watch.busy?DOING[step]||'Reading…':watch.away?'Connect':watch.error?'Try again':'Update'}</button></div>
    {watch.error&&!watch.busy&&<p role="alert">{watch.error}</p>}
    <div className="fit-chosen" key={tab}>
      {tab==='alerts'&&<><HealthAlerts data={data} onChange={onChange} only={BODY}/>{watch.set&&<WatchSettings what="buzzes" set={watch.set} onChange={onChange}/>}</>}
      {tab==='measures'&&<WatchSettings what="measures" set={watch.set} onChange={onChange}/>}
      {tab==='link'&&<Connection watch={watch} onChange={onChange} onAgain={()=>setAgain(true)}/>}</div></>;
}
