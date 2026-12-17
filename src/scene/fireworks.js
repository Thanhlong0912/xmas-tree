// GPU fireworks: a fixed pool of bursts in one Points draw call.
// Positions are computed analytically in the vertex shader from launch data,
// so spawning only rewrites one slot of the buffers — no per-frame CPU loops
// and no geometry allocation (no leaks however long the show runs).
import * as THREE from "three";
import { rng } from "../core/anim.js";
import { shapeSampler } from "./tree-shape.js";

const PALETTES = [
  ["#ffd36b", "#fff1c1"],
  ["#ff3b5c", "#ffd0d8"],
  ["#43ffb0", "#d9fff0"],
  ["#5ab8ff", "#e3f3ff"],
  ["#c77dff", "#f0dcff"],
  ["#ff9f43", "#ffe6c7"],
  ["#ffffff", "#ffe9b8"],
];

const vs = /* glsl */ `
  uniform float uTime, uPointScale, uSize;
  attribute vec3 aLaunch, aBurst, aVel;
  attribute vec4 aInfo; // start time, rise duration, life, kind (0 rocket, 1 spark, 2 glitter)
  attribute vec3 aColor;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float t = uTime - aInfo.x;
    float rise = aInfo.y;
    float life = aInfo.z;
    vec3 p = aBurst;
    float alpha = 0.0;
    float size = 0.0;
    if (t > 0.0 && t < rise + life) {
      if (aInfo.w < 0.5) {
        // rocket: climbs with a short tail (aVel.x = tail offset)
        if (t < rise) {
          float k = 1.0 - pow(1.0 - t / rise, 2.0);
          float kt = 1.0 - pow(1.0 - max(0.0, t - aVel.x) / rise, 2.0);
          p = mix(aLaunch, aBurst, kt);
          alpha = (1.0 - aVel.x * 8.0) * 0.9;
          size = 0.55 - aVel.x * 3.0;
        }
      } else if (t >= rise) {
        float tt = t - rise;
        float drag = 1.6;
        p = aBurst + aVel * (1.0 - exp(-drag * tt)) / drag + vec3(0.0, -1.6 * tt * tt, 0.0);
        float f = tt / life;
        alpha = (1.0 - f * f) * (f < 0.04 ? f / 0.04 : 1.0);
        if (aInfo.w > 1.5) alpha *= step(0.35, fract(sin(dot(aVel.xy, vec2(12.9, 78.2)) + tt * 25.0) * 43758.5));
        size = mix(0.55, 0.25, f);
      }
    }
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vColor = aColor;
    vAlpha = alpha;
    gl_PointSize = size * uSize * uPointScale / -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;
const fs = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float r2 = dot(c, c) * 4.0;
    if (r2 > 1.0 || vAlpha <= 0.0) discard;
    gl_FragColor = vec4(vColor * vAlpha * (exp(-r2 * 6.0) * 2.4 + 0.2), 1.0);
  }
`;

export class Fireworks {
  constructor(stage, { slots = 28, perBurst = 220 } = {}) {
    this.slots = slots;
    this.per = perBurst;
    this.rand = rng(4242);
    const n = slots * perBurst;
    this.n = n;
    const geo = new THREE.BufferGeometry();
    const attr = (name, size) => {
      const a = new THREE.BufferAttribute(new Float32Array(n * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, a);
      return a;
    };
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this.a = {
      launch: attr("aLaunch", 3),
      burst: attr("aBurst", 3),
      vel: attr("aVel", 3),
      info: attr("aInfo", 4),
      color: attr("aColor", 3),
    };
    // all slots start "expired"
    for (let i = 0; i < n; i++) this.a.info.setXYZW(i, -1000, 0, 0, 1);
    this.uniforms = { uTime: { value: 0 }, uPointScale: stage.shared.uPointScale, uSize: { value: 1 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: vs,
      fragmentShader: fs,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    stage.scene.add(this.points);
    this.camera = stage.camera;
    this.next = 0;
    this.time = 0;
    this.heartSampler = shapeSampler("heart", 77);
    this._c1 = new THREE.Color();
    this._c2 = new THREE.Color();
    this.onBurst = null; // (delaySeconds, strength) → used for sound effects
  }

  /** A point in the sky behind the tree as seen from the current camera (the camera orbits). */
  _skyPoint(across, y, behind) {
    const c = this.camera.position;
    const len = Math.hypot(c.x, c.z) || 1;
    const fx = -c.x / len, fz = -c.z / len; // horizontal view direction toward the tree
    return { x: fx * behind - fz * across, y, z: fz * behind + fx * across };
  }

  /**
   * Launch one firework. opts: { at: Vector3-like burst point, shape: "sphere"|"ring"|"heart"|"willow", rise, scale }
   */
  spawn(opts = {}) {
    const r = this.rand;
    const slot = this.next;
    this.next = (this.next + 1) % this.slots;
    const start = this.time + (opts.delay || 0);
    const side = r() < 0.5 ? -1 : 1;
    const burst = opts.at || this._skyPoint(side * (10 + r() * 24), 23 + r() * 13, 18 + r() * 28);
    const launch = { x: burst.x + (r() - 0.5) * 6, y: -2, z: burst.z + (r() - 0.5) * 6 };
    const rise = opts.rise ?? 1.1 + r() * 0.5;
    const shapes = ["sphere", "sphere", "ring", "willow", "glitter"];
    const shape = opts.shape || shapes[Math.floor(r() * shapes.length)];
    const pal = PALETTES[Math.floor(r() * PALETTES.length)];
    this._c1.set(pal[0]);
    this._c2.set(pal[1]);
    const life = shape === "willow" ? 2.8 : 1.6 + r() * 0.6;
    const speed = (opts.scale || 1) * (shape === "willow" ? 9 : 14 + r() * 6);
    const ringAxis = new THREE.Vector3(r() - 0.5, 1, r() - 0.5).normalize();
    const tmp = new THREE.Vector3();
    const h = { x: 0, y: 0, z: 0 };
    const base = slot * this.per;
    const rockets = 14;
    for (let i = 0; i < this.per; i++) {
      const k = base + i;
      this.a.launch.setXYZ(k, launch.x, launch.y, launch.z);
      this.a.burst.setXYZ(k, burst.x, burst.y, burst.z);
      if (i < rockets) {
        this.a.vel.setXYZ(k, i * 0.008, 0, 0);
        this.a.info.setXYZW(k, start, rise, 0.01, 0);
        this.a.color.setXYZ(k, 1, 0.8, 0.5);
        continue;
      }
      // direction for the shape
      if (shape === "ring") {
        const ang = r() * Math.PI * 2;
        tmp.set(Math.cos(ang), 0, Math.sin(ang)).applyAxisAngle(new THREE.Vector3(1, 0, 0), Math.acos(ringAxis.y)).multiplyScalar(speed * (0.95 + r() * 0.1));
      } else if (shape === "heart") {
        this.heartSampler(h, "outline");
        tmp.set(h.x, h.y - 13, h.z * 0.2).multiplyScalar(speed / 11);
      } else {
        const th = r() * Math.PI * 2;
        const ph = Math.acos(2 * r() - 1);
        const s = speed * (shape === "willow" ? 0.6 + r() * 0.4 : Math.cbrt(0.3 + r() * 0.7));
        tmp.set(Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th)).multiplyScalar(s);
      }
      this.a.vel.setXYZ(k, tmp.x, tmp.y, tmp.z);
      const kind = shape === "glitter" || r() < 0.15 ? 2 : 1;
      this.a.info.setXYZW(k, start, rise, life * (0.8 + r() * 0.4), kind);
      const mix = r();
      this.a.color.setXYZ(k, this._c1.r + (this._c2.r - this._c1.r) * mix, this._c1.g + (this._c2.g - this._c1.g) * mix, this._c1.b + (this._c2.b - this._c1.b) * mix);
    }
    for (const a of Object.values(this.a)) {
      a.clearUpdateRanges?.();
      if (a.addUpdateRange) a.addUpdateRange(base * a.itemSize, this.per * a.itemSize);
      a.needsUpdate = true;
    }
    this.onBurst?.((opts.delay || 0) + rise, shape === "willow" ? 0.6 : 1);
  }

  update(dt) {
    this.time += dt;
    this.uniforms.uTime.value = this.time;
  }
}
