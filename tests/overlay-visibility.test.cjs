const test=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const {watchOverlay,CHECK_MS}=require('../electron/services/overlay-visibility.cjs');

function win(over={}){
  const w=Object.assign(new EventEmitter(),{shown:false,gone:false,small:false,reloads:0,
    isVisible:()=>w.shown,isDestroyed:()=>w.gone,isMinimized:()=>w.small,hide(){w.shown=false;},showInactive(){w.shown=true;},
    setIgnoreMouseEvents(v,o){w.through=v;assert.ok(!o?.forward,'no mouse hook over a game');},setAlwaysOnTop(){},webContents:Object.assign(new EventEmitter(),{reload(){w.reloads++;}})},over);
  return w;
}
function setup(t){
  t.mock.timers.enable({apis:['setInterval','setTimeout']});
  const app=new EventEmitter(),hud=win(),main=win({shown:true}),live={focused:null,full:false,settings:{}};
  let changed=()=>{};
  const overlay=watchOverlay(hud,{app,main:()=>main,BrowserWindow:{getFocusedWindow:()=>live.focused},
    foregroundProbe:{isFullscreen:()=>live.full,onFullscreen(fn){changed=fn;return ()=>{changed=null;};}},db:{getSetting:k=>live.settings[k]??null}});
  hud.emit('ready-to-show');
  t.after(()=>hud.emit('closed'));
  const focus=w=>{live.focused=w;app.emit(w?'browser-window-focus':'browser-window-blur');t.mock.timers.tick(150);};
  return {app,hud,main,live,overlay,focus,changed:()=>changed(),listening:()=>!!changed,later:()=>t.mock.timers.tick(CHECK_MS+1)};
}

test('a card, the quick bar or a time limit never takes the timer away',t=>{
  const s=setup(t);
  assert.equal(s.overlay.showing(),true);
  s.focus(win({shown:true}));assert.equal(s.overlay.showing(),true);
});

test('the timer hides while Adret itself is in front, and only then',t=>{
  const s=setup(t);
  s.focus(s.main);assert.equal(s.overlay.showing(),false);assert.equal(s.hud.through,true);
  s.focus(null);assert.equal(s.overlay.showing(),true);
  s.main.small=true;s.focus(s.main);assert.equal(s.overlay.showing(),true,'a minimised window shows no timer');
});

test('it comes back by itself when Windows reports nothing',t=>{
  const s=setup(t);
  s.focus(s.main);assert.equal(s.overlay.showing(),false);
  s.live.focused=null;s.later();assert.equal(s.overlay.showing(),true);
  s.hud.shown=false;s.later();assert.equal(s.overlay.showing(),true);
});

test('full-screen apps and an idle page still hide it',t=>{
  const s=setup(t);
  s.live.full=true;s.changed();assert.equal(s.overlay.showing(),false);
  s.live.settings['overlay.hideFullscreen']='0';s.changed();assert.equal(s.overlay.showing(),true);
  s.overlay.want(false);assert.equal(s.overlay.showing(),false);
  s.later();assert.equal(s.overlay.showing(),false,'nothing to show without a timer');
  s.overlay.want(true);assert.equal(s.overlay.showing(),true);
});

test('a crashed page is loaded again',t=>{
  const s=setup(t);
  s.hud.webContents.emit('render-process-gone');assert.equal(s.hud.reloads,1);
});

test('closing it lets go of every listener',t=>{
  const s=setup(t);
  s.app.emit('browser-window-blur');s.hud.emit('closed');s.later();
  assert.equal(s.listening(),false);
  assert.equal(s.app.listenerCount('browser-window-focus')+s.app.listenerCount('browser-window-blur'),0);
});
