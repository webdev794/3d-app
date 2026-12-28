// The Football jersey's cuff rims (FIXER38 24 Dec 2026; client task 3 "place sleeve trim here", COORD 14:2x): with a Sleeve
// trim chosen, a thin strip along each cuff's top edge kept the old trim colour, and a few specks of the cuffs' colour sat on
// the sleeves' undersides by the armpits, 1-2 cm from the cuffs. Data `piece` gives each point the two pieces whose line it
// is near (0 the print, k the k-th of partKeys) and `pieceTri` gives a triangle across a line that one line; a triangle at a
// cuff's top edge with no entry has corners of the cuff and of the print, and the viewer's blend of the piece numbers across
// it (2 to 0, or 3 to 0) passed through the collar's piece (and the other cuff's): a strip of the Neck trim's colour.
// Here each such triangle gets an entry, the cuff and the print, its line where the cuffs' colour ended before (the blend's
// half-way mark: 3/4 of the way out from the left cuff's corners, 5/6 from the right's), so with no Sleeve trim the jersey
// looks exactly as before and with one the whole cuff up to that line is in it; and the entries that put a cuff's colour on
// triangles with no corner of that cuff (the specks) are dropped (there the print shows, as round them). Shape, triangles,
// points and every other field stay exactly as they are; nothing is hidden (no holes).
// The same for the Football jersey tile's own painted map (Model Painter, media/model-maps), which has 8 such triangles.
// A run again changes nothing; other data is refused (look first). Run from website/ (after the model's data is made again):
//
//   node viewer/tripo-fbshirt-cuffs.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const print = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
const bytes = (b64) => { const b = Buffer.from(b64, 'base64'); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
/** Each file, its pieceTri fingerprint as made and after this. */
const FILES = [
  { file: path.join(here, 'tripo-football-shirt.js'), model: 'football-shirt', was: '4bb6de826a358dbb', now: 'b8f4b7ac833806ae' },
  { file: path.join(here, '../public/media/model-maps/football-shirt/football-jersey-e73afb.json'), map: true, was: 'b119aab725442f55', now: 'd3929e1c73000899' },
];
const model = (() => {
  const text = fs.readFileSync(path.join(here, 'tripo-football-shirt.js'), 'utf8');
  const at = text.indexOf('={', text.indexOf('window.TRIPO_MESHES["football-shirt"]')) + 1;
  if (at < 1) throw new Error('tripo-football-shirt.js: not the football-shirt data');
  return JSON.parse(text.slice(at, text.lastIndexOf('}') + 1));
})();
const idx = new Uint16Array(bytes(model.idx)), T = idx.length / 3;

/** The new pieceTri for one set of pieces (`D`: piece, pieceTri, partKeys). */
function fix(D) {
  const piece = new Uint8Array(bytes(D.piece)), old = new Uint8Array(bytes(D.pieceTri));
  const cuffs = new Set((D.partKeys ?? []).map((k, j) => (/^part:(left|right)Cuff$/.test(k) ? j + 1 : 0)).filter(Boolean));
  const listed = new Set(), keep = [];
  let dropped = 0;
  for (let e = 0; e + 7 < old.length; e += 8) {
    const t = old[e] | (old[e + 1] << 8) | (old[e + 2] << 16), A = old[e + 3], B = old[e + 4], c = cuffs.has(A) ? A : cuffs.has(B) ? B : 0;
    // (a cuff's line on a triangle none of whose corners is that cuff's: a speck of its colour away from it)
    if (c && [0, 1, 2].every((k) => piece[idx[t * 3 + k] * 3] !== c && piece[idx[t * 3 + k] * 3 + 1] !== c)) { dropped++; continue; }
    listed.add(t); keep.push(old.subarray(e, e + 8));
  }
  const add = [];
  for (let t = 0; t < T; t++) {
    if (listed.has(t)) continue;
    const v = [0, 1, 2].map((k) => idx[t * 3 + k]), pr = v.map((i) => [piece[i * 3], piece[i * 3 + 1]]);
    const c = pr.find(([a, b]) => cuffs.has(a) && b === 0)?.[0];
    if (!c) continue;
    // (only a cuff's corners (that cuff and the print) and the print's own (0 and 0), both there)
    if (!pr.every(([a, b]) => (a === c || a === 0) && b === 0) || pr.every(([a]) => a === c)) continue;
    // (the line where the blend of c down to 0 used to drop below a half: (c - 0.5) / c of the way out from c's corners)
    const k = 2 * c - 1;
    add.push(t & 255, (t >> 8) & 255, (t >> 16) & 255, c, 0, ...pr.map(([a]) => (a === c ? 128 + k : 127)));
  }
  const out = new Uint8Array(keep.length * 8 + add.length);
  keep.forEach((e, j) => out.set(e, j * 8));
  out.set(add, keep.length * 8);
  return { b64: Buffer.from(out).toString('base64'), added: add.length / 8, dropped };
}

for (const f of FILES) {
  const text = fs.readFileSync(f.file, 'utf8');
  const D = f.map ? JSON.parse(text) : model;
  if (f.map && (D.count !== model.count || JSON.stringify(D.partKeys) !== JSON.stringify(model.partKeys))) throw new Error(`${f.file}: not a map of this model: look first`);
  const was = print(D.pieceTri ?? '');
  if (was === f.now) { console.log(`${path.basename(f.file)}: the cuff rims are done already`); continue; }
  const r = fix(D);
  if (process.argv.includes('--check')) { console.log(`${path.basename(f.file)}: was ${was}, now ${print(r.b64)} (${r.added} entries added, ${r.dropped} dropped)`); continue; }
  if (was !== f.was) throw new Error(`${path.basename(f.file)}: its pieces are not the ones this was made for: look first`);
  if (print(r.b64) !== f.now) throw new Error(`${path.basename(f.file)}: the result came out other than checked: nothing written`);
  if (text.split(`"pieceTri":"${D.pieceTri}"`).length !== 2) throw new Error(`${path.basename(f.file)}: the pieceTri field is not there once: look first`);
  fs.writeFileSync(f.file, text.replace(`"pieceTri":"${D.pieceTri}"`, () => `"pieceTri":"${r.b64}"`));
  console.log(`${path.basename(f.file)}: cuff rims one colour (${r.added} triangles), ${r.dropped} stray cuff specks off`);
}
