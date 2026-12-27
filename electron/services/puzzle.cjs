// A short puzzle between a blocked screen and more time on it. The answer stays
// here, so the page that shows the question can't give it away.
const crypto=require('node:crypto');
const WAIT_MS=4000,LIFE_MS=5*60_000;
const pick=(rand,low,high)=>low+Math.floor(rand()*(high-low));
const clock=m=>`${String(Math.floor(m/60)%24).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;
function shuffle(list,rand){const a=[...list];for(let i=a.length-1;i>0;i--){const j=pick(rand,0,i+1);[a[i],a[j]]=[a[j],a[i]];}return a;}
function build(ask,n,near,rand,show=String){
  const others=shuffle([...new Set(near.filter(x=>x!==n&&x>=0))],rand).slice(0,3);
  return {ask,choices:shuffle([...others,n],rand).map(show),answer:show(n)};
}
const KINDS=[
  r=>{const a=pick(r,12,20),b=pick(r,4,10),c=pick(r,3,20),n=a*b-c;return build(`${a} × ${b} − ${c}`,n,[n+10,n-10,n+b,n-b,n+2*c,n+2],r);},
  r=>{const a=pick(r,2,9),d=pick(r,2,6),g=pick(r,1,4),row=[a];for(let i=0;i<5;i++)row.push(row[i]+d+g*i);const n=row[5];
    return build(row.slice(0,5).join(', ')+', ?',n,[n-g,n+g,n+d,n-d,n+1,n-1],r);},
  r=>{const m=pick(r,6,13),x=pick(r,70,200),n=x%m;return build(`What is left when ${x} is divided by ${m}?`,n,shuffle([...Array(m).keys()],r),r);},
  r=>{const from=pick(r,9,20)*60+pick(r,1,12)*5,add=pick(r,13,28)*5,n=from+add;
    return build(`What time is it ${add} minutes after ${clock(from)}?`,n,[n+10,n-10,n+60,n-60,n+5,n-5],r,clock);},
];
const make=(rand=Math.random,kind=pick(rand,0,KINDS.length))=>KINDS[kind](rand);
const open=new Map();
const shown=(id,s)=>({id,ask:s.puzzle.ask,choices:s.puzzle.choices,step:s.right+1,of:s.of});
// `about` ties a solved puzzle to one screen, so it can't pay for another.
function begin(about,of=2,now=Date.now()){
  for(const [id,s] of open)if(now>s.until||s.about===about)open.delete(id);
  const id=crypto.randomUUID(),s={about,of,right:0,puzzle:make(),until:now+LIFE_MS,ready:0};
  open.set(id,s);
  return shown(id,s);
}
// A wrong answer starts over after a short wait, so guessing is slower than solving.
function answer(id,choice,now=Date.now()){
  const s=open.get(id);
  if(!s||now>s.until)return {expired:true};
  if(now<s.ready)return {wait:s.ready-now,...shown(id,s)};
  const right=choice===s.puzzle.answer;
  s.right=right?s.right+1:0;
  if(right&&s.right>=s.of){open.delete(id);return {right,done:true,about:s.about};}
  s.puzzle=make();
  if(!right)s.ready=now+WAIT_MS;
  return {right,wait:right?0:WAIT_MS,...shown(id,s)};
}
module.exports={make,begin,answer,KINDS:KINDS.length,WAIT_MS,_peek:id=>open.get(id)?.puzzle.answer};
