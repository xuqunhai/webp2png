/**
 * 开发前尽量释放 3001，避免 EADDRINUSE（常见：上次 tsx 未退出、或已安装的 Electron 仍占端口）。
 * 非 macOS/Linux 或未装 lsof 时静默跳过。
 */
import { execSync } from "node:child_process";
import process from "node:process";

const port = Number(process.env.FREE_PORT || 3001);

if (process.platform === "win32") {
  process.exit(0);
}

try {
  const out = execSync(`lsof -nP -iTCP:${port} -sTCP:LISTEN -t`, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  const pids = out
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const pid of pids) {
    try {
      process.kill(Number(pid), "SIGTERM");
      console.log(`[free-port] 已结束占用 ${port} 的进程 PID=${pid}`);
    } catch {
      /* ignore */
    }
  }
} catch {
  /* 无监听进程或 lsof 不可用 */
}
