// Pure hand-gesture logic (no DOM, no MediaPipe) so it can be unit-tested.
// Input: 21 MediaPipe hand landmarks {x, y, z} in normalised image coordinates.
//
// Finger state uses ratios relative to the palm size, so it works at any
// distance from the camera and with the hand tilted (unlike comparing raw y).

export const G = {
  NONE: "none",
  OPEN: "open",
  FIST: "fist",
  PINCH: "pinch",
  PEACE: "peace",
  POINT: "point",
};

export const GESTURE_INFO = {
  open: { icon: "✋", label: "Xòe tay" },
  fist: { icon: "✊", label: "Nắm tay" },
  pinch: { icon: "🤏", label: "Chụm tay" },
  peace: { icon: "✌️", label: "Chữ V" },
  point: { icon: "☝️", label: "Chỉ tay" },
  none: { icon: "🖐", label: "Thả lỏng" },
};

const d2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

const FINGERS = {
  index: [5, 6, 7, 8],
  middle: [9, 10, 11, 12],
  ring: [13, 14, 15, 16],
  pinky: [17, 18, 19, 20],
};

/** 0 = curled … 1 = straight, from how far the tip is from the wrist vs the PIP joint. */
function extension(lm, [mcp, pip, , tip]) {
  const w = lm[0];
  const ratio = d2(w, lm[tip]) / Math.max(1e-6, d2(w, lm[pip]));
  // straightness: angle between MCP→PIP and PIP→TIP
  const ax = lm[pip].x - lm[mcp].x,
    ay = lm[pip].y - lm[mcp].y;
  const bx = lm[tip].x - lm[pip].x,
    by = lm[tip].y - lm[pip].y;
  const cos = (ax * bx + ay * by) / Math.max(1e-6, Math.hypot(ax, ay) * Math.hypot(bx, by));
  const byRatio = (ratio - 0.95) / (1.45 - 0.95);
  const byAngle = (cos + 0.2) / 1.1;
  return Math.max(0, Math.min(1, byRatio * 0.65 + byAngle * 0.35));
}

export function analyzeHand(lm) {
  const palm = Math.max(1e-6, d2(lm[0], lm[9]));
  const ext = {};
  for (const [name, idx] of Object.entries(FINGERS)) ext[name] = extension(lm, idx);
  const thumbOut = d2(lm[4], lm[5]) / palm; // thumb tip far from index base
  ext.thumb = Math.max(0, Math.min(1, (thumbOut - 0.45) / 0.45));
  const pinch = d2(lm[4], lm[8]) / palm;
  // palm centre (average of wrist + MCPs), mirrored so it matches the selfie view
  const cx = (lm[0].x + lm[5].x + lm[9].x + lm[13].x + lm[17].x) / 5;
  const cy = (lm[0].y + lm[5].y + lm[9].y + lm[13].y + lm[17].y) / 5;
  return { ext, pinch, palm, center: { x: 1 - cx, y: cy }, tip: { x: 1 - lm[8].x, y: lm[8].y } };
}

const UP = 0.62; // finger considered extended
const DOWN = 0.38; // finger considered curled

/** Classify a single frame. Returns one of G.*. */
export function classify(lm) {
  if (!lm || lm.length < 21) return { gesture: G.NONE, info: null };
  const info = analyzeHand(lm);
  const { ext, pinch } = info;
  const up = (f) => ext[f] >= UP;
  const down = (f) => ext[f] <= DOWN;
  const fours = ["index", "middle", "ring", "pinky"];
  const nUp = fours.filter(up).length;
  const nDown = fours.filter(down).length;

  let gesture = G.NONE;
  if (nDown === 4 && pinch > 0.32) gesture = G.FIST;
  else if (pinch < 0.3 && ext.index > 0.15 && !(nUp >= 3 && pinch > 0.22)) gesture = G.PINCH;
  else if (nUp === 4) gesture = G.OPEN;
  else if (up("index") && up("middle") && down("ring") && down("pinky")) gesture = G.PEACE;
  else if (up("index") && down("middle") && down("ring") && down("pinky")) gesture = G.POINT;
  else if (nDown === 4) gesture = G.FIST;
  return { gesture, info };
}

/**
 * Smooths the per-frame classification over time:
 *  - a new gesture must be seen for `confirmMs` before it becomes active,
 *  - the active gesture survives `releaseMs` of noise before dropping,
 *  - `holdTime` reports how long the active gesture has been held.
 */
export class GestureStabilizer {
  constructor({ confirmMs = 140, releaseMs = 220 } = {}) {
    this.confirmMs = confirmMs;
    this.releaseMs = releaseMs;
    this.active = G.NONE;
    this.activeSince = 0;
    this._cand = G.NONE;
    this._candSince = 0;
    this._lastSeenActive = 0;
  }

  push(gesture, now) {
    if (gesture === this.active) {
      this._lastSeenActive = now;
      this._cand = gesture;
      this._candSince = now;
      return { changed: false, gesture: this.active };
    }
    if (gesture !== this._cand) {
      this._cand = gesture;
      this._candSince = now;
    }
    const confirmed = now - this._candSince >= this.confirmMs;
    const expired = now - this._lastSeenActive >= this.releaseMs;
    if (confirmed && (expired || gesture !== G.NONE)) {
      const prev = this.active;
      this.active = gesture;
      this.activeSince = now;
      this._lastSeenActive = now;
      return { changed: true, gesture, prev };
    }
    return { changed: false, gesture: this.active };
  }

  holdTime(now) {
    return this.active === G.NONE ? 0 : now - this.activeSince;
  }

  reset() {
    this.active = this._cand = G.NONE;
    this.activeSince = this._candSince = this._lastSeenActive = 0;
  }
}

/** Detects quick horizontal hand swipes from a stream of palm positions. */
export class SwipeDetector {
  constructor({ windowMs = 280, minDist = 0.22, cooldownMs = 650 } = {}) {
    this.windowMs = windowMs;
    this.minDist = minDist;
    this.cooldownMs = cooldownMs;
    this.hist = [];
    this.lastSwipe = -Infinity;
  }

  push(x, y, now) {
    this.hist.push({ x, y, t: now });
    while (this.hist.length && now - this.hist[0].t > this.windowMs) this.hist.shift();
    if (now - this.lastSwipe < this.cooldownMs || this.hist.length < 3) return 0;
    const a = this.hist[0];
    const dx = x - a.x;
    const dy = y - a.y;
    if (Math.abs(dx) >= this.minDist && Math.abs(dy) < Math.abs(dx) * 0.6) {
      this.lastSwipe = now;
      this.hist.length = 0;
      return Math.sign(dx); // +1 = to the right (in the mirrored view)
    }
    return 0;
  }

  reset() {
    this.hist.length = 0;
  }
}

/** One-Euro filter: low jitter when still, low lag when moving fast. */
export class OneEuro {
  constructor({ minCutoff = 1.2, beta = 0.02, dCutoff = 1.0 } = {}) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.x = null;
    this.dx = 0;
    this.t = 0;
  }
  static alpha(cutoff, dt) {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }
  filter(value, tMs) {
    if (this.x === null) {
      this.x = value;
      this.t = tMs;
      return value;
    }
    const dt = Math.max(1e-3, (tMs - this.t) / 1000);
    this.t = tMs;
    const dx = (value - this.x) / dt;
    this.dx += OneEuro.alpha(this.dCutoff, dt) * (dx - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += OneEuro.alpha(cutoff, dt) * (value - this.x);
    return this.x;
  }
  reset() {
    this.x = null;
    this.dx = 0;
  }
}
