const { app, BrowserWindow } = require("electron");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

console.log("[electron] starting, isPackaged=", app.isPackaged, "cwd=", process.cwd());

/** @type {import('child_process').ChildProcess | null} */
let serverProcess = null;
/** @type {BrowserWindow | null} */
let mainWindow = null;
let isQuitting = false;

function waitForHealth() {
  const url = "http://127.0.0.1:3001/api/health";
  const deadline = Date.now() + 30000;
  return new Promise((resolve, reject) => {
    const tick = () => {
      fetch(url)
        .then((r) => {
          if (r.ok) resolve(undefined);
          else if (Date.now() > deadline) reject(new Error("Server did not become ready"));
          else setTimeout(tick, 200);
        })
        .catch(() => {
          if (Date.now() > deadline) reject(new Error("Server did not become ready"));
          else setTimeout(tick, 200);
        });
    };
    tick();
  });
}

function startPackagedServer() {
  const resources = process.resourcesPath;
  const serverCwd = path.join(resources, "server");
  const staticDir = path.join(serverCwd, "client-dist");
  const entry = path.join(serverCwd, "dist", "index.js");

  console.log("[electron] isPackaged", app.isPackaged);
  console.log("[electron] resourcesPath", resources);
  console.log("[electron] server entry", entry, "exists", fs.existsSync(entry));
  console.log("[electron] client-dist", staticDir, "exists", fs.existsSync(staticDir));

  serverProcess = spawn(process.execPath, [entry], {
    cwd: serverCwd,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      STATIC_DIR: staticDir,
      PORT: "3001",
    },
    stdio: "inherit",
  });

  serverProcess.on("exit", (code) => {
    if (code && code !== 0 && !isQuitting) {
      console.error("Server exited with code", code);
    }
  });

  return waitForHealth();
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 920,
    height: 820,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const url = app.isPackaged ? "http://127.0.0.1:3001/" : "http://127.0.0.1:5173/";
  console.log("[electron] loadURL", url);
  mainWindow.loadURL(url);

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  isQuitting = true;
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

app
  .whenReady()
  .then(async () => {
    if (app.isPackaged) {
      await startPackagedServer();
    }
    createWindow();
  })
  .catch((err) => {
    console.error(err);
    app.quit();
  });

app.on("will-quit", () => {
  if (serverProcess && !serverProcess.killed) {
    serverProcess.kill();
    serverProcess = null;
  }
});
