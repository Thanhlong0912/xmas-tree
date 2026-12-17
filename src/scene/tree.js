// The Christmas tree: layered particle foliage with snow caps and wind,
// LED garland, golden tinsel, instanced baubles, glowing star topper and trunk.
// All parts share the same transition uniforms:
//   uAssemble (intro particle assembly), uScatter (open palm), uFinale (heart/star).
import * as THREE from "three";
import { rng, damp, clamp, smoothstep } from "../core/anim.js";
import { TREE, tierRadius, branchPoint, silhouetteRadius, shapeSampler, shapeTop } from "./tree-shape.js";
import { glowTexture, raysTexture } from "./textures.js";

export const LIGHT_PALETTES = {
  multicolor: ["#ff3046", "#2bff74", "#3b8bff", "#ffb02e", "#ff4fd8"],
  warm: ["#ffd29a", "#ffbf6b", "#ffe6bf", "#ffc98a", "#ffdcae"],
  gold: ["#ffd36b", "#ffbf40", "#fff0b0", "#ffcb57", "#ffe28a"],
  ice: ["#bfe8ff", "#7fc8ff", "#ffffff", "#9fdcff", "#d8f2ff"],
};

// GLSL shared by every tree part: staggered transitions + swirl.
const TRANSITION_GLSL = /* glsl */ `
  uniform float uTime, uPointScale, uScatter, uAssemble, uFinale, uWind;
  // shrink points that drift close to the lens so they never flood the view
  float nearFade(float z) { return smoothstep(4.0, 20.0, z); }
  vec2 rot2(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
  // returns the animated world position for a particle
  vec3 transition(vec3 tree, vec3 scatter, vec3 finale, float rnd, out float scat, out float fin) {
    vec3 sc = scatter + vec3(sin(uTime * 0.6 + rnd * 20.0), cos(uTime * 0.5 + rnd * 17.0), sin(uTime * 0.7 + rnd * 13.0)) * 1.1;
    scat = smoothstep(0.0, 1.0, clamp(uScatter * 1.35 - rnd * 0.35, 0.0, 1.0));
    vec3 p = mix(tree, sc, scat);
    p.xz = rot2(p.xz, scat * (1.0 - scat) * 2.4 * (0.4 + rnd));
    fin = smoothstep(0.0, 1.0, clamp(uFinale * 1.7 - rnd * 0.7, 0.0, 1.0));
    vec3 fp = finale + vec3(sin(uTime * 0.9 + rnd * 30.0), cos(uTime * 0.8 + rnd * 20.0), sin(uTime * 0.6 + rnd * 9.0)) * 0.07;
    float swirl = fin * (1.0 - fin) * 4.0;
    p = mix(p, fp, fin);
    p.xz = rot2(p.xz, swirl * 2.2 * (0.5 + rnd));
    p.y += swirl * 3.0 * (rnd - 0.3);
    float asmb = smoothstep(0.0, 1.0, clamp(uAssemble * 1.6 - rnd * 0.6, 0.0, 1.0));
    // intro: a swirling cloud of light high above the tree spirals down into place
    vec3 far = vec3(scatter.x * 1.5, 34.0 + scatter.y * 0.5 + rnd * 10.0, scatter.z * 1.5);
    vec3 q = mix(far, p, asmb);
    q.xz = rot2(q.xz, (1.0 - asmb) * 4.0 * (0.6 + rnd));
    return q;
  }
`;

const foliageVS = /* glsl */ `
  ${TRANSITION_GLSL}
  uniform float uSize, uSnowCap, uAudio, uGlow, uFade;
  uniform vec3 uLeaf, uFinA, uFinB, uKeyDir;
  attribute vec3 aScatter, aFinale;
  attribute vec4 aData; // rnd, shade, snow, s (distance along branch)
  varying vec3 vColor;
  varying float vSoft;
  void main() {
    float rnd = aData.x, shade = aData.y, snow = aData.z * uSnowCap, s = aData.w;
    vec3 tree = position;
    float h = clamp(tree.y / 26.0, 0.0, 1.0);
    float sway = sin(uTime * 1.05 + tree.y * 0.22 + rnd * 0.9) * 0.6 + sin(uTime * 2.3 + rnd * 6.28) * 0.2;
    float gust = 0.5 + 0.5 * sin(uTime * 0.37 + tree.y * 0.05);
    tree.x += sway * uWind * s * s * (0.12 + h * 0.2) * (0.6 + gust * 0.6);
    tree.z += sway * uWind * s * s * 0.07;
    tree.y += sin(uTime * 1.7 + length(tree.xz) + rnd * 6.0) * 0.035 * uWind * s;

    float scat, fin;
    vec3 pos = transition(tree, aScatter, aFinale, rnd, scat, fin);
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    float size = uSize * (0.7 + rnd * 0.6) * mix(1.0, 1.35, snow) * mix(1.0, 0.72, fin) * uFade * nearFade(-mv.z);
    gl_PointSize = clamp(size * uPointScale / -mv.z, 0.0, 40.0);
    gl_Position = projectionMatrix * mv;

    // lighting with a radial normal (branches face outwards / upwards)
    vec3 n = normalize(vec3(position.x, 0.55 + snow * 2.0, position.z) + vec3(0.0, 0.001, 0.0));
    float diff = max(dot(n, uKeyDir), 0.0);
    float rim = pow(1.0 - abs(dot(n, normalize(cameraPosition - position))), 2.0);
    vec3 base = uLeaf * shade;
    vec3 col = base * (0.16 + 0.82 * diff) + base * rim * 0.22;
    col += uLeaf * 0.16 * pow(s, 3.0) * diff;
    col = mix(col, vec3(0.62, 0.68, 0.76) * (0.4 + 0.5 * diff), clamp(snow, 0.0, 1.0));
    col += vec3(1.0, 0.62, 0.28) * (0.05 + uGlow * 0.08) * (1.0 - s) * (1.0 + uAudio * 1.5);
    float tw = pow(max(0.0, sin(uTime * (1.5 + rnd * 2.0) + rnd * 80.0)), 30.0) * step(0.94, fract(rnd * 13.7));
    col += vec3(1.0, 0.9, 0.7) * tw * (1.2 + uAudio * 2.0);
    col = mix(col, col * 1.2 + vec3(0.02, 0.05, 0.03), scat);
    vec3 fc = mix(uFinA, uFinB, fract(rnd * 7.31));
    // finale: soft warm body with sparse twinkles, kept below the bloom threshold
    float sparkle = step(0.93, fract(rnd * 91.7)) * (0.6 + 0.6 * sin(uTime * 3.0 + rnd * 50.0));
    col = mix(col, fc * (0.38 + 0.14 * sin(uTime * 2.0 + rnd * 30.0)) + fc * sparkle, fin);
    vColor = col;
    vSoft = max(scat, fin);
  }
`;

const foliageFS = /* glsl */ `
  varying vec3 vColor;
  varying float vSoft;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float r = length(c);
    if (r > 0.5) discard;
    float shade = 1.0 - r * 0.7;
    gl_FragColor = vec4(vColor * shade * mix(1.0, 1.0 + (0.5 - r) * 1.5, vSoft), 1.0);
  }
`;

const lightsVS = /* glsl */ `
  ${TRANSITION_GLSL}
  uniform float uSize, uAudio, uBoost, uBeat;
  uniform vec3 uPalette[5];
  attribute vec3 aScatter, aFinale;
  attribute vec4 aData; // rnd, phase, colour index, u along garland
  varying vec3 vColor;
  void main() {
    float rnd = aData.x;
    vec3 tree = position;
    tree.x += sin(uTime * 1.05 + tree.y * 0.22) * 0.05 * uWind;
    float scat, fin;
    vec3 pos = transition(tree, aScatter, aFinale, rnd, scat, fin);
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    float tw = 0.55 + 0.45 * sin(uTime * (1.6 + rnd * 1.8) + aData.y);
    float chase = smoothstep(0.82, 1.0, sin(aData.w * 70.0 - uTime * 3.2));
    float b = (tw * 0.75 + chase * 0.7) * (1.0 + uAudio * 1.4 + uBeat * 0.8) * uBoost;
    int idx = int(aData.z);
    vec3 c = uPalette[0];
    if (idx == 1) c = uPalette[1]; else if (idx == 2) c = uPalette[2]; else if (idx == 3) c = uPalette[3]; else if (idx == 4) c = uPalette[4];
    vColor = c * b * 2.2;
    gl_PointSize = min(uSize * (0.85 + b * 0.35) * nearFade(-mv.z) * uPointScale / -mv.z, 40.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const glowFS = /* glsl */ `
  varying vec3 vColor;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float r2 = dot(c, c) * 4.0;
    if (r2 > 1.0) discard;
    float core = exp(-r2 * 22.0);
    float halo = exp(-r2 * 5.0) * 0.16;
    gl_FragColor = vec4(vColor * (core * 1.6 + halo), 1.0);
  }
`;

const tinselVS = /* glsl */ `
  ${TRANSITION_GLSL}
  uniform float uSize, uAudio;
  attribute vec3 aScatter, aFinale;
  attribute vec4 aData;
  varying vec3 vColor;
  void main() {
    float rnd = aData.x;
    float scat, fin;
    vec3 tree = position;
    tree.x += sin(uTime * 1.05 + tree.y * 0.22) * 0.05 * uWind;
    vec3 pos = transition(tree, aScatter, aFinale, rnd, scat, fin);
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    float glint = pow(max(0.0, sin(uTime * 3.0 - aData.w * 40.0 + rnd * 3.0)), 12.0);
    vColor = mix(vec3(1.0, 0.78, 0.32), vec3(1.0, 0.95, 0.85), aData.y) * (0.55 + glint * 1.6 + uAudio * 0.6);
    gl_PointSize = min(uSize * (0.8 + rnd * 0.4) * nearFade(-mv.z) * uPointScale / -mv.z, 32.0);
    gl_Position = projectionMatrix * mv;
  }
`;

function scatterPoint(rand, out) {
  // a loose shell around the tree that stays well inside the camera orbit
  const r = 11 + rand() * 17;
  const th = rand() * Math.PI * 2;
  const ph = Math.acos(2 * rand() - 1);
  out.x = r * Math.sin(ph) * Math.cos(th);
  out.y = r * Math.cos(ph) * 0.7 + 13;
  out.z = r * Math.sin(ph) * Math.sin(th);
  return out;
}

export class ChristmasTree {
  constructor(stage, { budget, settings }) {
    this.stage = stage;
    this.group = new THREE.Group();
    stage.scene.add(this.group);
    this.budget = budget;
    this.finaleShape = settings.finaleShape;
    this.shared = stage.shared;

    this.uniforms = {
      uTime: stage.shared.uTime,
      uPointScale: stage.shared.uPointScale,
      uScatter: { value: 0 },
      uAssemble: { value: 0 },
      uFinale: { value: 0 },
      uWind: { value: 1 },
    };
    this.levels = { audio: 0, beat: 0 };
    this.state = { scatter: 0, assemble: 0, finale: 0, festival: 0, fade: 1 };

    this._buildFoliage();
    this._buildLights();
    this._buildTinsel();
    this._buildOrnaments();
    this._buildStar();
    this._buildTrunk();
    this.setLeafColor(settings.leafColor);
    this.setLightTheme(settings.lightTheme, settings.lightColor);
  }

  // ---------- builders ----------
  _buildFoliage() {
    const count = this.budget.foliage;
    const rand = rng(1225);
    const pos = new Float32Array(count * 3);
    const scat = new Float32Array(count * 3);
    const fin = new Float32Array(count * 3);
    const data = new Float32Array(count * 4);
    const p = { x: 0, y: 0, z: 0 };
    const q = { x: 0, y: 0, z: 0 };
    const sample = shapeSampler(this.finaleShape, 11);

    // Branch list: two whorls per tier (main + shorter interior), more branches at the bottom.
    const branches = [];
    for (let k = 0; k < TREE.tiers; k++) {
      const t = k / (TREE.tiers - 1);
      const nb = Math.round(26 - t * 17);
      for (const [scale, off] of [
        [1, 0],
        [0.72, 0.5],
      ]) {
        for (let j = 0; j < nb; j++) {
          const a = ((j + off + rand() * 0.45) / nb) * Math.PI * 2 + k * 0.7;
          branches.push({ k, a, scale: scale * (0.86 + rand() * 0.22), w: tierRadius(k) * scale });
        }
      }
    }
    const totalW = branches.reduce((s, b) => s + b.w, 0);
    const innerFrac = 0.1;

    // fill attribute arrays in a shuffled order so drawRange gives an even subset
    const order = new Uint32Array(count);
    for (let i = 0; i < count; i++) order[i] = i;
    for (let i = count - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }

    for (let n = 0; n < count; n++) {
      const i = order[n];
      let shade, snow = 0, s;
      if (n < count * innerFrac) {
        // dark interior volume so the tree never looks hollow
        const y = TREE.yBase + rand() * TREE.height * 0.95;
        const r = silhouetteRadius(y) * Math.sqrt(rand()) * 0.75;
        const a = rand() * Math.PI * 2;
        p.x = Math.cos(a) * r;
        p.y = y;
        p.z = Math.sin(a) * r;
        shade = 0.18 + rand() * 0.2;
        s = 0.2 * rand();
      } else {
        // pick a branch weighted by its length
        let pick = rand() * totalW;
        let b = branches[0];
        for (const br of branches) {
          pick -= br.w;
          if (pick <= 0) {
            b = br;
            break;
          }
        }
        s = 1 - Math.pow(rand(), 1.7); // more needles toward the tip
        branchPoint(b.k, b.a, s, b.scale, p);
        // fan of twigs around the branch: wide sideways, flat vertically
        const spread = (0.35 + s * 1.15) * Math.min(1.25, 0.45 + tierRadius(b.k) / 9);
        const side = (rand() * 2 - 1) * spread;
        const up = (rand() * 2 - 1) * spread * 0.38;
        const tx = -Math.sin(b.a), tz = Math.cos(b.a);
        p.x += tx * side + (rand() - 0.5) * 0.12;
        p.z += tz * side + (rand() - 0.5) * 0.12;
        p.y += up - Math.abs(side) * 0.18 * s;
        shade = 0.42 + rand() * 0.4 + s * 0.18;
        if (up > spread * 0.05 && s > 0.3 && rand() < 0.32 * (0.7 + (b.k / TREE.tiers) * 0.3)) snow = 0.6 + rand() * 0.4;
      }
      pos[i * 3] = p.x;
      pos[i * 3 + 1] = p.y;
      pos[i * 3 + 2] = p.z;
      scatterPoint(rand, q);
      scat[i * 3] = q.x;
      scat[i * 3 + 1] = q.y;
      scat[i * 3 + 2] = q.z;
      sample(q, "volume");
      fin[i * 3] = q.x;
      fin[i * 3 + 1] = q.y;
      fin[i * 3 + 2] = q.z;
      data[i * 4] = rand();
      data[i * 4 + 1] = shade;
      data[i * 4 + 2] = snow;
      data[i * 4 + 3] = s;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aScatter", new THREE.BufferAttribute(scat, 3));
    geo.setAttribute("aFinale", new THREE.BufferAttribute(fin, 3));
    geo.setAttribute("aData", new THREE.BufferAttribute(data, 4));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 13, 0), 60);

    this.foliageUniforms = {
      ...this.uniforms,
      uSize: { value: 0.3 },
      uSnowCap: { value: 1 },
      uAudio: { value: 0 },
      uGlow: { value: 1 },
      uFade: { value: 1 },
      uLeaf: { value: new THREE.Color() },
      uFinA: { value: new THREE.Color("#ffcf6e") },
      uFinB: { value: new THREE.Color("#ff6f91") },
      uKeyDir: { value: new THREE.Vector3(0.45, 0.75, 0.5).normalize() },
    };
    const mat = new THREE.ShaderMaterial({ uniforms: this.foliageUniforms, vertexShader: foliageVS, fragmentShader: foliageFS });
    this.foliage = new THREE.Points(geo, mat);
    this.foliage.frustumCulled = false;
    this.group.add(this.foliage);
    this.setDensity(1);
  }

  _buildLights() {
    const count = this.budget.leds;
    const rand = rng(77);
    const pos = new Float32Array(count * 3);
    const scat = new Float32Array(count * 3);
    const fin = new Float32Array(count * 3);
    const data = new Float32Array(count * 4);
    const q = { x: 0, y: 0, z: 0 };
    const sample = shapeSampler(this.finaleShape, 21);
    const strands = 2;
    for (let i = 0; i < count; i++) {
      const strand = i % strands;
      const u = Math.floor(i / strands) / Math.ceil(count / strands);
      const y = TREE.yBase + 0.4 + u * (TREE.height - 1.6);
      const turns = 7.5;
      const a = u * turns * Math.PI * 2 + strand * Math.PI;
      // garland sags between hooks
      const sag = -0.35 * Math.abs(Math.sin(u * turns * 6 * Math.PI));
      const r = silhouetteRadius(y + sag) * 0.96 + 0.25;
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = y + sag;
      pos[i * 3 + 2] = Math.sin(a) * r;
      scatterPoint(rand, q);
      scat.set([q.x, q.y, q.z], i * 3);
      sample(q, "outline", i / count);
      fin.set([q.x, q.y, q.z + 0.6], i * 3);
      data.set([rand(), rand() * 6.28, i % 5, u], i * 4);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aScatter", new THREE.BufferAttribute(scat, 3));
    geo.setAttribute("aFinale", new THREE.BufferAttribute(fin, 3));
    geo.setAttribute("aData", new THREE.BufferAttribute(data, 4));
    this.lightUniforms = {
      ...this.uniforms,
      uSize: { value: 0.62 },
      uAudio: { value: 0 },
      uBeat: { value: 0 },
      uBoost: { value: 1 },
      uPalette: { value: Array.from({ length: 5 }, () => new THREE.Color()) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.lightUniforms,
      vertexShader: lightsVS,
      fragmentShader: glowFS,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.lights = new THREE.Points(geo, mat);
    this.lights.frustumCulled = false;
    this.group.add(this.lights);
  }

  _buildTinsel() {
    const count = Math.round(this.budget.leds * 2.2);
    const rand = rng(5);
    const pos = new Float32Array(count * 3);
    const scat = new Float32Array(count * 3);
    const fin = new Float32Array(count * 3);
    const data = new Float32Array(count * 4);
    const q = { x: 0, y: 0, z: 0 };
    const sample = shapeSampler(this.finaleShape, 31);
    for (let i = 0; i < count; i++) {
      const u = i / count;
      const y = TREE.yBase + 0.8 + u * (TREE.height - 2.4);
      const a = -u * 5.5 * Math.PI * 2 + 1.3;
      const sag = -0.5 * Math.abs(Math.sin(u * 5.5 * 5 * Math.PI));
      const r = silhouetteRadius(y + sag) * 0.93 + 0.2;
      pos.set([Math.cos(a) * r, y + sag, Math.sin(a) * r], i * 3);
      scatterPoint(rand, q);
      scat.set([q.x, q.y, q.z], i * 3);
      sample(q, "outline", (i / count + 0.5 / count) % 1);
      // a second, slightly inset contour line
      fin.set([q.x * 0.9, (q.y - 13.5) * 0.9 + 13.5, q.z + 0.3], i * 3);
      data.set([rand(), rand(), 0, u], i * 4);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aScatter", new THREE.BufferAttribute(scat, 3));
    geo.setAttribute("aFinale", new THREE.BufferAttribute(fin, 3));
    geo.setAttribute("aData", new THREE.BufferAttribute(data, 4));
    this.tinselUniforms = { ...this.uniforms, uSize: { value: 0.17 }, uAudio: { value: 0 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.tinselUniforms,
      vertexShader: tinselVS,
      fragmentShader: glowFS,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.tinsel = new THREE.Points(geo, mat);
    this.tinsel.frustumCulled = false;
    this.group.add(this.tinsel);
  }

  _buildOrnaments() {
    const count = this.budget.ornaments;
    const rand = rng(2024);
    const geo = new THREE.SphereGeometry(0.42, 28, 20);
    const mat = new THREE.MeshStandardMaterial({ metalness: 0.88, roughness: 0.16, envMapIntensity: 1.6 });
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.castShadow = true;
    const capGeo = new THREE.CylinderGeometry(0.1, 0.12, 0.16, 10);
    const capMat = new THREE.MeshStandardMaterial({ color: "#d8c07a", metalness: 1, roughness: 0.3 });
    const caps = new THREE.InstancedMesh(capGeo, capMat, count);
    const colors = [
      ["#d4af37", 0.32], // champagne gold
      ["#b3121f", 0.3], // deep red
      ["#c9ccd6", 0.2], // silver
      ["#f3d27a", 0.1], // light gold
      ["#0f3d8a", 0.08], // midnight blue
    ];
    const p = { x: 0, y: 0, z: 0 };
    const q = { x: 0, y: 0, z: 0 };
    const sample = shapeSampler(this.finaleShape, 41);
    this.ornamentData = [];
    const c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const k = Math.min(TREE.tiers - 1, Math.floor(Math.pow(rand(), 1.3) * TREE.tiers));
      const a = rand() * Math.PI * 2;
      const s = 0.78 + rand() * 0.2;
      branchPoint(k, a, s, 1, p);
      const scale = (0.75 + rand() * 0.55) * (1 - k / TREE.tiers / 2.2);
      const tree = new THREE.Vector3(p.x, p.y - 0.45 * scale, p.z);
      const sc = scatterPoint(rand, { x: 0, y: 0, z: 0 });
      // finale: baubles orbit the shape as a halo
      sample(q, "outline", rand());
      const fin = new THREE.Vector3(q.x * 1.25, (q.y - 13) * 1.25 + 13, q.z + (rand() - 0.5) * 4);
      let pick = rand();
      let col = colors[0][0];
      for (const [hex, w] of colors) {
        pick -= w;
        if (pick <= 0) {
          col = hex;
          break;
        }
      }
      mesh.setColorAt(i, c.set(col));
      this.ornamentData.push({ tree, scatter: new THREE.Vector3(sc.x, sc.y, sc.z), finale: fin, scale, rnd: rand(), spin: rand() * 6 });
    }
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    caps.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.ornaments = mesh;
    this.caps = caps;
    this.group.add(mesh, caps);
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._v = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._e = new THREE.Euler();
  }

  _buildStar() {
    const shape = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 1.45 : 0.6;
      const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
      const x = Math.cos(a) * r,
        y = Math.sin(a) * r;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.32, bevelEnabled: true, bevelThickness: 0.16, bevelSize: 0.12, bevelSegments: 3 });
    geo.center();
    const mat = new THREE.MeshStandardMaterial({
      color: "#ffe3a1",
      emissive: "#ffb43a",
      emissiveIntensity: 2.6,
      metalness: 0.7,
      roughness: 0.25,
    });
    this.star = new THREE.Group();
    this.starMesh = new THREE.Mesh(geo, mat);
    this.starMesh.castShadow = true;
    this.star.add(this.starMesh);
    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowTexture(), color: "#ffd27a", blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.9 })
    );
    halo.scale.setScalar(9);
    const rays = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: raysTexture(), color: "#ffe9b8", blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55 })
    );
    rays.scale.setScalar(12);
    this.halo = halo;
    this.rays = rays;
    this.star.add(halo, rays);
    this.starLight = new THREE.PointLight("#ffcf7a", 40, 30, 1.6);
    this.star.add(this.starLight);
    this.starHome = new THREE.Vector3(0, TREE.yTop + 1.1, 0);
    this.star.position.copy(this.starHome);
    this.group.add(this.star);
  }

  _buildTrunk() {
    const geo = new THREE.CylinderGeometry(0.42, 0.95, TREE.trunkTop + 0.5, 14, 4);
    const pa = geo.attributes.position;
    for (let i = 0; i < pa.count; i++) {
      // bark ridges
      const x = pa.getX(i),
        z = pa.getZ(i),
        y = pa.getY(i);
      const a = Math.atan2(z, x);
      const k = 1 + 0.05 * Math.sin(a * 9 + y * 0.8);
      pa.setX(i, x * k);
      pa.setZ(i, z * k);
    }
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: "#3b2413", roughness: 0.95, metalness: 0 });
    this.trunk = new THREE.Mesh(geo, mat);
    this.trunk.position.y = (TREE.trunkTop + 0.5) / 2;
    this.trunk.castShadow = true;
    this.trunk.receiveShadow = true;
    this.group.add(this.trunk);
    // warm glow inside the tree (reflects on baubles)
    this.innerLight = new THREE.PointLight("#ff9a3c", 18, 22, 1.8);
    this.innerLight.position.set(0, 9, 0);
    this.group.add(this.innerLight);
  }

  // ---------- settings ----------
  setLeafColor(hex) {
    this.foliageUniforms.uLeaf.value.set(hex);
  }

  setLightTheme(theme, custom) {
    let pal = LIGHT_PALETTES[theme];
    if (!pal) {
      const base = new THREE.Color(custom || "#ffd27a");
      const hsl = {};
      base.getHSL(hsl);
      pal = [0, 0.04, -0.04, 0.08, -0.08].map((d, i) => "#" + new THREE.Color().setHSL((hsl.h + d + 1) % 1, hsl.s, Math.min(0.85, hsl.l + (i % 2 ? 0.08 : 0))).getHexString());
    }
    pal.forEach((hex, i) => this.lightUniforms.uPalette.value[i].set(hex));
  }

  /** fraction 0..1 of the foliage budget drawn (density setting + adaptive quality). */
  setDensity(fraction) {
    const n = Math.max(1000, Math.floor(this.budget.foliage * clamp(fraction, 0.05, 1)));
    this.foliage.geometry.setDrawRange(0, n);
    // bigger needles when fewer are drawn so the tree stays full
    this.foliageUniforms.uSize.value = 0.27 * Math.pow(80000 / n, 0.3);
  }

  setSnowCap(v) {
    this.foliageUniforms.uSnowCap.value = v;
  }

  setFinaleShape(shape) {
    if (shape === this.finaleShape) return;
    this.finaleShape = shape;
    const write = (geo, seed, mode, fn) => {
      const attr = geo.attributes.aFinale;
      const sample = shapeSampler(shape, seed);
      const q = { x: 0, y: 0, z: 0 };
      for (let i = 0; i < attr.count; i++) {
        fn ? fn(q, sample, i, attr.count) : sample(q, mode);
        attr.setXYZ(i, q.x, q.y, q.z);
      }
      attr.needsUpdate = true;
    };
    write(this.foliage.geometry, 11, "volume");
    write(this.lights.geometry, 21, "outline", (q, s, i, n) => {
      s(q, "outline", i / n);
      q.z += 0.6;
    });
    write(this.tinsel.geometry, 31, "outline", (q, s, i, n) => {
      s(q, "outline", (i / n + 0.5 / n) % 1);
      q.x *= 0.9;
      q.y = (q.y - 13.5) * 0.9 + 13.5;
      q.z += 0.3;
    });
    const sample = shapeSampler(shape, 41);
    const q = { x: 0, y: 0, z: 0 };
    for (const o of this.ornamentData) {
      sample(q, "outline");
      o.finale.set(q.x * 1.25, (q.y - 13) * 1.25 + 13, o.finale.z);
    }
  }

  setLevels(level, beat) {
    this.levels.audio = level;
    this.levels.beat = beat;
  }

  // ---------- per frame ----------
  update(dt, time, { scatter, assemble, finale, festival, wind, fade = 1 }) {
    const u = this.uniforms;
    u.uScatter.value = scatter;
    u.uAssemble.value = assemble;
    u.uFinale.value = finale;
    u.uWind.value = wind;
    this.foliageUniforms.uAudio.value = this.levels.audio;
    this.foliageUniforms.uGlow.value = 1 + festival * 1.5;
    this.foliageUniforms.uFade.value = fade;
    this.lightUniforms.uAudio.value = this.levels.audio;
    this.lightUniforms.uBeat.value = this.levels.beat;
    this.lightUniforms.uBoost.value = 1 + festival * 0.4 + finale * 0.25;
    this.tinselUniforms.uAudio.value = this.levels.audio;

    // ornaments follow the same staggered transitions on the CPU
    const v = this._v;
    for (let i = 0; i < this.ornamentData.length; i++) {
      const o = this.ornamentData[i];
      const sc = smoothstep(0, 1, clamp(scatter * 1.35 - o.rnd * 0.35));
      const fi = smoothstep(0, 1, clamp(finale * 1.7 - o.rnd * 0.7));
      const as = smoothstep(0, 1, clamp(assemble * 1.6 - o.rnd * 0.6));
      v.copy(o.tree);
      v.x += Math.sin(time * 1.05 + v.y * 0.22 + o.rnd) * 0.06 * wind;
      v.lerp(o.scatter, sc);
      if (sc > 0) v.y += Math.sin(time * 0.8 + o.rnd * 9) * sc;
      if (fi > 0) {
        const a = time * 0.25 + o.rnd * 6.28;
        this._s.copy(o.finale);
        this._s.z += Math.sin(a) * 1.2;
        v.lerp(this._s, fi);
      }
      if (as < 1) {
        v.lerp(this._s.set(o.scatter.x * 1.5, 34 + o.scatter.y * 0.5 + o.rnd * 10, o.scatter.z * 1.5), 1 - as);
      }
      const s = o.scale * (1 + sc * 0.4) * (as > 0 ? 1 : 0);
      this._e.set(0, o.spin + time * (0.2 + sc * 2), sc * time);
      this._q.setFromEuler(this._e);
      this._m.compose(v, this._q, this._s.set(s, s, s));
      this.ornaments.setMatrixAt(i, this._m);
      v.y += 0.45 * s;
      this._m.compose(v, this._q, this._s.set(s, s, s));
      this.caps.setMatrixAt(i, this._m);
    }
    this.ornaments.instanceMatrix.needsUpdate = true;
    this.caps.instanceMatrix.needsUpdate = true;

    // star: floats up when scattered, crowns the finale shape
    const starTarget = this._v.copy(this.starHome);
    starTarget.y += scatter * 6;
    if (finale > 0) starTarget.lerp(this._s.set(0, shapeTop(this.finaleShape) + 2.2, 0.8), smoothstep(0.2, 0.9, finale));
    starTarget.y += (1 - assemble) * 25;
    this.star.position.lerp(starTarget, 1 - Math.exp(-4 * dt));
    this.starMesh.rotation.y = time * 0.6;
    const pulse = 1 + Math.sin(time * 2.2) * 0.06 + this.levels.beat * 0.25 + this.levels.audio * 0.2;
    this.halo.scale.setScalar(7 * pulse * (1 + festival * 0.4));
    this.halo.material.opacity = 0.6 * assemble;
    this.rays.material.rotation = time * 0.08;
    this.rays.material.opacity = (0.3 + festival * 0.2) * assemble;
    this.rays.scale.setScalar(12 * (1 + festival * 0.3) * pulse);
    this.starMesh.material.emissiveIntensity = 2.4 + festival * 1.5 + this.levels.beat * 1.5;
    this.starLight.intensity = (35 + festival * 25) * assemble;

    const trunkVis = clamp(1 - Math.max(scatter, finale) * 1.4) * smoothstep(0.3, 0.8, assemble);
    this.trunk.scale.setScalar(Math.max(0.001, trunkVis));
    this.trunk.visible = trunkVis > 0.01;
    this.innerLight.intensity = damp(this.innerLight.intensity, (14 + festival * 16 + this.levels.audio * 20) * assemble * (1 - finale * 0.5), 6, dt);
  }

  get foliageCount() {
    return this.foliage.geometry.drawRange.count;
  }
}
