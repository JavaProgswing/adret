// The only thing a plugin's page can call. Adret decides what it may open (plugin-run.cjs).
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('adretPlugin',{get:(address,options)=>ipcRenderer.invoke('plugin-page:get',address,options)});
