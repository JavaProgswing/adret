import React,{useEffect,useState} from 'react';
import {useLock} from '../ui/Held.jsx';
import AppIcon from '../ui/AppIcon.jsx';
import {Donut} from '../ui/Art.jsx';
import {prettyAppName} from '../../lib/appName.js';
import {groupHue} from '../../lib/kinds.mjs';
import api from '../../lib/api.js';
import {Chevron,usePage} from '../ui/Options.jsx';
import {More,ToggleRow} from '../ui/Rows.jsx';
import {duration} from '../../hooks/useSessionLog.js';

const time=ms=>duration(Math.round(ms/1000));
const modes={productive:'Focus',rest:'Break',leisure:'Leisure',untimed:'No timer'};
const pretty=name=>name.charAt(0).toUpperCase()+name.slice(1);
const appTitle=name=>prettyAppName(name)||pretty(name);
// The category an app spent most of its time in decides its colour.
const mainHue=topics=>{
  const sums={};
  for(const t of topics)sums[t.category]=(sums[t.category]||0)+t.active+t.idle;
  return groupHue(Object.entries(sums).sort((a,b)=>b[1]-a[1])[0]?.[0]);
};
const controls=[
  ['auto','Tick off finished goals','When you reach the logged time, or log a LeetCode problem as solved.'],
  ['rest','Suggest breaks','Counts active minutes across apps.'],
  ['drift','Point out distractions','Only during focus.'],
  ['share','Share activity with the assistant','App names, topics and minutes. Stays on this PC.']
];

export function ReviewControls(){
  const [prefs,set]=useState(null),[apps,setApps]=useState([]),[error,setError]=useState('');
  const [custom,setCustom]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>{
    let alive=true;
    async function load(){
      try{const data=await api.tracker.breakdown(1);if(alive&&data){set(data.options);setApps(data.items.map(r=>r.app));}}
      catch(e){if(alive)setError(e.message);}
    }
    load();const id=setInterval(load,15000);
    return ()=>{alive=false;clearInterval(id);};
  },[]);
  async function change(patch){
    if(busy)return;
    setBusy(true);setError('');
    try{set(await api.tracker.options(patch));}catch(e){setError(e.message);}finally{setBusy(false);}
  }
  function toggle(key,title,help,disabled=false){
    return <ToggleRow key={key} label={title} sub={help} checked={!!prefs?.[key]} disabled={busy||!prefs||disabled} onChange={on=>change({[key]:on})}/>;
  }
  const choices=[...new Set([...(prefs?.apps||[]),...apps,'brave','chrome','msedge','firefox','code','idea64'])].filter(s=>!/^adret$/i.test(s));
  return <><section className="settings-panel set-group auto-reviews"><h3>Automatic reviews</h3>
    {controls.map(c=>toggle(...c))}
    {error&&<p role="alert">{error}</p>}
  </section>
  <More title="Screen checks" hint={prefs?.screen?'On':'Off'}><div className="set-group">
      <p className="set-note">During focus, local AI looks at the apps you pick every five minutes and says if they fit your goal. Pictures are not kept.</p>
      <div className="pick-chips">{choices.slice(0,15).map(app=><button type="button" key={app} disabled={!prefs||busy} aria-pressed={!!prefs?.apps.includes(app)}
        onClick={()=>change({apps:prefs.apps.includes(app)?prefs.apps.filter(a=>a!==app):[...prefs.apps,app]})}>{appTitle(app)}</button>)}</div>
      <form className="set-confirm" onSubmit={e=>{e.preventDefault();if(custom.trim()){change({apps:[...prefs.apps,custom.trim()]});setCustom('');}}}>
        <input className="fill" placeholder="Another app name" aria-label="Another app name" maxLength={64} value={custom} onChange={e=>setCustom(e.target.value)}/>
        <button className="ghost small" disabled={busy||!prefs||!custom.trim()}>Add app</button>
      </form>
      {toggle('screen','Check these apps',!prefs?.tracking?'Turn on Track app use first.':!prefs.apps.length?'Pick an app first.':prefs.checking?'Checking…':prefs.lastCheck||'Needs a local model that reads pictures.',!prefs?.screen&&(!prefs?.apps.length||!prefs?.tracking))}</div></More></>;
}

function CategoryRule({app}){
  const key='activity.overrides.'+app;
  const locked=useLock();
  const [rule,setRule]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  useEffect(()=>{
    let live=true;
    api.settings.get(key).then(value=>{if(live)setRule(value||'');})
      .catch(()=>{if(live)setError('Could not read the app rule.');});
    return ()=>{live=false;};
  },[key]);
  async function change(value){
    setBusy(true);
    setError('');
    try{
      if(value)await api.settings.set(key,value);
      else await api.settings.delete(key);
      setRule(value);
    }catch{setError('Could not save the app rule.');}
    finally{setBusy(false);}
  }
  return <div className="app-category-rule">
    <label>Future activity in {appTitle(app)}
      <select value={rule??''} disabled={rule===null||busy||!!locked} onChange={e=>change(e.target.value)}>
        <option value="">Auto by window</option>
        <option value="productive">Always productive</option>
        <option value="neutral">Always neutral</option>
        <option value="distraction">Always distracting</option>
        <option value="leisure">Always leisure</option>
        <option value="rest">Always rest</option>
      </select>
    </label>
    {error&&<small role="alert">{error}</small>}
  </div>;
}

function Timeline({bins,days,selected,select}){
  const [hover,setHover]=useState(null);
  const peak=Math.max(1,...bins.map(b=>b.active+b.idle));
  const highlighted=bins[hover??selected];
  const label=b=>(days===90?'Week from ':'')+new Date(b.start).toLocaleString([],days===1?{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}:days===365?{month:'long',year:'numeric'}:days===90?{month:'short',day:'numeric'}:{weekday:'short',month:'short',day:'numeric'});
  const describe=b=>label(b)+' · '+time(b.active)+' active · '+time(b.idle)+' idle';
  return <section className="activity-timeline">
    <header>
      <h3>{days===1?'By hour':days===365?'By month':days===90?'By week':'By day'}</h3>
      <span>{highlighted?describe(highlighted):'Select a bar to see apps and topics'}</span>
      {selected!==null&&<button className="ghost small" onClick={()=>select(null)}>Show all times</button>}
    </header>
    <div className="usage-plot" onMouseLeave={()=>setHover(null)}>
      {bins.map((b,i)=>{
        const date=new Date(b.start);
        const tick=days===1?date.getHours()%3===0:days===30?i%5===0:true;
        const stamp=days===1?String(date.getHours()).padStart(2,'0'):days===7?date.toLocaleDateString([],{weekday:'short'}):days===365?date.toLocaleDateString([],{month:'short'}):days===90?date.toLocaleDateString([],{day:'numeric',month:'short'}):date.getDate();
        return <button type="button" key={b.start} aria-label={describe(b)} title={describe(b)}
          aria-pressed={selected===i} disabled={!b.active&&!b.idle}
          onMouseEnter={()=>setHover(i)} onFocus={()=>setHover(i)} onBlur={()=>setHover(null)}
          onClick={()=>select(selected===i?null:i)}>
          <span><i style={{height:b.active?'max(2px, '+100*b.active/peak+'%)':0}}/><i style={{height:b.idle?'max(2px, '+100*b.idle/peak+'%)':0}}/></span>
          <small>{tick?stamp:''}</small>
        </button>;
      })}
    </div>
  </section>;
}

export default function AppBreakdown({days,date,reload,go,onFirst,totals:openTotals}){
  const [data,setData]=useState(null),[search,setSearch]=useState(''),[error,setError]=useState('');
  const [selected,select]=useState('');
  useEffect(()=>{
    let alive=true;
    const load=()=>api.tracker.breakdown(days,date).then(d=>{if(alive){setData(d);onFirst?.(d.first);setError('');}}).catch(e=>{if(alive)setError(e.message);});
    load();const id=date?0:setInterval(load,days>30?300000:30000);return()=>{alive=false;clearInterval(id);};
  },[days,date,reload]);
  const [group,setGroup]=useState('purpose'),[filter,filterBy]=useState(''),[metric,setMetric]=useState('active');
  const [interval,setIntervalStart]=useState(null);
  const bins=(data?.edges||[]).slice(0,-1).map(start=>({start,active:0,idle:0}));
  const index=bins.findIndex(b=>b.start===interval);
  const groups=new Map(), query=search.trim().toLowerCase();
  const rows=(data?.items||[]).flatMap(a=>{
    const topics=[];
    let active=0,idle=0;
    for(const topic of a.topics){
      if(query&&!(a.app+' '+topic.name).toLowerCase().includes(query))continue;
      const key=group==='mode'?(modes[topic.mode]||'No timer'):topic[group]||'Other';
      const sample=index<0?topic:topic.bins?.[index];
      if(sample)groups.set(key,(groups.get(key)||0)+sample[metric]);
      if(filter&&filter!==key)continue;
      for(const [slot,part] of Object.entries(topic.bins||{})){
        bins[slot].active+=part.active;
        bins[slot].idle+=part.idle;
      }
      if(!sample)continue;
      active+=sample.active;
      idle+=sample.idle;
      topics.push({...topic,active:sample.active,idle:sample.idle});
    }
    return topics.length?[{app:a.app,topics,active,idle}]:[];
  }).sort((a,b)=>b[metric]-a[metric]);
  const bars=[...groups].sort((a,b)=>b[1]-a[1]), longest=Math.max(1,...rows.map(a=>a.active+a.idle));
  const scope=JSON.stringify([days,search,filter,group,metric,interval]);
  const [shown,pager]=usePage(rows,7,scope);
  const sortedTopics=[...(rows.find(a=>a.app===selected)?.topics||[])].sort((a,b)=>b[metric]-a[metric]);
  const [topics,topicPager]=usePage(sortedTopics,6,selected+scope);
  const totals=rows.reduce((a,r)=>[a[0]+r.active,a[1]+r.idle],[0,0]);
  function settings(){
    sessionStorage.setItem('adret.settings.tab','tracking');
    go('settings');
  }
  if(!data)return <section className="product-panel" role={error?'alert':'status'}>{error||'Loading activity...'}</section>;
  const hasMatches=rows.length>0;
  const hasSamples=!!data.items.length;
  return <section className="activity-breakdown" aria-label="Recorded app activity">
    {error&&<p role="alert">{error}</p>}
    <div className="activity-summary">
      <div><span className="active-key">Active time</span><strong>{time(totals[0])}</strong></div>
      <div><span className="idle-key" title="No recent input. Reading or watching can count as idle.">Idle time</span><strong>{time(totals[1])}</strong></div>
      <div><span>Apps {filter||query||index>=0?'in view':'tracked'}</span><strong>{rows.length}</strong></div>
      <button className="ghost small" onClick={settings}>Tracking settings</button>
    </div>
    {hasSamples&&bins.length>0&&<Timeline bins={bins} days={days} selected={index<0?null:index}
      select={i=>setIntervalStart(i===null?null:bins[i].start)}/>}
    {hasSamples?<div className="activity-panels">
      <section className="activity-chart">
        <header><h3>Time breakdown</h3></header>
        <div className="activity-selects">
          <select aria-label="Group time by" value={group} onChange={e=>{filterBy('');setGroup(e.target.value);}}>
            <option value="purpose">Activity type</option><option value="category">App category</option><option value="mode">Timer mode</option>
          </select>
          <select aria-label="Measure" value={metric} onChange={e=>setMetric(e.target.value)}>
            <option value="active">Active time</option><option value="idle">Idle time</option>
          </select>
        </div>
        {bars.some(([,v])=>v>0)?<><Donut picked={filter} parts={bars.map(([k,v])=>({name:k,value:v,hue:groupHue(k)}))}>{time(groups.get(filter)??bars.reduce((n,[,v])=>n+v,0))}</Donut>
          <div className="time-legend">{bars.filter(([,v])=>v>0).map(([k,v])=>
          <button type="button" key={k} aria-pressed={k===filter} onClick={()=>filterBy(k===filter?'':k)}>
            <i style={{'--h':groupHue(k)}}/><span>{pretty(k)}</span><b>{time(v)}</b>
          </button>)}</div></>:<p className="subtle">No {metric} time {query?'matches your search':'recorded'}.</p>}
      </section>
      <section className="activity-apps">
        <header><h3>Apps</h3><input type="search" placeholder="Find app or topic" aria-label="Find an app or topic" value={search} onChange={e=>{setSearch(e.target.value);filterBy('');setIntervalStart(null);}}/></header>
        {filter&&<button className="ghost small activity-clear" onClick={()=>filterBy('')}>Clear filter &middot; {pretty(filter)}</button>}
        {hasMatches?<><div className="attention-columns subtle"><span>App / topic</span><span>Active</span><span>Idle</span><span>Total</span></div>
        {shown.map(a=>{
          const open=selected===a.app;
          return <div className="sample-row" key={a.app}>
            <button type="button" className="attention-columns" aria-expanded={open} onClick={()=>select(open?'':a.app)}>
              <strong><AppIcon app={a.app}/>{appTitle(a.app)}<Chevron side open={open}/></strong><span>{time(a.active)}</span><span>{time(a.idle)}</span><b>{time(a.active+a.idle)}</b>
            </button>
            <div className="sample-meter" style={{'--h':mainHue(a.topics)}}><i style={{width:100*a.active/longest+'%'}}/><i style={{width:100*a.idle/longest+'%',background:'var(--text-faint)'}}/></div>
            {open&&<div className="sample-detail">{topics.map((t,i)=><div key={i} className="attention-columns"><span>{t.name}
              <small>{modes[t.mode]}{modes[t.mode]!==t.purpose?' · '+(t.purpose||t.category):''}{t.assessment==='relevant'?' · Marked relevant':t.assessment?' · AI '+t.assessment.replaceAll('_',' '):''}</small></span>
              <span>{time(t.active)}</span><span>{time(t.idle)}</span><span>{time(t.active+t.idle)}</span></div>)}{topicPager}<CategoryRule app={a.app}/></div>}
          </div>;
        })}{pager}</>:<p className="subtle">No matching apps.</p>}
      </section>
    </div>:date?<div className="nothing-saved"><p className="subtle">No app details saved for {days===1?'this day':'these days'}.</p><button type="button" className="ghost small" onClick={openTotals}>See totals</button></div>:<p>{data.options.tracking?'Waiting for the first foreground sample.':'Desktop tracking is off.'}</p>}
    {hasSamples&&<p className="page-foot">{data.sampled?'Idle time is measured from '+new Date(data.sampled).toLocaleDateString([],{day:'numeric',month:'long',year:'numeric'})+' on. ':''}Topics come from foreground window titles. Idle means no recent input and can include reading or watching.</p>}
  </section>;
}
