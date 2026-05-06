# 小白也能懂的：`webp2png-tauri/src-tauri` 文件夹说明

本文用**尽量少术语**的方式，说明 Tauri 项目里 **`src-tauri`** 这一层在干什么、每个文件大概负责什么、和「网页里的 Vue」怎么配合。以本仓库的 **WebP 批量转换** 为例。

---

## 1. 先建立一张「地图」

可以把整个 `webp2png-tauri` 想成一家小店：

| 区域 | 比喻 | 技术含义 |
|------|------|----------|
| 外面的 `src/`、`index.html` | **门面、菜单（顾客看得见）** | Vue 做的界面，运行在**系统自带的网页视图**里 |
| **`src-tauri/`** | **后厨（顾客看不见）** | **Rust** 写的「真·桌面程序」：读文件、转图片、打包 zip 等 |

**Tauri 的职责**：把「门面」和「后厨」接在一起。门面用 **JS/TS** 点按钮，后厨用 **Rust** 干重活。

```
用户点击「转换」
    ↓
Vue 里 invoke('convert_paths', …)   ← 像打电话到后厨
    ↓
Rust 里的 convert_paths 函数执行    ← 后厨做菜
    ↓
结果（base64 等）返回给 Vue         ← 端上桌
```

下面按 **`src-tauri` 里有什么文件** 逐个说。

---

## 2. `src-tauri` 里常见内容一览（先看目录）

**你主要会改、会看的**（建议新手心里有数）：

```
src-tauri/
├── Cargo.toml           ← Rust 项目清单：名字、依赖库
├── tauri.conf.json      ← Tauri「总开关」：窗口、打包、前后端怎么衔接
├── build.rs             ← 编译前要跑的一小段 Rust（一般不用改）
├── src/
│   ├── main.rs          ← 程序入口：注册插件、注册「可被网页调用的命令」
│   └── convert.rs       ← 本例核心：读 WebP、转格式、打 zip
├── capabilities/
│   └── default.json     ← 权限：允许网页调对话框等
└── icons/               ← 应用图标（打包用）
```

**第一次 `tauri build` 后可能多出来的**（自动生成，一般**不用手改**）：

- **`gen/`**：Tauri 根据配置生成的权限/类型描述等。
- **`target/`**：Rust 编译产物（可执行文件、中间文件），体积大，**可删**（删了下次重新编译）。

---

## 3. `Cargo.toml`：Rust 的「购物清单」

**作用**：告诉 Rust 编译器——这个项目叫什么、要用哪些**外部库（crate）**。

本例里和「转图」相关的几行可以理解为：

| 依赖 | 在本项目里干什么 |
|------|-------------------|
| `tauri` | Tauri 主框架：窗口、事件、和前端通信 |
| `tauri-plugin-dialog` | 系统**文件选择对话框**（选多张 WebP） |
| `serde` | 把 Rust 里的结构体**序列化成 JSON** 给前端用 |
| `image` | 读图、编码成 PNG / JPEG / WebP（无损）等 |
| `zip` | 多文件时打成 **zip** |
| `base64` | 把二进制结果编成 **Base64 字符串**，方便通过 IPC 传给 JS |

`[build-dependencies]` 里的 **`tauri-build`**：只在**编译过程**用，打进用户电脑里的最终程序里不会带着它「跑业务」。

**小白记忆法**：`Cargo.toml` ≈ Node 项目里的 `package.json`（但写的是 Rust 世界）。

---

## 4. `tauri.conf.json`：总配置（窗口 + 打包 + 和前端怎么接）

这是 **Tauri 2** 的主配置文件（JSON）。本例里几块最重要：

### 4.1 `build`：开发 / 发布时前后端怎么配合

```json
"build": {
  "beforeDevCommand": "npm run dev",
  "devUrl": "http://localhost:1420",
  "beforeBuildCommand": "npm run build",
  "frontendDist": "../dist"
}
```

- **开发**：先执行 `npm run dev`（在项目根跑 Vite），窗口里打开 **`http://localhost:1420`** 看界面。
- **发布**：先 `npm run build` 得到前端的 **`dist/`**，路径是 **`../dist`**（相对 `src-tauri` 往上一级就是 `webp2png-tauri/dist`）。

### 4.2 `app.windows`：窗口长什么样

```json
"windows": [
  {
    "label": "main",
    "title": "WebP 批量转换 (Tauri)",
    "width": 920,
    "height": 820
  }
]
```

- **`label": "main"`**：这扇窗的「名字」，后面权限里会引用它。

### 4.3 `bundle`：安装包、图标

- **`targets`**：要打哪些平台的包（如 dmg、exe 等，具体看官方文档）。
- **`icon`**：打包用的图标文件路径（在 `icons/` 目录）。

---

## 5. `build.rs`：编译前钩子（本例超简单）

```rust
fn main() {
  tauri_build::build()
}
```

**作用**：执行 `cargo build` 时，**先**跑 Tauri 自带的构建逻辑（处理资源、权限等）。  
本仓库**没有**在这里写自定义逻辑，新手可以**先不用管**。

---

## 6. `src/main.rs`：程序入口——「注册后厨菜单」

```rust
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod convert;

fn main() {
  tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .invoke_handler(tauri::generate_handler![convert::convert_paths])
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}
```

用大白话读：

1. **`mod convert;`**  
   把 **`convert.rs`** 这个文件当成一个模块引进来（像 `import` 一个文件）。

2. **`.plugin(tauri_plugin_dialog::init())`**  
   启用「文件对话框」能力，否则前端没法用系统选文件窗口。

3. **`.invoke_handler(tauri::generate_handler![convert::convert_paths])`**  
   向 Tauri 注册：**前端可以 `invoke` 调用的函数名叫 `convert_paths`**，实现在 `convert.rs` 里。

4. **`.run(tauri::generate_context!())`**  
   真正启动应用（窗口、事件循环等）。`generate_context!()` 是宏，由 Tauri 在编译时注入配置。

第一行 **`windows_subsystem`**：在 Windows 发布模式下**不弹黑色控制台窗口**；对 macOS 无感，可忽略。

---

## 7. `src/convert.rs`：核心业务——「转图工厂」

这是 **WebP 批量转换** 的 Rust 实现，和 Vue 的关系：

- Vue：**收集用户选中的文件路径**（字符串数组），点按钮后 **`invoke('convert_paths', { paths, format, quality })`**。
- Rust：**`convert_paths`** 根据路径读盘 → 解码 WebP → 按格式编码 → 单文件直接返回，多文件打 zip → 用 **Base64** 包一层返回给前端。

### 7.1 返回给前端的「信封」长什么样

Rust 里用枚举描述两种结果（再序列化成 JSON）：

```rust
#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum ConvertOutput {
  Single { filename: String, data_b64: String },
  Zip { filename: String, data_b64: String },
}
```

前端拿到的 JSON 大致形如：

- 单张：`{ "kind": "single", "filename": "xxx.png", "data_b64": "..." }`
- 多张：`{ "kind": "zip", "filename": "converted.zip", "data_b64": "..." }`

前端把 `data_b64` 解码成二进制，再触发浏览器下载即可。

### 7.2 暴露给前端的「窗口」：`#[tauri::command]`

```rust
#[tauri::command]
pub fn convert_paths(paths: Vec<String>, format: String, quality: u8) -> Result<ConvertOutput, String> {
  // …校验、转码、打 zip…
}
```

- **`#[tauri::command]`**：标记这个函数可以被 **`invoke`** 调用。
- 参数类型要和前端传的字段**对得上**（名字、类型一致或可被 serde 转换）。

### 7.3 和 Electron 版的一个小区别（了解即可）

本例里 **WebP 再输出为 WebP** 时，用的是 `image` 库里 **无损 WebP 编码**（`WebPEncoder::new_lossless`），**画质滑块对 WebP 输出不起作用**；PNG/JPEG 仍可按项目逻辑使用 `quality`。  
Electron 版用 **sharp**，有损 WebP 等能力更全——这是**库选型**差异，不是 Tauri 本身做不到，而是当前示例代码的取舍。

---

## 8. `capabilities/default.json`：权限白名单

```json
{
  "identifier": "default",
  "windows": ["main"],
  "permissions": ["core:default", "dialog:default"]
}
```

**Tauri 2 的思路**：前端**不能**随便调系统能力，要在 **`capabilities`** 里写明「允许什么」。

- **`windows": ["main"]`**：这些权限作用在 **`label` 为 `main`** 的那扇窗口上。
- **`dialog:default`**：允许使用对话框插件的默认能力（否则 `open()` 可能失败）。

**小白记忆法**：像手机 App 问你「是否允许访问相册」——这里是提前在配置里勾好。

---

## 9. `icons/`：应用图标

打包 dmg / 安装包时需要图标文件。`tauri.conf.json` 的 `bundle.icon` 指向这里的 PNG。

若你改图标，只要保证**路径和文件名**与配置一致即可。

---

## 10. 前端怎么「呼叫」Rust（对照理解）

在 Vue（`src/App.vue`）里，逻辑上可以想成两步：

**① 用系统对话框选文件（得到真实路径）**

```typescript
import { open } from "@tauri-apps/plugin-dialog";

const selected = await open({
  multiple: true,
  filters: [{ name: "WebP", extensions: ["webp"] }],
});
const paths = Array.isArray(selected) ? selected : selected ? [selected] : [];
```

**② 把路径交给 Rust 去转**

```typescript
import { invoke } from "@tauri-apps/api/core";

const result = await invoke("convert_paths", {
  paths,
  format: "png",
  quality: 90,
});
```

Rust 里函数名 **`convert_paths`** 必须和 **`invoke` 第一个参数**一致（和 `main.rs` 里注册的一致）。

---

## 11. 日常开发时你会动哪些地方？

| 需求 | 主要改哪里 |
|------|------------|
| 改界面、按钮、文案 | `webp2png-tauri/src/`（Vue） |
| 改转换规则、加格式、改 zip 逻辑 | `src-tauri/src/convert.rs` |
| 新增一个给前端调用的 Rust 函数 | 新建或扩展现有 `.rs`，在 **`main.rs`** 里 `generate_handler![…]` 注册 |
| 改窗口大小、标题 | `tauri.conf.json` → `app.windows` |
| 改应用名、包 id、打哪些平台包 | `tauri.conf.json` → `productName`、`identifier`、`bundle` |
| 需要读文件、剪贴板等系统能力 | 加对应 **plugin**，并在 **`capabilities`** 里加 **permissions** |
| 加 Rust 依赖 | **`Cargo.toml`** 的 `[dependencies]` |

---

## 12. 一句话总结

- **`src-tauri`** = 用 **Rust** 写的「**桌面程序本体**」：配置、入口、权限、图标、**真正干活的逻辑**都在这里。  
- **`src/`（Vue）** = 「**用户看得见的界面**」，通过 **`invoke`** 让 Rust 帮忙做重活。  
- 读代码顺序建议：**`tauri.conf.json`** → **`main.rs`**（入口注册了谁）→ **`convert.rs`**（业务怎么做）→ **`capabilities`**（允许前端用什么）。

把这条线串起来，就不容易被 `target/`、`gen/` 里自动生成的一大堆文件吓到——那些多数是**编译产物**，理解 **`src-tauri` 里上面那张表** 就够入门了。

---

*文档对应仓库路径：`webp2png-tauri/`，与 `src-tauri` 为相对父子目录。*
