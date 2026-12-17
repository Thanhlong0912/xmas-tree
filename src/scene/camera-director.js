// Cinematic camera: orbits the tree on a sphere around a target. Blends
// automatic motion (intro dolly, idle drift, festival fly-around, finale framing)
// with user input (mouse/touch drag, wheel/pinch zoom, hand position, swipes).
import * as THREE from "three";
import { damp, clamp, lerp } from "../core/anim.js";

const TAU = Math.PI * 2;

export class CameraDirector {
  constructor(camera) {
    this.camera = camera;
    this.theta = 0.35;
    this.phi = 1.05;
    this.radius = 120;
    this.target = new THREE.Vector3(0, 16, 0);
    this.lookAt = new THREE.Vector3(0, 16, 0);
    this.user = { theta: 0, phi: 0, vel: 0, zoom: 1 };
    this.hand = { x: 0, y: 0, active: false };
    this.handSmooth = { x: 0, y: 0 };
    this.spinVel = 0;
    this.lastInput = -Infinity;
    this._sph = new THREE.Spherical();
    this._pos = new THREE.Vector3();
  }

  drag(dx, dy, now) {
    this.user.theta -= dx * 0.0055;
    this.user.phi = clamp(this.user.phi - dy * 0.004, -0.55, 0.32);
    this.user.vel = -dx * 0.0055 * 60;
    this.lastInput = now;
  }

  release() {
    // keep inertia from the last drag velocity (decays in update)
  }

  zoomBy(factor, now) {
    this.user.zoom = clamp(this.user.zoom * factor, 0.55, 1.6);
    this.lastInput = now;
  }

  spin(dir) {
    this.spinVel += dir * 2.6;
  }

  setHand(x, y, active) {
    this.hand.x = x;
    this.hand.y = y;
    this.hand.active = active;
  }

  /** Radius needed to fit a box of half-size (w, h) in the view. */
  fitRadius(w, h) {
    const vf = THREE.MathUtils.degToRad(this.camera.fov) / 2;
    const hf = Math.atan(Math.tan(vf) * this.camera.aspect);
    return Math.max(h / Math.tan(vf), w / Math.tan(hf));
  }

  update(dt, time, { intro, festival, finale, scatter = 0, focus, now }) {
    const idle = now - this.lastInput > 5000 && !this.hand.active;
    // automatic orbit speed per mode
    let auto = 0.05 + festival * 0.1 + (1 - intro) * 0.14;
    if (!idle) auto *= 0.25;
    auto *= 1 - finale;
    if (focus) auto = 0;
    this.theta += auto * dt;

    // inertia + swipe spin
    this.user.theta += this.user.vel * dt;
    this.user.vel = damp(this.user.vel, 0, 3.5, dt);
    this.user.theta += this.spinVel * dt;
    this.spinVel = damp(this.spinVel, 0, 2.2, dt);

    // hand offsets, smoothed
    const hx = this.hand.active ? this.hand.x : 0;
    const hy = this.hand.active ? this.hand.y : 0;
    this.handSmooth.x = damp(this.handSmooth.x, hx, 3, dt);
    this.handSmooth.y = damp(this.handSmooth.y, hy, 3, dt);

    // base framing
    const fit = this.fitRadius(16, 20.5);
    let radius = fit * this.user.zoom;
    let phi = 1.4 + this.user.phi;
    const tgt = this._pos.set(0, 12.2, 0);

    // scattered: step back so the drifting cloud stays in front of the lens
    radius *= 1 + scatter * 0.18;

    // festival: slow breathing fly-around
    radius *= 1 + festival * (0.12 + Math.sin(time * 0.21) * 0.08);
    phi += festival * Math.sin(time * 0.13) * 0.07 - festival * 0.04;
    tgt.y += festival * Math.sin(time * 0.3) * 0.8;

    // intro dolly: from far & high
    radius = lerp(radius * 2.1, radius, intro);
    phi = lerp(1.0, phi, intro);
    tgt.y = lerp(17, tgt.y, intro);

    // finale: frame the shape straight on (front), a little closer
    if (finale > 0) {
      const f = clamp(finale * 1.2);
      radius = lerp(radius, fit * 1.06, f);
      phi = lerp(phi, 1.5, f);
      tgt.y = lerp(tgt.y, 10.2, f); // shape sits high, greeting below it
      // steer theta toward the nearest front angle
      const total = this.theta + this.user.theta;
      const front = Math.round(total / TAU) * TAU; // three.js Spherical: theta 0 = +Z (front)
      const diff = front - total;
      this.user.theta += diff * (1 - Math.exp(-2.2 * dt)) * f;
    }

    const theta = this.theta + this.user.theta + this.handSmooth.x * 0.9 * (1 - finale);
    phi = clamp(phi + this.handSmooth.y * 0.25 * (1 - finale), 0.75, 1.62);

    this.radius = damp(this.radius, radius, 3, dt);
    this.phi = damp(this.phi, phi, 3, dt);
    this.target.copy(tgt);
    this.lookAt.x = damp(this.lookAt.x, this.target.x, 3, dt);
    this.lookAt.y = damp(this.lookAt.y, this.target.y, 3, dt);
    this.lookAt.z = damp(this.lookAt.z, this.target.z, 3, dt);

    this._sph.set(this.radius, this.phi, theta);
    this.camera.position.setFromSpherical(this._sph).add(this.lookAt);
    this.camera.lookAt(this.lookAt);
  }
}
