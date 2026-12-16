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
    const js = F.islands.map((I, j) => j).filter((j) => gOf[j] === g && F.islands[j].ox !== undefined).sort((a, b) => F.islands[b].tris - F.islands[a].tris);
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
function polyRead(image, poly, inset = 0, cap = 700, clean = null, deep = 0.05) {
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
      if (!inside(i) || !pageLike(i) || y < 0.35 * h) continue;   // (its sides and hem only: a shoulder's or neck's white trim reaches the edge on purpose)
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || !inside(i - 1) || !inside(i + 1) || !inside(i - w) || !inside(i + w)) { depth[i] = 0; q.push(i); }
    }
    for (let h0 = 0; h0 < q.length; h0++) {
      const i = q[h0], x = i % w;
      if (depth[i] >= D) continue;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && depth[j] < 0 && j >= 0.35 * h * w && inside(j) && pageLike(j)) { depth[j] = depth[i] + 1; q.push(j); }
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
 * A design picture's side (`panel.outline`, page pixels, as seen from that side): its body cut from its sleeves at the
 * armholes (the shoulder's end straight above each underarm), each sleeve with its line (armhole middle A to cuff middle C,
 * its width there), and the colours of its neckline, each cuff and its hem, just in from the edge.
 */
function drawnSide(image, panel, deep = 0.05) {
  const o = panel?.outline;
  if (!o?.length) return null;
  const n = o.length, xs = o.map((p) => p[0]), ys = o.map((p) => p[1]);
  const W = Math.max(...xs) - Math.min(...xs), H = Math.max(...ys) - Math.min(...ys), mid = [(Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...ys) + Math.min(...ys)) / 2];
  const sleeved = sleevedShape(o), c = drawingSides(o, sleeved).corners;
  const walk = (a, b) => { const out = []; for (let k = a; ; k = (k + 1) % n) { out.push(o[k]); if (k === b) break; } return out; };
  const inset = Math.max(2, 0.004 * Math.max(W, H)), edge = Math.max(4, 0.012 * W);
  // (the page's colour: the picture's corners')
  const pk = canvasOf(8, 8), pkg = pk.getContext('2d', { willReadFrequently: true }); pkg.drawImage(image, 0, 0, 8, 8);
  const pkd = pkg.getImageData(0, 0, 8, 8).data, page = [0, 1, 2].map((ch) => Math.round(([0, 7, 56, 63].reduce((s, i) => s + pkd[i * 4 + ch], 0)) / 4));
  const avg = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const out = { rim: lineColour(image, walk(c.Nl, c.Nr), mid, edge), hem: lineColour(image, walk(c.Hr, c.Hl), mid, edge), sleeves: {} };
  if (!sleeved || c.CTr == null || c.CTl == null) { out.body = polyRead(image, o, inset, 700, page, deep); return out; }
  const plumb = (a, b, u) => { let best = a, bd = Infinity; for (let k = a; ; k = (k + 1) % n) { const e = Math.abs(o[k][0] - o[u][0]); if (e < bd) { bd = e; best = k; } if (k === b) break; } return best; };
  const Sr = plumb(c.Nr, c.CTr, c.Ur), Sl = plumb(c.CTl, c.Nl, c.Ul);
  out.body = polyRead(image, [...walk(Sl, Sr), ...walk(c.Ur, c.Ul)], inset, 700, page, deep);
  const sleeve = (poly, S, U, CT, CB) => {
    const read = polyRead(image, poly, inset, 700, page), A = avg(o[S], o[U]), C = avg(o[CT], o[CB]);
    return read && { read, A, C, w: (dist(o[S], o[U]) + dist(o[CT], o[CB])) / 2, cuff: lineColour(image, walk(CT, CB), A, edge) };
  };
  // (`right`, `left`: on the picture; from the front the wearer's left sleeve is on the picture's right, from behind his right)
  out.sleeves.right = sleeve(walk(Sr, c.Ur), Sr, c.Ur, c.CTr, c.CBr);
  out.sleeves.left = sleeve(walk(c.Ul, Sl), Sl, c.Ul, c.CBl, c.CTl);
  return out;
}

/**
 * The print atlas of a model under an upload, through its `fit`: { canvas, bands, body, snaps, fit, trim }, or null when the
 * model has no fit. `panels`: the upload's panels (layout.js findPanels: front, back, sleeveL, sleeveR, legL, legR; a design
 * picture's front and back with their outlines); `plain`: the colour of a piece the upload does not give (and of the cloth's
 * inside); `opts.drawing`: the upload is a design picture.
 */
export function fitLayout(image, panels, painter, tripo, plain = '#000000', opts = {}) {
  if (!fitReady(tripo)) return null;
  const F = fitOf(tripo.data);
  const bottoms = F.islands.some((I) => I && LEG.test(I.label));
  let byRole = Object.fromEntries(panels.filter((p) => p.role !== 'none').map((p) => [p.role, p]));
  let drawing = !!opts.drawing && !!(byRole.front?.outline || byRole.back?.outline);
  // (A picture whose garment shapes could not be read (an AI mockup in a scene: the "front" a light in the sky): its garments
  // cut out of the scene instead, as for a mockup.)
  const boxArea = (p) => (p ? (p.x1 - p.x0) * (p.y1 - p.y0) : 0);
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
    for (const side of ['front', 'back']) if (byRole[side]) views[side] = drawnSide(image, byRole[side], F.islands.some((I) => I?.hold) ? 0.15 : 0.05);   /* FIXER27 16 Dec: a `hold` top (the women's fitness top) shows its body's sides in 3/4 views: an AI picture's deeper white cut-out bites there are left off too (they showed as grey / white blotches) */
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
  const main = (role, r = read[role]) => {
    if (!r) return null;
    if (cache.has(r)) return cache.get(r);
    const pc = pieceCanvas(image, r.main, !drawing && !mocked && !bottoms && r.main.mask ? shrunk(r) : r, 0.25, 1400), list = marks && role === 'front' ? [...(hasSnaps ? marks.buttons : []), ...(hasWelt ? marks.slits : [])] : [];
    if (list.length) {
      const g = pc.canvas.getContext('2d'), cw = pc.canvas.width, ch = pc.canvas.height;
      g.fillStyle = marks.body;
      for (const k of list) { const [ax, ay] = pc.at(k.x0, k.y0), [bx, by] = pc.at(k.x1, k.y1), ex = 0.2 * (bx - ax) * cw + 2, ey = 0.2 * (by - ay) * ch + 2; g.beginPath(); g.ellipse(((ax + bx) / 2) * cw, ((ay + by) / 2) * ch, ((bx - ax) / 2) * cw + ex, ((by - ay) / 2) * ch + ey, 0, 0, 2 * Math.PI); g.fill(); }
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
    Gp = { gOf: F.islands.map((_, j) => pick(j).gOf[j]), gxy: (j, u, v, c) => pick(j).gxy(j, u, v, c), view: (j, u, v, c) => pick(j).view(j, u, v, c), groups: Gf.groups, seen: (j) => pick(j) === Gs };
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
    if (rowWise) return (u, v, c) => { const [x, y] = G.gxy(j, u, v, c), [lo, hi] = g.row(y); return [pa + ((x - lo) / Math.max(1e-4, hi - lo)) * (pc - pa), y0 + Math.max(0, (yt - y) / yt) * (m.y1 - y0)]; };
    return (u, v, c) => { const [x, y] = g ? G.gxy(j, u, v, c) : [u, v]; return [pa + ((x - ga) / Math.max(1e-4, gc - ga)) * (pc - pa), y0 + (1 - y) * (m.y1 - y0)]; };
  };
  // (a band: the whole group (a waistband's two halves, a collar's two ends) laid on the band's box)
  const boxFit = (box, j) => (u, v, c) => { const [x, y] = G.gOf[j] ? G.gxy(j, u, v, c) : [u, v]; return [box.x0 + x * (box.x1 - box.x0), box.y0 + (1 - y) * (box.y1 - box.y0)]; };
  // (a sleeve seen in a design picture: along its line from the armhole to the cuff, across at the drawn sleeve's width)
  const axisFit = (s, j) => {
    const g = G.gOf[j];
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
    // (a leg triangle wholly above the waistband's edge there, or wholly below its own leg's cuff edge there)
    for (let t = 0; t < T; t++) {
      const I = F.islands[F.tri[t]];
      if (!I || !LEG.test(I.label)) continue;
      const Cf = C[I.label === 'legL' ? 'cuffL' : 'cuffR'];
      let up = !!W, down = !!Cf;
      for (let k = 0; k < 3; k++) {
        const i = pt(t * 3 + k), y = P[i + 1];
        if (W && !(y > W.e[dir(W, i)] + 1e-4)) up = false;
        if (Cf && !(y < Cf.e[dir(Cf, i)] - 1e-4)) down = false;
      }
      if (up || down) out[t] = 1;
    }
    return out;
  })() : null;
  // (the waistband's lower edge in each half's group, its lowest 5 % (1: no waistband))
  const legTops = new Map();
  const legTop = (h) => {
    if (legTops.has(h)) return legTops.get(h);
    const l = [];
    for (let t = 0; t < F.tri.length; t += 1) { const j = F.tri[t], I = F.islands[j]; if (I?.label !== 'waist' || I.half !== h || !G.gOf[j]) continue; const c = t * 3; l.push(G.gxy(j, F.uv[c * 2], F.uv[c * 2 + 1], c)[1]); }
    const s = Float64Array.from(l).sort(), y = s.length > 20 ? Math.min(1, Math.max(0.5, s[Math.floor(0.05 * (s.length - 1))])) : 1;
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
    const cw = cv.width, [sa, sc] = sidesOf(r, 0), xa = pc0.at(sa, m.y0)[0] * cw, xc = pc0.at(sc, m.y0)[0] * cw, inX = 0.025 * (xc - xa);
    g.fillStyle = plain; g.fillRect(0, 0, Math.max(0, xa + inX), ch); g.fillRect(xc - inX, 0, cw - (xc - inX), ch);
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
  const plan = F.islands.map((I, j) => {
    if (!I) return null;
    const L = I.label, h = I.half, side = h ? 'back' : 'front', other = h ? 'front' : 'back';
    // (FIXER28 16 Dec: bottoms under a top's picture: the waistband and the cuffs their pieces whole in the band colour, so the
    // colour edge is the model's own seam (a straight cut across the picture left artwork flecks in the band and band colour
    // in the legs))
    if (triBand && (L === 'waist' || /^cuff[LR]$/.test(L))) return { pc: plainOf(bandHex), at: null };
    if (L === 'body' || (legsMode && (LEG.test(L) || L === 'waist' || /^cuff[LR]$/.test(L)))) {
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
      return { pc: legsMode ? banded(read[side] ? side : other, r, h) : main(read[side] ? side : other, r), at: (proj || G.seen?.(j)) && !legsMode ? (u, v, c) => { const q = at(u, v, c), row = smoothRow(r, q[1]); if (row) { const k = 0.05 * (row[1] - row[0]); if (q[0] > row[1]) q[0] = row[1] + k * Math.tanh((q[0] - row[1]) / k); else if (q[0] < row[0]) q[0] = row[0] - k * Math.tanh((row[0] - q[0]) / k); } return q; } : at };
    }
    if (LEG.test(L)) {
      // (a leg piece laid outside up: its middle the leg's outer side; the front of the left leg its left half, of the right leg its right half)
      const own = L === 'legL' ? 'legL' : 'legR', role = read[own] ? own : read.legL ? 'legL' : 'legR';
      return { pc: main(role), at: flatFit(read[role], j, (L === 'legL') === (h === 0) ? -1 : 1) };
    }
    if (L === 'sleeveL' || L === 'sleeveR') {
      if (drawing) {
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
      if (mocked && proj && h && I.rows) { const [pa, pc] = sidesOf(read[role], 0); return { pc: main(role), at: (u, v, c) => { const q = at(u, v, c); return [pa + pc - q[0], q[1]]; } }; }
      return { pc: main(role), at };   /* (a mockup's sleeve is seen from the front: the whole crop) */
    }
    if (drawing) {
      // (a design picture's trims: its neckline's colour on the collar, each cuff's on its cuff, its hem's on the waistband)
      const v = views[side] ?? views[other];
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
  plan.forEach((p, j) => {
    if (p || !F.islands[j]) return;
    const L = F.islands[j].label, h = F.islands[j].half;
    if (L === 'inside' || L === 'hood') { plan[j] = { pc: bottoms && legsMode ? plainOf(bandHex) : bodyPlain, at: null }; return; }
    // (FIXER25 15 Dec: a sleeveless model's armhole bindings (trims out at its sides) under a mockup or a print layout: its body's
    // colour; the upload has sleeves there, no binding, and its band colour (a varsity's white rib) showed as white blotches)
    if (L === 'trim' && !drawing && !bottoms && armTrim(j)) { plan[j] = { pc: bodyPlain, at: null }; return; }
    if (L === 'collar' || L === 'trim' || (bottoms && L === 'waist')) { plan[j] = { pc: bandPlain, at: null }; return; }
    const role = L === 'waist' ? (h ? 'back' : 'front') : L === 'cuffL' ? (bottoms ? 'legL' : 'sleeveL') : L === 'cuffR' ? (bottoms ? 'legR' : 'sleeveR') : null;
    const r = role && read[role] ? read[role] : bottoms && /^cuff/.test(L) ? read[h ? 'back' : 'front'] ?? fr : null;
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
  // Shelf-pack the used pieces on the painter's canvas.
  const W = painter.canvas.width, H = painter.canvas.height;
  const bandPlan = triBand ? { pc: plainOf(bandHex), at: null } : null;
  const list = [...new Set([...plan.map((p) => p?.pc ?? fallback), ...(bandPlan ? [bandPlan.pc] : [])])], gap = 6;
  const isPlain = (p) => p.canvas.width <= 8;
  const pack = (k) => { let x = gap, y = gap, row = 0; const at = []; for (const p of list) { const w = isPlain(p) ? 48 : Math.max(12, Math.ceil(p.canvas.width * k)), h = isPlain(p) ? 48 : Math.max(12, Math.ceil(p.canvas.height * k)); if (x + w + gap > W) { x = gap; y += row + gap; row = 0; } at.push([x, y, w, h]); x += w + gap; row = Math.max(row, h); } return y + row + gap <= H ? at : null; };
  let rects = null;
  for (let k = Math.min(1, W / Math.max(...list.map((p) => p.canvas.width))); k > 0.02 && !(rects = pack(k)); k *= 0.95);
  const out = canvasOf(W, H), og = out.getContext('2d');
  og.fillStyle = plain; og.fillRect(0, 0, W, H);
  og.imageSmoothingQuality = 'high';
  const rectOf = new Map();
  list.forEach((p, j) => { const [x, y, w, h] = rects[j]; og.drawImage(p.canvas, x, y, w, h); rectOf.set(p, rects[j]); });

  // Every triangle corner its place; a point used by two islands gets a copy per island (data only).
  const geo = tripo.geometry;
  if (!geo.userData.fitBase) geo.userData.fitBase = { index: geo.index.array.slice(), n: geo.getAttribute('position').count, attrs: Object.fromEntries(Object.entries(geo.attributes).map(([k, a]) => [k, a])) };
  const base = geo.userData.fitBase, idx0 = base.index, T = F.tri.length, order = geo.userData.triOrder?.length === T ? geo.userData.triOrder : null;
  const key = new Map(), src = [], uvs = [], idx = new Uint32Array(T * 3);
  for (let t = 0; t < T; t++) {
    // (FIXER25: a model that draws its triangles in another order (its inside last): each drawn triangle's own data triangle)
    const td = order ? order[t] : t, isl = F.tri[td], ob = triBand?.[td] ?? 0, p = ob ? bandPlan : plan[isl], pc = p?.pc ?? fallback, [x, y, w, h] = rectOf.get(pc);
    for (let k = 0; k < 3; k++) {
      const v = idx0[t * 3 + k], c = (td * 3 + k) * 2, u = F.uv[c], vv = F.uv[c + 1];
      const [s, q] = p?.at ? pc.at(...p.at(u, vv, td * 3 + k)) : pc.at();
      const U = (x + 1 + clamp01(s) * (w - 2)) / W, V = 1 - (y + 1 + clamp01(q) * (h - 2)) / H;
      // (one copy per point and island; within an island Blender's map is one piece, so corners agree)
      const kk = (v * 65536 + isl) * 2 + ob;   /* (FIXER28: and per band-coloured leg triangle) */
      let j = key.get(kk);
      if (j === undefined) { j = src.length; key.set(kk, j); src.push(v); uvs.push(U, V); }
      idx[t * 3 + k] = j;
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
  for (const name of ['uv', 'uvBody', 'uvHalf']) if (name === 'uv' || base.attrs[name]) geo.setAttribute(name, new THREE.BufferAttribute(uv.slice(), 2));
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
export const FIT_MODELS = new Set(['varsity-jacket', 'training-tee', 'men-leggings', 'afootball-pants', 'training-shorts', 'compression-pants', 'track-pants', 'tracksuit-pants', 'women-fitness-bottoms', 'women-leggings', 'basketball-shorts', 'rugby-shorts', 'fight-shorts', 'football-shorts', 'muaythai-shorts', 'running-shorts', 'swim-shorts', 'women-football-shorts', 'women-rugby-shorts', 'women-shorts', 'cycling-jersey', 'football-shirt', 'hooded-tee', 'hoodie', 'longsleeve-polo', 'longsleeve-tee', 'mtb-jersey', 'polo-shirt', 'polo-zip', 'puffer-vest', 'afootball-jersey', 'afl-guernsey', 'baseball-jersey', 'basketball-hoodie', 'cricket-polo-jersey', 'netball-dress', 'polo-pocket', 'puffer-jacket2', 'raglan-longsleeve', 'sleeveless-hoodie', 'sports-bra', 'sweatshirt', 'track-jacket', 'tracksuit-jacket', 'training-singlet', 'varsity-hoodie', 'waterproof-jacket', 'windbreaker', 'women-football-jersey', 'women-singlet', 'women-tee', 'women-windbreaker', 'basketball-singlet', 'netball-bib', 'rugby-jersey', 'zip-hoodie', 'raglan-hoodie', 'women-rugby-jersey', 'raglan-tee', 'women-fitness-top', 'rashguard', 'rugby-vneck-jersey']); // (models whose fit is merged; grows per roll-out batch)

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
  if (!bottoms && bx0 - sw > 0) put('sleeveR', bx0 - sw, by0 + 0.12 * bh, bx0 - 0.04 * bw, by1 - 0.1 * bh);
  if (!bottoms && bx1 + sw < (two ? half : w)) put('sleeveL', bx1 + 0.04 * bw, by0 + 0.12 * bh, bx1 + sw, by1 - 0.1 * bh);
  if (two) body('back', w - bx1, w - bx0);
  // (its hem: the garment's lowest 4 %, its middle 40 %, for the trims' colour)
  const hem = { x0: (bx0 + 0.3 * bw) * s, x1: (bx1 - 0.3 * bw) * s, y0: (by1 - 0.04 * bh) * s, y1: by1 * s };
  return { image: page, panels, hem };
}
