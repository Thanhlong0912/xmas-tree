// Finale easter egg kept from the original project: pointing one finger
// (or pressing N) turns glowing particles into the picture assets/nick.png.
import * as THREE from "three";
import { shapeSampler } from "./tree-shape.js";
import { rng } from "../core/anim.js";

export const MORPH_IMAGE = "./assets/nick.png";

const vs = /* glsl */ `
  uniform float uMorph, uPointScale, uTime, uOpacity;
  attribute vec3 aStart, aColor;
  attribute float aRnd;
  varying vec3 vColor;
  varying float vA;
  void main() {
    float m = smoothstep(0.0, 1.0, clamp(uMorph * 1.5 - aRnd * 0.5, 0.0, 1.0));
    vec3 p = mix(aStart, position, m);
    p.z += sin(m * 3.14159) * (aRnd - 0.5) * 8.0;
    p += vec3(sin(uTime + aRnd * 40.0), cos(uTime * 0.8 + aRnd * 30.0), 0.0) * 0.03;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vColor = mix(vec3(1.0, 0.8, 0.45) * 1.6, aColor, m);
    vA = uOpacity;
    gl_PointSize = (0.34 + aRnd * 0.12) * uPointScale / -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;
const fs = /* glsl */ `
  varying vec3 vColor;
  varying float vA;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float r = length(c);
    if (r > 0.5) discard;
    gl_FragColor = vec4(vColor, (1.0 - smoothstep(0.25, 0.5, r)) * vA);
  }
`;

export class ImageMorph {
  constructor(stage, { mobile }) {
    this.stage = stage;
    this.mobile = mobile;
    this.points = null;
    this.state = "idle";
    this.progress = 0;
    this.active = false;
  }

  async build() {
    if (this.state !== "idle") return;
    this.state = "loading";
    try {
      const img = await new Promise((res, rej) => {
        const i = new Image();
        i.onload = () => res(i);
        i.onerror = rej;
        i.src = MORPH_IMAGE;
      });
      const maxW = this.mobile ? 220 : 340;
      const sc = Math.min(1, maxW / img.width);
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.floor(img.width * sc));
      c.height = Math.max(1, Math.floor(img.height * sc));
      const ctx = c.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, c.width, c.height);
      const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
      const targetH = 22;
      const targetW = targetH * (width / height);
      const pos = [],
        start = [],
        col = [],
        rnd = [];
      const sample = shapeSampler("heart", 5);
      const q = { x: 0, y: 0, z: 0 };
      const rand = rng(9);
      for (let y = 0; y < height; y += 2) {
        for (let x = 0; x < width; x += 2) {
          const i = (y * width + x) * 4;
          if (data[i + 3] < 50) continue;
          pos.push((x / width - 0.5) * targetW, -(y / height - 0.5) * targetH + 13, -2 + (rand() - 0.5) * 0.3);
          sample(q, "volume");
          start.push(q.x, q.y, q.z);
          col.push(Math.pow(data[i] / 255, 2.2), Math.pow(data[i + 1] / 255, 2.2), Math.pow(data[i + 2] / 255, 2.2));
          rnd.push(rand());
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute("aStart", new THREE.Float32BufferAttribute(start, 3));
      geo.setAttribute("aColor", new THREE.Float32BufferAttribute(col, 3));
      geo.setAttribute("aRnd", new THREE.Float32BufferAttribute(rnd, 1));
      this.uniforms = { uMorph: { value: 0 }, uOpacity: { value: 0 }, uPointScale: this.stage.shared.uPointScale, uTime: this.stage.shared.uTime };
      this.points = new THREE.Points(geo, new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: vs, fragmentShader: fs, transparent: true, depthWrite: false }));
      this.points.frustumCulled = false;
      this.points.visible = false;
      this.stage.scene.add(this.points);
      this.state = "ready";
    } catch (err) {
      console.warn("[morph] image unavailable", err);
      this.state = "failed";
    }
  }

  async trigger() {
    if (this.active) return;
    await this.build();
    if (!this.points) return;
    this.active = true;
    this.progress = 0;
    this.points.visible = true;
  }

  reset() {
    this.active = false;
    this.progress = 0;
    if (this.points) {
      this.points.visible = false;
      this.uniforms.uMorph.value = 0;
      this.uniforms.uOpacity.value = 0;
    }
  }

  update(dt) {
    if (!this.active || !this.points) return 0;
    this.progress = Math.min(1, this.progress + dt * 0.4);
    this.uniforms.uMorph.value = this.progress;
    this.uniforms.uOpacity.value = Math.min(1, this.progress * 3);
    return this.progress;
  }
}
