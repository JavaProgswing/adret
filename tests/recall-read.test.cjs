const test=require('node:test'),assert=require('node:assert/strict');
const {look,slug,chapters,evidence,pickUp,outline,says,grounded}=require('../electron/services/recall-read.cjs');
const line=(t,x,y,h)=>{let at=x;return t.split(' ').map(w=>{const b={t:w,x:at,y,w:w.length*h*.5,h};at+=b.w+h*.3;return b;});};
const page=(url,title,...rest)=>({h:1080,app:'brave.exe',title,at:'2027-01-04T10:00:00Z',lines:[line('Mail Music Course',60,8,12),line(url,240,48,14),...rest]});

test('the address names the page when the title only names the course',()=>{
  const l=look(page('learn.example.org/courses/deep/lesson/x7k2p/residual-networks','Deep Learning - Example - Brave',line('Residual Networks',300,200,34),line('Identity mappings make very deep nets easier to train than plain ones',300,300,15),line('Plain text in the usual size for this page',300,330,15)));
  assert.equal(l.name,'Residual Networks');assert.equal(l.site,'learn.example.org');
  assert.deepEqual(l.heads,['Residual Networks']);assert.equal(l.text.length,2);
});
test('a title that already says it is kept, tabs and the bar are not text',()=>{
  const l=look(page('www.youtube.com/watch?v=abcdefg','Gradient descent, step by step - YouTube - Brave',line('Gradient descent, step by step',80,700,22)));
  assert.equal(l.name,'Gradient descent, step by step - YouTube');assert.equal(l.site,'youtube.com');
  assert.ok(!JSON.stringify([l.heads,l.text]).includes('Mail Music'));
});
test('a chat is called by its app, not by its first question',()=>{
  assert.equal(look(page('chatgpt.com/c/68f1-aa22','Explain sorting - Brave',line('1. Build the convolution block',300,200,26))).name,'ChatGPT');
  assert.equal(look({app:'claude.exe',title:'Old question - Claude',at:''}).name,'Claude');
});
test('only readable parts of an address count',()=>{
  assert.equal(slug('/c/68f1aa22-9b1c-4a7e'),'');assert.equal(slug('/problems/two-sum/description/'),'two sum');
  assert.equal(slug('/watch?v=a-b'),'');assert.equal(slug('/week-2/residual_networks.html'),'residual networks');
});
test('a feed keeps its name and none of its words, the timer on screen is not text',()=>{
  const l=look({h:1080,app:'brave.exe',title:'(2) Instagram - Brave',at:'',lines:[line('A friend sent you something nobody should read',300,300,15)]});
  assert.deepEqual([l.name,l.feed,l.heads,l.text],['Instagram',true,[],[]]);
  const t=look({h:1080,app:'code.exe',title:'solution.py - practice - Visual Studio Code',at:'',task:'Study graphs today',lines:[line('Study graphs today 24:31',900,300,40),line('class Solution',300,300,15)]});
  assert.equal(look({app:'spotify.exe',title:'Song',at:'',lines:[line('Your top mixes',300,300,40)]}).name,'Spotify');
  assert.equal(look({app:'chrome.exe',title:'capture-of-one-long-page_about_graphs-2027.pdf - Google Chrome',at:''}).name,'capture of one long page about graphs 2027');
  assert.equal(t.name,'solution.py - practice');assert.deepEqual(t.heads,[]);assert.equal(t.feed,undefined);
});
test('looks at one page become one chapter, and the last page is never dropped',()=>{
  const at=m=>new Date(Date.UTC(2027,0,4,10,m)).toISOString(),l=(m,name,site='a.org')=>({at:at(m),app:'brave',site,name,heads:[name+' heading'],text:[]});
  const c=chapters([l(0,'One'),l(1,'One'),l(2,'Two'),l(3,'ChatGPT','chatgpt.com')]);
  assert.deepEqual(c.map(x=>[x.name,x.to]),[['One',at(1)],['Two',at(2)],['ChatGPT',at(3)]]);assert.equal(c[0].heads.length,1);
  assert.deepEqual(pickUp(c),{name:'Two',site:'a.org',app:'brave'});
  assert.equal(pickUp([...c,{app:'brave',name:'Instagram',feed:true}]).name,'Two');assert.equal(pickUp([]),null);
  assert.equal(outline(c),'You were on One and Two.');assert.equal(outline([]),'');assert.equal(says(c),true);assert.equal(says([{heads:['a'],text:[]}]),false);
  const many=chapters(Array.from({length:30},(_,i)=>l(i,'P'+i)),6);assert.equal(many.length,6);assert.equal(many.at(-1).name,'P29');
  assert.match(evidence(c),/^\d\d:\d\d One \(a\.org\) \| One heading\n/);assert.ok(evidence(many,400).length<1200);
});
test('a sentence about something never seen is dropped, and so is judging',()=>{
  const seen='10:00 Residual Networks (learn.example.org) | Identity block in Keras | ChatGPT';
  assert.equal(grounded('You read about residual networks and wrote the identity block in Keras. Then you watched a K-means video on Coursera. You drifted from your goal.',seen),
    'You read about residual networks and wrote the identity block in Keras.');
  assert.equal(grounded('You asked ChatGPT about the block. VERDICT: drifted — why · next: stop',seen),'You asked ChatGPT about the block.');
  assert.equal(grounded('You used ResNet50 weights.',seen),'');
  assert.equal(grounded('You opened "first_steps.ipynb" and wrote code in it.',seen),'');
  assert.equal(grounded('You used version 2.5 of the Keras block.',seen),'You used version 2.5 of the Keras block.');
});
