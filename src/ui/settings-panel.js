// Settings dashboard (drawer with tabs). Every control writes to the
// SettingsStore, which applies the change live and saves it automatically.
import { $, $$, el, icon, show, toast, setRangeFill } from "./dom.js";
import { assetUrl, fileName, prettyTrackName } from "../core/settings.js";

const LEAF_PRESETS = [
  ["#20c268", "Emerald"],
  ["#0f7a45", "Pine"],
  ["#2e8b57", "Sea green"],
  ["#1f5e4a", "Deep fir"],
  ["#4fb39a", "Frost"],
  ["#c9a227", "Gold"],
  ["#e9eef5", "Snow white"],
  ["#c0193a", "Ruby"],
];

export class SettingsPanel {
  constructor({ settings, player, onPreviewFinale, getStats }) {
    this.s = settings;
    this.player = player;
    this.getStats = getStats;
    this.root = $("#settings");
    this.isOpen = false;

    $("#settings-close").onclick = () => this.close();
    this.root.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        this.close();
      }
    });
    // tabs
    for (const t of $$(".tab", this.root)) t.onclick = () => this.tab(t.dataset.tab);

    // text fields (live)
    const text = { recipient: "#set-recipient", wish: "#set-wish", message: "#set-message", signature: "#set-signature" };
    for (const [k, sel] of Object.entries(text)) $(sel).addEventListener("input", (e) => this.s.set({ [k]: e.target.value }));

    // chips
    this._chips("#set-finale-shape", "finaleShape");
    this._chips("#set-light-theme", "lightTheme");
    this._chips("#set-background", "background", ".bg-card");
    this._chips("#set-snow", "snow");
    this._chips("#set-density", "density");
    $("#set-light-color").addEventListener("input", (e) => this.s.set({ lightTheme: "custom", lightColor: e.target.value }));
    $("#set-light-color").addEventListener("click", (e) => e.stopPropagation());

    // leaf swatches
    const sw = $("#leaf-swatches");
    for (const [hex, name] of LEAF_PRESETS)
      sw.append(el("button", { class: "swatch", type: "button", role: "radio", title: name, "aria-label": name, style: `--c:${hex}`, "data-value": hex, onclick: () => this.s.set({ leafColor: hex }) }));
    const custom = el("label", { class: "custom", title: "Màu tuỳ chọn" }, el("input", { type: "color", "aria-label": "Màu lá tuỳ chọn" }));
    custom.querySelector("input").addEventListener("input", (e) => this.s.set({ leafColor: e.target.value }));
    sw.append(custom);

    // sliders
    for (const [k, sel, fmt] of [
      ["speed", "#set-speed", (v) => `${v.toFixed(2)}×`],
      ["brightness", "#set-brightness", (v) => `${Math.round(v * 100)}%`],
      ["volume", "#set-volume", (v) => `${Math.round(v * 100)}%`],
    ]) {
      const input = $(sel);
      input.addEventListener("input", () => {
        setRangeFill(input);
        $(`#${k}-val`).textContent = fmt(Number(input.value));
        this.s.set({ [k]: Number(input.value) });
      });
      this[`_fmt_${k}`] = fmt;
    }
    $("#reset-look").onclick = () => {
      this.s.resetVisuals();
      toast("Đã khôi phục giao diện mặc định");
    };
    $("#preview-finale").onclick = () => {
      this.close();
      onPreviewFinale?.();
    };

    // toggles
    $("#set-sound").addEventListener("change", (e) => this.s.set({ sound: e.target.checked }));
    $("#set-webcam").addEventListener("change", (e) => this.s.set({ webcam: e.target.checked }));

    // photos
    const drop = $("#photo-drop");
    const input = $("#photo-input");
    drop.onclick = () => input.click();
    drop.onkeydown = (e) => (e.key === "Enter" || e.key === " ") && input.click();
    input.onchange = () => {
      this.uploadPhotos([...input.files]);
      input.value = "";
    };
    drop.addEventListener("dragover", (e) => {
      if (!e.dataTransfer?.types?.includes("Files")) return;
      e.preventDefault();
      drop.classList.add("over");
    });
    drop.addEventListener("dragleave", () => drop.classList.remove("over"));
    drop.addEventListener("drop", (e) => {
      e.preventDefault();
      drop.classList.remove("over");
      this.uploadPhotos([...(e.dataTransfer?.files || [])]);
    });

    // music
    $("#song-upload").onclick = () => $("#song-input").click();
    $("#song-input").onchange = async (e) => {
      const f = e.target.files?.[0];
      e.target.value = "";
      if (f) await this.uploadSong(f);
    };

    this.s.on("change", ({ keys }) => this.sync(keys));
    this.s.on("save-state", (st) => this.renderSave(st));
    player.on("state", () => this.isOpen && this.renderSongs());
    this.sync();
  }

  _chips(sel, key, item = ".chip") {
    const group = $(sel);
    for (const b of $$(item, group))
      b.addEventListener("click", (e) => {
        if (e.target.tagName === "INPUT") return;
        this.s.set({ [key]: b.dataset.value });
      });
  }

  open(tab) {
    this.isOpen = true;
    if (tab) this.tab(tab);
    this.sync();
    show(this.root, true);
    this.s.refresh().catch(() => {});
    this._stats = setInterval(() => this.renderStats(), 1000);
    this.renderStats();
    setTimeout(() => $(".tab.is-active", this.root)?.focus({ preventScroll: true }), 50);
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    show(this.root, false);
    clearInterval(this._stats);
    this.s.flush();
  }

  toggle() {
    this.isOpen ? this.close() : this.open();
  }

  tab(name) {
    for (const t of $$(".tab", this.root)) {
      const on = t.dataset.tab === name;
      t.classList.toggle("is-active", on);
      t.setAttribute("aria-selected", String(on));
    }
    for (const p of $$(".panel", this.root)) p.classList.toggle("is-active", p.dataset.panel === name);
  }

  sync(keys) {
    const v = this.s.values;
    const has = (k) => !keys || keys.includes(k);
    const setVal = (sel, val) => {
      const n = $(sel);
      if (document.activeElement !== n && n.value !== val) n.value = val;
    };
    if (has("recipient")) setVal("#set-recipient", v.recipient);
    if (has("wish")) setVal("#set-wish", v.wish);
    if (has("message")) setVal("#set-message", v.message);
    if (has("signature")) setVal("#set-signature", v.signature);
    const radio = (sel, val, item = "[data-value]") => {
      for (const b of $$(item, $(sel))) b.setAttribute("aria-checked", String(b.dataset.value === val));
    };
    radio("#set-finale-shape", v.finaleShape);
    radio("#set-light-theme", v.lightTheme);
    radio("#set-background", v.background);
    radio("#set-snow", v.snow);
    radio("#set-density", v.density);
    radio("#leaf-swatches", v.leafColor, ".swatch");
    $("#leaf-swatches .custom input").value = v.leafColor;
    $("#set-light-color").value = v.lightColor;
    for (const k of ["speed", "brightness", "volume"]) {
      const input = $(`#set-${k}`);
      if (document.activeElement !== input) input.value = v[k];
      setRangeFill(input);
      $(`#${k}-val`).textContent = this[`_fmt_${k}`](Number(v[k]));
    }
    $("#set-sound").checked = v.sound;
    $("#set-webcam").checked = v.webcam;
    $("#settings-sub").textContent = this.s.editable
      ? "Mọi thay đổi hiển thị ngay và được lưu tự động vào config.json."
      : "Chế độ xem: thay đổi chỉ lưu trong trình duyệt này. Mở bằng start.bat / start.command để lưu vào dự án và tải ảnh, nhạc.";
    $("#photo-drop").classList.toggle("disabled", !this.s.editable);
    $("#song-upload").disabled = !this.s.editable;
    if (has("photos")) this.renderPhotos();
    if (has("songs") || has("music")) this.renderSongs();
  }

  renderSave({ state, message }) {
    const n = $("#save-state");
    n.className = "save-state";
    n.textContent = "";
    if (state === "pending" || state === "saving") n.append(icon("replay"), "Đang lưu…");
    else if (state === "saved") {
      n.classList.add("ok");
      n.append(icon("check"), message || (this.s.editable ? "Đã lưu vào config.json" : "Đã lưu"));
    } else if (state === "error") {
      n.classList.add("err");
      n.textContent = "Lưu không được: " + message + " — cửa sổ server (start.bat) còn mở không?";
    }
  }

  // ---------- photos ----------
  renderPhotos() {
    const grid = $("#photo-grid");
    grid.textContent = "";
    const photos = this.s.values.photos;
    $("#photo-note").textContent = photos.length ? `${photos.length} ảnh · kéo để sắp xếp thứ tự` : "Chưa có ảnh nào.";
    photos.forEach((p, i) => {
      const move = (d) => {
        const arr = [...photos];
        const j = i + d;
        if (j < 0 || j >= arr.length) return;
        [arr[i], arr[j]] = [arr[j], arr[i]];
        this.s.reorderPhotos(arr);
      };
      const li = el(
        "li",
        { draggable: "true", "data-i": i, title: fileName(p) },
        el("img", { src: assetUrl(p), alt: fileName(p), loading: "lazy", decoding: "async" }),
        el("span", { class: "idx", text: String(i + 1) }),
        el(
          "div",
          { class: "tools" },
          el("button", { type: "button", title: "Lên trước", "aria-label": "Di chuyển lên trước", onclick: () => move(-1) }, icon("left")),
          this.s.editable ? el("button", { type: "button", class: "del", title: "Xoá ảnh", "aria-label": "Xoá ảnh", onclick: () => this.deletePhoto(p) }, icon("trash")) : null,
          el("button", { type: "button", title: "Ra sau", "aria-label": "Di chuyển ra sau", onclick: () => move(1) }, icon("right"))
        )
      );
      li.addEventListener("dragstart", (e) => {
        li.classList.add("dragging");
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/x-photo-index", String(i));
      });
      li.addEventListener("dragend", () => li.classList.remove("dragging"));
      li.addEventListener("dragover", (e) => {
        if (!e.dataTransfer.types.includes("text/x-photo-index")) return;
        e.preventDefault();
        li.classList.add("drop-target");
      });
      li.addEventListener("dragleave", () => li.classList.remove("drop-target"));
      li.addEventListener("drop", (e) => {
        e.preventDefault();
        li.classList.remove("drop-target");
        const from = Number(e.dataTransfer.getData("text/x-photo-index"));
        if (!Number.isInteger(from) || from === i) return;
        const arr = [...photos];
        const [it] = arr.splice(from, 1);
        arr.splice(i, 0, it);
        this.s.reorderPhotos(arr);
      });
      grid.append(li);
    });
  }

  async uploadPhotos(files) {
    if (!files.length) return;
    if (!this.s.editable) return toast("Cần mở bằng start.bat / start.command để tải ảnh lên", { error: true });
    const note = $("#photo-note");
    try {
      const { added, errors } = await this.s.uploadPhotos(files, (i, n, name) => (note.textContent = `Đang tải ${i}/${n}: ${name}`));
      if (added.length) toast(`Đã thêm ${added.length} ảnh`);
      for (const e of errors.slice(0, 3)) toast(e, { error: true, ms: 5000 });
    } catch (err) {
      toast(err.message, { error: true });
    }
    this.renderPhotos();
  }

  async deletePhoto(p) {
    if (!confirm(`Xoá ảnh "${fileName(p)}" khỏi thư mục assets/photos?`)) return;
    try {
      await this.s.deletePhoto(p);
      toast("Đã xoá ảnh");
    } catch (err) {
      toast(err.message, { error: true });
    }
  }

  // ---------- music ----------
  renderSongs() {
    const list = $("#song-list");
    list.textContent = "";
    const st = this.player.state;
    if (!this.s.playlist.length) list.append(el("li", { class: "muted", text: "Chưa có bài nhạc nào trong assets/music." }));
    for (const p of this.s.playlist) {
      const active = p === this.s.values.music;
      list.append(
        el(
          "li",
          { class: (active ? "active " : "") + (active && st.playing ? "playing-now" : "") },
          el(
            "button",
            {
              type: "button",
              class: "song-name",
              title: "Phát bài này",
              onclick: () => {
                this.s.set({ music: p });
                this.player.load(p, { autoplay: true });
              },
            },
            el("span", { class: "eq" }, el("i"), el("i"), el("i")),
            el("span", { text: prettyTrackName(p) })
          ),
          this.s.editable ? el("button", { type: "button", class: "icon-btn ghost sm", title: "Xoá bài", "aria-label": "Xoá bài " + prettyTrackName(p), onclick: () => this.deleteSong(p) }, icon("trash")) : null
        )
      );
    }
    list.prepend(
      el(
        "li",
        { class: this.s.values.music ? "" : "active" },
        el("button", { type: "button", class: "song-name", onclick: () => (this.s.set({ music: "" }), this.player.load("")) }, el("span", { class: "eq" }), el("span", { text: "— Không có nhạc —" }))
      )
    );
  }

  async uploadSong(f) {
    if (!this.s.editable) return toast("Cần mở bằng start.bat / start.command để tải nhạc lên", { error: true });
    try {
      toast(`Đang tải "${f.name}"…`);
      const path = await this.s.uploadSong(f);
      this.s.set({ music: path });
      this.player.setPlaylist(this.s.playlist);
      this.player.load(path, { autoplay: true });
      toast("Đã thêm bài nhạc");
    } catch (err) {
      toast(err.message, { error: true });
    }
  }

  async deleteSong(p) {
    if (!confirm(`Xoá "${prettyTrackName(p)}" khỏi assets/music?`)) return;
    try {
      const wasCurrent = this.player.current === p;
      await this.s.deleteSong(p);
      this.player.setPlaylist(this.s.playlist);
      if (wasCurrent) this.player.load(this.s.values.music || "", { autoplay: false });
      this.renderSongs();
      toast("Đã xoá bài nhạc");
    } catch (err) {
      toast(err.message, { error: true });
    }
  }

  renderStats() {
    const st = this.getStats?.();
    if (!st) return;
    const box = $("#perf-stats");
    box.textContent = "";
    for (const [k, v] of Object.entries(st)) box.append(el("div", {}, el("small", { text: k }), el("b", { text: v })));
  }
}
