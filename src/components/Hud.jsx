import React from 'react';
import {SymbolIcon} from './workspace/TimeSummary.jsx';
import {groupHue} from '../lib/kinds.mjs';

// The floating timer. The overlay window and its preview in Settings share it.
export const HUD_DEFAULTS={style:'standard',tone:'auto',opacity:'100',size:'m',color:'kind',meter:'ring',open:'hover'};
export function hudPrefs(raw){
  try{return {...HUD_DEFAULTS,...JSON.parse(raw||'{}')};}catch{return {...HUD_DEFAULTS};}
}
export function Hud({prefs,corner='top-right',category='productive',title,status,time,fraction=0,open=false,onHead,opacity=1,children,...events}){
  const left=Math.round((1-Math.min(1,Math.max(0,fraction)))*1000)/10;
  const Head=onHead?'button':'div';
  return <div className="hud" data-tone={prefs.tone} data-size={prefs.size} data-layout={prefs.style} data-color={prefs.color}
    data-meter={prefs.meter} data-corner={corner} data-open={open||undefined} style={{'--h':groupHue(category),opacity}} {...events}>
    <Head className="hud-head" {...(onHead?{type:'button',title:'Open Apex',onClick:onHead}:{})}>
      <span className="hud-mark">
        {prefs.meter==='ring'&&<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18"/><circle cx="20" cy="20" r="18" pathLength="100" strokeDasharray="100" strokeDashoffset={left}/></svg>}
        <SymbolIcon type={category} size={16}/>
      </span>
      {(open||prefs.style!=='clock')&&<span className="hud-name"><strong>{title}</strong>{prefs.style==='standard'&&status&&<small>{status}</small>}</span>}
      <time>{time}</time>
    </Head>
    {prefs.meter==='bar'&&<i className="hud-bar" style={{width:100-left+'%'}}/>}
    {open&&<div className="hud-detail">{children}</div>}
  </div>;
}
