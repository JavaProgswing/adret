import test from 'node:test';
import assert from 'node:assert/strict';
import {sprintQuestion,baseQuestion,encodingQuestion,sameAnswer} from '../src/lib/drills.mjs';

const evaluate=text=>{const js=text.replace(/−/g,'-').replace(/×/g,'*').replace(/÷/g,'/').replace(/ mod /g,'%').replace(/(\d+)²/,'$1**2');assert.match(js,/^[\d\s()+\-*/%.]+$/);return Function('return '+js)();};

test('sprint questions have whole answers that match their text',()=>{
  for(const level of [1,2,3])for(let i=0;i<300;i++){
    const q=sprintQuestion(level);
    assert.equal(evaluate(q.text),Number(q.answer),q.text);
    assert.match(q.answer,/^\d+$/);
  }
});
test('base questions convert both ways and forgive case and leading zeros',()=>{
  const base={bin:2,dec:10,hex:16};
  for(const level of [1,2,3])for(let i=0;i<300;i++){
    const q=baseQuestion(level);
    assert.notEqual(q.from,q.to);
    assert.equal(parseInt(q.text,base[q.from]),parseInt(q.answer,base[q.to]));
    if(level<3)assert.ok(q.from!=='hex'&&q.to!=='hex');
  }
  assert.ok(sameAnswer('00ff','FF'));assert.ok(sameAnswer('0','0'));assert.ok(!sameAnswer('','0'));assert.ok(!sameAnswer('1','10'));
});
test('encoding answers match what the platform says',()=>{
  const say={'ASCII code, in decimal':q=>q.text.charCodeAt(0),'Which ASCII character?':q=>String.fromCharCode(+q.text),'How many bytes in UTF-8?':q=>Buffer.byteLength(q.text),
    'Hex bytes to text':q=>Buffer.from(q.text.replace(/ /g,''),'hex').toString(),'8-bit two’s complement, in binary':q=>(256-Number(q.text.slice(1))).toString(2),'Signed 8-bit value':q=>Buffer.from([parseInt(q.text,2)]).readInt8(0),
    'Characters in Base64, with padding':q=>Buffer.alloc(parseInt(q.text)).toString('base64').length,'Hamming distance':q=>{const [a,b]=q.text.split('\n');return [...a].filter((x,i)=>x!==b[i]).length;},
    'Answer in hex':q=>{const [a,b]=q.text.split(' XOR ').map(x=>parseInt(x,16));return (a^b).toString(16).toUpperCase().padStart(2,'0');},'Percent-encoded in a URL':q=>'%'+Buffer.from(q.text==='space'?' ':q.text).toString('hex').toUpperCase()};
  const seen=new Set();
  for(const level of [1,2,3])for(let i=0;i<400;i++){const q=encodingQuestion(level);seen.add(q.hint);assert.equal(q.answer,String(say[q.hint](q)),q.hint+' '+q.text);assert.ok(sameAnswer(q.answer,q.answer,q.exact));}
  assert.equal(seen.size,Object.keys(say).length);
  assert.ok(sameAnswer('−45','-45'));assert.ok(!sameAnswer('hi','Hi',true));
});
