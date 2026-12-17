// Memory gallery in 3D: photos in gold frames with a glass sheen that orbit
// the tree, spread out on "scatter", fly to the camera on "focus".
import * as THREE from "three";
import { damp, clamp } from "../core/anim.js";
import { glowTexture } from "./textures.js";
import { assetUrl } from "../core/settings.js";

const MAX_TEX = 1024;

const glassVS = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const glassFS = /* glsl */ `
  uniform float uTime, uPhase, uHover;
  varying vec2 vUv;
  void main() {
    float diag = vUv.x * 0.8 + vUv.y;
    float band = fract(uTime * 0.12 + uPhase);
    float sheen = smoothstep(0.09, 0.0, abs(diag - band * 2.6 + 0.4)) * 0.28;
    float edge = max(smoothstep(0.06, 0.0, min(vUv.x, 1.0 - vUv.x)), smoothstep(0.06, 0.0, min(vUv.y, 1.0 - vUv.y)));
    float top = smoothstep(0.55, 1.0, vUv.y) * 0.05;
    vec3 c = vec3(1.0, 0.95, 0.85) * (sheen + edge * 0.12 + top) * (1.0 + uHover * 1.5);
    gl_FragColor = vec4(c, 1.0);
  }
`;

function roundedRect(w, h, r) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2 + r, -h / 2);
  s.lineTo(w / 2 - r, -h / 2);
  s.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
  s.lineTo(w / 2, h / 2 - r);
  s.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
  s.lineTo(-w / 2 + r, h / 2);
  s.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
  s.lineTo(-w / 2, -h / 2 + r);
  s.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  return s;
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Không đọc được ảnh " + url));
    img.src = url;
  });
}

async function imageTexture(url) {
  const img = await loadImage(url);
  const scale = Math.min(1, MAX_TEX / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.naturalWidth * scale));
  c.height = Math.max(1, Math.round(img.naturalHeight * scale));
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, aspect: c.width / c.height };
}

let gifLib = null;
async function gifTexture(url) {
  gifLib ||= await import("gifuct-js");
  const buf = await (await fetch(url)).arrayBuffer();
  const gif = gifLib.parseGIF(buf);
  const frames = gifLib.decompressFrames(gif, true);
  if (!frames.length) throw new Error("GIF rỗng");
  const w = gif.lsd.width,
    h = gif.lsd.height;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  const patch = document.createElement("canvas");
  const pctx = patch.getContext("2d");
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  let index = -1;
  let wait = 0;
  let prev = null;
  const step = () => {
    if (prev && prev.disposalType === 2) ctx.clearRect(prev.dims.left, prev.dims.top, prev.dims.width, prev.dims.height);
    index = (index + 1) % frames.length;
    if (index === 0) ctx.clearRect(0, 0, w, h);
    const f = frames[index];
    patch.width = f.dims.width;
    patch.height = f.dims.height;
    pctx.putImageData(new ImageData(new Uint8ClampedArray(f.patch), f.dims.width, f.dims.height), 0, 0);
    ctx.drawImage(patch, f.dims.left, f.dims.top);
    tex.needsUpdate = true;
    prev = f;
    wait = Math.max(0.02, (f.delay || 100) / 1000);
  };
  step();
  // advance(dt) is driven by the main loop (no extra requestAnimationFrame loops)
  tex.userData.advance = (dt) => {
    wait -= dt;
    if (wait <= 0) step();
  };
  return { tex, aspect: w / h };
}

export class Gallery3D {
  constructor(stage) {
    this.stage = stage;
    this.group = new THREE.Group();
    stage.scene.add(this.group);
    this.frames = []; // { url, group, photo, glassU, glow, aspect, tex, pos }
    this.focusIndex = -1;
    this.hoverIndex = -1;
    this.raycaster = new THREE.Raycaster();
    this._v = new THREE.Vector3();
    this._w = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._m = new THREE.Matrix4();
    this.frameMat = new THREE.MeshStandardMaterial({ color: "#d9b45a", metalness: 1, roughness: 0.28, envMapIntensity: 1.4 });
    this.backMat = new THREE.MeshStandardMaterial({ color: "#0b1a2e", roughness: 0.6, metalness: 0.2 });
    this.loading = 0;
    this._gen = 0;
  }

  get urls() {
    return this.frames.map((f) => f.url);
  }

  /** Sync with the list of photo paths (adds, removes, reorders). */
  async setPhotos(paths) {
    const gen = ++this._gen;
    const urls = paths.map(assetUrl);
    // remove frames that are gone
    for (const f of [...this.frames]) if (!urls.includes(f.url)) this._remove(f);
    // order existing frames
    const map = new Map(this.frames.map((f) => [f.url, f]));
    this.frames = urls.map((u) => map.get(u)).filter(Boolean);
    if (this.focusIndex >= this.frames.length) this.focusIndex = -1;
    // lazy-load new ones one at a time (keeps the main thread smooth)
    for (const url of urls) {
      if (gen !== this._gen) return;
      if (map.has(url)) continue;
      this.loading++;
      try {
        const isGif = /\.gif$/i.test(decodeURIComponent(url));
        const { tex, aspect } = isGif ? await gifTexture(url) : await imageTexture(url);
        if (gen !== this._gen || !urls.includes(url)) {
          tex.dispose();
          continue;
        }
        const f = this._build(url, tex, aspect);
        const order = urls.indexOf(url);
        this.frames.push(f);
        this.frames.sort((a, b) => urls.indexOf(a.url) - urls.indexOf(b.url));
        f.born = 0;
        void order;
      } catch (err) {
        console.warn("[gallery] skip photo", url, err);
      } finally {
        this.loading--;
      }
    }
  }

  _build(url, tex, aspect) {
    const maxW = 2.6,
      maxH = 2.6;
    let w = maxW,
      h = maxW / aspect;
    if (h > maxH) {
      h = maxH;
      w = maxH * aspect;
    }
    const g = new THREE.Group();
    const border = 0.16;
    const photo = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, color: new THREE.Color(0.86, 0.86, 0.86), transparent: true })
    );
    photo.position.z = 0.03;
    const outer = roundedRect(w + border * 2, h + border * 2, 0.14);
    outer.holes.push(roundedRect(w, h, 0.04));
    const frameGeo = new THREE.ExtrudeGeometry(outer, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2, curveSegments: 6 });
    const frame = new THREE.Mesh(frameGeo, this.frameMat);
    frame.position.z = -0.02;
    const back = new THREE.Mesh(new THREE.ShapeGeometry(roundedRect(w + border * 2, h + border * 2, 0.14)), this.backMat);
    back.position.z = -0.03;
    back.rotation.y = Math.PI;
    const glassU = { uTime: this.stage.shared.uTime, uPhase: { value: Math.random() }, uHover: { value: 0 } };
    const glass = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.ShaderMaterial({ uniforms: glassU, vertexShader: glassVS, fragmentShader: glassFS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    glass.position.z = 0.06;
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowTexture(), color: "#ffd89a", transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    glow.scale.set(w * 2.4, h * 2.4, 1);
    glow.position.z = -0.25;
    g.add(glow, back, frame, photo, glass);
    g.scale.setScalar(0.001);
    this.group.add(g);
    return { url, group: g, photo, glassU, glow, aspect, tex, pos: new THREE.Vector3(), scale: 0.001, hit: photo };
  }

  _remove(f) {
    this.group.remove(f.group);
    f.tex.userData.advance = null;
    f.tex.dispose();
    f.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material && o.material !== this.frameMat && o.material !== this.backMat) o.material.dispose();
    });
    this.frames = this.frames.filter((x) => x !== f);
  }

  /** Index of the photo under a normalised device coordinate, or -1. */
  pick(ndc) {
    if (!this.frames.length) return -1;
    this.raycaster.setFromCamera(ndc, this.stage.camera);
    const hits = this.raycaster.intersectObjects(
      this.frames.filter((f) => f.group.visible && f.scale > 0.2).map((f) => f.hit),
      false
    );
    if (!hits.length) return -1;
    return this.frames.findIndex((f) => f.hit === hits[0].object);
  }

  /** Photo closest to a screen point (used by the pinch gesture). */
  nearest(ndc) {
    let best = -1,
      bestD = Infinity;
    this.frames.forEach((f, i) => {
      this._v.copy(f.pos).project(this.stage.camera);
      if (this._v.z > 1) return;
      const d = Math.hypot(this._v.x - ndc.x, this._v.y - ndc.y);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return best;
  }

  update(dt, time, { scatter, finale, assemble, orbitSpeed = 1 }) {
    const cam = this.stage.camera;
    const N = this.frames.length;
    const visible = (1 - finale) * clamp(assemble * 1.5 - 0.5);
    for (let i = 0; i < N; i++) {
      const f = this.frames[i];
      f.tex.userData.advance?.(dt);
      const focused = i === this.focusIndex;
      const golden = 2.39996;
      const a = i * golden + time * 0.06 * orbitSpeed;
      const u = N > 1 ? i / (N - 1) : 0.5;
      const y = 5 + u * 15 + Math.sin(time * 0.7 + i) * 0.35;
      const r = 14.5 + (i % 3) * 1.6 + scatter * 9 + Math.sin(time * 0.4 + i * 2) * 0.4;
      const target = this._v.set(Math.cos(a) * r, y + scatter * (i % 2 ? 4 : -2), Math.sin(a) * r);
      let s = (1 + scatter * 0.7) * visible;
      if (focused) {
        // fly in front of the camera
        cam.getWorldDirection(this._w);
        target.copy(cam.position).addScaledVector(this._w, 13);
        s = 2.3;
      } else if (this.focusIndex >= 0) s *= 0.75;
      const k = focused ? 7 : 3;
      f.pos.lerp(target, 1 - Math.exp(-k * dt));
      f.scale = damp(f.scale, s, focused ? 7 : 4, dt);
      f.group.position.copy(f.pos);
      f.group.scale.setScalar(Math.max(0.001, f.scale));
      f.group.visible = f.scale > 0.01;
      // face the camera, with a gentle sway
      f.group.lookAt(cam.position);
      if (!focused) f.group.rotateZ(Math.sin(time * 0.6 + i * 1.7) * 0.06);
      const hover = i === this.hoverIndex || focused ? 1 : 0;
      f.glassU.uHover.value = damp(f.glassU.uHover.value, hover, 8, dt);
      f.glow.material.opacity = 0.25 + f.glassU.uHover.value * 0.35;
      f.photo.material.opacity = this.focusIndex >= 0 && !focused ? 0.55 : 1;
    }
  }

  dispose() {
    for (const f of [...this.frames]) this._remove(f);
    this.frameMat.dispose();
    this.backMat.dispose();
  }
}
