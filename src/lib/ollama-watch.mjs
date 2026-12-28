// Notices when Ollama is started, stopped or updated outside the app, while its status is on screen.
/** Asks `ping` every few seconds and on return to the window. `load` runs when the answer differs from `shown()`. */
export function watchOllama({ping,shown,load,every=4000,view=window,page=document}){
  let live=true,asking=false;
  const look=async back=>{
    if(!live||asking||page.visibilityState==='hidden')return;
    asking=true;
    try{
      const up=await ping();
      // A return to the window also reads the version and models again.
      if(live&&(back||up!==shown()))await load(up!==shown());
    }catch{/* asked again soon */}
    finally{asking=false;}
  };
  const back=()=>look(true),timer=setInterval(look,every,false);
  view.addEventListener('focus',back);
  return()=>{live=false;clearInterval(timer);view.removeEventListener('focus',back);};
}
