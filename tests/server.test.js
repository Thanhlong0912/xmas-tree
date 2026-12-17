// API tests for server/app.js. Each run uses a throwaway project folder, so the
// real config.json and assets/ are never touched.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import fsp from "node:fs/promises";
import { createApp, sniffType } from "../server/app.js";

let server, base, root;

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4a80000000049454e44ae426082", "hex");
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64)]);
const WAV = Buffer.concat([Buffer.from("RIFF"), Buffer.from([36, 0, 0, 0]), Buffer.from("WAVEfmt "), Buffer.alloc(32)]);

before(async () => {
  root = await fsp.mkdtemp(path.join(os.tmpdir(), "xmas-test-"));
  await fsp.mkdir(path.join(root, "assets", "photos"), { recursive: true });
  await fsp.mkdir(path.join(root, "assets", "music"), { recursive: true });
  await fsp.mkdir(path.join(root, "server"), { recursive: true });
  await fsp.writeFile(path.join(root, "index.html"), "<!DOCTYPE html><title>t</title>");
  await fsp.writeFile(path.join(root, "server", "secret.js"), "secret");
  await fsp.writeFile(path.join(root, ".env"), "TOKEN=1");
  await fsp.writeFile(path.join(root, "assets", "photos", "a.jpg"), JPG);
  await fsp.writeFile(path.join(root, "assets", "photos", "b.png"), PNG);
  await fsp.writeFile(path.join(root, "config.json"), JSON.stringify({ recipient: "Old", photos: ["assets/photos/b.png", "assets/photos/a.jpg"] }));
  server = createApp({ root, log: () => {} });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((r) => server.close(r));
  await fsp.rm(root, { recursive: true, force: true });
});

const post = (p, body, headers = {}) => fetch(base + p, { method: "POST", body, headers: { Origin: base, ...headers } });

test("GET /api/config returns normalized config with saved photo order", async () => {
  const r = await fetch(base + "/api/config");
  assert.equal(r.status, 200);
  const cfg = await r.json();
  assert.equal(cfg.recipient, "Old");
  assert.deepEqual(cfg.photos, ["assets/photos/b.png", "assets/photos/a.jpg"]);
  assert.equal(cfg.editable, true);
  assert.equal(cfg.finaleShape, "heart"); // default filled in
});

test("POST /api/config validates and persists preferences", async () => {
  const r = await post("/api/config", JSON.stringify({ recipient: "Lan", leafColor: "not-a-color", speed: 99, background: "midnight", evil: "x" }), { "Content-Type": "application/json" });
  assert.equal(r.status, 200);
  const saved = JSON.parse(await fsp.readFile(path.join(root, "config.json"), "utf8"));
  assert.equal(saved.recipient, "Lan");
  assert.equal(saved.background, "midnight");
  assert.equal(saved.speed, 2); // clamped
  assert.match(saved.leafColor, /^#[0-9a-f]{6}$/i); // invalid colour ignored
  assert.equal(saved.evil, undefined); // unknown keys dropped
});

test("POST /api/config rejects broken JSON and cross-site writes", async () => {
  assert.equal((await post("/api/config", "{nope")).status, 400);
  const cross = await fetch(base + "/api/config", { method: "POST", body: "{}", headers: { Origin: "http://evil.example" } });
  assert.equal(cross.status, 403);
});

test("photo upload sniffs real content and fixes the extension", async () => {
  const ok = await post("/api/photos?name=" + encodeURIComponent("holiday.jpg"), PNG);
  assert.equal(ok.status, 200);
  const { path: p } = await ok.json();
  assert.equal(p, "assets/photos/holiday.png");
  const cfg = await (await fetch(base + "/api/config")).json();
  assert.ok(cfg.photos.includes("assets/photos/holiday.png"));

  const fake = await post("/api/photos?name=x.jpg", Buffer.from("<script>alert(1)</script>"));
  assert.equal(fake.status, 415);
  const badExt = await post("/api/photos?name=x.svg", PNG);
  assert.equal(badExt.status, 400);
});

test("duplicate names get a unique suffix; delete removes the file", async () => {
  const r1 = await (await post("/api/photos?name=dup.png", PNG)).json();
  const r2 = await (await post("/api/photos?name=dup.png", PNG)).json();
  assert.notEqual(r1.path, r2.path);
  const del = await fetch(base + "/api/photos?name=" + path.basename(r2.path), { method: "DELETE", headers: { Origin: base } });
  assert.equal(del.status, 200);
  assert.equal((await fetch(base + "/" + r2.path)).status, 404);
  const trav = await fetch(base + "/api/photos?name=" + encodeURIComponent("../../config.json"), { method: "DELETE", headers: { Origin: base } });
  assert.equal(trav.status, 400);
});

test("music upload accepts real audio only", async () => {
  const ok = await post("/api/music?name=tone.wav", WAV);
  assert.equal(ok.status, 200);
  assert.equal((await post("/api/music?name=tone.mp3", PNG)).status, 415);
  const cfg = await (await fetch(base + "/api/config")).json();
  assert.ok(cfg.songs.includes("tone.wav"));
  // the song list is also written to config.json for static hosting
  const saved = JSON.parse(await fsp.readFile(path.join(root, "config.json"), "utf8"));
  assert.deepEqual(saved.songs, ["tone.wav"]);
});

test("static server hides server code, dotfiles and traversal", async () => {
  assert.equal((await fetch(base + "/")).status, 200);
  assert.equal((await fetch(base + "/server/secret.js")).status, 404);
  assert.equal((await fetch(base + "/.env")).status, 404);
  assert.equal((await fetch(base + "/%2e%2e/%2e%2e/etc/passwd")).status !== 200, true);
  const r = await fetch(base + "/index.html");
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
});

test("requests with a foreign Host header are refused (DNS rebinding)", async () => {
  const status = await new Promise((resolve, reject) => {
    const req = http.request(base + "/api/config", { headers: { Host: "evil.example" } }, (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on("error", reject);
    req.end();
  });
  assert.equal(status, 421);
});

test("sniffType recognises the supported formats", () => {
  assert.equal(sniffType(PNG), ".png");
  assert.equal(sniffType(JPG), ".jpg");
  assert.equal(sniffType(WAV), ".wav");
  assert.equal(sniffType(Buffer.from("GIF89a" + "\0".repeat(10))), ".gif");
  assert.equal(sniffType(Buffer.from("hello world, not media")), null);
});
