/* The landscapes as plain data, so the desktop and the phone draw the same ones.
   Every scene sits on a 1140 by 150 grid with open sky above it, down to -330.
   Text covers the left, so the subject stands between 600 and 990.

   A layer is [colour, path, options]. A colour is a hex value or a name from COLORS,
   which changes with the time of day. Options:
     o  opacity           s  line width, drawn as a line
     e  even-odd fill     at shown brightly once progress passes this share
     dark  only when it is not daytime
     move [name, delay]   a small loop: bob, wave, flick, burst, steam, star, beam
   {from,to,layers,move} is the part that travels with progress. */
import {kindOf} from './kinds.mjs';

export const SKIES={night:['#0b1230','#1d2f63','#37508f'],dawn:['#23356f','#c76f7f','#ffc58a'],day:['#1f5fc4','#5b9ae8','#b9dcff'],dusk:['#2a2a66','#b3577f','#ffb070']};
const byPhase=(name,night,dawn,day,dusk)=>Object.fromEntries(night.map((_,i)=>[name+i,{night:night[i],dawn:dawn[i],day:day[i],dusk:dusk[i]}]));
export const COLORS={
  ...byPhase('land',['#22346b','#16244f','#0c1638'],['#7d5c8c','#4b4275','#2b2b57'],['#7ba6dc','#3f73b5','#234f88'],['#7b4c80','#4a3568','#292250']),
  ...byPhase('sea',['#22417f','#173064','#0d1d44'],['#b98299','#7d6392','#46417a'],['#4f97de','#2f78c6','#1f5a9d'],['#a9647f','#6b477c','#382c5e']),
  ...byPhase('leaf',['#1d3f5c','#143049','#0b1f34'],['#6f6f7f','#4a5570','#2c3a55'],['#69b08d','#3f8c70','#246553'],['#6d5870','#48465f','#2a2f49']),
  ...byPhase('snow',['#8ea6da','#6480bd','#40599a'],['#f3dce2','#d3b4c8','#a38db4'],['#ffffff','#e3eefc','#c3d8f3'],['#e9cbd6','#bf9bb8','#8a719d']),
  ...byPhase('dune',['#4f4a74','#39355f','#242249'],['#e0a184','#b9776f','#7c5067'],['#f2cf94','#e0ae6c','#c48a4d'],['#d98d6c','#a8605f','#6c3f58']),
  ...byPhase('wall',['#1c2550','#131a3d','#0a0f29'],['#5a4a72','#443a62','#2b2648'],['#40639c','#305084','#213a66'],['#4d3a66','#392c53','#231c3b']),
  lamp:{night:'#ffe08a',dawn:'#ffe08a',day:'#dcebff',dusk:'#ffe08a'},
  cloud:{night:'#7488bd',dawn:'#ffe9e4',day:'#ffffff',dusk:'#ffdccb'},
};
export const DIM='#8fa6d8';

const r1=n=>Math.round(n*10)/10;
const dot=(x,y,r)=>`M${r1(x-r)} ${r1(y)}a${r} ${r} 0 1 0 ${r1(2*r)} 0a${r} ${r} 0 1 0 ${r1(-2*r)} 0z`;
const box=(x,y,w,h)=>`M${r1(x)} ${r1(y)}h${r1(w)}v${r1(h)}h${r1(-w)}z`;
const pine=(x,y,s=1)=>`M${x} ${r1(y-26*s)}l${r1(7*s)} ${r1(11*s)}h${r1(-3*s)}l${r1(6*s)} ${r1(10*s)}h${r1(-20*s)}l${r1(6*s)} ${r1(-10*s)}h${r1(-3*s)}z`;
const pines=list=>list.map(p=>pine(...p)).join('');
const rays=(x,y,a,b,n,turn=0)=>Array.from({length:n},(_,i)=>{const t=turn+i*2*Math.PI/n,c=Math.cos(t),s=Math.sin(t);return `M${r1(x+a*c)} ${r1(y+a*s)}L${r1(x+b*c)} ${r1(y+b*s)}`;}).join('');
const sparks=(x,y,r,n,turn=0)=>Array.from({length:n},(_,i)=>{const t=turn+i*2*Math.PI/n;return dot(x+r*Math.cos(t),y+r*Math.sin(t),1.3);}).join('');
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
  ['land2','M0 150v-5q300-8 600-3t540-3v11z']];

const cabinAt=(x,y)=>[
  ['#6a4636',`M${x} ${y}v-24h46v24z`],['#8a5a42',`M${x} ${y-6}h46v1.500h-46zM${x} ${y-12}h46v1.500h-46zM${x} ${y-18}h46v1.500h-46z`],
  ['#4a2f2a',box(x+33,y-46,6,14)],['snow0',`M${x-7} ${y-22}l30-20 30 20-3 3-27-17-27 17z`],['#fff',box(x+32,y-48,8,3)],
  ['lamp',box(x+7,y-17,10,9)+box(x+31,y-17,9,9)],['#4a2f2a',box(x+20,y-15,8,15)],
  ['cloud',`M${x+34} ${y-52}q-4-6 2-9 1-6 7-5 6-3 9 2 6 1 4 6-2 5-8 5h-10q-3 1-4 1z`,{o:.55,move:['steam',0]}]];
const snowHills=()=>[
  ['snow2','M0 122 90 88l80 26 120-56 110 48 120-34 90 30 120-64 110 60 90-34 100 40 110-30v80H0z'],
  ['snow1','M0 136q180-38 360-16t330-8 260 6 190-14v46H0z']];
const camel=(x,y)=>`M${x} ${y}v-9q-1-6 4-7l3-5q3-3 6 0l3 4 4 1 3-9q1-3 5-3l3 2-1 2h-4l-2 11q0 5-4 6v7h-1.800v-7h-9v7h-1.800v-7l-3-1-2 1v7z`;
const kite=(x,y,s,a,b,delay)=>[[a,`M${x} ${y-13*s}l${9*s} ${11*s}-${9*s} ${15*s}z`,{move:['bob',delay]}],[b,`M${x} ${y-13*s}l-${9*s} ${11*s} ${9*s} ${15*s}z`,{move:['bob',delay]}],['#fff',`M${x} ${y+13*s}q${5*s} ${5*s} 0 ${10*s}t0 ${10*s}`,{s:1,o:.8,move:['bob',delay]}]];
const diya=(x,y,at)=>[['#a8492f',`M${x-9} ${y-5}q9 5 18 0-1 8-9 8t-9-8z`],['#ffb347',`M${x} ${y-17}q5 6 3 10-3 4-6 0-2-4 3-10z`,{at,move:['flick',x%7/7]}],['#fff3b0',`M${x} ${y-12}q2 3 1 5-1 2-2 0-1-2 1-5z`,{at}],['#ffb347',dot(x,y-10,13),{at,o:.14}]];
const pumpkin=(x,y,s,at)=>[['#e8772e',`M${x-10*s} ${y}q-7-7 0-14 10-5 20 0 7 7 0 14-10 3-20 0z`],['#c45a1c',`M${x-3*s} ${y+1}q-4-8 0-15.500 3-1 6 0 4 7.500 0 15.500-3 1-6 0z`],['#4d6b34',box(x-1.2,y-19,2.6,5)],['#ffe27a',`M${x-6*s} ${y-9}l3-3 3 3zM${x+1*s} ${y-9}l3-3 3 3zM${x-6*s} ${y-6}h12l-2 3-2-1-2 2-2-2-2 1z`,{at,move:['flick',x%5/5]}]];
const lantern=(x,y,color,at,delay)=>[['#d9b45a',`M${x}-330V${y-10}`,{s:1,o:.7}],['#d9b45a',`M${x-5} ${y-8}l5-5 5 5zM${x-4} ${y+11}h8l-4 6z`],[color,`M${x-7} ${y-2}l3-6h8l3 6-3 13h-8z`],['#fff0b0',`M${x-3.500} ${y-1}h7l-1.500 9h-4z`,{at,move:['flick',delay]}],['#ffd97a',dot(x,y+3,17),{at,o:.13}]];
const balloonAt=(x,y,color,delay)=>[['#ffffff',`M${x} ${y+13}q4 12 0 24t0 22`,{s:.9,o:.55,move:['bob',delay]}],[color,`M${x} ${y-13}q11 0 11 12 0 9-9 14h-4q-9-5-9-14 0-12 11-12z`,{move:['bob',delay]}],['#ffffff',`M${x-5} ${y-7}q-3 4-1 8`,{s:1.6,o:.6,move:['bob',delay]}]];

const ARCHES=Array.from({length:32},(_,i)=>i*36-8);
const DRAW={
  peak:['Summit',()=>[
    ['land0','M0 128 120 92l90 26 130-48 120 50 110-32 130 40 150-22 140 20 150-46v70H0z'],
    ['#f4f8ff','M840 34q8-9 16 0l118 116H712z'],['#9db9ea','M848 30q5 0 8 4l118 116H872l-34-46 18-26z'],
    ['land1','M0 142q150-34 330-14t330 8 250 2 230-20v32H0z'],['land2','M0 150v-6q260-16 520-4t620-8v18z'],
    {from:[712,142],to:[840,38],layers:[['#fff','M0 2v-23',{s:2.2}],['#ff7a2f','M1-21 17-15.500 1-10z',{move:['wave',0]}]]}]],
  sea:['Lighthouse',()=>[
    ['land0','M0 104q90-30 190-20t150 20zM420 104q70-22 140-14t110 14z'],['sea0','M0 102h1140v48H0z'],
    ['#ffe9ad','M914 47 640 22v52z',{o:.26,dark:1,move:['beam',0],mid:[920,48]}],
    ['land1','M868 150q8-38 34-46 30-10 62 0 60 8 100 2t76-14v58z'],['#f4f8ff','M908 104l4-46h16l4 46z'],
    ['#e9604a','M910 82l1.300-12h17.400l1.300 12zM907.700 104l1-10h22.600l1 10zM911 44q9-10 18 0z'],['#26365f','M909 58h22v-3h-22zM913 55V44h14v11z'],['lamp','M915.500 53v-7h9v7z'],
    ['#fff','M500 114h34v1.600h-34zM596 122h50v1.600h-50zM742 111h38v1.600h-38zM812 124h28v1.600h-28zM330 118h44v1.600h-44zM120 112h52v1.600h-52z',{o:.34}],
    {from:[560,122],to:[842,122],move:['bob',0],layers:[['#fff','M1-40v32h20Q18-28 1-40z'],['#ffb26b','M-2-34v26h-14q3-17 14-26z'],['#3b2a3f','M-.5-42v37',{s:1.6}],['#7c3f36','M-20-6h44q-4 11-12 11h-22q-8 0-10-11z']]},
    ['sea1','M0 128q48-8 95 0t95 0 95 0 95 0 95 0 95 0 95 0 95 0 95 0 95 0 95 0 95 0v22H0z'],['sea2','M0 142q60-8 120 0t120 0 120 0 120 0 120 0 120 0 120 0 120 0 120 0 60-4v12H0z']]],
  city:['City',()=>skyline()],
  balloon:['Balloon',()=>[
    ['land0','M0 118q120-46 260-20t230-6 220 6 200-22 230 14v60H0z'],['leaf0','M0 134q160-36 330-16t310-4 260 4 240-18v50H0z'],
    {from:[700,112],to:[846,50],move:['bob',0],layers:[['#ff8a5b','M0-44c17 0 26 12 26 25C26-6 14 4 6 12H-6C-14 4-26-6-26-19c0-13 9-25 26-25z'],['#ffd27a','M0-44c8 0 12 12 12 25C12-6 7 4 3 12h-6C-7 4-12-6-12-19c0-13 4-25 12-25z'],['#fff','M0-44c2.600 0 4 12 4 25S2.500 4 1 12h-2C-2.500 4-4-6-4-19s1.400-25 4-25z',{o:.9}],['#5b3a2e','M-5 12l1 7M5 12l-1 7',{s:1}],['#8a5a3c','M-5.500 19h11l-1 8h-9z']]},
    ['leaf1',pines([[604,134,.9],[628,137,1.1],[650,135,.8],[936,132,1],[962,134,1.25],[990,131,.9],[1046,130,1.1],[1072,132,.8],[388,136,1],[410,138,.8]])],
    ['leaf1','M0 146q190-24 380-12t360 0 400-10v26H0z'],['leaf2','M0 150v-4q260-14 540-6t600-6v16z'],['#fff','M790 132v-9l8-6 8 6v9z',{o:.85}],['#e9604a','M787 124l11-9 11 9-2 2-9-7-9 7z']]],
  train:['Viaduct',()=>[
    ['land0','M0 120 130 74l100 34 120-56 140 58 130-50 110 44 130-62 120 52 160-40v76H0z'],['#f4f8ff','M350 52l26 11-13 6-11-5-9 8-14-5zM860 32l24 11-12 7-10-6-10 7-13-5z',{o:.9}],
    ['land1','M0 136q200-26 430-10t710-8v32H0z'],
    {from:[610,101],to:[900,101],layers:[['cloud','M10-24q5-9 12-4 8-6 13 1 9 0 8 7H12q-5-1-2-4z',{o:.6,move:['steam',0]}],['#e9604a','M-26 0v-15h10v-6h16v6h14q10 1 13 15z'],['#26365f','M10-15v-8h6v8zM-28 0h57v3h-57z'],['lamp','M-13-17h10v7h-10z'],
      ['#ffb26b',[-66,-104,-142].map(x=>`M${x} 0v-17q0-2 2-2h30q2 0 2 2V0z`).join('')],['lamp',[-66,-104,-142].map(x=>`M${x+4}-14h7v7h-7zM${x+14}-14h7v7h-7zM${x+24}-14h7v7h-7z`).join('')],['#26365f',[-66,-104,-142].map(x=>`M${x-3} 0h40v3h-40z`).join('')]]},
    ['#dfe6f5','M0 104h1140v7H0z'+ARCHES.map(x=>`M${x} 150v-26q0-13 14-13h8q14 0 14 13v26h-5v-24q0-10-13-10t-13 10v24z`).join(''),{o:.9}],['land2','M0 150v-5q260-14 520-5t620-7v17z']]],
  camp:['Campsite',()=>[
    ['land0','M0 118 110 80l100 30 130-58 130 56 110-36 120 34 130-60 120 54 100-30 90 26v58H0z'],['leaf0',pines([[560,124,1.5],[590,126,1.9],[622,124,1.4],[930,122,1.9],[958,124,2.4],[992,122,1.8],[1024,124,2.2],[1062,122,1.7],[1098,124,2],[300,126,1.7],[332,126,1.3]])+'M0 128q300-16 600-8t540-6v36H0z'],
    ['leaf1','M0 140q240-20 520-10t620-8v28H0z'],
    ['#ff8a5b','M772 138l44-46 46 46z'],['#d9623f','M816 92l46 46h-22z'],['#3b2a3f','M802 138l14-28 13 28z'],['lamp','M806 138l10-22 9 22z',{dark:1,o:.9}],['#ffffff','M816 92v-5M772 138l-9 4M862 138l10 4',{s:1.2,o:.7}],
    ['#ffb347',dot(906,128,26),{dark:1,o:.13,move:['flick',.2]}],['#7c4a34','M894 139l24-6 1 3-24 6zM918 139l-24-6-1 3 24 6z'],['#ff8a3d','M906 108q10 11 7 20-7 8-14 0-4-9 7-20z',{move:['flick',0]}],['#ffe27a','M906 118q5 6 3 11-3 4-6 0-2-5 3-11z',{move:['flick',.4]}],
    {from:[612,138],to:[752,138],layers:[['#26365f','M-1 0l2-11h4l3 11h-3l-2-7-2 7z'],['#ff7a2f','M-1-11q-1-12 4-12t4 12z'],['#4d9d7c','M-6-13v-8q0-2 3-2h2v11z'],['#f2c9a5',dot(4,-27,3.4)],['#26365f','M0-28q1-5 5-4 3 1 3 3z'],['#8a5a3c','M10-16 12 0',{s:1.4}]]},
    ['leaf2','M0 150v-5q260-12 540-5t600-6v16z']]],
  rocket:['Launch',()=>[
    ['land0','M0 126q150-26 330-14t300-6 270 4 240-12v52H0z'],['land1','M0 140q280-14 560-8t580-6v24H0z'],
    ['#7c88a8','M868 140V52h5v88zM886 140V52h5v88z'],['#7c88a8','M870 60l18 14M888 60 870 74M870 82l18 14M888 82 870 96M870 104l18 14M888 104 870 118M850 62h20M850 88h20M850 112h20',{s:1.8}],['#ff6b5e',dot(879,48,2.4),{move:['star',0]}],
    ['cloud',`M790 142q-8-12 6-15 3-11 15-7 7-9 18-3 12-8 20 2 13-3 15 8 12 3 6 15z`,{o:.75}],
    {from:[832,128],to:[832,44],layers:[['#ffb347','M-6 0Q0 34 6 0z',{move:['flick',0]}],['#fff3b0','M-3 0q3 18 6 0z',{move:['flick',.3]}],['#e9604a','M-7-12l-8 13 9-3zM7-12l8 13-9-3z'],['#f4f8ff','M0-50q10 12 9 30l-2 20H-7l-2-20q-1-18 9-30z'],['#c9d7f2','M0-50q10 12 9 30l-2 20H2Z'],['#e9604a','M0-50q5 6 7 13H-7q2-7 7-13z'],['#26365f',dot(0,-24,4.6)],['#8fd0ff',dot(0,-24,3)]]},
    ['land2','M0 150v-5q300-8 600-3t540-3v11zM780 144h120v-4H780z']]],
  island:['Island',()=>[
    ['land0','M470 104q60-18 130-12t90 12zM980 104q60-24 160-16v16z'],['sea0','M0 102h1140v48H0z'],['#fff','M520 112h40v1.600h-40zM610 120h52v1.600h-52zM300 116h50v1.600h-50zM1000 114h46v1.600h-46z',{o:.36}],
    {from:[560,124],to:[748,124],move:['bob',0],layers:[['#ff7a2f','M-30-4q30 9 60 0-6 9-30 9t-30-9z'],['#26365f','M-3-3v-11q0-4 4-4t4 4v11z'],['#f2c9a5',dot(1,-22,3.6)],['#f4f8ff','M-16-18 18 0',{s:1.8}],['#ffd27a','M-20-21l5 2-2 4-5-2zM16-3l5 2-2 4-5-2z']]},
    ['dune1','M756 134q26-22 96-22t112 22z'],['dune0','M772 128q26-15 80-15 48 0 80 15z'],
    ['#8a5a3c','M842 120q6-30 22-50l4 2q-14 22-18 49zM884 121q0-22-8-37l3.500-1q9 16 10 38z'],
    ['leaf1','M866 71q-22-13-36 4 18-7 36-2zM866 71q-10-22-30-17 19 5 28 19zM866 71q6-23 28-19-17 6-26 20zM866 71q22-10 34 8-16-9-34-6zM866 71q14 6 14 24-7-14-16-22zM877 84q-14-8-23 3 12-4 23-1zM877 84q4-15 19-12-12 4-17 13zM877 84q14-5 22 7-11-6-22-5z'],
    ['#7c4a34',dot(864,74,2.4)+dot(869,75,2.4)],['#e9604a','M906 98q14-12 28 2z'],['#fff','M915 94q5-3 10 1l-3 4z'],['#8a5a3c','M920 96l-4 27',{s:1.6}],
    ['sea1','M0 134q48-7 95 0t95 0 95 0 95 0 95 0 95 0 95 0 95 0 95 0 95 0 95 0 95 0v16H0z'],['sea2','M0 144q60-6 120 0t120 0 120 0 120 0 120 0 120 0 120 0 120 0 120 0 60-3v9H0z']]],
  desk:['Study desk',()=>[
    ['land0','M640 106V84l40-18 46 20 50-28 60 26 54-14v36z'],['leaf0',pines([[668,104,.9],[690,104,1.2],[838,104,1.1],[862,104,.8]])],
    ['wall0','M0-330h1140v480H0zM640-60v164h250V-60z',{e:1}],['wall1','M632-68h266v8H632zM632-60h8v164h-8zM890-60h8v164h-8zM762-60h6v164h-6zM640 30h250v5H640z'],['wall1','M624 104h282v7H624z'],
    ['#ffe9ad','M964 62l-52 66h122l-46-66z',{o:.2,dark:1}],['wall2','M0 128h1140v22H0z'],
    ['#26365f','M986 128v-3h26v3zM998 125 984 86l4-1 14 40z'],['#ff8a5b','M968 82q2-20 22-18l14 10-24 22z'],['lamp',dot(980,90,4)],
    ['#7fa7e8',box(700,119,62,9),{at:.12}],['#ffb26b',box(706,111,54,8),{at:.3}],['#69b08d',box(699,102,60,9),{at:.48}],['#e9604a',box(708,95,48,7),{at:.66}],['#f4f8ff',box(702,87,52,8),{at:.84}],
    ['#e9604a','M806 112h20v13q0 3-3 3h-14q-3 0-3-3z'],['#e9604a','M826 115q8 0 8 5t-8 5',{s:2.2}],['cloud','M812 108q-4-5 0-9t0-9M820 108q-4-5 0-9t0-9',{s:1.6,o:.6,move:['steam',0]}],
    ['#8a5a3c','M604 128l-3-18h24l-3 18z'],['leaf1','M613 110q-20-6-18-26 16 6 18 26zM613 110q-4-26 8-36 8 18-8 36zM613 110q4-18 22-18-4 16-22 18z']]],
  cabin:['Snow cabin',()=>[
    ['#6fe3b4','M560-30q80 40 170 6t160 10 190-16v44q-90-14-190 4t-170-8-160 2z',{o:.2,dark:1,move:['wave',0]}],['#8fb4ff','M600-6q90 26 160 2t150 6 170-10v26q-80-8-170 4t-150-4-160 0z',{o:.18,dark:1,move:['wave',.5]}],
    ...snowHills(),['leaf0',pines([[930,128,1.6],[956,130,2],[984,128,1.5],[1040,128,1.9],[1066,130,1.5],[600,130,1.3],[330,132,1.5]])],['snow0',pines([[930,110,.8],[956,106,1],[984,111,.8],[1040,106,1],[1066,112,.8]]),{o:.75}],
    ...cabinAt(850,130),
    {from:[640,122],to:[812,134],layers:[['#26365f','M-14 2h28q4 0 6-3',{s:1.8}],['#26365f','M-4 1l2-9h4l3 9z'],['#ff7a2f','M-3-8q-1-11 4-11t4 11z'],['#f2c9a5',dot(2,-22,3.2)],['#e9604a','M-2-22q0-5 4-5t4 5zM-2-17l-8 4 1-3 7-4z'],['#8a5a3c','M6-13 13 1M-2-13-10 1',{s:1.2}]]},
    ['snow0','M0 144q220-18 480-8t660-8v22H0z']]],
  desert:['Caravan',()=>[
    ['dune2','M0 112q120-34 260-14t240-4 230-2 210-10 200 8v60H0z',{o:.55}],['dune1','M880 116l54-46 58 46z'],['dune2','M934 70l58 46h-34z'],
    ['dune0','M0 130q170-34 360-14t330-2 250 2 200-14v48H0z'],
    {from:[600,126],to:[840,120],layers:[['#5a3a34',camel(0,0)],['#e9604a','M7-15h10v5H7z'],['#5a3a34',camel(-36,1)],['#4d9d7c','M-29-14h10v5h-10z'],['#5a3a34',camel(-72,0)],['#ffd27a','M-65-15h10v5h-10z']]},
    ['leaf1','M1006 118q2-18-4-34h4q6 16 4 34zM1004 84q-14-8-22 4 11-4 22-2zM1004 84q-4-14-18-12 11 4 16 13zM1004 84q6-14 18-10-12 3-16 11zM1004 84q14-5 21 7-10-6-21-5z'],
    ['dune1','M0 142q240-24 480-8t660-10v26H0z'],['dune2','M0 150v-4q260-14 520-5t620-7v16z',{o:.8}]]],
  newyear:['Fireworks',()=>[...burst(760,4,46,'#ff8a5b',.02,0),...burst(910,22,34,'#7fd3ff',.22,.35),...burst(660,34,28,'#ffd76a',.42,.6),...burst(848,-58,56,'#ff7fb0',.6,.2),...burst(700,-96,48,'#8df0b5',.75,.5),...burst(1010,-14,40,'#c9a2ff',.88,.75),...skyline()],{night:1}],
  christmas:['Christmas',()=>[
    ...snowHills(),['leaf0',pines([[1010,128,1.7],[1040,130,2.1],[1072,128,1.6],[610,130,1.5],[636,130,1.1]])],...cabinAt(880,130),
    {from:[610,66],to:[760,30],move:['bob',0],layers:[['#e9604a','M-26-2q-3-12 4-13l3 7h17q3-8 8-6-1 8-5 12z'],['#ffd27a','M-28 3q18 4 36 0 5-2 4-6',{s:1.5}],['#f2c9a5',dot(-9,-16,3)],['#c93d2f','M-14-9q1-6 5-6t5 6zM-12-18q3-6 8-2l-2 1z'],['#ffd27a','M8-5h34',{s:.9}],['#7c4a34','M22-3l2-5h9l4-6 4 2-2 3-3 3v3l3 5h-1.500l-4-5h-7l-3 5h-1.500zM44-7l2-5h9l4-6 4 2-2 3-3 3v3l3 5h-1.500l-4-5h-7l-3 5h-1.500z']]},
    ['#2f7d5e',pine(814,142,3.4)],['#3f9a74',pine(814,118,2.3)],['#8a5a3c',box(810,140,8,7)],['#ffd76a','M814 48l3 7 7 .6-5.500 4.600 1.700 7L814 63.400 807.800 67.200l1.700-7L804 55.600l7-.6z',{at:.94,move:['star',0]}],
    ['#ff6b5e',dot(806,136,2.4)+dot(826,122,2.4)+dot(812,98,2.2),{at:.15}],['#ffd76a',dot(822,137,2.4)+dot(804,120,2.4)+dot(818,84,2),{at:.4}],['#7fd3ff',dot(814,128,2.4)+dot(816,110,2.2)+dot(794,138,2.2),{at:.65}],
    ['snow0','M0 146q220-14 480-6t660-7v17H0z'],['#c93d2f',box(836,134,12,10)],['#ffd27a',box(841,134,2,10)+box(836,138,12,2)],['#4f86d9',box(774,136,10,8)],['#fff',box(778,136,2,8)]],{weather:'snow'}],
  diwali:['Diwali',()=>[...burst(790,10,40,'#ffb347',.1,0),...burst(930,28,30,'#ff7fb0',.35,.4),...burst(690,-60,46,'#8df0b5',.6,.2),...burst(880,-90,50,'#c9a2ff',.85,.6),
    ['land0','M0 150v-40h60V94h46v22h52V88h40v30h60V98h50v24h70v28zM540 150V92h46V74h50v28h40V66h62v40h46V80h56v30h42V62h58v44h50V84h52v28h38V94h60v56z'],['land1','M590 150v-40l28-14 28 14v40zM700 150v-54h66v54zM800 150v-38l34-18 34 18v38zM910 150v-60h54v60zM1010 150v-44l30-14 30 14v44z'],
    ['#ffdc85',box(612,118,12,14)+box(714,106,12,14)+box(740,106,12,14)+box(828,116,12,14)+box(922,102,11,13)+box(942,102,11,13)+box(1034,114,12,14)],
    ['#ffd76a',[700,714,728,742,756].map(x=>dot(x+5,95,1.8)).join('')+[910,922,934,946,958].map(x=>dot(x+3,89,1.8)).join(''),{move:['star',0]}],['#ff7fb0',[707,721,735,749].map(x=>dot(x+5,97,1.8)).join('')+[916,928,940,952].map(x=>dot(x+3,91,1.8)).join(''),{move:['star',.5]}],
    ['land2','M0 150v-12h1140v12z'],...[600,648,696,744,792,840,888,936,984].flatMap((x,i)=>diya(x,142,(i+.4)/9))],{night:1}],
  holi:['Holi',()=>[
    ['land0','M0 118q120-40 260-18t230-6 220 6 200-22 230 14v58H0z'],['leaf0','M0 136q160-32 330-14t310-4 260 4 240-16v44H0z'],
    ...[['#ff5fa2',742,84,30,.1],['#ffc93d',806,60,34,.28],['#3ec6a8',872,86,30,.46],['#5b8cff',926,58,28,.62],['#ff7a2f',690,56,24,.76],['#a86bff',838,14,34,.9]].flatMap(([c,x,y,r,at],i)=>[[c,dot(x,y,r)+dot(x-r*.8,y+r*.35,r*.62)+dot(x+r*.8,y+r*.3,r*.66)+dot(x+r*.2,y-r*.6,r*.6),{at,o:.62,move:['bob',i/6]}],[c,sparks(x,y,r*1.45,11,i),{at}]]),
    ['leaf1','M0 146q190-22 380-11t360 0 400-9v24H0z'],
    ...[[720,'#ff5fa2'],[776,'#ffc93d'],[832,'#3ec6a8'],[888,'#5b8cff'],[944,'#ff7a2f']].flatMap(([x,c])=>[[c,`M${x-17} 131q17-25 34 0z`],['#c98b4d',`M${x-20} 130h40q-3 13-12 13h-16q-9 0-12-13z`],['#e8b878',`M${x-21} 129h42v3h-42z`]]),['leaf2','M0 150v-4q260-10 540-4t600-4v12z']]],
  halloween:['Halloween',()=>[
    ['#f6e3a8',dot(842,34,30)],['#e6cd86',dot(832,28,5)+dot(852,42,7)+dot(848,20,3.500),{o:.7}],
    ['land0','M0 126q150-30 330-14t300-8 270 4 240-14v56H0z'],['land2','M900 134V84l-6 3 8-20 7 14V62l10-22 10 22v20h14V70l9-18 9 18v64z'],['#ffb347',box(914,68,7,10)+box(906,94,9,12)+box(928,94,9,12)+box(947,80,7,10),{move:['flick',.3]}],['#ffb347','M922 134v-14q5-6 10 0v14z',{at:.5}],
    ['land2','M676 134q4-26-6-44l-20-12 2-2 18 9-5-23 3-1 6 24 14-20 2 2-12 24q2 6 2 10l18-14 1.500 2-19 18q0 14 6 27z'],
    ['#0a0f24','M780 26q6-7 12 0 3-3 6 0 6-7 12 0-7 0-10 6-3-3-5 1-2-4-5-1-3-6-10-6zM740 58q5-6 10 0 2-2 4 0 5-6 10 0-6 0-8 5-2-2-4 1-2-3-4-1-2-5-8-5zM880-20q6-7 12 0 3-3 6 0 6-7 12 0-7 0-10 6-3-3-5 1-2-4-5-1-3-6-10-6z',{move:['bob',0]}],
    ['land1','M0 142q240-18 520-8t620-6v22H0z'],...pumpkin(738,143,1,.12),...pumpkin(772,146,.8,.3),...pumpkin(806,144,1.15,.48),...pumpkin(846,146,.85,.66),...pumpkin(880,144,1,.84),['land2','M0 150v-4q260-6 540-2t600-2v8z']],{night:1,noMoon:1}],
  kites:['Kites',()=>kites(['#ff7a2f','#ffd27a'],['#e9604a','#ffb26b'],['#5b8cff','#a9c4ff'],['#3ec6a8','#b5f0dd'])],
  flagday:['Tricolour kites',()=>kites(['#ff9933','#ffc48a'],['#ffffff','#e6ecf7'],['#138808','#58b84f'],['#ff9933','#ffffff'])],
  eid:['Eid',()=>[
    ['land0','M0 126q150-26 330-14t300-6 270 4 240-12v52H0z'],['land1','M640 150v-34h22V96q0-22 24-32 24 10 24 32v20h36v34zM920 150v-34h30V98q0-20 22-30 22 10 22 30v18h30v34z'],
    ['land2','M746 150v-46h20q0-34 42-54 42 20 42 54h20v46zM716 150V54l6-12 6 12v96zM886 150V54l6-12 6 12v96zM806 50V36h4v14zM712 72h20v4h-20zM882 72h20v4h-20z'],
    ['#ffd76a','M805 34q-5-8 4-12-5 7 4 10-4 5-8 2z'],['#ffdc85','M798 150v-20q10-14 20 0v20zM768 126q5-7 10 0v14h-10zM838 126q5-7 10 0v14h-10zM680 116q6-8 12 0v14h-12zM966 116q6-8 12 0v14h-12z'],
    ...lantern(624,40,'#e9604a',.1,0),...lantern(666,20,'#3ec6a8',.3,.4),...lantern(940,34,'#5b8cff',.5,.2),...lantern(984,14,'#ff8a5b',.7,.6),...lantern(1030,40,'#a86bff',.88,.3),
    ['land2','M0 150v-6q300-6 600-2t540-2v10z']],{night:1,moon:'crescent'}],
  birthday:['Birthday',()=>[
    ['land0','M0 118q120-46 260-20t230-6 220 6 200-22 230 14v60H0z'],['leaf0','M0 136q160-32 330-14t310-4 260 4 240-16v44H0z'],
    ...balloonAt(676,56,'#ff7a6b',0),...balloonAt(704,36,'#ffc93d',.4),...balloonAt(730,62,'#5b8cff',.7),...balloonAt(930,42,'#3ec6a8',.2),...balloonAt(958,62,'#ff7fb0',.55),
    ['leaf1','M0 146q190-20 380-10t360 0 400-9v23H0z'],['#dfe6f5','M768 142h118v4H768z'],
    ['#ffb3c7',box(782,118,90,24)],['#fff',`M782 118h90v6q-5 6-10 0-5 7-10 0-5 6-10 0-5 7-10 0-5 6-10 0-5 7-10 0-5 6-10 0-5 7-10 0-5 6-10 0z`],['#ffd9a8',box(796,98,62,20)],['#fff','M796 98h62v5q-5 6-10 0-5 7-10.500 0-5 6-10.500 0-5 7-10.500 0-5 6-10.500 0-5 7-10 0z'],
    ...[806,817,827,837,848].flatMap((x,i)=>[[['#5b8cff','#ff7a6b','#3ec6a8','#ff7a6b','#5b8cff'][i],box(x-1.5,84,3,14)],['#ffb347',`M${x} 72q4 5 2.500 9-2.500 3-5 0-1.500-4 2.500-9z`,{at:(i+.4)/5,move:['flick',i/5]}],['#ffd97a',dot(x,78,8),{at:(i+.4)/5,o:.18}]]),
    ['leaf2','M0 150v-4q260-10 540-4t600-4v12z']]],
  plain:['Just sky',()=>[]],
};
function kites(a,b,c,e){return [
  ['land0','M0 122q150-30 330-14t300-6 270 4 240-14v58H0z'],...kite(690,40,1.1,...a,0),...kite(930,30,1.3,...b,.4),...kite(760,-30,1.2,...c,.7),...kite(890,-80,1.1,...e,.2),...kite(980,70,.8,...c,.55),
  {from:[846,84],to:[858,18],move:['bob',0],layers:[['#fff','M-8 14-18 78',{s:.8,o:.7}],[a[0],'M0-17 12-2 0 18z'],[b[0],'M0-17-12-2 0 18z'],['#fff','M0 18q6 6 0 12t0 12',{s:1.2,o:.85}]]},
  ['land1','M560 150v-28h70v-14h54v18h60v-24h76v20h60v-14h64v22h70v-16h126v36z'],['land2','M560 150v-12h580v12zM0 150v-6h560v6zM652 108V92h3v16zM644 92h19v3h-19zM900 104V88h3v16z'],
  ['#26365f','M823 122l2-12h4l3 12h-3l-2-8-2 8zM822 110q0-10 5-10t5 10z'],['#ff7a2f','M822 110q0-10 5-10t5 10z'],['#f2c9a5',dot(827,96,3.4)],['#f2c9a5','M831 104l8-7',{s:1.8}]];}

export const SCENES=Object.entries(DRAW).map(([key,[name,,more]])=>({key,name,...more}));
const built=new Map();
/** The layers of a scene. */
export function layersOf(key){if(!built.has(key))built.set(key,(DRAW[key]||DRAW.peak)[1]());return built.get(key);}
const about=key=>DRAW[key]?.[2]||{};
export {about};

/* Which one to show */
export const EVERYDAY=['peak','sea','city','balloon','train','camp','rocket','island','desk','cabin','desert'];
export const FESTIVE=['newyear','christmas','diwali','holi','halloween','kites','flagday','eid','birthday'];
// Days with a fixed date, and the ones that follow the moon until 2030.
export const FIXED=[['12-31','newyear',"New Year's Eve"],['01-01','newyear','New Year'],['12-24','christmas','Christmas Eve'],['12-25','christmas','Christmas'],['10-31','halloween','Halloween'],['01-14','kites','Makar Sankranti'],['01-15','kites','Pongal'],
  ['01-26','flagday','Republic Day'],['08-15','flagday','Independence Day'],['07-20','rocket','Moon landing day'],['08-23','rocket','Space Day'],['04-22','camp','Earth Day'],['12-11','peak','Mountain Day'],['06-08','island','Ocean Day'],['04-23','desk','Book Day']];
export const MOVING={'2026-11-08':'diwali','2027-10-29':'diwali','2028-10-17':'diwali','2029-11-05':'diwali','2030-10-26':'diwali',
  '2027-03-22':'holi','2028-03-11':'holi','2029-03-01':'holi','2030-03-20':'holi',
  '2027-03-10':'eid','2027-03-11':'eid','2028-02-27':'eid','2028-02-28':'eid','2029-02-15':'eid','2029-02-16':'eid','2030-02-05':'eid','2030-02-06':'eid'};
export const NAMES={diwali:'Diwali',holi:'Holi',eid:'Eid'};
const two=n=>String(n).padStart(2,'0');
/** The occasion on this date, or null. The user's own days come first. */
export function occasionOn(date,own=[]){
  const md=two(date.getMonth()+1)+'-'+two(date.getDate()),mine=own.find(o=>o.date===md);
  if(mine)return {name:mine.name,scene:mine.scene,own:true};
  const moving=MOVING[date.getFullYear()+'-'+md];
  if(moving)return {name:NAMES[moving],scene:moving};
  const fixed=FIXED.find(([d])=>d===md);
  return fixed?{name:fixed[2],scene:fixed[1]}:null;
}
/** The next occasion after today, for the settings page. */
export function nextOccasion(date,own=[]){
  for(let i=1;i<=366;i++){const d=new Date(date.getFullYear(),date.getMonth(),date.getDate()+i,12),o=occasionOn(d,own);if(o)return {...o,date:d};}
  return null;
}
export const FOR_TASK={codeforces:'rocket',leetcode:'rocket',codechef:'rocket',dsa:'rocket',server:'city',net:'city',window:'city',pad:'city',research:'desk',book:'desk',pen:'desk',scan:'desk',send:'train',heart:'peak'};
/* What an automatic day looks like. The first group that fits is used, and its pictures take turns. */
export const SMART={
  contest:['rocket','peak'],
  due:{rocket:['rocket','peak','balloon'],city:['city','train','rocket'],desk:['desk','train','cabin'],train:['train','balloon','sea'],peak:['peak','camp','island']},
  classes:['desk','city','train'],off:['island','camp','balloon','sea','cabin'],calm:['sea','camp','island'],
  // One row for each two months, from January.
  seasons:[['cabin','peak','desert','city'],['balloon','desert','peak','sea'],['island','sea','desert','camp'],['train','sea','camp','city'],['train','balloon','camp','sea'],['cabin','city','camp','peak','rocket']],
};
export const DEFAULTS={mode:'daily',one:'peak',week:['island','peak','train','sea','city','balloon','camp'],occasions:true,own:[],tasks:true,weather:'auto'};
/** Fills in missing or wrong parts of a saved choice. */
export function cleanPrefs(raw){
  const p={...DEFAULTS,...(raw&&typeof raw==='object'?raw:{})},ok=k=>!!DRAW[k];
  if(!['daily','week','one'].includes(p.mode))p.mode='daily';
  if(!ok(p.one))p.one='peak';
  p.week=DEFAULTS.week.map((d,i)=>ok(p.week?.[i])?p.week[i]:d);
  p.own=(Array.isArray(p.own)?p.own:[]).filter(o=>/^\d\d-\d\d$/.test(o?.date||'')&&ok(o.scene)).slice(0,30).map(o=>({name:String(o.name||'').slice(0,40),date:o.date,scene:o.scene}));
  if(!['auto','clear','rain','snow','petals'].includes(p.weather))p.weather='auto';
  p.occasions=p.occasions!==false;p.tasks=p.tasks!==false;
  return p;
}
/** The picture for an automatic day, and why. `day` holds what is known about it (services/scene-day.cjs). */
export function smartScene(date,day=null,turn=0){
  const known=day&&day.date===date.getFullYear()+'-'+two(date.getMonth()+1)+'-'+two(date.getDate())?day:{};
  const one=(list,why)=>({scene:list[(dayNumber(date)+turn)%list.length],why});
  if(known.contest)return one(SMART.contest,'Contest today');
  // The first due task that has a picture of its own kind.
  for(const title of [].concat(known.due||[])){
    const list=SMART.due[FOR_TASK[kindOf(title)]];
    if(list)return one(list,'Due: '+title);
  }
  if(known.classes>=4)return one(SMART.classes,known.classes+' classes');
  if(known.off)return one(SMART.off,'Day off');
  if(known.focus>=240)return one(SMART.calm,'After a long day');
  return one(SMART.seasons[date.getMonth()>>1],date.toLocaleDateString([],{month:'long'}));
}
const dayNumber=d=>Math.floor((d.getTime()-d.getTimezoneOffset()*60000)/86400000);
/** `task` is the kind of the running block ("rest" for a break). `turn` keeps two on one page apart. */
export function sceneFor(date,prefs=DEFAULTS,{turn=0,task=''}={}){
  if(task&&prefs.tasks){if(task==='rest')return 'island';if(FOR_TASK[task])return FOR_TASK[task];}
  if(prefs.occasions||prefs.own.length){const o=occasionOn(date,prefs.own);if(o&&(o.own||prefs.occasions))return o.scene;}
  if(prefs.mode==='one')return prefs.one;
  if(prefs.mode==='week')return prefs.week[date.getDay()];
  return smartScene(date,prefs.day,turn).scene;
}
/** Weather in the picture. "auto" is clear on most days. */
export function weatherFor(date,prefs=DEFAULTS,scene=''){
  if(scene==='desk'||scene==='plain')return '';
  if(prefs.weather!=='auto')return prefs.weather==='clear'?'':prefs.weather;
  if(about(scene).weather)return about(scene).weather;
  if(scene==='cabin')return 'snow';
  if(FESTIVE.includes(scene)||scene==='desert')return '';
  // Rain in the monsoon months, petals in spring.
  const n=dayNumber(date)*7919%100,month=date.getMonth(),wet=month>4&&month<9?45:10;
  return n<wet?'rain':n<wet+(month>0&&month<4?25:6)?'petals':'';
}
/** Share of the moon that is lit, 0 to 1, and whether it is growing. */
export function moonOn(date){const age=((date.getTime()/86400000-10962.76)%29.530588+29.530588)%29.530588;return {lit:(1-Math.cos(2*Math.PI*age/29.530588))/2,growing:age<14.77};}
/** The lit part of the moon as a path around 0,0. */
export function moonPath(date,r=13,crescent=false){
  const {lit,growing}=crescent?{lit:.16,growing:true}:moonOn(date);
  if(lit>.97)return dot(0,0,r);
  const x=r1(Math.max(.6,Math.abs(1-2*lit)*r)),side=growing?1:0;
  return `M0 ${-r}A${r} ${r} 0 0 ${side} 0 ${r}A${x} ${r} 0 0 ${(lit<.5)===growing?0:1} 0 ${-r}z`;
}
