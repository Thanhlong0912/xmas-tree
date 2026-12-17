import { test } from "node:test";
import assert from "node:assert/strict";
import { classify, G, GestureStabilizer, SwipeDetector, OneEuro } from "../src/input/gesture-classifier.js";

// Synthetic MediaPipe-like hand: wrist at origin, fingers pointing up (−y).
const MCP = { index: [-0.06, -0.18], middle: [-0.02, -0.2], ring: [0.02, -0.19], pinky: [0.06, -0.16] };
const BASE = { index: 5, middle: 9, ring: 13, pinky: 17 };

function finger(mcp, pose) {
  const [x, y] = mcp;
  if (pose === "up") return [[x, y], [x, y - 0.06], [x, y - 0.1], [x, y - 0.135]];
  if (pose === "down") return [[x, y], [x, y - 0.05], [x + 0.005, y - 0.02], [x + 0.005, y + 0.02]];
  if (pose === "pinch") return [[x, y], [x, y - 0.06], [x - 0.03, y - 0.075], [x - 0.05, y - 0.07]];
  throw new Error(pose);
}

function hand(poses, { thumb = "in", rotate = 0, scale = 1, at = [0.5, 0.8] } = {}) {
  const pts = new Array(21);
  pts[0] = [0, 0];
  const thumbs = {
    out: [[-0.05, -0.04], [-0.09, -0.08], [-0.12, -0.11], [-0.15, -0.13]],
    in: [[-0.04, -0.04], [-0.05, -0.08], [-0.04, -0.11], [-0.03, -0.12]],
  };
  thumbs[thumb === "pinch" ? "in" : thumb].forEach((p, i) => (pts[1 + i] = p));
  for (const name of Object.keys(MCP)) {
    finger(MCP[name], poses[name] || "down").forEach((p, i) => (pts[BASE[name] + i] = p));
  }
  if (thumb === "pinch") pts[4] = [...pts[8]].map((v, i) => v + (i ? 0.005 : 0.004));
  const c = Math.cos(rotate),
    s = Math.sin(rotate);
  return pts.map(([x, y]) => ({ x: at[0] + (x * c - y * s) * scale, y: at[1] + (x * s + y * c) * scale, z: 0 }));
}

const ALL_UP = { index: "up", middle: "up", ring: "up", pinky: "up" };

test("open palm", () => {
  assert.equal(classify(hand(ALL_UP, { thumb: "out" })).gesture, G.OPEN);
});

test("fist", () => {
  assert.equal(classify(hand({})).gesture, G.FIST);
});

test("peace sign", () => {
  assert.equal(classify(hand({ index: "up", middle: "up" })).gesture, G.PEACE);
});

test("pointing", () => {
  assert.equal(classify(hand({ index: "up" })).gesture, G.POINT);
});

test("pinch (other fingers curled)", () => {
  assert.equal(classify(hand({ index: "pinch" }, { thumb: "pinch" })).gesture, G.PINCH);
});

test("pinch / OK sign (other fingers extended)", () => {
  assert.equal(classify(hand({ index: "pinch", middle: "up", ring: "up", pinky: "up" }, { thumb: "pinch" })).gesture, G.PINCH);
});

test("gestures are invariant to hand size and tilt", () => {
  for (const [rotate, scale] of [
    [0.6, 0.5],
    [-0.7, 1.6],
    [Math.PI, 0.8], // upside down
  ]) {
    const o = { rotate, scale };
    assert.equal(classify(hand(ALL_UP, { ...o, thumb: "out" })).gesture, G.OPEN, `open @${rotate}`);
    assert.equal(classify(hand({}, o)).gesture, G.FIST, `fist @${rotate}`);
    assert.equal(classify(hand({ index: "up", middle: "up" }, o)).gesture, G.PEACE, `peace @${rotate}`);
    assert.equal(classify(hand({ index: "up" }, o)).gesture, G.POINT, `point @${rotate}`);
  }
});

test("palm centre is mirrored for the selfie view", () => {
  const { info } = classify(hand(ALL_UP, { at: [0.2, 0.5] }));
  assert.ok(info.center.x > 0.7, `expected mirrored x, got ${info.center.x}`);
});

test("missing landmarks → none", () => {
  assert.equal(classify(null).gesture, G.NONE);
  assert.equal(classify([]).gesture, G.NONE);
});

test("stabilizer ignores single-frame flicker and confirms held gestures", () => {
  const s = new GestureStabilizer({ confirmMs: 100, releaseMs: 200 });
  let t = 0;
  for (; t < 300; t += 33) s.push(G.OPEN, t);
  assert.equal(s.active, G.OPEN);
  s.push(G.FIST, t); // one noisy frame
  t += 33;
  s.push(G.OPEN, t);
  assert.equal(s.active, G.OPEN, "flicker must not switch");
  for (let k = 0; k < 6; k++, t += 33) s.push(G.FIST, t);
  assert.equal(s.active, G.FIST);
  assert.ok(s.holdTime(t) > 0);
});

test("stabilizer releases to none only after the release delay", () => {
  const s = new GestureStabilizer({ confirmMs: 100, releaseMs: 300 });
  let t = 0;
  for (; t < 200; t += 33) s.push(G.PEACE, t);
  const lastPeace = t;
  for (; t < lastPeace + 250; t += 33) s.push(G.NONE, t);
  assert.equal(s.active, G.PEACE);
  for (; t < lastPeace + 450; t += 33) s.push(G.NONE, t);
  assert.equal(s.active, G.NONE);
});

test("swipe detector: fast horizontal move triggers once, slow drift does not", () => {
  const sw = new SwipeDetector({ windowMs: 300, minDist: 0.2, cooldownMs: 500 });
  let fired = 0;
  for (let i = 0; i <= 8; i++) fired += Math.abs(sw.push(0.3 + i * 0.04, 0.5, i * 30));
  assert.equal(fired, 1);
  const slow = new SwipeDetector({ windowMs: 300, minDist: 0.2 });
  let f2 = 0;
  for (let i = 0; i <= 60; i++) f2 += Math.abs(slow.push(0.3 + i * 0.005, 0.5, i * 30));
  assert.equal(f2, 0);
});

test("one-euro filter smooths jitter", () => {
  const f = new OneEuro({ minCutoff: 1, beta: 0 });
  let out = 0;
  for (let i = 0; i < 60; i++) out = f.filter(0.5 + (i % 2 ? 0.05 : -0.05), i * 33);
  assert.ok(Math.abs(out - 0.5) < 0.03, `filtered ${out}`);
});
