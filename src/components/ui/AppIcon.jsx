import React,{useEffect,useState} from 'react';
import api from '../../lib/api.js';
import {prettyAppName} from '../../lib/appName.js';
import {Face,Mark} from './Art.jsx';

const key=name=>String(name||'').trim().toLowerCase().replace(/\.exe$/,'');
const icons=new Map(),listeners=new Set();
let queue=new Set(),timer;
// Rows ask one by one; the names are sent together.
function want(name){
  if(!name||icons.has(name))return;
  icons.set(name,'');queue.add(name);
  timer??=setTimeout(async()=>{
    const names=[...queue];queue=new Set();timer=null;
    const found=await Promise.resolve(api.tracker?.icons?.(names)).catch(()=>null);
    for(const [n,url] of Object.entries(found||{}))icons.set(n,url);
    listeners.forEach(f=>f());
  },30);
}
// All-white and all-black icons vanish on a matching theme, so they are marked and get a backing.
function markPlain(event){
  const img=event.currentTarget,c=document.createElement('canvas');c.width=c.height=16;
  const g=c.getContext('2d');g.drawImage(img,0,0,16,16);
  const px=g.getImageData(0,0,16,16).data;let sum=0,seen=0;
  for(let i=0;i<px.length;i+=4)if(px[i+3]>120){sum+=(px[i]+px[i+1]+px[i+2])/3;seen++;}
  const tone=seen?sum/seen:128;
  img.dataset.tone=tone>215?'white':tone<72?'black':'';
}
/** A program's own icon, or a coloured initial until there is one. */
export default function AppIcon({app,size=28}){
  const name=key(app),[,redraw]=useState(0);
  useEffect(()=>{
    const again=()=>redraw(n=>n+1);
    listeners.add(again);want(name);
    return ()=>listeners.delete(again);
  },[name]);
  if((name==='adret'||name==='adret'))return <Mark size={size}/>;
  const src=icons.get(name);
  return src?<img className="app-icon" src={src} alt="" onLoad={markPlain} style={{width:size,height:size}}/>:<Face name={prettyAppName(app)||app} size={size}/>;
}
