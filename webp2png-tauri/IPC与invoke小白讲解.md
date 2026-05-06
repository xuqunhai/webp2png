# IPC 和 `invoke`：用最短代码讲清「为什么不能直接调 Rust」

你读到的那一段，核心只有三句话：

1. **网页里的 JS** 和 **Rust 写的原生逻辑** 不在同一块内存里。  
2. 所以不能像 `foo()` 那样「一跳就进 Rust」。  
3. 中间只能 **传消息**——这就叫 **IPC（进程间通信）**；Tauri 帮你把「发消息、等回信」包装成了 **`invoke`**。

下面用**尽量少的代码**让你「知其然」。

---

## 1. 为什么不能「直接调用」？先看一段假代码

### 1.1 你以为可以（实际不行）

```javascript
// ❌ 想象：在网页里直接拿到 Rust 函数的地址并调用——浏览器里做不到
const result = convert_paths_rust(paths); // 不存在这种写法
```

**原因（一句话）**：  
网页（WebView）里的 JavaScript 跑在 **浏览器引擎**划出来的沙盒里；Rust 跑在 **Tauri 准备好的原生世界**里。两边**各有一块内存**，**指针不能互相乱指**，所以**没有**「同一个程序里的普通函数调用」那种关系。

### 1.2 实际只能：你传「纸条」，对方按纸条办事

```javascript
// ✅ 实际：发一条「带名字、带参数」的请求，等对方处理完把结果传回来
const result = await invoke("convert_paths", { paths, format, quality });
```

**`invoke` 做的事**可以粗想成三步：

1. 把你的参数变成**能跨边界传输**的字节（常见是 JSON）；  
2. 通过 **IPC 通道** 交给原生侧；  
3. 原生侧跑完，再把结果同样**打包传回** → `await` 结束。

---

## 2. 用「假 IPC」在纯 JS 里模拟一遍（不依赖 Tauri）

下面这段**整段都是普通 JavaScript**，没有 Rust。但它演示的**形状**和 `invoke` 很像：**不能调真·Rust，只能 `postMessage` 再 `onmessage` 回来**。

### 2.1 假装「网页线程」和「Rust 线程」是两个人

```javascript
// ========== 假装：这是「Rust 那边」注册的一张表（只认识命令名）==========
const 命令表 = {
  convert_paths({ paths, format, quality }) {
    // 假装真的读了盘、转了图，这里只返回假数据
    return { kind: "single", filename: "out.png", data_b64: "FAKE" };
  },
};

// ========== 假装：这是底层「IPC」——只负责传话 ==========
function 发消息给对方(命令名, 参数) {
  return new Promise((resolve, reject) => {
    const 处理函数 = 命令表[命令名];
    if (!处理函数) {
      reject(new Error("没有这个命令: " + 命令名));
      return;
    }
    // 真实 IPC 里：这里不是同步调用，而是「发到另一个线程/进程」
    // 教学用：我们直接同步调用，让你看清「查表 → 调函数 → 返回」
    try {
      const 结果 = 处理函数(参数);
      resolve(结果);
    } catch (e) {
      reject(e);
    }
  });
}

// ========== 假装：这就是你用的 invoke ==========
async function invoke(命令名, 参数) {
  return 发消息给对方(命令名, 参数);
}

// ========== 「网页里」的业务代码 ==========
(async () => {
  const out = await invoke("convert_paths", {
    paths: ["/tmp/a.webp"],
    format: "png",
    quality: 90,
  });
  console.log(out);
})();
```

**你要抓住的形状**：

| 步骤 | 上面假代码里对应谁 |
|------|-------------------|
| 命令名 `"convert_paths"` | 用来在 **`命令表`** 里查该执行谁 |
| 参数对象 | 必须和「后厨」能接住的形状一致 |
| `Promise` / `await` | 真实 IPC 往往是**异步**的（要等对方回信） |

Tauri 里的 **`invoke`**，本质上就是：**帮你写好「发消息 + 等回信」**，并且真的把线连到了 **Rust 编译进去的那张表**（`generate_handler!` 注册出来的）。

---

## 3. 和「微信发消息」类比（对应到代码）

| 生活 | 程序里 |
|------|--------|
| 你给文件传输助手发一条文字 | 前端 `invoke("convert_paths", payload)` |
| 微信服务器把消息投递到对方 | **IPC** 把 payload 投递到 Tauri 原生侧 |
| 对方手机上的 App 打开消息处理 | Rust 运行时根据**命令名**找到 `convert_paths` |
| 对方回你一条新消息 | 把返回值序列化后发回 → `invoke` 的 Promise resolve |

所以：**不是手指摸到对方 CPU**，而是 **「发消息 → 对方处理 → 回消息」**。

---

## 4. 再缩成「一张图」能记在脑子里

```
  网页里的 JS                    边界                    Rust 里
 ┌─────────────┐            ┌─────────┐            ┌─────────────┐
 │ invoke(...) │  ────────► │   IPC   │ ────────► │ 查命令名    │
 │ await 等结果 │  ◄──────── │ 传数据  │ ◄──────── │ 执行函数    │
 └─────────────┘            └─────────┘            └─────────────┘
```

**边界**就是：两边**不能直接互相 `()` 调用**，只能走 **IPC 这条管道**。

---

## 5. 和「调自己后端的 HTTP」差在哪？（一行代码对比）

```javascript
// HTTP：消息走网卡/本机端口，协议是 HTTP
await fetch("http://127.0.0.1:3001/api/convert", { method: "POST", body: JSON.stringify(x) });

// Tauri invoke：消息走 IPC，协议由 Tauri 封装（你不用自己写路径）
await invoke("convert_paths", x);
```

共同点：**都是「发结构化数据 → 等响应」**。  
不同点：**HTTP 对面是另一个服务**；**`invoke` 对面是同一个 App 里的 Rust**，不占用 3001 这种端口。

---

## 6. 小结（背这三句就够）

1. **WebView 里的 JS 调不到 Rust 的函数指针**——内存不共享。  
2. **只能传消息**，这条通路叫 **IPC**（概念上像发微信）。  
3. **`invoke` = Tauri 帮你做好的「发消息 + 等回信」**，你只要写**命令名**和**参数对象**。

真正项目里再打开 `App.vue` 里的 `invoke("convert_paths", …)`，对照本文的假代码 **`invoke` + `命令表`**，就会好懂很多。

---

*独立说明文档，可与 `Tauri-invoke与Rust命令流程说明.md` 搭配阅读。*
