// Sums, percentages, number bases and subnets have one right answer, and a small
// model gets them wrong. These are worked out here. Anything else returns null.
const {solve}=require('./lens/exact.cjs');
const group=n=>Number.isInteger(n)?n.toLocaleString('en-US'):String(+n.toFixed(6));
const ip=n=>[24,16,8,0].map(k=>(n>>>k)&255).join('.');
function subnet(text){
  const m=/\b(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\s*\/\s*(\d{1,2})\b/.exec(text);if(!m)return null;
  const parts=m.slice(1,5).map(Number),bits=+m[5];if(parts.some(p=>p>255)||bits>32)return null;
  const at=((parts[0]<<24)|(parts[1]<<16)|(parts[2]<<8)|parts[3])>>>0,mask=bits?(~0<<(32-bits))>>>0:0,net=(at&mask)>>>0,last=(net|~mask)>>>0,hosts=bits>30?2**(32-bits):2**(32-bits)-2;
  return ['**'+ip(net)+'/'+bits+'** is the network of '+parts.join('.')+'.','- Mask: '+ip(mask),bits<31?'- Broadcast: '+ip(last)+'\n- Hosts: '+ip(net+1)+' to '+ip(last-1)+', '+group(hosts)+' in all':'- Addresses: '+group(hosts)].join('\n\n').replace('\n\n- B','\n- B');
}
const BASES={binary:2,octal:8,decimal:10,hex:16,hexadecimal:16};
function base(text){
  const m=/\b(?:0[xb])?([\da-f]+)\b\s*(?:\(?(?:in |from )?(binary|octal|decimal|hex(?:adecimal)?)\)?\s*)?(?:to|in|into|as)\s*(binary|octal|decimal|hex(?:adecimal)?)\b/i.exec(text);if(!m)return null;
  const from=/\b0x/i.test(text)?16:/\b0b/i.test(text)?2:BASES[(m[2]||'decimal').toLowerCase()],to=BASES[m[3].toLowerCase()],digits='0123456789abcdef'.slice(0,from);
  if([...m[1].toLowerCase()].some(c=>!digits.includes(c)))return null;
  const n=parseInt(m[1],from);return Number.isSafeInteger(n)?'**'+n.toString(to).toUpperCase()+'** in '+m[3].toLowerCase()+'.':null;
}
function answer(message){
  const text=String(message).trim().replace(/[?=.\s]+$/,'');if(text.length>160||!/\d/.test(text))return null;
  if(/\b(?:subnet|network|broadcast|host|mask|cidr|address|range)/i.test(text)){const r=subnet(text);if(r)return r;}
  const b=base(text);if(b)return b;
  // Only symbols, or asked for in words. "28-12-2026" is a date and "3/4" may be a score.
  const bare=/^[\d.,+\-*/^()%×÷ ]+$/.test(text)&&/[+*^%×÷(]/.test(text.slice(1));
  try{const r=solve(text.replace(/^(?:calculate|compute|work out|evaluate|how much is|whats)\s+/i,'what is ')+(bare?' =':''),[],{loose:bare});if(r?.text)return '**'+r.text+'**';}catch{/* the model answers */}
  return null;
}
module.exports={answer,subnet};
