// AUTOMATIC DESIGN FIT, step 2 (FIXER21 2026-12-11, 14 Dec: design pictures and bottoms): ONE upload path for every model
// that has a clean print map per part (its data's `fit`, made once in Blender by reflat/reflat.py). An upload is read into
// its named pieces and each piece is laid onto its part's own flat map, so the piece's outline lies on the part's seams:
//  - a factory print layout: its panels (front, back, each sleeve, each leg) and the bands drawn with them (collar over the
//    front, hem bands under the bodies, cuffs under the sleeves, the waistband over a leg);
//  - a design picture (the garment's front and back drawn flat, the AI designer's pictures): each side's body, cut from its
//    sleeves at the armholes, and its sleeves as seen from that side; its neckline, cuffs and hem give the trims' colours;
//  - an AI mockup in a scene: the garments cut out of the scene (mockupPage).
// Tops: body, sleeves, collar, cuffs, waistband. Bottoms: each leg from a leg panel, or the whole front / back of the legs
// from a front / back (a top's picture on tights shows its front on their front, its back on their back).
// Used ONLY for uploads: the model's old print map (tiles, presets, patterns, marks) is untouched; the geometry only gets
// its own print places while the upload is on (data only, shape untouched).
import * as THREE from 'three';
import { bleed, drawingSides, sleevedShape, lineColour, panelColour } from './layout-warp.js';
import { findPanels } from './layout.js';
import { pageBackground, readPanel, rowAt, pieceCanvas, plainPiece, canvasOf, frontMarks, bodySides } from './varsitylayout.js';

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const FITS = new WeakMap();
const LEG = /^leg[LR]$/;
// (FIXER41 28 Dec: a sleeve's cuff band evened out where it meets its own sleeve under an upload, as a collar is (fitLayout, `neck`).
// false turns that off alone.)
const CUFF_EDGES = true;
// (How the model's pieces are grouped: each part on each side (a jacket's two fronts one group); `legs`: both legs' fronts as
// one group, both backs as another, for a front / back picture on bottoms.)
const PART_KEY = (I) => (I && !['inside', 'welt', 'trim', 'hood'].includes(I.label) ? I.label + '|' + I.half : null);
const LEGS_KEY = (I) => (I && (LEG.test(I.label) || I.label === 'waist' || /^cuff[LR]$/.test(I.label)) ? 'legs|' + I.half : PART_KEY(I));

/** The model's fit, decoded once: { islands, tri (Uint16 per triangle), uv (Float32 per triangle corner, 0..1) }. */
function fitOf(data) {
  if (!data?.fit) return null;
  if (FITS.has(data)) return FITS.get(data);
  const F = data.fit, tri = new Uint16Array(bytes(F.tri).buffer), q = new Uint16Array(bytes(F.uv).buffer), uv = new Float32Array(q.length);
  for (let i = 0; i < q.length; i++) uv[i] = q[i] / 65535;
  // (each piece's first place of every cloth point (by its stored position), for sewing pieces of one group together)
  let seams = null, P = null, DI = null, VK = null;
  if (data.pos && data.idx) {
    const q = new Uint16Array(bytes(data.pos).buffer), I = new Uint16Array(bytes(data.idx).buffer);
    if (I.length === tri.length * 3) {
      // (each cloth point where it is (the data's own places), for a picture laid on the model as seen from its side)
      const lo = data.lo ?? [0, 0, 0], hi = data.hi ?? [1, 1, 1];
      P = new Float32Array(q.length);
      for (let i = 0; i < q.length; i++) { const c = i % 3; P[i] = lo[c] + (q[i] / 65535) * (hi[c] - lo[c]); }
      DI = I;
      VK = new Float64Array(q.length / 3); for (let v = 0; v < VK.length; v++) VK[v] = q[v * 3] * 4294967296 + q[v * 3 + 1] * 65536 + q[v * 3 + 2];
      seams = F.islands.map(() => new Map());
      for (let t = 0; t < tri.length; t++) for (let k = 0; k < 3; k++) { const v = I[t * 3 + k], key = q[v * 3] * 4294967296 + q[v * 3 + 1] * 65536 + q[v * 3 + 2], m = seams[tri[t]]; if (m && !m.has(key)) m.set(key, [uv[(t * 3 + k) * 2], uv[(t * 3 + k) * 2 + 1]]); }
      // (only points more than one piece has)
      const count = new Map();
      for (const m of seams) for (const k of m.keys()) count.set(k, (count.get(k) ?? 0) + 1);
      for (const m of seams) for (const k of [...m.keys()]) if (count.get(k) < 2) m.delete(k);
    }
  }
  // (a model whose flat map came out wrong: a body / sleeve / leg piece far bigger than the model itself)
  let broken = false;
  if (data.lo && data.hi) { const W = data.hi[0] - data.lo[0], H = data.hi[1] - data.lo[1]; broken = F.islands.some((I) => I && I.tris > 500 && /^(body|sleeve[LR]|leg[LR])$/.test(I.label) && (I.w > 1.6 * W || I.h > 1.6 * H)); }
  const out = { islands: F.islands, tri, uv, groupings: new Map(), seams, P, DI, VK, broken };
  FITS.set(data, out);
  return out;
}

/**
 * FIXER34 22 Dec: the small pieces marked inside that are really outer cloth: set into a body's, a sleeve's or a leg's cloth, every
 * edge of their outline shared with its triangles (the converter's strays: the Training tee has 55, some on its sleeves). Each such
 * piece (at most 200 triangles): the outer piece it shares most of its outline with, and its own triangles; null without the
 * model's own places. (FIXER34 22 Dec: a bigger one too (panels of the shorts, the hoodie's front, the puffer vest's quilting:
 * 21 on the fit models), when it faces the same way as the cloth round it along nearly all its outline (85 % of its edges: each
 * edge's own triangle and the outer one on it turned the same way) and most of it faces out, away from the middle of the
 * outer cloth, so a real lining (sewn on at its edge and turned the other way, or turned in towards the body) keeps its plain
 * inside colour.)
 */
function setInOf(F) {
  if (F.setIn !== undefined) return F.setIn;
  F.setIn = null;
  if (!F.P || !F.DI || !F.VK) return null;
  const T = F.tri.length, OUT = /^(body|sleeve[LR]|leg[LR])$/;
  const small = F.islands.map((I) => !!I && I.label === 'inside'), outer = F.islands.map((I) => !!I && OUT.test(I.label));
  // (a number for each point of those pieces (all its copies), so for each of their edges)
  const pid = new Map();
  for (let t = 0; t < T; t++) if (small[F.tri[t]]) for (let k = 0; k < 3; k++) { const key = F.VK[F.DI[t * 3 + k]]; if (!pid.has(key)) pid.set(key, pid.size); }
  const n = pid.size, ek = (a, b) => (a < b ? a * n + b : b * n + a), ids = (t) => [0, 1, 2].map((k) => pid.get(F.VK[F.DI[t * 3 + k]]));
  // (each piece's edges, counted (an edge used once is on its outline), and its triangles; then the outer pieces on each outline edge)
  // (and each triangle's facing (its normal, by its corners' order); per outline edge the piece's own triangle's, and the outer ones' summed)
  const nrm = (t) => { const P = F.P, a = F.DI[t * 3] * 3, b = F.DI[t * 3 + 1] * 3, c = F.DI[t * 3 + 2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2]; return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]; };
  const own = new Map(), on = new Map(), face = new Map(), outFace = new Map();
  for (let t = 0; t < T; t++) { const j = F.tri[t]; if (!small[j]) continue; let m = own.get(j); if (!m) own.set(j, (m = { edges: new Map(), ts: [] })); m.ts.push(t); const q = ids(t), big = F.islands[j].tris > 200, nv = big ? nrm(t) : null; for (let k = 0; k < 3; k++) { const e = ek(q[k], q[(k + 1) % 3]); m.edges.set(e, (m.edges.get(e) ?? 0) + 1); if (big) face.set(e, nv); } }
  for (const m of own.values()) for (const [e, c] of m.edges) if (c === 1) on.set(e, null);
  if (on.size) for (let t = 0; t < T; t++) {
    const j = F.tri[t]; if (!outer[j]) continue;
    const q = ids(t);
    for (let k = 0; k < 3; k++) { const a = q[k], b = q[(k + 1) % 3]; if (a === undefined || b === undefined) continue; const e = ek(a, b); if (!on.has(e)) continue; let s = on.get(e); if (!s) on.set(e, (s = new Set())); s.add(j); if (face.has(e)) { const nv = nrm(t), o = outFace.get(e); if (o) { o[0] += nv[0]; o[1] += nv[1]; o[2] += nv[2]; } else outFace.set(e, nv); } }
  }
  const res = new Map(), near = [];
  let mid = null;
  const bestOf = (by) => { let best = -1; for (const [oj, c] of by) if (best < 0 || c > by.get(best)) best = oj; return best; };
  for (const [j, m] of own) {
    const by = new Map();
    let cnt = 0, set = true;
    for (const [e, c] of m.edges) {
      if (c !== 1) continue;
      const s = on.get(e);
      if (!s) { set = false; break; }
      cnt++;
      for (const oj of s) by.set(oj, (by.get(oj) ?? 0) + 1);
    }
    if (!set || !cnt) continue;
    if (F.islands[j].tris > 200) {
      let agree = 0;
      for (const [e, c] of m.edges) { if (c !== 1) continue; const a = face.get(e), b = outFace.get(e); if (a && b && a[0] * b[0] + a[1] * b[1] + a[2] * b[2] > 0) agree++; }
      if (agree < 0.85 * cnt) continue;
      // (and most of it (70 % of its area) faces away from the middle of the outer cloth, seen from above: a piece turned in
      // towards the body (a hood's inside seen through its opening, the cloth inside an armhole) stays plain)
      if (!mid) { let sx = 0, sz = 0, sn = 0; for (let t = 0; t < T; t++) if (outer[F.tri[t]]) { const i = F.DI[t * 3] * 3; sx += F.P[i]; sz += F.P[i + 2]; sn++; } mid = [sx / (sn || 1), sz / (sn || 1)]; }
      let ao = 0, at = 0;
      for (const t of m.ts) { const nv = nrm(t), i0 = F.DI[t * 3] * 3, i1 = F.DI[t * 3 + 1] * 3, i2 = F.DI[t * 3 + 2] * 3, ar = Math.hypot(...nv); at += ar; if (nv[0] * ((F.P[i0] + F.P[i1] + F.P[i2]) / 3 - mid[0]) + nv[2] * ((F.P[i0 + 2] + F.P[i1 + 2] + F.P[i2 + 2]) / 3 - mid[1]) > 0) ao += ar; }
      if (ao < 0.7 * at) { if (ao >= 0.5 * at) near.push([j, m, by]); continue; }
    }
    res.set(j, { o: bestOf(by), ts: m.ts });
  }
  // (FIXER41 30 Dec: a big piece that misses only the facing-away test, and narrowly (at least half of it faces away), is laid too
  // when the other half of the same strip is: a laid big piece on the model's other half over the same width and height (at least
  // half of the narrower one's, both ways). The puffer vest's arm holes: each one's inside strip is two pieces, the front half's
  // laid with the upload (88 % facing away), the back half's (61 %) left plain, which showed as a grainy strip next to a smooth one.)
  if (near.length) {
    const box = (ts) => { const b = [1e9, -1e9, 1e9, -1e9]; for (const t of ts) for (let k = 0; k < 3; k++) { const i = F.DI[t * 3 + k] * 3; b[0] = Math.min(b[0], F.P[i]); b[1] = Math.max(b[1], F.P[i]); b[2] = Math.min(b[2], F.P[i + 1]); b[3] = Math.max(b[3], F.P[i + 1]); } return b; };
    const lap = (a, b, k) => Math.max(0, Math.min(a[k + 1], b[k + 1]) - Math.max(a[k], b[k])) / Math.max(1e-6, Math.min(a[k + 1] - a[k], b[k + 1] - b[k]));
    const laid = [...res].filter(([k]) => F.islands[k].tris > 200).map(([k, v]) => [k, box(v.ts)]);
    for (const [j, m, by] of near) { const b = box(m.ts); if (laid.some(([k, kb]) => F.islands[k].half !== F.islands[j].half && lap(b, kb, 0) >= 0.5 && lap(b, kb, 2) >= 0.5)) res.set(j, { o: bestOf(by), ts: m.ts }); }
  }
  F.setIn = res;
  return res;
}

/**
 * FIXER25 15 Dec: the body's cloth seen from its side, with the cloth that turns away round its sides rolled out: seen straight on,
 * that cloth was squeezed into a thin strip at the picture's edge (smears down a dress's or a jacket's sides). Where the cloth
 * has turned more than about 55 degrees round from the middle line, the length it has round there beyond its straight-on width is
 * added on, so the picture runs on round to the side seams; the front, as seen straight on, is kept exactly as it was.
 * Per height band (NB) and side (front / back half, left / right): the cloth's mean distance from the band's middle in each
 * of NA angle steps (0 = straight ahead, PI = straight behind), the length round it from the middle line and its x there.
 */
function unrollOf(F) {
  if (F.unroll !== undefined) return F.unroll;
  F.unroll = null;
  if (!F.P || !F.DI) return null;
  const NB = 40, NA = 36, body = F.islands.map((I) => !!I && I.label === 'body');
  let y0 = 1e9, y1 = -1e9;
  for (let t = 0; t < F.tri.length; t++) if (body[F.tri[t]]) for (let k = 0; k < 3; k++) { const y = F.P[F.DI[t * 3 + k] * 3 + 1]; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (!(y1 > y0)) return null;
  const bandOf = (y) => Math.min(NB - 1, Math.max(0, Math.floor(((y - y0) / (y1 - y0)) * NB)));
  // (each band's middle front to back: halfway between its frontmost and backmost cloth)
  const zlo = new Float32Array(NB).fill(1e9), zhi = new Float32Array(NB).fill(-1e9);
  for (let t = 0; t < F.tri.length; t++) if (body[F.tri[t]]) for (let k = 0; k < 3; k++) { const i = F.DI[t * 3 + k] * 3, b = bandOf(F.P[i + 1]), z = F.P[i + 2]; if (z < zlo[b]) zlo[b] = z; if (z > zhi[b]) zhi[b] = z; }
  const cz = Float32Array.from(zlo, (z, b) => (zhi[b] >= z ? (z + zhi[b]) / 2 : NaN));
  for (let b = 0; b < NB; b++) if (Number.isNaN(cz[b])) for (let d = 1; d < NB; d++) { const o = [b - d, b + d].find((x) => x >= 0 && x < NB && !Number.isNaN(cz[x])); if (o !== undefined) { cz[b] = cz[o]; break; } }
  // (distance from the middle per band, half, side and angle step)
  const key = (b, h, s, a) => ((b * 2 + h) * 2 + s) * NA + a, sum = new Float32Array(NB * 4 * NA), cnt = new Uint32Array(NB * 4 * NA);
  const angle = (x, z, b, h) => Math.atan2(Math.abs(x), (z - cz[b]) * (h ? -1 : 1));
  for (let t = 0; t < F.tri.length; t++) {
    const j = F.tri[t]; if (!body[j]) continue;
    const h = F.islands[j].half ? 1 : 0;
    for (let k = 0; k < 3; k++) {
      const i = F.DI[t * 3 + k] * 3, x = F.P[i], z = F.P[i + 2], b = bandOf(F.P[i + 1]), a = Math.min(NA - 1, Math.floor((angle(x, z, b, h) / Math.PI) * NA)), c = key(b, h, x < 0 ? 0 : 1, a);
      sum[c] += Math.hypot(x, z - cz[b]); cnt[c]++;
    }
  }
  // (the length round from the middle line to each angle step's start, per band, half and side; steps with no cloth take
  // their neighbours' distance)
  const arc = new Float32Array(NB * 4 * (NA + 1)), ax = new Float32Array(NB * 4 * (NA + 1));
  for (let b = 0; b < NB; b++) for (let h = 0; h < 2; h++) for (let s = 0; s < 2; s++) {
    const r = new Float32Array(NA);
    for (let a = 0; a < NA; a++) { const c = key(b, h, s, a); r[a] = cnt[c] ? sum[c] / cnt[c] : NaN; }
    for (let a = 0; a < NA; a++) if (Number.isNaN(r[a])) { let lo = a - 1, hi = a + 1; while (lo >= 0 && Number.isNaN(r[lo])) lo--; while (hi < NA && Number.isNaN(r[hi])) hi++; r[a] = lo >= 0 && hi < NA ? (r[lo] + r[hi]) / 2 : lo >= 0 ? r[lo] : hi < NA ? r[hi] : 0; }
    const base = ((b * 2 + h) * 2 + s) * (NA + 1), da = Math.PI / NA;
    let L = 0, px = 0, pz = r[0];
    arc[base] = 0; ax[base] = 0;
    for (let a = 0; a < NA; a++) { const th = (a + 1) * da, ra = a + 1 < NA ? (r[a] + r[a + 1]) / 2 : r[a], x = ra * Math.sin(th), z = ra * Math.cos(th); L += Math.hypot(x - px, z - pz); px = x; pz = z; arc[base + a + 1] = L; ax[base + a + 1] = x; }
  }
  // (only where the cloth turns away to the side (more than AC steps round): the length it has round there beyond its straight-on
  // width, added on; the front, as seen straight on, is kept exactly as it was (its badge and wordmark unchanged))
  const AC = Math.round(NA * 0.3);
  const extra = (x, z, b, h) => {
    const s = x < 0 ? 0 : 1, f = (angle(x, z, b, h) / Math.PI) * NA;
    if (f <= AC) return 0;
    const a = Math.min(NA - 1, Math.floor(f)), base = ((b * 2 + h) * 2 + s) * (NA + 1), w = f - a;
    const L = arc[base + a] + (arc[base + a + 1] - arc[base + a]) * w, X = ax[base + a] + (ax[base + a + 1] - ax[base + a]) * w;
    return Math.max(0, L - arc[base + AC] - (X - ax[base + AC]));
  };
  // (FIXER27 15 Dec: where the cloth has turned away, its place round the body from the band's own smooth shape (the length round
  // to its angle), no longer its own x plus that: creases in a side wall moved each point in and out, and the picture's stripes
  // wiggled there; blended in over 3 angle steps past AC so the front stays exactly as it was)
  const rolled = (x, z, b, h) => {
    const s = x < 0 ? 0 : 1, f = (angle(x, z, b, h) / Math.PI) * NA, own = Math.abs(x) + extra(x, z, b, h);
    if (f <= AC) return own;
    const a = Math.min(NA - 1, Math.floor(f)), base = ((b * 2 + h) * 2 + s) * (NA + 1), w = f - a;
    const smooth = ax[base + AC] + arc[base + a] + (arc[base + a + 1] - arc[base + a]) * w - arc[base + AC], k = Math.min(1, (f - AC) / 3);
    return own * (1 - k) + smooth * k;
  };
  // (FIXER27 15 Dec: each band's rolled-out cloth brought in to one side line: per band, half and side, where its cloth reaches
  // when rolled out (95 % of its points); a band reaching past the body's usual reach (the middle over its 15-80 % height) has
  // its turned-away part (past the straight-on width) drawn in to it, so the side seam lies on one straight line, which falls on
  // the picture's edge; the bands' reaches differed, and their cloth went past the picture by different amounts (stepped sides))
  const reachKey = (b, h, s) => (b * 2 + h) * 2 + s, reach = Array.from({ length: NB * 4 }, () => []);
  for (let t = 0; t < F.tri.length; t++) {
    const j = F.tri[t]; if (!body[j]) continue;
    const h = F.islands[j].half ? 1 : 0;
    for (let k = 0; k < 3; k++) { const i = F.DI[t * 3 + k] * 3, x = F.P[i], z = F.P[i + 2], b = bandOf(F.P[i + 1]); reach[reachKey(b, h, x < 0 ? 0 : 1)].push(rolled(x, z, b, h)); }
  }
  const M = reach.map((l) => (l.length >= 8 ? Float64Array.from(l).sort()[Math.floor(0.95 * (l.length - 1))] : 0));
  const S = [0, 1, 2, 3].map((hs) => { const l = []; for (let b = Math.floor(0.15 * NB); b <= Math.floor(0.8 * NB); b++) if (M[b * 4 + hs] > 0) l.push(M[b * 4 + hs]); return l.length ? l.sort((p, q) => p - q)[l.length >> 1] : 0; });
  // (only on a top with no sleeves (singlet, bib, dress, vest): its sides show whole; a sleeved top's sides lie under its arms,
  // and drawing them in there made its back's picture larger)
  const sleeveless = !F.islands.some((I) => I && /^sleeve[LR]$/.test(I.label)) || F.islands.some((I) => I?.hold);   /* FIXER27: or a body marked `hold` by reflat (the women's fitness top: its arms hang clear of its sides) */
  const squeeze = (R, b, h, s) => {
    if (!sleeveless) return R;
    const k = reachKey(b, h, s), A = ax[k * (NA + 1) + AC], m = M[k], lim = S[h * 2 + s];
    return lim > A && m > lim && R > A ? A + ((R - A) * (lim - A)) / (m - A) : R;
  };
  // (between two bands' middles: both bands' lengths blended, so the picture runs on smoothly up the body)
  F.unroll = (x, y, z, half) => {
    const h = half ? 1 : 0, s = x < 0 ? 0 : 1, fy = Math.min(NB - 1, Math.max(0, ((y - y0) / (y1 - y0)) * NB - 0.5)), b = Math.floor(fy), w = fy - b, c = Math.min(NB - 1, b + 1);
    const R = squeeze(rolled(x, z, b, h), b, h, s) * (1 - w) + squeeze(rolled(x, z, c, h), c, h, s) * w;
    return x < 0 ? -R : R;
  };
  return F.unroll;
}

/**
 * The model's pieces grouped (`keyOf`): pieces of one group laid side by side as seen from their side (their boxes ox, oy,
 * w, h in metres, y up; the back as seen from behind). Per group: its box, its outline per row (its first and last x in NB
 * rows, smoothed) and a sample of its points; per piece its group. `gxy`: a place on a piece as a part of its group's box.
 */
function groupsOf(F, name, keyOf, proj = false) {
  proj = proj && !!F.P;
  name += proj ? '|proj' : '';
  if (F.groupings.has(name)) return F.groupings.get(name);
  const NB = 64, groups = new Map();
  F.islands.forEach((I, j) => {
    const k = keyOf(I);
    if (!k || (!proj && I.ox === undefined)) return;
    const g = groups.get(k) ?? groups.set(k, { key: k, x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9, lo: new Float32Array(NB).fill(2), hi: new Float32Array(NB).fill(-1), pts: [] }).get(k);
  });
  const gOf = F.islands.map((I) => groups.get(keyOf(I)) ?? null);
  // (Pieces of one group sewn to each other (both legs' fronts at the middle seam) laid so their shared seam points meet: each
  // is moved by the mean gap of the points it shares with the pieces placed before it, the biggest first. Their boxes at true
  // size round their middles overlapped there, and the picture's middle showed twice.)
  const shift = F.islands.map(() => [0, 0]);
  if (F.seams) for (const g of new Set(gOf.filter(Boolean))) {
    const legH = Math.max(0, ...F.islands.map((I, j) => (gOf[j] === g && I.ox !== undefined && LEG.test(I.label ?? '') ? I.h : 0)));
    const legFirst = name === 'legs' ? (j) => (F.islands[j].label === 'waist' && F.islands[j].h > 0.6 * legH ? 1 : 0) : () => 0;   /* FIXER28 17 Dec */
    const js = F.islands.map((I, j) => j).filter((j) => gOf[j] === g && F.islands[j].ox !== undefined).sort((a, b) => legFirst(a) - legFirst(b) || F.islands[b].tris - F.islands[a].tris);
    if (js.length < 2) continue;
    const placed = [js[0]], rest = new Set(js.slice(1)), at = (j, k) => { const [u, v] = F.seams[j].get(k), I = F.islands[j]; return [I.ox + u * I.w + shift[j][0], I.oy + v * I.h + shift[j][1]]; };
    for (let more = true; more && rest.size;) {
      more = false;
      for (const j of rest) {
        let dx = 0, dy = 0, n = 0;
        for (const p of placed) { const small = F.seams[j].size < F.seams[p].size ? F.seams[j] : F.seams[p]; for (const k of small.keys()) if (F.seams[j].has(k) && F.seams[p].has(k)) { const a = at(p, k), b = at(j, k); dx += a[0] - b[0]; dy += a[1] - b[1]; n++; } }
        if (n < 4) continue;
        shift[j] = [shift[j][0] + dx / n, shift[j][1] + dy / n]; placed.push(j); rest.delete(j); more = true;
      }
    }
    // (FIXER27 15 Dec: how far apart the group's big pieces still are along the seams they share, laid so (the middle gap,
    // metres): a body made as a patchwork (the raglan tee's back: one big piece round three smaller ones) whose flat pieces
    // cannot meet, so a picture laid on them broke at their edges; such a group is laid as seen instead (fitLayout))
    if (!proj) {
      const gaps = [], big = placed.filter((j) => F.islands[j].tris > 300);
      for (let a = 0; a < big.length; a++) for (let b = a + 1; b < big.length; b++) {
        const A = F.seams[big[a]], B = F.seams[big[b]], small = A.size < B.size ? A : B;
        for (const k of small.keys()) if (A.has(k) && B.has(k)) { const p = at(big[a], k), q = at(big[b], k); gaps.push(Math.hypot(p[0] - q[0], p[1] - q[1])); }
      }
      g.gap = gaps.length >= 20 ? gaps.sort((p, q) => p - q)[gaps.length >> 1] : 0;
      // (and is one of its big pieces set into the biggest (60 % of its edge on it): a patch, not a side-by-side panel)
      g.patch = false;
      if (g.gap > 0.02 && F.VK && big.length > 1) {
        const own = new Set(), edges = new Map();
        for (let t = 0; t < F.tri.length; t++) if (F.tri[t] === big[0]) for (let k = 0; k < 3; k++) own.add(F.VK[F.DI[t * 3 + k]]);
        for (let t = 0; t < F.tri.length; t++) { const j = F.tri[t]; if (j === big[0] || !big.includes(j)) continue; for (let k = 0; k < 3; k++) { const a = F.VK[F.DI[t * 3 + k]], b = F.VK[F.DI[t * 3 + ((k + 1) % 3)]], m = edges.get(j) ?? edges.set(j, new Map()).get(j), key = a < b ? a + ',' + b : b + ',' + a; m.set(key, (m.get(key) ?? 0) + 1); } }
        for (const m of edges.values()) {
          const rim = new Set();
          for (const [key, n] of m) if (n === 1) for (const s of key.split(',')) rim.add(+s);
          let on = 0; for (const s of rim) if (own.has(s)) on++;
          if (rim.size && on >= 0.6 * rim.size) g.patch = true;
        }
      }
    }
  }
  // (`c`: the triangle corner; `proj`: seen from its side, the point's own place, x turned round for the back)
  const ur = proj ? unrollOf(F) : null;   /* FIXER25: the body's cloth rolled out round the body */
  const view = proj
    ? (j, u, v, c) => { const i = F.DI[c] * 3, I = F.islands[j], x = ur && I.label === 'body' ? ur(F.P[i], F.P[i + 1], F.P[i + 2], I.half) : F.P[i]; return [I.half ? -x : x, F.P[i + 1]]; }
    : (j, u, v) => { const I = F.islands[j]; return [I.ox + u * I.w + shift[j][0], I.oy + v * I.h + shift[j][1]]; };
  if (proj) {
    for (let t = 0; t < F.tri.length; t++) { const j = F.tri[t], g = gOf[j]; if (!g) continue; for (let k = 0; k < 3; k++) { const [X, Y] = view(j, 0, 0, t * 3 + k); if (X < g.x0) g.x0 = X; if (X > g.x1) g.x1 = X; if (Y < g.y0) g.y0 = Y; if (Y > g.y1) g.y1 = Y; } }
  }
  // (FIXER27 15 Dec: on a model whose sleeves are laid row by row (reflat's `rows`), a sleeve piece whose flat map came out many
  // times bigger than its own cloth (a sleeve's cuff ring unrolled into a long arc: the women's fitness top) is left out of its group's box and rows; its box made the group several times too wide, and the
  // sleeve beside it was laid by a tiny part of it)
  const wild = F.islands.map(() => false);
  if (!proj && F.P && F.islands.some((I) => I?.rows)) {
    const bb = F.islands.map(() => [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]);
    for (let t = 0; t < F.tri.length; t++) { const b = bb[F.tri[t]]; for (let k = 0; k < 3; k++) { const i = F.DI[t * 3 + k] * 3; for (let c = 0; c < 3; c++) { b[c] = Math.min(b[c], F.P[i + c]); b[c + 3] = Math.max(b[c + 3], F.P[i + c]); } } }
    F.islands.forEach((I, j) => { if (!I || I.ox === undefined || !/^sleeve[LR]$/.test(I.label)) return; const b = bb[j], d3 = Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]); wild[j] = d3 > 0 && Math.hypot(I.w, I.h) > 4 * d3; });
  }
  if (!proj) F.islands.forEach((I, j) => { const g = gOf[j]; if (!g || I.ox === undefined || wild[j]) return; const [sx, sy] = shift[j]; g.x0 = Math.min(g.x0, I.ox + sx); g.y0 = Math.min(g.y0, I.oy + sy); g.x1 = Math.max(g.x1, I.ox + I.w + sx); g.y1 = Math.max(g.y1, I.oy + I.h + sy); });
  const gxy = (j, u, v, c) => { const g = gOf[j], [X, Y] = view(j, u, v, c); return [(X - g.x0) / ((g.x1 - g.x0) || 1), (Y - g.y0) / ((g.y1 - g.y0) || 1)]; };
  const step = Math.max(1, Math.floor(F.tri.length / 40000));
  for (let t = 0; t < F.tri.length; t++) {
    const j = F.tri[t], g = gOf[j];
    if (!g || F.islands[j].tris < 60 || wild[j]) continue;
    for (let k = 0; k < 3; k++) {
      const u = F.uv[(t * 3 + k) * 2], v = F.uv[(t * 3 + k) * 2 + 1], [x, y] = gxy(j, u, v, t * 3 + k), b = Math.min(NB - 1, Math.max(0, Math.floor(y * NB)));
      if (x < g.lo[b]) g.lo[b] = x;
      if (x > g.hi[b]) g.hi[b] = x;
      if (k === 0 && t % step === 0) g.pts.push(view(j, u, v, t * 3 + k));
    }
  }
  for (const g of groups.values()) {
    for (let b = 0; b < NB; b++) if (g.hi[b] < 0) for (let d = 1; d < NB; d++) { const j = [b - d, b + d].find((x) => x >= 0 && x < NB && g.hi[x] >= 0); if (j !== undefined) { g.lo[b] = g.lo[j]; g.hi[b] = g.hi[j]; break; } }
    const med = (a) => Float32Array.from(a, (_, b) => { const w = []; for (let d = -3; d <= 3; d++) w.push(a[Math.min(NB - 1, Math.max(0, b + d))]); return w.sort((p, q) => p - q)[3]; });
    g.lo = med(g.lo); g.hi = med(g.hi);
    g.row = (y) => { const f = Math.min(NB - 1, Math.max(0, y * NB - 0.5)), b = Math.floor(f), c = Math.min(NB - 1, b + 1), s = f - b; return [g.lo[b] * (1 - s) + g.lo[c] * s, g.hi[b] * (1 - s) + g.hi[c] * s]; };
    // (its sides: the median of its middle rows, 15-80 % up)
    const ls = [], hs = [];
    for (let s = 0.15; s <= 0.8; s += 0.01) { const [a, c] = g.row(s); ls.push(a); hs.push(c); }
    const md = (l) => l.sort((p, q) => p - q)[l.length >> 1];
    g.sides = [md(ls), md(hs)];
  }
  const out = { gOf, gxy, view, groups };
  F.groupings.set(name, out);
  return out;
}

/**
 * A group's long line as seen from its side (screen way up: y down), for a sleeve seen in a picture: its direction `d` from
 * its armhole end (the end nearer the body's middle) to its far end, `n` square to it, where its points lie along (t) and
 * across (s) it.
 */
function axisOf(g) {
  if (g.axis) return g.axis;
  const P = g.pts.map(([x, y]) => [x, -y]), N = P.length || 1;
  const mx = P.reduce((s, p) => s + p[0], 0) / N, my = P.reduce((s, p) => s + p[1], 0) / N;
  let sxx = 0, sxy = 0, syy = 0;
  for (const [x, y] of P) { sxx += (x - mx) ** 2; sxy += (x - mx) * (y - my); syy += (y - my) ** 2; }
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  let d = [Math.cos(th), Math.sin(th)];
  const proj = (p, a) => (p[0] - mx) * a[0] + (p[1] - my) * a[1];
  let ts = P.map((p) => proj(p, d));
  const t0 = Math.min(...ts), t1 = Math.max(...ts), r = t1 - t0 || 1;
  const endX = (lo) => { const e = P.filter((p, i) => (lo ? ts[i] < t0 + 0.12 * r : ts[i] > t1 - 0.12 * r)); return e.reduce((s, p) => s + Math.abs(p[0]), 0) / (e.length || 1); };
  if (endX(false) < endX(true)) { d = [-d[0], -d[1]]; ts = ts.map((t) => -t); }
  const n = [-d[1], d[0]], ss = P.map((p) => proj(p, n)).sort((a, b) => a - b), q = (f) => ss[Math.min(ss.length - 1, Math.floor(f * (ss.length - 1)))];
  g.axis = { mx, my, d, n, tA: Math.min(...ts), tC: Math.max(...ts), sc: (q(0.05) + q(0.95)) / 2, w: q(0.95) - q(0.05) || 1e-3 };
  return g.axis;
}

/** Does this model take uploads the one way (its data has a fit that matches its drawn triangles)? */
export function fitReady(tripo) {
  const f = fitOf(tripo?.data);
  return !!(f && tripo.geometry?.index && (tripo.geometry.userData.fitBase?.index ?? tripo.geometry.index.array).length === f.tri.length * 3);
}

/** A polygon of the page (page pixels) read as a piece: its mask and its rows (as readPanel reads a panel), `inset` pixels in. */
function polyRead(image, poly, inset = 0, cap = 700, clean = null, deep = 0.05, top = 0.35) {
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
  const bx0 = Math.max(0, Math.floor(Math.min(...xs)) - 2), by0 = Math.max(0, Math.floor(Math.min(...ys)) - 2);
  const bx1 = Math.min(image.width, Math.ceil(Math.max(...xs)) + 2), by1 = Math.min(image.height, Math.ceil(Math.max(...ys)) + 2);
  const k = Math.min(1, cap / Math.max(1, bx1 - bx0, by1 - by0)), w = Math.max(2, Math.round((bx1 - bx0) * k)), h = Math.max(2, Math.round((by1 - by0) * k));
  const mask = canvasOf(w, h), g = mask.getContext('2d', { willReadFrequently: true });
  g.beginPath();
  poly.forEach(([x, y], i) => (i ? g.lineTo((x - bx0) * k, (y - by0) * k) : g.moveTo((x - bx0) * k, (y - by0) * k)));
  g.closePath();
  g.fillStyle = '#ffffff'; g.fill();
  // (in from the drawn outline (its line round the garment is not the cloth) and from the cut at each armhole)
  if (inset > 0) { g.globalCompositeOperation = 'destination-out'; g.lineWidth = 2 * inset * k; g.lineJoin = 'round'; g.stroke(); g.globalCompositeOperation = 'source-over'; }
  // (A picture's own background caught inside its outline at the edge (an AI picture's ragged cut-out: white bites in a dark
  // side): page-coloured cloth joined to the edge, within a few per cent of it, is left off; the colours round it fill in.)
  if (clean) {
    const md = g.getImageData(0, 0, w, h), a = md.data, pc = canvasOf(w, h), pg = pc.getContext('2d', { willReadFrequently: true });
    pg.drawImage(image, bx0, by0, bx1 - bx0, by1 - by0, 0, 0, w, h);
    const px = pg.getImageData(0, 0, w, h).data, depth = new Int32Array(w * h).fill(-1), q = [], D = Math.max(2, Math.round(deep * Math.max(w, h)));
    const pageLike = (i) => Math.max(Math.abs(px[i * 4] - clean[0]), Math.abs(px[i * 4 + 1] - clean[1]), Math.abs(px[i * 4 + 2] - clean[2])) < 40;
    const inside = (i) => a[i * 4 + 3] >= 128;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!inside(i) || !pageLike(i) || y < top * h) continue;   // (its sides and hem only: a shoulder's or neck's white trim reaches the edge on purpose)
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || !inside(i - 1) || !inside(i + 1) || !inside(i - w) || !inside(i + w)) { depth[i] = 0; q.push(i); }
    }
    for (let h0 = 0; h0 < q.length; h0++) {
      const i = q[h0], x = i % w;
      if (depth[i] >= D) continue;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && depth[j] < 0 && j >= top * h * w && inside(j) && pageLike(j)) { depth[j] = depth[i] + 1; q.push(j); }
    }
    for (const i of q) a[i * 4 + 3] = 0;
    g.putImageData(md, 0, 0);
  }
  const d = g.getImageData(0, 0, w, h).data, rows = { y0: 0, xL: new Int32Array(h).fill(-1), xR: new Int32Array(h).fill(-1) };
  let y0 = h, y1 = -1, x0 = w, x1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (d[(y * w + x) * 4 + 3] < 128) continue;
    if (rows.xL[y] < 0) rows.xL[y] = x;
    rows.xR[y] = x; y0 = Math.min(y0, y); y1 = Math.max(y1, y); x0 = Math.min(x0, x); x1 = Math.max(x1, x);
  }
  if (y1 < 0) return null;
  return { k, bx0, by0, w, h, main: { x0: bx0 + x0 / k, y0: by0 + y0 / k, x1: bx0 + (x1 + 1) / k, y1: by0 + (y1 + 1) / k, rows, mask }, top: null, bottom: null };
}

/**
 * FIXER27 18 Dec: a sleeved top drawn with its long sleeves hanging down past its body's hem (an AI print sheet of a cropped
 * long-sleeve top: the women's fitness top): its corners as sleevedSides gives them ({Nl, Nr, CTr, CBr, Ur, Hr, Hl, Ul, CBl,
 * CTl}: indices into the outline), or null when the shape is not one. Its sleeves' cuffs were taken for the hem's corners and
 * the shape for a sleeveless one (sleevedShape: wider low down than up top): the whole garment, sleeves and all, was laid on the
 * body (a patch on the chest, cut off at the shoulders and sides) and the sleeves were left plain. Read row by row: no cloth by
 * the middle at the bottom (two sleeves there); the hem the lowest row with cloth by the middle; each underarm the top of the
 * gap between the body's side and its sleeve; each cuff the sleeve's lowest end; the neck the top edge by the middle.
 */
function hangingCorners(o) {
  const n = o.length;
  if (n < 40) return null;
  const xs = o.map((p) => p[0]), ys = o.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), W = x1 - x0, H = y1 - y0, cx = (x0 + x1) / 2;
  if (!(W > 0 && H > 0)) return null;
  // (a row's cloth: its spans from crossing to crossing of the outline)
  const segs = (y) => {
    const c = [];
    o.forEach((a, i) => { const b = o[(i + 1) % n]; if ((a[1] <= y) === (b[1] <= y)) return; c.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1])); });
    c.sort((p, q) => p - q);
    const out = [];
    for (let k = 0; k + 1 < c.length; k += 2) out.push([c[k], c[k + 1]]);
    return out;
  };
  const band = 0.12 * W, mid = (s) => s[1] > cx - band && s[0] < cx + band;
  const bot = segs(y0 + 0.97 * H);
  if (bot.some(mid) || !bot.some((s) => s[1] < cx) || !bot.some((s) => s[0] > cx)) return null;
  let yh = null;
  for (let f = 0.97; f > 0.3; f -= 0.0025) if (segs(y0 + f * H).some(mid)) { yh = y0 + f * H; break; }
  if (yh === null || yh > y0 + 0.88 * H) return null;
  // (per side, `dir` 1 the picture's right: the body's side at a row (the outer end of its outermost span by the middle) and the
  // sleeve's span beyond it, if apart)
  const sideAt = (y, dir) => {
    const s = segs(y), body = s.filter(mid);
    if (!body.length) return null;
    const b = dir > 0 ? Math.max(...body.map((q) => q[1])) : Math.min(...body.map((q) => q[0]));
    const beyond = s.filter((q) => (dir > 0 ? q[0] > b : q[1] < b));
    const sl = beyond.length ? (dir > 0 ? Math.min(...beyond.map((q) => q[0])) : Math.max(...beyond.map((q) => q[1]))) : null;
    return { b, sl };
  };
  const nearest = (P) => { let best = 0, bd = Infinity; o.forEach((p, k) => { const d = Math.hypot(p[0] - P[0], p[1] - P[1]); if (d < bd) { bd = d; best = k; } }); return best; };
  const c = {};
  for (const dir of [1, -1]) {
    const step = 0.0025 * H;
    let y = yh - 0.01 * H, top = null;
    for (; y > y0 + 0.05 * H; y -= step) { const a = sideAt(y, dir); if (!a || a.sl === null) break; top = { y, x: (a.b + a.sl) / 2 }; }
    // (the gap runs from near the hem up to the underarm, in the garment's upper half)
    if (!top || top.y > yh - 0.15 * (yh - y0) || top.y > y0 + 0.65 * H) return null;
    const hem = sideAt(yh - 0.005 * H, dir);
    if (!hem) return null;
    c[dir > 0 ? 'Ur' : 'Ul'] = nearest([top.x, top.y]);
    c[dir > 0 ? 'Hr' : 'Hl'] = nearest([hem.b, yh]);
  }
  // (the neck: the top edge's ends by the middle)
  let Nl = -1, Nr = -1;
  o.forEach((p, k) => { if (p[1] > y0 + 0.03 * H || Math.abs(p[0] - cx) > 0.2 * W) return; if (Nl < 0 || p[0] < o[Nl][0]) Nl = k; if (Nr < 0 || p[0] > o[Nr][0]) Nr = k; });
  if (Nl < 0 || Nr < 0 || Nl === Nr) return null;
  c.Nl = Nl; c.Nr = Nr;
  // (each cuff: the sleeve's lowest points between the neck and the underarm, the first and the last in order round)
  const cuff = (a, b) => {
    let lo = -Infinity;
    for (let k = a; k !== b; k = (k + 1) % n) lo = Math.max(lo, o[k][1]);
    const ks = [];
    for (let k = a; k !== b; k = (k + 1) % n) if (o[k][1] >= lo - 0.03 * H) ks.push(k);
    return ks.length >= 2 ? [ks[0], ks.at(-1)] : null;
  };
  const cr = cuff(c.Nr, c.Ur), cl = cuff(c.Ul, c.Nl);
  if (!cr || !cl) return null;
  [c.CTr, c.CBr] = cr; [c.CBl, c.CTl] = cl;
  const order = ['Nl', 'Nr', 'CTr', 'CBr', 'Ur', 'Hr', 'Hl', 'Ul', 'CBl', 'CTl'];
  if (!order.every((k, i) => i === 0 || (c[k] - c.Nl + n) % n > (c[order[i - 1]] - c.Nl + n) % n)) return null;
  // (the cuffs well below the hem's corners, out past the underarms)
  if (!(o[c.CTr][1] > yh && o[c.CTl][1] > yh && o[c.CBr][0] > o[c.Ur][0] - 0.02 * W && o[c.CBl][0] < o[c.Ul][0] + 0.02 * W)) return null;
  return c;
}

/**
 * A design picture's side (`panel.outline`, page pixels, as seen from that side): its body cut from its sleeves at the
 * armholes (the shoulder's end straight above each underarm), each sleeve with its line (armhole middle A to cuff middle C,
 * its width there), and the colours of its neckline, each cuff and its hem, just in from the edge.
 */
function drawnSide(image, panel, deep = 0.05, closeGap = false) {
  const o = panel?.outline;
  if (!o?.length) return null;
  const n = o.length, xs = o.map((p) => p[0]), ys = o.map((p) => p[1]);
  const W = Math.max(...xs) - Math.min(...xs), H = Math.max(...ys) - Math.min(...ys), mid = [(Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...ys) + Math.min(...ys)) / 2];
  const hc = sleevedShape(o) ? null : hangingCorners(o), sleeved = !!hc || sleevedShape(o), c = hc ?? drawingSides(o, sleeved).corners;   /* FIXER27 18 Dec: long sleeves hanging past the hem */
  const walk = (a, b) => { const out = []; for (let k = a; ; k = (k + 1) % n) { out.push(o[k]); if (k === b) break; } return out; };
  const inset = Math.max(2, 0.004 * Math.max(W, H)), edge = Math.max(4, 0.012 * W);
  // (the page's colour: the picture's corners')
  const pk = canvasOf(8, 8), pkg = pk.getContext('2d', { willReadFrequently: true }); pkg.drawImage(image, 0, 0, 8, 8);
  const pkd = pkg.getImageData(0, 0, 8, 8).data, page = [0, 1, 2].map((ch) => Math.round(([0, 7, 56, 63].reduce((s, i) => s + pkd[i * 4 + ch], 0)) / 4));
  const avg = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const out = { rim: lineColour(image, walk(c.Nl, c.Nr), mid, edge), hem: lineColour(image, walk(c.Hr, c.Hl), mid, edge), sleeves: {} };
  // (the whole drawn garment, body and sleeves in one, read when a model asks for it (fitLayout torsoFrame))
  let whole; out.whole = () => (whole === undefined ? (whole = polyRead(image, o, inset, 1000, page, deep)) : whole);
  if (!sleeved || c.CTr == null || c.CTl == null) { out.body = polyRead(image, o, inset, 700, page, deep); return out; }
  const plumb = (a, b, u) => { let best = a, bd = Infinity; for (let k = a; ; k = (k + 1) % n) { const e = Math.abs(o[k][0] - o[u][0]); if (e < bd) { bd = e; best = k; } if (k === b) break; } return best; };
  const Sr = plumb(c.Nr, c.CTr, c.Ur), Sl = plumb(c.CTl, c.Nl, c.Ul);
  // (FIXER27 18 Dec, TESTER FAIL -710: a sheet with hanging sleeves drawn with an open front (the cropped fitness top's), on a
  // model with a closed front: the gap closed up (each half's row drawn out over half the gap, its edge trims left off) and the
  // hem drawn straight across it, so the body reads as one closed front; the gap showed as a wide band of the trim colour down
  // the middle and pushed the halves (the badge) out to the side seams; the page caught inside its outline by the collar left off
  // too, up to its top, as at its sides: white patches by the neck)
  const closed = hc && closeGap ? closedFront(image, o, c, W, H, walk) : null;
  out.body = closed ? polyRead(closed.image, [...walk(Sl, Sr), ...closed.bottom], inset, 700, page, Math.max(deep, 0.12), 0) : polyRead(image, [...walk(Sl, Sr), ...walk(c.Ur, c.Ul)], inset, 700, page, deep);
  if (out.body && closed) out.body.src = closed.image;
  const sleeve = (poly, S, U, CT, CB) => {
    const read = polyRead(image, poly, inset, 700, page), A = avg(o[S], o[U]), C = avg(o[CT], o[CB]);
    return read && { read, A, C, S: o[S], U: o[U], CT: o[CT][1] <= o[CB][1] ? o[CT] : o[CB], CB: o[CT][1] <= o[CB][1] ? o[CB] : o[CT], w: (dist(o[S], o[U]) + dist(o[CT], o[CB])) / 2, cuff: lineColour(image, walk(CT, CB), A, edge) };
  };
  // (`right`, `left`: on the picture; from the front the wearer's left sleeve is on the picture's right, from behind his right)
  out.sleeves.right = sleeve(walk(Sr, c.Ur), Sr, c.Ur, c.CTr, c.CBr);
  out.sleeves.left = sleeve(walk(c.Ul, Sl), Sl, c.Ul, c.CBl, c.CTl);
  return out;
}

/**
 * FIXER27 18 Dec: an open front drawn in a hanging-sleeve sheet (hangingCorners) closed up: { image (a copy of the picture with
 * the gap's rows drawn together), bottom (the outline from the right underarm round the hem to the left one, straight across
 * the gap's foot) }, or null when the front is closed. The gap: the outline's part along the hem that rises well above the hem
 * by the middle; per row its two halves (from the body's sides, the underarms' lines, to the gap less its edge trim) are drawn
 * out to meet in its middle.
 */
function closedFront(image, o, c, W, H, walk) {
  const n = o.length, xs = o.map((p) => p[0]), cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const hemY = (o[c.Hr][1] + o[c.Hl][1]) / 2, hem = [];
  for (let k = c.Hr; ; k = (k + 1) % n) { hem.push(k); if (k === c.Hl) break; }
  const up = hem.map((k) => o[k][1] < hemY - 0.04 * H && Math.abs(o[k][0] - cx) < 0.15 * W);
  const k1 = up.indexOf(true), k2 = up.lastIndexOf(true);
  if (k1 < 0) return null;
  let gTop = Infinity;
  for (let k = k1; k <= k2; k++) gTop = Math.min(gTop, o[hem[k]][1]);
  const xL = o[c.Ul][0], xR = o[c.Ur][0];
  if (!(xR > xL) || !(hemY - gTop > 0.1 * H)) return null;
  // (a row's gap: the outline's crossings by the middle)
  const gapAt = (y) => {
    const cs = [];
    o.forEach((a, i) => { const b = o[(i + 1) % n]; if ((a[1] <= y) === (b[1] <= y)) return; cs.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1])); });
    cs.sort((p, q) => p - q);
    for (let k = 1; k + 1 < cs.length; k += 2) if (cs[k] < cx && cs[k + 1] > cx && cs[k] > xL && cs[k + 1] < xR) return [cs[k], cs[k + 1]];
    return null;
  };
  const x0 = Math.max(0, Math.floor(xL)), x1 = Math.min(image.width, Math.ceil(xR)), y0 = Math.max(0, Math.floor(gTop - 2)), y1 = Math.min(image.height, Math.ceil(hemY + 2));
  if (x1 - x0 < 8 || y1 - y0 < 8) return null;
  const cv = canvasOf(image.width, image.height), g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(image, 0, 0);
  const id = g.getImageData(x0, y0, x1 - x0, y1 - y0), a = id.data, w = x1 - x0, src = Uint8ClampedArray.from(a);
  const px = (x, y) => { const i = (y * w + Math.min(w - 1, Math.max(0, x))) * 4; return [src[i], src[i + 1], src[i + 2]]; };
  const near = (p, q) => Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1]), Math.abs(p[2] - q[2])) < 60;
  // (the gap's edge trims: from each edge in, past its drawn line, as long as the colour stays the trim's (the colour just in
  // from the edge), at most 3 % of the width; the median over the gap's middle rows)
  const tl = [], tr = [], cap = Math.round(0.03 * W), skip = Math.max(2, Math.round(0.004 * W));
  const trimRun = (x, yy, dir) => { const e = px(x + dir * skip, yy); let s = skip; while (s < cap && near(px(x + dir * s, yy), e)) s++; return s; };
  for (let y = Math.round(gTop + 0.3 * (hemY - gTop)); y < hemY - 0.2 * (hemY - gTop); y += Math.max(1, Math.round((hemY - gTop) / 40))) {
    const gp = gapAt(y + 0.5); if (!gp) continue;
    const yy = y - y0;
    tl.push(trimRun(Math.floor(gp[0]) - x0, yy, -1)); tr.push(trimRun(Math.ceil(gp[1]) - x0, yy, 1));
  }
  const md = (l) => (l.length ? l.sort((p, q) => p - q)[l.length >> 1] : 0), TL = md(tl) + 1, TR = md(tr) + 1;
  for (let y = y0; y < y1; y++) {
    const gp = gapAt(y + 0.5);
    if (!gp) continue;
    const g0 = gp[0] - TL, g1 = gp[1] + TR, m = (gp[0] + gp[1]) / 2, yy = y - y0;
    if (!(g0 > xL + 4 && g1 < xR - 4)) continue;
    for (let x = Math.ceil(xL); x < Math.floor(xR); x++) {
      const sx = x < m ? xL + ((x - xL) * (g0 - xL)) / (m - xL) : g1 + ((x - m) * (xR - g1)) / (xR - m);
      const s = Math.round(sx) - x0, i = (yy * w + (x - x0)) * 4, j = (yy * w + Math.min(w - 1, Math.max(0, s))) * 4;
      a[i] = src[j]; a[i + 1] = src[j + 1]; a[i + 2] = src[j + 2]; a[i + 3] = src[j + 3];
    }
  }
  g.putImageData(id, x0, y0);
  const path = walk(c.Ur, c.Ul), drop = new Set(hem.slice(k1, k2 + 1).map((k) => o[k]));
  return { image: cv, bottom: path.filter((p) => !drop.has(p)) };
}

/**
 * The print atlas of a model under an upload, through its `fit`: { canvas, bands, body, snaps, fit, trim }, or null when the
 * model has no fit. `panels`: the upload's panels (layout.js findPanels: front, back, sleeveL, sleeveR, legL, legR; a design
 * picture's front and back with their outlines); `plain`: the colour of a piece the upload does not give (and of the cloth's
 * inside); `opts.drawing`: the upload is a design picture.
 */
// (FIXER27 17 Dec: per upload, the RU jersey back's lift by height (see `lift`))
const liftTabs = new WeakMap();
export function fitLayout(image, panels, painter, tripo, plain = '#000000', opts = {}) {
  if (!fitReady(tripo)) return null;
  const F = fitOf(tripo.data);
  const bottoms = F.islands.some((I) => I && LEG.test(I.label));
  let byRole = Object.fromEntries(panels.filter((p) => p.role !== 'none').map((p) => [p.role, p]));
  let drawing = !!opts.drawing && !!(byRole.front?.outline || byRole.back?.outline);
  // (A picture whose garment shapes could not be read (an AI mockup in a scene: the "front" a light in the sky): its garments
  // cut out of the scene instead, as for a mockup.)
  const boxArea = (p) => (p ? (p.x1 - p.x0) * (p.y1 - p.y0) : 0);
  // (FIXER41 30 Dec, the user: a flat drawing whose sleeves are drawn apart, its front and back plain boxes (the check screen names
  // these pieces: layout.js `piece`): laid as a flat layout of pieces is (its front and back flat, its drawn sleeves on the model's
  // sleeves), as such a picture was laid before the check screen named its pieces; laid as a drawing, its sleeves stayed plain. Each
  // piece read from the page takes the check screen's name of the drawn shape it lies on.)
  if (drawing && panels.some((p) => p.piece && /^sleeve[LR]$/.test(p.role))) {
    let found = [];
    try { found = findPanels(image, [], { drawing: false }); } catch { found = []; }
    const lap = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
    const named = {};
    for (const [role, d] of Object.entries(byRole)) {
      const f = found.reduce((m, q) => (!m || lap(q, d) > lap(m, d) ? q : m), null);
      if (f && lap(f, d) > 0.5 * boxArea(d) && !Object.values(named).includes(f)) named[role] = f;
    }
    if (Math.max(boxArea(named.front), boxArea(named.back)) >= 0.08 * image.width * image.height) { drawing = false; byRole = named; plain = panelColour(image, named.front ?? named.back, 0.45, 0.8, true); }
  }
  if (drawing && Math.max(boxArea(byRole.front), boxArea(byRole.back)) < 0.08 * image.width * image.height) {
    // (its two biggest whole shapes clear of the picture's edge (a boxy body drawn as a near rectangle is taken for a framed
    // photo by the reader, which then names its sleeves front and back): those, left the front; else the mockup cut-out)
    const free = panels.filter((p) => p.outline && p.x0 > 2 && p.y0 > 2 && p.x1 < image.width - 2 && p.y1 < image.height - 2).sort((a, b) => boxArea(b) - boxArea(a)).slice(0, 2).sort((a, b) => a.x0 - b.x0);
    if (free.length && boxArea(free[0]) >= 0.08 * image.width * image.height) { byRole = free.length > 1 ? { front: free[0], back: free[1] } : { front: free[0] }; plain = panelColour(image, free[0], 0.45, 0.8, true); }   /* FIXER27: its plain colour then the shape's found (below) */
    else {
      // (else read as a flat layout of pieces on its page (the two biggest shapes the front and back, the next two the sleeves);
      // only if that finds no big piece, the mockup cut-out)
      drawing = false; byRole = {};
      let found = [];
      try { found = findPanels(image, [], { drawing: false }); } catch { found = []; }
      const named = Object.fromEntries(found.filter((p) => p.role && p.role !== 'none').map((p) => [p.role, p]));
      // (FIXER27 15 Dec: its plain colour then the garment's found, never the rejected patch's (an AI mockup's sky: light-blue blocks
      // where the singlet's inside pieces show at its sides))
      if (Math.max(boxArea(named.front), boxArea(named.back)) >= 0.08 * image.width * image.height) { byRole = named; plain = panelColour(image, named.front ?? named.back, 0.45, 0.8, true); }
    }
  }
  /* a picture with no flat pieces (an AI mockup): its garments cut out of their scene */
  let mockHem = null;
  let mocked = false;
  if (!drawing && !byRole.front && !byRole.back && !byRole.legL && !byRole.legR) { const mp = mockupPage(image, bottoms); if (mp) { mocked = true; mockHem = mp.hem; image = mp.image; byRole = Object.fromEntries(mp.panels.map((p) => [p.role, p])); if (byRole.front ?? byRole.back) plain = panelColour(image, byRole.front ?? byRole.back, 0.45, 0.8, true); } }  /* (its plain colour then the garment's own, never the tile's) */
  const read = {}, views = {};
  if (drawing) {
    for (const side of ['front', 'back']) if (byRole[side]) views[side] = drawnSide(image, byRole[side], F.islands.some((I) => I?.hold) ? 0.15 : 0.05, !F.islands.some((I) => I?.hold));   /* FIXER27 16 Dec: a `hold` top (the women's fitness top) shows its body's sides in 3/4 views: an AI picture's deeper white cut-out bites there are left off too (they showed as grey / white blotches) */
    for (const side of ['front', 'back']) if (views[side]?.body) read[side] = views[side].body;
  } else {
    const probe = canvasOf(64, 64), pg = probe.getContext('2d', { willReadFrequently: true });
    pg.drawImage(image, 0, 0, 64, 64);
    const bg = pageBackground(pg.getImageData(0, 0, 64, 64).data, 64, 64);
    for (const role of ['front', 'back', 'sleeveL', 'sleeveR', 'legL', 'legR']) if (byRole[role]) read[role] = readPanel(image, byRole[role], bg);
  }
  const fallback = plainPiece(plain);
  const cache = new Map();
  // (A model with its own snaps / welt pockets: the buttons / pocket slits drawn on the front are not printed as well (they
  // would show beside the model's own); they take the front's colour, and the welts and snaps take theirs.)
  const hasWelt = F.islands.some((I) => I?.label === 'welt'), hasSnaps = !!tripo.data?.snaps;
  const marks = !drawing && (hasWelt || hasSnaps) && read.front ? frontMarks(read.front, ((s) => (s[0] + s[1]) / 2)(bodySides(read.front))) : null;
  // (FIXER27 16 Dec: a factory layout's piece cut one reading pixel in from its outline: read at a quarter of the page's size, its
  // edge pixels held a sliver of the white page round it, which showed as thin white lines along the model's side seams (the
  // Rugby Union jersey); the colours just inside carry out over the edge instead. Holes inside it (pockets, badges) are kept.)
  const shrunk = (r) => {
    const m = r.main.mask, w = m.width, h = m.height, a = m.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
    const o = canvasOf(w, h), og = o.getContext('2d'), od = og.createImageData(w, h), on = (x, y) => x >= 0 && y >= 0 && x < w && y < h && a[(y * w + x) * 4 + 3] >= 128;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (on(x, y) && on(x - 1, y) && on(x + 1, y) && on(x, y - 1) && on(x, y + 1)) od.data[(y * w + x) * 4 + 3] = 255;
    og.putImageData(od, 0, 0);
    return { ...r, main: { ...r.main, mask: o } };
  };
  // (FIXER34 22 Dec, TESTER14 FAIL -743: on a top laid as one torso from a print layout or a mockup (sideLaid, below: the American
  // football jersey, no pockets of its own), the pocket slits drawn on the front are not printed either: laid by the torso's own width
  // they fell on its side panels, white bars low on both sides; they take the front's colour. The buttons are printed as before.
  // Set once sideLaid is known (before any piece is laid), by slitsOf (below).)
  let sideSlits = null;
  const main = (role, r = read[role]) => {
    if (!r) return null;
    if (cache.has(r)) return cache.get(r);
    const pc = pieceCanvas(r.src ?? image, r.main, !drawing && !mocked && !bottoms && r.main.mask ? shrunk(r) : r, 0.25, 1400), list = marks && role === 'front' ? [...(hasSnaps ? marks.buttons : []), ...(hasWelt ? marks.slits : [])] : sideSlits && role === 'front' ? sideSlits.slits : [];
    if (list.length) {
      const g = pc.canvas.getContext('2d'), cw = pc.canvas.width, ch = pc.canvas.height;
      g.fillStyle = (marks ?? sideSlits).body;
      for (const k of list) {
        const [ax, ay] = pc.at(k.x0, k.y0), [bx, by] = pc.at(k.x1, k.y1), ex = 0.2 * (bx - ax) * cw + 2, ey = 0.2 * (by - ay) * ch + 2, cx = ((ax + bx) / 2) * cw, cy = ((ay + by) / 2) * ch, big = marks ? 1 : 1.1, rx = (((bx - ax) / 2) * cw + ex) * big, ry = (((by - ay) / 2) * ch + ey) * big;
        // (FIXER34 22 Dec: a slit on a top laid as one torso: the cloth's own colour just round it (its mean in a ring outside the patch), so
        // the patch does not show on the cloth's shading (a mockup) or as a shade off (the front's colour is read to 16 steps))
        if (!marks) {
          const x0 = Math.max(0, Math.floor(cx - 1.6 * rx)), y0 = Math.max(0, Math.floor(cy - 1.3 * ry)), x1 = Math.min(cw, Math.ceil(cx + 1.6 * rx)), y1 = Math.min(ch, Math.ceil(cy + 1.3 * ry));
          if (x1 > x0 && y1 > y0) {
            const d = g.getImageData(x0, y0, x1 - x0, y1 - y0).data, sum = [0, 0, 0];
            let n = 0;
            for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const u = (x + 0.5 - cx) / rx, v = (y + 0.5 - cy) / ry, i = ((y - y0) * (x1 - x0) + (x - x0)) * 4; if (u * u + v * v <= 1.1 || d[i + 3] < 250) continue; sum[0] += d[i]; sum[1] += d[i + 1]; sum[2] += d[i + 2]; n++; }
            if (n) g.fillStyle = `rgb(${Math.round(sum[0] / n)},${Math.round(sum[1] / n)},${Math.round(sum[2] / n)})`;
          }
        }
        g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, 2 * Math.PI); g.fill();
      }
    }
    cache.set(r, pc);
    return pc;
  };
  const plainOf = (hex) => (hex ? cache.get('#' + hex) ?? cache.set('#' + hex, plainPiece(hex)).get('#' + hex) : fallback);
  // (A band the upload does not draw (a collar): the colour of the bands it does draw (trims match), else the body's hem.)
  const boxHex = (box) => { const c = canvasOf(1, 1), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(image, box.x0 + 0.1 * (box.x1 - box.x0), box.y0 + 0.2 * (box.y1 - box.y0), 0.8 * (box.x1 - box.x0), 0.6 * (box.y1 - box.y0), 0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; return '#' + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join(''); };
  const anyBand = read.sleeveL?.bottom ?? read.sleeveR?.bottom ?? read.legL?.top ?? read.legR?.top ?? read.front?.bottom ?? read.back?.bottom ?? read.front?.top ?? null;
  const edgeBox = (r) => ({ x0: r.main.x0 + 0.3 * (r.main.x1 - r.main.x0), x1: r.main.x1 - 0.3 * (r.main.x1 - r.main.x0), y0: r.main.y1 - 0.03 * (r.main.y1 - r.main.y0), y1: r.main.y1 - 0.005 * (r.main.y1 - r.main.y0) });
  const fr = read.front ?? read.back ?? read.legL ?? read.legR;
  // (a design picture: its own neckline colour; else a band's, else the hem's)
  const trim = drawing ? views.front?.rim ?? views.back?.rim ?? null : mockHem ? boxHex(mockHem) : anyBand ? boxHex(anyBand) : fr ? boxHex(edgeBox(fr)) : null;
  const bandPlain = plainOf(trim), bodyPlain = marks ? plainOf(marks.body) : fallback;
  const band = (key, box) => (box ? cache.get(key) ?? cache.set(key, pieceCanvas(image, box, null, 0.15, 1400)).get(key) : null);

  // ---- where each piece of the model goes on the page
  const legsMode = bottoms && !(read.legL || read.legR);
  // (A design picture or a mockup shows a top as seen from the front and the back: laid on the model as seen from each side
  // (each point at its own place). A factory layout's pieces are the flat cloth: laid on the flat map. A model whose flat map came
  // out wrong takes every upload as seen. Bottoms keep their own way (rows, seam strips).)
  const proj = !bottoms && (drawing || mocked || !!F.broken);
  let Gp = groupsOf(F, 'parts', PART_KEY, proj);
  // (FIXER27 15 Dec: a factory layout on a top whose body (one side of it) is a patchwork of flat pieces that do not meet at
  // their seams (more than 2 cm apart, a piece set into the biggest): that side laid as seen from its side, as a design picture is; the
  // other parts keep their flat map)
  const seenKeys = new Set(!proj && !bottoms && F.P ? [...Gp.groups.values()].filter((g) => /^body\|/.test(g.key) && (g.patch || F.islands.some((I) => I?.hold && PART_KEY(I) === g.key))).map((g) => g.key) : []);   /* FIXER27: or marked `hold` */
  if (seenKeys.size) {
    const Gs = groupsOf(F, 'parts', PART_KEY, true), Gf = Gp, pick = (j) => (seenKeys.has(PART_KEY(F.islands[j])) ? Gs : Gf);
    Gp = { gOf: F.islands.map((_, j) => pick(j).gOf[j]), gxy: (j, u, v, c) => pick(j).gxy(j, u, v, c), view: (j, u, v, c) => pick(j).view(j, u, v, c), groups: Gf.groups, seen: (j) => pick(j) === Gs, Gs };
  }
  const G = legsMode ? groupsOf(F, 'legs', LEGS_KEY) : Gp;
  // (Near-similarity, never row by row (a noisy outline would tear stripes): x by one straight map from the group's sides to
  // the piece's sides, both the median over their middle rows; y from the group's top to its bottom. Logos stay round, lines
  // straight. `part`: 0 the piece's whole width, -1 its left half, 1 its right half.)
  const sidesOf = (r, part) => {
    const m = r.main, ls = [], rs = [];
    for (let s = 0.2; s <= 0.85; s += 0.01) { const row = rowAt(r, m.y0 + s * (m.y1 - m.y0)); if (!row) continue; let [a, c] = row; const mid = (a + c) / 2; if (part < 0) c = mid; else if (part > 0) a = mid; ls.push(a); rs.push(c); }
    const md = (l) => l.sort((p, q) => p - q)[l.length >> 1];
    return ls.length ? [md(ls), md(rs)] : [m.x0, m.x1];
  };
  // (A top's front or back on bottoms: from below its neckline down (its neck, drawn or cut, would show at the waist): just
  // below the lowest place down its middle, in its top quarter, that is not its own body colour.)
  const hexRGB = (hx) => [1, 3, 5].map((i) => parseInt(String(hx).slice(i, i + 2), 16) || 0);
  const belowNeck = (r) => {
    const m = r.main, H0 = m.y1 - m.y0, n = Math.max(8, Math.round(Math.min(300, 0.25 * H0))), c = canvasOf(1, n), g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(image, (m.x0 + m.x1) / 2 - 1, m.y0, 2, 0.25 * H0, 0, 0, 1, n);
    const d = g.getImageData(0, 0, 1, n).data, body = hexRGB(plain);
    let last = -1;
    for (let i = 0; i < n; i++) if (Math.max(Math.abs(d[i * 4] - body[0]), Math.abs(d[i * 4 + 1] - body[1]), Math.abs(d[i * 4 + 2] - body[2])) >= 48) last = i;
    let y = m.y0 + ((last + 1) / n) * 0.25 * H0;
    // (and below any small shape it would cut (a badge, a number): a patch of one colour no more than 30 % of the piece wide
    // and tall that crosses the line: the line moved down under it, a few times, at most 45 % down)
    const w2 = 120, h2 = Math.max(8, Math.round((w2 * H0) / Math.max(1, m.x1 - m.x0))), c2 = canvasOf(w2, h2), g2 = c2.getContext('2d', { willReadFrequently: true });
    g2.drawImage(image, m.x0, m.y0, m.x1 - m.x0, H0, 0, 0, w2, h2);
    const px = g2.getImageData(0, 0, w2, h2).data, q = new Int32Array(w2 * h2), comp = new Int32Array(w2 * h2).fill(-1), boxes = [];
    for (let i = 0; i < w2 * h2; i++) q[i] = ((px[i * 4] >> 5) << 6) | ((px[i * 4 + 1] >> 5) << 3) | (px[i * 4 + 2] >> 5);
    for (let s = 0; s < w2 * h2; s++) {
      if (comp[s] >= 0) continue;
      const id = boxes.length, b = { x0: w2, y0: h2, x1: 0, y1: 0, n: 0 }, st = [s]; comp[s] = id;
      while (st.length) { const i = st.pop(), x = i % w2, yy = (i / w2) | 0; b.n++; b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, yy); b.y1 = Math.max(b.y1, yy); for (const k of [x > 0 ? i - 1 : -1, x < w2 - 1 ? i + 1 : -1, yy > 0 ? i - w2 : -1, yy < h2 - 1 ? i + w2 : -1]) if (k >= 0 && comp[k] < 0 && q[k] === q[i]) { comp[k] = id; st.push(k); } }
      boxes.push(b);
    }
    for (let round = 0; round < 5; round++) {
      const row = ((y - m.y0) / H0) * h2;
      const cut = boxes.filter((b) => b.n > 6 && b.y0 < row && b.y1 > row && b.x1 - b.x0 < 0.3 * w2 && b.y1 - b.y0 < 0.3 * h2);
      if (!cut.length) break;
      y = Math.min(m.y0 + 0.45 * H0, m.y0 + ((Math.max(...cut.map((b) => b.y1)) + 1.5) / h2) * H0);
    }
    return y;
  };
  const neckCache = new Map(), belowNeckOnce = (r) => neckCache.get(r) ?? neckCache.set(r, belowNeck(r)).get(r);
  // (FIXER41 30 Dec, TESTER17 RESULT 518 (4): bottoms under a top's flat drawing: the drawing's own hem band (its bottom rows in the
  // hem colour) laid on the legs row by row by each half's own outline came out at different heights on the front and the back (a
  // step at the side seams), with the side seams' strip in the body colour down through it (a thin blue line). The legs take the
  // picture only down to the band's top (hemTop: from the piece's bottom up, its rows mostly in the hem colour, 1.5-30 % of the piece
  // high), and the band is painted round each leg on the model itself, one height above the leg's own hem (triBand, legHem).)
  const hemCache = new Map();
  const hemTop = (r) => {
    if (!legsMode || !fr || !r?.main) return null;   /* (a design picture or a flat layout of a top's pieces (a drawing with its sleeves drawn apart is laid as one)) */
    if (hemCache.has(r)) return hemCache.get(r);
    const m = r.main, H0 = m.y1 - m.y0, n = Math.max(20, Math.min(400, Math.round(0.3 * H0))), w2 = 60, c = canvasOf(w2, n), g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(r.src ?? image, m.x0 + 0.2 * (m.x1 - m.x0), m.y1 - 0.3 * H0, 0.6 * (m.x1 - m.x0), 0.3 * H0, 0, 0, w2, n);
    const d = g.getImageData(0, 0, w2, n).data, bh = hexRGB(boxHex(edgeBox(fr)));
    const isBand = (row) => { let k = 0; for (let x = 0; x < w2; x++) { const i = (row * w2 + x) * 4; if (Math.max(Math.abs(d[i] - bh[0]), Math.abs(d[i + 1] - bh[1]), Math.abs(d[i + 2] - bh[2])) < 48) k++; } return k >= 0.85 * w2; };
    let row = n - 1, skip = 0;
    while (row >= 0 && !isBand(row) && skip < Math.max(2, Math.round(0.07 * n))) { row--; skip++; }   // (the outline's own pixels at its very bottom)
    let top = -1;
    for (; row >= 0 && isBand(row); row--) top = row;
    const yb = top >= 0 && row >= 0 ? m.y1 - 0.3 * H0 + (top / n) * 0.3 * H0 : null, hh = yb === null ? 0 : (m.y1 - yb) / H0;
    const out = yb !== null && hh >= 0.015 && hh <= 0.3 ? yb : null;
    hemCache.set(r, out);
    return out;
  };
  const flatFit = (r, j, part = 0) => {
    const g = G.gOf[j], [pa, pc] = sidesOf(r, part), [ga, gc] = g ? g.sides : [0, 1], m = r.main, y0 = legsMode && (LEG.test(F.islands[j]?.label) || F.islands[j]?.label === 'waist' || /^cuff[LR]$/.test(F.islands[j]?.label ?? '')) ? belowNeckOnce(r) : m.y0;
    // (bottoms under a top's picture: row by row, the legs' own sides at each height on the picture's sides, so their side
    // (FIXER27 15 Dec: a sleeve marked `rows` by reflat (arms hanging beside the body, their raglan tops leaning over to the neck:
    // the women's fitness top), laid on a sleeve panel: row by row, the piece's own sides at each height on the panel's outline at that
    // height, so its wide top stays on the drawn sleeve; laid by its middle rows' width, the fan ran far past the panel's sides and
    // took the smeared fill there (blurred patches over the shoulders))
    if (!legsMode && !proj && g && /^sleeve[LR]$/.test(F.islands[j]?.label ?? '') && F.islands[j].rows) return (u, v, c) => {
      const [x, y] = G.gxy(j, u, v, c), [lo, hi] = g.row(y), py = y0 + (1 - y) * (m.y1 - y0), row = smoothRow(r, py) ?? [pa, pc];
      let [a, b] = row; const mid = (a + b) / 2; if (part < 0) b = mid; else if (part > 0) a = mid;
      return [a + ((x - lo) / Math.max(1e-4, hi - lo)) * (b - a), py];
    };
    // seams always fall on the picture's edges (its seam strip there), never across its stripes; the rows smoothed)
    const rowWise = legsMode && g && y0 !== m.y0 || (legsMode && g && (LEG.test(F.islands[j]?.label) || F.islands[j]?.label === 'waist' || /^cuff[LR]$/.test(F.islands[j]?.label ?? '')));
    // (FIXER28 16 Dec: with the waistband in its band colour (triBand), the legs laid from its lower edge down: the picture's rows
    // from below its neck start at the waistband's seam, so nothing of them is lost or cut under the band (a badge, a wordmark))
    const yt = triBand && LEG.test(F.islands[j]?.label) ? legTop(F.islands[j].half) : 1;
    const yE = rowWise && LEG.test(F.islands[j]?.label ?? '') ? hemTop(r) ?? m.y1 : m.y1;   /* FIXER41 30 Dec (4): a leg down to the drawing's hem band's top */
    if (rowWise) return (u, v, c) => { const [x, y] = G.gxy(j, u, v, c), [lo, hi] = g.row(y); return [pa + ((x - lo) / Math.max(1e-4, hi - lo)) * (pc - pa), y0 + Math.max(0, (yt - y) / yt) * (yE - y0)]; };
    return (u, v, c) => { const [x, y] = g ? G.gxy(j, u, v, c) : [u, v]; return [pa + ((x - ga) / Math.max(1e-4, gc - ga)) * (pc - pa), y0 + (1 - y) * (m.y1 - y0)]; };
  };
  // (a band: the whole group (a waistband's two halves, a collar's two ends) laid on the band's box)
  const boxFit = (box, j) => (u, v, c) => { const [x, y] = G.gOf[j] ? G.gxy(j, u, v, c) : [u, v]; return [box.x0 + x * (box.x1 - box.x0), box.y0 + (1 - y) * (box.y1 - box.y0)]; };
  // (a sleeve seen in a design picture: along its line from the armhole to the cuff, across at the drawn sleeve's width)
  const axisFit = (s, j, g = G.gOf[j]) => {
    if (!g || g.pts.length < 10) return null;
    const a = axisOf(g), e = [s.C[0] - s.A[0], s.C[1] - s.A[1]], el = Math.hypot(...e) || 1, m = [-e[1] / el, e[0] / el], k = s.w / a.w;
    return (u, v, c) => {
      const [X, Y] = G.view(j, u, v, c), p = [X - a.mx, -Y - a.my], t = (p[0] * a.d[0] + p[1] * a.d[1] - a.tA) / ((a.tC - a.tA) || 1), q = (p[0] * a.n[0] + p[1] * a.n[1] - a.sc) * k;
      return [s.A[0] + e[0] * t + m[0] * q, s.A[1] + e[1] * t + m[1] * q];
    };
  };
  // (bottoms under a top's picture or layout: the waistband's and the cuffs' places on the picture, from the pieces' own
  // corners (the waistband's lowest 5 %, the cuffs' highest 5 %), painted in the trim colour: drawing's hem band, else the trim)
  const bandHex = drawing && fr ? boxHex(edgeBox(fr)) : trim;   // (a design picture: the colour along its hem's middle)
  const bandedCache = new Map();
  // (FIXER28 16 Dec: bottoms under a top's picture: the leg cloth above the waistband's lower edge (a leg piece reaching up
  // inside or behind the band) and below the cuffs' upper edge, in the band colour: per triangle, against the band's edge at
  // its place round the body (on the model itself, so the colour edge is the band's own seam))
  // (FIXER41 30 Dec, TESTER17 478/479: bottoms under a top's picture: the small pieces marked inside but set into the legs' cloth
  // (setInOf: the converter's strays along the side seams, a row of them down the Track pants' knees) laid as the leg piece round
  // them (below) and counted as that piece at its seams and its band edges; drawn as the inside, each from the outside point
  // nearest it, they took the front's or the back's picture by turns along the seam: torn bits of the other side's stripes)
  const legStray = legsMode && F.P && F.VK ? (() => { const m = new Map(), si = setInOf(F); if (si) for (const [j, v] of si) if (LEG.test(F.islands[v.o]?.label ?? '')) m.set(j, v.o); return m; })() : null;
  const legIsl = (j) => (LEG.test(F.islands[j]?.label ?? '') ? j : legStray?.get(j) ?? -1);
  const triBand = legsMode && bandHex && F.P ? (() => {
    const T = F.tri.length, NA = 180, out = new Uint8Array(T), P = F.P, pt = (c) => F.DI[c] * 3;
    // (the band's edge per direction round its own middle (the waistband round the body, each cuff round its leg): the
    // waistband's lowest point, a cuff's highest, per 2 degrees; read across between the steps)
    const ring = (test) => {
      let cx = 0, cz = 0, n = 0;
      for (let t = 0; t < T; t++) if (test(F.islands[F.tri[t]])) for (let k = 0; k < 3; k++) { const i = pt(t * 3 + k); cx += P[i]; cz += P[i + 2]; n++; }
      return n ? { cx: cx / n, cz: cz / n, e: new Float64Array(NA).fill(NaN) } : null;
    };
    const dir = (R, i) => Math.min(NA - 1, Math.floor(((Math.atan2(P[i] - R.cx, P[i + 2] - R.cz) / (2 * Math.PI) + 1) % 1) * NA));
    const W = ring((I) => I?.label === 'waist'), C = { cuffL: ring((I) => I?.label === 'cuffL'), cuffR: ring((I) => I?.label === 'cuffR') };
    for (let t = 0; t < T; t++) {
      const L = F.islands[F.tri[t]]?.label, R = L === 'waist' ? W : C[L];
      if (!R) continue;
      for (let k = 0; k < 3; k++) { const i = pt(t * 3 + k), b = dir(R, i), y = P[i + 1]; if (Number.isNaN(R.e[b]) || (R === W ? y < R.e[b] : y > R.e[b])) R.e[b] = y; }
    }
    for (const R of [W, C.cuffL, C.cuffR]) if (R) for (let b = 0; b < NA; b++) {
      if (!Number.isNaN(R.e[b])) continue;
      for (let d = 1; d < NA / 2; d++) { const a = R.e[(b - d + NA) % NA], c = R.e[(b + d) % NA]; if (!Number.isNaN(a) || !Number.isNaN(c)) { R.e[b] = Number.isNaN(a) ? c : Number.isNaN(c) ? a : (a + c) / 2; break; } }
    }
    // (FIXER28 17 Dec: the edge evened out round the body: the band piece's own lower edge runs up and down in the model's
    // triangle steps (a saw-tooth colour edge); per direction the low quarter of its lowest points over 13 steps (a cuff: the high
    // quarter of its highest), then down to the lowest of its 7 nearest steps, never more than 1 cm below that quarter (a cuff: up;
    // a belt loop or a lone low point is passed over), then their mean over 7, read across between the steps)
    for (const R of [W, C.cuffL, C.cuffR]) if (R) {
      const lo = R === W, sg = lo ? 1 : -1, q = (l) => { l.sort((a, b) => a - b); return l[lo ? Math.floor(0.25 * (l.length - 1)) : Math.ceil(0.75 * (l.length - 1))]; };
      const a = Float64Array.from(R.e, (_, b) => { const k = q(Array.from({ length: 13 }, (_, d) => R.e[(b + d - 6 + NA) % NA])); let m = k; for (let d = -3; d <= 3; d++) { const e = R.e[(b + d + NA) % NA]; if (sg * (e - m) < 0 && sg * (k - e) <= 0.01) m = e; } return m; });
      R.L = Float64Array.from(a, (_, b) => { let m = 0; for (let d = -3; d <= 3; d++) m += a[(b + d + NA) % NA]; return m / 7; });
    }
    const lineAt = (R, i) => { if (R.at) return R.at(i); const a = ((Math.atan2(P[i] - R.cx, P[i + 2] - R.cz) / (2 * Math.PI) + 1) % 1) * NA - 0.5, b = Math.floor(a), f = a - b; return R.L[(b + NA) % NA] * (1 - f) + R.L[(b + 1) % NA] * f; };
    // (FIXER41 30 Dec (4): with the drawing's hem band taken off the legs (hemTop), the band round each leg on the model: per direction
    // round the leg's lower part its hem (its lowest points, evened as the waistband's edge), the band's top one height above it all
    // round (the hem band's share of the drawing below its neck, of the leg's length below the waistband), front and back alike; with
    // a cuff of the model's own, the higher of the two)
    const hemRoles = ['front', 'back'].map((k) => read[k]).filter((r) => r && hemTop(r) !== null);
    const legHem = W && W.L && hemRoles.length ? (() => {
      const fs = hemRoles.map((r) => (r.main.y1 - hemTop(r)) / Math.max(1, r.main.y1 - belowNeckOnce(r))), f = fs.reduce((a, b) => a + b, 0) / fs.length;
      const wMean = W.L.reduce((a, b) => a + b, 0) / NA, out = {};
      // (per leg: its hem's lowest point per direction round the leg's lower part, along the triangles' edges near it (every 4 mm),
      // not only at their corners (a hem ring of few corners left most directions with only higher corners in them: the band's top
      // in peaks); with the inside pieces there nearest that leg (a piece of the hem's inside set into the leg's cloth: the leg's own
      // hem higher round it))
      const legs = ['legL', 'legR'].map((lab) => {
        const cuffLab = lab === 'legL' ? 'cuffL' : 'cuffR', tris = [];
        for (let t = 0; t < T; t++) { const j = F.tri[t], lj = legIsl(j), L = lj >= 0 ? F.islands[lj]?.label : F.islands[j]?.label; if (L === lab || L === cuffLab) tris.push(t); }
        if (tris.length < 10) return null;
        let ymin = Infinity; for (const t of tris) for (let k = 0; k < 3; k++) { const y = P[pt(t * 3 + k) + 1]; if (y < ymin) ymin = y; }
        const low = tris.filter((t) => [0, 1, 2].some((k) => P[pt(t * 3 + k) + 1] < ymin + 0.12));
        let cx = 0, cz = 0, n = 0; for (const t of low) for (let k = 0; k < 3; k++) { const i = pt(t * 3 + k); if (P[i + 1] < ymin + 0.12) { cx += P[i]; cz += P[i + 2]; n++; } }
        return n ? { lab, ymin, low, cx: cx / n, cz: cz / n } : null;
      });
      for (let t = 0; t < T; t++) {
        if (F.islands[F.tri[t]]?.label !== 'inside' || legIsl(F.tri[t]) >= 0) continue;
        let x = 0, z = 0, y = -Infinity; for (let k = 0; k < 3; k++) { const i = pt(t * 3 + k); x += P[i] / 3; z += P[i + 2] / 3; y = Math.max(y, P[i + 1]); }
        const near = legs.filter(Boolean).sort((a, b) => Math.hypot(x - a.cx, z - a.cz) - Math.hypot(x - b.cx, z - b.cz))[0];
        if (near && y < near.ymin + 0.12) near.low.push(t);
      }
      for (const lg of legs) {
        if (!lg) continue;
        const lab = lg.lab, low = lg.low;
        const R = { cx: lg.cx, cz: lg.cz, e: new Float64Array(NA).fill(NaN) };
        const put = (x, y, z) => { const b = Math.min(NA - 1, Math.floor(((Math.atan2(x - R.cx, z - R.cz) / (2 * Math.PI) + 1) % 1) * NA)); if (Number.isNaN(R.e[b]) || y < R.e[b]) R.e[b] = y; };
        for (const t of low) for (let k = 0; k < 3; k++) {
          const a = pt(t * 3 + k), b = pt(t * 3 + ((k + 1) % 3)), m = Math.max(1, Math.ceil(Math.hypot(P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]) / 0.004));
          for (let s = 0; s <= m; s++) { const u = s / m; put(P[a] + (P[b] - P[a]) * u, P[a + 1] + (P[b + 1] - P[a + 1]) * u, P[a + 2] + (P[b + 2] - P[a + 2]) * u); }
        }
        for (let b = 0; b < NA; b++) {
          if (!Number.isNaN(R.e[b])) continue;
          for (let d = 1; d < NA / 2; d++) { const a = R.e[(b - d + NA) % NA], c = R.e[(b + d) % NA]; if (!Number.isNaN(a) || !Number.isNaN(c)) { R.e[b] = Number.isNaN(a) ? c : Number.isNaN(c) ? a : (a + c) / 2; break; } }
        }
        if (R.e.some((v) => Number.isNaN(v))) continue;
        const q = (l) => { l.sort((a, b) => a - b); return l[Math.floor(0.25 * (l.length - 1))]; };
        const a = Float64Array.from(R.e, (_, b) => { const k = q(Array.from({ length: 21 }, (_, d) => R.e[(b + d - 10 + NA) % NA])); let m = k; for (let d = -3; d <= 3; d++) { const e = R.e[(b + d + NA) % NA]; if (e - m < 0 && k - e <= 0.01) m = e; } return m; });
        const hem = Float64Array.from(a, (_, b) => { let m = 0; for (let d = -3; d <= 3; d++) m += a[(b + d + NA) % NA]; return m / 7; });
        const H = Math.min(0.25, Math.max(0.01, f * (wMean - hem.reduce((x, y) => x + y, 0) / NA)));
        R.L = Float64Array.from(hem, (v) => v + H);
        out[lab] = R;
      }
      return out;
    })() : null;
    // (a leg triangle wholly above the waistband's edge there, or wholly below its own leg's cuff edge there, in the band colour;
    // one the edge runs through kept with how far above (below at a cuff) the edge each corner is, for its own small copy below)
    const edge = [];
    for (let t = 0; t < T; t++) {
      const lj = legIsl(F.tri[t]), I = lj < 0 ? null : F.islands[lj];
      if (!I) continue;
      const Cf0 = C[I.label === 'legL' ? 'cuffL' : 'cuffR'], Lh = legHem?.[I.label];
      const Cf = Lh ? { cx: Lh.cx, cz: Lh.cz, at: (i) => Math.max(lineAt(Lh, i), Cf0 ? lineAt(Cf0, i) : -Infinity) } : Cf0;   /* FIXER41 30 Dec (4) */
      for (const [R, sg, ro] of [[W, 1, 0], [Cf, -1, I.label === 'legL' ? 1 : 2]]) {
        if (!R) continue;
        const d = [0, 1, 2].map((k) => { const i = pt(t * 3 + k); return sg * (P[i + 1] - lineAt(R, i)); }), n = d.filter((x) => x > 0).length;
        if (n === 3) { out[t] = 1; break; }
        // (in order round their edge, so the copies lie on the canvas beside their neighbours on the model: seen from afar, where
        // the canvas is read blurred, a copy runs into a like one)
        if (n) { const i = pt(t * 3); edge.push({ t, d, o: ro + ((Math.atan2(P[i] - R.cx, P[i + 2] - R.cz) / (2 * Math.PI) + 1) % 1) }); break; }
      }
    }
    out.edge = edge;
    return out;
  })() : null;
  // (the waistband's lower edge in each half's group, its lowest 5 % (1: no waistband))
  const legTops = new Map();
  const legTop = (h) => {
    if (legTops.has(h)) return legTops.get(h);
    const l = [];
    // (FIXER28 17 Dec: a waist piece laid out as tall as a third of its group is no band (the RL Training Shorts' back: a ring
    // laid flat); then the legs' own top, their highest 2 %: the waist's lowest put the legs' top a third down, the picture's
    // first row drawn out over the seat)
    const tall = (j) => { const I = F.islands[j], g = G.gOf[j]; return I.h !== undefined && I.h > 0.33 * ((g.y1 - g.y0) || 1); };
    let wild = false;
    for (let t = 0; t < F.tri.length; t += 1) { const j = F.tri[t], I = F.islands[j]; if (I?.label !== 'waist' || I.half !== h || !G.gOf[j]) continue; if (I.tris > 300 && tall(j)) { wild = true; continue; } const c = t * 3; l.push(G.gxy(j, F.uv[c * 2], F.uv[c * 2 + 1], c)[1]); }
    if (wild) { l.length = 0; for (let t = 0; t < F.tri.length; t += 1) { const j = F.tri[t], I = F.islands[j]; if (!LEG.test(I?.label ?? '') || I.half !== h || !G.gOf[j] || I.tris < 60) continue; const c = t * 3; l.push(G.gxy(j, F.uv[c * 2], F.uv[c * 2 + 1], c)[1]); } }
    const s = Float64Array.from(l).sort(), y = s.length > 20 ? Math.min(1, Math.max(0.5, s[Math.floor((wild ? 0.98 : 0.05) * (s.length - 1))])) : 1;
    legTops.set(h, y);
    return y;
  };
  const banded = (role, r, h) => {
    const key = role + '|' + h;
    if (bandedCache.has(key)) return bandedCache.get(key);
    const pc0 = main(role, r), cv = canvasOf(pc0.canvas.width, pc0.canvas.height), g = cv.getContext('2d');
    g.drawImage(pc0.canvas, 0, 0);
    const gys = { waist: [], cuff: [] };
    for (let t = 0; t < F.tri.length; t++) {
      const j = F.tri[t], I = F.islands[j];
      if (!I || I.half !== h || !G.gOf[j]) continue;
      const kind = I.label === 'waist' ? 'waist' : /^cuff[LR]$/.test(I.label) ? 'cuff' : null;
      if (kind && t % 3 === 0) gys[kind].push(G.gxy(j, F.uv[t * 6], F.uv[t * 6 + 1], t * 3)[1]);
    }
    const m = r.main, y0 = belowNeckOnce(r), pct = (l, f) => { const s = Float64Array.from(l).sort(); return s[Math.floor(f * (s.length - 1))]; };
    const ch = cv.height, cy = (gy) => pc0.at(m.x0, y0 + (1 - gy) * (m.y1 - y0))[1] * ch;
    // (the side seams: the front's and the back's pictures meet there along the triangles, so their colours met in saw-teeth:
    // a narrow seam strip in the picture's own colour on each side (outside the piece and 1.5 % in), so both sides meet in one colour)
    // (FIXER28 16 Dec: straight, where the legs' sides are laid (the piece's sides, flatFit), never along the picture's own outline
    // (its sleeves, its waist): there the strip missed the seam in places and the side seams showed broken stripes and dashes)
    const cw = cv.width, [sa, sc] = sidesOf(r, 0), xa = pc0.at(sa, m.y0)[0] * cw, xc = pc0.at(sc, m.y0)[0] * cw, inX = (F.P && F.VK ? 0.006 : 0.025) * (xc - xa);   /* FIXER28 17 Dec: the seam line (below) instead; only past the picture's own edge pixels */
    // (FIXER41 31 Dec, TESTER17 RESULT 518: in the body plain the strips showed down the side seams as a dark hairline through every
    // light stripe (the American Football pants); now the colours just inside them carried out to the edge, row by row, so each
    // side's stripes run up to the seam line)
    const xl = Math.max(0, Math.min(cw - 1, Math.round(xa + inX))), xr = Math.max(0, Math.min(cw - 1, Math.round(xc - inX) - 1));
    g.imageSmoothingEnabled = false;
    if (xl > 0) g.drawImage(pc0.canvas, xl, 0, 1, ch, 0, 0, xl, ch);
    if (xr < cw - 1) g.drawImage(pc0.canvas, xr, 0, 1, ch, xr + 1, 0, cw - xr - 1, ch);
    g.imageSmoothingEnabled = true;
    if (bandHex && !triBand) {
      g.fillStyle = bandHex;
      if (gys.waist.length > 20) g.fillRect(0, 0, cv.width, Math.max(0, cy(pct(gys.waist, 0.05))));
      if (gys.cuff.length > 20) { const yc = cy(pct(gys.cuff, 0.95)); g.fillRect(0, yc, cv.width, ch - yc); }
    }
    const out = { canvas: cv, at: pc0.at };
    bandedCache.set(key, out);
    return out;
  };
  // (a trim out at the sides of a model with no sleeves: its middle farther out than 70 % of the body's widest cloth)
  const armTrim = (() => {
    if (!F.P || F.islands.some((I) => I && /^sleeve[LR]$/.test(I.label))) return () => false;
    const sx = new Float64Array(F.islands.length), n = new Uint32Array(F.islands.length);
    let wide = 0;
    for (let t = 0; t < F.tri.length; t++) { const j = F.tri[t], L = F.islands[j]?.label; if (L !== 'body' && L !== 'trim') continue; for (let k = 0; k < 3; k++) { const x = Math.abs(F.P[F.DI[t * 3 + k] * 3]); sx[j] += x; n[j]++; if (L === 'body' && x > wide) wide = x; } }
    return (j) => n[j] > 0 && wide > 0 && sx[j] / n[j] > 0.7 * wide;
  })();
  // (FIXER27 15 Dec: the picture's outline per row, smoothed (the middle of its rows over 12 % of its height): a point laid past
  // it (cloth at a side seam, a flared hem or skirt) runs on a little past it, eased (at most 5 % of the row's width past it, where
  // the picture's edge colours run on); held at the raw outline row by row, every row took its own edge colour and the sides
  // showed stepped blocks)
  const smoothCache = new Map();
  const smoothRow = (r, py) => {
    let T = smoothCache.get(r);
    if (!T) {
      const m = r.main, N = 200, raw = [];
      for (let i = 0; i < N; i++) raw.push(rowAt(r, m.y0 + ((i + 0.5) / N) * (m.y1 - m.y0)));
      const md = (l) => l.sort((p, q) => p - q)[l.length >> 1];
      T = raw.map((_, i) => { const w = []; for (let d = -12; d <= 12; d++) { const x = raw[Math.min(N - 1, Math.max(0, i + d))]; if (x) w.push(x); } return w.length ? [md(w.map((x) => x[0])), md(w.map((x) => x[1]))] : null; });
      smoothCache.set(r, T);
    }
    const m = r.main, i = Math.min(T.length - 1, Math.max(0, Math.floor(((py - m.y0) / ((m.y1 - m.y0) || 1)) * T.length)));
    return T[i];
  };
  // (FIXER27 16 Dec: a `hold` body group's furthest reach on the picture, per height: every point of the group's pieces as laid
  // (flatFit), the outermost each side per row band (bands of 1 %, the widest of 7 neighbours, then their median over 11))
  const reachCache = new Map();
  const holdReach = (r, g) => {
    if (!g || !r) return null;
    const key = r.main.y0 + ',' + g.key;
    if (reachCache.has(key)) return reachCache.get(key);
    const m = r.main, H0 = (m.y1 - m.y0) || 1, NBR = 100, L = new Float64Array(NBR).fill(NaN), R = new Float64Array(NBR).fill(NaN), fits = new Map();
    for (let t = 0; t < F.tri.length; t++) {
      const j = F.tri[t], I = F.islands[j];
      if (!I?.hold || G.gOf[j] !== g) continue;
      const f = fits.get(j) ?? fits.set(j, flatFit(r, j)).get(j);
      for (let k = 0; k < 3; k++) {
        const c = t * 3 + k, [x, y] = f(F.uv[c * 2], F.uv[c * 2 + 1], c), b = Math.min(NBR - 1, Math.max(0, Math.floor(((y - m.y0) / H0) * NBR)));
        if (!(x >= L[b])) L[b] = x; if (!(x <= R[b])) R[b] = x;
      }
    }
    const fill = (A) => { for (let b = 0; b < NBR; b++) if (Number.isNaN(A[b])) for (let d = 1; d < NBR; d++) { const o = [b - d, b + d].find((z) => z >= 0 && z < NBR && !Number.isNaN(A[z])); if (o !== undefined) { A[b] = A[o]; break; } } };
    fill(L); fill(R);
    const win = (A, n, fn) => Float64Array.from(A, (_, b) => fn(Array.from({ length: 2 * n + 1 }, (_, d) => A[Math.min(NBR - 1, Math.max(0, b + d - n))])));
    const md = (l) => l.sort((p, q) => p - q)[l.length >> 1];
    const Ls = win(win(L, 3, (l) => Math.min(...l)), 5, md), Rs = win(win(R, 3, (l) => Math.max(...l)), 5, md);
    const out = Number.isNaN(L[0]) ? null : (py) => { const b = Math.min(NBR - 1, Math.max(0, Math.floor(((py - m.y0) / H0) * NBR))); return [Ls[b], Rs[b]]; };
    reachCache.set(key, out);
    return out;
  };
  // (FIXER27 17 Dec: a design picture on a top whose sleeve pieces run on down its sides to the hem, sewn to the body all the
  // way (the American football jersey: yoke, sleeve and side panel one piece of the model): its torso laid as one, seen from
  // the front, from the whole drawn garment: the body and the sleeve pieces' cloth on the torso (where, so laid, it does not
  // fall on the picture's sleeve) by the torso's own width (body and side panels together) on the picture's body width; the
  // arm along the picture's sleeve as before, by the arm's own line. Before, the narrow body piece was stretched to the
  // picture's whole body and the side panels and yoke were laid along a line through the whole sleeve piece: torn, spiky
  // edges at the shoulders, smeared sleeves. Ordinary sleeves (not sewn to the body down to its lower part) are left as they were.)
  const torsoSleeves = (() => {
    const out = new Set();
    if (!drawing || !proj || legsMode || !F.P || !F.VK) return out;
    const bodyKeys = new Set();
    let y0 = 1e9, y1 = -1e9;
    for (let t = 0; t < F.tri.length; t++) if (F.islands[F.tri[t]]?.label === 'body') for (let k = 0; k < 3; k++) { const i = F.DI[t * 3 + k]; bodyKeys.add(F.VK[i]); const y = F.P[i * 3 + 1]; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (!(y1 > y0)) return out;
    // (sewn to the body in at least 12 of the 13 twentieths of its height below 60 %: a seam down the side, not a cuff resting on a hip)
    for (const L of ['sleeveL', 'sleeveR']) {
      const bands = new Set();
      for (let t = 0; t < F.tri.length; t++) if (F.islands[F.tri[t]]?.label === L) for (let k = 0; k < 3; k++) { const i = F.DI[t * 3 + k], f = (F.P[i * 3 + 1] - y0) / (y1 - y0); if (f < 0.6 && bodyKeys.has(F.VK[i])) bands.add(Math.round(f * 20)); }
      if (bands.size >= 12) out.add(L);
    }
    // (both sides, or none: a model with one such side (its other side panel part of the body) is left as it was)
    if (out.size < 2) out.clear();
    return out;
  })();
  // (FIXER34 22 Dec: a print layout or a mockup on a top whose sleeve pieces run on down its sides to the hem, sewn to the body all
  // the way (as above; the American football jersey: yoke, sleeve and side panel pieces, scattered over its flat map): laid as a
  // design picture is on it: its torso as one, seen from its side (the body and the sleeve pieces' cloth on the torso: the side
  // panels, the yoke) on the front's / back's picture by the torso's own width, and its arms (the sleeve pieces out past the
  // torso's sides) seen from their side on the sleeve's picture. Laid on the flat map, the sleeve's picture was spread over all
  // those scattered pieces: torn blobs of stripes over the shoulders and sides (a print layout) and streaks down the sides (a mockup).)
  const sideLaid = (() => {
    if (drawing || bottoms || legsMode || !F.P || !F.VK || !(read.front || read.back)) return null;
    const bodyKeys = new Set();
    let y0 = 1e9, y1 = -1e9;
    for (let t = 0; t < F.tri.length; t++) if (F.islands[F.tri[t]]?.label === 'body') for (let k = 0; k < 3; k++) { const i = F.DI[t * 3 + k]; bodyKeys.add(F.VK[i]); const y = F.P[i * 3 + 1]; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (!(y1 > y0)) return null;
    for (const L of ['sleeveL', 'sleeveR']) {
      const bands = new Set();
      for (let t = 0; t < F.tri.length; t++) if (F.islands[F.tri[t]]?.label === L) for (let k = 0; k < 3; k++) { const i = F.DI[t * 3 + k], f = (F.P[i * 3 + 1] - y0) / (y1 - y0); if (f < 0.6 && bodyKeys.has(F.VK[i])) bands.add(Math.round(f * 20)); }
      if (bands.size < 12) return null;
    }
    return { frames: new Map() };
  })();
  // (FIXER34 23 Dec: the slits of such a top's front: frontMarks' test (tall narrow marks of another colour than the body's, in its
  // lower half, away from its middle) plus at least 1.5 % of its width wide, at least 35 % of their box filled (a slanted slit), one
  // per side (the biggest). At the website's page size the print layout's front has a thin light line down each side, which
  // frontMarks counted as two more slits, and then kept none (the white bars stayed); the AI mockup's left slit is slanted.)
  const slitsOf = (r, cx) => {
    const { k, bx0, by0, w, h, px: d, inside, main: M } = r, n = w * h, count = new Map();
    for (let p = 0; p < n; p += 3) { if (!inside[p]) continue; const i = p * 4, key = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4); count.set(key, (count.get(key) ?? 0) + 1); }
    if (!count.size) return null;
    const top = [...count].sort((p, q) => q[1] - p[1])[0][0], body = [((top >> 8) & 15) * 16 + 8, ((top >> 4) & 15) * 16 + 8, (top & 15) * 16 + 8];
    const other = new Uint8Array(n);
    for (let p = 0; p < n; p++) if (inside[p]) { const i = p * 4; if (Math.abs(d[i] - body[0]) + Math.abs(d[i + 1] - body[1]) + Math.abs(d[i + 2] - body[2]) > 120) other[p] = 1; }
    const mw = (M.x1 - M.x0) * k, mh = (M.y1 - M.y0) * k, mcx = (cx - bx0) * k, my0 = (M.y0 - by0) * k, seen = new Uint8Array(n), stack = new Int32Array(n), best = [null, null];
    for (let s = 0; s < n; s++) {
      if (!other[s] || seen[s]) continue;
      const m = { area: 0, x0: w, y0: h, x1: 0, y1: 0 };
      let t = 0; stack[t++] = s; seen[s] = 1;
      while (t) {
        const p = stack[--t], x = p % w, y = (p - x) / w;
        m.area++; if (x < m.x0) m.x0 = x; if (x > m.x1) m.x1 = x; if (y < m.y0) m.y0 = y; if (y > m.y1) m.y1 = y;
        for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) if (q >= 0 && other[q] && !seen[q]) { seen[q] = 1; stack[t++] = q; }
      }
      const bw = m.x1 - m.x0 + 1, bh = m.y1 - m.y0 + 1, mx = (m.x0 + m.x1) / 2;
      if (bh >= 2.5 * bw && bh >= 0.06 * mh && bh <= 0.35 * mh && bw <= 0.08 * mw && bw >= Math.max(3, 0.015 * mw) && (m.y0 + m.y1) / 2 > my0 + 0.45 * mh && Math.abs(mx - mcx) >= 0.25 * mw && m.area >= 0.35 * bw * bh) { const sd = mx < mcx ? 0 : 1; if (!best[sd] || m.area > best[sd].area) best[sd] = m; }
    }
    const slits = best.filter(Boolean).map((m) => ({ x0: bx0 + m.x0 / k, y0: by0 + m.y0 / k, x1: bx0 + (m.x1 + 1) / k, y1: by0 + (m.y1 + 1) / k }));
    return slits.length ? { body: '#' + body.map((v) => v.toString(16).padStart(2, '0')).join(''), slits } : null;
  };
  if (sideLaid && !marks && read.front) sideSlits = slitsOf(read.front, ((s) => (s[0] + s[1]) / 2)(bodySides(read.front)));
  // (one side's frame: the torso's own straight-on sides (15-60 % up, below the arms), each sleeve piece an arm or the torso's, the
  // arms' own lines)
  const sideFrame = (h) => {
    if (sideLaid.frames.has(h)) return sideLaid.frames.get(h);
    const side = h ? 'back' : 'front', other = h ? 'front' : 'back', role = read[side] ? side : other, r = read[role], ur = unrollOf(F), P = F.P;
    const own = (I) => I && (I.half ? 1 : 0) === h && /^(body|sleeve[LR])$/.test(I.label);
    const sx = (c) => (h ? -P[F.DI[c] * 3] : P[F.DI[c] * 3]);
    let y0 = 1e9, y1 = -1e9;
    for (let t = 0; t < F.tri.length; t++) if (own(F.islands[F.tri[t]])) for (let k = 0; k < 3; k++) { const y = P[F.DI[t * 3 + k] * 3 + 1]; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const NB = 64, lo = new Float64Array(NB).fill(1e9), hi = new Float64Array(NB).fill(-1e9);
    for (let t = 0; t < F.tri.length; t++) if (own(F.islands[F.tri[t]])) for (let k = 0; k < 3; k++) { const c = t * 3 + k, b = Math.min(NB - 1, Math.max(0, Math.floor(((P[F.DI[c] * 3 + 1] - y0) / (y1 - y0)) * NB))), x = sx(c); if (x < lo[b]) lo[b] = x; if (x > hi[b]) hi[b] = x; }
    const ls = [], hs = [];
    for (let b = Math.round(0.15 * NB); b <= Math.round(0.6 * NB); b++) if (hi[b] > lo[b]) { ls.push(lo[b]); hs.push(hi[b]); }
    const md = (l) => l.sort((p, q) => p - q)[l.length >> 1];
    if (!r || !ls.length || !(y1 > y0)) { sideLaid.frames.set(h, null); return null; }
    const sa = md(ls), sc = md(hs), [pa, pc] = sidesOf(r, 0), m = r.main;
    const X = (c) => { const i = F.DI[c] * 3, x = ur ? ur(P[i], P[i + 1], P[i + 2], h) : P[i]; return h ? -x : x; };
    // (a point laid past the picture's outline (the side panels turned away): a mockup's turned back in over it, at most 6 % of the
    // row's width (clear of its ragged cut-out edge); a print layout's held just inside its own clean edge (FIXER34 22 Dec, TESTER14
    // FAIL -743: turned back in, by the armholes, where the front panel's rows end beside its wordmark, the torso's cloth out past them
    // took the wordmark's end: a streaky red / white block beside it on the chest))
    const seen = (c) => {
      const q = [pa + ((X(c) - sa) / Math.max(1e-4, sc - sa)) * (pc - pa), m.y0 + (1 - (P[F.DI[c] * 3 + 1] - y0) / (y1 - y0)) * (m.y1 - m.y0)], row = smoothRow(r, q[1]);
      if (row) { const k = 0.06 * (row[1] - row[0]), e = 0.01 * (row[1] - row[0]); if (!mocked) q[0] = Math.min(row[1] - e, Math.max(row[0] + e, q[0])); else if (q[0] > row[1] - e) q[0] = row[1] - e - Math.min(k, q[0] - (row[1] - e)); else if (q[0] < row[0] + e) q[0] = row[0] + e + Math.min(k, row[0] + e - q[0]); }
      return q;
    };
    // (a sleeve piece is the arm's when most of its points are out past the torso's sides (by 6 % of its width: a side panel's top by
    // the armpit stays the torso's))
    const arm = new Set(), pts = { sleeveL: [], sleeveR: [] };
    const on = new Map(); for (let t = 0; t < F.tri.length; t++) { const j = F.tri[t], I = F.islands[j]; if (!own(I) || I.label === 'body') continue; const e = on.get(j) ?? on.set(j, [0, 0]).get(j); for (let k = 0; k < 3; k++) { const x = sx(t * 3 + k); if (x < sa - 0.06 * (sc - sa) || x > sc + 0.06 * (sc - sa)) e[0]++; e[1]++; } }
    for (const [j, [o, n]] of on) if (o > 0.5 * n) arm.add(j);
    for (let t = 0; t < F.tri.length; t++) if (arm.has(F.tri[t])) for (let k = 0; k < 3; k++) pts[F.islands[F.tri[t]].label].push([sx(t * 3 + k), P[F.DI[t * 3 + k] * 3 + 1]]);
    const cx = (sa + sc) / 2, lines = {};
    for (const L of ['sleeveL', 'sleeveR']) {
      const p = pts[L];
      if (p.length < 30) continue;
      // (the arm's line: its points' main direction as seen, from its root out to its end (outwards and down); across it, from under
      // the arm (0) to its top (1), per stretch along it)
      let mx = 0, my = 0; for (const [x, y] of p) { mx += x; my += y; } mx /= p.length; my /= p.length;
      let a = 0, b = 0, d2 = 0; for (const [x, y] of p) { a += (x - mx) ** 2; b += (x - mx) * (y - my); d2 += (y - my) ** 2; }
      const th = 0.5 * Math.atan2(2 * b, a - d2), sg = mx >= cx ? 1 : -1;
      let d = [Math.cos(th), Math.sin(th)];
      if (d[0] * sg - d[1] < 0) d = [-d[0], -d[1]];
      let n = [-d[1], d[0]];
      if (n[0] * sg + n[1] < 0) n = [-n[0], -n[1]];
      const ts = p.map(([x, y]) => (x - mx) * d[0] + (y - my) * d[1]).sort((u, v) => u - v), t0 = ts[Math.floor(0.01 * ts.length)], t1 = ts[Math.floor(0.99 * ts.length)];
      const NA = 24, qlo = new Float64Array(NA).fill(1e9), qhi = new Float64Array(NA).fill(-1e9), bin = (t) => Math.min(NA - 1, Math.max(0, Math.floor(((t - t0) / ((t1 - t0) || 1)) * NA)));
      for (const [x, y] of p) { const t = (x - mx) * d[0] + (y - my) * d[1], q = (x - mx) * n[0] + (y - my) * n[1], k = bin(t); if (q < qlo[k]) qlo[k] = q; if (q > qhi[k]) qhi[k] = q; }
      // (each stretch's span, the gaps filled from their neighbours and smoothed)
      const span = []; for (let k = 0; k < NA; k++) span.push(qhi[k] > qlo[k] ? [qlo[k], qhi[k]] : null);
      for (let k = 0; k < NA; k++) if (!span[k]) { for (let e = 1; e < NA; e++) { const s = span[k - e] ?? span[k + e]; if (s) { span[k] = s; break; } } }
      const sm = span.map((_, k) => { let l = 0, hh = 0, w = 0; for (let e = -2; e <= 2; e++) { const s = span[k + e]; if (s) { l += s[0]; hh += s[1]; w++; } } return [l / w, hh / w]; });
      const bx = p.reduce((o, [x, y]) => [Math.min(o[0], x), Math.min(o[1], y), Math.max(o[2], x), Math.max(o[3], y)], [1e9, 1e9, -1e9, -1e9]);
      lines[L] = { mx, my, d, n, t0, t1, bin, sm, bx };
    }
    const fr = { pc: main(role), seen, arm, lines };
    sideLaid.frames.set(h, fr);
    return fr;
  };
  // (FIXER34 22 Dec: each arm's own line in 3D (both halves' arm pieces together): its middle, its way from the shoulder out to its end,
  // its outer side and its front square to it; how far along it the arm runs (its top: the 1st hundredth; its end: the 99th) and its own
  // thickness (the median distance from the line past 30 % out))
  const armRound = (L) => {
    const memo = sideLaid.round ?? (sideLaid.round = new Map());
    if (memo.has(L)) return memo.get(L);
    const P = F.P, f0 = sideFrame(0), f1 = sideFrame(1), idx = [];
    for (let t = 0; t < F.tri.length; t++) { const j = F.tri[t], I = F.islands[j]; if (I?.label !== L || !(I.half ? f1 : f0)?.arm.has(j)) continue; for (let k = 0; k < 3; k++) idx.push(F.DI[t * 3 + k] * 3); }
    let out = null;
    if (idx.length >= 90) {
      const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, sq = (a, D) => { const k = dot(a, D); return unit([a[0] - k * D[0], a[1] - k * D[1], a[2] - k * D[2]]); };
      const m = [0, 0, 0]; for (const i of idx) { m[0] += P[i]; m[1] += P[i + 1]; m[2] += P[i + 2]; } for (let k = 0; k < 3; k++) m[k] /= idx.length;
      const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; for (const i of idx) { const v = [P[i] - m[0], P[i + 1] - m[1], P[i + 2] - m[2]]; for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) C[a][b] += v[a] * v[b]; }
      const sg = m[0] >= 0 ? 1 : -1;
      let D = [0.2 * sg, -1, 0]; for (let it = 0; it < 40; it++) D = unit([0, 1, 2].map((a) => C[a][0] * D[0] + C[a][1] * D[1] + C[a][2] * D[2]));
      if (D[0] * sg - D[1] < 0) D = [-D[0], -D[1], -D[2]];
      // (its front: the side the body's front half lies on)
      let fz = 0, bz = 0, fn = 0, bn = 0; for (let t = 0; t < F.tri.length; t += 7) { const I = F.islands[F.tri[t]]; if (I?.label !== 'body') continue; const z = P[F.DI[t * 3] * 3 + 2]; if (I.half) { bz += z; bn++; } else { fz += z; fn++; } }
      const X = sq([sg, 0, 0], D), Z0 = sq([0, 0, fn && bn && fz / fn < bz / bn ? -1 : 1], D), kx = dot(Z0, X), Z = unit([Z0[0] - kx * X[0], Z0[1] - kx * X[1], Z0[2] - kx * X[2]]);
      const as = Float64Array.from(idx, (i) => (P[i] - m[0]) * D[0] + (P[i + 1] - m[1]) * D[1] + (P[i + 2] - m[2]) * D[2]).sort(), aLo = as[Math.floor(0.01 * (as.length - 1))], aHi = as[Math.floor(0.99 * (as.length - 1))];
      const rs = []; for (const i of idx) { const v = [P[i] - m[0], P[i + 1] - m[1], P[i + 2] - m[2]], a = dot(v, D); if ((a - aLo) / ((aHi - aLo) || 1) > 0.3) rs.push(Math.hypot(v[0] - a * D[0], v[1] - a * D[1], v[2] - a * D[2])); }
      const R0 = rs.length ? Float64Array.from(rs).sort()[rs.length >> 1] : 0;
      if (aHi > aLo && R0 > 0) out = { m, D, X, Z, aLo, aHi, R0 };
    }
    memo.set(L, out);
    return out;
  };
  // (an arm on the sleeve's picture: a print layout's sleeve panel laid outside up (its middle the arm's top, the front half of the left
  // sleeve its left half, of the right sleeve its right half), cap to cuff along the arm's line; a mockup's sleeve as seen (its back
  // half turned round, as above))
  const sideArm = (I, j, h) => {
    const fr = sideFrame(h), ln = fr?.lines[I.label];
    if (!ln) return null;
    const own = I.label, role = read[own] ? own : read.sleeveL ? 'sleeveL' : read.sleeveR ? 'sleeveR' : null, r = role && read[role];
    if (!r) return null;
    const m = r.main, P = F.P, sx = (c) => (h ? -P[F.DI[c] * 3] : P[F.DI[c] * 3]);
    if (mocked) {
      const [pa, pc] = sidesOf(r, 0), [x0, y0, x1, y1] = ln.bx;
      return { pc: main(role), at: (u, v, c) => { const x = pa + ((sx(c) - x0) / ((x1 - x0) || 1)) * (pc - pa); return [h ? pa + pc - x : x, m.y0 + ((y1 - P[F.DI[c] * 3 + 1]) / ((y1 - y0) || 1)) * (m.y1 - m.y0)]; } };
    }
    // (FIXER34 22 Dec, TESTER14 FAIL -743: a print layout's sleeve laid round the arm's own line (armRound): each point by its angle round
    // the arm (its outer side the panel's middle; its front the left half of the left sleeve's panel, the right half of the right one's;
    // under the arm the panel's sides) and by how far down the arm it is. Laid as seen from the front and the back, the arm's outer side
    // (seen edge-on) took one column of the panel, drawn out into streaks: both shoulder motifs smeared. A long sleeve's panel on a short
    // arm (laid at its own proportions, each row once round the arm, it would run on past the arm's end by more than 1.8 times the arm: a
    // jacket's sleeve on the jersey's short one) is laid so from the cap down, its motif round as on the jacket (squeezed into the short
    // arm it was squashed flat); else cap to cuff (a short sleeve's panel keeps its cuff band on the cuff).)
    const A = armRound(own);
    if (A) {
      const [pa, pc] = sidesOf(r, 0), H = m.y1 - m.y0, len = A.aHi - A.aLo, s = (pc - pa) / (2 * Math.PI * A.R0), uni = H / s > 1.8 * len, sgn = own === 'sleeveL' ? -1 : 1;
      return { pc: main(role), at: (u, v, c) => {
        const i = F.DI[c] * 3, d = [P[i] - A.m[0], P[i + 1] - A.m[1], P[i + 2] - A.m[2]], a = d[0] * A.D[0] + d[1] * A.D[1] + d[2] * A.D[2], e = [d[0] - a * A.D[0], d[1] - a * A.D[1], d[2] - a * A.D[2]];
        let ph = Math.atan2(e[0] * A.Z[0] + e[1] * A.Z[1] + e[2] * A.Z[2], e[0] * A.X[0] + e[1] * A.X[1] + e[2] * A.X[2]);
        // (each half's angles taken round its own side, so a triangle under the arm never spans the panel)
        if (h === 0 && ph < -Math.PI / 2) ph += 2 * Math.PI; else if (h !== 0 && ph > Math.PI / 2) ph -= 2 * Math.PI;
        const py = uni ? Math.min(m.y1, m.y0 + Math.max(0, a - A.aLo) * s) : m.y0 + Math.min(1, Math.max(0, (a - A.aLo) / (len || 1))) * H;
        const [ra, rb] = smoothRow(r, py) ?? [pa, pc], md = (ra + rb) / 2, w = Math.min(1, Math.max(-1, (sgn * ph) / Math.PI));
        return [w < 0 ? md + w * (md - ra) : md + w * (rb - md), py];
      } };
    }
    const part = (own === 'sleeveL') === (h === 0) ? -1 : 1;
    return { pc: main(role), at: (u, v, c) => {
      const x = sx(c) - ln.mx, y = P[F.DI[c] * 3 + 1] - ln.my, t = x * ln.d[0] + y * ln.d[1], q = x * ln.n[0] + y * ln.n[1], [qa, qb] = ln.sm[ln.bin(t)];
      const f = Math.min(1, Math.max(0, (q - qa) / ((qb - qa) || 1))), py = m.y0 + Math.min(1, Math.max(0, (t - ln.t0) / ((ln.t1 - ln.t0) || 1))) * (m.y1 - m.y0);
      const [a, b] = smoothRow(r, py) ?? sidesOf(r, 0), mid = (a + b) / 2;
      return [part < 0 ? a + f * (mid - a) : b - f * (b - mid), py];
    } };
  };
  const frameCache = new Map();
  // (FIXER27 17 Dec, TESTER14 FAIL -691: the arm (its shoulder cap and sleeve) laid round its own line, not as seen: each point by
  // how far out along the arm it is (from the torso's side to the arm's end: the picture sleeve's armhole to its cuff) and by its
  // angle round the arm (the top of the arm the sleeve's upper edge, its front / back the middle, under the arm its lower edge).
  // As seen, the cap's top and the sleeve's sides (turned up, down, away) took one line of the picture each, drawn out into
  // streaks, and the wrinkles gave saw-tooth edges. The front and back halves meet on the arm's top and under it, where both take
  // the same edge of the sleeve.)
  const armCache = new Map();
  const armOf = (L, s) => {
    const key = L + '|' + s.A.join(',') + (s.hang ? '|h' : '');
    if (armCache.has(key)) return armCache.get(key);
    const P = F.P, idx = [];
    let n = 0, mx = 0, my = 0, mz = 0, bx0 = 1e9, bx1 = -1e9;
    for (let t = 0; t < F.tri.length; t++) if (F.islands[F.tri[t]]?.label === L) for (let k = 0; k < 3; k++) { const i = F.DI[t * 3 + k] * 3; idx.push(i); }
    for (let k = 0; k < idx.length; k++) { const x = P[idx[k]]; if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; }
    // (the torso's side as seen (both halves' sides alike: the front half's), on this arm's side of the body)
    const T0 = torsoSides();
    if (!T0) { armCache.set(key, null); return null; }
    const sg = bx0 + bx1 > 0 ? 1 : -1, side = sg > 0 ? T0[1] : -T0[0], w = T0[1] - T0[0];
    const pts = idx.filter((i) => P[i] * sg > side + 0.04 * w);
    if (pts.length < 30) { armCache.set(key, null); return null; }
    for (const i of pts) { mx += P[i]; my += P[i + 1]; mz += P[i + 2]; n++; }
    mx /= n; my /= n; mz /= n;
    // (the arm's line: its cloth's main direction (out from the body), through its middle)
    const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (const i of pts) { const v = [P[i] - mx, P[i + 1] - my, P[i + 2] - mz]; for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) C[a][b] += v[a] * v[b]; }
    let d = [sg, -0.5, 0];
    for (let it = 0; it < 30; it++) { const q = [0, 1, 2].map((a) => C[a][0] * d[0] + C[a][1] * d[1] + C[a][2] * d[2]), l = Math.hypot(...q) || 1; d = q.map((v) => v / l); }
    if (d[0] * sg < 0) d = d.map((v) => -v);
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
    const up = norm([0 - d[1] * d[0], 1 - d[1] * d[1], 0 - d[1] * d[2]]);
    // (along: 0 where the line leaves the torso's side, 1 at the arm's end (its 99th part))
    const along = (i) => (P[i] - mx) * d[0] + (P[i + 1] - my) * d[1] + (P[i + 2] - mz) * d[2];
    const ts = Float64Array.from(pts, along).sort(), tE = ts[Math.floor(0.99 * (ts.length - 1))], t0 = Math.abs(d[0]) > 0.2 ? (sg * side - mx) / d[0] : ts[0];
    // (the arm's own thickness: its cloth's distance from the line, the median out along it (past 30 %))
    const rs = [];
    for (const i of pts) { const v = [P[i] - mx, P[i + 1] - my, P[i + 2] - mz], a = dot(v, d); if ((a - t0) / ((tE - t0) || 1) > 0.3) rs.push(Math.hypot(v[0] - a * d[0], v[1] - a * d[1], v[2] - a * d[2])); }
    const R0 = rs.length ? Float64Array.from(rs).sort()[rs.length >> 1] : 0.06;
    // (FIXER28 17 Dec: a hanging sleeve (above): per twenty-fourth round the arm, its hem's place along the arm (the cloth's
    // farthest out there, its 97th part), smoothed round; a point's way along is to that hem, so the cuff runs round the hem)
    const fw = [d[1] * up[2] - d[2] * up[1], d[2] * up[0] - d[0] * up[2], d[0] * up[1] - d[1] * up[0]], NA = 24;
    const angOf = (r) => { const a = Math.atan2(dot(r, fw), dot(r, up)); return ((a / (2 * Math.PI)) * NA + NA) % NA; };
    let hem = null;
    if (s.hang) {
      const per = Array.from({ length: NA }, () => []);
      for (const i of pts) { const v = [P[i] - mx, P[i + 1] - my, P[i + 2] - mz], a = dot(v, d), r = [v[0] - a * d[0], v[1] - a * d[1], v[2] - a * d[2]]; per[Math.floor(angOf(r)) % NA].push((a - t0) / ((tE - t0) || 1)); }
      const raw = per.map((l) => (l.length > 5 ? Float64Array.from(l).sort()[Math.floor(0.97 * (l.length - 1))] : NaN)), ok = raw.filter((x) => x > 0.2);
      if (ok.length > NA / 2) {
        const fill = raw.map((x, b) => { if (x > 0.2) return x; for (let k = 1; k < NA; k++) for (const c of [b - k, b + k]) { const y = raw[(c + NA) % NA]; if (y > 0.2) return y; } return 1; });
        hem = fill.map((_, b) => (fill[(b + NA - 1) % NA] + 2 * fill[b] + fill[(b + 1) % NA]) / 4);
      }
    }
    // (FIXER28 17 Dec, TESTER14 FAIL -695: a hanging sleeve: this piece's cloth below the armpit and not out past the torso's side
    // (its side panel down to the hem) is the torso's: 1 there, 0 on the arm, eased over a little. The arm's own line runs
    // straight down there, so the side panel read as past the arm's end and took the cuff's blues in jagged blocks)
    let yPit = 1e9;
    if (s.hang) for (const i of pts) if ((along(i) - t0) / ((tE - t0) || 1) < 0.25 && P[i + 1] < yPit) yPit = P[i + 1];
    const sideOf = (i) => { if (!s.hang || !(yPit < 1e9)) return 0; const xo = (P[i] * sg - side) / w, a = Math.min(1, Math.max(0, (0.08 - xo) / 0.05)), b = Math.min(1, Math.max(0, (yPit - P[i + 1]) / (0.04 * w))); return a * b; };
    const own = s.hang ? (() => {
      const M = [(s.CB[0] + s.U[0]) / 2, (s.CB[1] + s.U[1]) / 2], ex = s.U[0] - s.CB[0], ey = s.U[1] - s.CB[1], el = Math.hypot(ex, ey);
      if (!(el > 0)) return null;
      const Hs = [s.S[0] - M[0], s.S[1] - M[1]];
      let n = [-ey / el, ex / el];
      if (n[0] * Hs[0] + n[1] * Hs[1] < 0) n = [-n[0], -n[1]];
      const L = n[0] * Hs[0] + n[1] * Hs[1];
      return L > 0 ? { M, n, L } : null;
    })() : null;
    const out = { sg, s, map: (c, h) => {
      const i = F.DI[c] * 3, v = [P[i] - mx, P[i + 1] - my, P[i + 2] - mz], a = dot(v, d), r = [v[0] - a * d[0], v[1] - a * d[1], v[2] - a * d[2]];
      const tr = (a - t0) / ((tE - t0) || 1); let t = Math.min(1, Math.max(-0.6, tr)); const rl = Math.hypot(...r) || 1, th = Math.asin(Math.min(1, Math.max(-1, dot(r, up) / rl)));
      // (q: 1 on the arm's top, -1 under it, by the angle up or down from the arm's middle (front and back alike: the two halves meet
      // on the same place, wherever the model's split between them runs))
      const q = Math.min(1, Math.max(-1, th / (Math.PI / 2))), e = s.hang ? 0.2 : 0.08, f = (s.hang ? (1 - Math.abs(q)) / 2 : (1 - q) / 2) * (1 - 2 * e) + e;
      if (hem && tr > 0) { const g = angOf(r), b = Math.floor(g) % NA, w = g - Math.floor(g), he = hem[b] * (1 - w) + hem[(b + 1) % NA] * w; t = Math.min(1, tr / Math.max(0.2, he)); }
      // (and from a fifth of the way out: the picture's armhole line (straight down from the shoulder) runs through the body's
      // trims by the neck, which drew a blue streak over the shoulder cap)
      if (s.hang) t = 0.2 + 0.8 * Math.max(0, t);
      // (on the picture: between the sleeve's upper edge (S to the cuff's top) and its lower edge (U to the cuff's bottom))
      const top = [s.S[0] + (s.CT[0] - s.S[0]) * t, s.S[1] + (s.CT[1] - s.S[1]) * t], bot = [s.U[0] + (s.CB[0] - s.U[0]) * t, s.U[1] + (s.CB[1] - s.U[1]) * t];
      // (FIXER28 17 Dec, TESTER14 FAIL -695: a hanging sleeve: its way up from the hem (0 at the hem, 1 at the shoulder's top), for
      // the cuff strip (torsoFrame), and its place on its own view's line (the same line, its own picture), where it runs into
      // the torso by the shoulder)
      if (own) { const g = Math.min(0.45, Math.max(0.04, 1 - t)); return [own.M[0] + own.n[0] * own.L * g, own.M[1] + own.n[1] * own.L * g, tr, rl / R0, sideOf(i), Math.max(0, 1 - t), (yPit - P[i + 1]) / w]; }
      return [top[0] + (bot[0] - top[0]) * f, top[1] + (bot[1] - top[1]) * f, tr, rl / R0, sideOf(i), null];
    } };
    armCache.set(key, out);
    return out;
  };
  // (FIXER28 17 Dec: a picture's sleeves that hang down (their cuff well below the armhole's middle, the cuff edge short beside
  // the armhole: an AI design, the jersey drawn as worn): marked `hang`; when only one of a view's two reads so (the other's cuff
  // corner found up on its shoulder), that one mirrored about the body's middle is used for both)
  const hangingSleeves = (sl, r) => {
    if (!sl) return sl;
    const d2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const hangs = (s) => !!s?.read && s.C[1] - s.A[1] > 0.25 * d2(s.S, s.U) && d2(s.CT, s.CB) < 0.35 * d2(s.S, s.U);
    const R = hangs(sl.right), Lf = hangs(sl.left);
    if (!R && !Lf) return sl;
    const cx = (r.main.x0 + r.main.x1) / 2, mir = (p) => [2 * cx - p[0], p[1]], flip = (s, o) => ({ ...s, read: o?.read ?? s.read, S: mir(s.S), U: mir(s.U), CT: mir(s.CT), CB: mir(s.CB), A: mir(s.A), C: mir(s.C), hang: true });
    return { ...sl, right: R ? { ...sl.right, hang: true } : flip(sl.left, sl.right), left: Lf ? { ...sl.left, hang: true } : flip(sl.right, sl.left) };
  };
  let hangUsed = false;   /* FIXER28 17 Dec: a hanging sleeve laid (seam line between its halves, below) */
  let sidesMemo;
  const torsoSides = () => {
    if (sidesMemo !== undefined) return sidesMemo;
    const NB = 64, lo = new Float64Array(NB).fill(1e9), hi = new Float64Array(NB).fill(-1e9);
    let y0 = 1e9, y1 = -1e9;
    const own = (I) => I && !I.half && (I.label === 'body' || torsoSleeves.has(I.label));
    for (let t = 0; t < F.tri.length; t++) if (own(F.islands[F.tri[t]])) for (let k = 0; k < 3; k++) { const y = F.P[F.DI[t * 3 + k] * 3 + 1]; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    for (let t = 0; t < F.tri.length; t++) if (own(F.islands[F.tri[t]])) for (let k = 0; k < 3; k++) { const c = t * 3 + k, b = Math.min(NB - 1, Math.max(0, Math.floor(((F.P[F.DI[c] * 3 + 1] - y0) / (y1 - y0)) * NB))), x = F.P[F.DI[c] * 3]; if (x < lo[b]) lo[b] = x; if (x > hi[b]) hi[b] = x; }
    const ls = [], hs = [];
    for (let b = Math.round(0.15 * NB); b <= Math.round(0.6 * NB); b++) if (hi[b] > lo[b]) { ls.push(lo[b]); hs.push(hi[b]); }
    const md = (l) => l.sort((p, q) => p - q)[l.length >> 1];
    sidesMemo = ls.length ? [md(ls), md(hs)] : null;
    return sidesMemo;
  };
  const torsoFrame = (h) => {
    if (!torsoSleeves.size) return null;
    if (frameCache.has(h)) return frameCache.get(h);
    const side = h ? 'back' : 'front', other = h ? 'front' : 'back', vw = views[side] ?? views[other], r = read[side] ?? read[other], ur = unrollOf(F);
    let out = null;
    if (vw?.whole && r) {
      const X = (c) => { const i = F.DI[c] * 3, x = ur ? ur(F.P[i], F.P[i + 1], F.P[i + 2], h) : F.P[i]; return h ? -x : x; };
      const own = (I) => I && (I.half ? 1 : 0) === h && (I.label === 'body' || torsoSleeves.has(I.label));
      let y0 = 1e9, y1 = -1e9;
      for (let t = 0; t < F.tri.length; t++) if (own(F.islands[F.tri[t]])) for (let k = 0; k < 3; k++) { const y = F.P[F.DI[t * 3 + k] * 3 + 1]; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      // (the torso's width as seen: its cloth's outermost points per row (straight on, its sides turned away not rolled out), their
      // median over 15-60 % up (below the arms))
      const NB = 64, lo = new Float64Array(NB).fill(1e9), hi = new Float64Array(NB).fill(-1e9);
      for (let t = 0; t < F.tri.length; t++) if (own(F.islands[F.tri[t]])) for (let k = 0; k < 3; k++) { const c = t * 3 + k, b = Math.min(NB - 1, Math.max(0, Math.floor(((F.P[F.DI[c] * 3 + 1] - y0) / (y1 - y0)) * NB))), x = h ? -F.P[F.DI[c] * 3] : F.P[F.DI[c] * 3]; if (x < lo[b]) lo[b] = x; if (x > hi[b]) hi[b] = x; }
      const ls = [], hs = [];
      for (let b = Math.round(0.15 * NB); b <= Math.round(0.6 * NB); b++) if (hi[b] > lo[b]) { ls.push(lo[b]); hs.push(hi[b]); }
      const md = (l) => l.sort((p, q) => p - q)[l.length >> 1];
      if (ls.length && y1 > y0) {
        const sa = md(ls), sc = md(hs), [pa, pc] = sidesOf(r, 0), m = r.main;
        const seen = (c) => [pa + ((X(c) - sa) / Math.max(1e-4, sc - sa)) * (pc - pa), m.y0 + (1 - (F.P[F.DI[c] * 3 + 1] - y0) / (y1 - y0)) * (m.y1 - m.y0)];
        // (a point laid past the drawn garment's outline (the side panels turned away): turned back in over the outline, at most 6 % of
        // the row's width in, so it takes the cloth just inside the edge (its side panel's colour), never the cut-out's ragged edge
        // or the fill outside it)
        const Wr = vw.whole(), ease = (q) => { const row = Wr ? smoothRow(Wr, q[1]) : null; if (row) { const k = 0.06 * (row[1] - row[0]), e = 0.01 * (row[1] - row[0]); if (q[0] > row[1] - e) q[0] = row[1] - e - Math.min(k, q[0] - (row[1] - e)); else if (q[0] < row[0] + e) q[0] = row[0] + e + Math.min(k, row[0] + e - q[0]); } return q; };
        // (each torso sleeve piece's arm: round its own line (armOf), on the picture's sleeve on its side)
        const arms = {};
        const sl = hangingSleeves(vw.sleeves, r);
        if (sl !== vw.sleeves) hangUsed = true;
        for (const L of torsoSleeves) { const s = sl?.[(L === 'sleeveL') === (h === 0) ? 'right' : 'left']; arms[L] = s?.read ? armOf(L, s) : null; }
        out = { pc: main(null, vw.whole()), seen, ease, arms, sa, sc, X: (c) => (h ? -F.P[F.DI[c] * 3] : F.P[F.DI[c] * 3]) };
        if (sl !== vw.sleeves && out.pc) {
          // (FIXER28 17 Dec, TESTER14 FAIL -695: hanging sleeves: each arm, front and back half alike, takes its colours up one line
          // of the FRONT view's same sleeve (from the middle of its hem, square to the hem, up to the shoulder's height), drawn as a
          // strip beside this view's picture: every point round the arm at one way up from the hem takes one colour, so the cuff
          // bands run round the arm even and sharp and the two halves meet with one cuff (each half on its own view's slanting
          // sleeve: blurred white, the cuff in other blues at other heights front and back, a seam down the arm's side))
          const sF = h && views.front?.sleeves && read.front ? hangingSleeves(views.front.sleeves, read.front) : sl, src = h && sF === views.front?.sleeves ? sl : sF;
          const GM = 0.45, NS = 256, LW = 16, base = out.pc, cw = base.canvas.width, ch = base.canvas.height, W = cw + 2 * LW, H = Math.max(ch, NS);
          const lines = ['sleeveL', 'sleeveR'].map((L) => {
            const q = src?.[L === 'sleeveL' ? 'right' : 'left'];
            if (!q?.read) return null;
            const M = [(q.CB[0] + q.U[0]) / 2, (q.CB[1] + q.U[1]) / 2], ex = q.U[0] - q.CB[0], ey = q.U[1] - q.CB[1], el = Math.hypot(ex, ey);
            if (!(el > 0)) return null;
            const e = [ex / el, ey / el], Hs = [q.S[0] - M[0], q.S[1] - M[1]];
            let n = [-e[1], e[0]];
            if (n[0] * Hs[0] + n[1] * Hs[1] < 0) n = [-n[0], -n[1]];
            const Ls = n[0] * Hs[0] + n[1] * Hs[1];
            return Ls > 0 ? { M, e, n, Ls } : null;
          });
          if (lines[0] && lines[1]) {
            const cv = canvasOf(W, H), g = cv.getContext('2d');
            g.drawImage(base.canvas, 0, 0);
            g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
            lines.forEach((ln, l) => {
              const x0 = cw + l * LW, k = 2, sy = (NS - 1) / (GM * ln.Ls), { M, e, n } = ln;
              g.save(); g.beginPath(); g.rect(x0, 0, LW, NS); g.clip();
              // (image place p to x0 + LW / 2 + k (e . (p - M)) across, sy (n . (p - M)) down: row 0 at the hem)
              g.setTransform(k * e[0], sy * n[0], k * e[1], sy * n[1], x0 + LW / 2 - k * (e[0] * M[0] + e[1] * M[1]), -sy * (n[0] * M[0] + n[1] * M[1]));
              g.drawImage(image, 0, 0);
              g.restore();
            });
            // (each row of a strip its mean across (the picture's grain on the black sleeve drew thin grey rings round the arm))
            const sd = g.getImageData(cw, 0, 2 * LW, NS), dd = sd.data;
            for (let l = 0; l < 2; l++) for (let y = 0; y < NS; y++) {
              const m = [0, 0, 0, 0];
              for (let x = l * LW + 2; x < (l + 1) * LW - 2; x++) for (let ch = 0; ch < 4; ch++) m[ch] += dd[(y * 2 * LW + x) * 4 + ch];
              for (let x = l * LW; x < (l + 1) * LW; x++) for (let ch = 0; ch < 4; ch++) dd[(y * 2 * LW + x) * 4 + ch] = Math.round(m[ch] / (LW - 4));
            }
            g.putImageData(sd, cw, 0);
            const lane = { sleeveL: 0, sleeveR: 1 };
            out.pc = { canvas: cv, at: (px, py) => {
              if (px <= -1e5) { const l = -1e6 - px; return [(cw + l * LW + LW / 2) / W, (0.5 + Math.min(1, Math.max(0.04 / GM, py / GM)) * (NS - 1)) / H]; }
              const [u, v] = base.at(px, py);
              return [(Math.min(1, Math.max(0, u)) * cw) / W, (Math.min(1, Math.max(0, v)) * ch) / H];
            } };
            out.lane = lane;
            // (and the torso's points never on this view's hanging sleeves: a place on the picture past a sleeve's armhole line
            // (its shoulder corner straight down to its underarm), down to just below the underarm, held on the body's side of
            // that line (the sleeve hangs over the body's side there: its cuff's inner end showed as a blue and white speck under
            // the arm))
            const holes = [sl.right, sl.left].filter((q) => q?.read && q.hang).map((q) => ({ S: q.S, U: q.U, sg: Math.sign(q.C[0] - (q.S[0] + q.U[0]) / 2) || 1 }));
            const ease0 = out.ease;
            out.ease = (q) => {
              const p = ease0(q);
              for (const o of holes) {
                const span = o.U[1] - o.S[1];
                if (!(span > 0) || p[1] < o.S[1] || p[1] > o.U[1] + 0.06 * span) continue;
                const f = Math.min(1, (p[1] - o.S[1]) / span), lx = o.S[0] + (o.U[0] - o.S[0]) * f - o.sg * 0.02 * span;
                if ((p[0] - lx) * o.sg > 0) p[0] = lx;
              }
              return p;
            };
          }
        }
        if (!vw.whole()) out = null;
      }
    }
    frameCache.set(h, out);
    return out;
  };
  const outwardOf = new Map();
  const outward = (j) => {
    if (!torsoSleeves.size) return false;
    if (outwardOf.has(j)) return outwardOf.get(j);
    let cx = 0, cz = 0, n = 0;
    for (let t = 0; t < F.tri.length; t++) if (F.islands[F.tri[t]]?.label === 'body') { const i = F.DI[t * 3] * 3; cx += F.P[i]; cz += F.P[i + 2]; n++; }
    cx /= n || 1; cz /= n || 1;
    let o = 0, s = 0;
    for (let t = 0; t < F.tri.length; t++) {
      if (F.tri[t] !== j) continue;
      const a = F.DI[t * 3] * 3, b = F.DI[t * 3 + 1] * 3, c = F.DI[t * 3 + 2] * 3, P = F.P;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      const nx = uy * vz - uz * vy, nz = ux * vy - uy * vx, mx = (P[a] + P[b] + P[c]) / 3 - cx, mz = (P[a + 2] + P[b + 2] + P[c + 2]) / 3 - cz;
      if (nx * mx + nz * mz > 0) o++; s++;
    }
    const r = s > 0 && o > 0.7 * s;
    outwardOf.set(j, r);
    return r;
  };
  const torsoPlan = (I, j) => {
    const T = torsoFrame(I.half ? 1 : 0);
    if (!T) return null;
    const A = T.arms[I.label], h = I.half ? 1 : 0;
    const isArm = I.label !== 'body' && I.label !== 'collar';
    const stripG = (c) => { if (!T.lane || !A) return null; const q = A.map(c, h); if (q[5] == null) return null; if (q[4] >= 0.5) return q[6] < 0.15 ? 1 : null; const w = Math.min(1, Math.max(0, (q[2] + 0.3) / 0.25), Math.max(0, (2 - q[3]) / 0.6)); return w * w * (3 - 2 * w) >= 0.999 ? q[5] : null; };
    return { pc: T.pc, at: (u, v, c) => {
      const s = T.ease(T.seen(c));
      if (!isArm || !A) return s;
      // (the shoulder cap and the arm on the sleeve, the yoke by the neck on the torso, run into each other between 30 % and 5 % of the
      // arm's length in from the torso's side (the sleeve's lines run on back along the picture's shoulder there); the side panels
      // below, far from the arm's line (past 1.4 to 2 times the arm's own thickness), stay on the torso)
      const q = A.map(c, h);
      // (FIXER28 17 Dec: a hanging arm: its side panel below the armpit the torso's; the arm itself on its cuff strip; between
      // (by the shoulder) run from the torso into its own view's line, on its own picture)
      // (on the strip only when all three corners of its triangle are: a triangle with corners on the strip and on the picture
      // drew the whole canvas between them. Just under the armpit the side panel takes the sleeve's own colour (the strip's top):
      // the picture's armpit there is the cuff's inner end (a blue and white speck))
      if (T.lane && q[5] != null) { const g = stripG(c); if (g != null && [0, 1, 2].every((m) => stripG(Math.floor(c / 3) * 3 + m) != null)) return [-1e6 - T.lane[I.label], g]; }
      if (T.lane && q[5] != null && q[4] >= 0.5) return s;
      const w = Math.min(1, Math.max(0, (q[2] + 0.3) / 0.25), Math.max(0, (2 - q[3]) / 0.6)), k = w * w * (3 - 2 * w);
      return [s[0] + (q[0] - s[0]) * k, s[1] + (q[1] - s[1]) * k];
    } };
  };
  const plan = F.islands.map((I, j) => {
    if (!I) return null;
    const L = I.label, h = I.half, side = h ? 'back' : 'front', other = h ? 'front' : 'back';
    /* FIXER34 22 Dec */ if (sideLaid && (L === 'body' || L === 'sleeveL' || L === 'sleeveR')) { const fr = sideFrame(h ? 1 : 0); if (fr) { if (L !== 'body' && fr.arm.has(j)) { const pa = sideArm(I, j, h ? 1 : 0); if (pa) return pa; } else if (fr.pc) return { pc: fr.pc, at: (u, v, c) => fr.seen(c) }; } }
    // (FIXER28 16 Dec: bottoms under a top's picture: the waistband and the cuffs their pieces whole in the band colour, so the
    // colour edge is the model's own seam (a straight cut across the picture left artwork flecks in the band and band colour
    // in the legs))
    if (triBand && (L === 'waist' || /^cuff[LR]$/.test(L))) return { pc: plainOf(bandHex), at: null };
    if (L === 'body' || (legsMode && (LEG.test(L) || L === 'waist' || /^cuff[LR]$/.test(L)))) {
      const tp = L === 'body' && !I.hold ? torsoPlan(I, j) : null;
      if (tp) return tp;
      const r = read[side] ?? read[other];
      if (!r) return null;
      // (FIXER25 15 Dec: a picture seen from the front laid on a top: a point beyond the picture's own outline on its row (a dress's
      // flared skirt wider than the drawn shirt) takes the outline's colour just inside it, never the smeared fill outside it)
      const at = flatFit(r, j);
      // (FIXER27 16 Dec: a body marked `hold` (the women's fitness top) laid as seen: on each row, its cloth that reaches past the
      // picture's outline (its side panels, turned away) is folded back onto the picture's outer quarter there, eased (the further
      // out, the deeper in), so the side panels show the picture's own side; held at the outline, every row took its edge colour
      // (blurred / stepped streaks, grey blocks). Everything inside the outline is laid exactly as before (badge, wordmark, number).)
      const reach = I.hold && (proj || G.seen?.(j)) && !legsMode ? holdReach(r, G.gOf[j]) : null;
      if (reach) {
        const [sL, sR] = sidesOf(r, 0), sMid = (sL + sR) / 2;
        return { pc: main(read[side] ? side : other, r), at: (u, v, c) => {
          const q = at(u, v, c), row = smoothRow(r, q[1]);
          if (!row) return q;
          const [eL, eR] = reach(q[1]);
          // (beyond the piece's side line (its usual width, not the row's own edge, which pinches in at the armholes): folded onto a band
          // 2-5 % of its half width in from that line (FIXER27 16 Dec: deeper bands repeated marks lying near the side, e.g. the AI picture's ®), clear of a drawn picture's ragged cut-out edge, and never past the row's own edge there; a point
          // inside the side line but past its row's edge eased at the edge as before)
          const pull = (x, e, S, edge) => {
            const sg = Math.sign(S - sMid), hw = Math.abs(S - sMid), o2 = S - 0.01 * hw * sg;
            if ((x - o2) * sg > 0) { const src = S - sg * hw * (0.02 + 0.03 * Math.tanh(Math.abs(x - o2) / Math.max(1e-4, Math.abs(e - o2)))), lim = edge - sg * 0.02 * hw; return (src - lim) * sg > 0 ? lim : src; }
            const k = 0.05 * Math.abs(row[1] - row[0]);
            return (x - edge) * sg > 0 ? edge + sg * k * Math.tanh(Math.abs(x - edge) / k) : x;
          };
          q[0] = q[0] > sMid ? pull(q[0], eR, sR, row[1]) : pull(q[0], eL, sL, row[0]);
          return q;
        } };
      }
      // (FIXER27 17 Dec: a model printed from both halves by its side seams (data seamHalves, the RU V-neck jersey): its side seam is
      // the picture's outline, so its cloth points past the row's edge are held just inside it, on the picture's own colour there:
      // eased out past it they took the blurred fill (soft yellow / blue blobs low on the sides).)
      // (FIXER27 17 Dec: and an upload's side laid on the flat map (not seen: the RU jersey's front under flat-jersey.png), its cloth past
      // the picture's outline held inside it the same way: sampled past the outline, by the right seam its band top ran down in a slanted
      // blue wedge with a soft blur at its foot (the picture's blurred fill there). Not a PDF (left as it was).)
      const sideIn = tripo.data?.seamHalves ? 0.01 : null;
      // (FIXER27 17 Dec: an upload (not a mockup photo, not a PDF) on such a model: by each
      // side seam the back's rows moved to meet the front's at each height (each half laid by its own piece's extent, their hem
      // bands sat at different heights there: a step at the seam); eased in over the outer 40 % of the back's width at that height
      // and out over the lower body (from 75 % to 55 % down its picture), so the back's middle and everything higher up (the number,
      // the marks) are laid as before, and the front as before)
      // (FIXER27 17 Dec: such a model's side laid on the flat map (the RU jersey's front under flat-jersey.png): by its side seams its rows
      // taken as seen from its side instead (by the point's own height, as the back is laid), eased in over the outer 20 % of its width:
      // the flat map's rows there ran down towards the right seam (the hem band's top in a slanted blue wedge); the middle (the badge)
      // as before)
      const seenRow = sideIn !== null && !mocked && !image.fromPdf && G.Gs ? (rr, jj, u, v, c) => { const g = G.Gs.gOf[jj]; if (!g) return null; const M = rr.main, y = G.Gs.gxy(jj, u, v, c)[1]; return M.y0 + (1 - y) * (M.y1 - M.y0); } : null;
      const seenEdge = (jj, u, v, c) => { const g = G.Gs.gOf[jj], x = g ? G.Gs.gxy(jj, u, v, c)[0] : 0.5, d = Math.min(x, 1 - x), s = Math.min(1, Math.max(0, (0.2 - d) / 0.16)); return s * s * (3 - 2 * s); };
      const asLaid = (rr, jj, y0, u, v, c) => { const e = seenEdge(jj, u, v, c), y = e > 0 ? seenRow(rr, jj, u, v, c) : null; return y === null ? y0 : y0 * (1 - e) + y * e; };
      const lift = (() => {
        if (sideIn === null || mocked || image.fromPdf || !h || legsMode || !F.P) return null;
        const T = liftTabs.has(read) ? liftTabs.get(read) : liftTabs.set(read, (() => {
          const NB = 48, bins = [0, 1, 2, 3].map(() => Array.from({ length: NB }, () => [])), xs = [0, 1].map(() => Array.from({ length: NB }, () => []));
          let y0 = 1e9, y1 = -1e9;
          for (let t = 0; t < F.tri.length; t++) { if (F.islands[F.tri[t]]?.label !== 'body') continue; for (let k = 0; k < 3; k++) { const Y = F.P[F.DI[t * 3 + k] * 3 + 1]; if (Y < y0) y0 = Y; if (Y > y1) y1 = Y; } }
          const binOf = (Y) => Math.min(NB - 1, Math.max(0, Math.floor(((Y - y0) / ((y1 - y0) || 1)) * NB)));
          // (the side seams' points: a point of the model in a body piece of each half)
          const hv = new Map(); for (let t = 0; t < F.tri.length; t++) { const J = F.islands[F.tri[t]]; if (J?.label !== 'body') continue; for (let k = 0; k < 3; k++) { const key = F.VK[F.DI[t * 3 + k]]; hv.set(key, (hv.get(key) ?? 0) | (J.half ? 2 : 1)); } }
          const fits = new Map();
          for (let t = 0; t < F.tri.length; t++) {
            const jj = F.tri[t], J = F.islands[jj], hh = J?.half ? 1 : 0, rr = read[hh ? 'back' : 'front'] ?? read[hh ? 'front' : 'back'];
            if (J?.label !== 'body' || !G.gOf[jj] || !rr?.main) continue;
            const f = fits.get(jj) ?? fits.set(jj, flatFit(rr, jj)).get(jj), M = rr.main;
            for (let k = 0; k < 3; k++) { const c = t * 3 + k, i3 = F.DI[c] * 3; if (hv.get(F.VK[F.DI[c]]) !== 3) continue; xs[F.P[i3] > 0 ? 1 : 0][binOf(F.P[i3 + 1])].push(Math.abs(F.P[i3])); bins[hh * 2 + (F.P[i3] > 0 ? 1 : 0)][binOf(F.P[i3 + 1])].push([Math.abs(F.P[i3]), ((!hh && seenRow ? asLaid(rr, jj, f(F.uv[c * 2], F.uv[c * 2 + 1], c)[1], F.uv[c * 2], F.uv[c * 2 + 1], c) : f(F.uv[c * 2], F.uv[c * 2 + 1], c)[1]) - M.y0) / ((M.y1 - M.y0) || 1)]); }
          }
          // (per height and seam (left, right), the seam's rows: their median)
          const md = (l) => l.sort((p, q) => p - q)[l.length >> 1];
          const side = (L) => L.length < 2 ? NaN : md(L.map((e) => e[1]));
          const sms = [0, 1].map((sd) => {
            const d = Array.from({ length: NB }, (_, b) => side(bins[sd][b]) - side(bins[2 + sd][b]));
            for (let b = 0; b < NB; b++) if (Number.isNaN(d[b])) for (let e = 1; e < NB; e++) { const o = [b - e, b + e].find((z) => z >= 0 && z < NB && !Number.isNaN(d[z])); if (o !== undefined) { d[b] = d[o]; break; } }
            return d.map((_, b) => md([-2, -1, 0, 1, 2].map((e) => d[Math.min(NB - 1, Math.max(0, b + e))])));
          });
          if (globalThis.__DBGLIFT) sms.forEach((sm) => console.log('lift', sm.map((x) => x.toFixed(3)).join(' ')));
          // (each seam's own reach out to the side at each height)
          const xS = xs.map((l) => { const a = l.map((L) => (L.length ? md(L) : NaN)); for (let b = 0; b < NB; b++) if (Number.isNaN(a[b])) for (let e = 1; e < NB; e++) { const o = [b - e, b + e].find((z) => z >= 0 && z < NB && !Number.isNaN(a[z])); if (o !== undefined) { a[b] = a[o]; break; } } return a; });
          // (by each seam, eased in over the outer 40 % of each half's width (all of it from 95 % out); the middles as before)
          return [...sms, ...xS].some((sm) => sm.some((x) => Number.isNaN(x))) ? null : (X, Y) => { const sd = X > 0 ? 1 : 0, b = binOf(Y), e = Math.min(1, Math.max(0, (Math.abs(X) / (xS[sd][b] || 1) - 0.6) / 0.35)); return e * e * (3 - 2 * e) * sms[sd][b]; };
        })()).get(read);
        const m = r.main;
        if (!T || !m) return null;
        return (q, u, v, c) => {
          const s = Math.min(1, Math.max(0, ((q[1] - m.y0) / ((m.y1 - m.y0) || 1) - 0.55) / 0.2)), w = s * s * (3 - 2 * s);
          if (w > 0) q[1] += w * T(F.P[F.DI[c] * 3], F.P[F.DI[c] * 3 + 1]) * (m.y1 - m.y0);
          return q;
        };
      })();
      return { pc: legsMode ? banded(read[side] ? side : other, r, h) : main(read[side] ? side : other, r), at: (proj || G.seen?.(j)) && !legsMode ? (u, v, c) => { const q = lift ? lift(at(u, v, c), u, v, c) : at(u, v, c), row = smoothRow(r, q[1]); if (row) { const k = 0.05 * (row[1] - row[0]); if (sideIn !== null) { const e = sideIn * (row[1] - row[0]); q[0] = Math.min(row[1] - e, Math.max(row[0] + e, q[0])); } else if (q[0] > row[1]) q[0] = row[1] + k * Math.tanh((q[0] - row[1]) / k); else if (q[0] < row[0]) q[0] = row[0] - k * Math.tanh((row[0] - q[0]) / k); } return q; } : sideIn !== null && !mocked && !image.fromPdf ? (u, v, c) => { const q = lift ? lift(at(u, v, c), u, v, c) : at(u, v, c); if (seenRow) q[1] = asLaid(r, j, q[1], u, v, c); const row = smoothRow(r, q[1]); if (row) { const e = sideIn * (row[1] - row[0]); q[0] = Math.min(row[1] - e, Math.max(row[0] + e, q[0])); } return q; } : at };
    }
    if (LEG.test(L)) {
      // (a leg piece laid outside up: its middle the leg's outer side; the front of the left leg its left half, of the right leg its right half)
      const own = L === 'legL' ? 'legL' : 'legR', role = read[own] ? own : read.legL ? 'legL' : 'legR';
      return { pc: main(role), at: flatFit(read[role], j, (L === 'legL') === (h === 0) ? -1 : 1) };
    }
    if (L === 'sleeveL' || L === 'sleeveR') {
      if (drawing) {
        const tp = torsoSleeves.has(L) ? torsoPlan(I, j) : null;
        if (tp) return tp;
        // (from the front the wearer's left sleeve is on the picture's right; from behind, on its left)
        const v = views[side], s = v?.sleeves?.[(L === 'sleeveL') === (h === 0) ? 'right' : 'left'];
        const at = s && axisFit(s, j);
        return at ? { pc: main(null, s.read), at } : null;
      }
      const own = L === 'sleeveL' ? 'sleeveL' : 'sleeveR', role = read[own] ? own : read.sleeveL ? 'sleeveL' : read.sleeveR ? 'sleeveR' : null;
      // (a sleeve laid outside up: its middle the arm's outer side; the front half of the left sleeve its left half, of the right sleeve its right half)
      if (!role) return null;
      const at = flatFit(read[role], j, mocked ? 0 : (L === 'sleeveL') === (h === 0) ? -1 : 1);
      // (FIXER27 16 Dec: a mockup's sleeve on a sleeve marked `rows` (its back half laid as seen from behind): that half mirrored, so
      // both halves meet at the arm's sides with the same edge of the mockup's sleeve; they met there with opposite edges, and its
      // ragged border along the arm showed as white / grey blocks)
      // (FIXER34 22 Dec: every sleeve's back half so, not only one marked `rows`: a mockup is always laid as seen, so each back half is
      // seen from behind and met its front half with the crop's other edge (a dark and a pale band meeting in a saw-tooth line down
      // the Long-sleeve tee's arm under the varsity mockup))
      if (mocked && proj && h) { const [pa, pc] = sidesOf(read[role], 0); return { pc: main(role), at: (u, v, c) => { const q = at(u, v, c); return [pa + pc - q[0], q[1]]; } }; }
      return { pc: main(role), at };   /* (a mockup's sleeve is seen from the front: the whole crop) */
    }
    if (drawing) {
      // (a design picture's trims: its neckline's colour on the collar, each cuff's on its cuff, its hem's on the waistband)
      const v = views[side] ?? views[other];
      // (FIXER27 17 Dec: on a top laid as one torso (above), its collar too, as seen: the picture's own neckline and trims on it; in
      // the neckline's one colour its edge showed the model's ragged piece edge round the neck)
      if (L === 'collar' && torsoFrame(h)) return torsoPlan(I, j);
      if (L === 'collar' || L === 'trim') return { pc: plainOf(v?.rim ?? trim), at: null };
      if (L === 'cuffL' || L === 'cuffR') { const s = v?.sleeves?.[(L === 'cuffL') === (h === 0) ? 'right' : 'left']; return { pc: plainOf(s?.cuff ?? v?.hem ?? trim), at: null }; }
      if (L === 'waist') return { pc: plainOf(bottoms ? v?.rim ?? trim : v?.hem ?? trim), at: null };
      return null;
    }
    if (L === 'collar') {
      const box = read.front?.top ?? read.back?.top;
      if (!box) return null;
      // (the back collar: the band's middle third, where it runs whole; the front: the whole band)
      const bb = h ? { ...box, x0: box.x0 + (box.x1 - box.x0) / 3, x1: box.x1 - (box.x1 - box.x0) / 3 } : box;
      return { pc: band('collar', box), at: boxFit(bb, j) };
    }
    if (L === 'cuffL' || L === 'cuffR') {
      const box = bottoms ? (L === 'cuffL' ? read.legL?.bottom ?? read.legR?.bottom : read.legR?.bottom ?? read.legL?.bottom) : L === 'cuffL' ? read.sleeveL?.bottom ?? read.sleeveR?.bottom : read.sleeveR?.bottom ?? read.sleeveL?.bottom;
      return box ? { pc: band('cuff' + L, box), at: boxFit(box, j) } : null;
    }
    if (L === 'welt') return { pc: bodyPlain, at: null };
    if (L === 'waist') {
      const box = bottoms ? read.legL?.top ?? read.legR?.top : h ? read.back?.bottom ?? read.front?.bottom : read.front?.bottom ?? read.back?.bottom;
      return box ? { pc: band('waist' + h, box), at: boxFit(box, j) } : null;
    }
    return null;
  });
  // (a piece the upload does not draw: the hem / cuff band of a body drawn without one takes its body's edge colours; the
  // collar the trims' colour; the inside and anything else: plain)
  // (FIXER34 22 Dec: a set-in piece's point on its outer piece's map: its own place there when the outer piece has the point, else
  // the places of the piece's outline points there, weighted by nearness (1 / distance squared))
  const onOuter = (si, po) => {
    const o = si.o, own = F.seams?.[o], rim = [], got = new Set();
    for (const t of si.ts) for (let k = 0; k < 3; k++) { const i = F.DI[t * 3 + k], key = F.VK[i], q = own?.get(key); if (q && !got.has(key)) { got.add(key); rim.push([F.P[i * 3], F.P[i * 3 + 1], F.P[i * 3 + 2], q[0], q[1]]); } }
    return (u, v, c) => {
      const i = F.DI[c], q = own?.get(F.VK[i]);
      if (q) return po.at(q[0], q[1], c);
      let su = 0, sv = 0, sw = 0;
      for (const r of rim) { const w = 1 / ((r[0] - F.P[i * 3]) ** 2 + (r[1] - F.P[i * 3 + 1]) ** 2 + (r[2] - F.P[i * 3 + 2]) ** 2 + 1e-10); su += w * r[3]; sv += w * r[4]; sw += w; }
      return po.at(sw ? su / sw : u, sw ? sv / sw : v, c);
    };
  };
  plan.forEach((p, j) => {
    if (p || !F.islands[j]) return;
    const L = F.islands[j].label, h = F.islands[j].half;
    // (FIXER27 17 Dec: on a top laid as one torso (above), a piece marked inside whose cloth faces out (most of its triangles turned
    // away from the body's middle: outer cloth the converter took for inside, the American football jersey's lower sides) laid with
    // the torso; plain, it showed as dark blotches on the side panels)
    if (L === 'inside' && outward(j) && torsoFrame(h)) { plan[j] = torsoPlan(F.islands[j], j); return; }
    // (FIXER34 22 Dec: a small piece marked inside but set into the outer cloth (setInOf): laid as the outer piece round it lays that
    // place, so it shows the picture there; laid plain it was a speck of the body's colour in the picture (a dark triangle on the
    // Training tee's pale right sleeve under the varsity mockup). Its outline's points are the outer piece's own, so they take the same
    // places; a point inside it the outer piece's map place of its outline's points, weighted by nearness)
    if (L === 'inside' && (!(bottoms && legsMode) || legStray?.has(j))) { const si = setInOf(F)?.get(j), po = si ? plan[si.o] : null; if (po) { plan[j] = po.at ? { pc: po.pc, at: onOuter(si, po) } : po; return; } }
    if (L === 'inside' || L === 'hood') { plan[j] = { pc: bottoms && legsMode ? plainOf(bandHex) : bodyPlain, at: null }; return; }
    // (FIXER25 15 Dec: a sleeveless model's armhole bindings (trims out at its sides) under a mockup or a print layout: its body's
    // colour; the upload has sleeves there, no binding, and its band colour (a varsity's white rib) showed as white blotches)
    if (L === 'trim' && !drawing && !bottoms && armTrim(j)) { plan[j] = { pc: bodyPlain, at: null }; return; }
    if (L === 'collar' || L === 'trim' || (bottoms && L === 'waist')) { plan[j] = { pc: bandPlain, at: null }; return; }
    const role = L === 'waist' ? (h ? 'back' : 'front') : L === 'cuffL' ? (bottoms ? 'legL' : 'sleeveL') : L === 'cuffR' ? (bottoms ? 'legR' : 'sleeveR') : null;
    // (FIXER34 22 Dec: a top's cuff whose own sleeve the upload has no picture of (a mockup's one sleeve cut out) takes the other
    // sleeve's, as the sleeves themselves do; it had no plan and took the page colour: the Training tee's left cuff dark, its right
    // cuff the sleeve's edge colour)
    const r = role && read[role] ? read[role] : bottoms && /^cuff/.test(L) ? read[h ? 'back' : 'front'] ?? fr : !bottoms && /^cuff/.test(L) ? read.sleeveL ?? read.sleeveR ?? null : null;
    if (r) plan[j] = { pc: plainOf(boxHex(edgeBox(r))), at: null };
  });
  // (FIXER25 15 Dec: a pocket / pouch (welt) on the body: the picture the body's cloth round it takes, carried on across it (one
  // straight map, least squares, from where the body's points round the pocket are, seen from the front, to their places on the
  // picture), so a badge or wordmark under it runs on across it, with a print layout's flat pieces as with a picture (it stayed
  // plain and cut them; the body is often cut away under a pocket, so its own cloth there cannot be used))
  if (F.P && !bottoms) F.islands.forEach((I, j) => {
    if (I?.label !== 'welt') return;
    const h = I.half ? 1 : 0, pt = (c) => F.DI[c] * 3;
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let t = 0; t < F.tri.length; t++) if (F.tri[t] === j) for (let k = 0; k < 3; k++) { const i = pt(t * 3 + k), x = F.P[i], y = F.P[i + 1]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const pad = 0.04, M = new Float64Array(9), bx = new Float64Array(3), by = new Float64Array(3);
    let any = null, n = 0;
    for (let t = 0; t < F.tri.length; t += 1) {
      const jb = F.tri[t], B = F.islands[jb];
      if (B?.label !== 'body' || (B.half ? 1 : 0) !== h || !plan[jb]?.at) continue;
      const i = pt(t * 3), x = F.P[i], y = F.P[i + 1];
      if (x < x0 - pad || x > x1 + pad || y < y0 - pad || y > y1 + pad) continue;
      const q = plan[jb].at(F.uv[t * 6], F.uv[t * 6 + 1], t * 3);
      if (!q) continue;
      any ??= plan[jb]; n++;
      const v = [x, y, 1];
      for (let a = 0; a < 3; a++) { bx[a] += v[a] * q[0]; by[a] += v[a] * q[1]; for (let b = 0; b < 3; b++) M[a * 3 + b] += v[a] * v[b]; }
    }
    if (!any || n < 12) return;
    // (3 x 3 solve, Cramer)
    const det = (m) => m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]), D = det(M);
    if (Math.abs(D) < 1e-18) return;
    const solve = (b) => [0, 1, 2].map((c) => { const m = Float64Array.from(M); for (let r = 0; r < 3; r++) m[r * 3 + c] = b[r]; return det(m) / D; });
    const ax = solve(bx), ay = solve(by);
    plan[j] = { pc: any.pc, at: (u, v, c) => { const i = pt(c), x = F.P[i], y = F.P[i + 1]; return [ax[0] * x + ax[1] * y + ax[2], ay[0] * x + ay[1] * y + ay[2]]; } };
  });
  // (FIXER28 17 Dec: bottoms under a top's picture: the model's leg pieces (each leg's front and back) were cut along its triangles'
  // edges, so where two of them meet (centre front and back, the sides, the inside legs) their pictures met in a saw-tooth. Per
  // meeting, a smooth seam line through the middle of its teeth (the shared points' mean within 1.5 cm); a leg triangle wholly on
  // the other piece's side of it takes that piece's picture (as that piece lays it there, from its triangle nearest), one the line
  // runs through its own small copy with each side's picture (`two`), so the colour edge is that line. The band's edge triangles
  // keep theirs.
  // FIXER41 28 Dec (COORD, design fit): and a top under any upload (a design picture or a mockup laid as seen from its front and its
  // back, a print layout or a picture read as pieces laid on the flat map): its body's front and back halves, and each sleeve's two
  // halves, were split along the model's triangles too, so their two pictures met in a saw-tooth down its sides, over its shoulders and
  // along its arms; now on the same smooth line. Not a top whose sleeves run down its sides to the hem (torsoSleeves, the American
  // football jersey: its torso is laid as one).)
  const topSeams = !bottoms && !legsMode && !torsoSleeves.size;
  const seam = (legsMode || hangUsed || topSeams) && F.P && F.VK ? (() => {
    // (FIXER41 28 Dec: the legs' line evened out over the model's own fit.seamR where it has one (its pieces meet on deeper teeth), else 1.5 cm)
    const T = F.tri.length, P = F.P, DI = F.DI, VK = F.VK, R = (legsMode && +tripo.data?.fit?.seamR) || 0.015, R2 = R * R, near = new Set((triBand?.edge ?? []).map((e) => e.t));
    // (FIXER41 30 Dec: a stray set into a leg's cloth counted as that leg piece (legIsl); a corner's place by its own triangle's map)
    const legOf = (t) => { const j0 = F.tri[t], j = legsMode ? legIsl(j0) : j0; return (legsMode ? j >= 0 && !!plan[j0]?.at : torsoSleeves.has(F.islands[j]?.label) || (topSeams && /^(body|sleeve[LR])$/.test(F.islands[j]?.label ?? ''))) && plan[j]?.at && !(triBand && (triBand[t] || near.has(t))) ? j : -1; };   /* (FIXER28 17 Dec: or a hanging sleeve's halves) */
    const stOf = (j, c) => { const p = plan[F.tri[(c / 3) | 0]]; return p.pc.at(...p.at(F.uv[c * 2], F.uv[c * 2 + 1], c)); };
    const ck = (a, b, e) => ((a + 2048) * 4096 + (b + 2048)) * 4096 + (e + 2048), cell = (x, y, z) => ck(Math.floor(x / R), Math.floor(y / R), Math.floor(z / R));
    // (each point's leg pieces, one corner each; a grid of the leg corners)
    const by = new Map(), grid = new Map();
    for (let t = 0; t < T; t++) {
      const j = legOf(t);
      if (j < 0) continue;
      for (let k = 0; k < 3; k++) {
        const c = t * 3 + k, v = DI[c], key = VK[v], i = v * 3;
        let m = by.get(key); if (!m) by.set(key, (m = new Map())); if (!m.has(j)) m.set(j, c);
        const g = cell(P[i], P[i + 1], P[i + 2]); let l = grid.get(g); if (!l) grid.set(g, (l = [])); l.push(i, j);
      }
    }
    const around = (x, y, z, f) => { const a = Math.floor(x / R), b = Math.floor(y / R), e = Math.floor(z / R); for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) { const l = grid.get(ck(a + dx, b + dy, e + dz)); if (l) for (let n = 0; n < l.length; n += 2) f(l[n], l[n + 1]); } };
    // (the meetings: per pair of pieces their shared points)
    const pairs = new Map();
    for (const [key, m] of by) {
      if (m.size < 2) continue;
      const js = [...m.keys()].sort((a, b) => a - b);
      for (let a = 0; a < js.length; a++) for (let b = a + 1; b < js.length; b++) {
        if (!legsMode && F.islands[js[a]].label !== F.islands[js[b]].label) continue;   /* (a sleeve: only its own two halves) */
        if (topSeams && !F.islands[js[a]].half === !F.islands[js[b]].half) continue;   /* FIXER41: a top's front half and back half only */
        const id = js[a] + ',' + js[b]; let q = pairs.get(id); if (!q) pairs.set(id, (q = { A: js[a], B: js[b], pts: [] }));
        const c = m.get(js[a]), i = DI[c] * 3; q.pts.push({ p: [P[i], P[i + 1], P[i + 2]], cA: c, cB: m.get(js[b]), key });
      }
    }
    // (the line: each shared point moved to the mean of the shared points within R; its across: the mean of the first piece's
    // points within R less the second's)
    const line = [], lg = new Map();
    // (FIXER41 30 Dec, TESTER17 478/479: bottoms: the line smoothed along itself instead: the two pieces' shared edge (the edges both
    // have, a chain of their shared points), each point moved 40 times half way to the middle of its neighbours on it (its ends
    // kept). The mean within R followed teeth deeper than R (the Track pants' sides at the knee: the line zigzagged, torn bits of the
    // other side's picture along it); along the chain the teeth even out while the seam's own curve stays.)
    const chainOf = (q) => {
      const keys = new Set(q.pts.map((o) => o.key)), pos = new Map(q.pts.map((o) => [o.key, o.p.slice()]));
      const edges = (j) => { const E = new Set(); for (let t = 0; t < T; t++) { if (legOf(t) !== j) continue; const ks = [0, 1, 2].map((k) => VK[DI[t * 3 + k]]); for (let k = 0; k < 3; k++) { const a = ks[k], b = ks[(k + 1) % 3]; if (a !== b && keys.has(a) && keys.has(b)) E.add(a < b ? a + ',' + b : b + ',' + a); } } return E; };
      const EA = edges(q.A), EB = edges(q.B), nb = new Map();
      for (const e of EA) { if (!EB.has(e)) continue; const [a, b] = e.split(',').map(Number); for (const [u, v] of [[a, b], [b, a]]) { let l = nb.get(u); if (!l) nb.set(u, (l = new Set())); l.add(v); } }
      if (!nb.size) return null;
      const free = [...nb].filter(([, l]) => l.size >= 2).map(([k, l]) => [k, [...l]]);
      for (let it = 0; it < 40; it++) {
        const next = free.map(([k, l]) => { const s = [0, 0, 0]; for (const u of l) { const r = pos.get(u); s[0] += r[0]; s[1] += r[1]; s[2] += r[2]; } const r = pos.get(k); return [k, [0, 1, 2].map((m) => 0.5 * r[m] + (0.5 * s[m]) / l.length)]; });
        for (const [k, r] of next) pos.set(k, r);
      }
      return new Map([...nb.keys()].map((k) => [k, pos.get(k)]));
    };
    let pi = 0;
    for (const q of pairs.values()) {
      if (q.pts.length < 6) continue;
      const chain = legsMode || topSeams ? chainOf(q) : null;   /* FIXER41 31 Dec: a top's seams too (Netball dress, Football jersey sides) */
      const qg = new Map();
      for (const r of q.pts) { const g = cell(...r.p); let l = qg.get(g); if (!l) qg.set(g, (l = [])); l.push(r); }
      for (const o of q.pts) {
        const s = [0, 0, 0]; let n = 0;
        const a0 = Math.floor(o.p[0] / R), b0 = Math.floor(o.p[1] / R), e0 = Math.floor(o.p[2] / R);
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (const r of qg.get(ck(a0 + dx, b0 + dy, e0 + dz)) ?? []) { const d = (r.p[0] - o.p[0]) ** 2 + (r.p[1] - o.p[1]) ** 2 + (r.p[2] - o.p[2]) ** 2; if (d < R2) { s[0] += r.p[0]; s[1] += r.p[1]; s[2] += r.p[2]; n++; } }
        const c = chain?.get(o.key) ?? s.map((v) => v / n), mA = [0, 0, 0], mB = [0, 0, 0]; let nA = 0, nB = 0;
        around(...c, (i, j) => { const d = (P[i] - c[0]) ** 2 + (P[i + 1] - c[1]) ** 2 + (P[i + 2] - c[2]) ** 2; if (d >= R2) return; if (j === q.A) { mA[0] += P[i]; mA[1] += P[i + 1]; mA[2] += P[i + 2]; nA++; } else if (j === q.B) { mB[0] += P[i]; mB[1] += P[i + 1]; mB[2] += P[i + 2]; nB++; } });
        if (!nA || !nB) continue;
        const nv = [0, 1, 2].map((k) => mA[k] / nA - mB[k] / nB), nl = Math.hypot(...nv);
        if (nl < 1e-6) continue;
        const e = { q, c, n: nv.map((v) => v / nl), o, k: pi }, g = cell(...c); let l = lg.get(g); if (!l) lg.set(g, (l = [])); l.push(e); line.push(e);
      }
      pi++;
    }
    const nearest = (x, y, z, j) => { let best = null, bd = 4 * R2; const a = Math.floor(x / R), b = Math.floor(y / R), e = Math.floor(z / R); for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) for (let dz = -2; dz <= 2; dz++) { const l = lg.get(ck(a + dx, b + dy, e + dz)); if (l) for (const L of l) { if (L.q.A !== j && L.q.B !== j) continue; const d = (L.c[0] - x) ** 2 + (L.c[1] - y) ** 2 + (L.c[2] - z) ** 2; if (d < bd) { bd = d; best = L; } } } return best; };
    // (a point of the other piece's triangle beside the line: the other piece's place of a point by that triangle's own map,
    // the point set on its plane)
    const other = (L, j, pts) => {
      const ob = L.q.A === j ? L.q.B : L.q.A, c0 = L.q.A === j ? L.o.cB : L.o.cA, t0 = Math.floor(c0 / 3), Q = [0, 1, 2].map((k) => { const i = DI[t0 * 3 + k] * 3; return [P[i], P[i + 1], P[i + 2]]; }), S = [0, 1, 2].map((k) => stOf(ob, t0 * 3 + k));
      const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], e1 = sub(Q[1], Q[0]), e2 = sub(Q[2], Q[0]), d11 = dot(e1, e1), d12 = dot(e1, e2), d22 = dot(e2, e2), den = d11 * d22 - d12 * d12;
      if (Math.abs(den) < 1e-14) return null;
      return { pc: plan[ob].pc, st: pts.map((pt) => { const w = sub(pt, Q[0]), a = dot(w, e1), b = dot(w, e2), l1 = (d22 * a - d12 * b) / den, l2 = (d11 * b - d12 * a) / den, l0 = 1 - l1 - l2; return [l0 * S[0][0] + l1 * S[1][0] + l2 * S[2][0], l0 * S[0][1] + l1 * S[1][1] + l2 * S[2][1]]; }) };
    };
    const cells = [], whole = [];
    if (!line.length) return { cells, whole };
    const by2 = new Set();
    for (const L of line) { const a = Math.floor(L.c[0] / R), b = Math.floor(L.c[1] / R), e = Math.floor(L.c[2] / R); for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) for (let dz = -2; dz <= 2; dz++) by2.add(ck(a + dx, b + dy, e + dz)); }
    for (let t = 0; t < T; t++) {
      const j = legOf(t);
      if (j < 0) continue;
      const pts = [0, 1, 2].map((k) => { const i = DI[t * 3 + k] * 3; return [P[i], P[i + 1], P[i + 2]]; }), mid = [0, 1, 2].map((m) => (pts[0][m] + pts[1][m] + pts[2][m]) / 3);
      if (!by2.has(cell(...mid))) continue;
      const L = nearest(...mid, j);
      if (!L) continue;
      // (each corner's distance past the line, towards the other piece (> 0: on its side); one meeting per triangle, its nearest)
      const sg = L.q.A === j ? -1 : 1, d = pts.map((pt) => { const N = nearest(...pt, j), M = N && N.q === L.q ? N : L; return sg * ((pt[0] - M.c[0]) * M.n[0] + (pt[1] - M.c[1]) * M.n[1] + (pt[2] - M.c[2]) * M.n[2]); }), n = d.filter((x) => x > 0).length;
      if (!n) continue;
      const two = other(L, j, pts);
      if (!two) continue;
      // (a far reach of that triangle's map (near the band, where the line stops) can spread the picture far wider than this
      // triangle's own: then it keeps its own)
      const span = (st) => Math.max(...[0, 1].map((m) => Math.max(st[0][m], st[1][m], st[2][m]) - Math.min(st[0][m], st[1][m], st[2][m])));
      if (span(two.st) > 2 * span([0, 1, 2].map((k) => stOf(j, t * 3 + k))) + 0.01) continue;
      if (n === 3) whole.push({ t, ...two });
      else cells.push({ t, d, two, o: 3 + L.k + mid[1], ts: topSeams });
    }
    return { cells, whole };
  })() : null;
  // (FIXER34 22 Dec: a top's collar meets its body and sleeves along the model's triangle edges; where the collar piece was cut
  // coarsely (the RL jersey's collar: a row of big triangles below its fine rib; the American football jersey's V-neck band: both
  // its edges ragged), its colour edge showed as a saw-tooth under every upload. As at the legs' seams (above): per collar piece a
  // smooth line through the middle of its teeth where it meets the outer cloth (body, sleeves, a small piece set into them); a
  // triangle wholly past it takes the other side's picture there (as that side's triangle nearest lays it), one it runs through
  // its own small copy with both pictures, so the colour edge is that line. Only where the two sides show different pictures (a
  // collar laid as seen with its body has no edge there).)
  // (FIXER41 28 Dec: and a sleeve's cuff band where it meets its own sleeve (CUFF_EDGES): cut along the model's triangles as coarsely,
  // its top showed the same saw-tooth under a picture read as pieces (the band's colour on the cuff, the sleeve's picture above it))
  const isEdgeBand = (I) => I?.label === 'collar' || (CUFF_EDGES && /^cuff[LR]$/.test(I?.label ?? ''));
  const neck = !bottoms && F.P && F.VK && F.islands.some((I, j) => isEdgeBand(I) && plan[j]) ? (() => {
    const T = F.tri.length, P = F.P, DI = F.DI, VK = F.VK, R = 0.015, R2 = R * R, si = setInOf(F);
    const isCol = (j) => isEdgeBand(F.islands[j]) && !!plan[j];
    const isOut = (j) => !!plan[j] && (/^(body|sleeve[LR])$/.test(F.islands[j]?.label ?? '') || (F.islands[j]?.label === 'inside' && !!si?.has(j)));
    // (FIXER41 28 Dec: a cuff meets only its own sleeve's cloth (a piece set into it too), never the body beside it)
    const sideOf = (j) => { const L = F.islands[j]?.label ?? ''; if (L === 'inside') { const o = si?.get(j)?.o; return o === undefined || F.islands[o]?.label === 'inside' ? '' : sideOf(o); } return /^sleeve([LR])$/.exec(L)?.[1] ?? ''; };
    const fits = (a, j) => !/^cuff[LR]$/.test(F.islands[a]?.label ?? '') || sideOf(j) === F.islands[a].label.slice(4);
    const taken = new Set([...(seam?.cells ?? []), ...(seam?.whole ?? [])].map((e) => e.t));
    // (a corner's place on its piece's picture; none on a hanging sleeve's cuff strip)
    const stOf = (j, c) => { const p = plan[j]; if (!p.at) return p.pc.at(); const r = p.at(F.uv[c * 2], F.uv[c * 2 + 1], c); return r[0] <= -1e5 ? null : p.pc.at(...r); };
    const ck = (a, b, e) => ((a + 2048) * 4096 + (b + 2048)) * 4096 + (e + 2048), cell = (x, y, z) => ck(Math.floor(x / R), Math.floor(y / R), Math.floor(z / R));
    // (only triangles by a collar: a corner in the 3 x 3 x 3 cells round a collar point's cell)
    const nearSet = new Set(), seenV = new Uint8Array(P.length / 3);
    for (let t = 0; t < T; t++) if (isCol(F.tri[t])) for (let k = 0; k < 3; k++) {
      const v = DI[t * 3 + k]; if (seenV[v]) continue; seenV[v] = 1;
      const a = Math.floor(P[v * 3] / R), b = Math.floor(P[v * 3 + 1] / R), e = Math.floor(P[v * 3 + 2] / R);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) nearSet.add(ck(a + dx, b + dy, e + dz));
    }
    const nearV = new Int8Array(P.length / 3), nearCol = (v) => (nearV[v] ? nearV[v] > 0 : (nearV[v] = nearSet.has(cell(P[v * 3], P[v * 3 + 1], P[v * 3 + 2])) ? 1 : -1) > 0);
    const by = new Map(), grid = new Map(), mine = new Int32Array(T).fill(-1);
    for (let t = 0; t < T; t++) {
      const j = F.tri[t];
      if (!(isCol(j) || isOut(j)) || !(nearCol(DI[t * 3]) || nearCol(DI[t * 3 + 1]) || nearCol(DI[t * 3 + 2])) || taken.has(t)) continue;
      mine[t] = j;
      for (let k = 0; k < 3; k++) {
        const c = t * 3 + k, v = DI[c], key = VK[v], i = v * 3;
        let m = by.get(key); if (!m) by.set(key, (m = new Map())); if (!m.has(j)) m.set(j, c);
        const g = cell(P[i], P[i + 1], P[i + 2]); let l = grid.get(g); if (!l) grid.set(g, (l = [])); l.push(i, isCol(j) ? j : -1);
      }
    }
    // (per collar piece its points shared with the outer cloth (one outer piece's corner each) whose picture differs)
    const pairs = new Map();
    for (const m of by.values()) {
      if (m.size < 2) continue;
      const cs = [...m.keys()].filter(isCol), os = [...m.keys()].filter((j) => !isCol(j));
      for (const a of cs) {
        const b = os.find((j) => fits(a, j) && plan[j].pc !== plan[a].pc);
        if (b === undefined) continue;
        let q = pairs.get(a); if (!q) pairs.set(a, (q = { A: a, pts: [] }));
        const c = m.get(a), i = DI[c] * 3; q.pts.push({ p: [P[i], P[i + 1], P[i + 2]], cA: c, cB: m.get(b), jB: b });
      }
    }
    const around = (x, y, z, f) => { const a = Math.floor(x / R), b = Math.floor(y / R), e = Math.floor(z / R); for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) { const l = grid.get(ck(a + dx, b + dy, e + dz)); if (l) for (let n = 0; n < l.length; n += 2) f(l[n], l[n + 1]); } };
    // (the line: each shared point moved to the mean of the shared points within R; its across: the mean of the collar's points
    // within R less the outer cloth's)
    const line = [], lg = new Map();
    let pi = 0;
    for (const q of pairs.values()) {
      if (q.pts.length < 6) continue;
      const qg = new Map();
      for (const r of q.pts) { const g = cell(...r.p); let l = qg.get(g); if (!l) qg.set(g, (l = [])); l.push(r); }
      for (const o of q.pts) {
        const s = [0, 0, 0]; let n = 0;
        const a0 = Math.floor(o.p[0] / R), b0 = Math.floor(o.p[1] / R), e0 = Math.floor(o.p[2] / R);
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (const r of qg.get(ck(a0 + dx, b0 + dy, e0 + dz)) ?? []) { const d = (r.p[0] - o.p[0]) ** 2 + (r.p[1] - o.p[1]) ** 2 + (r.p[2] - o.p[2]) ** 2; if (d < R2) { s[0] += r.p[0]; s[1] += r.p[1]; s[2] += r.p[2]; n++; } }
        const c = s.map((v) => v / n), mA = [0, 0, 0], mB = [0, 0, 0]; let nA = 0, nB = 0;
        around(...c, (i, j) => { const d = (P[i] - c[0]) ** 2 + (P[i + 1] - c[1]) ** 2 + (P[i + 2] - c[2]) ** 2; if (d >= R2) return; if (j === q.A) { mA[0] += P[i]; mA[1] += P[i + 1]; mA[2] += P[i + 2]; nA++; } else if (j < 0) { mB[0] += P[i]; mB[1] += P[i + 1]; mB[2] += P[i + 2]; nB++; } });
        if (!nA || !nB) continue;
        const nv = [0, 1, 2].map((k) => mA[k] / nA - mB[k] / nB), nl = Math.hypot(...nv);
        if (nl < 1e-6) continue;
        const e = { q, c, n: nv.map((v) => v / nl), o, k: pi }, g = cell(...c); let l = lg.get(g); if (!l) lg.set(g, (l = [])); l.push(e); line.push(e);
      }
      pi++;
    }
    const cells = [], whole = [];
    if (!line.length) return { cells, whole };
    // (then evened out along itself: each point the mean of the line's points within 3 cm on the same edge (facing its way: a
    // V-neck band's two edges face each other), weighted by nearness (a bell 2 cm wide); its teeth run longer than 1.5 cm)
    const RS = 0.03, sm = line.map((e) => {
      let sw = 0; const c = [0, 0, 0], n = [0, 0, 0], a = Math.floor(e.c[0] / R), b = Math.floor(e.c[1] / R), f = Math.floor(e.c[2] / R);
      for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) for (let dz = -2; dz <= 2; dz++) for (const L of lg.get(ck(a + dx, b + dy, f + dz)) ?? []) {
        if (L.q !== e.q || L.n[0] * e.n[0] + L.n[1] * e.n[1] + L.n[2] * e.n[2] < 0.3) continue;
        const r2 = (L.c[0] - e.c[0]) ** 2 + (L.c[1] - e.c[1]) ** 2 + (L.c[2] - e.c[2]) ** 2; if (r2 >= RS * RS) continue;
        const w = Math.exp(-r2 / 0.0004); sw += w; for (let m = 0; m < 3; m++) { c[m] += w * L.c[m]; n[m] += w * L.n[m]; }
      }
      const nl = Math.hypot(...n) || 1;
      return { c: c.map((v) => v / sw), n: n.map((v) => v / nl) };
    });
    lg.clear();
    line.forEach((e, i) => { e.c = sm[i].c; e.n = sm[i].n; const g = cell(...e.c); let l = lg.get(g); if (!l) lg.set(g, (l = [])); l.push(e); });
    // (a collar triangle: its own collar's line; an outer one: any collar's)
    const nearest = (x, y, z, j) => { let best = null, bd = 4 * R2; const a = Math.floor(x / R), b = Math.floor(y / R), e = Math.floor(z / R); for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) for (let dz = -2; dz <= 2; dz++) { const l = lg.get(ck(a + dx, b + dy, e + dz)); if (l) for (const L of l) { if (isCol(j) ? L.q.A !== j : !fits(L.q.A, j)) continue; const d = (L.c[0] - x) ** 2 + (L.c[1] - y) ** 2 + (L.c[2] - z) ** 2; if (d < bd) { bd = d; best = L; } } } return best; };
    // (how far a point is past the line towards the collar: the line's points within 3 cm, each its own straight line, blended
    // by nearness (a bell 1.5 cm wide), so the line runs on smoothly between them (by the nearest one alone it stepped where they
    // changed))
    const past = (pt, L0) => {
      let sw = 0, sd = 0; const a = Math.floor(pt[0] / R), b = Math.floor(pt[1] / R), e = Math.floor(pt[2] / R);
      for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) for (let dz = -2; dz <= 2; dz++) { const l = lg.get(ck(a + dx, b + dy, e + dz)); if (l) for (const L of l) { if (L.q !== L0.q || L.n[0] * L0.n[0] + L.n[1] * L0.n[1] + L.n[2] * L0.n[2] < 0.3) continue; const r2 = (L.c[0] - pt[0]) ** 2 + (L.c[1] - pt[1]) ** 2 + (L.c[2] - pt[2]) ** 2; if (r2 >= 4 * R2) continue; const w = Math.exp(-r2 / R2); sw += w; sd += w * ((pt[0] - L.c[0]) * L.n[0] + (pt[1] - L.c[1]) * L.n[1] + (pt[2] - L.c[2]) * L.n[2]); } }
      return sw > 1e-12 ? sd / sw : (pt[0] - L0.c[0]) * L0.n[0] + (pt[1] - L0.c[1]) * L0.n[1] + (pt[2] - L0.c[2]) * L0.n[2];
    };
    // (a point of the other side's triangle beside the line: the other side's place of a point by that triangle's own map, the
    // point set on its plane)
    const other = (L, j, pts) => {
      const ob = isCol(j) ? L.o.jB : L.q.A, c0 = isCol(j) ? L.o.cB : L.o.cA, t0 = Math.floor(c0 / 3), Q = [0, 1, 2].map((k) => { const i = DI[t0 * 3 + k] * 3; return [P[i], P[i + 1], P[i + 2]]; }), S = [0, 1, 2].map((k) => stOf(ob, t0 * 3 + k));
      if (S.some((s) => !s)) return null;
      const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], e1 = sub(Q[1], Q[0]), e2 = sub(Q[2], Q[0]), d11 = dot(e1, e1), d12 = dot(e1, e2), d22 = dot(e2, e2), den = d11 * d22 - d12 * d12;
      if (Math.abs(den) < 1e-14) return null;
      return { pc: plan[ob].pc, S, st: pts.map((pt) => { const w = sub(pt, Q[0]), a = dot(w, e1), b = dot(w, e2), l1 = (d22 * a - d12 * b) / den, l2 = (d11 * b - d12 * a) / den, l0 = 1 - l1 - l2; return [l0 * S[0][0] + l1 * S[1][0] + l2 * S[2][0], l0 * S[0][1] + l1 * S[1][1] + l2 * S[2][1]]; }) };
    };
    const span = (st) => Math.max(...[0, 1].map((m) => Math.max(st[0][m], st[1][m], st[2][m]) - Math.min(st[0][m], st[1][m], st[2][m])));
    for (let t = 0; t < T; t++) {
      const j = mine[t];
      if (j < 0) continue;
      const pts = [0, 1, 2].map((k) => { const i = DI[t * 3 + k] * 3; return [P[i], P[i + 1], P[i + 2]]; }), mid = [0, 1, 2].map((m) => (pts[0][m] + pts[1][m] + pts[2][m]) / 3);
      const L = nearest(...mid, j);
      if (!L) continue;
      // (each corner's distance past the line, towards the other side (> 0: on its side); a triangle well clear of the line by its
      // nearest point is passed over at once)
      const sg = isCol(j) ? -1 : 1;
      if (pts.every((pt) => sg * ((pt[0] - L.c[0]) * L.n[0] + (pt[1] - L.c[1]) * L.n[1] + (pt[2] - L.c[2]) * L.n[2]) < -R)) continue;
      const d = pts.map((pt) => sg * past(pt, L)), n = d.filter((x) => x > 0).length;
      if (!n) continue;
      const two = other(L, j, pts);
      if (!two) continue;
      // (a far reach of that triangle's map: the picture spread far wider than on that triangle itself (or on this one): then
      // it keeps its own)
      const own = [0, 1, 2].map((k) => stOf(j, t * 3 + k));
      if (own.some((s) => !s) || span(two.st) > 3 * Math.max(span(two.S), span(own)) + 0.01) continue;
      if (n === 3) whole.push({ t, pc: two.pc, st: two.st });
      // (FIXER41 29 Dec: a cuff's edge copy by the top seams' smaller rules (ts: 3 px of picture round it, at most 16 px across):
      // at a collar's sizes the cuffs' copies took room from the pictures (about 3 % less sharp on the Football shirt))
      else cells.push({ t, d, two: { pc: two.pc, st: two.st }, o: 1e3 + L.k + mid[1], nk: 1, ts: CUFF_EDGES && /^cuff[LR]$/.test(F.islands[L.q.A]?.label ?? '') ? 1 : 0 });
    }
    return { cells, whole };
  })() : null;
  // Shelf-pack the used pieces on the painter's canvas.
  const W = painter.canvas.width, H = painter.canvas.height;
  const bandPlan = triBand ? { pc: plainOf(bandHex), at: null } : null;
  const list = [...new Set([...plan.map((p) => p?.pc ?? fallback), ...(bandPlan ? [bandPlan.pc] : [])])], gap = 6;
  const isPlain = (p) => p.canvas.width <= 8;
  const sizeOf = (p, k) => (isPlain(p) ? [48, 48] : [Math.max(12, Math.ceil(p.canvas.width * k)), Math.max(12, Math.ceil(p.canvas.height * k))]);
  // (FIXER28 17 Dec: a leg triangle the band's edge runs through (triBand.edge): its own small copy of its piece's picture on the
  // canvas, with the band colour painted on it above the edge line (below it at a cuff), so the colour edge runs straight through
  // the triangles instead of along their saw-teeth; each copy 10 px wider all round than the triangle, the picture running on there, so it reads cleanly from afar too,
  // where the canvas is read blurred)
  const PAD = 10, cells = [...(triBand?.edge ?? []), ...(seam?.cells ?? []), ...(neck?.cells ?? [])].sort((a, b) => a.o - b.o).map(({ t, d, two, nk, ts }) => {
    const p = plan[F.tri[t]], pc = p?.pc ?? fallback;
    // (its corners' places on its piece's picture, held at the picture's edges as the triangle itself shows them)
    const st = [0, 1, 2].map((k) => { const c = t * 3 + k, [s, q] = p?.at ? pc.at(...p.at(F.uv[c * 2], F.uv[c * 2 + 1], c)) : pc.at(); return [clamp01(s), clamp01(q)]; });
    // (the triangle's own shape on the model (its corners' distances), laid flat)
    const i = [0, 1, 2].map((k) => F.DI[t * 3 + k] * 3), len = (a, e) => Math.hypot(F.P[i[a]] - F.P[i[e]], F.P[i[a] + 1] - F.P[i[e] + 1], F.P[i[a] + 2] - F.P[i[e] + 2]);
    const a = len(0, 1), e = len(0, 2), f = len(1, 2), px = a > 0 ? (a * a + e * e - f * f) / (2 * a) : 0, py = Math.sqrt(Math.max(0, e * e - px * px));
    const raw = [[0, 0], [a, 0], [px, py]], mx = Math.min(0, px), ext = Math.max(1e-9, Math.max(a, px) - mx, py);
    // (FIXER41 28 Dec: a top's seam copy (ts) with 3 px of picture round it and at most 16 px across: a top has several hundred along
    // its sides, shoulders and arms, and at the legs' sizes they took the room of its pictures (up to a quarter less sharp))
    return { t, d, pc, st, two, nk, ts, pad: two ? (ts ? 3 : 5) : PAD, shape: raw.map(([u, v]) => [(u - mx) / ext, v / ext]), lens: [[0, 1, a], [0, 2, e], [1, 2, f]], ext };
  });
  // (the copy's size: the triangle at the picture's own scale there (its corners' distances on the picture against on the model),
  // 6 to 40 px across)
  // (FIXER34 22 Dec: a collar's edge copy (nk) at the larger of its two pictures' scales: on a plain collar its own has none)
  const cellOf = (c, w, h, w2, h2) => {
    const A = c.st.map(([s, q]) => [1 + s * (w - 2), 1 + q * (h - 2)]);
    const scale = (A) => { const r = c.lens.filter(([, , l]) => l > 1e-9).map(([u, v, l]) => Math.hypot(A[u][0] - A[v][0], A[u][1] - A[v][1]) / l).sort((p, q) => p - q); return r.length ? r[r.length >> 1] : 0; };
    const n = Math.min(c.ts ? 16 : 40, Math.max(6, Math.max(scale(A), c.nk && w2 ? scale(c.two.st.map(([s, q]) => [1 + s * (w2 - 2), 1 + q * (h2 - 2)])) : 0) * c.ext)), S = c.shape.map(([u, v]) => [c.pad + u * n, c.pad + v * n]);
    return { A, S, cw: Math.ceil(Math.max(...S.map((q) => q[0]))) + c.pad, ch: Math.ceil(Math.max(...S.map((q) => q[1]))) + c.pad };
  };
  const pack = (k) => {
    let x = gap, y = gap, row = 0; const at = [];
    const put = (w, h, g) => { if (x + w + g > W) { x = g; y += row + g; row = 0; } at.push([x, y, w, h]); x += w + g; row = Math.max(row, h); };
    for (const p of list) put(...sizeOf(p, k), gap);
    for (const c of cells) { const b = cellOf(c, ...sizeOf(c.pc, k), ...(c.nk ? sizeOf(c.two.pc, k) : [])); put(b.cw, b.ch, 4); }
    return y + row + gap <= H ? at : null;
  };
  let rects = null;
  const k0 = Math.min(1, W / Math.max(...list.map((p) => p.canvas.width)));
  let kFit = k0;
  for (; kFit > 0.02 && !(rects = pack(kFit)); kFit *= 0.95);
  // (FIXER41 28 Dec: a top with its seam lines' copies (above): the scale then found more finely between the last 5 % step that
  // fitted and the one before, so the copies cost its pictures no more sharpness than the room they take)
  if (topSeams && seam?.cells.length && rects && kFit < k0) {
    let lo = kFit, hi = Math.min(k0, kFit / 0.95);
    for (let i = 0; i < 6; i++) { const mid = (lo + hi) / 2, r = pack(mid); if (r) { lo = mid; rects = r; } else hi = mid; }
  }
  const out = canvasOf(W, H), og = out.getContext('2d');
  og.fillStyle = plain; og.fillRect(0, 0, W, H);
  og.imageSmoothingQuality = 'high';
  const rectOf = new Map();
  list.forEach((p, j) => { const [x, y, w, h] = rects[j]; og.drawImage(p.canvas, x, y, w, h); rectOf.set(p, rects[j]); });
  const cellAt = new Map(), snap = cells.length ? canvasOf(W, H) : null;   /* (read from a copy: a canvas drawn onto itself is copied whole every time) */
  snap?.getContext('2d').drawImage(out, 0, 0);
  cells.forEach((c, j) => {
    const [x, y, w, h] = rectOf.get(c.pc), [cx, cy, cw, ch] = rects[list.length + j], b = cellOf(c, w, h, ...(c.nk ? rectOf.get(c.two.pc).slice(2) : []));
    const C = b.S.map(([u, v]) => [cx + u, cy + v]), A = b.A.map(([u, v]) => [x + u, y + v]);
    // (first its colour where its corners below the edge (above it at a cuff) lie, all over; then its piece's picture laid on it
    // exactly as the triangle shows it (the picture's place of each corner onto the copy's corner), within the piece)
    const ks = [0, 1, 2].filter((k) => c.d[k] <= 0), mean = (m, lo, hi) => Math.min(hi, Math.max(lo, ks.reduce((z, k) => z + A[k][m], 0) / Math.max(1, ks.length)));
    og.drawImage(snap, Math.floor(mean(0, x + 1, x + w - 2)), Math.floor(mean(1, y + 1, y + h - 2)), 1, 1, cx, cy, cw, ch);
    // (a triangle held flat onto the picture's edge row (its corners all past the edge) shows that row drawn out across it: its
    // places spread by a hundredth of the copy's own shape, so the map stays a map and draws just that)
    const lay = (A, [x, y, w, h], poly) => {
    const Cm = [0, 1].map((m) => (C[0][m] + C[1][m] + C[2][m]) / 3), [[a0, b0], [a1, b1], [a2, b2]] = A.map((a, k) => [a[0] + 0.01 * (C[k][0] - Cm[0]), a[1] + 0.01 * (C[k][1] - Cm[1])]), DA = (a1 - a0) * (b2 - b0) - (a2 - a0) * (b1 - b0);
    if (Math.abs(DA) > 1e-6) {
      // (the map from the canvas to the copy: m11 m12 m21 m22 dx dy, from the three corners)
      const [[u0, v0], [u1, v1], [u2, v2]] = C, sol = (z0, z1, z2) => { const p = ((z1 - z0) * (b2 - b0) - (z2 - z0) * (b1 - b0)) / DA, q = ((a1 - a0) * (z2 - z0) - (a2 - a0) * (z1 - z0)) / DA; return [p, q, z0 - p * a0 - q * b0]; };
      const [ma, mc, me] = sol(u0, u1, u2), [mb, md, mf] = sol(v0, v1, v2);
      const m = 3 * c.pad, bx0 = Math.max(x + 1, Math.floor(Math.min(a0, a1, a2)) - m), by0 = Math.max(y + 1, Math.floor(Math.min(b0, b1, b2)) - m), bx1 = Math.min(x + w - 1, Math.ceil(Math.max(a0, a1, a2)) + m), by1 = Math.min(y + h - 1, Math.ceil(Math.max(b0, b1, b2)) + m);
      if (bx1 > bx0 && by1 > by0) {
        og.save(); og.beginPath(); og.rect(cx, cy, cw, ch); og.clip();
        if (poly) { og.beginPath(); poly.forEach(([px, py], k) => (k ? og.lineTo(px, py) : og.moveTo(px, py))); og.closePath(); og.clip(); }
        og.transform(ma, mb, mc, md, me, mf); og.beginPath(); og.rect(bx0, by0, bx1 - bx0, by1 - by0); og.clip();
        og.drawImage(snap, bx0, by0, bx1 - bx0, by1 - by0, bx0, by0, bx1 - bx0, by1 - by0);
        og.restore();
      }
    }
    };
    lay(A, [x, y, w, h], null);
    // (the band colour where the edge's height across the triangle (from its corners) is above 0: the copy's square cut by that line)
    const [[x0, y0], [x1, y1], [x2, y2]] = C, D = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (Math.abs(D) > 1e-9) {
      const [d0, d1, d2] = c.d, al = ((d1 - d0) * (y2 - y0) - (d2 - d0) * (y1 - y0)) / D, be = ((x1 - x0) * (d2 - d0) - (x2 - x0) * (d1 - d0)) / D;
      const dd = ([px, py]) => d0 + al * (px - x0) + be * (py - y0);
      const sq = [[cx, cy], [cx + cw, cy], [cx + cw, cy + ch], [cx, cy + ch]], poly = [];
      sq.forEach((A, k) => { const B = sq[(k + 1) % 4], da = dd(A), db = dd(B); if (da > 0) poly.push(A); if ((da > 0) !== (db > 0)) { const f = da / (da - db); poly.push([A[0] + f * (B[0] - A[0]), A[1] + f * (B[1] - A[1])]); } });
      // (a seam copy: the other piece's picture there, as that piece lays it)
      if (poly.length > 2 && c.two) { const r2 = rectOf.get(c.two.pc), [X2, Y2, W2, H2] = r2; lay(c.two.st.map(([s, q]) => [X2 + 1 + s * (W2 - 2), Y2 + 1 + q * (H2 - 2)]), r2, poly); }
      else if (poly.length > 2) { og.save(); og.beginPath(); og.rect(cx, cy, cw, ch); og.clip(); og.fillStyle = '#' + bandHex.replace(/^#/, ''); og.beginPath(); poly.forEach(([px, py], k) => (k ? og.lineTo(px, py) : og.moveTo(px, py))); og.closePath(); og.fill(); og.restore(); }
    }
    cellAt.set(c.t, C);
  });
  for (const f of [...(seam?.whole ?? []), ...(neck?.whole ?? [])]) { const [x, y, w, h] = rectOf.get(f.pc); cellAt.set(f.t, f.st.map(([s, q]) => [x + 1 + clamp01(s) * (w - 2), y + 1 + clamp01(q) * (h - 2)])); }

  // Every triangle corner its place; a point used by two islands gets a copy per island (data only).
  const geo = tripo.geometry;
  if (!geo.userData.fitBase) geo.userData.fitBase = { index: geo.index.array.slice(), n: geo.getAttribute('position').count, attrs: Object.fromEntries(Object.entries(geo.attributes).map(([k, a]) => [k, a])) };
  const base = geo.userData.fitBase, idx0 = base.index, T = F.tri.length, order = geo.userData.triOrder?.length === T ? geo.userData.triOrder : null;
  const key = new Map(), src = [], uvs = [], idx = new Uint32Array(T * 3);
  // (FIXER27 17 Dec: a model printed from both halves by its side seams (data seamHalves, the RU V-neck jersey: the shader takes
  // the front's place (uvBody) on the front piece and the back's (uv) on the back piece, per pixel): each body point gets both,
  // its place on the front's picture and on the back's, so the two pictures meet on the model's own straight side seam. Laid by
  // its piece of the flat map alone, the pieces' jagged boundary put a few front points past the picture's side edge (soft
  // yellow / blue blobs and a stepped hem band low on the sides).)
  const twin = tripo.data?.seamHalves && base.attrs.uvBody && base.attrs.piece ? [0, 1].map((hh) => { let b = -1; F.islands.forEach((I, j) => { if (I?.label === 'body' && I.half === hh && plan[j] && (b < 0 || I.tris > F.islands[b].tris)) b = j; }); return b; }) : null;
  const uvF = twin && twin[0] >= 0 && twin[1] >= 0 ? [] : null, uvB = uvF ? [] : null;
  // (a sleeve piece's own island of one half: the largest of its part's sleeve islands)
  const sleeveOf = (key, hh) => { const nm = String(tripo.data.partKeys?.[key - 1] ?? '').replace(/\|.*$/, ''); let b = -1; F.islands.forEach((I, j) => { if (/^sleeve[LR]$/.test(I?.label ?? '') && I.half === hh && plan[j] && String(I.part ?? '').endsWith(nm) && (b < 0 || I.tris > F.islands[b].tris)) b = j; }); return b; };
  const placeIn = (pj, u, vv, c) => { const [x, y, w, h] = rectOf.get(pj.pc), [s, q] = pj.at ? pj.pc.at(...pj.at(u, vv, c)) : pj.pc.at(); return [(x + 1 + clamp01(s) * (w - 2)) / W, 1 - (y + 1 + clamp01(q) * (h - 2)) / H]; };
  // (FIXER28 17 Dec: bottoms under a top's picture: the cloth's inside, seen through the model's seams (thin slits along the legs),
  // the outside cloth's picture there: each of its points the place of the outside point nearest it (it was all band colour: red
  // lines along the Game Pants' leg seams); the waistband's and the cuffs' inside so stays their colour)
  const inner = bottoms && legsMode && F.P ? [] : null, og2 = inner ? new Map() : null, GR = 0.01, gk = (a, b, e) => ((a + 2048) * 4096 + (b + 2048)) * 4096 + (e + 2048);
  // (the outside point nearest a place, of one piece (its island, or its own small copy) when given)
  const nearOut = (pt, grp) => {
    const x0 = Math.floor(pt[0] / GR), y0 = Math.floor(pt[1] / GR), z0 = Math.floor(pt[2] / GR);
    let best = null, bd = Infinity;
    for (let r = 1; r <= 3 && !best; r++) for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) { const l = og2.get(gk(x0 + dx, y0 + dy, z0 + dz)); if (l) for (const e of l) { if (grp !== null && e[5] !== grp) continue; const d = (e[0] - pt[0]) ** 2 + (e[1] - pt[1]) ** 2 + (e[2] - pt[2]) ** 2; if (d < bd) { bd = d; best = e; } } }
    return best;
  };
  let lateMid = null;
  for (let t0 = 0; t0 < T + (inner?.length ?? 0); t0++) {
    const t = t0 < T ? t0 : inner[t0 - T], late = t0 >= T;
    // (FIXER25: a model that draws its triangles in another order (its inside last): each drawn triangle's own data triangle)
    const td = order ? order[t] : t, isl = F.tri[td], ob = triBand?.[td] ?? 0, p = ob ? bandPlan : plan[isl], pc = p?.pc ?? fallback, [x, y, w, h] = rectOf.get(pc);
    if (inner && !late && F.islands[isl]?.label === 'inside' && !(legStray?.has(isl) && plan[isl]?.at)) { inner.push(t); continue; }
    for (let k = 0; k < 3; k++) {
      const v = idx0[t * 3 + k], c = (td * 3 + k) * 2, u = F.uv[c], vv = F.uv[c + 1];
      if (late) {
        // (all three corners from one outside piece (the one nearest the triangle's middle): corners from two pieces drew the
        // whole picture small across the triangle)
        const at3 = (k2) => { const i = F.DI[td * 3 + k2] * 3; return [F.P[i], F.P[i + 1], F.P[i + 2]]; };
        if (k === 0) { const a = at3(0), b = at3(1), e = at3(2); lateMid = nearOut([0, 1, 2].map((m) => (a[m] + b[m] + e[m]) / 3), null); }
        const hit = lateMid ? nearOut(at3(k), lateMid[5]) ?? lateMid : null;
        const kk = -(T * 3 + td * 3 + k + 1);
        let j = key.get(kk);
        if (j === undefined) { j = src.length; key.set(kk, j); src.push(v); if (hit) uvs.push(hit[3], hit[4]); else { const [bx, by, bw, bh] = rectOf.get(bandPlan?.pc ?? pc); uvs.push((bx + bw / 2) / W, 1 - (by + bh / 2) / H); } if (uvF) { uvF.push(uvs[uvs.length - 2], uvs[uvs.length - 1]); uvB.push(uvs[uvs.length - 2], uvs[uvs.length - 1]); } }
        idx[t * 3 + k] = j;
        continue;
      }
      const cc = cellAt.get(td)?.[k];
      const raw = cc || !p?.at ? null : p.at(u, vv, td * 3 + k), [s, q] = cc ? [0, 0] : raw ? pc.at(...raw) : pc.at();
      const U = cc ? cc[0] / W : (x + 1 + clamp01(s) * (w - 2)) / W, V = cc ? 1 - cc[1] / H : 1 - (y + 1 + clamp01(q) * (h - 2)) / H;
      // (one copy per point and island; within an island Blender's map is one piece, so corners agree)
      const kk = cc ? -(td * 3 + k + 1) : (v * 65536 + isl) * 2 + ob + (raw && raw[0] <= -1e5 ? 2 ** 45 : 0);   /* (FIXER28 17 Dec: a hanging sleeve's point on its cuff strip a copy of its own: its triangles off the strip keep theirs on the picture) */   /* (FIXER28: and per band-coloured leg triangle; an edge triangle's own corners) */
      let j = key.get(kk);
      if (j === undefined) {
        j = src.length; key.set(kk, j); src.push(v); uvs.push(U, V);
        if (uvF) {
          const I = F.islands[isl], h2 = I?.half ? 1 : 0, pr = base.attrs.piece.array, a0 = pr[v * 3], b0 = pr[v * 3 + 1], mine = I?.label === 'body' && !ob && !cc && a0 <= 1 && b0 <= 1;   /* (points of the print and the back piece) */
          // (FIXER27 17 Dec: an inside piece's point that the flat map gives the print or the back (the hem's turn-up, poking out through the
          // outside by the side seam): the outside's own places there, so it shows the hem band's colour, not a spike of its own)
          const ins = !mine && I?.label === 'inside' && !ob && !cc && a0 <= 1 && b0 <= 1 && plan[twin[0]] && plan[twin[1]];
          if (ins) { const f = placeIn(plan[twin[0]], u, vv, td * 3 + k), g = placeIn(plan[twin[1]], u, vv, td * 3 + k); uvF.push(f[0], f[1]); uvB.push(g[0], g[1]); }
          else {
          // (FIXER27 17 Dec: a point by a sleeve's seam (tripomesh RUSL bridges: +100 its body side, +150 its sleeve side, the shader
          // taking uvBody on the body side and uv on the sleeve side): its place on the body's picture and on the sleeve's, so the
          // two meet on the sleeve's own seam line (laid by its piece of the flat map alone, they met in a stepped saw-tooth))
          const sk = !mine && !ob && !cc && (a0 >= 150 || b0 >= 150) ? (a0 >= 150 ? a0 : b0) - 150 : -1;
          const so = sk > 0 && I?.label === 'body' ? sleeveOf(sk, h2) : -1;
          const o = mine ? placeIn(plan[twin[1 - h2]], u, vv, td * 3 + k) : so >= 0 ? placeIn(plan[so], u, vv, td * 3 + k) : null;
          if (sk > 0 && /^sleeve[LR]$/.test(I?.label ?? '') && plan[twin[h2]]) { const q = placeIn(plan[twin[h2]], u, vv, td * 3 + k); uvF.push(q[0], q[1]); uvB.push(U, V); }
          else if (so >= 0) { uvF.push(U, V); uvB.push(o[0], o[1]); }
          else if (!o) { uvF.push(U, V); uvB.push(U, V); }
          else if (h2) { uvF.push(o[0], o[1]); uvB.push(U, V); } else { uvF.push(U, V); uvB.push(o[0], o[1]); }
          }
        }
      }
      idx[t * 3 + k] = j;
      if (inner) { const i = F.DI[td * 3 + k] * 3, g = gk(Math.floor(F.P[i] / GR), Math.floor(F.P[i + 1] / GR), Math.floor(F.P[i + 2] / GR)); let l = og2.get(g); if (!l) og2.set(g, (l = [])); l.push([F.P[i], F.P[i + 1], F.P[i + 2], U, V, cc ? -(td + 1) : isl * 2 + ob]); }
    }
  }
  const N = src.length;
  for (const [name, attr] of Object.entries(base.attrs)) {
    if (name === 'uv' || name === 'uvBody' || name === 'uvHalf') continue;
    const sz = attr.itemSize, arr = new attr.array.constructor(N * sz);
    for (let j = 0; j < N; j++) for (let c = 0; c < sz; c++) arr[j * sz + c] = attr.array[src[j] * sz + c];
    geo.setAttribute(name, new THREE.BufferAttribute(arr, sz, attr.normalized));
  }
  const uv = Float32Array.from(uvs);
  for (const name of ['uv', 'uvBody', 'uvHalf']) if (name === 'uv' || base.attrs[name]) geo.setAttribute(name, new THREE.BufferAttribute(uvF && name === 'uv' ? Float32Array.from(uvB) : uvF && name === 'uvBody' ? Float32Array.from(uvF) : uv.slice(), 2));
  geo.setIndex(N > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(Uint16Array.from(idx), 1));
  geo.computeBoundingSphere();
  const data = og.getImageData(0, 0, W, H);
  bleed(data.data, W, H, 4);
  og.putImageData(data, 0, 0);
  const bands = { collar: !!(read.front?.top || read.back?.top), waist: !!(read.front?.bottom || read.back?.bottom || read.legL?.top || read.legR?.top), cuffs: !!(read.sleeveL?.bottom || read.sleeveR?.bottom || read.legL?.bottom || read.legR?.bottom) };
  return { canvas: out, bands, body: marks?.body ?? null, snaps: marks && hasSnaps ? (marks.buttons.length ? marks.buttonColour : marks.body) : null, fit: true, trim, drawing, bottoms, plain };
}

/** The model back to its own print places (the upload removed). */
export function fitRestore(tripo) {
  const geo = tripo?.geometry, base = geo?.userData?.fitBase;
  if (!base) return;
  for (const name of Object.keys(geo.attributes)) if (!(name in base.attrs)) geo.deleteAttribute(name);
  for (const [name, a] of Object.entries(base.attrs)) geo.setAttribute(name, a);
  geo.setIndex(new THREE.BufferAttribute(base.index.slice(), 1));
  delete geo.userData.fitBase;
}
export const FIT_MODELS = new Set(['varsity-jacket', 'training-tee', 'men-leggings', 'afootball-pants', 'training-shorts', 'compression-pants', 'track-pants', 'tracksuit-pants', 'women-fitness-bottoms', 'women-leggings', 'basketball-shorts', 'rugby-shorts', 'fight-shorts', 'football-shorts', 'muaythai-shorts', 'running-shorts', 'swim-shorts', 'women-football-shorts', 'women-rugby-shorts', 'women-shorts', 'cycling-jersey', 'football-shirt', 'hooded-tee', 'hoodie', 'longsleeve-polo', 'longsleeve-polo-zip', 'longsleeve-tee', 'mtb-jersey', 'polo-shirt', 'polo-zip', 'puffer-vest', 'afootball-jersey', 'afl-guernsey', 'baseball-jersey', 'basketball-hoodie', 'cricket-polo-jersey', 'netball-dress', 'polo-pocket', 'puffer-jacket2', 'raglan-longsleeve', 'sleeveless-hoodie', 'sports-bra', 'sweatshirt', 'track-jacket', 'tracksuit-jacket', 'training-singlet', 'varsity-hoodie', 'waterproof-jacket', 'windbreaker', 'women-football-jersey', 'women-singlet', 'women-tee', 'women-windbreaker', 'basketball-singlet', 'netball-bib', 'rugby-jersey', 'zip-hoodie', 'raglan-hoodie', 'women-rugby-jersey', 'raglan-tee', 'women-fitness-top', 'rashguard', 'rugby-vneck-jersey']); // (models whose fit is merged; grows per roll-out batch)

/**
 * A picture with no flat pieces on a plain page (an AI mockup, a photo: the garment(s) in a scene): the garments' pieces cut
 * from it and laid on a white page. One garment, or two side by side (a picture much wider than high: the front on the left,
 * the back on the right). The front's body is found from its middle: the colours of its middle, grown out from its middle
 * line, holes filled; the back's is the front's mirrored. From each body: the body (in from its edges, below its collar and
 * above its hem band) and, beside it, the sleeves (the front garment's); bottoms: the whole garment, front and back.
 * Returns { image, panels } or null.
 */
export function mockupPage(image, bottoms = false) {
  const W0 = image.width, H0 = image.height, k = Math.min(1, 360 / Math.max(W0, H0)), w = Math.round(W0 * k), h = Math.round(H0 * k);
  const c = canvasOf(w, h), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(image, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data, two = w > 1.3 * h, half = two ? w / 2 : w, cx = Math.round(two ? w / 4 : w / 2);
  // the middle's colours (5, k-means)
  const P = [];
  for (let y = Math.round(0.35 * h); y < 0.65 * h; y += 2) for (let x = Math.round(cx - half / 10); x < cx + half / 10; x += 2) { const j = (y * w + x) * 4; P.push([d[j], d[j + 1], d[j + 2]]); }
  let C = [0, 1, 2, 3, 4].map((i) => P[Math.floor(((i + 0.5) * P.length) / 5)].slice());
  for (let it = 0; it < 10; it++) { const s = C.map(() => [0, 0, 0, 0]); for (const p of P) { let b = 0, bd = 1e9; C.forEach((q, i) => { const e = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2; if (e < bd) { bd = e; b = i; } }); s[b][0] += p[0]; s[b][1] += p[1]; s[b][2] += p[2]; s[b][3]++; } C = s.map((q, i) => (q[3] ? [q[0] / q[3], q[1] / q[3], q[2] / q[3]] : C[i])); }
  const x1h = Math.round(half), n = w * h, ok = new Uint8Array(n), m = new Uint8Array(n), st = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < x1h; x++) { const j = (y * w + x) * 4; let bd = 1e9; for (const q of C) bd = Math.min(bd, (d[j] - q[0]) ** 2 + (d[j + 1] - q[1]) ** 2 + (d[j + 2] - q[2]) ** 2); ok[y * w + x] = bd < 12 * 12 ? 1 : 0; }
  for (let y = Math.round(0.35 * h); y < 0.65 * h; y++) { const p = y * w + cx; if (ok[p] && !m[p]) { m[p] = 1; st.push(p); } }
  while (st.length) { const p = st.pop(), x = p % w, y = (p / w) | 0; for (const q of [x > 0 ? p - 1 : -1, x < x1h - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) if (q >= 0 && ok[q] && !m[q]) { m[q] = 1; st.push(q); } }
  // (its box: from 2 % to 98 % of its points each way, so thin bits that leaked do not count)
  const xs = [], ys = [];
  for (let p = 0; p < n; p++) if (m[p]) { xs.push(p % w); ys.push((p / w) | 0); }
  const q = (l, f) => { if (!l.length) return NaN; const s = Float64Array.from(l).sort(); return s[Math.floor(f * (s.length - 1))]; };
  let bx0 = q(xs, 0.02), bx1 = q(xs, 0.98), by0 = q(ys, 0.02), by1 = q(ys, 0.98);
  if (!(bx1 - bx0 > 0.15 * half && by1 - by0 > 0.3 * h)) { bx0 = cx - 0.28 * half; bx1 = cx + 0.28 * half; by0 = 0.12 * h; by1 = 0.92 * h; }
  const bw = bx1 - bx0, bh = by1 - by0, s = 1 / k;
  const page = canvasOf(W0, H0), pg = page.getContext('2d');
  pg.fillStyle = '#ffffff'; pg.fillRect(0, 0, W0, H0);
  const panels = [];
  const put = (role, x0, y0, x1, y1) => { const r = { role, x0: x0 * s, y0: y0 * s, x1: x1 * s, y1: y1 * s }; r.outline = [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]]; pg.drawImage(image, r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0, r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0); panels.push(r); };
  const body = (role, a0, a1) => (bottoms ? put(role, a0 + 0.02 * bw, by0 + 0.02 * bh, a1 - 0.02 * bw, by1 - 0.02 * bh) : put(role, a0 + 0.04 * bw, by0 + 0.02 * bh, a1 - 0.04 * bw, by1 - 0.08 * bh));
  body('front', bx0, bx1);
  // (the front garment's sleeves beside its body: the wearer's right sleeve on the picture's left)
  const sw = 0.36 * bw;
  // FIXER41 30 Dec (TESTER20 375/376 + TESTER19 391, the varsity AI mock-up): each sleeve's box laid row by row from the sleeve's own
  // cloth: on each row the sleeve's span, from beside the body out to its outer edge with the scene round it left out, stretched over
  // the box. Cropped whole, the box held the scene beside the sleeve: the stadium's lights over the shoulder (a pale blurred patch
  // with a jagged lower edge at the top of the right sleeve) and its blue backdrop (grainy blue strips down the sleeves' fronts; the
  // mock-up's left sleeve reaches past the middle line, so it has no box and both arms take the right sleeve's). The boxes are where
  // they were; a sleeve whose rows are not found, and every sleeve of a picture on a plain light page (a product photo on white or
  // light grey: that page is left out when the sleeve is read, as the body's), are cropped whole as before.
  // (the scene's colours: round the picture's edge, its sides and top (its foot left out: a floor there may mirror the garment))
  const km = (P, n) => {
    let Q = Array.from({ length: n }, (_, i) => P[Math.floor(((i + 0.5) * P.length) / n)].slice());
    for (let it = 0; it < 10; it++) { const t = Q.map(() => [0, 0, 0, 0]); for (const p of P) { let b = 0, bd = 1e9; Q.forEach((c, i) => { const e = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2; if (e < bd) { bd = e; b = i; } }); t[b][0] += p[0]; t[b][1] += p[1]; t[b][2] += p[2]; t[b][3]++; } Q = t.map((c, i) => (c[3] ? [c[0] / c[3], c[1] / c[3], c[2] / c[3]] : Q[i])); }
    return Q;
  };
  // (colours compared by their lightness and, four times as strongly, their tint: a shiny cloth's highlights are a light grey, a
  // scene's light a light blue; by plain distance those highlights were taken for the scene)
  const tc = (j) => { const y = (d[j] + d[j + 1] + d[j + 2]) / 3; return [y, 4 * (d[j + 2] - y), 4 * (d[j] - y)]; };
  const near = (j, Q) => { const p = tc(j); let b = 1e9; for (const c of Q) b = Math.min(b, (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2); return b; };
  let scene = null, middle = null;
  const sceneOf = () => {
    if (scene) return scene;
    const P = [], e = Math.max(1, Math.round(0.04 * w));
    for (let y = 0; y < 0.8 * h; y++) for (let x = 0; x < e; x++) for (const xx of [x, w - 1 - x]) P.push(tc((y * w + xx) * 4));
    for (let y = 0; y < Math.max(1, Math.round(0.05 * h)); y++) for (let x = 0; x < w; x++) P.push(tc((y * w + x) * 4));
    return (scene = km(P, 8));
  };
  // (the body's middle colours (the same place as C) in that way)
  const middleOf = () => { if (middle) return middle; const P = []; for (let y = Math.round(0.35 * h); y < 0.65 * h; y += 2) for (let x = Math.round(cx - half / 10); x < cx + half / 10; x += 2) P.push(tc((y * w + x) * 4)); return (middle = km(P, 5)); };
  // (a sleeve's rows: on each row of its box, from its edge by the body outwards, the sleeve's cloth (nearer the body's colours or
  // those of the sleeve's middle beside the body than the scene's; scene gaps up to 3 % of the body's width bridged), its ends
  // trimmed; smoothed over 17 rows; null if under half the rows have one)
  const sleeveRows = (xa, xb, ya, yb, left) => {
    const S = sceneOf(), xMax = Math.min(w - 1, Math.ceil(two ? half : w) - 1), P = [];
    const wx0 = Math.max(0, Math.round(left ? bx0 - 0.14 * bw : bx1 + 0.05 * bw)), wx1 = Math.min(xMax + 1, Math.round(left ? bx0 - 0.05 * bw : bx1 + 0.14 * bw));
    for (let y = Math.round(by0 + 0.3 * bh); y < by0 + 0.65 * bh; y++) for (let x = wx0; x < wx1; x++) { const j = (y * w + x) * 4; if (near(j, S) > 24 * 24) P.push(tc(j)); }
    const G = P.length >= 8 ? [...middleOf(), ...km(P, 4)] : middleOf(), cloth = (x, y) => { const j = (y * w + x) * 4; return near(j, G) <= near(j, S); };
    const gap = Math.max(2, Math.round(0.03 * bw)), dir = left ? -1 : 1, ok = (x) => x >= 0 && x <= xMax;
    const yA = Math.max(0, Math.floor(ya)), yB = Math.min(h - 1, Math.ceil(yb)), inner = Math.min(xMax, Math.max(0, Math.round(left ? xb : xa))), rows = [];
    let n = 0;
    for (let y = yA; y <= yB; y++) {
      let x = inner, k = 0;
      while (ok(x) && k < 0.15 * bw && !cloth(x, y)) { x += dir; k++; }
      if (!ok(x) || !cloth(x, y)) { rows.push(null); continue; }
      let e = x, miss = 0;
      for (let xx = x + dir; ok(xx); xx += dir) { if (cloth(xx, y)) { e = xx; miss = 0; } else if (++miss > gap) break; }
      // (its ends trimmed: the outer edge's rim light and blend into the scene 3 pixels, the inner end 1)
      const lo = Math.min(x, e) + (left ? 3 : 1), hi = Math.max(x, e) + (left ? 0 : -2);
      if (hi - lo < 0.06 * bw) { rows.push(null); continue; }
      rows.push([lo, hi]); n++;
    }
    if (n < 0.5 * rows.length) return null;
    const md = (l) => l.sort((p, q) => p - q)[l.length >> 1];
    const sm = rows.map((_, i) => { const a = [], b = []; for (let e = -8; e <= 8; e++) { const r = rows[i + e]; if (r) { a.push(r[0]); b.push(r[1]); } } return a.length >= 3 ? [md(a), md(b)] : null; });
    for (let i = 0; i < sm.length; i++) if (!sm[i]) for (let e = 1; e < sm.length; e++) { const r = sm[i - e] ?? sm[i + e]; if (r) { sm[i] = r; break; } }
    const at = (y) => { const f = Math.min(sm.length - 1, Math.max(0, y - yA)), i = Math.floor(f), t = f - i, r0 = sm[i], r1 = sm[Math.min(sm.length - 1, i + 1)]; return [r0[0] + (r1[0] - r0[0]) * t, r0[1] + (r1[1] - r0[1]) * t]; };
    return { at };
  };
  const sleeveBox = (role, xa, ya, xb, yb, left) => {
    const sr = sleeveRows(xa, xb, ya, yb, left);
    if (!sr) { put(role, xa, ya, xb, yb); return; }
    const r = { role, x0: xa * s, y0: ya * s, x1: xb * s, y1: yb * s };
    r.outline = [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]];
    // (the source rows read once (the spans' box); each row's span stretched over the box's row)
    const X0 = Math.round(r.x0), Y0 = Math.round(r.y0), RW = Math.max(1, Math.round(r.x1) - X0), RH = Math.max(1, Math.round(r.y1) - Y0), sp = [];
    let sx0 = 1e9, sx1 = -1e9;
    for (let i = 0; i < RH; i++) { const [a, b] = sr.at((Y0 + i + 0.5) / s - 0.5); sp.push([a * s, b * s]); sx0 = Math.min(sx0, a * s); sx1 = Math.max(sx1, b * s); }
    sx0 = Math.max(0, Math.floor(sx0)); sx1 = Math.min(W0, Math.ceil(sx1) + 1);
    const SW = Math.max(2, sx1 - sx0), src = canvasOf(SW, RH), sg = src.getContext('2d', { willReadFrequently: true });
    sg.drawImage(image, sx0, Y0, SW, RH, 0, 0, SW, RH);
    const sd = sg.getImageData(0, 0, SW, RH).data, out = canvasOf(RW, RH), og = out.getContext('2d'), od = og.createImageData(RW, RH), o = od.data;
    for (let i = 0; i < RH; i++) {
      const [a, b] = sp[i], step = (b - a) / RW;
      for (let x = 0; x < RW; x++) {
        const fx = Math.min(SW - 1.001, Math.max(0, a + (x + 0.5) * step - 0.5 - sx0)), x0 = Math.floor(fx), t = fx - x0, p = (i * SW + x0) * 4, q = (i * RW + x) * 4;
        o[q] = sd[p] + (sd[p + 4] - sd[p]) * t; o[q + 1] = sd[p + 1] + (sd[p + 5] - sd[p + 1]) * t; o[q + 2] = sd[p + 2] + (sd[p + 6] - sd[p + 2]) * t; o[q + 3] = 255;
      }
    }
    og.putImageData(od, 0, 0);
    pg.drawImage(out, X0, Y0);
    panels.push(r);
  };
  // (a plain light page: at least half of the picture's sides and top as light as the page the boxes are drawn on, within the
  // reading's 24 steps)
  const pageLike = (() => {
    let n = 0, l = 0;
    const e = Math.max(1, Math.round(0.04 * w)), lt = (j) => { n++; if (Math.min(d[j], d[j + 1], d[j + 2]) >= 224) l++; };
    for (let y = 0; y < 0.8 * h; y++) for (let x = 0; x < e; x++) { lt((y * w + x) * 4); lt((y * w + w - 1 - x) * 4); }
    for (let y = 0; y < Math.max(1, Math.round(0.05 * h)); y++) for (let x = 0; x < w; x++) lt((y * w + x) * 4);
    return l >= 0.5 * n;
  })();
  const lay = (role, x0, y0, x1, y1) => (pageLike ? put(role, x0, y0, x1, y1) : sleeveBox(role, x0, y0, x1, y1, role === 'sleeveR'));
  if (!bottoms && bx0 - sw > 0) lay('sleeveR', bx0 - sw, by0 + 0.12 * bh, bx0 - 0.04 * bw, by1 - 0.1 * bh);
  if (!bottoms && bx1 + sw < (two ? half : w)) lay('sleeveL', bx1 + 0.04 * bw, by0 + 0.12 * bh, bx1 + sw, by1 - 0.1 * bh);
  if (two) body('back', w - bx1, w - bx0);
  // (its hem: the garment's lowest 4 %, its middle 40 %, for the trims' colour)
  const hem = { x0: (bx0 + 0.3 * bw) * s, x1: (bx1 - 0.3 * bw) * s, y0: (by1 - 0.04 * bh) * s, y1: by1 * s };
  return { image: page, panels, hem };
}
