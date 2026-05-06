<script setup lang="ts">
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { computed, ref } from "vue";

type OutputFormat = "png" | "jpeg" | "webp";

type ConvertOut =
  | { kind: "single"; filename: string; data_b64: string }
  | { kind: "zip"; filename: string; data_b64: string };

const paths = ref<string[]>([]);
const format = ref<OutputFormat>("png");
const quality = ref(90);
const loading = ref(false);
const message = ref("");
const error = ref("");

const qualityHint = computed(() => {
  if (format.value === "png") {
    return "PNG 为无损格式；数值越高压缩越轻、文件通常更大。";
  }
  if (format.value === "webp") {
    return "WebP：当前使用无损 VP8L 编码（与 image 库能力一致），画质滑块不作用于 WebP 输出。";
  }
  return "JPEG：数值越高画质越好、文件通常越大。";
});

const names = computed(() =>
  paths.value.map((p) => {
    const i = p.lastIndexOf("/");
    const j = p.lastIndexOf("\\");
    const k = Math.max(i, j);
    return k >= 0 ? p.slice(k + 1) : p;
  })
);

function b64ToBlob(b64: string, mime: string): Blob {
  const bin = atob(b64);
  const len = bin.length;
  const u8 = new Uint8Array(len);
  for (let i = 0; i < len; i++) u8[i] = bin.charCodeAt(i);
  return new Blob([u8], { type: mime });
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

async function pickWithDialog() {
  error.value = "";
  message.value = "";
  try {
    const selected = await open({
      multiple: true,
      filters: [{ name: "WebP", extensions: ["webp"] }],
    });
    if (selected === null) return;
    paths.value = Array.isArray(selected) ? selected : [selected];
  } catch (e) {
    error.value = e instanceof Error ? e.message : "无法打开文件对话框";
  }
}

function clearFiles() {
  paths.value = [];
  error.value = "";
  message.value = "";
}

async function convert() {
  if (!paths.value.length) {
    error.value = "请先选择 WebP 图片。";
    return;
  }
  loading.value = true;
  error.value = "";
  message.value = "";
  try {
    const out = await invoke<ConvertOut>("convert_paths", {
      paths: paths.value,
      format: format.value,
      quality: quality.value,
    });
    const mime =
      out.kind === "zip"
        ? "application/zip"
        : format.value === "jpeg"
          ? "image/jpeg"
          : format.value === "webp"
            ? "image/webp"
            : "image/png";
    const blob = b64ToBlob(out.data_b64, mime);
    downloadBlob(blob, out.filename);
    message.value = "已开始下载。";
  } catch (e) {
    error.value = e instanceof Error ? e.message : "转换失败";
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <div class="card">
    <header class="head">
      <h1>WebP 批量转换</h1>
      <p class="sub">
        使用系统 WebView + Rust（image）在本地解码 WebP 并输出 PNG / JPEG / WebP；多文件打包为 zip。请使用「选择文件」打开系统对话框。
      </p>
    </header>

    <section class="section">
      <label class="label">选择图片（仅 WebP）</label>
      <div class="row">
        <button type="button" class="btn secondary" @click="pickWithDialog">选择文件</button>
        <button v-if="paths.length" type="button" class="btn ghost" @click="clearFiles">清空</button>
      </div>
      <p v-if="paths.length" class="meta">已选 {{ paths.length }} 个文件</p>
      <ul v-if="paths.length" class="list">
        <li v-for="(n, i) in names" :key="i">{{ n }}</li>
      </ul>
    </section>

    <section class="section">
      <label class="label" for="fmt">输出格式</label>
      <select id="fmt" v-model="format" class="select">
        <option value="png">PNG</option>
        <option value="jpeg">JPEG</option>
        <option value="webp">WebP</option>
      </select>
    </section>

    <section class="section">
      <div class="slider-row">
        <label class="label" for="q">画质 / 压缩</label>
        <span class="badge">{{ quality }}</span>
      </div>
      <input id="q" v-model.number="quality" type="range" min="1" max="100" class="range" />
      <p class="hint">{{ qualityHint }}</p>
    </section>

    <p v-if="error" class="err">{{ error }}</p>
    <p v-if="message" class="ok">{{ message }}</p>

    <button type="button" class="btn primary" :disabled="loading || !paths.length" @click="convert">
      {{ loading ? "转换中…" : "开始转换并下载" }}
    </button>
  </div>
</template>

<style scoped>
.card {
  background: #fff;
  border-radius: 16px;
  padding: 1.75rem;
  box-shadow: 0 10px 40px rgba(15, 23, 42, 0.08);
  border: 1px solid #e2e8f0;
}

.head h1 {
  margin: 0 0 0.5rem;
  font-size: 1.5rem;
  font-weight: 700;
}

.sub {
  margin: 0;
  color: #64748b;
  font-size: 0.95rem;
}

.section {
  margin-top: 1.5rem;
}

.label {
  display: block;
  font-size: 0.875rem;
  font-weight: 600;
  color: #334155;
  margin-bottom: 0.5rem;
}

.row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
}

.meta {
  margin: 0.5rem 0 0;
  font-size: 0.875rem;
  color: #64748b;
}

.list {
  margin: 0.5rem 0 0;
  padding-left: 1.25rem;
  font-size: 0.875rem;
  color: #475569;
  max-height: 160px;
  overflow-y: auto;
}

.select {
  width: 100%;
  max-width: 280px;
  padding: 0.5rem 0.75rem;
  border-radius: 10px;
  border: 1px solid #cbd5e1;
  background: #fff;
  font-size: 1rem;
}

.slider-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}

.badge {
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  color: #0ea5e9;
  background: #e0f2fe;
  padding: 0.2rem 0.55rem;
  border-radius: 8px;
  font-size: 0.875rem;
}

.range {
  width: 100%;
  margin-top: 0.35rem;
}

.hint {
  margin: 0.35rem 0 0;
  font-size: 0.8rem;
  color: #94a3b8;
}

.btn {
  cursor: pointer;
  border: none;
  border-radius: 10px;
  padding: 0.55rem 1rem;
  font-size: 0.95rem;
  font-weight: 600;
}

.btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.primary {
  margin-top: 1.5rem;
  width: 100%;
  background: linear-gradient(135deg, #0ea5e9, #0284c7);
  color: #fff;
}

.secondary {
  background: #f1f5f9;
  color: #0f172a;
  border: 1px solid #e2e8f0;
}

.ghost {
  background: transparent;
  color: #64748b;
  border: 1px dashed #cbd5e1;
}

.err {
  margin-top: 1rem;
  color: #dc2626;
  font-size: 0.9rem;
}

.ok {
  margin-top: 0.5rem;
  color: #16a34a;
  font-size: 0.9rem;
}
</style>
