// Sky dome: themed gradient, procedural twinkling stars and animated aurora curtains.
import * as THREE from "three";
import { damp } from "../core/anim.js";

// top / horizon / bottom colours + aurora strength per background theme
export const SKY_THEMES = {
  emerald: { top: "#020b0a", horizon: "#0b3a2f", bottom: "#010403", aurora: 0.35, stars: 0.8, fog: "#061a16" },
  midnight: { top: "#01030b", horizon: "#0c1d44", bottom: "#010208", aurora: 0.18, stars: 1.0, fog: "#08132b" },
  aurora: { top: "#010612", horizon: "#082a35", bottom: "#010307", aurora: 1.0, stars: 1.0, fog: "#06202a" },
  classic: { top: "#000000", horizon: "#0f2e2e", bottom: "#000000", aurora: 0.0, stars: 0.6, fog: "#071a1a" },
};
// Festival mode: deep night sky with strong aurora.
const FESTIVAL = { top: "#00020c", horizon: "#0d2256", bottom: "#010209", aurora: 1.35, stars: 1.4, fog: "#0a1636" };

const vertexShader = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww; // always on the far plane
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uTop, uHorizon, uBottom;
  uniform float uAurora, uStars, uTime, uAudio, uBrightness;
  varying vec3 vDir;

  float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash2(i), hash2(i + vec2(1, 0)), u.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }

  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 col = h > 0.0 ? mix(uHorizon, uTop, pow(smoothstep(0.0, 0.85, h), 0.7)) : mix(uHorizon, uBottom, smoothstep(0.0, 0.35, -h));
    // soft glow behind the tree near the horizon
    col += uHorizon * 0.6 * exp(-pow(h * 6.0, 2.0)) * (0.6 + 0.4 * smoothstep(-0.2, 1.0, d.z * -1.0 + 0.5));

    // stars: one candidate per cell on a 3D grid of directions
    if (uStars > 0.0 && h > -0.05) {
      vec3 cell = floor(d * 160.0);
      float r = hash(cell);
      if (r > 0.985) {
        vec3 center = (cell + 0.5 + (vec3(hash(cell + 1.7), hash(cell + 3.1), hash(cell + 5.3)) - 0.5) * 0.6) / 160.0;
        float dist = length(d - normalize(center)) * 160.0;
        float tw = 0.55 + 0.45 * sin(uTime * (1.0 + r * 4.0) + r * 60.0);
        float s = smoothstep(0.55, 0.0, dist) * tw * (r - 0.985) / 0.015;
        col += vec3(0.85, 0.9, 1.0) * s * uStars * smoothstep(-0.05, 0.25, h) * 1.6;
      }
    }

    // aurora curtains
    if (uAurora > 0.0 && h > 0.0) {
      float az = atan(d.x, d.z);
      // sample noise on the unit circle of azimuths: seamless all the way round
      vec2 ring = d.xz / max(length(d.xz), 1e-4);
      float t = uTime * 0.035;
      float band = 0.0;
      vec3 acol = vec3(0.0);
      for (int i = 0; i < 3; i++) {
        float fi = float(i);
        float base = 0.22 + fi * 0.09 + 0.06 * sin(az * 2.0 + t * 3.0 + fi * 2.1);
        float curve = base + 0.05 * fbm(ring * 2.0 + vec2(fi * 7.0, t * 2.0));
        float dy = h - curve;
        float curtain = smoothstep(-0.02, 0.0, dy) * exp(-max(dy, 0.0) * (9.0 - fi * 2.0));
        float rays = pow(fbm(ring * (14.0 + fi * 5.0) + vec2(t * 6.0, t + fi * 3.0)), 1.6) * 1.8;
        float mask = smoothstep(0.15, 0.75, fbm(ring * 0.9 + vec2(fi * 3.0 - t * 1.5, fi)));
        float a = curtain * rays * mask;
        vec3 c1 = mix(vec3(0.1, 1.0, 0.55), vec3(0.2, 0.75, 1.0), fi * 0.5);
        vec3 c2 = vec3(0.65, 0.25, 0.95);
        acol += mix(c1, c2, smoothstep(0.0, 0.18, dy)) * a;
        band += a;
      }
      col += acol * uAurora * (0.55 + uAudio * 0.6) * smoothstep(0.0, 0.12, h);
    }
    gl_FragColor = vec4(col * uBrightness, 1.0);
  }
`;

export class Sky {
  constructor(scene) {
    this.uniforms = {
      uTop: { value: new THREE.Color() },
      uHorizon: { value: new THREE.Color() },
      uBottom: { value: new THREE.Color() },
      uAurora: { value: 0 },
      uStars: { value: 1 },
      uTime: { value: 0 },
      uAudio: { value: 0 },
      uBrightness: { value: 1 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader,
      fragmentShader,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(500, 48, 24), mat);
    this.mesh.renderOrder = -10;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.scene = scene;
    this.theme = "emerald";
    this.festival = 0;
    this._target = { top: new THREE.Color(), horizon: new THREE.Color(), bottom: new THREE.Color(), fog: new THREE.Color() };
    this._tmp = new THREE.Color();
    this._initialised = false;
  }

  setTheme(name) {
    this.theme = SKY_THEMES[name] ? name : "emerald";
  }

  update(dt, { time, festival, audio = 0, auroraBoost = 0 }) {
    const a = SKY_THEMES[this.theme];
    const b = FESTIVAL;
    const t = this._target;
    t.top.set(a.top).lerp(this._tmp.set(b.top), festival);
    t.horizon.set(a.horizon).lerp(this._tmp.set(b.horizon), festival);
    t.bottom.set(a.bottom).lerp(this._tmp.set(b.bottom), festival);
    t.fog.set(a.fog).lerp(this._tmp.set(b.fog), festival);
    const k = this._initialised ? 1 - Math.exp(-2.5 * dt) : 1;
    this._initialised = true;
    const u = this.uniforms;
    u.uTop.value.lerp(t.top, k);
    u.uHorizon.value.lerp(t.horizon, k);
    u.uBottom.value.lerp(t.bottom, k);
    if (this.scene.fog) this.scene.fog.color.lerp(t.fog, k);
    u.uAurora.value = damp(u.uAurora.value, a.aurora + (b.aurora - a.aurora) * festival + auroraBoost, 2.5, dt);
    u.uStars.value = damp(u.uStars.value, a.stars + (b.stars - a.stars) * festival, 2.5, dt);
    u.uTime.value = time;
    u.uAudio.value = audio;
  }
}
