// Paints the kit's print atlas: front panel on the left half, back panel
// (mirrored so it reads correctly from behind) on the right half. Everything
// is drawn in garment coordinates (metres), so placement is exact.

import { zoneRects, zonePolys, zoneOutlines, COMPRESSION_PIPING, NFL_PANEL, POCKET, hasPocket, isHoodie, isTrack, isDress, KANGAROO, kangarooEdge, HOOD_TOP, partRegion, TOP_PARTS, SHORTS_PARTS, modelPanelOutline, modelPanel } from './zones.js';
import { POCKET_ZIP, pocketZipX } from './trackjacket.js';
import { dressDesign, paintDressBleed, paintDressPanels, paintDressYoke, paintDressBinding, paintDressTabs, dressSeams, dressModel } from './netballdress.js';
import { isVarsity, varsityTailoring, paintVarsity, paintVarsityMarks } from './varsity.js';

/** The tops with set-in or raglan sleeves. */
const SLEEVED = ['jersey', 'nfljersey', 'shooting-shirt', 'tee', 'raglan', 'polo', 'pocketpolo', 'hoodie', 'ziphoodie', 'trackjacket', 'varsity', 'compression'];

/**
 * The chest pocket's outline (zones.js POCKET) in garment metres on the current transform: from the top's inner
 * corner down, round the rounded bottom corners and up to the top's outer corner, `d` metres inside its edge (closed
 * along the top when `close`).
 */
function pocketPath(c, d = 0, close = true) {
  const { x0, x1, top, bottom, corner } = POCKET, r = Math.max(0.001, corner - d);
  c.moveTo(x0 + d, top);
  c.lineTo(x0 + d, bottom + corner);
  c.arcTo(x0 + d, bottom + d, x0 + corner, bottom + d, r);
  c.lineTo(x1 - corner, bottom + d);
  c.arcTo(x1 - d, bottom + d, x1 - d, bottom + corner, r);
  c.lineTo(x1 - d, top);
  if (close) c.closePath();
}
import { RAGLAN, raglanSeam } from './layout-warp.js';
import { paintCollarPrint, collarColours } from './rugbycollars.js';
import { SHOOT_MARKS, SHOOT_CREST, shootSeam, shootNeckline, paintShootCuffs, drawShards } from './shootingshirt.js';
import { drawWord } from './wordart.js';
import { BRAND_WORDMARK, BRAND_MARK } from './brandmarks.js';
import { JERSEY_BLADES, SHORTS_BLADES } from './jerseyblades.js';
import { paintJerseySweeps, paintSingletFlows } from './jerseysweeps.js';
import { SOCK_PARTS, paintSocks, sockTailoring, paintSockMarks, setSockLayout } from './sockprint.js';
import { paintPieceParts, paintPantsLook, pieceMask, pieceErase, PANTS_PARTS } from './piecepaint.js';
import { SKIRT_PARTS, paintSkirt, skirtTailoring, paintSkirtMarks } from './skirtprint.js';
import { paintTrackPants, paintTrackPantsMarks } from './trackpants.js';
import { BBALL_PARTS, paintBball, bballTailoring, paintBballMarks, bballZonePath, bballBleed } from './bballprint.js';
import { CAP_PARTS, paintCap, capTailoring, paintCapMarks } from './capprint.js';
import { CAP_C, CAP_BAND, BRIM_GAP } from './cap.js'; // FIXER33-CAPWRAP (fullPrint: the cap's crown is one ring)
import { BEANIE_C } from './beanie.js'; import { HAT_C, HAT_UNDER } from './bucket.js'; // FIXER40-HATWRAP (fullPrint: the hats' rings)
import { TRIBAL } from './tribal.js';
import { HAT_PARTS, paintHat, hatTailoring, paintHatMarks } from './hatprint.js';
// The beanie (CP1 2026-11-02): its own print (beanieprint.js).
import { BEANIE_PARTS, paintBeanie, beanieTailoring, paintBeanieMarks } from './beanieprint.js';

/**
 * A hoodie's kangaroo pocket outline (zones.js KANGAROO) in garment metres, `d` metres inside its edge: the whole
 * pocket, or one half of a split (zip) one (`sgn` +1 / -1). Its curved hand openings run from the top's corners down
 * the sides.
 */
function kangarooPath(c, d = 0, sgn = 0) {
  const K = KANGAROO, steps = 16, inner = K.zipGap + d;
  const side = (s) => {
    const out = [];
    for (let k = 0; k <= steps; k++) { const y = K.top - d - ((K.top - K.bottom - 2 * d) * k) / steps; out.push([s * (kangarooEdge(y) - d), y]); }
    return out;
  };
  const pts = sgn === 0 ? [...side(1), ...side(-1).reverse()]
    : [[sgn * inner, K.top - d], ...side(sgn), [sgn * inner, K.bottom + d]];
  pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
}
/** The kangaroo pocket's halves (one when it is whole). */
const kangarooSides = (kind) => (kind === 'ziphoodie' ? [1, -1] : [0]);
/** The hand opening's edge on one side (sgn), `d` metres inside it. */
function openingPath(c, sgn, d = 0) {
  const K = KANGAROO;
  for (let k = 0; k <= 16; k++) {
    const y = K.top - ((K.top - K.openBottom) * k) / 16, x = sgn * (kangarooEdge(y) - d);
    k ? c.lineTo(x, y) : c.moveTo(x, y);
  }
}

/**
 * The track jacket's panel lines (right half, garment metres; mirrored with `dir`): the shoulder and sleeve panel's
 * lower edge, from the neck over the shoulder and down the sleeve to the cuff, and the side panel's inner edge, from
 * the underarm down to the hem. Shared by the paint and the stitching.
 */
function trackShoulderLine(c, dir, d = 0, move = true) {
  if (move) c.moveTo(dir * 0.075, 0.745 - d); else c.lineTo(dir * 0.075, 0.745 - d);
  c.quadraticCurveTo(dir * 0.17, 0.69 - d, dir * 0.258, 0.622 - d);
  c.lineTo(dir * 0.65, 0.245 - d);
}
function trackSideLine(c, dir, d = 0, move = true) {
  if (move) c.moveTo(dir * (0.256 - d), 0.53); else c.lineTo(dir * (0.256 - d), 0.53);
  c.quadraticCurveTo(dir * (0.2 - d), 0.3, dir * (0.212 - d), -0.01);
}
/** A side pocket's zip line on the front (trackjacket.js POCKET_ZIP), moved `d` metres square to it (+ outwards). */
function trackPocketLine(c, sgn, d = 0) {
  const [, yb] = POCKET_ZIP.bottom, [, yt] = POCKET_ZIP.top;
  const dx = pocketZipX(sgn, yt) - pocketZipX(sgn, yb), dy = yt - yb, l = Math.hypot(dx, dy);
  const nx = (sgn * dy) / l, ny = (-sgn * dx) / l;   // square to the zip, away from the middle
  c.moveTo(pocketZipX(sgn, yb) + nx * d, yb + ny * d);
  c.lineTo(pocketZipX(sgn, yt) + nx * d, yt + ny * d);
}

/** How far the dress's heights are above a top's (its shoulder seam at 0.88, a singlet's at 0.738): its marks sit as
 *  far below its shoulders as a singlet's. */
const DRESS_RAISE = 0.142;

const loadImage = (src) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    const timer = setTimeout(() => reject(new Error('Artwork took too long to load.')), 15000);
    img.onload = () => { clearTimeout(timer); resolve(img); };
    img.onerror = () => { clearTimeout(timer); reject(new Error('Unable to read artwork.')); };
    img.src = src;
  });

/**
 * A pattern picture decoded once (the last 4 kept; LIVEFIX L1 2026-11-12): a new Pattern colour re-tints it (stencil, at
 * every repaint while the colour changes) without decoding the picture again.
 */
const patternPictures = new Map();
function patternPicture(src) {
  if (!patternPictures.has(src)) {
    if (patternPictures.size >= 4) patternPictures.delete(patternPictures.keys().next().value);
    patternPictures.set(src, loadImage(src).catch((error) => { patternPictures.delete(src); throw error; }));
  }
  return patternPictures.get(src);
}

/** Black-on-white AI artwork → a stencil tinted in `color`. */
/**
 * The picture's own print (task 9.116): a full-colour patch cut from an AI design picture, marked by the hosts with two
 * exact pixels at its top left (PRINT_MARK, a lossless PNG). Returns it as a canvas (repeated as it is, so diagonal
 * graphics keep their direction), or null for any other pattern picture (those stay one-colour stencils).
 */
export const PRINT_MARK = [[3, 222, 177], [17, 61, 233]];
async function printTile(src) {
  const img = await patternPicture(src);
  if (img.width < 8 || img.height < 8) return null;
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  // (Read back on the CPU: willReadFrequently, LIVEFIX L1.)
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  const px = g.getImageData(0, 0, 2, 1).data;
  if (!PRINT_MARK.every(([r, gr, b], i) => px[i * 4] === r && px[i * 4 + 1] === gr && px[i * 4 + 2] === b)) return null;
  // The two marker pixels take their neighbours' colour.
  g.drawImage(img, 0, 1, 2, 1, 0, 0, 2, 1);
  // Seamless: the patch shifted by half (its edges meet its middle, so they continue across a repeat), with the patch
  // itself over it, fading out towards its own edges.
  const w = c.width, h = c.height, out = document.createElement('canvas');
  out.width = w; out.height = h;
  const o = out.getContext('2d');
  for (const [dx, dy] of [[-w / 2, -h / 2], [w / 2, -h / 2], [-w / 2, h / 2], [w / 2, h / 2]]) o.drawImage(c, dx, dy);
  const fade = (x1, y1) => {
    const ramp = g.createLinearGradient(0, 0, x1, y1);
    ramp.addColorStop(0, 'rgba(0,0,0,0)'); ramp.addColorStop(0.3, 'rgba(0,0,0,1)');
    ramp.addColorStop(0.7, 'rgba(0,0,0,1)'); ramp.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalCompositeOperation = 'destination-in';
    g.fillStyle = ramp;
    g.fillRect(0, 0, w, h);
  };
  fade(w, 0);
  fade(0, h);
  g.globalCompositeOperation = 'source-over';
  o.drawImage(c, 0, 0);
  return out;
}

/** A zone value that is an uploaded pattern picture (a data URL or a local image URL) rather than a pattern name. */
/** Clips `g` (in garment metres) to a part's region (zones.js partRegion): its outlines, less each group cut out. */
function regionClip(g, region) {
  const trace = (poly) => { poly.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); };
  g.beginPath();
  // (Each outline its own way round: with the nonzero rule overlapping outlines add up.)
  for (const poly of region.keep) trace(clockwise(poly));
  g.clip();
  for (const group of region.cut) {
    if (!group.length) continue;
    g.beginPath();
    g.rect(-5, -5, 10, 10);
    for (const poly of group) trace(poly);
    g.clip('evenodd');
  }
}
/** An outline turned one way round (for the nonzero rule). */
function clockwise(poly) {
  let area = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) area += (poly[j][0] - poly[i][0]) * (poly[j][1] + poly[i][1]);
  return area < 0 ? [...poly].reverse() : poly;
}

const isPicture = (v) => typeof v === 'string' && (v.startsWith('data:image/') || v.startsWith('/') || v.startsWith('http'));

async function stencil(src, color) {
  const img = await patternPicture(src);
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  // (LIVEFIX L1 2026-11-12: read and written back on the CPU (willReadFrequently), not copied back from the graphics card;
  // with an AI pattern this runs at every repaint while the Pattern colour changes.)
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  const data = g.getImageData(0, 0, c.width, c.height);
  const [r, gr, b] = hexRgb(color);
  for (let i = 0; i < data.data.length; i += 4) {
    const lum = (data.data[i] * 0.299 + data.data[i + 1] * 0.587 + data.data[i + 2] * 0.114) / 255;
    data.data[i] = r;
    data.data[i + 1] = gr;
    data.data[i + 2] = b;
    data.data[i + 3] = Math.round(Math.min(1, Math.max(0, (0.85 - lum) / 0.6)) * 255);
  }
  g.putImageData(data, 0, 0);
  return c;
}

const hexRgb = (hex) => {
  const v = parseInt(hex.replace('#', ''), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
};

/**
 * The pattern's own colour (design.patternColor) when the user chose it (design.patternColorOwn: the Colours panel's
 * Pattern tab, or a tap on the pattern): the built-in patterns and the area patterns are then painted in it. Without
 * it, as before: the whole-garment pattern in a mix of the Primary and Secondary, the area patterns in the Secondary.
 */
export const ownPatternInk = (design) => (design.patternColorOwn && HEX.test(design.patternColor ?? '') ? design.patternColor : null);
/** The area patterns' ink: the pattern's own colour, else the Secondary (as before). */
const zoneInk = (design) => ownPatternInk(design) ?? design.secondary;

const mix = (a, b, t) => {
  const [r1, g1, b1] = hexRgb(a), [r2, g2, b2] = hexRgb(b);
  const m = (x, y) => Math.round(x + (y - x) * t);
  return `rgb(${m(r1, r2)},${m(g1, g2)},${m(b1, b2)})`;
};

/** Contrast bands along the finished edges (metres): kept narrow, the same width at the hem
 *  (and leg hems) and round the sleeve ends, and even all the way round. */
/** The football jersey's numbers' font (square block numerals, built into the viewer) and its yoke seam's height. */
const NFL_FONT = 'JerseyBlock';
/** The football jersey's numbers drawn this much narrower (their height kept), as the client's pictures' numerals (FX3). */
const NFL_SQUEEZE = 0.78;
/** A text object's own font (design.layers[].font, FX3): only a font the viewer carries (the jersey numerals). */
export const LAYER_FONTS = [NFL_FONT];
const layerFont = (layer) => (LAYER_FONTS.includes(layer?.font) ? layer.font : null);
export const NFL_YOKE = 0.612;
const HEM_BAND = 0.009, CUFF_BAND = 0.009, NFL_CUFF_BAND = 0.02;
/** The Practice Jersey's shoulder stripe (texture.js paintNflTrims, FX3): its middle line on the +x side, [x, y, width]
 *  in metres, from over the shoulder's top down along the armhole to the underarm. */
const NFL_STRIPE = [[0.178, 0.738, 0.05], [0.218, 0.69, 0.066], [0.252, 0.645, 0.072], [0.268, 0.6, 0.062], [0.268, 0.56, 0.046], [0.26, 0.535, 0.024]];
/** A band along a smooth curve through `pts` ([x, y, width]), its width eased between them: the outline, one edge
 *  then back along the other. */
function taperedBand(pts, steps = 8) {
  const at = (i) => pts[Math.max(0, Math.min(pts.length - 1, i))];
  const line = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let s = 0; s < steps || (i === pts.length - 2 && s === steps); s++) {
      const t = s / steps, t2 = t * t, t3 = t2 * t;
      line.push([0, 1, 2].map((k) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)));
    }
  }
  const side = (k) => line.map(([x, y, w], i) => {
    const [ax, ay] = line[Math.max(0, i - 1)], [bx, by] = line[Math.min(line.length - 1, i + 1)];
    const dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy) || 1;
    return [x - (k * dy * w) / 2 / d, y + (k * dx * w) / 2 / d];
  });
  return [...side(1), ...side(-1).reverse()];
}
/** The track jacket's sleeve sponsor: on the wearer's right sleeve panel (front), along the arm. */
const TRACK_SPONSOR = { side: 'front', x: -0.38, y: 0.528, rot: -46 };


/** The cover-stitch's look (stitches()): its shadow, the thread and a highlight, each [dx, dy, style, width]. */
const STITCH_TONE = [[.00035, -.00045, 'rgba(0,0,0,0.42)', .0012], [0, 0, 'rgba(255,255,255,0.2)', .001], [-.00018, .00022, 'rgba(255,255,255,0.34)', .00045]];
/** The compression top's dark thread, tone on tone, as the client's picture (FX3; as the skirt's and the cap's). */
const COMPRESSION_THREAD = [[0.00035, -0.00045, 'rgba(0,0,0,0.55)', 0.0013], [0, 0, 'rgba(0,0,0,0.35)', 0.001], [-0.00018, 0.00022, 'rgba(255,255,255,0.1)', 0.00045]];
const HEX = /^#[0-9a-f]{6}$/i;
/**
 * A colour zone's gradient fill, or null when the zone is a solid colour. The Primary zone keeps the original
 * `design.gradient` ({ from, to, angle }); Secondary and Pattern use `design.gradients[slot]`. Any gradient may carry
 * `stops` ([{ color, at 0..1 }], two or more, e.g. Sunset's orange, pink and purple); without them it runs from `from`
 * to `to`.
 */
export function zoneGradient(design, slot) {
  const gradient = slot === 'main' ? design.gradient : design.gradients?.[slot];
  if (!gradient || typeof gradient !== 'object') return null;
  let stops = Array.isArray(gradient.stops)
    ? gradient.stops.filter((s) => s && HEX.test(s.color)).map((s) => ({ color: s.color, at: Math.min(1, Math.max(0, Number(s.at) || 0)) }))
    : [];
  if (stops.length < 2) {
    if (!HEX.test(gradient.from ?? '') || !HEX.test(gradient.to ?? '')) return null;
    stops = [{ color: gradient.from, at: 0 }, { color: gradient.to, at: 1 }];
  }
  stops.sort((a, b) => a.at - b.at);
  return { stops, angle: Number(gradient.angle) || 0 };
}

/** Whether a picture fills its box (its four corners solid), so it can be a badge with a stitched edge. */
function opaqueCorners(img) {
  try {
    const c = document.createElement('canvas'); c.width = c.height = 8;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, 8, 8);
    const d = g.getImageData(0, 0, 8, 8).data;
    return [0, 7, 56, 63].every((i) => d[i * 4 + 3] > 230);
  } catch { return false; }
}

/**
 * The Swirl pattern's maze (alpha only, x -0.5..0.5 by y 0..0.82 at 1024 px a metre), made once. `sleeve`: the maze
 * for the shoulders reaching over the top of a bare sleeve (FX3, the client's football and hockey jersey picture): strong
 * over the shoulder and along the sleeve's top, fading out two thirds of the way to the cuff, the underside plain.
 */
const swirlCache = new Map();
let tribalCells = null;
/** The football / hockey jersey's labyrinth at a print point (|x|, y): 1 a blue worm, 0 a black line (tribal.js). */
function tribalAt(x, y) {
  const { n, cell, x0, y1, cut, data } = TRIBAL;
  if (!tribalCells) {
    const bytes = Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0));
    tribalCells = new Float32Array(n * n);
    for (let k = 0; k < n * n; k++) tribalCells[k] = ((bytes[k >> 1] >> ((k & 1) * 4)) & 15) / 15;
  }
  // (Periodic: the labyrinth repeats without a seam.)
  const px = (((x - x0) / cell) % n + n) % n, py = (((y1 - y) / cell) % n + n) % n;
  const i = Math.floor(px), j = Math.floor(py), fx = px - i, fy = py - j, i1 = (i + 1) % n, j1 = (j + 1) % n;
  const at = (u, v) => tribalCells[v * n + u];
  const t = (at(i, j) * (1 - fx) + at(i1, j) * fx) * (1 - fy) + (at(i, j1) * (1 - fx) + at(i1, j1) * fx) * fy;
  return t > cut + 0.02 ? 0 : t < cut - 0.02 ? 1 : (cut + 0.02 - t) / 0.04;   // sharp edges
}
/** The Swirl's raglan line on a sleeved top, from the collar (x 0.058) down to the underarm (FN2 2026-10-30). */
function swirlRaglan(g, dir) {
  g.lineTo(dir * 0.058, 0.69);
  g.quadraticCurveTo(dir * 0.15, 0.62, dir * 0.262, 0.54);
}
function swirlMask(sleeve = false) {
  if (swirlCache.has(sleeve)) return swirlCache.get(sleeve);
  const W = 1024, H = 840, c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const cg = c.getContext('2d'), img = cg.createImageData(W, H), d = img.data;
  // Waves of one length (about 3 cm) in many directions: the zero lines of their sum wind like a maze.
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const waves = [];
  for (let i = 0; i < 14; i++) {
    const a = 0.7 + (rnd() - 0.5) * 1.8, k =   // (FN2: directions within about 50 degrees either way, so the worms run long and flowing, as the tile)
      (2 * Math.PI) / (0.03 * (0.85 + rnd() * 0.3));   // (FN2: fat worms, as the tile's close-up)
    waves.push([Math.cos(a) * k, Math.sin(a) * k, rnd() * Math.PI * 2]);
  }
  for (let j = 0; j < H; j++) {
    const y = 0.82 - (j / H) * 0.82;
    // Full strength above y 0.72, fading to under half by y 0.46 (the picture's dark lower sleeve and chest).
    const fade = 0.45 + 0.55 * Math.min(1, Math.max(0, (y - 0.46) / 0.26));
    for (let i = 0; i < W; i++) {
      const x = -0.5 + i / 1024;
      let f = 0;
      for (const [kx, ky, ph] of waves) f += Math.cos(kx * x + ky * y + ph);
      // (FN2 2026-10-30, the tile's close-up: a mostly blue panel of fat worms, split by thin black winding lines
      // along the zero lines.)
      const v = Math.abs(f) / 3.74;
      // (FN2 2026-10-30, the user's images/266-267 and the coordinator: on a bare sleeve, the football / hockey jersey's
      // look, the tile's dense labyrinth of narrow blue worms and thin black lines (tribal.js), not the maze.)
      const a = sleeve ? tribalAt(Math.abs(x), y) : v < 0.3 ? 0 : v < 0.36 ? (v - 0.3) / 0.06 : 1;
      // (FN2 2026-10-30, the user's images/261: the sleeve's fade-outs left a black band across the arm. As the tile,
      // the maze now runs evenly over the whole shoulder piece and sleeve, front and back, with no break.)
      // (FN2, the user's images/263: as the tile, it ends 60 % of the way down the sleeve from the shoulder, in a clean
      // line straight across, the rest of the sleeve plain black down to the cuff. s: along the sleeve, garment.js.)
      const along = (Math.abs(x) - 0.258) * 0.84 - (y - 0.61) * 0.546;
      // (On the sleeve it ends 60 % of the way down in a thin blue outline, a thin black gap inside it, as the tile.)
      const val = !sleeve ? a * fade : along > 0.0975 ? 0 : along > 0.0945 ? 1 : along > 0.0925 ? 0 : a;
      d[(j * W + i) * 4 + 3] = Math.round(val * 255);
    }
  }
  cg.putImageData(img, 0, 0);
  swirlCache.set(sleeve, c);
  return c;
}

/**
 * The compression top's own stitching (texture.js tailoring; the client's picture, FX3), on either side: a double
 * cover-stitch 9 and 12.5 mm above the hem, right across (the side panels too); each cuff's hem stitched 1 cm in, with
 * its turned edge; a stitch line along the side panel's inner edge and along the side seam; and one along each edge of
 * the sleeve stripe (2.2 cm either side of the sleeve's underside seam). Taken from the outline, so it follows the shape.
 */
function compressionTailoring(p) {
  const stitches = [], folds = [], poly = p.outline;
  const line = (pts) => (c) => pts.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y)));
  const nearest = (x, y) => poly.reduce((best, q, i) => (Math.hypot(q.x - x, q.y - y) < Math.hypot(poly[best].x - x, poly[best].y - y) ? i : best), 0);
  const between = (a, b) => {
    const n = poly.length, run = [], step = (b - a + n) % n <= n / 2 ? 1 : -1;
    for (let i = a; ; i = (i + step + n) % n) { run.push(poly[i]); if (i === b) break; }
    return run;
  };
  const minY = Math.min(...poly.map((q) => q.y));
  const hem = poly.filter((q) => q.y < minY + 0.02 && Math.abs(q.x) < 0.3).sort((a, b) => a.x - b.x);
  if (hem.length > 1) {
    const at = (d) => [{ x: hem[0].x - 0.02, y: hem[0].y + d }, ...hem.map((q) => ({ x: q.x, y: q.y + d })), { x: hem[hem.length - 1].x + 0.02, y: hem[hem.length - 1].y + d }];
    for (const d of [0.009, 0.0125]) stitches.push(line(at(d)));
  }
  const [ax, ay] = p.points?.CT ?? [0.676, 0.272], [bx, by] = p.points?.CB ?? [0.624, 0.218];
  const [x0, , , y1] = zoneRects(p.kind, 'sides')[0] ?? [];
  for (const dir of [-1, 1]) {
    const cuff = [{ x: dir * ax, y: ay }, { x: dir * bx, y: by }];
    stitches.push(line(p.inset(cuff, 0.01, 0.004)));
    folds.push(line(p.inset(cuff, 0.0016, 0.004)));
    // (Along the panel's own inner edge where it has one, up into the piping: FM 2026-10-30.)
    // (Its inner edge only: the points before it turns at the side seam; FM print 2026-10-30.)
    const panel = zonePolys(p.kind, 'sides')?.[0], own = panel?.slice(0, panel.findIndex(([x]) => x >= 0.26));
    if (own) stitches.push(line(own.map(([x, y]) => ({ x: dir * (x + 0.003), y: Math.max(y, minY - 0.01) }))));
    else if (x0 != null) stitches.push(line([{ x: dir * (x0 + 0.003), y: minY - 0.01 }, { x: dir * (x0 + 0.003), y: y1 }]));
    const side = between(nearest(dir * 0.255, 0.52), nearest(dir * 0.234, minY + 0.015));
    if (side.length > 1) stitches.push(line(p.inset(side, 0.004)));
  }
  for (const run of p.sleeveUnderEdges()) if (run.length > 1) stitches.push(line(p.inset(run, alongRun(run, (t) => compressionStripe(t) - 0.003))));
  return { stitches, folds };
}

/**
 * The compression top's sleeve stripe, its width on each panel (metres) at `t` along the sleeve's underside, 0 at the
 * underarm and 1 at the cuff. Measured from the client's picture (FM print fixer 2026-10-30): narrow on the upper arm,
 * widening past the elbow to about twice that down the forearm, and a little narrower again at the cuff.
 */
// (FM print 2026-10-30, round 2: about 12 % narrower down the forearm, as the picture's 20-25 px there.)
const STRIPE_WIDTHS = [[0, 0.014], [0.3, 0.017], [0.45, 0.02], [0.52, 0.022], [0.6, 0.03], [0.68, 0.031], [0.75, 0.032], [0.85, 0.03], [0.93, 0.026], [1, 0.021]];
function compressionStripe(t) {
  const found = STRIPE_WIDTHS.findIndex(([at]) => at >= t), i = Math.max(1, found < 0 ? STRIPE_WIDTHS.length - 1 : found);
  const [a, wa] = STRIPE_WIDTHS[i - 1], [b, wb] = STRIPE_WIDTHS[i];
  const k = b > a ? Math.min(1, Math.max(0, (t - a) / (b - a))) : 0;
  return wa + (wb - wa) * k * k * (3 - 2 * k);
}

/** The compression top's neck edge on the flat pattern (the outline's own, left to right), `drop` metres lower. */
function compressionNeck(p, drop) {
  return p.outline.filter((q) => q.y > 0.69 && Math.abs(q.x) < 0.0905).sort((a, b) => a.x - b.x).map((q) => ({ x: q.x, y: q.y - drop }));
}
/** Smooth ramp from 0 at `a` to 1 at `b` (either way round). */
const smoothstep = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
/**
 * Points along a smooth line through [x, y] points (each corner rounded by a quadratic through the midpoints, the ends
 * kept), about every 2 mm.
 */
function smoothRun(pts) {
  const out = [], mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let cur = pts[0];
  for (let i = 1; i < pts.length - 1; i++) {
    const c = pts[i], end = i < pts.length - 2 ? mid(c, pts[i + 1]) : pts[i + 1];
    const n = Math.max(2, Math.ceil(Math.hypot(end[0] - cur[0], end[1] - cur[1]) / 0.002));
    for (let k = out.length ? 1 : 0; k <= n; k++) {
      const t = k / n, a = (1 - t) ** 2, b = 2 * t * (1 - t), d = t * t;
      out.push([a * cur[0] + b * c[0] + d * end[0], a * cur[1] + b * c[1] + d * end[1]]);
    }
    cur = end;
  }
  return out;
}

/** A width that changes along a point run: `f(t)` (t 0 to 1 by length along the run) for each of its points. */
function alongRun(run, f) {
  const len = [0];
  for (let i = 1; i < run.length; i++) len.push(len[i - 1] + Math.hypot(run[i].x - run[i - 1].x, run[i].y - run[i - 1].y));
  const total = len[len.length - 1] || 1;
  return len.map((l) => f(l / total));
}

// Bake both sides of the tights' cut into the existing atlas before drawing its marks.
function tightsPatternWarp(geometry, model, frame) {
  const idx = geometry.index.array;
  const source = new Uint16Array(Uint8Array.from(atob(model.idx), c => c.charCodeAt(0)).buffer);
  if (source.length !== idx.length) return null;
  const smooth = new Int16Array(Uint8Array.from(atob(model.flatP), c => c.charCodeAt(0)).buffer);
  const original = new Int16Array(Uint8Array.from(atob(model.flat), c => c.charCodeAt(0)).buffer);
  const moved = new Uint8Array(model.count);
  for (let v = 0; v < moved.length; v++) {
    moved[v] = +(smooth[v * 2] !== original[v * 2] || smooth[v * 2 + 1] !== original[v * 2 + 1]);
  }
  const outer = atob(model.patternOuter);
  const uv = geometry.getAttribute('uv');
  const front = geometry.getAttribute('uvBody');
  const piece = geometry.getAttribute('piece');
  const { minX, maxX, minY, span } = frame;
  const result = [{ at: [], from: [] }, { at: [], from: [] }];
  const corner = (i, map, half, sign) => {
    const v = idx[i], point = source[i] * 2;
    const x = smooth[point] * model.flatUnit, y = smooth[point + 1] * model.flatUnit;
    return [map.getX(v) * 2 - half, 1 - map.getY(v),
      (half ? maxX - x : x - minX) / span, (y - minY) / span, sign * piece.getZ(v)];
  };
  const append = (corners, half) => {
    const { at, from } = result[half];
    for (let j = 1; j + 1 < corners.length; j++) {
      for (const [x, y, u, v] of [corners[0], corners[j], corners[j + 1]]) {
        at.push(x, y, 0);
        from.push(u, v);
      }
    }
  };
  const clip = (tri) => {
    const polygon = [];
    for (let j = 0; j < 3; j++) {
      const a = tri[j], b = tri[(j + 1) % 3];
      if (a[4] >= 0) polygon.push(a);
      if ((a[4] >= 0) !== (b[4] >= 0)) {
        const t = a[4] / (a[4] - b[4]);
        polygon.push(a.map((value, k) => value + t * (b[k] - value)));
      }
    }
    return polygon;
  };
  // Prefer outside cloth where the folded edge projects onto the same print coordinates.
  for (const outside of [false, true]) {
    for (let i = 0; i < idx.length; i += 3) {
      if (!moved[source[i]] && !moved[source[i + 1]] && !moved[source[i + 2]]) continue;
      const t = i / 3;
      if (!!(outer.charCodeAt(t >> 3) & (1 << (t & 7))) !== outside) continue;
      const a = piece.getX(idx[i]), b = piece.getY(idx[i]);
      if (front && a === 0 && b === 255) {
        append(clip([corner(i, front, 0, 1), corner(i + 1, front, 0, 1), corner(i + 2, front, 0, 1)]), 0);
        append(clip([corner(i, uv, 1, -1), corner(i + 1, uv, 1, -1), corner(i + 2, uv, 1, -1)]), 1);
      } else {
        const half = +(uv.getX(idx[i]) >= 0.5);
        append([corner(i, uv, half, 1), corner(i + 1, uv, half, 1), corner(i + 2, uv, half, 1)], half);
      }
    }
  }
  return result.map(({ at, from }) => ({ at: Float32Array.from(at), from: Float32Array.from(from) }));
}

export class KitPainter {
  constructor(frame, outline, size = 2048, kind = 'jersey') {
    this.kind = kind;
    this.frame = frame;
    this.outline = outline;
    this.canvas = document.createElement('canvas');
    this.canvas.width = size;
    this.canvas.height = size / 2;
    this.ctx = this.canvas.getContext('2d');
    this._stencilKey = null;
    this._stencil = null;
  }

  /** Sets the transform so drawing happens in garment metres on one side. */
  side(back, g = this.ctx, k = 1) {
    const { minX, maxX, minY, span } = this.frame;
    const H = this.canvas.height * k, s = H / span;
    if (back) g.setTransform(-s, 0, 0, -s, H + maxX * s, H + minY * s);
    else g.setTransform(s, 0, 0, -s, -minX * s, H + minY * s);
    return s;
  }

  // ---------- parts (task 9.134): one part of the kit with its own look (design.parts)
  /** This garment piece's parts that are printed (the collar and the waistband are 3D rib). */
  get printedParts() {
    if (this.kind === 'socks') return SOCK_PARTS;
    if (this.kind === 'skirt') return SKIRT_PARTS;
    if (this.kind === 'bballshorts') return BBALL_PARTS;
    if (this.kind === 'trackpants') return PANTS_PARTS; // (their front and back, each a whole side: PATTERNDND-9 piecepaint.js)
    if (this.kind === 'cap') return CAP_PARTS;
    if (this.kind === 'bucket-hat') return HAT_PARTS;
    if (this.kind === 'beanie') return BEANIE_PARTS;
    return (this.partName === 'shorts' ? SHORTS_PARTS : TOP_PARTS).filter((key) => key !== 'collar' && key !== 'waistband');
  }

  /** A part's own look (design.parts[key]) when it has one this piece can show; else null. */
  partStyle(design, key) {
    const style = design.parts?.[key];
    const rib = key === 'collar' || key === 'waistband' || key === 'innerNeck'; // (innerNeck: the American football jersey model's inner neck piece, a colour only; RUGBYJ item 227)
    if (!style || typeof style !== 'object' || (!rib && !this.printedParts.includes(key))) return null;
    const own = HEX.test(style.colour ?? '') ? style.colour : null;
    const fade = style.fade && HEX.test(style.fade.from ?? '') ? { from: style.fade.from, to: HEX.test(style.fade.to ?? '') ? style.fade.to : null, angle: Number(style.fade.angle) || 0 } : null;
    const pattern = typeof style.pattern === 'string' && style.pattern && style.pattern !== 'None' ? style.pattern : null;
    const raw = style.patternOpacity;
    const opacity = raw === null || raw === undefined || !Number.isFinite(Number(raw)) ? 1 : Math.min(1, Math.max(0, Number(raw)));
    if (!own && !fade && !pattern && opacity >= 1) return null;
    const ink = HEX.test(style.patternColour ?? '') ? style.patternColour : HEX.test(design.patternColor ?? '') ? design.patternColor : design.secondary;
    return { own, fade, pattern, opacity, ink };
  }

  /** Clips the context to a part on one side (garment metres on `g`, the print scaled by `k`); false when it is not there. */
  clipPart(key, back, g = this.ctx, k = 1) {
    const region = partRegion(this.kind, key, back);
    if (!region || !region.keep.length) return false;
    this.side(back, g, k);
    regionClip(g, region);
    return true;
  }

  /** A part's box in garment metres (its kept rectangles within the garment), for its fade. */
  partBox(key, back) {
    const region = partRegion(this.kind, key, back);
    const { minX, maxX, minY } = this.frame, maxY = minY + this.frame.span;
    if (!region) return [minX, minY, maxX, maxY];
    // The front or back (kept everywhere but the other parts): the body's own box, from its zones.
    const whole = region.keep.length === 1 && Math.max(...region.keep[0].map(([x]) => x)) - Math.min(...region.keep[0].map(([x]) => x)) > 3;
    const rects = whole ? ['yoke', 'body', 'hem', 'sides'].flatMap((zone) => zoneRects(this.kind, zone)).map(([x0, y0, x1, y1]) => [[x0, y0], [x1, y1]]) : region.keep;
    const xs = rects.flat().map(([x]) => x), ys = rects.flat().map(([, y]) => y);
    // The body's own top: its shoulders, not the print's square.
    const top = Math.min(maxY, Math.max(...ys), Math.max(...this.outline.map((p) => p.y)));
    return [Math.max(minX, Math.min(...xs)), Math.max(minY, Math.min(...ys)), Math.min(maxX, Math.max(...xs)), top];
  }

  /** A fade across a box: from -> to (to null: fading out), angle 0 = top to bottom, 90 = left to right. */
  fadeStyle({ from, to, angle }, [x0, y0, x1, y1]) {
    const g = this.ctx, a = (angle * Math.PI) / 180, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const dx = Math.sin(a), dy = -Math.cos(a), r = (Math.abs(dx) * (x1 - x0) + Math.abs(dy) * (y1 - y0)) / 2 || 0.01;
    const grad = g.createLinearGradient(cx - dx * r, cy - dy * r, cx + dx * r, cy + dy * r);
    const [rr, gg, bb] = hexRgb(from);
    grad.addColorStop(0, from);
    grad.addColorStop(1, to ?? `rgba(${rr},${gg},${bb},0)`);
    return grad;
  }

  /**
   * A part's own look over what is under it (the clip already set): its colour (the kit's pattern is then not on it),
   * or the kit's pattern made fainter (`base`: the kit's fill there); its fade; its own pattern at its opacity.
   */
  paintPartLook(design, style, box, base) {
    const g = this.ctx, BIG = [-1.6, -0.2, 3.2, 1.8];
    if (style.own) { g.fillStyle = style.own; g.fillRect(...BIG); }
    else if (!style.pattern && style.opacity < 1 && base) {
      g.save(); g.globalAlpha = 1 - style.opacity; g.fillStyle = base; g.fillRect(...BIG); g.restore();
    }
    if (style.fade) { g.fillStyle = this.fadeStyle(style.fade, box); g.fillRect(...BIG); }
    if (style.pattern) {
      g.save();
      g.globalAlpha = style.opacity;
      if (isPicture(style.pattern)) {
        const tile = this._zoneTiles?.get(style.pattern.length + style.ink + style.pattern.slice(-64));
        if (tile) {
          const pattern = g.createPattern(tile, 'repeat');
          const k = (design.patternScale ?? 0.3) / tile.width;
          pattern.setTransform(new DOMMatrix([k, 0, 0, -k, 0, 0]));
          g.fillStyle = pattern;
          g.fillRect(...BIG);
        }
      } else if (style.pattern === 'Solid') { g.fillStyle = style.ink; g.fillRect(...BIG); }
      else this.proceduralPattern(design, style.pattern, style.ink);
      g.restore();
    }
  }

  /** The kit's own fill under a part (the body's colour or gradient), to make the kit's pattern fainter on it. */
  baseFill(design) {
    // (The netball dress's body too: its own colour zone, netballdress.js.)
    const ownBody = (isTrack(this.kind) || isDress(this.kind)) && HEX.test(design.zoneColors?.body ?? '') ? design.zoneColors.body : null;
    return ownBody ?? this.zoneFill(design, 'main');
  }

  /** FIXER17e: the netball bib's model: no pattern within bibClear.r of its armhole / side-opening bindings and its neck
   *  binding's strap sides (main.js bibClear), so the pattern stops cleanly before the binding. */
  clearByBindings(design, back) {
    const c = this.bibClear, L = back ? c.B : c.F;
    if (!Array.isArray(L) || L.length < 4) return;
    const g = this.ctx;
    g.save();
    g.strokeStyle = this.baseFill(design);
    g.lineWidth = 2 * c.r;
    g.lineCap = 'round';
    g.beginPath();
    for (let k = 0; k + 3 < L.length; k += 4) { g.moveTo(L[k], L[k + 1]); g.lineTo(L[k + 2], L[k + 3]); }
    g.stroke();
    g.restore();
  }

  /** The parts with their own look on one side, over the kit's colours and pattern (the outline's clip set). */
  paintParts(design, back, { skip = [] } = {}) {
    if (!design.parts) return;
    const g = this.ctx;
    for (const key of this.printedParts) {
      if (skip.includes(key)) continue;
      const style = this.partStyle(design, key);
      if (!style) continue;
      g.save();
      if (this.clipPart(key, back)) this.paintPartLook(design, style, this.partBox(key, back), this.baseFill(design));
      g.restore();
    }
    this.side(back);
  }

  /**
   * The kit's AI pattern layer (drawn over the trims) kept off the parts with their own colour, and fainter on the
   * parts whose pattern was made fainter: erased from `lg` (one side's square, in its pixels) before it is drawn.
   */
  erasePartsFrom(lg, design, back) {
    if (!design.parts) return;
    const H = this.canvas.height;
    for (const key of this.printedParts) {
      const style = this.partStyle(design, key);
      if (!style || !(style.own || (!style.pattern && style.opacity < 1))) continue;
      // (A model split into its pieces: taken off the part's own pieces, PATTERNDND-4 piecepaint.js.)
      if (pieceErase(this, lg, key, back, style.own ? 1 : 1 - style.opacity)) continue;
      lg.save();
      // The part's clip in print pixels, moved onto the side's own square (the back's starts at the print's middle).
      lg.setTransform(1, 0, 0, 1, back ? -H : 0, 0);
      const at = lg.getTransform();
      this.side(back, lg);
      lg.setTransform(at.multiply(lg.getTransform()));
      const region = partRegion(this.kind, key, back);
      if (region?.keep.length) {
        regionClip(lg, region);
        lg.setTransform(1, 0, 0, 1, 0, 0);
        lg.globalCompositeOperation = 'destination-out';
        lg.globalAlpha = style.own ? 1 : 1 - style.opacity;
        lg.fillStyle = '#000';
        lg.fillRect(0, 0, lg.canvas.width, lg.canvas.height);
      }
      lg.restore();
    }
  }

  /** The whole part, white on a small mask (its glow on the 3D kit), `k` the mask's size against the print; null when not printed. */
  partMask(key, k = 0.25) {
    const keys = [key].flat();
    this._mask ??= document.createElement('canvas');
    const m = this._mask, W = Math.round(this.canvas.width * k), H = Math.round(this.canvas.height * k);
    if (m.width !== W || m.height !== H) { m.width = W; m.height = H; }
    const g = m.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);
    let any = false;
    for (const back of [false, true]) {
      // (Several parts at once: every part a kit colour covers, task 9.137.)
      for (const one of keys) {
        // (A model split into its pieces: the part's glow over its own pieces, PATTERNDND-3 piecepaint.js.)
        const ownPieces = pieceMask(this, g, one, back, k);
        if (ownPieces !== null) { any = any || ownPieces; continue; }
        g.save();
        if (this.clipPart(one, back, g, k)) {
          any = true;
          g.setTransform(1, 0, 0, 1, 0, 0);
          g.fillStyle = '#fff';
          g.fillRect(back ? H : 0, 0, H, H);
        }
        g.restore();
      }
    }
    return any ? m : null;
  }

  /** Text centred on (0, 0) of the current frame (y down), `size` in metres, squeezed to `maxWidth`. Returns its size. */
  centredText(str, size, color, maxWidth, outline, family) {
    const g = this.ctx;
    g.save();
    g.font = `700 ${size}px ${family ? `${family}, ` : ''}Rajdhani, Inter, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const w = g.measureText(str).width;
    if (w > maxWidth) g.scale(maxWidth / w, 1);
    if (outline) {
      g.lineWidth = size * 0.07;
      g.strokeStyle = outline;
      g.lineJoin = 'round';
      g.strokeText(str, 0, 0);
    }
    g.fillStyle = color;
    g.fillText(str, 0, 0);
    g.restore();
    return { w: Math.min(w, maxWidth), h: size };
  }

  /**
   * One fixed mark (wordmark, sponsor, crest, name, number): drawn at its usual place `def` ({side, x, y}) unless
   * it was moved, resized, turned or hidden on the design board (design.marks, keyed `${part}_${name}`).
   * `draw(g)` paints it centred on (0, 0), y down, at its usual size and returns that size in metres; each mark
   * drawn is listed in `this.marks` so the board can select it.
   */
  mark(design, name, def, draw) {
    const key = `${this.partName}_${name}`, o = design.marks?.[key] ?? {};
    if (o.hidden === true) return;
    // (AIDRAG 2026-12-07: over a design picture only the marks the customer put on it, design.layout.marks.)
    if (this._overPicture && !(design.layout?.marks ?? []).includes(key)) return;
    const num = (v, d) => (Number.isFinite(v) ? v : d);
    const back = (o.side === 'front' || o.side === 'back' ? o.side : def.side) === 'back';
    const g = this.ctx;
    g.save();
    this.clipOutline(back);
    g.translate(num(o.x, def.x), num(o.y, def.y));
    g.scale(back ? -1 : 1, -1);
    g.rotate((num(o.rot, def.rot ?? 0) * Math.PI) / 180);
    const scale = num(o.scale, 1);
    g.scale(scale, scale);
    const size = draw(g);
    g.restore();
    // (On the basketball singlet's model, round the side seam onto the other side: crossSeam.)
    if (size) this.crossSeam(back, num(o.x, def.x), num(o.y, def.y), (Math.max(size.w, size.h) * scale) / 2, () => {
      g.translate(num(o.x, def.x), num(o.y, def.y));
      g.scale(back ? -1 : 1, -1);
      g.rotate((num(o.rot, def.rot ?? 0) * Math.PI) / 180);
      g.scale(scale, scale);
      draw(g);
    });
    if (size) this.marks.push({ key, name, def, w0: size.w, h0: size.h, side: back ? 'back' : 'front', x: num(o.x, def.x), y: num(o.y, def.y), rot: num(o.rot, def.rot ?? 0), w: size.w * scale, h: size.h * scale });
  }

  /**
   * The basketball singlet's model (BBSINGLET 2026-11-13): an object reaching over a side seam goes on round it onto the
   * other side (front <-> back), as one piece across the seam: `paint` (its own placing and drawing, in garment metres)
   * drawn again on the other side's half, mirrored about that seam (the halves meet there, each running away from it),
   * clipped to that side. `x`, `y`: its middle, `r`: how far it reaches from it. Nothing for any other garment.
   */
  crossSeam(back, x, y, r, paint) {
    if (!this.model?.insert || !(Math.abs(x) + r > this.edgeAt(y) - 0.002)) return;
    const g = this.ctx, E = this.edgeAt(y), sx = Math.sign(x) || 1;
    g.save();
    this.clipOutline(!back);
    g.translate(2 * sx * E, 0);
    g.scale(-1, 1);
    paint();
    g.restore();
  }

  /**
   * A ready-made model's bound edges on the pattern, for the 2D panels (board.js): the neck (which 0) and each armhole
   * (1), runs of outline points (the back's along its own outline), each with its binding's width (about 2 cm, as the
   * model's). Only for the basketball singlet's model.
   */
  modelEdges(back) {
    if (!this.model?.insert) return [];
    const poly = back && this.backOutline ? this.backOutline : this.outline, n = poly.length, top = this.frame.maxY;
    const pit = this.model.insert.at(-1)[0];
    // (Open edges: above the underarm, not the strap tops (their highest stretch) nor the side seams below it.)
    const kind = poly.map((p) => (p.y < pit || p.y > top - 0.002 ? -1 : Math.abs(p.x) < 0.125 ? 0 : 1));
    const runs = [];
    for (let i = 0; i < n; i++) {
      if (kind[i] < 0) continue;
      const last = runs.at(-1);
      if (last && last.end === i - 1 && last.which === kind[i]) { last.points.push(poly[i]); last.end = i; } else runs.push({ which: kind[i], points: [poly[i]], end: i, width: 0.019 });
    }
    return runs.filter((r) => r.points.length > 1);
  }

  /** The outline's half-width at a height (its side seam, or the armhole). */
  edgeAt(y) {
    let x = 0;
    const poly = this.outline;
    for (let k = 0; k < poly.length; k++) {
      const a = poly[k], b = poly[(k + 1) % poly.length];
      if ((a.y - y) * (b.y - y) <= 0 && a.y !== b.y) x = Math.max(x, Math.abs(a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y)));
    }
    return x || 0.25;
  }

  markText(design, name, def, str, size, color, maxWidth, outline, family, squeeze = 1) {
    if (name === 'wordmark') maxWidth = this.wordRoom(design, name, def, size, maxWidth);
    const own = design.marks?.[`${this.partName}_${name}`]?.color;
    const look = design.marks?.[`${this.partName}_${name}`]?.look;
    const ink0 = /^#[0-9a-f]{6}$/i.test(own ?? '') ? own : color; /* FIXER22-MZ */ const mz = this.model?.marksZone, ink = mz && (name === 'name' || name === 'number') && HEX.test(design.zoneColors?.[mz] ?? '') && (!own || /^#ffffff$/i.test(own)) ? design.zoneColors[mz] : ink0;
    // The default chest text 3DEEZI is the real brand wordmark (RL1); the user's own words, colour or look stay text.
    // (The socks' small word under the "3", sockWord, too: BR1 2026-11-02.)
    // (The soccer jersey's model, SCJERSEY: its back name line too, while it is the default 3DEEZI: painter.model.brandBack.)
    if ((name === 'wordmark' || name === 'sockWord' || (name === 'name' && this.model?.brandBack)) && str === '3DEEZI' && !own && !look && this._brandWord) {
      // (A tile's flat one-colour brand, design.zoneColors.brandInk: the Full kit picture's pale blue, FN6.)
      const flat = HEX.test(design.zoneColors?.brandInk ?? '') ? design.zoneColors.brandInk : null;
      const img = flat ? this.flatInk(this._brandWord, flat) : this._brandWord, w = Math.min(maxWidth, size * 4.2), h = (w * img.height) / img.width;
      // (RUGBYJ 2026-12-03, item T4: on a light shirt the wordmark's white "3D" was almost lost: a soft dark shadow close
      // round it there, so the white reads; the wordmark itself as finalized.)
      const lum = (() => { const c = HEX.test(design.main ?? '') ? design.main : '#000000'; const v = [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16) / 255); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; })();
      this.mark(design, name, def, (g) => {
        if (lum > 0.55 && !flat) { const m = g.getTransform(), px = Math.hypot(m.a, m.b); g.save(); g.shadowColor = 'rgba(10,20,40,0.85)'; g.shadowBlur = h * 0.07 * px; g.shadowOffsetX = h * 0.025 * px; g.shadowOffsetY = h * 0.04 * px; g.drawImage(img, -w / 2, -h / 2, w, h); g.drawImage(img, -w / 2, -h / 2, w, h); g.restore(); }
        g.drawImage(img, -w / 2, -h / 2, w, h); return { w, h };
      });
      return;
    }
    // A word's look (task 9.146: outline, shadow, 3D block, contour; arch, wave, bridge, slant; letter spacing).
    // `squeeze`: the word drawn that much narrower, its height kept (the football jersey's numbers).
    const narrow = (draw) => (g) => { if (squeeze !== 1) g.scale(squeeze, 1); const s = draw(g); return s && squeeze !== 1 ? { ...s, w: s.w * squeeze } : s; };
    if (str && look) this.mark(design, name, def, narrow((g) => drawWord(g, str, size, ink, maxWidth, look, outline, design.main, family)));
    else if (str) this.mark(design, name, def, narrow(() => this.centredText(str, size, ink, maxWidth, outline, family)));
  }

  /**
   * FIXER28 16 Dec (client 15 Dec, af-gamekit-app-3d.png: the team name MANTIS ran over the "3" on the chest): the room a chest
   * word has beside a text object at its height on the same side (the AF kits' "3" on the other side of the chest): at most
   * twice its distance to that object's near edge (less 1.2 cm), so a long team name is drawn narrower, never over it. A word
   * already clear of it keeps its own width.
   */
  wordRoom(design, name, def, size, maxWidth) {
    const o = design.marks?.[`${this.partName}_${name}`] ?? {}, num = (v, d) => (Number.isFinite(v) ? v : d);
    const side = o.side === 'front' || o.side === 'back' ? o.side : def.side, X = num(o.x, def.x), Y = num(o.y, def.y), s = num(o.scale, 1) || 1;
    let room = maxWidth;
    for (const l of design.layers ?? []) {
      if (l?.type !== 'text' || l.hidden || !l.text || (l.part ?? 'top') !== this.partName || (l.side ?? 'front') !== side || !Number.isFinite(l.x) || !Number.isFinite(l.y)) continue;
      const h = Number.isFinite(l.size) ? l.size : 0.06, half = 0.31 * h * String(l.text).length;
      if (Math.abs(l.y - Y) > (h + size * s) / 2) continue;
      const gap = Math.abs(l.x - X) - half - 0.012;
      if (gap > 0.02) room = Math.min(room, (2 * gap) / s);
    }
    return room;
  }

  /** An image mark fitted into boxW x boxH metres. */
  markImage(design, name, def, img, boxW, boxH) {
    this.mark(design, name, def, (g) => {
      const k = Math.min(boxW / img.width, boxH / img.height), w = img.width * k, h = img.height * k;
      if (name !== 'crest') { g.drawImage(img, -w / 2, -h / 2, w, h); return { w, h }; }
      // A badge shape chosen on the 3D kit (task 9.144): the picture inside that shape.
      const shape = crestShape(design.marks?.[`${this.partName}_crest`]?.shape);
      if (shape) {
        const s = Math.max(w, h);
        this.badge(g, (c) => shapePath(c, shape, s, s), () => { g.fillStyle = design.accent; g.fillRect(-s, -s, 2 * s, 2 * s); const k2 = 0.8; g.drawImage(img, (-w * k2) / 2, (-h * k2) / 2, w * k2, h * k2); }, s);
        return { w: s, h: s };
      }
      // The crest as a sewn-on badge (2026-10-28): a picture filling its box gets rounded corners, a stitched
      // edge and a raised rim; a cut-out logo keeps its shape, lifted by a soft shadow.
      if (opaqueCorners(img)) {
        const r = Math.min(w, h) * 0.12;
        this.badge(g, (c) => c.roundRect(-w / 2, -h / 2, w, h, r), () => g.drawImage(img, -w / 2, -h / 2, w, h), Math.min(w, h));
      } else {
        g.save(); this.liftShadow(g, Math.min(w, h)); g.drawImage(img, -w / 2, -h / 2, w, h); g.restore();
      }
      return { w, h };
    });
  }

  /** The 3DEEZI shield with "3D" on it, until the club has a logo; `pts` are its corners (metres, y up). */
  markShield(design, name, def, pts, textSize, textMax) {
    this.mark(design, name, def, (g) => {
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      // Another badge shape chosen on the 3D kit (task 9.144); none = the usual shield.
      const shape = crestShape(design.marks?.[`${this.partName}_${name}`]?.shape);
      const sw = Math.max(...xs) - Math.min(...xs), sh = Math.max(...ys) - Math.min(...ys);
      // No badge shape chosen: the 3DEEZI "3" mark (RL1), as on the client's pictures.
      if (!shape && this._brandMark) {
        // (A tile's "3" all in one blue, design.zoneColors.crestMark: the Rugby League picture's, RF1.)
        const tint = HEX.test(design.zoneColors?.crestMark ?? '') ? design.zoneColors.crestMark : null;
        // (The "3" alone flat in one colour, design.zoneColors.crestInk: the netball bib picture's yellow logo, NBBIB.)
        const flat = HEX.test(design.zoneColors?.brandInk ?? '') ? design.zoneColors.brandInk : HEX.test(design.zoneColors?.crestInk ?? '') ? design.zoneColors.crestInk : null;
        const img = flat ? this.flatInk(this._brandMark, flat) : tint ? this.crestMark(tint) : this._brandMark, w = (Math.max(...ys) - Math.min(...ys)) * 1.3, h = (w * img.height) / img.width;
        // The Game Jersey picture (FX3): the "3" mark on a small sewn badge at the V of the neck (design.zoneColors.badge).
        const plate = this.kind === 'nfljersey' && HEX.test(design.zoneColors?.badge ?? '') ? design.zoneColors.badge : null;
        if (plate) this.plate(g, w, plate);
        // The Rugby League jersey picture (RF1): a small 3DEEZI line under the "3", in the light cyan of
        // design.zoneColors.crestWord; the two centred together.
        const word = !plate && HEX.test(design.zoneColors?.crestWord ?? '') ? this.crestWord(design.zoneColors.crestWord) : null;
        if (word) {
          const ww = w * 0.92, wh = (ww * word.height) / word.width, gap = w * 0.04, all = h + gap + wh;
          g.drawImage(img, -w / 2, -all / 2, w, h);
          g.drawImage(word, -ww / 2, all / 2 - wh, ww, wh);
          return { w, h: all };
        }
        g.drawImage(img, -w / 2, -h / 2, w, h);
        return plate ? { w: w * 1.7, h: w * 1.12 } : { w, h };
      }
      const path = shape ? (c) => shapePath(c, shape, sw, shape === 'circle' || shape === 'square' || shape === 'rounded' || shape === 'diamond' ? sw : sh) : (c) => { pts.forEach(([x, y], i) => (i ? c.lineTo(x, -y) : c.moveTo(x, -y))); c.closePath(); };
      // A sewn-on badge: raised rim and stitched edge (texture.js badge).
      this.badge(g, path, () => { g.fillStyle = design.accent; g.fillRect(-1, -1, 2, 2); }, Math.max(...xs) - Math.min(...xs));
      this.centredText('3D', textSize, design.main, textMax);
      return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    });
  }

  /** A brand picture (the wordmark or the "3" mark) flat in one colour (the Full kit picture's pale blue, FN6). */
  flatInk(img, colour) {
    this._flat ??= new Map();
    const key = `${img === this._brandWord ? 'w' : 'm'}${colour}`;
    if (!this._flat.has(key)) {
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      g.globalCompositeOperation = 'source-in';
      g.fillStyle = colour;
      g.fillRect(0, 0, c.width, c.height);
      this._flat.set(key, c);
    }
    return this._flat.get(key);
  }

  /** The "3" mark all in one colour: lighter at the top, deeper at the foot (the Rugby League picture's blue "3"). */
  crestMark(colour) {
    if (this._crestMarkKey !== colour) {
      const img = this._brandMark, c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      g.globalCompositeOperation = 'source-in';
      const ink = g.createLinearGradient(0, 0, 0, c.height);
      ink.addColorStop(0, mix(colour, '#ffffff', 0.3));
      ink.addColorStop(1, mix(colour, '#0a4fd0', 0.4));
      g.fillStyle = ink;
      g.fillRect(0, 0, c.width, c.height);
      this._crestMarkImg = c;
      this._crestMarkKey = colour;
    }
    return this._crestMarkImg;
  }

  /** The 3DEEZI wordmark all in one colour (`colour` lightened a quarter towards white), for under the "3" mark. */
  crestWord(colour) {
    if (!this._brandWord) return null;
    if (this._crestWordKey !== colour) {
      const img = this._brandWord, c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      g.globalCompositeOperation = 'source-in';
      g.fillStyle = mix(colour, '#ffffff', 0.25);
      g.fillRect(0, 0, c.width, c.height);
      this._crestWord = c;
      this._crestWordKey = colour;
    }
    return this._crestWord;
  }

  /** A soft shadow under what is drawn next, as if it stands off the fabric (`size`: the mark's size in metres). */
  /**
   * The small badge behind the football jersey's "3" mark at the V (the client's Game Jersey picture, FX3), `w` the
   * mark's width (metres, centred, y down): a flat top under the V, wide shoulders, a point below, in `colour` with a
   * dark sewn rim and a faint raised edge.
   */
  plate(g, w, colour) {
    const path = (c) => { c.moveTo(-0.5 * w, -0.54 * w); c.lineTo(0.5 * w, -0.54 * w); c.lineTo(0.85 * w, 0); c.lineTo(0, 0.58 * w); c.lineTo(-0.85 * w, 0); c.closePath(); };
    g.save();
    this.liftShadow(g, w);
    g.fillStyle = colour;
    g.beginPath(); path(g); g.fill();
    g.restore();
    g.save();
    g.lineJoin = 'round';
    g.strokeStyle = 'rgba(0,0,0,0.75)'; g.lineWidth = w * 0.07;
    g.beginPath(); path(g); g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.13)'; g.lineWidth = w * 0.025;
    g.save(); g.scale(0.84, 0.84); g.beginPath(); path(g); g.restore(); g.stroke();
    g.restore();
  }

  liftShadow(g, size) {
    const m = g.getTransform(), px = Math.hypot(m.a, m.b);
    g.shadowColor = 'rgba(0,0,0,0.38)';
    g.shadowBlur = size * 0.05 * px;
    g.shadowOffsetX = size * 0.012 * px;
    g.shadowOffsetY = size * 0.022 * px;
  }

  /**
   * A sewn-on badge: its shape (`path`, local metres, y down) lifted by a soft shadow, filled by `fill` (clipped to
   * it), then a raised rim (light above, dark below) and a row of stitches just inside the edge.
   */
  badge(g, path, fill, size) {
    g.save();
    this.liftShadow(g, size);
    g.fillStyle = 'rgba(0,0,0,0.5)';
    g.beginPath(); path(g); g.fill();
    g.restore();
    g.save();
    g.beginPath(); path(g); g.clip();
    fill();
    // The rim: lit from above, shaded below.
    const rim = size * 0.05;
    for (const [dy, style] of [[-rim * 0.25, 'rgba(255,255,255,0.32)'], [rim * 0.25, 'rgba(0,0,0,0.38)']]) {
      g.save(); g.translate(0, -dy); g.beginPath(); path(g); g.restore();
      g.lineWidth = rim; g.strokeStyle = style; g.stroke();
    }
    // The stitches, just inside the edge.
    g.setLineDash([size * 0.03, size * 0.02]);
    g.lineCap = 'round';
    for (const [k, style, wd] of [[1, 'rgba(0,0,0,0.35)', 0.012], [1, 'rgba(255,255,255,0.75)', 0.007]]) {
      g.save(); g.scale(0.86, 0.86); g.beginPath(); path(g); g.restore();
      g.lineWidth = size * wd * k; g.strokeStyle = style; g.stroke();
    }
    g.restore();
  }

  /**
   * How the garment is sewn, in garment metres: `seams` where pieces are joined (shoulder
   * panels, sides and set-in sleeves), `stitches` (double-needle cover-stitch rows on the
   * hem, collar and sleeve hems, plus the seam stitching) and `folds` (the top edge of a
   * hem turned up inside). Shared by the painted stitches and the relief map.
   */
  tailoring(back) {
    // (A model with its parts per triangle (the recipe's, MODELQ 2026-11-16): its seams and stitching are in its own shape;
    // none of the made garment's are drawn on it.)
    if (this.model?.keys) return { stitches: [], seams: [], folds: [] };
    // The socks: their toe seam and welt (sockprint.js).
    if (this.kind === 'socks') return sockTailoring(!!this.sockModel);
    // The skirt: its seams, the hem's stitching and the waistband's elastic (skirtprint.js).
    if (this.kind === 'skirt') return skirtTailoring();
    // The basketball shorts: their hems, waistband, piping and centre seams (bballprint.js).
    if (this.kind === 'bballshorts') return bballTailoring(this, back);
    // The cap: its top-stitching and the brim's rows (capprint.js).
    if (this.kind === 'cap') return capTailoring(back, this.five);
    // The bucket hat: its rows round the crown and the brim (hatprint.js).
    if (this.kind === 'bucket-hat') return hatTailoring(back);
    if (this.kind === 'beanie') return beanieTailoring(back);
    const shorts = this.kind === 'shorts', sleeves = SLEEVED.includes(this.kind);
    // (FN5 2026-10-30: the tee has raglan sleeves too, as all the client's tee pictures: sewn as the raglan.)
    // (And the football jersey's model, fbjersey.js: its raglan seams, main.js `raglan`.)
    const raglan = this.kind === 'raglan' || this.kind === 'tee' || !!this.raglan;
    // The shooting shirt (shootingshirt.js): raglan seams from beside its V collar, no side panels sewn in.
    const shoot = this.kind === 'shooting-shirt';
    const stitches = [], seams = [], folds = [];
    const along = (points) => (c) => points.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
    // Hems and sleeve ends: two rows of cover-stitch and the turned-up edge inside, each an even
    // distance from the edge all the way round.
    // (A ready-made model's hem bindings (main.js modelBand, zones.js useModelHem: the Rugby League shorts): two rows of
    // cover-stitch level just under each binding's top and no turned-up facing; the model's binding is its own, and the
    // made hem's facing showed as a pale band above it: MODELTEST 2026-11-13.)
    const modelHem = this.modelBand ? zoneRects(this.kind, 'hem')[0]?.[3] ?? null : null;
    for (const { kind, points } of modelHem ? [] : this.edges()) {
      stitches.push(along(this.inset(points, .0115)), along(this.inset(points, .0147)));
      folds.push(along(this.inset(points, .019, .006)));
    }
    if (modelHem) for (const d of [0.0035, 0.0065]) stitches.push((c) => { c.moveTo(-0.4, modelHem - d); c.lineTo(0.4, modelHem - d); });
    // The netball dress: its neck and armholes bound (the binding stitched down along each), its side panels and yoke
    // sewn in (netballdress.js).
    if (isDress(this.kind)) {
      const runs = this.dressEdges(back);
      // (NDF: its side panels and yoke are sewn in: a seam with a row of stitching beside it on the body's side; the yoke's
      // flat, its stitching only.)
      for (const { seam, stitch, flat } of dressSeams(back)) {
        if (!flat) seams.push(along(seam));
        stitches.push(along(stitch));
      }
      for (const run of [runs.neck, ...runs.armholes]) {
        seams.push(along(this.inset(run, 0.0095)));
        for (const d of [0.0125, 0.0165]) stitches.push(along(this.inset(run, d)));
      }
      // The hem's double row of cover-stitch, 2 cm up, as on the client's dress.
      for (const { kind, points } of this.edges()) if (kind === 'hem') for (const d of [0.018, 0.0225]) stitches.push(along(this.inset(points, d)));
      return { stitches, seams, folds };
    }
    // Shorts: where the waistband is sewn on, just below it (the waist's own height: the drawn outline bulges a
    // little above it at the corners).
    // A deep gathered band (training shorts): the stitching runs right along its foot, where the gathers end.
    const deepBand = (this.rimWidth ?? 0.026) >= 0.035;
    const waistSeam = (this.points?.CF?.[1] ?? 0.42) - (this.rimWidth ?? 0.026) - (deepBand ? 0.0012 : 0.006);
    const hoodie = isHoodie(this.kind), track = isTrack(this.kind), varsity = isVarsity(this.kind), longTop = hoodie || track || varsity || this.kind === 'compression';
    for (const inset of [0, .0032]) {
      // The varsity jacket's long sleeves are set in as a hoodie's.
      if (longTop) {
        // Shoulder seams (to the shoulder point; the long sleeve is set in below it).
        for (const dir of [-1, 1]) stitches.push((c) => { c.moveTo(dir * (.1 + inset), .725 - inset); c.quadraticCurveTo(dir * .19, .712 - inset, dir * .254, .684 - inset); });
        continue;
      }
      if (shorts) { stitches.push((c) => { c.moveTo(-.4, waistSeam - inset); c.lineTo(.4, waistSeam - inset); }); continue; }
      for (const dir of [-1, 1]) {
        // Raglan: the seam from the neck down to the underarm, stitched on the body side; otherwise along the shoulder.
        if (raglan) stitches.push(along(raglanSeam([dir * RAGLAN.neck, .728], dir).map(([x, y]) => ({ x: x - dir * (0.004 + inset), y: y - 0.004 - inset }))));
        else if (shoot) stitches.push(along(shootSeam(dir).map(([x, y]) => ({ x: x - dir * (0.004 + inset), y: y - 0.004 - inset }))));
        else if (!this.model) stitches.push((c) => { c.moveTo(dir * (.105 + inset), .718); c.quadraticCurveTo(dir * .235, .691 - inset, dir * .395, .548 - inset); });
        // (Not on the basketball singlet's model: its own seams, the side insert's, are in its shape.)
        if (!shoot && !this.model?.insert) stitches.push((c) => { c.moveTo(dir * (.235 - inset), .035); c.quadraticCurveTo(dir * (.21 - inset), .29, dir * (.234 - inset), .496); });
      }
    }
    if (!shorts) {
      for (const dir of [-1, 1]) {
        if (longTop) { seams.push((c) => { c.moveTo(dir * .1, .728); c.quadraticCurveTo(dir * .19, .715, dir * .258, .688); }); continue; }
        if (raglan) seams.push(along(raglanSeam([dir * RAGLAN.neck, .728], dir).map(([x, y]) => ({ x, y }))));
        else if (shoot) { seams.push(along(shootSeam(dir).map(([x, y]) => ({ x, y })))); continue; }
        else if (!this.model) seams.push((c) => { c.moveTo(dir * .1066, .718); c.quadraticCurveTo(dir * .235, .6894, dir * .395, .5464); });
        if (!this.model?.insert) seams.push((c) => { c.moveTo(dir * .2334, .035); c.quadraticCurveTo(dir * .2084, .29, dir * .2324, .496); });
      }
      // Collar: joined just below the neck trim, with two rows of stitching under it.
      // (A neck cut to a V, Garment style › Neck style: its V's own tip, necks.js.)
      const crew = (back && !!this.backNeckEdge) || !this.vNeck && (this.kind === 'tee' || this.kind === 'raglan' || this.kind === 'polo' || this.kind === 'pocketpolo' || longTop || this.crewNeck);
      const vTip = (this.neckTip ?? .672) - .004;
      // (The compression top: along its own neck edge, so the rows keep their depth all round; the shared curve, made for the
      // tee's neck, rose above its neck's middle and showed there as a "W": FM 2026-10-30.)
      const neckline = (drop, inset) => (this.kind === 'compression'
        ? (c) => compressionNeck(this, drop).forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y)))
        : crew
        ? (c) => { c.moveTo(-.09 + inset, .745 - drop); c.quadraticCurveTo(0, (back ? .73 : .66) - drop, .09 - inset, .745 - drop); }
        : (c) => { c.moveTo(-.089 + inset, .745 - drop); c.lineTo(0, (back ? .69 : vTip) - drop); c.lineTo(.089 - inset, .745 - drop); });
      // The varsity's collar is sewn round its own deeper neck (varsityTailoring).
      // The shooting shirt's wider V collar band: joined further down, its V deeper.
      if (shoot && !this.neckShape && !(back && this.backNeckEdge)) {
        seams.push(shootNeckline(back, .0135));
        for (const drop of [.0165, .0205]) stitches.push(shootNeckline(back, drop));
      } else if (!varsity && !this.model) {
        // (The basketball singlet's model: its own bound neck, sewn in its own shape: BBSINGLET.)
        seams.push(neckline(.0095, 0));
        for (const drop of [.0125, .0165]) stitches.push(neckline(drop, 0));
      }
    }
    if (this.kind === 'compression') {
      // The client's compression top picture (FX3): a double cover-stitch about 1 cm above the hem, across the side
      // panels; each cuff's hem stitched about 1 cm in (and its turned edge); a stitch line along both edges of each
      // side panel (its inner edge, and the side seam) and of each sleeve stripe; all in dark thread (`tone`).
      const own = compressionTailoring(this);
      stitches.push(...own.stitches);
      folds.push(...own.folds);
    }
    if (varsity) {
      const own = varsityTailoring(this, back);
      stitches.push(...own.stitches);
      seams.push(...own.seams);
      folds.push(...own.folds);
    }
    // (Not on a ready-made model with its own pocket pieces (data ownPocket: the Polo with pocket, POCKETPOLO 2026-11-25).)
    if (hasPocket(this.kind) && !back && !this.model?.ownPocket) {
      // The chest pocket: sewn on round its sides and bottom with two rows of stitching, its top hem stitched across
      // (with a short bar tack at each top corner) and turned in at the top edge.
      const { x0, x1, top, hem } = POCKET;
      seams.push((c) => pocketPath(c, 0, false));
      stitches.push((c) => pocketPath(c, 0.0028, false), (c) => pocketPath(c, 0.006, false));
      stitches.push((c) => { c.moveTo(x0 + 0.003, top - hem + 0.0025); c.lineTo(x1 - 0.003, top - hem + 0.0025); });
      for (const x of [x0 + 0.0045, x1 - 0.0045]) stitches.push((c) => { c.moveTo(x, top - 0.0015); c.lineTo(x, top - 0.012); });
      folds.push((c) => { c.moveTo(x0 + 0.001, top - 0.0016); c.lineTo(x1 - 0.001, top - 0.0016); });
    }
    if (hoodie && !back) {
      // The kangaroo pocket: sewn on along its top, lower sides and foot with two rows of stitching; each hand
      // opening turned in and stitched down. The zip hoodie's halves are also sewn along the zip.
      for (const sgn of kangarooSides(this.kind)) {
        seams.push((c) => kangarooPath(c, 0, sgn));
        stitches.push((c) => kangarooPath(c, 0.003, sgn), (c) => kangarooPath(c, 0.0065, sgn));
      }
      for (const sgn of [-1, 1]) folds.push((c) => openingPath(c, sgn, 0.0015));
    }
    if (track) {
      // The track jacket: the shoulder and sleeve panels and the side panels sewn in (top-stitched on the body side);
      // the side pockets' welts stitched round their zips; the collar piece stitched along its top edge.
      for (const dir of [-1, 1]) {
        seams.push((c) => trackShoulderLine(c, dir), (c) => trackSideLine(c, dir));
        stitches.push((c) => trackShoulderLine(c, dir, 0.0035), (c) => trackSideLine(c, dir, 0.0035));
        if (!back) for (const d of [-0.0145, 0.0145]) stitches.push((c) => trackPocketLine(c, dir, d));
      }
      const piece = this.pieces?.[0]?.outline;
      if (back && piece && !this.trackHood) {
        const foot = piece.filter((p) => p.y < HOOD_TOP);
        stitches.push((c) => foot.forEach((p, i) => (i ? c.lineTo(p.x, p.y + 0.009) : c.moveTo(p.x, p.y + 0.009))));
      }
    }
    if ((hoodie || (track && this.trackHood)) && back) {
      // The hood piece: its centre seam, and the face edge's drawstring channel stitched along its foot.
      const piece = this.pieces?.[0]?.outline;
      seams.push((c) => { c.moveTo(0, HOOD_TOP); c.lineTo(0, HOOD_TOP - 0.4); });
      for (const inset of [-0.003, 0.003]) stitches.push((c) => { c.moveTo(inset, HOOD_TOP); c.lineTo(inset, HOOD_TOP - 0.4); });
      if (piece) {
        const foot = piece.filter((p) => p.y < HOOD_TOP);
        stitches.push((c) => foot.forEach((p, i) => (i ? c.lineTo(p.x, p.y + 0.016) : c.moveTo(p.x, p.y + 0.016))));
      }
    }
    if (sleeves && !raglan && !shoot) {
      // Set-in sleeves: the armhole seam from the shoulder down to the underarm, stitched on the body side.
      for (const dir of [-1, 1]) {
        seams.push((c) => { c.moveTo(dir * .257, .687); c.quadraticCurveTo(dir * .273, .61, dir * .261, .531); });
        stitches.push((c) => { c.moveTo(dir * .2535, .683); c.quadraticCurveTo(dir * .269, .61, dir * .2565, .535); });
      }
    }
    // (FN5 2026-10-30: the tee's thread tone on tone too, as its pictures: no pale line along the hem that shows warm.)
    return { stitches, seams, folds, ...(this.kind === 'compression' || this.kind === 'tee' ? { tone: COMPRESSION_THREAD } : {}) };
  }

  /**
   * Fine relief of the sewing as a normal map in the print's layout (seen when zoomed in):
   * each stitch stands up and the fabric dips along the stitch rows, seams sink a little
   * and pucker, and turned-up hems show a soft ridge. Depends only on the garment shape.
   */
  reliefMap({ pucker = false } = {}) {
    const W = this.canvas.width, H = this.canvas.height;
    const height = document.createElement('canvas');
    height.width = W; height.height = H;
    // (Kept in main memory, as the soft copy below that is read back: drawing it over then needs no read-back from the
    // graphics card, which also waited there for every other canvas's pending drawing: up to 10-20 s on a slow PC,
    // L1 2026-11-12. The same picture.)
    const g = height.getContext('2d', { willReadFrequently: true });
    g.fillStyle = 'rgb(128,128,128)';
    g.fillRect(0, 0, W, H);
    const stroke = (paths, style, width, dash = []) => {
      g.strokeStyle = style; g.lineWidth = width; g.setLineDash(dash); g.lineCap = 'round';
      for (const draw of paths) { g.beginPath(); draw(g); g.stroke(); }
    };
    for (const back of [false, true]) {
      // `dash` / `stitchRelief`: a garment's own stitch length and how raised its stitches stand (the skirt's, skirtprint.js).
      const { stitches, seams, folds, ridges = [], relief, dash = [.0024, .0016], stitchRelief: sr = 1 } = this.tailoring(back);
      this.side(back, g);
      stroke(seams, 'rgba(255,255,255,0.12)', .012, [.0035, .0035]);   // puckering across the seam
      // Render tiers: deeper, less regular puckering (longer soft ripples over the short ones).
      if (pucker) { stroke(seams, 'rgba(255,255,255,0.1)', .016, [.0035, .0035]); stroke(seams, 'rgba(255,255,255,0.12)', .022, [.007, .005]); }
      stroke(seams, 'rgba(0,0,0,0.32)', .0022);                        // the seam sinks
      stroke(folds, 'rgba(255,255,255,0.24)', .004);                   // turned-up hem edge
      stroke(stitches, `rgba(0,0,0,${0.24 * sr})`, .0017);             // fabric pulled down by the thread
      stroke(stitches, `rgba(255,255,255,${0.8 * sr})`, .0011, dash);  // each stitch stands up
      stroke(ridges, 'rgba(255,255,255,0.28)', .0019);                    // rounded raised crowns (the skirt's ruched elastic)
      relief?.(g);                                                     // a garment's own relief (the skirt's puckers, skirtprint.js)
    }
    // Soften the profiles, then turn heights into normals.
    const soft = document.createElement('canvas');
    soft.width = W; soft.height = H;
    const sg = soft.getContext('2d', { willReadFrequently: true });
    sg.filter = 'blur(0.8px)';
    sg.drawImage(height, 0, 0);
    sg.filter = 'none';
    const h = sg.getImageData(0, 0, W, H).data, out = sg.createImageData(W, H), o = out.data;
    // (The sharp heights are read: their memory freed now, not at some later garbage collection.)
    height.width = height.height = 0;
    for (let y = 0; y < H; y++) {
      const up = Math.max(0, y - 1) * W, down = Math.min(H - 1, y + 1) * W, row = y * W;
      for (let x = 0; x < W; x++) {
        const nx = (h[(row + Math.max(0, x - 1)) * 4] - h[(row + Math.min(W - 1, x + 1)) * 4]) / 255 * 2.4;
        const ny = (h[(up + x) * 4] - h[(down + x) * 4]) / 255 * 2.4;
        // (Math.sqrt, not Math.hypot: the same length, several times faster over the print's millions of points.)
        const len = Math.sqrt(nx * nx + ny * ny + 1), i = (row + x) * 4;
        o[i] = (nx / len * 0.5 + 0.5) * 255; o[i + 1] = (ny / len * 0.5 + 0.5) * 255; o[i + 2] = (1 / len * 0.5 + 0.5) * 255; o[i + 3] = 255;
      }
    }
    sg.putImageData(out, 0, 0);
    return soft;
  }

  /**
   * Raised cover-stitch along each path (drawn in garment metres): a soft shadow,
   * the thread, then a highlight on top, so stitches read tone-on-tone on any colour.
   * `tone`: a garment's own thread (the skirt's dark thread, skirtprint.js); `dash`: its own stitch length.
   */
  stitches(back, paths, tone = STITCH_TONE, dash = [.0024, .0016]) {
    const g = this.ctx;
    this.side(back);
    g.save();
    g.setLineDash(dash);
    g.lineCap = 'round';
    for (const [dx, dy, style, width] of tone) {
      g.save();
      g.translate(dx, dy);
      g.strokeStyle = style;
      g.lineWidth = width;
      for (const draw of paths) { g.beginPath(); draw(g); g.stroke(); }
      g.restore();
    }
    g.restore();
  }

  clipOutline(back) {
    const g = this.ctx;
    // (A model split into the pieces between its own lines (model.pieces, MODELQ4 2026-11-17): its own lines are its
    // borders, so the print (the body, a band layer, a pattern) reaches over its whole half of the atlas: its points near the
    // armholes and side seams print from beyond the made outline.)
    if (this.model?.pieces) {
      const size = this.canvas.height;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.beginPath();
      g.rect(back ? size : 0, 0, size, size);
      g.clip();
      this.side(back);
      return;
    }
    this.side(back);
    g.beginPath();
    // (A round back over a V front (necks.js liftZ): the back panel cut with its own round neck.)
    (back && this.backOutline ? this.backOutline : this.outline).forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
    g.closePath();
    // Pieces of their own on the atlas (a hoodie's hood) are printed too.
    for (const piece of this.piecesOn(back)) {
      piece.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
      g.closePath();
    }
    g.clip();
  }

  /** The outlines of the separate pieces on one side of the atlas (a hoodie's hood on the back). */
  piecesOn(back) {
    return (this.pieces ?? []).filter((p) => p.back === back).map((p) => p.outline);
  }

  /**
   * The netball dress's bound edges, as runs of outline points (garment metres): the neck (from the wearer's right
   * strap round to the left) and each armhole (from the strap's top down to the underarm), as garment.js finds them.
   * `back`: the back's, along its own raised outline (garment.js `liftZ`: its high back neck).
   */
  dressEdges(back = false) {
    // (A ready-made model's own bindings instead, netballdress.js useDressShape: none of the made outline's.)
    if (dressModel()?.band) return { neck: [], armholes: [] };
    const key = back && this.backOutline ? '_dressEdgesBack' : '_dressEdges';
    if (this[key]) return this[key];
    const poly = back && this.backOutline ? this.backOutline : this.outline, n = poly.length, top = this.frame.maxY;
    const runsOf = (pred) => {
      const ok = poly.map(pred), runs = [], start = ok.findIndex((v, i) => v && !ok[(i - 1 + n) % n]);
      for (let i = start, seen = 0; start >= 0 && seen < n;) {
        if (!ok[i]) { i = (i + 1) % n; seen++; continue; }
        const run = [];
        while (ok[i] && seen < n) { run.push(poly[i]); i = (i + 1) % n; seen++; }
        if (run.length > 1) runs.push(run);
      }
      return runs;
    };
    // (The neck between the straps' inner corners, the armholes from the straps' outer corners down to the underarm:
    // garment.js points N, S and U.)
    const neckX = (this.points?.N?.[0] ?? 0.088) + 0.002, strapX = (this.points?.S?.[0] ?? 0.136) - 0.003;
    const neck = runsOf((p) => p.y > top - 0.15 && Math.abs(p.x) < neckX).sort((a, b) => b.length - a.length)[0] ?? [];
    const pitX = (this.points?.U?.[0] ?? 0.224) + 0.004;
    // (Not below the underarm, points.U: the side seam under it is sewn, not bound.)
    const pitY = (this.points?.U?.[1] ?? 0.687) - 0.006;
    const armholes = runsOf((p) => Math.abs(p.x) > strapX && p.y > pitY && Math.abs(p.x) < pitX);
    // (Each armhole's run carried on to the underarm point itself, so the binding closes over the side seam there: NDT saw
    // a notch of the panel's colour at the armhole's foot.)
    const U = this.points?.U;
    if (U) for (const run of armholes) {
      const end = Math.abs(run.at(-1).y - U[1]) < Math.abs(run[0].y - U[1]) ? 'end' : 'start', sx = Math.sign((end === 'end' ? run.at(-1) : run[0]).x) || 1;
      const pit = { x: sx * U[0], y: U[1] };
      if (end === 'end') run.push(pit); else run.unshift(pit);
    }
    return (this[key] = { neck, armholes });
  }

  /**
   * The finished edges, each a run of outline points in garment metres: the hem (each leg
   * opening on shorts) and each sleeve end. Bands and stitching follow them at an even
   * distance, so they are the same width all the way round the body and the arms.
   */
  edges() {
    if (this._edges) return this._edges;
    const poly = this.outline, n = poly.length, shorts = this.kind === 'shorts';
    const sleeves = SLEEVED.includes(this.kind);
    // The cuff's corners: the garment's own (the raglan's, garment.js points) or the tee's.
    const [ax, ay] = this.points?.CT ?? [0.418, 0.566], [bx, by] = this.points?.CB ?? [0.372, 0.476];
    const a = { x: ax, y: ay }, b = { x: bx, y: by }, dx = b.x - a.x, dy = b.y - a.y;
    const onCuff = (p) => {
      const x = Math.abs(p.x), t = ((x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy);
      return t >= 0 && t <= 1 && Math.hypot(x - a.x - dx * t, p.y - a.y - dy * t) < 0.006;
    };
    // Shorts made with their finished edges marked (legs with side splits) take those: the hem curves up into the split.
    const kinds = shorts && this.edgeMask
      ? poly.map((p, i) => (this.edgeMask[i] && p.y < this.frame.maxY - 0.05 ? 'hem' : null))
      : poly.map((p) => (p.y < 0.03 && (!shorts || Math.abs(p.x) > 0.035) ? 'hem' : sleeves && onCuff(p) ? 'cuff' : null));
    const runs = [], start = kinds.findIndex((k, i) => k !== kinds[(i - 1 + n) % n]);
    for (let i = Math.max(0, start), seen = 0; start >= 0 && seen < n;) {
      const kind = kinds[i], points = [];
      while (seen < n && kinds[i] === kind) { points.push(poly[i]); i = (i + 1) % n; seen++; }
      if (kind && points.length > 1) runs.push({ kind, points });
    }
    return (this._edges = runs);
  }

  /** An edge run moved `d` metres into the garment, square to the edge, and `ext` metres on past each end. (`d` may
   * be a list, one distance for each point.) */
  inset(points, d, ext = 0) {
    const n = points.length;
    const out = points.map((p, i) => {
      const di = Array.isArray(d) ? d[i] : d;
      const a = points[Math.max(0, i - 1)], b = points[Math.min(n - 1, i + 1)], l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      let nx = -(b.y - a.y) / l, ny = (b.x - a.x) / l;
      if (!this.contains(p.x + nx * 0.003, p.y + ny * 0.003)) { nx = -nx; ny = -ny; }
      return { x: p.x + nx * di, y: p.y + ny * di };
    });
    if (ext) {
      const on = (p, q) => { const l = Math.hypot(p.x - q.x, p.y - q.y) || 1; return { x: p.x + ((p.x - q.x) / l) * ext, y: p.y + ((p.y - q.y) / l) * ext }; };
      return [on(out[0], out[1]), ...out, on(out[n - 1], out[n - 2])];
    }
    return out;
  }

  /**
   * A ready-made model's print carried on past the pattern's outline (the football jersey: where its cloth lies past the
   * pattern, in the folds at its armpits and cuffs): the colours at the edge spread outwards about 7 cm, so the body's
   * plain colour never shows there. On the painter's one kept layer (no new canvas per repaint).
   */
  bleedOutline(back) {
    const g = this.ctx, H = this.canvas.height, x0 = back ? H : 0;
    const layer = (this._yokeLayer ??= document.createElement('canvas'));
    if (layer.width !== H || layer.height !== H) { layer.width = H; layer.height = H; }
    const lg = layer.getContext('2d');
    lg.setTransform(1, 0, 0, 1, 0, 0);
    lg.globalCompositeOperation = 'source-over';
    lg.globalAlpha = 1;
    lg.clearRect(0, 0, H, H);
    // This side's print inside its outline only (`sleeves`: only its sleeves, raglan pieces up to the neck).
    const copy = (sleeves) => {
      lg.save();
      this.side(back, lg);
      const m = lg.getTransform();
      lg.setTransform(m.a, m.b, m.c, m.d, m.e - x0, m.f);
      lg.beginPath();
      (back && this.backOutline ? this.backOutline : this.outline).forEach((q, i) => (i ? lg.lineTo(q.x, q.y) : lg.moveTo(q.x, q.y)));
      lg.closePath();
      lg.clip();
      if (sleeves) {
        lg.beginPath();
        for (const poly of zoneOutlines(this.kind, 'sleeves')) { poly.forEach(([x, y], i) => (i ? lg.lineTo(x, y) : lg.moveTo(x, y))); lg.closePath(); }
        lg.clip();
      }
      lg.setTransform(1, 0, 0, 1, 0, 0);
      lg.drawImage(this.canvas, x0, 0, H, H, 0, 0, H, H);
      lg.restore();
    };
    // Spread outwards: copies of itself under it, a little further each time.
    const spread = (radii) => {
      lg.globalCompositeOperation = 'destination-over';
      // (Eight ways each time, the diagonals too: four alone left straight streaks across the armpits' folds.)
      for (const r of radii) for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r], [r * 0.7, r * 0.7], [-r * 0.7, r * 0.7], [r * 0.7, -r * 0.7], [-r * 0.7, -r * 0.7]]) lg.drawImage(layer, Math.round(dx), Math.round(dy));
      lg.globalCompositeOperation = 'source-over';
    };
    // (The sleeves first, so the notch under each arm (where the model's cloth folds from the sleeve's underside into the
    // side seam) takes the sleeve's colour; then the whole side.)
    copy(true);
    spread([1, 2, 3, 5, 8, 12, 18, 27, 40, 60]);
    copy(false);
    spread([1, 2, 3, 5, 8, 12, 18, 27, 40, 60]);
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(layer, x0, 0);
    g.restore();
  }

  /** Fills an even stripe along an edge run, from `from` to `to` metres in from it. */
  bandBetween(points, from, to) {
    const g = this.ctx, path = [...this.inset(points, from, 0.002), ...this.inset(points, to, 0.002).reverse()];
    g.beginPath();
    path.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
    g.closePath();
    g.fill();
  }

  /** Fills an even band `w` metres wide along an edge run (clipped to the outline by the caller). */
  band(points, w) {
    const g = this.ctx, path = [...this.inset(points, -0.004, 0.03), ...this.inset(points, w, 0.03).reverse()];
    g.beginPath();
    path.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
    g.closePath();
    g.fill();
  }

  proceduralPattern(design, name = design.pattern, ink = mix(design.main, design.secondary, 0.35)) {
    // The netball dress is taller than the patterns' 0.8 m: they are drawn as on a top (from its shoulders down), and
    // again below for the skirt's hem. Its Blades are its own (dressBlades).
    if (isDress(this.kind)) {
      if (name === 'Blades') return this.dressBlades(design, ink);
      const g = this.ctx;
      for (const [dy, y0, y1] of [[DRESS_RAISE, DRESS_RAISE, 1.2], [DRESS_RAISE - 0.8, -0.2, DRESS_RAISE]]) {
        g.save();
        g.beginPath();
        g.rect(-0.6, y0, 1.2, y1 - y0);
        g.clip();
        g.translate(0, dy);
        this.patternTile(design, name, ink);
        g.restore();
      }
      return;
    }
    // The jersey's Blades are the client's Rugby League jersey's own (jerseyBlades).
    // (The shorts' too: the same picture's flames down their sides.)
    if ((this.kind === 'jersey' || this.kind === 'shorts') && name === 'Blades' && this._jerseyBlades) return this.jerseyBlades(design, ink);
    // A garment wider than the patterns' metre (a hoodie's long sleeves) repeats them a metre to each side.
    if (this.frame.maxX <= 0.5) {
      const patternTop = this.kind === 'trackpants' && HEX.test(design.zoneColors?.menTights ?? '')
        ? Math.max(0.8, this.frame.maxY)
        : 0.8;
      return this.patternTile(design, name, ink, patternTop);
    }
    const g = this.ctx;
    for (const dx of [-1, 0, 1]) {
      g.save();
      g.translate(dx, 0);
      g.beginPath();
      g.rect(-0.5, -0.5, 1, 2);
      g.clip();
      this.patternTile(design, name, ink);
      g.restore();
    }
  }

  /**
   * The jersey's Blades (RF1 2026-10-30): the client's Rugby League jersey picture's shapes, laid back onto the flat
   * print (jerseyblades.js), on both sides of the front and the back: the tribal flames up each side, the light cyan
   * stripes and claws over the shoulders and the royal blue flames on the sleeves. Tinted from light cyan (the Accent,
   * lightened) through the Accent to `ink` (the Pattern colour; royal blue on the picture).
   */
  jerseyBlades(design, ink) {
    const cyan = HEX.test(design.accent ?? '') ? design.accent : '#16b4f0';
    const royal = typeof ink === 'string' && (HEX.test(ink) || ink.startsWith('rgb(')) ? ink : HEX.test(design.patternColor ?? '') ? design.patternColor : '#1672f5';
    const key = cyan + royal;
    if (this._jerseyBladesKey !== key) {
      this._jerseyBladesTint = tintJerseyBlades(this._jerseyBlades, cyan, royal);
      this._jerseyBladesKey = key;
    }
    const g = this.ctx, J = this.kind === 'shorts' ? SHORTS_BLADES : JERSEY_BLADES;
    for (const s of [-1, 1]) {
      g.save();
      g.translate(0, J.top);
      g.scale(s / J.ppm, -1 / J.ppm);
      g.drawImage(this._jerseyBladesTint, 0, 0);
      g.restore();
    }
  }

  /** The netball dress's half-width at a height (garment metres): where its outline is widest there (the side seam;
   *  above the underarm, the armhole). */
  dressHalf(y) {
    // (Not below the side seam's foot, points.H: the curved hem under it would pull the ribbons in at the hem.)
    y = Math.max(y, this.points?.H?.[1] ?? 0);
    let best = 0;
    const poly = this.outline;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[j], b = poly[i];
      if ((a.y > y) === (b.y > y) || (a.x < 0 && b.x < 0)) continue;
      best = Math.max(best, a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y));
    }
    return best || 0.2;
  }

  /**
   * The netball dress's Blades (the client's Netball dress picture; WF1, measured by ND1 2026-10-29): flowing ribbons
   * down each side instead of the jersey's blades, as the picture shows them once laid back onto the flat dress (its
   * colours read pixel by pixel through the 3D front view). Each ribbon's rows: [height, inner and outer edge as a
   * share of the dress's half-width there] (beyond 1: on round the side seam), top down.
   *  - SIDE: a band down each side of the top from the underarm, azure shading to royal blue, in at the waist and on
   *    round the hips;
   *  - CYAN: a cyan edge along the band's inner side, on down the skirt as a ribbon that crosses out to the hem's side;
   *  - OUTER: an azure ribbon from the hip round the side to the hem;
   *  - INNER: a royal blue ribbon from under the bib's corner sweeping out to the hem, lighter towards it.
   * Black between them.
   * The royal blue is the pattern's colour, the cyan the accent, the azure halfway between (the picture's three
   * blues, 4,82,220 / 2,140,248 / 6,190,250).
   */
  dressBlades(design, ink) {
    const g = this.ctx, accent = HEX.test(design.accent ?? '') ? design.accent : null;
    // (The default ink is a mix, 'rgb(r,g,b)'; a gradient ink paints every ribbon.)
    const rgb = typeof ink === 'string' && /^rgb\((\d+),(\d+),(\d+)\)$/.exec(ink.replace(/\s/g, ''));
    const base = typeof ink === 'string' && HEX.test(ink) ? ink : rgb ? `#${rgb.slice(1, 4).map((v) => (+v).toString(16).padStart(2, '0')).join('')}` : null;
    const solid = !!(base && accent);
    const cyan = solid ? '#' + hexRgb(accent).map((v, i) => Math.round(v + ([0, 236, 255][i] - v) * 0.4).toString(16).padStart(2, '0')).join('') : ink, azure = solid ? mix(base, accent, 0.4) : ink;
    // (Clean smooth ribbons, round the side seam where they reach it, black gaps between: DT6.)
    // (Off the side seam from the waist down, ending in a point on the hip: the hips' sides stay black, as the picture.)
    // (Only a thin black edge round the hips, 7 % of the half-width each side of the seam: from the side the hips show
    // the strips, not a black diamond.)
    // (ND2: the picture traced level by level: one strip per side from the armhole (thin cyan at the bust, azure at the
    // waist, cyan on the hips with a thin black edge outside), on round the side to the hem; a royal strip from under
    // the bib's corner, beside it on the hips, leaning out towards the hem; black between them lower down.)
    // (ND2 / DT8: the rows traced from the client's picture laid back onto the flat dress (bake). The strip's top
    // carries on from the armhole binding's inner edge just above the underarm and turns in on a long diagonal (no
    // level top edge); on the skirt the strip and the inner ribbon touch, one ribbon, until a black wedge opens
    // between them low on the skirt.)
    const SIDE = [[0.7, 0.94, 1.0], [0.689, 0.935, 1.0], [0.675, 0.86, 1.0], [0.66, 0.76, 1.0], [0.645, 0.71, 0.97], [0.62, 0.67, 0.95],
      [0.54, 0.63, 0.92], [0.48, 0.58, 0.9], [0.42, 0.55, 0.88], [0.38, 0.53, 0.8], [0.35, 0.52, 0.735], [0.314, 0.54, 0.745],
      [0.278, 0.6, 0.8], [0.26, 0.64, 0.84], [0.24, 0.67, 0.88], [0.22, 0.71, 0.93], [0.2, 0.73, 0.98], [0.18, 0.75, 1.05],
      [0.16, 0.755, 1.06], [0.14, 0.765, 1.04], [0.12, 0.78, 1.02], [0.09, 0.81, 1.0], [0.06, 0.84, 1.0], [0.04, 0.88, 0.99], [0.025, 0.95, 0.97]];
    const INNER = [[0.4, 0.43, 0.45], [0.38, 0.42, 0.48], [0.36, 0.41, 0.515], [0.34, 0.41, 0.53], [0.32, 0.41, 0.545], [0.3, 0.42, 0.57],
      [0.28, 0.44, 0.605], [0.26, 0.45, 0.645], [0.24, 0.47, 0.675], [0.22, 0.5, 0.715], [0.2, 0.514, 0.735], [0.18, 0.529, 0.755],
      [0.16, 0.543, 0.765], [0.14, 0.558, 0.762], [0.12, 0.572, 0.755], [0.1, 0.586, 0.748], [0.08, 0.601, 0.743], [0.06, 0.615, 0.742],
      [0.04, 0.63, 0.745], [-0.03, 0.68, 0.76]];
    // (FN13, the user: the inner ribbon's inner edge and the side strip's inner edge run straight and smooth to the hem.)
    /** An edge's share at height y (rows from the top down; smooth through them). */
    const share = (rows, k, y) => {
      let i = 0;
      while (i < rows.length - 2 && y < rows[i + 1][0]) i++;
      const p = (j) => rows[Math.max(0, Math.min(rows.length - 1, j))][k];
      const t = Math.min(1, Math.max(0, (rows[i][0] - y) / (rows[i][0] - rows[i + 1][0])));
      const [p0, p1, p2, p3] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
      return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t);
    };
    // (FN13, DT11: the inner ribbon's inner edge one straight line from 60% down (y .28) to the hem.)
    const innerX = (rows, y) => {
      const y0 = 0.28, y1 = rows.at(-1)[0];
      if (rows !== INNER || y > y0) return share(rows, 1, y) * this.dressHalf(y);
      const a = share(rows, 1, y0) * this.dressHalf(y0), b = share(rows, 1, y1) * this.dressHalf(y1);
      // (Straight as seen on the tile view: the skirt's flare bends a flat straight line outwards low down, so pulled in
      // up to 4.5% towards the hem: FN13, measured with edge.py.)
      const k = Math.min(1, Math.max(0, (0.15 - y) / 0.14)), pull = 1 - 0.045 * k * k * (3 - 2 * k);
      return (a + ((b - a) * (y0 - y)) / (y0 - y1)) * pull;
    };
    // Each ribbon also stroked thinly in its own colour, so neighbouring ribbons meet without a dark hairline.
    const ribbon = (rows, fill) => {
      const top = rows[0][0], foot = rows.at(-1)[0], steps = Math.max(8, Math.round((top - foot) / 0.004));
      for (const s of [-1, 1]) {
        g.beginPath();
        for (let i = 0; i <= steps; i++) { const y = top - ((top - foot) * i) / steps; g.lineTo(s * share(rows, 2, y) * this.dressHalf(y), y); }
        for (let i = steps; i >= 0; i--) { const y = top - ((top - foot) * i) / steps; g.lineTo(s * innerX(rows, y), y); }
        g.closePath();
        g.fillStyle = fill;
        g.fill();
        g.lineWidth = 0.0012;
        g.lineJoin = 'round';
        g.strokeStyle = fill;
        g.stroke();
      }
    };
    /** A vertical blend between two colours (top `y0` to `y1`). */
    const fade = (from, to, y0, y1) => {
      if (!solid) return ink;
      const grad = g.createLinearGradient(0, y0, 0, y1);
      grad.addColorStop(0, from);
      grad.addColorStop(1, to);
      return grad;
    };
    /**
     * The light on a twisting ribbon (the client's picture: light cyan, mid and deep blue in diagonal bands along each
     * strip): soft streaks inside the ribbon, each crossing its width as it runs down (from `a` to `b`, shares of the
     * ribbon's width), lighter or darker over its own colour.
     */
    const sheen = (rows, streaks) => {
      const top = rows[0][0], foot = rows.at(-1)[0], steps = Math.max(8, Math.round((top - foot) / 0.004));
      for (const s of [-1, 1]) for (const [a, b, w, style] of streaks) {
        // (Eight soft layers, narrowing: a smooth band, brightest along its middle, no hard edges.)
        for (let L = 0; L < 8; L++) {
          const k = 1 - L * 0.11, alpha = 0.16;
          g.beginPath();
          const at = (i, side) => {
            const y = top - ((top - foot) * i) / steps, t = i / steps, c = a + (b - a) * t, h = (w * k) / 2;
            const i0 = share(rows, 1, y), i1 = share(rows, 2, y), f = Math.min(1, Math.max(0, c + side * h));
            return [s * (i0 + (i1 - i0) * f) * this.dressHalf(y), y];
          };
          for (let i = 0; i <= steps; i++) g.lineTo(...at(i, -1));
          for (let i = steps; i >= 0; i--) g.lineTo(...at(i, 1));
          g.closePath();
          g.globalAlpha = alpha * (style === DEEP ? 0.5 : 0.8);
          g.fillStyle = style;
          g.fill();
        }
      }
      g.globalAlpha = 1;
    };
    const LIGHT = 'rgba(0,200,255,0.9)', DEEP = 'rgba(0,40,170,0.9)';
    g.save();
    // (FN12, DT10: the lit ridge beside each bib crease, painted in soft as the client's evenly lit picture (31-41 there),
    // since the studio's key light leaves the wearer's left one dull.)
    for (const sx of [-1, 1]) {
      const grad = g.createLinearGradient(0, 0.6, 0, 0.37);
      grad.addColorStop(0, 'rgba(92,94,98,0)'); grad.addColorStop(0.2, 'rgba(92,94,98,0.75)');
      grad.addColorStop(0.75, 'rgba(92,94,98,0.75)'); grad.addColorStop(1, 'rgba(92,94,98,0)');
      g.fillStyle = grad;
      for (let L = 0; L < 5; L++) { g.globalAlpha = sx < 0 ? 0.17 : 0.3; const w = 0.012 - L * 0.002; g.fillRect(sx * 0.126 - w / 2, 0.37, w, 0.23); }
      g.globalAlpha = 1;
    }
    // The top's side panels azure shading down to royal blue under a cyan edge; on the skirt an azure ribbon round each
    // side, the cyan ribbon crossing over it to the hem, the royal ribbon (lighter towards the hem) inside them.
    // (Flat picture colours, no shading painted in: the 3D light gives the folds. Cyan at the bust, azure through the
    // waist, cyan on the hips, azure down the skirt; the inner strip royal; dark gaps between them.)
    const C = '#00b4f4', A = '#0a76ea', R = '#0253d7';
    const sideFill = (() => {
      if (!solid) return ink;
      const grad = g.createLinearGradient(0, 0.7, 0, -0.03);
      const at = (y) => (0.7 - y) / 0.73;
      grad.addColorStop(at(0.7), C);
      grad.addColorStop(at(0.56), C);
      grad.addColorStop(at(0.48), A);
      grad.addColorStop(at(0.42), A);
      grad.addColorStop(at(0.36), C);
      grad.addColorStop(at(0.26), C);
      grad.addColorStop(at(0.16), A);
      grad.addColorStop(at(-0.03), A);
      return grad;
    })();
    // (The outer strip in flat pieces split by LONG diagonal lines running nearly along it, like a ribbon twisting and
    // overlapping (the client's side crop, 284): cyan round the armhole tapering off on the outside, deep azure, a cyan
    // sliver widening from the inner edge to fill the strip at the hips, royal overlapping it from the inside down to
    // the hem, a deep azure sliver along the outside lower down. u = across the strip (0 inside, 1 outside).)
    if (!solid) ribbon(SIDE, sideFill);
    else {
      const AZ = '#0a74e8', top = SIDE[0][0], foot = SIDE.at(-1)[0], steps = Math.max(8, Math.round((top - foot) / 0.004));
      const clamp = (v) => Math.min(1.6, Math.max(-0.05, v));
      // (Traced from the bake: cyan out of the binding, azure coming in from the outside on a long diagonal from the
      // underarm, all azure by mid-bust; a cyan sliver widening from the inside at the waist to fill the strip on the
      // hips, then giving way to azure from the outside on a long diagonal: it ends about 77 % down the dress, as the
      // picture's. No royal in this strip: the royal is the inner ribbon beside it.)
      const pieces = [
        [AZ, () => -0.05, () => 1.6],
        [C, () => -0.05, (y) => clamp((y - 0.6) / 0.08)],
        [C, () => -0.05, (y) => clamp(Math.min((0.52 - y) / 0.2, (y - 0.185) / 0.095))],
      ];
      for (const sd of [-1, 1]) {
        const X = (u, y) => { const s1 = share(SIDE, 1, y), s2 = share(SIDE, 2, y); return sd * (s1 + (s2 - s1) * u) * this.dressHalf(y); };
        // (The pieces measured across the strip up to the side seam (u 1), so the part round the side ends where the
        // front does; beyond the seam (u > 1) the outer pieces carry on.)
        const Xp = (u, y) => { const s1 = share(SIDE, 1, y), s2 = Math.min(1, share(SIDE, 2, y)); return sd * (s1 + (s2 - s1) * u) * this.dressHalf(y); };
        g.save();
        g.beginPath();
        for (let i = 0; i <= steps; i++) { const y = top - ((top - foot) * i) / steps; g.lineTo(X(1, y), y); }
        for (let i = steps; i >= 0; i--) { const y = top - ((top - foot) * i) / steps; g.lineTo(X(0, y), y); }
        g.closePath();
        g.clip();
        for (const [colour, lo, hi] of pieces) {
          g.beginPath();
          for (let i = 0; i <= steps; i++) { const y = top + 0.02 - ((top - foot + 0.04) * i) / steps; g.lineTo(Xp(Math.min(lo(y), hi(y)), y), y); }
          for (let i = steps; i >= 0; i--) { const y = top + 0.02 - ((top - foot + 0.04) * i) / steps; g.lineTo(Xp(hi(y), y), y); }
          g.closePath();
          g.fillStyle = colour;
          g.fill();
        }
        g.restore();
      }
    }
    // The inner ribbon: royal, the azure coming in from its inner side on a long diagonal low on the skirt (all azure
    // near the hem), as the picture.
    if (!solid) ribbon(INNER, ink);
    else {
      const top = INNER[0][0], foot = INNER.at(-1)[0], steps = Math.max(8, Math.round((top - foot) / 0.004));
      const clamp = (v) => Math.min(1.05, Math.max(-0.05, v));
      const pieces = [[R, () => -0.05, () => 1.05], ['#0a74e8', () => -0.05, (y) => clamp((0.21 - y) / 0.12)]];
      for (const sd of [-1, 1]) {
        const X = (u, y) => { const x1 = innerX(INNER, y), x2 = share(INNER, 2, y) * this.dressHalf(y); return sd * (x1 + (x2 - x1) * u); };
        g.save();
        g.beginPath();
        for (let i = 0; i <= steps; i++) { const y = top - ((top - foot) * i) / steps; g.lineTo(X(1, y), y); }
        for (let i = steps; i >= 0; i--) { const y = top - ((top - foot) * i) / steps; g.lineTo(X(0, y), y); }
        g.closePath();
        g.clip();
        for (const [colour, lo, hi] of pieces) {
          g.beginPath();
          for (let i = 0; i <= steps; i++) { const y = top + 0.02 - ((top - foot + 0.04) * i) / steps; g.lineTo(X(Math.min(lo(y), hi(y)), y), y); }
          for (let i = steps; i >= 0; i--) { const y = top + 0.02 - ((top - foot + 0.04) * i) / steps; g.lineTo(X(hi(y), y), y); }
          g.closePath();
          g.fillStyle = colour;
          g.fill();
        }
        g.restore();
      }
    }
    g.restore();
  }

  /** One metre of a pattern (x -0.5 to 0.5). */
  patternTile(design, name, ink, patternTop = 0.8) {
    const g = this.ctx;
    g.strokeStyle = ink;
    g.fillStyle = ink;
    if (name === 'Hoops') {
      for (let y = 0.02; y < 0.8; y += 0.07) g.fillRect(-0.5, y, 1, 0.032);
    } else if (name === 'Dots') {
      for (let y = 0.01; y < patternTop; y += 0.026) {
        for (let x = -0.5 + ((y * 100) % 2 ? 0.013 : 0); x < 0.5; x += 0.026) {
          g.beginPath();
          g.arc(x, y, 0.0055, 0, Math.PI * 2);
          g.fill();
        }
      }
    } else if (name === 'Diagonal') {
      g.lineWidth = 0.012;
      for (let x = -1.2; x < 0.6; x += 0.05) {
        g.beginPath();
        g.moveTo(x, 0);
        g.lineTo(x + 0.8, 0.8);
        g.stroke();
      }
    } else if (name === 'Tribal') {
      // Bands of interlocking triangles with a fine double line.
      for (let y = 0.03; y < 0.8; y += 0.11) {
        for (let x = -0.5; x < 0.5; x += 0.05) {
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x + 0.025, y + 0.045);
          g.lineTo(x + 0.05, y);
          g.closePath();
          g.fill();
        }
        g.fillRect(-0.5, y + 0.055, 1, 0.005);
        g.fillRect(-0.5, y + 0.066, 1, 0.0025);
      }
    } else if (name === 'Camo') {
      let seed = 7;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < 160; i++) {
        const x = -0.5 + rnd(), y = rnd() * 0.8, r = 0.015 + rnd() * 0.035;
        g.beginPath();
        g.ellipse(x, y, r * 1.6, r, rnd() * Math.PI, 0, Math.PI * 2);
        g.fill();
      }
    } else if (name === 'Stripes') {
      g.lineWidth = 0.004;
      for (let x = -0.5; x <= 0.5; x += 0.028) {
        g.beginPath();
        g.moveTo(x, 0);
        g.lineTo(x, patternTop);
        g.stroke();
      }
    } else if (name === 'Chevron') {
      g.lineWidth = 0.006;
      for (let y = 0.05; y < 0.62; y += 0.045) {
        g.beginPath();
        g.moveTo(-0.5, y + 0.12);
        g.lineTo(0, y);
        g.lineTo(0.5, y + 0.12);
        g.stroke();
      }
    } else if (name === 'Swirl') {
      // A dense maze of winding lines, like brain coral (the client's football and hockey jersey pictures, task 9.154;
      // DT3): the ridges of a band-limited wave sum, drawn as a mask, strong up top and fading down the sleeve and chest.
      const sleeve = this._swirlSleeve === true, mask = swirlMask(sleeve);
      const fill = typeof ink === 'string' ? ink : HEX.test(design.patternColor ?? '') ? design.patternColor : design.secondary;
      // (LIVEFIX L1 2026-11-12: the tinted maze kept per colour (the last 4), not a new canvas per side at every repaint.)
      this._swirlTints ??= new Map();
      let c = this._swirlTints.get(`${sleeve}|${fill}`);
      if (!c) {
        if (this._swirlTints.size >= 4) this._swirlTints.clear();
        c = document.createElement('canvas');
        c.width = mask.width;
        c.height = mask.height;
        const cg = c.getContext('2d');
        cg.drawImage(mask, 0, 0);
        cg.globalCompositeOperation = 'source-in';
        cg.fillStyle = fill;
        cg.fillRect(0, 0, c.width, c.height);
        this._swirlTints.set(`${sleeve}|${fill}`, c);
      }
      // The mask's row 0 is the top (y 0.82); the side's frame has y up.
      g.save();
      g.translate(-0.5, 0.82);
      g.scale(1 / c.width, -0.82 / c.height);
      g.drawImage(c, 0, 0);
      g.restore();
    } else if (name === 'Blades') {
      // Sharp flame-like blades (the client's Rugby League jersey, RL1 2026-10-29): thick pointed blades stacked up each
      // side seam, pointing up towards the chest, and blades fanning out from each shoulder over the sleeve top, with the
      // body colour showing between them; each has a lighter edge in the accent colour (cyan on the picture).
      const glow = mix(ink, design.accent ?? ink, 0.7);
      // A blade from its base (x0, y0)-(x1, y1) to a sharp tip (tx, ty), its edges bowed by `bow` (metres).
      const blade = (x0, y0, x1, y1, tx, ty, bow) => {
        const nx = -(ty - (y0 + y1) / 2), ny = tx - (x0 + x1) / 2, l = Math.hypot(nx, ny) || 1, ox = (nx / l) * bow, oy = (ny / l) * bow;
        g.beginPath();
        g.moveTo(x0, y0);
        g.quadraticCurveTo((x0 + tx) / 2 + ox, (y0 + ty) / 2 + oy, tx, ty);
        g.quadraticCurveTo((x1 + tx) / 2 + ox * 0.4, (y1 + ty) / 2 + oy * 0.4, x1, y1);
        g.closePath();
        g.fill();
      };
      for (const s of [-1, 1]) {
        const paint = (x0, y0, x1, y1, tx, ty, bow) => {
          g.fillStyle = ink;
          blade(s * x0, y0, s * x1, y1, s * tx, ty, s * bow);
          // The cyan edge: a thinner blade along its upper side.
          g.fillStyle = glow;
          blade(s * x0, y0, s * (x0 + (x1 - x0) * 0.3), y0 + (y1 - y0) * 0.3, s * tx, ty, s * bow);
        };
        // Up the side: four thick blades, the base on the side seam, the tip up and in, black between them.
        for (let i = 0; i < 4; i++) {
          const yb = -0.02 + i * 0.13;
          paint(0.33, yb + 0.12, 0.33, yb, 0.15 + i * 0.025, yb + 0.25 - i * 0.02, 0.035);
        }
        // Long thin flames inside them, low down.
        paint(0.2, -0.02, 0.26, -0.02, 0.12, 0.3, 0.02);
        // Over the shoulder: three blades from the neck side fanning out along the sleeve top, towards the cuff.
        paint(0.16, 0.78, 0.24, 0.75, 0.42, 0.56, 0.02);
        paint(0.26, 0.73, 0.33, 0.7, 0.46, 0.5, 0.015);
        paint(0.35, 0.68, 0.41, 0.65, 0.48, 0.47, 0.01);
        // A thin blade over the collarbone, pointing down and in.
        paint(0.17, 0.74, 0.22, 0.73, 0.1, 0.61, 0.01);
      }
    } else if (name === 'Shards') {
      // The shooting shirt picture's side panels (shootingshirt.js): pattern-colour panels with trim-colour blades.
      drawShards(g, ink, this.zoneFill(design, 'secondary'));
    } else if (name === 'Sash') {
      // CLIENT25 2026-11-25 (more patterns): a broad sash from the right shoulder to the left hip, with a fine line each side.
      g.save();
      g.translate(0, 0.42);
      g.rotate(Math.atan2(0.62, 0.8));
      g.fillRect(-1, -0.06, 2, 0.12);
      g.fillRect(-1, 0.078, 2, 0.01);
      g.fillRect(-1, -0.088, 2, 0.01);
      g.restore();
    } else if (name === 'Fade') {
      // CLIENT25: the pattern colour rising from the hem and fading out over the chest.
      if (typeof ink === 'string' && HEX.test(ink)) {
        const fade = g.createLinearGradient(0, 0, 0, 0.56);
        fade.addColorStop(0, ink);
        fade.addColorStop(0.35, `${ink}b0`);
        fade.addColorStop(1, `${ink}00`);
        g.fillStyle = fade;
        g.fillRect(-0.5, -0.02, 1, 0.6);
      } else {
        for (let i = 0; i < 70; i++) {
          g.globalAlpha = Math.pow(1 - i / 70, 1.6);
          g.fillRect(-0.5, -0.02 + i * 0.008, 1, 0.0082);
        }
        g.globalAlpha = 1;
      }
    } else if (name === 'Halftone') {
      // CLIENT25: halftone dots, large at the hem and shrinking to nothing up the body.
      let row = 0;
      for (let y = 0.012; y < 0.6; y += 0.021, row++) {
        const r = 0.0098 * Math.pow(Math.max(0, 1 - y / 0.6), 0.85);
        if (r < 0.0012) continue;
        for (let x = -0.5 + (row % 2 ? 0.0105 : 0); x < 0.52; x += 0.021) {
          g.beginPath();
          g.arc(x, y, r, 0, Math.PI * 2);
          g.fill();
        }
      }
    } else if (name === 'Prism') {
      // CLIENT25: geometric shards, a low-poly field of triangles in the pattern colour at many strengths.
      let seed = 11;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const cw = 0.085, ch = 0.075, pts = [];
      for (let j = 0; j <= 12; j++) {
        pts.push([]);
        for (let i = 0; i <= 13; i++) pts[j].push([-0.55 + i * cw + (i && i < 13 ? (rnd() - 0.5) * cw * 0.7 : 0), -0.05 + j * ch + (j && j < 12 ? (rnd() - 0.5) * ch * 0.7 : 0)]);
      }
      const tri = (a, b, c) => {
        const k = rnd();
        if (k < 0.38) return;
        g.globalAlpha = 0.18 + ((k - 0.38) / 0.62) * 0.75;
        g.beginPath();
        g.moveTo(...a);
        g.lineTo(...b);
        g.lineTo(...c);
        g.closePath();
        g.fill();
      };
      for (let j = 0; j < 12; j++) {
        for (let i = 0; i < 13; i++) {
          const a = pts[j][i], b = pts[j][i + 1], c = pts[j + 1][i], d = pts[j + 1][i + 1];
          if ((i + j) % 2) { tri(a, b, d); tri(a, d, c); } else { tri(a, b, c); tri(b, d, c); }
        }
      }
      g.globalAlpha = 1;
    } else if (name === 'Brush') {
      // CLIENT25: bold dry-brush strokes across the chest and low on the body, each made of many fine bristle lines.
      let seed = 5;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      g.lineCap = 'round';
      for (const [x0, y0, x1, y1, w] of [[-0.52, 0.5, 0.52, 0.6, 0.075], [-0.4, 0.36, 0.5, 0.41, 0.045], [-0.52, 0.12, 0.3, 0.2, 0.06]]) {
        const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy), nx = -dy / len, ny = dx / len;
        for (let b = 0; b < 26; b++) {
          const off = (rnd() - 0.5) * w, s = rnd() * 0.08, e = 1 - rnd() * 0.12;
          g.globalAlpha = 0.45 + rnd() * 0.55;
          g.lineWidth = 0.002 + rnd() * 0.006;
          g.beginPath();
          for (let t = s; t <= e + 1e-6; t += 0.05) {
            const wob = Math.sin(t * 9 + b) * 0.003;
            const px = x0 + dx * t + nx * (off + wob), py = y0 + dy * t + ny * (off + wob);
            if (t === s) g.moveTo(px, py); else g.lineTo(px, py);
          }
          g.stroke();
        }
      }
      g.globalAlpha = 1;
      g.lineCap = 'butt';
    } else if (name === 'Waves') {
      // CLIENT25: fine vertical pinstripes that wave down the body.
      g.lineWidth = 0.0035;
      for (let x = -0.5; x <= 0.52; x += 0.034) {
        g.beginPath();
        for (let y = 0; y <= 0.82; y += 0.01) {
          const px = x + 0.011 * Math.sin(y * 16 + x * 5);
          if (y === 0) g.moveTo(px, y); else g.lineTo(px, y);
        }
        g.stroke();
      }
    } else if (name === 'Velocity') {
      g.globalAlpha = 0.85;
      for (let i = 0; i < 9; i++) {
        const y = 0.04 + i * 0.05;
        for (const dir of [-1, 1]) {
          g.beginPath();
          g.moveTo(dir * 0.26, y);
          g.lineTo(dir * (0.1 + i * 0.006), y + 0.09);
          g.lineTo(dir * (0.1 + i * 0.006), y + 0.105);
          g.lineTo(dir * 0.26, y + 0.03);
          g.closePath();
          g.fill();
        }
      }
      g.globalAlpha = 1;
    }
  }

  async paint(design) {
    const g = this.ctx;
    // A design made for the old netball dress opens on the new one with its colours mapped to its parts (netballdress.js).
    if (isDress(this.kind)) design = dressDesign(design);
    g.setTransform(1, 0, 0, 1, 0, 0);
    // The socks: their tile picture's layout first (the parts' regions follow it).
    if (this.kind === 'socks') setSockLayout(design);
    // A factory print layout: its panels are the print (warped into layoutBase by layout-warp.js); only the
    // sewing and the user's own artwork go on top.
    if (design.layout && this.layoutBase) {
      g.fillStyle = this.layoutFill ?? design.main;
      g.fillRect(0, 0, this.canvas.width, this.canvas.height);
      g.drawImage(this.layoutBase, 0, 0, this.canvas.width, this.canvas.height);
      for (const back of [false, true]) {
        g.save();
        this.clipOutline(back);
        this.stitches(back, this.tailoring(back).stitches);
        g.restore();
      }
      // (A model printed from its swatches under a design picture (main.js layoutSwatch, MODELQ6 2026-11-17): its bindings in
      // the picture's binding colour, its inside facings in the picture's own colour, never what the warped picture has there.)
      // (FIXER27-FIT: not on a print laid through the model's fit (model.drawn 'fit'): its places are the fit's own, and the
      // squares fell on random spots of it: light-blue blocks on the basketball singlet under an AI mockup)
      if (this.layoutSwatch && this.model?.swatch?.length && this.model.drawn !== 'fit') {
        this.side(false);
        this.model.swatch.forEach(([x, y], which) => { g.fillStyle = which <= 1 || (which === 3 && !this.model.insert) ? this.layoutSwatch.band : this.layoutSwatch.inside; g.fillRect(x - 0.02, y - 0.02, 0.04, 0.04); });
        g.setTransform(1, 0, 0, 1, 0, 0);
      }
      this.marks = [];
      // (AIDRAG 2026-12-07, user: logo and text stay editable on an AI design: a design picture with the customer's own
      // fixed marks on top (design.layout.marks, keys as design.marks: 'top_wordmark', 'top_crest', 'top_name',
      // 'top_number'...): those marks are painted over the picture below, as on any kit. None listed: as before.)
      this._overPicture = design.layout.kind === 'drawing' && this.partName === 'top' && Array.isArray(design.layout.marks) && design.layout.marks.some((k) => String(k).startsWith('top_'));
      if (!this._overPicture) {
        await this.paintLayers(design);
        g.setTransform(1, 0, 0, 1, 0, 0);
        return this.canvas;
      }
    } else this._overPicture = false;
    if (!this._overPicture) { // AIDRAG: (the cloth's own print: not under a design picture)
    g.fillStyle = design.main;
    g.fillRect(0, 0, this.canvas.width, this.canvas.height);
    // The basketball shorts: the colours at their edges carried just past them (bballprint.js), so no seam line shows.
    if (this.kind === 'bballshorts') for (const back of [false, true]) bballBleed(this, design, back);

    if (design.patternImage) {
      const key = design.patternImage.length + design.patternColor + design.patternImage.slice(-64);
      if (key !== this._stencilKey) {
        this._print = await printTile(design.patternImage).catch(() => null);
        this._stencil = this._print ? null : await stencil(design.patternImage, design.patternColor ?? design.secondary).catch(() => null);
        this._stencilKey = key;
      }
    } else {
      this._stencil = null;
      this._print = null;
      // (FIXER41 28 Dec: forget the picture's key too, so an Undo that brings the same all-over picture back loads it again.)
      this._stencilKey = null;
      // (The AI pattern's layer canvas freed with it: LIVEFIX L1.)
      if (this._yokeLayer) { this._yokeLayer.width = this._yokeLayer.height = 0; this._yokeLayer = null; }
    }

    // Uploaded patterns dropped onto areas (design.zones values that are pictures): each a full-colour repeat (marked,
    // printTile) or a stencil in the trim colour, loaded before painting.
    this._zoneTiles ??= new Map();
    for (const name of Object.values(design.zones ?? {})) {
      if (!isPicture(name)) continue;
      const key = name.length + (zoneInk(design) ?? '') + name.slice(-64);
      if (this._zoneTiles.has(key)) continue;
      if (this._zoneTiles.size > 12) this._zoneTiles.clear();
      const print = await printTile(name).catch(() => null);
      // (A full-colour print is marked, so a tap on it can tell it from a pattern in the kit's colours.)
      if (print) print.fullColour = true;
      this._zoneTiles.set(key, print ?? (await stencil(name, zoneInk(design)).catch(() => null)));
    }
    // A part's own uploaded pattern (design.parts): its full-colour repeat, or a stencil in its pattern colour.
    for (const key of design.parts ? this.printedParts : []) {
      const style = this.partStyle(design, key);
      if (!style?.pattern || !isPicture(style.pattern)) continue;
      const tileKey = style.pattern.length + style.ink + style.pattern.slice(-64);
      if (this._zoneTiles.has(tileKey)) continue;
      if (this._zoneTiles.size > 12) this._zoneTiles.clear();
      const print = await printTile(style.pattern).catch(() => null);
      if (print) print.fullColour = true;
      this._zoneTiles.set(tileKey, print ?? (await stencil(style.pattern, style.ink).catch(() => null)));
    }

    // The jersey's Blades: the client's Rugby League picture's shapes (jerseyBlades), loaded once.
    if (this.kind === 'jersey' || this.kind === 'shorts') this._jerseyBlades = await jerseyBladesImage(this.kind === 'shorts');
    // (A ready-made model split into the pieces between its own lines (model.pieces, MODELQ4 2026-11-17): every colour
    // border is one of the model's own lines (user, strict): none of the made garment's areas, panels, bands, sweeps or
    // stripes is printed on it; its pieces take those colours (main.js, piece). Only the cloth's colour, pattern, the
    // design's own layers and the marks.)
    // (`madeAreas` (RUGBYJ 2026-11-23, the American football jerseys): a model printed through the made garment's own
    // pattern keeps the made garment's areas, panels and stripes too.)
    const bare = !!this.model?.pieces && !this.model?.madeAreas;
    for (const back of [false, true]) {
      // (The netball dress: the margin outside its outline in its parts' colours first: netballdress.js paintDressBleed.)
      if (isDress(this.kind)) paintDressBleed(this, design, back);
      g.save();
      this.clipOutline(back);
      // Gradient fills, one per colour zone (zoneGradient): the body (Primary), the pattern's ink (Pattern) and
      // the trims (Secondary: side panels, bands, collar, placket, area blocks).
      const body = zoneGradient(design, 'main');
      // The track jacket's body may have its own colour (design.zoneColors.body) instead of the Primary.
      // (The netball dress's body too: its own colour zone, netballdress.js.)
      const ownBody = (isTrack(this.kind) || isDress(this.kind)) && HEX.test(design.zoneColors?.body ?? '') ? design.zoneColors.body : null;
      if (ownBody) { g.fillStyle = ownBody; g.fillRect(-1.6, -0.1, 3.2, 1.6); } else if (body) this.gradientFill(body);
      const ink = zoneGradient(design, 'patternColor');
      // The picture's own print all over the body (printTile), else the chosen pattern.
      if (this._print) this.fullPrint(design, back);
      else { this.proceduralPattern(design, design.pattern, ink ? this.gradientStyle(ink) : ownPatternInk(design) ?? undefined); /* FIXER17e */ if (this.bibClear && design.pattern && design.pattern !== 'None') this.clearByBindings(design, back); }
      const menTights = this.kind === 'trackpants' && HEX.test(design.zoneColors?.menTights ?? '');
      const hasPattern = design.pattern && design.pattern !== 'None';
      // Keep uploaded prints and the plain tights on their existing atlas. Draw marks after the cloth warp.
      if (menTights) {
        const model = window.TRIPO_MESHES?.['men-leggings'];
        if (this.warpPrint && this.pieceGeometry && model?.patternOuter && !this._print
          && (design.pattern === 'Stripes' || design.pattern === 'Dots')) {
          this.tightsWarp ??= tightsPatternWarp(this.pieceGeometry, model, this.frame);
          if (this.tightsWarp) {
            this.printWarp = this.tightsWarp;
            this.warpPrint(back);
          }
        }
      } else if (this.warpPrint && (this._print || hasPattern || body || ink)) {
        this.warpPrint(back);
      }
      const trim = this.zoneFill(design, 'secondary');
      // The socks: their hoops, top band, heel and toe (sockprint.js), then the areas' patterns and the seams.
      // The cap: its brim, side sweeps, piping and eyelets (capprint.js), then the areas' patterns and the stitching.
      // The bucket hat: its top, brim, underside, binding and eyelets (hatprint.js), then the areas' patterns and the stitching.
      // The beanie: its cuff, stripes and pom-pom (beanieprint.js), then the areas' patterns and its knit rows.
      if (this.kind === 'beanie') {
        paintBeanie(this, design, back, trim);
        this.paintZones(design, back);
        this.side(back);
        const sewn = this.tailoring(back);
        this.stitches(back, sewn.stitches, sewn.tone);
        g.restore();
        continue;
      }
      if (this.kind === 'bucket-hat') {
        paintHat(this, design, back, trim);
        this.paintZones(design, back);
        this.side(back);
        const sewn = this.tailoring(back);
        this.stitches(back, sewn.stitches, sewn.tone);
        g.restore();
        continue;
      }
      if (this.kind === 'cap') {
        paintCap(this, design, back, trim);
        this.paintZones(design, back);
        this.side(back);
        const sewn = this.tailoring(back);
        this.stitches(back, sewn.stitches, sewn.tone);
        g.restore();
        continue;
      }
      // The skirt: its side panels, waistband and seams (skirtprint.js), then the areas' patterns and the stitching.
      if (this.kind === 'skirt') {
        // (The skirt on its ready-made model, split into its pieces (MODELQ8 2026-11-23, the tennis skirt): none of the made
        // skirt's side panels, ruched waistband, seams or stitching; its pieces take the parts' colours, PATTERNDND-1.)
        if (bare) { paintPieceParts(this, design, back); this.side(back); g.restore(); continue; }
        paintSkirt(this, design, back, trim);
        this.paintZones(design, back);
        this.side(back);
        const sewn = this.tailoring(back);
        this.stitches(back, sewn.stitches, sewn.tone, sewn.dash);
        g.restore();
        continue;
      }
      // The track pants (trackpants.js): their side stripes and the body's colour under the waistband.
      // (Not on a model split into its pieces (bare): its colours are its own pieces', MODELQ2 2026-11-17.)
      if (this.kind === 'trackpants') {
        if (!bare) paintTrackPants(this, design, back, trim);
        // (The pants' own look on each whole side, never the jacket's: PATTERNDND-10 piecepaint.js.)
        paintPantsLook(this, design, back);
        this.side(back);
        g.restore();
        continue;
      }
      if (this.kind === 'socks') {
        paintSocks(this, design, back, trim);
        // (The socks' model: its top band's own look inside its own piece, PATTERNDND-2 piecepaint.js.)
        if (bare) paintPieceParts(this, design, back);
        this.paintZones(design, back);
        this.side(back);
        this.stitches(back, this.tailoring(back).stitches);
        g.restore();
        continue;
      }

      const shorts = this.kind === 'shorts';
      const sleeves = SLEEVED.includes(this.kind);
      const hoodie = isHoodie(this.kind), track = isTrack(this.kind), varsity = isVarsity(this.kind);
      // Parts with a look of their own (design.parts), over the kit's colour and pattern and under its trims: the side
      // panels' own look goes on the panels themselves (below); the jackets' parts after their own areas.
      const sideKey = shorts ? 'shortsSides' : 'sides', sideStyle = this.partStyle(design, sideKey);
      // The basketball shorts: their side panels, band, piping and hems (bballprint.js), instead of the shorts' stripes and bands.
      const bball = this.kind === 'bballshorts';
      if (bball) paintBball(this, design, back, trim);
      if (!hoodie && !track && !varsity && !bball && !bare) this.paintParts(design, back, { skip: [sideKey] });
      // (A model split into its pieces: each part's own look inside its own pieces, PATTERNDND-1 piecepaint.js.)
      if (bare) paintPieceParts(this, design, back);
      g.fillStyle = trim;
      // Hoodies: no side panels or edge bands (their cuffs and waistband are rib, hoodie.js); the track jacket's own
      // panels are painted below (paintTrack); the varsity jacket has rib trims (varsity.js).
      // The compression top: long sleeves set in over where the panels would be; plain sides (its cuffs and hem banded below).
      // The shooting shirt: no side panels of the tee's shape (its sides carry the kit's pattern, as on the picture).
      // The netball dress (NDF, netballdress.js): its yoke, then its full-length side panels over the yoke's ends (in the
      // Side panels part's look when it has one), right up to the armhole binding, as the pictures' (NDT).
      if (isDress(this.kind)) {
        paintDressYoke(this, design, back);
        paintDressPanels(this, design, back, sideStyle ? () => this.paintPartLook(design, sideStyle, this.partBox(sideKey, back), trim) : null);
        g.fillStyle = trim;
      }
      // (The basketball singlet's model, BBSINGLET: no side strips unless the Side panels part has its own look; its model
      // and picture have none.)
      // (The football jersey's model, raglan: its side panels never over its sleeves' undersides by the armpits.)
      if (this.raglan) {
        g.save();
        g.beginPath();
        g.rect(-1.6, -0.2, 3.2, 1.8);
        for (const poly of zoneOutlines(this.kind, 'sleeves')) { poly.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); }
        g.clip('evenodd');
      }
      for (const dir of hoodie || track || varsity || bball || isDress(this.kind) || this.kind === 'compression' || this.kind === 'shooting-shirt' || (this.model && !sideStyle && !this.model.madeAreas) || (this.modelBand && !sideStyle) || bare ? [] : [-1, 1]) {
        g.beginPath();
        if (shorts) {
          // Outer-leg stripe.
          // (FN4: an even stripe about 5.5 cm in from the flared side seam of the shorter, wider cut, as the pictures'.)
          [[0.16, 0.36], [0.181, 0.27], [0.207, 0.17], [0.231, 0.095], [0.245, 0.035], [0.247, -0.01]].forEach(([x, y], i) => (i ? g.lineTo(dir * x, y) : g.moveTo(dir * x, y)));
          g.lineTo(dir * 0.36, -0.01);
          g.lineTo(dir * 0.36, 0.36);
        } else if (this.kind === 'nfljersey') {
          // The football jersey's side panels: further round onto the front (zones.js NFL_PANEL).
          NFL_PANEL.forEach(([x, y], i) => (i ? g.lineTo(dir * x, y) : g.moveTo(dir * x, y)));
        } else if (this.model?.insert) {
          // The basketball singlet's model: its own side insert, between its two seams under the arm (zones.js modelPanel).
          modelPanel(back).forEach(([x, y], i) => (i ? g.lineTo(dir * x, y) : g.moveTo(dir * x, y)));
        } else if (this.kind === 'jersey' && modelPanelOutline(back)) {
          // The soccer jersey's model (SCJERSEY): its own side panels, as its seams lie on the pattern (zones.js).
          modelPanelOutline(back).forEach(([x, y], i) => (i ? g.lineTo(dir * x, y) : g.moveTo(dir * x, y)));
        } else {
          // Side panels.
          g.moveTo(dir * 0.262, 0.54);
          g.quadraticCurveTo(dir * 0.215, 0.3, dir * 0.23, 0);
          g.lineTo(dir * 0.3, 0);
          g.lineTo(dir * 0.3, 0.54);
        }
        g.closePath();
        g.fill();
        if (sideStyle) {
          g.save();
          g.clip();
          this.paintPartLook(design, sideStyle, this.partBox(sideKey, back), trim);
          g.restore();
          g.fillStyle = trim;
        }
      }
      if (this.raglan) g.restore();
      // Bands an even width all the way round: the cuffs, the hem (leg hems on shorts), and
      // the waistband. Each reaches a little past the edge so the rolled hem is banded too.
      // The American football jersey (the client's pictures, DT1): a plain hem and wide cuff bands. (The netball dress's
      // hem is turned and stitched in its own fabric, as on the client's dress: no band.)
      const nfl = this.kind === 'nfljersey';
      // The compression top: plain hem and cuffs (no bands). (The netball dress's hem is turned and stitched in its own
      // fabric, as on the client's dress: no band either.)
      // The shooting shirt: its cuffs' bands and stripe (shootingshirt.js), its hem plain.
      if (this.kind === 'shooting-shirt') paintShootCuffs(this, design, trim, ownPatternInk(design) ? this.zoneFill(design, 'patternColor') : mix(design.secondary, design.main, 0.35));
      // (FN4 2026-10-30: the shorts' hem bands in the Hem part's own colour when it has one: the shorts pictures' black hems.)
      // (The basketball singlet's model: its hem turned and stitched in its own fabric, no band: BBSINGLET.)
      else if (!hoodie && !track && !varsity && !bball && this.kind !== 'compression' && !isDress(this.kind) && !this.model) {
        const shortsHem = shorts ? this.partStyle(design, 'shortsHem')?.own : null;
        // (The Football jersey picture's cuffs (images/539, look zoneColors.cuffStripe): no trim band at the cuffs' edge,
        // or its stripe when the model has one: fbjersey.js FB_CUFF_STRIPE.)
        const plainCuffs = !!this.fbCuffs && HEX.test(design.zoneColors?.cuffStripe ?? ''), stripe = plainCuffs ? this.fbCuffs.stripe : null;
        for (const run of this.edges()) {
          if (nfl && run.kind === 'hem') continue;
          g.fillStyle = shortsHem && run.kind === 'hem' ? shortsHem : trim;
          if (plainCuffs && run.kind === 'cuff') { if (stripe) this.bandBetween(run.points, stripe.from, stripe.to); }
          else this.band(run.points, run.kind === 'cuff' ? (nfl ? NFL_CUFF_BAND : CUFF_BAND) : HEM_BAND);
        }
        g.fillStyle = trim;
      }
      // (A ready-made model's hem binding (main.js modelBand, zones.js useModelHem: the Rugby League shorts): the Hem part
      // over the side stripe too, as the made shorts' hem band is: the model's binding is that deep.)
      if (shorts && this.modelBand) {
        const hemStyle = this.partStyle(design, 'shortsHem');
        g.save();
        if (this.clipPart('shortsHem', back)) {
          if (hemStyle) this.paintPartLook(design, hemStyle, this.partBox('shortsHem', back), trim);
          else { g.fillStyle = trim; g.fillRect(-1.6, -0.2, 3.2, 1.8); }
        }
        g.restore();
        this.side(back);
        g.fillStyle = trim;
      }
      if (shorts && !bare) {
        g.fillStyle = this.partStyle(design, 'waistband')?.own ?? trim;
        g.fillRect(-0.4, (this.points?.CF?.[1] ?? 0.42) - 0.025, 0.8, 0.03);
        // (A ready-made model's own waistband (main.js modelBand: the Rugby League shorts): printed down to its foot.)
        if (this.modelBand) g.fillRect(-0.4, this.modelBand, 0.8, (this.points?.CF?.[1] ?? 0.42) - 0.024 - this.modelBand);
        g.fillStyle = trim;
      }

      // AI pattern across the shoulders and sleeves (the yoke), fading out.
      if (this._stencil) {
        const tile = design.patternScale ?? 0.3;
        // (LIVEFIX L1 2026-11-12: one layer kept per painter and cleared for each side, not two new print-high canvases on
        // the graphics card at every repaint, as the shorts' -290 fix (bballprint.js).)
        const layer = (this._yokeLayer ??= document.createElement('canvas'));
        const s = this.side(back);
        if (layer.width !== this.canvas.height || layer.height !== this.canvas.height) { layer.width = this.canvas.height; layer.height = this.canvas.height; }
        const lg = layer.getContext('2d');
        lg.setTransform(1, 0, 0, 1, 0, 0);
        lg.globalCompositeOperation = 'source-over';
        lg.globalAlpha = 1;
        lg.clearRect(0, 0, layer.width, layer.height);
        const pattern = lg.createPattern(this._stencil, 'repeat');
        const k = (tile * s) / this._stencil.width;
        pattern.setTransform(new DOMMatrix([k, 0, 0, k, 0, 0]));
        lg.fillStyle = pattern;
        lg.fillRect(0, 0, layer.width, layer.height);
        // Fade the pattern below the chest: draw a gradient mask in canvas px.
        lg.globalCompositeOperation = 'destination-in';
        const { minY, span } = this.frame;
        const py = (y) => layer.height - ((y - minY) / span) * layer.height;
        // Tops: pattern across the yoke; shorts: across the legs.
        const mask = this.kind === 'shorts' || bball
          ? lg.createLinearGradient(0, py(0.26), 0, py(0.03))
          : isDress(this.kind) ? lg.createLinearGradient(0, py(0.4 + DRESS_RAISE), 0, py(0.6 + DRESS_RAISE)) : lg.createLinearGradient(0, py(0.4), 0, py(0.6));
        mask.addColorStop(0, `rgba(0,0,0,${design.patternBody ?? 0.12})`);
        mask.addColorStop(1, 'rgba(0,0,0,1)');
        lg.fillStyle = mask;
        lg.fillRect(0, 0, layer.width, layer.height);
        this.erasePartsFrom(lg, design, back);
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.drawImage(layer, back ? this.canvas.height : 0, 0);
      }

      if (hoodie && !bare) this.paintHoodie(design, back);
      if (track && !bare) this.paintTrack(design, back);
      if (varsity && !bare) paintVarsity(this, design, back);
      if ((hoodie || track || varsity) && !bare) this.paintParts(design, back);
      if (!bare) this.paintZones(design, back);
      // (The Rugby jersey tile picture's side sweeps: jerseysweeps.js, only with design.zoneColors.sweep / sweepDeep.)
      if (this.kind === 'jersey' && !bare) paintJerseySweeps(this, design, back);
      // (The Singlet tile picture's side flows: jerseysweeps.js, only with design.zoneColors.flow / flowLight / flowDeep.)
      if (this.kind === 'singlet' && !bare) paintSingletFlows(this, design);
      if (this.kind === 'nfljersey' && !bare) this.paintNflTrims(design, back);

      // Collar trim: V-neck for jerseys and singlets, crew for tee and polo (the collar's own colour: design.parts).
      // (Not on a ready-made model with its own neck band (the football jersey's: printed from its swatch, below).)
      this.side(back);
      // (The compression top: a crew neck in the body's colour, as the client's picture.)
      g.strokeStyle = this.partStyle(design, 'collar')?.own ?? (this.kind === 'compression' ? this.baseFill(design) : trim);
      g.lineWidth = 0.018;
      if (this.swatch) {
        // (None painted: the football jersey's model, its own band printed from its swatch.)
      } else if (this.model) {
        // (The basketball singlet's model: its own bound neck, printed from its swatch: paintModelSwatches.)
      } else if (this.kind === 'compression') {
        // (Along its own neck edge: FM 2026-10-30.)
        g.beginPath();
        compressionNeck(this, 0).forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y)));
        g.stroke();
      } else if ((this.neckShape || (back && this.backNeckEdge)) && this.neckEdge?.length > 2 && !isDress(this.kind)) {
        // A neck cut to another shape (Garment style › Neck style, necks.js): along its own edge (the back's own round one).
        g.lineJoin = 'round';
        g.beginPath();
        (back && this.backNeckEdge ? this.backNeckEdge : this.neckEdge).forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y)));
        g.stroke();
      } else if (this.kind === 'tee' || this.kind === 'raglan' || this.kind === 'polo' || this.kind === 'pocketpolo' || this.crewNeck) {
        g.beginPath();
        g.moveTo(-0.092, 0.745);
        g.quadraticCurveTo(0, back ? 0.73 : 0.66, 0.092, 0.745);
        g.stroke();
      } else if (isDress(this.kind)) {
        // The netball dress: its neck and armholes bound in the yoke's colour (the neck in the Collar part's own colour
        // when it has one: netballdress.js).
        paintDressBinding(this, design, back, this.partStyle(design, 'collar')?.own ?? null);
      } else if (this.kind === 'shooting-shirt') {
        // Its V collar: a wider rib band down to the deeper V.
        g.lineWidth = 0.026;
        g.lineJoin = 'miter';
        g.beginPath();
        shootNeckline(back)(g);
        g.stroke();
      } else if (!shorts && !bball && !hoodie && !track && !varsity) {
        g.beginPath();
        g.moveTo(-0.095, 0.745);
        g.lineTo(0, back ? 0.69 : 0.668);
        g.lineTo(0.095, 0.745);
        g.stroke();
      }
      // A rugby collar's prints under the neck (Garment style, rugbycollars.js): a V insert, a crossover, a button placket.
      if (this.rugbyCollar) paintCollarPrint(this, this.rugbyCollar, collarColours(design, this.partStyle(design, 'collar')?.own ?? trim), back);
      // The compression top: thin raglan piping from the neck down to each underarm, front and back (the client's
      // picture; CF1 2026-10-29), in the trim colour.
      // (DT4: about 1 cm wide and running down the front of the chest to the underarm, as the picture's; and a stripe
      // along each sleeve's underside from the underarm to the cuff.)
      // (Not on a model that draws its own piping along its own seams: model.ownPiping, FIXER6 2026-11-26, item 198.)
      if (this.kind === 'compression' && !this.model?.ownPiping) {
        g.save();
        // (The picture's piping is a brighter cyan than its panels: design.zoneColors.piping, else the trim; FM print.)
        g.strokeStyle = HEX.test(design.zoneColors?.piping ?? '') ? design.zoneColors.piping : trim;
        g.lineCap = 'round';
        // (FM 2026-10-30, round 2: along COMPRESSION_PIPING, as the picture's: beside the collar, over the front of the
        // shoulder and down the front of the armpit into the side panel's inner edge, no longer into the armpit's pinch.
        // A little wider where it turns round the side of the chest, so it reads as wide as the picture's there.)
        const piping = smoothRun(COMPRESSION_PIPING);
        for (const dir of [-1, 1]) {
          for (let i = 1; i < piping.length; i++) {
            const [x0, y0] = piping[i - 1], [x1, y1] = piping[i], y = (y0 + y1) / 2;
            g.lineWidth = 0.009 + 0.0035 * smoothstep(0.64, 0.585, y) * smoothstep(0.495, 0.525, y);
            g.beginPath();
            g.moveTo(dir * x0, y0);
            g.lineTo(dir * x1, y1);
            g.stroke();
          }
        }
        // Its seam: a fine dark line along the piping, a little to the sleeve side.
        g.save();
        g.strokeStyle = 'rgba(0,0,0,0.38)';
        g.lineWidth = 0.0011;
        for (const dir of [-1, 1]) {
          g.beginPath();
          piping.forEach(([x, y], i) => (i ? g.lineTo(dir * (x + 0.0025), y + 0.002) : g.moveTo(dir * (x + 0.0025), y + 0.002)));
          g.stroke();
        }
        g.restore();
        // The sleeve stripe: along the outline's underarm edge from the underarm to the cuff, widening down the arm as
        // the picture's (compressionStripe; the outline clips what lies past the edge).
        g.fillStyle = trim;
        for (const run of this.sleeveUnderEdges()) {
          if (run.length < 2) continue;
          const path = [...this.inset(run, -0.004, 0.02), ...this.inset(run, alongRun(run, compressionStripe), 0.02).reverse()];
          g.beginPath();
          path.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
          g.closePath();
          g.fill();
        }
        g.restore();
      }
      // Polo button placket.
      const zip = HEX.test(design.zoneColors?.quarterZip ?? '') ? design.zoneColors.quarterZip : null;
      if ((this.kind === 'polo' || this.kind === 'pocketpolo') && !back && zip && !this.model) {
        // The polo pictures' quarter zip (FN6 2026-10-30): a narrow placket in the collar's colour, its edges stitched,
        // the dark zip teeth down the middle and a small metal pull two thirds of the way down.
        const band = this.partStyle(design, 'collar')?.own ?? trim;
        g.fillStyle = band;
        g.fillRect(-0.013, 0.55, 0.026, 0.195);
        g.strokeStyle = 'rgba(150,150,150,0.55)';
        g.lineWidth = 0.0009;
        g.setLineDash([0.003, 0.002]);
        for (const x of [-0.0105, 0.0105]) { g.beginPath(); g.moveTo(x, 0.745); g.lineTo(x, 0.553); g.stroke(); }
        g.beginPath(); g.moveTo(-0.0105, 0.553); g.lineTo(0.0105, 0.553); g.stroke();
        g.setLineDash([]);
        g.fillStyle = '#0c0c0d';
        g.fillRect(-0.0022, 0.557, 0.0044, 0.188);
        g.fillStyle = 'rgba(120,120,125,0.5)';
        for (let y = 0.559; y < 0.744; y += 0.0024) g.fillRect(-0.0018, y, 0.0036, 0.0009);
        g.fillStyle = zip;
        g.beginPath(); g.roundRect(-0.0035, 0.66, 0.007, 0.022, 0.0018); g.fill();
        g.fillStyle = mix(zip, '#000000', 0.45);
        g.fillRect(-0.0012, 0.664, 0.0024, 0.01);
      } else if ((this.kind === 'polo' || this.kind === 'pocketpolo') && !back && !this.model?.ownPlacket) {
        // (Not on a ready-made model with its own placket (data ownPlacket: the Zip-up polo, MODELQ5 2026-11-19).)
        g.fillStyle = trim;
        g.fillRect(-0.02, 0.57, 0.04, 0.15);
        g.fillStyle = design.accent;
        for (const y of [0.6, 0.64, 0.68]) {
          g.beginPath();
          g.arc(0, y, 0.006, 0, Math.PI * 2);
          g.fill();
        }
      }
      // The chest pocket: a soft shadow on the shirt round its sewn edges and its top hem in the trim colour (the
      // pocket itself is the body's fabric, or its own colour zone: Apply to area, Chest pocket).
      if (hasPocket(this.kind) && !back && !this.model?.ownPocket) {
        const { x0, x1, top, hem } = POCKET;
        g.save();
        g.strokeStyle = 'rgba(0,0,0,0.16)';
        g.lineWidth = 0.007;
        g.beginPath();
        pocketPath(g, -0.0016, false);
        g.stroke();
        g.restore();
        // (The polo pictures' cyan pocket band, with the collar's piping colour, design.zoneColors.collarPiping: FN6.)
        g.fillStyle = HEX.test(design.zoneColors?.collarPiping ?? '') ? design.zoneColors.collarPiping : trim;
        g.fillRect(x0, top - hem * 0.42, x1 - x0, hem * 0.42);
      }
      // Tailoring details are painted in the same panel coordinates as the kit (in the garment's own thread, if any).
      const sewn = this.tailoring(back);
      this.stitches(back, sewn.stitches, sewn.tone);
      g.restore();
      if (this.bleed) this.bleedOutline(back);
      // A ready-made model's own neck band (the football jersey: tripomesh.js, its data's `swatch`): its plain colour (the
      // Neck trim's, else the trim's), outside the outline, where the band (and our binding along a V) is printed from.
      if (this.swatch && !back) {
        this.side(false);
        const band = this.partStyle(design, 'collar')?.own ?? this.zoneFill(design, 'secondary');
        g.fillStyle = band;
        for (const [x, y] of this.swatch) g.fillRect(x - 0.015, y - 0.015, 0.03, 0.03);
        // A rugby collar's stripes across the band and tips over the shoulders (rugbycollars.js paintCollarBand's), in the
        // band's strip of the swatch (tripomesh.js bandAt: up it across the band, along it out from the middle).
        const collar = this.rugbyCollar, [sx, sy] = this.swatch[0];
        if (collar && HEX.test(band)) {
          const colours = collarColours(design, band), at = (across) => sy - 0.012 + Math.min(0.024, across * 0.01);
          for (const [from, to, ink] of collar.band?.stripes ?? []) { g.fillStyle = colours[ink] ?? ink; g.fillRect(sx - 0.015, at(from), 0.03, at(to) - at(from)); }
          const reach = this.bandReach ?? 0;
          if (collar.tips && reach > 0.04) { g.fillStyle = colours.accent; const x0 = sx - 0.012 + (reach - 0.03) * 0.2, x1 = sx - 0.012 + (reach - 0.012) * 0.2; g.fillRect(x0, at(-0.5), x1 - x0, at(1.05) - at(-0.5)); }
        }
      }
    }

    } // AIDRAG (end of the cloth's own print)
    // The fixed marks: wordmark, sponsor and crest on the front, name and number on the back (shorts: crest,
    // number and a small wordmark). Each can be moved, resized, turned or hidden on the design board.
    const logo = (design.logoText || '').toUpperCase();
    const textOutline = mix(design.main, '#000000', 0.5);
    this.marks = [];
    [this._brandWord, this._brandMark] = await brandImages();
    // The compression top: the wordmark and the "3" mark as on its picture (crisp, a deeper azure; pictureBrand).
    if (this.kind === 'compression') [this._brandWord, this._brandMark] = [pictureBrand(this._brandWord), pictureBrand(this._brandMark)];
    // The socks: only the crest, on the shin.
    // The cap: the crest on the front panel, the club's word under it.
    // The bucket hat: the crest on the crown's front, the club's word under it.
    if (this.kind === 'beanie') {
      await paintBeanieMarks(this, design, loadImage, textOutline);
      await this.paintLayers(design);
      g.setTransform(1, 0, 0, 1, 0, 0);
      return this.canvas;
    }
    if (this.kind === 'bucket-hat') {
      await paintHatMarks(this, design, loadImage, textOutline);
      await this.paintLayers(design);
      g.setTransform(1, 0, 0, 1, 0, 0);
      return this.canvas;
    }
    if (this.kind === 'cap') {
      await paintCapMarks(this, design, loadImage, textOutline);
      await this.paintLayers(design);
      g.setTransform(1, 0, 0, 1, 0, 0);
      return this.canvas;
    }
    // The basketball shorts: the crest and word on the right leg above the hem, the number on the left (bballprint.js).
    if (this.kind === 'trackpants') {
      await paintTrackPantsMarks(this, design, logo, textOutline, loadImage);
      await this.paintLayers(design);
      // (A ready-made model's parts per triangle (pants, leggings: MODELQ2 2026-11-16): their plain colours.)
      if (this.model) this.paintModelSwatches(design);
      g.setTransform(1, 0, 0, 1, 0, 0);
      return this.canvas;
    }
    if (this.kind === 'bballshorts') {
      await paintBballMarks(this, design, logo, textOutline, loadImage);
      await this.paintLayers(design);
      g.setTransform(1, 0, 0, 1, 0, 0);
      return this.canvas;
    }
    // The skirt: the crest low on the left front, the club's word under it.
    if (this.kind === 'skirt') {
      await paintSkirtMarks(this, design, loadImage, logo, textOutline);
      await this.paintLayers(design);
      g.setTransform(1, 0, 0, 1, 0, 0);
      return this.canvas;
    }
    if (this.kind === 'socks') {
      await paintSockMarks(this, design, loadImage);
      await this.paintLayers(design);
      g.setTransform(1, 0, 0, 1, 0, 0);
      return this.canvas;
    }
    if (this.kind === 'shorts') {
      await this.paintShortsMarks(design, logo, textOutline);
      await this.paintLayers(design);
      // (A ready-made model (main.js modelBand: the Rugby League shorts): marks and objects carry on over the side seams.)
      // (And any shorts model with parts per triangle (MODELQ2 2026-11-16): its parts' plain colours.)
      if (this.modelBand) await this.wrapSeams(design, logo, textOutline);
      if (this.model) this.paintModelSwatches(design);
      g.setTransform(1, 0, 0, 1, 0, 0);
      return this.canvas;
    }
    // Logos added on the 3D kit itself (task 9.144, ids 'kit-…': a crest copy on the other chest) keep the crest, as does
    // a tile picture's own object (ids 'tile-…': the netball dress's position bib).
    const ownArt = (design.layers ?? []).some((l) => l.side !== 'back' && (l.part ?? 'top') === 'top' && l.type !== 'text' && !/^(kit|tile)-/.test(String(l.id ?? '')));
    // The varsity jacket: a chenille letter (or the logo) on the chest, the club arched across the back, the name and
    // a big number under it, sleeve patches (varsity.js).
    if (isVarsity(this.kind)) {
      if (design.sponsorImage && design.sponsorImage !== this._sponsorKey) {
        this._sponsor = await loadImage(design.sponsorImage).catch(() => null);
        this._sponsorKey = design.sponsorImage;
      }
      if (design.logoImage && design.logoImage !== this._logoKey) {
        this._logo = await loadImage(design.logoImage).catch(() => null);
        this._logoKey = design.logoImage;
      } else if (!design.logoImage) { this._logo = null; this._logoKey = null; }
      paintVarsityMarks(this, design, { logo, logoImg: this._logo, sponsorImg: design.sponsorImage ? this._sponsor : null, ownArt });
      await this.paintLayers(design);
      g.setTransform(1, 0, 0, 1, 0, 0);
      return this.canvas;
    }
    // The pocket polo (pool and darts shirts): the team name small on the right chest, the crest on the pocket (it
    // can be moved above it on the 2D panels), the player's name across the upper back and the sponsor low on the back.
    const pocket = hasPocket(this.kind), hoodie = isHoodie(this.kind), zip = this.kind === 'ziphoodie' || isTrack(this.kind);
    // The track jacket: as the zip hoodie in front (the club name small on the right chest, the crest on the left),
    // the sponsor on the right sleeve, the name and number (or the club's name) across the back.
    const track = isTrack(this.kind);
    // Hoodies: the wordmark across the chest above the pocket (the zip hoodie's small on the right chest, clear of the
    // zip), the crest on the left chest, the sponsor on the pocket (the zip hoodie's low on the back), the name and
    // number on the back below the hood.
    if (zip) this.markText(design, 'wordmark', { side: 'front', x: -0.105, y: 0.575 }, logo, 0.034, design.accent, 0.13, textOutline);
    else if (hoodie) this.markText(design, 'wordmark', { side: 'front', x: 0, y: 0.43 }, logo, 0.075, design.accent, 0.3, textOutline);
    else if (pocket) this.markText(design, 'wordmark', { side: 'front', x: -0.105, y: 0.56 }, logo, 0.036, design.accent, 0.12, textOutline);
    // The netball dress: as on the client's dress, the 3DEEZI wordmark across the bust (narrower: the bust curves away)
    // under the "3" mark (the crest, below), the position bib under them; the club's own words as wide as before.
    else if (isDress(this.kind)) this.markText(design, 'wordmark', { side: 'front', x: 0, y: 0.643 }, logo, 0.075, design.accent, logo === '3DEEZI' ? 0.17 : 0.26, textOutline);
    // The American football jersey (task 9.113; the client's Game Jersey picture, DT1): the team name centred across
    // the chest above the big front number.
    else if (this.kind === 'nfljersey') this.markText(design, 'wordmark', { side: 'front', x: 0, y: 0.566 }, logo, 0.06, design.accent, 0.195, textOutline);
    // The compression top (the client's picture; CF1 2026-10-29): the wordmark high across the chest, under the crest.
    // (DT4: a little lower, the crest just above it and a little bigger, as the picture.)
    else if (this.kind === 'compression') this.markText(design, 'wordmark', { side: 'front', x: 0, y: 0.533 }, logo, 0.05, design.accent, 0.2, textOutline);
    // The shooting shirt (its picture): the team name small under the crest on the left chest.
    else if (this.kind === 'shooting-shirt') this.markText(design, 'wordmark', SHOOT_MARKS.wordmark, logo, 0.03, design.accent, 0.12, textOutline);
    else this.markText(design, 'wordmark', { side: 'front', x: 0, y: 0.47 }, logo, 0.085, design.accent, 0.3, textOutline);
    // Sponsor logo: front, centred below the wordmark, fitted into 17 x 6.5 cm.
    if (design.sponsorImage) {
      if (design.sponsorImage !== this._sponsorKey) {
        this._sponsor = await loadImage(design.sponsorImage).catch(() => null);
        this._sponsorKey = design.sponsorImage;
      }
      if (this._sponsor && track) this.markImage(design, 'sponsor', TRACK_SPONSOR, this._sponsor, 0.09, 0.03);
      else if (this._sponsor && zip) this.markImage(design, 'sponsor', { side: 'back', x: 0, y: 0.09 }, this._sponsor, 0.2, 0.07);
      else if (this._sponsor && hoodie) this.markImage(design, 'sponsor', { side: 'front', x: 0, y: 0.19 }, this._sponsor, 0.17, 0.065);
      else if (this._sponsor && pocket) this.markImage(design, 'sponsor', { side: 'back', x: 0, y: 0.17 }, this._sponsor, 0.24, 0.09);
      else if (this._sponsor && isDress(this.kind)) this.markImage(design, 'sponsor', { side: 'front', x: 0, y: 0.335 + DRESS_RAISE }, this._sponsor, 0.15, 0.06);
      else if (this._sponsor) this.markImage(design, 'sponsor', { side: 'front', x: 0, y: 0.335 }, this._sponsor, 0.17, 0.065);
    }
    if (design.logoImage) {
      if (design.logoImage !== this._logoKey) {
        this._logo = await loadImage(design.logoImage).catch(() => null);
        this._logoKey = design.logoImage;
      }
    } else {
      this._logo = null;
      this._logoKey = null;
    }
    // Uploaded club logo on the chest, fitted into a 7 cm box; else the 3DEEZI shield (none when the user's own
    // artwork is on the kit).
    // The American football jersey: a small crest just under the V of the neck (the client's Game Jersey picture).
    const nflCrest = this.kind === 'nfljersey', stacked = this.kind === 'compression', shoot = this.kind === 'shooting-shirt';
    // (The compression top: the crest centred above the wordmark.)
    // (The netball dress: the "3" mark above the wordmark's right end, a little smaller, as on the client's dress; both
    // 2-2.5 cm lower since NDF, clear of the yoke's seam: NDT.)
    // (The shooting shirt: small, above the wordmark on the left chest, as its picture.)
    // (A ready-made model with its own pocket (data ownPocket, the Polo with pocket, POCKET2 2026-11-27): the "3" mark on the other
    // chest, just above the wordmark (as the tiles' own marks), never on the pocket.)
    const crest = shoot ? SHOOT_MARKS.crest : nflCrest ? { side: 'front', x: 0, y: 0.632 } : stacked ? { side: 'front', x: 0, y: 0.577 } : isDress(this.kind) ? { side: 'front', x: 0.047, y: 0.681 } : hoodie || track ? { side: 'front', x: 0.105, y: 0.575 } : pocket && this.model?.ownPocket ? { side: 'front', x: -0.105, y: 0.605 } : pocket ? { side: 'front', x: (POCKET.x0 + POCKET.x1) / 2, y: (POCKET.bottom + POCKET.top - POCKET.hem) / 2 } : { side: 'front', x: 0.105, y: 0.6 };
    // (FX3: the compression top's '3' mark a little wider, as the picture's: 85 px against 77.)
    const crestK = nflCrest ? 0.38 : stacked ? 0.95 : 1;
    if (this._logo) this.markImage(design, 'crest', crest, this._logo, nflCrest ? 0.045 : pocket ? 0.075 : 0.07, nflCrest ? 0.045 : pocket ? 0.075 : 0.07);
    else if (!ownArt && isDress(this.kind)) this.markShield(design, 'crest', crest, [[0, 0.027], [0.022, 0.014], [0.017, -0.016], [0, -0.028], [-0.017, -0.016], [-0.022, 0.014]], 0.024, 0.032);
    else if (!ownArt && shoot) this.markShield(design, 'crest', crest, SHOOT_CREST, 0.024, 0.032);
    else if (!ownArt) this.markShield(design, 'crest', crest, [[0, 0.034], [0.028, 0.018], [0.022, -0.02], [0, -0.036], [-0.022, -0.02], [-0.028, 0.018]].map(([x, y]) => [x * crestK, y * crestK]), 0.03 * crestK, 0.04 * crestK);
    const backName = (design.backName || logo).toUpperCase();
    if (hoodie || (track && this.trackHood)) {
      this.markText(design, 'name', { side: 'back', x: 0, y: 0.43 }, backName, 0.055, design.accent, 0.3, textOutline);
      this.markText(design, 'number', { side: 'back', x: 0, y: 0.25 }, String(design.number ?? '23'), 0.19, design.accent, 0.28, textOutline);
    } else if (pocket) {
      this.markText(design, 'name', { side: 'back', x: 0, y: 0.6 }, backName, 0.075, design.accent, 0.34, textOutline);
      this.markText(design, 'number', { side: 'back', x: 0, y: 0.43 }, String(design.number ?? '23'), 0.15, design.accent, 0.22, textOutline);
    } else if (isDress(this.kind)) {
      this.markText(design, 'name', { side: 'back', x: 0, y: 0.6 + DRESS_RAISE }, backName, 0.055, design.accent, 0.24, textOutline);
      this.markText(design, 'number', { side: 'back', x: 0, y: 0.38 + DRESS_RAISE }, String(design.number ?? '23'), 0.22, design.accent, 0.28, textOutline);
    } else if (this.kind === 'nfljersey' || shoot) {
      // The American football jersey: the big number on the back and on the front too (as on the client's Game
      // Jersey tile); the front one takes the Number's colour, look and hiding, and can be moved on its own.
      const own = design.marks ?? {}, num = own.top_number ?? {};
      const shared = { ...(num.color ? { color: num.color } : {}), ...(num.look ? { look: num.look } : {}), ...(num.hidden ? { hidden: true } : {}) };
      const both = { ...design, marks: { ...own, top_frontNumber: { ...shared, ...own.top_frontNumber } } };
      // The shooting shirt: the usual back, a smaller number in the middle of the front (its picture).
      if (shoot) {
        // (FN10 2026-11-02, DT10: the name lower, clear of the back neck's pull, where the deep V's cut stretched its
        // middle letters up into a spike.)
        this.markText(design, 'name', { side: 'back', x: 0, y: 0.56 }, backName, 0.06, design.accent, 0.28, textOutline);
        this.markText(design, 'number', { side: 'back', x: 0, y: 0.37 }, String(design.number ?? '23'), 0.24, design.accent, 0.3, textOutline);
        this.markText(both, 'frontNumber', SHOOT_MARKS.frontNumber, String(design.number ?? '23'), 0.137, design.accent, 0.115, textOutline);
      } else {
        this.markText(design, 'name', { side: 'back', x: 0, y: 0.62 }, backName, 0.055, design.accent, 0.28, textOutline);
        // Square block jersey numerals (JerseyBlock, the client's pictures).
        this.markText(design, 'number', { side: 'back', x: 0, y: 0.37 }, String(design.number ?? '23'), 0.26, design.accent, 0.32, textOutline, NFL_FONT, NFL_SQUEEZE);
        this.markText(both, 'frontNumber', { side: 'front', x: 0, y: 0.38 }, String(design.number ?? '23'), 0.24, design.accent, 0.3, textOutline, NFL_FONT, NFL_SQUEEZE);
      }
    } else {
      // (RUGBYJ 2026-12-03, item 181: the netball bib model (Lacrosse pinnie, bibs): its back is open at that height, so only
      // cut bits of the name showed on its back neck strip: no name there unless the design places it itself.)
      if (!this.bibModel || design.marks?.[`${this.partName}_name`]) this.markText(design, 'name', { side: 'back', x: 0, y: 0.6 }, backName, 0.06, design.accent, 0.28, textOutline);
      // (A model's own place for it when the look gives none (data numberAt: the netball bib's model, its open sides and
      // straps: RUGBYJ 2026-11-25, Lacrosse pinnie).)
      const numberAt = !design.marks?.[`${this.partName}_number`] ? this.model?.numberAt : null;
      this.markText(design, 'number', { side: 'back', x: 0, y: numberAt?.y ?? 0.38 }, String(design.number ?? '23'), numberAt?.size ?? 0.24, design.accent, numberAt?.width ?? 0.3, textOutline);
      // The soccer jersey's model (SCJERSEY, the client's booklet card 138303's places): the "3" mark small above the name
      // line, under the back neck (its own mark, moved and hidden as the others).
      if (this.model?.brandBack && !ownArt) this.markShield(design, 'backCrest', { side: 'back', x: 0, y: 0.66 }, [[0, 0.034], [0.028, 0.018], [0.022, -0.02], [0, -0.036], [-0.022, -0.02], [-0.028, 0.018]].map(([x, y]) => [x * 0.7, y * 0.7]), 0.021, 0.028);
      // The Football jersey picture (images/539): the number big in the middle of the chest too, when its look places it
      // (marks.top_frontNumber); it takes the Number's colour, look and hiding, as the American football jersey's.
      // (The netball bib's model too, NBBIB: its position letters (the Number) front and back, its look placing both.)
      if ((this.kind === 'jersey' || (this.kind === 'singlet' && this.model)) && design.marks?.[`${this.partName}_frontNumber`]) {
        const own = design.marks, num = own[`${this.partName}_number`] ?? {};
        const shared = { ...(num.color ? { color: num.color } : {}), ...(num.look ? { look: num.look } : {}), ...(num.hidden ? { hidden: true } : {}) };
        const both = { ...design, marks: { ...own, [`${this.partName}_frontNumber`]: { ...shared, ...own[`${this.partName}_frontNumber`] } } };
        this.markText(both, 'frontNumber', { side: 'front', x: 0, y: 0.43 }, String(design.number ?? '23'), 0.15, design.accent, 0.2, textOutline);
      }
    }
    await this.paintLayers(design);
    // The netball dress's bib-holder tabs, sewn on over everything (a position bib fastens onto them: netballdress.js).
    // (AIDRAG: not over a design picture: its tabs and its model's swatches are the picture's own, painted above.)
    if (isDress(this.kind) && !this._overPicture) paintDressTabs(this, design);
    if (this.model && !this._overPicture) this.paintModelSwatches(design);
    g.setTransform(1, 0, 0, 1, 0, 0);
    return this.canvas;
  }

  /**
   * A ready-made model's plain colours (BBSINGLET, the basketball singlet: tripomesh.js prints its bindings and its inside
   * from these places of the pattern, `model.swatch`, beyond the outline): the neck binding in the Collar part's own
   * colour (Neck trim) else the trim colour, the armholes' in the trim colour, the inside (2 the front's, 3 the back's,
   * 4 / 5 the hem turned up inside, front / back) in the Front / Back / Hem part's own colour, else the body's. A
   * reversible look (design.zoneColors.reverseSide, BBSINGLET 2026-11-13) has its other side, the whole inside, in that.
   */
  paintModelSwatches(design) {
    const g = this.ctx, trim = this.zoneFill(design, 'secondary'), base = this.baseFill(design);
    const own = (key) => this.partStyle(design, key)?.own ?? null, reverse = HEX.test(design.zoneColors?.reverseSide ?? '') ? design.zoneColors.reverseSide : null;

    this.side(false);
    this.model.colours = [own('collar') ?? trim, trim];
    // (A model with its parts per triangle (MODELQ 2026-11-16): each part's plain colour by its key, drawn by main.js
    // paintPlains: 'collar' the Collar part's own else the trim colour, 'trim', 'main' (the body's), 'inside' (the Reverse
    // side's else the Main), 'accent', '#rrggbb' a fixed colour, 'zone:<name>' that colour area (else the trim colour), 'part:<key>' that design part's own colour (else
    // the trim colour, or with '|main' the body's: 'part:waistband|main' a pants' waistband as the made pants' own; MODELQ2).)
    if (this.model.keys) {
      const solid = (f, d) => (typeof f === 'string' ? f : d);
      const trimHex = solid(trim, design.secondary), mainHex = solid(base, design.main);
      // ('area:<name>' (MODELQ3 2026-11-16): a model part that IS that area of the garment (its sleeves, side panels...): the
      // area's own colour (design.parts) or its solid colour (design.zones 'Solid'), else null: the cloth's print shows there.)
      // (a left / right sleeve piece (the Zip-up polo, MODELQ5 2026-11-19): its own part colour, else the design's Sleeves area)
      const areaOf = (name) => (name === 'leftSleeve' || name === 'rightSleeve' ? 'sleeves' : name);
      const areaHex1 = (name) => solid(own(name), null) ?? (design.zones?.[areaOf(name)] === 'Solid' ? solid(this.zoneFill(design, ownPatternInk(design) ? 'patternColor' : 'secondary'), design.secondary) : null);
      // (A chain of areas (MODELQ8 2026-11-27, the American football jersey's model: 'area:yoke|sleeves' its shoulder caps,
      // 'area:stripe|yoke|sleeves' its armhole stripe and sleeve ends): the first that is set; a name may also be a colour of
      // the look's own (design.zoneColors, the Practice jersey's 'stripe').)
      // (MODELQ8 2026-12-03, item 214: 'secondary' in a chain = the Secondary colour: the American football jersey's under-sleeves
      // 'area:leftSleeve|secondary': their own part colour, else the Sleeves area's solid colour, else the Secondary.)
      const areaHex = (name) => { for (const a of name.split('|')) { if (a === 'secondary') return trimHex; const h = areaHex1(a) ?? (name.includes('|') && HEX.test(design.zoneColors?.[a] ?? '') ? design.zoneColors[a] : null); if (h) return h; } return null; };
      // (A chain of colours (HOODIE 2026-11-19, the pullover hoodie's model: 'plain:zone:rib|main' its rib bands,
      // 'zone:pocket|print' its pocket): the first set of 'zone:<name>' (that colour area), 'main', 'secondary', 'accent' or
      // '#rrggbb'; 'print' (or none set): the cloth's print shows there. 'plain:': one plain colour all over (main.js).)
      const chainHex = (k) => { for (const c of k.replace(/^plain:/, '').split('@')[0].split('|')) { if (c === 'print') return null; if (c === 'main') return mainHex; if (c === 'secondary' || c === 'trim') return trimHex; if (c === 'accent') return design.accent; if (HEX.test(c)) return c; if (c.startsWith('zone:') && HEX.test(design.zoneColors?.[c.slice(5)] ?? '')) return design.zoneColors[c.slice(5)]; } return null; };
      // (FIXER43 29 Dec, client: "place sleeve trim here", part 3: 'part:cuffs|collar', the AFL guernsey's arm hole bands: the
      // Sleeve trim, design.parts.cuffs (Style › Sleeve trim), else exactly the collar's colour (the Neck trim, else the trim
      // colour), so without a Sleeve trim they look as before, when they were part of its collar piece.)
      this.model.partColours = this.model.keys.map((k) => (k.startsWith('plain:') || (k.startsWith('zone:') && k.includes('|')) ? chainHex(k) : k === 'lip' ? null : k === 'collar' || k === 'waistband' ? solid(own(k), null) ?? trimHex : k === 'trim' ? trimHex : k === 'main' ? mainHex : k === 'accent' ? design.accent : k === 'inside' ? reverse ?? design.main : HEX.test(k) ? k : k.startsWith('zone:') && HEX.test(design.zoneColors?.[k.slice(5)] ?? '') ? design.zoneColors[k.slice(5)] : k === 'part:cuffs|collar' ? (HEX.test(design.parts?.cuffs?.colour ?? '') ? design.parts.cuffs.colour : solid(own('collar'), null) ?? trimHex) : k.startsWith('part:') ? solid(own(k.slice(5).split('|')[0]), null) ?? (k.endsWith('|main') ? mainHex : k.endsWith('|accent') ? design.accent : trimHex) : k.startsWith('area:') ? areaHex(k.slice(5)) : trimHex));
    }
    (this.model.swatch ?? []).forEach(([x, y], which) => {
      if (this.model.insert) {
        // (The inside one even colour: the Reverse side's, else the Main: the user 2026-11-13, image 540.)
        // (FIXER38 24 Dec, client: "place sleeve trim here": the armholes' bands in the Sleeve trim colour when one is chosen,
        // design.parts.cuffs (Style › Sleeve trim), else the trim colour as before.)
        g.fillStyle = which === 0 ? this.model.colours[0] : which === 1 ? (HEX.test(design.parts?.cuffs?.colour ?? '') ? design.parts.cuffs.colour : trim) : reverse ?? design.main;
      } else {
        // (The netball bib's, NBBIB: its edge binding and its side ties (a 4th swatch) each their own colour area,
        // design.zoneColors.bibEdge / bibTies, else the trim colour.)
        const area = HEX.test(design.zoneColors?.[which === 1 ? 'bibEdge' : 'bibTies'] ?? '') ? design.zoneColors[which === 1 ? 'bibEdge' : 'bibTies'] : null;
        g.fillStyle = which === 0 ? this.partStyle(design, 'collar')?.own ?? trim : which === 1 ? area ?? trim : which === 3 ? area ?? trim : this.baseFill(design);
      }
      g.fillRect(x - 0.02, y - 0.02, 0.04, 0.04);
    });
  }

  /** The picture's own print (printTile) across the whole side, `design.patternScale` metres a repeat (one patch). */
  fullPrint(design, back) {
    const g = this.ctx, at = g.getTransform();
    const s = this.side(back), size = this.canvas.height;
    const k = ((design.patternScale ?? 0.3) * s) / this._print.width;
    // (The picture's repeat over a box of the canvas, the repeat starting at canvas x `e`.)
    const fill = (e, x, y, w, h) => {
      const pattern = g.createPattern(this._print, 'repeat');
      pattern.setTransform(new DOMMatrix([k, 0, 0, k, e, 0]));
      g.fillStyle = pattern;
      g.fillRect(x, y, w, h);
    };
    g.setTransform(1, 0, 0, 1, 0, 0);
    // FIXER33-CAPWRAP (user item d, 24 Dec): the cap's crown is one ring of cloth, printed as two halves that meet on its
    // sides (print x = +-C/4). Each half of the back's crown carries on the front's picture from its own side, so the
    // picture runs on round both sides with no jump; the one place where a ring of repeats can't meet is the back's
    // middle seam (print x 0), under its piping. The brim's underside (below the band on the back) as before. (A model
    // with its own parts per triangle, the helmet, as before.)
    if (back && this.kind === 'cap' && !this.model?.keys) {
      const { minX, maxX, minY } = this.frame;
      const top = Math.round(size - s * (CAP_BAND - BRIM_GAP / 2 - minY)), mid = Math.round(size + s * maxX);
      fill(size + s * (minX + maxX - CAP_C / 2), size, 0, mid - size, top);
      fill(size + s * (minX + maxX + CAP_C / 2), mid, 0, 2 * size - mid, top);
      fill(size, size, top, size, size - top);
    } else if (back && (this.kind === 'beanie' || this.kind === 'bucket-hat' || (this.kind === 'cap' && this.model?.keys))) {
      // FIXER40-HATWRAP (user 28 Dec): the same on the Beanie, the Bucket hat and the AF Helmet: each half of the back
      // carries on the front's picture from its own side, so it runs on round both sides with no jump; the one break is
      // the back's middle (print x 0). Where the halves meet, the front's print x plus the back's is W2: on the made hats
      // half the girth (C / 2); on the ready-made models their own, measured on their data (the points both halves
      // share: Beanie 0.3425, Bucket hat 0.3013, Helmet 0.303; main.js marks the ready-made beanie noPom). The Bucket
      // hat's brim underside (its two strips at the top of the back half) as before.
      const W2 = this.kind === 'beanie' ? (this.noPom ? 0.3425 : BEANIE_C / 2) : this.kind === 'bucket-hat' ? (this.model?.keys ? 0.3013 : HAT_C / 2) : 0.303;
      const { minX, maxX, minY } = this.frame, mid = Math.round(size + s * maxX);
      const top = this.kind === 'bucket-hat' ? Math.max(0, Math.round(size - s * (HAT_UNDER[0] - 0.003 - minY))) : 0;
      fill(size + s * (minX + maxX - W2), size, top, mid - size, size - top);
      fill(size + s * (minX + maxX + W2), mid, top, 2 * size - mid, size - top);
      if (top > 0) fill(size, size, 0, size, top);
    } else fill(back ? size : 0, back ? size : 0, 0, size, size);
    g.setTransform(at);
  }

  /** A gradient across the body, in panel metres (any number of stops); angle 0 runs top to bottom. */
  gradientStyle({ stops, angle = 0 }) {
    const g = this.ctx;
    // The netball dress is taller: its gradient runs from its shoulders to its hem.
    const a = (angle * Math.PI) / 180, cx = 0, cy = isDress(this.kind) ? 0.44 : 0.38, r = isDress(this.kind) ? 0.47 : 0.42;
    const dx = Math.sin(a) * r, dy = -Math.cos(a) * r;
    const grad = g.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
    for (const s of stops) grad.addColorStop(s.at, s.color);
    return grad;
  }

  /** Fills the whole panel with a gradient (the body's Primary zone). */
  gradientFill(gradient) {
    const g = this.ctx, w = this.frame.maxX > 0.5 ? 1.6 : 0.6;
    g.fillStyle = this.gradientStyle(gradient);
    g.fillRect(-w, -0.1, 2 * w, 1);
  }

  /** A colour zone's paint: its gradient when it has one, else its solid colour. */
  zoneFill(design, slot) {
    const gradient = zoneGradient(design, slot);
    return gradient ? this.gradientStyle(gradient) : design[slot];
  }

  /**
   * A hoodie's own colour zones on the atlas (design.zoneColors, hex): the hood's outer fabric (its piece on the back;
   * otherwise the body's fill), the kangaroo pocket (on the front, under the 3D pocket) and the sleeve stripe. The lining, rib, zip and
   * drawstring are coloured on their own 3D parts (main.js).
   */
  paintHoodie(design, back) {
    const g = this.ctx, own = (key) => (HEX.test(design.zoneColors?.[key] ?? '') ? design.zoneColors[key] : null);
    g.save();
    this.side(back);
    if (back) {
      // The hood: the body's fill (its gradient too) unless it has its own colour.
      g.beginPath();
      for (const piece of this.piecesOn(true)) { piece.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath(); }
      g.clip();
      const body = zoneGradient(design, 'main');
      g.fillStyle = own('hood') ?? design.main;
      g.fillRect(-0.8, HOOD_TOP - 0.5, 1.6, 0.6);
      if (body && !own('hood')) { g.translate(0, HOOD_TOP - 0.78); this.gradientFill(body); }
    } else if (own('pocket')) {
      g.beginPath();
      for (const sgn of kangarooSides(this.kind)) kangarooPath(g, -0.004, sgn);
      g.clip();
      g.fillStyle = own('pocket');
      g.fillRect(-0.4, 0, 0.8, 0.4);
    }
    g.restore();
    // The sleeve stripe (task 9.154, the client's hoodie picture): along the shoulder and the sleeve's top seam, from
    // the neck to the cuff, 5 cm wide; none while it has no colour of its own (Hoodie areas).
    // (FN5 2026-10-30, DT7: as the picture, 11 cm wide so it shows over the top of the shoulder and down the outer
    // sleeve from the front, shading from the stripe colour at the shoulder to a deeper royal blue at the cuff.)
    // (Not on a model whose sleeves carry the stripe colour as their own part (the Basketball Warm-up hoodie's model, key
    // zone:stripe|print, CLIENTOPS 2026-11-27, item 147): there the printed band only spilled cyan bits onto its hood by the neck.)
    if (own('stripe') && !this.model?.keys?.includes('zone:stripe|print')) {
      g.save();
      this.side(back);
      // (FX-H 2026-11-02, DT11: a band along the top, about 30% of the sleeve, black below it.)
      g.lineWidth = 0.075;
      g.lineJoin = 'round';
      for (const run of this.trackTopEdges()) {
        const low = Math.min(...run.map((p) => p.y)), high = Math.max(...run.map((p) => p.y));
        const shade = g.createLinearGradient(0, high, 0, low);
        shade.addColorStop(0, own('stripe'));
        // (FN11, DT10: the deep end as the picture's azure (0,143,253); a look's own stripeDeep (solid when it equals the stripe).)
        shade.addColorStop(1, own('stripeDeep') ?? mix(own('stripe'), '#0050ff', 0.7));
        g.strokeStyle = shade;
        g.beginPath(); run.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.stroke();
      }
      g.restore();
    }
    if (!back) {
      // The hand openings' turned-in edges, a touch darker.
      g.save();
      this.side(false);
      g.strokeStyle = 'rgba(0,0,0,0.18)';
      g.lineWidth = 0.006;
      for (const sgn of [-1, 1]) { g.beginPath(); openingPath(g, sgn, 0.003); g.stroke(); }
      g.restore();
    }
  }

  /**
   * The track jacket's own colour areas on the atlas (design.zoneColors, hex): the shoulder and sleeve panels and the
   * side panels (default Secondary), the sleeve stripe along the top seam from the neck to the cuff (default Accent),
   * the collar or hood (its piece on the back; default the body's fill), and the side pockets' welts. The body's own
   * colour is the background (paint); the cuffs, hem band and zip are coloured on their 3D parts (main.js).
   */
  paintTrack(design, back) {
    const g = this.ctx, own = (key) => (HEX.test(design.zoneColors?.[key] ?? '') ? design.zoneColors[key] : null);
    const trim = this.zoneFill(design, 'secondary');
    g.save();
    this.side(back);
    for (const dir of [-1, 1]) {
      g.fillStyle = own('shoulder') ?? trim;
      g.beginPath();
      trackShoulderLine(g, dir);
      g.lineTo(dir * 0.8, 0.3);
      g.lineTo(dir * 0.8, 0.9);
      g.lineTo(dir * 0.075, 0.9);
      g.closePath();
      g.fill();
      g.fillStyle = own('side') ?? trim;
      g.beginPath();
      trackSideLine(g, dir);
      g.lineTo(dir * 0.3, -0.01);
      g.lineTo(dir * 0.3, 0.47);
      g.closePath();
      g.fill();
      // The Basketball tracksuit picture (FN10 2026-11-02): a royal blue blade up the front of each side panel from the
      // hem, deep at the hem and fading to the panel's cyan by the waist (design.zoneColors.sideBlade).
      // (FN13, DT11: the Rugby hooded tracksuit picture's cyan side panel reaches onto the front from the armpit down.)
      if (!back && !own('sideBlade') && !own('lining') && own('pantsStripe') && own('side')) {
        g.beginPath();
        g.moveTo(dir * 0.245, 0.53);
        g.quadraticCurveTo(dir * 0.155, 0.36, dir * 0.15, -0.02);
        g.lineTo(dir * 0.3, -0.02);
        g.lineTo(dir * 0.3, 0.53);
        g.closePath();
        g.fillStyle = own('side');
        g.fill();
      }
      if (!back && own('sideBlade')) {
        g.save();
        // The picture's side panel reaches well onto the front: from under the arm, curving forward to the hem.
        g.beginPath();
        // (FN11, DT10: further onto the front, bright cyan; the royal blade only low along its front edge.)
        // (FN13, DT10: further in at the waist, so from the front it reads bright from the armpit to the hem.)
        g.moveTo(dir * 0.24, 0.53);
        g.quadraticCurveTo(dir * 0.115, 0.32, dir * 0.1, -0.02);
        g.lineTo(dir * 0.3, -0.02);
        g.lineTo(dir * 0.3, 0.53);
        g.closePath();
        g.fillStyle = own('side') ?? trim;
        g.fill();
        g.clip();
        // (FN13: the royal blade wider, up to the waist, deep along its front edge and fading to the cyan at the side.)
        const blade = g.createLinearGradient(dir * 0.1, 0, dir * 0.215, 0);
        blade.addColorStop(0, own('sideBlade')); blade.addColorStop(0.55, own('sideBlade')); blade.addColorStop(1, own('side') ?? trim);
        g.fillStyle = blade;
        g.beginPath();
        g.moveTo(dir * 0.09, -0.02);
        g.quadraticCurveTo(dir * 0.11, 0.16, dir * 0.135, 0.32);
        g.quadraticCurveTo(dir * 0.18, 0.12, dir * 0.22, -0.02);
        g.closePath();
        g.fill();
        g.restore();
        // The raglan seam piping: a fine dark line from the collar's foot curving down to the front of the armpit.
        g.save();
        g.strokeStyle = 'rgba(8,9,10,0.85)';
        g.lineWidth = 0.0025;
        g.beginPath();
        g.moveTo(dir * 0.1, 0.69);
        g.quadraticCurveTo(dir * 0.19, 0.64, dir * 0.24, 0.52);
        g.stroke();
        g.restore();
      }
    }
    // The stripe: along the outline's top edge (the shoulder and sleeve seam), 1.2 cm on the back panel; on the
    // front it runs well onto the front of the arm (the picture, DT7/FN8: about a third of the sleeve seen from the
    // front), narrow at the neck, widest on the upper arm, a little narrower at the cuff, with a thin deeper line
    // along its inner edge and a thin pale line on the seam over the shoulder.
    const stripe = own('stripe') ?? design.accent;
    const ramp = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
    g.lineJoin = 'round';
    if (back) {
      g.strokeStyle = stripe;
      g.lineWidth = 0.024;
      for (const run of this.trackTopEdges()) { g.beginPath(); run.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.stroke(); }
    } else {
      for (const run of this.trackTopEdges()) {
        const len = [0];
        for (let i = 1; i < run.length; i++) len.push(len[i - 1] + Math.hypot(run[i].x - run[i - 1].x, run[i].y - run[i - 1].y));
        const L = len.at(-1);
        // (FN13, DT11: the Basketball tracksuit's sleeve: thin piping, not a wide band.)
        const thin = false; // (FN13: the tile picture's sleeve band is wide; thin piping read as no stripe from the front)
        const width = (t) => (thin ? 0.014 + 0.004 * ramp(0.04, 0.3, t) : t < 0.3 ? 0.009 + 0.0285 * ramp(0.04, 0.3, t) : 0.0375 - 0.003 * ramp(0.3, 1, t));
        const inner = [], outer = [], seam = [];
        run.forEach((p, i) => {
          const a = run[Math.max(0, i - 2)], b = run[Math.min(run.length - 1, i + 2)];
          let nx = b.y - a.y, ny = -(b.x - a.x);
          const l = Math.hypot(nx, ny) || 1;
          nx /= l; ny /= l;
          if (ny > 0) { nx = -nx; ny = -ny; }   // into the garment (downwards)
          const w = width(len[i] / L);
          inner.push({ x: p.x + nx * w, y: p.y + ny * w });
          outer.push({ x: p.x - nx * 0.012, y: p.y - ny * 0.012 });
          seam.push({ x: p.x + nx * 0.003, y: p.y + ny * 0.003 });
        });
        g.fillStyle = stripe;
        g.beginPath();
        outer.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
        inner.slice().reverse().forEach((p) => g.lineTo(p.x, p.y));
        g.closePath();
        g.fill();
        // The deeper edge line on the black side.
        g.strokeStyle = 'rgba(0,40,70,0.45)';
        g.lineWidth = 0.003;
        g.beginPath(); inner.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.stroke();
        // The pale line on the seam over the shoulder, fading out down the upper arm.
        g.lineWidth = 0.006;
        for (let i = 1; i < run.length; i++) {
          const t = len[i] / L, a = 1 - ramp(0.22, 0.42, t);
          if (a <= 0) break;
          g.strokeStyle = `rgba(225,245,252,${(0.9 * a).toFixed(3)})`;
          g.beginPath(); g.moveTo(seam[i - 1].x, seam[i - 1].y); g.lineTo(seam[i].x, seam[i].y); g.stroke();
        }
      }
    }
    if (!back) {
      // The side pockets' welts: a narrow, slightly darker strip round each zip (the zip itself is 3D).
      g.strokeStyle = 'rgba(0,0,0,0.2)';
      g.lineWidth = 0.027;
      g.lineCap = 'round';
      for (const sgn of [-1, 1]) { g.beginPath(); trackPocketLine(g, sgn); g.stroke(); }
    }
    g.restore();
    if (back) {
      // The collar or hood: the body's fill (its gradient too) unless it has its own colour.
      g.save();
      this.side(true);
      g.beginPath();
      for (const piece of this.piecesOn(true)) { piece.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath(); }
      g.clip();
      const body = zoneGradient(design, 'main'), ownBody = own('body');
      g.fillStyle = own('collar') ?? ownBody ?? design.main;
      g.fillRect(-0.8, HOOD_TOP - 0.5, 1.6, 0.6);
      if (body && !own('collar') && !ownBody) { g.translate(0, HOOD_TOP - 0.78); this.gradientFill(body); }
      // (FN13, DT11: the Basketball tracksuit picture's cyan edge along the collar's top.)
      if (own('sideBlade')) {
        // (The collar piece runs from the neck seam (HOOD_TOP) up its outside, over the rolled top and down inside: cyan
        // from 2.6 cm up, so its top edge and inside read cyan as in the picture.)
        if (body && !own('collar') && !ownBody) g.translate(0, 0.78 - HOOD_TOP);
        g.fillStyle = own('side') ?? trim;
        g.fillRect(-0.8, HOOD_TOP - 0.5, 1.6, 0.5 - 0.026);
      }
      g.restore();
    }
  }

  /** The outline's top edge on each side (the shoulder seam and the sleeve's top seam, neck to cuff), as point runs. */
  /** A long sleeve's underside (the outline's edge from the underarm to the cuff's lower corner), each side. */
  sleeveUnderEdges() {
    if (this._underEdges) return this._underEdges;
    const poly = this.outline, n = poly.length;
    const nearest = (x, y) => poly.reduce((best, p, i) => (Math.hypot(p.x - x, p.y - y) < Math.hypot(poly[best].x - x, poly[best].y - y) ? i : best), 0);
    const runs = [];
    for (const dir of [-1, 1]) {
      // (To the cuff's lower corner: the sleeves are longer since CF1.)
      const [cx, cy] = this.points?.CB ?? [0.613, 0.224];
      const a = nearest(dir * 0.271, 0.529), b = nearest(dir * cx, cy), run = [];
      const fwd = (b - a + n) % n, step = fwd <= n / 2 ? 1 : -1;
      for (let i = a; ; i = (i + step + n) % n) { run.push(poly[i]); if (i === b) break; }
      runs.push(run);
    }
    return (this._underEdges = runs);
  }

  trackTopEdges() {
    if (this._topEdges) return this._topEdges;
    const poly = this.outline, n = poly.length;
    const nearest = (x, y) => poly.reduce((best, p, i) => (Math.hypot(p.x - x, p.y - y) < Math.hypot(poly[best].x - x, poly[best].y - y) ? i : best), 0);
    const runs = [];
    for (const dir of [-1, 1]) {
      const a = nearest(dir * 0.098, 0.738), b = nearest(dir * 0.68, 0.262), run = [];
      // The short way round between them.
      const fwd = (b - a + n) % n, step = fwd <= n / 2 ? 1 : -1;
      for (let i = a; ; i = (i + step + n) % n) { run.push(poly[i]); if (i === b) break; }
      // On a little way past each end (the neck edge, the cuff), so the stripe's ends are square to them.
      runs.push(run);
    }
    return (this._topEdges = runs);
  }

  /**
   * The American football jersey's own trims (the client's pictures, DT1), on one side: piping round its shoulder caps
   * while they have a colour (Game Jersey: neck to underarm, and down the sleeve to the cuff, in the caps' colour); the
   * shoulder stripe along the sleeve's top seam from the shoulder to the cuff (Practice Jersey: design.zoneColors.stripe);
   * and, on the Mesh fabric, the yoke's seam across the chest and back (above it the cloth is smooth: render-quality.js).
   */
  paintNflTrims(design, back) {
    const g = this.ctx, cap = design.zones?.yoke;
    g.save();
    this.side(back);
    g.lineJoin = 'round';
    g.lineCap = 'butt';
    if (cap && cap !== 'None') {
      g.strokeStyle = this.zoneFill(design, ownPatternInk(design) ? 'patternColor' : 'secondary');
      g.lineWidth = 0.0065;
      for (const dir of [-1, 1]) {
        g.beginPath(); g.moveTo(dir * 0.1, 0.75); g.quadraticCurveTo(dir * 0.168, 0.628, dir * 0.262, 0.536); g.stroke();
        g.beginPath(); g.moveTo(dir * 0.252, 0.592); g.lineTo(dir * 0.385, 0.537); g.stroke();
      }
    }
    const stripe = HEX.test(design.zoneColors?.stripe ?? '') ? design.zoneColors.stripe : null;
    if (stripe) {
      // The Practice Jersey picture (FX3): a wide stripe down the front (and back) of each shoulder along the armhole,
      // from the top of the shoulder to the underarm, widest over the shoulder, so it shows clearly from the front.
      g.fillStyle = stripe;
      for (const dir of [-1, 1]) {
        g.beginPath();
        taperedBand(NFL_STRIPE.map(([x, y, w]) => [dir * x, y, w])).forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
        g.closePath();
        g.fill();
      }
    }
    // The Practice Jersey picture (FX3): a small cyan insert in the point of the V, notched at the top under the collar
    // (design.zoneColors.vInsert; front only).
    const vInsert = HEX.test(design.zoneColors?.vInsert ?? '') ? design.zoneColors.vInsert : null;
    if (vInsert && !back) {
      g.fillStyle = vInsert;
      g.beginPath();
      [[-0.0135, 0.668], [0, 0.662], [0.0135, 0.668], [0.0125, 0.648], [0, 0.637], [-0.0125, 0.648]].forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
      g.fill();
    }
    if (design.fabric === 'Mesh') {
      g.strokeStyle = 'rgba(0,0,0,0.3)';
      g.lineWidth = 0.0025;
      g.beginPath(); g.moveTo(-0.262, NFL_YOKE); g.lineTo(0.262, NFL_YOKE); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,0.07)';
      g.lineWidth = 0.0012;
      g.beginPath(); g.moveTo(-0.262, NFL_YOKE - 0.004); g.lineTo(0.262, NFL_YOKE - 0.004); g.stroke();
    }
    g.restore();
  }

  /** An uploaded area pattern's tile (its full-colour print, or its stencil in the area patterns' ink), once loaded. */
  zoneTile(design, name) {
    return this._zoneTiles?.get(name.length + (zoneInk(design) ?? '') + name.slice(-64));
  }

  /** Patterns or colour blocks dropped onto areas (sleeves, shoulders, ...). */
  paintZones(design, back) {
    const g = this.ctx;
    for (const [zone, name] of Object.entries(design.zones ?? {})) {
      if (!name || name === 'None') continue;
      if (zone === 'pocket' && (back || !(hasPocket(this.kind) || isHoodie(this.kind)) || (hasPocket(this.kind) && this.model?.ownPocket))) continue;
      if (zone === 'hood' && (!back || !(isHoodie(this.kind) || isTrack(this.kind)))) continue;
      g.save();
      this.side(back);
      g.beginPath();
      if (zone === 'pocket' && isHoodie(this.kind)) for (const sgn of kangarooSides(this.kind)) kangarooPath(g, -0.004, sgn);
      else if (zone === 'pocket') pocketPath(g);
      // The hood's patterns are drawn as on the body, moved up onto its piece.
      if (zone === 'hood') { for (const piece of this.piecesOn(true)) { piece.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath(); } g.clip(); g.translate(0, HOOD_TOP - 0.78); g.beginPath(); }
      // A garment's own area shape (zonePolys) first; else the Swirl on the shoulders of a sleeved top: a raglan piece
      // from the neck down to the underarm, the chest and collar between them left plain (the client's football and
      // hockey jersey pictures, DT3).
      const polys = zonePolys(this.kind, zone);
      if (polys) for (const poly of polys) { poly.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); }
      else if (zone === 'yoke' && name === 'Swirl' && SLEEVED.includes(this.kind) && !isHoodie(this.kind) && !isTrack(this.kind)) {
        // A bare sleeve (no pattern of its own): the shoulders' maze reaches over its top, fading out down the arm (FX3,
        // the client's football and hockey jersey picture); else above the sleeve area only (it has its own pattern).
        const bare = !design.zones?.sleeves || design.zones.sleeves === 'None';
        this._swirlSleeve = bare;
        for (const dir of [-1, 1]) {
          // (FN2 2026-10-30: from the collar itself, as the tile: the raglan line leaves the neck just in front of the
          // shoulder; inside the neck opening nothing is printed.)
          g.moveTo(dir * 0.058, 0.85);
          swirlRaglan(g, dir);
          if (bare) {
            g.lineTo(dir * 0.262, -0.1);
            g.lineTo(dir * 0.6, -0.1);
          } else {
            g.lineTo(dir * 0.27, 0.54);
            g.lineTo(dir * 0.27, 0.76);
            g.lineTo(dir * 0.6, 0.76);
          }
          g.lineTo(dir * 0.6, 0.85);
          g.closePath();
        }
      } else if (this.kind === 'bballshorts') bballZonePath(g, zone);
      else for (const [x0, y0, x1, y1] of zoneRects(this.kind, zone)) g.rect(x0, y0, x1 - x0, y1 - y0);
      g.clip();
      if (isPicture(name)) {
        const tile = this.zoneTile(design, name);
        if (tile) {
          const pattern = g.createPattern(tile, 'repeat');
          const k = (design.patternScale ?? 0.3) / tile.width;
          // Upright on the canvas (the side's frame has y up, and the back is mirrored).
          pattern.setTransform(new DOMMatrix([back ? -k : k, 0, 0, -k, 0, 0]));
          g.fillStyle = pattern;
          g.fillRect(-1.6, -0.1, 3.2, 1.6);
        }
      } else if (name === 'Solid') {
        g.fillStyle = this.zoneFill(design, ownPatternInk(design) ? 'patternColor' : 'secondary');
        g.fillRect(-1.6, -0.1, 3.2, 1.6);
      } else {
        this.proceduralPattern(design, name, this.zoneFill(design, ownPatternInk(design) ? 'patternColor' : 'secondary'));
      }
      this._swirlSleeve = false;
      g.restore();
      // The raglan seam's thin piping in the accent colour, along the Swirl's edge (the pictures' cyan line).
      if (zone === 'yoke' && name === 'Swirl' && !zonePolys(this.kind, zone) && SLEEVED.includes(this.kind) && !isHoodie(this.kind) && !isTrack(this.kind)) {
        g.save();
        this.side(back);
        g.strokeStyle = HEX.test(design.accent ?? '') ? design.accent : design.secondary;
        g.lineWidth = 0.005;
        for (const dir of [-1, 1]) {
          g.beginPath();
          g.moveTo(dir * 0.058, 0.85);
          swirlRaglan(g, dir);
          g.stroke();
        }
        g.restore();
      }
    }
  }

  image(src) {
    this._images ??= new Map();
    if (this._images.size > 60) this._images.clear();
    if (!this._images.has(src)) this._images.set(src, loadImage(src).catch(() => null));
    return this._images.get(src);
  }

  /** The kit part a layer belongs to. */
  get partName() {
    return this.kind === 'shorts' || this.kind === 'bballshorts' || this.kind === 'trackpants' ? 'shorts' : 'top';
  }

  /** User artwork and text, placed anywhere, sized and rotated (degrees, clockwise). */
  async paintLayers(design) {
    const g = this.ctx;
    this.layerBoxes = [];
    for (const layer of design.layers ?? []) {
      if ((layer.part ?? 'top') !== this.partName) continue;
      // (FIXER8 2026-12-08, the American football jersey under a design picture: the tile's own objects (ids 'tile-...') are
      // not printed over the customer's picture.)
      // (FIXER29-AFL 16 Dec, user: the tile look's own shapes (its band / bib shapes) are never drawn over any upload, on any
      // model: the AFL guernsey's chest bands hid the customer's picture. Texts and marks as before.)
      if ((this.model?.drawn || layer.type === 'shape') && design.layout && this.layoutBase && String(layer.id ?? '').startsWith('tile-')) continue;
      const back = layer.side === 'back';
      const img = layer.type === 'image' ? await this.image(layer.src) : null;
      if (layer.type === 'image' && !img) continue;
      // (The basketball singlet's model: a second and third pass draw what reaches over a side seam on round it onto the
      // other side, mirrored about the seam (crossSeam); boxes only from the first.)
      const reach = layer.type === 'text' ? ((layer.size ?? 0.06) * String(layer.text ?? '').length * 0.62) / 2 : (Math.max(layer.w ?? 0.1, layer.h ?? layer.w ?? 0.1) * 1.5) / 2;
      const passes = this.model?.insert && Math.abs(layer.x) + reach > this.edgeAt(layer.y) - 0.002 ? [0, 1] : [0];
      for (const pass of passes) {
      const box = (b) => { if (!pass) this.layerBoxes.push(b); };
      g.save();
      this.clipOutline(pass ? !back : back);
      if (pass) { g.translate(2 * (Math.sign(layer.x) || 1) * this.edgeAt(layer.y), 0); g.scale(-1, 1); }
      // An object on one part only (task 9.134): cut to that part; not drawn where the part is not.
      if (layer.clip && !pass && !this.clipPart(layer.clip, back)) { g.restore(); break; }
      g.translate(layer.x, layer.y);
      g.scale(back ? -1 : 1, -1);
      g.rotate(((layer.rot ?? 0) * Math.PI) / 180);
      g.globalAlpha = layer.opacity ?? 1;
      if (layer.type === 'text') {
        const size = layer.size ?? 0.06, str = String(layer.text ?? '');
        // A text object drawn narrower (`narrow`, 0.3 to 1; the compression top picture's tall condensed block "3" on
        // the sleeve, FM print fixer); none = as before.
        const squeeze = Math.min(1, Math.max(0.3, Number(layer.narrow) || 1));
        // A text object's own font and word look (FX3, the American football jerseys' pictures: the bold slanted block
        // "3" on the chest, the shoulder numbers); none = as before.
        if (layerFont(layer) || layer.look) {
          if (squeeze < 1) g.scale(squeeze, 1);
          const { w, h } = drawWord(g, str, size, layer.color ?? design.accent, Infinity, layer.look ?? {}, null, design.main, layerFont(layer));
          box({ id: layer.id, side: layer.side, x: layer.x, y: layer.y, rot: layer.rot ?? 0, w: w * squeeze, h });
          g.restore();
          continue;
        }
        g.font = `700 ${size}px Rajdhani, Inter, sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillStyle = layer.color ?? design.accent;
        // The netball dress's position letters (ids 'tile-position…', the client's dress): tall condensed block letters,
        // filled out a little and edged with a fine dark line, as printed on its bib.
        const bib = isDress(this.kind) && String(layer.id ?? '').startsWith('tile-position'), narrow = bib ? 0.53 : squeeze;
        if (bib) {
          g.save();
          g.scale(narrow, 1);
          g.lineJoin = 'round';
          g.lineWidth = size * 0.075;
          g.strokeStyle = 'rgba(0,0,0,0.55)';
          g.strokeText(str, 0, 0);
          g.lineWidth = size * 0.045;
          g.strokeStyle = g.fillStyle;
          g.strokeText(str, 0, 0);
          g.fillText(str, 0, 0);
          g.restore();
        } else {
          if (narrow < 1) g.scale(narrow, 1);
          g.fillText(str, 0, 0);
        }
        box({ id: layer.id, side: layer.side, x: layer.x, y: layer.y, rot: layer.rot ?? 0, w: g.measureText(str).width * narrow, h: size });
      } else if (layer.type === 'shape') {
        const w = layer.w ?? 0.1, h = layer.h ?? w;
        // (A tile's shape with no colour of its own may follow one of the kit's colours, `colorFrom` (the AFL guernsey's chest
        // band follows the Secondary: MODELQ 2026-11-16); else the Accent.)
        g.fillStyle = layer.color ?? (layer.colorFrom === 'secondary' || layer.colorFrom === 'main' ? design[layer.colorFrom] : design.accent);
        // A tile's position bib (ids 'tile-bib…', a rectangle: the client's netball dress) is a patch sewn on.
        if (String(layer.id ?? '').startsWith('tile-bib') && layer.shape !== 'ellipse' && layer.shape !== 'triangle') this.sewnPatch(g, w, h);
        else {
          g.beginPath();
          if (layer.shape === 'ellipse') g.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
          else if (layer.shape === 'triangle') { g.moveTo(0, -h / 2); g.lineTo(w / 2, h / 2); g.lineTo(-w / 2, h / 2); g.closePath(); }
          else g.rect(-w / 2, -h / 2, w, h);
          g.fill();
        }
        box({ id: layer.id, side: layer.side, x: layer.x, y: layer.y, rot: layer.rot ?? 0, w, h });
      } else if (img) {
        const w = layer.w ?? 0.1, h = (w * img.height) / img.width;
        g.drawImage(img, -w / 2, -h / 2, w, h);
        box({ id: layer.id, side: layer.side, x: layer.x, y: layer.y, rot: layer.rot ?? 0, w, h });
      }
      g.restore();
      }
    }
  }

  /**
   * A patch sewn on (`w` x `h` metres, centred, y down, in the current fill): lifted by a soft shadow, its edge lit above
   * and shaded below, a row of stitches just inside it, tone on tone.
   */
  sewnPatch(g, w, h) {
    const fill = g.fillStyle, path = (d = 0) => { g.beginPath(); g.rect(-w / 2 + d, -h / 2 + d, w - 2 * d, h - 2 * d); };
    g.save();
    this.liftShadow(g, Math.min(w, h) * 0.6);
    g.fillStyle = 'rgba(0,0,0,0.6)';
    path(); g.fill();
    g.restore();
    // (Its bottom edge a thick lip standing off the stomach, a soft shadow under it, as the client's bib: DT6.)
    const under = g.createLinearGradient(0, h / 2, 0, h / 2 + 0.012);
    under.addColorStop(0, 'rgba(0,0,0,0.55)');
    under.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = under;
    g.fillRect(-w / 2 + 0.002, h / 2, w - 0.004, 0.012);
    g.save();
    path(); g.clip();
    g.fillStyle = fill;
    g.fillRect(-w, -h, 2 * w, 2 * h);
    const rim = 0.0035;
    // (A fine lighter edge all round, as the client's bib shows, lit a little more along its top.)
    path(rim * 0.2);
    g.lineWidth = rim * 0.55; g.strokeStyle = 'rgba(255,255,255,0.13)'; g.stroke();
    for (const [dy, style] of [[-rim * 0.45, 'rgba(255,255,255,0.2)'], [rim * 0.45, 'rgba(0,0,0,0.5)']]) {
      g.save(); g.translate(0, -dy); path(); g.restore();
      g.lineWidth = rim; g.strokeStyle = style; g.stroke();
    }
    g.beginPath(); g.moveTo(-w / 2, h / 2 - 0.0025); g.lineTo(w / 2, h / 2 - 0.0025);
    g.lineWidth = 0.0035; g.strokeStyle = 'rgba(255,255,255,0.17)'; g.stroke();
    g.setLineDash([0.0026, 0.0017]);
    g.lineCap = 'round';
    for (const [style, wd, dx] of [['rgba(0,0,0,0.5)', 0.0015, 0.0003], ['rgba(255,255,255,0.36)', 0.0008, 0]]) {
      g.save(); g.translate(dx, dx); path(0.0055); g.restore();
      g.lineWidth = wd; g.strokeStyle = style; g.stroke();
    }
    g.restore();
  }

  /** Garment metres -> texture pixels. */
  toCanvas(back, x, y) {
    const { minX, maxX, minY, span } = this.frame;
    const H = this.canvas.height, s = H / span;
    return { x: back ? H + (maxX - x) * s : (x - minX) * s, y: H - (y - minY) * s, s };
  }

  /** Texture pixels -> { side, x, y } in garment metres. */
  fromCanvas(px, py) {
    const { minX, maxX, minY, span } = this.frame;
    const H = this.canvas.height, s = H / span, back = px >= H;
    return { side: back ? 'back' : 'front', x: back ? maxX - (px - H) / s : px / s + minX, y: minY + (H - py) / s };
  }

  /** Size of a layer in garment metres (images keep their aspect ratio). */
  async layerSize(layer) {
    if (layer.type === 'shape') return { w: layer.w ?? 0.1, h: layer.h ?? layer.w ?? 0.1 };
    if (layer.type === 'text') {
      const g = this.ctx, size = layer.size ?? 0.06;
      if (layerFont(layer) || layer.look) {
        // Measured as drawn (texture.js paintLayers), with nothing painted.
        g.save();
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.globalAlpha = 0;
        const { w, h } = drawWord(g, String(layer.text ?? ''), size * 1000, '#000', Infinity, layer.look ?? {}, null, null, layerFont(layer));
        g.restore();
        return { w: w / 1000, h: h / 1000 };
      }
      g.save();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.font = `700 ${size * 1000}px Rajdhani, Inter, sans-serif`;
      const w = g.measureText(String(layer.text ?? '')).width / 1000;
      g.restore();
      return { w, h: size };
    }
    const img = await this.image(layer.src);
    const w = layer.w ?? 0.1;
    return { w, h: img ? (w * img.height) / img.width : w };
  }

  /** Reject board drops in empty atlas space, outside the actual garment (`side`: also its own pieces there). */
  contains(x, y, side) {
    const inPoly = (poly) => {
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const a = poly[i], b = poly[j];
        if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside;
      }
      return inside;
    };
    if (inPoly(this.outline)) return true;
    return side != null && this.piecesOn(side === 'back').some(inPoly);
  }

  /**
   * Shorts: crest on one leg, number on the other, small wordmark behind. The crest is the team
   * logo, as on the shirt: the fixed chest crest, or else the logo placed on the front of the top
   * (the logo-sized image nearest the chest crest). Artwork placed on the front of the shorts
   * takes the crest's place.
   */
  /**
   * The Full kit picture's shorts blades (FN6 2026-10-30), on the front of each leg by its outer seam: a wide pale blade
   * from high on the hip curving down and in to a point on the hem (an arrow's barb on its outer edge near the foot),
   * and a thin strip outside it along the seam. Drawn by (u across the leg from the outer seam, v down from the waist).
   */
  paintKitBlades(ink) {
    const g = this.ctx;
    const seam = [[0.215, 0.42], [0.232, 0.33], [0.252, 0.21], [0.272, 0.08]];
    const outer = (y) => {
      for (let i = 1; i < seam.length; i++) if (y >= seam[i][1]) { const [x0, y0] = seam[i - 1], [x1, y1] = seam[i]; return x0 + ((y - y0) / (y1 - y0)) * (x1 - x0); }
      return seam[seam.length - 1][0];
    };
    const hemAt = (x) => (x >= 0.15 ? 0.06 + ((x - 0.15) / 0.122) * 0.02 : 0.08 - ((x - 0.05) / 0.1) * 0.02);
    const at = (u, v) => {
      // (v from the jersey's hem, about 6 cm under the waistband, as the picture shows the shorts.)
      let y = 0.36 - v * 0.29, x = 0;
      for (let k = 0; k < 3; k++) { x = outer(y) - u * (outer(y) - 0.05); y = 0.36 - v * (0.36 - hemAt(x)); }
      return [x, y];
    };
    // (Measured on the picture across the leg as seen from the front, which starts about 13 % round from the seam.)
    const wide = [[0.06, 0.2], [0.125, 0.38], [0.22, 0.6], [0.34, 0.78], [0.47, 1.03], [0.3, 0.93], [0.13, 0.82], [0.19, 0.765], [0.13, 0.6], [0.08, 0.42], [0.05, 0.26]];
    const thin = [[0.025, 0.22], [0.015, 0.42], [0.065, 0.64], [0.15, 0.775], [0.17, 0.765], [0.095, 0.62], [0.05, 0.42], [0.045, 0.24]];
    g.save();
    this.clipOutline(false);
    g.fillStyle = ink;
    for (const dir of [-1, 1]) for (const shape of [wide, thin]) {
      g.beginPath();
      shape.forEach(([u, v], i) => { const [x, y] = at(0.13 + 1.05 * u, v); i ? g.lineTo(dir * x, y) : g.moveTo(dir * x, y); });
      g.closePath();
      g.fill();
    }
    g.restore();
  }

  /**
   * A ready-made model's printed waistband (main.js modelBand: the Rugby League shorts): the 3DEEZI wordmark repeated
   * along it in its look's colour (design.zoneColors.bandWord; none without it), front and back, clear of the centre
   * and side seams, between the band's two rows of stitching.
   */
  paintBandWords(design) {
    const ink = HEX.test(design.zoneColors?.bandWord ?? '') ? design.zoneColors.bandWord : null;
    if (!ink || !this._brandWord) return;
    const g = this.ctx, img = this.flatInk(this._brandWord, ink), top = this.points?.CF?.[1] ?? 0.35, band = top - this.modelBand;
    const h = band * 0.28, w = (h * img.width) / img.height, y = this.modelBand + band * 0.52;
    for (const back of [false, true]) {
      g.save();
      this.clipOutline(back);
      for (const x of [-0.15, -0.05, 0.05, 0.15]) {
        g.save();
        g.translate(x, y);
        g.scale(back ? -1 : 1, -1);
        g.drawImage(img, -w / 2, -h / 2, w, h);
        g.restore();
      }
      g.restore();
    }
  }

  /**
   * The ready-made shorts' side seams (main.js modelBand): what of the marks and objects runs past a side seam is drawn
   * on the other panel, so it carries on round the leg as printed cloth does. On the print the front and the back meet at
   * a side seam with the cloth running on the same way (main.js / tripo-rugby-shorts.mjs: flat x continuous there), so
   * the overrun is only moved across the print, row by row (the seam slants). The marks and objects are drawn a second
   * time, onto a spare canvas (kept), cut to strips WRAP wide beyond the seams; only when one of them reaches a seam.
   */
  async wrapSeams(design, logo, textOutline) {
    const WRAP = 0.15, { minX, maxX, minY, span } = this.frame, H = this.canvas.height, s = H / span;
    // The side seam's x at a height (the outline's outermost there), wearer's left (+1) or right (-1).
    const poly = this.outline, seamX = (y, dir) => {
      let best = 0;
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length];
        if ((a.y - y) * (b.y - y) > 0 || a.y === b.y) continue;
        const x = a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y);
        if (x * dir > best * dir) best = x;
      }
      return best;
    };
    const top = Math.max(...poly.map((p) => p.y)), bottom = Math.min(...poly.map((p) => p.y));
    // Anything near a seam? (Each mark or object's box, turned or not, by its half diagonal.)
    const boxes = [...this.marks, ...(this.layerBoxes ?? [])];
    if (!boxes.some((b) => Math.abs(b.x) + Math.hypot(b.w ?? 0, b.h ?? 0) / 2 > seamX(Math.min(top, Math.max(bottom, b.y)), Math.sign(b.x) || 1) - 0.002)) return;
    const M = Math.ceil(WRAP * s) + 8, W = this.canvas.width;
    // (The spare canvas made for each paint and let go after it: kept at the print's full size between paints it filled the
    // graphics memory after a dozen quick changes and every change then took 15-30 s (QATEST 2026-11-16, RL shorts).)
    const scratch = document.createElement('canvas');
    scratch.width = W + 2 * M; scratch.height = H;
    const sg = scratch.getContext('2d');
    sg.setTransform(1, 0, 0, 1, 0, 0);
    sg.clearRect(0, 0, scratch.width, scratch.height);
    const rows = [];
    for (let y = bottom - 0.01; y <= top + 0.01; y += 0.004) rows.push(y);
    const keep = { ctx: this.ctx, marks: this.marks, layerBoxes: this.layerBoxes };
    const side = (back, g = this.ctx, k = 1) => {
      const k2 = KitPainter.prototype.side.call(this, back, g, k);
      if (g === sg) { const m = g.getTransform(); g.setTransform(m.a, m.b, m.c, m.d, m.e + M, m.f); }
      return k2;
    };
    // (Cut to the strips beyond both side seams of one side, instead of its outline; the other side not drawn.)
    const strips = (back, which) => {
      this.side(back);
      const g = this.ctx;
      g.beginPath();
      if (back === which) for (const dir of [1, -1]) {
        rows.forEach((y, i) => (i ? g.lineTo(seamX(y, dir), y) : g.moveTo(seamX(y, dir), y)));
        for (let i = rows.length - 1; i >= 0; i--) g.lineTo(seamX(rows[i], dir) + dir * WRAP, rows[i]);
        g.closePath();
      }
      g.clip();
    };
    // One side at a time (front, then back), so one side's overrun is never taken for the other's: drawn on the spare
    // canvas, then each strip moved onto the other panel, a band of rows at a time (front x = e and back x = e are the
    // same seam).
    const g = this.ctx, band = 8, px = (x, back) => (back ? H + (maxX - x) * s : (x - minX) * s);
    for (const which of [false, true]) {
      sg.setTransform(1, 0, 0, 1, 0, 0);
      sg.clearRect(0, 0, scratch.width, scratch.height);
      try {
        Object.assign(this, { ctx: sg, marks: [], layerBoxes: [], side, clipOutline: (back) => strips(back, which) });
        await this.paintShortsMarks(design, logo, textOutline);
        await this.paintLayers(design);
      } finally {
        delete this.side; delete this.clipOutline;
        Object.assign(this, keep);
      }
      g.save();
      this.clipOutline(!which);
      g.setTransform(1, 0, 0, 1, 0, 0);
      for (let py = 0; py < H; py += band) {
        const y = minY + (H - py - band / 2) / s;
        if (y < bottom - 0.01 || y > top + 0.01) continue;
        for (const dir of [1, -1]) {
          const e = seamX(y, dir), from = px(e, which), shift = px(e, !which) - from;
          // (Beyond the seam: further right on the print for the front's left seam and the back's right one.)
          const right = (dir > 0) !== which, x0 = Math.round(right ? from : from - WRAP * s), w = Math.round(WRAP * s);
          g.drawImage(scratch, x0 + M, py, w, band, x0 + Math.round(shift), py, w, band);
        }
      }
      g.restore();
    }
    scratch.width = scratch.height = 0;
  }

  async paintShortsMarks(design, logo, textOutline) {
    const g = this.ctx, layers = design.layers ?? [];
    const ownArt = layers.some((l) => l.part === 'shorts' && l.side !== 'back' && l.type !== 'text' && !String(l.id ?? '').startsWith('kit-'));
    const nearCrest = (l) => Math.hypot(Math.abs(l.x) - 0.105, l.y - 0.6);
    const topLogo = layers
      .filter((l) => l.type === 'image' && (l.part ?? 'top') === 'top' && l.side !== 'back' && (l.w ?? 0.1) <= 0.18 && Math.abs(l.x) < 0.26)
      .sort((a, b) => nearCrest(a) - nearCrest(b))[0];
    const crest = design.logoImage || (ownArt ? null : topLogo?.src ?? null);
    if (crest !== this._logoKey) {
      this._logo = crest ? await loadImage(crest).catch(() => null) : null;
      this._logoKey = crest;
    }
    // The Full kit picture's pointed blades low on the outer legs (FN6 2026-10-30), design.zoneColors.kitBlade.
    if (HEX.test(design.zoneColors?.kitBlade ?? '')) this.paintKitBlades(design.zoneColors.kitBlade);
    if (this.modelBand) this.paintBandWords(design);
    // (FN4 2026-10-30: up 4 cm with the shorter legs.)
    const crestAt = { side: 'front', x: 0.15, y: 0.11 };
    if (this._logo) this.markImage(design, 'crest', crestAt, this._logo, 0.055, 0.055);
    else if (!ownArt) this.markShield(design, 'crest', crestAt, [[0, 0.026], [0.022, 0.014], [0.017, -0.016], [0, -0.028], [-0.017, -0.016], [-0.022, 0.014]], 0.024, 0.032);
    this.markText(design, 'number', { side: 'front', x: -0.15, y: 0.1 }, String(design.number ?? '23'), 0.075, design.accent, 0.12, textOutline);
    this.markText(design, 'wordmark', { side: 'back', x: 0, y: 0.27 }, logo, 0.04, design.accent, 0.2, textOutline);
    g.setTransform(1, 0, 0, 1, 0, 0);
    return this.canvas;
  }
}

/** The 3DEEZI wordmark and "3" mark pictures (brandmarks.js), loaded once. */
let brandLoad = null;
/** The jersey's Blades shapes (jerseyblades.js), loaded once (null if they cannot be read). */
const bladesLoads = {};
function jerseyBladesImage(shorts = false) {
  return (bladesLoads[shorts ? 'shorts' : 'jersey'] ??= loadImage((shorts ? SHORTS_BLADES : JERSEY_BLADES).src).catch(() => null));
}
/** A colour (#rrggbb or rgb(r, g, b)) as [r, g, b]. */
const rgbOf = (c) => (c.startsWith('rgb(') ? c.slice(4, -1).split(',').map(Number) : hexRgb(c));
/**
 * The jersey's Blades shapes in the kit's colours: each pixel's shade (red: 0 light cyan .. 255 royal blue) from the
 * Accent lightened 40 % towards white, through the Accent (at 0.229, the picture's cyan) to the Pattern colour.
 */
function tintJerseyBlades(img, cyan, royal) {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  const data = g.getImageData(0, 0, c.width, c.height), p = data.data;
  const C = rgbOf(cyan), L = C.map((v) => v + (255 - v) * 0.4), R = rgbOf(royal), T1 = 0.229, lut = new Uint8ClampedArray(768);
  for (let k = 0; k < 256; k++) {
    const t = k / 255;
    for (let n = 0; n < 3; n++) lut[k * 3 + n] = t < T1 ? L[n] + (C[n] - L[n]) * (t / T1) : C[n] + (R[n] - C[n]) * ((t - T1) / (1 - T1));
  }
  for (let i = 0; i < p.length; i += 4) {
    if (!p[i + 3]) continue;
    const k = p[i] * 3;
    p[i] = lut[k];
    p[i + 1] = lut[k + 1];
    p[i + 2] = lut[k + 2];
  }
  g.putImageData(data, 0, 0);
  return c;
}

function brandImages() {
  return (brandLoad ??= Promise.all([BRAND_WORDMARK, BRAND_MARK].map((src) => loadImage(src).catch(() => null))));
}
/**
 * The 3DEEZI wordmark or "3" mark as printed on the client's compression top picture (FM print 2026-10-30): crisp, with
 * no soft glow round its shapes (the half see-through haze goes, the edges stay smooth), and its cyan a deeper azure
 * (the bright greenish cyan's green brought down), so "EEZI" runs from cyan to blue and the mark's middle reads blue
 * as in the picture. Made once per picture.
 */
const pictureBrands = new WeakMap();
function pictureBrand(img) {
  if (!img) return img;
  if (pictureBrands.has(img)) return pictureBrands.get(img);
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  const data = g.getImageData(0, 0, c.width, c.height), p = data.data;
  for (let i = 0; i < p.length; i += 4) {
    const a = p[i + 3];
    p[i + 3] = a < 110 ? 0 : a > 190 ? 255 : Math.round(((a - 110) / 80) * 255);
    if (p[i + 2] - p[i] > 80 && p[i + 1] > 170) p[i + 1] = Math.round(p[i + 1] - 0.5 * (p[i + 1] - 170));
  }
  g.putImageData(data, 0, 0);
  pictureBrands.set(img, c);
  return c;
}

/** A small tileable knit normal map (pique dots), generated once. */
/**
 * Technical polyester sports knit: a fine diagonal twill. Raised yarn ridges run
 * at 45° with recessed grooves between them, and the yarn crossings along each
 * ridge step from one ridge to the next (as a twill does). Tileable; 32 ridges per tile.
 */
export function knitNormalMap(size = 512) {
  const h = new Float32Array(size * size);
  const ridge = size / 32, yarn = size / 16;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + y) / ridge, v = (x - y) / yarn;
      const rib = 0.5 + 0.5 * Math.cos(2 * Math.PI * u);
      const cross = 0.5 + 0.5 * Math.cos(2 * Math.PI * v + Math.PI * Math.floor(u));
      h[y * size + x] = 0.68 * rib ** 1.6 + 0.32 * rib * cross;
    }
  }
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  const at = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (at(x - 1, y) - at(x + 1, y)) * 1.5, ny = (at(x, y - 1) - at(x, y + 1)) * 1.5;
      const len = Math.hypot(nx, ny, 1);
      const i = (y * size + x) * 4;
      img.data[i] = ((nx / len) * 0.5 + 0.5) * 255;
      img.data[i + 1] = ((ny / len) * 0.5 + 0.5) * 255;
      img.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** The crest badge shapes (task 9.144): the usual shield (none) or one of these. */
export const CREST_SHAPES = ['circle', 'square', 'rounded', 'diamond', 'shield'];
function crestShape(v) { return CREST_SHAPES.includes(v) && v !== 'shield' ? v : null; }
/** A badge shape `w` x `h` metres centred on (0, 0) (y down). */
function shapePath(c, shape, w, h) {
  if (shape === 'circle') c.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
  else if (shape === 'square') c.rect(-w / 2, -h / 2, w, h);
  else if (shape === 'rounded') c.roundRect(-w / 2, -h / 2, w, h, Math.min(w, h) * 0.22);
  else if (shape === 'diamond') { c.moveTo(0, -h / 2); c.lineTo(w / 2, 0); c.lineTo(0, h / 2); c.lineTo(-w / 2, 0); c.closePath(); }
}
