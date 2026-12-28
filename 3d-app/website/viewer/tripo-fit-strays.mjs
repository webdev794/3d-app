// Upload layout slivers (FIXER41 28 Dec 2026, automatic design fit, COORD): reflat.py lays each piece of a ready-made model flat
// (the data's `fit`: islands, tri, uv: where an upload's picture goes on it, fitlayout.js). A triangle with no area (its corners
// on one line) gets no place of its own in the unwrap and can land far from its piece; the piece's box (w, h, ox, oy) then takes
// it in. The Track pants' left front leg had one 72 cm off (box 0.74 x 0.14 m round 2 cm of cloth), the Football jersey's right
// sleeve back one 1 m off (1.05 x 0.84 m instead of 0.24 x 0.27): an upload laid on such a box puts a small part of its picture
// on the cloth, drawn out (smears). Here each such triangle's corners go to the flat place of the nearest corner (in 3D) of the
// piece's other triangles, and the piece's box is made again round its own cloth; every other triangle keeps its flat place (to
// 1/65535 of the box). Shape, triangles, points and every other field stay exactly as they are (tiles do not use the fit).
// Far off: its middle over 3 times the piece's 99th-percentile distance (and over 5 cm) from the piece's median middle; only
// printed pieces (not inside / welt / trim / hood) of 50 triangles or more, and at most 1 % of a piece's triangles.
// A run again changes nothing. Run from website/:
//
//   node viewer/tripo-fit-strays.mjs football-shirt track-pants tracksuit-pants basketball-hoodie [--check] [--dir <folder>]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2), check = args.includes('--check'), di = args.indexOf('--dir'), dir = di >= 0 ? args[di + 1] : here;
const names = args.filter((a, i) => !a.startsWith('--') && !(di >= 0 && i === di + 1));
const u16 = (b64) => { const b = Buffer.from(b64, 'base64'); return new Uint16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const b64 = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
const PRINTED = (I) => !!I && !['inside', 'welt', 'trim', 'hood'].includes(I.label);

/** The far-off triangles of each printed piece: Map island -> Set of triangles. */
function strays(D) {
  const F = D.fit, tri = u16(F.tri), q = u16(F.uv), out = new Map(), by = F.islands.map(() => []);
  for (let t = 0; t < tri.length; t++) if (by[tri[t]]) by[tri[t]].push(t);
  F.islands.forEach((Is, j) => {
    const ts = by[j];
    if (!PRINTED(Is) || ts.length < 50) return;
    const fx = (c) => Is.ox + (q[c * 2] / 65535) * Is.w, fy = (c) => Is.oy + (q[c * 2 + 1] / 65535) * Is.h;
    const cen = ts.map((t) => [(fx(t * 3) + fx(t * 3 + 1) + fx(t * 3 + 2)) / 3, (fy(t * 3) + fy(t * 3 + 1) + fy(t * 3 + 2)) / 3]);
    const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1], mx = med(cen.map((c) => c[0])), my = med(cen.map((c) => c[1]));
    const dist = cen.map((c) => Math.hypot(c[0] - mx, c[1] - my)), d99 = dist.slice().sort((x, y) => x - y)[Math.floor(ts.length * 0.99)];
    const far = ts.filter((t, i) => dist[i] > Math.max(3 * d99, 0.05));
    if (far.length && far.length <= Math.max(1, Math.floor(ts.length / 100))) out.set(j, new Set(far));
  });
  return out;
}

for (const name of names) {
  const file = path.join(dir, `tripo-${name}.js`), text = fs.readFileSync(file, 'utf8');
  const head = `window.TRIPO_MESHES["${name}"]=`, at = text.indexOf(head);
  if (at < 0 || text.indexOf('window.TRIPO_MESHES["', at + head.length) >= 0) throw new Error(`${file}: not the one model ${name}: look first`);
  const D = JSON.parse(text.slice(at + head.length, text.lastIndexOf('}') + 1)), F = D.fit;
  if (!F?.islands || !F.tri || !F.uv || !D.pos || !D.idx || !D.lo || !D.hi) throw new Error(`${name}: no fit: look first`);
  const tri = u16(F.tri), q = u16(F.uv), pos = u16(D.pos), I = u16(D.idx), T = tri.length;
  if (I.length !== T * 3 || q.length !== T * 6) throw new Error(`${name}: the fit does not match its triangles: look first`);
  const P = (v) => [0, 1, 2].map((a) => D.lo[a] + (pos[v * 3 + a] / 65535) * (D.hi[a] - D.lo[a]));
  const found = strays(D);
  if (!found.size) { console.log(`${name}: no far-off triangles (done already)`); continue; }
  const nq = new Uint16Array(q), boxes = new Map(), by = new Map([...found.keys()].map((j) => [j, []]));
  for (let t = 0; t < T; t++) by.get(tri[t])?.push(t);
  for (const [j, far] of found) {
    const Is = F.islands[j], ts = by.get(j), good = ts.filter((t) => !far.has(t)), xy = new Map();
    for (const t of ts) for (let k = 0; k < 3; k++) { const c = t * 3 + k; xy.set(c, [Is.ox + (q[c * 2] / 65535) * Is.w, Is.oy + (q[c * 2 + 1] / 65535) * Is.h]); }
    // (a far-off triangle's corners: at the flat place of the nearest corner, in 3D, of the piece's own other triangles)
    for (const t of far) for (let k = 0; k < 3; k++) {
      const p = P(I[t * 3 + k]); let best = -1, bd = Infinity;
      for (const g of good) for (let m = 0; m < 3; m++) { const r = P(I[g * 3 + m]), d = (r[0] - p[0]) ** 2 + (r[1] - p[1]) ** 2 + (r[2] - p[2]) ** 2; if (d < bd) { bd = d; best = g * 3 + m; } }
      xy.set(t * 3 + k, xy.get(best));
    }
    // (the box round the piece's own cloth, on reflat's 0.1 mm steps, every place inside it)
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of xy.values()) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const r4 = (v) => Math.round(v * 1e4) / 1e4, ox = r4(Math.floor(x0 * 1e4) / 1e4), oy = r4(Math.floor(y0 * 1e4) / 1e4);
    const w = r4(Math.max(1e-4, Math.ceil((x1 - ox) * 1e4) / 1e4)), h = r4(Math.max(1e-4, Math.ceil((y1 - oy) * 1e4) / 1e4));
    for (const [c, [x, y]] of xy) { nq[c * 2] = Math.min(65535, Math.max(0, Math.round(((x - ox) / w) * 65535))); nq[c * 2 + 1] = Math.min(65535, Math.max(0, Math.round(((y - oy) / h) * 65535))); }
    boxes.set(j, { w, h, ox, oy });
    console.log(`${name} piece ${j} (${Is.label}, ${Is.part}, half ${Is.half}, ${ts.length} triangles): ${far.size} far off; box ${Is.w} x ${Is.h} at (${Is.ox}, ${Is.oy}) -> ${w} x ${h} at (${ox}, ${oy})`);
  }
  if (check) continue;
  // (written in place: the fit's uv, and each changed piece's w, h, ox, oy in its own entry of fit.islands; nothing else)
  const fitAt = text.indexOf('"fit":{', at), isAt = text.indexOf('"islands":[', fitAt);
  if (fitAt < 0 || isAt < 0 || text.indexOf('"fit":{', fitAt + 1) >= 0) throw new Error(`${name}: the fit is not there once: look first`);
  if (text.split(`"uv":"${F.uv}"`).length !== 2) throw new Error(`${name}: the fit's uv is not there once: look first`);
  const ents = []; let i = isAt + '"islands":['.length;
  while (text[i] !== ']') {
    if (text.startsWith('null', i)) { ents.push(null); i += 4; } else if (text[i] === '{') { const e = text.indexOf('}', i); ents.push([i, e + 1]); i = e + 1; } else throw new Error(`${name}: fit.islands not as expected at ${i}: look first`);
    if (text[i] === ',') i++;
  }
  if (ents.length !== F.islands.length) throw new Error(`${name}: fit.islands: ${ents.length} entries read, ${F.islands.length} expected: look first`);
  let out = '', last = 0;
  for (const [j, B] of [...boxes].sort((a, b) => a[0] - b[0])) {
    const [s, e] = ents[j]; let ent = text.slice(s, e);
    for (const k of ['w', 'h', 'ox', 'oy']) { const re = new RegExp(`"${k}":-?[0-9.eE+-]+`); if (!re.test(ent)) throw new Error(`${name} piece ${j}: no ${k}: look first`); ent = ent.replace(re, `"${k}":${B[k]}`); }
    out += text.slice(last, s) + ent; last = e;
  }
  let next = out + text.slice(last);
  next = next.replace(`"uv":"${F.uv}"`, () => `"uv":"${b64(nq)}"`);
  // (checked before it is written: the same model but for those numbers and places; nothing far off any more)
  const N = JSON.parse(next.slice(at + head.length, next.lastIndexOf('}') + 1));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  for (const k of Object.keys(D)) if (k !== 'fit' && !same(D[k], N[k])) throw new Error(`${name}: field ${k} came out changed: nothing written`);
  if (N.fit.tri !== F.tri || N.fit.v !== F.v || N.fit.islands.length !== F.islands.length) throw new Error(`${name}: the fit came out changed elsewhere: nothing written`);
  N.fit.islands.forEach((Is, j) => { const want = boxes.has(j) ? { ...F.islands[j], ...boxes.get(j) } : F.islands[j]; if (!same(Is, want)) throw new Error(`${name} piece ${j}: came out other than made: nothing written`); });
  const nq2 = u16(N.fit.uv); let moved = 0;
  for (let t = 0; t < T; t++) {
    const j = tri[t], Is = F.islands[j], B = boxes.get(j);
    for (let k = 0; k < 6; k++) { const c = t * 6 + k; if (!B) { if (nq2[c] !== q[c]) throw new Error(`${name}: triangle ${t} moved in an unchanged piece: nothing written`); continue; } }
    if (!B || found.get(j).has(t)) continue;
    for (let k = 0; k < 3; k++) { const c = t * 3 + k, ax = Is.ox + (q[c * 2] / 65535) * Is.w, ay = Is.oy + (q[c * 2 + 1] / 65535) * Is.h, bx = B.ox + (nq2[c * 2] / 65535) * B.w, by2 = B.oy + (nq2[c * 2 + 1] / 65535) * B.h; moved = Math.max(moved, Math.hypot(ax - bx, ay - by2)); }
  }
  if (moved > 2e-4) throw new Error(`${name}: a triangle's flat place moved ${moved} m: nothing written`);
  if (strays(N).size) throw new Error(`${name}: still far-off triangles: nothing written`);
  fs.writeFileSync(file, next);
  console.log(`${name}: written (other triangles' flat places within ${(moved * 1000).toFixed(3)} mm)`);
}
