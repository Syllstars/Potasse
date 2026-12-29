const { contextBridge, ipcRenderer, webUtils } = require("electron");
const call = (name) => async (...args) => {
  const { value, error } = await ipcRenderer.invoke(name, ...args);
  if (error) throw new Error(error);
  return value;
};
const names = ["state", "download", "pick", "open", "resume", "stop", "remove", "readAnswer", "correct", "practice", "openTransfer", "closeTransfer", "exportPhone", "exportPDF"];
contextBridge.exposeInMainWorld("exopont", {
  ...Object.fromEntries(names.map((n) => [n, call(n)])),
  drop: (files) => call("add")([...files].map((f) => webUtils.getPathForFile(f))),
  onChange: (f) => ipcRenderer.on("change", (_, id, error) => f(id, error)),
  onDownload: (f) => ipcRenderer.on("download", (_, p) => f(p)),
});
