// Glass music player: play/pause, prev/next, seek, volume, playlist, upload.
import { $, el, setIcon, formatTime, toast, setRangeFill } from "./dom.js";
import { prettyTrackName } from "../core/settings.js";

export class PlayerUI {
  constructor({ player, settings, onUploadRequest }) {
    this.player = player;
    this.settings = settings;
    this.root = $("#player");
    this.title = $("#track-title");
    this.cur = $("#time-cur");
    this.dur = $("#time-dur");
    this.playBtn = $("#pl-play");
    this.fill = $("#pl-progress-fill");
    this.progress = $("#pl-progress");
    this.vol = $("#pl-volume");
    this.muteBtn = $("#pl-mute");
    this.list = $("#playlist");
    this.items = $("#playlist-items");
    this.listBtn = $("#pl-list");
    this.disc = $("#player-disc");

    this.playBtn.onclick = () => this.player.toggle();
    $("#pl-prev").onclick = () => this.player.prev();
    $("#pl-next").onclick = () => this.player.next();
    this.muteBtn.onclick = () => settings.set({ sound: !settings.get("sound") });
    this.vol.addEventListener("input", () => {
      setRangeFill(this.vol);
      settings.set({ volume: Number(this.vol.value) });
      if (settings.get("sound") === false && Number(this.vol.value) > 0) settings.set({ sound: true });
    });
    const toggleList = () => {
      const open = this.list.hidden;
      this.list.hidden = !open;
      this.listBtn.setAttribute("aria-expanded", String(open));
      this.root.classList.toggle("expanded", open);
    };
    this.listBtn.onclick = toggleList;
    this.disc.onclick = toggleList;
    $("#pl-upload").onclick = () => onUploadRequest?.();

    // seek by click / drag / keyboard
    let dragging = false;
    const seekAt = (e) => {
      const r = this.progress.getBoundingClientRect();
      this.player.seek((e.clientX - r.left) / r.width);
    };
    this.progress.addEventListener("pointerdown", (e) => {
      dragging = true;
      this.progress.setPointerCapture(e.pointerId);
      seekAt(e);
    });
    this.progress.addEventListener("pointermove", (e) => dragging && seekAt(e));
    this.progress.addEventListener("pointerup", () => (dragging = false));
    this.progress.addEventListener("keydown", (e) => {
      const st = this.player.state;
      if (!st.duration) return;
      if (e.key === "ArrowRight") this.player.seek((st.time + 5) / st.duration);
      if (e.key === "ArrowLeft") this.player.seek((st.time - 5) / st.duration);
      e.stopPropagation();
    });

    player.on("state", (s) => this.render(s));
    player.on("time", (s) => this.renderTime(s));
    player.on("error", (m) => toast(m, { error: true }));
    this.render(player.state);
  }

  render(s) {
    this.title.textContent = s.title;
    this.title.title = s.title;
    setIcon(this.playBtn, s.playing ? "pause" : "play");
    this.playBtn.setAttribute("aria-label", s.playing ? "Tạm dừng" : "Phát");
    this.root.classList.toggle("playing", s.playing);
    this.vol.value = s.muted ? 0 : s.volume;
    setRangeFill(this.vol);
    setIcon(this.muteBtn, s.muted || s.volume === 0 ? "mute" : "volume");
    this.renderTime(s);
    this.renderList(s);
  }

  renderTime(s) {
    this.cur.textContent = formatTime(s.time);
    this.dur.textContent = formatTime(s.duration);
    const pct = s.duration ? (s.time / s.duration) * 100 : 0;
    this.fill.style.width = pct + "%";
    this.progress.setAttribute("aria-valuenow", String(Math.round(pct)));
  }

  renderList(s) {
    const key = JSON.stringify([s.playlist, s.current, s.playing]);
    if (key === this._listKey) return;
    this._listKey = key;
    this.items.textContent = "";
    if (!s.playlist.length) {
      this.items.append(el("li", { class: "muted", text: "Chưa có bài nhạc nào." }));
    }
    for (const p of s.playlist) {
      const active = p === s.current;
      const eq = el("span", { class: "eq" }, el("i"), el("i"), el("i"));
      const li = el(
        "li",
        { class: (active ? "active " : "") + (active && s.playing ? "playing-now" : "") },
        el("button", { type: "button", onclick: () => this.select(p) }, eq, el("span", { text: prettyTrackName(p) }))
      );
      this.items.append(li);
    }
    $("#pl-upload").hidden = !this.settings.editable;
  }

  select(p) {
    this.settings.set({ music: p });
    this.player.load(p, { autoplay: true });
  }

  /** Drive the disc glow from the music level each frame. */
  pulse(level) {
    this.disc.style.setProperty("--pulse", level.toFixed(3));
  }
}
