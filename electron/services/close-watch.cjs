// After a distraction Adret looks more often, also once you are back on the task.
// Steady time on the task calms it down again. Lives in memory and starts over with each block.
const CALM_MS=5*60000;   // steady time that ends the closer look
const GAP_MS=15000;      // a longer silence (sleep, a pause) proves nothing
const LEVELS=[           // looks every, and speaks again about the same place after
  {poll:2000,again:60000},
  {poll:1000,again:20000},
  {poll:1000,again:12000},
  {poll:1000,again:8000},
];
function create(){
  let block=null,level=0,steady=0,seen=0;
  const start=id=>{if(id!==block){block=id;level=0;steady=0;seen=0;}};
  return {
    /** One look at the screen. `ok`: this window belongs to the block. `idle`: nobody is there. */
    look(id,ok,now,idle=false){
      start(id);
      const gap=seen?now-seen:0;
      seen=now;
      if(!level)return;
      if(!ok)steady=0;
      else if(!idle&&gap>0&&gap<=GAP_MS)steady+=gap;
      if(steady>=CALM_MS){level=0;steady=0;}
    },
    /** A distraction was pointed out. Each further one tightens the watch. */
    flag(id){start(id);level=Math.min(LEVELS.length-1,level+1);steady=0;},
    get close(){return level>0;},
    get poll(){return LEVELS[level].poll;},
    get again(){return LEVELS[level].again;},
    reset(){block=null;level=0;steady=0;seen=0;},
  };
}
module.exports={create,CALM_MS,LEVELS};
