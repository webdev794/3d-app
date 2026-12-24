// The long-sleeve polo's collar foot (FIXER38 24 Dec 2026; user: fix the torn white bits at the collar base of the
// long-sleeve polo "where found"): on the front the collar's colour ended in a ragged line round the collar's foot (thin
// torn-looking bits of the collar's colour on the body, plain to see on a dark kit). Each point's pieces (data `piece`:
// per point the two pieces whose line it is near and its distance from that line, + on the first's side) give the line;
// round the collar's foot on the front (outside the placket's strip) that distance is averaged with the neighbouring
// points' along the cloth 8 times, so the line runs smooth: the torn bits go, the collar's own leaves stay. Shape,
// triangles and every other data field stay exactly as they are; nothing is hidden (no holes).
// Both models with this cloth: the long-sleeve polo (viewer/tripo-longsleeve-polo.js) and the School Leavers' Zip-up
// leavers jersey (viewer/tripo-longsleeve-polo-zip.js). A run again changes nothing (the smoothed data is known);
// other data is refused (look first). Not kept by the converter: after the long-sleeve polo's data is made again, run
// from website/ (then viewer/tripo-lspolo-buttons.mjs and viewer/tripo-lspolo-zip.mjs):
//
//   node viewer/tripo-lspolo-collarfoot.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
/** The `piece` field's fingerprint as the converter makes it, and after this smoothing. */
const RAGGED = '7c0dfd9e8448103b', SMOOTH = 'e9fe7d79d8184cb0';
/** The collar's foot on the front: heights, and the distance from the middle (the placket's strip stays as it is). */
const R = { y0: 0.585, y1: 0.648, xin: 0.022, xout: 0.13 }, PASSES = 8, STEP = 0.4;
const print = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
const bytes = (b64) => { const b = Buffer.from(b64, 'base64'); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };

for (const [file, name] of [['tripo-longsleeve-polo.js', 'longsleeve-polo'], ['tripo-longsleeve-polo-zip.js', 'longsleeve-polo-zip']]) {
  const full = path.join(here, file), text = fs.readFileSync(full, 'utf8');
  const at = text.indexOf('={', text.indexOf(`window.TRIPO_MESHES["${name}"]`)) + 1;
  if (at < 1) throw new Error(`${file}: not the ${name} data`);
  const D = JSON.parse(text.slice(at, text.lastIndexOf('}') + 1));
  const was = print(D.piece ?? '');
  if (was === SMOOTH) { console.log(`viewer/${file}: the collar's foot is smooth already`); continue; }
  if (was !== RAGGED) throw new Error(`${file}: its pieces are not the ones this was made for: look first`);
  const n = D.count, q = new Uint16Array(bytes(D.pos)), pos = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) { const c = i % 3; pos[i] = D.lo[c] + (q[i] / 65535) * (D.hi[c] - D.lo[c]); }
  const idx = new Uint16Array(bytes(D.idx)), piece = new Uint8Array(bytes(D.piece)), T = idx.length / 3;
  // (points at the same place are one point of the cloth)
  const key = (i) => `${Math.round(pos[i * 3] * 1e5)},${Math.round(pos[i * 3 + 1] * 1e5)},${Math.round(pos[i * 3 + 2] * 1e5)}`;
  const g = new Int32Array(n), first = new Map();
  for (let i = 0; i < n; i++) { const k = key(i); if (!first.has(k)) first.set(k, i); g[i] = first.get(k); }
  const nb = new Map(), link = (a, b) => { if (a === b) return; let s = nb.get(a); if (!s) nb.set(a, (s = new Set())); s.add(b); };
  for (let t = 0; t < T; t++) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const p = g[idx[t * 3 + a]], r = g[idx[t * 3 + b]]; link(p, r); link(r, p); }
  const inFoot = (i) => { const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2]; return z > 0 && y >= R.y0 && y <= R.y1 && Math.abs(x) >= R.xin && Math.abs(x) <= R.xout; };
  // (only the line between the collar's colour, piece 1, and the body, 0)
  const collarLine = (i) => piece[i * 3] === 1 && piece[i * 3 + 1] === 0;
  const val = new Map();
  for (let i = 0; i < n; i++) if (g[i] === i) val.set(i, (piece[i * 3 + 2] - 128) * STEP);
  const moving = new Set([...val.keys()].filter((i) => inFoot(i) && collarLine(i)));
  for (let p = 0; p < PASSES; p++) {
    const next = new Map();
    for (const i of moving) { let sum = val.get(i), k = 1; for (const j of nb.get(i) ?? []) { sum += val.get(j); k++; } next.set(i, sum / k); }
    for (const [i, v] of next) val.set(i, v);
  }
  const out = Uint8Array.from(piece);
  for (let i = 0; i < n; i++) {
    if (!moving.has(g[i]) || !collarLine(i)) continue;
    const d = val.get(g[i]), b = Math.max(0, Math.min(255, Math.round(128 + d / STEP)));
    // (never exactly on the line: the side stays plain)
    out[i * 3 + 2] = b === 128 ? (d > 0 ? 129 : 127) : b;
  }
  const neu = Buffer.from(out).toString('base64');
  if (print(neu) !== SMOOTH) throw new Error(`${file}: the smoothing came out other than checked: nothing written`);
  if (text.split(`"piece":"${D.piece}"`).length !== 2) throw new Error(`${file}: the pieces field is not there once: look first`);
  fs.writeFileSync(full, text.replace(`"piece":"${D.piece}"`, () => `"piece":"${neu}"`));
  console.log(`viewer/${file}: the collar's foot smoothed (${moving.size} points)`);
}
