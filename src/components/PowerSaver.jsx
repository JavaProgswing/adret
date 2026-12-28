import React,{useEffect,useState} from 'react';
import api from '../lib/api.js';
import {Row} from './ui/Rows.jsx';
import {SegPick} from './workspace/OverlaySettings.jsx';

const NOW={battery:'On now, on battery.',fullscreen:'On now, an app is full screen.'};
/** Keeps local AI and background work light on battery or while a game needs the PC. */
export default function PowerSaver(){
  const [power,setPower]=useState(null),[error,setError]=useState('');
  useEffect(()=>{api.power.state().then(setPower).catch(e=>setError(e.message));return api.power.onChanged(setPower);},[]);
  if(!power)return null;
  const about=power.mode==='off'?'AI models stay in memory between answers':power.mode==='on'?'AI leaves memory after each answer, and screen checks wait'
    :NOW[power.why]||'Turns on by itself on battery and over full-screen apps';
  return <Row label="Power saver" sub={error||about} alert={!!error}>
    <SegPick label="Power saver" value={power.mode} items={[['auto','Automatic'],['on','On'],['off','Off']]}
      onChange={v=>{setError('');api.power.set(v).then(setPower).catch(e=>setError(e.message));}}/></Row>;
}
