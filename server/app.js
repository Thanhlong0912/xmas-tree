// HTTP app for the local Xmas Tree server. No third-party dependencies.
// - Serves the static site from the project folder.
// - /api/config, /api/photos, /api/music let the in-page Settings write
//   photos, music and config.json straight into the project folder.
// Exported as a factory so tests can start it on a random port.

import http from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { normalizeConfig, pickPreferences } from "../src/shared/config-schema.js";

export const PHOTO_EXT = [".jpg", ".jpeg", ".png", ".webp", ".gif"];
export const MUSIC_EXT = [".mp3", ".m4a", ".ogg", ".wav", ".aac"];
export const LIMITS = { photo: 20 * 1024 * 1024, music: 60 * 1024 * 1024, json: 256 * 1024 };

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".aac": "audio/aac",
  ".glb": "model/gltf-binary",
  ".woff2": "font/woff2",
};

// Paths under the project root that must never be served.
const BLOCKED_PREFIXES = ["/server/", "/tests/", "/node_modules/", "/.git/"];
const BLOCKED_FILES = ["/server.js", "/package-lock.json"];

// ---------- file-type sniffing (magic bytes) ----------
/** Returns the canonical extension for the bytes, or null if unknown. */
export function sniffType(buf) {
  if (!buf || buf.length < 12) return null;
  const ascii = (s, e) => buf.toString("latin1", s, e);
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return ".jpg";
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return ".png";
  if (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a") return ".gif";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return ".webp";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE") return ".wav";
  if (ascii(0, 4) === "OggS") return ".ogg";
  if (ascii(4, 8) === "ftyp") return ".m4a";
  if (ascii(0, 3) === "ID3") return ".mp3";
  if (buf[0] === 0xff && (buf[1] & 0xf6) === 0xf0) return ".aac"; // ADTS
  if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) return ".mp3"; // MPEG frame sync
  return null;
}

const sortNames = (a, b) => a.localeCompare(b, undefined, { numeric: true });

export function cleanName(raw, exts) {
  const base = path.basename(String(raw || "")).normalize("NFC");
  const ext = path.extname(base).toLowerCase();
  if (!exts.includes(ext)) return null;
  const stem = base
    .slice(0, -ext.length)
    .replace(/[^\p{L}\p{N}._ -]+/gu, "_")
    .replace(/^[.\s]+/, "")
    .trim()
    .slice(0, 80);
  return (stem || "file") + ext;
}

async function uniqueName(dir, name) {
  const ext = path.extname(name);
  const stem = name.slice(0, -ext.length);
  let candidate = name;
  for (let i = 2; i < 10000; i++) {
    try {
      await fsp.access(path.join(dir, candidate));
      candidate = `${stem} (${i})${ext}`;
    } catch {
      return candidate;
    }
  }
  throw Object.assign(new Error("Too many files with this name"), { status: 409 });
}

function insideDir(dir, name) {
  const full = path.resolve(dir, name);
  return full.startsWith(dir + path.sep) ? full : null;
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function send(res, status, body, type = "application/json; charset=utf-8") {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers["content-length"]);
    if (declared > limit) {
      reject(httpError(413, `File quá lớn (tối đa ${Math.round(limit / 1048576)} MB)`));
      req.resume();
      return;
    }
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(httpError(413, `File quá lớn (tối đa ${Math.round(limit / 1048576)} MB)`));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

/**
 * createApp({ root }) → http.Server (not listening).
 * `root` is the project folder holding index.html, config.json and assets/.
 */
export function createApp({ root, log = console.log } = {}) {
  const ROOT = path.resolve(root);
  const CONFIG_FILE = path.join(ROOT, "config.json");
  const PHOTO_DIR = path.join(ROOT, "assets", "photos");
  const MUSIC_DIR = path.join(ROOT, "assets", "music");
  let writeChain = Promise.resolve(); // serialise config writes

  async function listFiles(dir, exts) {
    await fsp.mkdir(dir, { recursive: true });
    const names = await fsp.readdir(dir);
    return names.filter((n) => !n.startsWith(".") && exts.includes(path.extname(n).toLowerCase())).sort(sortNames);
  }

  async function readRaw() {
    try {
      return JSON.parse(await fsp.readFile(CONFIG_FILE, "utf8"));
    } catch {
      return {};
    }
  }

  async function readConfig() {
    const saved = await readRaw();
    const cfg = normalizeConfig(saved);

    // Photos: keep saved order, drop deleted files, append files copied in by hand.
    const onDisk = await listFiles(PHOTO_DIR, PHOTO_EXT);
    const savedOrder = cfg.photos.map((p) => path.basename(p));
    const kept = savedOrder.filter((n, i) => onDisk.includes(n) && savedOrder.indexOf(n) === i);
    const added = onDisk.filter((n) => !kept.includes(n));
    cfg.photos = [...kept, ...added].map((n) => `assets/photos/${n}`);

    const songs = await listFiles(MUSIC_DIR, MUSIC_EXT);
    if (cfg.music && !songs.includes(path.basename(cfg.music))) cfg.music = songs[0] ? `assets/music/${songs[0]}` : "";
    else if (cfg.music) cfg.music = `assets/music/${path.basename(cfg.music)}`;
    // `songs` is stored too so static hosts (no API) still get the full playlist.
    return { cfg, songs, changed: JSON.stringify(saved) !== JSON.stringify({ ...cfg, songs }) };
  }

  function writeConfig(cfg) {
    writeChain = writeChain.then(async () => {
      const tmp = CONFIG_FILE + ".tmp";
      await fsp.writeFile(tmp, JSON.stringify(cfg, null, 2) + "\n", "utf8");
      await fsp.rename(tmp, CONFIG_FILE);
    });
    return writeChain;
  }

  // Only accept requests addressed to this machine by name (blocks DNS rebinding)
  // and writes coming from this page (blocks cross-site form posts).
  function allowedHost(req) {
    const host = String(req.headers.host || "").toLowerCase();
    return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
  }
  function sameOrigin(req) {
    const origin = req.headers.origin;
    if (!origin) return !req.headers["sec-fetch-site"] || req.headers["sec-fetch-site"] === "same-origin";
    return origin === `http://${req.headers.host}`;
  }

  async function handleApi(req, res, url) {
    if (req.method !== "GET" && !sameOrigin(req)) return send(res, 403, { error: "Forbidden" });

    if (url.pathname === "/api/config" && req.method === "GET") {
      const { cfg, songs, changed } = await readConfig();
      if (changed) await writeConfig({ ...cfg, songs });
      return send(res, 200, { ...cfg, songs, editable: true });
    }

    if (url.pathname === "/api/config" && req.method === "POST") {
      let body;
      try {
        body = JSON.parse((await readBody(req, LIMITS.json)).toString("utf8") || "{}");
      } catch (e) {
        if (e.status) throw e;
        throw httpError(400, "JSON không hợp lệ");
      }
      const { cfg, songs } = await readConfig();
      Object.assign(cfg, pickPreferences(body));
      if (body.music === "") cfg.music = "";
      else if (typeof body.music === "string" && songs.includes(path.basename(body.music)))
        cfg.music = `assets/music/${path.basename(body.music)}`;
      if (Array.isArray(body.photos)) {
        const onDisk = cfg.photos.map((p) => path.basename(p));
        const order = [...new Set(body.photos.map((p) => path.basename(String(p))))].filter((n) => onDisk.includes(n));
        const rest = onDisk.filter((n) => !order.includes(n));
        cfg.photos = [...order, ...rest].map((n) => `assets/photos/${n}`);
      }
      await writeConfig({ ...cfg, songs });
      return send(res, 200, { ...cfg, songs, editable: true });
    }

    const upload = {
      "/api/photos": [PHOTO_DIR, PHOTO_EXT, "photos", LIMITS.photo],
      "/api/music": [MUSIC_DIR, MUSIC_EXT, "music", LIMITS.music],
    }[url.pathname];
    if (upload) {
      const [dir, exts, folder, limit] = upload;
      if (req.method === "POST") {
        let name = cleanName(url.searchParams.get("name"), exts);
        if (!name) return send(res, 400, { error: "Định dạng file không hỗ trợ" });
        const data = await readBody(req, limit);
        const real = sniffType(data);
        if (!real || !exts.includes(real))
          return send(res, 415, { error: "Nội dung file không đúng định dạng ảnh/nhạc hỗ trợ" });
        // Keep the name but make the extension match the real content.
        const ext = path.extname(name).toLowerCase();
        const same = ext === real || (ext === ".jpeg" && real === ".jpg") || (ext === ".aac" && real === ".m4a");
        if (!same) name = name.slice(0, -ext.length) + real;
        await fsp.mkdir(dir, { recursive: true });
        const finalName = await uniqueName(dir, name);
        await fsp.writeFile(path.join(dir, finalName), data, { flag: "wx" });
        log(`+ Đã thêm assets/${folder}/${finalName}`);
        return send(res, 200, { path: `assets/${folder}/${finalName}` });
      }
      if (req.method === "DELETE") {
        const full = insideDir(dir, path.basename(url.searchParams.get("name") || ""));
        if (!full || !exts.includes(path.extname(full).toLowerCase()))
          return send(res, 400, { error: "Tên file không hợp lệ" });
        await fsp.rm(full, { force: true });
        log(`- Đã xoá assets/${folder}/${path.basename(full)}`);
        return send(res, 200, { ok: true });
      }
      return send(res, 405, { error: "Method not allowed" });
    }

    return send(res, 404, { error: "Not found" });
  }

  async function serveStatic(req, res, url) {
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "Method not allowed", "text/plain");
    let rel;
    try {
      rel = decodeURIComponent(url.pathname);
    } catch {
      return send(res, 400, "Bad request", "text/plain");
    }
    if (rel.includes("\0")) return send(res, 400, "Bad request", "text/plain");
    if (rel.endsWith("/")) rel += "index.html";
    const full = path.resolve(ROOT, "." + rel);
    if (full !== ROOT && !full.startsWith(ROOT + path.sep)) return send(res, 403, "Forbidden", "text/plain");
    const relUnix = "/" + path.relative(ROOT, full).split(path.sep).join("/");
    if (
      relUnix.split("/").some((seg) => seg.startsWith(".")) ||
      BLOCKED_PREFIXES.some((p) => relUnix.startsWith(p)) ||
      BLOCKED_FILES.includes(relUnix)
    )
      return send(res, 404, "Not found", "text/plain");

    let stat;
    try {
      stat = await fsp.stat(full);
      if (!stat.isFile()) throw new Error("not a file");
    } catch {
      return send(res, 404, "Not found", "text/plain");
    }

    const ext = path.extname(full).toLowerCase();
    const type = MIME[ext] || "application/octet-stream";
    const etag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
    const headers = {
      "Content-Type": type,
      "Accept-Ranges": "bytes",
      // Revalidate every time (files change when you edit Settings) but allow 304s.
      "Cache-Control": rel === "/config.json" ? "no-store" : "no-cache",
      ETag: etag,
    };
    if (req.headers["if-none-match"] === etag && !req.headers.range) {
      res.writeHead(304, headers);
      return res.end();
    }

    const range = req.headers.range && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    let start = 0;
    let end = stat.size - 1;
    let status = 200;
    if (range && (range[1] || range[2])) {
      if (range[1]) {
        start = Number(range[1]);
        end = range[2] ? Math.min(Number(range[2]), stat.size - 1) : stat.size - 1;
      } else {
        start = Math.max(0, stat.size - Number(range[2])); // suffix range: last N bytes
      }
      if (start > end || start >= stat.size) {
        res.writeHead(416, { "Content-Range": `bytes */${stat.size}` });
        return res.end();
      }
      status = 206;
      headers["Content-Range"] = `bytes ${start}-${end}/${stat.size}`;
    }
    headers["Content-Length"] = stat.size === 0 ? 0 : end - start + 1;
    res.writeHead(status, headers);
    if (req.method === "HEAD" || stat.size === 0) return res.end();
    const stream = fs.createReadStream(full, { start, end });
    stream.on("error", () => res.destroy());
    stream.pipe(res);
  }

  return http.createServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("Permissions-Policy", "camera=(self), microphone=(), geolocation=()");
    if (!allowedHost(req)) return send(res, 421, { error: "Misdirected request" });
    let url;
    try {
      url = new URL(req.url, "http://localhost");
    } catch {
      return send(res, 400, { error: "Bad request" });
    }
    try {
      if (url.pathname.startsWith("/api/")) await handleApi(req, res, url);
      else await serveStatic(req, res, url);
    } catch (err) {
      if (!err.status) console.error(err);
      if (!res.headersSent) send(res, err.status || 500, { error: err.status ? err.message : "Lỗi server" });
    }
  });
}
