// Mouse / touch controls on the 3D canvas: drag to orbit (with inertia),
// wheel or two-finger pinch to zoom, tap/click a photo to open it, hover cursor.
import * as THREE from "three";

export class PointerControls {
  constructor(el, { director, onTap, onHover }) {
    this.el = el;
    this.director = director;
    this.onTap = onTap;
    this.onHover = onHover;
    this.enabled = true;
    this.pts = new Map();
    this.ndc = new THREE.Vector2();
    let down = null;
    let pinchD = 0;
    let lastHover = 0;

    const toNdc = (e) => {
      const r = el.getBoundingClientRect();
      return this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    };

    el.addEventListener("pointerdown", (e) => {
      if (!this.enabled) return;
      el.setPointerCapture?.(e.pointerId);
      this.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pts.size === 1) down = { x: e.clientX, y: e.clientY, t: performance.now(), moved: 0 };
      if (this.pts.size === 2) {
        const [a, b] = [...this.pts.values()];
        pinchD = Math.hypot(a.x - b.x, a.y - b.y);
      }
    });
    el.addEventListener("pointermove", (e) => {
      if (!this.enabled) return;
      const prev = this.pts.get(e.pointerId);
      if (!prev) {
        const now = performance.now();
        if (e.pointerType === "mouse" && now - lastHover > 60) {
          lastHover = now;
          this.onHover?.(toNdc(e));
        }
        return;
      }
      const cur = { x: e.clientX, y: e.clientY };
      this.pts.set(e.pointerId, cur);
      if (this.pts.size === 2) {
        const [a, b] = [...this.pts.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinchD > 0) director.zoomBy(pinchD / d, performance.now());
        pinchD = d;
        if (down) down.moved += 100;
        return;
      }
      const dx = cur.x - prev.x,
        dy = cur.y - prev.y;
      if (down) down.moved += Math.abs(dx) + Math.abs(dy);
      if (down && down.moved > 6) {
        el.classList.add("dragging");
        director.drag(dx, dy, performance.now());
      }
    });
    const end = (e) => {
      if (!this.pts.has(e.pointerId)) return;
      this.pts.delete(e.pointerId);
      if (this.pts.size < 2) pinchD = 0;
      if (this.pts.size === 0) {
        el.classList.remove("dragging");
        if (down && down.moved <= 6 && performance.now() - down.t < 500) this.onTap?.(toNdc(e));
        down = null;
      }
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
    el.addEventListener(
      "wheel",
      (e) => {
        if (!this.enabled) return;
        e.preventDefault();
        director.zoomBy(Math.exp(e.deltaY * 0.001), performance.now());
      },
      { passive: false }
    );
  }
}
