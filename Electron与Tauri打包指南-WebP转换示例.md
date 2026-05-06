# Electron 与 Tauri 桌面应用打包入门：以「WebP 批量转换」为例

> 面向小白：从零安装环境、理解原理、跟着步骤打出 macOS 安装包，并弄清为什么 Electron 版约 **298MB**、Tauri 版可能只有 **数 MB** 量级。文中路径以本仓库为例，请按你本机实际路径替换。

---

## 目录

1. [先搞懂：桌面应用为什么要「打包」](#1-先搞懂桌面应用为什么要打包)
2. [本仓库里的两个示例分别是什么](#2-本仓库里的两个示例分别是什么)
3. [环境准备（从零开始）](#3-环境准备从零开始)
4. [方式一：Electron 版（webp2png）—— 在做什么](#4-方式一electron-版webp2png--在做什么)
5. [方式一：详细步骤与关键代码](#5-方式一详细步骤与关键代码)
6. [方式二：Tauri 版（webp2png-tauri）—— 在做什么](#6-方式二tauri-版webp2png-tauri--在做什么)
7. [方式二：详细步骤与关键代码](#7-方式二详细步骤与关键代码)
8. [为什么体积差这么多？298MB vs 约 6MB](#8-为什么体积差这么多298mb-vs-约-6mb)
9. [优缺点与适用场景（结合 WebP 转换例子）](#9-优缺点与适用场景结合-webp-转换例子)
10. [想打 Windows 的 exe 怎么办](#10-想打-windows-的-exe-怎么办)

---

## 1. 先搞懂：桌面应用为什么要「打包」

你在浏览器里打开的网页，依赖「浏览器 + 网络/本地服务」。**桌面应用**希望用户：

- **双击图标**就能用，不必先开终端、再开两个命令行窗口；
- **离线或半离线**也能用；
- 安装包看起来像一个「正经软件」（macOS 常见 `.dmg` / `.app`，Windows 常见 `.exe` / 安装向导）。

**打包**就是把：壳程序、界面资源、后端逻辑、原生依赖等，按平台规则塞进一个可分发的目录或安装包里。

---

## 2. 本仓库里的两个示例分别是什么

| 目录 | 技术栈（简化） | 图像转换在哪做 |
|------|----------------|----------------|
| `webp2png/` | **Electron** + Vue3 + **Node（Express + sharp）** | Node 的 **sharp**（功能与画质选项完整） |
| `webp2png-tauri/` | **Tauri 2** + Vue3 + **Rust（image 等）** | Rust 侧 **invoke**（WebP 有损输出能力受 `image` 库限制，见项目内说明） |

两者**界面思路类似**（选 WebP、选格式、调画质、下载结果），但**壳里装的东西完全不同**，所以体积和依赖也完全不同。

---

## 3. 环境准备（从零开始）

### 3.1 必装：Node.js（两种方案都要）

1. 打开 [Node.js 官网](https://nodejs.org/)，下载 **LTS** 版本并安装。
2. 打开终端（macOS：**终端.app** 或 iTerm2），验证：

```bash
node -v
npm -v
```

能显示版本号即可。

### 3.2 Electron 版额外依赖

- **本机用于开发/打包**，无需单独安装「系统级 Node 给最终用户」——Electron 会把运行时打进应用（这也是体积大的原因之一，见后文）。
- 图像库 **sharp** 含**原生二进制**，打包前需与 **Electron 版本**对齐，项目里用 **`@electron/rebuild`** 在 `prepare` 阶段对拷贝出来的 `server` 目录做一次重建（见下文脚本）。

### 3.3 Tauri 版额外依赖

1. **Rust 工具链**（必装）  
   - 官方推荐 [rustup](https://rustup.rs/)：按页面命令安装后，新开终端或执行：
   ```bash
   source "$HOME/.cargo/env"
   cargo --version
   rustc --version
   ```
2. **macOS 系统组件**  
   - 安装 **Xcode Command Line Tools**（编译 Rust/Tauri 需要）：
   ```bash
   xcode-select --install
   ```
3. **Tauri 前置说明**（官方总表）  
   - 以 [Tauri Prerequisites](https://tauri.app/start/prerequisites/) 为准；macOS 一般 CLT + Rust 即可开始 `tauri build`。

### 3.4 验证「环境真的好了」

**Electron 仓库根目录**（`webp2png/`）：

```bash
cd webp2png
npm install
npm run electron:dev
```

能弹出窗口并正常使用转换，说明 Node + Electron 开发链基本 OK。

**Tauri 项目**（`webp2png-tauri/`）：

```bash
cd webp2png-tauri
npm install
npm run tauri dev
```

能打开窗口且能选文件转换，说明 Node + Rust + Tauri CLI 基本 OK。再试：

```bash
npm run tauri build
```

成功则在 `src-tauri/target/release/bundle/` 下能看到 macOS 安装相关产物。

---

## 4. 方式一：Electron 版（webp2png）—— 在做什么

可以把 Electron 理解成：**壳里自带了一个 Chromium 浏览器内核 + Node 能力**，你的窗口其实就是一个「专用小浏览器」。

本示例里为了继续用 **sharp（Node 生态、转换能力强）**，打包后的流程大致是：

1. **用户双击** `.app`（或从 dmg 拖进应用程序）。
2. **Electron 主进程**发现是已打包模式（`app.isPackaged === true`），用 **`ELECTRON_RUN_AS_NODE=1`** 再启动**同一个 Electron 可执行文件**，但让它像 **Node** 一样跑你的 **`server/dist/index.js`**（Express API + 托管前端静态文件）。
3. 窗口加载 **`http://127.0.0.1:3001/`**，页面前端照旧用 `fetch('/api/convert')` 调本地接口。

也就是说：**界面还是 Web**，**转换逻辑仍在 Node + sharp** 里跑，只是被「包进桌面应用」里分发。

---

## 5. 方式一：详细步骤与关键代码

### 5.1 目录与脚本（你要跑什么命令）

在 **`webp2png/`** 根目录：

| 命令 | 作用 |
|------|------|
| `npm install` | 安装根目录 Electron、electron-builder、concurrently 等 |
| `npm run electron:dev` | 开发：起本地 API + Vite，再开 Electron 窗口（连 5173 开发服务器） |
| `npm run electron:pack` | 生产：构建前端 + 编译服务端 + 准备资源 + **electron-builder 打 dmg 等** |

根目录 `package.json` 里核心脚本示例：

```json
{
  "main": "electron/main.cjs",
  "scripts": {
    "electron:dev": "node scripts/free-port-3001.mjs && concurrently -k \"npm run dev:server\" \"npm run dev:client\" \"wait-on -t 120000 -v http://127.0.0.1:5173 tcp:127.0.0.1:3001 && npx electron .\"",
    "prepare:electron": "node scripts/prepare-electron.mjs",
    "electron:pack": "npm run build:client && npm run build:server && npm run prepare:electron && electron-builder"
  }
}
```

`wait-on` 对 API 端口应使用 **`tcp:127.0.0.1:3001`**（只判断端口是否在监听），不要写 **`http://127.0.0.1:3001`**：后者会对根路径发 `HEAD /`，开发模式下未设置 `STATIC_DIR` 时没有首页路由，容易 **404**，导致一直等不到「就绪」。

### 5.2 打包前「准备资源」在干什么（小白友好版）

`scripts/prepare-electron.mjs` 会做几件重要的事情（概念上）：

1. 编译 **`server`**（TypeScript → `dist/`）。
2. 构建 **`client`**（Vite → `dist/`）。
3. 在 **`build/resources/server`** 下组装一份**可独立运行**的 Node 服务目录：`package.json`、`package-lock.json`、`dist/`、`npm ci --omit=dev` 安装生产依赖。
4. 对这份目录里的 **sharp** 执行 **`@electron/rebuild`**，使原生模块与当前 **Electron 版本**匹配。
5. 把前端 **`client/dist`** 拷到 **`server/client-dist`**，与 `server/dist` 放在同一棵资源树里，方便打进包且路径稳定。

### 5.3 electron-builder 把什么打进应用

根目录 `package.json` 的 `build` 字段（节选）说明：

- **`files`**：打进 **asar** 的主应用文件（这里是 `electron/`、`package.json` 等）。
- **`extraResources`**：放在 **Resources** 下、**asar 外**的大块资源（这里是整棵 **`server`**，内含 `node_modules`、`sharp` 二进制、前端静态页）。

这样 **sharp** 这类原生扩展不会因为 asar 压缩/路径问题加载失败。

### 5.4 关键代码 ①：主进程里区分开发与打包

文件：`webp2png/electron/main.cjs`（节选说明）

- **`app.isPackaged`**：`true` 表示当前跑的是**安装后的正式包**；`false` 一般是开发时 `electron .`。
- **打包后**：先 `startPackagedServer()`，等 `/api/health` 通了，再 `loadURL('http://127.0.0.1:3001/')`。
- **开发时**：不内嵌起 server（由 concurrently 另开 `npm run dev:server`），窗口连 **5173** 的 Vite。

子进程启动（节选逻辑）：

```javascript
const resources = process.resourcesPath;
const serverCwd = path.join(resources, "server");
const staticDir = path.join(serverCwd, "client-dist");
const entry = path.join(serverCwd, "dist", "index.js");

serverProcess = spawn(process.execPath, [entry], {
  cwd: serverCwd,
  env: {
    ...process.env,
    ELECTRON_RUN_AS_NODE: "1",
    STATIC_DIR: staticDir,
    PORT: "3001",
  },
});
```

要点：

- **`process.execPath`**：当前 Electron 可执行文件路径；配合 **`ELECTRON_RUN_AS_NODE`**，让它以 **Node 模式**执行你的 `index.js`。
- **`STATIC_DIR`**：告诉 Express 去哪个目录托管前端静态文件（`index.html`、`assets`）。

### 5.5 关键代码 ②：Express 何时托管前端

文件：`webp2png/server/src/index.ts`（思路）

- 若解析到静态目录且存在 **`index.html`**，则注册 **`GET /`** 与静态资源，并把 SPA 回退到 `index.html`。
- 静态目录来源：环境变量 **`STATIC_DIR`**，或根据 `import.meta.url` 推断 **`server/client-dist`**（与 `dist` 并列），兼容旧布局。

### 5.6 打包与安装验证（macOS）

```bash
cd webp2png
npm install
npm run electron:pack
```

完成后在 **`webp2png/release/`** 下找到 **`.dmg`** 或 **`.app`**。双击 dmg，把应用拖进「应用程序」，再启动试用转换功能。

**注意**：若曾把 **`build/`** 加进 `.gitignore`，可能导致 **`extraResources` 拷贝不完整**、打开后 **`Cannot GET /`**。本仓库已改为不把 `build/` 整体忽略，并把前端放进 `server/client-dist` 以降低遗漏风险；若你 fork 后改回忽略 `build/`，需同步调整策略。

---

## 6. 方式二：Tauri 版（webp2png-tauri）—— 在做什么

Tauri 可以理解为：**壳很轻**，窗口里用你的 **HTML/CSS/JS（Vue 构建产物）** 做界面，但**不自带一整颗 Chromium**；在 macOS 上通常用系统自带的 **WebKit（WKWebView）** 来渲染页面。

本示例里：

- **前端**：Vue + Vite，开发时 `tauri dev` 会起 Vite（配置里常见 `localhost:1420`）。
- **转换逻辑**：放在 **Rust** 里，通过 **`#[tauri::command]`** 暴露给前端 **`invoke('convert_paths', …)`**；选文件用 **`@tauri-apps/plugin-dialog`** 拿到真实路径，再由 Rust 读盘、编码、返回 base64（前端再触发下载）。

也就是说：**界面仍是 Web**，**重活在 Rust 二进制里**，安装包里**没有** Node + sharp 那一整棵运行时。

---

## 7. 方式二：详细步骤与关键代码

### 7.1 你要跑什么命令

在 **`webp2png-tauri/`**：

| 命令 | 作用 |
|------|------|
| `npm install` | 安装前端与 `@tauri-apps/cli` 等 |
| `npm run tauri dev` | 开发：起 Vite + 打开带系统 WebView 的窗口 |
| `npm run tauri build` | 生产：先 `vite build`，再 `cargo build --release` 并打 bundle |

`package.json` 示例：

```json
{
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "tauri": "tauri"
  }
}
```

实际打包命令一般是：

```bash
npm run tauri build
```

（等价于 `npm exec tauri build`。）

### 7.2 关键配置：`tauri.conf.json`

文件：`webp2png-tauri/src-tauri/tauri.conf.json`（节选）

- **`beforeDevCommand` / `devUrl`**：开发时先起前端开发服务器。
- **`beforeBuildCommand` / `frontendDist`**：发布构建前先 `vite build`，产物目录交给 Tauri 打进包。
- **`bundle.targets`**：例如 `"all"` 或指定 `dmg` / `nsis` 等。

### 7.3 关键代码：Rust 命令 + 前端调用

- Rust：`src-tauri/src/main.rs` 注册 `convert::convert_paths` 等命令；`src-tauri/src/convert.rs` 内完成解码、编码、zip、base64 等。
- 前端：`src/App.vue` 使用 `open()` 选文件、`invoke()` 调 Rust。

（具体实现以仓库源码为准，此处不重复粘贴大段代码，避免与后续迭代不一致；阅读时可全局搜索 `convert_paths`、`invoke`。）

### 7.4 体积「只有几 MB」时你在看什么

在 **Finder** 里对 **`.app`** 显示「大小」时，有时主要显示**可执行文件本体**；而 **Tauri** 的 `.app` 里还可能有 `Resources`、框架链接方式等差异。更稳妥是比较 **整个 `.app` 包** 或 **dmg 挂载后的内容**（「显示简介」或终端 `du -sh`）。  
即便如此，**Tauri 通常仍比 Electron 小一个数量级以上**，原因见下一节。

---

## 8. 为什么体积差这么多？298MB vs 约 6MB

下面用「**钱都花在哪了**」来理解，数字随版本会浮动，**量级关系**稳定。

### 8.1 Electron 版：大块头主要来自「自带浏览器 + 运行时 + 你的 server」

约 **298MB** 的 macOS `.app` 常见构成包括：

1. **Electron 运行时 + Chromium**  
   每个 Electron 应用都带一份（或共享结构下的主要部分）**Chromium** 相关文件，用于渲染页面与提供现代 Web API。Chromium 本身就是**百 MB 级**体量。
2. **Node 能力与绑定**  
   Electron 在壳里集成了与 Chromium 配套的 **Node** 能力；你的业务又通过 **`ELECTRON_RUN_AS_NODE`** 再跑一层 **Express**，逻辑上仍是「完整 Node 生态」路径。
3. **`extraResources` 里的整棵 `server/`**  
   含 **`npm ci --omit=dev` 后的 `node_modules`**、**sharp 的原生二进制**、**archiver、express、multer** 等依赖。sharp 还会带上 **libvips** 相关原生库，体积不小。
4. **前端构建产物**  
   Vue 打包后的 `js/css` 相对上面几项通常只是「零头」，但也会算进总包。

所以：**不是**「转换一个小图片就要 298MB」，而是：**为了在任何 Mac 上都能不依赖用户自己装浏览器/Node，就把一整套运行时都带上了**。

### 8.2 Tauri 版：小头主要来自「Rust 二进制 + 静态资源 + 少量壳」

你看到的 **约 6MB** 往往接近：

- **Rust 编译出来的主程序**（优化后体积较小）；
- **内嵌/随包的前端静态资源**（几 MB 以内很常见）；
- **不包含一整颗 Chromium**。

页面渲染走 **系统 WebView**（macOS 上系统已带 WebKit），因此**不必**再打包一个 Chrome。

注意：

- **Windows** 上 Tauri 通常依赖 **WebView2**；首次安装可能触发系统/运行时安装或更新，**这不完全等价于「安装包只有几 MB 就包含一切」**，但应用自身安装包仍通常远小于 Electron。
- 若你对比的是 **`.app` 里单个 Mach-O 文件** vs **整个 `.app` 包**，数字也会差很多；建议用 **`du -sh Your.app`** 对比整体。

### 8.3 一句话对比

| 方案 | 体积大的核心原因 |
|------|------------------|
| Electron | **自带 Chromium + 完整桌面端 Node 路径 + sharp/node_modules** |
| Tauri | **系统 WebView 渲染 + Rust 二进制负责业务**，无整颗 Chromium、无 Node 运行时树 |

---

## 9. 优缺点与适用场景（结合 WebP 转换例子）

### 9.1 Electron

**优点**

- **生态极大**：像本例的 **sharp**，在 Node 里「装好就能用」，画质、格式、边界情况资料多。
- **与浏览器行为一致**：自带 Chromium，复杂 CSS/新特性相对省心。
- **团队只熟悉 JS/TS** 时上手快；打包链（electron-builder）成熟。

**缺点**

- **安装包大、内存占用高**（自带浏览器内核）。
- **带原生模块**时，要注意 **Electron ABI 与 rebuild**（本例已在 prepare 里处理）。
- **安全模型**要自觉：主进程/预加载/渲染进程边界要设计好。

**更适合 WebP 例子的场景**

- 强依赖 **sharp** 或大量 **npm 原生模块**；
- 希望 **与现有 Node 后端几乎不改** 就塞进桌面壳；
- 能接受 **体积换开发效率/兼容性**。

### 9.2 Tauri

**优点**

- **安装包显著更小**，运行时内存通常也更省。
- **安全模型偏「默认收紧」**：权限、插件能力多显式声明。
- **Rust 侧性能好**，适合把「重计算」固化在本地命令里。

**缺点**

- 需要 **Rust 工具链**与跨平台编译心智（Windows 包常见做法是在 Windows 或 CI 上打）。
- **Web 能力 = 系统 WebView 能力**：极端新特性要各平台实测。
- 本例中 **WebP 有损质量**若要用 `image` 自带编码器，能力可能不如 sharp 灵活（项目里已对 WebP 有损做过取舍说明）。

**更适合 WebP 例子的场景**

- 更看重 **安装包体积与资源占用**；
- 愿意把转换逻辑放在 **Rust**（或接受与 Node 版略有差异）；
- 系统交互以 **文件/对话框/窗口** 等为主。

### 9.3 对照表（快速选型）

| 维度 | Electron（本仓库 webp2png） | Tauri（本仓库 webp2png-tauri） |
|------|-----------------------------|----------------------------------|
| 典型体积 | **大（~百 MB～数百 MB）** | **小（常个位数～数十 MB 量级，视统计口径）** |
| 渲染引擎 | **自带 Chromium** | **系统 WebView** |
| 业务语言 | **Node + sharp** | **Rust + image 等** |
| 环境门槛 | Node +（打包时）对齐 Electron 与原生模块 | Node（前端）+ **Rust** + 各平台系统依赖 |
| Windows exe | 可在 Windows 或 CI 上打；Mac 交叉打 Win 常踩 sharp 坑 | 建议在 **Windows 或 CI** 上打 |

---

## 10. 想打 Windows 的 exe 怎么办

### 10.1 Tauri

- **最省心**：在一台 **Windows** 上安装 Rust、Node、VS C++ Build Tools 后执行 `npm run tauri build`；或使用 **GitHub Actions `windows-latest`** 自动出包下载。
- **不推荐小白**在 Mac 上硬啃交叉编译链。

### 10.2 Electron（webp2png）

- `package.json` 里已配置 **`win.target: ["nsis"]`** 等，同样建议在 **Windows 或 CI** 执行 `npm run electron:pack`，以便 **sharp** 得到 **Windows 版**原生二进制。

---

## 结语

- **Electron**：像「**自带一整套厨房**」上门做菜——重，但家伙齐、菜谱（npm）多。  
- **Tauri**：像「**用你家的灶台（系统 WebView）**」，自己带一个「**精致小料理机（Rust 二进制）**」——轻，但要会一点 Rust/工具链。

以 **WebP 批量转换** 为例：要 **sharp 级能力与 Node 现成方案**，选 **Electron** 更顺；要 **小安装包、本地资源省**，选 **Tauri** 更贴。体积差异的本质是：**有没有把 Chromium 和 Node 运行时树一起卖给用户**。

---

*文档生成自本课程仓库示例项目；命令与版本以你本机 `package.json` 为准。*
