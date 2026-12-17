// Webcam + MediaPipe Hand Landmarker. Everything runs on this device: video
// frames are never uploaded anywhere (only the model files are downloaded).
// MediaPipe is imported lazily, only when the webcam is switched on.
import { Emitter } from "../core/events.js";
import { classify, G, GestureStabilizer, SwipeDetector, OneEuro } from "./gesture-classifier.js";

const WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm";
const MODEL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
const CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];

export const CAMERA_STATUS = {
  off: "Camera đang tắt",
  loading: "Đang tải bộ nhận diện tay…",
  starting: "Đang mở camera…",
  running: "Đang nhận diện tay",
  "no-hand": "Đưa tay vào khung hình",
  denied: "Chưa được cấp quyền camera",
  unavailable: "Không tìm thấy camera",
  error: "Camera gặp lỗi",
};

function withTimeout(p, ms, msg) {
  return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(msg)), ms))]);
}

export class HandTracker extends Emitter {
  constructor({ video, preview }) {
    super();
    this.video = video;
    this.preview = preview;
    this.pctx = preview?.getContext("2d");
    this.status = "off";
    this.landmarker = null;
    this.stream = null;
    this._running = false;
    this._lastVideoTime = -1;
    this._lastDetect = 0;
    this.stab = new GestureStabilizer();
    this.swipe = new SwipeDetector();
    this.fx = new OneEuro({ minCutoff: 1.4, beta: 0.04 });
    this.fy = new OneEuro({ minCutoff: 1.4, beta: 0.04 });
    this.tx = new OneEuro({ minCutoff: 2.0, beta: 0.05 });
    this.ty = new OneEuro({ minCutoff: 2.0, beta: 0.05 });
    this.handVisible = false;
    this._lostAt = 0;
    this.lastFrame = null;
    this._onVisibility = () => {
      if (document.hidden) this.video?.pause?.();
      else if (this._running) this.video?.play?.().catch(() => {});
    };
    document.addEventListener("visibilitychange", this._onVisibility);
  }

  _setStatus(s, detail = "") {
    if (this.status === s && !detail) return;
    this.status = s;
    this.emit("status", { status: s, text: CAMERA_STATUS[s] || s, detail });
  }

  get active() {
    return this._running;
  }

  async _ensureLandmarker() {
    if (this.landmarker) return this.landmarker;
    const { FilesetResolver, HandLandmarker } = await withTimeout(import("@mediapipe/tasks-vision"), 20000, "Tải MediaPipe quá lâu (kiểm tra kết nối mạng)");
    const vision = await withTimeout(FilesetResolver.forVisionTasks(WASM), 20000, "Tải MediaPipe quá lâu");
    const make = (delegate) =>
      HandLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: MODEL, delegate },
        runningMode: "VIDEO",
        numHands: 1,
        minHandDetectionConfidence: 0.6,
        minHandPresenceConfidence: 0.6,
        minTrackingConfidence: 0.5,
      });
    try {
      this.landmarker = await withTimeout(make("GPU"), 25000, "Khởi tạo nhận diện tay quá lâu");
    } catch (err) {
      console.warn("[hand] GPU delegate failed, falling back to CPU", err);
      this.landmarker = await withTimeout(make("CPU"), 25000, "Khởi tạo nhận diện tay quá lâu");
    }
    return this.landmarker;
  }

  async start() {
    if (this._running || this.status === "loading" || this.status === "starting") return;
    if (!navigator.mediaDevices?.getUserMedia) {
      this._setStatus("unavailable", "Trình duyệt không hỗ trợ camera (cần mở bằng http://localhost hoặc https)");
      return;
    }
    try {
      // Ask for the camera first so the permission prompt appears right away.
      this._setStatus("starting");
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 30 }, facingMode: "user" },
        audio: false,
      });
      this.video.srcObject = this.stream;
      this.video.muted = true;
      this.video.playsInline = true;
      await this.video.play().catch(() => {});
      this._setStatus("loading");
      await this._ensureLandmarker();
      if (!this.stream) return; // stopped meanwhile
      this._running = true;
      this.stab.reset();
      this._setStatus("no-hand");
      this._loop();
    } catch (err) {
      console.warn("[hand] start failed", err);
      this._releaseStream();
      const name = err?.name || "";
      if (name === "NotAllowedError" || name === "SecurityError") this._setStatus("denied", "Bấm biểu tượng camera trên thanh địa chỉ để cho phép, hoặc dùng chuột/bàn phím.");
      else if (name === "NotFoundError" || name === "OverconstrainedError") this._setStatus("unavailable", "Không có webcam nào được kết nối.");
      else if (name === "NotReadableError") this._setStatus("error", "Camera đang được ứng dụng khác sử dụng.");
      else this._setStatus("error", err?.message || String(err));
    }
  }

  _releaseStream() {
    if (this.stream) for (const t of this.stream.getTracks()) t.stop();
    this.stream = null;
    if (this.video) this.video.srcObject = null;
  }

  stop() {
    this._running = false;
    this._releaseStream();
    this.handVisible = false;
    this.stab.reset();
    this.swipe.reset();
    this.pctx?.clearRect(0, 0, this.preview.width, this.preview.height);
    this.emit("frame", null);
    this._setStatus("off");
  }

  _loop() {
    if (!this._running) return;
    const schedule = () => {
      if (!this._running) return;
      if (this.video.requestVideoFrameCallback) this.video.requestVideoFrameCallback(() => this._tick());
      else requestAnimationFrame(() => this._tick());
    };
    this._schedule = schedule;
    schedule();
  }

  _tick() {
    if (!this._running) return;
    const now = performance.now();
    // cap detection to ~30 fps and skip duplicate frames
    if (!document.hidden && this.video.readyState >= 2 && this.video.currentTime !== this._lastVideoTime && now - this._lastDetect > 30) {
      this._lastVideoTime = this.video.currentTime;
      this._lastDetect = now;
      try {
        const res = this.landmarker.detectForVideo(this.video, now);
        this._process(res, now);
      } catch (err) {
        console.warn("[hand] detect failed", err);
      }
    }
    this._schedule();
  }

  _process(res, now) {
    const lm = res?.landmarks?.[0];
    this._draw(lm);
    if (!lm) {
      if (this.handVisible && !this._lostAt) this._lostAt = now;
      if (this.handVisible && now - this._lostAt > 350) {
        this.handVisible = false;
        this.stab.push(G.NONE, now);
        this.stab.reset();
        this.swipe.reset();
        this.fx.reset();
        this.fy.reset();
        this.tx.reset();
        this.ty.reset();
        this._setStatus("no-hand");
        this.emit("frame", null);
      }
      return;
    }
    this._lostAt = 0;
    if (!this.handVisible) {
      this.handVisible = true;
      this._setStatus("running");
      this.emit("hand-found");
    }
    const { gesture: raw, info } = classify(lm);
    const st = this.stab.push(raw, now);
    const cx = this.fx.filter(info.center.x, now);
    const cy = this.fy.filter(info.center.y, now);
    const tipx = this.tx.filter(info.tip.x, now);
    const tipy = this.ty.filter(info.tip.y, now);
    const swipe = this.swipe.push(info.center.x, info.center.y, now);
    const frame = {
      raw,
      gesture: this.stab.active,
      changed: st.changed,
      prev: st.prev,
      hold: this.stab.holdTime(now),
      center: { x: cx, y: cy },
      tip: { x: tipx, y: tipy },
      pinch: info.pinch,
      palm: info.palm,
      swipe,
      time: now,
    };
    this.lastFrame = frame;
    this.emit("frame", frame);
  }

  _draw(lm) {
    const c = this.preview;
    if (!c || !this.pctx || c.offsetParent === null) return;
    const ctx = this.pctx;
    const w = c.width,
      h = c.height;
    ctx.save();
    ctx.clearRect(0, 0, w, h);
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
    ctx.globalAlpha = 0.55;
    ctx.drawImage(this.video, 0, 0, w, h);
    ctx.globalAlpha = 1;
    if (lm) {
      ctx.strokeStyle = "rgba(255, 214, 140, 0.95)";
      ctx.lineWidth = 2;
      ctx.lineCap = "round";
      ctx.beginPath();
      for (const [a, b] of CONNECTIONS) {
        ctx.moveTo(lm[a].x * w, lm[a].y * h);
        ctx.lineTo(lm[b].x * w, lm[b].y * h);
      }
      ctx.stroke();
      ctx.fillStyle = "#fff";
      for (const p of lm) {
        ctx.beginPath();
        ctx.arc(p.x * w, p.y * h, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  dispose() {
    this.stop();
    document.removeEventListener("visibilitychange", this._onVisibility);
    this.landmarker?.close?.();
    this.landmarker = null;
  }
}
