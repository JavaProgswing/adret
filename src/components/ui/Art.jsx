import React,{useState} from 'react';
import {hueOf,kindOf,skyAt} from '../../lib/kinds.mjs';

// Line icons on a 24 grid. Each sits on a tile tinted by its own hue (see lively.css).
const SHAPES={
  dsa:<><circle cx="6" cy="5" r="2.2"/><circle cx="6" cy="19" r="2.2"/><circle cx="18" cy="9" r="2.2"/><path d="M6 7.2v9.6M18 11.2c0 4-8 2.600-11.300 5.900"/></>,
  book:<><path d="M12 6.500C10 5 7 4.500 3.500 4.800v13.400c3.500-.3 6.500.2 8.500 1.800 2-1.600 5-2.100 8.500-1.800V4.800C17 4.500 14 5 12 6.500zM12 6.500V20"/></>,
  research:<><path d="M9.500 3h5M10.500 3v6.200L5 18.600A1.600 1.600 0 0 0 6.400 21h11.200a1.600 1.600 0 0 0 1.400-2.400L13.500 9.200V3M7.600 15h8.800"/></>,
  server:<><rect x="3.500" y="4" width="17" height="7" rx="2"/><rect x="3.500" y="13" width="17" height="7" rx="2"/><path d="M7.500 7.500h.01M7.500 16.500h.01M11 7.500h5.500M11 16.500h5.500"/></>,
  net:<><circle cx="5" cy="7" r="1.900"/><circle cx="5" cy="17" r="1.900"/><circle cx="12" cy="12" r="1.900"/><circle cx="19" cy="7" r="1.900"/><circle cx="19" cy="17" r="1.900"/><path d="m6.600 8.100 3.800 2.800M6.600 15.900l3.800-2.800M13.600 10.900l3.800-2.800M13.600 13.100l3.800 2.800"/></>,
  scan:<><path d="M4 8V5.500A1.500 1.500 0 0 1 5.500 4H8M16 4h2.500A1.500 1.500 0 0 1 20 5.500V8M20 16v2.500a1.500 1.500 0 0 1-1.500 1.500H16M8 20H5.500A1.500 1.500 0 0 1 4 18.500V16"/><path d="M12 8v8M9.500 8.300A2.300 2.300 0 0 1 12 7a2.300 2.300 0 0 1 2.500 1.300A2.600 2.600 0 0 1 16 13a2.500 2.500 0 0 1-4 2.700A2.500 2.500 0 0 1 8 13a2.600 2.600 0 0 1 1.500-4.700z"/></>,
  send:<path d="M21 3 10.500 13.500M21 3l-6.500 18-4-7.500L3 9.500z"/>,
  pad:<><path d="M8 7h8a5 5 0 0 1 4.900 4.100l.9 4.600a2.500 2.500 0 0 1-4.400 2L15.500 15h-7l-1.900 2.700a2.500 2.500 0 0 1-4.400-2l.9-4.600A5 5 0 0 1 8 7z"/><path d="M8 9.700v3M6.500 11.200h3M15.500 10.500h.01M17.500 12.200h.01"/></>,
  window:<><rect x="3" y="4.500" width="18" height="15" rx="2.500"/><path d="M3 9h18M6.500 6.800h.01M9.500 6.800h.01m-.51 5.700-2 2 2 2m5-4 2 2-2 2"/></>,
  pen:<path d="m4 20 1-4.500L16.500 4a2.100 2.100 0 0 1 3 0l.5.500a2.100 2.100 0 0 1 0 3L8.500 19zM14.500 6l3.500 3.500"/>,
  heart:<path d="M12 20s-8-4.700-8-10.500A4.500 4.500 0 0 1 12 7a4.500 4.500 0 0 1 8 2.500C20 15.300 12 20 12 20z"/>,
  cube:<><path d="m12 3 8 4.500v9L12 21l-8-4.500v-9z"/><path d="m4 7.500 8 4.500 8-4.500M12 12v9"/></>,
  task:<><circle cx="12" cy="12" r="8.500"/><path d="m8.500 12.300 2.500 2.400 4.700-5"/></>,
  timer:<><circle cx="12" cy="13.500" r="7.500"/><path d="M12 9.500v4l2.500 1.500M9.500 3h5M12 3v3"/></>,
  phone:<><rect x="7" y="2.500" width="10" height="19" rx="2.500"/><path d="M11 18.500h2"/></>,
  laptop:<><rect x="4.500" y="4.500" width="15" height="10.500" rx="2"/><path d="M2.500 19h19"/></>,
  flame:<path d="M12 21a6.500 6.500 0 0 0 6.500-6.500c0-3.500-2.500-5-3.500-8-.3-1-.3-2-.3-3.500C11 4 9.500 7.500 10 11c-1.200-.4-1.700-1.500-1.800-2.500C6.500 10 5.500 12 5.500 14.500A6.500 6.500 0 0 0 12 21z"/>,
  medal:<><circle cx="12" cy="15" r="5.500"/><path d="M8.500 10.500 5.500 3h4L12 8l2.500-5h4l-3 7.500M12 13v4"/></>,
  lock:<><rect x="5" y="10.500" width="14" height="10" rx="2.500"/><path d="M8 10.500V8a4 4 0 0 1 8 0v2.500"/></>,
  bulb:<path d="M9 18h6M10 21h4M8.500 15.500a6 6 0 1 1 7 0c-.6.500-.8 1.200-.8 2.500H9.300c0-1.300-.2-2-.8-2.500z"/>,
  calendar:<><rect x="3.500" y="5" width="17" height="15.500" rx="2.500"/><path d="M8 3v4M16 3v4M3.500 10h17M8 14h3M8 17h6"/></>,
  chart:<path d="M4 20h16M6.500 16.500V11M12 16.500V5M17.500 16.500V8.500"/>,
  help:<><circle cx="12" cy="12" r="8.500"/><path d="M9.700 9.600a2.400 2.400 0 1 1 3.400 2.200c-.8.400-1.100.9-1.100 1.700M12 16.500h.01"/></>,
  sun:<><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600 7 7M17 17l1.400 1.400M5.600 18.400 7 17M17 7l1.400-1.400"/></>,
  bell:<path d="M6 9a6 6 0 1 1 12 0c0 6 2.500 6 2.500 8h-17C3.500 15 6 15 6 9M10 20a2.500 2.500 0 0 0 4 0"/>,
  link:<path d="M10 14a4 4 0 0 0 5.700 0l3.200-3.200a4 4 0 0 0-5.700-5.700L12 6.300M14 10a4 4 0 0 0-5.700 0l-3.200 3.200a4 4 0 0 0 5.700 5.700l1.200-1.200"/>,
  save:<><ellipse cx="12" cy="6" rx="7.500" ry="3"/><path d="M4.500 6v12c0 1.700 3.400 3 7.500 3s7.500-1.300 7.500-3V6M4.500 12c0 1.700 3.400 3 7.500 3s7.500-1.300 7.500-3"/></>,
  spark:<path d="m12 3.500 2.200 6.300 6.300 2.200-6.300 2.200L12 20.500l-2.200-6.300L3.500 12l6.300-2.200z"/>,
  moon:<path d="M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10z"/>,
  video:<><rect x="3" y="5" width="18" height="14" rx="3"/><path d="m10.500 9.200 4.500 2.800-4.500 2.800z"/></>,
  chat:<path d="M12 4.500c4.700 0 8.500 3 8.500 6.800s-3.800 6.800-8.500 6.800c-1 0-2-.1-2.900-.4L4.500 19.500l1.100-3.600a6.200 6.200 0 0 1-2.100-4.600C3.500 7.500 7.300 4.500 12 4.500z"/>,
  shield:<><path d="M12 3.500 5 6v5.500c0 4.300 2.900 7.300 7 9 4.100-1.700 7-4.700 7-9V6z"/><path d="m9 11.800 2.200 2.200 4-4.200"/></>,
  play:<path d="M8 5.500v13l10.500-6.500z"/>,
};
const BRANDS={
  codeforces:<><rect x="3.500" y="10" width="4.500" height="10" rx="1.300" fill="#f4c430"/><rect x="9.750" y="4" width="4.500" height="16" rx="1.300" fill="#3b8de0"/><rect x="16" y="12.500" width="4.500" height="7.500" rx="1.300" fill="#d64045"/></>,
  leetcode:<g fill="none" strokeWidth="2.300" strokeLinecap="round" strokeLinejoin="round"><path d="M14.500 3.500 6 12a3 3 0 0 0 0 4.200l3.300 3.300a3 3 0 0 0 4.200 0l2.500-2.500" stroke="#f0a02c"/><path d="m8.600 9.300 2-2a3 3 0 0 1 3.900-.3L17 9.300" stroke="#c27c1a"/><path d="M11.500 13.700H20" stroke="#9aa0a8"/></g>,
  codechef:<g fill="none" stroke="#b98a62" strokeWidth="1.900" strokeLinecap="round" strokeLinejoin="round"><path d="M6.500 12.500A3.800 3.800 0 0 1 8 5.500a4.600 4.600 0 0 1 8 0 3.800 3.800 0 0 1 1.500 7V19h-11zM6.500 16h11"/></g>,
};
export function Glyph({kind,size=18}){
  if(BRANDS[kind])return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">{BRANDS[kind]}</svg>;
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.700" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{SHAPES[kind]||SHAPES.task}</svg>;
}
/** A small tinted square. Give a `kind`, or `of` texts to recognise one from. */
export function Tile({kind,of=[],other='task',quiet,look}){
  const k=look?.icon||kind||kindOf(...of)||other;
  return <span className="tile" data-kind={k} style={look?.hue!=null&&!quiet?{'--h':look.hue}:undefined} data-quiet={quiet||undefined} aria-hidden="true"><Glyph kind={k}/></span>;
}
/** Shares of a whole as a ring: `parts` are {name, value, hue}. Dims all but `picked`. */
export function Donut({parts,picked,children}){
  // Small shares are drawn a little larger, so their round ends never touch.
  const kept=parts.filter(p=>p.value>0),sum=kept.reduce((n,p)=>n+p.value,0);
  const all=kept.map(p=>({...p,value:kept.length>1?Math.max(p.value,sum*.052):p.value})),total=all.reduce((n,p)=>n+p.value,0),gap=all.length>1?4.7:0;
  let from=0;
  return <div className="donut"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="52" className="donut-track"/>
    {all.map(p=>{
      const share=100*p.value/total,start=from;from+=share;
      return <circle key={p.name} cx="60" cy="60" r="52" pathLength="100" style={{'--h':p.hue}} data-dim={picked&&picked!==p.name||undefined}
        strokeDasharray={Math.max(.1,share-gap)+' 100'} strokeDashoffset={-start-gap/2}/>;
    })}</svg><strong>{children}</strong></div>;
}
/** A person or project owner. Falls back to a coloured initial. */
export function Face({src,name,size=36}){
  const [failed,setFailed]=useState('');
  const box={width:size,height:size,'--h':hueOf(name)};
  return src&&failed!==src?<img className="face" src={src} alt="" loading="lazy" style={box} onError={()=>setFailed(src)}/>:
    <span className="face" style={{...box,fontSize:size*.42}} aria-hidden="true">{String(name||'?').trim()[0]?.toUpperCase()}</span>;
}
export const ownerPicture=fullName=>fullName?.includes('/')?'https://github.com/'+encodeURIComponent(fullName.split('/')[0])+'.png?size=72':'';

const SKIES={night:['#0b1230','#1d2f63','#37508f'],dawn:['#23356f','#c76f7f','#ffc58a'],day:['#1f5fc4','#5b9ae8','#b9dcff'],dusk:['#2a2a66','#b3577f','#ffb070']};
const LAND={night:['#22346b','#16244f','#0c1638'],dawn:['#7d5c8c','#4b4275','#2b2b57'],day:['#7ba6dc','#3f73b5','#234f88'],dusk:['#7b4c80','#4a3568','#292250']};
const STARS=[[60,22],[150,48],[250,16],[338,40],[430,20],[520,54],[610,18],[700,38],[792,14],[905,30],[985,56],[1070,20],[1120,48],[205,66],[560,30]];
/** Today's landscape. The sky follows the clock; the climber follows today's points. */
// Shapes: the wide banner, a short card with text on its left, and a tall card with text above the peak.
const FRAMES={wide:{view:'0 0 1140 150',top:0,sun:[470,560,86,58]},side:{view:'470 0 520 150',top:0,sun:[905,55,44,26]},tall:{view:'600 -170 520 320',top:-170,sun:[900,150,-30,70]}};
export function DayScene({now,points,goal,shape='wide'}){
  const {view,top,sun}=FRAMES[shape];
  const {phase,way}=skyAt(now),sky=SKIES[phase],land=LAND[phase];
  const share=goal?Math.min(1,(points||0)/goal):0;
  // The path up the left side of the peak, from its foot to the summit.
  const x=712+share*128,y=142-share*104;
  return <svg className="day-scene" data-phase={phase} viewBox={view} preserveAspectRatio="xMaxYMax slice" aria-hidden="true">
    <defs><linearGradient id="day-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={sky[0]}/><stop offset=".62" stopColor={sky[1]}/><stop offset="1" stopColor={sky[2]}/></linearGradient>
      <linearGradient id="day-shade" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#0a1230" stopOpacity=".55"/><stop offset=".6" stopColor="#0a1230" stopOpacity="0"/></linearGradient></defs>
    <rect y={top} width="1140" height={150-top} fill="url(#day-sky)"/>
    {phase==='night'&&STARS.map(([a,b],i)=><circle key={a} className="scene-star" cx={a} cy={b} r={i%3?1:1.500} fill="#fff" style={{animationDelay:(i%5)*.7+'s'}}/>)}
    <circle cx={sun[0]+way*sun[1]} cy={sun[2]-Math.sin(way*Math.PI)*sun[3]} r={phase==='night'?13:17} fill={phase==='night'?'#e8edff':'#ffd27a'}/>
    {phase!=='night'&&<g fill="#fff" className="scene-clouds">{shape!=='side'&&<path opacity=".5" transform={shape==='tall'?'translate(380 -10)':undefined} d="M560 48q4-13 18-11 8-14 23-7 16-2 17 12 12 1 11 11h-66q-8-1-3-5z"/>}<path opacity=".34" transform={shape==='side'?'translate(-52)':undefined} d="M960 30q3-9 13-8 6-10 17-5 12-1 12 9 9 1 8 8h-48q-6-1-2-4z"/></g>}
    <path fill={land[0]} d="M0 128 120 92l90 26 130-48 120 50 110-32 130 40 150-22 140 20 150-46v70H0z"/>
    <path fill="#f4f8ff" d="M840 34q8-9 16 0l118 116H712z"/><path fill="#9db9ea" d="M848 30q5 0 8 4l118 116H872l-34-46 18-26z"/>
    <path fill={land[1]} d="M0 142q150-34 330-14t330 8 250 2 230-20v32H0z"/><path fill={land[2]} d="M0 150v-6q260-16 520-4t620-8v18z"/>
    {goal>0&&<g className="scene-climber" transform={`translate(${x} ${y})`}><path d="M0 2v-23" stroke="#fff" strokeWidth="2.200" strokeLinecap="round"/><path d="M1-21 17-15.500 1-10z" fill="#ff7a2f"/></g>}
    <rect y={top} width="1140" height={150-top} fill="url(#day-shade)"/>
  </svg>;
}

const SPOTS={
  camp:<><path className="s-soft" d="M8 78q40-14 82-6t82-4v14H8z"/><path className="s-line" d="M58 74 88 30l30 44zM88 30v44M88 48l-9 26M88 48l9 26"/><path className="s-warm" d="M134 74q-7-7 1-14 0 4 4 5 1-5-1-9 11 7 6 18z"/><path className="s-line" d="M130 76h18"/><circle className="s-warm" cx="142" cy="22" r="6"/></>,
  summit:<><path className="s-soft" d="M8 82 62 34l24 22 22-30 64 56z"/><path className="s-line" d="M12 80 60 38l26 22 22-32 60 52M108 28V8"/><path className="s-warm" d="M108 8 126 14l-18 7z"/></>,
  book:<><ellipse className="s-soft" cx="90" cy="76" rx="70" ry="8"/><path className="s-line" d="M90 34q-18-12-46-9v44q28-3 46 9 18-12 46-9V25q-28-3-46 9zM90 34v44M54 38q14-1 26 4M54 50q14-1 26 4"/><path className="s-warm" d="m108 58 26-34 7 5-26 34-9 4z"/></>,
};
/** A small drawing for a page with nothing on it yet. */
export function Spot({name,children}){
  return <div className="spot"><svg width="180" height="90" viewBox="0 0 180 90" aria-hidden="true">{SPOTS[name]}</svg>{children&&<p>{children}</p>}</div>;
}
export function Mark({size=22}){
  return <svg className="apex-mark" width={size} height={size} viewBox="0 0 1024 1024" aria-hidden="true">
    <defs><linearGradient id="mark-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#13275e"/><stop offset=".55" stopColor="#2f62d9"/><stop offset="1" stopColor="#7fb0ff"/></linearGradient></defs>
    <rect width="1024" height="1024" rx="230" fill="url(#mark-sky)"/><g transform="translate(512 512) scale(1.08) translate(-512 -522)"><circle cx="716" cy="330" r="96" fill="#ffb454"/>
      <path fill="#fff" d="M512 206Q486 208 470 236L156 780Q132 838 194 838H360L512 582Z"/><path fill="#a9c6f8" d="M512 206Q538 208 554 236L868 780Q892 838 830 838H664L512 582Z"/></g></svg>;
}
