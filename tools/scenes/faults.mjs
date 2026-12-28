// Finds mistakes in a scene. The preview shows them under the picture and tests/scenes.test.mjs fails on them.
import {COLORS,GROUPS,MOVES} from '../../src/lib/scenes.mjs';

const OPTIONS=['o','s','e','at','when','soft','mid','move'],WHEN=['dark','night','day'],WEATHER=['none','rain','snow','petals'];
// These work around a point, so they have to know which.
const NEEDS_MID=['turn','sway','beam','burst'];
const pair=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite);

function layer(row,where){
  const out=[],say=text=>out.push(`${where}: ${text}`),[colour,path,o={}]=row;
  if(!COLORS[colour]&&!/^#([\da-f]{3}|[\da-f]{6})$/i.test(colour))say(`no colour is called "${colour}"`);
  if(typeof path!=='string'||!/^M/.test(path)||/NaN|undefined/.test(path))say('the path has to start with M and hold only numbers');
  for(const key of Object.keys(o))if(!OPTIONS.includes(key))say(`no option is called "${key}"`);
  if(o.when&&!WHEN.includes(o.when))say(`when is one of ${WHEN.join(', ')}`);
  if(o.at!==undefined&&!(o.at>=0&&o.at<=1))say('at is a share from 0 to 1');
  if(o.move&&!MOVES.includes(o.move[0]))say(`no move is called "${o.move[0]}"`);
  if((o.soft||NEEDS_MID.includes(o.move?.[0]))&&!pair(o.mid))say('needs mid:[x,y]');
  return out;
}
/** Everything wrong with an entry of DRAW, as sentences. */
export function faults(entry){
  const out=[];
  if(!entry.name)out.push('it has no name');
  for(const word of (entry.fits||'').split(' ').filter(Boolean))if(!GROUPS.includes(word))out.push(`fits: no group is called "${word}"`);
  for(const date of Object.keys(entry.on||{}))if(!/^(\d{4}-)?(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date))out.push(`on: "${date}" is not a date like 12-25`);
  if(entry.weather&&!WEATHER.includes(entry.weather))out.push(`weather is one of ${WEATHER.join(', ')}`);
  let rows;
  try{rows=entry.draw();}catch(e){return [...out,'draw: '+e.message];}
  rows.forEach((row,i)=>{
    const where='layer '+(i+1);
    if(Array.isArray(row))out.push(...layer(row,where));
    else if(!pair(row?.from)||!pair(row?.to)||!Array.isArray(row?.layers))out.push(where+': the part that travels needs from:[x,y], to:[x,y] and layers');
    else row.layers.forEach((l,k)=>out.push(...layer(l,where+'.'+(k+1))));
  });
  return out;
}
