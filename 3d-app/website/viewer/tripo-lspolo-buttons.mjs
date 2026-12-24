// The School Leavers' Button-up leavers jersey's buttons (FIXER38 24 Dec 2026; client: "ZIP UP and button up and also short
// sleeve school leavers"; the Button-up tile showed no buttons): three of our own buttons down the middle of the long-sleeve
// polo's placket, kept as data `buttons` in its model data (viewer/tripo-longsleeve-polo.js): [x, y, z, nx, ny, nz] for each
// (metres, the model's own space, as `snaps`), on the outermost cloth, facing out along the cloth. main.js placketButtons
// makes them (the rugby collars' button, rugbycollars.js buttonGeometry) and shows them only on a tile whose look asks for
// them (zoneColors.placketButtons: the Button-up leavers jersey), in the placket's colour. The model's shape, pieces and
// every other data field stay exactly as they are (the field is added as text at the end; a run again replaces it).
// Not kept by the converter: run again from website/ after the long-sleeve polo's data is made again:
//
//   node viewer/tripo-lspolo-buttons.mjs [x] [height ...]      (default: x 0.0015, the placket's middle; 0.570 0.540 0.510)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const [X = 0.0015, ...HEIGHTS] = process.argv.slice(2).map(Number);
const YS = HEIGHTS.length ? HEIGHTS : [0.57, 0.54, 0.51];

const file = path.join(here, 'tripo-longsleeve-polo.js'), text = fs.readFileSync(file, 'utf8');
const at = text.indexOf('={', text.indexOf('window.TRIPO_MESHES["longsleeve-polo"]')) + 1, end = text.lastIndexOf('}') + 1;
if (at < 1 || end <= at) throw new Error('not the long-sleeve polo data');
let json = text.slice(at, end);
const D = JSON.parse(json);
if (D.zip || D.ownPlacket) throw new Error('the long-sleeve polo has a zip or a placket of its own now: look first');
if (D.buttons) {
  // (made before: its field is the last one, as this script writes it)
  const from = json.lastIndexOf(',"buttons":[');
  if (from < 0 || !/^,"buttons":\[[-0-9.,e]*\]\}$/.test(json.slice(from))) throw new Error('`buttons` is not the last field: look first');
  json = json.slice(0, from) + '}';
}
const bytes = (b64) => { const b = Buffer.from(b64, 'base64'); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const n = D.count, q = new Uint16Array(bytes(D.pos)), pos = new Float32Array(n * 3);
for (let i = 0; i < n * 3; i++) { const c = i % 3; pos[i] = D.lo[c] + (q[i] / 65535) * (D.hi[c] - D.lo[c]); }
const idx = new Uint16Array(bytes(D.idx)), T = idx.length / 3;
// (the front's triangles round the centre front only)
const top = Math.max(...YS), bottom = Math.min(...YS), near = [];
for (let t = 0; t < T; t++) {
  const P = [0, 1, 2].map((k) => idx[t * 3 + k]).map((i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]);
  if (P.some((p) => p[2] < 0.03)) continue;
  if (Math.min(...P.map((p) => p[0])) > X + 0.03 || Math.max(...P.map((p) => p[0])) < X - 0.03) continue;
  if (Math.min(...P.map((p) => p[1])) > top + 0.02 || Math.max(...P.map((p) => p[1])) < bottom - 0.02) continue;
  near.push(P);
}
/** The outermost cloth's depth (z) at (x, y). */
const outer = (x, y) => {
  let best = -Infinity;
  for (const [a, b, c] of near) {
    const den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    if (Math.abs(den) < 1e-14) continue;
    const w0 = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / den, w1 = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / den, w2 = 1 - w0 - w1;
    if (w0 < -1e-9 || w1 < -1e-9 || w2 < -1e-9) continue;
    best = Math.max(best, w0 * a[2] + w1 * b[2] + w2 * c[2]);
  }
  return best;
};
/** A straight fit's slope of the cloth's depth along x (dx) or y (dy) over ±6 mm round the button's middle. */
const slope = (x, y, along) => {
  let s = 0, sz = 0, ss = 0, sxz = 0, k = 0;
  for (let d = -0.006; d <= 0.0060001; d += 0.0015) {
    const z = along === 'x' ? outer(x + d, y) : outer(x, y + d);
    if (!Number.isFinite(z)) continue;
    s += d; sz += z; ss += d * d; sxz += d * z; k++;
  }
  if (k < 4) throw new Error(`too little cloth round ${x}, ${y}`);
  return (k * sxz - s * sz) / (k * ss - s * s);
};
const out = [];
for (const y of YS) {
  const z = outer(X, y);
  if (!Number.isFinite(z)) throw new Error(`no cloth at the placket's middle at ${y}`);
  const v = [-slope(X, y, 'x'), -slope(X, y, 'y'), 1], l = Math.hypot(...v);
  out.push(+X.toFixed(5), +y.toFixed(5), +z.toFixed(5), ...v.map((c) => +(c / l).toFixed(3)));
}
fs.writeFileSync(file, text.slice(0, at) + json.slice(0, -1) + `,"buttons":[${out.join(',')}]}` + text.slice(end));
console.log(`viewer/tripo-longsleeve-polo.js: ${YS.length} placket buttons`, JSON.stringify(out));
