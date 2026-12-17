// Settings store.
// - With server.js running: reads/writes /api/config (config.json) and uploads
//   photos/music into assets/ — same mechanism as the original project.
// - Opened from another static server: reads config.json, keeps personal
//   preference changes in localStorage, uploads are disabled.
// Every change is applied immediately (event "change") and saved automatically.

import { Emitter } from "./events.js";
import { DEFAULT_CONFIG, normalizeConfig, pickPreferences } from "../shared/config-schema.js";

const LOCAL_KEY = "xmas-tree:prefs:v2";
const SAVE_DELAY = 500;

export const assetUrl = (p) =>
  "./" +
  String(p)
    .replace(/^\.?\//, "")
    .split("/")
    .map(encodeURIComponent)
    .join("/");
export const fileName = (p) => String(p).split("/").pop();
export const prettyTrackName = (p) =>
  fileName(p)
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

async function api(method, url, body, isJson = false) {
  const res = await fetch(url, {
    method,
    headers: isJson ? { "Content-Type": "application/json" } : undefined,
    body: isJson ? JSON.stringify(body) : body,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Lỗi ${res.status}`);
  return data;
}

export class SettingsStore extends Emitter {
  constructor() {
    super();
    this.values = normalizeConfig({});
    this.songs = [];
    this.editable = false; // true when server.js is running
    this.saveState = "idle"; // idle | pending | saving | saved | error
    this._timer = null;
    this._dirty = {};
  }

  get(key) {
    return this.values[key];
  }

  get defaults() {
    return DEFAULT_CONFIG;
  }

  async load() {
    try {
      const res = await fetch("./api/config", { cache: "no-store" });
      if (res.ok && (res.headers.get("content-type") || "").includes("json")) {
        this._apply(await res.json());
        this.editable = true;
        return this;
      }
    } catch {}
    try {
      const res = await fetch("./config.json", { cache: "no-store" });
      if (res.ok) this._apply(await res.json());
    } catch {}
    // Static mode: personal tweaks live in this browser only.
    try {
      const local = JSON.parse(localStorage.getItem(LOCAL_KEY) || "{}");
      Object.assign(this.values, pickPreferences(local));
    } catch {}
    return this;
  }

  /** Re-read from the server (picks up files copied into assets/ by hand). */
  async refresh() {
    if (!this.editable) return;
    const before = JSON.stringify([this.values.photos, this.songs, this.values.music]);
    this._apply(await api("GET", "./api/config"));
    const after = JSON.stringify([this.values.photos, this.songs, this.values.music]);
    if (before !== after) this.emit("change", { keys: ["photos", "songs", "music"], values: this.values });
  }

  _apply(cfg) {
    const norm = normalizeConfig(cfg);
    Object.assign(this.values, norm);
    if (Array.isArray(cfg.songs)) this.songs = cfg.songs.filter((s) => typeof s === "string");
  }

  /** Apply a patch immediately and schedule an automatic save. */
  set(patch, { save = true } = {}) {
    const clean = pickPreferences(patch);
    if (typeof patch.music === "string") clean.music = patch.music;
    if (Array.isArray(patch.photos)) clean.photos = patch.photos;
    const keys = Object.keys(clean).filter((k) => JSON.stringify(this.values[k]) !== JSON.stringify(clean[k]));
    if (!keys.length) return;
    for (const k of keys) {
      this.values[k] = clean[k];
      this._dirty[k] = clean[k];
    }
    this.emit("change", { keys, values: this.values });
    if (save) this._scheduleSave();
  }

  resetVisuals() {
    const keys = ["leafColor", "lightTheme", "lightColor", "background", "snow", "speed", "density", "brightness", "finaleShape"];
    const patch = {};
    for (const k of keys) patch[k] = DEFAULT_CONFIG[k];
    this.set(patch);
  }

  _setSaveState(s, message = "") {
    this.saveState = s;
    this.emit("save-state", { state: s, message });
  }

  _scheduleSave() {
    clearTimeout(this._timer);
    this._setSaveState("pending");
    this._timer = setTimeout(() => this.flush(), SAVE_DELAY);
  }

  async flush() {
    clearTimeout(this._timer);
    const patch = this._dirty;
    this._dirty = {};
    if (!Object.keys(patch).length) return this._setSaveState("saved");
    if (!this.editable) {
      try {
        const local = JSON.parse(localStorage.getItem(LOCAL_KEY) || "{}");
        localStorage.setItem(LOCAL_KEY, JSON.stringify({ ...local, ...pickPreferences(patch) }));
        this._setSaveState("saved", "Đã lưu trong trình duyệt này");
      } catch (err) {
        this._setSaveState("error", err.message);
      }
      return;
    }
    this._setSaveState("saving");
    try {
      const cfg = await api("POST", "./api/config", patch, true);
      // Server may have normalised file paths: sync without clobbering newer local edits.
      const fresh = normalizeConfig(cfg);
      for (const k of ["music", "photos"]) if (!(k in this._dirty)) this.values[k] = fresh[k];
      if (Array.isArray(cfg.songs)) this.songs = cfg.songs;
      this._setSaveState("saved");
    } catch (err) {
      this._dirty = { ...patch, ...this._dirty }; // keep for the next save; newer edits win
      this._setSaveState("error", err.message);
    }
  }

  // ---------- files (server mode only) ----------
  async uploadPhotos(files, onProgress) {
    if (!this.editable) throw new Error("Cần chạy bằng start.bat / start.command để tải ảnh lên");
    const added = [];
    const errors = [];
    let i = 0;
    for (const f of files) {
      onProgress?.(++i, files.length, f.name);
      try {
        validateFile(f, "photo");
        const r = await api("POST", `./api/photos?name=${encodeURIComponent(f.name)}`, f);
        added.push(r.path);
      } catch (err) {
        errors.push(`${f.name}: ${err.message}`);
      }
    }
    if (added.length) {
      const photos = [...this.values.photos, ...added];
      this.set({ photos }, { save: false });
      await api("POST", "./api/config", { photos }, true).catch(() => {});
    }
    return { added, errors };
  }

  async deletePhoto(p) {
    if (!this.editable) throw new Error("Không ở chế độ chỉnh sửa");
    await api("DELETE", `./api/photos?name=${encodeURIComponent(fileName(p))}`);
    this.set({ photos: this.values.photos.filter((x) => x !== p) }, { save: false });
  }

  reorderPhotos(photos) {
    this.set({ photos });
  }

  async uploadSong(file) {
    if (!this.editable) throw new Error("Cần chạy bằng start.bat / start.command để tải nhạc lên");
    validateFile(file, "music");
    const r = await api("POST", `./api/music?name=${encodeURIComponent(file.name)}`, file);
    await this.refresh();
    return r.path;
  }

  async deleteSong(p) {
    if (!this.editable) throw new Error("Không ở chế độ chỉnh sửa");
    await api("DELETE", `./api/music?name=${encodeURIComponent(fileName(p))}`);
    if (this.values.music === p) this.set({ music: "" });
    await this.refresh();
  }

  get playlist() {
    return this.songs.map((n) => `assets/music/${n}`);
  }
}

export const FILE_RULES = {
  photo: { exts: [".jpg", ".jpeg", ".png", ".webp", ".gif"], max: 20 * 1024 * 1024 },
  music: { exts: [".mp3", ".m4a", ".ogg", ".wav", ".aac"], max: 60 * 1024 * 1024 },
};

export function validateFile(file, kind) {
  const rule = FILE_RULES[kind];
  const ext = (file.name.match(/\.[^.]+$/) || [""])[0].toLowerCase();
  if (!rule.exts.includes(ext)) throw new Error(`Định dạng không hỗ trợ (${rule.exts.join(", ")})`);
  if (file.size > rule.max) throw new Error(`File quá lớn (tối đa ${rule.max / 1048576} MB)`);
  if (file.size === 0) throw new Error("File rỗng");
}
