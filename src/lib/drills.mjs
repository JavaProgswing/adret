// Short mental drills. Everything here is plain logic; the page draws it.
const pick=(list,random)=>list[Math.floor(random()*list.length)];
const between=(low,high,random)=>low+Math.floor(random()*(high-low+1));
export function shuffle(list,random=Math.random){
  const out=[...list];
  for(let i=out.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[out[i],out[j]]=[out[j],out[i]];}
  return out;
}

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
export const sameAnswer=(given,right)=>String(given).trim().toUpperCase().replace(/^0+(?=.)/,'')===String(right).toUpperCase();

/* Number span: repeat a growing number, forwards or backwards. */
export function spanNumber(length,random=Math.random){
  const out=[];
  while(out.length<length){const d=Math.floor(random()*10);if(d!==out.at(-1)&&(out.length||d))out.push(d);}
  return out.join('');
}
export const spanAnswer=(number,backwards)=>backwards?[...number].reverse().join(''):number;
export const spanTime=length=>700+length*420;

/* Grid recall: remember which squares lit up. */
export function gridRound(level,random=Math.random){
  const size=level<4?3:level<8?4:5,count=Math.min(size*size-3,level+2);
  return {size,cells:shuffle(Array.from({length:size*size},(_,i)=>i),random).slice(0,count).sort((a,b)=>a-b),ms:900+count*130};
}

/* Make 24 with exact fractions, so 8 ÷ (3 − 8 ÷ 3) works. */
const gcd=(a,b)=>b?gcd(b,a%b):Math.abs(a);
const frac=(n,d)=>{const g=gcd(n,d)||1,s=d<0?-1:1;return {n:s*n/g,d:s*d/g};};
export const whole=n=>({n,d:1});
export const showFraction=f=>f.d===1?String(f.n).replace('-','−'):String(f.n).replace('-','−')+'/'+f.d;
export function combine(a,b,op){
  if(op==='+')return frac(a.n*b.d+b.n*a.d,a.d*b.d);
  if(op==='−')return frac(a.n*b.d-b.n*a.d,a.d*b.d);
  if(op==='×')return frac(a.n*b.n,a.d*b.d);
  return b.n===0?null:frac(a.n*b.d,a.d*b.n);
}
export function solve24(numbers,target=24){
  const walk=items=>{
    if(items.length===1)return items[0].value.n===target&&items[0].value.d===1?items[0].text:null;
    for(let i=0;i<items.length;i++)for(let j=0;j<items.length;j++){
      if(i===j)continue;
      const rest=items.filter((_,k)=>k!==i&&k!==j);
      for(const op of ['+','−','×','÷']){
        if((op==='+'||op==='×')&&i>j)continue;
        const value=combine(items[i].value,items[j].value,op);
        const found=value&&walk([...rest,{value,text:'('+items[i].text+' '+op+' '+items[j].text+')'}]);
        if(found)return found;
      }
    }
    return null;
  };
  const text=walk(numbers.map(n=>({value:whole(n),text:String(n)})));
  return text&&text.slice(1,-1);
}
export function make24(random=Math.random){
  for(let i=0;i<500;i++){
    const numbers=Array.from({length:4},()=>between(1,9,random));
    if(solve24(numbers))return numbers;
  }
  return [3,3,8,8];
}

/* Big O: read the code or the operation, pick its cost. */
const C={1:'O(1)',l:'O(log n)',r:'O(√n)',n:'O(n)',g:'O(n log n)',2:'O(n²)',3:'O(n³)',e:'O(2ⁿ)',f:'O(n!)',m:'O(n + m)',p:'O(n · m)'};
export const BIG_O=[
  ['for (i = 1; i < n; i *= 2)\n  work();','l','i doubles, so it reaches n after log₂ n steps.'],
  ['for (i = 0; i < n; i++)\n  for (j = i; j < n; j++)\n    work();','2','n + (n−1) + … + 1 is n(n+1)/2.'],
  ['for (i = 0; i < n; i++)\n  for (j = 1; j < n; j *= 2)\n    work();','g','A log n loop runs n times.'],
  ['for (i = 1; i < n; i *= 2)\n  for (j = 0; j < i; j++)\n    work();','n','1 + 2 + 4 + … + n is under 2n.'],
  ['for (i = 1; i <= n; i++)\n  for (j = i; j <= n; j += i)\n    work();','g','n/1 + n/2 + … + n/n is n times the harmonic sum.'],
  ['for (i = 1; i * i <= n; i++)\n  work();','r','It stops once i passes √n.'],
  ['f(n) = f(n−1) + f(n−2)\nno memo','e','Each call makes two more, down to a depth of n.'],
  ['f(n) = f(n−1) + f(n−2)\nwith a memo','n','Each of the n values is worked out once.'],
  ['T(n) = 2T(n/2) + O(n)','g','log n levels, each doing n work. This is merge sort.'],
  ['T(n) = T(n/2) + O(1)','l','One half is dropped each time. This is binary search.'],
  ['T(n) = T(n/2) + O(n)','n','n + n/2 + n/4 + … is under 2n. This is quickselect on average.'],
  ['T(n) = 2T(n/2) + O(1)','n','The leaves dominate: there are n of them.'],
  ['T(n) = 2T(n−1) + O(1)','e','The calls double at each of n levels, as in Towers of Hanoi.'],
  ['Look up a key in a hash map, on average','1','The hash gives the bucket directly.'],
  ['Look up a key in a hash map, worst case','n','Every key can land in one bucket.'],
  ['Push to a binary heap','l','The value rises at most the height of the tree.'],
  ['Build a binary heap from an array','n','Most nodes sit near the bottom and barely move.'],
  ['Heap sort','g','n removals, each log n.'],
  ['Quicksort, worst case','2','A bad pivot removes only one item per pass.'],
  ['Append to a dynamic array, amortised','1','Copies are rare enough to average out.'],
  ['Insert at the front of an array','n','Every item moves one place.'],
  ['BFS on an adjacency list\nn vertices, m edges','m','Each vertex and each edge is seen once.'],
  ['BFS on an adjacency matrix\nn vertices','2','Each vertex scans a full row.'],
  ['Floyd–Warshall on n vertices','3','Three nested loops over the vertices.'],
  ['Longest common subsequence\nlengths n and m','p','The table has n · m cells.'],
  ['List every subset of n items','e','Each item is in or out.'],
  ['List every order of n items','f','n choices, then n−1, and so on.'],
  ['Kadane’s maximum subarray','n','One pass with a running sum.'],
  ['Multiply two n × n matrices, schoolbook','3','n² cells, each a sum of n products.'],
  ['Find in a balanced search tree','l','Each step drops half the tree.'],
  ['Two pointers on a sorted array','n','Each step moves one pointer inward.'],
  ['Union-find with both optimisations, per call','1','Inverse Ackermann: constant in practice.'],
].map(([text,key,why])=>({text,answer:C[key],why}));
const COSTS=[C[1],C.l,C.r,C.n,C.g,C[2],C[3],C.e,C.f];
const NEAR={[C.m]:[C.n,C.p,C[2]],[C.p]:[C.m,C[2],C.g]};
export function bigORound(count=10,random=Math.random){
  return shuffle(BIG_O,random).slice(0,count).map(q=>{
    const at=COSTS.indexOf(q.answer);
    // Neighbours make better wrong answers than costs far away.
    const near=NEAR[q.answer]||COSTS.filter(c=>c!==q.answer).sort((a,b)=>Math.abs(COSTS.indexOf(a)-at)-Math.abs(COSTS.indexOf(b)-at)).slice(0,4);
    return {...q,choices:shuffle([q.answer,...shuffle(near,random).slice(0,3)],random)};
  });
}
