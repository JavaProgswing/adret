import {useGlide} from '../../hooks/useGlide.js';
import React,{useEffect,useState} from 'react';
import api from '../../lib/api.js';
import {Hud,glass,hudPrefs} from '../Hud.jsx';

const SPOTS=[['top-left','Top left'],['top-center','Top centre'],['top-right','Top right'],['bottom-left','Bottom left'],['bottom-center','Bottom centre'],['bottom-right','Bottom right']];
const LOOK=[
  ['style','Layout',[['standard','Full'],['compact','Compact'],['clock','Time only']]],
  ['size','Size',[['s','Small'],['m','Medium'],['l','Large']]],
  ['meter','Progress',[['ring','Ring'],['bar','Bar'],['none','None']]],
  ['tone','Background',[['auto','Match theme'],['dark','Dark'],['light','Light'],['tint','Tinted']]],
  ['color','Highlight',[['kind','By activity'],['accent','Blue'],['plain','Plain']]],
  ['motion','Movement',[['full','On'],['calm','Off']]],
  ['sound','Sound when time is up',[['on','On'],['off','Off']]],
];

export function SegPick({label,value,items,onChange,disabled}){
  const glide=useGlide(value);
  return <span {...glide} className="seg-pick" role="radiogroup" aria-label={label}>{items.map(([key,text])=>
    <button type="button" role="radio" key={key} aria-checked={value===key} disabled={disabled} onClick={()=>onChange(key)}>{text}</button>)}</span>;
}
const Row=({label,note,children})=><div className="set-row"><span>{label}{note&&<small>{note}</small>}</span><span className="set-control">{children}</span></div>;

export default function OverlaySettings({Switch}){
  const [on,setOn]=useState(false),[spot,setSpot]=useState('top-right'),[presence,setPresence]=useState('focus');
  const [prefs,setPrefs]=useState(()=>hudPrefs()),[full,setFull]=useState(true),[screens,setScreens]=useState([]),[screen,setScreen]=useState('');
  const [error,setError]=useState(''),[over,setOver]=useState(false);
  useEffect(()=>{
    const read=key=>api.settings.get(key);
    Promise.all([api.overlay.enabled(),read('overlay.position'),read('overlay.presence'),read('ui.timerOverlay'),read('overlay.hideFullscreen'),read('overlay.display'),api.overlay.screens()])
      .then(([enabled,corner,shown,look,hide,display,list])=>{
        setOn(!!enabled);setSpot(corner||'top-right');setPresence(shown||'focus');setPrefs(hudPrefs(look));setFull(hide!=='0');setScreen(display||'');setScreens(list||[]);
      }).catch(e=>setError(e.message));
  },[]);
  const store=(key,value)=>api.settings.set(key,value).then(()=>setError('')).catch(e=>setError(e.message));
  function look(key,value){const next={...prefs,glass:1,[key]:value};setPrefs(next);store('ui.timerOverlay',JSON.stringify(next));}
  function move(corner){setSpot(corner);api.overlay.setPosition(corner).catch(e=>setError(e.message));}
  const opacity=glass(prefs);
  return <div className="card overlay-settings">
    <div className="row between"><div className="card-title">Focus overlay</div>
      <Switch checked={on} label="Focus overlay" onChange={value=>{setOn(value);api.overlay.toggle(value).catch(e=>setError(e.message));}}/></div>
    <div className="hud-stage" data-off={!on||undefined}>
      <div className="hud-spots" role="group" aria-label="Position on the screen">{SPOTS.map(([key,name])=>
        <button type="button" key={key} disabled={!on} aria-pressed={spot===key} aria-label={name} title={name} onClick={()=>move(key)}><i/></button>)}</div>
      <Hud prefs={prefs} corner={spot} category="productive" title="Linear algebra" status="Until 16:20" time="18:42" fraction={.42} hover={over} onMouseEnter={()=>setOver(true)} onMouseLeave={()=>setOver(false)}/>
    </div>
    {error&&<p role="alert">{error}</p>}
    {on&&<>
      <Row label="Show"><select aria-label="When the overlay shows" value={presence} onChange={e=>{setPresence(e.target.value);store('overlay.presence',e.target.value);}}>
        <option value="focus">While a timer runs</option><option value="smart">Always, faint without a timer</option><option value="always">Always</option></select></Row>
      {LOOK.map(([key,name,items])=><Row key={key} label={name}><SegPick label={'Overlay '+name.toLowerCase()} value={prefs[key]} items={items} onChange={value=>look(key,value)}/></Row>)}
      <Row label="Solid background"><input type="range" min="60" max="100" step="5" aria-label="Overlay opacity" value={opacity} onChange={e=>look('opacity',e.target.value)}/><output>{opacity}%</output></Row>
      <Row label="Open the controls"><select aria-label="How the overlay opens" value={prefs.open} onChange={e=>look('open',e.target.value)}>
        <option value="hover">Rest the mouse on it</option><option value="click">Click it</option><option value="ctrl">Hold Ctrl over it</option><option value="never">Never, only show the time</option></select></Row>
      {screens.length>1&&<Row label="Screen"><select aria-label="Overlay screen" value={screens.some(s=>s.id===screen)?screen:screens.find(s=>s.main)?.id} onChange={e=>{setScreen(e.target.value);store('overlay.display',e.target.value);}}>
        {screens.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></Row>}
      <Row label="Hide over full-screen apps"><Switch checked={full} label="Hide over full-screen apps" onChange={value=>{setFull(value);store('overlay.hideFullscreen',value?'1':'0');}}/></Row>
    </>}
  </div>;
}
