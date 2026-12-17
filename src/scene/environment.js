// Ground (snow), gift boxes under the tree and the scene's light rig.
import * as THREE from "three";
import { radialFadeTexture, shadowBlobTexture, glowTexture } from "./textures.js";
import { damp, rng } from "../core/anim.js";

const GIFTS = [
  // x, z, w, h, d, box colour, ribbon colour, rotation
  [3.4, 3.2, 2.6, 2.0, 2.6, "#0f5a3c", "#e8c66a", 0.3],
  [-3.6, 2.6, 2.2, 1.6, 2.2, "#9e1022", "#f3e7c9", -0.4],
  [0.6, 5.0, 1.8, 1.3, 1.8, "#e9e4d8", "#b3121f", 0.9],
  [-1.6, -4.2, 2.8, 2.2, 2.4, "#0d1f4a", "#d4af37", 0.15],
  [4.6, -2.0, 1.9, 1.5, 1.9, "#c9a227", "#0f5a3c", -0.7],
  [-5.2, -0.8, 1.6, 1.2, 1.6, "#5b0f1d", "#d4af37", 0.5],
  [2.2, 6.6, 1.3, 1.0, 1.3, "#d4af37", "#9e1022", 0.2],
  [-2.8, 5.8, 1.5, 2.4, 1.5, "#123f33", "#f3e7c9", -0.2],
];

function makeGift([x, z, w, h, d, box, ribbon, rot]) {
  const g = new THREE.Group();
  const boxMat = new THREE.MeshStandardMaterial({ color: box, roughness: 0.55, metalness: 0.15 });
  const ribMat = new THREE.MeshStandardMaterial({ color: ribbon, roughness: 0.3, metalness: 0.65, emissive: ribbon, emissiveIntensity: 0.06 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h * 0.86, d), boxMat);
  body.position.y = (h * 0.86) / 2;
  const lid = new THREE.Mesh(new THREE.BoxGeometry(w * 1.06, h * 0.16, d * 1.06), boxMat);
  lid.position.y = h * 0.86 + (h * 0.16) / 2 - 0.01;
  const rw = Math.min(w, d) * 0.16;
  const r1 = new THREE.Mesh(new THREE.BoxGeometry(w * 1.08, h * 1.005, rw), ribMat);
  r1.position.y = h / 2;
  const r2 = new THREE.Mesh(new THREE.BoxGeometry(rw, h * 1.005, d * 1.08), ribMat);
  r2.position.y = h / 2;
  const bowGeo = new THREE.TorusGeometry(rw * 1.6, rw * 0.38, 10, 24);
  const b1 = new THREE.Mesh(bowGeo, ribMat);
  b1.position.set(-rw * 1.2, h + rw * 1.1, 0);
  b1.rotation.set(0, Math.PI / 2, Math.PI / 5);
  const b2 = b1.clone();
  b2.position.x = rw * 1.2;
  b2.rotation.z = -Math.PI / 5;
  for (const m of [body, lid, r1, r2, b1, b2]) {
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }
  g.position.set(x, 0, z);
  g.rotation.y = rot;
  return g;
}

export class Environment {
  constructor(stage, { budget }) {
    const scene = stage.scene;
    this.stage = stage;

    // ---- ground: snowy disc fading into the sky ----
    const groundMat = new THREE.MeshStandardMaterial({
      color: "#5d6c80",
      roughness: 0.95,
      metalness: 0,
      transparent: true,
      alphaMap: radialFadeTexture(0.35),
      envMapIntensity: 0.3,
    });
    const ground = new THREE.Mesh(new THREE.CircleGeometry(70, 64), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);
    this.ground = ground;

    const blob = new THREE.Mesh(
      new THREE.PlaneGeometry(26, 26),
      new THREE.MeshBasicMaterial({ map: shadowBlobTexture(), transparent: true, depthWrite: false, opacity: 0.7 })
    );
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 0.02;
    scene.add(blob);
    this.blob = blob;

    // warm pool of light on the snow under the tree
    const pool = new THREE.Mesh(
      new THREE.PlaneGeometry(30, 30),
      new THREE.MeshBasicMaterial({ map: glowTexture(), color: "#ffb35c", transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = 0.03;
    scene.add(pool);
    this.pool = pool;

    // snow glitter on the ground
    const rand = rng(99);
    const n = Math.round(budget.dust * 1.2);
    const gp = new Float32Array(n * 3);
    const gd = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const r = 3 + Math.pow(rand(), 0.7) * 40;
      const a = rand() * Math.PI * 2;
      gp.set([Math.cos(a) * r, 0.05, Math.sin(a) * r], i * 3);
      gd[i] = rand();
    }
    const gg = new THREE.BufferGeometry();
    gg.setAttribute("position", new THREE.BufferAttribute(gp, 3));
    gg.setAttribute("aRnd", new THREE.BufferAttribute(gd, 1));
    this.glitterUniforms = { uTime: stage.shared.uTime, uPointScale: stage.shared.uPointScale, uAmount: { value: 1 } };
    const glitter = new THREE.Points(
      gg,
      new THREE.ShaderMaterial({
        uniforms: this.glitterUniforms,
        vertexShader: /* glsl */ `
          uniform float uTime, uPointScale, uAmount;
          attribute float aRnd;
          varying float vA;
          void main() {
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            // glints depend on view angle, like real snow crystals
            vec3 v = normalize(cameraPosition - position);
            float g = pow(max(0.0, sin(aRnd * 300.0 + v.x * 18.0 + v.z * 14.0 + uTime * 0.3)), 24.0);
            vA = g * uAmount;
            gl_PointSize = (0.18 + aRnd * 0.12) * uPointScale / -mv.z;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          varying float vA;
          void main() {
            vec2 c = gl_PointCoord - 0.5;
            float r = dot(c, c) * 4.0;
            if (r > 1.0 || vA < 0.01) discard;
            gl_FragColor = vec4(vec3(1.0, 0.97, 0.9) * vA * 2.5 * exp(-r * 4.0), 1.0);
          }`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    glitter.frustumCulled = false;
    scene.add(glitter);
    this.glitter = glitter;

    // ---- gifts ----
    this.gifts = new THREE.Group();
    for (const g of GIFTS) this.gifts.add(makeGift(g));
    scene.add(this.gifts);

    // ---- lights ----
    this.hemi = new THREE.HemisphereLight("#9fc4ff", "#2a1a10", 0.4);
    scene.add(this.hemi);
    const key = new THREE.DirectionalLight("#ffe2b8", 1.6);
    key.position.set(16, 34, 22);
    key.castShadow = !!budget.shadows;
    key.shadow.mapSize.set(budget.shadows ? 2048 : 512, budget.shadows ? 2048 : 512);
    key.shadow.camera.left = -16;
    key.shadow.camera.right = 16;
    key.shadow.camera.top = 16;
    key.shadow.camera.bottom = -16;
    key.shadow.camera.near = 10;
    key.shadow.camera.far = 80;
    key.shadow.bias = -0.0004;
    key.shadow.radius = 4;
    key.target.position.set(0, 4, 0);
    scene.add(key, key.target);
    this.key = key;
    const rim = new THREE.SpotLight("#5f8dff", 220, 120, 0.6, 0.8, 1.4);
    rim.position.set(-26, 30, -34);
    rim.target.position.set(0, 10, 0);
    scene.add(rim, rim.target);
    this.rim = rim;
    const fill = new THREE.PointLight("#ffd9a8", 60, 70, 1.5);
    fill.position.set(0, 6, 26);
    scene.add(fill);
    this.fill = fill;
  }

  update(dt, { festival, finale, audio, brightness }) {
    this.gifts.visible = finale < 0.98;
    const giftScale = Math.max(0.001, 1 - finale);
    this.gifts.scale.setScalar(giftScale);
    this.pool.material.opacity = (0.22 + festival * 0.18 + audio * 0.2) * (1 - finale * 0.6);
    this.rim.intensity = damp(this.rim.intensity, 220 + festival * 260, 2, dt);
    this.hemi.intensity = 0.4 * brightness;
    this.key.intensity = (1.2 - festival * 0.45) * brightness;
    this.glitterUniforms.uAmount.value = 1 + festival * 0.5;
  }
}
