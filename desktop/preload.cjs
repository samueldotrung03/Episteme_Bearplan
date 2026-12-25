// The only thing the page can ask of the shell: switch this window to the mini timer and back.
// main.cjs checks the sender and the value.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("bearplansShell", {
  setMini: (on) => (typeof on === "boolean" ? ipcRenderer.invoke("bearplans:set-mini", on) : Promise.resolve(false)),
});
