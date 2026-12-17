// Small animation helpers (no external tween library needed).

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
export const easeOutExpo = (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));

/** Frame-rate independent exponential smoothing toward `target`. `lambda` ≈ speed (1/s). */
export const damp = (current, target, lambda, dt) => lerp(current, target, 1 - Math.exp(-lambda * dt));

/** Shortest-path angle damping. */
export function dampAngle(current, target, lambda, dt) {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * (1 - Math.exp(-lambda * dt));
}

/**
 * A value that animates toward a target over a fixed duration with easing.
 * Used for mode transitions (festival, finale, scatter…).
 */
export class Transition {
  constructor(value = 0, duration = 1.5, ease = easeInOutCubic) {
    this.from = value;
    this.to = value;
    this.value = value;
    this.t = 1;
    this.duration = duration;
    this.ease = ease;
  }
  set(target, duration = this.duration) {
    if (target === this.to && this.t >= 1) return;
    this.from = this.value;
    this.to = target;
    this.t = 0;
    this.duration = Math.max(0.001, duration);
  }
  jump(v) {
    this.from = this.to = this.value = v;
    this.t = 1;
  }
  update(dt) {
    if (this.t >= 1) return this.value;
    this.t = Math.min(1, this.t + dt / this.duration);
    this.value = lerp(this.from, this.to, this.ease(this.t));
    return this.value;
  }
  get done() {
    return this.t >= 1;
  }
}

/** Seeded PRNG (mulberry32) so the tree looks the same on every load. */
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
