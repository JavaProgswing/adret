import React,{useEffect,useId,useMemo,useState} from 'react';
import {skyAt} from '../../lib/kinds.mjs';
import {SCENES,SKIES,COLORS,DIM,about,layersOf,moonOn,moonPath,sceneFor,weatherFor} from '../../lib/scenes.mjs';

import {onScene,saveScenes,scenePrefs} from '../../lib/scene-prefs.js';

export {SCENES,saveScenes};
const STARS=[[60,22],[150,48],[250,16],[338,40],[430,20],[520,54],[610,18],[700,38],[792,14],[905,30],[985,56],[1070,20],[1120,48],[205,66],[560,30]];
const HIGH=[[620,-40],[668,-96],[716,-20],[760,-130],[812,-70],[866,-110],[905,-46],[952,-136],[1004,-84],[1052,-28],[1090,-120],[640,-150],[738,-190],[838,-230],[928,-200],[1020,-250],[690,-262],[794,-292],[980,-300],[560,-90],[520,-180],[470,-60],[430,-230],[590,-240],[380,-130]];
// Shapes: the wide banner, a short card with text on its left, a tall card with text above the land, and a whole window.
const FRAMES={wide:{view:'0 0 1140 150',top:0,sun:[470,560,86,58]},side:{view:'470 0 520 150',top:0,sun:[905,55,44,26]},tall:{view:'600 -170 520 320',top:-170,sun:[900,150,-30,70]},card:{view:'660 -70 370 220',top:-70,sun:[690,310,20,60]},full:{view:'330 -330 780 480',top:-330,sun:[735,300,-60,190]}};

export function useScenes(){
  const [prefs,set]=useState(scenePrefs);
  useEffect(()=>onScene(()=>set(scenePrefs())),[]);
  return prefs;
}

const DULL=['rain','thunder','clouds','fog'];
const WET=Array.from({length:34},(_,i)=>[(i*197)%780+340,(i*83)%100/100,.55+(i%5)*.12]);
function Weather({kind,top}){
  if(!kind||kind==='clouds')return null;
  const tall=150-top;
  if(kind==='fog')return <g className="scene-fog" fill="#dfe6f3">{[[96,30,.34],[74,22,.2],[118,34,.46],[top+(76-top)*.55,26,.16]].map(([y,h,o],i)=>
    <rect key={i} x="-160" y={y} width="1460" height={h} rx={h/2} opacity={o} filter="url(#scene-soft)" style={{animationDelay:-i*7+'s'}}/>)}<filter id="scene-soft" x="-5%" y="-60%" width="110%" height="220%"><feGaussianBlur stdDeviation="9"/></filter></g>;
  if(kind==='thunder')return <><path className="scene-bolt" d={`M742 ${Math.max(top+20,-60)}l-16 34h12l-9 30 27-40h-13l11-24z`} fill="#fff3b8"/><Weather kind="rain" top={top}/></>;
  return <g className="scene-weather" data-kind={kind} style={{'--fall':tall+30+'px'}}>{(kind==='rain'?WET:WET.slice(0,24)).map(([x,at,s],i)=>{
    const y=top-14,style={animationDelay:-at*(kind==='rain'?1.1:9)*s+'s',animationDuration:(kind==='rain'?1.1:9)*s+'s','--rest':at*tall+'px'};
    return kind==='rain'?<path key={i} d={`M${x} ${y}l-3 13`} stroke="#dcebff" strokeWidth="1.1" opacity=".5" style={style}/>
      :kind==='snow'?<circle key={i} cx={x} cy={y} r={1.1+s*1.3} fill="#fff" opacity=".85" style={style}/>
      :<path key={i} d={`M${x} ${y}q5-3 8 1-2 5-7 4-2-2-1-5z`} fill={i%3?'#ffc2d4':'#ffe0ea'} opacity=".9" style={style}/>;})}</g>;
}
const SHOWN={dark:phase=>phase!=='day',night:phase=>phase==='night',day:(phase,wet)=>phase==='day'&&!wet};
function Layer({row,phase,share,wet}){
  const [colour,d,o={}]=row,id=useId().replace(/:/g,'');
  if(o.when&&!SHOWN[o.when](phase,wet))return null;
  const lit=o.at===undefined||share>=o.at,shade=COLORS[colour]?.[phase]||colour,fill=o.soft?`url(#${id})`:shade,[move,delay]=o.move||[];
  // Lights that are not on yet stay as faint shapes. Glows and trails only appear.
  const opacity=o.at===undefined?o.o:lit?o.o??1:move==='burst'||move==='flick'||o.o||o.s?0:.16;
  return <>{o.soft&&<radialGradient id={id} gradientUnits="userSpaceOnUse" cx={o.mid[0]} cy={o.mid[1]} r={o.soft}><stop stopColor={shade}/><stop offset="1" stopColor={shade} stopOpacity="0"/></radialGradient>}
    <path d={d} className={(o.at===undefined?'':'scene-lit ')+(move?'scene-'+move:'')||undefined} opacity={opacity} fill={o.s?'none':lit||o.o?fill:DIM} fillRule={o.e?'evenodd':undefined}
      stroke={o.s?fill:undefined} strokeWidth={o.s} strokeLinecap={o.s?'round':undefined} style={move?{animationDelay:-(delay||0)*3+'s',transformOrigin:o.mid?o.mid[0]+'px '+o.mid[1]+'px':undefined}:undefined}/></>;
}
/** The drawing alone. `now` sets the sky, `share` how far along the picture is, `upto` stops after that many layers. */
export function Scenery({name,now,share=0,moving=true,shape='wide',weather='',shade=true,upto,sky:outside}){
  const id=useId().replace(/:/g,''),{view,top,sun}=FRAMES[shape],real=skyAt(now,outside),{night,noMoon}=about(name),phase=night?'night':real.phase,way=night&&real.phase!=='night'?.55:real.way,sky=SKIES[phase];
  const layers=useMemo(()=>layersOf(name),[name]),moonD=useMemo(()=>phase==='night'&&!noMoon?moonPath(now,13):'',[phase,noMoon,now.toDateString()]);
  // Rain hides the sun, the moon and the stars. The clouds sit differently in each scene.
  const wet=DULL.includes(weather),dark=weather==='thunder'?.76:weather==='rain'?.6:.42,apart=[...name].reduce((n,c)=>n*31+c.charCodeAt(0),7)%90-30;
  const sx=sun[0]+way*sun[1],sy=sun[2]-Math.sin(way*Math.PI)*sun[3];
  return <svg className="day-scene" data-phase={phase} data-scene={name} viewBox={view} preserveAspectRatio={shape==='full'?'xMidYMax slice':'xMaxYMax slice'} aria-hidden="true">
    <defs><linearGradient id={id+'s'} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={sky[0]}/><stop offset=".62" stopColor={sky[1]}/><stop offset="1" stopColor={sky[2]}/></linearGradient>
      <linearGradient id={id+'d'} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#0a1230" stopOpacity=".55"/><stop offset=".6" stopColor="#0a1230" stopOpacity="0"/></linearGradient>
      <radialGradient id={id+'g'}><stop offset=".25" stopColor={phase==='night'?'#dfe7ff':'#ffd98a'} stopOpacity={phase==='night'?.08+.26*moonOn(now).lit:.6}/><stop offset="1" stopColor={phase==='night'?'#dfe7ff':'#ffd98a'} stopOpacity="0"/></radialGradient></defs>
    <rect y={top} width="1140" height={150-top} fill={`url(#${id}s)`}/>
    {wet&&<rect y={top} width="1140" height={150-top} fill={phase==='night'?'#141d38':weather==='fog'?'#8a97b1':'#4a5875'} opacity={dark}/>}
    {phase==='night'&&!wet&&[...STARS,...(top<0?HIGH:[])].map(([a,b],i)=><circle key={i} className="scene-star" cx={a} cy={b} r={i%3?1:1.500} fill="#fff" style={{animationDelay:-(i%5)*.7+'s'}}/>)}
    {wet?null:phase==='night'?moonD&&<g className="scene-moon" transform={`translate(${sx} ${sy})`}><circle r="44" fill={`url(#${id}g)`}/><circle r="13" fill="#8b9acb" opacity=".75"/><path d={moonD} fill="#e8edff" transform="rotate(-18)"/></g>
      :<g className="scene-sun"><circle cx={sx} cy={sy} r="50" fill={`url(#${id}g)`}/><circle cx={sx} cy={sy} r="17" fill="#ffd27a"/></g>}
    {(phase!=='night'||wet)&&<g fill={wet?phase==='night'?'#33405f':'#aebcd6':'#fff'} className="scene-clouds">{shape!=='side'&&<path opacity=".5" transform={top<0?`translate(${280+apart} -50)`:`translate(${apart})`} d="M560 48q4-13 18-11 8-14 23-7 16-2 17 12 12 1 11 11h-66q-8-1-3-5z"/>}<path opacity=".34" transform={shape==='side'?'translate(-52)':`translate(${-apart/2} ${wet?-6:0})`} d="M960 30q3-9 13-8 6-10 17-5 12-1 12 9 9 1 8 8h-48q-6-1-2-4z"/>
      {shape==='full'&&<path opacity=".3" transform="translate(330 -210)" d="M560 48q4-13 18-11 8-14 23-7 16-2 17 12 12 1 11 11h-66q-8-1-3-5z"/>}{wet&&shape!=='side'&&<path opacity=".55" transform={`translate(${top<0?170:120} ${top<0?-46:-18})`} d="M560 48q4-13 18-11 8-14 23-7 16-2 17 12 12 1 11 11h-66q-8-1-3-5zM640 40q4-13 18-11 8-14 23-7 16-2 17 12 12 1 11 11h-66q-8-1-3-5z"/>}</g>}
    {layers.slice(0,upto).map((row,i)=>Array.isArray(row)?<Layer key={i} row={row} phase={phase} share={share} wet={wet}/>
      :moving&&<g key={i} className="scene-climber" transform={`translate(${row.from[0]+(row.to[0]-row.from[0])*share} ${row.from[1]+(row.to[1]-row.from[1])*share})`} style={{'--x0':row.from[0]+'px','--y0':row.from[1]+'px'}}>
        <g className={row.move?'scene-'+row.move[0]:undefined}>{row.layers.map((l,k)=><Layer key={k} row={l} phase={phase} share={share} wet={wet}/>)}</g></g>)}
    <Weather kind={weather} top={top}/>
    {shade&&<rect y={top} width="1140" height={150-top} fill={`url(#${id}d)`}/>}
  </svg>;
}
/** The landscape of the day. `task` is the kind of the running block, "rest" for a break. */
export function DayScene({now,points,goal,shape='wide',turn=0,scene,task=''}){
  const prefs=useScenes(),name=scene||sceneFor(now,prefs,{turn,task});
  const share=goal?Math.max(0,Math.min(1,(points||0)/goal)):0;
  // Without a goal nothing travels, and lights are partly on.
  return <Scenery name={name} now={now} share={goal?share:.45} moving={goal>0} shape={shape} weather={scene?'':weatherFor(now,prefs,name)} sky={prefs.sky}/>;
}
