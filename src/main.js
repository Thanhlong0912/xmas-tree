// Entry point: detect the device tier, load settings, build the experience.
import { SettingsStore } from "./core/settings.js";
import { detectTier } from "./core/quality.js";

const bar = document.getElementById("boot-progress");
const progress = (p) => bar && (bar.style.width = `${Math.round(8 + p * 92)}%`);

function fail(err) {
  console.error(err);
  const box = document.getElementById("boot-error");
  if (!box) return;
  const noGl = /WebGL/i.test(String(err?.message || err));
  box.hidden = false;
  box.textContent = noGl
    ? "Trình duyệt hoặc card đồ hoạ này không hỗ trợ WebGL. Hãy thử Chrome, Edge, Firefox hoặc Safari bản mới và bật tăng tốc phần cứng."
    : "Không tải được trải nghiệm: " + (err?.message || err) + ". Kiểm tra kết nối mạng (thư viện 3D tải từ CDN) rồi tải lại trang.";
}

async function boot() {
  progress(0.05);
  const settings = new SettingsStore();
  const device = detectTier();
  const [, { App }] = await Promise.all([settings.load(), import("./app.js")]);
  progress(0.2);
  const app = new App({ settings, device });
  await app.init(progress);
  window.__xmas = app; // handy for debugging from the console
  document.getElementById("boot")?.classList.add("done");
  setTimeout(() => document.getElementById("boot")?.remove(), 1500);
}

window.addEventListener("unhandledrejection", (e) => console.warn("[unhandled]", e.reason));
boot().catch(fail);
