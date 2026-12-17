// Tiny DOM helpers shared by the UI modules.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) if (c != null) node.append(c);
  return node;
}

export function icon(name, cls = "ico sm") {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", cls);
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", "#i-" + name);
  svg.append(use);
  return svg;
}

export function setIcon(button, name) {
  button.querySelector("use")?.setAttribute("href", "#i-" + name);
}

export function show(node, on = true) {
  node.classList.toggle("is-hidden", !on);
}

export function formatTime(s) {
  if (!Number.isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
}

const toastBox = () => document.getElementById("toasts");
export function toast(message, { error = false, ms = 3200 } = {}) {
  const box = toastBox();
  if (!box) return;
  // collapse duplicates
  for (const t of box.children) if (t.textContent === message) t.remove();
  const t = el("div", { class: "toast" + (error ? " err" : ""), role: error ? "alert" : "status", text: message });
  box.append(t);
  while (box.children.length > 3) box.firstElementChild.remove();
  setTimeout(() => {
    t.classList.add("out");
    setTimeout(() => t.remove(), 450);
  }, ms);
}

export function banner(text) {
  const b = document.getElementById("mode-banner");
  if (!b) return;
  b.textContent = text;
  b.classList.remove("show");
  void b.offsetWidth; // restart the animation
  b.classList.add("show");
}

/** Wraps each character of `text` in spans with staggered animation delays. */
export function splitChars(text, { cls = "c", step = 0.045, start = 0 } = {}) {
  const frag = document.createDocumentFragment();
  let i = 0;
  for (const word of text.split(/(\s+)/)) {
    if (/^\s+$/.test(word)) {
      frag.append(document.createTextNode(" "));
      continue;
    }
    const w = el("span", { class: "w" });
    for (const ch of word) {
      const s = el("span", { class: cls, text: ch });
      s.style.animationDelay = `${(start + i * step).toFixed(3)}s`;
      w.append(s);
      i++;
    }
    frag.append(w);
  }
  return { frag, count: i };
}

export function setRangeFill(input) {
  const min = Number(input.min || 0),
    max = Number(input.max || 1);
  input.style.setProperty("--v", `${((Number(input.value) - min) / (max - min)) * 100}%`);
}
