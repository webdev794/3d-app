// The netball bib's ready-made model, second version (Tripo netball-bib-textured-2.glb, user 2026-12-09: closer to a real
// bib), for every bib tile (Netball bibs, Training bibs, Lacrosse pinnie...): the data keeps the name 'netball-bib'.
// FIXER10 2026-12-09. The model is used as it is (points and triangles only welded where the file splits them for its
// picture, one uniform scale and a move). What it is: a front panel and a back panel, each a thin closed shell (outer face,
// inner face, rim), joined over the shoulders and low at the sides by a tie strip; open sides above the ties.
// Added for the painter, as for the first bib: `band` per point (1 neck binding, 2 edge binding, 3 the inside, 4 the side
// ties), flat places of the outer faces (front / back half of the made singlet's pattern), the neck ring.
// Shine: the model has no gloss or bump maps; its cloth look is the light and dark baked in its colour picture. That
// brightness (sampled per point by a helper from the picture, file BIB_LUM, divided by its average) goes into `shade`.
import fs from 'node:fs';
const K = +(process.env.BIB_K ?? 0.86);           // flat pattern metres per surface metre
const H = +(process.env.BIB_H ?? 0.61);           // placed height (its width then near the first bib's, so the tiles' side panels keep their size)
const SHINE = +(process.env.BIB_SHINE ?? 1.6);    // how strongly the picture's light and dark show
const LUM = process.env.BIB_LUM ?? '../../tripo/netball-bib-textured-2.lum.json';

export default {
  model: '../../tripo/netball-bib-textured-2.glb',
  lib: "export { buildGarment } from './garment.js';",
  async convert({ glb, lib, tools, debug }) {
    const { neighbours } = tools;
    const made = lib.buildGarment('singlet', { detail: true });
    made.geometry.computeBoundingBox();
    const box = made.geometry.boundingBox, { maxY } = made.frame, outline = made.outline;
    const log = [];
    // ---- Weld the points the file splits for its picture (same place).
    const n0 = glb.pos.length / 3, key = new Map(), map = new Int32Array(n0), wp = [], wl = [], wc = [];
    const lum0 = fs.existsSync(LUM) ? JSON.parse(fs.readFileSync(LUM, 'utf8')) : null;
    for (let i = 0; i < n0; i++) {
      const k = [0, 1, 2].map((c) => Math.round(glb.pos[i * 3 + c] * 1e5)).join(',');
      let w = key.get(k);
      if (w == null) { w = wp.length / 3; key.set(k, w); wp.push(glb.pos[i * 3], glb.pos[i * 3 + 1], glb.pos[i * 3 + 2]); wl.push(0); wc.push(0); }
      map[i] = w; if (lum0) { wl[w] += lum0[i]; wc[w]++; }
    }
    let count = wp.length / 3;
    let tris = Array.from(glb.idx, (v) => map[v]);
    const lumMean = lum0 ? lum0.reduce((a, b) => a + b, 0) / lum0.length : 1;
    let lum = Float64Array.from({ length: count }, (_, w) => (lum0 && wc[w] ? wl[w] / wc[w] / lumMean : 1));
    log.push(`welded ${n0} -> ${count} points; picture brightness ${lum0 ? 'read' : 'MISSING'}`);
    // ---- Placed: height H, top on the made singlet's strap tops, centred left to right and front to back.
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < count * 3; i++) { lo[i % 3] = Math.min(lo[i % 3], wp[i]); hi[i % 3] = Math.max(hi[i % 3], wp[i]); }
    const scale = H / (hi[1] - lo[1]);
    const move = [-scale * (lo[0] + hi[0]) / 2, box.max.y - scale * hi[1], (box.min.z + box.max.z) / 2 - scale * (lo[2] + hi[2]) / 2];
    let pos = Float64Array.from(wp, (v, i) => v * scale + move[i % 3]);
    // Normals from the welded triangles (area-weighted).
    let nor = new Float64Array(count * 3);
    for (let t = 0; t < tris.length; t += 3) {
      const [a, b, c] = [tris[t], tris[t + 1], tris[t + 2]];
      const e1 = [0, 1, 2].map((k) => pos[b * 3 + k] - pos[a * 3 + k]), e2 = [0, 1, 2].map((k) => pos[c * 3 + k] - pos[a * 3 + k]);
      const nn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      for (const v of [a, b, c]) for (let k = 0; k < 3; k++) nor[v * 3 + k] += nn[k];
    }
    for (let i = 0; i < count; i++) { const l = Math.hypot(nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]) || 1; for (let k = 0; k < 3; k++) nor[i * 3 + k] /= l; }
    let nb = neighbours(count, tris);
    let part = new Int32Array(count);
    const P = (i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], N = (i) => [nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]];
    const dist = (a, b) => Math.hypot(pos[a * 3] - pos[b * 3], pos[a * 3 + 1] - pos[b * 3 + 1], pos[a * 3 + 2] - pos[b * 3 + 2]);
    const top = box.max.y, my = (i) => (pos[i * 3 + 1] - move[1]) / scale;   // model height 0..1
    log.push(`scale ${scale.toFixed(4)}, moved ${move.map((v) => v.toFixed(4)).join(', ')}`);

    // ---- Outer face, inner face, rim: the normal against the way out of the body (from its middle line; above the chest
    // from the middle of the chest, so the straps' tops face out).
    const core = top - 0.2, out = new Float64Array(count);
    for (let i = 0; i < count; i++) {
      const [x, y, z] = P(i), d = [x, Math.max(0, y - core), z - move[2] + move[2]], l = Math.hypot(...d) || 1;
      out[i] = (nor[i * 3] * d[0] + nor[i * 3 + 1] * d[1] + nor[i * 3 + 2] * d[2]) / l;
    }
    const zc = (box.min.z + box.max.z) / 2;
    for (let i = 0; i < count; i++) {
      const [x, y, z] = P(i), d = [x, Math.max(0, y - core), z - zc], l = Math.hypot(...d) || 1;
      out[i] = (nor[i * 3] * d[0] + nor[i * 3 + 1] * d[1] + nor[i * 3 + 2] * d[2]) / l;
    }
    // (Smoothed a little over the surface, so a dent in a panel is not read as its rim.)
    for (let it = 0; it < +(process.env.BIB_OSM ?? 3); it++) { const T = Float64Array.from(out); for (let i = 0; i < count; i++) { let s = out[i]; for (const j of nb[i]) s += out[j]; T[i] = s / (nb[i].length + 1); } out.set(T); }
    // kind: 0 outer, 3 inner, 9 rim
    const OT = +(process.env.BIB_OT ?? 0.2);
    let kind = Uint8Array.from(out, (o) => (o > OT ? 0 : o < -OT ? 3 : 9));
    const islands = (isIn, setTo, max) => {
      const seen = new Uint8Array(count);
      for (let s0 = 0; s0 < count; s0++) {
        if (seen[s0] || !isIn(s0)) continue;
        const g = [s0]; seen[s0] = 1;
        for (let k = 0; k < g.length; k++) for (const w of nb[g[k]]) if (!seen[w] && isIn(w)) { seen[w] = 1; g.push(w); }
        if (g.length < max) for (const v of g) setTo(v);
      }
    };
    // (Rim points between two outer points are outer; small islands take their surroundings'.)
    islands((i) => kind[i] === 3, (i) => { kind[i] = 9; }, 80);
    islands((i) => kind[i] === 0, (i) => { kind[i] = 9; }, 80);
    islands((i) => kind[i] === 9, (i) => { kind[i] = 0; }, +(process.env.BIB_RIMISL ?? 60));
    // The side ties: low at the sides, between the panels.
    let tie = Uint8Array.from({ length: count }, (_, i) => (my(i) < 0.16 && Math.abs(pos[i * 3]) / scale > 0.28 && (pos[i * 3 + 2] - move[2]) / scale < +(process.env.BIB_TZF ?? 0.132) && (pos[i * 3 + 2] - move[2]) / scale > +(process.env.BIB_TZB ?? -0.116) ? 1 : 0));
    // ---- Edges: outer points next to a rim or inner point (not on the ties).
    const edge = [];
    for (let i = 0; i < count; i++) if (kind[i] === 0 && !tie[i] && nb[i].some((j) => kind[j] !== 0)) edge.push(i);
    // The neck's edge: of the edge points high up, round the neck's middle seen from above (every 3 degrees), the innermost.
    let nzF = -Infinity, nzB = Infinity;
    for (let i = 0; i < count; i++) if (my(i) > 0.7 && Math.abs(pos[i * 3]) < 0.01) { nzF = Math.max(nzF, pos[i * 3 + 2]); nzB = Math.min(nzB, pos[i * 3 + 2]); }
    const ncz = (nzF + nzB) / 2;
    const hiEdge = edge.filter((i) => my(i) > 0.6);
    const ang = (i) => Math.round((Math.atan2(pos[i * 3 + 2] - ncz, pos[i * 3]) * 180) / Math.PI / 3), rad = (i) => Math.hypot(pos[i * 3], pos[i * 3 + 2] - ncz);
    const rmin = new Map();
    for (const i of hiEdge) rmin.set(ang(i), Math.min(rmin.get(ang(i)) ?? Infinity, rad(i)));
    const rs = [...rmin.values()].sort((a, b) => a - b), rMed = rs[Math.floor(rs.length / 2)];
    const neckE = hiEdge.filter((i) => rad(i) < rmin.get(ang(i)) + 0.012 && rmin.get(ang(i)) < rMed * 1.5);
    const neckSet = new Set(neckE);
    const crestPts = neckE.map(P);
    log.push(`neck: middle z ${ncz.toFixed(3)}, ${neckE.length} edge points, radius ~${rMed.toFixed(3)}; ${edge.length} edge points in all`);
    const geo = (seeds, limit, allow) => {
      const d = new Float64Array(count).fill(Infinity), q = [];
      for (const s of seeds) { d[s] = 0; q.push(s); }
      for (let k = 0; k < q.length; k++) { const v = q[k]; for (const w of nb[v]) { if (!allow(w)) continue; const nd = d[v] + dist(v, w); if (nd < d[w] && nd <= limit) { d[w] = nd; q.push(w); } } }
      return d;
    };
    const NECK_W = +(process.env.BIB_NECKW ?? 0.012), EDGE_W = +(process.env.BIB_EDGEW ?? 0.015), ROLL = +(process.env.BIB_ROLL ?? 0.005);
    const gN0 = geo(neckE, 0.05, () => true), gE0 = geo(edge.filter((i) => !neckSet.has(i)), 0.05, (w) => !tie[w]);
    // (Straight band edges: each edge line's points smoothed (the mean of its points within SMR), the band measured in 3D
    // from those, only where the surface reaches them (no jump to a layer behind).)
    const SMR = +(process.env.BIB_SMR ?? 0.02);
    const cloud = (list) => {
      const G = 0.02, grid = new Map(), k3 = (a, b, c) => `${a},${b},${c}`;
      const add = (g, p, v) => { const k = k3(...p.map((x) => Math.floor(x / G))); (g.get(k) ?? g.set(k, []).get(k)).push(v); };
      for (const i of list) add(grid, P(i), P(i));
      const near = (g, q, r) => { const out = [], c = q.map((x) => Math.floor(x / G)), n = Math.ceil(r / G); for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) for (let d = -n; d <= n; d++) for (const p of g.get(k3(c[0] + a, c[1] + b, c[2] + d)) ?? []) if (Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) <= r) out.push(p); return out; };
      const sm = list.map((i) => { const ps = near(grid, P(i), SMR); return [0, 1, 2].map((c) => ps.reduce((a, p) => a + p[c], 0) / ps.length); });
      const g2 = new Map(); for (const p of sm) add(g2, p, p);
      return (q, reach) => { let d = Infinity; for (const p of near(g2, q, reach)) d = Math.min(d, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])); return d; };
    };
    // (FIXER13 9 Dec: the neck's line as one smooth, dense ring: the mean of its edge points per 3 degrees round the neck's
    // middle, in order, smoothed, a point every 1.5 mm; the band's edge measured from it is then straight, no notches.)
    const ringOf = () => {
      const bins = new Map();
      for (const i of neckE) { const a = ang(i), q = bins.get(a) ?? bins.set(a, [0, 0, 0, 0]).get(a); const p = P(i); q[0] += p[0]; q[1] += p[1]; q[2] += p[2]; q[3]++; }
      let ring = [...bins.entries()].sort((x, y) => x[0] - y[0]).map(([, q]) => [q[0] / q[3], q[1] / q[3], q[2] / q[3]]);
      for (let it = 0; it < 3; it++) ring = ring.map((_, k) => [0, 1, 2].map((c) => (ring[(k - 1 + ring.length) % ring.length][c] + 2 * ring[k][c] + ring[(k + 1) % ring.length][c]) / 4));
      const dense = [];
      for (let k = 0; k < ring.length; k++) {
        const p = ring[k], q = ring[(k + 1) % ring.length], L = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]), m = Math.max(1, Math.ceil(L / 0.0015));
        if (L > 0.06) continue;   // (no jump across a gap wider than 6 cm)
        for (let j = 0; j < m; j++) dense.push([0, 1, 2].map((c) => p[c] + ((q[c] - p[c]) * j) / m));
      }
      const G = 0.02, grid = new Map(), k3 = (x, y, z) => `${x},${y},${z}`;
      for (const p of dense) { const k = k3(...p.map((x) => Math.floor(x / G))); (grid.get(k) ?? grid.set(k, []).get(k)).push(p); }
      return (q, r) => { let d = Infinity; const c = q.map((x) => Math.floor(x / G)), n = Math.ceil(r / G); for (let x = -n; x <= n; x++) for (let y = -n; y <= n; y++) for (let z = -n; z <= n; z++) for (const p of grid.get(k3(c[0] + x, c[1] + y, c[2] + z)) ?? []) d = Math.min(d, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])); return d <= r ? d : Infinity; };
    };
    // (FIXER15 10 Dec: every opening's line is the cloth's own fold there (its crest: the panel's furthest reach into the
    // opening, seen through the opening), in order along the opening, smoothed, a point every 1.5 mm. Each binding is then
    // measured from its own fold: on the outside its width, on the inside a narrow turn-in, the fold itself always binding.
    // So the band does not follow the outer/inner/rim guess (noisy at the side openings) and its edges are straight.)
    const IN_W = +(process.env.BIB_INW ?? 0.015);   // (FIXER17e 10 Dec: as wide as on the outside, 1.5 cm: the binding a whole, even band seen from either side (it was 8 mm: thin and patchy at the straps' outer edges))
    const tieTop = move[1] + 0.16 * scale;
    const crestBins = (cands, key, radius, bin, keep, across = null) => {
      const pick = (score) => {
        const bins = new Map();
        for (const i of cands) { const k = Math.round(key(i) / bin), r = score(i, k), q = bins.get(k); if (!q || r < q.r) bins.set(k, { r }); }
        const pts = new Map();
        for (const i of cands) { const k = Math.round(key(i) / bin), q = bins.get(k); if (score(i, k) <= q.r + 0.0015) { const s = pts.get(k) ?? pts.set(k, [0, 0, 0, 0]).get(k); const p = P(i); s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++; } }
        return new Map([...pts.entries()].map(([k, s]) => [k, [s[0] / s[3], s[1] / s[3], s[2] / s[3]]]));
      };
      let pts = pick((i) => radius(i));
      // (FIXER15 10 Dec, bib -619 left faults: a side opening seen from the side has, at some heights, more than one layer
      // at the innermost: the binding's curled lip, and over the strap's top the strap's neck side. The line then jumped
      // between them (a white spike in the turn-in mid-height; a gap at the strap top's corner where the binding stopped:
      // the cloth showed in it). So each bin's innermost is taken near the line's own way across there (the middle of
      // its neighbours' places across, 3 bins each way): out of the way across costs one and a half times as much as further in.)
      if (across) {
        const ks = [...pts.keys()], at = (k) => across(pts.get(k));
        const mid = new Map(ks.map((k) => { const v = ks.filter((j) => j !== k && Math.abs(j - k) <= 3).map(at).sort((a, b) => a - b); return [k, v.length ? v[(v.length - 1) >> 1] * 0.5 + v[v.length >> 1] * 0.5 : at(k)]; }));
        const XW = +(process.env.BIB_XW ?? 1.5);
        const XO = +(process.env.BIB_XO ?? 0.3);   // (and over a strap's top, where every place across is as far in, the outermost: its own edge)
        pts = pick((i, k) => radius(i) - XO * Math.abs(across(P(i))) + XW * Math.abs(across(P(i)) - (mid.get(k) ?? across(P(i)))));
      }
      return [...pts.entries()].sort((x, y) => x[0] - y[0]).map(([k, p]) => ({ k, p })).filter((e) => keep(e.p));
    };
    // (Split where the line jumps (a gap: the ties), each piece smoothed with its ends held, then dense.)
    const linesOf = (seq, closed, gap = +(process.env.BIB_GAP ?? 0.05), its = +(process.env.BIB_LSM ?? 4)) => {
      const pieces = [];
      let cur = [];
      for (const e of seq) { if (cur.length && Math.hypot(...[0, 1, 2].map((c) => e.p[c] - cur.at(-1)[c])) > gap) { pieces.push(cur); cur = []; } cur.push(e.p); }
      if (cur.length) pieces.push(cur);
      if (closed && pieces.length > 1 && Math.hypot(...[0, 1, 2].map((c) => pieces[0][0][c] - pieces.at(-1).at(-1)[c])) <= gap) pieces[0] = [...pieces.pop(), ...pieces[0]];
      const ring = closed && pieces.length === 1;
      const dense = [];
      for (let L of pieces) {
        if (L.length < 3) continue;
        for (let it = 0; it < its; it++) L = L.map((p, k) => (!ring && (k === 0 || k === L.length - 1) ? p : [0, 1, 2].map((c) => (L[(k - 1 + L.length) % L.length][c] + 2 * p[c] + L[(k + 1) % L.length][c]) / 4)));
        for (let k = 0; k < L.length - (ring ? 0 : 1); k++) {
          const p = L[k], q = L[(k + 1) % L.length], len = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]), m = Math.max(1, Math.ceil(len / 0.0015));
          for (let j = 0; j < m; j++) dense.push([0, 1, 2].map((c) => p[c] + ((q[c] - p[c]) * j) / m));
        }
        if (!ring) dense.push(L.at(-1));
      }
      return dense;
    };
    const lookup = (dense) => {
      const G = 0.02, grid = new Map(), k3 = (x, y, z) => `${x},${y},${z}`;
      for (const p of dense) { const k = k3(...p.map((x) => Math.floor(x / G))); (grid.get(k) ?? grid.set(k, []).get(k)).push(p); }
      return (q, r) => { let d = Infinity; const c = q.map((x) => Math.floor(x / G)), n = Math.ceil(r / G); for (let x = -n; x <= n; x++) for (let y = -n; y <= n; y++) for (let z = -n; z <= n; z++) for (const p of grid.get(k3(c[0] + x, c[1] + y, c[2] + z)) ?? []) d = Math.min(d, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])); return d <= r ? d : Infinity; };
    };
    // (Only points near the openings' edges count: within 2.5 cm over the surface of the outer face's edge points.)
    const NEAR = +(process.env.BIB_NEAR ?? 0.025), gNear = geo(edge, NEAR, (w) => !tie[w]);
    const all = [...Array(count).keys()].filter((i) => !tie[i] && gNear[i] <= NEAR);
    // The neck: seen from above round its middle (every 3 degrees), the innermost of the high points.
    const neckLine = linesOf(crestBins(all.filter((i) => my(i) > +(process.env.BIB_NMY ?? 0.8)), (i) => (Math.atan2(pos[i * 3 + 2] - ncz, pos[i * 3]) * 180) / Math.PI, rad, 3, (p) => Math.hypot(p[0], p[2] - ncz) < rMed * 1.5), true);
    // Each side opening: seen from the side round its middle, the innermost; not down at the ties.
    const sideLines = [1, -1].map((sg) => {
      const yc = +(process.env.BIB_SYC ?? 0.46), zc = ncz + +(process.env.BIB_SZC ?? 0.02);
      return linesOf(crestBins(all.filter((i) => sg * pos[i * 3] > 0.06), (i) => (Math.atan2(pos[i * 3 + 2] - zc, pos[i * 3 + 1] - yc) * 180) / Math.PI, (i) => Math.hypot(pos[i * 3 + 1] - yc, pos[i * 3 + 2] - zc), 3, (p) => p[1] > tieTop + +(process.env.BIB_TIEM ?? 0.004), process.env.BIB_NOACROSS ? null : (p) => p[0]), false);
    });
    // The hem: seen round the body (every 2 degrees), the lowest; not at the ties.
    const HK = +(process.env.BIB_HK ?? 1);   // (the hem's fold: the lowest and outermost: low first, out as much)
    const hemSeq = crestBins(all.filter((i) => my(i) < 0.3), (i) => (Math.atan2(pos[i * 3], pos[i * 3 + 2] - ncz) * 180) / Math.PI, (i) => pos[i * 3 + 1] - HK * Math.hypot(pos[i * 3], pos[i * 3 + 2] - ncz), 2, (p) => p[1] < tieTop - 0.02);
    let hemLine = linesOf(hemSeq, true);
    // (FIXER15: the panels' side edges go on down beside the ties to the hem: each side line's ends carried on straight (the
    // way its last 4 cm run) down to the hem; a tie is then only the strip between the two panels' edges, not the panels'
    // corners beside it.)
    const hemY = move[1] - 0.005;
    const ext = (L, atEnd) => {
      const e = atEnd ? L.at(-1) : L[0], st = atEnd ? -1 : 1;
      let k = atEnd ? L.length - 1 : 0, run = 0;
      while (run < 0.04 && k + st >= 0 && k + st < L.length) { run += Math.hypot(...[0, 1, 2].map((c) => L[k + st][c] - L[k][c])); k += st; }
      let d = [0, 1, 2].map((c) => e[c] - L[k][c]); const l = Math.hypot(...d) || 1; d = d.map((v) => v / l);
      const out = [];
      if (d[1] > -0.5) return out;   // (only an edge running down)
      for (let t = 0.0015; e[1] + d[1] * t > hemY; t += 0.0015) out.push([0, 1, 2].map((c) => e[c] + d[c] * t));
      return out;
    };
    const sideFull = sideLines.map((L) => { const b = ext(L, false), f = ext(L, true); return { b: [L[0], ...b], f: [L.at(-1), ...f], all: [...[...b].reverse(), ...L, ...f] }; });
    const zAt = (L, y) => { let best = L[0], bd = Infinity; for (const p of L) { const d = Math.abs(p[1] - y); if (d < bd) { bd = d; best = p; } } return best[2]; };
    const tieOld = tie;
    tie = Uint8Array.from(tieOld, (t, i) => { if (!t) return 0; const S = sideFull[pos[i * 3] > 0 ? 0 : 1], z = pos[i * 3 + 2], y = pos[i * 3 + 1]; return z > zAt(S.b, y) && z < zAt(S.f, y) ? 1 : 0; });
    if (!process.env.BIB_OLDHEM) {   // (the hem again, now with the panels' corners beside the ties)
      const allN = [...Array(count).keys()].filter((i) => !tie[i] && gNear[i] <= NEAR && my(i) < 0.3);
      hemLine = linesOf(crestBins(allN, (i) => (Math.atan2(pos[i * 3], pos[i * 3 + 2] - ncz) * 180) / Math.PI, (i) => pos[i * 3 + 1] - HK * Math.hypot(pos[i * 3], pos[i * 3 + 2] - ncz), 2, (p) => p[1] < tieTop - 0.02), true);
    }
    const sTie = (i) => { const S = sideFull[pos[i * 3] > 0 ? 0 : 1], y = pos[i * 3 + 1], z = pos[i * 3 + 2]; return Math.min(z - zAt(S.b, y), zAt(S.f, y) - z); };
    log.push(`ties (FIXER15): ${tieOld.reduce((a, b) => a + b, 0)} -> ${tie.reduce((a, b) => a + b, 0)} points (the strip between the panels' edges); side lines carried down ${sideFull.map((S) => `${S.b.length - 1}/${S.f.length - 1}`).join(', ')}`);
    const toN = lookup(neckLine), toE = lookup([...sideFull.flatMap((S) => S.all), ...hemLine]);
    log.push(`lines (FIXER15): neck ${neckLine.length}, sides ${sideLines.map((l) => l.length).join('/')}, hem ${hemLine.length} points`);
    const seedsOf = (dense) => { const t = lookup(dense); return all.filter((i) => t(P(i), 0.006) < 0.006); };
    const gN1 = geo(seedsOf(neckLine), 0.05, (w) => !tie[w]), gE1 = geo(seedsOf([...sideFull.flatMap((S) => S.all), ...hemLine]), 0.05, (w) => !tie[w]);
    const gN = Float64Array.from({ length: count }, (_, i) => (gN1[i] < 0.045 ? toN(P(i), 0.04) : Infinity));
    const gE = Float64Array.from({ length: count }, (_, i) => (gE1[i] < 0.045 ? toE(P(i), 0.04) : Infinity));
    // (Beside a tie the panel's edge, carried down, is measured seen from the side (height and depth only): the panel bends
    // round there, so in 3D its points stand off the straight line carried on.)
    const d2 = (L, y, z) => { let d = Infinity; for (let k = 0; k + 1 < L.length; k++) { const a = L[k], b = L[k + 1], ey = b[1] - a[1], ez = b[2] - a[2], l2 = ey * ey + ez * ez || 1e-12, t = Math.max(0, Math.min(1, ((y - a[1]) * ey + (z - a[2]) * ez) / l2)); d = Math.min(d, Math.hypot(y - a[1] - t * ey, z - a[2] - t * ez)); } return d; };
    for (let i = 0; i < count; i++) {
      if (tie[i] || !tieOld[i] && !(Math.abs(pos[i * 3]) > 0.15 && pos[i * 3 + 1] < tieTop + 0.02)) continue;
      const S = sideFull[pos[i * 3] > 0 ? 0 : 1], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      for (const L of [S.b, S.f]) if (L.length > 1 && y < L[0][1] + 0.005) gE[i] = Math.min(gE[i], d2(L, y, z));
    }
    // (FIXER15: outside or inside by the surface itself: from the points that clearly face out, over the cloth, never across
    // an opening's fold (within BAR of its line) nor over a tie; what that reaches is the outside, the rest the inside. So a
    // fold or twist of the cloth near an opening (where the facing is unclear) takes the side it belongs to.)
    const BAR = +(process.env.BIB_BAR ?? 0.008), OBAR = +(process.env.BIB_OBAR ?? 0.25);
    const side = new Int8Array(count).fill(-1);   // 1 outside, 0 inside, -1 on a fold / tie
    {
      const bar = (i) => tie[i] || tieOld[i] || gN[i] <= BAR || gE[i] <= BAR || Math.abs(out[i]) < OBAR;
      const q = [];
      for (let i = 0; i < count; i++) if (!bar(i) && out[i] > 0.5) { side[i] = 1; q.push(i); }
      for (let k = 0; k < q.length; k++) for (const w of nb[q[k]]) if (side[w] === -1 && !bar(w)) { side[w] = 1; q.push(w); }
      let nIn = 0, nOut = q.length, bad = 0;
      for (let i = 0; i < count; i++) if (side[i] === -1 && !bar(i)) { side[i] = 0; nIn++; if (out[i] > 0.5) bad++; }
      // (The fold's own points: each takes the side of whichever is nearer over the surface, the outside or the inside, so
      // they meet on the fold. Ties stay on the fold side (-1).)
      if (!process.env.BIB_NOGROW) {
        const dd = new Float64Array(count).fill(Infinity), lab = Int8Array.from(side), heap = [];
        const push = (d, v) => { heap.push([d, v]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
        const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
        for (let i = 0; i < count; i++) if (side[i] >= 0) { dd[i] = 0; push(0, i); }
        while (heap.length) { const [d, v] = pop(); if (d > dd[v]) continue; for (const w of nb[v]) { if (tie[w] || tieOld[w]) continue; const nd = d + dist(v, w); if (nd < dd[w]) { dd[w] = nd; lab[w] = lab[v]; push(nd, w); } } }
        for (let i = 0; i < count; i++) if (side[i] === -1 && !tie[i] && !tieOld[i] && lab[i] >= 0) side[i] = lab[i];
      }
      log.push(`sides (FIXER15): ${nOut} outside, ${nIn} inside (${bad} of them facing out)`);
    }
    // (FIXER15 10 Dec, bib -619 left faults: where a side opening's rim runs straight in towards the middle it is seen from
    // the side (the strap tops' corners, front and back), the line cut the corner: there the cloth's own fold, where the
    // outside meets the inside, lay up to 2 cm off it, beyond the binding, and the outside's cloth showed on the rim (a dark
    // piece in the Training bibs' light binding). So there the fold itself is the line: its points that are off the line
    // (each the middle of those within 1 cm), and the line's own points beside them that no fold point is near left out.)
    if (!process.env.BIB_NOFOLD) {
      const FT = +(process.env.BIB_FT ?? 0.009);
      const fold = [];
      for (let i = 0; i < count; i++) if (side[i] === 1 && !tie[i] && !tieOld[i] && gN[i] > 0.03 && gE[i] < 0.045 && pos[i * 3 + 1] > tieTop && nb[i].some((w) => side[w] === 0)) fold.push(i);
      const miss = fold.filter((i) => gE[i] > FT);
      if (miss.length) {
        const mp = miss.map((i) => { const ps = miss.filter((j) => dist(i, j) <= 0.01).map(P); return [0, 1, 2].map((c) => ps.reduce((a, p) => a + p[c], 0) / ps.length); });
        const near = (q, L, r) => L.some((p) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) <= r);
        const fp = fold.map(P), lines0 = [...sideFull.flatMap((S) => S.all), ...hemLine];
        const kept = lines0.filter((q) => !(near(q, mp, 0.03) && !near(q, fp, FT)));
        const toE2 = lookup([...kept, ...mp]);
        let moved = 0;
        for (let i = 0; i < count; i++) if (pos[i * 3 + 1] > tieTop + 0.03 && near(P(i), mp, 0.03)) { const v = toE2(P(i), 0.04); if (v !== gE[i]) { gE[i] = v; moved++; } }
        log.push(`fold (FIXER15): ${miss.length} of ${fold.length} fold points off the line (> ${FT * 1000} mm); ${lines0.length - kept.length} line points left out; ${moved} points measured again`);
      }
    }
    const useSide = !process.env.BIB_NOSIDE;
    let band = new Uint8Array(count);
    const inner = (i) => (useSide && side[i] >= 0 ? side[i] === 0 : kind[i] === 3 || (kind[i] === 9 && out[i] < +(process.env.BIB_RIMO ?? 0)));   // (the rim's inner half: the turn-in)
    const NW = (i) => (inner(i) ? IN_W : NECK_W), EW = (i) => (inner(i) ? IN_W : EDGE_W);
    for (let i = 0; i < count; i++) {
      if (tie[i]) { band[i] = kind[i] === 9 ? 3 : 4; continue; }   // (the ties' rim inside, as before)
      if (gN[i] <= NW(i) && gN[i] <= gE[i]) band[i] = 1;
      else if (gE[i] <= EW(i)) band[i] = 2;
      else band[i] = useSide && side[i] >= 0 ? (side[i] === 1 ? 0 : 3) : kind[i] === 0 ? 0 : 3;
    }
    if (debug) fs.writeFileSync(`${debug}/bib-lines.json`, JSON.stringify({ neckLine, sideLines: sideFull.map((S) => S.all), hemLine, tie: Array.from(tie) }));
    for (const b of [1, 2]) islands((i) => band[i] === b, (i) => { band[i] = kind[i] === 0 ? 0 : 3; }, 25);
    // (The bindings' turn-in on the inside: laid flat round the body as the inside is, not squeezed into the outside's flat.)
    let turn = Uint8Array.from(band, (b, i) => ((b === 1 || b === 2) && inner(i) && !process.env.BIB_NOTURN ? 1 : 0));
    const covered = new Uint8Array(count);
    // ---- Front or back half: by the side of the body (z), over the straps' tops by the normal.
    let back = new Uint8Array(count);
    for (let i = 0; i < count; i++) back[i] = pos[i * 3 + 1] > top - 0.08 ? (nor[i * 3 + 2] < 0 ? 1 : 0) : (pos[i * 3 + 2] < ncz ? 1 : 0);
    // ---- Clean binding edges: every triangle with cloth and one binding at its corners is cut where that binding ends
    // (its distance from the neck's or the edge's line equal to its width, straight between the corners), so the
    // binding's edge is a smooth line, not the triangles' steps. The model's surface is kept exactly: the new points are on
    // its triangles' own edges. (They are the binding's: tripomesh.js prints a triangle with any cloth corner as cloth.)
    {
      const val = (i, b) => Math.min(1, b === 1 ? gN[i] - NECK_W : gE[i] - EDGE_W), valIn = (i, b) => Math.min(1, (b === 1 ? gN[i] : gE[i]) - IN_W);
      const NP = Array.from(pos), NN = Array.from(nor), NPart = Array.from(part), NBand = Array.from(band), NBack = Array.from(back), NLum = Array.from(lum), NKind = Array.from(kind), NTurn = Array.from(turn);
      const cache = new Map(), out = [];
      const vc = new Map(), V = (i, b, o) => { const k = i * 8 + b + (o ? 4 : 0); if (!vc.has(k)) vc.set(k, (o ? valIn : val)(i, b)); return vc.get(k); };
      const cross = (a, b, bb, o) => {
        // (a: a cloth corner, b: a binding corner.)
        const key = (a < b ? `${a},${b}` : `${b},${a}`) + (o ? 'i' : '');
        if (cache.has(key)) return cache.get(key);
        // (FIXER15 10 Dec: against the inside, a binding corner on the outside ends at its own width there (1.5 or 1.2 cm, as
        // its band was given), not the turn-in's 8 mm: else no place on the edge between them and the cut fell in its
        // middle, a tooth.)
        const va = V(a, bb, o), vb = o && !process.env.BIB_OLDCUT && !inner(b) ? V(b, bb, false) : V(b, bb, o);
        const t = va > 0 && vb <= 0 ? Math.min(+(process.env.BIB_TCL1 ?? 0.98), Math.max(+(process.env.BIB_TCL0 ?? 0.02), va / (va - vb))) : 0.5;
        const i = NP.length / 3;
        for (let k = 0; k < 3; k++) NP.push(pos[a * 3 + k] + (pos[b * 3 + k] - pos[a * 3 + k]) * t);
        const n = [0, 1, 2].map((k) => nor[a * 3 + k] + (nor[b * 3 + k] - nor[a * 3 + k]) * t), nl = Math.hypot(...n) || 1;
        NN.push(...n.map((v) => v / nl));
        NPart.push(part[a]); NBand.push(bb); NBack.push(back[b]); NLum.push(lum[a] + (lum[b] - lum[a]) * t); NKind.push(o ? 3 : 0); NTurn.push(o && !process.env.BIB_NOTURN ? 1 : 0);
        cache.set(key, i);
        return i;
      };
      let cut = 0;
      for (let t = 0; t < tris.length; t += 3) {
        const c = [tris[t], tris[t + 1], tris[t + 2]], bs = c.map((v) => band[v]);
        // (FIXER15: a tie against a panel (cloth or its binding): cut straight on the strip's edge, the panel's edge carried down.)
        const oth = new Set(bs.filter((b) => b !== 4));
        if (bs.includes(4) && oth.size === 1 && !oth.has(3) && !process.env.BIB_NOTIECUT) {
          const ob = [...oth][0], sv = c.map(sTie), inT = bs.map((b) => b === 4);
          const tPoly = [], pPoly = [];
          for (let k = 0; k < 3; k++) {
            const a = c[k], b = c[(k + 1) % 3];
            (inT[k] ? tPoly : pPoly).push(a);
            if (inT[k] !== inT[(k + 1) % 3]) {
              const key = (a < b ? `${a},${b}` : `${b},${a}`) + 't';
              // (Two points in the one place: the tie's and the panel's, so each side's triangles are wholly its own.)
              let q = cache.get(key);
              if (q == null) {
                const sa = sv[k], sb = sv[(k + 1) % 3], tt = (sa > 0) !== (sb > 0) ? Math.min(0.98, Math.max(0.02, sa / (sa - sb))) : 0.5;
                q = NP.length / 3;
                const n = [0, 1, 2].map((j) => nor[a * 3 + j] + (nor[b * 3 + j] - nor[a * 3 + j]) * tt), nl = Math.hypot(...n) || 1;
                for (const bnd of [4, ob]) {
                  for (let j = 0; j < 3; j++) NP.push(pos[a * 3 + j] + (pos[b * 3 + j] - pos[a * 3 + j]) * tt);
                  NN.push(...n.map((v) => v / nl)); NPart.push(part[a]); NBand.push(bnd); NBack.push(back[inT[k] ? b : a]); NLum.push(lum[a] + (lum[b] - lum[a]) * tt); NKind.push(0); NTurn.push(0);
                }
                cache.set(key, q);
              }
              tPoly.push(q); pPoly.push(q + 1);
            }
          }
          for (const poly of [tPoly, pPoly]) for (let k = 1; k + 1 < poly.length; k++) out.push(poly[0], poly[k], poly[k + 1]);
          cut++;
          continue;
        }
        const bset = new Set(bs.filter((b) => b === 1 || b === 2));
        const o = bs.includes(3) && !bs.includes(0);   // (FIXER15: a binding against the inside cut straight too)
        if (bset.size !== 1 || !(bs.includes(0) || o) || bs.some((b) => b === 4 || (b === 3 && !o)) || c.some((v) => part[v] !== 0)) { out.push(...c); continue; }
        const bb = [...bset][0], other = o ? 3 : 0;
        // Walk round the triangle: cloth corners and binding corners, a new point on each edge between the two.
        const clothPoly = [], bandPoly = [];
        for (let k = 0; k < 3; k++) {
          const a = c[k], b = c[(k + 1) % 3], ca = bs[k] === other, cb = bs[(k + 1) % 3] === other;
          (ca ? clothPoly : bandPoly).push(a);
          if (ca !== cb) { const q = ca ? cross(a, b, bb, o) : cross(b, a, bb, o); clothPoly.push(q); bandPoly.push(q); }
        }
        for (const poly of [clothPoly, bandPoly]) for (let k = 1; k + 1 < poly.length; k++) out.push(poly[0], poly[k], poly[k + 1]);
        cut++;
      }
      pos = Float64Array.from(NP); nor = Float64Array.from(NN); part = Int32Array.from(NPart); band = Uint8Array.from(NBand); back = Uint8Array.from(NBack); lum = Float64Array.from(NLum); kind = Uint8Array.from(NKind); turn = Uint8Array.from(NTurn);
      tris = out; count = pos.length / 3; nb = neighbours(count, tris);
      log.push(`binding edges: ${cut} triangles cut, ${cache.size} points added (${count} in all)`);
    }

    // (Outer faces: the side of their own panel, not just of z: a panel's outer face is one piece.)
    const bc = [0, 0, 0, 0, 0];
    for (let i = 0; i < count; i++) bc[band[i]]++;
    log.push(`bands: printed ${bc[0]}, neck ${bc[1]}, edges ${bc[2]}, inside ${bc[3]}, ties ${bc[4]}`);
    let tiesN = bc[4];
    void tiesN;
    // squares; each edge's flat step = its 3D step in the surface's own frame there (across: level round the body;
    // along: up the surface).
    const flatOf = (sideBack) => {
      const use = new Uint8Array(count);
      for (let i = 0; i < count; i++) use[i] = band[i] !== 3 && band[i] !== 4 && !turn[i] && back[i] === sideBack ? 1 : 0;
      const edges = [];
      for (let i = 0; i < count; i++) if (use[i]) for (const j of nb[i]) if (j > i && use[j]) edges.push([i, j]);
      const tgt = edges.map(([a, b]) => {
        let n = [nor[a * 3] + nor[b * 3], nor[a * 3 + 1] + nor[b * 3 + 1], nor[a * 3 + 2] + nor[b * 3 + 2]];
        const nl = Math.hypot(...n) || 1;
        n = n.map((v) => v / nl);
        let u = sideBack ? [-n[2], 0, n[0]] : [n[2], 0, -n[0]];
        const ul = Math.hypot(...u);
        const w = Math.min(1, ul / 0.4);
        u = ul ? [(u[0] / ul) * w + (1 - w), 0, (u[2] / ul) * w] : [1, 0, 0];
        const ud = u[0] * n[0] + u[1] * n[1] + u[2] * n[2];
        u = u.map((v, k) => v - ud * n[k]);
        const l2 = Math.hypot(...u) || 1;
        u = u.map((v) => v / l2);
        const v = sideBack ? [u[1] * n[2] - u[2] * n[1], u[2] * n[0] - u[0] * n[2], u[0] * n[1] - u[1] * n[0]] : [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
        const e = [pos[b * 3] - pos[a * 3], pos[b * 3 + 1] - pos[a * 3 + 1], pos[b * 3 + 2] - pos[a * 3 + 2]];
        return [e[0] * u[0] + e[1] * u[1] + e[2] * u[2], e[0] * v[0] + e[1] * v[1] + e[2] * v[2]];
      });
      // Weakly held where they are seen from the front (each part anchored), then the least squares.
      const F = new Float64Array(count * 2);
      for (let i = 0; i < count; i++) { F[i * 2] = pos[i * 3]; F[i * 2 + 1] = pos[i * 3 + 1]; }
      for (let c = 0; c < 2; c++) {
        const b = new Float64Array(count), diag = new Float64Array(count).fill(1e-6);
        edges.forEach(([a, q], k) => { const t = tgt[k][c]; b[a] -= t; b[q] += t; diag[a] += 1; diag[q] += 1; });
        for (let i = 0; i < count; i++) b[i] += 1e-6 * F[i * 2 + c];
        const apply = (x, y) => { for (let i = 0; i < count; i++) y[i] = diag[i] * x[i]; for (const [a, q] of edges) { y[a] -= x[q]; y[q] -= x[a]; } };
        const x = new Float64Array(count);
        for (let i = 0; i < count; i++) x[i] = F[i * 2 + c];
        const r = new Float64Array(count), z = new Float64Array(count), pv = new Float64Array(count), Ap = new Float64Array(count);
        apply(x, Ap);
        for (let i = 0; i < count; i++) { r[i] = b[i] - Ap[i]; z[i] = r[i] / diag[i]; pv[i] = z[i]; }
        let rz = 0;
        for (let i = 0; i < count; i++) rz += r[i] * z[i];
        for (let it = 0; it < 4000 && rz > 1e-22; it++) {
          apply(pv, Ap);
          let pAp = 0;
          for (let i = 0; i < count; i++) pAp += pv[i] * Ap[i];
          const al = rz / pAp;
          for (let i = 0; i < count; i++) { x[i] += al * pv[i]; r[i] -= al * Ap[i]; z[i] = r[i] / diag[i]; }
          let rz2 = 0;
          for (let i = 0; i < count; i++) rz2 += r[i] * z[i];
          const be = rz2 / rz;
          rz = rz2;
          for (let i = 0; i < count; i++) pv[i] = z[i] + be * pv[i];
        }
        for (let i = 0; i < count; i++) if (use[i]) F[i * 2 + c] = x[i];
      }
      return { F, use };
    };
    const front = flatOf(0), backF = flatOf(1);
    const F = new Float64Array(count * 2);
    const TOPF = maxY - 0.003;
    const memF = [], memY = [], memB = [];
    for (let i = 0; i < count; i++) { if (front.use[i]) memF.push(i); if (backF.use[i]) memB.push(i); }
    for (const [half, mem] of [[front, memF], [backF, memB]]) {
      let sx = 0, fy = -Infinity;
      for (const i of mem) { sx += half.F[i * 2] - pos[i * 3]; fy = Math.max(fy, half.F[i * 2 + 1]); }
      const dx = -sx / mem.length;
      for (const i of mem) { F[i * 2] = K * (half.F[i * 2] + dx); F[i * 2 + 1] = TOPF - K * (fy - half.F[i * 2 + 1]); }
    }
    // ---- Into the made singlet's outline (the painter prints inside it only): at each height on the pattern, points
    // past its side pulled in (the outer part of that row squeezed, its middle as it is), 5 mm inside.
    const sideX = (y) => {
      let x = 0;
      for (let i = 0; i < outline.length; i++) {
        const a = outline[i], b = outline[(i + 1) % outline.length];
        if ((a.y - y) * (b.y - y) <= 0 && a.y !== b.y) x = Math.max(x, Math.abs(a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y)));
      }
      return x;
    };
    const inPoly = (x, y) => { let c = false; for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) { const a = outline[i], b = outline[j]; if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) c = !c; } return c; };
    for (const members of [memF, [...memY, ...memB]]) {
      const ROW = 0.01, wide = new Map();
      for (const i of members) { const r = Math.round(F[i * 2 + 1] / ROW); wide.set(r, Math.max(wide.get(r) ?? 0, Math.abs(F[i * 2]))); }
      const rows = [...wide.keys()].sort((a, b) => a - b), r0 = rows[0], r1 = rows.at(-1);
      const W = [];
      for (let r = r0; r <= r1; r++) W.push(wide.get(r) ?? 0);
      // (Each row's widest, as the most of the rows within 2 cm.)
      const Ws = W.map((_, k) => Math.max(...W.slice(Math.max(0, k - 2), k + 3)));
      for (const i of members) {
        const y = F[i * 2 + 1], k = Math.max(0, Math.min(Ws.length - 1, Math.round(y / ROW) - r0));
        const wb = Ws[k], wo = sideX(Math.min(maxY - 0.005, Math.max(0.01, y))) - 0.005, c = Math.min(0.1, wo * 0.55);
        const ax = Math.abs(F[i * 2]);
        if (wb > wo && ax > c) F[i * 2] = Math.sign(F[i * 2]) * (c + ((ax - c) * (wo - c)) / (wb - c));
      }
    }
    let outside = 0, outsideBand = 0;
    for (let i = 0; i < count; i++) if (front.use[i] || backF.use[i]) { if (!inPoly(F[i * 2], F[i * 2 + 1])) { if (band[i]) outsideBand++; else outside++; } }
    log.push(`flat: front y ${Math.min(...memF.map((i) => F[i * 2 + 1])).toFixed(3)}..${Math.max(...memF.map((i) => F[i * 2 + 1])).toFixed(3)}, back panel y ${Math.min(...memB.map((i) => F[i * 2 + 1])).toFixed(3)}..${Math.max(...memB.map((i) => F[i * 2 + 1])).toFixed(3)}; outside the outline: ${outside} printed points, ${outsideBand} binding points`);
    // (The inside's points: where the outside nearest them is printed, so a stray corner shows nothing odd.)
    for (let i = 0; i < count; i++) if (!front.use[i] && !backF.use[i]) { const a = Math.atan2(pos[i * 3], Math.abs(pos[i * 3 + 2] - ncz)); F[i * 2] = 0.16 * a * K; F[i * 2 + 1] = Math.max(0.01, Math.min(TOPF, pos[i * 3 + 1])); }   // (round the body, even: no stretched cloth grain inside)

    // ---- Shade: even outside, darker inside, smoothed over a few cm; then the picture's own light and dark on it.
    let S = Float64Array.from({ length: count }, (_, i) => (band[i] === 3 ? 0.68 : 1));
    for (let it = 0; it < 12; it++) { const T = new Float64Array(count); for (let i = 0; i < count; i++) { let s = S[i]; for (const j of nb[i]) s += S[j]; T[i] = s / (nb[i].length + 1); } S = T; }
    for (let i = 0; i < count; i++) S[i] = Math.min(1.25, S[i] * Math.pow(lum[i], SHINE));
    // ---- Triangles across the halves: the corners on the other half get copies on the triangle's half.
    const OP = [...pos], ON = [...nor], OF = [...F], OB = [...back], OS = [...S], OBand = [...band], idx = [];
    const copies = new Map();
    for (let t = 0; t < tris.length; t += 3) {
      const tri = [tris[t], tris[t + 1], tris[t + 2]];
      const side = tri.filter((v) => back[v]).length >= 2 ? 1 : 0;
      for (let k = 0; k < 3; k++) {
        const v = tri[k];
        if (back[v] === side) continue;
        const key = `${v}:${side}`;
        if (!copies.has(key)) {
          copies.set(key, OP.length / 3);
          OP.push(...P(v)); ON.push(...N(v)); OF.push(F[v * 2], F[v * 2 + 1]); OB.push(side); OS.push(S[v]); OBand.push(band[v]);
        }
        tri[k] = copies.get(key);
      }
      idx.push(...tri);
    }
    log.push(`${copies.size} seam copies, ${OP.length / 3} points`);

    // ---- The neck rim for the viewer: the ring in order (front from the wearer's right to the left, then the back
    // from the left round to the right), every 1.5 cm.
    // (The opening's visible edge: of the crest's points round the middle (every 3 degrees), the outermost, so on the
    // panel's own edge in front, not on the inner layer behind it; smoothed; the V-neck is cut from it: NBBIB 2026-11-16.)
    const outer = new Map();
    for (const q of crestPts) {
      const a = Math.round((Math.atan2(q[2] - ncz, q[0]) * 180) / Math.PI / 3), r = Math.hypot(q[0], q[2] - ncz);
      if (!outer.has(a) || r > outer.get(a).r) outer.set(a, { r, q });
    }
    const edgeRing = [...outer.entries()].sort((a2, b2) => b2[0] - a2[0]).map(([, v]) => v.q);
    const sm = edgeRing.map((_, k) => [0, 1, 2].map((c) => (edgeRing[(k - 1 + edgeRing.length) % edgeRing.length][c] + 2 * edgeRing[k][c] + edgeRing[(k + 1) % edgeRing.length][c]) / 4));
    const neck = [];
    for (let k = 0, along = Infinity; k < sm.length; k++) {
      along += k ? Math.hypot(sm[k][0] - sm[k - 1][0], sm[k][1] - sm[k - 1][1], sm[k][2] - sm[k - 1][2]) : 0;
      if (along >= 0.015) { neck.push(sm[k].map((v) => +v.toFixed(5))); along = 0; }
    }
    log.push(`neck edge: ${neck.length} points, front at x 0: y ${Math.max(...neck.filter((p) => p[2] > ncz && Math.abs(p[0]) < 0.02).map((p) => p[1])).toFixed(3)}`);

    // (FIXER17e 10 Dec, user picture bib-shoulder-arrows-1210: the pattern's spikes ran into the armhole binding and over the
    // strap tops. Data `bibClear`: the print's edges against the armhole / side-opening bindings (above the ties) and against
    // the neck binding's strap sides (|x| > 8 cm), flat metres per half (F front, B back), each triangle's print taken as the
    // viewer takes it (tripomesh.js: its corners' modes, cloth first); the painter keeps the pattern r off them: texture.js.)
    const CLEAR = +(process.env.BIB_CLEAR ?? 0.015);
    const bibClear = (() => {
      const n = OP.length / 3; let topY = -Infinity;
      for (let i = 0; i < n; i++) topY = Math.max(topY, OP[i * 3 + 1]);
      const mode = (i) => (OBand[i] ? 1 + OBand[i] : OP[i * 3 + 1] > topY - 0.08 ? (Math.round(Math.max(-1, Math.min(1, ON[i * 3 + 2])) * 127) < 0 ? 1 : 0) : OB[i] & 1);
      const triMode = [];
      for (let t = 0; t < idx.length; t += 3) {
        const on = [0, 1, 2].map((k) => mode(idx[t + k]));
        if (on[0] === on[1] && on[1] === on[2]) { triMode.push(on[0]); continue; }
        const cnt = new Map(); on.forEach((m) => cnt.set(m, (cnt.get(m) ?? 0) + 1));
        const cloth = [...cnt].filter(([m]) => m < 2 || m === 4);
        triMode.push((cloth.length ? cloth : [...cnt]).sort((p, q) => q[1] - p[1] || q[0] - p[0])[0][0]);
      }
      const edges = new Map();
      for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) { const a = idx[t + k], b = idx[t + ((k + 1) % 3)], key = a < b ? `${a},${b}` : `${b},${a}`; (edges.get(key) ?? edges.set(key, []).get(key)).push(t / 3); }
      const out = { r: CLEAR, F: [], B: [] }, r4 = (v) => +v.toFixed(4);
      for (const [key, ts] of edges) {
        const pr = ts.filter((t) => triMode[t] < 2), bd = ts.filter((t) => triMode[t] === 2 || triMode[t] === 3);
        if (!pr.length || !bd.length) continue;
        const [a, b] = key.split(',').map(Number), which = triMode[bd[0]] - 1;
        const fa = [OF[a * 2], OF[a * 2 + 1]], fb = [OF[b * 2], OF[b * 2 + 1]];
        if (Math.hypot(fa[0] - fb[0], fa[1] - fb[1]) > 0.015) continue;
        if (which === 2 ? (OP[a * 3 + 1] + OP[b * 3 + 1]) / 2 <= 0.25 : Math.min(Math.abs(fa[0]), Math.abs(fb[0])) <= 0.08) continue;
        (triMode[pr[0]] ? out.B : out.F).push(r4(fa[0]), r4(fa[1]), r4(fb[0]), r4(fb[1]));
      }
      log.push(`clear of the bindings (bibClear): ${out.F.length / 4} front, ${out.B.length / 4} back edges, ${CLEAR * 100} cm`);
      return out;
    })();
    // (FIXER17h 11 Dec, QATEST -633: a few small pieces of cloth inside the side openings' bindings (band 0 islands touching
    // only binding: the model's own texture read as cloth in a few spots) drew dark notches of the cloth's colour in the
    // binding: they are binding (band 2). Points welded by position, so a point's copies stay together; bibClear as before.)
    {
      const key = (i) => `${Math.round(OP[i * 3] * 1e5)},${Math.round(OP[i * 3 + 1] * 1e5)},${Math.round(OP[i * 3 + 2] * 1e5)}`;
      const ids = new Map(), W = new Int32Array(OBand.length);
      for (let i = 0; i < OBand.length; i++) { const k = key(i); if (!ids.has(k)) ids.set(k, ids.size); W[i] = ids.get(k); }
      const nw = ids.size, wb = new Int16Array(nw).fill(-1), adj = Array.from({ length: nw }, () => new Set());
      for (let i = 0; i < OBand.length; i++) if (wb[W[i]] < 0) wb[W[i]] = OBand[i];
      for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) { const a = W[idx[t + k]], b = W[idx[t + ((k + 1) % 3)]]; if (a !== b) { adj[a].add(b); adj[b].add(a); } }
      const seen = new Uint8Array(nw), toBinding = new Uint8Array(nw); let fixed = 0;
      for (let s0 = 0; s0 < nw; s0++) {
        if (seen[s0] || wb[s0] !== 0) continue;
        const comp = [s0], nb = new Set(); seen[s0] = 1;
        for (let c = 0; c < comp.length; c++) for (const u of adj[comp[c]]) { if (wb[u] === 0) { if (!seen[u]) { seen[u] = 1; comp.push(u); } } else nb.add(wb[u]); }
        if (comp.length <= 100 && nb.size === 1 && nb.has(2)) { for (const v of comp) toBinding[v] = 1; fixed++; }
      }
      for (let i = 0; i < OBand.length; i++) if (toBinding[W[i]] && OBand[i] === 0) OBand[i] = 2;
      log.push(`cloth islands inside the bindings made binding: ${fixed}`);
    }
    const swatch = [[0.42, 0.7], [0.42, 0.6], [0.42, 0.5], [0.42, 0.4]];
    // (FIXER15 10 Dec: the viewer's own inside marks (data `inner`, tripomesh.js innerOf): the inside is its own plain group
    // (band 3) already; so no binding or cloth is marked (the facing rule marked the bindings' curled edges and turn-in at the
    // side openings in patches: white teeth in the binding). The ties keep the facing rule (their inner face plain).)
    const innerMark = Uint8Array.from(OBand, (b, i) => (b === 4 && (OB[i] ? ON[i * 3 + 2] > 0.5 : ON[i * 3 + 2] < -0.5) ? 1 : 0));
    if (debug) fs.writeFileSync(`${debug}/bib-debug.json`, JSON.stringify({ count, F: Array.from(F, (v) => +v.toFixed(4)), back: Array.from(back), band: Array.from(band), kind: Array.from(kind), pos: Array.from(pos, (v) => +v.toFixed(4)), idx: tris, S: Array.from(S, (v) => +v.toFixed(3)), outline: outline.map((p) => [+p.x.toFixed(4), +p.y.toFixed(4)]), neck }));
    return {
      data: {
        pos: Float32Array.from(OP), nor: Float32Array.from(ON), flat: Float64Array.from(OF), back: Uint8Array.from(OB), shade: Float64Array.from(OS), idx,
        extra: { inside: [3], bibClear, scale: +scale.toFixed(6), tilt: 0, form: 'made', swatchSpread: 0.05, areas: [null, 'bibEdge', null, 'bibTies'], narrowEdge: true, move: move.map((v) => +v.toFixed(6)), neck, swatch, band: Buffer.from(Uint8Array.from(OBand).buffer).toString('base64'), inner: Buffer.from(innerMark.buffer).toString('base64') },
      },
      report: log.join('\n'),
    };
  },
};
