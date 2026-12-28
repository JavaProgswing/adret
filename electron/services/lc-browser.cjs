// Reads the solved list out of the user's own browser, where they are already signed in.
// LeetCode has one plain page that lists every problem with the reader's own marks. The user
// opens it, copies it, and Adret takes the list from the clipboard. No password, cookie or
// session passes through Adret.
const lib=require('./lc-library.cjs');
const PAGE='https://leetcode.com/api/problems/all/';
const MARK='"stat_status_pairs"';
const SLUG=/^[a-z0-9-]{1,140}$/;

/** The page as text → who it belongs to and what they solved. Null when it is some other text. */
function parse(text){
  const s=String(text||'');
  if(s.length>20e6||!s.includes(MARK))return null;
  let page;
  // Browsers put a "Pretty-print" line around plain data.
  try{page=JSON.parse(s.slice(s.indexOf('{'),s.lastIndexOf('}')+1));}catch{return {cut:true};}
  const rows=Array.isArray(page.stat_status_pairs)?page.stat_status_pairs:[];
  const pick=status=>[...new Set(rows.filter(q=>q?.status===status).map(q=>q.stat?.question__title_slug).filter(slug=>SLUG.test(slug||'')))];
  return {username:String(page.user_name||'').trim().slice(0,60),solved:pick('ac'),tried:pick('notac'),total:rows.length};
}

/** Saves a parsed page, or says in plain words why it can't be used. */
function take(page,{handle='',now=new Date()}={}){
  if(!page)return {ok:false,error:'That is not the LeetCode list. Copy the whole page that opened.'};
  if(page.cut||!page.total)return {ok:false,error:'Only part of the page was copied. Press Ctrl+A first, then Ctrl+C.'};
  if(!page.username)return {ok:false,signedOut:true,error:'You are not signed in to LeetCode in that browser. Sign in there, open the list again and copy it.'};
  if(handle&&handle.toLowerCase()!==page.username.toLowerCase())
    return {ok:false,other:page.username,error:`That list belongs to ${page.username}, but your LeetCode name here is ${handle}.`};
  const fresh=lib.setSolved({solved:page.solved,tried:page.tried,username:page.username,now,from:'browser'});
  return {ok:true,username:page.username,count:page.solved.length,fresh};
}

/** Waits until the list is on the clipboard. Looks only after the user asked, and only for that page. */
function watch(readClipboard,{every=700,limit=4*60e3,handle=''}={}){
  let stop;
  const done=new Promise(resolve=>{
    const end=Date.now()+limit;let seen=null,timer;
    stop=result=>{clearTimeout(timer);resolve(result||{ok:false,closed:true});};
    const look=()=>{
      let text='';try{text=readClipboard()||'';}catch{/* another app holds the clipboard */}
      if(text.length!==seen&&text.includes(MARK)){seen=text.length;return stop(take(parse(text),{handle}));}
      if(Date.now()>end)return stop({ok:false,error:'Nothing was copied. Try again when you are ready.'});
      timer=setTimeout(look,every);
    };
    look();
  });
  return {done,stop};
}
module.exports={PAGE,parse,take,watch};
