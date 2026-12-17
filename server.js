// Server chạy trên máy của bạn để mở trang cây thông và cho nút ⚙ Settings
// ghi ảnh / nhạc / lời chúc thẳng vào thư mục này.
// Không cần cài thư viện nào: chỉ cần Node.js (18+). Chạy: node server.js
// Server chỉ nghe ở 127.0.0.1 nên máy khác trong mạng không truy cập được.

import { exec } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "./server/app.js";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const HOST = "127.0.0.1";
const START_PORT = Number(process.env.PORT) || 3000;

const server = createApp({ root: ROOT });

function openBrowser(url) {
  if (process.env.NO_OPEN) return;
  const cmd =
    process.platform === "win32" ? `start "" "${url}"` : process.platform === "darwin" ? `open "${url}"` : `xdg-open "${url}"`;
  exec(cmd, () => {});
}

function listen(port) {
  server.once("error", (err) => {
    if (err.code === "EADDRINUSE" && port < START_PORT + 20) listen(port + 1);
    else {
      console.error("Không mở được server:", err.message);
      process.exit(1);
    }
  });
  server.listen(port, HOST, () => {
    const url = `http://localhost:${port}`;
    console.log("");
    console.log("  🎄 Cây thông đang chạy tại: " + url);
    console.log("  Bấm nút ⚙ trên trang để đổi ảnh, nhạc, lời chúc.");
    console.log("  Đóng cửa sổ này (hoặc Ctrl+C) để tắt.");
    console.log("");
    openBrowser(url);
  });
}

listen(START_PORT);
