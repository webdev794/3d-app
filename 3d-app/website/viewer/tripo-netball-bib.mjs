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
    const tie = Uint8Array.from({ length: count }, (_, i) => (my(i) < 0.16 && Math.abs(pos[i * 3]) / scale > 0.28 && (pos[i * 3 + 2] - move[2]) / scale < +(process.env.BIB_TZF ?? 0.132) && (pos[i * 3 + 2] - move[2]) / scale > +(process.env.BIB_TZB ?? -0.116) ? 1 : 0));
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
    const toN = ringOf(), toE = cloud(edge.filter((i) => !neckSet.has(i)));
    const gN = Float64Array.from({ length: count }, (_, i) => (gN0[i] < 0.045 ? toN(P(i), 0.04) : Infinity));
    const gE = Float64Array.from({ length: count }, (_, i) => (gE0[i] < 0.045 ? toE(P(i), 0.04) : Infinity));
    let band = new Uint8Array(count);
    for (let i = 0; i < count; i++) {
      if (tie[i]) { band[i] = 4; continue; }
      const w = kind[i] === 0 ? 0 : ROLL;   // outer: its width; rim and inner: the roll only
      const nW = kind[i] === 0 ? NECK_W : ROLL, eW = kind[i] === 0 ? EDGE_W : ROLL;
      if (gN[i] <= nW && gN[i] <= gE[i]) band[i] = 1;
      else if (gE[i] <= eW) band[i] = 2;
      else if (kind[i] !== 0) band[i] = kind[i] === 9 ? (gN[i] < gE[i] ? 1 : 2) : 3;
      void w;
    }
    // A rim point far from any edge (a fold) is inside.
    for (let i = 0; i < count; i++) if (kind[i] === 9 && Math.min(gN[i], gE[i]) > 0.02) band[i] = 3;
    for (const b of [1, 2]) islands((i) => band[i] === b, (i) => { band[i] = kind[i] === 0 ? 0 : 3; }, 25);
    const covered = new Uint8Array(count);
    // ---- Front or back half: by the side of the body (z), over the straps' tops by the normal.
    let back = new Uint8Array(count);
    for (let i = 0; i < count; i++) back[i] = pos[i * 3 + 1] > top - 0.08 ? (nor[i * 3 + 2] < 0 ? 1 : 0) : (pos[i * 3 + 2] < ncz ? 1 : 0);
    // ---- Clean binding edges: every triangle with cloth and one binding at its corners is cut where that binding ends
    // (its distance from the neck's or the edge's line equal to its width, straight between the corners), so the
    // binding's edge is a smooth line, not the triangles' steps. The model's surface is kept exactly: the new points are on
    // its triangles' own edges. (They are the binding's: tripomesh.js prints a triangle with any cloth corner as cloth.)
    {
      const val = (i, b) => Math.min(1, b === 1 ? gN[i] - NECK_W : gE[i] - EDGE_W);
      const NP = Array.from(pos), NN = Array.from(nor), NPart = Array.from(part), NBand = Array.from(band), NBack = Array.from(back), NLum = Array.from(lum), NKind = Array.from(kind);
      const cache = new Map(), out = [];
      const vc = new Map(), V = (i, b) => { const k = i * 4 + b; if (!vc.has(k)) vc.set(k, val(i, b)); return vc.get(k); };
      const cross = (a, b, bb) => {
        // (a: a cloth corner, b: a binding corner.)
        const key = a < b ? `${a},${b}` : `${b},${a}`;
        if (cache.has(key)) return cache.get(key);
        const va = V(a, bb), vb = V(b, bb);
        const t = va > 0 && vb <= 0 ? Math.min(0.85, Math.max(0.15, va / (va - vb))) : 0.5;
        const i = NP.length / 3;
        for (let k = 0; k < 3; k++) NP.push(pos[a * 3 + k] + (pos[b * 3 + k] - pos[a * 3 + k]) * t);
        const n = [0, 1, 2].map((k) => nor[a * 3 + k] + (nor[b * 3 + k] - nor[a * 3 + k]) * t), nl = Math.hypot(...n) || 1;
        NN.push(...n.map((v) => v / nl));
        NPart.push(part[a]); NBand.push(bb); NBack.push(back[b]); NLum.push(lum[a] + (lum[b] - lum[a]) * t); NKind.push(0);
        cache.set(key, i);
        return i;
      };
      let cut = 0;
      for (let t = 0; t < tris.length; t += 3) {
        const c = [tris[t], tris[t + 1], tris[t + 2]], bs = c.map((v) => band[v]);
        const bset = new Set(bs.filter((b) => b === 1 || b === 2));
        if (bset.size !== 1 || !bs.includes(0) || bs.some((b) => b === 3 || b === 4) || c.some((v) => part[v] !== 0)) { out.push(...c); continue; }
        const bb = [...bset][0];
        // Walk round the triangle: cloth corners and binding corners, a new point on each edge between the two.
        const clothPoly = [], bandPoly = [];
        for (let k = 0; k < 3; k++) {
          const a = c[k], b = c[(k + 1) % 3], ca = bs[k] === 0, cb = bs[(k + 1) % 3] === 0;
          (ca ? clothPoly : bandPoly).push(a);
          if (ca !== cb) { const q = ca ? cross(a, b, bb) : cross(b, a, bb); clothPoly.push(q); bandPoly.push(q); }
        }
        for (const poly of [clothPoly, bandPoly]) for (let k = 1; k + 1 < poly.length; k++) out.push(poly[0], poly[k], poly[k + 1]);
        cut++;
      }
      pos = Float64Array.from(NP); nor = Float64Array.from(NN); part = Int32Array.from(NPart); band = Uint8Array.from(NBand); back = Uint8Array.from(NBack); lum = Float64Array.from(NLum); kind = Uint8Array.from(NKind);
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
      for (let i = 0; i < count; i++) use[i] = band[i] !== 3 && band[i] !== 4 && back[i] === sideBack ? 1 : 0;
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

    const swatch = [[0.42, 0.7], [0.42, 0.6], [0.42, 0.5], [0.42, 0.4]];
    if (debug) fs.writeFileSync(`${debug}/bib-debug.json`, JSON.stringify({ count, F: Array.from(F, (v) => +v.toFixed(4)), back: Array.from(back), band: Array.from(band), kind: Array.from(kind), pos: Array.from(pos, (v) => +v.toFixed(4)), idx: tris, S: Array.from(S, (v) => +v.toFixed(3)), outline: outline.map((p) => [+p.x.toFixed(4), +p.y.toFixed(4)]), neck }));
    return {
      data: {
        pos: Float32Array.from(OP), nor: Float32Array.from(ON), flat: Float64Array.from(OF), back: Uint8Array.from(OB), shade: Float64Array.from(OS), idx,
        extra: { inside: [3], scale: +scale.toFixed(6), tilt: 0, form: 'made', swatchSpread: 0.05, areas: [null, 'bibEdge', null, 'bibTies'], move: move.map((v) => +v.toFixed(6)), neck, swatch, band: Buffer.from(Uint8Array.from(OBand).buffer).toString('base64') },
      },
      report: log.join('\n'),
    };
  },
};
