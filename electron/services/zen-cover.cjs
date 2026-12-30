// What covers the screen when something outside a strict or locked block is opened, and what its buttons do.
const cover=require('./cover-window.cjs');
const actions=require('./window-actions.cjs');
/** The words and buttons for one window. `seen` is {app,title,hwnd,place,site}. */
function info(session,seen,{now=Date.now(),windows=process.platform==='win32'}={}){
  const locked=session.mode==='locked',left=Math.max(0,(Date.parse(session.ends_at)-now)/60000)||0,whole=session.planned_minutes;
  const back={act:'back',label:'Back to focus'};
  return {
    why:locked?`${seen.place} opens when this block ends`:`${seen.place} is not part of this block`,
    task:session.title||'',note:left>0?`${Math.ceil(left)} min left`:'',share:whole>0&&left>0?1-left/whole:0,
    // One site in a browser is in the way, not the browser and the other pages in it.
    main:seen.site&&windows?{act:'close',label:'Close this page'}:back,
    other:seen.site&&windows?{...back,label:'Hide the window'}:null,
    puzzle:locked?null:'Use it for 5 minutes',
  };
}
/** `solve` is the puzzle of a strict block, `focus` brings Adret forward where windows can't be moved. */
function show(session,seen,{solve,focus}){
  let busy=false;
  return cover.show('block',info(session,seen),{
    solve:async input=>{const r=await solve(input);if(r?.done)cover.hide('block');return r;},
    act:async name=>{
      if(busy)return;
      busy=true;
      const done=name==='close'&&await actions.closePage(seen.hwnd,seen.title)||await actions.minimise(seen.hwnd);
      cover.hide('block');
      if(!done)focus?.();
    },
  });
}
module.exports={info,show,hide:()=>cover.hide('block'),showing:()=>cover.showing('block')};
