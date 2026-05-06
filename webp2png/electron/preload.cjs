const { contextBridge } = require("electron");

contextBridge.exposeInMainWorld("webp2png", {
  isElectron: true,
});
