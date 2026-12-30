const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("cover", {
  onShow: (fn) => ipcRenderer.on("cover:show", (_e, info) => fn(info)),
  puzzle: (input) => ipcRenderer.invoke("cover:puzzle", input),
  act: (name) => ipcRenderer.send("cover:act", name),
});
