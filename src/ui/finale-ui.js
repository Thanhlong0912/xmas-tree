// Finale greeting: lines appear one after another with a per-letter reveal.
import { $, el, show, splitChars } from "./dom.js";

export const FINALE_HEADLINE = "Merry Christmas & Happy New Year";

export class FinaleUI {
  constructor({ onReplay, onBack }) {
    this.root = $("#finale");
    this.text = $("#finale-text");
    $("#finale-replay").onclick = () => onReplay?.();
    $("#finale-back").onclick = () => onBack?.();
    this.timers = [];
  }

  play(values, { delay = 2.6 } = {}) {
    this.stop();
    this.text.textContent = "";
    this.root.classList.remove("done");
    show(this.root, true);
    const lines = [
      ["fl-title", FINALE_HEADLINE, 0.05],
      ["fl-to", values.recipient?.trim() ? `To ${values.recipient.trim()}` : "", 0.04],
      ["fl-wish", values.wish?.trim() || "", 0.028],
      ["fl-msg", values.message?.trim() || "", 0.018],
      ["fl-sign", values.signature?.trim() || "", 0.05],
    ].filter(([, t]) => t);
    let t = delay;
    for (const [cls, txt, step] of lines) {
      const p = el("p", { class: "fl " + cls });
      const { frag, count } = splitChars(txt, { step });
      p.append(frag);
      this.text.append(p);
      this.timers.push(setTimeout(() => p.classList.add("on"), t * 1000));
      t += Math.min(4.5, 0.9 + count * step + 0.5);
    }
    this.timers.push(setTimeout(() => this.root.classList.add("done"), (t + 0.5) * 1000));
    return t;
  }

  stop() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
  }

  hide() {
    this.stop();
    show(this.root, false);
  }
}
