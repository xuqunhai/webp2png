import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const outServer = path.join(root, "build", "resources", "server");
const embeddedClient = path.join(outServer, "client-dist");

function rm(p) {
  fs.rmSync(p, { recursive: true, force: true });
}

rm(path.join(root, "build", "resources"));
fs.mkdirSync(outServer, { recursive: true });

execSync("npm run build", { cwd: path.join(root, "server"), stdio: "inherit" });
execSync("npm run build", { cwd: path.join(root, "client"), stdio: "inherit" });

fs.copyFileSync(path.join(root, "server", "package.json"), path.join(outServer, "package.json"));
fs.copyFileSync(path.join(root, "server", "package-lock.json"), path.join(outServer, "package-lock.json"));
fs.cpSync(path.join(root, "server", "dist"), path.join(outServer, "dist"), { recursive: true });

execSync("npm ci --omit=dev", { cwd: outServer, stdio: "inherit" });

const rebuildCmd =
  process.platform === "win32"
    ? `npx.cmd @electron/rebuild -f -w sharp --project-dir="${outServer}"`
    : `npx @electron/rebuild -f -w sharp --project-dir="${outServer}"`;
execSync(rebuildCmd, {
  cwd: root,
  stdio: "inherit",
  shell: process.platform === "win32",
});

fs.mkdirSync(embeddedClient, { recursive: true });
const clientDist = path.join(root, "client", "dist");
for (const name of fs.readdirSync(clientDist)) {
  fs.cpSync(path.join(clientDist, name), path.join(embeddedClient, name), { recursive: true });
}

console.log("Electron resources ready:", outServer, "(含 server/client-dist)");
