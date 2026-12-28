import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {DayScene} from './ui/Scenes.jsx';
import {SymbolIcon} from './workspace/TimeSummary.jsx';
import {groupHue,kindOf} from '../lib/kinds.mjs';

// The floating timer. The overlay window and its preview in Settings share it.
export const HUD_DEFAULTS={style:'standard',tone:'auto',opacity:'80',size:'m',color:'kind',meter:'ring',open:'hover',motion:'full',sound:'on'};
export function hudPrefs(raw){
  try{
    const own=JSON.parse(raw||'{}');
    // Before 1.42 a solid panel was the only good choice, so an untouched 100% takes the new look.
    if(!own.glass&&own.opacity==='100')delete own.opacity;
    return {...HUD_DEFAULTS,...own};
  }catch{return {...HUD_DEFAULTS};}
}
/** How solid the panel is, in percent. Its text is always solid. */
export const glass=prefs=>Math.min(100,Math.max(60,Number(prefs.opacity)||100));
/** A clock whose changed digits roll in. */
function Roll({text}){
  const all=[...String(text)];
  return <time aria-label={text}>{all.map((c,i)=><span key={all.length-i} aria-hidden="true"><b key={c}>{c}</b></span>)}</time>;
}
/** Keeps something for a moment after it is gone, so it can move out. */
function useLinger(on,value,ms){
  const [late,setLate]=useState(false),kept=useRef(value);
  if(on)kept.current=value;
  useEffect(()=>{if(on){setLate(true);return undefined;}const id=setTimeout(()=>setLate(false),ms);return()=>clearTimeout(id);},[on]);
  return {show:on||late,leaving:!on&&late,value:kept.current};
}
/** The panel glides to a new width instead of jumping. Its height follows the fold inside. */
function useGlide(box,key,calm){
  const was=useRef(0);
  useLayoutEffect(()=>{
    const el=box.current,to=el.offsetWidth,from=was.current;was.current=to;
    if(!from||from===to||calm||matchMedia('(prefers-reduced-motion:reduce)').matches)return;
    el.animate([{width:from+'px',maxWidth:'none'},{width:to+'px',maxWidth:'none'}],{duration:300,easing:'cubic-bezier(.2,.9,.25,1)'});
  },[key]);
}
/**
 * One panel for everything: the running timer, its controls, and what comes after it.
 * `done` turns it green with a tick; `open` shows the part below.
 */
export function Hud({prefs,corner='top-right',category='productive',title,status,time,fraction=0,open=false,done=false,hover=false,scene=false,soon=false,shown=true,onHead,opacity=1,children,...events}){
  const box=useRef(null),calm=prefs.motion!=='full',left=done?0:Math.round((1-Math.min(1,Math.max(0,fraction)))*1000)/10;
  const fold=useLinger(open,<>
    {scene&&<div className="hud-scene"><DayScene now={new Date()} points={fraction} goal={1} shape="side" turn={2} task={sceneTask(category,title)}/></div>}
    {children}</>,calm?0:230);
  useGlide(box,[open,done,prefs.style,prefs.size].join(),calm);
  const Head=onHead?'button':'div',type=done?'tasks':category,ring=done||prefs.meter==='ring';
  return <div className="hud" ref={box} role={done?'status':undefined} data-tone={prefs.tone} data-size={prefs.size} data-layout={prefs.style} data-color={prefs.color}
    data-meter={ring?'ring':prefs.meter} data-corner={corner} data-open={open||undefined} data-done={done||undefined} data-hover={hover||undefined} data-motion={prefs.motion} data-shown={shown||undefined} data-soon={soon||undefined}
    style={{'--h':done&&category==='productive'?155:groupHue(category),'--glass':glass(prefs)+'%',opacity}} {...events}>
    <Head className="hud-head" {...(onHead?{type:'button',title:'Open',onClick:onHead}:{})}>
      <span className="hud-mark">
        {ring&&<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18"/><circle cx="20" cy="20" r="18" pathLength="100" strokeDasharray="100" strokeDashoffset={left}/></svg>}
        <SymbolIcon key={type} type={type} size={16}/>
        {done&&<span className="hud-burst" aria-hidden="true">{Array.from({length:8},(_,i)=><i key={i} style={{'--i':i}}/>)}</span>}
      </span>
      {(open||prefs.style!=='clock')&&<span className="hud-name" key={title}><strong>{title}</strong>{(prefs.style==='standard'||done)&&status&&<small>{status}</small>}</span>}
      <Roll text={time}/>
    </Head>
    {prefs.meter==='bar'&&!done&&<i className="hud-bar" style={{width:100-left+'%'}}/>}
    {fold.show&&<div className="hud-fold" data-leaving={fold.leaving||undefined} inert={fold.leaving?'':undefined}><div className="hud-detail">{fold.value}</div></div>}
  </div>;
}
const sceneTask=(category,title)=>['rest','leisure'].includes(category)?'rest':kindOf(title);
