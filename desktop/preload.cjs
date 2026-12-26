// The only things the page can ask of the shell: switch this window to the mini timer and back,
// read or change whether BearPlans opens at login, and show a sample notification. main.cjs checks
// the sender and the value.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("bearplansShell", {
  setMini: (on) => (typeof on === "boolean" ? ipcRenderer.invoke("bearplans:set-mini", on) : Promise.resolve(false)),
  getOpenAtLogin: () => ipcRenderer.invoke("bearplans:get-open-at-login"),
  setOpenAtLogin: (on) => (typeof on === "boolean"
    ? ipcRenderer.invoke("bearplans:set-open-at-login", on)
    : Promise.resolve({ ok: false, on: false, reason: "Choose on or off." })),
  testNotification: () => ipcRenderer.invoke("bearplans:test-notification"),
});
