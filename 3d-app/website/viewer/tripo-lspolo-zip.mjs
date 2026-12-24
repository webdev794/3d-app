// The School Leavers' Zip-up leavers jersey's model (FIXER38 23 Dec 2026, client: "ZIP UP and button up and also short
// sleeve school leavers"): the long-sleeve polo's model data (viewer/tripo-longsleeve-polo.js) as it is, the same shape,
// pieces, colours, stitches and fit, named longsleeve-polo-zip (flag lsPoloZip, viewer/models/longsleeve-polo-zip.json),
// with our own short zip down the middle of its placket: data `zip` (main.js zipStrips lays the tape in the collar's
// colour, the metal teeth and the pull on the cloth along it; the model's shape is never changed) and `ownPlacket` (no
// printed placket or button dots under the zip, as the Zip-up polo). Not made by the converter: run again from website/
// after the long-sleeve polo's data is made again:
//
//   node viewer/tripo-lspolo-zip.mjs [top] [bottom]      (the zip's top and bottom heights; default 0.581 and 0.503)
//
// The zip line: every 2 mm from `top` (just under the collar's points) down to `bottom` (1 cm above the placket's end), on
// the outermost cloth at the centre front (x = 0); its normals follow the cloth across the tape's 16 mm (a straight fit) and
// along the line, smoothed over 3 points.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
// (viewer/tripo-add.mjs --steps convert stops here with this message: the model is not made from its GLB)
export default { lib: '', convert() { throw new Error('longsleeve-polo-zip is made from the long-sleeve polo\'s data: node viewer/tripo-lspolo-zip.mjs'); } };
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) make(...process.argv.slice(2).map(Number));

function make(TOP = 0.581, BOT = 0.503) {
  const src = path.join(here, 'tripo-longsleeve-polo.js'), out = path.join(here, 'tripo-longsleeve-polo-zip.js');
  const text = fs.readFileSync(src, 'utf8'), at = text.indexOf('={', text.indexOf('window.TRIPO_MESHES["longsleeve-polo"]'));
  if (at < 0) throw new Error('not the long-sleeve polo data');
  const D = JSON.parse(text.slice(at + 1, text.lastIndexOf('}') + 1));
  if (D.zip || D.ownPlacket) throw new Error('the long-sleeve polo has a zip of its own now: look first');
  const bytes = (b64) => { const b = Buffer.from(b64, 'base64'); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
  const n = D.count, q = new Uint16Array(bytes(D.pos)), pos = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) { const c = i % 3; pos[i] = D.lo[c] + (q[i] / 65535) * (D.hi[c] - D.lo[c]); }
  const idx = new Uint16Array(bytes(D.idx)), T = idx.length / 3;
  // (the front's triangles round the centre front only)
  const near = [];
  for (let t = 0; t < T; t++) {
    const P = [0, 1, 2].map((k) => idx[t * 3 + k]).map((i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]);
    if (P.some((p) => p[2] < 0.03)) continue;
    if (Math.min(...P.map((p) => p[0])) > 0.03 || Math.max(...P.map((p) => p[0])) < -0.03) continue;
    if (Math.min(...P.map((p) => p[1])) > TOP + 0.02 || Math.max(...P.map((p) => p[1])) < BOT - 0.02) continue;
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
  const C = [], tilt = [];
  for (let y = TOP; y >= BOT - 1e-9; y -= 0.002) {
    const z = outer(0, y);
    if (!Number.isFinite(z)) throw new Error(`no cloth at the centre front at ${y.toFixed(3)}`);
    let sx = 0, sz = 0, sxx = 0, sxz = 0, k = 0;
    for (let x = -0.008; x <= 0.0080001; x += 0.002) { const zz = outer(x, y); if (!Number.isFinite(zz)) continue; sx += x; sz += zz; sxx += x * x; sxz += x * zz; k++; }
    C.push([0, y, z]); tilt.push((k * sxz - sx * sz) / (k * sxx - sx * sx));
  }
  const avg3 = (v, i) => (v[Math.max(0, i - 1)] + v[i] + v[Math.min(v.length - 1, i + 1)]) / 3;
  const zs = C.map((p) => p[2]), zSm = zs.map((_, i) => avg3(zs, i)), tSm = tilt.map((_, i) => avg3(tilt, i));
  C.forEach((p, i) => { p[2] = zSm[i]; });
  const N = C.map((p, i) => {
    const a = C[Math.max(0, i - 1)], b = C[Math.min(C.length - 1, i + 1)], v = [-tSm[i], -(a[2] - b[2]) / (a[1] - b[1]), 1], l = Math.hypot(...v);
    return v.map((x) => x / l);
  });
  D.zip = [{ c: C.flatMap((p) => p.map((x) => +x.toFixed(5))), n: N.flatMap((p) => p.map((x) => +x.toFixed(3))) }];
  D.ownPlacket = true;
  fs.writeFileSync(out, `window.TRIPO_MESHES=window.TRIPO_MESHES||{};window.TRIPO_MESHES["longsleeve-polo-zip"]=${JSON.stringify(D)};\n`);
  console.log(`viewer/tripo-longsleeve-polo-zip.js: zip of ${C.length} points from ${TOP} down to ${C.at(-1)[1].toFixed(3)}`);
}
