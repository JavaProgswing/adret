const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("lens", {
  onDraw: (fn) => ipcRenderer.on("lens:draw", (_e, d) => fn(d)),
  rects: (r) => ipcRenderer.send("lens:rects", r),
  onGrab: (fn) => ipcRenderer.on("lens:grab", async (_e, d) => {
    let frame = null;
    try { frame = await fn(d); } catch { /* the service falls back to a still */ }
    ipcRenderer.send("lens:frame", d.id, frame);
  }),
});
