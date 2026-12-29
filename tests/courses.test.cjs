const test=require('node:test'),assert=require('node:assert/strict'),zlib=require('node:zlib');
const parse=require('../electron/services/course-parse.cjs'),quiz=require('../electron/services/course-quiz.cjs'),files=require('../electron/services/course-files.cjs');
const {DatabaseSync}=require('node:sqlite');

const SYLLABUS=`Course   Course   Course   L   T   P   C
21XYZ101T   OPERATING SYSTEMS   C   PROFESSIONAL CORE
Unit-1 - Processes   9 Hour
Process states - Threads - CPU scheduling (FCFS, SJF) - Round robin.
Unit-2 – Top-Down Memory   9 Hour
Paging, Segmentation, Virtual memory.
Learning Resources
1. A book - 3rd edition
Course Code   21XYZ102J   Course Name   3D GRAPHICS
Unit 1 - 3D Transformations   9 Hours
Translation - Rotation - Scaling
Unit 2 - Shading
Flat shading - Phong shading
B.Tech regulations`;
const PLAN=`COURSE PLAN
21XYZ101T - OPERATING SYSTEMS
JULY - DECEMBER 2026
Revision History:
01.07.2026   1.0   Exam cell
1.0 General Details
Course Code: 21XYZ101T
5.0 Assessment
Components   Marks   Portal Mark
CT1   10   24-9-2026
6.0 Test Schedule
1   18-08-2026   Cycle Test-1   Unit 1 and 2   100 minutes
CT 2   12.10.2026   Written   Physical   28.10.2026
Quiz   (22nd October, 2026 - Tentative)
9.0 Session Plan
UNIT-1
1   Process states   1   PPT, BB   Quiz
2   Threads and   1   PPT, BB   Illustration using example
kernel threads
3   Round robin   1   PPT, BB   Quiz`;

test('a whole-semester syllabus splits into courses, units and topics',()=>{
  const {courses}=parse.parse(SYLLABUS);
assert.deepEqual(courses.map(c=>[c.code,c.name,c.units.map(u=>u.title)]),[['21XYZ101T','Operating Systems',['Processes','Top-Down Memory']],['21XYZ102J','3D Graphics',['3D Transformations','Shading']]]);
  assert.deepEqual(courses[0].units[0].topics,['Process states','Threads','CPU scheduling (FCFS, SJF)','Round robin']);
  assert.deepEqual(courses[0].units[1].topics,['Paging','Segmentation','Virtual memory']);
});
test('a course plan gives its code, rows as topics, and test dates only',()=>{
  const {courses}=parse.parse(PLAN);
  assert.equal(courses[0].code,'21XYZ101T');
  assert.deepEqual(courses[0].units[0].topics,['Process states','Threads and kernel threads','Round robin']);
  assert.deepEqual(parse.dates(PLAN).map(d=>[d.date,d.title]),[['2026-08-18','Cycle test 1'],['2026-10-12','CT 2'],['2026-10-22','Quiz']]);
  assert.deepEqual(['Unit 1 and 2','Unit 3,4 and 5','Units 2-4','CT 12-10-2026',''].map(parse.portion),[[1,2],[3,4,5],[2,3,4],[],[]]);
});
test('impossible dates are ignored',()=>assert.deepEqual(parse.dates('Exam 31-02-2027\nExam 45.13.2026\nExam 5 May 2027').map(d=>d.date),['2027-05-05']));

function zip(entries){
  const parts=[],central=[];let at=0;
  for(const [name,body] of Object.entries(entries)){
    const n=Buffer.from(name),data=zlib.deflateRawSync(Buffer.from(body)),l=Buffer.alloc(30),c=Buffer.alloc(46);
    l.writeUInt32LE(0x04034b50,0);l.writeUInt16LE(8,8);l.writeUInt32LE(data.length,18);l.writeUInt16LE(n.length,26);
    c.writeUInt32LE(0x02014b50,0);c.writeUInt16LE(8,10);c.writeUInt32LE(data.length,20);c.writeUInt16LE(n.length,28);c.writeUInt32LE(at,42);
    parts.push(l,n,data);central.push(c,n);at+=30+n.length+data.length;
  }
  const dir=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(Object.keys(entries).length,10);end.writeUInt32LE(at,16);
  return Buffer.concat([...parts,dir,end]);
}
test('Word, PowerPoint and Excel text comes out in order',()=>{
  assert.equal(files.docxText(zip({'word/document.xml':'<w:p><w:t>A &amp; B</w:t></w:p><w:tr><w:tc><w:p><w:t>1</w:t></w:p></w:tc><w:tc><w:p><w:t>Paging</w:t></w:p></w:tc></w:tr>'})).replace(/ {2,}/g,'|').trim(),'A & B\n1|Paging|');
  assert.equal(files.pptxText(zip({'ppt/slides/slide10.xml':'<a:p>ten</a:p>','ppt/slides/slide2.xml':'<a:p>two</a:p>'})).replace(/\s+/g,' ').trim(),'two ten');
  assert.equal(files.xlsxText(zip({'xl/sharedStrings.xml':'<si><t>CT 1</t></si>','xl/worksheets/sheet1.xml':'<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>50</v></c></row>'})),'CT 1   50');
  assert.throws(()=>files.docxText(Buffer.alloc(40)),/damaged/);
});
test('pieces on one line keep their columns apart',()=>assert.equal(files.layout([{text:'B',x:100,y:1,w:5,h:10},{text:'A',x:0,y:0,w:5,h:10},{text:'next',x:0,y:20,w:20,h:10}]),'A   B\nnext'));

function base(){
  const raw=new DatabaseSync(':memory:');raw.exec('CREATE TABLE tasks(id INTEGER PRIMARY KEY,title TEXT)');
  return {exec:s=>raw.exec(s),prepare:s=>raw.prepare(s),transaction:f=>()=>{raw.exec('BEGIN');try{const v=f();raw.exec('COMMIT');return v;}catch(e){raw.exec('ROLLBACK');throw e;}}};
}
test('saving a plan keeps the syllabus topics and adds each date once',()=>{
  const d=base(),added=[],task=t=>{added.push(t);d.prepare('INSERT INTO tasks(title) VALUES(?)').run(t.title);return added.length;};
  quiz.save(d,{courses:parse.parse(SYLLABUS).courses},task);
  const plan=parse.parse(PLAN),dates=[{code:'21XYZ101T',title:'Cycle test 1',date:'2026-08-18',units:[1,2]}];
  quiz.save(d,{courses:plan.courses,dates},task);quiz.save(d,{dates},task);
  assert.deepEqual(added.map(t=>[t.title,t.date]),[['Cycle test 1: Operating Systems','2026-08-18']]);
  const [os]=quiz.list(d,'2026-08-01');
  assert.equal(os.units[0].topics.length,4);assert.deepEqual(os.next.units,[1,2]);
  assert.equal(quiz.list(d,'2026-09-01')[0].next,null);
  assert.match(quiz.context(d,'2026-08-01'),/Unit 1 Processes[\s\S]*2026-08-18 Cycle test 1 \(units 1, 2\)/);
});
test('a question is kept only when the blind answer agrees, and wrong ones come back first',async()=>{
  const d=base();quiz.save(d,{courses:parse.parse(SYLLABUS).courses});
  let n=0,honest=true;
  const chat=async o=>{
    if(o.schema.properties.question)return {ok:true,content:JSON.stringify({question:'What does paging number '+(++n)+' avoid?',working:'Frames are fixed.',correct_option:'External waste',wrong_options:['Internal waste','Page faults','Swapping']})};
    const letter=/([A-D])\. External waste/.exec(o.user)[1];
    return {ok:true,content:JSON.stringify({reason:'',answer:honest?letter:letter==='A'?'B':'A'})};
  };
  assert.equal((await quiz.write(d,{code:'21XYZ101T',unit:2,chat})).kept,1);
  honest=false;assert.equal((await quiz.write(d,{code:'21XYZ101T',unit:2,chat})).reason,'disagree');honest=true;
  await quiz.write(d,{code:'21XYZ101T',unit:2,chat});
  const ask=()=>quiz.next(d,{code:'21XYZ101T',units:[2]}),[a,b]=ask();
  assert.equal(a.options[a.answer],'External waste');assert.equal(ask().length,2);
  quiz.answered(d,a.id,true);quiz.answered(d,b.id,false);
  assert.deepEqual(ask().map(q=>q.id),[b.id,a.id]);
  assert.equal(quiz.list(d,'2026-01-01')[0].units[1].known,1);
  assert.ok(quiz.drop(d,a.id));assert.ok(quiz.remove(d,'21XYZ101T'));assert.equal(quiz.list(d,'2026-01-01').length,1);
});
test('questions that give themselves away or lean on letters are refused',async()=>{
  const d=base();quiz.save(d,{courses:parse.parse(SYLLABUS).courses});
  for(const bad of [{correct_option:'A',wrong_options:['x one','x two','x three']},{correct_option:'Same',wrong_options:['same','b','c']},{correct_option:'A very long and complete explanation of everything here',wrong_options:['No','Yes','Maybe']},{correct_option:'All of the above',wrong_options:['a1','b1','c1']}]){
    const chat=async()=>({ok:true,content:JSON.stringify({question:'Which of these is right here?',working:'',...bad})});
    assert.equal((await quiz.write(d,{code:'21XYZ101T',unit:1,chat})).reason,'shape');
  }
});

/* The folder and what the Assistant is told */
const folder=require('../electron/services/course-folder.cjs'),ask=require('../electron/services/course-context.cjs');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
test('a folder lists course files first, skips the rest, and knows what is new',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'adret-courses-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  for(const f of ['ticket.pdf','OS/unit 2.pdf','syllabus.docx','photo.png','~$syllabus.docx','node_modules/course.txt','.git/plan.txt']){fs.mkdirSync(path.dirname(path.join(root,f)),{recursive:true});fs.writeFileSync(path.join(root,f),f);}
  const files=folder.scan(root);
  assert.deepEqual(files.map(f=>f.rel.replaceAll('\\','/')).sort(),['OS/unit 2.pdf','syllabus.docx','ticket.pdf']);
  assert.equal(files.at(-1).rel,'ticket.pdf');
  const seen=Object.fromEntries(files.map(f=>[f.rel,f.mark]));
  assert.equal(folder.fresh(files,seen).length,0);
  fs.writeFileSync(path.join(root,'syllabus.docx'),'a body that is longer');
  assert.deepEqual(folder.fresh(folder.scan(root),seen).map(f=>f.rel),['syllabus.docx']);
});
test('a loose file finds its course by code, folder, initials or topics',()=>{
  const courses=parse.parse(SYLLABUS).courses,[a,b]=courses.map(c=>c.code);
  assert.equal(folder.belongs('21XYZ102J ppt.pptx','',courses),b);
  assert.equal(folder.belongs('OS/week 3.pdf','',courses),a);
  assert.equal(folder.belongs('Operating Systems notes.pdf','',courses),a);
  assert.equal(folder.belongs('scan 4.pdf','We cover process states, then threads. Round robin and virtual memory follow. Paging is next.',courses),a);
  assert.equal(folder.belongs('receipt.pdf','Paid in full. Threads of cotton.',courses),'');
});
test('questions about dates and units are answered from saved rows, the rest is left to the model',()=>{
  const d=base();quiz.save(d,{courses:parse.parse(SYLLABUS).courses,dates:[{code:'21XYZ101T',title:'Cycle test 1',date:'2026-08-18',units:[1,2]},{code:'21XYZ102J',title:'Quiz',date:'2026-08-10',units:[]}]});
  const today='2026-08-08',say=m=>ask.answer(d,m,today);
  assert.match(say('when is my next test?'),/^- \*\*3D Graphics: Quiz\*\* Mon, 10 Aug 2026, in 2 days$/i);
  assert.match(say('When is the OS exam'),/Operating Systems: Cycle test 1.*units 1, 2/);
  assert.doesNotMatch(say('When is the OS exam'),/Graphics/i);
  assert.match(say('what is in unit 2 of operating systems?'),/Unit 2: Top-Down Memory[\s\S]*Paging/);
  assert.match(say('show my courses'),/21XYZ101T, 2 units/);
  for(const m of ['explain unit 2 of operating systems','why is paging used','what should I study for the OS test','when should I sleep'])assert.equal(say(m),null,m);
  assert.match(ask.lines(d,'how does virtual memory work',today).join('\n'),/Operating Systems[\s\S]*Unit 2/);
  assert.deepEqual(ask.lines(d,'write a birthday message',today),[]);
  assert.match(ask.lines(d,'explain paging for my OS exam',today,()=>'Paging splits memory into frames of equal size.').join('\n'),/frames of equal size/);
});
test('codes in other papers are not courses, and a department syllabus ticks only the user’s own',()=>{
  const known=parse.parse(SYLLABUS).courses,ticket={rel:'ticket.pdf',code:'PNR1234',dates:[{date:'2027-01-01'}],courses:[]};
  assert.deepEqual(folder.settle({...ticket},'Boarding pass seat 12 PNR1234',known),{...ticket,code:'',dates:[]});
  assert.equal(folder.settle({...ticket,code:'21ABC100T'},'Course plan 21ABC100T unit 1',known).code,'21ABC100T');
  const many=[{courses:Array.from({length:12},(_,i)=>({code:'21ZZZ'+(100+i)+'T',name:i===3?'Compiler Design':'Subject '+i,units:[]}))}];
  folder.mine(many,[],[{code:'',name:'Compiler Design'},{code:'21ZZZ105T',name:'x'}]);
  assert.deepEqual(many[0].courses.map(c=>c.mine).flatMap((m,i)=>m?[i]:[]),[3,5]);
});
