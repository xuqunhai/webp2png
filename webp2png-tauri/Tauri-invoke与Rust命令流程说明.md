# 为什么 `invoke("convert_paths", …)` 能调用到 Rust 里的 `convert_paths`？—— 小白也能懂的流程

本文专门回答：**在 `webp2png-tauri/src/App.vue` 里写一行 `invoke<ConvertOut>("convert_paths", { … })`，为什么就会执行 `src-tauri/src/convert.rs` 里的 Rust 函数？**  
会讲清「谁找谁、数据怎么过去、结果怎么回来」，并配上**流程图**和**极简代码类比**。

---

## 1. 先记住三个角色（像餐厅点餐）

| 角色 | 在本项目里是谁 | 比喻 |
|------|----------------|------|
| **顾客** | 网页里的 Vue（`App.vue`） | 点菜的人 |
| **传菜员** | Tauri 注入到 WebView 里的 **IPC 桥梁**（你看不见的胶水代码） | 把单子送到后厨、把菜端回来 |
| **后厨** | Rust 主程序（`main.rs` 启动的运行时 + `convert.rs`） | 真正做菜 |

`invoke` 就是顾客对传菜员说：**「帮我下单：菜名是 `convert_paths`，规格是这份 payload」**。

---

## 2. 整体流程图（从点击到 Rust 再返回）

下面用 **Mermaid 顺序图** 表示一次 `invoke("convert_paths", { paths, format, quality })` 的大致路径（概念上与 Tauri 2 一致；实现细节由框架封装）。

```mermaid
sequenceDiagram
  participant Vue as App.vue (前端 JS)
  participant API as @tauri-apps/api (invoke)
  participant IPC as WebView ↔ 原生 IPC
  participant Core as Tauri 核心 (Rust 运行时)
  participant Cmd as convert_paths (Rust)

  Vue->>API: invoke("convert_paths", payload)
  API->>IPC: 序列化参数 → 发消息
  IPC->>Core: 投递到原生侧
  Core->>Core: 按「命令名」查表
  Core->>Cmd: 反序列化参数 → 调用函数
  Cmd-->>Core: Result<ConvertOutput, String>
  Core->>IPC: 序列化返回值 / 错误
  IPC->>API: 回传
  API-->>Vue: Promise resolve / reject
```

**一句话**：前端不直接「调用 Rust 函数指针」，而是发一条**带名字、带参数**的跨边界消息；原生侧有一个**注册表**，按名字找到 Rust 函数再执行。

---

## 3. 第一步：Rust 侧先把「菜名」登记到「菜单」上

文件 `src-tauri/src/main.rs` 里有：

```rust
.invoke_handler(tauri::generate_handler![convert::convert_paths])
```

### 3.1 这行在干什么？

- **`generate_handler![…]`** 是 Rust **宏**（macro）：在**编译期**展开成一大段代码。
- 展开后的效果（用伪代码理解即可）大致相当于：

```rust
// 伪代码：帮助理解，不是真实源码
fn register_commands() {
  注册("convert_paths", |参数: 来自前端的 JSON| {
    把参数反序列化成 (paths, format, quality)
    调用 convert::convert_paths(paths, format, quality)
    把返回值序列化成 JSON 发回前端
  });
}
```

也就是说：**编译完成后，Tauri 内部已经有一张表**：字符串 **`"convert_paths"`** → 对应要跑的 Rust 逻辑。

### 3.2 为什么一定是 `convert_paths` 这个名字？

在 `convert.rs` 里函数写成：

```rust
#[tauri::command]
pub fn convert_paths(paths: Vec<String>, format: String, quality: u8) -> Result<ConvertOutput, String> {
```

默认规则（可改，本例未改）：**命令名 = Rust 函数名**，即 **`convert_paths`**。  
所以前端 `invoke` 的第一个字符串参数，必须和这个**完全一致**（大小写、下划线都要对）。

**若写错名字**会怎样？相当于点了菜单上没有的菜 → 原生侧找不到处理器 → `invoke` 的 Promise **reject**，前端 `catch` 能收到错误信息。

---

## 4. 第二步：前端 `invoke` 发「点名 + 参数包」

`App.vue` 里：

```typescript
import { invoke } from "@tauri-apps/api/core";

const out = await invoke<ConvertOut>("convert_paths", {
  paths: paths.value,
  format: format.value,
  quality: quality.value,
});
```

### 4.1 `"convert_paths"` 是什么？

就是上一步在 Rust 里**注册过的命令名字符串**。两边像**暗号对上了**，才能路由到同一个函数。

### 4.2 第二个参数 `{ paths, format, quality }` 是什么？

是一个 **JavaScript 对象**。Tauri 会把它**序列化**（通常变成 **JSON**）塞进 IPC 消息里，发给原生侧。

### 4.3 `invoke<ConvertOut>(…)` 里的 `<ConvertOut>` 是给谁看的？

**只给 TypeScript 编译器看**，用来在写代码时做类型检查、自动补全。  
**运行时浏览器里并没有「ConvertOut 类型」**——真正传过去的是普通 JSON；回来时也是 JSON，TS 只是**假定**它符合 `ConvertOut` 形状。

类比：

```typescript
// 类比：泛型就像「便利贴」，提醒自己返回值长什么样，不会印进磁盘里的 JSON
const data = await fetch("/api").then((r) => r.json() as MyType);
```

---

## 5. 第三步：跨边界通信 = IPC（进程/线程之间的消息）

WebView 里跑的 JS 和 Tauri 的 Rust 运行时**不是同一块内存**，不能像普通函数那样「直接跳过去调用」。

中间要用 **IPC（Inter-Process Communication，进程间通信）** 或同进程内的等价通道：

- macOS 上常见是 WebView 与原生代码之间的 **message bridge**；
- 对你写业务的人来说，细节被 **`@tauri-apps/api` 的 `invoke`** 和 **Tauri 核心** 封装掉了。

**小白类比**：你在微信里给文件传输助手发一条消息，对方手机收到再处理——不是「你的手指直接摸到对方 CPU」。

---

## 6. 第四步：Rust 收到消息后——反序列化 → 调函数 → 再序列化

### 6.1 反序列化（JSON → Rust 结构）

Rust 侧用 **serde** 家族把 JSON 变成 Rust 类型。命令参数要能和函数参数对上：

```rust
// 前端传 { "paths": [...], "format": "png", "quality": 90 }
// 框架尝试对应到：
pub fn convert_paths(paths: Vec<String>, format: String, quality: u8)
```

若字段名对不上、类型对不上，会在原生侧报错，`invoke` 会 **reject**。

### 6.2 执行 `convert_paths`

就是正常执行 Rust 函数：读文件、`image` 编解码、打 zip、base64 等。

### 6.3 返回值再序列化（Rust → JSON）

`ConvertOutput` 上有 **`#[derive(Serialize)]`**，所以成功时可以变成 JSON 发回；`Result::Err` 会变成 `invoke` 的 **reject**（前端进 `catch`）。

```rust
#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum ConvertOutput {
  Single { filename: String, data_b64: String },
  Zip { filename: String, data_b64: String },
}
```

前端收到的 JSON 大致形如：

```json
{ "kind": "single", "filename": "a.png", "data_b64": "iVBORw0KGgo..." }
```

---

## 7. 第五步：Promise 回到 Vue，继续写 UI 逻辑

`await invoke(...)` 等到 IPC 返回后：

- 成功：`out` 当作普通对象用 → `b64ToBlob`、`downloadBlob`；
- 失败：进 `catch`，把 `e` 显示给用户。

至此闭环结束。

---

## 8. 再画一张「分层」示意图（谁在什么层）

```mermaid
flowchart TB
  subgraph L1["用户看得见"]
    A["Vue / HTML / CSS"]
  end

  subgraph L2["浏览器引擎里"]
    B["WebView 执行 JS"]
    C["invoke（来自 tauri-apps/api）"]
  end

  subgraph L3["Tauri 原生层"]
    D["IPC 路由 + 命令表"]
    E["Rust 函数 convert_paths"]
  end

  A --> B
  B --> C
  C -->|序列化消息| D
  D --> E
  E -->|返回值序列化| D
  D --> C
  C --> A
```

---

## 9. 和「普通调后端 API」有什么相同和不同？

### 9.1 相同点（心智模型）

都像 **「发请求 → 等响应」**：

```typescript
// 调自家 HTTP 接口（伪代码）
const r = await fetch("/api/convert", { method: "POST", body: JSON.stringify(payload) });

// 调 Tauri 命令（本例）
const r = await invoke("convert_paths", payload);
```

都是 **异步**，都用 **结构化数据** 传参。

### 9.2 不同点（要心里有数）

| 对比 | HTTP 调后端 | Tauri `invoke` |
|------|----------------|----------------|
| 对方是谁 | 另一个进程里的 HTTP 服务 | **同一个桌面应用**里的 Rust 运行时 |
| 地址 | URL | **命令名字符串** |
| 协议 | HTTP | **IPC（框架封装）** |
| 类型 | 常手写或 openapi 生成 | TS 泛型 + Rust serde 对齐 |

---

## 10. 常见小白问题 FAQ

### Q1：我能不能把命令名改成 `convertPaths`（驼峰）？

可以，但要在 Rust 侧用属性显式改名，并和前端 `invoke` 保持一致。本例统一用 **`convert_paths`**，少踩坑。

### Q2：不传 `paths` 只传别的字段会怎样？

Rust 函数签名对不上 → 反序列化失败 → `invoke` **reject**。

### Q3：`invoke` 能传 `File` 对象吗？

不能指望把整个 `File` 自动传到 Rust。常见做法是：**传路径字符串**（本例用系统对话框拿到路径），或读成 `ArrayBuffer` 再设计别的命令传字节——都要双方约定好。

### Q4：`capabilities` 和 `invoke` 是什么关系？

- **`invoke` 调你自己注册的命令**：一般由 **`generate_handler`** 注册，**不**等于任意系统 API。
- **对话框、文件系统**等往往还要 **plugin + capabilities** 授权（本例 `dialog:default`）。  
可以理解为：**「能点菜」**和 **「能进冷库取食材」**是两套权限，都要配置/注册好。

---

## 11. 超短「对暗号」检查清单（自己写新项目时用）

1. Rust：`#[tauri::command]` + `pub fn 某名字(...)`  
2. Rust：`main.rs` 里 **`generate_handler![..., 模块::某名字]`** 注册进去  
3. 前端：**`invoke("某名字", { 字段: 和参数能对上 })`**  
4. 类型：字段名、基本类型（字符串/数字/数组）要能对上 serde  
5. 需要系统能力时：**plugin + capabilities** 别漏

---

## 12. 结语

`invoke("convert_paths", payload)` 能执行 Rust 里的 `convert_paths`，**不是因为 JS「直接调到了」Rust 函数**，而是因为：

1. Rust 编译期通过 **`generate_handler!`** 把 **`convert_paths`** 登记进 **命令表**；  
2. 运行时 **`invoke`** 通过 **IPC** 发送 **命令名 + 序列化参数**；  
3. Tauri 核心 **查表、反序列化、调用、序列化返回**；  
4. 前端 **`await`** 拿到结果。

把这条链路想通，后面你再加新命令（例如 `get_version`、`open_output_dir`），也就是 **「Rust 注册 + 前端 invoke 对暗号」** 同一套模式重复一遍。

---

*本文档为独立说明，可与 `小白也能懂的-src-tauri文件夹说明.md` 搭配阅读。*
