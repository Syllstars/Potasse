const { contextBridge, ipcRenderer, webUtils } = require("electron");
const call = (name) => async (...args) => {
  const { value, error } = await ipcRenderer.invoke(name, ...args);
  if (error) throw new Error(error);
  return value;
};
const names = ["state", "download", "models", "useModel", "useGpu", "addModel", "removeModel", "backup", "restore", "pick", "add", "open", "resume", "stop", "first", "pauseAll", "avancement", "question", "zoom", "backupInfo", "backupFolder", "remove", "rename", "setFolder", "renameFolder", "removeFolder", "bilan", "study", "answer", "readAnswer", "correct", "sets", "createSet", "createAll", "cancelCreating", "scored", "removeSet", "addAnnale", "removeAnnale", "openTransfer", "closeTransfer", "allowPhone", "firewallStatus", "payload", "results", "version", "update", "seen", "theme", "setAlert", "setBinder", "anki", "sendAnki", "exportPhone", "exportPDF"];
contextBridge.exposeInMainWorld("potasse", {
  ...Object.fromEntries(names.map((n) => [n, call(n)])),
  paths: (files) => [...files].map((f) => webUtils.getPathForFile(f)),
  onChange: (f) => ipcRenderer.on("change", (_, id, error) => f(id, error)),
  onReady: (f) => ipcRenderer.on("ready", (_, news) => f(news)),
  onUpdate: (f) => ipcRenderer.on("update", (_, p) => f(p)),
  onAnswer: (f) => ipcRenderer.on("answer", (_, text) => f(text)),
  onPhone: (f) => ipcRenderer.on("phone", () => f()),
  onDownload: (f) => ipcRenderer.on("download", (_, p) => f(p)),
});
