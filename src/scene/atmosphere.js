// Atmospheric particles: falling snow, golden Christmas dust, sparkling stars,
// magical light trails orbiting the tree, and soft volumetric light beams.
// Everything is GPU-animated (one draw call per system, no per-frame CPU loops).
import * as THREE from "three";
import { rng, damp } from "../core/anim.js";
import { snowflakeTexture, sparkleTexture, beamTexture, glowTexture } from "./textures.js";
import { silhouetteRadius, TREE } from "./tree-shape.js";

export const SNOW_LEVELS = { off: 0, light: 0.3, normal: 0.62, blizzard: 1 };

const snowVS = /* glsl */ `
  uniform float uTime, uPointScale, uFall, uWindX, uSize;
  attribute vec4 aData; // size, speed, wobble, rnd
  varying float vAlpha;
  void main() {
    vec3 p = position;
    float H = 72.0;
    p.y = mod(p.y - uFall * aData.y, H) - 4.0;
    p.x += sin(uTime * 0.6 + aData.z) * 0.8 + uWindX * (p.y / H) * 6.0;
    p.z += cos(uTime * 0.45 + aData.z * 1.3) * 0.8;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float px = aData.x * uSize * uPointScale / -mv.z;
    gl_PointSize = min(px, 48.0);
    vAlpha = smoothstep(-4.0, 4.0, p.y) * smoothstep(H - 4.0, H - 14.0, p.y) * smoothstep(1.5, 10.0, -mv.z) * clamp(px / 1.5, 0.25, 1.0);
    gl_Position = projectionMatrix * mv;
  }
`;
const snowFS = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uOpacity;
  varying float vAlpha;
  void main() {
    float a = texture2D(uMap, gl_PointCoord).a * vAlpha * uOpacity;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vec3(0.92, 0.96, 1.0) * a, a);
  }
`;

const dustVS = /* glsl */ `
  uniform float uTime, uPointScale, uSize, uAudio, uScatter;
  attribute vec4 aData; // rnd, speed, phase, size
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vec3 p = position;
    float t = uTime * aData.y;
    p += vec3(sin(t + aData.z), sin(t * 0.7 + aData.z * 2.0) * 0.6, cos(t * 0.9 + aData.z)) * (1.2 + uScatter * 3.0);
    p.y += mod(uTime * 0.25 * aData.y, 4.0) - 2.0;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float tw = 0.4 + 0.6 * pow(abs(sin(uTime * (0.8 + aData.x * 2.5) + aData.z * 10.0)), 3.0);
    vAlpha = tw * (0.6 + uAudio * 0.8);
    vColor = mix(vec3(1.0, 0.78, 0.38), vec3(1.0, 0.95, 0.8), aData.x);
    gl_PointSize = aData.w * uSize * uPointScale / -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;
const spriteFS = /* glsl */ `
  uniform sampler2D uMap;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vec4 t = texture2D(uMap, gl_PointCoord);
    float a = t.a * vAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor * a * 1.8, 1.0);
  }
`;

const sparkleVS = /* glsl */ `
  uniform float uTime, uPointScale, uSize, uBeat, uRate;
  attribute vec4 aData; // rnd, freq, phase, size
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float f = sin(uTime * aData.y * uRate + aData.z);
    float flash = pow(max(f, 0.0), 24.0) + uBeat * step(0.82, aData.x) * 0.6;
    vAlpha = flash;
    vColor = mix(vec3(1.0, 0.86, 0.55), vec3(0.85, 0.95, 1.0), step(0.6, aData.x));
    gl_PointSize = aData.w * uSize * (0.5 + flash * 0.7) * uPointScale / -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const trailVS = /* glsl */ `
  uniform float uTime, uPointScale, uClock, uActive, uSize, uRadius;
  attribute vec4 aData; // trail index, point index (0 = head), phase, speed
  attribute vec3 aOrbit; // base radius, height, vertical amplitude
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    float tail = aData.y;
    float tau = uClock * aData.w - tail * 0.022;
    float ang = tau + aData.z;
    float r = aOrbit.x * uRadius + sin(tau * 0.63 + aData.z * 3.0) * 2.2;
    float y = aOrbit.y + sin(tau * 0.41 + aData.z * 5.0) * aOrbit.z;
    vec3 p = vec3(cos(ang) * r, y, sin(ang) * r);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float on = step(aData.x, uActive - 0.5);
    float fade = pow(1.0 - tail / 48.0, 1.6);
    vAlpha = fade * on;
    vColor = mix(vec3(1.0, 0.72, 0.3), vec3(1.0, 0.97, 0.9), fade * fade);
    gl_PointSize = on * uSize * (0.35 + fade * 0.9) * uPointScale / -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

function points(geo, uniforms, vs, fs, opts = {}) {
  const m = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: vs,
    fragmentShader: fs,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    ...opts,
  });
  const p = new THREE.Points(geo, m);
  p.frustumCulled = false;
  return p;
}

export class Atmosphere {
  constructor(stage, { budget }) {
    const shared = stage.shared;
    this.group = new THREE.Group();
    stage.scene.add(this.group);
    const rand = rng(31);

    // ---- snow ----
    const sn = budget.snow;
    const sp = new Float32Array(sn * 3);
    const sd = new Float32Array(sn * 4);
    for (let i = 0; i < sn; i++) {
      sp.set([(rand() - 0.5) * 120, rand() * 72, (rand() - 0.5) * 120], i * 3);
      sd.set([0.6 + Math.pow(rand(), 3) * 2.2, 0.6 + rand() * 0.9, rand() * 6.28, rand()], i * 4);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.BufferAttribute(sp, 3));
    sg.setAttribute("aData", new THREE.BufferAttribute(sd, 4));
    this.snowUniforms = {
      uTime: shared.uTime,
      uPointScale: shared.uPointScale,
      uFall: { value: 0 },
      uWindX: { value: 0 },
      uSize: { value: 0.17 },
      uOpacity: { value: 0.8 },
      uMap: { value: snowflakeTexture() },
    };
    this.snow = points(sg, this.snowUniforms, snowVS, snowFS, {
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.group.add(this.snow);
    this.snowBudget = sn;
    this.snowLevel = SNOW_LEVELS.normal;
    this._snowShown = SNOW_LEVELS.normal;

    // ---- golden dust ----
    const dn = budget.dust;
    const dp = new Float32Array(dn * 3);
    const dd = new Float32Array(dn * 4);
    for (let i = 0; i < dn; i++) {
      const r = 4 + Math.pow(rand(), 0.8) * 26;
      const a = rand() * Math.PI * 2;
      dp.set([Math.cos(a) * r, rand() * 32, Math.sin(a) * r], i * 3);
      dd.set([rand(), 0.2 + rand() * 0.6, rand() * 6.28, 0.12 + rand() * 0.22], i * 4);
    }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute("position", new THREE.BufferAttribute(dp, 3));
    dg.setAttribute("aData", new THREE.BufferAttribute(dd, 4));
    this.dustUniforms = { uTime: shared.uTime, uPointScale: shared.uPointScale, uSize: { value: 1 }, uAudio: { value: 0 }, uScatter: { value: 0 }, uMap: { value: glowTexture() } };
    this.dust = points(dg, this.dustUniforms, dustVS, spriteFS);
    this.group.add(this.dust);
    this.dustBudget = dn;

    // ---- sparkling stars around the tree ----
    const kn = budget.sparkles;
    const kp = new Float32Array(kn * 3);
    const kd = new Float32Array(kn * 4);
    for (let i = 0; i < kn; i++) {
      const y = TREE.yBase + rand() * TREE.height;
      const r = silhouetteRadius(y) * (0.85 + rand() * 0.5) + rand() * 2.5;
      const a = rand() * Math.PI * 2;
      kp.set([Math.cos(a) * r, y + (rand() - 0.5), Math.sin(a) * r], i * 3);
      kd.set([rand(), 0.4 + rand() * 1.2, rand() * 6.28, 0.45 + rand() * 0.8], i * 4);
    }
    const kg = new THREE.BufferGeometry();
    kg.setAttribute("position", new THREE.BufferAttribute(kp, 3));
    kg.setAttribute("aData", new THREE.BufferAttribute(kd, 4));
    this.sparkleUniforms = { uTime: shared.uTime, uPointScale: shared.uPointScale, uSize: { value: 1 }, uBeat: { value: 0 }, uRate: { value: 1 }, uMap: { value: sparkleTexture() } };
    this.sparkles = points(kg, this.sparkleUniforms, sparkleVS, spriteFS);
    this.group.add(this.sparkles);

    // ---- magical light trails ----
    const T = budget.trails;
    const P = 48;
    const tp = new Float32Array(T * P * 3);
    const td = new Float32Array(T * P * 4);
    const to = new Float32Array(T * P * 3);
    for (let t = 0; t < T; t++) {
      const phase = rand() * Math.PI * 2;
      const speed = (0.35 + rand() * 0.45) * (rand() < 0.5 ? -1 : 1);
      const base = 12 + rand() * 7;
      const h = 4 + rand() * 20;
      const amp = 2 + rand() * 6;
      for (let i = 0; i < P; i++) {
        const k = t * P + i;
        td.set([t, i, phase, speed], k * 4);
        to.set([base, h, amp], k * 3);
      }
    }
    const tg = new THREE.BufferGeometry();
    tg.setAttribute("position", new THREE.BufferAttribute(tp, 3));
    tg.setAttribute("aData", new THREE.BufferAttribute(td, 4));
    tg.setAttribute("aOrbit", new THREE.BufferAttribute(to, 3));
    this.trailUniforms = {
      uTime: shared.uTime,
      uPointScale: shared.uPointScale,
      uClock: { value: 0 },
      uActive: { value: Math.ceil(T * 0.5) },
      uSize: { value: 0.55 },
      uRadius: { value: 1 },
      uMap: { value: glowTexture() },
    };
    this.trails = points(tg, this.trailUniforms, trailVS, spriteFS);
    this.group.add(this.trails);
    this.trailCount = T;
    this._clock = 0;

    // ---- volumetric light beams + haze ----
    this.beams = new THREE.Group();
    const beamMat = new THREE.MeshBasicMaterial({
      map: beamTexture(),
      color: "#ffe2b0",
      transparent: true,
      opacity: 0.03,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(10 + i * 3, 70), beamMat);
      m.position.y = 58;
      m.rotation.y = (i / 4) * Math.PI;
      m.rotation.z = (i % 2 ? 1 : -1) * 0.12;
      this.beams.add(m);
    }
    this.beamMat = beamMat;
    this.group.add(this.beams);
    const haze = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: "#3d8f6a", transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    haze.scale.set(70, 55, 1);
    haze.position.set(0, 13, -12);
    this.haze = haze;
    this.group.add(haze);
  }

  setSnow(mode) {
    this.snowLevel = SNOW_LEVELS[mode] ?? SNOW_LEVELS.normal;
  }

  setDensity(fraction) {
    this.dust.geometry.setDrawRange(0, Math.floor(this.dustBudget * fraction));
    this.densityFraction = fraction;
  }

  update(dt, time, { festival, finale, scatter, audio, beat, speed, intro }) {
    // snow amount: setting × festival (denser) × finale (slow, gentle)
    const want = this.snowLevel > 0 ? Math.min(1, this.snowLevel * (1 + festival * 0.6) * (1 - finale * 0.35)) : 0;
    this._snowShown = damp(this._snowShown, want, 1.5, dt);
    this.snow.geometry.setDrawRange(0, Math.floor(this.snowBudget * this._snowShown * (this.densityFraction ?? 1)));
    this.snow.visible = this._snowShown > 0.005;
    const fallSpeed = (2.2 + this.snowLevel * 1.5 + festival * 1.2) * (1 - finale * 0.65) * speed;
    this.snowUniforms.uFall.value += dt * fallSpeed;
    this.snowUniforms.uWindX.value = Math.sin(time * 0.13) * (0.6 + this.snowLevel) * (1 + festival);

    this.dustUniforms.uAudio.value = audio;
    this.dustUniforms.uScatter.value = scatter;
    this.dustUniforms.uSize.value = 1 + festival * 0.3;
    this.sparkleUniforms.uBeat.value = beat;
    this.sparkleUniforms.uRate.value = 1 + festival * 0.8;
    this.sparkleUniforms.uSize.value = 1 + audio * 0.6;

    this._clock += dt * (1 + festival * 0.9 + audio * 0.8) * speed;
    this.trailUniforms.uClock.value = this._clock;
    const activeFrac = 0.4 + festival * 0.6 + intro * 0.3 + scatter * 0.3;
    this.trailUniforms.uActive.value = Math.min(this.trailCount, Math.ceil(this.trailCount * activeFrac));
    this.trailUniforms.uRadius.value = 1 + scatter * 0.6 - finale * 0.15;

    this.beams.rotation.y += dt * 0.03;
    this.beamMat.opacity = (0.028 + festival * 0.03 + audio * 0.03) * (1 - finale * 0.5);
    this.haze.material.color.set(festival > 0.5 ? "#2c4fa8" : "#3d8f6a");
    this.haze.material.opacity = 0.11 + festival * 0.02 + audio * 0.05;
  }
}
