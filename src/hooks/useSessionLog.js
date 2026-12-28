import {useEffect,useState} from 'react';
import api from '../lib/api.js';
import {localDay} from '../components/workspace/WorkspaceControls.jsx';

export function useSessionLog({date,days=1,withTasks=false}={}) {
  const [data,setData]=useState(null),[error,setError]=useState('');
  useEffect(()=>{
    let current=0,day=localDay();
    const load=async()=>{
      const request=++current;
      try {
        const result=await api.focus.history({days,date,withTasks});
        if(request===current){setData(result);setError('');}
      }catch(e){if(request===current)setError(e.message);}
    };
    setData(null);
    load();
    const off=api.timer.onUpdate(load), changed=api.focus.onChanged(load);
    const poll=setInterval(()=>{if(days==='hour'||day!==localDay()){day=localDay();load();}},15000);
    window.addEventListener('focus',load);
    window.addEventListener('adret:tasks-changed',load);
    return ()=>{current++;off?.();changed?.();clearInterval(poll);
      window.removeEventListener('focus',load);window.removeEventListener('adret:tasks-changed',load);};
  },[date,days,withTasks]);
  return {data,error};
}

export const names={productive:'Focus',rest:'Break',leisure:'Leisure',neutral:'Other',distraction:'Distraction'};
export function duration(seconds=0){
  const s=Math.max(0,Math.round(seconds)),m=Math.floor(s/60);
  if(s===0)return '0m';
  if(m===0)return s+'s';
  if(m<60)return m+'m'+(s%60?' '+s%60+'s':'');
  return Math.floor(m/60)+'h'+(m%60?' '+m%60+'m':'');
}
export function timing(timer,now){
  if(!timer)return {seconds:0,planned:0,fraction:0};
  const start=Date.parse(timer.started_at),planned=(timer.planned_minutes+(timer.extended_minutes||0))*60;
  const seconds=Math.min(planned,Math.max(0,Math.floor((now-start)/1000)));
  return {seconds,planned,fraction:seconds/planned,end:start+planned*1000};
}
export function useClock(timer){
  const [now,setNow]=useState(Date.now());
  useEffect(()=>{
    if(!timer)return;
    setNow(Date.now());
    // Nobody sees a hidden window's clock, so it rests until the window is back.
    const run=()=>{if(!document.hidden)setNow(Date.now());};
    const tick=setInterval(run,1000);
    document.addEventListener('visibilitychange',run);
    return ()=>{clearInterval(tick);document.removeEventListener('visibilitychange',run);};
  },[timer?.started_at]);
  return now;
}
export function timerSecondsOn(timer,day,now){
  if(!timer)return 0;
  const midnight=new Date(day+'T00:00:00'),until=new Date(midnight);
  until.setDate(until.getDate()+1);
  const start=Date.parse(timer.started_at);
  const elapsedAt=at=>Math.max(0,Math.floor((Math.min(at,timing(timer,now).end,now)-start)/1000));
  return elapsedAt(+until)-elapsedAt(+midnight);
}
export function currentTotals(data,timer,now,date=localDay(new Date(now))){
  const totals={...data?.totals};
  if(timer&&Object.hasOwn(totals,timer.category))totals[timer.category]+=timerSecondsOn(timer,date,now);
  return totals;
}
export function lastWork(log,tasks,areas) {
  const r=log?.rows.find(row=>row.category==='productive');
  if(!r||r.task_done||r.task_id&&!tasks.some(t=>t.id===r.task_id)||r.lane_id&&!areas.some(a=>a.id===r.lane_id))return null;
  return r;
}
export function resumePayload(row,minutes,checkin_minutes=10){
  return {mode:'focus',title:row.title,outcome:row.outcome||row.title,task_id:row.task_id,
    lane_id:row.task_id?null:row.lane_id,planned_minutes:minutes,checkin_minutes};
}
