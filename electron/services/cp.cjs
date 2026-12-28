// Adret — competitive programming stats.
// Pulls public profile info + recent submissions from LeetCode, Codeforces,
// and CodeChef. No API keys needed — all endpoints are public.
//
// Each fetcher returns {ok, ...stats} or {ok:false, error, retryAfter?}.
// Errors are persisted to cp_stats.error so the UI can show "rate-limited,
// retry in 60s" without the caller doing anything fancy.

const { NAME } = require('../brand.cjs');
const db = require('./db.cjs');

// ───────────────────────────────────────────────────────────────────────────
// Rate-limit / retry helper. Wraps fetch with:
//   - User-Agent
//   - exponential backoff on 429/503
//   - respects Retry-After
// ───────────────────────────────────────────────────────────────────────────
async function safeFetch(url, opts = {}, { retries = 2, timeoutMs = 15000 } = {}) {
  const headers = { 'User-Agent': NAME + ' (desktop app)', ...(opts.headers || {}) };
  let attempt = 0;
  while (true) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const request={...opts,headers,signal:ctl.signal};
      let res;
      try{res=await fetch(url,request);}
      catch(error){
        // The Windows trust store and system proxy are available through
        // Chromium. Retry only public sources on transport failure.
        if(!process.versions.electron||ctl.signal.aborted||
           !/^https:\/\/(?:leetcode\.com|codeforces\.com|www\.codechef\.com)\//.test(url))throw error;
        res=await require('electron').net.fetch(url,{...request,credentials:'omit'});
      }
      clearTimeout(t);
      if (res.status === 429 || res.status === 503) {
        const ra = parseInt(res.headers.get('retry-after') || '0', 10);
        if (attempt < retries) {
          const waitMs = ra ? ra * 1000 : Math.min(30000, 1000 * 2 ** attempt);
          await sleep(waitMs);
          attempt++;
          continue;
        }
        const e = new Error(`rate-limited (HTTP ${res.status})`);
        e.status = res.status;
        e.retryAfter = ra || null;
        throw e;
      }
      return res;
    } catch (err) {
      clearTimeout(t);
      if (err.name === 'AbortError') {
        if (attempt < retries) { attempt++; continue; }
        throw new Error(`timeout after ${timeoutMs}ms`);
      }
      throw err;
    }
  }
}
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

// ───────────────────────────────────────────────────────────────────────────
// LeetCode (GraphQL). Also pulls recent AC submissions for the sparkline.
// ───────────────────────────────────────────────────────────────────────────
async function fetchLeetCode(handle, personal=false) {
  if (!handle) return { ok: false, error: 'no handle' };
  const query = `
    query userPublicProfile($username: String!) {
      matchedUser(username: $username) {
        username
        profile { ranking realName userAvatar }
        submitStats { acSubmissionNum { difficulty count submissions } }
      }
      userContestRanking(username: $username) {
        attendedContestsCount rating globalRanking topPercentage
      }
      recentAcSubmissionList(username: $username, limit: 10) {
        id title titleSlug timestamp
      }
      recentSubmissionList(username: $username, limit: 20) {
        title titleSlug timestamp statusDisplay
      }
    }
  `;
  try {
    const res = await safeFetch('https://leetcode.com/graphql/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Origin: 'https://leetcode.com',
        Referer: `https://leetcode.com/u/${handle}/`,
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36',
      },
      body: JSON.stringify({ operationName: 'userPublicProfile', query, variables: { username: handle } }),
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const data = await res.json();
    const m = data?.data?.matchedUser;
    if (!m) {
      const detail = data?.errors?.map((e) => e.message).filter(Boolean).join('; ');
      return { ok: false, error: detail || 'profile not found' };
    }
    const ac = m.submitStats?.acSubmissionNum;
    if(!Array.isArray(ac)||!ac.length)return {ok:false,error:'No public solve counts returned.'};
    const byDiff = Object.fromEntries(ac.map((r) => [r.difficulty.toLowerCase(), r.count]));
    const contest = data?.data?.userContestRanking ?? {};
    const recentAccepted = (data?.data?.recentAcSubmissionList ?? []).map(s=>({...s,statusDisplay:'Accepted'}));
    const recentAttempts = data?.data?.recentSubmissionList ?? [];
    const seen = new Set();
    const submissions = [...recentAccepted, ...recentAttempts]
      .filter((s) => {
        const key = `${s.titleSlug}:${s.timestamp}:${s.statusDisplay || 'Accepted'}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((s) => ({
        problem_id: s.titleSlug,
        title: s.title,
        verdict: s.statusDisplay || 'Unknown',
        submitted_at: new Date(parseInt(s.timestamp, 10) * 1000).toISOString(),
        url: `https://leetcode.com/problems/${s.titleSlug}/`,
      }))
      .sort((a, b) => new Date(b.submitted_at) - new Date(a.submitted_at))
      .slice(0, personal?30:20);
    return {
      ok: true,
      handle,
      platform: 'leetcode',
      totalSolved: byDiff.all ?? ((byDiff.easy || 0) + (byDiff.medium || 0) + (byDiff.hard || 0)),
      easy: byDiff.easy ?? 0,
      medium: byDiff.medium ?? 0,
      hard: byDiff.hard ?? 0,
      contestRank:contest.globalRanking??null,topPercentage:contest.topPercentage??null,
      ...(personal?Object.assign({},...await Promise.all([contestDetails(handle),studyDetails(handle)])):{}),
      rating: contest.rating ? Math.round(contest.rating) : null,
      contests: contest.attendedContestsCount ?? 0,
      ranking: m.profile?.ranking ?? null,
      realName: m.profile?.realName ?? null,
      avatar: m.profile?.userAvatar ?? null,
      submissions,
      fetched_at: new Date().toISOString(),
    };
  } catch (err) {
    return { ok: false, error: err.message || String(err), retryAfter: err.retryAfter ?? null };
  }
}

// ───────────────────────────────────────────────────────────────────────────
// Codeforces (official JSON API, generous limits). Grabs user.info plus a
// recent-submissions window for the sparkline.
// ───────────────────────────────────────────────────────────────────────────
// Extra history is requested only for the user's own profile. A missing or
// private contest graph must not prevent displaying the main profile.
async function contestDetails(handle){
  try{
    const res=await safeFetch('https://leetcode.com/graphql/',{
      method:'POST',headers:{'Content-Type':'application/json',Referer:'https://leetcode.com/u/'+encodeURIComponent(handle)+'/'},
      body:JSON.stringify({variables:{username:handle},query:`query Contests($username: String!){
        userContestRankingHistory(username:$username){attended rating ranking problemsSolved totalProblems contest{title startTime}}
      }`})
    },{retries:0,timeoutMs:8000});
    if(!res.ok)return {};
    const rows=(await res.json()).data?.userContestRankingHistory;
    if(!Array.isArray(rows))return {};
    return {contestsLog:rows.filter(r=>r.attended&&Number.isFinite(r.rating)).map(r=>({
      name:r.contest.title,rating:Math.round(r.rating),rank:r.ranking,solved:r.problemsSolved,total:r.totalProblems,
      at:r.contest.startTime*1000
    })).sort((a,b)=>a.at-b.at)};
  }catch{return {};}
}
// Solved per topic, and submissions per day for the last months. Both are public on the profile page.
async function studyDetails(handle,now=new Date()){
  try{
    const year=now.getUTCFullYear(),tag='{tagSlug problemsSolved}';
    const res=await safeFetch('https://leetcode.com/graphql/',{
      method:'POST',headers:{'Content-Type':'application/json',Referer:'https://leetcode.com/u/'+encodeURIComponent(handle)+'/'},
      body:JSON.stringify({variables:{username:handle},query:`query Study($username:String!){matchedUser(username:$username){
        tagProblemCounts{advanced${tag} intermediate${tag} fundamental${tag}}
        a:userCalendar(year:${year}){submissionCalendar} b:userCalendar(year:${year-1}){submissionCalendar}}}`})
    },{retries:0,timeoutMs:8000});
    return studyFrom(res.ok?(await res.json()).data?.matchedUser:null,now);
  }catch{return studyFrom(null,now);}
}
function studyFrom(user,now=new Date()){
  const tags=Object.values(user?.tagProblemCounts||{}).flat().filter(t=>t?.tagSlug);
  const since=now/1000-200*86400,days={};
  for(const c of [user?.b,user?.a])try{
    for(const [at,n] of Object.entries(JSON.parse(c?.submissionCalendar||'{}')))if(at>=since)days[new Date(at*1000).toISOString().slice(0,10)]=n;
  }catch{/* a hidden calendar */}
  return {topics:tags.length?Object.fromEntries(tags.map(t=>[t.tagSlug,t.problemsSolved])):null,days:user?.a||user?.b?days:null};
}
async function cfResults(method,params,timeoutMs=10000){
  const res=await safeFetch('https://codeforces.com/api/'+method+'?'+new URLSearchParams(params),{},{retries:1,timeoutMs});
  if(!res.ok)throw Error('Codeforces unavailable');
  const json=await res.json();
  if(json.status!=='OK'||!Array.isArray(json.result))throw Error('No public history');
  return json.result;
}
async function fetchCodeforces(handle,personal=false) {
  if (!handle) return { ok: false, error: 'no handle' };
  try {
    const infoRes=await safeFetch('https://codeforces.com/api/user.info?handles='+encodeURIComponent(handle));
    if(!infoRes.ok) return {ok:false,error:'Profile unavailable'};
    const info=await infoRes.json();
    if(info.status!=='OK'||!info.result?.[0])return {ok:false,error:info.comment||'Profile not found'};
    const u = info.result[0];

    const solvedSet = new Set();
    const submissions = [];
    let complete=false,contestsLog,partial=false;
    const pageSize=personal?10000:200;
    try{
      for(let page=0;page<(personal?6:1);page++){
        if(page)await sleep(2100);
        const rows=await cfResults('user.status',{handle,from:1+page*pageSize,count:pageSize},personal?30000:10000);
        for(const sub of rows){
          const p=sub.problem;
          if(!p?.index||!p.contestId)continue;
          const pid=p.contestId+'_'+p.index;
          if(sub.verdict==='OK')solvedSet.add(pid);
          if(personal||submissions.length<10)submissions.push({
            problem_id:pid,title:p.name,verdict:sub.verdict,rating:p.rating??null,
            ...(personal?{tags:p.tags||[]}:{ }),
            submitted_at:new Date(sub.creationTimeSeconds*1000).toISOString(),
            url:'https://codeforces.com/contest/'+p.contestId+'/problem/'+p.index
          });
        }
        if(rows.length<pageSize){complete=true;break;}
      }
    }catch{partial=true;}
    if(submissions.length>5000){
      // Every solve stays, so nothing solved long ago is offered again.
      const kept=new Set();
      submissions.splice(0,submissions.length,...submissions.filter((s,i)=>i<5000||s.verdict==='OK'&&!kept.has(s.problem_id)&&kept.add(s.problem_id)));
    }
    if(personal)try{
      await sleep(2100);
      const results=await cfResults('user.rating',{handle});
      contestsLog=results.map(c=>({name:c.contestName,rating:c.newRating,previous:c.oldRating,rank:c.rank,at:c.ratingUpdateTimeSeconds*1000})).sort((a,b)=>a.at-b.at);
    }catch{/* optional */}
    return {
      ok: true,
      handle,
      platform: 'codeforces',
      rating: u.rating ?? null,
      maxRating: u.maxRating ?? null,
      rank: u.rank ?? 'unrated',
      maxRank: u.maxRank ?? null,
      totalSolved: partial&&!submissions.length?null:solvedSet.size,
      ...(personal?{complete,contestsLog,partial}:{}),
      avatar: u.titlePhoto ?? u.avatar ?? null,
      submissions,
      fetched_at: new Date().toISOString(),
    };
  } catch (err) {
    return { ok: false, error: err.message || String(err), retryAfter: err.retryAfter ?? null };
  }
}

// ───────────────────────────────────────────────────────────────────────────
// CodeChef (HTML scrape — no API). Defensive parsing.
// ───────────────────────────────────────────────────────────────────────────
async function fetchCodeChef(handle) {
  if (!handle) return { ok: false, error: 'no handle' };
  try {
    const res = await safeFetch(`https://www.codechef.com/users/${encodeURIComponent(handle)}`, {
      headers: { 'User-Agent': 'Mozilla/5.0 ' + NAME + '/1' },
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const html = await res.text();
    if (/User not found/i.test(html)) return { ok: false, error: 'user not found' };
    const ratingMatch = html.match(/rating-number[^>]*>(\d+)/i) || html.match(/"rating"\s*:\s*(\d+)/);
    const starsMatch = html.match(/rating-star[\s\S]*?(\d)\s*star/i) || html.match(/(\d)★/);
    const solvedMatch =
      html.match(/Problems Solved[\s\S]*?<h\d[^>]*>\s*(\d+)\s*<\/h\d>/i) ||
      html.match(/Total Problems Solved[^<]*<[^>]*>\s*(\d+)/i);
    return {
      ok: true,
      handle,
      platform: 'codechef',
      rating: ratingMatch ? parseInt(ratingMatch[1], 10) : null,
      stars: starsMatch ? parseInt(starsMatch[1], 10) : null,
      totalSolved: solvedMatch ? parseInt(solvedMatch[1], 10) : null,
      submissions: [],
      fetched_at: new Date().toISOString(),
    };
  } catch (err) {
    return { ok: false, error: err.message || String(err), retryAfter: err.retryAfter ?? null };
  }
}

// ───────────────────────────────────────────────────────────────────────────
// Driver — one person → all 3 platforms. Persists stats AND errors so the UI
// can always render a status pill.
// ───────────────────────────────────────────────────────────────────────────
async function fetchAllForPerson(personId) {
  const person = db._db().prepare('SELECT * FROM people WHERE id = ?').get(personId);
  if (!person) return { ok: false, error: 'person not found' };
  const results = {};
  const jobs = [];
  if (person.leetcode_username)
    jobs.push(fetchLeetCode(person.leetcode_username).then((r) => (results.leetcode = r)));
  if (person.codeforces_username)
    jobs.push(fetchCodeforces(person.codeforces_username).then((r) => (results.codeforces = r)));
  if (person.codechef_username)
    jobs.push(fetchCodeChef(person.codechef_username).then((r) => (results.codechef = r)));
  await Promise.all(jobs);
  for (const [platform, r] of Object.entries(results)) {
    if (r.ok) {
      db.upsertCpStats(personId, platform, r, null);
      if (Array.isArray(r.submissions)) db.insertCpSubmissions(personId, platform, r.submissions);
    } else {
      // keep the last good stats, just record the error for the badge
      db.upsertCpStats(personId, platform, { handle: person[`${platform}_username`] }, r.error);
    }
  }
  db.touchPersonScraped(personId);
  return { ok: true, results };
}

// Self-stats. We don't persist these to cp_stats (no person row for self);
// cache them in settings as adret.cp.self.cache for the Dashboard to read.
const refreshes=new Map();
function fetchSelf(){
  const key=JSON.stringify(['leetcode','codeforces','codechef'].map(k=>db.getSetting('cp.'+k)));
  if(!refreshes.has(key))refreshes.set(key,refreshSelf().finally(()=>refreshes.delete(key)));
  return refreshes.get(key);
}
async function refreshSelf() {
  const handles = {
    leetcode: db.getSetting('cp.leetcode') || '',
    codeforces: db.getSetting('cp.codeforces') || '',
    codechef: db.getSetting('cp.codechef') || '',
  };
  // Signed in, LeetCode also says which problems are solved and what was sent lately.
  const signedIn=handles.leetcode&&process.versions.electron&&process.type==='browser'?await require('./lc-session.cjs').sync():null;
  const out = {};
  await Promise.all([
    handles.leetcode ? fetchLeetCode(handles.leetcode,true).then((r) => { out.leetcode = r; }) : null,
    handles.codeforces ? fetchCodeforces(handles.codeforces,true).then((r) => { out.codeforces = r; }) : null,
    handles.codechef ? fetchCodeChef(handles.codechef).then((r) => { out.codechef = r; }) : null,
  ].filter(Boolean));
  if(signedIn?.ok&&out.leetcode?.ok&&!out.leetcode.submissions.length&&signedIn.username.toLowerCase()===handles.leetcode.toLowerCase())out.leetcode.submissions=signedIn.submissions;
  // The public profile names the latest solves, which keeps a list read once up to date.
  if(out.leetcode?.ok)try{require('./lc-library.cjs').addSolved(out.leetcode.submissions.filter(s=>/^(OK|Accepted)$/.test(s.verdict)).map(s=>s.problem_id));}catch(e){console.warn('[leetcode]',e.message);}
  const previous=selfCached()||{};
  for(const [key,profile] of Object.entries(out)){
    const old=previous[key];
    if(!old?.ok||old.handle?.toLowerCase()!==handles[key].toLowerCase())continue;
    if(!profile.ok){out[key]={...old,refreshError:profile.error||'Refresh failed'};continue;}
    if(key==='leetcode'&&!profile.submissions?.length&&old.submissions?.length){
      profile.submissions=old.submissions;
      profile.savedSubmissions=true;
    }
    for(const k of ['topics','days'])if(!profile[k]&&old[k])profile[k]=old[k];
    if(!profile.contestsLog&&old.contestsLog)profile.contestsLog=old.contestsLog;
    if(profile.partial&&old.submissions?.length){
      const combined=new Map([...old.submissions,...profile.submissions].map(s=>[s.problem_id+'|'+s.submitted_at,s]));
      profile.submissions=[...combined.values()].sort((a,b)=>Date.parse(b.submitted_at)-Date.parse(a.submitted_at)).slice(0,5000);
      profile.totalSolved=new Set(profile.submissions.filter(s=>s.verdict==='OK').map(s=>s.problem_id)).size;
      profile.complete=false;profile.refreshError='Using saved submissions';
    }
  }
  if(Object.keys(handles).some(k=>(db.getSetting('cp.'+k)||'')!==handles[k]))return {ok:false,error:'Accounts changed. Refresh again.'};
  const cached_at=new Date().toISOString();
  db.setSetting('cp.self.cache',JSON.stringify({...out,cached_at}));
  // Keep a lasting record of your own solves for points/streaks (the cache
  // only holds the latest submissions).
  try { require('./points.cjs').recordSelfSolves(out); } catch (e) { console.warn('[points] solve ledger:', e.message); }
  return { ok: true, results: out,cached_at };
}

/** Refresh your own profiles when they are old: six hours, or two after a contest. */
function selfDue(now=Date.now()){
  const cached=selfCached()||{};
  const handles=['leetcode','codeforces','codechef'].map(k=>[k,(db.getSetting('cp.'+k)||'').toLowerCase()]).filter(([,h])=>h);
  if(!handles.length)return false;
  if(handles.some(([k,h])=>cached[k]?.handle?.toLowerCase()!==h&&!(cached[k]&&!cached[k].ok)))return true;
  return now-(Date.parse(cached.cached_at)||0)>(require('./contests.cjs').justEnded(now)?2:6)*3600e3;
}
function selfCached() {
  const raw = db.getSetting('cp.self.cache');
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

// CP sites (LeetCode especially) rate-limit aggressively, so we cap at 2
// concurrent workers and keep the 400ms per-call pacing.
const CP_CONCURRENCY = 2;

// Loop over people who have any CP handle using a small worker pool.
// `onProgress` is optional and called after every person completes.
async function fetchAllPeople(onProgress, opts = {}) {
  // Incremental sync — skip people whose cp_stats were refreshed within
  // the freshness window (default 6 hours). force=true bypasses.
  // Cuts a typical re-sync from "hit every CP API for 50 people every
  // time" to "only what's stale", which matters because LeetCode + CC
  // rate-limit aggressively.
  const force = !!opts.force;
  const staleAfterHours = +opts.staleAfterHours || 6;
  const cutoff = new Date(Date.now() - staleAfterHours * 3600 * 1000).toISOString();
  const allPeople = db._db().prepare(
    `SELECT p.id, p.name,
            MAX(cp.fetched_at) AS last_cp_at
       FROM people p
       LEFT JOIN cp_stats cp ON cp.person_id = p.id
      WHERE p.leetcode_username IS NOT NULL
         OR p.codeforces_username IS NOT NULL
         OR p.codechef_username IS NOT NULL
      GROUP BY p.id`,
  ).all();
  const people = force
    ? allPeople
    : allPeople.filter((p) => !p.last_cp_at || p.last_cp_at < cutoff);
  const total = people.length;
  let cursor = 0, done = 0, ok = 0, err = 0;
  const inFlight = new Set();

  function emit(extra = {}) {
    if (typeof onProgress !== 'function') return;
    try {
      onProgress({ total, done, ok, err, inFlight: [...inFlight], ...extra });
    } catch {}
  }

  async function worker() {
    while (true) {
      const idx = cursor++;
      if (idx >= people.length) return;
      const p = people[idx];
      inFlight.add(p.name);
      emit({ current: p.name });
      try {
        const r = await fetchAllForPerson(p.id);
        if (r.ok) ok++; else err++;
      } catch { err++; }
      done++;
      inFlight.delete(p.name);
      emit();
      // gentle pacing per worker — keeps total request rate at ~2.5/sec/worker
      await sleep(400);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(CP_CONCURRENCY, total) }, () => worker())
  );
  return { ok: true, total, done, okCount: ok, errCount: err };
}

module.exports = {
  studyFrom,
  selfDue,
  safeFetch,
  fetchLeetCode,
  fetchCodeforces,
  fetchCodeChef,
  fetchAllForPerson,
  fetchAllPeople,
  fetchSelf,
  selfCached,
};
