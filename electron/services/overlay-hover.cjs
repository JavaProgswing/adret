// Tells the floating timer when the mouse is on it. The window lets clicks through,
// and there Windows follows every mouse move with "mouse left", so the page cannot
// tell a resting mouse from one that is gone. The real cursor position can.
const EDGE=3;
function watchHover(hud,{screen,every=100}){
  let shape=null,over=false,timer=null;
  function check(){
    if(hud.isDestroyed())return;
    let now=false;
    if(shape&&hud.isVisible()){
      const p=screen.getCursorScreenPoint(),b=hud.getBounds(),zoom=hud.webContents.getZoomFactor?.()||1;
      const x=(p.x-b.x)/zoom,y=(p.y-b.y)/zoom;
      now=x>=shape.x-EDGE&&x<=shape.x+shape.width+EDGE&&y>=shape.y-EDGE&&y<=shape.y+shape.height+EDGE;
    }
    if(now===over)return;
    over=now;
    hud.webContents.send('overlay:over',over);
  }
  // No checks at all while the window is hidden, for example over a game.
  function rest(){clearInterval(timer);timer=null;}
  function watch(){rest();timer=setInterval(check,every);timer.unref?.();}
  hud.on('show',watch);
  hud.on('hide',()=>{rest();check();});
  hud.once('closed',rest);
  if(hud.isVisible())watch();
  return {check,setShape(value){
    const next={};
    for(const k of ['x','y','width','height']){next[k]=Number(value?.[k]);if(!Number.isFinite(next[k]))return;}
    shape=next;
  }};
}
module.exports={watchHover};
