// Model Painter (admin tool, 2026-11-26; remove with REMOVE.md): paint a garment tile's colour areas on its ready-made
// model by hand. Runs in its own page (media/model-painter/index.html) inside Admin > Model Painter, which sends it the
// tiles and the sign-in. Saves through the admin API to media/model-maps/, which the live viewer reads (its MODEL-PAINTER
// hook) for designs from that tile only. Never changes a model's shape.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RECIPE_MODELS } from '../viewer/src/recipemodels.js';
import { AreaMap, decodeModel, MAXD } from './engine.js';

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const VIEWER = params.get('viewer') ?? '../viewer/';
let ctx = null; // { tiles, token, api, viewerVersion }

// ---------- areas: their names and preview colours
const AREA_NAMES = [
  ['', 'Body (main cloth)'], ['area:leftSleeve', 'Left sleeve'], ['area:rightSleeve', 'Right sleeve'], ['area:sides', 'Side panels'],
  ['zone:sideBlade|print', 'Side blade'], ['collar', 'Collar / neck band'], ['part:leftCuff', 'Left cuff / armhole band'], ['part:rightCuff', 'Right cuff / armhole band'],
  ['trim', 'Trim'], ['accent', 'Accent'], ['waistband', 'Waistband'], ['part:hem', 'Hem band'], ['part:yoke', 'Yoke'], ['inside', 'Inside'],
  ['plain:main', 'Main colour, solid (covers the print)'],
];
const HEXK = /^(plain:)?#[0-9a-f]{6}$/i;
const hexOf = (key) => (HEXK.test(key) ? key.replace(/^plain:/, '') : null);
const nameOf = (key) => (HEXK.test(key) ? `Colour ${hexOf(key)}${key.startsWith('plain:') ? ' (covers the print)' : ''}` : null) ?? AREA_NAMES.find(([k]) => k === key)?.[1] ?? key.replace(/^(plain:)?(zone|area|part):/, '').replace(/\|.*/, '').replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
const MIRROR_KEY = (k) => k.replace(/left(Sleeve|Cuff)/, 'TMP$1').replace(/right(Sleeve|Cuff)/, 'left$1').replace(/TMP(Sleeve|Cuff)/, 'right$1');
const PAINT_COLOURS = ['#d9d4c7', '#e4572e', '#29a8ab', '#f3a712', '#6a4c93', '#2e86de', '#8ac926', '#ff595e', '#1982c4', '#ffca3a', '#6d6875', '#00b894', '#fd79a8', '#636e72', '#a29bfe', '#fab1a0'];
const NOT_OFFERED = new Set(['basketball-shorts', 'netball-dress', 'rugby-shorts']); // accepted and final (AGENT-RULES 5)
const SPECIAL_FLAGS = { bballSinglet: 'basketball-singlet', netballBib: 'netball-bib', rlSocks: 'rugby-socks' };

/** The ready-made models a tile shows (its look's model flags; a wide model on its garment). */
function modelsOfTile(t) {
  const zc = t.design?.zoneColors ?? {}, out = [];
  for (const [f, m] of Object.entries(SPECIAL_FLAGS)) if (typeof zc[f] === 'string') out.push(m);
  for (const [name, m] of Object.entries(RECIPE_MODELS)) if (typeof zc[m.flag] === 'string' || (m.flag === 'rugbyJersey' && typeof zc.fbJersey === 'string')) out.push(name);
  if (!out.length) for (const [name, m] of Object.entries(RECIPE_MODELS)) if (m.wide && m.part === t.garment && !(m.except ?? []).some((f) => typeof zc[f] === 'string')) out.push(name);
  return [...new Set(out)].filter((m) => !NOT_OFFERED.has(m));
}

// ---------- the page
document.body.innerHTML = `
<aside id="side">
  <h1>Model Painter <small>admin</small></h1>
  <label>Sport<select id="sport"></select></label>
  <label>Tile<select id="tile"></select></label>
  <label>Model<select id="model"></select></label>
  <p id="share" class="note"></p>
  <h2>Area</h2><div id="areas"></div>
  <div class="row"><select id="addArea"></select><button id="addBtn" title="Add this area to the model">Add</button></div>
  <div class="row"><input id="pickColour" type="color" value="#1e90ff" title="Any colour"><button id="addColour" title="Paint in exactly this colour; it covers the print, specks and patches">Add colour</button></div>
  <h2>Tool</h2>
  <button id="drag" title="On: left-drag moves the model on the screen (up, down, left, right). Nothing is painted. Right-drag turns it in any mode.">Drag: OFF (painting)</button>
  <div class="row" id="dragRow" hidden><button id="dragMove" class="on" title="Left-drag moves the model">Move</button><button id="dragTurn" title="Left-drag turns the model">Turn</button></div>
  <button id="resetView" title="Back to the middle, front view">Reset view</button>
  <p class="note">Right-drag: turn. Wheel: zoom at the mouse. Arrow keys: move the model.</p>
  <div class="tools" id="tools">
    <button data-tool="brush" class="on">Brush</button>
    <button data-tool="line" title="Click the start, then the end: a straight band">Line</button>
    <button data-tool="lasso" title="Click points round an outline (or drag freehand); close on the first point or double-click; then Fill">Outline</button>
    <button data-tool="fill" title="Click inside a closed outline: the whole area there takes the picked area">Fill</button>
    <button data-tool="erase" title="Paint the model's own Tripo areas back">Eraser</button>
  </div>
  <label>Width <b id="wv"></b> <small>(keys + / -)</small></label>
  <div class="row"><button id="wMinus" title="Smaller (key -)">−</button><input id="width" type="range" min="0" max="1000" value="380"><button id="wPlus" title="Bigger (key +)">+</button></div>
  <div class="row" id="lassoRow" hidden><button id="lassoFill" class="primary">Fill outline</button><button id="lassoCancel">Cancel</button></div>
  <div class="row"><button id="undo" title="Ctrl+Z">Undo</button><button id="redo" title="Ctrl+Y">Redo</button></div>
  <h2>Preview</h2>
  <p class="note">As the site shows this tile.</p>
  <label class="check"><input id="edges" type="checkbox"> Show area edges</label>
  <button id="real">Check in the real viewer</button>
  <button id="siteView" title="A small window with the site's own viewer (zips, stripes and other extras), updated after each stroke, turned to the nearest of Front / Back / Left / Right">Show site view: OFF</button>
  <h2>Save</h2>
  <p id="status" class="note"></p>
  <button id="save" class="primary">Save map for this tile</button>
  <button id="copy">Copy this map to other tiles…</button>
  <button id="reset">Start again from the Tripo areas</button>
  <button id="remove">Remove the saved map (back to Tripo areas)</button>
</aside>
<main id="stage"><canvas id="c"></canvas><canvas id="over"></canvas>
  <div id="views"><button data-view="front">Front</button><button data-view="back">Back</button><button data-view="left">Left</button><button data-view="right">Right</button><button data-view="top">Top</button></div>
  <div id="busy" hidden>Loading…</div>
  <iframe id="siteFrame" title="site look" style="position:absolute;left:0;bottom:0;width:4px;height:4px;opacity:0;pointer-events:none;border:0"></iframe>
  <div id="realBox" hidden><div class="bar"><span>Real viewer, with this map</span><button data-rv="Front">Front</button><button data-rv="Back">Back</button><button id="realClose">Close</button></div><iframe id="realFrame"></iframe></div>
  <dialog id="copyDlg"><form method="dialog"><h3>Copy this map to</h3><div id="copyList"></div><menu><button value="cancel">Cancel</button><button id="copyGo" value="ok" class="primary">Copy</button></menu></form></dialog>
</main>`;

// ---------- 3D
const canvas = $('#c'), over = $('#over'), octx = over.getContext('2d');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
const scene = new THREE.Scene(); scene.background = new THREE.Color('#1b1f24');
const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 20);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = false; controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
// (user 1 Dec: zoom at the mouse, move the model anywhere on the screen even close up)
controls.zoomToCursor = true; controls.screenSpacePanning = true; controls.minDistance = 0.05; controls.maxDistance = 10;
controls.addEventListener('change', () => { depthDirty = true; draw(); });
const PAL = 16;
const material = new THREE.ShaderMaterial({
  side: THREE.DoubleSide,
  uniforms: { pal: { value: Array.from({ length: PAL }, () => new THREE.Color()) }, edges: { value: 0 }, palPrint: { value: new Array(PAL).fill(0) }, printMap: { value: null }, site: { value: 0 }, hasPrint: { value: 0 }, insideCol: { value: new THREE.Color(0.3, 0.3, 0.3) }, hi: { value: -1 } },
  vertexShader: `attribute vec3 piece; attribute vec2 puv; attribute float vin; varying vec3 vP; varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying float vIn;
    void main() { vP = piece; vUv = puv; vIn = vin; vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = -mv.xyz; vN = normalMatrix * normal; gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `uniform vec3 pal[${PAL}]; uniform float palPrint[${PAL}]; uniform float edges, site, hasPrint; uniform sampler2D printMap; uniform vec3 insideCol; uniform float hi;
    varying vec3 vP; varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying float vIn;
    void main() {
      int a = int(vP.x + 0.5), b = int(vP.y + 0.5);
      float w = max(fwidth(vP.z), 1e-4), side = a == b ? 1.0 : clamp(0.5 + vP.z / w, 0.0, 1.0);
      vec3 cA = pal[min(a, ${PAL - 1})], cB = pal[min(b, ${PAL - 1})];
      if (site > 0.5 && hasPrint > 0.5) { vec3 pr = texture2D(printMap, vUv).rgb; if (palPrint[min(a, ${PAL - 1})] > 0.5) cA = pr; if (palPrint[min(b, ${PAL - 1})] > 0.5) cB = pr; }
      vec3 col = mix(cB, cA, side);
      // (user 1 Dec: edges bright and thick enough on dark cloth; the picked area flashes yellow)
      if (hi > -0.5 && float(side >= 0.5 ? a : b) == hi) col = mix(col, vec3(1.0, 0.85, 0.0), 0.65);
      if (edges > 0.5 && a != b) col = mix(col, vec3(1.0, 0.92, 0.1), 1.0 - smoothstep(1.5, 3.0, abs(vP.z) / w));
      vec3 n = normalize(vN), v = normalize(vV); if (!gl_FrontFacing) n = -n;
      float l = 0.38 + 0.62 * max(dot(n, normalize(v + vec3(0.25, 0.5, 0.0))), 0.0);
      // (the site look: as the site draws them, cloth marked as inside and any triangle showing its back are the inside's plain colour)
      if (site > 0.5 && (vIn > 0.5 || !gl_FrontFacing)) { gl_FragColor = vec4(insideCol * (0.7 + 0.3 * l), 1.0); return; }
      gl_FragColor = vec4(col * (gl_FrontFacing ? l : l * 0.55), 1.0);
    }`,
});
// (a depth pass for "what the camera sees": the view distance packed in 24 bits; 0xffffff nothing)
const depthMat = new THREE.ShaderMaterial({
  side: THREE.DoubleSide,
  vertexShader: 'varying float vZ; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vZ = -mv.z; gl_Position = projectionMatrix * mv; }',
  fragmentShader: `varying float vZ; void main() { float d = clamp(vZ / 20.0, 0.0, 0.99999); float x = floor(d * 16777215.0);
    gl_FragColor = vec4(floor(x / 65536.0) / 255.0, mod(floor(x / 256.0), 256.0) / 255.0, mod(x, 256.0) / 255.0, 1.0); }`,
});
let mesh = null, M = null, map = null, model = null, tile = null, sport = null, look = 'site', tool = 'brush';
let siteData = null; // { uv (per triangle corner), inner (per triangle corner), tex } from the real viewer, this tile + model
let flipNow = new Set(), unNow = new Set();
let geo = null, pieceAttr = null, depth = null, depthDirty = true, dirty = false;

function size() {
  const r = $('#stage').getBoundingClientRect();
  renderer.setSize(r.width, r.height, false); canvas.style.width = over.style.width = r.width + 'px'; canvas.style.height = over.style.height = r.height + 'px';
  over.width = r.width; over.height = r.height;
  camera.aspect = r.width / Math.max(1, r.height); camera.updateProjectionMatrix(); depthDirty = true; draw();
}
addEventListener('resize', size);
let drawQueued = false;
function draw() { if (drawQueued) return; drawQueued = true; requestAnimationFrame(() => { drawQueued = false; renderer.render(scene, camera); overlay(); }); }

// ---------- the mesh: one triangle soup, each corner's piece (the triangle's own line where the map gives one)
// (a triangle turned round (map flips): its corners 0, 2, 1)
const corner = (t, j) => (flipNow.has(t) && j ? 3 - j : j);
function buildMesh() {
  if (mesh) { scene.remove(mesh); mesh.geometry.dispose(); }
  const { T } = M;
  geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(T * 9), 3)); geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(T * 9), 3));
  geo.setAttribute('puv', new THREE.BufferAttribute(new Float32Array(T * 6), 2)); geo.setAttribute('vin', new THREE.BufferAttribute(new Float32Array(T * 3), 1));
  pieceAttr = new THREE.BufferAttribute(new Float32Array(T * 9), 3); geo.setAttribute('piece', pieceAttr);
  flipNow = new Set(); unNow = new Set(); writeCorners();
  geo.computeBoundingSphere();
  mesh = new THREE.Mesh(geo, material); scene.add(mesh);
  refresh();
}
/** Points, normals, print places and inside marks per triangle corner, in each triangle's current corner order. */
function writeCorners() {
  // (as the site (hook): a turned triangle's corner whose normal points against its new outer side is reversed)
  const rev = new Uint8Array(M.n);
  for (const t of flipNow) {
    const v = [0, 1, 2].map((j) => M.idx[t * 3 + corner(t, j)]), Pq = (i, c) => M.pos[i * 3 + c];
    const e1 = [0, 1, 2].map((c) => Pq(v[1], c) - Pq(v[0], c)), e2 = [0, 1, 2].map((c) => Pq(v[2], c) - Pq(v[0], c));
    const f = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    for (const w of v) if (M.nor[w * 3] * f[0] + M.nor[w * 3 + 1] * f[1] + M.nor[w * 3 + 2] * f[2] < 0) rev[w] = 1;
  }
  speckV = null;
  const { T, idx, pos, nor } = M, P = geo.attributes.position.array, N = geo.attributes.normal.array, U = geo.attributes.puv.array, I = geo.attributes.vin.array;
  for (let t = 0; t < T; t++) for (let j = 0; j < 3; j++) {
    const k = corner(t, j), v = idx[t * 3 + k], o = t * 3 + j;
    const sg = rev[v] ? -1 : 1;
    for (let c = 0; c < 3; c++) { P[o * 3 + c] = pos[v * 3 + c]; N[o * 3 + c] = sg * nor[v * 3 + c]; }
    U[o * 2] = siteData ? siteData.uv[(t * 3 + k) * 2] : 0; U[o * 2 + 1] = siteData ? siteData.uv[(t * 3 + k) * 2 + 1] : 0;
    I[o] = unNow.has(v) ? 0 : siteData ? siteData.inner[t * 3 + k] : M.inner ? (M.inner[v] === 1 ? 1 : 0) : 0;
  }
  for (const a of ['position', 'normal', 'puv', 'vin']) geo.attributes[a].needsUpdate = true;
  depthDirty = true;
}
/** The map's current areas onto the mesh (the same output the viewer gets). */
function refresh() {
  const out = map.output(), pc = out._piece, tri = out._tri, A = pieceAttr.array, { T, idx } = M;
  const key = (s) => [...s].sort((x, y) => x - y).join(',');
  if (key(out._flip) !== key(flipNow) || key(out._un) !== key(unNow)) { flipNow = new Set(out._flip); unNow = new Set(out._un); writeCorners(); }
  for (let t = 0; t < T; t++) for (let j = 0; j < 3; j++) { const v = idx[t * 3 + corner(t, j)], o = t * 9 + j * 3; A[o] = pc[v * 3]; A[o + 1] = pc[v * 3 + 1]; A[o + 2] = (pc[v * 3 + 2] - 128) * 0.4; }
  for (let e = 0; e + 7 < tri.length; e += 8) { const t = tri[e] | (tri[e + 1] << 8) | (tri[e + 2] << 16); for (let j = 0; j < 3; j++) { const k = corner(t, j), o = t * 9 + j * 3; A[o] = tri[e + 3]; A[o + 1] = tri[e + 4]; A[o + 2] = (tri[e + 5 + k] - 128) * 0.4; } }
  pieceAttr.needsUpdate = true; colours(); draw();
}
let refreshQueued = false;
const refreshSoon = () => { if (refreshQueued) return; refreshQueued = true; requestAnimationFrame(() => { refreshQueued = false; refresh(); }); };

// ---------- preview colours: paint colours, or a kit's
const KITS = [
  ['site', 'Site look'], ['areas', 'Area colours'], ['tile', "Tile's colours"], ['rw', 'Red / white'], ['navy', 'Navy / gold / sky'], ['black', 'Black / cyan / pink'], ['green', 'Green / yellow / white'],
];
const KIT_COLOURS = { rw: ['#d7263d', '#ffffff', '#ffffff'], navy: ['#14213d', '#fca311', '#7cc6fe'], black: ['#111111', '#00e5ff', '#ff4fa3'], green: ['#0b6e4f', '#ffd400', '#ffffff'] };
function kitColourFor(key, [main, second, acc]) {
  if (!key) return main;
  if (key === 'lip') return main; if (key === 'inside') return new THREE.Color(main).multiplyScalar(0.9).getStyle();
  const chain = key.replace(/^plain:/, '').split('@')[0].split('|');
  // (1 Dec: a 'zone:<name>' the tile colours (the jacket's zip, stripes, sides): that colour, as the site)
  const zc = tile?.design?.zoneColors ?? {};
  for (const c of chain) { if (c.startsWith('zone:') && /^#[0-9a-f]{6}$/i.test(zc[c.slice(5)] ?? '')) return zc[c.slice(5)]; if (c === 'print') break; }
  if (/^(part|area):/.test(key)) { const pc = tile?.design?.parts?.[key.slice(5).split('|')[0]]?.colour; if (/^#[0-9a-f]{6}$/i.test(pc ?? '')) return pc; }
  if (/^#[0-9a-f]{6}$/i.test(key)) return key;
  if (hexOf(key)) return hexOf(key);
  if (key === 'plain:main') return main;
  if (key.includes('Sleeve')) return acc;
  if (key === 'area:sides' || key.includes('sideBlade') || key.includes('accent') || key === 'accent') return key.includes('sideBlade') ? main : acc;
  for (const c of chain.slice(1)) { if (c === 'main') return main; if (c === 'secondary' || c === 'trim') return second; if (c === 'accent') return acc; if (/^#[0-9a-f]{6}$/i.test(c)) return c; }
  return second;
}
/** Whether an area shows the cloth's print on the site (the body; a 'zone:…|print' chain whose zone has no colour of its own). */
function showsPrint(key) {
  if (!key) return true;
  const zc = tile?.design?.zoneColors ?? {};
  for (const c of key.replace(/^plain:/, '').split('@')[0].split('|')) { if (c === 'print') return true; if (c.startsWith('zone:') && /^#[0-9a-f]{6}$/i.test(zc[c.slice(5)] ?? '')) return false; if (c === 'main' || c === 'secondary' || c === 'trim' || c === 'accent' || /^#/.test(c)) return false; }
  return false;
}
function colours() {
  const pal = material.uniforms.pal.value, keys = map?.keys ?? [], u = material.uniforms;
  const tileKit = [tile?.design?.main ?? '#ffffff', tile?.design?.secondary ?? '#222222', tile?.design?.accent ?? '#888888'];
  const kit = look === 'tile' || look === 'site' ? tileKit : KIT_COLOURS[look];
  // (colours as written, not colour-managed: the preview matches the picture the site shows)
  for (let i = 0; i < PAL; i++) { const k = i ? keys[i - 1] : ''; pal[i].setStyle(look === 'areas' || !kit ? (hexOf(k ?? '') ?? PAINT_COLOURS[i]) : kitColourFor(k ?? '', kit), THREE.LinearSRGBColorSpace); u.palPrint.value[i] = look === 'site' && i <= keys.length && showsPrint(k ?? '') ? 1 : 0; }
  u.site.value = look === 'site' ? 1 : 0; u.hasPrint.value = siteData?.tex ? 1 : 0; u.printMap.value = siteData?.tex ?? null;
  u.insideCol.value.setStyle(tileKit[0], THREE.LinearSRGBColorSpace).multiplyScalar(0.62);
  u.edges.value = $('#edges').checked ? 1 : 0;
}

// ---------- what the camera sees (depth), and a screen point on the model
function readDepth() {
  if (!depthDirty && depth) return depth;
  const w = renderer.domElement.width, h = renderer.domElement.height;
  const rt = new THREE.WebGLRenderTarget(w, h);
  const bg = scene.background; scene.background = new THREE.Color(1, 1, 1); scene.overrideMaterial = depthMat;
  renderer.setRenderTarget(rt); renderer.render(scene, camera); renderer.setRenderTarget(null);
  scene.overrideMaterial = null; scene.background = bg;
  const px = new Uint8Array(w * h * 4); renderer.readRenderTargetPixels(rt, 0, 0, w, h, px); rt.dispose();
  const z = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) { const x = px[i * 4] * 65536 + px[i * 4 + 1] * 256 + px[i * 4 + 2]; z[i] = x >= 16777000 ? Infinity : (x / 16777215) * 20; }
  depth = { w, h, z, sx: w / over.width, sy: h / over.height };
  depthDirty = false; draw();
  return depth;
}
const tmp = new THREE.Vector3();
/** A model point's place on the screen (css px) and its distance along the view; null behind the camera. */
function toScreen(x, y, z) {
  tmp.set(x, y, z).applyMatrix4(camera.matrixWorldInverse); const vz = -tmp.z; if (vz <= 0) return null;
  tmp.applyMatrix4(camera.projectionMatrix);
  return [(tmp.x * 0.5 + 0.5) * over.width, (0.5 - tmp.y * 0.5) * over.height, vz];
}
/** The mirrored side (its own cloth is out of view): only whether the mirrored point faces the camera, as its partner does. */
function facing(x, y, z, nx, ny, nz) { const cp = camera.position; return (cp.x - x) * nx + (cp.y - y) * ny + (cp.z - z) * nz > 0; }
/** Whether a point (with its normal) is seen: facing the camera and not behind other cloth. */
// (27 Nov, user 752/753: paint landed outside the brush circle: the old slack (4 mm + 0.3 %) let the far side of a thin
// neck band and the cloth just behind it count as seen. Now 1.5 mm + 0.1 %.)
/** The corners of triangles that show their back to the camera where it sees them (a speck: wound inward on the outside,
 * inward normals too): those corners count as seen whatever way their normals face. Per depth pass. */
let speckV = null, speckFor = null;
function speckVerts() {
  const D = readDepth(); if (speckFor === D && speckV) return speckV;
  const { T, idx, pos } = M, out = new Uint8Array(M.n), cp = camera.position;
  for (let t = 0; t < T; t++) {
    const v = [0, 1, 2].map((j) => idx[t * 3 + corner(t, j)]), P = (i, c) => pos[i * 3 + c];
    const e1 = [0, 1, 2].map((c) => P(v[1], c) - P(v[0], c)), e2 = [0, 1, 2].map((c) => P(v[2], c) - P(v[0], c));
    const f = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], fl = Math.hypot(...f) || 1;
    const c = [0, 1, 2].map((k) => (P(v[0], k) + P(v[1], k) + P(v[2], k)) / 3), to = [cp.x - c[0], cp.y - c[1], cp.z - c[2]], tl = Math.hypot(...to) || 1;
    if ((f[0] * to[0] + f[1] * to[1] + f[2] * to[2]) / fl / tl >= -0.15) continue;
    const sc = toScreen(...c); if (!sc) continue;
    const px = Math.round(sc[0] * D.sx), py = D.h - 1 - Math.round(sc[1] * D.sy); let m = Infinity;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const X = px + a, Y = py + b; if (X >= 0 && Y >= 0 && X < D.w && Y < D.h) m = Math.min(m, D.z[Y * D.w + X]); }
    if (sc[2] <= m + 0.0015 + 1.5 * worldPerPx(sc[2])) for (const i of v) out[i] = 1;
  }
  speckV = out; speckFor = D; return out;
}
function seen(x, y, z, nx, ny, nz, slack = 0.0015, i = -1) {
  // (a point whose normal faces away counts only ON the surface the camera sees (0.5 mm), or as a speck's corner (+ 1.5 px))
  const cp = camera.position; if ((cp.x - x) * nx + (cp.y - y) * ny + (cp.z - z) * nz < 0) { if (i >= 0 && speckVerts()[i]) slack = 0.0015 + 1.5 * worldPerPx(Math.max(0.05, toScreen(x, y, z)?.[2] ?? 1)); else slack = 0.0005; }
  const s = toScreen(x, y, z); if (!s) return false;
  const D = depth, px = Math.round(s[0] * D.sx), py = D.h - 1 - Math.round(s[1] * D.sy);
  let m = Infinity;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const X = px + a, Y = py + b; if (X >= 0 && Y >= 0 && X < D.w && Y < D.h) m = Math.min(m, D.z[Y * D.w + X]); }
  return s[2] <= m + slack + (slack !== 0.0005 ? s[2] * 0.001 : 0);
}
/** The model point under a screen point (css px), from the depth pass; null off the model. */
function pick(cx, cy) {
  const D = readDepth(), px = Math.round(cx * D.sx), py = D.h - 1 - Math.round(cy * D.sy);
  if (px < 0 || py < 0 || px >= D.w || py >= D.h) return null;
  const vz = D.z[py * D.w + px]; if (!isFinite(vz)) return null;
  const ndc = new THREE.Vector3((cx / over.width) * 2 - 1, 1 - (cy / over.height) * 2, 0.5).unproject(camera).sub(camera.position).normalize();
  const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd);
  return camera.position.clone().addScaledVector(ndc, vz / ndc.dot(fwd));
}
const worldPerPx = (vz) => (2 * vz * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / over.height;

// ---------- painting
const widthMm = () => { const t = +$('#width').value / 1000; return Math.round(2 * Math.pow(400 / 2, t) * 10) / 10; }; // 2 mm .. 400 mm
const showWidth = () => { $('#wv').textContent = `${widthMm()} mm`; };
let area = 0; // the picked area's number (0 the body)
const mirrorOn = () => false; // (user 1 Dec: the mirror option removed)
const mirrorLabel = (L) => { if (L <= 0) return L; const k = map.keys[L - 1], m = MIRROR_KEY(k); return m === k ? L : map.keyIndex(m); };

/** A shape op from a distance function f(x, y, z, nx, ny, nz) -> mm (+ inside, -Infinity unseen): every point near it. */
function shapeOp(label, f, box) {
  const { n, pos, nor } = M, idx = [], s = [];
  const each = (mx, ml) => {
    for (let i = 0; i < n; i++) {
      const x = mx * pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      if (box && (x < box[0] || y < box[1] || z < box[2] || x > box[3] || y > box[4] || z > box[5])) continue;
      const d = f(x, y, z, mx * nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2], mx < 0, mx > 0 ? i : -1);
      if (d > -MAXD) { idx.push(i); s.push(d); }
    }
    return { type: 'shape', label: ml, idx: Int32Array.from(idx.splice(0)), s: Float32Array.from(s.splice(0)) };
  };
  const ops = [each(1, label)];
  if (mirrorOn()) ops.push(each(-1, label < 0 ? label : mirrorLabel(label)));
  return ops;
}
/** A stroke's distance: within half the width of its path (3D), on cloth the camera sees. */
/** (27 Nov) A brush / line path on the SCREEN (css px) with the circle's radius in px: a point paints only where it shows
 * inside the circle drawn (its screen distance to the path), on cloth the camera sees. The mirrored side (x -> -x) is
 * tested at its mirrored place, so it lands exactly opposite. Returns mm (+ inside), -Infinity outside the reach. */
const seg2 = (px, py, a, b) => { const ex = b[0] - a[0], ey = b[1] - a[1], L2 = ex * ex + ey * ey; let t = L2 ? ((px - a[0]) * ex + (py - a[1]) * ey) / L2 : 0; t = Math.max(0, Math.min(1, t)); return (px - a[0] - ex * t) ** 2 + (py - a[1] - ey * t) ** 2; };
function screenField(path, rpx) {
  return (x, y, z, nx, ny, nz, mirrored, i = -1) => {
    const s = toScreen(x, y, z); if (!s) return -Infinity;
    let best = Infinity; for (let k = 0; k < path.length; k++) best = Math.min(best, seg2(s[0], s[1], path[k], path[Math.min(k + 1, path.length - 1)]));
    const mm = (rpx - Math.sqrt(best)) * worldPerPx(s[2]) * 1000;
    if (mm <= -MAXD) return -Infinity;
    return seen(x, y, z, nx, ny, nz, 0.0015, i) ? mm : -Infinity;
  };
}
/** The circle's radius on the screen (px) for the brush width, at a model point. */
const circlePx = (p) => { const s = toScreen(p.x, p.y, p.z); return s ? widthMm() / 2 / 1000 / worldPerPx(s[2]) : 0; };
const boxOf = (pts, pad) => { const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]; for (const p of pts) { b[0] = Math.min(b[0], p.x); b[1] = Math.min(b[1], p.y); b[2] = Math.min(b[2], p.z); b[3] = Math.max(b[3], p.x); b[4] = Math.max(b[4], p.y); b[5] = Math.max(b[5], p.z); } const m = [b[0] - pad, b[1] - pad, b[2] - pad, b[3] + pad, b[4] + pad, b[5] + pad]; return m; };
const mirrorBox = (b) => b && [Math.min(b[0], -b[3]), b[1], b[2], Math.max(b[3], -b[0]), b[4], b[5]];

// a brush stroke in progress: applied on the state as it was when it began (so it is one undo step). Each point's nearest
// distance to the path so far is kept (own side and mirrored), so a new bit of path only looks at the points near it.
let stroke = null;
/** Every point's place on the screen, or NaN where the camera does not see it (own side, or mirrored: x -> -x). */
function projAll(mx) {
  const { n, pos, nor } = M, out = new Float32Array(n * 3).fill(NaN);
  for (let i = 0; i < n; i++) {
    const x = mx * pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    if (!seen(x, y, z, mx * nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2], 0.0015, mx > 0 ? i : -1)) continue;
    const s2 = toScreen(x, y, z); out[i * 3] = s2[0]; out[i * 3 + 1] = s2[1]; out[i * 3 + 2] = s2[2];
  }
  return out;
}
function strokeBegin(label, p, cx, cy) {
  const n = M.n;
  const sp = toScreen(p.x, p.y, p.z);
  stroke = { label, pts: [[cx, cy]], rpx: circlePx(p), reachPx: circlePx(p) + MAXD / 1000 / worldPerPx(sp ? sp[2] : 1), snap: map.snapshot(), best: new Float32Array(n).fill(Infinity), bestM: mirrorOn() ? new Float32Array(n).fill(Infinity) : null, proj: projAll(1), projM: mirrorOn() ? projAll(-1) : null, ops: [] };
  strokeSegment([cx, cy], [cx, cy]);
}
function strokeSegment(a, b) {
  const reach = stroke.reachPx;
  const run = (proj, best) => {
    for (let i = 0; i < best.length; i++) {
      const px = proj[i * 3]; if (px !== px) continue;
      const py = proj[i * 3 + 1];
      if (px < Math.min(a[0], b[0]) - reach || px > Math.max(a[0], b[0]) + reach || py < Math.min(a[1], b[1]) - reach || py > Math.max(a[1], b[1]) + reach) continue;
      const d = seg2(px, py, a, b); if (d < best[i]) best[i] = d;
    }
  };
  run(stroke.proj, stroke.best);
  if (stroke.bestM) run(stroke.projM, stroke.bestM);
  strokeApply();
}
function strokeApply() {
  const mk = (best, proj, label) => {
    const idx = [], s = [];
    for (let i = 0; i < best.length; i++) if (best[i] < Infinity) { const mm = (stroke.rpx - Math.sqrt(best[i])) * worldPerPx(proj[i * 3 + 2]) * 1000; if (mm > -MAXD) { idx.push(i); s.push(mm); } }
    return { type: 'shape', label, idx: Int32Array.from(idx), s: Float32Array.from(s) };
  };
  stroke.ops = [mk(stroke.best, stroke.proj, stroke.label)]; stroke.ops[0].hit = { path: stroke.pts, rpx: stroke.rpx };
  if (stroke.bestM) stroke.ops.push(mk(stroke.bestM, stroke.projM, stroke.label < 0 ? stroke.label : mirrorLabel(stroke.label)));
  map.restore(stroke.snap); for (const op of stroke.ops) map.applyOp(op);
  refreshSoon();
}
/** (27 Nov, user: a painted spot covers whatever showed there) Where this op paints on what the camera sees: its
 * triangles that show their back to the camera (the site draws them as dark specks / the inside's colour) are turned
 * round, and its points the model marks as inside are unmarked. Kept on the op, so Undo takes them back too. */
function fixesFor(op) {
  if (!op || op.label < 0) return op;
  readDepth();
  const { T, idx, pos, n } = M, painted = new Uint8Array(n), D = depth, cp = camera.position;
  if (op.type === 'fill') for (const v of op.region) painted[v] = 1; else for (let k = 0; k < op.idx.length; k++) if (op.s[k] > 0) painted[op.idx[k]] = 1;
  const visible = (x, y, z, strict = false) => {
    const sc = toScreen(x, y, z); if (!sc) return false;
    const px = Math.round(sc[0] * D.sx), py = D.h - 1 - Math.round(sc[1] * D.sy); let m = Infinity;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const X = px + a, Y = py + b; if (X >= 0 && Y >= 0 && X < D.w && Y < D.h) m = Math.min(m, D.z[Y * D.w + X]); }
    return sc[2] <= m + (strict ? 0.0015 + 1.5 * worldPerPx(sc[2]) : 0.004 + sc[2] * 0.003);
  };
  const backShowing = (t) => {
    if (flipNow.has(t)) return false;
    const v = [0, 1, 2].map((j) => idx[t * 3 + j]), P = (i, c) => pos[i * 3 + c], e1 = [0, 1, 2].map((c) => P(v[1], c) - P(v[0], c)), e2 = [0, 1, 2].map((c) => P(v[2], c) - P(v[0], c));
    const f = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], fl = Math.hypot(...f) || 1;
    const c = [0, 1, 2].map((k) => (P(v[0], k) + P(v[1], k) + P(v[2], k)) / 3), to = [cp.x - c[0], cp.y - c[1], cp.z - c[2]], tl = Math.hypot(...to) || 1;
    return (f[0] * to[0] + f[1] * to[1] + f[2] * to[2]) / fl / tl < -0.15 && visible(...c, true);
  };
  const flip = [], un = [];
  const H = op.hit, under = (x, y, z) => {
    if (!H) return false; const sc = toScreen(x, y, z); if (!sc) return false;
    if (H.poly) { let inside = false; for (let i = 0, j = H.poly.length - 1; i < H.poly.length; j = i++) { const [ax, ay] = H.poly[j], [bx, by] = H.poly[i]; if ((ay > sc[1]) !== (by > sc[1]) && sc[0] < ((bx - ax) * (sc[1] - ay)) / (by - ay) + ax) inside = !inside; } return inside; }
    for (let k = 0; k < H.path.length; k++) if (seg2(sc[0], sc[1], H.path[k], H.path[Math.min(k + 1, H.path.length - 1)]) <= H.rpx * H.rpx) return true;
    return false;
  };
  for (let t = 0; t < T; t++) {
    if (flipNow.has(t)) continue;
    const v = [0, 1, 2].map((j) => idx[t * 3 + j]);
    if (!(painted[v[0]] && painted[v[1]] && painted[v[2]])) {
      if (!H) continue;
      const Q = (i, c) => pos[i * 3 + c], smp = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [1 / 3, 1 / 3, 1 / 3]];
      if (!smp.some((w) => under(...[0, 1, 2].map((c) => w[0] * Q(v[0], c) + w[1] * Q(v[1], c) + w[2] * Q(v[2], c))))) continue;
    }
    const P = (i, c) => pos[i * 3 + c], e1 = [0, 1, 2].map((c) => P(v[1], c) - P(v[0], c)), e2 = [0, 1, 2].map((c) => P(v[2], c) - P(v[0], c));
    const f = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], fl = Math.hypot(...f) || 1;
    const c = [0, 1, 2].map((k) => (P(v[0], k) + P(v[1], k) + P(v[2], k)) / 3), to = [cp.x - c[0], cp.y - c[1], cp.z - c[2]], tl = Math.hypot(...to) || 1;
    if ((f[0] * to[0] + f[1] * to[1] + f[2] * to[2]) / fl / tl < -0.15 && visible(...c, true)) flip.push(t);
  }
  // (1 Dec, user 762/763: a whole panel wound the other way (the Training singlet's back: 952 triangles) is the model's
  //  own make, not a speck: only small islands (<= 40 triangles) of back-showing cloth are turned round.)
  if (flip.length) {
    const cand = new Set(flip), seenT = new Set(), keep = [];
    for (const t0 of flip) {
      if (seenT.has(t0)) continue;
      const comp = [t0]; seenT.add(t0);
      for (let q = 0; q < comp.length && comp.length <= 40; q++) {
        const t = comp[q];
        for (let k = 0; k < 3; k++) { const v = idx[t * 3 + k]; for (let j = map.vtStart[v]; j < map.vtStart[v + 1]; j++) { const u = map.vt[j]; if (seenT.has(u)) continue; if (cand.has(u) || backShowing(u)) { seenT.add(u); comp.push(u); } } }
      }
      if (comp.length <= 40) for (const t of comp) if (cand.has(t)) keep.push(t);
    }
    flip.length = 0; flip.push(...keep);
  }
  if (M.inner) for (let i = 0; i < n; i++) if (painted[i] && M.inner[i] === 1 && visible(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], true)) un.push(i);
  if (flip.length) op.flip = flip; if (un.length) op.un = un;
  return op;
}

// the line tool's start; the outline's points (css px)
let lineStart = null, lasso = null, hover = null;

function overlay() {
  octx.clearRect(0, 0, over.width, over.height);
  octx.lineWidth = 1.5;
  if (lineStart && hover) { octx.strokeStyle = '#ffffff'; octx.setLineDash([6, 4]); octx.beginPath(); octx.moveTo(lineStart.sx, lineStart.sy); octx.lineTo(hover[0], hover[1]); octx.stroke(); octx.setLineDash([]); }
  if (lasso?.pts.length) {
    octx.strokeStyle = '#ffffff'; octx.fillStyle = 'rgba(255,255,255,0.12)'; octx.setLineDash(lasso.closed ? [5, 4] : []);
    octx.beginPath(); lasso.pts.forEach(([x, y], k) => (k ? octx.lineTo(x, y) : octx.moveTo(x, y)));
    if (lasso.closed) { octx.closePath(); octx.fill(); } else if (hover) octx.lineTo(hover[0], hover[1]);
    octx.stroke(); octx.setLineDash([]);
    if (!lasso.closed) { octx.fillStyle = '#ffffff'; octx.beginPath(); octx.arc(lasso.pts[0][0], lasso.pts[0][1], 5, 0, 7); octx.fill(); }
  }
  if (hover && (tool === 'brush' || tool === 'erase' || tool === 'line')) {
    const p = pick(hover[0], hover[1]);
    if (p) { const s = toScreen(p.x, p.y, p.z), rp = widthMm() / 2 / 1000 / worldPerPx(s[2]); octx.strokeStyle = 'rgba(255,255,255,0.8)'; octx.beginPath(); octx.arc(hover[0], hover[1], Math.max(2, rp), 0, 7); octx.stroke(); }
  }
}

/** The outline's distance (screen px -> mm at the point), + inside, on cloth the camera sees. */
function lassoField(poly) {
  return (x, y, z, nx, ny, nz, mirrored, i = -1) => {
    const s = toScreen(x, y, z); if (!s) return -Infinity;
    const [px, py] = s; let inside = false, best = Infinity;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [ax, ay] = poly[j], [bx, by] = poly[i];
      if ((ay > py) !== (by > py) && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) inside = !inside;
      const ex = bx - ax, ey = by - ay, L2 = ex * ex + ey * ey; let t = L2 ? ((px - ax) * ex + (py - ay) * ey) / L2 : 0; t = Math.max(0, Math.min(1, t));
      const d = (px - ax - ex * t) ** 2 + (py - ay - ey * t) ** 2; if (d < best) best = d;
    }
    const mm = Math.sqrt(best) * worldPerPx(s[2]) * 1000 * (inside ? 1 : -1);
    if (mm <= -MAXD) return -Infinity;
    return seen(x, y, z, nx, ny, nz, 0.0015, i) ? mm : -Infinity;
  };
}
function lassoFill() {
  if (!lasso?.closed || lasso.pts.length < 3) return;
  readDepth();
  const ops = shapeOp(area, lassoField(lasso.pts.map((p) => [...p])), null);
  ops[0].hit = { poly: lasso.pts.map((p) => [...p]) }; fixesFor(ops[0]); for (const op of ops) map.push(op);
  lasso = null; $('#lassoRow').hidden = true; changed(); refresh();
}

function local(e) { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  if (!map || e.button !== 0 || dragOn) return;
  const [cx, cy] = local(e);
  if (tool === 'lasso') {
    if (lasso?.closed) { lassoFill(); return; }
    lasso ??= { pts: [], closed: false, free: false, down: true };
    const f = lasso.pts[0];
    if (f && lasso.pts.length > 2 && Math.hypot(f[0] - cx, f[1] - cy) < 9) { lasso.closed = true; $('#lassoRow').hidden = false; draw(); return; }
    lasso.pts.push([cx, cy]); lasso.down = true; lasso.downAt = [cx, cy]; draw(); return;
  }
  const p = pick(cx, cy); if (!p) return;
  if (tool === 'fill') {
    const v = map.nearest(p.x, p.y, p.z); if (v < 0) return;
    const add = (v0, L, own) => { const region = map.region(v0), op = { type: 'fill', region, from: map.sh[v0], label: L }; if (own) fixesFor(op); map.push(op); };
    const vm = mirrorOn() ? map.nearest(-p.x, p.y, p.z) : -1;
    const fromM = vm >= 0 ? map.sh[vm] : -1, regionHasM = vm >= 0 && map.region(v).includes(vm);
    add(v, area, true);
    if (vm >= 0 && !regionHasM && map.sh[vm] === fromM && fromM !== mirrorLabel(area)) add(vm, mirrorLabel(area));
    changed(); refresh(); return;
  }
  if (tool === 'line') {
    if (!lineStart) { lineStart = { p, sx: cx, sy: cy }; draw(); return; }
    // the line: the straight screen line between the clicks, the circle's width (as drawn at its start)
    const path = [[lineStart.sx, lineStart.sy], [cx, cy]], rpx = circlePx(lineStart.p);
    lineStart = null;
    { readDepth(); const ops = shapeOp(area, screenField(path, rpx), null); ops[0].hit = { path, rpx }; fixesFor(ops[0]); for (const op of ops) map.push(op); changed(); refresh(); }
    draw(); return;
  }
  // brush / eraser
  readDepth();
  strokeBegin(tool === 'erase' ? -1 : area, p, cx, cy);
});
canvas.addEventListener('pointermove', (e) => {
  hover = local(e);
  if (stroke) { const last = stroke.pts[stroke.pts.length - 1]; if (Math.hypot(hover[0] - last[0], hover[1] - last[1]) > 1.5) { stroke.pts.push([...hover]); strokeSegment(last, hover); } }
  if (lasso?.down && !lasso.closed && lasso.downAt && Math.hypot(hover[0] - lasso.downAt[0], hover[1] - lasso.downAt[1]) > 6) { lasso.free = true; const l = lasso.pts[lasso.pts.length - 1]; if (Math.hypot(hover[0] - l[0], hover[1] - l[1]) > 4) lasso.pts.push([...hover]); }
  draw();
});
canvas.addEventListener('pointerup', () => {
  if (stroke) { map.restore(stroke.snap); fixesFor(stroke.ops[0]); for (const op of stroke.ops) map.push(op); stroke = null; changed(); refresh(); }
  if (lasso?.down) { lasso.down = false; if (lasso.free && lasso.pts.length > 2) { lasso.closed = true; $('#lassoRow').hidden = false; } lasso.free = false; draw(); }
});
canvas.addEventListener('dblclick', () => { if (lasso && !lasso.closed && lasso.pts.length > 2) { lasso.closed = true; $('#lassoRow').hidden = false; draw(); } });
canvas.addEventListener('pointerleave', () => { hover = null; draw(); });

addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
  if (e.key === 'Escape') { lineStart = null; lasso = null; $('#lassoRow').hidden = true; draw(); }
  if (e.key === 'Enter' && lasso?.closed) lassoFill();
});
function undo() { if (map?.undo()) { changed(); refresh(); } }
function redo() { if (map?.redo()) { changed(); refresh(); } }
$('#undo').onclick = undo; $('#redo').onclick = redo;
$('#lassoFill').onclick = lassoFill; $('#lassoCancel').onclick = () => { lasso = null; $('#lassoRow').hidden = true; draw(); };
$('#tools').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; tool = b.dataset.tool; for (const x of $('#tools').children) x.classList.toggle('on', x === b); lineStart = null; if (tool !== 'lasso') { lasso = null; $('#lassoRow').hidden = true; } if (dragOn) setDrag(false); draw(); };
$('#width').oninput = () => { showWidth(); draw(); }; showWidth();
// (user 1 Dec) brush size in steps: the - / + buttons and keys
const stepWidth = (d) => { const w = $('#width'); w.value = String(Math.max(0, Math.min(1000, +w.value + d * 50))); showWidth(); draw(); };
$('#wMinus').onclick = () => stepWidth(-1); $('#wPlus').onclick = () => stepWidth(1);
addEventListener('keydown', (e) => { if (e.target.closest?.('input[type=text], input[type=color], textarea, select')) return; if (e.key === '+' || e.key === '=') { e.preventDefault(); stepWidth(1); } if (e.key === '-' || e.key === '_') { e.preventDefault(); stepWidth(-1); } });
// (user 1 Dec) Drag: on = left-drag MOVES the model on the screen (or turns it, with "Turn"); right-drag turns in any mode;
// nothing is painted while it is on. Off = painting with the tool.
let dragOn = false, dragTurn = false;
function setDrag(on) {
  dragOn = on; const b = $('#drag'); b.classList.toggle('on', on); b.textContent = on ? 'Drag: ON (moving the view, no painting)' : 'Drag: OFF (painting)';
  $('#dragRow').hidden = !on;
  controls.mouseButtons = { LEFT: on ? (dragTurn ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN) : null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
  $('#dragMove').classList.toggle('on', !dragTurn); $('#dragTurn').classList.toggle('on', dragTurn);
  canvas.style.cursor = on ? (dragTurn ? 'grab' : 'move') : 'crosshair'; stroke = null; lineStart = null; draw();
}
$('#dragMove').onclick = () => { dragTurn = false; setDrag(true); };
$('#dragTurn').onclick = () => { dragTurn = true; setDrag(true); };
$('#resetView').onclick = () => setView('front');
// arrow keys: move the model in steps (a tenth of the view), any mode
addEventListener('keydown', (e) => {
  if (!geo || e.target.closest?.('input[type=text], textarea, select')) return;
  const d = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return;
  e.preventDefault();
  const dist = camera.position.distanceTo(controls.target), step = dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 0.2;
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
  const mv = right.multiplyScalar(d[0] * step).add(up.multiplyScalar(d[1] * step));
  camera.position.add(mv); controls.target.add(mv); controls.update(); depthDirty = true; draw();
});
$('#drag').onclick = () => setDrag(!dragOn);
$('#edges').onchange = () => { colours(); draw(); };
$('#views').onclick = (e) => { const v = e.target.dataset.view; if (v) setView(v); };
function setView(v) {
  const s = geo.boundingSphere, c = s.center, d = s.radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.05;
  const dir = { front: [0, 0, 1], back: [0, 0, -1], left: [1, 0, 0], right: [-1, 0, 0], top: [0, 1, 0.0001] }[v];
  controls.target.copy(c); camera.position.set(c.x + dir[0] * d, c.y + dir[1] * d, c.z + dir[2] * d); camera.up.set(0, 1, 0); camera.lookAt(c); controls.update();
}

// ---------- areas list
let flashT = 0;
function flashArea(L) { material.uniforms.hi.value = L; draw(); clearTimeout(flashT); flashT = setTimeout(() => { material.uniforms.hi.value = -1; draw(); }, 1500); }
function areasUI() {
  const box = $('#areas'); box.innerHTML = '';
  const items = [[0, '']].concat(map.keys.map((k, i) => [i + 1, k])).filter(([, k]) => k !== 'lip');
  for (const [L, k] of items) {
    const b = document.createElement('button'); b.className = 'area' + (L === area ? ' on' : '');
    const sw = showsPrint(k) ? 'repeating-linear-gradient(45deg,#888 0 3px,#bbb 3px 6px)' : kitColourFor(k, [tile?.design?.main ?? '#ffffff', tile?.design?.secondary ?? '#222222', tile?.design?.accent ?? '#888888']);
    b.innerHTML = `<i style="background:${sw}"></i>${nameOf(k)}<small>${k ? (showsPrint(k) ? 'print' : '') : 'the print'}</small>`;
    b.onclick = () => { area = L; areasUI(); flashArea(L); }; box.appendChild(b);
  }
  const add = $('#addArea'); add.innerHTML = '';
  for (const [k, nm] of AREA_NAMES) if (k && !map.keys.includes(k)) add.add(new Option(nm, k));
  $('#addBtn').disabled = map.keys.filter((k) => k).length >= 8;
  $('#addBtn').title = $('#addBtn').disabled ? 'A model can have at most 8 areas besides the body' : 'Add this area to the model';
}
$('#addColour').onclick = () => {
  if (!map) return;
  const k = 'plain:' + $('#pickColour').value.toLowerCase();
  if (!map.keys.includes(k) && map.keys.length >= 8) { status('A model can have at most 8 areas besides the body: paint with a colour you already added, or erase one.', true); return; }
  area = map.keyIndex(k); areasUI(); colours(); draw();
};
$('#addBtn').onclick = () => { const k = $('#addArea').value; if (!k || map.keys.length >= 8) return; area = map.keyIndex(k); areasUI(); colours(); draw(); };


// ---------- tiles, models, saved maps
const status = (t, bad = false) => { $('#status').textContent = t; $('#status').classList.toggle('bad', bad); };
const changed = () => { dirty = true; status('Not saved yet.'); clearTimeout(changed.t); changed.t = setTimeout(() => siteAfterStroke(), 400); };
let saved = {}; // key -> file
const keyOfTile = () => `${model}|${tile?.name ?? ''}`;
async function api(path, init = {}) {
  const r = await fetch(`${ctx.api}${path}`, { ...init, headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(ctx.token ? { Authorization: `Bearer ${ctx.token}` } : {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.message || `The server said ${r.status}.`);
  return j.data ?? j;
}
async function loadSaved() { try { saved = (await api('/admin/model-maps')).maps ?? {}; } catch (e) { saved = {}; status(e.message, true); } }
function tilesWith(m) { return ctx.tiles.filter((t) => t.models.includes(m)); }
function fillSports() {
  const sports = [...new Map(ctx.tiles.filter((t) => t.models.length).map((t) => [t.sport, t.sportName])).entries()];
  $('#sport').innerHTML = sports.map(([id, nm]) => `<option value="${id}">${nm}</option>`).join('');
}
function fillTiles() {
  const list = ctx.tiles.filter((t) => t.sport === $('#sport').value && t.models.length);
  $('#tile').innerHTML = list.map((t, i) => `<option value="${ctx.tiles.indexOf(t)}">${t.name}${t.models.some((m) => saved[`${m}|${t.name}`]) ? '  (map saved)' : ''}</option>`).join('');
}
function fillModels() {
  tile = ctx.tiles[+$('#tile').value];
  $('#model').innerHTML = (tile?.models ?? []).map((m) => `<option>${m}</option>`).join('');
}
async function pickModel() {
  if (dirty && !confirm('This map is not saved. Leave it?')) return false;
  tile = ctx.tiles[+$('#tile').value]; model = $('#model').value; sport = $('#sport').value;
  if (!model) return;
  $('#busy').hidden = false;
  try {
    const D = await loadModelData(model);
    M = decodeModel(D);
    let start = M.own, file = saved[keyOfTile()];
    if (file) { const j = await fetch(`${mapsBase()}${encodeURI(file)}`, { cache: 'no-cache' }).then((r) => r.json()).catch(() => null); if (j && j.count === M.n) start = j; }
    map = new AreaMap(M, start); area = 0; dirty = false;
    buildMesh(); setView('front'); areasUI(); colours(); loadSite();
    status(file ? 'Showing the saved map of this tile.' : "Showing the model's own Tripo areas (no map saved for this tile).");
    const others = ctx.tiles.filter((t) => t.name === tile.name && t.models.includes(model) && t.sport !== tile.sport).map((t) => t.sportName);
    $('#share').textContent = others.length ? `The map is kept per model and tile name, so it also shows on "${tile.name}" in: ${others.join(', ')}.` : '';
  } catch (e) { status(e.message, true); }
  $('#busy').hidden = true;
  return true;
}
// ---------- the site look: this tile's design in a hidden real viewer (no map); its built model's print places and inside
// marks per triangle corner (its MODEL-PAINTER geometry line) and its print picture, so the preview shows what the site shows.
const BOTTOMS = new Set(['shorts', 'pants', 'skirt', 'socks', 'leggings']);
const siteGeo = {}; let siteReq = 0;
async function loadSite() {
  const my = ++siteReq; siteData = null; colours(); draw();
  if (!tile || !model || BOTTOMS.has(RECIPE_MODELS[model]?.part)) return;
  const f = $('#siteFrame');
  try {
    if (!f.contentWindow?.viewer) await new Promise((res) => { f.onload = res; f.src = `${VIEWER}index.html?host=modelpainter-site&still&v=${encodeURIComponent(ctx.viewerVersion ?? '')}`; });
    const w = f.contentWindow;
    for (let i = 0; i < 900 && !w.document?.body?.classList.contains('ready'); i++) await new Promise((r) => setTimeout(r, 100));
    w.__modelPainterPreview = { model: '-', data: {} };
    w.__mpGeoSink = (name, g) => { if (g.index) siteGeo[name] = { uv: g.getAttribute('uv').array.slice(), pos: g.getAttribute('position').array.slice(), idx: g.index.array.slice(), inner: g.getAttribute('inner')?.array.slice() ?? null }; };
    await w.viewer.setDesign({ ...tile.design, layers: tile.design?.layers ?? [] });
    if (my !== siteReq) return;
    const G = siteGeo[model];
    if (!G) { status('Site look: this model’s print could not be read; the areas show in the tile’s colours.'); return; }
    const uv = new Float32Array(M.T * 6), inner = new Float32Array(M.T * 3);
    if (G.idx.length === M.T * 3) for (let c = 0; c < M.T * 3; c++) { const v = G.idx[c]; uv[c * 2] = G.uv[v * 2]; uv[c * 2 + 1] = G.uv[v * 2 + 1]; inner[c] = G.inner ? G.inner[v] : 0; }
    else {
      // (1 Dec: the viewer cut or reordered this model (a neck cut, an inside group): each corner takes the print place of the
      //  viewer's point at the same place)
      const key = (x, y, z) => `${Math.round(x * 2e4)},${Math.round(y * 2e4)},${Math.round(z * 2e4)}`, at = new Map(), gp = G.pos;
      for (let v = 0; v < gp.length / 3; v++) { const k = key(gp[v * 3], gp[v * 3 + 1], gp[v * 3 + 2]); if (!at.has(k)) at.set(k, v); }
      let miss = 0;
      for (let c = 0; c < M.T * 3; c++) { const i = M.idx[c], v = at.get(key(M.pos[i * 3], M.pos[i * 3 + 1], M.pos[i * 3 + 2])); if (v === undefined) { miss++; continue; } uv[c * 2] = G.uv[v * 2]; uv[c * 2 + 1] = G.uv[v * 2 + 1]; inner[c] = G.inner ? G.inner[v] : 0; }
      if (miss > M.T * 1.5) { status('Site look: this model’s print could not be read; the areas show in the tile’s colours.'); return; }
    }
    const img = new Image(); img.src = w.viewer.textureDataUrl(); await img.decode();
    if (my !== siteReq) return;
    const tex = new THREE.Texture(img); tex.colorSpace = THREE.NoColorSpace; tex.needsUpdate = true;
    siteData = { uv, inner, tex }; writeCorners(); colours(); draw();
  } catch (e) { console.warn('site look', e); }
}
const mapsBase = () => new URL(params.get('maps') ?? '../model-maps/', location.href).href;
function loadModelData(name) {
  if (window.TRIPO_MESHES?.[name]) return Promise.resolve(window.TRIPO_MESHES[name]);
  return new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = `${VIEWER}tripo-${name}.js?v=${encodeURIComponent(ctx.viewerVersion ?? '')}`;
    s.onload = () => (window.TRIPO_MESHES?.[name] ? res(window.TRIPO_MESHES[name]) : rej(new Error(`The model ${name} did not load.`)));
    s.onerror = () => rej(new Error(`The model ${name} did not load.`)); document.head.appendChild(s);
  });
}
$('#sport').onchange = async () => { fillTiles(); fillModels(); await pickModel(); };
$('#tile').onchange = async () => { fillModels(); await pickModel(); };
$('#model').onchange = pickModel;

function mapData() {
  const o = map.output();
  return { model, count: M.n, partKeys: o.partKeys, piece: o.piece, pieceTri: o.pieceTri, triPart: o.triPart, ...(o.flipTri ? { flipTri: o.flipTri } : {}), ...(o.uninner ? { uninner: o.uninner } : {}), areas: Object.fromEntries(o.partKeys.map((k) => [k, nameOf(k)])) };
}
$('#save').onclick = async () => {
  if (!map) return;
  status('Saving…');
  try { await api('/admin/model-maps', { method: 'PUT', body: JSON.stringify({ model, tile: tile.name, sport: tile.sport, data: mapData() }) }); dirty = false; await loadSaved(); const i = $('#tile').value; fillTiles(); $('#tile').value = i; status(`Saved for "${tile.name}". The live viewer uses it for designs from this tile.`); }
  catch (e) { status(e.message, true); }
};
$('#remove').onclick = async () => {
  if (!saved[keyOfTile()]) { status('This tile has no saved map.'); return; }
  if (!confirm(`Remove the saved map of "${tile.name}"? It goes back to the Tripo areas.`)) return;
  try { await api('/admin/model-maps', { method: 'DELETE', body: JSON.stringify({ model, tile: tile.name }) }); await loadSaved(); dirty = false; await pickModel(); status('Removed: this tile shows the Tripo areas again.'); } catch (e) { status(e.message, true); }
};
$('#reset').onclick = () => { if (!map || !confirm("Start again from the model's own Tripo areas? (Nothing is saved until you press Save.)")) return; map.resetTo(M.own); area = 0; areasUI(); changed(); refresh(); };
$('#copy').onclick = () => {
  if (!saved[keyOfTile()]) { status('Save this map first, then copy it.', true); return; }
  const names = [...new Set(tilesWith(model).map((t) => t.name))].filter((nm) => nm !== tile.name);
  $('#copyList').innerHTML = names.length ? names.map((nm) => `<label class="check"><input type="checkbox" value="${nm.replace(/"/g, '&quot;')}"> ${nm}${saved[`${model}|${nm}`] ? ' <small>(replaces its map)</small>' : ''}</label>`).join('') : '<p>No other tile uses this model.</p>';
  $('#copyDlg').showModal();
};
$('#copyGo').onclick = async () => {
  const to = [...$('#copyList').querySelectorAll('input:checked')].map((x) => x.value); if (!to.length) return;
  try { await api('/admin/model-maps/copy', { method: 'POST', body: JSON.stringify({ model, tile: tile.name, to }) }); await loadSaved(); status(`Copied to: ${to.join(', ')}.`); } catch (e) { status(e.message, true); }
};

// ---------- the real viewer, with this map (not saved), the tile's own design
$('#real').onclick = () => {
  if (!map) return;
  const f = $('#realFrame'); $('#realBox').hidden = false;
  const send = () => { const w = f.contentWindow; w.__modelPainterPreview = { model, data: { ...mapData(), id: `preview${Date.now()}` } }; w.viewer?.setDesign(tile.design); };
  f.onload = () => { const w = f.contentWindow; w.__modelPainterPreview = { model, data: { ...mapData(), id: 'preview' } }; };
  if (!f.src) { f.src = `${VIEWER}index.html?host=modelpainter&still&v=${encodeURIComponent(ctx.viewerVersion ?? '')}`; addEventListener('message', (e) => { try { const m = JSON.parse(e.data); if (m.host === 'modelpainter' && m.type === 'ready') send(); } catch { /* not ours */ } }); }
  else send();
};
// (user 1 Dec) "Show site view": the real viewer docked small beside the painting; after each stroke it gets the map;
// its view follows the painter's turn (the nearest of Front / Back / Left / Right: the viewer has those views only).
let siteOn = false, siteViewNow = '', siteT = 0;
function siteSync() {
  if (!siteOn || !map) return;
  clearTimeout(siteT); siteT = setTimeout(() => {
    const w = $('#realFrame').contentWindow; if (!w?.viewer) return;
    const d = new THREE.Vector3().subVectors(camera.position, controls.target).normalize();
    const v = Math.abs(d.x) > Math.abs(d.z) ? (d.x > 0 ? 'Left' : 'Right') : (d.z > 0 ? 'Front' : 'Back');
    if (v !== siteViewNow) { siteViewNow = v; w.viewer.setView(v); }
  }, 300);
}
$('#siteView').onclick = () => {
  siteOn = !siteOn; $('#siteView').textContent = `Show site view: ${siteOn ? 'ON' : 'OFF'}`; $('#siteView').classList.toggle('on', siteOn);
  $('#realBox').classList.toggle('docked', siteOn);
  if (siteOn) { siteViewNow = ''; $('#real').onclick(); setTimeout(siteSync, 1500); } else $('#realClose').onclick();
};
controls.addEventListener('change', siteSync);
const siteAfterStroke = () => { if (siteOn) { const w = $('#realFrame').contentWindow; if (w?.viewer) { w.__modelPainterPreview = { model, data: { ...mapData(), id: `preview${Date.now()}` } }; w.viewer.setDesign(tile.design).then(() => { siteViewNow = ''; siteSync(); }); } } };
$('#realBox').onclick = (e) => { const v = e.target.dataset.rv; if (v) $('#realFrame').contentWindow.viewer?.setView(v); };
$('#realClose').onclick = () => { if (siteOn) { siteOn = false; $('#siteView').textContent = 'Show site view: OFF'; $('#siteView').classList.remove('on'); $('#realBox').classList.remove('docked'); } $('#realBox').hidden = true; const f = $('#realFrame'); f.removeAttribute('src'); f.src = ''; f.removeAttribute('src'); };
addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

// ---------- start: the admin page sends the tiles and the sign-in
async function start(c) {
  ctx = c;
  for (const t of ctx.tiles) t.models = modelsOfTile(t);
  await loadSaved(); fillSports(); fillTiles(); fillModels(); size(); await pickModel();
}
addEventListener('message', (e) => { if (e.origin !== location.origin) return; let m = e.data; if (typeof m === 'string') { try { m = JSON.parse(m); } catch { return; } } if (m?.type === 'modelpainter-init' && !ctx) start(m); });
if (window.parent !== window) window.parent.postMessage(JSON.stringify({ type: 'modelpainter-hello' }), location.origin);
window.__painter = { get target() { return controls.target.toArray().map((v) => v.toFixed(4)).join(','); }, get dist() { return +camera.position.distanceTo(controls.target).toFixed(3); }, get dragOn() { return dragOn; }, get map() { return map; }, setView, get M() { return M; }, refresh, pick, readDepth, toScreen, get model() { return model; }, get siteReady() { return !!siteData; }, get flips() { return flipNow.size; }, get camera() { return camera; } };
size();
