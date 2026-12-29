const test=require('node:test'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const s=require('../electron/services/repo-study.cjs');
const f=(...p)=>p.map(x=>Array.isArray(x)?{path:x[0],size:x[1]}:{path:x,size:3000});
const covers=(r)=>{let at=0;for(const p of r.parts){assert.equal(p.from,at);assert.ok(p.to>=p.from);at=p.to+1;}assert.equal(at,r.text.split('\n').length);};

test('the route reads a Spring project from the outside in',()=>{
  const b='src/main/java/com/x/shop/';
  const r=s.route(f('README.md','pom.xml',b+'ShopApplication.java',b+'controller/OrderController.java',b+'service/OrderService.java',b+'repository/OrderRepository.java',b+'entity/Order.java','src/test/java/com/x/OrderTest.java','mvnw'));
  assert.deepEqual(r.slice(0,3).map(x=>x.path),['README.md','pom.xml',b+'ShopApplication.java']);
  const order=['OrderController','OrderService','OrderRepository'].map(n=>r.findIndex(x=>x.path.includes(n)));
  assert.ok(order.every(i=>i>2)&&order[0]<order[1]&&order[1]<order[2]);
  assert.ok(!r.some(x=>/test|mvnw/i.test(x.path)));
});
test('whole words decide what a file is for, not letters inside them',()=>{
  const why=Object.fromEntries(s.route(f('app/RoutineAlarmScheduler.kt','electron/obsidian/review.cjs','src/widget-store.js','src/order/OrderController.java')).map(x=>[x.path.split('/').pop(),x.why]));
  assert.match(why['RoutineAlarmScheduler.kt'],/set times/);assert.match(why['OrderController.java'],/requests/);assert.match(why['widget-store.js'],/stored/);
  assert.equal(why['review.cjs'],'One of the larger files');
});
test('machine learning projects and notebooks get a route too',()=>{
  const r=s.route(f('README.md','requirements.txt','train.py','src/dataset.py','src/unet.py','src/losses.py','src/evaluate.py','node_modules/a/index.js','package-lock.json')).map(x=>x.path);
  for(const p of ['src/dataset.py','src/unet.py','src/evaluate.py'])assert.ok(r.includes(p),p);
  assert.ok(r.indexOf('src/dataset.py')<r.indexOf('src/unet.py'));
  assert.deepEqual(s.route(f(['analysis.ipynb',90000],['data.csv',900])).map(x=>x.path),['analysis.ipynb']);
  assert.deepEqual(s.route([]),[]);
});
test('sections cover every line once, in many languages',()=>{
  const body=n=>Array.from({length:n},(_,i)=>'    x = '+i).join('\n');
  const py=s.sections('a.py',`import os\nimport sys\nA = 1\nB = 2\nC = 3\nD = 4\nE = 5\n\n@cache\ndef load(p):\n${body(12)}\n\nclass Net:\n    def __init__(self):\n${body(40).replace(/^/gm,'    ')}\n    def forward(self, x):\n${body(40).replace(/^/gm,'    ')}\n`);
  covers(py);assert.deepEqual(py.parts.map(p=>p.title),['Imports and setup','load','Net: __init__','Net: forward']);
  assert.equal(py.text.split('\n')[py.parts[1].from],'@cache');
  const js=s.sections('a.tsx',`import a from 'a';\n${'// x\n'.repeat(8)}export default function App() {\n${'  a();\n'.repeat(9)}}\nconst go = async (x) => {\n${'  a();\n'.repeat(9)}};\n`);
  covers(js);assert.ok(js.parts.some(p=>p.title.includes('App'))&&js.parts.some(p=>p.title.includes('go')));
  const java=s.sections('A.java',`package a;\n\npublic class A {\n    private int x;\n${['one','two'].map(n=>`    @Get\n    public List<String> ${n}(int a) {\n${'        if (a > 1) { b(); }\n'.repeat(34)}    }\n`).join('')}}\n`);
  covers(java);assert.ok(java.parts.some(p=>p.title.endsWith('one'))&&java.parts.some(p=>p.title.endsWith('two')));assert.ok(!java.parts.some(p=>/\bif\b/.test(p.title)));
  const cpp=s.sections('a.cpp',`#include <vector>\n${'// c\n'.repeat(8)}int add(int a, int b) {\n${'  a++;\n'.repeat(9)}}\nvoid Tree::update(int i) {\n${'  i++;\n'.repeat(9)}}\n`);
  covers(cpp);assert.ok(cpp.parts.some(p=>p.title.includes('Tree::update')));
  for(const [p,t] of [['a.rs',`use x;\nfn main() {\n${'  a();\n'.repeat(9)}}\nimpl Foo {\n${'  a();\n'.repeat(9)}}`],['x.yaml','a: 1\n'.repeat(200)],['README.md','# Hi\ntext\n```\n# not a heading\n```\n## Use\n'+'t\n'.repeat(20)],['e.py',''],['long.py','x = 1\n'.repeat(500)]])covers(s.sections(p,t));
});
test('a notebook becomes readable code',()=>{
  const nb=s.sections('n.ipynb',JSON.stringify({cells:[{cell_type:'markdown',source:['# Load data\n','why']},{cell_type:'code',source:'import a\nb=1'},{cell_type:'markdown',source:'## Train'},{cell_type:'code',source:['fit()']}]}));
  covers(nb);assert.deepEqual(nb.parts.map(p=>p.title),['Load data','Train']);assert.match(nb.text,/# why\n\nimport a/);
  covers(s.sections('bad.ipynb','{oops'));
});
test('progress, notes and explanations survive',()=>{
  const d=new DatabaseSync(':memory:'),repo={full_name:'a/b',name:'b'},files=f('README.md','main.py');
  let o=s.open(d,repo,files);assert.equal(o.path,'README.md');assert.deepEqual(s.list(d),[]);
  s.mark(d,{fullName:'a/b',path:'README.md',part:0,total:2,title:'Intro',done:true});
  s.mark(d,{fullName:'a/b',path:'README.md',part:0,note:'mine',explanation:'text'});
  s.place(d,{repo,route:o.route,path:'main.py',part:1});
  o=s.open(d,{full_name:'A/B'},files);assert.equal(o.path,'main.py');assert.equal(o.part,1);assert.deepEqual(o.done['README.md'],{done:1,total:2});
  assert.deepEqual(s.saved(d,'a/b','README.md').map(r=>[r.note,r.explanation,r.done]),[['mine','text',1]]);
  assert.equal(s.list(d)[0].files,0);s.mark(d,{fullName:'a/b',path:'README.md',part:1,done:true});assert.equal(s.list(d)[0].files,1);
  assert.equal(s.open(d,repo,f('README.md')).path,'README.md');
  s.remove(d,'a/b');assert.deepEqual(s.list(d),[]);
});
test('similar projects need a shared subject, not only a language',()=>{
  const me={full_name:'me/rag',name:'PdfRag',description:'A RAG chatbot over PDF files using FAISS',language:'Python',topics:'["rag","faiss","python"]'};
  assert.ok(s.queries(me)[0].includes('topic:rag'));assert.ok(s.queries(me).every(q=>!q.includes('topic:python')));
  const r=s.rank(me,[{full_name:'x/flask',name:'flask',description:'web app',language:'Python',topics:['python'],stars:9e4},{full_name:'x/chat',name:'chat-pdf',description:'chat with pdf',language:'Python',topics:['rag','faiss'],stars:200,size:900},{full_name:'ME/RAG',name:'rag',topics:['rag']},{full_name:'x/chat',name:'chat-pdf',topics:['rag']},{full_name:'x/awesome-rag',name:'awesome-rag',topics:['rag'],stars:1e5}]);
  assert.deepEqual(r.map(x=>x.full_name),['x/chat']);assert.ok(r[0].shared.includes('faiss'));assert.equal(r[0].reads,'Small');
  assert.deepEqual(s.queries({name:'app',description:''}),[]);
  const hera={full_name:'me/hera',name:'hera',readme:s.opening('# HERA-Net\n![x](y)\nBrain tumour segmentation on BraTS 2021 scans with a hybrid encoder.')};
  assert.match(s.queries(hera)[0],/hera|brain/);assert.deepEqual(s.rank({full_name:'me/hera',name:'hera'},[{full_name:'p/hera',name:'hera',description:'rest api'}]),[]);
  assert.ok(s.rank(hera,[{full_name:'a/seg',name:'brats-segmentation',description:'brain tumour segmentation'}])[0].shared.includes('segmentation'));
});
test('a studied project can be hidden, and comes back when it is read again',()=>{
  const d=new DatabaseSync(':memory:'),repo={full_name:'a/b',name:'b'},stops=[{path:'main.go',why:'x'}];
  s.place(d,{repo,route:stops,path:'main.go',part:0});
  assert.equal(s.list(d)[0].finished,false);
  s.mark(d,{fullName:'a/b',path:'main.go',part:0,total:1,title:'x',done:true,note:'keep'});assert.equal(s.list(d)[0].finished,true);
  s.hide(d,'a/b');assert.deepEqual(s.list(d),[]);assert.equal(s.saved(d,'a/b','main.go')[0].note,'keep');
  s.place(d,{repo,route:stops,path:'main.go',part:0});assert.equal(s.list(d).length,1);
});
