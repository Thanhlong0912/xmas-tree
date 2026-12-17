// Procedural canvas textures shared by particle systems (generated once, cached).
import * as THREE from "three";

const cache = new Map();

function make(key, size, draw, { srgb = false } = {}) {
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d");
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(c);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  cache.set(key, tex);
  return tex;
}

/** Soft radial glow, white centre fading out. */
export const glowTexture = () =>
  make("glow", 128, (ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.15, "rgba(255,255,255,0.75)");
    g.addColorStop(0.4, "rgba(255,255,255,0.22)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });

/** Four-point sparkle star with glow. */
export const sparkleTexture = () =>
  make("sparkle", 128, (ctx, s) => {
    const c = s / 2;
    const g = ctx.createRadialGradient(c, c, 0, c, c, c * 0.5);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
    ctx.globalCompositeOperation = "lighter";
    for (const [w, len, rot] of [
      [3, 0.98, 0],
      [3, 0.98, Math.PI / 2],
      [1.6, 0.55, Math.PI / 4],
      [1.6, 0.55, -Math.PI / 4],
    ]) {
      ctx.save();
      ctx.translate(c, c);
      ctx.rotate(rot);
      const lg = ctx.createLinearGradient(-c * len, 0, c * len, 0);
      lg.addColorStop(0, "rgba(255,255,255,0)");
      lg.addColorStop(0.5, "rgba(255,255,255,0.95)");
      lg.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.ellipse(0, 0, c * len, w, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  });

/** Snowflake: soft disc with faint six-fold crystal arms. */
export const snowflakeTexture = () =>
  make("snowflake", 64, (ctx, s) => {
    const c = s / 2;
    const g = ctx.createRadialGradient(c, c, 0, c, c, c);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.35, "rgba(255,255,255,0.8)");
    g.addColorStop(0.7, "rgba(255,255,255,0.15)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.lineWidth = 1.4;
    ctx.translate(c, c);
    for (let i = 0; i < 6; i++) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -c * 0.85);
      ctx.stroke();
      ctx.rotate(Math.PI / 3);
    }
  });

/** Light rays for the star topper. */
export const raysTexture = () =>
  make("rays", 256, (ctx, s) => {
    const c = s / 2;
    ctx.translate(c, c);
    const n = 18;
    for (let i = 0; i < n; i++) {
      const len = c * (0.55 + ((i * 7919) % 13) / 26);
      const w = (i % 2 ? 0.035 : 0.06) * Math.PI;
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, len);
      g.addColorStop(0, "rgba(255,255,255,0.9)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, len, -w / 2, w / 2);
      ctx.closePath();
      ctx.fill();
      ctx.rotate((Math.PI * 2) / n);
    }
  });

/** Vertical light beam: bright top fading down, soft sides. */
export const beamTexture = () =>
  make("beam", 128, (ctx, s) => {
    const img = ctx.createImageData(s, s);
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const u = x / (s - 1);
        const v = y / (s - 1);
        const side = Math.pow(Math.sin(Math.PI * u), 2.2);
        const fall = Math.pow(1 - v, 1.4) * 0.85 + 0.15 * (1 - v);
        const a = side * fall;
        const i = (y * s + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
        img.data[i + 3] = Math.round(a * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
  });

/** Radial fade used as alpha map for the ground and blob shadows. */
export const radialFadeTexture = (inner = 0.45) =>
  make("radial-" + inner, 256, (ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, "#fff");
    g.addColorStop(inner, "#fff");
    g.addColorStop(1, "#000");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });

/** Dark soft blob for the fake contact shadow under the tree. */
export const shadowBlobTexture = () =>
  make("shadow-blob", 256, (ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, "rgba(0,0,0,0.85)");
    g.addColorStop(0.5, "rgba(0,0,0,0.45)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });

export function disposeTextureCache() {
  for (const t of cache.values()) t.dispose();
  cache.clear();
}
