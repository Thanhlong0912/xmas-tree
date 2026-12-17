// Fullscreen photo viewer: prev/next, wheel / pinch / double-click zoom,
// drag to pan, swipe to change photo. Gesture control can drive zoom & nav.
import { $, show } from "./dom.js";
import { Emitter } from "../core/events.js";
import { clamp } from "../core/anim.js";

export class Lightbox extends Emitter {
  constructor() {
    super();
    this.root = $("#lightbox");
    this.stage = $("#lb-stage");
    this.img = $("#lb-img");
    this.urls = [];
    this.index = 0;
    this.zoom = 1;
    this.pan = { x: 0, y: 0 };
    this.isOpen = false;

    $("#lb-close").onclick = () => this.close();
    $("#lb-prev").onclick = () => this.step(-1);
    $("#lb-next").onclick = () => this.step(1);
    $("#lb-zoom-in").onclick = () => this.setZoom(this.zoom * 1.4);
    $("#lb-zoom-out").onclick = () => this.setZoom(this.zoom / 1.4);
    this.stage.addEventListener("click", (e) => {
      if (e.target === this.stage && this.zoom <= 1.01) this.close();
    });
    this.stage.addEventListener("dblclick", (e) => {
      e.preventDefault();
      this.setZoom(this.zoom > 1.2 ? 1 : 2.2);
    });
    this.stage.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.setZoom(this.zoom * Math.exp(-e.deltaY * 0.0015));
      },
      { passive: false }
    );

    // pointer: drag to pan when zoomed, swipe to navigate, two-finger pinch zoom
    const pts = new Map();
    let start = null;
    let pinchStart = null;
    this.stage.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button")) return;
      this.stage.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 1) start = { x: e.clientX, y: e.clientY, pan: { ...this.pan }, t: performance.now() };
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinchStart = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom: this.zoom };
      }
    });
    this.stage.addEventListener("pointermove", (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2 && pinchStart) {
        const [a, b] = [...pts.values()];
        this.setZoom((pinchStart.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / pinchStart.d, false);
      } else if (pts.size === 1 && start && this.zoom > 1.01) {
        this.pan.x = start.pan.x + (e.clientX - start.x);
        this.pan.y = start.pan.y + (e.clientY - start.y);
        this._apply(false);
      }
    });
    const end = (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (pts.size < 2) pinchStart = null;
      if (pts.size === 0 && start && this.zoom <= 1.01) {
        const dx = e.clientX - start.x;
        const dt = performance.now() - start.t;
        if (Math.abs(dx) > 60 && dt < 600) this.step(dx < 0 ? 1 : -1);
      }
      if (pts.size === 0) start = null;
    };
    this.stage.addEventListener("pointerup", end);
    this.stage.addEventListener("pointercancel", end);
  }

  open(urls, index = 0) {
    if (!urls.length) return false;
    this.urls = urls;
    this.isOpen = true;
    this._show(index, false);
    show(this.root, true);
    this.emit("open");
    return true;
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    show(this.root, false);
    this.emit("close");
  }

  step(dir) {
    if (!this.isOpen || this.urls.length < 2) return;
    this._show((this.index + dir + this.urls.length) % this.urls.length, true);
  }

  _show(i, animate) {
    this.index = i;
    this.zoom = 1;
    this.pan = { x: 0, y: 0 };
    const set = () => {
      this.img.src = this.urls[i];
      this.img.alt = `Ảnh kỷ niệm ${i + 1}`;
      this._apply();
      $("#lb-count").textContent = `${i + 1} / ${this.urls.length}`;
      this.root.classList.remove("swap");
    };
    if (animate) {
      this.root.classList.add("swap");
      setTimeout(set, 180);
    } else set();
    this.emit("index", i);
  }

  setZoom(z, smooth = true) {
    this.zoom = clamp(z, 1, 5);
    if (this.zoom <= 1.01) this.pan = { x: 0, y: 0 };
    this._apply(smooth);
  }

  _apply(smooth = true) {
    this.img.style.transition = smooth ? "" : "none";
    this.img.style.transform = `translate(${this.pan.x}px, ${this.pan.y}px) scale(${this.zoom})`;
    this.stage.classList.toggle("zoomed", this.zoom > 1.01);
    $("#lb-zoom").textContent = `${Math.round(this.zoom * 100)}%`;
  }
}
