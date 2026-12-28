// Writes the shared landscapes for the phone. Run after changing src/lib/scenes.mjs:
//   node tools/export-scenes.mjs
import {writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {COLORS,DIM,EVERYDAY,FESTIVE,FIXED,FOR_TASK,MOVING,NAMES,SCENES,SKIES,SMART,about,layersOf} from '../src/lib/scenes.mjs';

export const file=fileURLToPath(new URL('../mobile_android/app/src/main/assets/scenes.json',import.meta.url));
// Android reads six digit colours only.
const long=json=>json.replace(/"#([\da-f])([\da-f])([\da-f])"/gi,'"#$1$1$2$2$3$3"');
export const text=()=>long(JSON.stringify({skies:SKIES,colors:COLORS,dim:DIM,everyday:EVERYDAY,festive:FESTIVE,tasks:FOR_TASK,smart:SMART,fixed:FIXED,moving:Object.entries(MOVING).map(([date,scene])=>[date,scene,NAMES[scene]]),
  scenes:SCENES.map(({key,name})=>({key,name,...about(key),layers:layersOf(key)}))}))+'\n';
if(process.argv[1]===fileURLToPath(import.meta.url))writeFileSync(file,text());
