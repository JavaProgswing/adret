const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("limit", {
  onShow: (fn) => ipcRenderer.on("limit:show", (_e, info) => fn(info)),
  puzzle: (input) => ipcRenderer.invoke("limit:puzzle", input),
  act: (action) => ipcRenderer.send("limit:act", action),
});
