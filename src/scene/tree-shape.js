// Geometry of the tree silhouette and of the finale shapes (heart / star).
// Pure maths, shared by foliage, lights, ornaments and the finale.
import { rng } from "../core/anim.js";

export const TREE = {
  yBase: 2.6, // lowest branches
  yTop: 25.2, // tip
  radius: 10.2, // outer radius of the lowest tier
  tiers: 9,
  trunkTop: 7,
};
TREE.height = TREE.yTop - TREE.yBase;
TREE.tierH = TREE.height / TREE.tiers;
TREE.center = TREE.yBase + TREE.height * 0.42;

/** Outer radius of tier k (0 = bottom). */
export function tierRadius(k) {
  const t = k / TREE.tiers;
  return TREE.radius * Math.pow(1 - t, 1.05) + 0.35;
}

/** Height where tier k's branches leave the trunk and where their tips droop to. */
export function tierHeights(k) {
  const bottom = TREE.yBase + k * TREE.tierH;
  return { attach: bottom + TREE.tierH * 1.05, tip: bottom + TREE.tierH * 0.05, bottom };
}

/**
 * A point on a branch of tier k at angle `a` and normalised distance s (0 trunk → 1 tip).
 * Branches leave the trunk slightly upward, then droop, with the tip curling up a little.
 */
export function branchPoint(k, a, s, lengthScale = 1, out = { x: 0, y: 0, z: 0 }) {
  const { attach, tip } = tierHeights(k);
  const L = tierRadius(k) * lengthScale;
  const drop = (attach - tip) * (0.75 + 0.25 * lengthScale);
  const r = 0.25 + L * s;
  const y = attach - drop * Math.pow(s, 1.5) + drop * 0.18 * Math.pow(s, 4) - drop * 0.06 * Math.sin(Math.PI * s);
  out.x = Math.cos(a) * r;
  out.z = Math.sin(a) * r;
  out.y = y;
  return out;
}

/** Approximate outer silhouette radius at height y (used by lights and garland). */
export function silhouetteRadius(y) {
  const rel = (y - TREE.yBase) / TREE.tierH;
  if (rel <= 0) return tierRadius(0);
  const k = Math.min(TREE.tiers - 1, Math.floor(rel));
  const local = rel - k; // 0 = tier bottom (widest), 1 = top of tier
  const rOut = tierRadius(k);
  const rNext = tierRadius(k + 1) * 0.92;
  const r = rOut + (rNext - rOut) * Math.pow(local, 0.75);
  return Math.max(0.15, r * (y > TREE.yTop - 0.6 ? 0.4 : 1));
}

// ---------- finale shapes ----------
function heartOutline(n = 220) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    const x = 16 * Math.pow(Math.sin(t), 3);
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    pts.push([x, y]);
  }
  return { pts, cx: 0, cy: 0.5, scale: 0.66, oy: 15.2 };
}

function starOutline() {
  const pts = [];
  const n = 5;
  const per = 24;
  for (let i = 0; i < n * 2; i++) {
    const r0 = i % 2 === 0 ? 16 : 6.6;
    const r1 = i % 2 === 0 ? 6.6 : 16;
    const a0 = (i / (n * 2)) * Math.PI * 2 + Math.PI / 2;
    const a1 = ((i + 1) / (n * 2)) * Math.PI * 2 + Math.PI / 2;
    for (let j = 0; j < per; j++) {
      const u = j / per;
      const x0 = Math.cos(a0) * r0,
        y0 = Math.sin(a0) * r0;
      const x1 = Math.cos(a1) * r1,
        y1 = Math.sin(a1) * r1;
      pts.push([x0 + (x1 - x0) * u, y0 + (y1 - y0) * u]);
    }
  }
  return { pts, cx: 0, cy: 0, scale: 0.68, oy: 14.5 };
}

const OUTLINES = { heart: heartOutline(), star: starOutline() };

/** Top of the finale shape in world units (for placing the star above it). */
export function shapeTop(shape) {
  const o = OUTLINES[shape] || OUTLINES.heart;
  let maxY = -Infinity;
  for (const [, y] of o.pts) maxY = Math.max(maxY, y);
  return (maxY - o.cy) * o.scale + o.oy;
}

/**
 * Returns a sampler(out, mode) that writes a random point of the shape into out:
 * mode "volume" fills the puffy 3D shape, "outline" stays on the contour.
 */
export function shapeSampler(shape, seed = 7) {
  const o = OUTLINES[shape] || OUTLINES.heart;
  const rand = rng(seed);
  const n = o.pts.length;
  return (out, mode = "volume", u = rand()) => {
    const f = u * n;
    const i = Math.floor(f) % n;
    const j = (i + 1) % n;
    const w = f - Math.floor(f);
    const ex = o.pts[i][0] + (o.pts[j][0] - o.pts[i][0]) * w - o.cx;
    const ey = o.pts[i][1] + (o.pts[j][1] - o.pts[i][1]) * w - o.cy;
    const k = mode === "outline" ? 1 : Math.sqrt(rand()) * 0.98;
    const depth = mode === "outline" ? 0.4 : Math.sqrt(Math.max(0, 1 - k * k)) * 3.2 + 0.25;
    out.x = ex * k * o.scale;
    out.y = ey * k * o.scale + o.oy;
    out.z = (rand() * 2 - 1) * depth;
    return out;
  };
}
