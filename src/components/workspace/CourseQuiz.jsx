import React,{useEffect,useRef,useState} from 'react';
import api from '../../lib/api.js';
import {AddCourses,until,useCourseFolder,useCourses} from './Courses.jsx';

const ROUND=8,KEY='adret.quiz';
const saved=()=>{try{return JSON.parse(localStorage.getItem(KEY))||{};}catch{return {};}};

/** Questions on the user's own courses, written on this PC while they answer. */
export default function CourseQuiz({onBusy}){
  const courses=useCourses(),folder=useCourseFolder(),[code,setCode]=useState(()=>saved().code||''),[units,setUnits]=useState(null),[list,setList]=useState(null),[at,setAt]=useState(0),[given,setGiven]=useState(null),[score,setScore]=useState(0),[missed,setMissed]=useState([]),[writing,setWriting]=useState(false),[error,setError]=useState(''),[over,setOver]=useState(false);
  const run=useRef(0),course=courses?.find(c=>c.code===code)||courses?.find(c=>c.units.length);
  // The units of the next test, or the first one not yet known.
  const guess=c=>{const ready=c.units.map(u=>u.n),exam=(c.next?.units||[]).filter(n=>ready.includes(n));return exam.length?exam:[(c.units.find(u=>!u.total||u.known<u.total)||c.units[0]).n];};
  const chosen=course?.units.length?units??guess(course):[];
  useEffect(()=>{onBusy(!!list&&!over);},[list,over]);
  useEffect(()=>()=>{run.current++;api.courses.stop();},[]);
  const fetchMore=async(have)=>{
    const got=await api.courses.next({code:course.code,units:chosen,count:20});
    return got.filter(q=>!have.some(h=>h.id===q.id));
  };
  async function start(){
    const mine=++run.current;
    localStorage.setItem(KEY,JSON.stringify({code:course.code}));
    setError('');setAt(0);setGiven(null);setScore(0);setMissed([]);setOver(false);
    // Questions never seen come first; the rest of a round is written now.
    const fresh=chosen.reduce((n,u)=>{const x=course.units.find(c=>c.n===u);return n+(x?.total||0)-(x?.seen||0);},0);
    const first=(await fetchMore([])).slice(0,ROUND);
    if(run.current!==mine)return;
    const old=fresh>=ROUND?first:first.slice(0,Math.max(fresh,Math.min(first.length,ROUND/2)));
    setList(old);
    if(old.length>=ROUND)return;
    setWriting(true);
    const off=api.courses.onQuestion(async e=>{
      if(run.current!==mine||e.code!==course.code)return;
      const more=(await api.courses.next({code:course.code,units:chosen,count:20}));
      if(run.current===mine)setList(now=>{const add=more.find(q=>!now.some(h=>h.id===q.id));return add&&now.length<ROUND?[...now,add]:now;});
    });
    const r=await api.courses.write({code:course.code,units:chosen,count:ROUND-old.length});
    off();if(run.current!==mine)return;
    setWriting(false);if(!r.ok)setError(r.error);
  }
  function stop(){run.current++;api.courses.stop();setWriting(false);setList(null);setOver(false);}
  if(!courses)return <div className="drill-ready" aria-busy="true"/>;
  if(!course)return <div className="drill-ready"><AddCourses drop><h3>Questions from your own syllabus</h3><p>Choose the folder with your syllabus, course plans and notes, or drop files here</p></AddCourses></div>;
  if(!list)return <div className="drill-ready course-setup">
    <select aria-label="Course" value={course.code} onChange={e=>{setCode(e.target.value);setUnits(null);}}>{courses.filter(c=>c.units.length).map(c=><option key={c.code} value={c.code}>{c.name||c.code}</option>)}</select>
    {course.next&&<p>{course.next.title} {until(course.next.date)}</p>}
    <div className="course-chips" role="group" aria-label="Units">{course.units.map(u=><button type="button" key={u.n} aria-pressed={chosen.includes(u.n)} onClick={()=>{const next=chosen.includes(u.n)?chosen.filter(n=>n!==u.n):[...chosen,u.n].sort();setUnits(next.length?next:[u.n]);}}>
      <b>{u.n}</b><span>{u.title}</span>{u.total>0&&<small>{u.known} of {u.total} known</small>}</button>)}</div>
    <button type="button" className="primary" onClick={start}>Start</button>
    {folder?.fresh>0&&<AddCourses/>}
  </div>;
  const total=writing?ROUND:list.length,q=list[at];
  if(over||!q&&!writing)return list.length?<div className="drill-over" role="status">
    <strong>{score} / {at}</strong><span>right</span>
    {missed.length>0&&<ul className="drill-missed course-missed">{missed.map(m=><li key={m.id}><span>{m.question}</span><b>{m.options[m.answer]}</b></li>)}</ul>}
    <div className="desk-row"><button type="button" className="primary" autoFocus onClick={start}>Next round</button><button type="button" className="ghost" onClick={stop}>Change units</button></div>
  </div>:<div className="drill-ready"><h2>{error?'Couldn’t write questions':'No good questions this time'}</h2><p role="alert">{error||'Try again, or choose another unit.'}</p><div className="desk-row"><button type="button" className="primary" onClick={start}>Try again</button><button type="button" className="ghost" onClick={stop}>Back</button></div></div>;
  if(!q)return <div className="drill-run"><b className="drill-count">{at+1} of {total}</b><div className="course-writing" role="status"><i/><i/><i/><span>Writing your next question</span></div><button type="button" className="ghost small" onClick={()=>at?setOver(true):stop()}>Stop here</button></div>;
  function answer(i){const right=i===q.answer;setGiven(i);if(right)setScore(score+1);else setMissed([...missed,q]);api.courses.answer(q.id,right);}
  function next(){setGiven(null);if(at+1<total)setAt(at+1);else{setAt(at+1);setOver(true);}}
  async function wrong(){await api.courses.dropQuestion(q.id);if(given===q.answer)setScore(s=>s-1);else setMissed(m=>m.filter(x=>x.id!==q.id));setGiven(null);setList(l=>l.filter(x=>x.id!==q.id));}
  return <div className="drill-run course-run">
    <b className="drill-count">{at+1} of {total}</b>
    <small>{q.topic}</small>
    <h2>{q.question}</h2>
    <div className="course-options">{q.options.map((o,i)=><button type="button" key={i} disabled={given!==null} data-state={given===null?undefined:i===q.answer?'right':i===given?'wrong':undefined} onClick={()=>answer(i)}>{o}</button>)}</div>
    {given!==null&&<><p role="status">{q.why}</p><div className="desk-row"><button type="button" className="primary" autoFocus onClick={next}>{at+1<total?'Next':'See score'}</button><button type="button" className="ghost small" onClick={wrong}>Bad question, remove it</button></div></>}
  </div>;
}
