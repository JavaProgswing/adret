import {Tile} from '../ui/Art.jsx';
import FlashSums from '../workspace/FlashSums.jsx';
import PracticeSet from '../workspace/PracticeSet.jsx';
import {acceptedBank,revisitOrder,parseSheet,solvedSlugs,cfLevel,nextInSheet} from '../../lib/sheets.mjs';
import {Options,usePage} from '../ui/Options.jsx';
import PracticeProfiles from '../workspace/PracticeProfiles.jsx';
import Fold from '../ui/Fold.jsx';
import {NextContests,SolveWeeks,TopicMap} from '../workspace/PracticeOverview.jsx';
import {rankProblems,solvedCount,practicePlan,submissionDays,topicProgress} from '../../lib/practice.mjs';
import React, { useEffect, useMemo, useState } from "react";
import api from "../../lib/api.js";
import {
  SegmentedTabs,
  PageHeader,
  SectionHeading,
} from "../ui/ProductUI.jsx";

const RESULTS={retry:'Retry',hint:'Used a hint',solved:'Solved'};
const PLATFORM_LABELS = {
  leetcode: "LeetCode",
  codeforces: "Codeforces",
  codechef: "CodeChef",
};

const TRACKS = [
  "Arrays & hashing",
  "Two pointers",
  "Sliding window",
  "Binary search",
  "Linked lists",
  "Trees",
  "Graphs",
  "Dynamic programming",
  "Greedy",
  "Strings",
  "Bit manipulation",
  "Number theory",
];

export const QUESTION_BANK = [
  ["Two Sum", "two-sum", "Arrays & hashing", "easy"],
  ["Group Anagrams", "group-anagrams", "Arrays & hashing", "medium"],
  ["Product of Array Except Self", "product-of-array-except-self", "Arrays & hashing", "medium"],
  ["Valid Palindrome", "valid-palindrome", "Two pointers", "easy"],
  ["3Sum", "3sum", "Two pointers", "medium"],
  ["Container With Most Water", "container-with-most-water", "Two pointers", "medium"],
  ["Best Time to Buy and Sell Stock", "best-time-to-buy-and-sell-stock", "Sliding window", "easy"],
  ["Longest Substring Without Repeating Characters", "longest-substring-without-repeating-characters", "Sliding window", "medium"],
  ["Minimum Window Substring", "minimum-window-substring", "Sliding window", "hard"],
  ["Binary Search", "binary-search", "Binary search", "easy"],
  ["Search in Rotated Sorted Array", "search-in-rotated-sorted-array", "Binary search", "medium"],
  ["Median of Two Sorted Arrays", "median-of-two-sorted-arrays", "Binary search", "hard"],
  ["Reverse Linked List", "reverse-linked-list", "Linked lists", "easy"],
  ["Merge Two Sorted Lists", "merge-two-sorted-lists", "Linked lists", "easy"],
  ["LRU Cache", "lru-cache", "Linked lists", "medium"],
  ["Maximum Depth of Binary Tree", "maximum-depth-of-binary-tree", "Trees", "easy"],
  ["Validate Binary Search Tree", "validate-binary-search-tree", "Trees", "medium"],
  ["Binary Tree Maximum Path Sum", "binary-tree-maximum-path-sum", "Trees", "hard"],
  ["Number of Islands", "number-of-islands", "Graphs", "medium"],
  ["Course Schedule", "course-schedule", "Graphs", "medium"],
  ["Word Ladder", "word-ladder", "Graphs", "hard"],
  ["Climbing Stairs", "climbing-stairs", "Dynamic programming", "easy"],
  ["House Robber", "house-robber", "Dynamic programming", "medium"],
  ["Edit Distance", "edit-distance", "Dynamic programming", "hard"],
  ["Maximum Subarray", "maximum-subarray", "Greedy", "medium"],
  ["Jump Game", "jump-game", "Greedy", "medium"],
  ["Candy", "candy", "Greedy", "hard"],
  ["Valid Anagram", "valid-anagram", "Strings", "easy"],
  ["Longest Common Prefix", "longest-common-prefix", "Strings", "easy"],
  ["Longest Valid Parentheses", "longest-valid-parentheses", "Strings", "hard"],
  ["Single Number", "single-number", "Bit manipulation", "easy"],
  ["Counting Bits", "counting-bits", "Bit manipulation", "easy"],
  ["Maximum XOR of Two Numbers in an Array", "maximum-xor-of-two-numbers-in-an-array", "Bit manipulation", "medium"],
  ["Happy Number", "happy-number", "Number theory", "easy"],
  ["Pow(x, n)", "powx-n", "Number theory", "medium"],
  ["Count Primes", "count-primes", "Number theory", "medium"],
  ["Burst Balloons","burst-balloons","Dynamic programming","hard"],
  ["Distinct Subsequences","distinct-subsequences","Dynamic programming","hard"],
  ["Regular Expression Matching","regular-expression-matching","Dynamic programming","hard"],
  ["Best Time to Buy and Sell Stock III","best-time-to-buy-and-sell-stock-iii","Dynamic programming","hard"],
  ["Dungeon Game","dungeon-game","Dynamic programming","hard"],
  ["Coin Change","coin-change","Dynamic programming","medium"],
  ["Longest Increasing Subsequence","longest-increasing-subsequence","Dynamic programming","medium"],
  ["Longest Common Subsequence","longest-common-subsequence","Dynamic programming","medium"],
  ["Min Cost Climbing Stairs","min-cost-climbing-stairs","Dynamic programming","easy"],
  ["First Missing Positive","first-missing-positive","Arrays & hashing","hard"],
  ["Substring with Concatenation of All Words","substring-with-concatenation-of-all-words","Arrays & hashing","hard"],
  ["Trapping Rain Water","trapping-rain-water","Two pointers","hard"],
  ["Sliding Window Maximum","sliding-window-maximum","Sliding window","hard"],
  ["Split Array Largest Sum","split-array-largest-sum","Binary search","hard"],
  ["Merge k Sorted Lists","merge-k-sorted-lists","Linked lists","hard"],
  ["Reverse Nodes in k-Group","reverse-nodes-in-k-group","Linked lists","hard"],
  ["Serialize and Deserialize Binary Tree","serialize-and-deserialize-binary-tree","Trees","hard"],
  ["Reconstruct Itinerary","reconstruct-itinerary","Graphs","hard"],
  ["Swim in Rising Water","swim-in-rising-water","Graphs","hard"],
  ["Course Schedule III","course-schedule-iii","Greedy","hard"],
  ["Shortest Palindrome","shortest-palindrome","Strings","hard"],
  ["Minimum One Bit Operations to Make Integers Zero","minimum-one-bit-operations-to-make-integers-zero","Bit manipulation","hard"],
  ["Max Points on a Line","max-points-on-a-line","Number theory","hard"],
  ["Subarray Sum Equals K","subarray-sum-equals-k","Arrays & hashing","medium"],
  ["Word Break","word-break","Dynamic programming","medium"],
  ["Decode Ways","decode-ways","Strings","medium"],
].filter((q,i,bank)=>bank.findIndex(other=>other[1]===q[1])===i).map(([title, slug, topic, difficulty]) => ({
  title,
  slug,
  topic,
  difficulty,
  platform: "leetcode",
  url: `https://leetcode.com/problems/${slug}/`,
}));

const PROFILE_URLS = {
  leetcode: (handle) => `https://leetcode.com/u/${encodeURIComponent(handle)}/`,
  codeforces: (handle) => `https://codeforces.com/profile/${encodeURIComponent(handle)}`,
  codechef: (handle) => `https://www.codechef.com/users/${encodeURIComponent(handle)}`,
};

function localIsoDate(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return year + "-" + month + "-" + day;
}

function normalizeCache(value) {
  if (!value) return null;
  return value.results ? { ...value.results, cached_at: value.cached_at } : value;
}

// Keep unsaved reflections while switching to the timer or asking for a hint.
// Only Save attempt or Copy to Notes writes the reflection to disk.
let drafts={},verdicts={};
export default function Practice({go}) {
  const [view,setView]=useState('session');
  const [notes,setNotes]=useState(drafts);
  const [attempts,setAttempts]=useState({latest:[],recent:[],today:{}});
  const [ledger,ledgerSet]=useState([]);
  const [sheet,setSheet]=useState(()=>{try{return parseSheet(localStorage.getItem('apex.practice.sheet')||'');}catch{return [];}});
  const [source,sourceSet]=useState(()=>sheet.length&&localStorage.getItem('apex.practice.source')==='sheet'?'sheet':'smart');
  const [fetchedLevel,setFetchedLevel]=useState(null);
  const [fetching,fetchSet]=useState(false),[remote,remoteSet]=useState([]);
  const [savedBank,saveBank]=useState(()=>{
    try{return JSON.parse(localStorage.getItem('apex.practice.extras')||'[]').filter(q=>parseSheet(q.url)[0]?.url===q.url&&parseSheet(q.url)[0]?.slug===q.slug);}catch{return [];}
  });
  const [selected,setSelected]=useState(()=>sessionStorage.getItem('apex.practice.problem')||'');
  const [result,setResult]=useState(()=>verdicts[selected]||'');
  const [query,setQuery]=useState('');
  const [running,setRunning]=useState(null);
  useEffect(()=>{
    let live=true;
    const check=()=>api.timer.active().then(t=>{if(live)setRunning(t);}).catch(()=>{});
    check();const off=api.timer.onUpdate(check);
    return ()=>{live=false;off?.();};
  },[]);
  const [pending,setPending]=useState(false);
  const [today,setToday]=useState(localIsoDate);
  useEffect(()=>{
    let alive=true;
    api.practice.list().then(rows=>{if(alive&&rows)setAttempts(rows);}).catch(e=>setMessage(e.message));
    const check=setInterval(()=>setToday(localIsoDate()),30000);
    return()=>{alive=false;clearInterval(check);};
  },[today]);
  const [savingLearning,setSavingLearning]=useState(false);
  const [data, setData] = useState(null);
  const [roadmap, setRoadmap] = useState(null);
  const [tracks, setTracks] = useState([]);
  const [handles, setHandles] = useState({});
  const [draftHandles, setDraftHandles] = useState({ leetcode: "", codeforces: "", codechef: "" });
  const [showProfiles, setShowProfiles] = useState(false);
  const [loading, setLoading] = useState(true);
  const [savingProfiles, setSavingProfiles] = useState(false);
  const [message, setMessage] = useState("");

  const [difficulty, setDifficulty] = useState("smart");


  useEffect(() => {
    let alive = true;
    Promise.all([
      api.cp.selfCached(),
      api.roadmap.stats(),
      api.settings.get("practice.preferredTracks"),
      Promise.all(Object.keys(PLATFORM_LABELS).map(key=>api.settings.get("cp."+key))),
      api.settings.get("practice.difficulty"),
    ])
      .then(([cached, nextRoadmap, savedTracks, settings, savedDifficulty]) => {
        if (!alive) return;
        if (["smart","easy","medium","hard"].includes(savedDifficulty)) setDifficulty(savedDifficulty);
        const normalized = normalizeCache(cached);
        const configured = {
          leetcode: settings?.[0] || "",
          codeforces: settings?.[1] || "",
          codechef: settings?.[2] || "",
        };
        setHandles(configured);
        setDraftHandles(configured);
        setShowProfiles(false);
        const current={cached_at:normalized?.cached_at};
        for(const k of Object.keys(configured)){
          if(configured[k]&&normalized?.[k]?.handle?.toLowerCase()===configured[k].toLowerCase())current[k]=normalized[k];
        }
        setData(current);
        setRoadmap(nextRoadmap || null);
        try {
          setTracks(JSON.parse(savedTracks || "[]").filter(t=>TRACKS.includes(t)));
        } catch {
          setTracks([]);
        }
        const missingConfigured = Object.keys(configured).some(
          (key) => configured[key] && !current[key],
        ) || (current.leetcode?.ok && !("topics" in current.leetcode));
        if (missingConfigured) {
          return api.cp.self().then((fresh) => {
            if (!alive) return;
            if (fresh?.results) {
              setData({ ...fresh.results, cached_at: new Date().toISOString() });
              setMessage("");
            }
          }).catch(() => {});
        }
      })
      .catch(error=>{if(alive)setMessage(error.message||"Could not load practice data.");})
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const submissions = useMemo(() => {
    if (!data) return [];
    const rows = [];
    Object.keys(PLATFORM_LABELS).forEach((platform) => {
      (data[platform]?.submissions || []).forEach((submission) => {
        rows.push({ ...submission, platform });
      });
    });
    return rows.sort(
      (a, b) => new Date(b.submitted_at || 0) - new Date(a.submitted_at || 0),
    );
  }, [data]);

  useEffect(()=>{
    let alive=true;
    api.practice.accepted?.().then(rows=>{if(alive)ledgerSet(rows||[]);}).catch(()=>{});
    return()=>{alive=false;};
  },[data]);
  const [revision,updateImports]=useState(0);
  const importKey=k=>'apex.solved.'+k+'.'+String(handles[k]||'').toLowerCase();
  const imported=useMemo(()=>['leetcode','codeforces'].flatMap(k=>{
    if(!handles[k])return [];
    try{return parseSheet(localStorage.getItem(importKey(k))||'').filter(q=>q.platform===k).map(q=>({...q,topic:'Imported solve'}));}
    catch{return [];}
  }),[revision,handles]);
  function saveSolved(k,rows){
    localStorage.setItem(importKey(k),rows.map(q=>q.url).join('\n'));
    updateImports(n=>n+1);choose('');setMessage(rows.length?'Saved for Revisit solved.':'Cleared imported solves.');
    if(!rows.length&&source==='revisit')switchSource('smart');
  }
  const accepted=useMemo(()=>acceptedBank([...ledger,...submissions]),[ledger,submissions]);
  const known=useMemo(()=>new Set([...imported.map(q=>q.slug),...solvedSlugs([...ledger,...submissions],attempts.latest),...(attempts.solved||[]).map(a=>a.slug)]),[ledger,submissions,attempts,imported]);
  const catalog=useMemo(()=>new Map([...imported,...accepted,...sheet,...savedBank,...remote,...QUESTION_BANK].map(q=>[q.slug,q])),[imported,accepted,sheet,savedBank,remote]);
  const revisit=revisitOrder([...catalog.values()],known,attempts.latest,today);
  const ordered=sheet.map(q=>catalog.get(q.slug));
  const target=cfLevel(data?.codeforces?.rating);
  const plan=useMemo(()=>practicePlan([...catalog.values()],{tracks,rating:data?.leetcode?.rating,submissions,latest:attempts.latest,today}),[tracks,data,submissions,attempts.latest,today,catalog]);
  const desiredDifficulty=difficulty==='smart'?plan.level:difficulty;
  const online=source==='leetcode'||source==='codeforces';
  const remoteTopics=remote.filter(q=>!tracks.length||q.tracks.some(t=>tracks.includes(t)));
  const bank=source==='revisit'&&revisit.length?revisit:source==='sheet'?ordered:online?remoteTopics.length?remoteTopics:remote:QUESTION_BANK;
  const dueSlugs=new Set(attempts.latest.filter(a=>a.review_on<=today).map(a=>a.slug));
  const priority=q=>dueSlugs.has(q.slug)?0:known.has(q.slug)?2:1;
  const questionPool=source==='revisit'?bank:source==='sheet'?nextInSheet(ordered,known):online?
    [...bank].sort((a,b)=>priority(a)-priority(b)):
    rankProblems(bank,{tracks,difficulty:desiredDifficulty,submissions:[...ledger,...submissions],latest:attempts.latest,today,plan:difficulty==='smart'?plan:null});
  const recommendation=catalog.get(selected)||questionPool[0]||QUESTION_BANK[0];
  const position=questionPool.findIndex(q=>q.slug===recommendation.slug);
  const upcoming=Array.from({length:Math.min(5,questionPool.length-(position>=0?1:0))},(_,i)=>questionPool[(position+1+i)%questionPool.length]);
  const allMatches=bank.filter(q=>(q.title+' '+q.topic+' '+q.difficulty).toLowerCase().includes(query.toLowerCase().trim()));
  const done=ordered.filter(q=>known.has(q.slug)).length;
  function switchSource(value){
    localStorage.setItem('apex.practice.source',value);sourceSet(value);choose('');setQuery('');
  }
  function saveSheet(rows){
    localStorage.setItem('apex.practice.sheet',rows.map(q=>q.url).join('\n'));
    setSheet(rows);switchSource('sheet');
  }
  async function loadBank(platform,level=desiredDifficulty){
    if(platform==='sheet'||platform==='smart'||platform==='revisit'){switchSource(platform);return;}
    if(fetching)return;
    fetchSet(true);setMessage('Loading '+PLATFORM_LABELS[platform]+' problems…');
    try{
      const result=await api.practice.catalog({platform,target:platform==='codeforces'?target:level});
      if(!result?.rows?.length)throw Error('No problems returned. Your current set is unchanged.');
      setFetchedLevel(platform==='codeforces'?target:level);remoteSet(result.rows);switchSource(platform);
      if(!result.rows.some(q=>!tracks.length||q.tracks?.some(t=>tracks.includes(t))))setMessage('No matches for those topics. Showing all fetched problems.');
      if(result.stale)setMessage('Offline · using saved problems from '+new Date(result.at).toLocaleDateString());
      return true;
    }catch(e){setMessage(PLATFORM_LABELS[platform]+(/429|rate.limit/i.test(e.message)?' rate limited this request. Try later.':/DENIED|access denied/i.test(e.message)?' network access was denied. Check Windows network permissions.':' could not be reached. Your current set is unchanged.'));}finally{fetchSet(false);}
  }
  function remember(q){
    if(!q||QUESTION_BANK.some(p=>p.slug===q.slug))return;
    const list=[q,...savedBank.filter(p=>p.slug!==q.slug)];
    localStorage.setItem('apex.practice.extras',JSON.stringify(list));saveBank(list);
  }
  const [matches,moreMatches]=usePage(allMatches,8,query);
  const focusMinutes={hard:50,medium:35,easy:25}[recommendation.difficulty]||35;
  const previous=attempts.latest.find(a=>a.slug===recommendation.slug);
  const due=attempts.latest.filter(a=>a.review_on<=today);
  const signal=plan.topics.find(t=>t.topic===recommendation.topic);
  function drill(topic){
    if(!QUESTION_BANK.some(q=>q.topic===topic))return;
    switchSource('smart');setTracks([topic]);choose('');setView('session');
    api.settings.set('practice.preferredTracks',JSON.stringify([topic])).catch(e=>setMessage(e.message));
  }
  const topicMap=topicProgress(TRACKS,QUESTION_BANK,known,data?.leetcode?.topics,submissions).map(row=>{
    const t=plan.topics.find(p=>p.topic===row.topic);
    return {...row,waiting:t?t.retry+t.hint+t.cf+t.remote:0};
  });
  const activeDays=useMemo(()=>submissionDays([...ledger,...submissions],attempts.solved||[],data?.leetcode?.days,localIsoDate),[ledger,submissions,attempts,data]);
  const totals=['leetcode','codeforces'].filter(k=>data?.[k]?.totalSolved!=null).map(k=>({name:PLATFORM_LABELS[k],solved:data[k].totalSolved,rating:data[k].rating&&Math.round(data[k].rating)}));
  const solvedToday=solvedCount(submissions,today,localIsoDate);
  const learning=notes[recommendation.slug]||'';
  function setLearning(value){
    drafts={...drafts,[recommendation.slug]:value};
    setNotes(drafts);
  }
  function choose(slug){
    if(slug)remember(catalog.get(slug));
    setSelected(slug);setResult(verdicts[slug]||'');setMessage('');
    sessionStorage.setItem('apex.practice.problem',slug);
  }
  function next(){
    const i=questionPool.findIndex(q=>q.slug===recommendation.slug);
    choose(questionPool[(i+1)%questionPool.length].slug);
  }
  async function record(){
    if(!recommendation)return;
    if(!result||pending)return;
    setPending(true);
    try {
      remember(recommendation);
      const saved=await api.practice.record({slug:recommendation.slug,verdict:result,note:learning});
      const latest=saved.latest.find(a=>a.slug===recommendation.slug);
      delete verdicts[recommendation.slug];choose(recommendation.slug);setAttempts(saved);setLearning('');setResult('');
      if(saved.completedTask)window.dispatchEvent(new Event('apex:tasks-changed'));
      setMessage(recommendation.title+' saved · '+(saved.completedTask?'Planner task completed · ':'')+'review on '+latest.review_on);
    }catch(e){setMessage(e.message);}finally{setPending(false);}
  }
  async function undo(id){
    if(pending||!confirm('Remove this attempt and its note?'))return;
    setPending(true);
    try{setAttempts(await api.practice.remove(id));setMessage('Attempt removed.');}
    catch(e){setMessage(e.message);}finally{setPending(false);}
  }
  const activePlatforms = Object.keys(PLATFORM_LABELS).filter(
    (key) => data?.[key] || handles[key],
  );
  // Refresh stale personal ratings on Practice too. A failed refresh must not
  // loop or replace the last usable snapshot with a zero.
  useEffect(()=>{
    if(loading||showProfiles||!activePlatforms.length||!data)return;
    const now=Date.now(),key='apex.cp.lastAttempt.'+JSON.stringify(handles);
    const stale=activePlatforms.some(k=>now-(Date.parse(data[k]?.fetched_at||data.cached_at)||0)>6*3600000);
    if(!stale||now-Number(sessionStorage.getItem(key))<900000)return;
    sessionStorage.setItem(key,String(now));
    refresh(true);
  },[view,loading,data,handles,showProfiles]);
  const [reviewView,setReviewView]=useState('queue');
  useEffect(()=>{
    const dueNow=()=>{setView('review');setReviewView('due');};
    if(sessionStorage.getItem('apex.practice.due')){sessionStorage.removeItem('apex.practice.due');dueNow();}
    window.addEventListener('apex:practice-due',dueNow);
    return()=>window.removeEventListener('apex:practice-due',dueNow);
  },[]);
  const reviewRows=reviewView==='history'?attempts.recent:reviewView==='due'?due:attempts.latest;
  const [reviews,pager]=usePage(reviewRows,7,reviewView);
  function practiceFromProfile(row,key){
    const problem=parseSheet(row.url||'')[0];
    if(problem&&problem.platform===key){
      const match=catalog.get(problem.slug)||{...problem,title:row.title||problem.title,rating:row.rating,topic:'From profile'};
      if(!catalog.has(problem.slug))remember(match);
      choose(match.slug);setView('session');return;
    }
    if(/^https:\/\/(leetcode\.com|codeforces\.com|www\.codechef\.com)\//i.test(row.url||''))api.ext.open(row.url);
  }
  async function scheduleRetry(row,key){
    if(pending)return;
    setPending(true);
    try{
      if(!/^https:\/\/(leetcode\.com|codeforces\.com|www\.codechef\.com)\//i.test(row.url||''))throw Error('No public problem link was available.');
      const tasks=await api.tasks.list({kind:'task',completed:false});
      const link=parseSheet(row.url)[0]?.url||row.url;
      if(tasks.some(t=>t.links?.includes(link)||t.links?.includes(row.url))){setMessage('Already in Planner.');return;}
      await api.tasks.create({title:'Retry '+row.title,description:[PLATFORM_LABELS[key],row.rating,...(row.tags||[])].filter(Boolean).join(' · '),
        category:'DSA',tags:['practice',key],links:[link],estimated_minutes:35,source:'practice'});
      window.dispatchEvent(new Event('apex:tasks-changed'));
      setMessage('Scheduled '+row.title+' to Planner.');
    }catch(e){setMessage(e.message);}finally{setPending(false);}
  }
  async function refresh(silent=false) {
    setLoading(true);
    if(silent!==true)setMessage("Refreshing coding profiles...");
    try {
      const result = await api.cp.self();
      if (result?.results) {
        setData({ ...result.results, cached_at: new Date().toISOString() });
        if(silent!==true)setMessage(Object.values(result.results).some(v=>!v.ok||v.refreshError)?'Some results are unavailable. Check each account.':'');
      } else {
        if(silent!==true)setMessage(result?.error || "Add a username in Profiles first.");
      }
    } catch (error) {
      if(silent!==true)setMessage(error?.message || "Could not refresh coding profiles.");
    } finally {
      setLoading(false);
    }
  }

  async function saveProfiles(event) {
    event.preventDefault();
    const next = Object.fromEntries(
      Object.entries(draftHandles).map(([key, value]) => [key, String(value || "").trim()]),
    );
    setSavingProfiles(true);
    try {
      await Promise.all(Object.keys(PLATFORM_LABELS).map((key) =>
        api.settings.set(`cp.${key}`, next[key] || ""),
      ));
      setHandles(next);
      setData(old=>Object.fromEntries(Object.entries(old||{}).filter(([k,v])=>next[k]&&next[k]===v?.handle)));
      setShowProfiles(false);
      setMessage("Profiles saved. Fetching your latest stats...");
      await refresh();
    } catch(error){setMessage(error.message||'Could not save profiles.');} finally {
      setSavingProfiles(false);
    }
  }

  async function importRoadmap() {
    const filePath = await api.settings.pickFile([
      { name: "Roadmap", extensions: ["html", "htm"] },
    ]);
    if (!filePath) return;
    const result = await api.roadmap.import(filePath);
    if (result?.ok) {
      setRoadmap(result);
      setMessage("Imported " + result.added + " milestone" + (result.added === 1 ? "" : "s") + ".");
    } else {
      setMessage(result?.error || "Roadmap import failed.");
    }
  }

  async function toggleTrack(track) {
    const next = tracks.includes(track)
      ? tracks.filter((item) => item !== track)
      : [...tracks, track];
    setTracks(next);
    choose('');
    await api.settings.set("practice.preferredTracks", JSON.stringify(next));
  }

  async function linkedTask(){
    const tasks=await api.tasks.list({kind:'task',completed:false});
    return tasks.find(t=>t.links?.some(url=>url===recommendation.url||parseSheet(url)[0]?.slug===recommendation.slug));
  }
  async function startSolve() {
    if(!recommendation||pending)return;
    setPending(true);
    try {
      const task=await linkedTask();
      remember(recommendation);
      sessionStorage.setItem('apex.practice.problem',recommendation.slug);
      const result=await api.focus.start({task_id:task?.id,title:`Solve: ${recommendation.title}`,outcome:`Implement ${recommendation.title} and explain the time and space complexity.`,planned_minutes:focusMinutes,checkin_minutes:Number(localStorage.getItem('apex.block.check')??10)});
      if(result?.ok===false)throw Error(result.error);
      await api.ext.open(recommendation.url);
      go?.('focus');
    }catch(e){setMessage(e.message||'Could not start focus.');}finally{setPending(false);}
  }

  async function saveProblem() {
    if (!recommendation||pending) return;
    setPending(true);
    try{
    if(await linkedTask()){setMessage('Already in Planner.');return;}
    await api.tasks.create({
      title: `Solve ${recommendation.title}`,
      description: `${recommendation.topic} · ${recommendation.difficulty} ${PLATFORM_LABELS[recommendation.platform]} problem`,
      category: "DSA",
      priority: recommendation.difficulty === "hard" ? 2 : 3,
      estimated_minutes: focusMinutes,
      tags: ["practice", recommendation.platform, recommendation.topic.toLowerCase()],
      links: [recommendation.url],
    });
    window.dispatchEvent(new Event("apex:tasks-changed"));
    setMessage(`Added “${recommendation.title}” to Planner.`);
    }catch(e){setMessage(e.message);}finally{setPending(false);}
  }

  function openProfile(platform) {
    const handle = handles[platform] || data?.[platform]?.handle;
    if (handle && PROFILE_URLS[platform]) api.ext.open(PROFILE_URLS[platform](handle));
  }

  return (
    <div className="product-page practice-page">
      <PageHeader
        eyebrow="Practice"

        actions={view!=='activity'?<button className="ghost small" onClick={()=>{
          sessionStorage.setItem('apex.workspaceTab','Learning');sessionStorage.setItem('study.group','DSA');go('today');
        }}>Study library ↗</button>:<div className="desk-row">
          {activePlatforms.length>0&&<button type="button" className="ghost small" onClick={refresh} disabled={loading}>{loading?'Refreshing…':'Refresh stats'}</button>}
          <Options label="Manage" width={210}>{close=><>
            <button type="button" className="ghost small" onClick={()=>{close();setShowProfiles(!showProfiles);}}>Edit accounts</button>
            <button type="button" className="ghost small" onClick={()=>{close();importRoadmap();}}>Import roadmap</button>
          </>}</Options>
        </div>}
      ><SegmentedTabs items={[{key:'session',label:'Practice'},{key:'review',label:'Review'+(due.length?' ('+due.length+')':'')},{key:'flash',label:'Flash sums'},{key:'activity',label:'Profiles'}]} value={view} onChange={v=>{setView(v);setMessage('');}} label="Practice view"/></PageHeader>
      {message && <div className="product-notice" role="status">{message}</div>}

      {view==='activity' && (showProfiles||(!activePlatforms.length&&!loading)) && (
        <form className="product-panel practice-profile-setup" onSubmit={saveProfiles}>
          <SectionHeading
            title="Your coding profiles"
            detail="Add a username to see public results here. All accounts are optional."
          />
          <div className="practice-profile-fields">
            {Object.keys(PLATFORM_LABELS).map((key) => (
              <label key={key}>
                <span>{PLATFORM_LABELS[key]} username</span>
                <input
                  value={draftHandles[key] || ""}
                  onChange={(event) => setDraftHandles((current) => ({ ...current, [key]: event.target.value }))}
                  placeholder="Username"
                  autoCapitalize="none"
                  spellCheck="false"
                />
              </label>
            ))}
          </div>
          <div className="row practice-profile-actions">
            <button type="submit" className="primary" disabled={savingProfiles}>
              {savingProfiles ? "Saving..." : "Save and refresh"}
            </button>
            {activePlatforms.length > 0 && (
              <button type="button" className="ghost" onClick={() => setShowProfiles(false)}>Cancel</button>
            )}
          </div>
        </form>
      )}

      {view==='flash'&&<FlashSums/>}
      {view==='session'&&<><div className="desk-row problem-heading"><PracticeSet revisit={revisit.length} mode={source} level={desiredDifficulty} target={target} load={loadBank} busy={fetching} sheet={sheet} count={done} save={saveSheet} tracks={tracks} refreshing={loading}/>
        {source!=='sheet'&&source!=='revisit'&&<Options label="Topics & difficulty" align="start" width={400}>
        <div className="desk-row"><strong>Topics</strong><button className="ghost small spacer" onClick={()=>{choose('');setTracks([]);api.settings.set('practice.preferredTracks','[]');}}>All topics</button></div>
        <section className="practice-tracks">
          <div className="track-picker">
            {TRACKS.map((track) => (
              <button
                type="button"
                key={track}
                aria-pressed={tracks.includes(track)}
                className={tracks.includes(track) ? "active" : ""}
                onClick={() => toggleTrack(track)}
              >
                {track}
              </button>
            ))}
          </div>
          {source!=='codeforces'&&<div className="practice-difficulty" role="group" aria-label="Problem difficulty">
            <span>Difficulty</span>
            {["smart", "easy", "medium", "hard"].map((level) => (
              <button
                type="button"
                key={level}
                className={difficulty === level ? "active" : ""}
                disabled={fetching}
                onClick={async()=>{
                  if(source==='leetcode'){
                    if(!await loadBank('leetcode',level==='smart'?plan.level:level))return;
                  }else switchSource('smart');
                  setDifficulty(level);
                  api.settings.set('practice.difficulty',level).catch(e=>setMessage(e.message));
                }}
              >
                {level === "smart" ? "Smart" : level}
              </button>
            ))}
          </div>}
          <details className="subtle"><summary>How picks work</summary>
            <p>Smart starts from your LeetCode rating. Three independent solves or three hints and retries in your last five problems can move the level by one.</p>
            <p>Due reviews come first across levels. For new problems, Smart considers recent hints, retries and unsuccessful submissions visible on your connected profiles. Each problem counts once per topic.</p>
          </details>
        </section>

        </Options>}
        <span className="subtle">{source==='revisit'?revisit.length+' solved · due reviews first':source==='sheet'?done+' / '+sheet.length+' solved':(tracks.length>2?tracks.length+' topics':tracks.join(', ')||'All topics')+' · '+(source==='codeforces'?'CF '+Math.max(800,fetchedLevel-100)+'-'+Math.min(3500,fetchedLevel+100):online?fetchedLevel:desiredDifficulty)+' · '+questionPool.length+' problems'}</span>
        {(attempts.today.solved>0||solvedToday>0)&&<span className="spacer subtle">{Math.max(attempts.today.solved||0,solvedToday)} solved today</span>}</div>
        {online&&!remoteTopics.length&&<p className="subtle">No matches for those topics. Showing all fetched problems.</p>}
        {source==='sheet'&&<progress className="sheet-progress" aria-label="Sheet progress" value={done} max={sheet.length}/>}
        <div className="practice-grid"><section className="product-panel practice-recommendation">
          <div className="block-between">
            <h2 className="practice-title"><Tile kind={recommendation.platform}/>{recommendation.title}</h2>
            <Options label="Browse problems" width={390} className="bank-menu">{close=><>
              <input type="search" value={query} data-first aria-label="Search problem bank" placeholder="Search by title, topic or difficulty" onChange={e=>setQuery(e.target.value)}/>
              {matches.map(q=><button key={q.slug} type="button" className="ghost small bank-option" aria-pressed={recommendation.slug===q.slug}
                onClick={()=>{choose(q.slug);setQuery('');close();}}><span>{q.title}</span><small>{known.has(q.slug)?'Solved':q.rating||q.difficulty}</small></button>)}
              {!matches.length&&<p>No matches</p>}{moreMatches}
            </>}</Options>
            <button type="button" className="ghost small" disabled={!upcoming.length} onClick={next}>Next problem</button>
          </div>
          <div className="practice-rec-meta">
            <span className={`practice-difficulty-badge ${recommendation?.difficulty}`}>{recommendation?.difficulty}</span>
            <span>{PLATFORM_LABELS[recommendation.platform]}{recommendation.rating?' · '+recommendation.rating:''}</span>
            <span>{recommendation?.topic}</span>
            {known.has(recommendation.slug)&&<span>Previously solved</span>}
            <span>{focusMinutes} min</span>
            {source!=='sheet'&&recommendation.platform==='leetcode'&&difficulty==='smart'&&!!data?.leetcode?.rating&&<span>Your rating · {data.leetcode.rating}</span>}
          </div>
          {source==='smart'&&difficulty==='smart'&&!selected&&!previous&&<div className="practice-signal">
            {signal?<span>{signal.topic} · {signal.count} {signal.count===1?'problem':'problems'} to revisit in the last 30 days</span>:null}
            {plan.reason.startsWith('One level')&&<span>{plan.reason}</span>}
          </div>}
          {source==='smart'&&recommendation.difficulty!==desiredDifficulty&&!selected&&!previous&&<p>No {desiredDifficulty} problems in these topics. Showing {recommendation.difficulty} instead.</p>}
          {previous&&<p className="last-attempt">{RESULTS[previous.verdict]} · {previous.day} · {previous.review_on<=today?'Due for review':'Next review '+previous.review_on}{previous.note&&<span>{previous.note}</span>}</p>}
          <div className="practice-rec-actions">
                        {running?<button className="ghost" onClick={()=>go('focus')}>View running timer</button>:
              <button type="button" className="primary" disabled={pending} onClick={startSolve}>Start with timer</button>}
            <button type="button" className={running?"primary":"ghost"} onClick={()=>api.ext.open(recommendation.url)}>Open ↗</button>
            <button type="button" className="ghost" onClick={()=>{choose(recommendation.slug);sessionStorage.setItem('apex.assistantStart',JSON.stringify({message:'Give me one hint for '+recommendation.title+' ('+recommendation.topic+'). Ask me about my approach before revealing a solution.',isolated:true}));go?.('assistant');}}>Hint</button>
            <button type="button" className="ghost" disabled={pending} onClick={saveProblem}>Add to Planner</button>
          </div>
          <div className="attempt-form">
            <div className="block-between"><h3>Log attempt</h3><div className="block-actions">{Object.entries(RESULTS).map(([key,label])=><button key={key} className="ghost small" type="button" aria-pressed={result===key} disabled={pending} onClick={()=>{choose(recommendation.slug);verdicts[recommendation.slug]=key;setResult(key);}}>{label}</button>)}</div></div>
            {(result||learning)&&<textarea aria-label="Practice reflection"  rows={2} value={learning} onChange={e=>setLearning(e.target.value)} maxLength={6000} placeholder="Pattern, mistake or edge case (optional)"/>}
            {result&&<div className="block-actions"><button type="button" className="primary" disabled={pending||!result} onClick={record}>Save attempt</button>
              <small>{result?'Review in '+({retry:1,hint:3,solved:7}[result])+(result==='retry'?' day':' days'):'Select a result to schedule a review.'}</small>
              {learning.trim()&&<button type="button" className="ghost small" disabled={savingLearning} onClick={async()=>{setSavingLearning(true);try{await api.notes.create({title:'Practice · '+recommendation.title,body:recommendation.url+'\n\n'+learning.trim()+'\n\n#practice'});setMessage('Copied to Notes.');}catch(e){setMessage(e.message);}finally{setSavingLearning(false);}}}>Copy to Notes</button>}</div>}
          </div>
          <TopicMap topics={topicMap} active={source==='smart'?tracks:[]} onPick={drill}/>
        </section>
        <aside className="training-queue">
          <div className="block-between"><strong>Up next</strong></div>
          {upcoming.map(q=><button key={q.slug} disabled={pending} onClick={()=>choose(q.slug)}>
            <Tile kind={q.platform||'dsa'}/><div><strong>{q.title}</strong>
            <small>{[q.topic,q.rating||q.difficulty,dueSlugs.has(q.slug)?'Review due':known.has(q.slug)?'Solved':''].filter(Boolean).join(' · ')}</small></div></button>)}
          {!upcoming.length&&<p>End of this set. Change topics or revisit a solve.</p>}
          <button onClick={()=>{setReviewView(due.length?'due':'history');setView('review');}}><strong>{due.length?due.length+' due for review':'Attempt history'}</strong> →</button>
        </aside></div><div className="practice-grid practice-foot"><SolveWeeks days={activeDays} today={today} totals={totals}/><NextContests/></div></>}
      {view==='review'&&<section className="review-desk">
        <div className="desk-row">
          <SegmentedTabs label="Review list" items={[{key:'queue',label:'Scheduled'},{key:'due',label:'Due now ('+due.length+')'},{key:'history',label:'History'}]} value={reviewView} onChange={setReviewView}/>
          {reviewRows.length>0&&<span className="subtle spacer">{reviewRows.length}</span>}
        </div>
        {!!plan.topics.length&&<details className="drill-list" open={reviewView==='queue'&&!due.length}>
          <summary>Topics to revisit · last 30 days</summary>
          {plan.topics.slice(0,4).map(t=><div className="desk-row" key={t.topic}>
            <span className="fill"><strong>{t.topic}</strong>
              <small>{[t.retry&&t.retry+(t.retry===1?' retry':' retries'),t.hint&&t.hint+' with hints',t.cf&&t.cf+' unsolved on Codeforces',t.remote&&t.remote+' unsolved on LeetCode'].filter(Boolean).join(' · ')}</small>
            </span><button type="button" className="ghost small" onClick={()=>drill(t.topic)}>Practice topic</button>
          </div>)}
        </details>}
        {!reviews.length&&<p className="subtle">{reviewView==='due'?'Nothing due.':'No attempts yet.'}{attempts.latest.length>0&&' Next review '+attempts.latest[0].review_on+'.'}</p>}
        {reviews.map(a=>{
          const problem=catalog.get(a.slug);
          const overdue=a.review_on<=today;
          const day=reviewView==='history'?a.day:a.review_on;
          return <article className="review-line" key={a.id}>
            <time className={overdue&&reviewView!=='history'?'due':''}>{day===today?'Today':new Date(day+'T12:00:00').toLocaleDateString([],{month:'short',day:'numeric'})}</time>
            <div><strong>{problem?.title||a.slug}</strong><small>{problem?.topic} · {RESULTS[a.verdict]}</small>
              {a.note&&<details><summary>Attempt note</summary><p>{a.note}</p></details>}</div>
            <div className="desk-row">
              {problem&&<button className="ghost small" onClick={()=>{choose(a.slug);setView('session');}}>Try again</button>}
              {reviewView==='history'&&<button className="ghost small" disabled={pending} onClick={()=>undo(a.id)}>Remove</button>}
            </div>
          </article>;
        })}{pager}
      </section>}
      {view==='activity'&&!showProfiles&&activePlatforms.length>0&&<PracticeProfiles imported={imported} saveSolved={saveSolved} loadBank={async k=>{
        setView('session');
        if(await loadBank(k,plan.level)&&k==='leetcode')setDifficulty('smart');
      }} data={data} accounts={activePlatforms} openProfile={openProfile} onPractice={practiceFromProfile} onSchedule={scheduleRetry} pending={pending}/>}
      {view==='activity'&&!!roadmap?.roadmapTotal&&<Fold name="practice.roadmap" title="Roadmap" summary={roadmap.roadmapDone+' / '+roadmap.roadmapTotal}><button type="button" className="ghost small" onClick={()=>go('plan')}>Open Planner</button></Fold>}
    </div>
  );
}
