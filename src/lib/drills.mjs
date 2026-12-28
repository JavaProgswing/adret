// Short mental drills. Everything here is plain logic; the page draws it.
const pick=(list,random)=>list[Math.floor(random()*list.length)];
const between=(low,high,random)=>low+Math.floor(random()*(high-low+1));

/* Sprint: as many sums as fit in a minute. */
export const SECONDS=60;
export function sprintQuestion(level,random=Math.random){
  const kind=pick(level===1?['+','-','+','-','×']:level===2?['+','-','×','÷']:['+','-','×','÷','%','²'],random);
  const top=[0,20,99,999][level];
  if(kind==='+'){const a=between(2,top,random),b=between(2,top,random);return {text:a+' + '+b,answer:String(a+b)};}
  if(kind==='-'){const a=between(4,top,random),b=between(2,a,random);return {text:a+' − '+b,answer:String(a-b)};}
  if(kind==='×'){const a=between(2,[0,9,12,25][level],random),b=between(2,[0,9,20,40][level],random);return {text:a+' × '+b,answer:String(a*b)};}
  if(kind==='÷'){const a=between(2,level===2?12:25,random),b=between(2,level===2?12:20,random);return {text:a*b+' ÷ '+a,answer:String(b)};}
  if(kind==='%'){const a=between(20,300,random),b=between(3,12,random);return {text:a+' mod '+b,answer:String(a%b)};}
  const a=between(11,35,random);return {text:a+'²',answer:String(a*a)};
}

/* Binary and hex. Levels widen from 4 to 8 bits, then add hex. */
export function baseQuestion(level,random=Math.random){
  const n=between(level===1?2:17,level===1?15:255,random),binary=n.toString(2),hex=n.toString(16).toUpperCase();
  const kinds=[['bin','dec'],['dec','bin'],...(level===3?[['hex','dec'],['dec','hex'],['bin','hex'],['hex','bin']]:[])];
  const [from,to]=pick(kinds,random),as={bin:binary,dec:String(n),hex};
  return {text:as[from],from,to,answer:as[to]};
}
export const BASE_NAMES={bin:'binary',dec:'decimal',hex:'hex'};
const plain=v=>String(v).trim().replace(/^[−–]/,'-').toUpperCase().replace(/^0+(?=.)/,'');
export const sameAnswer=(given,right,exact)=>exact?String(given).trim()===right:plain(given)===plain(right);

/* Encoding: how text and numbers sit in bytes. Answers are typed, so each has one spelling. */
const hex2=n=>n.toString(16).toUpperCase().padStart(2,'0'),bin8=n=>(n&255).toString(2).padStart(8,'0');
const WORDS=['Hi','Go','Ok','Cat','Key','Bit','Run','Log','Map','Net','Sum','Tag'];
const WIDE=[['A',1],['7',1],['~',1],['é',2],['ñ',2],['π',2],['Ж',2],['€',3],['अ',3],['你',3],['✓',3],['😀',4],['🚀',4]];
const ENCODING={
  1:[r=>{const c=pick('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789',r);return {text:c,hint:'ASCII code, in decimal',answer:String(c.charCodeAt(0))};},
    r=>{const c=pick('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz',r);return {text:String(c.charCodeAt(0)),hint:'Which ASCII character?',answer:c,exact:true};},
    r=>{const [c,n]=pick(WIDE,r);return {text:c,hint:'How many bytes in UTF-8?',answer:String(n)};}],
  2:[r=>{const w=pick(WORDS,r);return {text:[...w].map(c=>hex2(c.charCodeAt(0))).join(' '),hint:'Hex bytes to text',answer:w,exact:true};},
    r=>{const n=between(1,100,r);return {text:'−'+n,hint:'8-bit two’s complement, in binary',answer:bin8(-n)};},
    r=>{const n=between(1,100,r);return {text:bin8(-n),hint:'Signed 8-bit value',answer:'-'+n};}],
  3:[r=>{const n=between(1,30,r);return {text:n+(n===1?' byte':' bytes'),hint:'Characters in Base64, with padding',answer:String(4*Math.ceil(n/3))};},
    r=>{const a=between(1,255,r),b=between(1,255,r);return {text:bin8(a)+'\n'+bin8(b),hint:'Hamming distance',answer:String([...bin8(a^b)].filter(x=>x==='1').length)};},
    r=>{const a=between(16,255,r),b=between(16,255,r);return {text:hex2(a)+' XOR '+hex2(b),hint:'Answer in hex',answer:hex2(a^b)};},
    r=>{const c=pick('ABCDEFGHIJKLMNOPQRSTUVWXYZ .,!?/&=#',r);return {text:c===' '?'space':c,hint:'Percent-encoded in a URL',answer:'%'+hex2(c.charCodeAt(0))};}]};
export function encodingQuestion(level,random=Math.random){return pick(ENCODING[level],random)(random);}
