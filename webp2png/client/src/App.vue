<script setup lang="ts">
import { computed, ref } from "vue";

type OutputFormat = "png" | "jpeg" | "webp";

const files = ref<File[]>([]);
const format = ref<OutputFormat>("png");
const quality = ref(90);
const loading = ref(false);
const message = ref("");
const error = ref("");

const inputRef = ref<HTMLInputElement | null>(null);

const qualityHint = computed(() => {
  if (format.value === "png") {
    return "PNG 为无损格式；数值越高压缩越轻、文件通常更大。";
  }
  return "数值越高画质越好、文件通常越大。";
});

function onPick(e: Event) {
  const input = e.target as HTMLInputElement;
  const list = input.files ? Array.from(input.files) : [];
  const webp = list.filter(
    (f) => f.type === "image/webp" || f.name.toLowerCase().endsWith(".webp")
  );
  error.value = "";
  if (list.length && webp.length !== list.length) {
    error.value = "已忽略非 WebP 文件，仅保留 .webp。";
  }
  files.value = webp;
  input.value = "";
}

function clearFiles() {
  files.value = [];
  error.value = "";
  message.value = "";
}

async function convert() {
  if (!files.value.length) {
    error.value = "请先选择 WebP 图片。";
    return;
  }
  loading.value = true;
  error.value = "";
  message.value = "";
  try {
    const fd = new FormData();
    files.value.forEach((f) => fd.append("files", f));
    fd.append("format", format.value);
    fd.append("quality", String(quality.value));

    const res = await fetch("/api/convert", {
      method: "POST",
      body: fd,
    });

    const ct = res.headers.get("Content-Type") || "";

    if (!res.ok) {
      if (ct.includes("application/json")) {
        const j = (await res.json()) as { error?: string };
        throw new Error(j.error || res.statusText);
      }
      throw new Error(await res.text());
    }

    const blob = await res.blob();
    const cd = res.headers.get("Content-Disposition") || "";
    const match = /filename\*=UTF-8''([^;]+)/i.exec(cd);
    const fallback =
      files.value.length > 1 ? `converted2${format.value}.zip` : `converted${format.value === "jpeg" ? ".jpg" : format.value === "webp" ? ".webp" : ".png"}`;
    const filename = match ? decodeURIComponent(match[1]) : fallback;

    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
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
      <p class="sub">上传一张或多张 WebP，在浏览器中提交到本地服务，输出 PNG / JPEG / WebP，并可调节画质相关参数。</p>
    </header>

    <section class="section">
      <label class="label">选择图片（仅 WebP）</label>
      <div class="row">
        <button type="button" class="btn secondary" @click="inputRef?.click()">选择文件</button>
        <input
          ref="inputRef"
          type="file"
          accept="image/webp,.webp"
          multiple
          class="hidden"
          @change="onPick"
        />
        <button v-if="files.length" type="button" class="btn ghost" @click="clearFiles">清空</button>
      </div>
      <p v-if="files.length" class="meta">已选 {{ files.length }} 个文件</p>
      <ul v-if="files.length" class="list">
        <li v-for="(f, i) in files" :key="i">{{ f.name }}</li>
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

    <button type="button" class="btn primary" :disabled="loading || !files.length" @click="convert">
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

.hidden {
  display: none;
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
