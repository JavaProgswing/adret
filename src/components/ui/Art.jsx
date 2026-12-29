import React,{useState} from 'react';
import {hueOf,kindOf} from '../../lib/kinds.mjs';

// Line icons on a 24 grid. Each sits on a tile tinted by its own hue (see lively.css).
const SHAPES={
  plus:<path d="M12 5v14M5 12h14"/>,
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
  foot:<path d="M7.500 3.500c2 0 3 1.900 3 4.200 0 2-.7 3.300-.7 4.800H5.600C5.600 11 4.500 9.800 4.500 7.500c0-2.300 1.200-4 3-4zM5.700 15h4.100v.700a2.050 2.050 0 0 1-4.100 0zM16.500 7c-2 0-3 1.900-3 4.200 0 2 .7 3.300.7 4.800h4.200c0-1.500 1.100-2.700 1.100-5 0-2.300-1.200-4-3-4zM14.200 18.500h4.100v.500a2.050 2.050 0 0 1-4.100 0z"/>,
  drop:<path d="M12 3.500c3 3.900 5.500 6.900 5.500 10.300a5.500 5.500 0 0 1-11 0c0-3.400 2.500-6.400 5.500-10.300z"/>,
  wind:<path d="M3.500 9.500h10a2.500 2.500 0 1 0-2.400-3.200M3.500 13.500h14a2.700 2.700 0 1 1-2.600 3.500M3.500 17.500h6"/>,
  pin:<><path d="M12 20.500c4.200-4 6.500-7.200 6.500-10.300a6.500 6.500 0 0 0-13 0c0 3.100 2.300 6.300 6.500 10.300z"/><circle cx="12" cy="10.200" r="2.300"/></>,
  search:<><circle cx="11" cy="11" r="6.300"/><path d="m16 16 4 4"/></>,
  wave:<path d="M3 12h3.500l2-6 3.500 13 3-10 1.700 3H21"/>,
  close:<path d="m7 7 10 10M17 7 7 17"/>,
  refresh:<path d="M19.5 12a7.500 7.500 0 1 1-2.300-5.400L19.500 9M19.500 4.500V9H15"/>,
  check:<path d="m6 12.500 4 4 8-9"/>,
  back:<path d="m14.500 5.500-6.500 6.500 6.500 6.500"/>,
  next:<path d="m9.500 5.500 6.500 6.500-6.500 6.500"/>,
  stop:<path d="M8.500 3.500h7l5 5v7l-5 5h-7l-5-5v-7zM8.500 12h7"/>,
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

const SPOTS={
  camp:<><path className="s-soft" d="M8 78q40-14 82-6t82-4v14H8z"/><path className="s-line" d="M58 74 88 30l30 44zM88 30v44M88 48l-9 26M88 48l9 26"/><path className="s-warm" d="M134 74q-7-7 1-14 0 4 4 5 1-5-1-9 11 7 6 18z"/><path className="s-line" d="M130 76h18"/><circle className="s-warm" cx="142" cy="22" r="6"/></>,
  summit:<><path className="s-soft" d="M8 82 62 34l24 22 22-30 64 56z"/><path className="s-line" d="M12 80 60 38l26 22 22-32 60 52M108 28V8"/><path className="s-warm" d="M108 8 126 14l-18 7z"/></>,
  book:<><ellipse className="s-soft" cx="90" cy="76" rx="70" ry="8"/><path className="s-line" d="M90 34q-18-12-46-9v44q28-3 46 9 18-12 46-9V25q-28-3-46 9zM90 34v44M54 38q14-1 26 4M54 50q14-1 26 4"/><path className="s-warm" d="m108 58 26-34 7 5-26 34-9 4z"/></>,
  // Looking for something: interests.
  telescope:<><path className="s-soft" d="M6 84q46-16 90-8t78-2v12H6z"/><path className="s-line" d="M86 52 70 82M88 52v32M90 52l16 30"/><g transform="rotate(-26 88 46)"><rect className="s-body" x="54" y="38" width="62" height="15" rx="4"/><rect className="s-line s-body" x="114" y="35" width="10" height="21" rx="3"/><path className="s-line" d="M46 42h8v7h-8zM76 38v15"/></g>
    <path className="s-warm scene-star" d="m147 14 2.200 5.300 5.300 2.200-5.300 2.200-2.200 5.300-2.200-5.300-5.300-2.200 5.300-2.200z"/><circle className="s-warm scene-star" cx="126" cy="9" r="2"/><circle className="s-warm scene-star" cx="164" cy="40" r="1.800"/><circle className="s-warm scene-star" cx="34" cy="26" r="2"/></>,
  // Cards to look at again: practice reviews.
  cards:<><ellipse className="s-soft" cx="90" cy="82" rx="62" ry="6"/><rect className="s-line s-body" x="64" y="18" width="44" height="58" rx="7" transform="rotate(-15 86 76)"/><rect className="s-line s-body" x="67" y="18" width="44" height="58" rx="7" transform="rotate(-3 89 76)"/>
    <g className="scene-bob"><rect className="s-line s-body" x="72" y="16" width="44" height="58" rx="7" transform="rotate(10 94 74)"/><path className="s-line" d="m93 33 20 3.500M91 43l14 2.500"/><circle className="s-good" cx="121" cy="62" r="11"/><path className="s-tick" d="m116 62.500 3.500 3.500 6.500-7.500"/></g></>,
  // Nothing waiting: a warm cup.
  cup:<><ellipse className="s-soft" cx="88" cy="82" rx="58" ry="6"/><path className="s-line s-body" d="M62 42h50v18a19 19 0 0 1-19 19H81a19 19 0 0 1-19-19z"/><path className="s-line" d="M112 47h5a9 9 0 0 1 0 18h-6"/><path className="s-warm" d="M66 47h42v5q-10 5-21 0t-21 1z"/><path className="s-line scene-steam" d="M78 33q-4-5 0-10t0-10M96 33q-4-5 0-10t0-10"/></>,
  bell:<><ellipse className="s-soft" cx="86" cy="82" rx="54" ry="6"/><path className="s-line s-body" d="M86 18a19 19 0 0 1 19 19c0 19 8 22 8 29H59c0-7 8-10 8-29a19 19 0 0 1 19-19zM86 18v-6"/><path className="s-warm" d="M78 70a8 8 0 0 0 16 0z"/><g className="scene-bob"><path className="s-line s-accent" d="M118 34h10l-10 11h10M136 15h8l-8 9h8"/></g></>,
  people:<><ellipse className="s-soft" cx="90" cy="82" rx="70" ry="6"/><path className="s-line s-body" d="M34 78a20 20 0 0 1 40 0zM106 78a20 20 0 0 1 40 0z"/><circle className="s-line s-body" cx="54" cy="44" r="10"/><circle className="s-line s-body" cx="126" cy="44" r="10"/><path className="s-line s-accent" strokeDasharray="1 7" d="M70 38q20-18 40 0"/><g className="scene-bob"><path className="s-warm" d="M79 7h22a5 5 0 0 1 5 5v8a5 5 0 0 1-5 5H91l-6 6v-6h-6a5 5 0 0 1-5-5v-8a5 5 0 0 1 5-5z"/></g></>,
  target:<><ellipse className="s-soft" cx="84" cy="83" rx="50" ry="5"/><path className="s-line" d="m68 72-7 12M100 72l7 12"/><circle className="s-line s-body" cx="84" cy="46" r="31"/><circle className="s-line" cx="84" cy="46" r="20"/><circle className="s-warm" cx="84" cy="46" r="9"/><path className="s-line s-accent" d="m84 46 45-29M129 17l3-10M129 17l11 1"/></>,
  calendar:<><ellipse className="s-soft" cx="90" cy="83" rx="56" ry="5"/><rect className="s-line s-body" x="54" y="17" width="72" height="61" rx="9"/><path className="s-line" d="M54 34h72M72 11v12M108 11v12M68 46h6M87 46h6M68 62h6M106 62h6"/><rect className="s-warm" x="102" y="41" width="13" height="11" rx="3"/><rect className="s-good" x="84" y="57" width="13" height="11" rx="3"/></>,
  lens:<><path className="s-soft" d="M8 82q34-24 66-10t44-8 54 16v4H8z"/><circle className="s-line s-body" cx="82" cy="40" r="24"/><path className="s-line" d="m99 57 20 20"/><path className="s-line s-accent" d="M75 34a7.500 7.500 0 1 1 11 6.600c-2.700 1.500-4 3-4 5.400"/><circle className="s-warm" cx="82" cy="53" r="2.400"/></>,
  // The next piece is on its way: projects.
  blocks:<><ellipse className="s-soft" cx="90" cy="83" rx="62" ry="5"/><rect className="s-line s-body" x="58" y="53" width="30" height="27" rx="4"/><rect className="s-line s-body" x="91" y="53" width="30" height="27" rx="4"/><path className="s-line" d="M66 66h14M99 66h14"/><g className="scene-bob"><path className="s-line" d="M90 4v8M78 20l12-8 12 8"/><rect className="s-warm" x="75" y="20" width="30" height="25" rx="4"/></g></>,
  sprout:<><ellipse className="s-soft" cx="90" cy="83" rx="52" ry="5"/><path className="s-line" d="M90 60V36"/><path className="s-good" d="M90 46C88 32 77 28 66 31c1 12 11 18 24 15zM90 38c1-14 12-20 24-17 0 13-11 20-24 17z"/><path className="s-line s-body" d="M70 60h40l-5 20H75z"/><circle className="s-warm" cx="138" cy="20" r="7"/></>,
  bars:<><ellipse className="s-soft" cx="90" cy="83" rx="62" ry="5"/><rect className="s-line s-body" x="50" y="58" width="17" height="22" rx="4"/><rect className="s-line s-body" x="76" y="44" width="17" height="36" rx="4"/><rect className="s-line s-body" x="102" y="30" width="17" height="50" rx="4"/><path className="s-line s-accent" strokeDasharray="1 7" d="M54 46q24-4 52-28"/><path className="s-warm scene-star" d="m126 5 2.600 6.400 6.400 2.600-6.400 2.600-2.600 6.400-2.600-6.400-6.400-2.600 6.400-2.600z"/></>,
  code:<><ellipse className="s-soft" cx="88" cy="83" rx="66" ry="5"/><rect className="s-line s-body" x="50" y="28" width="76" height="46" rx="6"/><path className="s-line s-body" d="M38 74h100l-5 7H43z"/><path className="s-line" d="m70 43-8 8 8 8M106 43l8 8-8 8"/><path className="s-line s-accent" d="m93 41-10 20"/><g className="scene-bob"><path className="s-warm" d="m140 10 10 11h-6v13h-8V21h-6z"/></g></>,
};
/** A small drawing for a page with nothing on it yet, with what to do about it. */
export function Spot({name,title,action,children}){
  return <div className="spot"><svg width="200" height="100" viewBox="0 0 180 90" aria-hidden="true">{SPOTS[name]||SPOTS.camp}</svg>
    {title&&<strong>{title}</strong>}{children&&<p>{children}</p>}{action&&<div className="spot-acts">{action}</div>}</div>;
}
export function Mark({size=22}){
  return <svg className="adret-mark" width={size} height={size} viewBox="0 0 1024 1024" aria-hidden="true">
    <defs><linearGradient id="mark-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#13275e"/><stop offset=".55" stopColor="#2f62d9"/><stop offset="1" stopColor="#7fb0ff"/></linearGradient></defs>
    <rect width="1024" height="1024" rx="230" fill="url(#mark-sky)"/><g transform="translate(512 512) scale(1.08) translate(-512 -522)"><circle cx="716" cy="330" r="96" fill="#ffb454"/>
      <path fill="#fff" d="M512 206Q486 208 470 236L156 780Q132 838 194 838H360L512 582Z"/><path fill="#a9c6f8" d="M512 206Q538 208 554 236L868 780Q892 838 830 838H664L512 582Z"/></g></svg>;
}
