// Experience orchestrator: owns the scene modules, the UI and the inputs,
// keeps the mode state (intro → tree ⇄ scatter, festival, finale, photo focus)
// and runs the render loop.
import * as THREE from "three";
import { Transition, damp, clamp, easeInOutCubic } from "./core/anim.js";
import { TIERS, DENSITY_FRACTION, AdaptiveQuality } from "./core/quality.js";
import { assetUrl } from "./core/settings.js";
import { Stage } from "./scene/stage.js";
import { Sky } from "./scene/sky.js";
import { ChristmasTree } from "./scene/tree.js";
import { Environment } from "./scene/environment.js";
import { Atmosphere, SNOW_LEVELS } from "./scene/atmosphere.js";
import { Fireworks } from "./scene/fireworks.js";
import { Gallery3D } from "./scene/gallery3d.js";
import { Festival } from "./scene/festival.js";
import { ImageMorph } from "./scene/image-morph.js";
import { CameraDirector } from "./scene/camera-director.js";
import { PointerControls } from "./input/pointer-controls.js";
import { HandTracker } from "./input/hand-tracker.js";
import { G, GESTURE_INFO } from "./input/gesture-classifier.js";
import { MusicPlayer } from "./audio/player.js";
import { Landing } from "./ui/landing.js";
import { PlayerUI } from "./ui/player-ui.js";
import { SettingsPanel } from "./ui/settings-panel.js";
import { Lightbox } from "./ui/lightbox.js";
import { FinaleUI } from "./ui/finale-ui.js";
import { $, show, toast, banner, setIcon } from "./ui/dom.js";

const HELP_KEY = "xmas-tree:help-seen";
const FIST_HOLD_MS = 1500;
const PINCH_OPEN_MS = 1200;

export class App {
  constructor({ settings, device }) {
    this.settings = settings;
    this.device = device;
    this.tierName = device.tier;
    this.budget = { ...TIERS[device.tier] };
    this.phase = "intro"; // intro | main
    this.mode = { scatter: false, scatterBy: null, festival: false, finale: false };
    this.t = {
      assemble: new Transition(0, 6.5, (x) => x),
      intro: new Transition(0, 7.5, easeInOutCubic),
      scatter: new Transition(0, 1.4),
      festival: new Transition(0, 2.6),
      finale: new Transition(0, 4.5),
    };
    this.time = 0;
    this.timeScale = 1;
    this.levels = { level: 0, beat: 0 };
    this.focusIndex = -1;
    this.gestureState = { pinchSince: 0, pointFireAt: 0, peaceAt: 0, lastGesture: G.NONE };
    this.nextFirework = 2;
    this.quality = new AdaptiveQuality();
    this.ndc = new THREE.Vector2();
    this._v = new THREE.Vector3();
  }

  // ---------------------------------------------------------------- setup
  async init(progress) {
    const v = this.settings.values;
    progress(0.25);
    this.stage = new Stage($("#stage"), { tier: this.budget, tierName: this.tierName });
    this.sky = new Sky(this.stage.scene);
    this.sky.setTheme(v.background);
    progress(0.4);
    this.env = new Environment(this.stage, { budget: this.budget });
    this.tree = new ChristmasTree(this.stage, { budget: this.budget, settings: v });
    progress(0.65);
    this.atmo = new Atmosphere(this.stage, { budget: this.budget });
    this.fireworks = new Fireworks(this.stage, { slots: this.tierName === "low" ? 14 : 28, perBurst: this.tierName === "low" ? 140 : 220 });
    this.gallery = new Gallery3D(this.stage);
    this.festival = new Festival(this.stage);
    this.morph = new ImageMorph(this.stage, { mobile: this.device.mobile });
    this.director = new CameraDirector(this.stage.camera);
    progress(0.8);

    // audio
    this.player = new MusicPlayer($("#bg-music"));
    this.player.setVolume(v.volume);
    this.player.setMuted(!v.sound);
    this.player.setPlaylist(this.settings.playlist, v.music);
    this.player.on("beat", () => this._onBeat());
    this.fireworks.onBurst = (delay, s) => this.player.pop(delay, s * 0.8);

    // UI
    this.landing = new Landing({ onEnter: () => this.enter() });
    this.playerUI = new PlayerUI({ player: this.player, settings: this.settings, onUploadRequest: () => this.settingsPanel.open("music") });
    this.lightbox = new Lightbox();
    this.lightbox.on("close", () => this._setFocus(-1));
    this.finaleUI = new FinaleUI({ onReplay: () => this.replayFinale(), onBack: () => this.setFinale(false) });
    this.settingsPanel = new SettingsPanel({
      settings: this.settings,
      player: this.player,
      onPreviewFinale: () => this.setFinale(true),
      getStats: () => this.stats(),
    });
    this.tracker = new HandTracker({ video: $("#webcam"), preview: $("#cam-preview") });
    this.tracker.on("status", (s) => this._renderCamStatus(s));
    this.tracker.on("frame", (f) => this._onHandFrame(f));
    this.tracker.on("hand-found", () => {
      if (!this.player.userPaused && this.settings.get("sound")) this.player.play();
    });

    this._bindUI();
    this._bindKeys();
    this.controls = new PointerControls(this.stage.renderer.domElement, {
      director: this.director,
      onTap: (ndc) => this._onTap(ndc),
      onHover: (ndc) => this._onHover(ndc),
    });
    this.settings.on("change", ({ keys }) => this._applySettings(keys));
    this.settings.on("save-state", (s) => this._renderSaveChip(s));
    this._applySettings();
    this.gallery.setPhotos(v.photos);

    this.quality.on("level", (lvl) => this._applyAdaptive(lvl));
    this.stage.on("context-lost", () => show($("#context-lost"), true));
    this.stage.on("context-restored", () => show($("#context-lost"), false));
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) this.quality.pause(2);
      else this.settings.flush();
    });
    window.addEventListener("beforeunload", () => this.settings.flush());
    window.addEventListener("pagehide", () => this.tracker.stop());

    // compile shaders up-front so the first frames don't stutter
    this.stage.renderer.compile(this.stage.scene, this.stage.camera);
    progress(1);
    this.clock = new THREE.Clock();
    this.stage.renderer.setAnimationLoop(() => this.frame());
    this.landing.open(v.recipient);
    this._renderCamStatus({ status: "off", text: "Camera đang tắt" });
  }

  // ---------------------------------------------------------------- flow
  enter() {
    this.phase = "main";
    this.player.unlock();
    if (this.settings.get("sound") && this.player.playlist.length) this.player.play();
    for (const id of ["#topbar", "#dock", "#player", "#cam-card"]) setTimeout(() => show($(id), true), 500);
    this.t.intro.set(1, Math.max(1.5, 7.5 * (1 - this.t.intro.value)));
    if (this.settings.get("webcam")) this.tracker.start();
    if (!localStorage.getItem(HELP_KEY)) setTimeout(() => this.openHelp(), 1800);
  }

  setScatter(on, by = "ui") {
    if (this.mode.finale && on) return;
    this.mode.scatter = on;
    this.mode.scatterBy = on ? by : null;
    this.t.scatter.set(on ? 1 : 0, on ? 1.4 : 1.8);
    $("#act-scatter").setAttribute("aria-pressed", String(on));
    if (!on && this.focusIndex >= 0 && !this.lightbox.isOpen) this._setFocus(-1);
  }

  setFestival(on) {
    if (this.mode.festival === on) return;
    this.mode.festival = on;
    this.t.festival.set(on ? 1 : 0, 2.6);
    $("#act-festival").setAttribute("aria-pressed", String(on));
    if (on) {
      banner("Festival Night");
      this.nextFirework = 0.8;
      for (let i = 0; i < 3; i++) this.fireworks.spawn({ delay: 0.3 + i * 0.45 });
    }
  }

  setFinale(on) {
    if (this.mode.finale === on) return;
    this.mode.finale = on;
    if (on) {
      this.lightbox.close();
      this._setFocus(-1);
      this.setScatter(false);
      this.settingsPanel.close();
      this.t.finale.set(1, 4.5);
      for (const id of ["#dock", "#cam-card"]) show($(id), false);
      this.finaleUI.play(this.settings.values, { delay: 3.2 });
      this.nextFirework = 2.5;
      setTimeout(() => this.mode.finale && this.fireworks.spawn({ shape: "heart", at: { x: 0, y: 34, z: -30 }, rise: 1.4 }), 3500);
    } else {
      this.t.finale.set(0, 3);
      this.finaleUI.hide();
      this.morph.reset();
      if (this.phase === "main") for (const id of ["#dock", "#cam-card"]) show($(id), true);
    }
    document.body.classList.toggle("is-finale", on);
    $("#act-finale").setAttribute("aria-pressed", String(on));
  }

  replayFinale() {
    this.morph.reset();
    this.t.finale.jump(0);
    this.t.finale.set(1, 4.5);
    this.finaleUI.play(this.settings.values, { delay: 3.2 });
  }

  openGallery(index = 0) {
    const urls = this.gallery.urls;
    if (!urls.length) {
      toast("Chưa có ảnh kỷ niệm — thêm ảnh trong Cài đặt");
      this.settingsPanel.open("photos");
      return;
    }
    this._setFocus(-1);
    this.lightbox.open(urls, clamp(index, 0, urls.length - 1));
  }

  _setFocus(i) {
    this.focusIndex = i;
    this.gallery.focusIndex = i;
  }

  openHelp() {
    show($("#help"), true);
    $("#help-close").focus({ preventScroll: true });
  }

  closeHelp() {
    show($("#help"), false);
    if ($("#help-dont-show").checked) localStorage.setItem(HELP_KEY, "1");
    else localStorage.removeItem(HELP_KEY);
  }

  toggleCamera() {
    this.settings.set({ webcam: !this.settings.get("webcam") });
  }

  // ---------------------------------------------------------------- settings
  _applySettings(keys) {
    const v = this.settings.values;
    const has = (k) => !keys || keys.includes(k);
    if (has("recipient")) {
      this.landing.setRecipient(v.recipient);
      $("#brand-to").textContent = v.recipient.trim() ? `To ${v.recipient.trim()}` : "";
    }
    if (has("leafColor")) this.tree.setLeafColor(v.leafColor);
    if (has("lightTheme") || has("lightColor")) this.tree.setLightTheme(v.lightTheme, v.lightColor);
    if (has("background")) this.sky.setTheme(v.background);
    if (has("snow")) {
      this.atmo.setSnow(v.snow);
      this.tree.setSnowCap(v.snow === "off" ? 0.25 : 0.55 + SNOW_LEVELS[v.snow] * 0.6);
    }
    if (has("speed")) this.timeScale = v.speed;
    if (has("density")) {
      this.quality.reset(3);
      this._applyDensity();
    }
    if (has("brightness")) {
      this.stage.grade.uniforms.uBrightness.value = v.brightness;
      this.stage.renderer.toneMappingExposure = 0.85 + v.brightness * 0.15;
    }
    if (has("volume")) this.player.setVolume(v.volume);
    if (has("sound")) {
      this.player.setMuted(!v.sound);
      if (v.sound && this.phase === "main" && this.player.el.paused && !this.player.userPaused) this.player.play();
    }
    if (has("webcam") && keys) {
      if (v.webcam && this.phase === "main") this.tracker.start();
      if (!v.webcam) this.tracker.stop();
    }
    if (has("webcam")) {
      $("#act-camera").setAttribute("aria-pressed", String(v.webcam));
      setIcon($("#act-camera"), v.webcam ? "camera" : "camera-off");
    }
    if (has("finaleShape")) this.tree.setFinaleShape(v.finaleShape);
    if (has("photos")) {
      this.gallery.setPhotos(v.photos);
      if (this.lightbox.isOpen) this.lightbox.urls = v.photos.map(assetUrl);
    }
    if (has("songs") || has("music")) {
      this.player.setPlaylist(this.settings.playlist);
      if (v.music !== this.player.current) this.player.load(v.music, { autoplay: !this.player.el.paused });
    }
    if (keys && this.mode.finale && keys.some((k) => ["recipient", "wish", "message", "signature"].includes(k))) {
      clearTimeout(this._finaleTextTimer);
      this._finaleTextTimer = setTimeout(() => this.finaleUI.play(this.settings.values, { delay: 0.2 }), 600);
    }
  }

  _densityFraction() {
    const d = this.settings.get("density");
    let f = d === "auto" ? 0.9 : DENSITY_FRACTION[d] ?? 0.9;
    if (d === "auto" && this.quality.level >= 2) f *= this.quality.level >= 3 ? 0.55 : 0.75;
    return f;
  }

  _applyDensity() {
    const f = this._densityFraction();
    this.tree.setDensity(f);
    this.atmo.setDensity(Math.max(0.35, f));
  }

  _applyAdaptive(level) {
    const auto = this.settings.get("density") === "auto";
    if (level === 1) this.stage.setDprCap(Math.max(1, Math.min(this.budget.maxDpr, (window.devicePixelRatio || 1) - 0.5)));
    if (level >= 2 && auto) this._applyDensity();
    if (level === 3) {
      this.budget.bloomScale = 0.35;
      this.stage.setDprCap(1);
    }
    if (level === 4) this.stage.renderer.shadowMap.enabled = false;
    console.info(`[quality] FPS ${this.quality.fps.toFixed(0)} → quality step ${level}`);
  }

  stats() {
    const r = this.stage.renderer.info.render;
    return {
      FPS: this.quality.fps.toFixed(0),
      "Cấu hình": { low: "Nhẹ", medium: "Vừa", high: "Cao" }[this.tierName] + (this.quality.level ? ` (−${this.quality.level})` : ""),
      "Hạt cây": this.tree.foliageCount.toLocaleString("vi-VN"),
      "Draw calls": String(r.calls),
      "Độ phân giải": `${this.stage.size.dpr.toFixed(2)}×`,
      Webcam: this.tracker.active ? "Đang bật" : "Tắt",
    };
  }

  // ---------------------------------------------------------------- UI wiring
  _bindUI() {
    $("#btn-settings").onclick = () => this.settingsPanel.toggle();
    $("#btn-help").onclick = () => this.openHelp();
    $("#help-close").onclick = () => this.closeHelp();
    $("#help").addEventListener("click", (e) => e.target.id === "help" && this.closeHelp());
    $("#btn-fullscreen").onclick = () => {
      if (document.fullscreenElement) document.exitFullscreen?.();
      else document.documentElement.requestFullscreen?.().catch(() => toast("Trình duyệt không cho phép toàn màn hình"));
    };
    $("#act-scatter").onclick = () => this.setScatter(!this.mode.scatter);
    $("#act-festival").onclick = () => this.setFestival(!this.mode.festival);
    $("#act-gallery").onclick = () => this.openGallery(Math.max(0, this.focusIndex));
    $("#act-finale").onclick = () => this.setFinale(!this.mode.finale);
    $("#act-camera").onclick = () => this.toggleCamera();
    $("#cam-toggle").onclick = () => {
      const s = this.tracker.status;
      if (s === "denied" || s === "error" || s === "unavailable") {
        this.settings.set({ webcam: true });
        this.tracker.start();
      } else this.toggleCamera();
    };
  }

  _bindKeys() {
    window.addEventListener("keydown", (e) => {
      const tag = e.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (this.phase !== "main") return;
      const k = e.key;
      if (k === "Escape") {
        if (this.lightbox.isOpen) this.lightbox.close();
        else if (!$("#help").classList.contains("is-hidden")) this.closeHelp();
        else if (this.settingsPanel.isOpen) this.settingsPanel.close();
        else if (this.mode.finale) this.setFinale(false);
        else if (this.focusIndex >= 0) this._setFocus(-1);
        return;
      }
      if (this.lightbox.isOpen) {
        if (k === "ArrowRight") this.lightbox.step(1);
        else if (k === "ArrowLeft") this.lightbox.step(-1);
        else if (k === "+" || k === "=") this.lightbox.setZoom(this.lightbox.zoom * 1.4);
        else if (k === "-") this.lightbox.setZoom(this.lightbox.zoom / 1.4);
        return;
      }
      if (this.settingsPanel.isOpen && k !== "s" && k !== "S") return;
      switch (k.toLowerCase()) {
        case " ":
          e.preventDefault();
          if (document.activeElement?.tagName === "BUTTON") return;
          this.setScatter(!this.mode.scatter);
          break;
        case "f":
          this.setFestival(!this.mode.festival);
          break;
        case "e":
          this.setFinale(!this.mode.finale);
          break;
        case "g":
          this.openGallery(Math.max(0, this.focusIndex));
          break;
        case "arrowleft":
          this.director.spin(-1);
          break;
        case "arrowright":
          this.director.spin(1);
          break;
        case "arrowup":
          this.director.zoomBy(0.9, performance.now());
          break;
        case "arrowdown":
          this.director.zoomBy(1.1, performance.now());
          break;
        case "m":
          this.settings.set({ sound: !this.settings.get("sound") });
          toast(this.settings.get("sound") ? "Đã bật âm thanh" : "Đã tắt âm thanh");
          break;
        case "p":
          this.player.toggle();
          break;
        case "c":
          this.toggleCamera();
          break;
        case "s":
          this.settingsPanel.toggle();
          break;
        case "h":
        case "?":
          this.openHelp();
          break;
        case "n":
          if (this.mode.finale) this.morph.trigger();
          break;
      }
    });
  }

  _onTap(ndc) {
    if (this.phase !== "main") return;
    const i = this.gallery.pick(ndc);
    if (i >= 0) this.openGallery(i);
    else if (this.focusIndex >= 0) this._setFocus(-1);
    else if (this.mode.festival && !this.mode.finale) {
      // tap the sky during the festival → firework there
      this._worldAt(ndc, 40, this._v);
      if (this._v.y > 8) this.fireworks.spawn({ at: { x: this._v.x, y: this._v.y, z: this._v.z }, rise: 0.9 });
    }
  }

  _onHover(ndc) {
    if (this.phase !== "main") return;
    const i = this.gallery.pick(ndc);
    this.gallery.hoverIndex = i;
    this.stage.renderer.domElement.parentElement.classList.toggle("can-pick", i >= 0);
  }

  _worldAt(ndc, dist, out) {
    const cam = this.stage.camera;
    out.set(ndc.x, ndc.y, 0.5).unproject(cam).sub(cam.position).normalize();
    return out.multiplyScalar(dist).add(cam.position);
  }

  _renderCamStatus({ status, text, detail }) {
    const card = $("#cam-card");
    const dot = $("#cam-dot");
    $("#cam-text").textContent = text;
    $("#cam-text").title = detail || text;
    dot.className = "status-dot " + ({ running: "ok", "no-hand": "ok", loading: "wait", starting: "wait", denied: "err", error: "err", unavailable: "err" }[status] || "");
    const live = ["running", "no-hand", "loading"].includes(status);
    card.classList.toggle("live", live);
    card.classList.toggle("cam-off", !live);
    const btn = $("#cam-toggle");
    const on = ["running", "no-hand", "loading", "starting"].includes(status);
    btn.querySelector("span").textContent = on ? "Tắt camera" : ["denied", "error", "unavailable"].includes(status) ? "Thử lại" : "Bật camera";
    setIcon(btn, on ? "camera-off" : "camera");
    if (status === "denied") toast("Không có quyền camera — bạn vẫn có thể dùng chuột, cảm ứng hoặc bàn phím", { error: true, ms: 5000 });
    if (status === "unavailable" || status === "error") toast(detail || text, { error: true, ms: 5000 });
    if (status !== "running") {
      $("#gesture-chip").hidden = true;
      $("#hand-cursor").classList.remove("on");
    }
  }

  _renderSaveChip({ state }) {
    const chip = $("#save-chip");
    clearTimeout(this._chipT);
    if (state === "saving" || state === "pending") {
      chip.hidden = false;
      chip.textContent = "Đang lưu…";
    } else if (state === "saved") {
      chip.textContent = "Đã lưu";
      this._chipT = setTimeout(() => (chip.hidden = true), 1500);
    } else if (state === "error") {
      chip.hidden = false;
      chip.textContent = "Chưa lưu được";
    }
  }

  // ---------------------------------------------------------------- gestures
  _onHandFrame(f) {
    const cursor = $("#hand-cursor");
    const chip = $("#gesture-chip");
    if (!f) {
      this.director.setHand(0, 0, false);
      cursor.classList.remove("on");
      chip.hidden = true;
      // relaxing / removing the hand brings the particles back to the tree
      if (this.mode.scatterBy === "gesture") this.setScatter(false);
      if (this.focusIndex >= 0 && !this.lightbox.isOpen) this._setFocus(-1);
      this.gestureState.pinchSince = 0;
      return;
    }
    if (this.phase !== "main") return;
    const g = f.gesture;
    const gs = this.gestureState;
    const now = f.time;

    // camera follows the hand (−1..1)
    this.director.setHand((f.center.x - 0.5) * 2, (f.center.y - 0.5) * 2, !this.lightbox.isOpen);

    // on-screen cursor
    const p = g === G.POINT || g === G.PINCH ? f.tip : f.center;
    cursor.style.transform = `translate(${p.x * innerWidth}px, ${p.y * innerHeight}px)`;
    cursor.classList.add("on");
    cursor.classList.toggle("pinch", g === G.PINCH);
    cursor.classList.toggle("point", g === G.POINT);
    this.ndc.set(p.x * 2 - 1, -(p.y * 2 - 1));

    // status chip + hold ring
    const info = GESTURE_INFO[g];
    chip.hidden = false;
    $("#g-icon").textContent = info.icon;
    $("#g-label").textContent = info.label;
    let holdTarget = 0;
    if (g === G.FIST && this.mode.festival && !this.mode.finale) holdTarget = FIST_HOLD_MS;
    if (g === G.PINCH && !this.lightbox.isOpen) holdTarget = PINCH_OPEN_MS;
    const ring = $("#hold-ring");
    ring.style.strokeDashoffset = holdTarget ? String(94.25 * (1 - clamp(f.hold / holdTarget))) : "94.25";

    // swipes
    if (f.swipe) {
      if (this.lightbox.isOpen) this.lightbox.step(f.swipe > 0 ? -1 : 1);
      else this.director.spin(f.swipe);
    }

    if (this.lightbox.isOpen) {
      if (g === G.PINCH) this.lightbox.setZoom(this.lightbox.zoom * 1.025, false);
      if (g === G.OPEN && f.hold > 600 && this.lightbox.zoom > 1) this.lightbox.setZoom(1);
      if (g === G.FIST && f.hold > 700) this.lightbox.close();
      return;
    }

    if (this.mode.finale) {
      if (g === G.POINT && f.hold > 300) this.morph.trigger();
      return;
    }

    switch (g) {
      case G.OPEN:
        if (!this.mode.scatter) this.setScatter(true, "gesture");
        break;
      case G.FIST:
        if (this.mode.scatter) this.setScatter(false);
        if (this.mode.festival && f.hold > FIST_HOLD_MS) this.setFinale(true);
        break;
      case G.NONE:
        if (this.mode.scatterBy === "gesture") this.setScatter(false);
        break;
      case G.PEACE:
        if (f.hold > 450 && now - gs.peaceAt > 2200) {
          gs.peaceAt = now;
          this.setFestival(!this.mode.festival);
        }
        break;
      case G.PINCH: {
        if (f.changed || this.focusIndex < 0) {
          const i = this.gallery.nearest(this.ndc);
          if (i >= 0) this._setFocus(i);
          else if (f.changed) toast("Chưa có ảnh kỷ niệm để chọn");
        }
        if (this.focusIndex >= 0 && f.hold > PINCH_OPEN_MS) this.openGallery(this.focusIndex);
        break;
      }
      case G.POINT:
        // magic wand: fireworks where the finger points
        if (f.hold > 250 && now - gs.pointFireAt > 1100) {
          gs.pointFireAt = now;
          this._worldAt(this.ndc, 42, this._v);
          this._v.y = Math.max(this._v.y, 14);
          this.fireworks.spawn({ at: { x: this._v.x, y: this._v.y, z: this._v.z }, rise: 0.7, scale: 0.8 });
        }
        break;
    }
    if (g !== G.PINCH && f.changed && f.prev === G.PINCH && this.focusIndex >= 0) {
      setTimeout(() => this.gestureState.lastGesture !== G.PINCH && !this.lightbox.isOpen && this._setFocus(-1), 400);
    }
    gs.lastGesture = g;
  }

  _onBeat() {
    if ((this.mode.festival || this.mode.finale) && this.time - (this._lastBeatFw || 0) > 0.9 && Math.random() < 0.45) {
      this._lastBeatFw = this.time;
      this.fireworks.spawn({ rise: 0.8 });
    }
  }

  // ---------------------------------------------------------------- loop
  frame() {
    const raw = Math.min(this.clock.getDelta(), 0.1);
    this.quality.sample(raw);
    const dt = raw * this.timeScale;
    this.time += dt;
    const time = this.time;

    // transitions
    if (this.t.assemble.to === 0 && this.t.assemble.done) this.t.assemble.set(1, 6.5);
    const assemble = this.t.assemble.update(dt);
    const intro = this.phase === "intro" ? Math.min(this.t.intro.value + dt / 30, 0.4) : this.t.intro.update(raw);
    if (this.phase === "intro") this.t.intro.value = intro;
    const scatter = this.t.scatter.update(raw);
    const festival = this.t.festival.update(raw);
    const finale = this.t.finale.update(raw);

    // audio
    const L = this.player.analyse(raw);
    const level = L.level;
    this.tree.setLevels(level, L.beat);
    if ((this._pulseTick = (this._pulseTick || 0) + 1) % 2 === 0) this.playerUI.pulse(level);

    // fireworks schedule (festival + finale)
    if ((festival > 0.5 || finale > 0.3) && this.phase === "main") {
      this.nextFirework -= raw;
      if (this.nextFirework <= 0) {
        this.fireworks.spawn(finale > 0.5 && Math.random() < 0.25 ? { shape: "heart", at: { x: (Math.random() - 0.5) * 50, y: 32 + Math.random() * 8, z: -35 } } : {});
        this.nextFirework = finale > 0.3 ? 1.1 + Math.random() * 1.6 : 1.4 + Math.random() * 2.2;
      }
    }

    const morph = this.morph.update(raw);
    this.director.update(raw, this.time, { intro, festival, finale, scatter, focus: this.focusIndex >= 0, now: performance.now() });
    this.sky.update(raw, { time, festival, audio: level, auroraBoost: finale * 0.4 });
    this.env.update(raw, { festival, finale, audio: level, brightness: this.settings.get("brightness") });
    this.tree.update(dt, time, { scatter, assemble, finale, festival, wind: 1 + festival * 0.4, fade: 1 - morph * 0.85 });
    this.atmo.update(raw, time, { festival, finale, scatter, audio: level, beat: L.beat, speed: this.timeScale, intro: 1 - intro });
    this.fireworks.update(raw);
    this.gallery.update(raw, time, { scatter, finale, assemble, orbitSpeed: this.timeScale });
    this.festival.update(raw, time, festival * (1 - finale));

    // post: bloom breathes with the music and modes
    const b = this.stage.bloom;
    b.strength = damp(b.strength, 0.62 + festival * 0.14 + finale * 0.15 + level * 0.25 + L.beat * 0.15, 6, raw);
    b.radius = damp(b.radius, 0.55 + festival * 0.1, 3, raw);
    this.stage.grade.uniforms.uWarmth.value = finale * 0.4;
    this.stage.grade.uniforms.uFlash.value = damp(this.stage.grade.uniforms.uFlash.value, 0, 4, raw);

    this.stage.render(time);
  }
}
