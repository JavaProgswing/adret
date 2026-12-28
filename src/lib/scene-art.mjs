/* The landscapes: one entry each in DRAW, for the desktop and the phone. How to add one: docs/SCENES.md.
   The ground is 1140 wide and 150 high, with open sky above it, up to -330.
   Text covers the left, so the subject stands between 600 and 990, and a wide window cuts the top 18.

   An entry:
     name     shown in Settings
     fits     days it suits, as words from GROUPS in scenes.mjs. Without it the scene is a festive one
     on       dates that always show it: {'12-25':'Christmas'}, or with a year when the date moves
     night    1 when the sky is always dark
     noMoon   1 when the scene has a moon of its own
     weather  its usual weather: snow, rain, petals or none
     draw     returns the layers, from back to front

   A layer is [colour, path, options]. A colour is a hex value or a name from COLORS,
   which changes with the time of day. Options:
     o     opacity              s     line width, drawn as a line
     e     even-odd fill        at    shown brightly once progress passes this share
     when  dark (not in daytime), night or day
     soft  fades out this far from mid, for light
     mid   [x, y], the middle for soft, turn, sway, beam and burst
     move  [name, delay], a small loop from MOVES
   {from, to, layers, move} is the part that travels with progress. */
export const SKIES={night:['#0b1230','#1d2f63','#37508f'],dawn:['#23356f','#c76f7f','#ffc58a'],day:['#1f5fc4','#5b9ae8','#b9dcff'],dusk:['#2a2a66','#b3577f','#ffb070']};
export const MOVES=['bob','wave','flick','burst','steam','star','beam','turn','sway'];
const byPhase=(name,night,dawn,day,dusk)=>Object.fromEntries(night.map((_,i)=>[name+i,{night:night[i],dawn:dawn[i],day:day[i],dusk:dusk[i]}]));
export const COLORS={
  ...byPhase('land',['#22346b','#16244f','#0c1638'],['#7d5c8c','#4b4275','#2b2b57'],['#7ba6dc','#3f73b5','#234f88'],['#7b4c80','#4a3568','#292250']),
  ...byPhase('sea',['#22417f','#173064','#0d1d44'],['#b98299','#7d6392','#46417a'],['#4f97de','#2f78c6','#1f5a9d'],['#a9647f','#6b477c','#382c5e']),
  ...byPhase('leaf',['#275670','#1b4257','#0e2739'],['#87917f','#57736c','#33505a'],['#69b08d','#3f8c70','#246553'],['#74806a','#46645d','#294248']),
  ...byPhase('snow',['#8ea6da','#6480bd','#40599a'],['#f3dce2','#d3b4c8','#a38db4'],['#ffffff','#e3eefc','#c3d8f3'],['#e9cbd6','#bf9bb8','#8a719d']),
  ...byPhase('dune',['#4f4a74','#39355f','#242249','#2f2f5e'],['#e0a184','#b9776f','#7c5067','#c08a92'],['#f2cf94','#e0ae6c','#c48a4d','#e2cba6'],['#d98d6c','#a8605f','#6c3f58','#9a5a72']),
  ...byPhase('wall',['#1c2550','#131a3d','#0a0f29'],['#5a4a72','#443a62','#2b2648'],['#40639c','#305084','#213a66'],['#4d3a66','#392c53','#231c3b']),
  ...byPhase('rock',['#435a99','#2f437c'],['#957d9b','#6f5984'],['#8ba3cf','#6480b3'],['#8a5d82','#613f72']),
  stone:{night:'#5a6fa6',dawn:'#ecd5d8',day:'#dfe6f5',dusk:'#cba4b2'},
  ...byPhase('cloth',['#4b4488','#3b3672'],['#d99a98','#c27f84'],['#f0b49c','#e39a83'],['#a9627e','#8e4d6b']),
  ...byPhase('wood',['#33284a','#4d3e66'],['#7d5550','#a87a68'],['#99694a','#c49063'],['#653f4c','#8c5a5c']),
  ink:{night:'#7288c6',dawn:'#33294d',day:'#26365f',dusk:'#251d47'},
  hide:{night:'#231c3a',dawn:'#55343b',day:'#5a3a34',dusk:'#41262f'},
  lamp:{night:'#ffe08a',dawn:'#ffe08a',day:'#dcebff',dusk:'#ffe08a'},
  cloud:{night:'#7488bd',dawn:'#ffe9e4',day:'#ffffff',dusk:'#ffdccb'},
};
export const DIM='#8fa6d8';

const r1=n=>Math.round(n*10)/10;
export const dot=(x,y,r)=>`M${r1(x-r)} ${r1(y)}a${r} ${r} 0 1 0 ${r1(2*r)} 0a${r} ${r} 0 1 0 ${r1(-2*r)} 0z`;
export const box=(x,y,w,h)=>`M${r1(x)} ${r1(y)}h${r1(w)}v${r1(h)}h${r1(-w)}z`;
const pine=(x,y,s=1)=>`M${x} ${r1(y-26*s)}l${r1(7*s)} ${r1(11*s)}h${r1(-3*s)}l${r1(6*s)} ${r1(10*s)}h${r1(-20*s)}l${r1(6*s)} ${r1(-10*s)}h${r1(-3*s)}z`;
export const pines=list=>list.map(p=>pine(...p)).join('');
const rays=(x,y,a,b,n,turn=0)=>Array.from({length:n},(_,i)=>{const t=turn+i*2*Math.PI/n,c=Math.cos(t),s=Math.sin(t);return `M${r1(x+a*c)} ${r1(y+a*s)}L${r1(x+b*c)} ${r1(y+b*s)}`;}).join('');
const sparks=(x,y,r,n,turn=0)=>Array.from({length:n},(_,i)=>{const t=turn+i*2*Math.PI/n;return dot(x+r*Math.cos(t),y+r*Math.sin(t),1.3);}).join('');
/** Light around a point. It fades out, so it has no edge. */
export const glow=(x,y,r,more={},color='#ffc46b')=>[color,dot(x,y,r),{o:.42,...more,soft:r,mid:[x,y]}];
/** Birds far away, only in daytime. */
export const birds=list=>list.map(([x,y,s=1],i)=>['#ffffff',`M${x} ${y}q${r1(3.5*s)} ${r1(-4.5*s)} ${r1(7*s)} 0q${r1(3.5*s)} ${r1(-4.5*s)} ${r1(7*s)} 0`,{s:1.3,o:.75,when:'day',move:['bob',i*.3%1]}]);
/** One firework: two rings of trails and a ring of sparks. */
const burst=(x,y,r,color,at,delay)=>[[color,rays(x,y,r*.25,r*.62,12),{s:1.6,at,move:['burst',delay],mid:[x,y]}],['#fff3cf',rays(x,y,r*.12,r*.34,8,.3),{s:1.2,at,move:['burst',delay],mid:[x,y]}],[color,sparks(x,y,r*.82,16,.2),{at,move:['burst',delay],mid:[x,y]}]];

const TOWERS=[[575,64,34],[616,88,40],[662,46,30],[698,72,46],[750,104,34],[790,60,44],[840,118,40],[886,82,36],[928,54,50],[984,92,38],[1028,66,46],[1080,44,52]];
/** Lit windows in twelve groups, so one path holds each group. */
function windows(){
  const groups=Array.from({length:12},()=>'');
  TOWERS.forEach(([x,h,w],t)=>{for(let r=0;r<Math.floor((h-14)/11);r++)for(let c=0;c<Math.floor((w-8)/9);c++)groups[(t*7+r*13+c*29+r*c*5)%17*12/17|0]+=box(x+6+c*9,150-h+8+r*11,4.5,5.5);});
  return groups.map((d,i)=>['#ffdc85',d,{at:(i+.5)/12}]);
}
const skyline=()=>[
  ['land0','M0 150v-34h40V96h38v22h30V88h44v34h36V102h30v16h48V78h34v46h52V98h40v20h42V84h36v32h46V92h38v28h30v30zM560 150V82h34V54h30v36h48V34h26v48h54V60h40v26h34V26h34v54h46V48h40v40h50V38h36v50h48V62h60v88z',{o:.72}],
  ['land1',TOWERS.filter((_,i)=>i%3!==1).map(([x,h,w])=>`M${x} 150v-${h}h${w}v${h}z`).join('')],
  ['land2',TOWERS.filter((_,i)=>i%3===1).map(([x,h,w])=>`M${x} 150v-${h}h${w}v${h}z`).join('')],
  ['land2','M860 32V16M766 46V36',{s:2}],['#ff6b5e',dot(860,15,2),{move:['star',0]}],...windows(),
  ['land2','M0 154v-9q300-8 600-3t540-3v15z']];

const cabinAt=(x,y)=>[
  glow(x+22,y-10,44,{when:'dark',o:.34}),['#6a4636',`M${x} ${y}v-24h46v24z`],['#8a5a42',`M${x} ${y-6}h46v1.500h-46zM${x} ${y-12}h46v1.500h-46zM${x} ${y-18}h46v1.500h-46z`],
  ['#4a2f2a',box(x+33,y-46,6,14)],['snow0',`M${x-7} ${y-22}l30-20 30 20-3 3-27-17-27 17z`],['#fff',box(x+32,y-48,8,3)],
  ['lamp',box(x+7,y-17,10,9)+box(x+31,y-17,9,9)],['#4a2f2a',box(x+20,y-15,8,15)],
  ['cloud',`M${x+34} ${y-52}q-4-6 2-9 1-6 7-5 6-3 9 2 6 1 4 6-2 5-8 5h-10q-3 1-4 1z`,{o:.55,move:['steam',0]}]];
const snowHills=()=>[
  ['snow2','M0 122 90 88l80 26 120-56 110 48 120-34 90 30 120-64 110 60 90-34 100 40 110-30v80H0z'],
  ['rock0','M730 38l110 60h-90l10-22-15-16zM930 64l100 40h-78l7-16-12-9zM290 58l110 48h-82l9-20-14-12z',{o:.28}],['snow1','M0 136q180-38 360-16t330-8 260 6 190-14v46H0z']];
const camel=(x,y)=>`M${x} ${y}v-9q-1-6 4-7l3-5q3-3 6 0l3 4 4 1 3-9q1-3 5-3l3 2-1 2h-4l-2 11q0 5-4 6v7h-1.800v-7h-9v7h-1.800v-7l-3-1-2 1v7z`;
/** A sheep on a hill. */
const sheep=(x,y)=>[['#3b3350',box(x-3,y-3,1.2,3)+box(x+2,y-3,1.2,3)],['snow0',`M${x-6} ${y-5}q0-4 4-4 5-2 8 1 2 5-3 6h-6q-3 0-3-3z`],['#3b3350',dot(x+6,y-6,1.7)]];
const kite=(x,y,s,a,b,delay)=>[[a,`M${x} ${y-13*s}l${9*s} ${11*s}-${9*s} ${15*s}z`,{move:['bob',delay]}],[b,`M${x} ${y-13*s}l-${9*s} ${11*s} ${9*s} ${15*s}z`,{move:['bob',delay]}],['#fff',`M${x} ${y+13*s}q${5*s} ${5*s} 0 ${10*s}t0 ${10*s}`,{s:1,o:.8,move:['bob',delay]}]];
const diya=(x,y,at)=>[['#a8492f',`M${x-9} ${y-5}q9 5 18 0-1 8-9 8t-9-8z`],['#ffb347',`M${x} ${y-17}q5 6 3 10-3 4-6 0-2-4 3-10z`,{at,move:['flick',x%7/7]}],['#fff3b0',`M${x} ${y-12}q2 3 1 5-1 2-2 0-1-2 1-5z`,{at}],glow(x,y-10,20,{at})];
const pumpkin=(x,y,s,at)=>[['#e8772e',`M${x-10*s} ${y}q-7-7 0-14 10-5 20 0 7 7 0 14-10 3-20 0z`],['#c45a1c',`M${x-3*s} ${y+1}q-4-8 0-15.500 3-1 6 0 4 7.500 0 15.500-3 1-6 0z`],['#4d6b34',box(x-1.2,y-19,2.6,5)],['#ffe27a',`M${x-6*s} ${y-9}l3-3 3 3zM${x+1*s} ${y-9}l3-3 3 3zM${x-6*s} ${y-6}h12l-2 3-2-1-2 2-2-2-2 1z`,{at,move:['flick',x%5/5]}]];
const lantern=(x,y,color,at,delay)=>[['#d9b45a',`M${x}-330V${y-10}`,{s:1,o:.7}],['#d9b45a',`M${x-5} ${y-8}l5-5 5 5zM${x-4} ${y+11}h8l-4 6z`],[color,`M${x-7} ${y-2}l3-6h8l3 6-3 13h-8z`],['#fff0b0',`M${x-3.500} ${y-1}h7l-1.500 9h-4z`,{at,move:['flick',delay]}],glow(x,y+3,26,{at})];
const balloonAt=(x,y,color,delay)=>[['#ffffff',`M${x} ${y+13}q4 12 0 24t0 22`,{s:.9,o:.55,move:['bob',delay]}],[color,`M${x} ${y-13}q11 0 11 12 0 9-9 14h-4q-9-5-9-14 0-12 11-12z`,{move:['bob',delay]}],['#ffffff',`M${x-5} ${y-7}q-3 4-1 8`,{s:1.6,o:.6,move:['bob',delay]}]];

const ARCHES=Array.from({length:32},(_,i)=>i*36-8);
/** The same name on each of these days. */
const moonDays=(name,days)=>Object.fromEntries(days.split(' ').map(d=>[d,name]));
export const DRAW={
  peak:{name:'Summit',fits:'contest code health jan mar nov',on:{'12-11':'Mountain Day'},draw:()=>[
    ['land0','M0 128 120 92l90 26 130-48 120 50 110-32 130 40 150-22 140 20 150-46v70H0z'],
    ...birds([[672,58],[692,50,.8],[708,62,.7]]),
    ['rock0','M842 33q6-6 12 0l36 41 16 7 40 41 22 9 26 24H690l46-38 16-4 42-39 10-2z'],['rock1','M848 30q4 0 6 3l36 41 16 7 40 41 22 9 26 24H846l10-32-20-22 20-26-12-20z'],
    ['snow0','M842 33q6-6 12 0l36 41 9 4-11 9-12-7-11 14-15-15-11 17-13-14-13 13-9-11-14 3 14-13 10-2z'],['snow2','M848 30q4 0 6 3l36 41 9 4-11 9-12-7-11 14-15-15-5 8 11-9-12-23z'],
    ['snow1','M758 120l16-11 8 5 14-12-6 14 8 6-14-1-10 8-4-8zM900 116l14 9-3 6 14 9-20-7 2-6z',{o:.8}],['cloud','M900 100q3-8 12-6 6-8 15-3 11-1 12 9H903q-5 0-3 0zM722 88q3-6 9-5 5-6 12-2 8-1 9 7h-28q-4 0-2 0z',{o:.45,move:['bob',.3]}],
    ['land1','M0 142q150-34 330-14t330 8 250 2 230-20v32H0z'],['land2','M0 154v-10q260-16 520-4t620-8v22z'],
    {from:[712,142],to:[840,38],layers:[['#fff','M0 8v-29',{s:2.2}],['#ff7a2f','M1-21 17-15.500 1-10z',{move:['wave',0]}]]}]},
  sea:{name:'Lighthouse',fits:'send off calm mar may jul sep',draw:()=>[
    ['land0','M0 104q90-30 190-20t150 20zM420 104q70-22 140-14t110 14z'],['sea0','M0 102h1140v48H0z'],
    ...birds([[700,34],[722,26,.8],[742,38,.7]]),['#ffe9ad','M914 47 560 14v68z',{o:.5,when:'dark',move:['beam',0],mid:[920,48],soft:330}],glow(920,49,30,{when:'dark',o:.7}),
    ['land1','M868 150q8-38 34-46 30-10 62 0 60 8 100 2t76-14v58z'],['#f4f8ff','M908 104l4-46h16l4 46z'],
    ['#e9604a','M910 82l1.300-12h17.400l1.300 12zM907.700 104l1-10h22.600l1 10zM911 44q9-10 18 0z'],['#26365f','M909 58h22v-3h-22zM913 55V44h14v11z'],['lamp','M915.500 53v-7h9v7z'],['land2','M868 150q8-38 34-46-14 18-10 46zM958 106q-8 18 4 44h-14q-8-26 10-44z',{o:.35}],['#fff','M858 138q12-7 24 0t22 0',{s:1.6,o:.5}],
   
    ['#fff','M500 114h34v1.600h-34zM596 122h50v1.600h-50zM742 111h38v1.600h-38zM812 124h28v1.600h-28zM330 118h44v1.600h-44zM120 112h52v1.600h-52z',{o:.34}],
    {from:[560,122],to:[842,122],move:['bob',0],layers:[['#fff','M1-40v32h20Q18-28 1-40z'],['#ffb26b','M-2-34v26h-14q3-17 14-26z'],['ink','M-.5-42v37',{s:1.6}],['#7c3f36','M-20-6h44q-4 11-12 11h-22q-8 0-10-11z']]},
    ['sea1','M0 128q48-8 95 0t95 0 95 0 95 0 95 0 95 0 95 0 95 0 95 0 95 0 95 0 95 0v22H0z'],['sea2','M0 142q60-8 120 0t120 0 120 0 120 0 120 0 120 0 120 0 120 0 120 0 60-4v12H0z']]},
  city:{name:'City',fits:'build classes jan jul nov',draw:skyline},
  balloon:{name:'Balloon',fits:'code send off mar sep',draw:()=>[
    ['land0','M0 118q120-46 260-20t230-6 220 6 200-22 230 14v60H0z'],['leaf0','M0 134q160-36 330-16t310-4 260 4 240-18v50H0z'],...birds([[676,50],[696,42,.8]]),
    {from:[700,112],to:[846,64],move:['bob',0],layers:[['#ff8a5b','M0-44c17 0 26 12 26 25C26-6 14 4 6 12H-6C-14 4-26-6-26-19c0-13 9-25 26-25z'],['#ffd27a','M0-44c8 0 12 12 12 25C12-6 7 4 3 12h-6C-7 4-12-6-12-19c0-13 4-25 12-25z'],['#fff','M0-44c2.600 0 4 12 4 25S2.500 4 1 12h-2C-2.500 4-4-6-4-19s1.400-25 4-25z',{o:.9}],['#5b3a2e','M-5 12l1 7M5 12l-1 7',{s:1}],['#8a5a3c','M-5.500 19h11l-1 8h-9z']]},
    ['leaf1',pines([[604,134,.9],[628,137,1.1],[650,135,.8],[936,132,1],[962,134,1.25],[990,131,.9],[1046,130,1.1],[1072,132,.8],[388,136,1],[410,138,.8]])],
    ['leaf1','M0 146q190-24 380-12t360 0 400-10v26H0z'],['leaf2','M0 154v-8q260-14 540-6t600-6v20z'],glow(798,126,24,{when:'dark'}),['#8a5a42',box(803,115,3,7)],['snow0','M788 133v-10l10-8 10 8v10z'],['#e9604a','M784 124l14-12 14 12-2.500 2.500-11.500-9.500-11.500 9.500z'],['lamp',box(791,124,5,4)],['#6a4636',box(800,124,5,9)],...sheep(742,138),...sheep(726,141),...sheep(872,138)]},
  train:{name:'Viaduct',fits:'build study send classes jul sep',draw:()=>[
    ['land0','M0 120 130 74l100 34 120-56 140 58 130-50 110 44 130-62 120 52 160-40v96H0z'],['land1','M860 42l120 52h-94l9-20-15-15zM350 52l140 58h-106l11-24-15-15z',{o:.32}],['snow0','M350 52l26 10.800-12 6.500-11-5-10 7-15.500-8zM860 42l25 10.800-12 6.500-11-5-10 7-15.500-7.500z'],
    ['land1','M0 136q200-26 430-10t710-8v32H0z'],...birds([[700,26],[720,18,.8]]),
    {from:[610,101],to:[900,101],layers:[['cloud','M10-24q5-9 12-4 8-6 13 1 9 0 8 7H12q-5-1-2-4z',{o:.6,move:['steam',0]}],['#e9604a','M-26 0v-15h10v-6h16v6h14q10 1 13 15z'],['ink','M10-15v-8h6v8zM-28 0h57v3h-57z'],['lamp','M-13-17h10v7h-10z'],
      ['#ffb26b',[-66,-104,-142].map(x=>`M${x} 0v-17q0-2 2-2h30q2 0 2 2V0z`).join('')],['lamp',[-66,-104,-142].map(x=>`M${x+4}-14h7v7h-7zM${x+14}-14h7v7h-7zM${x+24}-14h7v7h-7z`).join('')],['ink',[-66,-104,-142].map(x=>`M${x-3} 0h40v3h-40z`).join('')]]},
    ['stone','M0 104h1140v7H0z'+ARCHES.map(x=>`M${x} 150v-26q0-13 14-13h8q14 0 14 13v26h-5v-24q0-10-13-10t-13 10v24z`).join('')],['land2','M0 109.500h1140v1.500H0z',{o:.35}],['land2','M0 154v-9q260-14 520-5t620-7v21z']]},
  camp:{name:'Campsite',fits:'health off calm may jul sep nov',on:{'04-22':'Earth Day'},draw:()=>[
    ['land0','M0 118 110 80l100 30 130-58 130 56 110-36 120 34 130-60 120 54 100-30 90 26v58H0z'],['land1','M830 46l120 54h-98l13-24-16-14zM340 52l130 56h-102l13-26-16-14z',{o:.32}],['leaf0',pines([[560,124,1.5],[590,126,1.9],[622,124,1.4],[930,122,1.9],[958,124,2.4],[992,122,1.8],[1024,124,2.2],[1062,122,1.7],[1098,124,2],[300,126,1.7],[332,126,1.3]])+'M0 128q300-16 600-8t540-6v36H0z'],
    ['leaf1','M0 140q240-20 520-10t620-8v28H0z'],
    ['#ff8a5b','M772 138l44-46 46 46z'],['#d9623f','M816 92l46 46h-22z'],['#3b2a3f','M802 138l14-28 13 28z'],glow(816,130,40,{when:'dark',o:.35}),['lamp','M806 138l10-22 9 22z',{when:'dark',o:.9}],['#ffffff','M816 92v-5M772 138l-9 4M862 138l10 4',{s:1.2,o:.7}],
    glow(906,128,46,{when:'dark',move:['flick',.2]},'#ffb347'),['#7c4a34','M894 139l24-6 1 3-24 6zM918 139l-24-6-1 3 24 6z'],['#ff8a3d','M906 108q10 11 7 20-7 8-14 0-4-9 7-20z',{move:['flick',0]}],['#ffe27a','M906 118q5 6 3 11-3 4-6 0-2-5 3-11z',{move:['flick',.4]}],
    {from:[612,138],to:[752,138],layers:[['ink','M-1 0l2-11h4l3 11h-3l-2-7-2 7z'],['#ff7a2f','M-1-11q-1-12 4-12t4 12z'],['#4d9d7c','M-6-13v-8q0-2 3-2h2v11z'],['#f2c9a5',dot(4,-27,3.4)],['ink','M0-28q1-5 5-4 3 1 3 3z'],['#8a5a3c','M10-16 12 0',{s:1.4}]]},
    ['leaf2','M0 154v-9q260-12 540-5t600-6v20z']]},
  rocket:{name:'Launch',fits:'contest code build nov',on:{'07-20':'Moon landing day','08-23':'Space Day'},draw:()=>[
    ['land0','M0 126q150-26 330-14t300-6 270 4 240-12v52H0z'],
    ['land1','M946 142V92l30-12 30 12v50zM1010 142v-28h44v28zM716 142l5-34h4l5 34h-3l-1.500-10h-5l-1.500 10z'],['land1',dot(723,102,10)],['land2',box(964,104,24,38)],['lamp',box(1018,120,5,5)+box(1029,120,5,5)+box(1040,120,5,5),{o:.85}],
    ['#dfe7ff','M770 140 806 0h50z',{o:.4,when:'dark',soft:140,mid:[770,140]}],['#dfe7ff','M940 140 812 0h46z',{o:.4,when:'dark',soft:140,mid:[940,140]}],
    ['land1','M0 140q280-14 560-8t580-6v24H0z'],
    ['rock1','M880 142V38h4v104zM900 142V38h4v104z'],['rock1','M882 42l20 16-20 16 20 16-20 16 20 16-20 16M902 42l-20 16 20 16-20 16 20 16-20 16 20 16M880 40h24M880 58h24M880 74h24M880 90h24M880 106h24M880 122h24M892 38V24',{s:1.6}],['rock0','M858 62h24v4h-24zM854 100h28v4h-28z'],['#ff6b5e',dot(892,22,2.6),{move:['star',0]}],
    {from:[834,136],to:[834,86],layers:[
      ['cloud',[[0,30,6],[-4,40,8],[5,48,9],[-5,58,11],[6,68,12],[-6,80,14],[6,92,15],[-4,106,17]].map(c=>dot(...c)).join(''),{o:.85}],glow(0,18,58,{when:'dark',o:.75},'#ffa14a'),
      ['#ff9d42','M-8 3Q0 48 8 3z',{move:['flick',0]}],['#ffd76a','M-5 3Q0 32 5 3z',{move:['flick',.4]}],['#fff7d6','M-2.500 3Q0 17 2.500 3z'],
      ['#c93d2f','M-10-24-21-7v11l11-5zM10-24 21-7v11L10-1z'],['#4a5270','M-6-3H6l2.500 6h-17z'],
      ['#f4f8ff','M0-66q11 14 11 33v31h-22v-31q0-19 11-33z'],['#c5d3ef','M0-66q11 14 11 33v31H3v-31q0-19-3-33z'],['#e9604a','M0-66q7.500 9.500 10 20h-20q2.500-10.500 10-20z'],['#c93d2f','M0-66q7.500 9.500 10 20H2.500Q2-56.500 0-66z'],
      ['#e9604a','M-11-17h22v4h-22z'],['#26365f',dot(0,-33,6)],['#8fd0ff',dot(0,-33,4.2)],['#e6f6ff','M-2.500-34q.5-2.500 3-2.800',{s:1.2}],['#e9604a','M-1.500-14h3V1h-3z']]},
    glow(834,136,72,{at:.04,o:.4,when:'dark'},'#ffa14a'),
    ['stone','M770 144q-10-13 5-18 1-13 16-10 9-9 18 0 8-5 12 3h26q5-9 14-3 10-8 18 2 14-3 15 10 13 4 6 16z',{at:.04,o:.75,move:['bob',0]}],['cloud','M784 146q-8-9 4-13 3-9 14-6 7-7 15 1 9-6 16 1 8-8 17 0 10-4 14 5 11-3 14 6 8 2 3 6z',{at:.04,o:.95}],
    ['land2','M0 154v-9q300-8 600-3t540-3v15zM764 142h170v5H764z']]},
  island:{name:'Island',fits:'health off calm may',on:{'06-08':'Ocean Day'},draw:()=>[
    ...birds([[700,40],[722,32,.8]]),['land0','M470 104q60-18 130-12t90 12zM980 104q60-24 160-16v16z'],['sea0','M0 102h1140v48H0z'],['#fff','M520 112h40v1.600h-40zM610 120h52v1.600h-52zM300 116h50v1.600h-50zM1000 114h46v1.600h-46z',{o:.36}],
    {from:[560,124],to:[748,124],move:['bob',0],layers:[['#ff7a2f','M-30-4q30 9 60 0-6 9-30 9t-30-9z'],['#3ec6a8','M-3-3v-11q0-4 4-4t4 4v11z'],['#f2c9a5',dot(1,-22,3.6)],['#f4f8ff','M-16-18 18 0',{s:1.8}],['#ffd27a','M-20-21l5 2-2 4-5-2zM16-3l5 2-2 4-5-2z']]},
    ['dune1','M756 134q26-22 96-22t112 22z'],['dune0','M772 128q26-15 80-15 48 0 80 15z'],
    ['#8a5a3c','M842 120q6-30 22-50l4 2q-14 22-18 49zM884 121q0-22-8-37l3.500-1q9 16 10 38z'],
    ['leaf1','M866 71q-22-13-36 4 18-7 36-2zM866 71q-10-22-30-17 19 5 28 19zM866 71q6-23 28-19-17 6-26 20zM866 71q22-10 34 8-16-9-34-6zM866 71q14 6 14 24-7-14-16-22zM877 84q-14-8-23 3 12-4 23-1zM877 84q4-15 19-12-12 4-17 13zM877 84q14-5 22 7-11-6-22-5z',{move:['sway',0],mid:[868,74]}],
    ['#7c4a34',dot(864,74,2.4)+dot(869,75,2.4)],['#e9604a','M906 98q14-12 28 2z'],['#fff','M915 94q5-3 10 1l-3 4z'],['#8a5a3c','M920 96l-4 27',{s:1.6}],
    ['sea1','M0 134q48-7 95 0t95 0 95 0 95 0 95 0 95 0 95 0 95 0 95 0 95 0 95 0 95 0v16H0z'],['sea2','M0 144q60-6 120 0t120 0 120 0 120 0 120 0 120 0 120 0 120 0 120 0 60-3v9H0z']]},
  desk:{name:'Study desk',fits:'study classes',weather:'none',on:{'04-23':'Book Day'},draw:()=>[
    ['land0','M640 106V84l40-18 46 20 50-28 60 26 54-14v36z'],['leaf0',pines([[668,104,.9],[690,104,1.2],[838,104,1.1],[862,104,.8]])],
    ['wall0','M0-330h1140v480H0zM640-60v164h250V-60z',{e:1}],['wall1','M632-68h266v8H632zM632-60h8v164h-8zM890-60h8v164h-8zM762-60h6v164h-6zM640 22h250v5H640z'],
    ['cloth0','M622-70h52q6 92-20 174h-32zM908-70h-52q-6 92 20 174h32z'],['cloth1','M634-70h6q4 92-8 174h-6zM652-70h6q6 92-14 174h-5zM896-70h-6q-4 92 8 174h6zM878-70h-6q-6 92 14 174h5z'],['wall2','M612-76h306v5H612z'+dot(612,-73.5,4)+dot(918,-73.5,4)],['wall1','M618 104h294v6H618z'],
    ['wall1',box(934,-50,150,5)+box(946,-45,4,8)+box(1068,-45,4,8)],['#7fa7e8',box(944,-76,8,26)],['#ffb26b',box(953,-72,7,22)],['#e9604a',box(961,-79,9,29)],['#69b08d',box(971,-70,7,20)],['#c98b4d','M1040-50l-2-14h20l-2 14z'],['leaf1','M1048-64q-18-3-16-18 13 4 16 18zM1048-64q-3-20 6-28 6 14-6 28zM1048-64q4-13 18-13-4 12-18 13z'],
    ['wall2',box(958,20,60,42)],['snow1',box(962,24,52,34)],['rock0','M962 58l17-21 9 11 8-8 18 18z'],['#ffb26b',dot(1003,33,3.6)],
    ['#e59a5c','M846 104q-5-13 5-21-3-4-2-13l5 4h7l5-4q1 9-2 13 10 8 6 21z'],['#fff3e0','M853 104q-1-10 4.500-13 5.500 3 4.500 13z'],['#3b2a3f',dot(854.5,79,1.1)+dot(860.5,79,1.1)],['#e59a5c','M867 102q9 3 6 14',{s:3.4,move:['sway',.3],mid:[867,102]}],
    ['wood0','M0 128h1140v22H0z'],['wood1','M0 128h1140v3.500H0z'],
    ['#ffe3a0','M902 74 866 129h92l-22-62z',{o:.7,when:'dark',soft:74,mid:[912,74]}],glow(912,76,44,{when:'dark'}),
    ['stone','M938 126 952 94 926 62',{s:3}],['stone',dot(952,94,2.6)+'M922 128q0-4 5-4h22q5 0 5 4z'],['#ff8a5b','M896 78q0-22 22-26 9-1 13 6 2 4-2 7l-27 18q-6 2-6-5z'],['#e56f43','M902 83l27-18q4-3 2-7 4 6-1 10l-22 17q-4 2-6-2z'],['lamp','M902 83l14-9.500q4 7-2 11t-12-1.500z'],
    ['#7fa7e8',box(660,119,64,9),{at:.1}],['#ffb26b',box(666,111,55,8),{at:.28}],['#69b08d',box(659,102,62,9),{at:.46}],['#e9604a',box(669,95,48,7),{at:.64}],['#f4f8ff',box(663,87,53,8),{at:.82}],
    ['#26365f',box(666,119,3,9),{at:.1,o:.35}],['#ffffff',box(708,111,3,8),{at:.28,o:.5}],['#ffffff',box(665,102,3,9)+box(670,102,3,9),{at:.46,o:.5}],['#26365f',box(706,87,3,8),{at:.82,o:.3}],
    glow(783,100,58,{when:'dark',o:.4},'#7fb4ff'),['stone','M750 125V82q0-3 3-3h60q3 0 3 3v43z'],['#17254f',box(753.5,82.5,59,39)],['stone','M738 125h90q0 3.500-5 3.500h-80q-5 0-5-3.500z'],
    ['#ff8a5b',box(758,88,16,2.6),{at:.08}],['#8fd0ff',box(777,88,22,2.6),{at:.2}],['#ffd76a',box(763,94.5,26,2.6),{at:.34}],['#8df0b5',box(763,101,14,2.6)+box(780,101,18,2.6),{at:.5}],['#ff9fc0',box(763,107.5,30,2.6),{at:.7}],['#8fd0ff',box(758,114,12,2.6),{at:.9}],
    ['#e9604a','M964 113h18v12q0 3-3 3h-12q-3 0-3-3z'],['#e9604a','M982 116q7 0 7 4.500t-7 4.500',{s:2.2}],['cloud','M969 109q-4-5 0-9t0-9M977 109q-4-5 0-9t0-9',{s:1.6,o:.6,move:['steam',0]}],
    ['#c98b4d','M606 128l-3-18h24l-3 18z'],['leaf1','M615 110q-20-6-18-26 16 6 18 26zM615 110q-4-26 8-36 8 18-8 36zM615 110q4-18 22-18-4 16-22 18z']]},
  cabin:{name:'Snow cabin',fits:'study off jan nov',weather:'snow',draw:()=>[
    ['#6fe3b4','M300-58q150-46 300-10t270 4 270-26v40q-140-6-270 12t-280-6-290-14z',{o:.2,when:'night',move:['wave',0]}],['#8fb4ff','M420-28q130-26 250-4t220 0 250-14v22q-120-4-240 8t-230-4-250-8z',{o:.18,when:'night',move:['wave',.5]}],
    ...snowHills(),['leaf0',pines([[930,128,1.6],[956,130,2],[984,128,1.5],[1040,128,1.9],[1066,130,1.5],[600,130,1.3],[330,132,1.5]])],['snow0',pines([[930,110,.8],[956,106,1],[984,111,.8],[1040,106,1],[1066,112,.8]]),{o:.75}],
    ...cabinAt(850,130),
    {from:[640,122],to:[812,134],layers:[['#26365f','M-14 2h28q4 0 6-3',{s:1.8}],['#26365f','M-4 1l2-9h4l3 9z'],['#ff7a2f','M-3-8q-1-11 4-11t4 11z'],['#f2c9a5',dot(2,-22,3.2)],['#e9604a','M-2-22q0-5 4-5t4 5zM-2-17l-8 4 1-3 7-4z'],['#8a5a3c','M6-13 13 1M-2-13-10 1',{s:1.2}]]},
    ['snow0','M0 144q220-18 480-8t660-8v22H0z']]},
  desert:{name:'Caravan',fits:'jan mar may',weather:'none',draw:()=>[
    ['dune3','M0 112q120-34 260-14t240-4 230-2 210-10 200 8v60H0z'],...birds([[700,36],[720,28,.8]]),['dune1','M880 116l54-46 58 46z'],['dune2','M934 70l58 46h-34z'],
    ['dune0','M0 130q170-34 360-14t330-2 250 2 200-14v48H0z'],
    {from:[600,126],to:[840,120],layers:[['hide',camel(0,0)],['#e9604a','M7-15h10v5H7z'],['hide',camel(-36,1)],['#4d9d7c','M-29-14h10v5h-10z'],['hide',camel(-72,0)],['#ffd27a','M-65-15h10v5h-10z']]},
    ['leaf1','M1006 118q2-18-4-34h4q6 16 4 34zM1004 84q-14-8-22 4 11-4 22-2zM1004 84q-4-14-18-12 11 4 16 13zM1004 84q6-14 18-10-12 3-16 11zM1004 84q14-5 21 7-10-6-21-5z'],
    ['dune1','M0 142q240-24 480-8t660-10v26H0z'],['dune2','M0 154v-8q260-14 520-5t620-7v20z',{o:.8}]]},
  newyear:{name:'Fireworks',night:1,noMoon:1,on:{'12-31':"New Year's Eve",'01-01':'New Year'},draw:()=>[...burst(768,28,32,'#ff8a5b',.02,0),...burst(908,30,33,'#7fd3ff',.22,.35),...burst(660,34,28,'#ffd76a',.42,.6),...burst(848,-58,56,'#ff7fb0',.6,.2),...burst(700,-96,48,'#8df0b5',.75,.5),...burst(1010,-14,40,'#c9a2ff',.88,.75),...skyline()]},
  christmas:{name:'Christmas',weather:'snow',on:{'12-24':'Christmas Eve','12-25':'Christmas'},draw:()=>[
    ...snowHills(),['leaf0',pines([[1010,128,1.7],[1040,130,2.1],[1072,128,1.6],[610,130,1.5],[636,130,1.1]])],...cabinAt(880,130),
    {from:[610,66],to:[752,38],move:['bob',0],layers:[['#e9604a','M-26-2q-3-12 4-13l3 7h17q3-8 8-6-1 8-5 12z'],['#ffd27a','M-28 3q18 4 36 0 5-2 4-6',{s:1.5}],['#f2c9a5',dot(-9,-16,3)],['#c93d2f','M-14-9q1-6 5-6t5 6zM-12-18q3-6 8-2l-2 1z'],['#ffd27a','M8-5h34',{s:.9}],['#7c4a34','M22-3l2-5h9l4-6 4 2-2 3-3 3v3l3 5h-1.500l-4-5h-7l-3 5h-1.500zM44-7l2-5h9l4-6 4 2-2 3-3 3v3l3 5h-1.500l-4-5h-7l-3 5h-1.500z']]},
    glow(814,104,70,{when:'dark',o:.25}),['#2f7d5e',pine(814,160.6,4.1)],['#3f9a74',pine(814,127.8,2.8)],['#8a5a3c',box(810,140,8,7)],['#ffd76a','M814 48l3 7 7 .6-5.500 4.600 1.700 7L814 63.400 807.800 67.200l1.700-7L804 55.600l7-.6z',{at:.94,move:['star',0]}],
    ['#ff6b5e',dot(794,135,2.4)+dot(826,120,2.4)+dot(808,94,2.2),{at:.15}],['#ffd76a',dot(832,136,2.4)+dot(802,118,2.4)+dot(818,80,2),{at:.4}],['#7fd3ff',dot(813,130,2.4)+dot(818,106,2.2)+dot(810,68,1.8),{at:.65}],
    ['snow0','M0 146q220-14 480-6t660-7v17H0z'],['#c93d2f',box(836,134,12,10)],['#ffd27a',box(841,134,2,10)+box(836,138,12,2)],['#4f86d9',box(768,137,11,8)],['#fff',box(772.5,137,2,8)]]},
  diwali:{name:'Diwali',night:1,noMoon:1,on:moonDays('Diwali','2026-11-08 2027-10-29 2028-10-17 2029-11-05 2030-10-26'),draw:()=>[...burst(790,36,38,'#ffb347',.1,0),...burst(934,32,32,'#ff7fb0',.35,.4),...burst(690,-60,46,'#8df0b5',.6,.2),...burst(880,-90,50,'#c9a2ff',.85,.6),
    ['land0','M0 150v-40h60V94h46v22h52V88h40v30h60V98h50v24h70v28zM540 150V92h46V74h50v28h40V66h62v40h46V80h56v30h42V62h58v44h50V84h52v28h38V94h60v56z'],['land1','M590 150v-40l28-14 28 14v40zM700 150v-54h66v54zM800 150v-38l34-18 34 18v38zM910 150v-60h54v60zM1010 150v-44l30-14 30 14v44z'],
    ['#ffdc85',box(612,111,12,12)+box(714,106,12,14)+box(740,106,12,14)+box(828,108,12,12)+box(922,102,11,13)+box(942,102,11,13)+box(1034,109,12,12)],
    ['#ffd76a',[700,714,728,742,756].map(x=>dot(x+5,95,1.8)).join('')+[910,922,934,946,958].map(x=>dot(x+3,89,1.8)).join(''),{move:['star',0]}],['#ff7fb0',[707,721,735,749].map(x=>dot(x+5,97,1.8)).join('')+[916,928,940,952].map(x=>dot(x+3,91,1.8)).join(''),{move:['star',.5]}],
    ['land2','M0 150v-12h1140v12z'],...[600,648,696,744,792,840,888,936,984].flatMap((x,i)=>diya(x,142,(i+.4)/9))]},
  holi:{name:'Holi',on:moonDays('Holi','2027-03-22 2028-03-11 2029-03-01 2030-03-20'),draw:()=>[
    ['land0','M0 118q120-40 260-18t230-6 220 6 200-22 230 14v58H0z'],['leaf0','M0 136q160-32 330-14t310-4 260 4 240-16v44H0z'],
    ...[['#ff5fa2',742,84,30,.1],['#ffc93d',806,60,34,.28],['#3ec6a8',872,86,30,.46],['#5b8cff',926,58,28,.62],['#ff7a2f',690,56,24,.76],['#a86bff',838,14,34,.9]].flatMap(([c,x,y,r,at],i)=>[[c,dot(x,y,r)+dot(x-r*.8,y+r*.35,r*.62)+dot(x+r*.8,y+r*.3,r*.66)+dot(x+r*.2,y-r*.6,r*.6),{at,o:.8,move:['bob',i/6]}],[c,sparks(x,y,r*1.45,11,i),{at}]]),
    ['leaf1','M0 146q190-22 380-11t360 0 400-9v24H0z'],
    ...[[720,'#ff5fa2'],[776,'#ffc93d'],[832,'#3ec6a8'],[888,'#5b8cff'],[944,'#ff7a2f']].flatMap(([x,c])=>[[c,`M${x-17} 131q17-25 34 0z`],['#c98b4d',`M${x-20} 130h40q-3 13-12 13h-16q-9 0-12-13z`],['#e8b878',`M${x-21} 129h42v3h-42z`]]),['leaf2','M0 154v-8q260-10 540-4t600-4v16z']]},
  halloween:{name:'Halloween',night:1,noMoon:1,on:{'10-31':'Halloween'},draw:()=>[
    glow(842,34,78,{o:.5},'#f6e3a8'),['#f6e3a8',dot(842,34,30)],['#e6cd86',dot(832,28,5)+dot(852,42,7)+dot(848,20,3.500),{o:.7}],
    ['land0','M0 126q150-30 330-14t300-8 270 4 240-14v56H0z'],['land2','M900 134V84l-6 3 8-20 7 14V62l10-22 10 22v20h14V70l9-18 9 18v64z'],['#ffb347',box(914,68,7,10)+box(906,94,9,12)+box(928,94,9,12)+box(947,80,7,10),{move:['flick',.3]}],['#ffb347','M922 134v-14q5-6 10 0v14z',{at:.5}],
    ['land2','M676 134q4-26-6-44l-20-12 2-2 18 9-5-23 3-1 6 24 14-20 2 2-12 24q2 6 2 10l18-14 1.500 2-19 18q0 14 6 27z'],
    ['#0a0f24','M780 26q6-7 12 0 3-3 6 0 6-7 12 0-7 0-10 6-3-3-5 1-2-4-5-1-3-6-10-6zM740 58q5-6 10 0 2-2 4 0 5-6 10 0-6 0-8 5-2-2-4 1-2-3-4-1-2-5-8-5zM880-20q6-7 12 0 3-3 6 0 6-7 12 0-7 0-10 6-3-3-5 1-2-4-5-1-3-6-10-6z',{move:['bob',0]}],
    ['land1','M0 142q240-18 520-8t620-6v22H0z'],...pumpkin(738,143,1,.12),...pumpkin(772,146,.8,.3),...pumpkin(806,144,1.15,.48),...pumpkin(846,146,.85,.66),...pumpkin(880,144,1,.84),['land2','M0 154v-8q260-6 540-2t600-2v12z']]},
  kites:{name:'Kites',on:{'01-14':'Makar Sankranti','01-15':'Pongal'},draw:()=>kites(['#ff7a2f','#ffd27a'],['#e9604a','#ffb26b'],['#5b8cff','#a9c4ff'],['#3ec6a8','#b5f0dd'])},
  flagday:{name:'Tricolour kites',on:{'01-26':'Republic Day','08-15':'Independence Day'},draw:()=>kites(['#ff9933','#ffc48a'],['#ffffff','#e6ecf7'],['#138808','#58b84f'],['#ff9933','#ffffff'])},
  eid:{name:'Eid',night:1,noMoon:1,on:moonDays('Eid','2027-03-10 2027-03-11 2028-02-27 2028-02-28 2029-02-15 2029-02-16 2030-02-05 2030-02-06'),draw:()=>[
    ['land0','M0 126q150-26 330-14t300-6 270 4 240-12v52H0z'],['land1','M640 150v-34h22V96q0-22 24-32 24 10 24 32v20h36v34zM920 150v-34h30V98q0-20 22-30 22 10 22 30v18h30v34z'],
    ['land2','M746 150v-46h20q0-34 42-54 42 20 42 54h20v46zM716 150V54l6-12 6 12v96zM886 150V54l6-12 6 12v96zM806 50V36h4v14zM712 72h20v4h-20zM882 72h20v4h-20z'],
    glow(752,25,46,{o:.4},'#e8edff'),['#f3efd9','M757 12a13.500 13.500 0 1 0 8 19 11 11 0 0 1-8-19z'],['#ffd76a','M805 34q-5-8 4-12-5 7 4 10-4 5-8 2z'],['#ffdc85','M798 150v-20q10-14 20 0v20zM768 126q5-7 10 0v14h-10zM838 126q5-7 10 0v14h-10zM680 116q6-8 12 0v14h-12zM966 116q6-8 12 0v14h-12z'],
    ...lantern(624,40,'#e9604a',.1,0),...lantern(670,10,'#3ec6a8',.3,.4),...lantern(940,34,'#5b8cff',.5,.2),...lantern(984,14,'#ff8a5b',.7,.6),...lantern(1030,40,'#a86bff',.88,.3),
    ['land2','M0 154v-10q300-6 600-2t540-2v14z']]},
  birthday:{name:'Birthday',draw:()=>[
    ['land0','M0 118q120-46 260-20t230-6 220 6 200-22 230 14v60H0z'],['leaf0','M0 136q160-32 330-14t310-4 260 4 240-16v44H0z'],
    ...balloonAt(676,56,'#ff7a6b',0),...balloonAt(704,36,'#ffc93d',.4),...balloonAt(730,62,'#5b8cff',.7),...balloonAt(930,42,'#3ec6a8',.2),...balloonAt(958,62,'#ff7fb0',.55),
    ['leaf1','M0 146q190-20 380-10t360 0 400-9v23H0z'],['#dfe6f5','M768 142h118v4H768z'],
    ['#ffb3c7',box(782,118,90,24)],['#fff',`M782 118h90v6q-5 6-10 0-5 7-10 0-5 6-10 0-5 7-10 0-5 6-10 0-5 7-10 0-5 6-10 0-5 7-10 0-5 6-10 0z`],['#ffd9a8',box(796,98,62,20)],['#fff','M796 98h62v5q-5 6-10 0-5 7-10.500 0-5 6-10.500 0-5 7-10.500 0-5 6-10.500 0-5 7-10 0z'],
    ...[806,817,827,837,848].flatMap((x,i)=>[[['#5b8cff','#ff7a6b','#3ec6a8','#ff7a6b','#5b8cff'][i],box(x-1.5,84,3,14)],['#ffb347',`M${x} 72q4 5 2.500 9-2.500 3-5 0-1.500-4 2.500-9z`,{at:(i+.4)/5,move:['flick',i/5]}],glow(x,78,13,{at:(i+.4)/5})]),
    ['leaf2','M0 154v-8q260-10 540-4t600-4v16z']]},
  plain:{name:'Just sky',weather:'none',draw:()=>[]},
};
function kites(a,b,c,e){return [
  ['land0','M0 122q150-30 330-14t300-6 270 4 240-14v58H0z'],...kite(690,40,1.1,...a,0),...kite(930,30,1.3,...b,.4),...kite(760,-52,1.2,...c,.7),...kite(890,-80,1.1,...e,.2),...kite(980,70,.8,...c,.55),
  {from:[847.3,74.8],to:[862.8,33],layers:[['#fff','M0 0-29.7 80',{s:.8,o:.7}],[a[0],'M0-17 12-2 0 18z'],[b[0],'M0-17-12-2 0 18z'],['#fff','M0 18q6 6 0 12t0 12',{s:1.2,o:.85}]]},
  ['land1','M560 150v-28h70v-14h54v18h60v-24h76v20h60v-14h64v22h70v-16h126v36z'],['land2','M560 150v-12h580v12zM0 150v-6h560v6zM652 108V92h3v16zM644 92h19v3h-19zM900 109V90h3v19z'],
  ['lamp',[574,592,646,662,762,780,798,894,912,976,994].map(x=>box(x,127,7,7)).join(''),{when:'dark',o:.85}],['ink','M823 122l2-12h4l3 12h-3l-2-8-2 8zM822 110q0-10 5-10t5 10z'],['#ff7a2f','M822 110q0-10 5-10t5 10z'],['#f2c9a5',dot(827,96,3.4)],['#f2c9a5','M831 104l8-7',{s:1.8}]];}

export const SCENES=Object.entries(DRAW).map(([key,{draw:_draw,...facts}])=>({key,...facts}));
/** Its name, sky and usual weather. */
export const about=key=>DRAW[key]||{};
const built=new Map();
/** The layers of a scene. */
export function layersOf(key){if(!built.has(key))built.set(key,(DRAW[key]||DRAW.peak).draw());return built.get(key);}
