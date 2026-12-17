// Festival-mode decorations: cable cars gliding on glowing cables around the
// tree and the original 3D model (assets/longcat2.glb), lazy-loaded the first
// time the festival starts so it never slows down the initial load.
import * as THREE from "three";
import { damp } from "../core/anim.js";

export const FESTIVAL_MODEL = "./assets/longcat2.glb";

function buildCableCar(color) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.2, 2.2), new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.4 }));
  const winMat = new THREE.MeshStandardMaterial({ color: "#ffe9a8", emissive: "#ffb03a", emissiveIntensity: 2.2, roughness: 0.2 });
  for (const [x, z, ry, w] of [
    [0, 1.11, 0, 2.4],
    [0, -1.11, Math.PI, 2.4],
    [1.71, 0, Math.PI / 2, 1.5],
    [-1.71, 0, -Math.PI / 2, 1.5],
  ]) {
    const win = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.9), winMat);
    win.position.set(x, 0.25, z);
    win.rotation.y = ry;
    g.add(win);
  }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.35, 2.5), new THREE.MeshStandardMaterial({ color: "#f2efe8", roughness: 0.6 }));
  roof.position.y = 1.28;
  // snow on the roof
  const snow = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.18, 2.3), new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.95 }));
  snow.position.y = 1.53;
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.4), new THREE.MeshStandardMaterial({ color: "#2b2b2b", metalness: 0.8, roughness: 0.4 }));
  arm.position.y = 2.6;
  const light = new THREE.PointLight("#ffb347", 6, 10, 1.6);
  g.add(body, roof, snow, arm, light);
  return g;
}

export class Festival {
  constructor(stage) {
    this.stage = stage;
    this.group = new THREE.Group();
    this.group.visible = false;
    stage.scene.add(this.group);
    this.cars = [];
    const routes = [
      { radius: 32, y: 16, speed: 0.11, phase: 0, tilt: 0.12, color: "#9e1022" },
      { radius: 44, y: 24, speed: -0.08, phase: 2, tilt: -0.1, color: "#0f5a3c" },
      { radius: 25, y: 9, speed: 0.15, phase: 4, tilt: 0.06, color: "#c9a227" },
    ];
    for (const r of routes) {
      const car = buildCableCar(r.color);
      car.userData = r;
      this.group.add(car);
      this.cars.push(car);
      // the cable itself: a faint glowing ring
      const pts = [];
      for (let i = 0; i <= 128; i++) {
        const a = (i / 128) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * r.radius, r.y + 3.8 + Math.cos(a) * r.radius * r.tilt, Math.sin(a) * r.radius));
      }
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: "#ffd89a", transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      this.group.add(line);
    }
    this.model = null;
    this.modelState = "idle"; // idle | loading | ready | failed
    this.amount = 0;
  }

  async ensureModel() {
    if (this.modelState !== "idle") return;
    this.modelState = "loading";
    try {
      const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
      const gltf = await new GLTFLoader().loadAsync(FESTIVAL_MODEL);
      const model = gltf.scene;
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      model.scale.setScalar(10 / Math.max(size.x, size.y, size.z));
      model.rotation.y = Math.PI * 1.5;
      box.setFromObject(model);
      const c = box.getCenter(new THREE.Vector3());
      model.position.set(-c.x, -box.min.y, -c.z);
      model.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
      const holder = new THREE.Group();
      holder.add(model);
      holder.position.set(-17, 0, 4);
      holder.rotation.y = 0.6;
      this.group.add(holder);
      this.model = holder;
      this.modelState = "ready";
    } catch (err) {
      console.warn("[festival] model failed to load", err);
      this.modelState = "failed";
    }
  }

  update(dt, time, amount) {
    this.amount = amount;
    if (amount > 0.01) this.ensureModel();
    this.group.visible = amount > 0.01;
    if (!this.group.visible) return;
    const s = Math.max(0.001, amount);
    for (const car of this.cars) {
      const u = car.userData;
      const a = u.phase + time * u.speed;
      const y = u.y + Math.cos(a) * u.radius * u.tilt;
      car.position.set(Math.cos(a) * u.radius, y + (1 - amount) * 30, Math.sin(a) * u.radius);
      const na = a + Math.sign(u.speed) * 0.05;
      car.lookAt(Math.cos(na) * u.radius, u.y + Math.cos(na) * u.radius * u.tilt, Math.sin(na) * u.radius);
      car.rotateZ(Math.sin(time * 1.8 + u.phase) * 0.04);
      car.scale.setScalar(s);
    }
    this.group.children.forEach((c) => {
      if (c.isLine) c.material.opacity = 0.3 * amount;
    });
    if (this.model) {
      this.model.scale.setScalar(damp(this.model.scale.x, Math.max(0.001, amount), 4, dt));
      this.model.position.y = Math.sin(time * 1.2) * 0.25;
    }
  }
}
