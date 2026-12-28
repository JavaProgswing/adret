// Adret has its own timer controls. The floating timer belongs over other apps.
function watchOverlay(hud,{app,BrowserWindow,foregroundProbe,db}) {
  let ready=false,wanted=true,blurTimeout;
  function refresh(){
    if(!ready||hud.isDestroyed())return;
    const focused=BrowserWindow.getFocusedWindow();
    const hide=!wanted || (focused&&focused!==hud) ||
      (foregroundProbe.isFullscreen()&&db.getSetting('overlay.hideFullscreen')!=='0');
    if(hide){
      hud.setIgnoreMouseEvents(true);
      if(hud.isVisible())hud.hide();
    }else if(!hud.isVisible()){
      hud.showInactive();
    }
  }
  function onBlur(){
    // Let focus settle when moving between two Adret windows.
    clearTimeout(blurTimeout);
    blurTimeout=setTimeout(refresh,100);
  }
  app.on('browser-window-focus',refresh);
  app.on('browser-window-blur',onBlur);
  const unwatch=foregroundProbe.onFullscreen(refresh);
  hud.once('ready-to-show',()=>{ready=true;refresh();});
  hud.once('closed',()=>{
    ready=false;
    clearTimeout(blurTimeout);
    app.removeListener('browser-window-focus',refresh);
    app.removeListener('browser-window-blur',onBlur);
    unwatch();
  });
  // The page has nothing to show without a timer, so the window can go away.
  return {showing(){return ready&&!hud.isDestroyed()&&hud.isVisible();},want(on){on=!!on;if(on===wanted)return;wanted=on;refresh();}};
}
module.exports={watchOverlay};
