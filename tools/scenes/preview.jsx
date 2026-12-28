// Shows every scene while you draw. Start it with `npm run scenes`; it updates when you save src/lib/scene-art.mjs.
import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Scenery} from '../../src/components/ui/Scenes.jsx';
import {DRAW,SCENES,layersOf} from '../../src/lib/scenes.mjs';
import {faults} from './faults.mjs';
import '../../src/styles/lively.css';

const TIMES=[['Night',23],['Dawn',6.5],['Day',12],['Dusk',18.5]],SHAPES={wide:'1140/150',side:'520/150',tall:'520/320',card:'370/220',full:'780/480'};
const at=hour=>new Date(2026,2,18,Math.floor(hour),Math.round(hour%1*60));
const read=()=>({scene:'',shape:'card',hour:12,share:.7,weather:'',layers:0,lines:false,still:false,...Object.fromEntries([...new URLSearchParams(location.hash.slice(1))].map(([k,v])=>[k,['hour','share','layers'].includes(k)?+v:v==='true'?true:v==='false'?false:v]))});

/** The part of the 1140 by 150 ground where the subject stands, and the left side that text covers. */
const Lines=()=><svg className="guide" viewBox="0 0 1140 150" preserveAspectRatio="xMaxYMax slice"><rect width="560" height="150" fill="#000" opacity=".35"/><path d="M600 0v150M990 0v150M0 18h1140M0 142h1140" stroke="#ff5fa2" strokeWidth="1" strokeDasharray="5 4"/></svg>;
function Pic({name,shape,hour,s,onClick}){
  return <div className="pic app" style={{aspectRatio:SHAPES[shape]}} onClick={onClick}><Scenery name={name} now={at(hour)} share={s.share} shape={shape} weather={s.weather} shade={false} upto={s.scene&&s.layers||undefined}/>{s.lines&&shape==='wide'&&<Lines/>}</div>;
}
const Faults=({name})=>{const list=faults(DRAW[name]);return list.length?<ul className="faults">{list.map(f=><li key={f}>{f}</li>)}</ul>:null;};
function App(){
  const [s,set]=useState(read),put=patch=>set(old=>{const next={...old,...patch};history.replaceState(null,'','#'+new URLSearchParams(next));return next;});
  useEffect(()=>{const back=()=>set(read());window.addEventListener('hashchange',back);return()=>window.removeEventListener('hashchange',back);},[]);
  const one=SCENES.find(x=>x.key===s.scene),rows=one?layersOf(one.key):[],last=s.layers||rows.length,row=rows[last-1];
  return <>{s.still&&<style>{'.app *{animation:none!important}'}</style>}
    <div className="bar">
      <select aria-label="Scene" value={s.scene} onChange={e=>put({scene:e.target.value,layers:0})}><option value="">All scenes</option>{SCENES.map(x=><option key={x.key} value={x.key}>{x.name}</option>)}</select>
      <label>Hour <input type="range" min="0" max="23.9" step=".1" value={s.hour} onChange={e=>put({hour:+e.target.value})}/> {String(Math.floor(s.hour)).padStart(2,'0')}:{String(Math.round(s.hour%1*60)).padStart(2,'0')}</label>
      <label>Progress <input type="range" min="0" max="1" step=".01" value={s.share} onChange={e=>put({share:+e.target.value})}/> {Math.round(s.share*100)}%</label>
      <select aria-label="Weather" value={s.weather} onChange={e=>put({weather:e.target.value})}>{[['','Clear'],['rain','Rain'],['snow','Snow'],['petals','Petals']].map(([k,n])=><option key={k} value={k}>{n}</option>)}</select>
      {!one&&<select aria-label="Shape" value={s.shape} onChange={e=>put({shape:e.target.value})}>{[['card','Cards'],['wide','Banners']].map(([k,n])=><option key={k} value={k}>{n}</option>)}</select>}
      {rows.length>1&&<label>Layers <input type="range" min="1" max={rows.length} value={last} onChange={e=>put({layers:+e.target.value===rows.length?0:+e.target.value})}/> {last} of {rows.length}</label>}
      {one&&<label><input type="checkbox" checked={s.lines} onChange={e=>put({lines:e.target.checked})}/> Lines</label>}
    </div>
    {one?<main>
      <Pic name={one.key} shape="wide" hour={s.hour} s={s}/><Faults name={one.key}/>
      {s.layers>0&&<pre className="code">{JSON.stringify(row)}</pre>}
      <div className="four">{TIMES.map(([label,hour])=><figure key={label}><Pic name={one.key} shape="card" hour={hour} s={s} onClick={()=>put({hour})}/><figcaption>{label}</figcaption></figure>)}</div>
      <div className="shapes">{['side','tall','full'].map(shape=><Pic key={shape} name={one.key} shape={shape} hour={s.hour} s={s}/>)}</div>
    </main>:<main className="many" style={s.shape==='wide'?{gridTemplateColumns:'1fr 1fr'}:undefined}>{SCENES.map(x=><figure key={x.key}><Pic name={x.key} shape={s.shape} hour={s.hour} s={s} onClick={()=>put({scene:x.key})}/><figcaption>{x.name}</figcaption><Faults name={x.key}/></figure>)}</main>}
  </>;
}
createRoot(document.getElementById('root')).render(<App/>);
