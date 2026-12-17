// Cinematic landing: "Merry Christmas" letters reveal one by one while the
// tree assembles behind; the Enter button unlocks audio (browser autoplay rules).
import { $, el, show } from "./dom.js";

export class Landing {
  constructor({ onEnter }) {
    this.root = $("#landing");
    this.title = $("#landing-title");
    this.to = $("#landing-to");
    this.btn = $("#enter-btn");
    this.onEnter = onEnter;
    this.entered = false;
    this.btn.addEventListener("click", () => this.enter());
    this._key = (e) => {
      if (!this.entered && (e.key === "Enter" || e.key === " ") && document.activeElement?.tagName !== "BUTTON") {
        e.preventDefault();
        this.enter();
      }
    };
    window.addEventListener("keydown", this._key);
  }

  open(recipient) {
    const text = "Merry Christmas";
    this.title.textContent = "";
    let i = 0;
    // words are unbreakable groups; the real space between them lets small screens wrap
    text.split(" ").forEach((word, wi) => {
      if (wi > 0) {
        this.title.append(" ");
        i++;
      }
      const w = el("span", { class: "w" });
      for (const ch of word) {
        const s = el("span", { class: "ch", text: ch, "aria-hidden": "true" });
        s.style.animationDelay = `${0.6 + i * 0.09}s`;
        w.append(s);
        i++;
      }
      this.title.append(w);
    });
    this.setRecipient(recipient);
    show(this.root, true);
    requestAnimationFrame(() => this.btn.focus({ preventScroll: true }));
  }

  setRecipient(name) {
    const n = (name || "").trim();
    this.to.textContent = n ? `To ${n}` : "";
  }

  enter() {
    if (this.entered) return;
    this.entered = true;
    window.removeEventListener("keydown", this._key);
    this.root.classList.add("leaving");
    setTimeout(() => show(this.root, false), 900);
    this.onEnter?.();
  }
}
