// A factory print layout on the varsity jacket's ready-made model (FIXER19 2026-12-11, client 1211 item 4: the Varsity jacket
// tile with a print layout showed the made raglan tee, with the layout's pieces laid as on a tee). Each piece of the layout
// goes on its own piece of the model: the front and back bodies on the model's body, each sleeve on its sleeve, and the
// bands drawn above / below them (the collar band over the front, the hem bands under the front and the back, the cuffs
// under the sleeves) on the model's collar, waistband and cuffs, their stripes running along the band.
// Each of the model's triangles is drawn into the print atlas at its own print place, with the place on the layout that each
// of its corners shows. Those places come from the model's own shape: its body by its print place (the made pattern's
// height and way round), its sleeves and cuffs round each arm (the arms hang down), its waistband along the hem and down
// from its seam, its collar round the neck and up from its foot. So nothing depends on how the model's places lie on the
// atlas. Data only: the model is drawn exactly as it is (nothing moved, cut or hidden).
import * as THREE from 'three';
import { bleed } from './layout-warp.js';

/** The model's parts (its data's partKeys) by what they are; the print (key 0) is its body. */
const KINDS = [['plain:zone:collar', 'collar'], ['plain:zone:sleeves', 'sleeve'], ['plain:zone:pocketTrim', 'welt'], ['plain:zone:rib', 'rib']];
// (The rib part is the cuffs and the waistband: a cuff point lies farther out than this from the middle (metres; the model's
// waistband reaches 0.19, its cuffs start at 0.29).)
const CUFF_X = 0.245;
/** Drawing order: what lies over another piece on the atlas (a collar's ends over the chest, the welts over the front) last. */
const ORDER = ['body', 'sleeve', 'waist', 'cuff', 'welt', 'collar'];

const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const pct = (list, p) => { if (!list.length) return NaN; const s = Float64Array.from(list).sort(); return s[Math.min(s.length - 1, Math.max(0, Math.round((p / 100) * (s.length - 1))))]; };
const clamp01 = (v) => Math.min(1, Math.max(0, v));

// ---------- the layout's pieces on the page ----------
/** The page's background: the commonest colour round the picture's edge (as layout.js reads it). */
function pageBackground(d, w, h) {
  const count = new Map();
  const add = (x, y) => { const i = (y * w + x) * 4, k = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4); count.set(k, (count.get(k) ?? 0) + 1); };
  for (let x = 0; x < w; x++) { add(x, 0); add(x, h - 1); }
  for (let y = 0; y < h; y++) { add(0, y); add(w - 1, y); }
  const k = [...count].sort((a, b) => b[1] - a[1])[0][0];
  return [((k >> 8) & 15) * 16 + 8, ((k >> 4) & 15) * 16 + 8, (k & 15) * 16 + 8];
}

/**
 * One panel of the layout (its box on the page) read again: its main piece (the biggest shape, with the holes in it, such as
 * white lettering or buttons, filled in) and the bands drawn above and below it (every other shape there, as one box).
 * Returns { main: { x0, y0, x1, y1, rows, mask }, top, bottom } in page pixels (rows: each row's first and last pixel of
 * the main piece, at the reading scale k; mask: a canvas of the main piece at that scale), or null.
 */
function readPanel(image, panel, bg) {
  const W = image.width, H = image.height, pad = Math.round(0.01 * Math.max(W, H));
  const bx0 = Math.max(0, Math.floor(panel.x0) - pad), by0 = Math.max(0, Math.floor(panel.y0) - pad);
  const bx1 = Math.min(W, Math.ceil(panel.x1) + pad), by1 = Math.min(H, Math.ceil(panel.y1) + pad);
  const k = Math.min(1, 700 / Math.max(bx1 - bx0, by1 - by0)), w = Math.max(2, Math.round((bx1 - bx0) * k)), h = Math.max(2, Math.round((by1 - by0) * k));
  const c = canvasOf(w, h), g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = `rgb(${bg.join(',')})`; g.fillRect(0, 0, w, h);
  g.drawImage(image, bx0, by0, bx1 - bx0, by1 - by0, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data, n = w * h, ink = new Uint8Array(n);
  for (let i = 0, j = 0; j < n; i += 4, j++) if (Math.max(Math.abs(d[i] - bg[0]), Math.abs(d[i + 1] - bg[1]), Math.abs(d[i + 2] - bg[2])) > 24) ink[j] = 1;
  // Its shapes (touching diagonally counts as touching).
  const comp = new Int32Array(n).fill(-1), stack = new Int32Array(n), shapes = [];
  for (let s = 0; s < n; s++) {
    if (!ink[s] || comp[s] >= 0) continue;
    const id = shapes.length, sh = { area: 0, x0: w, y0: h, x1: 0, y1: 0 };
    let top = 0; stack[top++] = s; comp[s] = id;
    while (top) {
      const p = stack[--top], x = p % w, y = (p - x) / w;
      sh.area++; if (x < sh.x0) sh.x0 = x; if (x > sh.x1) sh.x1 = x; if (y < sh.y0) sh.y0 = y; if (y > sh.y1) sh.y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const q = ny * w + nx;
        if (ink[q] && comp[q] < 0) { comp[q] = id; stack[top++] = q; }
      }
    }
    shapes.push(sh);
  }
  if (!shapes.length) return null;
  const mainId = shapes.reduce((b, sh, i) => (sh.area > shapes[b].area ? i : b), 0), M = shapes[mainId];
  // The main piece with its holes: everything the page's background round it cannot reach without crossing it.
  const out = new Uint8Array(n);
  let top = 0;
  const seed = (p) => { if (!out[p] && comp[p] !== mainId) { out[p] = 1; stack[top++] = p; } };
  for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
  while (top) {
    const p = stack[--top], x = p % w, y = (p - x) / w;
    if (x > 0) seed(p - 1); if (x < w - 1) seed(p + 1); if (y > 0) seed(p - w); if (y < h - 1) seed(p + w);
  }
  const rows = { y0: M.y0, xL: new Int32Array(h).fill(-1), xR: new Int32Array(h).fill(-1) };
  const mask = canvasOf(w, h), mg = mask.getContext('2d'), md = mg.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x;
    if (out[p]) continue;
    md.data[p * 4 + 3] = 255;
    if (rows.xL[y] < 0) rows.xL[y] = x;
    rows.xR[y] = x;
  }
  mg.putImageData(md, 0, 0);
  // The bands: the other shapes wholly above or below the main piece (not inside it), each side's as one box.
  const band = (above) => {
    let b = null;
    shapes.forEach((sh, i) => {
      if (i === mainId || sh.area < 0.002 * M.area) return;
      if (above ? sh.y1 > M.y0 + 1 : sh.y0 < M.y1 - 1) return;
      if (sh.x1 < M.x0 || sh.x0 > M.x1) return;
      b = b ? { x0: Math.min(b.x0, sh.x0), y0: Math.min(b.y0, sh.y0), x1: Math.max(b.x1, sh.x1), y1: Math.max(b.y1, sh.y1) } : { ...sh };
    });
    if (!b) return null;
    const bw = b.x1 - b.x0 + 1, bh = b.y1 - b.y0 + 1;
    if (bw < 0.25 * (M.x1 - M.x0 + 1) || bh > 0.35 * (M.y1 - M.y0 + 1) || bh < 0.01 * (M.y1 - M.y0 + 1)) return null;
    return { x0: bx0 + b.x0 / k, y0: by0 + b.y0 / k, x1: bx0 + (b.x1 + 1) / k, y1: by0 + (b.y1 + 1) / k };
  };
  const page = (sh) => ({ x0: bx0 + sh.x0 / k, y0: by0 + sh.y0 / k, x1: bx0 + (sh.x1 + 1) / k, y1: by0 + (sh.y1 + 1) / k });
  return { k, bx0, by0, w, h, px: d, inside: out.map((o) => 1 - o), main: { ...page(M), rows, mask }, top: band(true), bottom: band(false) };
}

/**
 * The front's buttons and pocket slits as drawn (the model has its own snaps and welt pockets, so they are not printed as
 * well): marks of another colour than the body's inside the front, each a shape of its own. Buttons: small round marks,
 * two or more, down its middle; slits: tall narrow marks in its lower half, away from the middle. Returns { body, buttons,
 * slits } (page boxes and their colours), or null.
 */
function frontMarks(read, cx) {
  const { k, bx0, by0, w, h, px: d, inside, main } = read, n = w * h;
  const count = new Map();
  for (let p = 0; p < n; p += 3) {
    if (!inside[p]) continue;
    const i = p * 4, key = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4);
    count.set(key, (count.get(key) ?? 0) + 1);
  }
  if (!count.size) return null;
  const top = [...count].sort((p, q) => q[1] - p[1])[0][0], body = [((top >> 8) & 15) * 16 + 8, ((top >> 4) & 15) * 16 + 8, (top & 15) * 16 + 8];
  const other = new Uint8Array(n);
  for (let p = 0; p < n; p++) if (inside[p]) { const i = p * 4; if (Math.abs(d[i] - body[0]) + Math.abs(d[i + 1] - body[1]) + Math.abs(d[i + 2] - body[2]) > 120) other[p] = 1; }
  const seen = new Uint8Array(n), stack = new Int32Array(n), marks = [];
  for (let s = 0; s < n; s++) {
    if (!other[s] || seen[s]) continue;
    const m = { area: 0, x0: w, y0: h, x1: 0, y1: 0, r: 0, g: 0, b: 0 };
    let t = 0; stack[t++] = s; seen[s] = 1;
    while (t) {
      const p = stack[--t], x = p % w, y = (p - x) / w, i = p * 4;
      m.area++; m.r += d[i]; m.g += d[i + 1]; m.b += d[i + 2];
      if (x < m.x0) m.x0 = x; if (x > m.x1) m.x1 = x; if (y < m.y0) m.y0 = y; if (y > m.y1) m.y1 = y;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) if (q >= 0 && other[q] && !seen[q]) { seen[q] = 1; stack[t++] = q; }
    }
    marks.push(m);
  }
  const mw = (main.x1 - main.x0) * k, mh = (main.y1 - main.y0) * k, mcx = (cx - bx0) * k, my0 = (main.y0 - by0) * k;
  const box = (m) => ({ x0: bx0 + m.x0 / k, y0: by0 + m.y0 / k, x1: bx0 + (m.x1 + 1) / k, y1: by0 + (m.y1 + 1) / k, colour: [m.r / m.area, m.g / m.area, m.b / m.area] });
  const buttons = marks.filter((m) => {
    const bw = m.x1 - m.x0 + 1, bh = m.y1 - m.y0 + 1;
    return bw <= 0.06 * mw && bh <= 0.06 * mw && Math.abs(bw - bh) <= 0.5 * Math.max(bw, bh) && m.area >= 0.45 * bw * bh && Math.abs((m.x0 + m.x1) / 2 - mcx) <= 0.04 * mw;
  });
  const slits = marks.filter((m) => {
    const bw = m.x1 - m.x0 + 1, bh = m.y1 - m.y0 + 1;
    return bh >= 2.5 * bw && bh >= 0.06 * mh && bh <= 0.35 * mh && bw <= 0.08 * mw && (m.y0 + m.y1) / 2 > my0 + 0.45 * mh && Math.abs((m.x0 + m.x1) / 2 - mcx) >= 0.25 * mw && m.area >= 0.45 * bw * bh;
  });
  const hex = (c) => `#${c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
  const mean = (list) => (list.length ? hex([0, 1, 2].map((q) => list.reduce((s, m) => s + (m.colour[q] * m.area), 0) / list.reduce((s, m) => s + m.area, 0))) : null);
  const B = buttons.length >= 2 ? buttons.map((m) => ({ ...box(m), area: m.area })) : [], S = slits.length >= 1 && slits.length <= 2 ? slits.map((m) => ({ ...box(m), area: m.area })) : [];
  return { body: hex(body), buttons: B, slits: S, buttonColour: mean(B), slitColour: mean(S) };
}

/** The main piece's first and last page x on page row py (its nearest row that has the piece), or null. */
function rowAt(read, py) {
  const { k, bx0, by0, main: { rows } } = read, n = rows.xL.length;
  let y = Math.round((py - by0) * k);
  y = Math.min(n - 1, Math.max(0, y));
  for (let d = 0; d < n; d++) for (const yy of [y - d, y + d]) if (yy >= 0 && yy < n && rows.xL[yy] >= 0) return [bx0 + rows.xL[yy] / k, bx0 + (rows.xR[yy] + 1) / k];
  return null;
}

/** A body's side seams below its armholes (the median of its sides from 45 % to 85 % down): [left x, right x] on the page. */
function bodySides(read) {
  const { main } = read, xs = [], ys = [];
  for (let t = 0.45; t <= 0.85; t += 0.01) { const r = rowAt(read, main.y0 + t * (main.y1 - main.y0)); if (r) { xs.push(r[0]); ys.push(r[1]); } }
  return [pct(xs, 50), pct(ys, 50)];
}

/**
 * A piece of the page (`box`, page pixels) on a canvas of its own, its colours carried out past its edge (`margin`, a part of
 * its size) so a place of the model just outside the piece's outline shows the piece's edge colour, never the page or the
 * next piece. `read`: the panel read (readPanel), for a main piece's own shape; else the whole box. Returns { canvas, at }:
 * at(px, py) = that page place on the canvas, as a part of its size.
 */
function pieceCanvas(image, box, read, margin, cap = 1600) {
  const bw = box.x1 - box.x0, bh = box.y1 - box.y0, s = Math.min(1, cap / Math.max(bw, bh));
  const m = Math.ceil(margin * Math.max(bw, bh) * s), cw = Math.ceil(bw * s) + 2 * m, ch = Math.ceil(bh * s) + 2 * m;
  const c = canvasOf(cw, ch), g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(image, box.x0, box.y0, bw, bh, m, m, bw * s, bh * s);
  if (read) {
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(read.main.mask, m + (read.bx0 - box.x0) * s, m + (read.by0 - box.y0) * s, (read.main.mask.width / read.k) * s, (read.main.mask.height / read.k) * s);
    g.globalCompositeOperation = 'source-over';
  }
  // (The colours carried out on a small copy, every empty pixel taking its filled neighbours' mean, then laid under it.)
  const sw = Math.max(2, Math.ceil(cw / 8)), sh = Math.max(2, Math.ceil(ch / 8)), small = canvasOf(sw, sh), sg = small.getContext('2d', { willReadFrequently: true });
  sg.drawImage(c, 0, 0, sw, sh);
  const img = sg.getImageData(0, 0, sw, sh), d = img.data, known = new Uint8Array(sw * sh);
  for (let i = 0; i < sw * sh; i++) {
    const a = d[i * 4 + 3];
    // (only the piece's own solid pixels: its soft edge, half the page's white, would lighten what is carried out)
    if (a < 250) continue;
    for (let q = 0; q < 3; q++) d[i * 4 + q] = Math.min(255, Math.round((d[i * 4 + q] * 255) / a));
    d[i * 4 + 3] = 255; known[i] = 1;
  }
  if (known.some(Boolean)) {
    for (let pass = 0; pass < sw + sh; pass++) {
      const next = [];
      for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
        const i = y * sw + x;
        if (known[i]) continue;
        let r = 0, gg = 0, b = 0, cnt = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= sw || ny >= sh || !known[ny * sw + nx]) continue;
          const j = (ny * sw + nx) * 4; r += d[j]; gg += d[j + 1]; b += d[j + 2]; cnt++;
        }
        if (cnt) next.push(i, r / cnt, gg / cnt, b / cnt);
      }
      if (!next.length) break;
      for (let t = 0; t < next.length; t += 4) { const i = next[t]; d[i * 4] = next[t + 1]; d[i * 4 + 1] = next[t + 2]; d[i * 4 + 2] = next[t + 3]; d[i * 4 + 3] = 255; known[i] = 1; }
    }
    sg.putImageData(img, 0, 0);
    g.globalCompositeOperation = 'destination-over';
    g.imageSmoothingEnabled = true;
    g.drawImage(small, 0, 0, cw, ch);
    g.globalCompositeOperation = 'source-over';
  }
  return { canvas: c, at: (px, py) => [(m + (px - box.x0) * s) / cw, (m + (py - box.y0) * s) / ch] };
}

/** A plain colour as a piece (a band the layout does not draw). */
function plainPiece(hex) {
  const c = canvasOf(4, 4), g = c.getContext('2d');
  g.fillStyle = hex; g.fillRect(0, 0, 4, 4);
  return { canvas: c, at: () => [0.5, 0.5] };
}

// ---------- the model's own shape ----------
/** Least-squares line v = a + b * y through the points [y, v]. */
function lineFit(pts) {
  const n = pts.length;
  if (n < 2) return { a: n ? pts[0][1] : 0, b: 0 };
  let sy = 0, sv = 0, syy = 0, syv = 0;
  for (const [y, v] of pts) { sy += y; sv += v; syy += y * y; syv += y * v; }
  const den = n * syy - sy * sy;
  const b = Math.abs(den) < 1e-12 ? 0 : (n * syv - sy * sv) / den;
  return { a: (sv - b * sy) / n, b };
}
/** Per-bin values (null where none) filled from their neighbours and smoothed a little. */
function smoothBins(v) {
  const out = v.slice(), n = v.length;
  for (let pass = 0; pass < n && out.some((x) => x == null); pass++) for (let i = 0; i < n; i++) if (out[i] == null) out[i] = out[i - 1] ?? out[i + 1] ?? null;
  return out.map((x, i) => { const a = out[Math.max(0, i - 1)] ?? x, b = out[Math.min(n - 1, i + 1)] ?? x; return x == null ? 0 : (a + 2 * x + b) / 4; });
}

/**
 * The model's pieces and measures, from its shape as built (tripomesh.js: position, uv, piece, inner): per point its part
 * ('body', 'collar', 'sleeve', 'welt', 'waist', 'cuff') and its print place; each arm's line; each band's extent.
 */
function modelOf(tripo, frame) {
  const geo = tripo.geometry, P = geo.getAttribute('position'), UV = geo.getAttribute('uv'), PC = geo.getAttribute('piece'), IN = geo.getAttribute('inner');
  const keys = tripo.partKeys ?? [], n = P.count;
  const kindOfKey = [null, ...keys.map((key) => KINDS.find(([p]) => key.startsWith(p))?.[1] ?? 'body')];
  const { minX, maxX, minY, span } = frame;
  const kind = new Array(n), fx = new Float32Array(n), fy = new Float32Array(n), back = new Uint8Array(n), inner = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const own = PC ? (PC.getZ(i) >= 0 ? PC.getX(i) : PC.getY(i)) : 0;
    let kd = own ? kindOfKey[Math.round(own)] ?? 'body' : 'body';
    if (kd === 'rib') kd = Math.abs(P.getX(i)) > CUFF_X ? 'cuff' : 'waist';
    kind[i] = kd;
    const u = UV.getX(i), v = UV.getY(i);
    back[i] = u >= 0.5 ? 1 : 0;
    fx[i] = back[i] ? maxX - (2 * u - 1) * span : minX + 2 * u * span;
    fy[i] = minY + v * span;
    inner[i] = IN && IN.getX(i) > 0.5 ? 1 : 0;
  }
  const outer = (i) => !inner[i];
  const M = { n, kind, fx, fy, back, inner, P };
  // The bodies (each half): their side seams below the underarms, top and the waistband's seam.
  M.body = [0, 1].map((half) => {
    const sides = [], ys = [], waist = [];
    for (let i = 0; i < n; i++) {
      if (back[i] !== half || !outer(i)) continue;
      if (kind[i] === 'body') { ys.push(fy[i]); if (fy[i] > 0.15 && fy[i] < 0.45) sides.push(Math.abs(fx[i])); }
      if (kind[i] === 'waist') waist.push(fy[i]);
    }
    return { XS: pct(sides, 97) || 0.25, top: pct(ys, 99.5), bottom: waist.length ? pct(waist, 95) : pct(ys, 0.5) };
  });
  // Each arm (1: the wearer's left, x > 0): its line from the wrist up (the middle of its sleeve and cuff, fitted on the
  // part that is a whole tube), the sleeve's top and its seam with the cuff, the cuff's top and bottom.
  M.arm = {};
  for (const sgn of [1, -1]) {
    const bins = new Map(), sl = [], seam = [], cuff = [];
    for (let i = 0; i < n; i++) {
      const x = P.getX(i), y = P.getY(i);
      if (Math.sign(x) !== sgn || (kind[i] !== 'sleeve' && kind[i] !== 'cuff')) continue;
      if (kind[i] === 'sleeve') { sl.push(y); if (outer(i)) seam.push(y); }
      else if (outer(i)) cuff.push(y);
      if (!outer(i) || y > 0.4) continue;
      const b = Math.floor(y / 0.02), e = bins.get(b) ?? bins.set(b, [0, 0, 0, 0]).get(b);
      e[0] += x; e[1] += P.getZ(i); e[2]++; e[3] += y;
    }
    const centres = [...bins.values()].filter((e) => e[2] >= 8).map((e) => [e[3] / e[2], e[0] / e[2], e[1] / e[2]]);
    const lx = lineFit(centres.map(([y, x]) => [y, x])), lz = lineFit(centres.map(([y, , z]) => [y, z]));
    M.arm[sgn] = { lx, lz, apex: pct(sl, 99.5), seam: pct(seam, 1), cuffTop: pct(cuff, 98), cuffBottom: pct(cuff, 2) };
  }
  // The waistband (each half): its ends on the print, and per 2 cm along it its seam (top) and its hem.
  M.waist = [0, 1].map((half) => {
    const xs = [];
    for (let i = 0; i < n; i++) if (kind[i] === 'waist' && back[i] === half && outer(i)) xs.push(fx[i]);
    const x0 = pct(xs, 1), x1 = pct(xs, 99), N = Math.max(1, Math.ceil((x1 - x0) / 0.02)), tops = Array.from({ length: N }, () => []);
    for (let i = 0; i < n; i++) if (kind[i] === 'waist' && back[i] === half && outer(i)) tops[Math.min(N - 1, Math.max(0, Math.floor((fx[i] - x0) / 0.02)))].push(fy[i]);
    return { x0, x1, N, top: smoothBins(tops.map((t) => (t.length > 3 ? pct(t, 95) : null))), hem: smoothBins(tops.map((t) => (t.length > 3 ? pct(t, 5) : null))) };
  });
  // The collar: round the neck from its middle (0 the front, the wearer's left first), per 10 degrees its foot and top.
  {
    let cx = 0, cz = 0, cn = 0;
    for (let i = 0; i < n; i++) if (kind[i] === 'collar') { cx += P.getX(i); cz += P.getZ(i); cn++; }
    cx /= cn || 1; cz /= cn || 1;
    const psi = (i) => { const a = Math.atan2(P.getX(i) - cx, P.getZ(i) - cz); return a < 0 ? a + 2 * Math.PI : a; };
    const ps = [], bins = Array.from({ length: 36 }, () => []);
    for (let i = 0; i < n; i++) if (kind[i] === 'collar') { const a = psi(i); ps.push(a); if (outer(i)) bins[Math.min(35, Math.floor((a / (2 * Math.PI)) * 36))].push(P.getY(i)); }
    // (Across the collar: how far each point is from its foot (its seam with the body, the points next to that line), as a
    // part of the collar's height; its ends lie down on the chest, where its height above the foot says nothing.)
    const foot = [];
    for (let i = 0; i < n; i++) if (kind[i] === 'collar' && PC && Math.abs(PC.getZ(i)) < 1.6) foot.push(i);
    const up = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      if (kind[i] !== 'collar') continue;
      let best = Infinity;
      for (const j of foot) { const d = (P.getX(i) - P.getX(j)) ** 2 + (P.getY(i) - P.getY(j)) ** 2 + (P.getZ(i) - P.getZ(j)) ** 2; if (d < best) best = d; }
      up[i] = Math.sqrt(best);
    }
    const ups = []; for (let i = 0; i < n; i++) if (kind[i] === 'collar' && outer(i)) ups.push(up[i]);
    M.collarUp = up; M.collarH = pct(ups, 98) || 0.05;
    M.collar = { cx, cz, psi, from: pct(ps, 0.5), to: pct(ps, 99.5), top: smoothBins(bins.map((b) => (b.length > 3 ? pct(b, 95) : null))), foot: smoothBins(bins.map((b) => (b.length > 3 ? pct(b, 5) : null))) };
  }
  return M;
}
const MODELS = new WeakMap();

// ---------- drawing ----------
/**
 * The print atlas of the varsity model under a factory print layout: a canvas (painter.canvas's size) with every layout piece
 * on its piece of the model, and what the layout gave: { canvas, bands: which bands it draws, snaps: its buttons' colour }.
 * `panels`: the layout's panels (layout.js findPanels, named front, back, sleeveL, sleeveR; the bands drawn next to them are
 * part of them); `painter`: the part's painter (its frame and canvas); `tripo`: the part's model (tripomesh.js tripoGarment);
 * `plain`: the colour of a band the layout does not draw.
 */
export function varsityLayout(renderer, image, panels, painter, tripo, plain = '#000000') {
  const byRole = Object.fromEntries(panels.filter((p) => p.role !== 'none').map((p) => [p.role, p]));
  const probe = canvasOf(64, 64), pg = probe.getContext('2d', { willReadFrequently: true });
  pg.drawImage(image, 0, 0, 64, 64);
  const bg = pageBackground(pg.getImageData(0, 0, 64, 64).data, 64, 64);
  const read = {};
  for (const role of ['front', 'back', 'sleeveL', 'sleeveR']) if (byRole[role]) read[role] = readPanel(image, byRole[role], bg);
  const M = MODELS.get(tripo.geometry) ?? MODELS.set(tripo.geometry, modelOf(tripo, painter.frame)).get(tripo.geometry);

  // The pieces: each with its canvas and where on it a point of the model goes.
  const pieces = {};
  const fallback = plainPiece(plain);
  // (The front's buttons and pocket slits: the model's own snaps and welt pockets take their colours, and they are not
  // printed as well.)
  const marks = read.front ? frontMarks(read.front, ((s) => (s[0] + s[1]) / 2)(bodySides(read.front))) : null;
  const bodyPiece = (role, half) => {
    const r = read[role];
    if (!r) return null;
    const B = M.body[half], [xl, xr] = bodySides(r), cxp = (xl + xr) / 2, sx = (xr - xl) / 2 / B.XS, sy = (r.main.y1 - r.main.y0) / (B.top - B.bottom);
    const pc = pieceCanvas(image, r.main, r, 0.25, 1400);
    if (role === 'front' && marks && (marks.buttons.length || marks.slits.length)) {
      const g = pc.canvas.getContext('2d'), cw = pc.canvas.width, ch = pc.canvas.height;
      g.fillStyle = marks.body;
      for (const m of [...marks.buttons, ...marks.slits]) {
        const [ax, ay] = pc.at(m.x0, m.y0), [bx, by] = pc.at(m.x1, m.y1), ex = 0.2 * (bx - ax) * cw + 2, ey = 0.2 * (by - ay) * ch + 2;
        g.beginPath(); g.ellipse(((ax + bx) / 2) * cw, ((ay + by) / 2) * ch, ((bx - ax) / 2) * cw + ex, ((by - ay) / 2) * ch + ey, 0, 0, 2 * Math.PI); g.fill();
      }
    }
    // (Front as seen from the front: the wearer's right (x < 0) on the left; back as seen from behind.)
    return { ...pc, place: (i) => pc.at(cxp + (half ? -1 : 1) * M.fx[i] * sx, r.main.y0 + (B.top - M.fy[i]) * sy) };
  };
  pieces.bodyF = bodyPiece('front', 0) ?? bodyPiece('back', 0);
  pieces.bodyB = bodyPiece('back', 1) ?? bodyPiece('front', 1);
  // (Each arm: the angle round its line, 0 its outer side, positive to the front; along it from the sleeve's top to its cuff
  // seam. A sleeve laid outside up: its middle is the arm's outer side, its front is its left half on the wearer's left
  // sleeve, its right half on the right sleeve.)
  const armAt = (i, sgn) => {
    const A = M.arm[sgn], y = M.P.getY(i), cx = A.lx.a + A.lx.b * y, cz = A.lz.a + A.lz.b * y;
    const th = Math.atan2(M.P.getZ(i) - cz, (M.P.getX(i) - cx) * sgn);
    return { u: 0.5 - (sgn * th) / (2 * Math.PI), y };
  };
  const sleevePiece = (role, sgn) => {
    const r = read[role];
    if (!r) return null;
    const A = M.arm[sgn], top = r.main.y0, bot = r.main.y1;
    // (The sleeve's widest row in its top half: its underarm; above it the cap keeps that width, so the cap's own edge stays
    // where it is drawn and the arm's points beside it take the sleeve's edge colour.)
    let wide = null;
    for (let t = 0; t <= 0.5; t += 0.01) { const row = rowAt(r, top + t * (bot - top)); if (row && (!wide || row[1] - row[0] > wide.w)) wide = { t, w: row[1] - row[0], c: (row[0] + row[1]) / 2 }; }
    const pc = pieceCanvas(image, r.main, r, 0.25, 1400);
    return { ...pc, place: (i) => {
      const { u, y } = armAt(i, sgn), v = (A.apex - y) / (A.apex - A.seam), py = top + v * (bot - top), row = rowAt(r, py);
      const c = v < (wide?.t ?? 0) || !row ? wide?.c ?? (r.main.x0 + r.main.x1) / 2 : (row[0] + row[1]) / 2, w = v < (wide?.t ?? 0) || !row ? wide?.w ?? r.main.x1 - r.main.x0 : row[1] - row[0];
      return pc.at(c + (u - 0.5) * w, py);
    } };
  };
  pieces.sleeveL = sleevePiece('sleeveL', 1) ?? sleevePiece('sleeveR', 1);
  pieces.sleeveR = sleevePiece('sleeveR', -1) ?? sleevePiece('sleeveL', -1);
  const bands = { collar: !!read.front?.top, waist: !!(read.front?.bottom || read.back?.bottom), cuffs: !!(read.sleeveL?.bottom || read.sleeveR?.bottom) };
  const bandPiece = (box) => (box ? pieceCanvas(image, box, null, 0.15, 1400) : null);
  const cuffPiece = (box, sgn) => {
    const pc = bandPiece(box);
    if (!pc) return null;
    const A = M.arm[sgn];
    return { ...pc, place: (i) => { const { u, y } = armAt(i, sgn); return pc.at(box.x0 + clamp01(u) * (box.x1 - box.x0), box.y0 + clamp01((A.cuffTop - y) / (A.cuffTop - A.cuffBottom)) * (box.y1 - box.y0)); } };
  };
  pieces.cuffL = cuffPiece(read.sleeveL?.bottom ?? read.sleeveR?.bottom, 1);
  pieces.cuffR = cuffPiece(read.sleeveR?.bottom ?? read.sleeveL?.bottom, -1);
  const waistPiece = (box, half) => {
    const pc = bandPiece(box);
    if (!pc) return null;
    const Wb = M.waist[half];
    return { ...pc, place: (i) => {
      const a = (M.fx[i] - Wb.x0) / (Wb.x1 - Wb.x0), b = Math.min(Wb.N - 1, Math.max(0, Math.floor((M.fx[i] - Wb.x0) / 0.02))), t = Wb.top[b], h = Wb.hem[b];
      // (Front as seen from the front, back as seen from behind.)
      return pc.at(box.x0 + clamp01(half ? 1 - a : a) * (box.x1 - box.x0), box.y0 + clamp01((t - M.fy[i]) / Math.max(0.005, t - h)) * (box.y1 - box.y0));
    } };
  };
  pieces.waistF = waistPiece(read.front?.bottom ?? read.back?.bottom, 0);
  pieces.waistB = waistPiece(read.back?.bottom ?? read.front?.bottom, 1);
  pieces.collar = (() => {
    const box = read.front?.top, pc = bandPiece(box);
    if (!pc) return null;
    const C = M.collar;
    return { ...pc, place: (i) => {
      const a = C.psi(i), b = Math.min(35, Math.floor((a / (2 * Math.PI)) * 36)), t = C.top[b], f = C.foot[b];
      // (along the band: its middle third, where its stripes run whole)
      return pc.at(box.x0 + (0.35 + 0.3 * clamp01((a - C.from) / (C.to - C.from))) * (box.x1 - box.x0), // (Up from its foot by distance only near its ends, which lie down on the chest; round the back by height, which runs level.)
      box.y0 + (M.collarUp && Math.min(a - C.from, C.to - a) < 0.9 ? 1 - clamp01(M.collarUp[i] / M.collarH) : clamp01((t - M.P.getY(i)) / Math.max(0.005, t - f))) * (box.y1 - box.y0));
    } };
  })();

  // The model's print places under the layout: its own, each piece of the layout packed on the atlas and every point given the
  // place of its own piece (data only: the shape is untouched). The model's print places from the made pattern lie folded in
  // places (a sleeve's front and back over each other, the collar's ends over the chest), so one place on them cannot show
  // two things; each point here has its own.
  const geo = tripo.geometry, W = painter.canvas.width, H = painter.canvas.height;
  // (The welt pockets' trims, which reach round onto the sides, in the front's own colour; the slits print where the layout draws them.)
  pieces.welt = marks ? plainPiece(marks.body) : null;
  const pieceFor = (kd, i) => (kd === 'welt' && pieces.welt ? pieces.welt : kd === 'body' || kd === 'welt' ? (M.back[i] ? pieces.bodyB : pieces.bodyF) : kd === 'sleeve' ? (M.P.getX(i) > 0 ? pieces.sleeveL : pieces.sleeveR) : kd === 'cuff' ? (M.P.getX(i) > 0 ? pieces.cuffL : pieces.cuffR) : kd === 'waist' ? (M.back[i] ? pieces.waistB : pieces.waistF) : pieces.collar) ?? (kd === 'sleeve' ? (M.back[i] ? pieces.bodyB : pieces.bodyF) : null) ?? fallback;
  const used = new Map();
  for (let i = 0; i < M.n; i++) { const p = pieceFor(M.kind[i], i); if (!used.has(p)) used.set(p, null); }
  // (Shelf packing at one scale that fits them all, a 6 px gap.)
  const list = [...used.keys()], gap = 6;
  let k = 1;
  const pack = (k) => { let x = gap, y = gap, row = 0; const at = []; for (const p of list) { const w = Math.ceil(p.canvas.width * k), h = Math.ceil(p.canvas.height * k); if (x + w + gap > W) { x = gap; y += row + gap; row = 0; } at.push([x, y, w, h]); x += w + gap; row = Math.max(row, h); } return y + row + gap <= H ? at : null; };
  let rects = null;
  for (k = Math.min(1, W / Math.max(...list.map((p) => p.canvas.width))); k > 0.02 && !(rects = pack(k)); k *= 0.95);
  const out = canvasOf(W, H), og = out.getContext('2d');
  og.imageSmoothingQuality = 'high';
  list.forEach((p, j) => { const [x, y, w, h] = rects[j]; og.drawImage(p.canvas, x, y, w, h); used.set(p, rects[j]); });
  // (A triangle across two pieces: its corners all placed by the piece most of them are on, copies made of corners shared with
  // another piece, so no triangle stretches across the atlas.)
  const index = geo.getIndex(), idx = Array.from(index.array), own = new Array(M.n), extra = [];
  for (let i = 0; i < M.n; i++) own[i] = pieceFor(M.kind[i], i);
  const copies = new Map();
  // (Done once per built model: a second layout on it keeps those copies.)
  if (M.extra) extra.push(...M.extra.map(([v, lead]) => [v, own[lead]]));
  else for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = idx.slice(t, t + 3), pa = own[a], pb = own[b], pc2 = own[c];
    if (pa === pb && pb === pc2) continue;
    const lead = pa === pb || pa === pc2 ? a : pb === pc2 ? b : a, want = own[lead];
    for (let j = 0; j < 3; j++) {
      const v = idx[t + j];
      if (own[v] === want) continue;
      const key = `${v}:${list.indexOf(want)}`;
      if (!copies.has(key)) { copies.set(key, M.n + extra.length); extra.push([v, want, lead]); }
      idx[t + j] = copies.get(key);
    }
  }
  const N = M.n + extra.length, uv = new Float32Array(N * 2);
  const put = (j, i, p) => { const [x, y, w, h] = used.get(p), [s, q] = p.place ? p.place(i) : p.at(); uv[j * 2] = (x + clamp01(s) * w) / W; uv[j * 2 + 1] = 1 - (y + clamp01(q) * h) / H; };
  for (let i = 0; i < M.n; i++) put(i, i, own[i]);
  extra.forEach(([v, p], k) => put(M.n + k, v, p));
  const fresh = !M.extra;
  if (fresh) M.extra = extra.map(([v, , lead]) => [v, lead]);
  if (fresh && extra.length) for (const [name, attr] of Object.entries(geo.attributes)) {
    if (name === 'uv' || name === 'uvBody' || name === 'uvHalf') continue;
    const sz = attr.itemSize, arr = new attr.array.constructor(N * sz);
    arr.set(attr.array.subarray(0, M.n * sz));
    extra.forEach(([v], k) => { for (let c = 0; c < sz; c++) arr[(M.n + k) * sz + c] = attr.array[v * sz + c]; });
    geo.setAttribute(name, new THREE.BufferAttribute(arr, sz, attr.normalized));
  }
  if (fresh) geo.setIndex(N > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
  for (const name of ['uv', 'uvBody', 'uvHalf']) if (name === 'uv' || geo.getAttribute(name)) geo.setAttribute(name, new THREE.BufferAttribute(uv.slice(), 2));
  const data = og.getImageData(0, 0, W, H);
  bleed(data.data, W, H, 4);
  og.putImageData(data, 0, 0);
  return { canvas: out, bands, body: marks?.body ?? null, snaps: marks ? (marks.buttons.length ? marks.buttonColour : marks.body) : null };
}
/* FIXER21-FIT: shared with fitlayout.js (the one upload path) */
export { pageBackground, readPanel, rowAt, pieceCanvas, plainPiece, canvasOf, frontMarks, bodySides };
