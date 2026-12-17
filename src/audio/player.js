// Music player with playlist + Web Audio analysis (bass/mid/high levels and
// beat detection) used to drive lights, bloom and fireworks.
// Also synthesises soft firework "pops" (no extra audio files needed).
import { Emitter } from "../core/events.js";
import { assetUrl, prettyTrackName } from "../core/settings.js";

export class MusicPlayer extends Emitter {
  constructor(audioEl) {
    super();
    this.el = audioEl;
    this.el.preload = "metadata";
    this.el.crossOrigin = "anonymous";
    this.playlist = []; // asset paths
    this.current = ""; // asset path
    this.ctx = null;
    this.analyser = null;
    this.data = null;
    this.levels = { bass: 0, mid: 0, high: 0, level: 0, beat: 0 };
    this._energyAvg = 0;
    this._lastBeat = 0;
    this.muted = false;
    this.volume = 0.7;
    this.userPaused = false;
    this.repeat = "all";

    const fwd = (name) => this.el.addEventListener(name, () => this.emit("state", this.state));
    ["play", "pause", "loadedmetadata", "durationchange", "volumechange", "emptied"].forEach(fwd);
    this.el.addEventListener("timeupdate", () => this.emit("time", this.state));
    this.el.addEventListener("ended", () => this.next(true));
    this.el.addEventListener("error", () => {
      if (!this.el.getAttribute("src")) return;
      this.emit("error", `Không phát được "${prettyTrackName(this.current)}"`);
    });
  }

  get state() {
    return {
      playing: !this.el.paused && !!this.el.getAttribute("src"),
      current: this.current,
      title: this.current ? prettyTrackName(this.current) : "Không có nhạc",
      time: this.el.currentTime || 0,
      duration: Number.isFinite(this.el.duration) ? this.el.duration : 0,
      volume: this.volume,
      muted: this.muted,
      playlist: this.playlist,
    };
  }

  /** Must be called from a user gesture (click / key) to satisfy autoplay rules. */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
      return;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      const src = this.ctx.createMediaElementSource(this.el);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.78;
      this.gain = this.ctx.createGain();
      src.connect(this.analyser);
      this.analyser.connect(this.gain);
      this.gain.connect(this.ctx.destination);
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.18;
      this.sfxGain.connect(this.ctx.destination);
      this.data = new Uint8Array(this.analyser.frequencyBinCount);
      this._applyVolume();
    } catch (err) {
      console.warn("[audio] Web Audio unavailable, visualisation disabled", err);
    }
  }

  setPlaylist(paths, current) {
    this.playlist = [...paths];
    if (current !== undefined && current !== this.current) this.load(current, { autoplay: false });
    this.emit("state", this.state);
  }

  load(path, { autoplay = true } = {}) {
    this.current = path || "";
    const wasPlaying = !this.el.paused;
    if (!path) {
      this.el.pause();
      this.el.removeAttribute("src");
      this.el.load();
    } else {
      this.el.src = assetUrl(path);
      if (autoplay || wasPlaying) this.play();
    }
    this.emit("track", this.current);
    this.emit("state", this.state);
  }

  async play() {
    if (!this.current) {
      if (!this.playlist.length) return false;
      this.load(this.playlist[0], { autoplay: false });
    }
    this.unlock();
    this.userPaused = false;
    try {
      await this.el.play();
      return true;
    } catch (err) {
      if (err?.name !== "AbortError") console.warn("[audio] play blocked", err?.message);
      this.emit("state", this.state);
      return false;
    }
  }

  pause() {
    this.userPaused = true;
    this.el.pause();
  }

  toggle() {
    return this.el.paused ? this.play() : (this.pause(), true);
  }

  next(auto = false) {
    if (!this.playlist.length) return;
    const i = this.playlist.indexOf(this.current);
    if (auto && this.playlist.length === 1) {
      this.el.currentTime = 0;
      this.play();
      return;
    }
    const n = this.playlist[(i + 1 + this.playlist.length) % this.playlist.length];
    this.load(n, { autoplay: true });
  }

  prev() {
    if (!this.playlist.length) return;
    if (this.el.currentTime > 4) {
      this.el.currentTime = 0;
      return;
    }
    const i = this.playlist.indexOf(this.current);
    this.load(this.playlist[(i - 1 + this.playlist.length * 2) % this.playlist.length], { autoplay: true });
  }

  seek(fraction) {
    if (Number.isFinite(this.el.duration)) this.el.currentTime = Math.max(0, Math.min(1, fraction)) * this.el.duration;
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    this._applyVolume();
    this.emit("state", this.state);
  }

  setMuted(m) {
    this.muted = !!m;
    this._applyVolume();
    this.emit("state", this.state);
  }

  _applyVolume() {
    const v = this.muted ? 0 : this.volume;
    if (this.gain) {
      this.el.volume = 1;
      this.gain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
    } else this.el.volume = v;
    if (this.sfxGain) this.sfxGain.gain.value = this.muted ? 0 : 0.18 * Math.max(0.3, this.volume);
  }

  /** Call once per frame. Returns smoothed levels 0..1 and a decaying beat pulse. */
  analyse(dt) {
    const L = this.levels;
    L.beat = Math.max(0, L.beat - dt * 3.5);
    if (!this.analyser || this.el.paused) {
      L.bass *= 0.92;
      L.mid *= 0.92;
      L.high *= 0.92;
      L.level *= 0.92;
      return L;
    }
    this.analyser.getByteFrequencyData(this.data);
    const binHz = this.ctx.sampleRate / this.analyser.fftSize;
    const band = (lo, hi) => {
      const a = Math.max(1, Math.floor(lo / binHz));
      const b = Math.min(this.data.length - 1, Math.ceil(hi / binHz));
      let s = 0;
      for (let i = a; i <= b; i++) s += this.data[i];
      return s / ((b - a + 1) * 255);
    };
    const bass = band(30, 160),
      mid = band(300, 2000),
      high = band(4000, 11000);
    const k = 1 - Math.exp(-dt * 12);
    L.bass += (bass - L.bass) * k;
    L.mid += (mid - L.mid) * k;
    L.high += (high - L.high) * k;
    L.level = Math.min(1, L.bass * 0.55 + L.mid * 0.35 + L.high * 0.3);
    // beat: bass energy jumps above its running average
    const e = bass * bass;
    this._energyAvg += (e - this._energyAvg) * (1 - Math.exp(-dt * 2.2));
    const now = performance.now();
    if (e > this._energyAvg * 1.45 && e > 0.06 && now - this._lastBeat > 280) {
      this._lastBeat = now;
      L.beat = 1;
      this.emit("beat", bass);
    }
    return L;
  }

  /** Soft synthesised firework pop (respects mute / sound setting). */
  pop(delay = 0, strength = 1) {
    if (!this.ctx || this.muted || this.ctx.state !== "running") return;
    const t = this.ctx.currentTime + delay;
    const len = 0.5;
    const buf = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * len), this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = "lowpass";
    filt.frequency.value = 700 + Math.random() * 900;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.9 * strength, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    src.connect(filt).connect(g).connect(this.sfxGain);
    src.start(t);
    src.stop(t + len + 0.05);
  }
}
