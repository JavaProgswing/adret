const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const root=path.join(__dirname,'..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
require('../electron/limits/summit.js');
test('the phone and the desktop show the same quotes',()=>{
  const quotes=JSON.parse(read('electron/limits/quotes.json'));
  assert.deepEqual(JSON.parse(read('mobile_android/app/src/main/assets/quotes.json')),quotes);
  assert(quotes.length>=10);
  for(const q of quotes)assert(q.length===2&&q[0].length>8&&q[0].length<110&&q[1].length>2,q[0]);
});
test('a quote never repeats straight away',()=>{
  const list=[['One','A'],['Two','B'],['Three','C']];let last='';
  for(let i=0;i<60;i++){const {text}=apexQuote(list);assert.notEqual(text,last);last=text;}
});
test('the mountain is drawn at any hour and for any progress',()=>{
  for(const hour of [0,6,12,18,22])for(const share of [-1,0,.4,1,7,NaN]){
    const svg=apexSummit({share,now:new Date(2026,11,27,hour)});
    assert.match(svg,/^\s*<svg/);assert.doesNotMatch(svg,/NaN|undefined/);
  }
});
test('suggestion cards read clearly in every colour',()=>{
  const css=read('src/styles/tasks.css'),kt=read('mobile_android/app/src/main/java/dev/yashasvi/apex/mobile/Scenery.kt');
  const rgb=(h,s,l)=>[0,8,4].map(n=>{const k=(n+h/30)%12;return l-s*Math.min(l,1-l)*Math.max(-1,Math.min(k-3,9-k,1));});
  const lum=c=>c.map(x=>x<=.03928?x/12.92:((x+.055)/1.055)**2.4).reduce((n,x,i)=>n+x*[.2126,.7152,.0722][i],0);
  const ratio=(a,b)=>{const [x,y]=[lum(a),lum(b)].sort((m,n)=>n-m);return (x+.05)/(y+.05);};
  const rules=[css.match(/^\.app \.suggestion\{[^]*?\}/m)[0]+css.match(/--card:hsl[^}]*/)[0],css.match(/\[data-theme=light\] \.app \.suggestion\{[^}]*/)[0]];
  rules.forEach((rule,light)=>{
    const color=(name,h)=>{const m=rule.match(new RegExp(name+':hsl\\(var\\(--h,220\\) (\\d+)% (\\d+)%\\)'));return m?rgb(h,m[1]/100,m[2]/100):[1,1,1];};
    for(let h=0;h<360;h++)for(const [a,b] of [['--ink','--card'],['--soft','--card'],['--button-label','--button'],['--button','--card']])
      assert(ratio(color(a,h),color(b,h))>=4.5,`${light?'light':'dark'} ${a} on ${b} at ${h}`);
  });
  // The phone uses the same steps.
  const steps=[...kt.match(/fun card\([^]*?\n\n/)[0].matchAll(/hsl\(hue, \.(\d+)f, \.(\d+)f\)/g)].map(m=>m[1]+'/'+m[2]);
  const own=[1,0].flatMap(i=>[...rules[i].match(/--card[^}]*/)[0].matchAll(/\) (\d+)% (\d+)%/g)].map(m=>m[1]+'/'+m[2]));
  assert.deepEqual(steps,own);
});
