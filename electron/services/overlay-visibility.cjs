// The big window has its own timer, so the floating one belongs over other apps.
// Cards, the quick bar and time limits are Adret windows too, but show no timer.
const CHECK_MS=2000;
function watchOverlay(hud,{app,BrowserWindow,foregroundProbe,db,main=()=>null}) {
  let ready=false,wanted=true,blurTimeout,check;
  function inAdret(){
    const w=main();
    return !!w&&!w.isDestroyed()&&BrowserWindow.getFocusedWindow()===w&&w.isVisible()&&!w.isMinimized();
  }
  function refresh(){
    if(!ready||hud.isDestroyed())return;
    const hide=!wanted||inAdret()||
      (foregroundProbe.isFullscreen()&&db.getSetting('overlay.hideFullscreen')!=='0');
    if(hide){
      if(!hud.isVisible())return;
      hud.setIgnoreMouseEvents(true);
      hud.hide();
    }else if(!hud.isVisible()){
      hud.showInactive();
      hud.setAlwaysOnTop(true,'screen-saver');
    }
  }
  function onBlur(){
    // Let focus settle when moving between two Adret windows.
    clearTimeout(blurTimeout);
    blurTimeout=setTimeout(refresh,100);
  }
  // A page that crashed would leave an empty window where the timer was.
  function onGone(){if(!hud.isDestroyed())hud.webContents.reload();}
  app.on('browser-window-focus',refresh);
  app.on('browser-window-blur',onBlur);
  const unwatch=foregroundProbe.onFullscreen(refresh);
  hud.webContents?.on('render-process-gone',onGone);
  hud.once('ready-to-show',()=>{
    ready=true;refresh();
    // Windows sends no event when a focused window is destroyed, so look again now and then.
    check=setInterval(()=>{if(wanted||hud.isVisible())refresh();},CHECK_MS);
    check.unref?.();
  });
  hud.once('closed',()=>{
    ready=false;
    clearTimeout(blurTimeout);
    clearInterval(check);
    app.removeListener('browser-window-focus',refresh);
    app.removeListener('browser-window-blur',onBlur);
    unwatch();
  });
  // The page has nothing to show without a timer, so the window can go away.
  return {showing(){return ready&&!hud.isDestroyed()&&hud.isVisible();},want(on){on=!!on;if(on===wanted)return;wanted=on;refresh();}};
}
module.exports={watchOverlay,CHECK_MS};
