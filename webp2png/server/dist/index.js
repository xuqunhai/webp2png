import archiver from "archiver";
import cors from "cors";
import express from "express";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import multer from "multer";
import sharp from "sharp";
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 50 * 1024 * 1024, files: 50 },
});
const app = express();
const PORT = Number(process.env.PORT) || 3001;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
/**
 * 静态目录解析顺序：
 * 1. STATIC_DIR 环境变量（Electron 传入）
 * 2. server/client-dist（与 dist 并列，prepare 打包进 extraResources）
 * 3. Resources/client-dist（旧版与 server 并列，兼容已安装包）
 */
function resolveStaticDir() {
    const fromEnv = process.env.STATIC_DIR?.trim();
    if (fromEnv && fs.existsSync(fromEnv))
        return fromEnv;
    const embedded = path.resolve(__dirname, "..", "client-dist");
    if (fs.existsSync(embedded))
        return embedded;
    const legacySibling = path.resolve(__dirname, "..", "..", "client-dist");
    if (fs.existsSync(legacySibling))
        return legacySibling;
    if (fromEnv) {
        console.error("[webp2png] STATIC_DIR 无效且未找到 client-dist:", fromEnv);
    }
    return undefined;
}
const staticDir = resolveStaticDir();
app.use(cors(staticDir && fs.existsSync(staticDir)
    ? { origin: true, credentials: true }
    : {
        origin: ["http://localhost:5173", "http://127.0.0.1:5173"],
        credentials: true,
    }));
app.use(express.json());
function parseQuality(raw) {
    const n = typeof raw === "string" ? Number.parseInt(raw, 10) : Number(raw);
    if (!Number.isFinite(n))
        return 90;
    return Math.min(100, Math.max(1, Math.round(n)));
}
function parseFormat(raw) {
    const s = String(raw || "png").toLowerCase();
    if (s === "jpeg" || s === "jpg")
        return "jpeg";
    if (s === "webp")
        return "webp";
    return "png";
}
function baseName(name) {
    const i = name.lastIndexOf(".");
    return i > 0 ? name.slice(0, i) : name;
}
function extForFormat(f) {
    if (f === "jpeg")
        return ".jpg";
    if (f === "webp")
        return ".webp";
    return ".png";
}
async function convertBuffer(buf, format, quality) {
    let img = sharp(buf).rotate();
    switch (format) {
        case "jpeg":
            return img.jpeg({ quality, mozjpeg: true }).toBuffer();
        case "webp":
            return img.webp({ quality }).toBuffer();
        case "png": {
            const compressionLevel = Math.round(9 - (quality / 100) * 9);
            return img.png({ compressionLevel }).toBuffer();
        }
        default:
            return img.png({ compressionLevel: 6 }).toBuffer();
    }
}
app.post("/api/convert", upload.array("files", 50), async (req, res) => {
    try {
        const files = req.files;
        if (!files?.length) {
            res.status(400).json({ error: "请上传至少一张 WebP 图片" });
            return;
        }
        const format = parseFormat(req.body.format);
        const quality = parseQuality(req.body.quality);
        for (const f of files) {
            if (!f.mimetype.includes("webp") && !f.originalname.toLowerCase().endsWith(".webp")) {
                res.status(400).json({ error: `仅支持 WebP：${f.originalname}` });
                return;
            }
        }
        if (files.length === 1) {
            const f = files[0];
            const out = await convertBuffer(f.buffer, format, quality);
            const filename = `${baseName(f.originalname)}${extForFormat(format)}`;
            res.setHeader("Content-Type", format === "jpeg" ? "image/jpeg" : `image/${format}`);
            res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
            res.send(out);
            return;
        }
        res.setHeader("Content-Type", "application/zip");
        res.setHeader("Content-Disposition", "attachment; filename*=UTF-8''converted.zip");
        const archive = archiver("zip", { zlib: { level: 9 } });
        archive.on("error", (err) => {
            if (!res.headersSent)
                res.status(500).json({ error: err.message });
        });
        archive.pipe(res);
        for (const f of files) {
            const out = await convertBuffer(f.buffer, format, quality);
            const entryName = `${baseName(f.originalname)}${extForFormat(format)}`;
            archive.append(out, { name: entryName });
        }
        await archive.finalize();
    }
    catch (e) {
        const msg = e instanceof Error ? e.message : "转换失败";
        if (!res.headersSent)
            res.status(500).json({ error: msg });
    }
});
app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
});
if (staticDir) {
    const indexHtml = path.join(staticDir, "index.html");
    if (!fs.existsSync(indexHtml)) {
        console.error("[webp2png] 缺少 index.html:", indexHtml);
    }
    else {
        console.log("[webp2png] 静态前端目录:", staticDir);
        app.get("/", (_req, res) => {
            res.sendFile(indexHtml, (err) => {
                if (err)
                    res.status(500).send(String(err));
            });
        });
        app.use(express.static(staticDir, { index: false, fallthrough: true }));
        app.get("*", (req, res, next) => {
            if (req.path.startsWith("/api")) {
                next();
                return;
            }
            res.sendFile(indexHtml, (err) => {
                if (err)
                    next(err);
            });
        });
    }
}
const httpServer = http.createServer(app);
httpServer.on("error", (err) => {
    if (err.code === "EADDRINUSE") {
        console.error(`[webp2png] 端口 ${PORT} 已被占用。请先结束占用进程，或关闭仍运行的已安装版应用。\n` +
            `  macOS 查看: lsof -nP -iTCP:${PORT} -sTCP:LISTEN\n` +
            `  根目录执行 npm run electron:dev 会先运行 scripts/free-port-3001.mjs 尝试释放该端口。`);
    }
    else {
        console.error("[webp2png] HTTP 服务错误:", err);
    }
    process.exit(1);
});
httpServer.listen(PORT, "127.0.0.1", () => {
    console.log(`Server http://127.0.0.1:${PORT}`);
});
