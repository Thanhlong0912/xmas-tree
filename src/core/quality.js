// Device tier detection + adaptive quality.
// Tiers drive particle budgets; the adaptive monitor lowers pixel ratio and
// particle density at runtime when the frame rate stays low.

import { Emitter } from "./events.js";

export const TIERS = {
  low: { foliage: 22000, snow: 1800, dust: 500, sparkles: 120, trails: 6, leds: 260, ornaments: 70, maxDpr: 1, bloomScale: 0.5, shadows: false },
  medium: { foliage: 48000, snow: 3500, dust: 1000, sparkles: 220, trails: 10, leds: 380, ornaments: 120, maxDpr: 1.5, bloomScale: 0.5, shadows: true },
  high: { foliage: 80000, snow: 6000, dust: 1600, sparkles: 320, trails: 14, leds: 480, ornaments: 160, maxDpr: 2, bloomScale: 0.6, shadows: true },
};

// Particle density setting → fraction of the generated budget that is drawn.
export const DENSITY_FRACTION = { low: 0.4, medium: 0.65, high: 0.85, ultra: 1 };

export function detectTier() {
  const ua = navigator.userAgent || "";
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (navigator.maxTouchPoints > 1 && Math.min(screen.width, screen.height) < 820);
  const cores = navigator.hardwareConcurrency || 4;
  const mem = navigator.deviceMemory || 8;
  let gpu = "";
  try {
    const gl = document.createElement("canvas").getContext("webgl2") || document.createElement("canvas").getContext("webgl");
    const ext = gl?.getExtension("WEBGL_debug_renderer_info");
    gpu = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "";
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {}
  const weakGpu = /SwiftShader|llvmpipe|Software|Mali-4|Adreno \(TM\) [345]\d\d|PowerVR SGX|Intel\(R\) HD Graphics [2-5]\d{2,3}\b/i.test(gpu);
  let tier = "high";
  if (mobile || cores <= 4 || mem <= 4) tier = "medium";
  if (weakGpu || (mobile && (cores <= 4 || mem <= 3))) tier = "low";
  return { tier, mobile, gpu, cores };
}

/**
 * Watches frame times. If the average FPS stays under `minFps` it steps quality
 * down (pixel ratio first, then particle density). Never steps up again during a
 * session to avoid oscillation, except when the user changes the density setting.
 */
export class AdaptiveQuality extends Emitter {
  constructor({ minFps = 42, windowSec = 2.5 } = {}) {
    super();
    this.minFps = minFps;
    this.windowSec = windowSec;
    this.level = 0; // 0 = as configured, each step lowers quality
    this.maxLevel = 4;
    this._acc = 0;
    this._frames = 0;
    this._grace = 4; // seconds ignored after start / changes (shader compile, loading)
    this.fps = 60;
    this.enabled = true;
    this._low = 0; // consecutive slow windows
  }

  reset(grace = 3) {
    this.level = 0;
    this._low = 0;
    this._grace = grace;
    this._acc = 0;
    this._frames = 0;
  }

  pause(grace = 2) {
    this._grace = Math.max(this._grace, grace);
  }

  sample(dtRaw) {
    // background / throttled tabs say nothing about the device: start over
    if (dtRaw > 0.5 || (typeof document !== "undefined" && document.visibilityState === "hidden")) {
      this._acc = 0;
      this._frames = 0;
      return;
    }
    this._acc += dtRaw;
    this._frames++;
    if (this._acc < this.windowSec) return;
    this.fps = this._frames / this._acc;
    this._acc = 0;
    this._frames = 0;
    this.emit("fps", this.fps);
    if (this._grace > 0) {
      this._grace -= this.windowSec;
      return;
    }
    this._low = this.fps < this.minFps ? this._low + 1 : 0;
    // two slow windows in a row before stepping down (ignores one-off hitches)
    if (this.enabled && this._low >= 2 && this.level < this.maxLevel) {
      this._low = 0;
      this.level++;
      this._grace = 1.5;
      this.emit("level", this.level);
    }
  }
}
