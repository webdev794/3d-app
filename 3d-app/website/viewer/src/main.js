import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import gsap from 'gsap';
import { buildGarment, buildCollar, buildDrawstring, SPECS } from './garment.js';
import { buildLabel, paintLabel, mainColour, buildNeckPrint, placeNeckPrint } from './label.js';
import { KitPainter, knitNormalMap } from './texture.js';
import { createStudio } from './studio.js';
import { qualityTier, TIERS, stadiumEnvironment, dressFabric, fabricInk, hdrBackdrop } from './render-quality.js';
import { buildSocks } from './socks.js';
import { buildBballShorts } from './bballshorts.js';
import { bballTrimLight } from './bballprint.js';
import { buildTrackPants } from './trackpants.js';
import { buildSkirt } from './skirt.js';
import { SKIRT_LIGHT } from './skirtprint.js';
import { buildCap } from './cap.js';
import { buildBucketHat } from './bucket.js';
import { buildBeanie } from './beanie.js';
import { buildMannequin, mannequinMaterial, buildStand } from './mannequin.js';
import { hqWanted, loadHQ, hqJersey } from './hq.js';
import { loadTripo, modelsSettled, tripoReady, tripoGarment, tripoNeckOutline, bballRoundOutline, BAND_SWATCH } from './tripomesh.js';
import { RECIPE_MODELS } from './recipemodels.js';
import { modelCollarOf, modelCollarV, buildModelCollar } from './modelcollars.js';
import { FB_JERSEY, FB_SPEC, FB_SWATCH, FB_CUFF_STRIPE, isFbJersey, buildModelFoldCollar, buildModelWing } from './fbjersey.js';
import { useDressShape, dressModel } from './netballdress.js';
import { createBoard } from './board.js';
import { processImage } from './imagetools.js';
import { zoneAt, partAt, useRaglanJersey, useModelHem, useModelTop, useModelPanels } from './zones.js';
import { piecePartAt, pieceTintW, pieceAreas } from './piecepaint.js';
import { colourFor } from './colourpick.js';
import { useAreaMaps, areaMapTag } from './modelpainter-hook.js'; // MODEL-PAINTER
import { buildWingCollar, paintWingCollar } from './wingcollar.js';
import { neckShape, neckCut, rugbyCollar, roundBack } from './necks.js';
import { collarSpec, fitSpec, collarColours, paintCollarBand, buildCollarParts, buttonGeometry } from './rugbycollars.js';
import { buildHoodCords, ribNormalMap, tubeAlong } from './hoodie.js';
import { buildSnaps, varsityRibMap, quiltMap, finishMap, varsityColour } from './varsity.js';
import { readLayout, findPanels, confirmPanels, hemFold, joinLines, drawPockets, ROLE_NAMES } from './layout.js';
import { regionsFor, warpLayout, panelColour, panelSides, DRAWN, drawingSides, orderDrawing, lineColour, eraseOutline, drawnCut, drawnSleeves, sleevedShape, unprojectPhoto, drawingGrow, modelFlatOf } from './layout-warp.js';
import { varsityLayout } from './varsitylayout.js'; /* FIXER19-VL */
import { fitLayout, fitRestore, FIT_MODELS } from './fitlayout.js'; /* FIXER21-FIT */
import { createBackgroundChooser } from './backgrounds.js';
import { blobDataUrl, recordTurnVideo } from './video.js';

const params = new URLSearchParams(location.search);
const mobile = /Android|iPhone|iPad/i.test(navigator.userAgent) || params.has('mobile');
const CENTER = new THREE.Vector3(0, 0.37, 0);
const HOME = { radius: 2.05, theta: -.15, phi: Math.PI * 0.47 };

// Messages to Flutter: its JavaScript channel in the mobile WebView, or the
// parent page when the viewer runs in an iframe (Flutter web).
const HOST = params.get('host');
const post = (msg) => {
  const text = JSON.stringify({ ...msg, host: HOST });
  if (window.Viewer) window.Viewer.postMessage(text);
  else if (window.parent !== window) window.parent.postMessage(text, '*');
};

const DEFAULT_DESIGN = {
  garment: 'jersey',
  main: '#0b1016',
  secondary: '#00c2cc',
  accent: '#36e3ee',
  pattern: 'Chevron',
  logoText: '3DEEZI',
  number: '23',
  patternImage: null,
  patternColor: '#0b6f78',
  patternBody: 0.06,
  layers: [],
  zones: {},
  gradient: null,
};

// ---------- renderer, scene, camera
let canvas = document.getElementById('stage');
// (LIVEFIX L1 2026-11-12: a browser can switch 3D off for a page, as Edge does after the computer ran low on memory: "Web
// page caused context loss and was blocked". The host is told plainly (its own words: retrying in the same browser does
// not help); if the 3D comes back, the viewer starts again. Not when the page itself gives its graphics back: pagehide.)
const webglOff = (why) => post({ type: 'error', command: 'webgl', message: String(why || '3D switched off') });
// (CTXFIX 2026-11-13: the viewer gets over a lost 3D by itself. If the 3D cannot start, one more try with the lightest
// settings before the host hears of it. A lost 3D is kept quiet for 4 seconds: the browser usually gives it back, and
// then the kit is drawn again in place (restoreGraphics); only a 3D that stays away is told to the host.)
let renderer, lightStart = false;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true }); }
catch (first) {
  try {
    // (On a new canvas: the first may already hold a 3D made without these settings, by three.js's own second look.)
    const fresh = canvas.cloneNode(false);
    canvas.replaceWith(fresh);
    canvas = fresh;
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'default', failIfMajorPerformanceCaveat: false });
    lightStart = true;
  } catch (error) { webglOff(error?.message || first?.message); throw error; }
}
let lostTimer = 0, lostTold = false;
// The startup garment is only an internal warm-up. Keep it off-screen until the host's tile design and model are drawn.
canvas.style.visibility = 'hidden';
let hostDesignShown = false;
const startAgain = () => { post({ type: 'webglRestored' }); setTimeout(() => location.reload(), 50); };
canvas.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  if (released) return;
  clearTimeout(lostTimer);
  lostTimer = setTimeout(() => { lostTold = true; webglOff('WebGL context lost'); }, 4000);
});
canvas.addEventListener('webglcontextrestored', () => {
  if (released) return;
  clearTimeout(lostTimer);
  // (The host was already told: it shows its message, so the viewer starts again as before.)
  if (lostTold) return startAgain();
  try { restoreGraphics(); } catch { startAgain(); }
});
// (At most 2 screen pixels per pixel, was 2.5 on computers: a quarter less graphics memory in every buffer.)
renderer.setPixelRatio(lightStart ? 1 : Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.02;
renderer.outputColorSpace = THREE.SRGBColorSpace;
// The render tier (render-quality.js): 'high' on computers, 'low' on phones and the apps, 'flat' = as before
// (?quality=flat, for checks). Q: the tier's settings, null when flat.
const QUALITY = qualityTier(params, renderer);
const Q = TIERS[QUALITY] ?? null;
document.body.dataset.quality = QUALITY;
// The tiers: Khronos PBR Neutral tone mapping, which keeps the print's colours true (ACES shifts and pales them); its
// exposure set so a print's lit front matches the design's colours.
if (Q) { renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.4; } // (LT2 2026-11-02: 1.3 -> 1.4, the kit's own level back after the calmer haze and rims.)
// The 3D look (2026-10-23). '2' = step 2 on top of the tiers: folds and drape, the display mannequin, fuller trims,
// the studio softbox. '1' = the tiers exactly as before step 2. The website sends ?look=2 only for a device that asked
// for the preview (?look=2 on any page, until ?look=1); the apps never send it. When the client approves, LOOK_DEFAULT
// becomes '2' and everyone gets step 2 (the one-line switch; then the next VIEWER_VERSION).
// 2026-10-26: the user approved the new look for everyone; ?look=1 = the old look.
const LOOK_DEFAULT = '2';
const LOOK2 = !!Q && (params.get('look') ?? LOOK_DEFAULT) === '2';
document.body.dataset.look = LOOK2 ? '2' : '1';
// The "High quality" jersey (hq.js), a professional garment model, only with ?hq=1 for now (the jersey alone).
const HQ = hqWanted(params);

const scene = new THREE.Scene();
scene.background = backdrop();
// Shared website/app control. Because it changes the Three scene itself, every
// existing capture, mockup and 3D download automatically uses the chosen background.
const backgroundChooser = createBackgroundChooser(scene, scene.background, (background) => post({ type: 'background', background }));
const pmrem = new THREE.PMREMGenerator(renderer);
// The tiers: the stadium's own light (floodlights, a warm key, cool rims) in every reflection and sheen.
const environmentLight = () => pmrem.fromScene(Q ? stadiumEnvironment({ softbox: LOOK2 }) : new RoomEnvironment(), Q ? 0.03 : 0.04);
let environmentTarget = environmentLight();
scene.environment = environmentTarget.texture;
/**
 * After the browser gave the 3D back (CTXFIX 2026-11-13): three.js sends every geometry, picture and material to the
 * graphics card again by itself as the next frame is drawn; only what was drawn on the card is gone for good: the
 * reflections' light (made again here) and the shadows (drawn again). The kit, its design and the camera stay.
 */
function restoreGraphics() {
  const old = environmentTarget;
  environmentTarget = environmentLight();
  scene.environment = environmentTarget.texture;
  old.dispose();
  renderer.shadowMap.needsUpdate = true;
  scene.traverse((o) => { for (const m of [o.material ?? []].flat()) m.needsUpdate = true; });
  // (The first frames after it are slow, everything being sent again: not taken for a slow graphics card, watchSpeed.)
  speed = [];
  speedFrom = performance.now() + 3000;
}
// (VW1 2026-11-03, client 363 item 4: less shine on the fabric; was 1.3 in the tiers.)
scene.environmentIntensity = Q ? 1.05 : 0.3;

// A photographic stadium plate supplies the distant architecture. The editable
// garment, stage, lighting, shadows and floor reflection are rendered in 3D.
const environmentReady = new Promise((resolve) => {
  new THREE.TextureLoader().load(window.STADIUM || '../showroom/studio-backdrop.webp', (texture) => {
    // (VW1 2026-11-03, client 363 item 1: the stadium crisp, not a heavy blur; only a hair of softening (about 1 px)
    // and a navy veil below, so it stays calm and subdued behind the kit. Was blur = width / 240, about 10 px.)
    const img = texture.image, blur = Math.max(0.6, img.width / 2400), pad = Math.ceil(blur * 3);
    const soft = document.createElement('canvas');
    soft.width = img.width; soft.height = img.height;
    const g = soft.getContext('2d');
    g.filter = `blur(${blur}px)`;
    g.drawImage(img, -pad, -pad, img.width + pad * 2, img.height + pad * 2);
    g.filter = 'none';
    g.fillStyle = 'rgba(4,12,24,.28)';
    g.fillRect(0, 0, img.width, img.height);
    texture.dispose();
    if (Q) {
      // The tiers: its floodlights brighter than white, so they bloom.
      texture = hdrBackdrop(soft, Q.backdropScale);
    } else {
      texture = new THREE.CanvasTexture(soft);
      texture.colorSpace = THREE.SRGBColorSpace;
    }
    backgroundChooser.setStudio(texture);
    coverBackground();
    resolve();
  }, undefined, () => resolve());
});

const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 30);

const { podium, ringMat, outerRing, pool, shadow, mirror, key: studioKey, fill: studioFill } = createStudio(scene, renderer, mobile, Q);
/**
 * The Rugby League shorts' ready-made model (user 2026-11-16, images 552 / 553): the GLB as it is (its own shape and
 * normals), lit as in Tripo's own view so its folds read on both sides: the key light more from the front (still from
 * the upper left, so the folds keep their shade) and a little more fill from the right. Every other kit keeps the
 * stage's light exactly as it is (put back as soon as another garment is shown). Only on the render tiers (Q).
 */
const STAGE_LIGHT = { key: studioKey.intensity, keyAt: studioKey.position.clone(), fill: studioFill.intensity };
let evenLit = false;
function evenLight(on) {
  on = on && !!Q;
  if (on === evenLit) return;
  evenLit = on;
  studioKey.intensity = on ? 1.4 : STAGE_LIGHT.key;
  if (on) studioKey.position.set(-1.6, 2.2, 2.2); else studioKey.position.copy(STAGE_LIGHT.keyAt);
  studioFill.intensity = on ? 0.55 : STAGE_LIGHT.fill;
}
// Look 2, the showroom: the floodlights behind trace the kit's edges more strongly, and the kit sits in a deeper, wider
// soft contact shadow on the podium.
if (LOOK2) {
  scene.traverse((o) => { if (o.isDirectionalLight && o.position.z < 0) o.intensity *= 1.05; });
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d'), fade = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  fade.addColorStop(0, 'rgba(0,0,0,.9)'); fade.addColorStop(.55, 'rgba(0,0,0,.42)'); fade.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = fade; g.fillRect(0, 0, 128, 128);
  shadow.material.map.dispose();
  shadow.material.map = new THREE.CanvasTexture(c);
  shadow.geometry.dispose();
  shadow.geometry = new THREE.PlaneGeometry(.8, .52);
}

// ---------- garment
/** Relief of the sewing (stitches, seams, hem edges) per garment shape, made once; the last RELIEFS_KEPT kept. */
const reliefs = new Map();
// (L1 2026-11-12: each is a print-sized picture (about 19-32 MB in memory and more on the graphics card), and one was kept
// for every garment, neck and collar shown in a session, filling a modest PC's memory. A kit uses at most two.)
const RELIEFS_KEPT = 4;
/** Adds the sewing relief on top of the fabric weave (both are normal maps, blended in the shader). */
// (A collar style laid on the model (modelcollars.js, RUGBYJ): the GLSL that leaves the model's own collar pieces (and the
// cloth inside a V) undrawn, for the print and for the inside (needs vPiece, vMcPos).)
function mcDiscard(mcHide) {
  const v = mcHide.v;
  return `
	int mcKey = int( vPiece.z >= 0.0 ? vPiece.x + 0.5 : vPiece.y + 0.5 ) - 1;
	if ( int( vPiece.x + 0.5 ) - 1 == int( vPiece.y + 0.5 ) - 1 ) mcKey = int( vPiece.x + 0.5 ) - 1;
	if ( mcKey >= 0 && ( mcKey == ${mcHide.keys[0]} || mcKey == ${mcHide.keys[1]} ) ) discard;${v ? `
	if ( vMcPos.z > ${v.zc.toFixed(4)} && vMcPos.y > ${v.apexY.toFixed(4)} && vMcPos.y < ${v.topY.toFixed(4)} && abs( vMcPos.x ) < ( vMcPos.y - ${v.apexY.toFixed(4)} ) * ${v.slope.toFixed(4)} ) discard;` : ''}`;
}

function addRelief(target, painter) {
  // A garment cut like a drawing has its own (only the latest such is kept).
  // (The crew-neck jersey, FN6: its own, its neck sewn round.)
  // (The football jersey's model, ':raglan': its raglan seams.)
  const key = `${painter.cut ? `cut:${painter.cut}:` : ''}${painter.kind}${painter.raglan ? ':raglan' : ''}${painter.crewNeck ? ':crew' : ''}${painter.neckShape ? `:neck-${painter.neckShape}` : ''}${painter.rugbyCollar ? `:collar-${painter.rugbyCollar.id}` : ''}:${painter.canvas.width}${LOOK2 ? ':pucker' : ''}${painter.kind === 'netball-dress' && dressModel() ? ':model' : ''}${painter.model ? ':model' : ''}${painter.sockModel ? ':sockmodel' : ''}${painter.modelBand ? ':band' : ''}`;
  // (LIVEFIX L1 2026-11-12, ':model': the dress built on the Tripo model has the model's seams and none of the made
  // outline's bound edges in its relief (texture.js dressEdges, netballdress.js dressSeams); a made dress built first
  // (the model's file slow or failed) left its relief on the model's dress after.)
  if (painter.cut && !reliefs.has(key)) {
    for (const [k, old] of reliefs) if (k.startsWith('cut:')) { old.dispose(); reliefs.delete(k); }
  }
  if (!reliefs.has(key)) {
    // Look 2: the seams pucker a little more (texture.js), as sewn polyester does.
    const relief = new THREE.CanvasTexture(painter.reliefMap(LOOK2 ? { pucker: true } : undefined));
    relief.anisotropy = renderer.capabilities.getMaxAnisotropy();
    reliefs.set(key, relief);
  }
  const relief = reliefs.get(key);
  // The most recently used last; the oldest beyond RELIEFS_KEPT freed (never this kit's: the newest).
  reliefs.delete(key);
  reliefs.set(key, relief);
  for (const [k, old] of reliefs) {
    if (reliefs.size <= RELIEFS_KEPT) break;
    old.dispose();
    old.image.width = old.image.height = 0;
    reliefs.delete(k);
  }
  // The skirt's own light (skirtprint.js SKIRT_LIGHT: its black neutral and even, its panels clean), on the tiers.
  // (FN1 2026-10-30: the bucket hat too: its black neutral, as its pictures', not navy from the stage's cool light.)
  // (Not on the skirt's ready-made model (MODELQ8 2026-11-23): its light as every model's.)
  const skirtLight = ((painter.kind === 'skirt' && !painter.model?.pieces) || painter.kind === 'bucket-hat' || painter.kind === 'beanie') && !!Q;
  // (The netball dress: its own glow (emissive) shaded by the baked folds and body shading too, and half the edge light:
  // the user 2026-11-05, 443.)
  const dress = painter.kind === 'netball-dress';
  // (The basketball shorts: matte, so the edge light does not run along their fold ridges as shiny streaks: BSF.)
  // (And the Rugby League shorts' model (modelBand): its inner legs turn away from the stage, so the full edge light
  // ran down them as a pale glow at the crotch.)
  const bball = painter.kind === 'bballshorts' || !!painter.modelBand, matte = !!painter.model?.matte;
  // (A model with its parts per triangle (tripomesh.js partKey, MODELQ3 2026-11-16): each part's triangles in that part's
  // flat colour (paintPlains: target.userData.partTint), in this one material: no map, no baked shading, its glow (an
  // emissive print) in that colour too, as the separate plain materials before; those showed the cloth see-through on a
  // real graphics card (user 560).)
  const keyed = !!painter.model?.keys;
  if (keyed) target.userData.partTint ??= { value: Array.from({ length: PART_TINTS }, () => new THREE.Vector4(1, 1, 1, 1)) };
  // (A model split into the pieces between its own lines (tripomesh.js `piece`, MODELQ4 2026-11-17): each piece's cloth in
  // that piece's colour (its key's, partTint) wherever the print shows the Main colour there (so the marks and the pattern
  // stay on it), the two pieces' colours meeting on the model's own line: the point's distance from that line (mm),
  // interpolated across each triangle, one pixel antialiased. A piece with no colour of its own shows the print.)
  const pieced = keyed && !!painter.model?.pieces;
  if (pieced) target.userData.pieceMain ??= { value: new THREE.Color(1, 1, 1) }; /* FIXER22-NB */ if (pieced) { target.userData.b2Box ??= { value: new THREE.Vector4(2, 2, -1, -1) }; target.userData.b2Ink ??= { value: new THREE.Color(-9, -9, -9) }; }
  // (Its lips (partKeys 'lip': the seam tapes and band rings lying in the cloth, and any cloth triangle wound inward) are
  // printed on both faces, so a lip turned inward shows the print and its piece's colour, never the inside's plain colour as
  // a thin stray line along a band; every other triangle only on its outer face, the inside drawn under it as before.)
  const lipKey = pieced ? painter.model.keys.indexOf('lip') + 1 : 0;
  // (Its shadows still cast by the faces turned away from the light, as before: a two-sided print casting from both faces
  // shaded itself in fine stripes.)
  if (lipKey) Object.assign(target, { side: THREE.DoubleSide, shadowSide: THREE.BackSide });
  // (A model whose data asks for it (`insideCloth`, MODELQ5 2026-11-18: the Football jersey; the user: only cloth shows
  // through a sleeve's opening): every triangle's inside face drawn by this print too, in its colour and lit as cloth (at
  // least as the light coming in through the opening), never the dark inside material; no edge light on inside faces.)
  const insideCloth = !!lipKey && !!painter.model?.insideCloth;
  // (A model whose data asks for it (`partForward` { key, m }, FIXER5 2026-12-03, item 202: the polo's placket, with a body
  // triangle a hair above it in one spot): that part drawn m metres nearer along each view ray (depth only).)
  const partFwd = painter.model?.keys && painter.model?.partForward && Number.isFinite(+painter.model.partForward.key) && +painter.model.partForward.m > 0 ? { key: +painter.model.partForward.key, m: +painter.model.partForward.m } : null;
  // (A model with both print places by its sleeves' seams (tripomesh.js uvBody, RUGBYJ altUv): the body's fragments printed from
  // the body's place, the sleeves' from theirs: a straight seam under a design picture.)
  const altUv = pieced && (!!painter.model?.altUv || !!painter.model?.seamHalves); /* FIXER7-SH (7 Dec): data `seamHalves`, tripomesh.js: the same two print places at a front|back seam */
  // (FIXER7 2026-12-07, QATEST -575: data `inkSwap`: a pattern whose ink is a piece's own colour (Dots on the RU jersey's navy
  // back) printed there in the Main colour instead: print colours between the Main and the piece's colour mirrored, when
  // paintPlains switches it on (uniform pieceInk).)
  const inkSwap = pieced && !!painter.model?.inkSwap; if (inkSwap) target.userData.pieceInk ??= { value: 0 };
  // (A collar style laid on the model (modelcollars.js, RUGBYJ): the model's own collar pieces and the cloth inside a V not drawn.)
  const mcHide = pieced && painter.model?.collarHide ? painter.model.collarHide : null, mcV = mcHide?.v;
  // (An area drawn per pixel from the model's shape (data `slab`, RUGBYJ 2026-11-25, the polo's side panels: the model's big
  // side triangles could not carry a narrow area's two edges): |z - zmid| < hw below `top` and out from |x| > minX, in its
  // key's colour as a piece's (weight 2 all over, 1 where the print shows the Main), its edges one pixel antialiased.)
  // (AFJ 2026-12-04, item 214: `bodyOnly`: only on the body's own cloth (no piece there), never on a piece beside it (the
  // American football jersey's side panels, not its sleeves' undersides by the armpit).)
  // (AFJ 2026-12-04, item 177: `ring` (points of a closed line, the neck opening): the area is every pixel within `hw` of
  // that line, measured per pixel, so a neck band's lower edge is one even smooth line however coarse the triangles are.)
  // (NECKFIX 2026-12-04, item 222: `segs` (open lines, e.g. the varsity pocket welts): every pixel within `hw` of a line, with square
  // ends at its first and last point, measured per pixel: one clean band with clean ends however coarse the triangles are.)
  const slab = pieced && painter.model?.slab ? painter.model.slab : null;
  /* FIXER15-KN 10 Dec: the AF jersey's side panels (its `slab` with bodyOnly): the weave's map there from the panel's own place round the side (garment metres), not the print's place, which the model squeezes to about half its width there (horizontal streaks, QATEST af-1) */ const knSides = slab && slab.bodyOnly && slab.zmid != null && painter.frame?.span > 0 ? painter.frame.span : 0;
  /* FIXER12 9 Dec: the AF jersey's collar under a design picture: the picture on its lower front (a chest badge whole) */ const colPic = !!slab && painter.model?.keys?.[0] === 'collar'; if (colPic) target.userData.collarPic ??= { value: 0 };
  /* FIXER17 10 Dec: the same jersey's side panel under a design picture: per height the colour of both its seams when they agree, else the picture's body colour (no band of the picture on it) */ const panSeam = colPic && painter.model?.panelSeams?.n > 1 ? painter.model.panelSeams : null; if (panSeam) target.userData.panelFill ??= { value: new THREE.Color(1, 1, 1) };
  /* FIXER17b: the chest round its badge under a design picture from one smooth map (data picZone) */ const picZone = colPic && painter.model?.picZone?.nx > 1 && painter.model.picZone.L?.length === painter.model.picZone.nx * painter.model.picZone.ny * 2 ? painter.model.picZone : null;
  // (RUGBYJ 2026-12-04, item 224: a band round a closed line of its own (data `nring`: { key, ring, hw }: the AF jersey's
  // collar), per pixel within hw of that line, beside a `slab`.)
  const nring = pieced && painter.model?.nring ? painter.model.nring : null; /* FIXER29-AFC */ if (nring?.rest) target.userData.nrRest ??= { value: new THREE.Vector4(0, 0, 0, 0) };
  // (RUGBYJ 2026-12-04, item 216: a model's second line (tripomesh.js band2): its key's colour inside it, one pixel antialiased.)
  const band2 = pieced && painter.model?.band2 ? painter.model.band2 : 0; /* FIXER22-RG */ const band2L = band2 && painter.model?.band2L ? painter.model.band2L : 0;
  // (RUGBYJ 2026-12-04, item 221: its third, a pair of lines (tripomesh.js band3, the side stripe): drawn under the second.)
  const band3 = pieced && painter.model?.band3 ? painter.model.band3 : 0;
  // (FIXER5 2026-11-30 item 141: data `tintBlend`: a piece also takes its colour where the print is a blend of the Main and
  // the piece's own colour (a soft print edge), not only where it is the Main.)
  const tintBlend = pieced && !!painter.model?.tintBlend;
  // (AFJ 2026-12-07, data `ownEdge`, the rash guard: on a line between two pieces each side mixes in its own colour by its own weight.)
  const ownEdge = pieced && !!painter.model?.ownEdge;
  // (FIXER43 30 Dec, m-tsu2, TESTER17 485: a model whose sleeves are pieces of their own with cuff pieces (piecepaint.js
  // sleevePieces, the Training tee): its sleeve triangles sharing print places with the body (piecepaint.js markSleeveOverlap,
  // per point `pieceO`, made here all 0) drawn wholly in their sleeve's own plain colour, so the body there keeps its own look.)
  const sleeveO = pieced && !!painter.model?.ownSleeves && painter.model.keys.includes('area:leftSleeve') && painter.model.keys.includes('part:leftCuff') && !!painter.pieceGeometry?.getAttribute('position') ? ['area:leftSleeve', 'area:rightSleeve'].map((k) => painter.model.keys.indexOf(k)).map((k) => (k < 0 ? 999 : k)) : null;
  if (sleeveO && !painter.pieceGeometry.getAttribute('pieceO')) painter.pieceGeometry.setAttribute('pieceO', new THREE.BufferAttribute(new Float32Array(painter.pieceGeometry.getAttribute('position').count), 1));
  // (FIXER43 30 Dec, m-tsu5: its cuffs' triangles there too: a cuff that prints its sleeve's look (partTint weight 0) drawn in
  // that sleeve's own plain colour, a cuff with a colour of its own (weight 1) wholly in it; else the body's colour showed there
  // as streaks along the sleeve hems under the arms.)
  const cuffO = sleeveO ? ['part:leftCuff', 'part:rightCuff'].map((k) => painter.model.keys.indexOf(k)).map((k) => (k < 0 ? 999 : k)) : null;
  // (A model whose data asks for it (`narrowEdge`, RUGBYJ 2026-11-18: the rugby jersey's folded sleeve openings showed specks of
  // the edge light): the edge light only right at the outline, as the Football jersey's; RUGBYJ 2026-11-19, QATEST -365: still
  // pale dots along the openings' folded rims, so none at all on it.)
  const narrowEdge = !!painter.model?.narrowEdge;
  // (FIXER33-CORDEDGE 24 Dec: a model's drawcords (data `cords` asPiece: the cords' own cloth near their lines and the strips,
  // attribute cordCloth, cordPiece) take no edge light: on their steep sides and the flat strips seen edge-on it showed as a pale
  // blue-white rim and line, not one cord colour.)
  const cordEdge = !!painter.model?.cordCloth && !!Q;
  // (FIXER43-CORDFLAT 28 Dec: a model's drawcords marked flat (data cords.flat: the Puffer jacket) also take no weave or relief in
  // their light (normal_fragment_maps below): on its white cords under a design picture the quilted weave showed as grey-blue specks.)
  const cordFlat = cordEdge && !!painter.model?.cordFlat;
  // (A model's cloth wound inward (tripomesh.js innerOf: facings, the collar's inside, hems and cuffs turned up) drawn in the
  // inside's colour (uniform insidePlain, paintAll), never the print mirrored; a part's own colour kept; no edge light.)
  const innerPlain = !!painter.innerPlain;
  /* FIXER30-POI 22 Dec: a model whose data asks for it (`pieceOverInner`, the raglan long-sleeve's inner back collar): its inside marks only on the body's own cloth, never on a piece (its collar), so the inside's edge follows the piece's own line per pixel (it stepped along the triangles: pale or dark teeth under the collar) */ const poi = innerPlain && pieced && !!painter.model?.pieceOverInner, poiBody = poi ? ' && ( pieceSide >= 0.5 ? pieceA : pieceB ) < 0' : '';
  // (A model whose data asks for it (`backPlain`, RUGBYJ 2026-11-26, item 189: the sports bra's cup seen through the racerback
  // showed the chest mark and patches): its inside faces plain in the inside's colour too, never the print seen from behind.)
  const backPlain = innerPlain && !!painter.model?.backPlain;
  // (FIXER44 29 Dec, RU V-neck jersey: a model whose data lists pieces (`plainInKeys`: its back panel and lining) has their
  // inside (inside-marked cloth and the cloth's back faces) plain in the inside's colour too, never their own colour or the back's
  // print seen from inside (navy inside, the name and number mirrored). Only a model with the setting; others unchanged.)
  const plainIn = innerPlain && pieced && Array.isArray(painter.model?.plainInKeys) ? ((l) => (l.length ? l : null))(painter.model.plainInKeys.map((k) => (painter.model.keys ?? []).indexOf(k)).filter((i) => i >= 0)) : null;
  if (innerPlain) target.userData.insidePlain ??= { value: new THREE.Color(0.5, 0.5, 0.5) };
  /* FIXER15-IN 10 Dec: the same AF jersey: its inside cloth by the armholes, which the model's own inside marks miss, plain in the inside's colour too (any cloth but the collar and sleeves that faces in towards the body's middle): a yellow piece of a design picture showed there inside the neck (QATEST af-2) */ const ibIn = innerPlain && !!slab?.bodyOnly && slab.zmid != null;
  // (RUGBYJ 2026-12-02, item 168: a model printed from both halves across a straight cut (tripomesh.js uvHalf / halfSel, data
  // `halfCut`: the dress's strap tops): per pixel the back's place behind the cut (z < cut), the front's in front, one pixel
  // antialiased.)
  const halfCut = painter.halfCut && Number.isFinite(+painter.halfCut.cut) ? +painter.halfCut.cut : null;
  /* FIXER28-EC 18 Dec: a model's straight colour edges across its triangles (tripomesh.js edgeCut, the Lacrosse pinnie's side hems): per pixel the band's place where the line's distance is above 0 */ const edgeCut = halfCut == null && !!painter.edgeCut;
  /* FIXER17f: under a design picture the fold takes the other half's place (paintAll) */ if (Array.isArray(painter.sideFold)) target.userData.sfCross ??= { value: 0 };
  /* FIXER17c: the side seams' fold per pixel (u of the fold: front +x, front -x, back +x, back -x) */ const sideFold = !halfCut && Array.isArray(painter.sideFold) && painter.sideFold.length === 4 && painter.sideFold.every(Number.isFinite) ? painter.sideFold : null;
  /* FIXER17d: tights' hip gap under the wordmark (uv box u0 v0 u1 v1, stretch, blank uv, span) */ const hipGap = !halfCut && !sideFold && Array.isArray(painter.hipGap) && painter.hipGap.length === 8 && painter.hipGap.every(Number.isFinite) ? painter.hipGap : null; if (hipGap) target.userData.hgOff ??= { value: 0 }; /* FIXER21-FIT */
  target.customProgramCacheKey = () => (sleeveO ? '-po43c' : '') + (cordEdge ? '-ce33' : '') + (cordFlat ? '-cf43' : '') + (poi ? '-poi30' : '') + (edgeCut ? '-ec28' : '') + (knSides ? '-kn15' : '') + (ibIn ? '-ib15' : '') + (hipGap ? `-hg17-${hipGap.map((v) => (+v).toFixed(5)).join('_')}` : '') + (sideFold ? `-sf17-${sideFold.map((v) => v.toFixed(5)).join('_')}` : '') + (LOOK2 ? 'sewing-relief-2' : 'sewing-relief') + (skirtLight ? '-skirt' : '') + (Q ? '-edge' : '') + (dress ? '-dress' : '') + (bball ? '-bball' : '') + (matte ? '-matte' : '') + (keyed ? '-parts' : '') + (pieced ? `-pieces${lipKey}` : '') + (insideCloth ? '-insidecloth' : '') + (partFwd ? `-pf${partFwd.key}_${partFwd.m.toFixed(4)}` : '') + (narrowEdge ? '-narrowedge' : '') + (tintBlend ? '-tintblend' : '') + (ownEdge ? '-ownedge' : '') + (altUv ? '-altuv' : '') + (inkSwap ? '-inkswap' : '') + (backPlain ? '-backplain' : '') + (plainIn ? `-pin${plainIn.join('_')}` : '') + (innerPlain ? '-inner' : '') + (nring ? `-nring${JSON.stringify(nring)}` : '') + (slab ? `-slab${JSON.stringify(slab).replace(/[^0-9a-z.,-]/gi, '')}` : '') + (mcHide ? `-mc${mcHide.keys.join('_')}${mcV ? `v${mcV.apexY.toFixed(4)}_${mcV.slope.toFixed(4)}` : ''}` : '') + (halfCut != null ? `-hc${halfCut.toFixed(4)}` : '') + (band2 ? `-b2${band2}` : '') + (band3 ? `-b3${band3}` : '') + (panSeam ? '-ps17' : '') + (picZone ? '-pz17' : '');
  target.onBeforeCompile = (shader) => {
    if (innerPlain) {
      shader.uniforms.insidePlain = target.userData.insidePlain;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float inner;\nvarying float vInner;').replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvInner = inner;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vInner;\nuniform vec3 insidePlain;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n\tif ( ${poi ? '( ' : ''}vInner > 0.5${ibIn ? ' || ibInside > 0.5' : ''}${poi ? ' )' + poiBody : ''} ) totalEmissiveRadiance = vec3( 0.0 );`);
    }
    if (keyed) {
      shader.uniforms.partTint = target.userData.partTint;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float partKey;\nvarying float vPartKey;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvPartKey = partKey;');
      if (partFwd) shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>\n\tif ( abs( partKey - ${partFwd.key}.0 ) < 0.5 ) gl_Position = projectionMatrix * vec4( mvPosition.xyz - normalize( mvPosition.xyz ) * ${partFwd.m.toFixed(4)}, 1.0 );`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying float vPartKey;\nuniform vec4 partTint[ ${PART_TINTS} ];`)
        .replace('#include <color_fragment>', `#include <color_fragment>\n\tint partAt = int( vPartKey + 0.5 ) - 1;\n\tvec4 partOwn = partAt >= 0 ? partTint[ min( partAt, ${PART_TINTS - 1} ) ] : vec4( 0.0 );\n\tif ( partOwn.w > 0.5 ) diffuseColor.rgb = partOwn.rgb;`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n#ifdef USE_EMISSIVEMAP\n\tif ( partOwn.w > 0.5 ) totalEmissiveRadiance = emissive * partOwn.rgb;\n#endif`);
    }
    if (pieced) {
      // (A lip seen from its other face is lit as if it faced the camera: its own normals may point either way.)
      if (lipKey) shader.fragmentShader = shader.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n\tbool pieceLip = abs( vPartKey - ${lipKey}.0 ) < 0.5;${insideCloth ? '' : '\n\tif ( ! gl_FrontFacing && ! pieceLip ) discard;'}`)
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n\tif ( pieceLip && dot( normal, vViewPosition ) < 0.0 ) normal = - normal;');
      shader.uniforms.pieceMain = target.userData.pieceMain; /* FIXER29-AFC */ if (nring?.rest) { shader.uniforms.nrRest = target.userData.nrRest; shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec4 nrRest;'); } /* FIXER22-NB */ if (band2L) { shader.uniforms.b2Box = target.userData.b2Box; shader.uniforms.b2Ink = target.userData.b2Ink; } if (inkSwap) shader.uniforms.pieceInk = target.userData.pieceInk; if (colPic) shader.uniforms.collarPic = target.userData.collarPic; if (panSeam) shader.uniforms.panelFill = target.userData.panelFill;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nattribute vec3 piece;\nvarying vec3 vPiece;${sleeveO ? '\nattribute float pieceO;\nvarying float vPieceO;' : ''}${band2 ? '\nattribute float band2;\nvarying float vBand2;' + (band2L ? '\nvarying float vB2X;' : '') : ''}${band3 ? '\nattribute vec2 band3;\nvarying vec2 vBand3;' : ''}${mcHide ? '\nvarying vec3 vMcPos;' : ''}${slab ? '\nvarying vec3 vSlabPos;' : ''}${nring ? '\nvarying vec3 vNrPos;' : ''}${altUv ? '\nattribute vec2 uvBody;\nvarying vec2 vUvBody;' : ''}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n\tvPiece = piece;${sleeveO ? '\n\tvPieceO = pieceO;' : ''}${band2 ? '\n\tvBand2 = band2;' + (band2L ? '\n\tvB2X = position.x;' : '') : ''}${band3 ? '\n\tvBand3 = band3;' : ''}${mcHide ? '\n\tvMcPos = position;' : ''}${slab ? '\n\tvSlabPos = position;' : ''}${nring ? '\n\tvNrPos = position;' : ''}${altUv ? '\n\t#ifdef USE_MAP\n\tvUvBody = ( mapTransform * vec3( uvBody, 1 ) ).xy;\n\t#endif' : ''}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vPiece;\nuniform vec3 pieceMain;${sleeveO ? '\nvarying float vPieceO;' : ''}${colPic ? '\nuniform float collarPic;' : ''}${picZone ? ['L', 'R'].map((k) => `\nconst vec2 pz${k}[ ${picZone.nx * picZone.ny} ] = vec2[ ${picZone.nx * picZone.ny} ]( ${Array.from({ length: picZone.nx * picZone.ny }, (_, i) => `vec2( ${(+picZone[k][i * 2]).toFixed(5)}, ${(+picZone[k][i * 2 + 1]).toFixed(5)} )`).join(', ')} );`).join('') : ''}${panSeam ? `\nuniform vec3 panelFill;\nconst vec4 psL[ ${panSeam.n} ] = vec4[ ${panSeam.n} ]( ${panSeam.L.map((q) => `vec4( ${q.map((v) => (+v).toFixed(5)).join(', ')} )`).join(', ')} );\nconst vec4 psR[ ${panSeam.n} ] = vec4[ ${panSeam.n} ]( ${panSeam.R.map((q) => `vec4( ${q.map((v) => (+v).toFixed(5)).join(', ')} )`).join(', ')} );` : ''}${inkSwap ? '\nuniform float pieceInk;' : ''}${band2 ? '\nvarying float vBand2;' + (band2L ? '\nvarying float vB2X;\nuniform vec4 b2Box;\nuniform vec3 b2Ink;' : '') : ''}${band3 ? '\nvarying vec2 vBand3;' : ''}${tintBlend ? '\nfloat pieceSegD( vec3 c, vec3 a, vec3 b ) { vec3 ab = b - a; float t = clamp( dot( c - a, ab ) / max( dot( ab, ab ), 1e-5 ), 0.0, 1.0 ); return distance( c, a + ab * t ); }' : ''}${mcHide ? '\nvarying vec3 vMcPos;' : ''}${slab ? '\nvarying vec3 vSlabPos;' : ''}${nring ? '\nvarying vec3 vNrPos;' : ''}${altUv ? '\nvarying vec2 vUvBody;' : ''}`)
        .replace('#include <map_fragment>', `#include <map_fragment>
	int pieceA = int( vPiece.x + 0.5 ) - 1, pieceB = int( vPiece.y + 0.5 ) - 1;${altUv ? '\n\tif ( pieceA > 200 ) pieceA = -2;\n\tif ( pieceB > 200 ) pieceB = -2;\n\tbool pbA = pieceA >= 99 && pieceA < 149, pbB = pieceB >= 99 && pieceB < 149;\n\tif ( pieceA >= 99 && pieceA < 200 ) pieceA -= pieceA >= 149 ? 150 : 100;\n\tif ( pieceB >= 99 && pieceB < 200 ) pieceB -= pieceB >= 149 ? 150 : 100;' : ''}
	float pieceSide = pieceA == pieceB ? 1.0 : clamp( 0.5 + vPiece.z / max( fwidth( vPiece.z ), 1e-4 ), 0.0, 1.0 );${altUv ? '\n#ifdef USE_MAP\n\tif ( ( pieceSide >= 0.5 ? ( pbA ? -1 : pieceA ) : ( pbB ? -1 : pieceB ) ) == -1 ) diffuseColor = vec4( diffuse, opacity ) * texture2D( map, vUvBody );\n#endif' : ''}${mcHide ? `
	int mcKey = pieceSide >= 0.5 ? pieceA : pieceB;
	if ( mcKey >= 0 && ( mcKey == ${mcHide.keys[0]} || mcKey == ${mcHide.keys[1]} ) ) discard;${mcV ? `
	if ( vMcPos.z > ${mcV.zc.toFixed(4)} && vMcPos.y > ${mcV.apexY.toFixed(4)} && vMcPos.y < ${mcV.topY.toFixed(4)} && abs( vMcPos.x ) < ( vMcPos.y - ${mcV.apexY.toFixed(4)} ) * ${mcV.slope.toFixed(4)} ) discard;` : ''}` : ''}
${picZone ? `#ifdef USE_MAP
	{ float pzA = abs( vSlabPos.x ), pzU = clamp( ( pzA - ${(+picZone.gx).toFixed(4)} ) / ${(+picZone.d).toFixed(4)}, 0.0, ${(picZone.nx - 1.001).toFixed(3)} ), pzV = clamp( ( vSlabPos.y - ${(+picZone.gy).toFixed(4)} ) / ${(+picZone.d).toFixed(4)}, 0.0, ${(picZone.ny - 1.001).toFixed(3)} );
	int pzI = int( pzU ), pzJ = int( pzV ), pzK0 = pzJ * ${picZone.nx} + pzI; float pzFu = pzU - float( pzI ), pzFv = pzV - float( pzJ );
	vec2 pzUv = vSlabPos.x > 0.0 ? mix( mix( pzL[ pzK0 ], pzL[ pzK0 + 1 ], pzFu ), mix( pzL[ pzK0 + ${picZone.nx} ], pzL[ pzK0 + ${picZone.nx} + 1 ], pzFu ), pzFv ) : mix( mix( pzR[ pzK0 ], pzR[ pzK0 + 1 ], pzFu ), mix( pzR[ pzK0 + ${picZone.nx} ], pzR[ pzK0 + ${picZone.nx} + 1 ], pzFu ), pzFv );
	vec4 pzS = texture2D( map, pzUv );
	int pzK = pieceSide >= 0.5 ? pieceA : pieceB;
	float pzW = step( 0.5, collarPic ) * step( 0.0, vSlabPos.z ) * ( pzK <= 0 ? 1.0 : 0.0 ) * smoothstep( ${(+picZone.x0).toFixed(4)}, ${(+picZone.x0 + 0.01).toFixed(4)}, pzA ) * ( 1.0 - smoothstep( ${(+picZone.x1 - 0.01).toFixed(4)}, ${(+picZone.x1).toFixed(4)}, pzA ) ) * smoothstep( ${(+picZone.y0).toFixed(4)}, ${(+picZone.y0 + 0.01).toFixed(4)}, vSlabPos.y ) * ( 1.0 - smoothstep( ${(+picZone.y1 - 0.005).toFixed(4)}, ${(+picZone.y1).toFixed(4)}, vSlabPos.y ) );
	diffuseColor = mix( diffuseColor, vec4( diffuse, opacity ) * pzS, pzW ); }
#endif
` : ''}	vec4 pieceTA = pieceA >= 0 ? partTint[ min( pieceA, ${PART_TINTS - 1} ) ] : vec4( 0.0 ), pieceTB = pieceB >= 0 ? partTint[ min( pieceB, ${PART_TINTS - 1} ) ] : vec4( 0.0 );${colPic ? '\n\tif ( collarPic > 0.5 && vSlabPos.z > 0.0 && abs( vSlabPos.x ) > 0.05 && vSlabPos.y < 0.67 ) { if ( pieceA == 0 ) pieceTA = vec4( 0.0 ); if ( pieceB == 0 ) pieceTB = vec4( 0.0 ); }' : ''}
	float pieceFA = step( 0.5, pieceTA.w ), pieceFB = step( 0.5, pieceTB.w ), pieceF = mix( pieceFB, pieceFA, pieceSide );
	vec3 pieceRep = ( pieceTA.rgb * pieceFA * pieceSide + pieceTB.rgb * pieceFB * ( 1.0 - pieceSide ) ) / max( pieceF, 1e-3 );
	float pieceFull = mix( step( 1.5, pieceTB.w ), step( 1.5, pieceTA.w ), pieceSide );${sleeveO ? `\n\tpieceFull = max( pieceFull, vPieceO * mix( ( pieceB == ${sleeveO[0]} || pieceB == ${sleeveO[1]} ) ? 1.0 : 0.0, ( pieceA == ${sleeveO[0]} || pieceA == ${sleeveO[1]} ) ? 1.0 : 0.0, pieceSide ) );` : ''}${cuffO ? `\n\t{ int cuK = pieceSide >= 0.5 ? pieceA : pieceB; if ( vPieceO > 0.0 && ( cuK == ${cuffO[0]} || cuK == ${cuffO[1]} ) ) { vec4 cuT = partTint[ min( cuK, ${PART_TINTS - 1} ) ], cuS = partTint[ min( cuK == ${cuffO[0]} ? ${sleeveO[0]} : ${sleeveO[1]}, ${PART_TINTS - 1} ) ]; if ( cuT.w >= 0.5 ) pieceFull = max( pieceFull, vPieceO ); else if ( cuS.w >= 0.5 ) { pieceRep = cuS.rgb; pieceF = vPieceO; pieceFull = 1.0; } } }` : ''}
${inkSwap ? '\tvec3 isC0 = diffuseColor.rgb;\n' : ''}	float pieceW = pieceF * max( pieceFull, 1.0 - smoothstep( 0.05, 0.16, ${tintBlend ? '( pieceA != pieceB && pieceFA * pieceFB > 0.5 && abs( vPiece.z ) < 20.0 ? pieceSegD( diffuseColor.rgb, pieceMain, pieceRep ) : distance( diffuseColor.rgb, pieceMain ) )' : 'distance( diffuseColor.rgb, pieceMain )'} ) );
${ownEdge ? ' { float oeM = 1.0 - smoothstep( 0.05, 0.16, distance( diffuseColor.rgb, pieceMain ) ); float oeA = pieceFA * max( step( 1.5, pieceTA.w ), oeM ), oeB = pieceFB * max( step( 1.5, pieceTB.w ), oeM ); pieceW = mix( oeB, oeA, pieceSide ); pieceRep = ( pieceTA.rgb * oeA * pieceSide + pieceTB.rgb * oeB * ( 1.0 - pieceSide ) ) / max( pieceW, 1e-3 ); }' : ''}
	${band2L ? 'vec3 b2Print = diffuseColor.rgb; ' : ''}diffuseColor.rgb = mix( diffuseColor.rgb, pieceRep, pieceW );${inkSwap ? '\n\tvec3 isM = pow( max( pieceMain, 0.0 ), vec3( 0.4545 ) ), isR = pow( max( pieceRep, 0.0 ), vec3( 0.4545 ) ), isAB = isR - isM, isC = pow( max( isC0, 0.0 ), vec3( 0.4545 ) );\n\tfloat isT = clamp( dot( isC - isM, isAB ) / max( dot( isAB, isAB ), 1e-5 ), 0.0, 1.0 );\n\tfloat isW = pieceInk * pieceF * ( 1.0 - pieceFull ) * step( -1.0, pieceMain.x ) * step( 0.02, dot( isAB, isAB ) ) * ( 1.0 - smoothstep( 0.06, 0.14, distance( isC, isM + isAB * isT ) ) );\n\tvec3 isOut = pow( mix( isR, isM, isT ), vec3( 2.2 ) );' + '\n\tdiffuseColor.rgb = mix( diffuseColor.rgb, isOut, isW );' : ''}${band3 ? `
	vec4 b3T = partTint[ ${band3 - 1} ];
	vec2 b3A = clamp( 0.5 + vBand3 / max( fwidth( vBand3 ), vec2( 1e-4 ) ), 0.0, 1.0 );
	float b3W = b3A.x * b3A.y * step( 0.5, b3T.w );
	diffuseColor.rgb = mix( diffuseColor.rgb, b3T.rgb, b3W );
	pieceW = max( pieceW, b3W );` : ''}${band2 ? `
	vec4 b2T = ${band2L ? `vB2X >= 0.0 ? partTint[ ${band2L - 1} ] : ` : ''}partTint[ ${band2 - 1} ];
	float b2W = clamp( 0.5 + vBand2 / max( fwidth( vBand2 ), 1e-4 ), 0.0, 1.0 ) * step( 0.5, b2T.w );
	diffuseColor.rgb = mix( diffuseColor.rgb, b2T.rgb, b2W );${band2L ? '\n\t{ float b2In = 0.0;\n#ifdef USE_MAP\n\tb2In = step( b2Box.x, vMapUv.x ) * step( vMapUv.x, b2Box.z ) * step( b2Box.y, vMapUv.y ) * step( vMapUv.y, b2Box.w );' + (altUv ? '\n\tb2In = max( b2In, step( b2Box.x, vUvBody.x ) * step( vUvBody.x, b2Box.z ) * step( b2Box.y, vUvBody.y ) * step( vUvBody.y, b2Box.w ) );' : '') + '\n#endif\n\tfloat b2K = b2In * smoothstep( 0.975, 0.993, dot( normalize( b2Print + 1e-4 ), normalize( b2Ink + 1e-4 ) ) );\n\tdiffuseColor.rgb = mix( diffuseColor.rgb, pieceMain, max( b2W, pieceW ) * b2K ); }' : ''}
	pieceW = max( pieceW, b2W );` : ''}${slab ? `
${slab.segs ? `	float slabIn = 0.0; vec3 slabSP = ${slab.zmin != null ? 'vec3( vSlabPos.xy, 0.0 )' : 'vSlabPos'};
${slab.segs.map((L) => { const v = (q) => `vec3( ${q.map((x, j) => (slab.zmin != null && j === 2 ? 0 : +x).toFixed(5)).join(', ')} )`, m = L.length - 1; return `	{ float d = 1e3;
${L.slice(0, m).map((q, i) => `		{ vec3 sa = ${v(q)}, sab = ${v(L[i + 1])} - sa; float st = clamp( dot( slabSP - sa, sab ) / dot( sab, sab ), 0.0, 1.0 ); d = min( d, distance( slabSP, sa + sab * st ) ); }`).join(' ')}
		float e0 = dot( slabSP - ${v(L[0])}, normalize( ${v(L[1])} - ${v(L[0])} ) ), e1 = dot( ${v(L[m])} - slabSP, normalize( ${v(L[m])} - ${v(L[m - 1])} ) );
		slabIn = max( slabIn, ${slab.zmin != null ? `step( ${(+slab.zmin).toFixed(4)}, vSlabPos.z ) * ` : ''}clamp( ( ${(+slab.hw).toFixed(4)} - d ) / max( fwidth( d ), 1e-5 ) + 0.5, 0.0, 1.0 ) * clamp( e0 / max( fwidth( e0 ), 1e-5 ) + 0.5, 0.0, 1.0 ) * clamp( e1 / max( fwidth( e1 ), 1e-5 ) + 0.5, 0.0, 1.0 ) ); }`; }).join(' ')}` : slab.ring ? `	const vec3 slabRing[ ${slab.ring.length} ] = vec3[ ${slab.ring.length} ]( ${slab.ring.map((q) => `vec3( ${q.map((v) => (+v).toFixed(5)).join(', ')} )`).join(', ')} );
	float slabD = 1e3;
	for ( int si = 0; si < ${slab.ring.length}; si ++ ) { vec3 sa = slabRing[ si ], sab = slabRing[ ( si + 1 ) % ${slab.ring.length} ] - sa; float st = clamp( dot( vSlabPos - sa, sab ) / max( dot( sab, sab ), 1e-9 ), 0.0, 1.0 ); slabD = min( slabD, distance( vSlabPos, sa + sab * st ) ); }
	float slabIn = clamp( ( ${(+slab.hw).toFixed(4)} - slabD ) / max( fwidth( slabD ), 1e-5 ) + 0.5, 0.0, 1.0 );` : slab.plane ? `	float slabP = dot( vSlabPos, vec3( ${slab.plane.slice(0, 3).map((v) => (+v).toFixed(4)).join(', ')} ) ) - ${(+slab.plane[3]).toFixed(4)};
	float slabIn = clamp( slabP / max( fwidth( slabP ), 1e-5 ) + 0.5, 0.0, 1.0 );` : `	float slabD = abs( vSlabPos.z - ${(+slab.zmid).toFixed(4)} );
	float slabIn = clamp( ( ${(+slab.hw).toFixed(4)} - slabD ) / max( fwidth( slabD ), 1e-5 ) + 0.5, 0.0, 1.0 ) * clamp( ( ${(+slab.top).toFixed(4)} - vSlabPos.y ) / max( fwidth( vSlabPos.y ), 1e-5 ) + 0.5, 0.0, 1.0 ) * step( ${(+slab.minX).toFixed(4)}, abs( vSlabPos.x ) );`}${slab.bodyOnly ? `
	slabIn *= ( pieceSide >= 0.5 ? pieceA : pieceB ) < 0 ? 1.0 : 0.0;` : ''}
	vec4 slabT = partTint[ ${slab.key} ];
	float slabW = slabIn * step( 0.5, slabT.w ) * max( step( 1.5, slabT.w ), 1.0 - smoothstep( 0.05, 0.16, distance( diffuseColor.rgb, pieceMain ) ) );
	diffuseColor.rgb = mix( diffuseColor.rgb, slabT.rgb, slabW );${panSeam ? `
#ifdef USE_MAP
	{ float psY = clamp( ( vSlabPos.y - ${(+panSeam.y0).toFixed(4)} ) / ${(+panSeam.dy).toFixed(4)}, 0.0, ${(panSeam.n - 1.001).toFixed(3)} ); int psI = int( psY ); float psF = psY - float( psI );
	vec4 psT = vSlabPos.x > 0.0 ? mix( psL[ psI ], psL[ psI + 1 ], psF ) : mix( psR[ psI ], psR[ psI + 1 ], psF );
	vec3 psCF = diffuse * texture2D( map, psT.xy ).rgb, psCB = diffuse * texture2D( map, psT.zw ).rgb;
	float psAg = 1.0 - smoothstep( 0.03, 0.10, distance( psCF, psCB ) );
	diffuseColor.rgb = mix( diffuseColor.rgb, mix( panelFill, 0.5 * ( psCF + psCB ), psAg ), slabIn * step( 0.5, collarPic ) ); }
#endif` : ''}` : ''}${nring ? `
	const vec3 nrRing[ ${nring.ring.length} ] = vec3[ ${nring.ring.length} ]( ${nring.ring.map((q) => `vec3( ${q.map((v) => (+v).toFixed(5)).join(', ')} )`).join(', ')} );
	float nrD = 1e3;${nring.rest && Number.isFinite(nring.cx) ? `
	// (FIXER30-AFC 21 Dec, client-1218 af-collar-inner-kinks-286: the inner collar's reach measured on the neck unrolled flat (round
	// the neck by the line's own radius, and up), not straight through space, so where the neck's cloth bulges out a little the
	// collar's lower edge no longer kinks in (round the back, from about 90 to 125 degrees off the front, the depth counts again as
	// before, so the back's inside keeps its clean edge); the line's points as (angle, height, radius) about the neck's middle.)
	const vec3 nrU[ ${nring.ring.length} ] = vec3[ ${nring.ring.length} ]( ${nring.ring.map((q) => `vec3( ${Math.atan2(q[0] - nring.cx, q[2] - nring.front).toFixed(5)}, ${(+q[1]).toFixed(5)}, ${Math.hypot(q[0] - nring.cx, q[2] - nring.front).toFixed(5)} )`).join(', ')} );
	float nrA = atan( vNrPos.x - ${(+nring.cx).toFixed(5)}, vNrPos.z - ${(+nring.front).toFixed(5)} ), nrR = length( vNrPos.xz - vec2( ${(+nring.cx).toFixed(5)}, ${(+nring.front).toFixed(5)} ) ), nrK = smoothstep( 1.6, 2.2, abs( nrA ) );
	for ( int ni = 0; ni < ${nring.ring.length}; ni ++ ) { vec3 na = nrU[ ni ], nb = nrU[ ( ni + 1 ) % ${nring.ring.length} ]; float nrs = 0.5 * ( na.z + nb.z ), dab = nb.x - na.x, dap = nrA - na.x; dab -= 6.2831853 * floor( ( dab + 3.1415927 ) / 6.2831853 ); dap -= 6.2831853 * floor( ( dap + 3.1415927 ) / 6.2831853 ); vec2 ab = vec2( dab * nrs, nb.y - na.y ), ap = vec2( dap * nrs, vNrPos.y - na.y ); float nt = clamp( dot( ap, ab ) / max( dot( ab, ab ), 1e-9 ), 0.0, 1.0 ); nrD = min( nrD, length( vec3( ap - ab * nt, nrK * ( nrR - mix( na.z, nb.z, nt ) ) ) ) ); }` : `
	for ( int ni = 0; ni < ${nring.ring.length}; ni ++ ) { vec3 na = nrRing[ ni ], nab = nrRing[ ( ni + 1 ) % ${nring.ring.length} ] - na; float nt = clamp( dot( vNrPos - na, nab ) / max( dot( nab, nab ), 1e-9 ), 0.0, 1.0 ); nrD = min( nrD, distance( vNrPos, na + nab * nt ) ); }`}
	vec4 nrT = partTint[ ${nring.key} ];
	float nrW = clamp( ( ${(+nring.hw).toFixed(4)} - nrD ) / max( fwidth( nrD ), 1e-5 ) + 0.5, 0.0, 1.0 ) * step( 0.5, nrT.w );${nring.rest ? `
	float nrHW = ${(+nring.hw).toFixed(4)} + ${(+nring.back).toFixed(4)} * ( 1.0 - smoothstep( ${(+nring.front - 0.06).toFixed(4)}, ${(+nring.front + 0.02).toFixed(4)}, vNrPos.z ) );
	float nrRW = ( ( pieceSide >= 0.5 ? pieceA : pieceB ) == ${nring.key} ? 1.0 : 0.0 ) * ( 1.0 - clamp( ( nrHW - nrD ) / max( fwidth( nrD ), 1e-5 ) + 0.5, 0.0, 1.0 ) ) * step( 0.5, nrRest.w );
	diffuseColor.rgb = mix( diffuseColor.rgb, nrRest.rgb, nrRW );
	pieceRep = mix( pieceRep, nrRest.rgb, nrRW );` : `
	diffuseColor.rgb = mix( diffuseColor.rgb, nrT.rgb, nrW );
	pieceW = max( pieceW, nrW );`}` : ''}`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
#ifdef USE_EMISSIVEMAP
	totalEmissiveRadiance = mix( totalEmissiveRadiance, emissive * pieceRep, pieceW );
#endif`);
    }
    if (innerPlain) shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `\tif ( ( vInner > 0.5${backPlain ? ' || ! gl_FrontFacing' : ''}${ibIn ? ' || ibInside > 0.5' : ''} )${pieced ? ' && pieceW < 0.5' : ''}${poiBody}${slab ? ' && slabW < 0.5' : ''}${plainIn ? ` || ( ( vInner > 0.5 || ! gl_FrontFacing ) && ( ${plainIn.map((k) => `( pieceSide >= 0.5 ? pieceA : pieceB ) == ${k}`).join(' || ')} ) )` : ''} ) diffuseColor.rgb = insidePlain;\n#include <color_fragment>`);
    if (insideCloth) shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `if ( ! gl_FrontFacing ) outgoingLight = max( outgoingLight, diffuseColor.rgb * 0.45 );
#include <opaque_fragment>`);
    if (skirtLight) shader.fragmentShader.replace('#include <opaque_fragment>', `${SKIRT_LIGHT}\n#include <opaque_fragment>`);
    // (LT2 2026-11-02, the client: "a thin highlight around these garments": on the tiers a thin, soft cyan-white edge
    // light only where the surface turns away at the outline, so the kit stands apart from the dark stage; the front
    // faces the camera and keeps its colours.)
    /* FIXER33-CORDEDGE */ if (cordEdge) { shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float cordCloth;\nvarying float vCordCloth;').replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvCordCloth = cordCloth;'); shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vCordCloth;'); }
    if (Q) shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `{
      float edge = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));
      outgoingLight += vec3(0.62, 0.86, 1.0) * ${dress ? '0.0' : bball || matte ? '0.08' : narrowEdge ? '0.0' : '0.5'}${cordEdge ? ' * ( 1.0 - step( 0.5, vCordCloth ) )' : ''}${lipKey ? (insideCloth ? ' * ( pieceLip || ! gl_FrontFacing ? 0.0 : 1.0 )' : ' * ( pieceLip ? 0.0 : 1.0 )') : ''}${innerPlain ? ` * ( vInner > 0.5${poiBody} ? 0.0 : 1.0 )` : ''} * smoothstep(${dress || bball || matte || insideCloth || narrowEdge ? '0.9, 0.995' : '0.62, 0.95'}, edge);
    }
#include <opaque_fragment>`);
    if (dress) shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
#ifdef USE_COLOR
	totalEmissiveRadiance *= vColor.rgb;
#endif`);
    shader.uniforms.reliefMap = { value: relief };
    // Look 2: the stitches and seams stand out a little more (the relief's slopes scaled up).
    const slopes = LOOK2 ? 'relief.xy * 1.7' : 'relief.xy';
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <normalmap_pars_fragment>', '#include <normalmap_pars_fragment>\nuniform sampler2D reliefMap;')
      .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace(
        'mapN.xy *= normalScale;',
        `mapN.xy *= normalScale;\n\tvec3 relief = texture2D( reliefMap, vMapUv ).xyz * 2.0 - 1.0;\n\tmapN = normalize( vec3( mapN.xy + ${slopes}, mapN.z * relief.z ) );${cordFlat ? '\n\tmapN = mix( mapN, vec3( 0.0, 0.0, 1.0 ), step( 0.5, vCordCloth ) ); /* FIXER43-CORDFLAT */' : ''}`,
      ));
    /* FIXER15-IN: per pixel, from the model's own normal (object space) and place */
    if (ibIn) {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vIbN;').replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvIbN = normal;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vIbN;')
        .replace('#include <map_fragment>', `float ibInside = 0.0;
	{ int ibA = int( vPiece.x + 0.5 ) - 1, ibB = int( vPiece.y + 0.5 ) - 1, ibK = ibA == ibB ? ibA : ( vPiece.z >= 0.0 ? ibA : ibB );
	vec2 ibD = vSlabPos.xz - vec2( 0.0, ${(+slab.zmid).toFixed(4)} );
	if ( ibK != 0 && ibK != 1 && ibK != 2 && dot( normalize( vIbN ).xz, - ibD / max( length( ibD ), 1e-4 ) ) > 0.35 ) ibInside = 1.0; }
#include <map_fragment>`);
    }
    /* FIXER15-KN: the weave's u on the side panels from the place round the side (front to back), its v as everywhere */
    if (knSides) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vKnU;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n#ifdef USE_NORMALMAP\n\tvKnU = ( normalMapTransform * vec3( 0.5 * ( position.x >= 0.0 ? position.z : - position.z ) / ${(+knSides).toFixed(5)}, 0.0, 1.0 ) ).x;\n#endif`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vKnU;')
        .replace('#include <map_fragment>', `#ifdef USE_NORMALMAP
	vec2 knUv = vNormalMapUv;
	{ int knA = int( vPiece.x + 0.5 ) - 1, knB = int( vPiece.y + 0.5 ) - 1, knK = knA == knB ? knA : ( vPiece.z >= 0.0 ? knA : knB );
	if ( ( knK < 0 || knK > 2 ) && abs( vSlabPos.z - ${(+slab.zmid).toFixed(4)} ) < ${(+slab.hw).toFixed(4)} && vSlabPos.y < ${(+slab.top).toFixed(4)} && abs( vSlabPos.x ) >= ${(+slab.minX).toFixed(4)} ) knUv.x = vKnU; }
#define vNormalMapUv knUv
#endif
#include <map_fragment>`);
    }
    // (The basketball shorts' hem stripes keep their colour's light on the side of the leg, as the user's 523: TRS.)
    if (bball) {
      const trims = bballTrimLight(painter.frame);
      Object.assign(shader.uniforms, trims.uniforms);
      shader.fragmentShader = `${trims.pars}\n${shader.fragmentShader.replace('#include <opaque_fragment>', `${trims.code}\n#include <opaque_fragment>`)}`;
    }
    // (RUGBYJ 2026-12-02, item 168: last, after every other change to the map and glow chunks, which add to their include lines)
    if (halfCut != null) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 uvHalf;\nattribute float halfSel;\nvarying vec2 vUvHalf;\nvarying vec2 vUvHalfE;\nvarying float vHalfSel;\nvarying float vHalfZ;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvHalfSel = halfSel;\n\tvHalfZ = position.z;\n#ifdef USE_MAP\n\tvUvHalf = ( mapTransform * vec3( uvHalf, 1 ) ).xy;\n#endif\n#ifdef USE_EMISSIVEMAP\n\tvUvHalfE = ( emissiveMapTransform * vec3( uvHalf, 1 ) ).xy;\n#endif');
      const cutF = halfCut.toFixed(5);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vUvHalf;\nvarying vec2 vUvHalfE;\nvarying float vHalfSel;\nvarying float vHalfZ;')
        // (the print places switched by name before the chunks, so every later use (the glow, the relief, the fabric mask that
        // render-quality.js adds after this) reads the same place; the nearer per pixel)
        .replace('#include <map_fragment>', `\tfloat halfB = vHalfSel > 0.5 && vHalfZ < ${cutF} ? 1.0 : 0.0;\n#ifdef USE_MAP\n\tvec2 hcMapUv = halfB > 0.5 ? vUvHalf : vMapUv;\n#define vMapUv hcMapUv\n#endif\n#ifdef USE_EMISSIVEMAP\n\tvec2 hcEmUv = halfB > 0.5 ? vUvHalfE : vEmissiveMapUv;\n#define vEmissiveMapUv hcEmUv\n#endif\n#include <map_fragment>`);
    }
    /* FIXER28-EC */ if (edgeCut) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 uvCut;\nattribute vec2 cutD;\nvarying vec2 vUvCut;\nvarying vec2 vUvCutE;\nvarying vec2 vCutD;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvCutD = cutD;\n#ifdef USE_MAP\n\tvUvCut = ( mapTransform * vec3( uvCut, 1 ) ).xy;\n#endif\n#ifdef USE_EMISSIVEMAP\n\tvUvCutE = ( emissiveMapTransform * vec3( uvCut, 1 ) ).xy;\n#endif');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vUvCut;\nvarying vec2 vUvCutE;\nvarying vec2 vCutD;')
        // (each place's own rate of change, so the texture's detail level stays right on both sides of the line)
        .replace('#include <map_fragment>', `\tbool ecB = vCutD.y > 0.5 && vCutD.x > 0.0;
#ifdef USE_MAP
\tvec2 ecMapUv = ecB ? vUvCut : vMapUv, ecDX = ecB ? dFdx( vUvCut ) : dFdx( vMapUv ), ecDY = ecB ? dFdy( vUvCut ) : dFdy( vMapUv );
#define vMapUv ecMapUv
#endif
#ifdef USE_EMISSIVEMAP
\tvec2 ecEmUv = ecB ? vUvCutE : vEmissiveMapUv, ecEDX = ecB ? dFdx( vUvCutE ) : dFdx( vEmissiveMapUv ), ecEDY = ecB ? dFdy( vUvCutE ) : dFdy( vEmissiveMapUv );
#define vEmissiveMapUv ecEmUv
#endif
#ifdef USE_MAP
#undef texture2D
#define texture2D( s, c ) textureGrad( s, c, ecDX, ecDY )
#endif
#include <map_fragment>
#undef texture2D
#define texture2D texture`).replace('#include <emissivemap_fragment>', `#ifdef USE_EMISSIVEMAP
#undef texture2D
#define texture2D( s, c ) textureGrad( s, c, ecEDX, ecEDY )
#endif
#include <emissivemap_fragment>
#undef texture2D
#define texture2D texture`);
    }
    /* FIXER17c */ if (sideFold) { const [f0, f1, f2, f3] = sideFold.map((v) => (+v).toFixed(6));
      /* FIXER17f */ shader.uniforms.sfCross = target.userData.sfCross;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
uniform float sfCross;
float sfFold( float u ) { if ( sfCross > 1.5 ) return u; if ( sfCross > 0.5 ) { if ( u < 0.5 ) { if ( u > ${f0} ) return ${f2} + ( u - ${f0} ); if ( u < ${f1} ) return ${f3} + ( u - ${f1} ); } else { if ( u < ${f2} ) return ${f0} + ( u - ${f2} ); if ( u > ${f3} ) return ${f1} + ( u - ${f3} ); } return u; } if ( u < 0.5 ) { if ( u > ${f0} ) return ${f0} * 2.0 - u; if ( u < ${f1} ) return ${f1} * 2.0 - u; } else { if ( u < ${f2} ) return ${f2} * 2.0 - u; if ( u > ${f3} ) return ${f3} * 2.0 - u; } return u; }`)
        .replace('#include <map_fragment>', `#ifdef USE_MAP
	vec2 sfMapUv = vec2( sfFold( vMapUv.x ), vMapUv.y ), sfDX = dFdx( vMapUv ), sfDY = dFdy( vMapUv ); /* FIXER20-SG */
#define vMapUv sfMapUv
#endif
#ifdef USE_EMISSIVEMAP
	vec2 sfEmUv = vec2( sfFold( vEmissiveMapUv.x ), vEmissiveMapUv.y ), sfEDX = dFdx( vEmissiveMapUv ), sfEDY = dFdy( vEmissiveMapUv );
#define vEmissiveMapUv sfEmUv
#endif
#ifdef USE_MAP
#undef texture2D
#define texture2D( s, c ) textureGrad( s, c, sfDX, sfDY )
#endif
#include <map_fragment>
#undef texture2D
#define texture2D texture`).replace('#include <emissivemap_fragment>', `#ifdef USE_EMISSIVEMAP
#undef texture2D
#define texture2D( s, c ) textureGrad( s, c, sfEDX, sfEDY )
#endif
#include <emissivemap_fragment>
#undef texture2D
#define texture2D texture`); }
    /* FIXER17d */ if (hipGap) { const [u0, v0, u1, v1, sm, bu, bv, sp] = hipGap.map((v) => (+v).toFixed(6));
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
varying vec3 vHgPos;`).replace('#include <begin_vertex>', `#include <begin_vertex>
	vHgPos = position;`);
      shader.uniforms.hgOff = target.userData.hgOff; /* FIXER21-FIT */
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vHgPos;
uniform float hgOff;
bool hgGap( vec2 uv ) { if ( hgOff > 0.5 ) return false; vec3 px = dFdx( vHgPos ), py = dFdy( vHgPos ); vec2 s2 = vec2( 2.0 * ${sp}, ${sp} ), ux = dFdx( uv ) * s2, uy = dFdy( uv ) * s2; float a = dot( px, px ), b = dot( px, py ), c = dot( py, py ), dt = a * c - b * b; if ( dt <= 0.0 ) return false; float m1 = ( c * ux.x * ux.x - 2.0 * b * ux.x * uy.x + a * uy.x * uy.x ) / dt, m2 = ( c * ux.y * ux.y - 2.0 * b * ux.y * uy.y + a * uy.y * uy.y ) / dt, m3 = ( c * ux.x * ux.y - b * ( ux.x * uy.y + uy.x * ux.y ) + a * uy.x * uy.y ) / dt, tr = m1 + m2; float s = sqrt( max( 0.5 * tr + sqrt( max( 0.25 * tr * tr - ( m1 * m2 - m3 * m3 ), 0.0 ) ), 0.0 ) ); return s > ${sm} && s < 25.0 && uv.x > ${u0} && uv.x < ${u1} && uv.y > ${v0} && uv.y < ${v1}; }`)
        .replace('#include <map_fragment>', `#ifdef USE_MAP
	vec2 hgMapUv = hgGap( vMapUv ) ? vec2( ${bu}, ${bv} ) : vMapUv;
#define vMapUv hgMapUv${shader.fragmentShader.includes('varying vec2 vUvBody;') ? `
	vec2 hgBodyUv = hgGap( vUvBody ) ? vec2( ${bu}, ${bv} ) : vUvBody;
#define vUvBody hgBodyUv` : ''}
#endif
#include <map_fragment>
#ifdef USE_MAP
#undef vMapUv
#endif`)
        .replace('#include <emissivemap_fragment>', `#ifdef USE_EMISSIVEMAP
	vec2 hgEmUv = hgGap( vEmissiveMapUv ) ? vec2( ${bu}, ${bv} ) : vEmissiveMapUv;
#define vEmissiveMapUv hgEmUv
#endif
#include <emissivemap_fragment>
#ifdef USE_EMISSIVEMAP
#undef vEmissiveMapUv
#endif`); }
  };
}

const kit = new THREE.Group();
scene.add(kit);
/** Garment parts on the podium: { painter, texture, rim, material }. */
let parts = [];
const material = new THREE.MeshPhysicalMaterial({
  // (VW1 2026-11-03, client 363 item 4: a more matt fabric with a weaker specular, fewer shiny highlights; was 0.64 / 0.2.)
  roughness: 0.72,
  reflectivity: 0.12,
  specularIntensity: 0.6,
  metalness: 0,
  // Polyester's soft gloss, caught by the raised threads of the weave.
  sheen: 0.32,
  sheenRoughness: 0.5,
  sheenColor: new THREE.Color(Q ? 0xa9b0b8 : 0x9fb4c6), // (LT2 2026-11-02: a near-neutral sheen in the tiers, so black backs read black.)
  side: THREE.FrontSide,
  // Baked crease shading from the garment geometry (fold valleys, under the arms).
  vertexColors: true,
});
const knit = new THREE.CanvasTexture(knitNormalMap());
knit.wrapS = knit.wrapT = THREE.RepeatWrapping;
// Twill ridges about 3 mm apart on the garment (u spans front + back, v one panel).
knit.repeat.set(18, 9);
knit.anisotropy = renderer.capabilities.getMaxAnisotropy();
material.normalMap = knit;
material.normalScale.set(0.42, 0.42);

let design = { ...DEFAULT_DESIGN };
let currentKind = null;

// The app's garment names map to one or more 3D parts.
const PARTS = {
  jersey: ['jersey'],
  // The American football jersey (tasks.md 9.113): shoulder-pad cut, cap sleeves (garment.js SPECS.nfljersey).
  nfljersey: ['nfljersey'],
  // The compression top (NFL base layer): skin-tight long sleeves (garment.js SPECS.compression).
  compression: ['compression'],
  tee: ['tee'],
  // The basketball shooting shirt: a loose raglan V-neck warm-up tee (shootingshirt.js).
  'shooting-shirt': ['shooting-shirt'],
  raglan: ['raglan'],
  polo: ['polo'],
  pocketpolo: ['pocketpolo'],
  hoodie: ['hoodie'],
  ziphoodie: ['ziphoodie'],
  trackjacket: ['trackjacket'],
  varsity: ['varsity'],
  singlet: ['singlet'],
  // The netball dress (tasks.md 9.126): a women's fitted dress on the female figure (figure.js).
  'netball-dress': ['netball-dress'],
  // Knee-high team socks (garment 3): their own builder (socks.js) and print (sockprint.js).
  socks: ['socks'],
  // The basketball shorts: their own cut (bballshorts.js) and print (bballprint.js).
  bballshorts: ['bballshorts'],
  // The netball / tennis skirt and hockey skort (COMING SOON 10): its own builder (skirt.js) and print (skirtprint.js).
  skirt: ['skirt'],
  // The team cap (garment 4): its own builder (cap.js) and print (capprint.js).
  cap: ['cap'],
  // The 5-panel cap (CP1 2026-11-02): the cap's one wide front panel without its middle seam, and a flatter brim.
  'five-panel-cap': ['cap'],
  // The bucket hat (garment 5): its own builder (bucket.js) and print (hatprint.js).
  'bucket-hat': ['bucket-hat'],
  // The beanie (CP1 2026-11-02): its own builder (beanie.js) and print (beanieprint.js).
  beanie: ['beanie'],
  shorts: ['shorts'],
  fullkit: ['shorts', 'jersey'],
};

// Ready-made models (tripomesh.js, 2026-11-12): the parts shown in their model's shape (part: the model's name), never
// the made shape (the netball dress's V-neck is cut in its model: tripomesh.js cutNeck, 2026-11-13).
const TRIPO_PARTS = { 'netball-dress': 'netball-dress', bballshorts: 'basketball-shorts' };

const HEX6 = /^#[0-9a-f]{6}$/i;
/** (MODELQ7 2026-11-25, item 159) Snap buttons on a model: one small domed stud per entry [x, y, z, nx, ny, nz] (metres, the
 *  part's own space), facing out along the normal, 13 mm across, standing 2.5 mm proud. One instanced mesh, never picked. */
function snapButtons(list) {
  const n = list.length / 6, geo = new THREE.SphereGeometry(0.0065, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  geo.scale(1, 0.38, 1);
  const mat = new THREE.MeshStandardMaterial({ color: 0xc9ccd1, metalness: 0.55, roughness: 0.35 });
  const mesh = new THREE.InstancedMesh(geo, mat, n), up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), m = new THREE.Matrix4();
  for (let i = 0; i < n; i++) {
    const p = new THREE.Vector3(list[i * 6], list[i * 6 + 1], list[i * 6 + 2]), nn = new THREE.Vector3(list[i * 6 + 3], list[i * 6 + 4], list[i * 6 + 5]).normalize();
    q.setFromUnitVectors(up, nn);
    m.compose(p, q, new THREE.Vector3(1, 1, 1));
    mesh.setMatrixAt(i, m);
  }
  mesh.userData.keep = false;
  mesh.raycast = () => {};
  return mesh;
}
/** (FIXER38 24 Dec, client "button up": the School Leavers' Button-up leavers jersey) A model's own placket buttons (data
 *  `buttons`: [x, y, z, nx, ny, nz] each, as `snaps`): the rugby collars' button (rugbycollars.js), lying on the cloth along
 *  its normal. One instanced mesh, never picked; shown and coloured by paintPlacketButtons. */
function placketButtons(list) {
  const n = list.length / 6, mat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.3 });
  const mesh = new THREE.InstancedMesh(buttonGeometry(), mat, n), out = new THREE.Vector3(0, 0, 1), q = new THREE.Quaternion(), m = new THREE.Matrix4();
  for (let i = 0; i < n; i++) {
    const nn = new THREE.Vector3(list[i * 6 + 3], list[i * 6 + 4], list[i * 6 + 5]).normalize();
    q.setFromUnitVectors(out, nn);
    m.compose(new THREE.Vector3(list[i * 6], list[i * 6 + 1], list[i * 6 + 2]).addScaledVector(nn, 0.0008), q, new THREE.Vector3(1, 1, 1));
    mesh.setMatrixAt(i, m);
  }
  mesh.castShadow = true;
  mesh.raycast = () => {};
  return mesh;
}
// The Basketball > Basketball singlet tile (BBSINGLET 2026-11-13: its look's flag design.zoneColors.bballSinglet): the
// singlet on its own model, basketball-singlet (its own V neck); every other singlet keeps the made one.
// (A design picture (a garment drawing: the AI designer's, an uploaded mockup) of the garment a model is for goes on that
// model, as on a real garment, never on the made shape (MODELQ4 2026-11-17, user 575): `drawnOn`.)
const drawnOn = (part) => !!layout?.drawing && layout.garment === part;
const bballSinglet = () => (!layout || drawnOn('singlet') || FIT_MODELS.has('basketball-singlet')) /* FIXER21-FIT */ && HEX6.test(design.zoneColors?.bballSinglet ?? '');
// The Basketball > Basketball kit tile (BBTILES 2026-11-18, the client: "it should have Singlet, basketball kit"): the Full kit
// with both basketball models' flags (zoneColors.bballSinglet and bballBand) is the basketball singlet over the basketball
// shorts, each on its own ready-made model; every other Full kit keeps the made jersey and shorts. (Not on a print layout.)
const BBALL_KIT = ['bballshorts', 'singlet'];
const bballKitOn = () => !layout && design.garment === 'fullkit' && HEX6.test(design.zoneColors?.bballSinglet ?? '') && HEX6.test(design.zoneColors?.bballBand ?? '');
// (FIXER20-KT 11 Dec: the garment a tile is, read from its model flags, for a design picture (the Studio switches the design's
// garment to the picture's): a top model and a bottom model = 'fullkit', a bottom model alone = 'shorts', else null (as before).)
const tileGarment = () => {
  const z = design.zoneColors ?? {}, f = (k) => HEX6.test(z[k] ?? '');
  const bottom = f('bballBand') || f('rlShorts') || Object.values(RECIPE_MODELS).some((r) => r.garment === 'shorts' && f(r.flag));
  const top = f('afJersey') || f('bballSinglet') || f('netballBib') || f('scJersey') || f('fbJersey') || Object.values(RECIPE_MODELS).some((r) => r.garment !== 'shorts' && r.part !== 'trackpants' && f(r.flag));
  return bottom ? (top ? 'fullkit' : 'shorts') : null;
};
/* FIXER21-FIT */ // (A Shorts / pants tile (its bottom model's flag, or the garment itself), and whether its bottom model has a fit (fitlayout.js):
// such a tile keeps its own model under any upload, the upload laid on it the one way.)
const bottomsTile = () => tileGarment() === 'shorts' || design.garment === 'shorts';
const fitBottoms = () => { const was = layout, d = design; layout = null; design = { ...design, garment: 'shorts' }; try { return kitList('shorts').some((p) => FIT_MODELS.has(tripoOf(p))); } finally { layout = was; design = d; } };
const fitPart = (part) => !!part.tripo && FIT_MODELS.has(tripoOf(part.painter.kind));
// (A tile whose own model takes any upload the one way: the host keeps its garment under a design picture (it is not switched
// to the picture's drawn garment), so the picture goes on that model. Kits keep theirs as before (kitKeep).)
const fitKeepsGarment = () => { const was = layout; layout = null; try { const g = design.garment; return !!g && (g !== 'fullkit' || (!(design.garment === 'fullkit' && HEX6.test(design.zoneColors?.bballSinglet ?? '') && HEX6.test(design.zoneColors?.bballBand ?? '')) && kitList(g).length > 1 && kitList(g).every((p) => FIT_MODELS.has(tripoOf(p))))) /* FIXER25-FIT */ && kitList(g).some((p) => FIT_MODELS.has(tripoOf(p)) || uploadModel(p)); } finally { layout = was; } };
// (FIXER20-KT: a design picture on such a tile: its garments kept.)
/* FIXER25-FIT */ // (A tile made of several parts whose models all have a fit (the RL kit, the Hooded Tracksuit, the Tracksuit): it keeps those
// parts under any upload, each part's model taking the upload the one way. The Basketball kit keeps its own handling (COORD).)
const fitKit = () => { if (!layout || (design.garment === 'fullkit' && HEX6.test(design.zoneColors?.bballSinglet ?? '') && HEX6.test(design.zoneColors?.bballBand ?? ''))) return false; const was = layout; layout = null; try { const l = kitList(design.garment); return l.length > 1 && l.every((p) => FIT_MODELS.has(tripoOf(p))); } finally { layout = was; } };
const kitKeep = () => !!layout && (fitKit() || (layout.drawing ? !!tileGarment() : bottomsTile() && fitBottoms())); /* FIXER21-FIT: and a bottoms tile under a print layout or mockup, when its model has a fit */
// (FIXER20-KT: the top a design picture goes on, whatever it was checked as: the AF tiles the AF jersey's model, the Basketball kit
// the basketball singlet's model, another kit its jersey, a top tile its own model's garment; null: the picture's own garment, as before.)
const kitTop = () => (HEX6.test(design.zoneColors?.afJersey ?? '') ? 'nfljersey' : HEX6.test(design.zoneColors?.bballSinglet ?? '') && HEX6.test(design.zoneColors?.bballBand ?? '') ? 'singlet' : tileGarment() === 'fullkit' ? 'jersey' : HEX6.test(design.zoneColors?.bballSinglet ?? '') || HEX6.test(design.zoneColors?.netballBib ?? '') ? 'singlet' : Object.values(RECIPE_MODELS).find((r) => r.garment !== 'shorts' && Object.hasOwn(DRAWN, r.part) && HEX6.test(design.zoneColors?.[r.flag] ?? ''))?.part ?? null);
// Models added by the shared recipe (viewer/models/<name>.json, viewer/tripo-add.mjs; recipemodels.js is made from those
// settings): the model a part is shown in when its look's flag (design.zoneColors[flag]) is set, never on a print layout.
// (A `wide` model (settings `wide`, 2026-11-16: the polo, the training tee) is on every tile of its garment with the tile's own
// look, no flag needed; a model with its look's flag set comes first.)
/* FIXER19-VL */ const VARSITY_JACKET = 'varsity-jacket';
/** (FIXER19-VL 11 Dec) A Varsity jacket under a factory print layout: shown on its own model, the layout's pieces on its pieces (varsitylayout.js). */
const varsityLayoutOn = (kind) => !!layout && FIT_MODELS.has(tripoOf(kind)); /* FIXER21-FIT: any tile whose model has a fit keeps its model under an upload */
const recipeFor = (part) => {
  // (A design picture (a garment drawing, the AI designer's) of a singlet goes on the singlet's model as on a real
  // garment, never on the made shape (MODELQ4 2026-11-17, user 575): the picture is laid onto the model's own pattern.)
  // (FIXER19-VL 11 Dec, client 1211 item 4: a factory print layout on a Varsity jacket tile goes on the varsity jacket's own
  // model, never the made raglan tee; every other garment under a print layout as before.)
  const gated = layout && !drawnOn(part) && !kitKeep(); /* FIXER20-KT; FIXER21-FIT: a model with a fit is kept (below) */
  // (A Full kit's shorts / jersey on a Shorts / Jersey / Football jersey model when its look sets the flag: CLIENTOPS 2026-11-23.)
  const all = Object.entries(RECIPE_MODELS).filter(([, m]) => m.part === part && (!m.garment || m.garment === design.garment || (design.garment === 'fullkit' && ((m.part === m.garment && ['shorts', 'jersey', 'nfljersey'].includes(m.part)) || (m.part === 'trackpants' && m.garment === 'shorts' /* FIXER28: a kit's pants */)))));
  // (the retired football-jersey model's flag (fbJersey) counts as the rugby jersey's: old saved designs show the new model)
  const flagged = (f) => HEX6.test(design.zoneColors?.[f] ?? '') || (f === 'rugbyJersey' && HEX6.test(design.zoneColors?.fbJersey ?? ''));
  // (`except`: a wide model's tiles that keep another model of their own (HOODIE 2026-11-19: the pullover hoodie's model on every
  // Hoodie but the Basketball Warm-up hoodie and the Fishing hoodie, flags bballHoodie / fishingHoodie).)
  // (A wide model's flag on another garment shows it there too: the Hooded Tracksuits' zip hoodie, CLIENTOPS 2026-11-23.)
  const found = (all.find(([, m]) => !m.wide && flagged(m.flag)) ?? all.find(([, m]) => m.wide && design.garment !== part && flagged(m.flag)) ?? all.find(([, m]) => m.wide && design.garment === part && !(m.except ?? []).some((f) => HEX6.test(design.zoneColors?.[f] ?? ''))))?.[0] ?? null;
  /* FIXER21-FIT */ return gated && !FIT_MODELS.has(found) ? null : found;
};
// The singlet's model (the basketball singlet's or a recipe one's, both mapped as the basketball singlet's: data neckFront,
// insert, bands), or null.
const singletModel = () => (bballSinglet() ? 'basketball-singlet' : recipeFor('singlet'));
/** The model a part is shown in (tripomesh.js), or null: its own, or the basketball singlet's. */
// The football jersey's model (fbjersey.js, FBJERSEY 2026-11-13): the Jersey garment alone (never in a kit, never on a print
// layout) with its look's flag design.zoneColors.fbJersey: the Football jersey and Rugby League Jersey tiles only.
// (RUGBYJ: fbJersey retired 2026-11-18, the user: "delete old models there and use new ones": the old football-jersey model is no
// longer shown; a design carrying its flag shows the Rugby League jersey's model, rugby-jersey (recipeFor).)
const fbJerseyOn = () => false && (!layout || drawnOn('jersey')) && design.garment === 'jersey' && isFbJersey(design);
// The Rugby League playing shorts' model (RGSHORTS 2026-11-13): the Shorts garment alone (never in a kit, never on a
// print layout) with its look's flag design.zoneColors.rlShorts: the Rugby League Playing Shorts tile only. It is printed
// as the made shorts (texture.js), its waistband printed on it (modelBand) instead of the made rib, its hem binding the
// shorts' Hem part (RL_HEM: the binding's height on the print, as viewer/tripo-rugby-shorts.mjs maps it; zones.js).
const RL_SHORTS = 'rugby-shorts', RL_HEM = 0.024;
// (In a Full kit too, its shorts with the flag: the RL / RU kits, CLIENTOPS 2026-11-23.)
const rlShortsOn = () => (!layout || kitKeep()) && (design.garment === 'shorts' || design.garment === 'fullkit') && HEX6.test(design.zoneColors?.rlShorts ?? '');
// The Rugby League > Socks tile (RGSOCKS 2026-11-13: its look's flag design.zoneColors.rlSocks): the pair on its own
// model, rugby-socks; every other socks tile keeps the made pair.
// (Under a design picture too (MODELQ6 2026-11-19, the user: the new model wherever the RL socks show): a picture prints the
// top and shorts; the socks keep their own print.)
const rlSocks = () => HEX6.test(design.zoneColors?.rlSocks ?? '');
/**
 * The made singlet under the basketball singlet's model: its neck as the model's on the pattern: its V (straight from
 * its point, data neckFront, to where it reaches the strap's top), or our round neck (tripomesh.js bballRoundOutline)
 * and on up the V's edge to the strap's top.
 */
function bballSingletSpec(data, neck, name = 'basketball-singlet') {
  // (A recipe model: its own neck (neck null) as unrolled on its pattern (data neckFront); a V cut in it, its point as
  // tripomesh.js cuts it (the settings' depth under the neck's shoulder point).)
  const own = RECIPE_MODELS[name];
  if (own) {
    const top = data.neckFront.at(-1), cut = neck ? own.necks?.[neck] : null;
    const run = cut ? [[0, 0.738 - cut.depth], [top[0], top[1]]] : data.neckFront.filter((_, k, a) => k % 2 === 0 || k === a.length - 1);
    return { ...SPECS.singlet, half: [...run, ...SPECS.singlet.half.slice(3)], neckShape: cut ? 'v' : own.ownNeck };
  }
  const tip = data.neckFront[0][1], top = data.neckFront.find(([, y]) => y >= 0.735)?.[0] ?? 0.1, xTop = Math.min(0.13, Math.max(0.06, top));
  const round = neck === 'round' ? bballRoundOutline('basketball-singlet') : null;
  const neckRun = round?.length
    ? [[0, round[0][1]], ...round.filter(([x], k) => x > 0.004 && k % 3 === 0), [xTop, 0.738]]
    : [[0, tip], [0.006, tip + ((0.738 - tip) * 0.006) / xTop], [xTop / 2, (tip + 0.738) / 2], [xTop, 0.738]];
  return { ...SPECS.singlet, half: [...neckRun, ...SPECS.singlet.half.slice(3)], neckShape: neck === 'round' ? 'round' : 'v' };
}
/** A made outline with its neck raised to the model's own back neck (data neckBack: [x, y] out from the middle). */
function withBackNeck(outline, front, back) {
  const at = (line, ax) => { let y = line[0][1]; for (const [x, v] of line) { if (x > ax) break; y = v; } return y; };
  const end = front.find(([, y]) => y >= 0.736)?.[0] ?? 0.12;
  return outline.map((p) => (Math.abs(p.x) <= end + 0.004 && p.y > 0.55 ? { x: p.x, y: Math.max(p.y, Math.min(at(back, Math.abs(p.x)), 0.746)) } : p));
}
// The Netball > Netball bibs tile (NBBIB 2026-11-13: its look's flag design.zoneColors.netballBib): the bib on its own
// model, netball-bib (its own round neck; a V cut in it, tripomesh.js); every other singlet keeps the made one.
const netballBib = () => (!layout || drawnOn('singlet') || FIT_MODELS.has('netball-bib')) /* FIXER21-FIT */ && HEX6.test(design.zoneColors?.netballBib ?? '');
// (FIXER30 21 Dec, tests -724: the Lacrosse pinnie's look (its side panels' colours zoneColors.flow / flowLight / flowDeep, jerseysweeps.js)
// on the netball bib's model prints from the model's flatPanel (tripomesh.js flatKey); the Netball bibs and uploads keep its flat.)
const bibPanels = () => !layout && HEX6.test(design.zoneColors?.flow ?? '') && HEX6.test(design.zoneColors?.flowLight ?? '') && HEX6.test(design.zoneColors?.flowDeep ?? '');
// The Football > Football jersey tile (SCJERSEY 2026-11-13: its look's flag design.zoneColors.scJersey): the Jersey garment
// alone (never in a kit, never on a print layout) on its own model, soccer-jersey (a V-neck with set-in sleeves, side panels
// and rolled cuffs). Every neck is built on the model (tripomesh.js): its own V, a deeper V cut in it, a round neck or a
// shallow V filled in with our own cloth and band.
const SC_JERSEY = 'soccer-jersey';
// (RUGBYV 2026-11-19, the user: the soccer-jersey model is retired: its flag scJersey now shows the Football jersey's new model,
// football-shirt, through the shared recipe (recipeFor), on the Jersey and in the Football Full kit.)
const scJerseyOn = () => false && (!layout || drawnOn('jersey')) && design.garment === 'jersey' && HEX6.test(design.zoneColors?.scJersey ?? '');
/* FIXER25-FIT */ // (A tile shown in the made shape (no model of its own) under an upload: its garment's own fitted model, so the
// upload keeps the garment and lands on it (the Football Track jacket tile turned into a singlet / tee). Never without an upload.)
const UPLOAD_MODELS = { trackjacket: 'track-jacket' };
const uploadModel = (part) => (part === design.garment && design.trackStyle !== 'hood' && FIT_MODELS.has(UPLOAD_MODELS[part]) ? UPLOAD_MODELS[part] : null);
const tripoOf = (part) => TRIPO_PARTS[part] ?? (part === 'singlet' && singletModel() ? singletModel() : part === 'jersey' && fbJerseyOn() ? FB_JERSEY : null) ?? (part === 'shorts' && rlShortsOn() ? RL_SHORTS : null) ?? (part === 'socks' && rlSocks() ? 'rugby-socks' : null) ?? (part === 'singlet' && netballBib() ? 'netball-bib' : null) ?? (part === 'jersey' && scJerseyOn() ? SC_JERSEY : null) ?? (part !== 'singlet' ? recipeFor(part) : null) ?? (layout ? uploadModel(part) : null) /* FIXER25-FIT */;
/**
 * A 'plain:' part key's colour by its chain (as texture.js paintModelSwatches chainHex: the first set of 'zone:<name>',
 * 'main', 'secondary', 'accent' or '#rrggbb'), for a painter that has no partColours (the hat painters: the helmet's face
 * mask, the bucket hat's cord; MODELQ8 2026-11-25); null for 'print' or any other key.
 */
function plainHex(key, design) {
  if (!key.startsWith('plain:')) return null;
  for (const c of key.slice(6).split('@')[0].split('|')) {
    if (c === 'print') return null;
    if (c === 'main') return design.main;
    if (c === 'secondary' || c === 'trim') return design.secondary;
    if (c === 'accent') return design.accent;
    if (HEX6.test(c)) return c;
    if (c.startsWith('zone:') && HEX6.test(design.zoneColors?.[c.slice(5)] ?? '')) return design.zoneColors[c.slice(5)];
  }
  return null;
}
/* FIXER29-AFC: the American football jersey model's inner collar line: the top edge of its inner neck piece (key k), per 10
 * degrees round the neck the highest point of that piece; drawn by the shader's nring as the inner collar, the rest of the piece
 * in the body's colour (rest); `front`: the neck's middle depth, behind which the collar reaches further (`back`). null when the piece is not found. */
function innerCollarRing(geo, k) {
  const P = geo?.getAttribute('position'), Q = geo?.getAttribute('piece'); if (!P || !Q) return null;
  const on = (i) => Math.round(Q.getX(i)) === k + 1 && Math.round(Q.getY(i)) === k + 1; let cx = 0, cz = 0, m = 0;
  for (let i = 0; i < P.count; i++) if (on(i)) { cx += P.getX(i); cz += P.getZ(i); m++; }
  if (m < 50) return null;
  cx /= m; cz /= m; const N = 72, top = new Array(N).fill(null);
  for (let i = 0; i < P.count; i++) { if (!on(i)) continue; const x = P.getX(i), y = P.getY(i), z = P.getZ(i), b = Math.floor((((Math.atan2(x - cx, z - cz) / (2 * Math.PI)) + 1) % 1) * N) % N; if (!top[b] || y > top[b][1]) top[b] = [x, y, z]; }
  /* FIXER30-AFC 21 Dec (client-1218 af-collar-inner-kinks-286): the highest points per 5 degrees, then a smooth line through
   * them (per 5 degrees a local straight-line fit over about 6 degrees each way), so the inner collar's lower edge has no kinks. */
  const pts = top.filter(Boolean).map(([x, y, z]) => [Math.atan2(x - cx, z - cz), Math.hypot(x - cx, z - cz), y]).sort((a, b) => a[0] - b[0]);
  if (pts.length < 48) return null;
  const ok = pts.filter((p, i) => p[2] >= (pts[(i + pts.length - 1) % pts.length][2] + pts[(i + 1) % pts.length][2]) / 2 - 0.003), sig = (6 * Math.PI) / 180, ring = [];
  for (let j = 0; j < N; j++) {
    const t = -Math.PI + (2 * Math.PI * j) / N; let s0 = 0, s1 = 0, s2 = 0, r0 = 0, r1 = 0, y0 = 0, y1 = 0;
    for (const [a, r, y] of ok) { const d = ((a - t + 3 * Math.PI) % (2 * Math.PI)) - Math.PI, w = Math.exp(-0.5 * (d / sig) ** 2); s0 += w; s1 += w * d; s2 += w * d * d; r0 += w * r; r1 += w * r * d; y0 += w * y; y1 += w * y * d; }
    const det = s0 * s2 - s1 * s1, fit = (v0, v1) => (det > 1e-12 ? (v0 * s2 - v1 * s1) / det : v0 / s0), r = fit(r0, r1);
    ring.push([cx + r * Math.sin(t), fit(y0, y1), cz + r * Math.cos(t)]);
  }
  return { key: k, ring: ring.map((p) => p.map((v) => Math.round(v * 1e5) / 1e5)), hw: INNER_COLLAR_HW, rest: true, front: Math.round(cz * 1e5) / 1e5, cx: Math.round(cx * 1e5) / 1e5, back: INNER_COLLAR_BACK };
}
/* FIXER29-AFC: the inner collar's reach from that line (model metres): medium width, about half the outer V's. */
const INNER_COLLAR_HW = 0.012;
/* FIXER29-AFC: how much wider it reaches at the back (it grows from the neck's middle depth backwards), where the outer and
 * inner collars lie on top of each other: the inner neck there shows only as collar, no navy slits between them. */
const INNER_COLLAR_BACK = 0.02;
/** The most parts per triangle a model may have (its partKeys): the print shader's part colours (addRelief). */
const PART_TINTS = 8;
/** The parts' colours (texture.js paintModelSwatches: model.partColours) into the print's own material (addRelief):
 * `inside` a little in shade. */
function tuckShortsUnderHem(sh, je, front = 0) { /* COORD-TUCK-BB2: front > 0: only within front rad of the front */ const gs = sh.rim.parent, gj = je.rim.parent, pj = je.tripo.geometry.getAttribute('position'), BINS = 48, hem = new Array(BINS).fill(Infinity); const bin = (x, z) => (((Math.round((Math.atan2(x, z) / (2 * Math.PI)) * BINS) % BINS) + BINS) % BINS); for (let i = 0; i < pj.count; i++) { const b = bin(pj.getX(i) * gj.scale.x, pj.getZ(i) * gj.scale.z), y = pj.getY(i) * gj.scale.y + gj.position.y; if (y < hem[b]) hem[b] = y; } const cut = hem.map((h, b) => Math.min(h, hem[(b + 1) % BINS], hem[(b + BINS - 1) % BINS]) + 0.003), done = new Set(); gs.traverse((o) => { const g = o.isMesh ? o.geometry : null, p = g?.getAttribute('position'), ix = g?.index; if (!p || !ix || p.count < 3000 || done.has(g)) return; done.add(g); const a = ix.array, Y = (v) => p.getY(v) * gs.scale.y + gs.position.y; for (let t = 0; t + 2 < a.length; t += 3) { const v = [a[t], a[t + 1], a[t + 2]], c = cut[bin((p.getX(v[0]) + p.getX(v[1]) + p.getX(v[2])) * gs.scale.x, (p.getZ(v[0]) + p.getZ(v[1]) + p.getZ(v[2])) * gs.scale.z)]; if (Number.isFinite(c) && (!front || Math.abs(Math.atan2(p.getX(v[0]) + p.getX(v[1]) + p.getX(v[2]), p.getZ(v[0]) + p.getZ(v[1]) + p.getZ(v[2]))) < front) && v.every((k) => Y(k) > c)) a[t + 1] = a[t + 2] = a[t]; } ix.needsUpdate = true; }); } /* FIXER7-TUCK-A */ // (FIXER7 2026-12-07, the Rugby Kit: its shorts' waistband showed through the V-neck jersey's front hem; the shorts' triangles wholly above the jersey's hem (per direction round the body, 3 mm over it) are not drawn in that kit; no shape or data changed.)
function paintPlains(part, design) {
  /* FIXER22-NB */ if (part.material.userData.b2Box) { const nb = part.material.userData.b2Box.value, m = (part.painter.marks ?? []).find((q) => q.key === `${part.painter.partName}_name`), fr = part.painter.frame, own = design.marks?.[`${part.painter.partName}_name`]?.color; if (m && fr && !layout) { const u = (x) => (m.side === 'back' ? 0.5 + (0.5 * (fr.maxX - x)) / fr.span : (0.5 * (x - fr.minX)) / fr.span), v = (y) => (y - fr.minY) / fr.span, hw = m.w / 2 + m.h * 0.15, hh = m.h / 2 + m.h * 0.15; nb.set(Math.min(u(m.x - hw), u(m.x + hw)), v(m.y - hh), Math.max(u(m.x - hw), u(m.x + hw)), v(m.y + hh)); const mz = part.painter.model?.marksZone, zc = mz ? design.zoneColors?.[mz] : null; part.material.userData.b2Ink.value.set(HEX6.test(zc ?? '') && (!HEX6.test(own ?? '') || /^#ffffff$/i.test(own)) ? zc : HEX6.test(own ?? '') ? own : design.accent ?? '#000000'); } else nb.set(2, 2, -1, -1); }
  if (part.modelCollar) part.modelCollar.group.children.forEach((o) => { if (o.isMesh && o.material.isMeshStandardMaterial && o.material.color && !o.geometry.type.startsWith('Cylinder')) o.material.color.set(layout ? part.layoutBand ?? part.layoutRim ?? design.secondary : design.parts?.collar?.colour ?? design.secondary); });
  const colours = part.painter.model?.partColours ?? [], tint = part.material.userData.partTint?.value;
  if (!tint) return;
  // (Under a design picture its own colours rule: no piece takes the Main's place on it, and a band takes the picture's
  // neck trim colour.)
  if (layout) part.material.userData.pieceMain?.value.setRGB(-9, -9, -9); else part.material.userData.pieceMain?.value.set(design.main ?? '#ffffff');
  part.tripo.partKeys.forEach((key, k) => {
    if (k >= PART_TINTS) return;
    /* FIXER22-RF */ { const rf = part.tripo.data?.raglanFlag, off = !!rf && !HEX6.test(design.zoneColors?.[rf] ?? ''); if (rf && key.endsWith('|raglan') && (off || layout)) { tint[k].set(1, 1, 1, 0); return; } if (off && key === part.tripo.data.seamHalves) { const c = new THREE.Color(design.accent ?? '#ffffff'); tint[k].set(c.r, c.g, c.b, 1); return; } }
    /* FIXER19-VL: the varsity model under a factory print layout: every part shows the layout's own piece (varsitylayout.js). */ if (layout && part.varsityLayout) { tint[k].set(1, 1, 1, 0); return; }
    // (No colour of its own ('area:<name>' the design does not colour): the cloth's print shows on that part.)
    // (A model's lips never take a colour of their own: they show what is round them. Under a design picture the parts'
    // colours are not painted (texture.js): the inside then takes the picture's inside colour.)
    if (colours[k] === null || key === 'lip') { tint[k].set(1, 1, 1, 0); return; }
    // (A model's sleeve pieces (part:leftSleeve / part:rightSleeve, RUGBYJ 2026-11-18) under a design picture: the picture's
    // own sleeves show there (QATEST / CLIENT598: a flat garment picture's navy sleeves came out in the body's colour).)
    if (layout && (key === 'part:leftSleeve' || key === 'part:rightSleeve')) { tint[k].set(1, 1, 1, 0); return; }
    if (layout && key === 'inside') { const c = new THREE.Color(part.layoutInside ?? design.main).multiplyScalar(0.9); tint[k].set(c.r, c.g, c.b, 1); return; }
    // (The American football jersey's inner neck piece (RUGBYJ item 227) under a design picture: the picture's inside colour.)
    if (layout && key.startsWith('part:innerNeck') && part.layoutInside) { const c = new THREE.Color(part.layoutInside); tint[k].set(c.r, c.g, c.b, 2); return; }
    // (The same jersey's side panel piece under a design picture: the picture shows there (data pictureSides, RUGBYJ item 228).)
    if (layout && key === 'part:sides' && part.tripo.data?.pictureSides) { tint[k].set(1, 1, 1, 0); return; }
    // (HOODIE 2026-11-19: the hoodie's rib bands ('plain:zone:rib...') take the picture's band colour; its hood, lining and cords the
    // picture's own colour.)
    // (FIXER38 24 Dec, client: "place sleeve trim here": a model's own arm bands or sleeve cuffs take the Sleeve trim colour,
    // design.parts.cuffs (Style › Sleeve trim), drawn whole in it; under a design picture its band colour, as the neck trim.)
    const sleeveTrim = (key === 'part:leftCuff' || key === 'part:rightCuff') && HEX6.test(design.parts?.cuffs?.colour ?? '') ? design.parts.cuffs.colour : null;
    const c = new THREE.Color(layout && key.startsWith('plain:') && !key.startsWith('plain:zone:rib') && part.layoutInside ? part.layoutInside : layout && (key.startsWith('plain:zone:rib') || key === 'collar' || key === 'waistband' || key === 'part:cuffs' || key === 'part:leftCuff' || key === 'part:rightCuff' || key === 'part:cuffs|collar' /* FIXER43 29 Dec: the AFL guernsey's arm hole bands, as its collar */) && (part.layoutBand ?? part.layoutRim) ? part.layoutBand ?? part.layoutRim : sleeveTrim ?? colours[k] ?? (part.garment.cap || part.garment.hat || HEX6.test(design.zoneColors?.varsityHoodie ?? '') ? plainHex(key, design) : null) ?? design.secondary);
    if (key === 'inside') c.multiplyScalar(0.9);
    // (On a model split into pieces (main.js `pieced`): a band (collar, waistband) one plain colour all over (w 2); any
    // other piece takes its colour where the print shows the Main (w 1).)
    // (and a trim named by its design part, 'part:<key>' (a hem band, cuffs), MODELQ2 2026-11-17)
    // (`bandShade` (RUGBYJ 2026-11-23, the football jersey, user 618): its collar band a little darker when it is the body's own
    // colour, so the neck band still reads as a band.)
    if (key === 'collar' && part.tripo.data?.bandShade && !layout && c.getHexString() === new THREE.Color(design.main ?? '#ffffff').getHexString()) c.multiplyScalar(0.72);
    tint[k].set(c.r, c.g, c.b, part.tripo.pieces && (key === 'collar' || key === 'waistband' || key.startsWith('part:') || key.startsWith('plain:')) ? 2 : 1);
    // (Its part's own look printed in it: its colour only where the print shows the Main, or the print itself: PATTERNDND-6.)
    if (!layout && !sleeveTrim) { const w = pieceTintW(part.painter, design, k, '#' + c.getHexString()); if (w !== null) tint[k].w = w; }
  });
  /* FIXER29-AFC */ if (part.material.userData.nrRest) { const own = design.parts?.innerNeck?.colour, c = new THREE.Color(design.main ?? '#ffffff'); part.material.userData.nrRest.value.set(c.r, c.g, c.b, !layout && HEX6.test(own ?? '') && own.toLowerCase() !== String(design.main ?? '').toLowerCase() ? 1 : 0); }
  /* FIXER12 */ if (part.material.userData.collarPic) part.material.userData.collarPic.value = layout && part.tripo?.data?.pictureSides && !part.varsityLayout?.fit /* FIXER21-FIT */ ? 1 : 0;
  /* FIXER17 */ if (part.material.userData.panelFill) part.material.userData.panelFill.value.set(layout ? part.painter?.layoutFill ?? design.main ?? '#ffffff' : '#ffffff');
  /* FIXER7-INK */ if (part.material.userData.pieceInk) { const hex = HEX6.test(design.patternColor ?? '') ? design.patternColor : design.secondary, ink = !layout && design.pattern && design.pattern !== 'None' && HEX6.test(hex ?? '') ? new THREE.Color(hex) : null, near = (t) => { const c = new THREE.Color(t.x, t.y, t.z).getHex(), i = ink.getHex(); return Math.hypot(((c >> 16) & 255) - ((i >> 16) & 255), ((c >> 8) & 255) - ((i >> 8) & 255), (c & 255) - (i & 255)) < 40; }; part.material.userData.pieceInk.value = ink && part.tripo.partKeys.some((key, k) => k < PART_TINTS && tint[k].w === 1 && near(tint[k])) ? 1 : 0; }
}

/** A strip line's normal at point `i` (data `n`): a point whose normal came out zero (HOODIE 2026-11-23: 14 such points on the
 * zip hoodie's zip line) takes the nearest point's good one, else +z. A zero normal on a lit strip (the zip's tape, teeth and
 * pull, a piping strip) made NaN in its shading, and the glow pass spread it over the whole frame: a fully black picture from
 * the front. */
function stripNormal(s, i) {
  const n = s.n.length / 3;
  for (let d = 0; d < n; d++) for (const j of d ? [i - d, i + d] : [i]) {
    if (j < 0 || j >= n) continue;
    const v = new THREE.Vector3(s.n[j * 3], s.n[j * 3 + 1], s.n[j * 3 + 2]);
    if (v.lengthSq() > 1e-6) return v.normalize();
  }
  return new THREE.Vector3(0, 0, 1);
}

/** A model's stitch lines (data `stitches`: [{ c: [x, y, z, ...] on the cloth, n: its normals, closed }]) as one mesh of thin
 * strips, `width` wide, lifted `lift` off the cloth, black at low opacity: the cloth under it a shade darker. */
function stitchStrips(stitches, width = 0.0016, lift = 0.0007) {
  const P = [], I = [], NN = [];
  for (const s of stitches) {
    const n = s.c.length / 3, at = (i) => [s.c[i * 3], s.c[i * 3 + 1], s.c[i * 3 + 2]], base = P.length / 3;
    for (let i = 0; i < n; i++) {
      const p = at(i), q = at(s.closed ? (i + 1) % n : Math.min(n - 1, i + 1)), o = at(s.closed ? (i - 1 + n) % n : Math.max(0, i - 1));
      const N = stripNormal(s, i), T = new THREE.Vector3(q[0] - o[0], q[1] - o[1], q[2] - o[2]);
      const side = new THREE.Vector3().crossVectors(T, N).normalize().multiplyScalar(width / 2), c = new THREE.Vector3(...p).addScaledVector(N, lift);
      P.push(c.x + side.x, c.y + side.y, c.z + side.z, c.x - side.x, c.y - side.y, c.z - side.z);
      NN.push(N.x, N.y, N.z, N.x, N.y, N.z);
    }
    for (let i = 0; i < (s.closed ? n : n - 1); i++) { const a = base + i * 2, b = base + ((i + 1) % n) * 2; I.push(a, a + 1, b, a + 1, b + 1, b); }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(NN, 3));
  geometry.setIndex(I);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.26, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  // (never picked by a click: the cloth under it is)
  mesh.raycast = () => {};
  mesh.renderOrder = 2;
  return mesh;
}

/** A model's printed piping (data `piping`: [{ c, n, closed }], RUGBYJ 2026-11-20, the rash guard's card: a thin line at
 * the neck's base): a 4 mm strip lying on the cloth along it, in the trim colour (paintAll), the model's shape unchanged.
 * Never picked by a click. */
function pipingStrip(lines, width = 0.004, lift = 0.0008) {
  const mesh = stitchStrips(lines, width, lift);
  mesh.material.dispose();
  mesh.material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  return mesh;
}

/** (FIXER33 22 Dec, tests -744: a model's own cord strip that stands in for its own drawcord (data `cords` with `asPiece`: the zip
 * hoodie's viewer-left cord, whose middle the model turns edge-on) drawn as a piece of that cord: by the cloth's own material,
 * each corner with the print place, shade and part of the nearest point of the cord's own cloth (its key's piece), so it takes
 * exactly that cord's colour, light and shine: plain colours, a pattern, and a design picture's colour there. A line's `w`
 * (metres per point) lets it end as the cord ends. Lifted `lift` off the cloth; never picked by a click. Null when the model
 * has no such piece (the plain strip is used then).) */
function cordPiece(cords, shape, material, keys, lift = 0.0014) {
  const k = (keys ?? []).indexOf(cords.key) + 1, at = shape.attributes, pc = at.piece, pk = at.partKey, sp = at.position, ix = shape.index;
  if (!k || !ix || !(pc || pk)) return null;
  const own = (v) => (pc ? Math.round(pc.getX(v)) === k && Math.round(pc.getY(v)) === k : Math.round(pk.getX(v)) === k);
  const P = [], N = [], I = [];
  for (const s of cords.lines) {
    const n = s.c.length / 3, pt = (i) => new THREE.Vector3(s.c[i * 3], s.c[i * 3 + 1], s.c[i * 3 + 2]), base = P.length / 3;
    for (let i = 0; i < n; i++) {
      const Nn = stripNormal(s, i), T = pt(Math.min(n - 1, i + 1)).sub(pt(Math.max(0, i - 1))), c = pt(i).addScaledVector(Nn, lift);
      const side = new THREE.Vector3().crossVectors(T, Nn).normalize().multiplyScalar((s.w?.[i] ?? cords.width ?? 0.005) / 2);
      P.push(c.x + side.x, c.y + side.y, c.z + side.z, c.x - side.x, c.y - side.y, c.z - side.z);
      N.push(Nn.x, Nn.y, Nn.z, Nn.x, Nn.y, Nn.z);
    }
    // (each pair of triangles facing out along the strip's normal: the cloth's material draws front faces only)
    for (let i = 0; i < n - 1; i++) { const a = base + i * 2, b = a + 2; I.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  // (the cord's own triangles near the strip: every corner of its piece)
  const box = new THREE.Box3().setFromArray(P).expandByScalar(0.02), v3 = (i) => new THREE.Vector3().fromBufferAttribute(sp, i), tris = [];
  for (let t = 0; t + 2 < ix.count; t += 3) {
    const a = ix.getX(t), b = ix.getX(t + 1), c = ix.getX(t + 2);
    if (own(a) && own(b) && own(c) && (box.containsPoint(v3(a)) || box.containsPoint(v3(b)) || box.containsPoint(v3(c)))) tris.push([a, b, c, new THREE.Triangle(v3(a), v3(b), v3(c))]);
  }
  if (!tris.length) return null;
  // (FIXER33-CORDIN 23 Dec: the cord's own cloth within 1 cm of its line is never the inside: the puffer's cords face the body
  // with their sides and backs, so the facing rule marked them inside, and under a design picture they showed the inside's
  // plain colour beside the strip.)
  const inn = at.inner;
  if (inn) {
    const C = cords.lines.flatMap((s) => Array.from({ length: s.c.length / 3 }, (_, i) => new THREE.Vector3(s.c[i * 3], s.c[i * 3 + 1], s.c[i * 3 + 2])));
    const seen = new Set();
    let n = 0;
    for (const t of tris) for (let j = 0; j < 3; j++) {
      const v = t[j];
      if (seen.has(v) || inn.getX(v) <= 0.5) continue;
      seen.add(v);
      const q = v3(v);
      if (C.some((c) => c.distanceToSquared(q) < 0.0001)) { inn.setX(v, 0); n++; }
    }
    if (n) inn.needsUpdate = true;
  }
  // (FIXER33-CORDEDGE 24 Dec: the cord's own cloth within 1 cm of its line marked as cord (attribute cordCloth: no edge light,
  // addRelief); the strip below takes the mark too.)
  {
    const C = cords.lines.flatMap((s) => Array.from({ length: s.c.length / 3 }, (_, i) => new THREE.Vector3(s.c[i * 3], s.c[i * 3 + 1], s.c[i * 3 + 2])));
    let ce = at.cordCloth;
    if (!ce) { ce = new THREE.BufferAttribute(new Float32Array(sp.count), 1); shape.setAttribute('cordCloth', ce); }
    const seen = new Set();
    for (const t of tris) for (let j = 0; j < 3; j++) { const v = t[j]; if (seen.has(v)) continue; seen.add(v); if (C.some((c) => c.distanceToSquared(v3(v)) < 0.0001)) ce.setX(v, 1); }
    ce.needsUpdate = true;
  }
  // (FIXER33-CORDONE 23 Dec: under an upload's fit (fitlayout.js) the cord's cloth is split into islands of the print, and a strip
  // corner on another island than its neighbours made a band of other print across the strip (the puffer's right cord, at its
  // top): there each strip takes its places from one connected piece of its cord's cloth, the one most of the strip lies on.)
  const one = !!shape.userData?.fitBase, up = new Map(), top = (x) => { let r = x; while (up.has(r) && up.get(r) !== r) r = up.get(r); up.set(x, r); return r; };
  if (one) {
    for (const t of tris) { const a = top(t[0]); for (let j = 1; j < 3; j++) { const b = top(t[j]); if (a !== b) up.set(b, a); } }
    for (const t of tris) t[4] = top(t[0]);
  }
  const W = [], p = new THREE.Vector3(), q = new THREE.Vector3(), cp = new THREE.Vector3(), bc = new THREE.Vector3();
  const nearest = (list) => { let best = Infinity, hit = list[0]; for (const t of list) { t[3].closestPointToPoint(p, q); const d = q.distanceToSquared(p); if (d < best) { best = d; hit = t; cp.copy(q); } } return hit; };
  let v0 = 0;
  for (const s of cords.lines) {
    const v1 = v0 + (s.c.length / 3) * 2;
    let mine = tris;
    if (one) {
      const votes = new Map();
      for (let v = v0; v < v1; v++) { p.fromArray(P, v * 3); const r = nearest(tris)[4]; votes.set(r, (votes.get(r) ?? 0) + 1); }
      const pick = [...votes.entries()].sort((x, y) => y[1] - x[1])[0][0];
      mine = tris.filter((t) => t[4] === pick);
    }
    for (let v = v0; v < v1; v++) {
      p.fromArray(P, v * 3);
      const hit = nearest(mine);
      if (!hit[3].getBarycoord(cp, bc)) bc.set(1, 0, 0);
      W.push([hit[0], hit[1], hit[2], bc.x, bc.y, bc.z]);
    }
    v0 = v1;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  for (const [name, a] of Object.entries(at)) {
    if (name === 'position' || name === 'normal') continue;
    const m = a.itemSize, out = new Float32Array(W.length * m);
    W.forEach(([i0, i1, i2, w0, w1, w2], v) => { for (let j = 0; j < m; j++) out[v * m + j] = w0 * a.getComponent(i0, j) + w1 * a.getComponent(i1, j) + w2 * a.getComponent(i2, j); });
    g.setAttribute(name, new THREE.BufferAttribute(out, m));
  }
  // (all of it the cord's own piece, never the inside's plain colour)
  if (g.attributes.piece) for (let v = 0; v < W.length; v++) g.attributes.piece.setXYZ(v, k, k, 0);
  if (!pc && g.attributes.partKey) g.attributes.partKey.array.fill(k);
  g.attributes.inner?.array.fill(0);
  g.attributes.cordCloth?.array.fill(1); /* FIXER33-CORDEDGE */
  g.setIndex(I);
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, material);
  mesh.receiveShadow = true;
  mesh.raycast = () => {};
  mesh.userData.asPiece = true;
  // (FIXER33-CORDFIT: the model geometry and the print places it was made from, for the uploads' fits: see after warpParts(); kept
  // off userData, which is copied as JSON.)
  mesh.cordFrom = { shape, uv: at.uv ?? null };
  // (drawn a hair nearer, as the other strips: the shared material's own setting put back after)
  let was = null;
  mesh.onBeforeRender = (r, sc, cam, geo, m) => { was = [m.polygonOffset, m.polygonOffsetFactor, m.polygonOffsetUnits]; Object.assign(m, { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }); };
  mesh.onAfterRender = (r, sc, cam, geo, m) => { if (was) [m.polygonOffset, m.polygonOffsetFactor, m.polygonOffsetUnits] = was; was = null; };
  return mesh;
}

/** A model's zip (data `zip`: [{ c, n }], the centre front's line from its own zip's slider down to the hem; MODELQ5
 * 2026-11-19, the Zip-up polo): our own tape (`tape`, 16 mm, the collar's colour: paintZip), metal teeth on it (`teeth`) and
 * a metal pull at its top (`pull`),
 * laid on the cloth along it, the model's shape unchanged and the print running under it. Never picked by a click. */
function zipStrips(lines) {
  const strip = (width, lift, step, upTo = Infinity) => {
    const P = [], N = [], UV = [], I = [];
    for (const s of lines) {
      const n = s.c.length / 3, at = (i) => new THREE.Vector3(s.c[i * 3], s.c[i * 3 + 1], s.c[i * 3 + 2]), base = P.length / 3;
      let len = 0;
      for (let i = 0; i < n; i++) {
        const p = at(i), T = at(Math.min(n - 1, i + 1)).sub(at(Math.max(0, i - 1)));
        if (i) len += p.distanceTo(at(i - 1));
        if (len > upTo + 0.002) break;
        const Nn = stripNormal(s, i);
        const side = new THREE.Vector3().crossVectors(T, Nn).normalize().multiplyScalar(width / 2), c = p.clone().addScaledVector(Nn, lift);
        P.push(c.x + side.x, c.y + side.y, c.z + side.z, c.x - side.x, c.y - side.y, c.z - side.z);
        N.push(Nn.x, Nn.y, Nn.z, Nn.x, Nn.y, Nn.z);
        UV.push(0, upTo < Infinity ? 1 - len / upTo : len / step, 1, upTo < Infinity ? 1 - len / upTo : len / step);
      }
      const m = (P.length / 3 - base) / 2;
      for (let i = 0; i < m - 1; i++) { const a = base + i * 2, b = base + (i + 1) * 2; I.push(a, a + 1, b, a + 1, b + 1, b); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
    g.setIndex(I);
    return g;
  };
  // (the teeth: one step is a tooth from each tape, side by side across the middle, half a step apart)
  const cv = document.createElement('canvas'); cv.width = 32; cv.height = 32;
  const g2 = cv.getContext('2d'); g2.fillStyle = '#ffffff'; g2.fillRect(1, 3, 19, 11); g2.fillRect(12, 19, 19, 11);
  const map = new THREE.CanvasTexture(cv); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  const tape = new THREE.Mesh(strip(0.016, 0.0012, 1), new THREE.MeshStandardMaterial({ color: 0x27282a, roughness: 0.85, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  const teeth = new THREE.Mesh(strip(0.0056, 0.0019, 0.0032), new THREE.MeshStandardMaterial({ color: 0xc9ccd1, map, alphaTest: 0.5, metalness: 0.7, roughness: 0.35, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }));
  // (the pull at the zip's top, as the model's own: the slider and its tab hanging down, 24 mm, metal)
  const cp = document.createElement('canvas'); cp.width = 32; cp.height = 64;
  const g3 = cp.getContext('2d'); g3.fillStyle = '#ffffff'; g3.beginPath(); g3.roundRect(2, 0, 28, 24, 5); g3.fill(); g3.beginPath(); g3.roundRect(9, 20, 14, 43, 5); g3.fill(); g3.clearRect(13, 46, 6, 10);
  const pmap = new THREE.CanvasTexture(cp); pmap.colorSpace = THREE.SRGBColorSpace; pmap.anisotropy = 4;
  const pull = new THREE.Mesh(strip(0.011, 0.0028, 1, 0.024), new THREE.MeshStandardMaterial({ color: 0xc9ccd1, map: pmap, alphaTest: 0.5, metalness: 0.75, roughness: 0.3, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 }));
  for (const m of [tape, teeth, pull]) { m.raycast = () => {}; m.renderOrder = 2; }
  return { tape, teeth, pull };
}
/** The zip's colours: its tape the collar's (under a design picture the picture's band colour), its teeth the zip's metal
 * (zoneColors.quarterZip, the polo looks' zip colour, else silver), as its pull. */
function paintZip(part, design) {
  // (FIXER38 23 Dec: a model whose collar is a plain colour area, 'plain:zone:collar|...' (the long-sleeve polo's: the School
  // Leavers' Zip-up leavers jersey), has its zip's tape in that colour too)
  const keys = part.tripo?.partKeys ?? [], colours = part.painter.model?.partColours ?? [], k = keys.includes('collar') ? keys.indexOf('collar') : keys.findIndex((x) => x.startsWith('plain:zone:collar|'));
  const band = layout ? part.layoutBand ?? part.layoutRim : null;
  // (HOODIE/MODELQ6 2026-11-20: a model with Zip colour pieces of its own (the zip hoodie's pocket zips, 'plain:zone:zip|...')
  // has its front zip's tape in that colour too)
  const kz = keys.findIndex((x) => x.startsWith('plain:zone:zip|'));
  part.zip.tape.material.color.set(band ?? (kz >= 0 && typeof colours[kz] === 'string' ? colours[kz] : k >= 0 && typeof colours[k] === 'string' ? colours[k] : design.secondary ?? '#27282a'));
  const metal = HEX6.test(design.zoneColors?.quarterZip ?? '') ? design.zoneColors.quarterZip : '#c9ccd1';
  part.zip.teeth.material.color.set(metal);
  part.zip.pull.material.color.set(metal);
}
/** (FIXER38 24 Dec) A model's own placket buttons: only on a tile whose look asks for them (zoneColors.placketButtons: the
 *  School Leavers' Button-up leavers jersey), in the placket's colour: its collar colour area's, as paintZip's tape (under a
 *  design picture the picture's band colour), else the Secondary. */
function paintPlacketButtons(part, design) {
  const b = part.placketButtons;
  b.visible = HEX6.test(design.zoneColors?.placketButtons ?? '');
  if (!b.visible) return;
  const keys = part.tripo?.partKeys ?? [], colours = part.painter.model?.partColours ?? [], k = keys.includes('collar') ? keys.indexOf('collar') : keys.findIndex((x) => x.startsWith('plain:zone:collar|'));
  const band = layout ? part.layoutBand ?? part.layoutRim : null;
  b.material.color.set(band ?? (k >= 0 && typeof colours[k] === 'string' ? colours[k] : HEX6.test(design.secondary ?? '') ? design.secondary : '#ffffff'));
}

/** The parts buildKit shows for a garment (shared with paintAll, which loads their models first: LAZY MODEL LOADING, RUGBYV
 *  2026-11-20; the models are no longer inside the page). */
function kitList(kind) {
  // A print layout brings its own parts (a raglan top, shorts or both); the garment chosen shows its top, its
  // shorts or the full kit.
  /* FIXER20-KT */ if (kitKeep()) { const was = layout; layout = null; try { return kitList(kind); } finally { layout = was; } }
  let list = PARTS[PARTS[kind] ? kind : 'jersey'];
  // The basketball shorts (the Basketball shorts tile, FN3 2026-10-30): the shorts with the royal blue band across their
  // side panels (design.zoneColors.bballBand) are cut long and loose as that picture, with its own print (bballshorts.js).
  if (kind === 'shorts' && !layout && /^#[0-9a-f]{6}$/i.test(design.zoneColors?.bballBand ?? '')) list = PARTS.bballshorts;
  // (The Basketball kit: the basketball singlet over the basketball shorts, both on their models: BBTILES.)
  if (kind === 'fullkit' && bballKitOn()) list = BBALL_KIT;
  // (The American Football Game Kit (zoneColors.afJersey): its jersey on the AF game jersey's model, CLIENTOPS 2026-11-23.)
  if (kind === 'fullkit' && !layout && HEX6.test(design.zoneColors?.afJersey ?? '')) list = list.map((p) => (p === 'jersey' ? 'nfljersey' : p));
  // (FIXER28 16 Dec, client 1215: a Full kit whose look sets a full-length pants model's flag (the Game Kit's zoneColors.afPants)
  // shows those pants (their model, as the Game Pants tile) in place of its shorts, as the kit's picture)
  if (kind === 'fullkit' && !layout && recipeFor('trackpants')) list = list.map((p) => (p === 'shorts' ? 'trackpants' : p));
  // (Ready-made full-length pants and leggings added by the shared recipe (MODELQ2 2026-11-16: models with part
  // 'trackpants' and garment 'shorts'): a Shorts tile whose look sets such a model's flag shows those pants alone, as the
  // track pants' part and print (trackpants.js), on their own model.)
  if (kind === 'shorts' && !layout && recipeFor('trackpants')) list = ['trackpants'];
  // The Tracksuit tiles (FN10 2026-11-02, the user: their pictures show the jacket and matching pants): the track jacket
  // over its track pants (trackpants.js), shown by the look's pants stripe colour (design.zoneColors.pantsStripe).
  if (kind === 'trackjacket' && !layout && /^#[0-9a-f]{6}$/i.test(design.zoneColors?.pantsStripe ?? '')) list = ['trackpants', 'trackjacket'];
  // (The Hooded Tracksuits (zoneColors.zipHoodie): the zip hoodie's model over the tracksuit pants' model, CLIENTOPS 2026-11-23.)
  if (kind === 'trackjacket' && !layout && design.trackStyle === 'hood' && HEX6.test(design.zoneColors?.zipHoodie ?? '')) list = ['trackpants', 'ziphoodie'];
  if (layout && !varsityLayoutOn(kind) /* FIXER19-VL */ && kind !== 'socks' && kind !== 'skirt' && kind !== 'cap' && kind !== 'five-panel-cap' && kind !== 'bucket-hat' && kind !== 'beanie') {
    // A garment drawing is of one top (the one it was checked as).
    const own = layout.drawing ? [layout.garment] : layoutParts(layout.panels);
    const pick = kind === 'fullkit' ? own : kind === 'shorts' || kind === 'bballshorts' ? own.filter((p) => p === 'shorts') : own.filter((p) => p !== 'shorts');
    list = pick.length ? pick : own;
  }
  return list;
}

function buildKit(kind) {
  // A print layout brings its own parts (a raglan top, shorts or both); the garment chosen shows its top, its
  // shorts or the full kit.
  const list = kitList(kind);
  // A layout's shorts are training shorts (cut like its leg pieces), so the key says which; a drawing's top is the
  // garment itself, cut like the drawing when it can be (drawnCut).
  const cut = layout?.drawing ? layout.cut : null;
  // The track jacket's style (design.trackStyle: its stand-up collar or a hood) is part of its cut.
  const trackHood = design.trackStyle === 'hood';
  // The Full kit picture (FN6 2026-10-30): its jersey with a round crew neck, shown by its look (design.zoneColors.crewNeck).
  const crewKit = !layout && list.includes('jersey') && HEX6.test(design.zoneColors?.crewNeck ?? '');
  // The polo pictures (FN6 2026-10-30): a black stand-up mock collar over a quarter zip, shown by its look
  // (design.zoneColors.quarterZip, the zip's colour).
  const zipPolo = !layout && /^#[0-9a-f]{6}$/i.test(design.zoneColors?.quarterZip ?? '');
  // The Rugby League socks (FN7 2026-10-30, user: a real split toe, as the client's picture): the socks with the toe
  // line (design.zoneColors.sockToeLine) have the big toe in its own pocket (socks.js split).
  const splitToe = list.includes('socks') && HEX6.test(design.zoneColors?.sockToeLine ?? '');
  // Garment style › Neck style (design.neck, necks.js): a part's neck cut round or V (null: the garment's own). Not on a
  // print layout or garment drawing (their own neck).
  // (The basketball singlet: always its model's own V, BBSINGLET 2026-11-13; its made singlet (the print's pattern and the
  // 2D panels) is cut to a V to match.)
  // (The football jersey's model: its own round neck, or (zoneColors.fbV, the Rugby League Jersey) a V cut in it as the
  // made jersey's own: fbNeck, the model's neck: null its own round, 'own', 'v' or 'shallow' cut in it, tripomesh.js.)
  const fbj = list.includes('jersey') && fbJerseyOn(), fbV = fbj && HEX6.test(design.zoneColors?.fbV ?? '');
  useRaglanJersey(fbj);
  // (The basketball singlet: its model's own V, or our round neck filled in on it (tripomesh.js roundFill).)
  // (A recipe model: its own neck as it is (null), another chosen one built on it (tripomesh.js vOf).)
  const recipeNeck = (p) => { const m = RECIPE_MODELS[tripoOf(p)]; return m ? ((n) => (n && n !== m.ownNeck && m.necks?.[n] ? n : null))(neckShape(p, design, m.ownNeck)) : undefined; };
  // (User 2026-11-16, AGENT-RULES 4: the soccer jersey shows its model's own neck only, nothing cut; other neck styles come
  // later, laid on top. (The basketball singlet and netball bib keep their necks as passed on -330.))
  const OWN_NECK_ONLY = { 'soccer-jersey': null };
  const necks = list.map((p) => (layout ? null : Object.hasOwn(OWN_NECK_ONLY, tripoOf(p) ?? '') ? OWN_NECK_ONLY[tripoOf(p)] : recipeNeck(p) !== undefined ? recipeNeck(p) : p === 'singlet' && bballSinglet() ? (neckShape(p, design, 'v') === 'round' ? 'round' : 'v') : neckShape(p, design, p === 'jersey' && (crewKit || (fbj && !fbV)) ? 'round' : undefined)));
  const fbNeck = fbj ? ((n) => (n === 'round' ? null : n ?? (fbV ? 'own' : null)))(necks[list.indexOf('jersey')]) : null;
  // A rugby jersey's collar from the library and its fit (Garment style, rugbycollars.js): on the jersey only.
  // (The soccer jersey's model, SCJERSEY: its neck built on the model (tripomesh.js fillNeck); no library collar pieces, no fit.)
  const scj = list.includes('jersey') && scJerseyOn();
  useModelPanels(scj ? window.TRIPO_MESHES?.[SC_JERSEY]?.panels : null);
  // (The football jersey's model: every library collar made on it: its neck cut in the model, the band's stripes and tips
  // on its own band or our binding (texture.js), its prints, and its own pieces (a fold-down or wing collar sewn on at the
  // band's foot, the band then left off; buttons) on the model: tripomesh.js surface, buildCollarParts.)
  // (A jersey on a model added by the shared recipe (the Rugby League jersey, RUGBYJ 2026-11-18): its own collar and shape only.)
  const recipeJersey = list.includes('jersey') && !!RECIPE_MODELS[tripoOf('jersey') ?? ''];
  // (The client's collar styles on the Rugby League jersey's model (picture 611, RUGBYJ 2026-11-19): design.neck one of
  // modelcollars.js MODEL_COLLARS; Warrior and anything else: the model's own stand-up collar.)
  const mCollar = recipeJersey && tripoOf('jersey') === 'rugby-jersey' ? modelCollarOf(design) : null;
  const collar = !layout && list.includes('jersey') && !scj && !recipeJersey ? rugbyCollar(design) : null;
  const fit = !layout && !fbj && !scj && !recipeJersey && list.includes('jersey') && (design.fit === 'classic' || design.fit === 'tight') ? design.fit : null;
  // (The made tee's old picture cuts (teeFlare, teeLong) are gone: every tee is on its ready-made model, MODELQ5 2026-11-18.)
  // (FX-V 2026-11-02: the NFL varsity tile (zoneColors.varsityBoxy): a wide, boxy jacket, its sleeves down to the hem
  // and deep rib cuffs and waistband, as its picture: DT11.)
  // (Not on the varsity's ready-made model (CLIENTOPS 2026-11-23): its shape is final.)
  const varsityBoxy = list.includes('varsity') && !tripoOf('varsity') && HEX6.test(design.zoneColors?.varsityBoxy ?? '');
  // (FX-R, DT10: the rugby jersey tile (look rugbyTile, zoneColors.sweep): sleeves standing out, the body flaring to the
  // hem, as its picture. The Football / Rugby playing shorts (zoneColors.shortsPlain): a rounder, narrower hem, no
  // drawcord; zoneColors.shortsNarrow: the rugby shorts' narrower waist.)
  // (Not on a jersey on its ready-made model (the RL Kit's, RUGBYJ): the model's own shape.)
  const rugbyCut = !layout && list.includes('jersey') && !recipeJersey && HEX6.test(design.zoneColors?.sweep ?? '');
  const plainShorts = !layout && HEX6.test(design.zoneColors?.shortsPlain ?? '') ? (HEX6.test(design.zoneColors?.shortsNarrow ?? '') ? 'n' : 'p') : '';
  const noCord = !!plainShorts || rugbyCut;
  useModelHem(list.includes('shorts') && rlShortsOn() ? RL_HEM : null);
  // (The basketball singlet's model: its own side insert and hem as the Side panels and Hem areas: zones.js.)
  const bbName = list.includes('singlet') ? singletModel() : null, bbData = bbName && tripoReady(bbName) ? window.TRIPO_MESHES[bbName] : null;
  useModelTop(bbData?.insert ? { insert: bbData.insert, hemTop: bbData.hemTop } : null);
  const key = (splitToe ? 'split:' : '') + (zipPolo && (list.includes('polo') || list.includes('pocketpolo')) ? 'zip:' : '') + (layout && !layout.drawing ? 'layout:' : '') + list.join('+') + (cut ? `:cut:${layout.key}` : '') + (list.includes('trackjacket') && trackHood ? ':hood' : '') + (crewKit ? ':crew' : '') + (necks.some(Boolean) ? `:neck:${necks.join(',')}` : '') + (collar ? `:collar:${collar.id}` : '') + (fit ? `:fit:${fit}` : '') + (kind === 'five-panel-cap' ? ':five' : '') + (kind === 'beanie' && HEX6.test(design.zoneColors?.beanieOne ?? '') ? ':nopom' : '') + (list.includes('trackpants') && HEX6.test(design.zoneColors?.sideBlade ?? '') ? ':jog' : '') + (rugbyCut ? ':rugcut' : '') + (plainShorts ? `:plain${plainShorts}` : '') + (varsityBoxy ? ':boxy' : '') + (list.includes('jersey') && HEX6.test(design.zoneColors?.wingCollar ?? '') ? ':soccer' : '') + (list.includes('nfljersey') && HEX6.test(design.zoneColors?.badge ?? '') ? ':game' : '') + (list.some((p) => tripoOf(p) && tripoReady(tripoOf(p))) ? `:tripo${list.map((p) => tripoOf(p) ?? '').join(',')}` : '') + (mCollar ? `:mc:${mCollar}` : '') + (fbj ? `:fbj:${fbNeck ?? 'round'}${design.fit === 'tight' ? ':pro' : ''}` : '') + (list.some((p) => tripoOf(p) === 'netball-bib') && bibPanels() ? ':pinflat' : '') + areaMapTag(); // MODEL-PAINTER: + areaMapTag()
  if (key === currentKind) return;
  // (Set when the kit is built, at the end: a build that throws half way is made again by the next design instead of
  // being taken as built, which left a half-made kit until another garment was chosen: LIVEFIX L1 2026-11-12.)
  currentKind = null;
  const geometries = new Set();
  // (The mannequin's finishes are kept: made once, so their shaders are not compiled again on every change.)
  kit.traverse((o) => { if (o.isMesh) { geometries.add(o.geometry); [o.material].flat().forEach((m) => { if (m.userData.keep) return; m.map?.dispose(); if (m.normalMap?.userData.own) m.normalMap.dispose(); m.dispose(); }); } });
  geometries.forEach((geometry) => geometry.dispose());
  parts.forEach((part) => { part.texture.dispose(); part.varsity?.finish.dispose(); part.leather?.dispose(); });
  kit.clear();
  parts = [];
  let base = 0;
  for (const [index, partKind] of list.entries()) {
    // (A part on its model under a design picture keeps the made shape its model was mapped onto: the picture is laid onto
    // that, never a cut like the drawing's.)
    const onModel = !!layout && !!tripoOf(partKind);
    const own = cut && partKind === layout.garment && !onModel ? cut : null;
    const neck = necks[index], rugby = partKind === 'jersey' ? collar : null;
    // A layout's tee over its shorts (shown bigger, below) hangs a little fuller at the hem, over their waistband.
    const over = partKind === 'raglan' && layout && list.includes('shorts') ? { ...SPECS.raglan, hemFlare: 0.09 } : null;
    // (The crew-neck jersey: the tee's neck on the jersey's raglan body; its fabric lies smoother, fewer creases and less
    // relief, as the Full kit picture's matt knit.)
    const style = (partKind === 'polo' || partKind === 'pocketpolo') && zipPolo ? { ...SPECS[partKind], rim: { ...SPECS[partKind].rim, width: 0.03, stand: 0.021 }, crease: 0.45, relief: 0.6 } : partKind === 'trackjacket' && trackHood ? (list.includes('trackpants') ? SPECS.trackjacketHoodSuit : SPECS.trackjacketHood) : partKind === 'trackjacket' && list.includes('trackpants') ? SPECS.trackjacketSuit : partKind === 'shorts' && plainShorts ? plainShortsSpec(plainShorts === 'n') : partKind === 'varsity' && varsityBoxy ? { ...((s) => ({ ...s, half: [...VARSITY_BOXY.vNeck, ...s.half.slice(3)] }))(longTee(SPECS.varsity, VARSITY_BOXY.sleeve)), neckLine: VARSITY_BOXY.neckLine, varsityV: { placketTop: VARSITY_BOXY.placketTop, topSnap: VARSITY_BOXY.topSnap }, neck: VARSITY_BOXY.neck, rim: VARSITY_BOXY.rim, varsityRib: VARSITY_BOXY.rib, varsityCollarSqueeze: 0, varsityCollarSmooth: true } : partKind === 'jersey' && crewKit ? { ...SPECS.jersey, half: SPECS.tee.half, neck: SPECS.tee.neck, rim: SPECS.tee.rim, crew: true, crease: 0.45, relief: 0.6 } : null;
    // Look 2: the drape and wrinkles of worn cloth (otherwise the garment as before).
    // (The football jersey's model: the made crew-neck jersey under it, its V (if any) the one cut in the model.)
    const fbSpec = partKind === 'jersey' && fbj ? (fbNeck ? neckCut('jersey', FB_SPEC, fbNeck === 'own' ? 'v' : fbNeck, tripoReady(FB_JERSEY) ? tripoNeckOutline(FB_JERSEY, fbNeck) : null) : roundBack('jersey', FB_SPEC)) : null;
    // (The basketball singlet's model: the made singlet under it cut with the model's own neck as unrolled on its
    // pattern (data neckFront), so the print's edge and the 2D panels are its V: BBSINGLET.)
    const bbSpec = partKind === 'singlet' && bbData?.neckFront ? bballSingletSpec(bbData, neck, bbName) : null;
    // (The soccer jersey's model: the made jersey under it (its own V, round back: the model was mapped onto it); a round
    // neck or shallow V cut on it as chosen (the model's filled in to match, tripomesh.js fillNeck). Its V-neck is the
    // model's own V.)
    const scNeck = partKind === 'jersey' && scj && (neck === 'round' || neck === 'shallow') ? neck : null;
    const scSpec = partKind === 'jersey' && scj ? (scNeck ? neckCut('jersey', SPECS.jersey, scNeck) : roundBack('jersey', SPECS.jersey)) : null;
    const garment = bbSpec ? buildGarment('singlet', { spec: bbSpec, detail: LOOK2 }) : fbSpec ? buildGarment('jersey', { spec: fbSpec, detail: LOOK2 }) : scSpec ? buildGarment('jersey', { spec: scSpec, detail: LOOK2 }) : partKind === 'socks' ? buildSocks({ detail: LOOK2, split: splitToe }) : partKind === 'bballshorts' ? buildBballShorts({ detail: LOOK2 }) : partKind === 'trackpants' ? buildTrackPants({ detail: LOOK2, jogger: HEX6.test(design.zoneColors?.sideBlade ?? '') }) : partKind === 'skirt' ? buildSkirt({ detail: LOOK2 }) : partKind === 'cap' ? buildCap({ detail: LOOK2, five: kind === 'five-panel-cap' }) : partKind === 'bucket-hat' ? buildBucketHat({ detail: LOOK2 }) : partKind === 'beanie' ? buildBeanie({ detail: LOOK2, pom: !HEX6.test(design.zoneColors?.beanieOne ?? '') }) : buildGarment(partKind === 'shorts' && layout ? 'trainingShorts' : partKind, { spec: rugbyJerseyCut(partKind, rugbyCut, soccerCut(partKind, design, neck || rugby || (fit && partKind === 'jersey') ? fitSpec(collarSpec(neckCut(partKind, own ?? over ?? style ?? SPECS[partKind], neck), rugby), partKind === 'jersey' ? fit : null) : layout && !onModel ? own ?? over ?? style : roundBack(partKind, own ?? over ?? style ?? SPECS[partKind]))), detail: LOOK2 });
    const painter = new KitPainter(garment.frame, garment.outline, printSize(partKind), partKind);
    if (kind === 'five-panel-cap') painter.five = true;
    if (own) painter.cut = layout.key;
    if (partKind === 'jersey' && crewKit) painter.crewNeck = true;
    if (partKind === 'varsity' && varsityBoxy) painter.varsityBoxy = true;
    // A neck cut to another shape: its collar's seam and stitching follow it (texture.js tailoring).
    if (neck && !fbSpec && (!scSpec || scNeck)) Object.assign(painter, { neckShape: neck, crewNeck: neck === 'round', vNeck: neck !== 'round', neckTip: garment.neckTip ?? null });
    // The football jersey's model: raglan seams, its neck band and our V binding printed from a swatch (no painted collar
    // trim), the print carried past the pattern's outline, the cuffs of its look (texture.js).
    if (fbSpec) {
      Object.assign(painter, { raglan: true, swatch: FB_SWATCH, fbCuffs: { stripe: FB_CUFF_STRIPE }, bleed: true, crewNeck: !fbNeck });
      if (fbNeck) Object.assign(painter, { neckShape: fbNeck === 'own' ? 'v' : fbNeck, vNeck: true, neckTip: garment.neckTip ?? null });
    }
    painter.neckEdge = garment.neckEdge;
    painter.backOutline = garment.backOutline;
    painter.backNeckEdge = garment.backNeckEdge;
    if (rugby) painter.rugbyCollar = rugby;
    // The finished edges (the hem follows a leg's side split), the waistband's width and the places a print
    // layout's pieces are matched to.
    painter.edgeMask = garment.edges;
    painter.rimWidth = garment.rimWidth;
    painter.points = garment.points;
    // The fabric as worn: a garment drawing keeps its shapes on it (layout-warp.js).
    painter.surface = garment.surface;
    // ?hq=1: the jersey's fabric is the HQ model, printed from this jersey's atlas (hq.js).
    let hq = null;
    if (HQ && partKind === 'jersey' && window.HQ_JERSEY && !neck && !rugby && !fit) {
      // (A cut it cannot be laid onto keeps our own jersey.)
      try { hq = hqJersey(garment, own ?? SPECS.jersey); } catch (error) { console.warn('HQ jersey:', error); }
    }
    // A ready-made model (tripomesh.js): the part's printed shape, and the form and neck label under it, from the model.
    // (Never the old made shape for a garment that has its model (the client refused it, 2026-11-12): without the model's
    // data the design is not put on and the host says why. Its data is in the page, so this does not happen.)
    const model = tripoOf(partKind);
    if (model && !tripoReady(model)) throw new Error('The 3D model of this garment did not load.');
    // (A neck chosen in the Style panel cuts the model's own neck: the netball dress's V, tripomesh.js cutNeck.)
    const tripo = model ? tripoGarment(model, garment, fbSpec ? fbNeck : scSpec ? scNeck : neck, { dropBand: !!(fbSpec && rugby?.fold), flatKey: model === 'netball-bib' && bibPanels() ? 'flatPanel' : null }) : null;
    // Apply the Game Pants lining after the print warp has read the original atlas mask.
    if (model === 'afootball-pants' && tripo?.data.liningTriangles) {
      const { geometry } = tripo;
      const index = geometry.index.array;
      const inner = geometry.getAttribute('inner');
      const lining = atob(tripo.data.liningTriangles);
      for (let t = 0; t < index.length / 3; t++) {
        if (!(lining.charCodeAt(t >> 3) & (1 << (t & 7)))) continue;
        for (let k = 0; k < 3; k++) inner.setX(index[t * 3 + k], 1);
      }
    }
    // (The football jersey's model: how far out its band reaches, for a collar's tips: texture.js.)
    if (fbSpec && tripo) painter.bandReach = tripo.bandReach;
    // (The basketball singlet on its model: its painter prints the model's bindings' and inside's plain colours and none of
    // the made singlet's neck trim, hem band or side strips: texture.js `model`.)
    if (tripo && partKind === 'singlet') {
      // (The basketball singlet's model: its insert, its matt mesh and its own back neck on the pattern (data neckBack),
      // for the print's edge and the 2D panels; the netball bib's: its areas.)
      painter.model = bbData ? { swatch: tripo.data.swatch, insert: tripo.data.insert ?? null, matte: true } : { swatch: tripo.data.swatch, areas: tripo.data.areas ?? null, ...(tripo.data?.narrowEdge ? { narrowEdge: true } : {}) /* FIXER17h: the bib's data narrowEdge (no edge light on its folded side openings) */ };
      if (bbData?.neckBack) painter.backOutline = withBackNeck(garment.outline, bbData.neckFront, bbData.neckBack);
    }
    // (The soccer jersey's model, SCJERSEY: as the singlet's, its neck band (and our band on a filled neck), its cuff bands and
    // its hem's inside printed plain from its swatches; on its back the 3DEEZI wordmark as the name line and the "3" mark
    // above it: texture.js `brandBack`.)
    if (tripo && scSpec) painter.model = { swatch: tripo.data.swatch, brandBack: true };
    // (A model with its parts per triangle: the painter paints none of the made garment's trims and gives the parts' colours.)
    // (A collar style laid on the model: its own collar (and a V's cloth) not drawn: addRelief.)
    const mcData = partKind === 'jersey' && mCollar && tripo?.data?.neckRing ? tripo.data : null;
    if (tripo?.partKeys) painter.model = { ...(painter.model ?? { swatch: [] }), keys: tripo.partKeys, pieces: !!tripo.pieces, /* FIXER33-CORDEDGE */ ...(tripo.data?.cords?.asPiece ? { cordCloth: true } : {}), /* FIXER43-CORDFLAT */ ...(tripo.data?.cords?.asPiece && tripo.data?.cords?.flat ? { cordFlat: true } : {}), ...(tripo.data?.brandBack ? { brandBack: true } : {}), ...(tripo.data?.insideCloth ? { insideCloth: true } : {}), ...(tripo.data?.backPlain ? { backPlain: true } : {}), /* FIXER44-PIN */ ...(Array.isArray(tripo.data?.plainInKeys) ? { plainInKeys: tripo.data.plainInKeys } : {}), /* FIXER30-POI */ ...(tripo.data?.pieceOverInner ? { pieceOverInner: true } : {}), ...(tripo.data?.madeAreas ? { madeAreas: true } : {}), ...(tripo.data?.ownPlacket ? { ownPlacket: true } : {}), ...(tripo.data?.ownPiping ? { ownPiping: true } : {}), ...(tripo.data?.ownSleeves ? { ownSleeves: true } : {}), /* FIXER22-MZ */ ...(tripo.data?.marksZone ? { marksZone: String(tripo.data.marksZone) } : {}), ...(tripo.data?.drawn ? { drawn: tripo.data.drawn } : {}), ...(tripo.data?.ownPocket ? { ownPocket: true } : {}), ...(tripo.data?.narrowEdge ? { narrowEdge: true } : {}), ...(tripo.data?.tintBlend ? { tintBlend: true } : {}), ...(tripo.data?.ownEdge ? { ownEdge: true } : {}), ...(tripo.data?.numberAt ? { numberAt: tripo.data.numberAt } : {}), ...(tripo.data?.slab ? { slab: tripo.data.slab } : {}), ...(tripo.data?.nring ? { nring: tripo.data.nring } : {}), ...(tripo.data?.band2 && tripo.geometry?.getAttribute('band2') ? { band2: +tripo.data.band2.key, ...(tripo.data.band2.keyL ? { band2L: +tripo.data.band2.keyL } : {}) } : {}), ...(tripo.data?.band3 && tripo.geometry?.getAttribute('band3') ? { band3: +tripo.data.band3.key } : {}), ...(tripo.data?.flatB && tripo.data?.flatS ? { altUv: true } : {}), ...(tripo.data?.inkSwap ? { inkSwap: true } : {}), ...((tripo.data?.seamHalves || (tripo.data?.seamPrint && !tripo.data?.flatB)) && tripo.geometry?.getAttribute('uvBody') ? { seamHalves: true } : {}), ...(tripo.data?.matte ? { matte: true } : {}), ...(tripo.data?.insideBehind ? { insideBehind: +tripo.data.insideBehind } : {}), ...(tripo.data?.partForward ? { partForward: tripo.data.partForward } : {}) };
    // (A model split into its pieces: its shape, for each part's own look inside its own pieces, PATTERNDND-5 piecepaint.js.)
    /* FIXER17 */ if (painter.model && tripo?.partKeys && tripo?.panelSeams) painter.model.panelSeams = tripo.panelSeams;
    /* FIXER17b */ if (painter.model && tripo?.partKeys && tripo?.picZone) painter.model.picZone = tripo.picZone;
    /* FIXER29-AFC */ if (painter.model && tripo?.partKeys && !painter.model.nring) { const k = tripo.partKeys.indexOf('part:innerNeck|main'); if (k >= 0 && k < PART_TINTS) { tripo.innerCollarRing ??= innerCollarRing(tripo.geometry, k); if (tripo.innerCollarRing) painter.model.nring = tripo.innerCollarRing; } }
    if (tripo?.pieces) painter.pieceGeometry = tripo.geometry;
    if (tripo?.geometry?.getAttribute('inner')) painter.innerPlain = true;
    if (tripo?.geometry?.getAttribute('uvHalf') && tripo.data?.halfCut) painter.halfCut = tripo.data.halfCut;
    /* FIXER28-EC */ painter.edgeCut = !!tripo?.geometry?.getAttribute('cutD');
    /* FIXER17c */ painter.sideFold = tripo?.sideFold ?? null;
    /* FIXER17d */ painter.hipGap = tripo?.hipGap ?? null;
    /* FIXER20-PW */ painter.printWarp = tripo?.printWarp ?? null; painter.warpPrint = painter.printWarp ? (back) => warpPrintHalf(painter, back) : null;
    if (mcData && painter.model?.keys) painter.model.collarHide = { keys: [painter.model.keys.indexOf('collar'), painter.model.keys.findIndex((k) => k.startsWith('part:collarBand'))], v: modelCollarV(mcData, mCollar) };
    // (The Rugby League shorts' model: its own waistband, printed from the waist down the made rib's width: texture.js.)
    if (tripo && partKind === 'shorts' && !tripo.partKeys) painter.modelBand = (garment.points?.CF?.[1] ?? 0.35) - garment.rimWidth;
    // (The Rugby League socks on their model: their welt's seam lower, sockprint.js sockTailoring.)
    if (tripo && partKind === 'socks') painter.sockModel = true;
    // (RUGBYJ 2026-12-03, item 197: the ready-made beanie model has no pom-pom: none of the made beanie's pom-pom print (its
    // trim fill and yarn strands reached the model's crown as a dotted trim line and light strokes: beanieprint.js).)
    if (tripo && partKind === 'beanie') painter.noPom = true;
    // (RUGBYJ 2026-12-03, item 174: the track pants model: its front and back print halves meet along a line that zig-zags over
    // its triangles near the side seam, so the side stripe's edge there showed big teeth: the stripe reaches over that line on
    // both pieces (trackpants.js), its two edges each on one half.)
    if (tripo && model === 'track-pants') painter.pantsModel = true;
    // (RUGBYJ 2026-12-03, item 181: the netball bib model (Lacrosse pinnie, bibs): no default back name (texture.js): its back is open
    // there, so only cut bits of it showed on the back neck strip.)
    if (tripo && model === 'netball-bib') painter.bibModel = true;
    /* FIXER17e */ painter.bibClear = tripo && model === 'netball-bib' && tripo.data?.bibClear?.r > 0 ? tripo.data.bibClear : null;
    const shape = hq?.geometry ?? tripo?.geometry ?? garment.geometry;
    // (The dress's painter then follows the model's own seams and trims: netballdress.js useDressShape.)
    if (partKind === 'netball-dress') useDressShape(tripo?.layout ?? null);
    const texture = new THREE.CanvasTexture(painter.canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const partMaterial = material.clone();
    partMaterial.map = texture;
    // The netball dress (ND1): its print lifted a little by its own light, so its blues read as bright as the client's
    // evenly lit picture even on the side away from the studio's key light (its black stays black).
    if (garment.kind === 'netball-dress') {
      partMaterial.emissiveMap = texture;
      partMaterial.emissive.setRGB(1, 1, 1);
      partMaterial.emissiveIntensity = 0.36;
      // (ND2: almost no grey sheen on it, so its strips stay saturated from the side too.)
      partMaterial.sheen = 0;
      // (FN12: less sky reflection too: it lifted the lit side's cyan pale, DT10.)
      partMaterial.envMapIntensity = (partMaterial.envMapIntensity ?? 1) * 0.5;
      // (Less white shine on it, so its cyan stays deep on the side the key light falls on: DT8.)
      partMaterial.specularIntensity = 0.15;
    }
    // The compression top (FM print 2026-10-30): its print lifted by its own light too, so its azure panels, piping and
    // the chest logo read as deep and as bright as on the client's evenly lit picture on both sides (its black stays a
    // neutral black, 19-28 as the picture's).
    if (partKind === 'compression') {
      partMaterial.emissiveMap = texture;
      partMaterial.emissive.setRGB(1, 1, 1);
      partMaterial.emissiveIntensity = 0.45;
    }
    // The socks (FN10 2026-11-02, tester DT10): less shine, so the top of the foot under the overhead lights stays as
    // black as the shin (the pictures' 13-28), not grey-blue (their knit has no sheen either: render-quality.js sockrib).
    if (garment.socks) partMaterial.specularIntensity = 0.3;
    // (The Rugby League socks' model, RGSOCKS 2026-11-13: their print lifted a little by its own light, as the dress's, so
    // the navy and the yellow "3" read as the client's evenly lit booklet picture.)
    if (garment.socks && tripo) {
      partMaterial.emissiveMap = texture;
      partMaterial.emissive.setRGB(1, 1, 1);
      partMaterial.emissiveIntensity = 0.35;
    }
    // (The basketball shorts: a matte knit, its fold ridges not shining: BSF 2026-11-05.)
    if (garment.bball) Object.assign(partMaterial, { specularIntensity: 0.15, sheen: 0, envMapIntensity: 0.45 });
    // (The basketball singlet's model: a matt polyester mesh, no glossy streaks at low and side angles: BBSINGLET.)
    if (painter.model?.matte) Object.assign(partMaterial, { specularIntensity: 0.3, envMapIntensity: 0.55 });
    // (The Rugby League shorts' model too: its inner legs and the roll above its hem bindings turn away from the stage,
    // where the reflected light made a pale glow: MODELTEST 2026-11-13.)
    if (tripo && partKind === 'shorts') Object.assign(partMaterial, { specularIntensity: 0.15, envMapIntensity: 0.45 });
    addRelief(partMaterial, painter);
    const group = new THREE.Group();
    // The inside of the fabric, seen through the neck, hem and cuffs: the garment's own colour in shade (paintAll).
    const inside = new THREE.MeshStandardMaterial({ color: 0x5a6068, roughness: 0.95, vertexColors: true, side: THREE.BackSide });
    // (The basketball singlet's model has its own facings just inside its cloth: the cloth's own inside drawn a little
    // further back, so the two never flicker through each other as blotches (user 2026-11-13, image 540).)
    if (painter.model?.insert) Object.assign(inside, { polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 8 });
    // (A model split into pieces (MODELQ4): its lips are printed on both faces by the print (addRelief), so the inside is not
    // drawn on them.)
    const insideLip = painter.model?.pieces ? painter.model.keys.indexOf('lip') + 1 : 0;
    if (insideLip && painter.model?.insideCloth) inside.visible = false;
    // (A collar style on the model (RUGBYJ 2026-11-19): its own collar not drawn from inside either: the collar's inner layer
    // is wound inward, so that layer's outer face is drawn by this material.)
    const mcIn = painter.model?.pieces && painter.model.collarHide ? painter.model.collarHide : null;
    // (A model whose inner cloth layer crosses out through its outer cloth in places (data `insideBehind`, metres, FIXER5
    // 2026-12-02, item 141: the RU jersey's dot on the back of the right sleeve): its inside drawn that far further back along
    // each view ray (depth only, nothing moves on screen), so the outer cloth wins where the two layers touch or cross.)
    const inBehind = +(painter.model?.insideBehind ?? 0);
    // (FIXER43-CORDIN2 28 Dec: a model's drawcords marked flat (data cords.flat: the Puffer jacket): the cords' own cloth (attribute
    // cordCloth, cordPiece) draws no inside: the Puffer's right cord's top end is a flap folded onto itself, one layer a hair in front
    // of the other, and that layer's inside showed through as a grey-blue tip seen from the side.)
    const inCord = !!painter.model?.cordFlat;
    if (insideLip || mcIn || inBehind || inCord) {
      inside.customProgramCacheKey = () => `inside-lips${insideLip}${mcIn ? `-mc${mcIn.keys.join('_')}${mcIn.v ? `v${mcIn.v.apexY.toFixed(4)}_${mcIn.v.slope.toFixed(4)}` : ''}` : ''}${inBehind ? `-behind${inBehind.toFixed(4)}` : ''}${inCord ? '-cf43' : ''}`;
      inside.onBeforeCompile = (shader) => {
        if (inBehind) shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
	gl_Position = projectionMatrix * vec4( mvPosition.xyz + normalize( mvPosition.xyz ) * ${inBehind.toFixed(4)}, 1.0 );`);
        if (insideLip) {
          shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float partKey;\nvarying float vPartKey;').replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvPartKey = partKey;');
          shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vPartKey;').replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n\tif ( abs( vPartKey - ${insideLip}.0 ) < 0.5 ) discard;`);
        }
        if (inCord) {
          shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float cordCloth;\nvarying float vCordIn;').replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvCordIn = cordCloth;');
          shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vCordIn;').replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n\tif ( vCordIn > 0.5 ) discard;');
        }
        if (mcIn) {
          shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 piece;\nvarying vec3 vPiece;\nvarying vec3 vMcPos;').replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvPiece = piece;\n\tvMcPos = position;');
          shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPiece;\nvarying vec3 vMcPos;').replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>${mcDiscard(mcIn)}`);
        }
      };
    }
    group.add(new THREE.Mesh(shape, inside));
    // A part's glow (a tap, the part chosen in the host's part panel, a drag over it): the same surface, lit through
    // the part's mask (KitPainter.partMask), drawn over the fabric; hidden until used, never picked or captured.
    const glow = new THREE.Mesh(shape, new THREE.MeshBasicMaterial({ color: 0x9ff6ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    glow.userData.glow = true;
    glow.visible = false;
    glow.renderOrder = 5;
    // (The basketball singlet's model: its inside (facings, hem turned up) in a plain material of its own, one even colour
    // (paintAll: the Reverse side's, else the Main): tripomesh.js insideGroup.)
    const insideFront = tripo?.insideGroup ? new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, vertexColors: true }) : null;
    // (A model with its parts per triangle (tripomesh.js partKeys, MODELQ 2026-11-16): each part (neck band, armhole bands,
    // panels, hem, inside...) in its own flat colour, set with the print (paintPlains), so a trim's colour ends exactly on
    // the model's own edge: drawn by the print's own material (addRelief, MODELQ3: not separate materials).)
    const plains = tripo?.partKeys ? true : null;
    const fabric = new THREE.Mesh(shape, insideFront ? [partMaterial, insideFront] : partMaterial);
    fabric.userData.part = parts.length;
    fabric.castShadow = true;
    fabric.receiveShadow = true;
    group.add(fabric);
    // (A model's stitch lines (its data's `stitches`, RUGBYJ 2026-11-18, the user: the rugby jersey's neck seam, collar edge,
    // cuff and hem stitching as its pictures 592 / 600 / 601): thin strips laid just on the cloth, a little darker than the
    // cloth under them, whatever its colour or print; the model's shape is unchanged.)
    if (tripo?.data?.stitches) group.add(stitchStrips(tripo.data.stitches));
    // (A model's printed piping (data `piping`, RUGBYJ 2026-11-20): coloured in paintAll.)
    const piping = tripo?.data?.piping ? pipingStrip(tripo.data.piping) : null;
    if (piping) group.add(piping);
    // (A model's drawcords of our own (data `cords`, FIXER6 2026-11-26, item 191: the puffer jacket's cords were partly the
    // cloth itself): straight strips laid on the cloth, in the colour of the cords' own part (paintAll).)
    // (FIXER33 22 Dec, tests -744: a strip with `asPiece` drawn as a piece of its own cord: cordPiece.)
    const cordStrips = tripo?.data?.cords?.lines?.length ? (tripo.data.cords.asPiece ? cordPiece(tripo.data.cords, shape, partMaterial, tripo.partKeys) : null) ?? pipingStrip(tripo.data.cords.lines, tripo.data.cords.width ?? 0.005, 0.0014) : null;
    if (cordStrips) { cordStrips.userData.key = tripo.data.cords.key; group.add(cordStrips); }
    // (A model's zip (its data's `zip`, MODELQ5 2026-11-19, the Zip-up polo: its own short neck zip carried on straight down
    // the centre front to the hem, the user's mockup 612): our own tape and metal teeth laid on the cloth, the print under it.)
    const zip = tripo?.data?.zip ? zipStrips(tripo.data.zip) : null;
    if (zip) group.add(zip.tape, zip.teeth, zip.pull);
    // (MODELQ7 2026-11-25: a model's own snap buttons (data `snaps`): our press studs on the cloth, item 159.)
    const snaps = tripo?.data?.snaps?.length ? snapButtons(tripo.data.snaps) : null;
    if (snaps) group.add(snaps);
    // (FIXER38 24 Dec: a model's own placket buttons (data `buttons`), shown on a tile that asks for them: paintPlacketButtons.)
    const pButtons = tripo?.data?.buttons?.length ? placketButtons(tripo.data.buttons) : null;
    if (pButtons) group.add(pButtons);
    // (The collar style's own pieces on the model, in the collar's colour (paintPlains).)
    const modelCollar = mcData ? buildModelCollar(mCollar, mcData, shape, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, side: THREE.DoubleSide })) : null;
    if (modelCollar) group.add(modelCollar.group);
    // The netball dress's V-neck: our own binding along the V cut in its model (tripomesh.js cutNeck), in the print's
    // neck binding colour.
    if (tripo?.collar) {
      const collar = new THREE.Mesh(tripo.collar, partMaterial);
      collar.userData.part = parts.length;
      collar.castShadow = true;
      collar.receiveShadow = true;
      group.add(collar);
      // (The basketball singlet's round neck band: its inside too, so nothing shows through it from within.)
      if (painter.model?.insert) group.add(new THREE.Mesh(tripo.collar, inside));
    }
    // The pocket polo's chest pocket: its own piece of the same printed fabric, standing off the front.
    // (Not on a ready-made model: the Polo with pocket's model has its own pocket pieces, POCKETPOLO 2026-11-25.)
    if (garment.pocket && !tripo) {
      const pocket = new THREE.Mesh(garment.pocket, partMaterial);
      pocket.userData.part = parts.length;
      pocket.castShadow = true;
      pocket.receiveShadow = true;
      group.add(pocket);
    }
    // Hoodies: heavy brushed fleece (matt, a soft sheen, hardly any knit showing), the lined hood, the kangaroo pocket,
    // rib cuffs and waistband, the zip and the hood's drawstring (hoodie.js).
    let hoodie = null;
    // (Not on the hoodie's ready-made model: its hood, pocket, rib bands and cords are its own, HOODIE 2026-11-19.)
    if (garment.hoodie && !tripo) {
      const h = garment.hoodie;
      // (FX-H 2026-11-02, DT11: smooth matt fabric as the pictures, not fuzzy fleece.)
      partMaterial.roughness = 0.9;
      partMaterial.sheen = 0.08;
      partMaterial.sheenRoughness = 0.8;
      partMaterial.normalScale.set(0.04, 0.04);
      const add = (mesh, pick = false) => { if (pick) mesh.userData.part = parts.length; mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh); return mesh; };
      // The hood: printed outside (its atlas piece), its lining inside.
      const liningFront = new THREE.MeshStandardMaterial({ roughness: 0.92, vertexColors: true });
      const liningBack = liningFront.clone();
      liningBack.side = THREE.BackSide;
      const outerBack = partMaterial.clone();
      outerBack.side = THREE.BackSide;
      addRelief(outerBack, painter);
      // Stand and roll: lining towards the neck, outer fabric outside; the fall: outer fabric outside, lining under.
      add(new THREE.Mesh(h.hood.geometry, [liningFront, partMaterial]), true);
      add(new THREE.Mesh(h.hood.geometry, [outerBack, liningBack]), true);
      const channel = add(new THREE.Mesh(tubeAlong(h.hood.channel, 0.0042), new THREE.MeshStandardMaterial({ roughness: 0.9 })));
      add(new THREE.Mesh(h.pocket, partMaterial), true);
      ribMap ??= ribNormalMap();
      // (FN5 2026-10-30: the body fabric's cool sheen, so the black rib stays a neutral black under the warm key light, as
      // the pictures: it showed brown.)
      const rib = new THREE.MeshPhysicalMaterial({ roughness: 0.92, sheen: 0.2, sheenRoughness: 0.8, sheenColor: 0x9fb4c6, side: THREE.DoubleSide, normalMap: ribMap, normalScale: new THREE.Vector2(0.85, 0.85) });
      h.ribs.forEach((g) => add(new THREE.Mesh(g, rib)));
      if (h.zip) group.add(h.zip.group);
      const cords = buildHoodCords({ sampleFront: h.sampleFront }, h.hood.eyelets);
      group.add(cords.group);
      painter.pieces = [{ back: true, outline: h.hood.piece }];
      hoodie = { lining: [liningFront, liningBack], channel: channel.material, rib, zip: h.zip, cords };
    }
    // The track jacket: smooth polyester (a little gloss, a fine knit), its stand-up collar (printed outside, lined) or
    // the zip hoodie's hood and drawstring, rib cuffs and hem band, the front zip and its garage, the pocket zips.
    let track = null;
    // (A track jacket on its 3D model (tracksuit-jacket, track-jacket): the model is the whole jacket, none of the made
    // jacket's own pieces are built over it: MODELQ5 2026-11-20.)
    if (garment.track && !tripo) {
      const t = garment.track;
      partMaterial.roughness = 0.55;
      partMaterial.sheen = 0.5;
      partMaterial.sheenRoughness = 0.5;
      partMaterial.normalScale.set(0.2, 0.2);
      const add = (mesh, pick = false) => { if (pick) mesh.userData.part = parts.length; mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh); return mesh; };
      const liningFront = new THREE.MeshStandardMaterial({ roughness: 0.8, vertexColors: true });
      const liningBack = liningFront.clone();
      liningBack.side = THREE.BackSide;
      let channel = null, cords = null, garage = null;
      if (t.collar) {
        add(new THREE.Mesh(t.collar.geometry, [partMaterial, liningFront]), true);
        add(new THREE.Mesh(t.collar.geometry, [liningBack, liningBack]));
        painter.pieces = [{ back: true, outline: t.collar.piece }];
      } else {
        const outerBack = partMaterial.clone();
        outerBack.side = THREE.BackSide;
        addRelief(outerBack, painter);
        add(new THREE.Mesh(t.hood.geometry, [liningFront, partMaterial]), true);
        add(new THREE.Mesh(t.hood.geometry, [outerBack, liningBack]), true);
        channel = add(new THREE.Mesh(tubeAlong(t.hood.channel, 0.0042), new THREE.MeshStandardMaterial({ roughness: 0.75 }))).material;
        cords = buildHoodCords({ sampleFront: t.sampleFront }, t.hood.eyelets);
        group.add(cords.group);
        painter.pieces = [{ back: true, outline: t.hood.piece }];
      }
      painter.trackHood = !t.collar;
      ribMap ??= ribNormalMap();
      const rib = new THREE.MeshPhysicalMaterial({ roughness: 0.85, sheen: 0.3, sheenRoughness: 0.7, side: THREE.DoubleSide, normalMap: ribMap, normalScale: new THREE.Vector2(0.7, 0.7) });
      t.ribs.forEach((g) => add(new THREE.Mesh(g, rib)));
      group.add(t.zip.group);
      t.pocketZips.forEach((z) => group.add(z.group));
      if (t.garage) {
        garage = add(new THREE.Mesh(t.garage.geometry, new THREE.MeshPhysicalMaterial({ roughness: 0.55, sheen: 0.5, sheenRoughness: 0.5 })));
        garage.position.copy(t.garage.position);
        garage.quaternion.copy(t.garage.quaternion);
        garage = garage.material;
      }
      track = { lining: [liningFront, liningBack], rib, zips: [t.zip, ...t.pocketZips], garage, channel, cords };
    }
    // The varsity jacket (varsity.js): a wool body and leather sleeves (one fabric, its finish map making the sleeves
    // and welts smoother, with a clear coat), the placket and welt pockets, rib collar, cuffs and waistband printed
    // from their own atlas pieces (with their stripes), the snaps and the quilted lining inside.
    let varsity = null;
    // (On the varsity's ready-made model (CLIENTOPS 2026-11-23) none of these made pieces: the model has its own.)
    if (garment.varsity && !tripo) {
      const v = garment.varsity;
      const finish = finishMap(painter);
      partMaterial.roughness = 1;
      partMaterial.roughnessMap = finish;
      partMaterial.clearcoat = 0.4;
      partMaterial.clearcoatRoughness = 0.38;
      partMaterial.clearcoatMap = finish;
      partMaterial.sheen = 0.3;
      partMaterial.sheenRoughness = 0.75;
      partMaterial.normalScale.set(0.12, 0.12);
      const add = (mesh) => { mesh.userData.part = parts.length; mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh); return mesh; };
      add(new THREE.Mesh(v.placket, partMaterial));
      v.welts.forEach((w) => add(new THREE.Mesh(w, partMaterial)));
      varsityRib ??= varsityRibMap();
      const rib = new THREE.MeshPhysicalMaterial({ map: texture, roughness: 0.92, sheen: 0.2, sheenRoughness: 0.8, side: THREE.DoubleSide, normalMap: varsityRib, normalScale: new THREE.Vector2(0.85, 0.85) });
      v.ribs.forEach((g) => add(new THREE.Mesh(g, rib)));
      const snaps = new THREE.MeshStandardMaterial({ roughness: 0.26, metalness: 0.55 });
      group.add(buildSnaps(v.snaps, snaps));
      painter.pieces = v.pieces;
      painter.ribPieces = v.pieces;
      inside.map = quiltMap();
      inside.needsUpdate = true;
      varsity = { rib, snaps, finish };
    }
    // Collar rib or waistband along the top opening (a hoodie's neck is under its hood).
    const rim = new THREE.Mesh(
      // (A flat band of the body's fabric, the compression top's, lies almost flat: a thin fold, no rib's fullness.)
      buildCollar(garment.neck, partKind === 'shorts' || !!garment.bball || !!garment.pants, garment.rimWidth, garment.rimFlat ? 0.4 : LOOK2 ? 1.6 : 1, garment.rimStand, garment.rimOne),
      new THREE.MeshPhysicalMaterial({ roughness: 0.9, reflectivity: .2, sheen: 0.15, side: THREE.DoubleSide, sheenColor: new THREE.Color(0x7092a4), normalMap: knit, normalScale: new THREE.Vector2(.17, .17) }),
    );
    group.add(rim);
    // Look 2: the rib's soft sheen catches the studio's light along the collar (or waistband), and its knit shows as
    // fine ribs across the band (about 3 mm apart round the neck).
    if (garment.rimFlat) Object.assign(rim.material, { roughness: 0.84, sheen: 0.28, sheenRoughness: 0.7 });
    else if (LOOK2) {
      Object.assign(rim.material, { roughness: 0.78, sheen: 0.38, sheenRoughness: 0.5 });
      ribMap ??= ribNormalMap();
      const ribs = ribMap.clone();
      ribs.userData.own = true;   // this collar's own copy, freed with the kit
      ribs.repeat.set(partKind === 'shorts' || garment.bball || garment.pants ? 260 : 150, 1);
      ribs.needsUpdate = true;
      rim.material.normalMap = ribs;
      rim.material.normalScale.set(0.75, 0.75);
    }
    // (The netball dress's scoop neck is bound and rolled as its armholes are: no collar rib.)
    // (The basketball shorts: their band is printed on the shorts themselves, flush, with its ruching in the relief: BSF.)
    // (A ready-made model has its own bound neck: no collar rib.)
    rim.visible = !tripo && !garment.bball && !hoodie && !track && !varsity && !garment.socks && !garment.skirt && !garment.cap && !garment.hat && garment.kind !== 'netball-dress';
    // The HQ jersey's own collar piece, in the collar rib's material.
    if (hq?.collar) { rim.geometry.dispose(); rim.geometry = hq.collar; }
    // Tops: the 3DEEZI neck label inside the back neck (label.js).
    // (No size label in the shooting shirt's neck: its picture has none; FN5, tester DT8.)
    const label = partKind === 'shorts' || partKind === 'shooting-shirt' || garment.socks || garment.bball || garment.pants || garment.skirt || garment.cap || garment.hat ? null : buildLabel(modelCollar && tripo?.wearer ? { ...tripo.wearer, neck: modelCollar.neck } : tripo?.wearer ?? garment);
    // Shorts: the drawstring out of the front of the waistband.
    // (None on the Rugby League shorts' model: its waistband has none.)
    const cord = garment.drawstring && !noCord && !(tripo && partKind === 'shorts') ? buildDrawstring(garment) : null;
    if (cord) group.add(cord.group);
    // The cap's eyelets: metal grommets round its air holes (cap.js).
    if (garment.trims && !tripo) group.add(garment.trims);   // (MODELQ7: a headwear model has its own eyelets, none of the made cap's)
    // A layout's training shorts are shown longer than their flat pattern (as on the client's mock-ups), and as much
    // wider and deeper: the same proportions, only bigger.
    // The cap is shown a little larger than life (cap.js CAP_DISPLAY), so it fills the stage as the others do.
    const stretch = partKind === 'shorts' && layout ? 1.12 : garment.display ?? 1;
    group.scale.setScalar(stretch);
    // (FN13, DT10: the Game Jersey picture (zoneColors.badge) is cut much wider over the shoulder pads than tall.)
    if (partKind === 'nfljersey' && HEX6.test(design.zoneColors?.badge ?? '')) group.scale.x *= NFL_GAME_WIDE; else if (partKind === 'nfljersey' && HEX6.test(design.zoneColors?.vInsert ?? '')) group.scale.y *= 1.045; // (FN15, user 2026-11-04: the Practice Jersey longer, h/w 1.58 -> 1.65)
    // (FN13, DT11 on -227: the rugby / netball / NFL training tees' pictures are wide, boxy tees (h/w about 1.02).)
    // (The football jersey's model in its Pro fit (Garment style › Fit, design.fit 'tight'; its own shape is the Regular): a
    // little slimmer across and front to back, its height kept; the form inside it with it.)
    if (fbSpec && design.fit === 'tight') { group.scale.x *= 0.95; group.scale.z *= 0.96; }
    // (FX-H 2026-11-02, DT11: the hoodies broader from the front, as the pictures (the form's shoulders fix the cut's width).)
    if ((partKind === 'hoodie' || partKind === 'ziphoodie') && !tripo) group.scale.x *= 1.11; if (partKind === 'hoodie' && !tripo) group.scale.y *= 1.05; // (FN14: the lower hood's height back) // (FN13, DT11 on -230/-231: wider, h/w 1.20)
    if (partKind === 'bballshorts' && list.includes('singlet')) { } /* COORD-BB-SMALLER width+depth only, 8% (user: 'lower size width'; -648's uniform 5% lowered the waistband, tester FAIL); height and place unchanged; (client 11 Dec: 'lower size a little' so the Basketball kit's shorts sit inside the singlet's hem; 5%) */
    if (partKind === 'varsity' && varsityBoxy) { group.scale.x *= VARSITY_BOXY.wide; group.scale.z *= VARSITY_BOXY.wide; group.scale.y *= VARSITY_BOXY.tall; }
    // In a full kit the jersey sits over the shorts' waistband.
    // Look 2: a garment shown on a form with legs (the netball dress) stands a little higher (garment.js lift).
    group.position.y = base + (LOOK2 ? garment.lift : 0);
    // (The tracksuit's jacket over its pants' waistband, FN10.)
    base += partKind === 'shorts' || partKind === 'trackpants' || partKind === 'bballshorts' ? garment.frame.maxY * stretch - (partKind === 'trackpants' ? 0.09 : partKind === 'bballshorts' ? 0.08 /* COORD-BB-LOWER (user 11 Dec: the Basketball kit's waistband still showed at the side under the singlet's hem): the singlet a little lower over the shorts */ : 0.06) : 0;
    kit.add(group);
    group.add(glow);
    parts.push({ snaps, plains, insideFront, painter, texture, rim, cord, garment, material: partMaterial, inside, label, hoodie, track, varsity, hq, glow, tripo, zip, modelCollar });
    parts[parts.length - 1].piping = piping;
    parts[parts.length - 1].cordStrips = cordStrips;
    parts[parts.length - 1].placketButtons = pButtons;
  }
  // American Football Game Kit only: both ready-made pieces are worn by one player. The pants model is naturally
  // much broader at its waistband than the jersey model is at its hem, and the generic full-kit stack puts the jersey
  // above that band. Display transforms bring their join to one body: shoulder-pad jersey wider/longer and lowered over
  // a narrower, slightly shorter pair of Game Pants. Standalone Game Jersey / Game Pants never enter this branch.
  if (kind === 'fullkit' && !layout && HEX6.test(design.zoneColors?.afJersey ?? '') && HEX6.test(design.zoneColors?.afPants ?? '')) {
    const pants = parts.find((p) => p.tripo?.data === window.TRIPO_MESHES?.['afootball-pants']);
    const jersey = parts.find((p) => p.tripo?.data === window.TRIPO_MESHES?.['afootball-jersey']);
    if (pants && jersey) {
      pants.rim.parent.scale.set(0.82, 0.90, 0.88);
      jersey.rim.parent.scale.set(1.07, 1.15, 1.10);
      jersey.rim.parent.position.y = 0.83;
    }
  }
  { const sh = parts.find((p) => p.painter.partName === 'shorts' && p.tripo), je = parts.find((p) => p.painter.kind === 'jersey' && p.tripo?.data && p.tripo.data === window.TRIPO_MESHES?.['rugby-vneck-jersey']); if (sh && je && sh.tripo.data === window.TRIPO_MESHES?.[RL_SHORTS]) tuckShortsUnderHem(sh, je); } /* FIXER7-TUCK-B */
  { const sh = parts.find((p) => p.tripo?.data && p.tripo.data === window.TRIPO_MESHES?.['basketball-shorts']), je = parts.find((p) => p.tripo?.data && p.tripo.data === window.TRIPO_MESHES?.['basketball-singlet']); if (sh && je && sh !== je && sh.rim && je.rim) { tuckShortsUnderHem(sh, je, 0.95); { const gs = sh.rim.parent, gj = je.rim.parent, pj = je.tripo.geometry.getAttribute('position'), BINS = 48, hem = new Float32Array(BINS).fill(9); const bin = (x, z) => (((Math.round((Math.atan2(x, z) / (2 * Math.PI)) * BINS) % BINS) + BINS) % BINS); for (let i = 0; i < pj.count; i++) { const b = bin(pj.getX(i) * gj.scale.x, pj.getZ(i) * gj.scale.z), y = pj.getY(i) * gj.scale.y + gj.position.y; if (y < hem[b]) hem[b] = y; } const cut = Float32Array.from(hem, (h, b) => Math.min(h, hem[(b + 1) % BINS], hem[(b + BINS - 1) % BINS])); const gS = gs.scale.clone(), gP = gs.position.clone(); gs.traverse((o) => { if (!o.isMesh || !o.material) return; for (const m of (Array.isArray(o.material) ? o.material : [o.material])) { const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey; m.onBeforeCompile = function (sd, r) { if (prev) prev.call(this, sd, r); sd.uniforms.bbHem = { value: cut }; sd.uniforms.bbS = { value: gS }; sd.uniforms.bbP = { value: gP }; sd.vertexShader = sd.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBbK;\nuniform vec3 bbS;\nuniform vec3 bbP;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n\tvBbK = transformed * bbS + bbP;'); sd.fragmentShader = sd.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vBbK;\nuniform float bbHem[ 48 ];').replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n\t{ float bbA = atan( vBbK.x, vBbK.z ); int bbB = int( mod( floor( bbA / 6.2831853 * 48.0 + 0.5 ), 48.0 ) ); if ( abs( bbA ) < 1.45 && vBbK.y > bbHem[ bbB ] ) discard; }'); }; m.customProgramCacheKey = function () { return (prevKey ? prevKey.call(this) : '') + '-bbhem'; }; m.needsUpdate = true; } }); } } /* COORD-BB-CLIP (user: no bit of the Basketball kit shorts may show over the singlet; tester -652): in that kit only, the shorts are cut off per pixel exactly at the singlet's hem line at the front and sides (shape unchanged, nothing moved); full width again (the 8% narrowing showed the waistband from below at the sides) */ } /* COORD-TUCK-BB (client 11 Dec: the Basketball kit's shorts waistband showed through the singlet's front; the Rugby Kit's tuck) */
  dressParts(true);
  frameKit();
  // The labels after framing (the camera frames the kit as it is without them).
  parts.forEach((part) => { if (part.label) part.rim.parent.add(part.label); });
  // The football / hockey jersey's wing collar (wingcollar.js), shown by its look (design.zoneColors.wingCollar).
  parts.forEach((part) => { if (part.painter.kind === 'jersey' && !layout && !part.hq && !part.tripo) { part.wing = buildWingCollar(part.garment.neck); part.rim.parent.add(part.wing.group); } });
  // A rugby collar's own pieces (rugbycollars.js): a fold-down collar (over the band, which it hides) and its buttons.
  parts.forEach((part) => {
    if (!part.painter.rugbyCollar) return;
    // (On a ready-made model (the football jersey's): its pieces sewn on the model where the pattern puts them.)
    // (Its fold-down and wing collars: their own pieces shaped to the model's neck (fbjersey.js); the buttons as ever.)
    const collar = part.painter.rugbyCollar, on = part.tripo ? { neckEdge: part.garment.neckEdge, neckTip: part.garment.neckTip, surface: part.tripo.surface } : part.garment;
    part.rugby = { collar, ...buildCollarParts(on, part.tripo && collar.fold ? { ...collar, fold: false } : collar) };
    if (part.tripo && collar.fold) { const f = buildModelFoldCollar(part.tripo, collar, collar.placket ? 0.019 : 0.004); part.rugby.group.add(f.group); Object.assign(part.rugby, { fold: f.fold, pipe: f.pipe }); }
    if (part.tripo && collar.wing) { part.wing = buildModelWing(part.tripo); part.rim.parent.add(part.wing.group); }
    part.rim.parent.add(part.rugby.group);
    if (part.rugby.collar.fold) part.rim.visible = false;
  });
  // Look 2: the mannequin under the kit and its stand into the podium, also after framing (never picked).
  if (LOOK2) dressMannequin(list);
  currentKind = key;
}

/**
 * The tiers: each part's fabric woven into its printed materials (render-quality.js): the design's fabric type
 * (design.fabric: Mesh, Pro or Eco), else the garment's own (mesh, piqué, fleece...). On a new kit (`built`), and again
 * whenever the fabric type changes (only the material: the print, names and numbers stay exactly where they are).
 */
/**
 * The varsity model's leather (MODELQ8 2026-11-24): varsity.js finishMap (the made jacket's sleeves and welt trims smooth
 * and glossy), less its upper body: the model's body points round the shoulders lie inside the made sleeves on the
 * print, so there the felt body's matt finish is put back (the model's sleeve tops stay matt with it).
 */
function modelLeather(painter) {
  const t = finishMap(painter), g = t.image.getContext('2d'), { minX, minY, span } = painter.frame, H = t.image.height, s = H / span;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = 'rgb(0,235,0)';
  // (Both halves of the print: front (x from minX) and back (mirrored); the band |x| < 0.31 above 0.45 m.)
  for (const back of [false, true]) {
    const x0 = back ? H + painter.frame.maxX * s - 0.31 * s : -minX * s - 0.31 * s;
    g.fillRect(back ? H + painter.frame.maxX * s - 0.31 * s - 0 : x0, 0, 0.62 * s, H + minY * s - 0.45 * s);
  }
  t.needsUpdate = true;
  return t;
}

function dressParts(built) {
  if (!Q) return;
  for (const part of parts) {
    // (FN4 2026-10-30: the Rugby jersey and kit tile pictures' smooth matt fabric with their look, design.zoneColors.sweep,
    // while the fabric type is the Standard one.)
    // (And the shorts pictures' and Rugby League picture's: their looks set zoneColors.cordTips.)
    // (FN6: and the Full kit picture's, with its shorts' blades, design.zoneColors.kitBlade; and the polo pictures', zoneColors.quarterZip.)
    const smooth = (!design.fabric || design.fabric === 'Standard') && (/^#[0-9a-f]{6}$/i.test(design.zoneColors?.sweep ?? '') || /^#[0-9a-f]{6}$/i.test(design.zoneColors?.cordTips ?? '') || /^#[0-9a-f]{6}$/i.test(design.zoneColors?.kitBlade ?? '') || /^#[0-9a-f]{6}$/i.test(design.zoneColors?.flow ?? '') || /^#[0-9a-f]{6}$/i.test(design.zoneColors?.quarterZip ?? '') || /^#[0-9a-f]{6}$/i.test(design.zoneColors?.bballBand ?? '') || (part.tripo && part.painter.kind === 'jersey'));
    // (The varsity's Material, client 2026-11-23 (varsityMaterial): its fabric Standard = its own wool + leather, Eco = cotton,
    // Pro = polyester; Mesh is never offered for it and is drawn as its own.)
    const varsityMaterial = part.painter.kind === 'varsity' && design.fabric === 'Mesh' ? 'Standard' : null;
    // (Its ready-made model in Wool + leather: the leather sleeves (and welt trims) smooth and slightly glossy, the felt
    // body matt (varsity.js finishMap on its print places, as the made jacket); off for cotton and polyester.)
    const leather = part.tripo && part.painter.kind === 'varsity' ? part.material : null;
    if (leather) { leather.roughnessMap = null; leather.clearcoatMap = null; leather.needsUpdate = true; }
    const dressed = dressFabric(part.rim.parent, part, knit, renderer.capabilities.getMaxAnisotropy(), varsityMaterial ?? (smooth ? 'Smooth' : design.fabric));
    // (FIXER19-VL: under a factory print layout the varsity model's print places are the layout's own (varsitylayout.js), so the
    // leather map drawn on the made pattern's places is left off: one even finish.)
    if (leather && !(layout && !layout.drawing && tripoOf('varsity') === VARSITY_JACKET) && (varsityMaterial ?? design.fabric ?? 'Standard') === 'Standard') {
      part.leather ??= modelLeather(part.painter);
      Object.assign(leather, { roughness: 1, roughnessMap: part.leather, clearcoat: 0.4, clearcoatRoughness: 0.38, clearcoatMap: part.leather });
      leather.needsUpdate = true;
    }
    // Look 2: the knit's relief a quarter deeper, so the mesh and its sheen read up close.
    if (LOOK2 && (built || dressed)) part.material.normalScale.multiplyScalar(1.25);
  }
}

/** The mannequin under each part (mannequin.js), and one stand from the lowest of them into the podium. */
/**
 * The print atlas's size: 4096 on computers; on phones 3072 when the graphics allow it (sharper lines and lettering;
 * painted once, so frame time is the same), else 2048 as before.
 */
/**
 * FIXER20-PW 11 Dec (the training shorts' and AF game pants' stripes zig-zagged and their dots smeared where the model's own
 * print places are uneven): one half of a painter's print laid again by its model's smooth places (data flatP, tripomesh.js
 * printWarp): each body triangle of that half drawn where it is on the atlas (its uv), the print taken from its smooth place, on
 * the graphics card as warpLayout does. Called by texture.js right after the half's cloth print (colour, pattern, picture), so
 * marks, the customer's artwork, stitching and the board keep the model's own places.
 */
function warpPrintHalf(painter, back) {
  const w = painter.printWarp?.[back ? 1 : 0];
  if (!w?.at?.length) return;
  const c = painter.canvas, H = c.height, x0 = back ? H : 0;
  const snap = document.createElement('canvas');
  snap.width = snap.height = H;
  snap.getContext('2d').drawImage(c, x0, 0, H, H, 0, 0, H, H);
  const tex = new THREE.CanvasTexture(snap);
  tex.flipY = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(w.at, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(w.from, 2));
  const material = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, toneMapped: false });
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(geo, material));
  const camera = new THREE.OrthographicCamera(0, 1, 0, 1, -1, 1);
  const target = new THREE.WebGLRenderTarget(H, H, { samples: 4 });
  const clear = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha(), was = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(scene, camera);
  const buf = new Uint8Array(H * H * 4);
  renderer.readRenderTargetPixels(target, 0, 0, H, H, buf);
  renderer.setRenderTarget(was);
  renderer.setClearColor(clear, alpha);
  target.dispose(); tex.dispose(); material.dispose(); geo.dispose();
  // (the rows come bottom first; drawn over the half, so what no triangle covers keeps the print as painted)
  const out = document.createElement('canvas');
  out.width = out.height = H;
  const og = out.getContext('2d'), data = og.createImageData(H, H), row = H * 4;
  for (let y = 0; y < H; y++) data.data.set(buf.subarray((H - 1 - y) * row, (H - y) * row), y * row);
  og.putImageData(data, 0, 0);
  const g = painter.ctx;
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.drawImage(out, x0, 0);
  g.restore();
  snap.width = snap.height = out.width = out.height = 0;
}
function printSize(kind) {
  if (!mobile) return 4096;
  // The compression top on a computer's browser (the website sends ?mobile too): the full size, so its chest logo is as
  // crisp as on the client's picture (FM print 2026-10-30; phones and the apps keep the smaller print).
  if (kind === 'compression' && !/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) && renderer.capabilities.maxTextureSize >= 4096 && (navigator.deviceMemory ?? 4) >= 8) return 4096;
  return renderer.capabilities.maxTextureSize >= 4096 && (navigator.deviceMemory ?? 4) >= 3 ? 3072 : 2048;
}

let mannequinMat = null;
const NO_FORM = true;
function dressMannequin(list) {
  // (The client 2026-11-19, image 608: "all garments we dont need anything inside, only can see inside garment, and will
  // have 3deezi branding inside": no display form in any garment, kit or tile; through the neck, armholes, sleeves and hem
  // only the garment's own inside shows (its inside drawn in its colour in shade) and the 3DEEZI neck label. The garment's
  // shape is unchanged.)
  if (NO_FORM) return;
  mannequinMat ??= Object.assign(mannequinMaterial(), { userData: { keep: true } });
  let low = Infinity, foot = null;
  for (const part of parts) {
    // (The basketball shorts: no form inside; its top showed through the waist opening as a grey lid: BSF.)
    if (part.garment.bball) continue;
    // (The Rugby League socks' model: no leg forms in it (the made pair's are shaped for the made socks and would show
    // through it); the model is a knitted pair standing as it was made: RGSOCKS.)
    if (part.garment.socks && part.tripo) continue;
    // (MODELQ7 2026-11-23: the headwear models (cap, beanie, bucket hat): no display head inside; nothing shows inside a garment.)
    if ((part.garment.cap || part.garment.hat) && part.tripo) continue;
    const group = part.rim.parent;
    // The HQ jersey: the body it was made on (hq.js), else our form made for the garment.
    const form = part.garment.form ? part.garment.form(mannequinMat) : part.hq?.avatar ? new THREE.Group().add(new THREE.Mesh(part.hq.avatar, mannequinMat))
      : buildMannequin(part.tripo?.wearer ?? part.garment, mannequinMat, { over: (list.includes('shorts') || list.includes('bballshorts')) && part.painter.kind !== 'shorts', legOpenings: !!RECIPE_MODELS[tripoOf(part.painter.kind) ?? ''], noArms: !!part.tripo?.data?.insideCloth });
    if (!form) continue;
    group.add(form);
    const s = group.scale.y;
    form.children.forEach((m) => { m.geometry.computeBoundingBox(); low = Math.min(low, group.position.y + s * m.geometry.boundingBox.min.y); });
    // Shorts (alone or in a full kit): the stand goes up into the wearer's left thigh, as on a shop's leg form.
    const tip = form.userData.feet?.find((p) => p.x > 0);
    if (tip) foot = { x: tip.x * s, y: group.position.y + s * tip.y, z: tip.z * s };
    // Its points are no longer needed (the garment object lives as long as the kit).
    part.garment.body = null;
    if (part.tripo) part.tripo.wearer.body = null;
  }
  // The podium's top is at y -0.0675 (studio.js); the rod goes a little into it, so the kit's gentle bob never lifts it off.
  const stand = foot ? buildStand(foot.y + 0.012, -0.075, foot.x, foot.z) : Number.isFinite(low) ? buildStand(low + 0.012, -0.075) : null;
  // (VW1 2026-11-03, client 363 item 5: no visible support pole; the kit stands over the podium on its own.)
  void stand;
}

/** Re-centres the camera on whatever is on the podium. */
const TIGHT = params.has('tight');
function frameKit() {
  // (FN15: measured at the kit's full size, not part-way through the reveal's grow-in.)
  const was = kit.scale.clone(); kit.scale.setScalar(1); kit.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(kit);
  kit.scale.copy(was); kit.updateMatrixWorld(true);
  const height = box.max.y - box.min.y, width = box.max.x - box.min.x;
  // (VW1: aimed a little low, so the smaller pedestal stays in the frame.)
  CENTER.set(0, (box.min.y + box.max.y) / 2 - height * 0.05, 0);
  // Fit the taller of height and (narrow-screen) width, never closer than a jersey.
  // (VW1 2026-11-03, client 363 item 5: the kit larger in the frame; was 2.05 / 2.65.)
  // (FN15, DT12 on -240: never closer than the whole kit fits, the hood's top included, with a small margin: the half
  // height above the aimed-low centre (+5%), and the half width on a narrow screen, from the camera's own field of view.)
  const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2), depth = (box.max.z - box.min.z) / 2;
  const fit = depth * 0.3 + Math.max((height * 0.55 * 1.08) / tanV, (width * 0.5 * 1.08) / (tanV * camera.aspect));
  // (The apps' Studio (?tight, CLIENT598 2026-11-19, client 606.png "Big images"): the kit as big as its view allows,
  // its wider or taller side filling the view with the fit's small margin, not held back to a jersey's distance.)
  HOME.radius = TIGHT ? Math.max(0.9, fit) : Math.max(1.85, Math.max(height, width * 0.8) * 2.4, fit);
  controls.maxDistance = Math.max(3.4, HOME.radius * 1.6);
  // (FRAMEFIX 7 Dec: a view turn started before the kit was measured would end at the old distance and aim, the kit cut
  // off at the top (Men's tights; the apps' full kits): it ends here, at the new frame, facing where it was turning to.)
  const turningTo = typeof turning === 'number' ? turning : null;
  if (turningTo != null) { gsap.killTweensOf(snap); gsap.killTweensOf(controls.target); turning = null; }
  controls.target.copy(CENTER);
  setCamera({ ...HOME, theta: turningTo ?? (new THREE.Spherical().setFromVector3(camera.position.clone().sub(CENTER)).theta || 0) });
}

/** The rib knit's normal map (hoodies' cuffs and waistband), made once. */
let ribMap = null;
const HEX = /^#[0-9a-f]{6}$/i;
/**
 * A hoodie's colour zones (design.zoneColors): the hood lining, the rib cuffs and waistband, the zip and the drawstring
 * (the hood's outer and the pocket are printed: texture.js). Unset, a preset colours them sensibly: the lining and zip
 * in the kit's secondary colour, the rib in the body's colour (a little deeper, as rib looks), the cord as the lining.
 */
function paintHoodie(part) {
  const own = (key, fallback) => (HEX.test(design.zoneColors?.[key] ?? '') ? design.zoneColors[key] : fallback);
  const h = part.hoodie, lining = own('lining', design.secondary);
  h.lining.forEach((m) => m.color.set(lining));
  h.channel.color.set(own('hood', design.main));
  h.rib.color.set(own('rib', design.main)).multiplyScalar(0.9);
  // (FN5 2026-10-30, the client's hoodie picture: black cords as the rib, their tips in the lining's colour.)
  // (FX-H, DT11: a look's own cord colour (NFL hoodie: cyan cords).)
  if (own('cord')) h.cords.cord.color.set(own('cord')); else h.cords.cord.color.set(own('rib', design.main)).multiplyScalar(0.8);
  h.cords.metal.color.set(lining);
  if (h.zip) {
    const zip = own('zip', design.secondary);
    h.zip.tape.color.set(zip).multiplyScalar(0.85);
    h.zip.teeth.color.set(zip);
  }
}

/**
 * The track jacket's colour areas on its 3D parts (design.zoneColors): the collar's (or hood's) lining a little deeper
 * than the collar, the rib cuffs and hem band ('cuffs', default the body's colour, a little deeper), the zips ('zip',
 * default Secondary), the zip garage as the collar and the hood's drawstring in Secondary. The body, panels, stripe and
 * the collar's outside are printed (texture.js paintTrack).
 */
function paintTrack(part) {
  const own = (key, fallback) => (HEX.test(design.zoneColors?.[key] ?? '') ? design.zoneColors[key] : fallback);
  const t = part.track, body = own('body', design.main), collar = own('collar', body);
  // (FN11 2026-11-02: the NFL hooded tracksuit picture's cyan hood lining, zoneColors.lining.)
  const lining = own('lining', null);
  t.lining.forEach((m) => (lining ? m.color.set(lining) : m.color.set(collar).multiplyScalar(0.85)));
  t.rib.color.set(own('cuffs', body)).multiplyScalar(0.9);
  const zip = own('zip', design.secondary);
  for (const z of t.zips) { z.tape.color.set(zip).multiplyScalar(0.85); z.teeth.color.set(zip); }
  if (t.garage) t.garage.color.set(collar);
  if (t.channel) t.channel.color.set(collar);
  if (t.cords) t.cords.cord.color.set(design.secondary).multiplyScalar(0.95);
}

/** The varsity's rib normal map (read from uv1), made once. */
let varsityRib = null;
/**
 * The varsity jacket's colour zones on its own 3D parts (design.zoneColors): the snaps and the quilted lining; its
 * body, sleeves, rib, rib stripes and welt trim are printed (varsity.js paintVarsity).
 */
function paintVarsityPart(part) {
  const v = part.varsity;
  v.rib.color.setScalar(0.94);
  v.snaps.color.set(varsityColour(design, 'snaps'));
  part.inside.color.set(varsityColour(design, 'lining')).multiplyScalar(0.85);
}

/** Repaints every part's print from the current design. */
/**
 * A stripe along the collar rib's inner edge (the V's opening: the top of its outside face and the fold), in `colour`;
 * the rest keeps the rib's own colour. null: the rib all one colour, as before.
 */
// `to`: how far round the band it reaches (the polo's piping runs on over the top and down the inside: FN6).
/**
 * The Rugby League shorts' model (painter.modelBand): its inside (one colour, `part.inside`) gets a small map by height on
 * the print, so the inside of its waistband (from the band's foot up) shows the band's printed colour, in the same shade.
 */
function bandInside(part) {
  const p = part.painter, { minY, span } = p.frame, inside = part.inside;
  const band = new THREE.Color(p.partStyle(design, 'waistband')?.own ?? design.secondary).multiplyScalar(0.72);
  if (!part.bandMap) {
    const c = document.createElement('canvas');
    c.width = 1; c.height = 512;
    part.bandMap = new THREE.CanvasTexture(c);
    part.bandMap.colorSpace = THREE.SRGBColorSpace;
    part.bandMap.magFilter = part.bandMap.minFilter = THREE.NearestFilter;
    part.bandMap.generateMipmaps = false;
  }
  const c = part.bandMap.image, g = c.getContext('2d'), row = Math.round((1 - (p.modelBand - 0.002 - minY) / span) * c.height);
  g.fillStyle = `#${inside.color.getHexString()}`;
  g.fillRect(0, 0, 1, c.height);
  g.fillStyle = `#${band.getHexString()}`;
  g.fillRect(0, 0, 1, row);
  part.bandMap.needsUpdate = true;
  inside.color.set(0xffffff);
  if (inside.map !== part.bandMap) { inside.map = part.bandMap; inside.needsUpdate = true; }
}

function collarStripe(rim, colour, to = 0.62) {
  const m = rim.material, geo = rim.geometry, uv = geo.getAttribute('uv');
  if (!colour) { if (m.vertexColors) { m.vertexColors = false; m.needsUpdate = true; } return; }
  const base = m.color.clone(), own = new THREE.Color(colour), col = new Float32Array(uv.count * 3);
  for (let i = 0; i < uv.count; i++) { const v = uv.getY(i), c = v > (to > 1 ? 0.4 : 0.34) && v < to ? own : base; col.set([c.r, c.g, c.b], i * 3); }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  m.color.set(0xffffff);
  if (!m.vertexColors) { m.vertexColors = true; m.needsUpdate = true; }
}

/**
 * A customer's own design (a design picture or print layout on the kit: the AI Designer's and Artwork to 3D's kits, QD
 * 2026-11-04): a top with its print gets the small 3DEEZI mark printed under the back collar, where the print there is
 * plain (label.js); every other part and kit none (catalogue kits keep their own marks).
 */
async function neckPrint(part) {
  const own = !!(layout && part.painter.layoutBase) && part.painter.kind !== 'shorts' && !!part.garment?.neck?.length;
  if (!own) { if (part.neckPrint) part.neckPrint.visible = false; return; }
  if (part.neckPrint === undefined) {
    part.neckPrint = buildNeckPrint(part.hq?.geometry ?? part.tripo?.geometry ?? part.garment.geometry, part.tripo?.neck ?? part.garment.neck, part.rim);
    if (part.neckPrint) part.rim.parent.add(part.neckPrint);
  }
  if (!part.neckPrint) return;
  // The customer's own objects on the back (texture.js layerBoxes, 4 mm round each): the mark never goes on them.
  const boxes = (part.painter.layerBoxes ?? []).filter((b) => b.side === 'back').map((b) => {
    const t = ((b.rot ?? 0) * Math.PI) / 180, c = Math.abs(Math.cos(t)), s = Math.abs(Math.sin(t));
    return { x: b.x, y: b.y, w: (b.w * c + b.h * s) / 2 + 0.004, h: (b.w * s + b.h * c) / 2 + 0.004 };
  });
  const taken = (px, py) => {
    if (!boxes.length) return false;
    const at = part.painter.fromCanvas(px, py);
    return at.side === 'back' && boxes.some((b) => Math.abs(at.x - b.x) <= b.w && Math.abs(at.y - b.y) <= b.h);
  };
  await placeNeckPrint(part.neckPrint, part.painter.canvas, taken);
}

/** What the design being put on is doing now, in plain words: told to the host, which names it if that stops or fails
 *  (LIVEFIX L1 2026-11-12: a customer's browser waited a minute and nobody could see where). */
let paintStep = '';
const step = (what) => { paintStep = what; post({ type: 'step', step: what }); };

async function paintAll() {
  step('reading the print layout');
  await prepareLayout();
  // A part with a ready-made model: its data file first (loaded once; the made shape if it cannot be read).
  // (Every part buildKit will show (kitList): since LAZY MODEL LOADING each model is its own file, loaded here once.)
  for (const part of new Set([...(PARTS[design.garment] ?? []), ...kitList(design.garment)])) if (tripoOf(part)) { step('loading the 3D garment model'); await loadTripo(tripoOf(part)); }
  // (The basketball shorts are the Shorts with the bballBand look, buildKit: their model too.)
  if (design.garment === 'shorts' && !layout && HEX6.test(design.zoneColors?.bballBand ?? '')) { step('loading the 3D garment model'); await loadTripo(TRIPO_PARTS.bballshorts); }
  // (The Basketball kit: both basketball models, BBTILES.)
  if (bballKitOn()) for (const part of BBALL_KIT) { step('loading the 3D garment model'); await loadTripo(tripoOf(part)); }
  await useAreaMaps(design); // MODEL-PAINTER
  step('building the 3D garment');
  buildKit(design.garment);
  // (The Rugby League shorts' model: its even light; any other kit: the stage's own.)
  evenLight(parts.some((p) => p.painter.modelBand));
  // A new fabric type on the same kit.
  dressParts(false);
  warpParts();
  // (FIXER33-CORDFIT 23 Dec: a cord drawn as a piece of its own cord (cordPiece) made again when an upload's fit (fitlayout.js)
  // or its removal changed its model's print places since it was made, so under a picture it shows what its own cord shows.)
  for (const part of parts) {
    const s = part.cordStrips, f = s?.cordFrom;
    if (!s?.userData.asPiece || !f || !part.tripo?.data?.cords || f.uv === (f.shape.attributes.uv ?? null)) continue;
    const fresh = cordPiece(part.tripo.data.cords, f.shape, s.material, part.tripo.partKeys);
    if (!fresh || !s.parent) continue;
    fresh.userData.key = s.userData.key;
    s.parent.add(fresh);
    s.parent.remove(s);
    s.geometry.dispose();
    part.cordStrips = fresh;
  }
  step('loading the lettering fonts');
  await document.fonts.load('700 100px Rajdhani').catch(() => {});
  // The football jersey's square block numerals (texture.js NFL_FONT).
  // (Also a text object's own font: texture.js LAYER_FONTS.)
  if (design.garment === 'nfljersey' || (design.layers ?? []).some((l) => l?.font === 'JerseyBlock')) await document.fonts.load('700 100px JerseyBlock').catch(() => {});
  // (The training tee's model (RUGBYJ 2026-11-20, coordinator, pending item 9): the wordmark and the "3" mark where the tee
  // tile look has them unless the design places them itself; the made tee's mid-chest wordmark wraps round this model.)
  const TEE_MODEL_MARKS = { wordmark: { x: 0.09, y: 0.6, scale: 0.45 }, crest: { x: -0.09, y: 0.6, scale: 0.3 } };
  for (const part of parts) {
    step('painting the print');
    const teeModel = part.tripo && tripoOf(part.painter.kind) === 'training-tee', pn = part.painter.partName;
    const teeMarks = teeModel ? Object.fromEntries(Object.entries(TEE_MODEL_MARKS).filter(([k]) => !design.marks?.[`${pn}_${k}`]).map(([k, v]) => [`${pn}_${k}`, v])) : {};
    await part.painter.paint(Object.keys(teeMarks).length ? { ...design, marks: { ...teeMarks, ...(design.marks ?? {}) } } : design);
    part.texture.needsUpdate = true;
    step('adding the neck label');
    await neckPrint(part);
    step('finishing the garment');
    // (The football jersey: its print solid over the mesh, render-quality.js.)
    if (Q) fabricInk(part, layout ? null : design.main);
    const ribOwn = part.painter.partStyle(design, part.painter.partName === 'shorts' ? 'waistband' : 'collar')?.own;
    // (The compression top's crew neck: the body's colour.)
    part.rim.material.color.set(layout && part.layoutRim ? part.layoutRim : ribOwn ?? (part.painter.kind === 'compression' ? design.main : design[part.garment?.rimColour ?? 'secondary']));
    // The football jersey's collar: a stripe of its own along the V's inner edge (design.zoneColors.collarStripe).
    // (The polo pictures' mock collar: a thin piping along its top edge, design.zoneColors.collarPiping: FN6.)
    const nfl = part.painter.kind === 'nfljersey', piping = !layout && !nfl && /^#[0-9a-f]{6}$/i.test(design.zoneColors?.collarPiping ?? '') ? design.zoneColors.collarPiping : null;
    const stripe = piping ?? (nfl && !layout && /^#[0-9a-f]{6}$/i.test(design.zoneColors?.collarStripe ?? '') ? design.zoneColors.collarStripe : null);
    const band = `#${part.rim.material.color.getHexString()}`;
    collarStripe(part.rim, stripe, piping ? 1.01 : 0.62);
    paintWingCollar(part.wing, design);
    // A rugby collar (Garment style): its band's stripes and tips, the wing collar or fold-down collar in its colour.
    if (part.rugby) {
      const r = part.rugby, colours = collarColours(design, band);
      paintCollarBand(part.rim, r.collar, colours);
      if (r.collar.wing && part.wing) { part.wing.group.visible = true; part.wing.outer.color.set(band); part.wing.inner.color.set('#5f6266'); }
      r.fold?.color.set(band);
      r.pipe?.color.set(colours.accent);
    }
    // The inside: the print's (or the kit's) main colour, a little darker for shade; the label shows the kit's size.
    // The football jersey's wide sleeves show their inside from below: kept in shade (darker, little reflected light).
    // (The basketball shorts' inside in shade too: their V splits show as open dark triangles and the leg openings stay
    // dark inside, as the client's pictures (BSF 2026-11-04).)
    const shadeIn = nfl || !!part.garment?.bball;
    part.inside.color.set(layout ? part.layoutInside ?? part.painter.layoutFill ?? design.main : design.main).multiplyScalar(nfl ? 0.45 : part.garment?.bball ? 0.12 : 0.72);
    // (The Custom shallow V's light inner, as the client's reference: rugbycollars.js.)
    if (part.rugby?.collar.inside) part.inside.color.set(part.rugby.collar.inside).multiplyScalar(0.8);
    // (The basketball singlet's model: its inside one even colour, the Reverse side's (zoneColors.reverseSide) else the
    // Main, as its facings are printed (texture.js paintModelSwatches).)
    if (part.painter.model?.insert) {
      // (Under a design picture: the picture's own inside colour, as its facings are printed then: texture.js layoutSwatch.)
      /* FIXER27-FIT: under a mockup or print layout laid through the fit: the fit's own plain colour (the picture's inside colour was read from the mockup's scene: light-blue blocks where the inside shows at the sides) */ const fitPlain = layout && part.varsityLayout?.fit && !part.varsityLayout.drawing && HEX6.test(part.varsityLayout.plain ?? '') ? part.varsityLayout.plain : null;
      part.inside.color.set(fitPlain ? fitPlain : layout && part.painter.layoutSwatch ? part.painter.layoutSwatch.inside ?? design.main : HEX6.test(design.zoneColors?.reverseSide ?? '') ? design.zoneColors.reverseSide : design.main).multiplyScalar(0.9);
      part.insideFront?.color.copy(part.inside.color);
    }
    /* FIXER17e: the bib's inside (its own plain material) as every kit's inside, not white */ if (part.insideFront && part.painter.bibModel) part.insideFront.color.copy(part.inside.color);
    part.material.userData.insidePlain?.value.copy(part.inside.color);
    /* FIXER21-FIT */ if (part.material.userData.hgOff) part.material.userData.hgOff.value = part.varsityLayout?.fit ? 1 : 0;
    /* FIXER17f */ if (part.material.userData.sfCross) part.material.userData.sfCross.value = part.varsityLayout?.fit ? 2 /* FIXER21-FIT: no fold on an upload's own print places */ : layout || design.patternImage ? 1 : 0;
    // (A model's printed piping: the trim colour (the painter's, texture.js model.colours[1]), else the Secondary; under a
    // design picture its band colour.)
    // (A model's own seam piping (data `ownPiping`, FIXER6 2026-11-26, item 198: the women's fitness top): the piping colour
    // (zoneColors.piping), as the made compression top's printed piping, else the trim colour below.)
    if (part.piping && part.painter.model?.ownPiping && HEX6.test(design.zoneColors?.piping ?? '') && !layout) part.piping.material.color.set(design.zoneColors.piping); else if (part.piping) { const t = part.painter.model?.colours?.[1]; part.piping.material.color.set(layout ? part.layoutBand ?? design.secondary : typeof t === 'string' ? t : design.secondary); }
    // (A model's own drawcord strips: the colour of their part's key (partColours), else the Secondary; under a design picture
    // its band colour.)
    if (part.cordStrips && !part.cordStrips.userData.asPiece) { const k = (part.tripo?.partKeys ?? []).indexOf(part.cordStrips.userData.key), c = part.painter.model?.partColours?.[k]; part.cordStrips.material.color.set(layout ? part.layoutBand ?? design.secondary : k >= 0 && typeof c === 'string' ? c : design.secondary ?? '#27282a'); }
    if (part.plains) paintPlains(part, design);
    if (part.zip) paintZip(part, design);
    if (part.placketButtons) paintPlacketButtons(part, design);
    /* FIXER19-VL: the varsity model under a factory print layout: its snaps in the layout's buttons' colour (else its body's) */ if (part.snaps && layout && part.varsityLayout?.snaps) part.snaps.material.color.set(part.varsityLayout.snaps); else
    if (part.snaps) part.snaps.material.color.set(HEX6.test(design.zoneColors?.snaps ?? '') ? design.zoneColors.snaps : HEX6.test(design.secondary ?? '') ? design.secondary : '#c9ccd1');
    part.inside.envMapIntensity = nfl ? 0.3 : part.garment?.bball ? 0.12 : 1;
    // (The Rugby League shorts' model: the inside of its waistband in the band's colour, seen from above.)
    if (part.painter.modelBand && !layout) bandInside(part);
    // (The compression top: a black label with the cyan "3", as its picture.)
    if (part.label) paintLabel(part.label, design.size || 'L', part.painter.kind === 'compression' ? 'mark' : HEX6.test(design.zoneColors?.labelDark ?? '') || HEX6.test(design.zoneColors?.sweep ?? '') || part.painter.kind === 'tee' || part.track ? 'dark' : 'word');
    if (part.hoodie) paintHoodie(part);
    if (part.track) paintTrack(part);
    if (part.varsity) paintVarsityPart(part);
    // The drawstring: the cord darker than the waistband it comes out of, eyelets and tips in the trim colour.
    if (part.cord) {
      part.cord.cord.color.set(layout && part.layoutRim ? part.layoutRim : design.main).multiplyScalar(0.82);
      // (A tile's own colour for the eyelets and tips, design.zoneColors.cordTips: the Rugby League kit's black, RF1.)
      const tips = /^#[0-9a-f]{6}$/i.test(design.zoneColors?.cordTips ?? '') ? design.zoneColors.cordTips : design.accent;
      part.cord.metal.color.set(layout && part.layoutAccent ? part.layoutAccent : tips);
      // (FN6: the Full kit picture's shorts show no drawstring: hidden with its blades, design.zoneColors.kitBlade.)
      part.cord.group.visible = !!layout || !HEX6.test(design.zoneColors?.kitBlade ?? '');
    }
  }
  ringMat.color.set(design.secondary).multiplyScalar(Q ? 2.4 : 4);
  pool.material.color.set(design.secondary);
  step('updating the 2D panels');
  await board.refresh();
  // (LAZY MODEL LOADING, RUGBYV 2026-11-23: setDesign answers only once every model this design asked for is here and the
  // garment has been drawn once: the models still loading, the shaders compiled, two frames. Each with a time limit.)
  step('drawing the 3D garment');
  const capped = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);
  await capped(modelsSettled(), 60000);
  try { if (renderer.compileAsync) await capped(renderer.compileAsync(scene, camera), 8000); } catch { /* drawn by the next frame anyway */ }
  await capped(new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))), 600);
  // Not while the user types or slides in the bar (the host's echo would take the focus away).
  // The bar is built once per selection (a repaint only moves the outline), so typing and sliding are never cut off.
  if (selected) { outlineSelected(); if (barPending && !dragObj && !bar.contains(document.activeElement)) { barPending = false; drawBar(); } }
  selectWanted();
}

/** A design from the host (website or app). */
let paintQueue = Promise.resolve();
const enqueuePaint = (work) => {
  const task = paintQueue.then(work);
  // (With the step it failed in, for the host's message.)
  paintQueue = task.catch((error) => post({ type: 'error', command: 'setDesign', message: error.message, step: paintStep }));
  return task;
};
function applyDesign(next, host = false) {
  return enqueuePaint(async () => {
    if (!next || typeof next !== 'object' || Array.isArray(next)) throw new Error('A design object is required.');
    // (FN11 2026-11-02: a whole design from the host (with its garment) drops the keys JSON leaves out when unset, so a
    // new tile never keeps the last one's track style, neck or fit: the Athletics track jacket once showed a hood.)
    // (FN12: and its zone colours: a full kit's crewNeck left over made the Rugby League jersey's V round, images/320.)
    const whole = typeof next.garment === 'string' ? { trackStyle: null, neck: null, fit: null, zoneColors: null } : {};
    design = { ...design, ...whole, ...next };
    /* FIXER20-KT: a design picture keeps the tile's own garment */ if (design.layout?.kind === 'drawing' || (design.layout && tileGarment() === 'shorts' && fitBottoms()) /* FIXER21-FIT: a bottoms tile under any upload */) { const own = tileGarment(); if (own && design.garment !== own) design = { ...design, garment: own }; }
    try {
      await paintAll();
    } catch (error) {
      // (LIVEFIX L1 2026-11-12: a saved design with a part the garment cannot take now (an old print layout or cut, a neck,
      // fit or part look made for an old shape) is put on without those parts; failing that, as the garment starts. Never
      // the old shape, never the whole garment failing for one part; the host says so in one line. A model that did not
      // load fails as before, as nothing else can show it.)
      const full = design, why = `${error?.message} (while ${paintStep})`;
      if (/did not load/.test(error?.message ?? '')) throw error;
      console.warn('3D: the design could not be put on as it is:', why);
      let notice = 'Some parts of this design could not be shown in 3D, so they are left out of the 3D view.';
      try {
        design = { ...full, layout: null, neck: null, fit: null, trackStyle: null, parts: null, zones: {}, layers: [], marks: {}, gradient: null, gradients: null, patternImage: null };
        await paintAll();
      } catch (again) {
        console.warn('3D: the design without those parts could not be put on either:', again?.message);
        notice = 'This design could not be shown in 3D, so the garment is shown as it starts.';
        try {
          design = { ...DEFAULT_DESIGN, garment: full.garment };
          await paintAll();
        } catch {
          design = full;
          throw error;
        }
      }
      post({ type: 'notice', message: notice, reason: why });
    }
    if (host && !hostDesignShown) {
      hostDesignShown = true;
      canvas.style.visibility = 'visible';
      reveal();
    }
    post({ type: 'designApplied', areas: pieceAreas(parts.map((p) => p.painter)) }); // (the Patterns areas it can show: PATTERNDND-11)
  });
}

// ---------- print layouts (layout.js reads them, layout-warp.js puts them on the garment)
// A design's print layout is {asset: the host's id for the file, name, roles: each panel's name in the order found,
// hemFold: the hem fold strips are cut off, joinLines: white lines across the sleeves are joined up, parts: what the
// panels make}. Files read are kept by asset (the last two,
// for undo and redo); a file the viewer has not read is asked of the host ({type: 'layoutWanted'}, answered with
// layoutFile) when the host says it can.
// A garment drawing (the finished design's front and back drawn flat, as on a tech sheet or a mock-up) is a layout
// with kind: 'drawing' and parts: [the garment it is: a key of DRAWN, such as 'singlet']; its roles name the front
// and the back. It goes onto that garment edge to edge, its pattern and logos as drawn.
const layoutFiles = new Map();
const layoutMissing = new Set();   // files the host could not give: those kits are shown without them
let layout = null;                 // the layout on the kit: {key, image, panels}
let layoutAsked = null;            // {asset, resolve, reject} while the host fetches a file
// Hosts that can send files say so: &layouts in the address (website) or features({layouts: true}) (the apps).
let hostLayouts = params.has('layouts');
function dropLayout() {
  layout = null;
  parts.forEach((p) => { p.painter.layoutBase = null; });
  delete document.body.dataset.layout;
}
function keepFile(asset, file) {
  layoutFiles.delete(asset);
  layoutFiles.set(asset, file);
  while (layoutFiles.size > 2) layoutFiles.delete(layoutFiles.keys().next().value);
}
/**
 * A print layout file (data URL of a PDF, SVG or picture) read into its panels, each named from its label; a garment
 * drawing (`drawing`) into its front and back.
 */
async function readLayoutFile(src, drawing = false) {
  const long = Math.min(mobile ? 3000 : 4800, renderer.capabilities.maxTextureSize);
  const read = await readLayout(String(src ?? ''), { long });
  let image = read.image;
  /* FIXER27 17 Dec: a PDF's picture marked as one (fitlayout.js: the RU jersey's seam lift leaves factory layouts as they are) */ if (/^data:application\/pdf/i.test(String(src ?? '').slice(0, 48))) image.fromPdf = true;
  const found = findPanels(image, read.labels, { drawing });
  if (!found.length) throw new Error(drawing ? 'No garment was found in this picture: it needs the garment on a plain background.' : 'No garment panels were found in this file.');
  if (drawing) orderDrawing(found);
  // A photo mock-up: its garments laid flat (their sides are foreshortened in the photo, the garment a little turned).
  if (drawing && found.plain === false) image = unprojectPhoto(image, found);
  return { image, found };
}
/** A drawing's shape is a garment: not a detail panel or photo (frame), upright, its neck, straps and underarms found. */
function garmentShape(p) {
  const w = p.x1 - p.x0, h = p.y1 - p.y0, sleeved = sleevedShape(p.outline);
  return !p.frame && h > (sleeved ? 0.5 : 0.75) * w && h < 2.4 * w && drawingSides(p.outline, sleeved).found;
}
/** The key a file read is kept by (a drawing is read differently from a print layout). */
const fileKey = (asset, drawing) => (drawing ? `drawing:${asset}` : asset);
/** The garments a drawing can go on, as the hosts name them. */
/** A tee's sleeves made longer: the cuff's two corners moved on down the sleeve. */
// (FN13, DT10: the flare tees' sleeves wide and flat as their pictures: the cuff opening 2.6 cm wider, the sleeve 1.5 cm
// shorter, the underarm a little lower.)
function wideSleeve(spec) {
  const map = new Map([['0.418,0.566', [0.408, 0.578]], ['0.372,0.476', [0.364, 0.46]], ['0.31,0.505', [0.31, 0.497]], ['0.33,0.636', [0.33, 0.64]]]);
  // (DT11: the body and shoulders 6% wider, as the pictures' boxier tees.)
  const mv = (q) => { const [x, y] = map.get(q.join(',')) ?? q; return [x * 1.06, y]; };
  return { ...spec, half: spec.half.map(mv), cuff: spec.cuff.map(mv) };
}
function longTee(spec, by = 0.05) {
  const [[ax, ay], [bx, by0]] = spec.cuff, dx = (ax + bx) / 2 - 0.258, dy = (ay + by0) / 2 - 0.6, l = Math.hypot(dx, dy);
  const mv = ([x, y]) => [x + (by * dx) / l, y + (by * dy) / l];
  const on = (q) => spec.cuff.some(([x, y]) => x === q[0] && y === q[1]);
  // (FN13: the cuff's corners (`points` CT / CB) move with it, so the cuff band and its edge follow the new sleeve end.)
  const cuff = spec.cuff.map(mv);
  return { ...spec, half: spec.half.map((q) => (on(q) ? mv(q) : q)), cuff, points: { ...spec.points, CT: cuff[0], CB: cuff[1] } };
}
// (`sidesHem`: the rugby and netball tees (side panels) flare less than the NFL tee: DT10 on -196.)
// (FN13, the client: the football (soccer) jersey slim and light, not padded: hanging loose from a natural shoulder,
// its sleeves out from the body at the tile picture's angle.)
const SOCCER_CUT = { loose: true, armDrop: 63 };
const soccerCut = (partKind, design, spec) => (partKind === 'nfljersey' && spec && HEX6.test(design.zoneColors?.badge ?? '') ? { ...spec, armDrop: 70, pads: 0.1, hemFlare: -0.08, sleeveStretch: 1.55 } : partKind === 'jersey' && spec && HEX6.test(design.zoneColors?.wingCollar ?? '') ? { ...spec, ...SOCCER_CUT } : spec);
// (FX-V round 2, DT11 on -211: sleeves to the hem, cuffs half as tall, a plain narrower rib collar.)
const VARSITY_BOXY = { sleeve: 0.17, wide: 1.2, tall: 0.96, rib: { cuff: 0.035, waist: 0.09, collar: 0.07 }, neck: { drop: 0.115, half: 0.1 }, rim: { drop: 0.12, half: 0.11, radius: 0.009 },
  // (FX-V round 5, the picture: a V-shaped rib collar, narrower at the top, opening down to the top snap.)
  vNeck: [[0, 0.625], [0.05, 0.685], [0.095, 0.736]], neckLine: (ax) => 0.625 + ax * 1.17, placketTop: 0.628, topSnap: 0.597 };
const NFL_GAME_WIDE = 1.24;
// (FX-R, DT10: the rugby jersey picture's cut: sleeves out at the picture's angle, the body wider and flaring to the hem.)
const RUGBY_CUT = { armDrop: 36, hemFlare: 0.1, widen: 1, wideBody: 0.19 };
function rugbyJerseyCut(partKind, on, spec) {
  if (!on || partKind !== 'jersey' || !spec) return spec;
  // (The body wider; the sleeves moved out with it, their own size kept.)
  const mv = ([x, y]) => [x <= 0.258 ? x * RUGBY_CUT.widen : x + 0.258 * (RUGBY_CUT.widen - 1), y];
  return { ...spec, loose: true, armDrop: RUGBY_CUT.armDrop, hemFlare: RUGBY_CUT.hemFlare, wideBody: RUGBY_CUT.wideBody, half: spec.half.map(mv), cuff: spec.cuff.map(mv) };
}
// (FX-R, DT10: the Football / Rugby playing shorts: fuller mid-leg, the hem narrower with rounded corners; the rugby
// shorts' waist 8% narrower.)
function plainShortsSpec(narrow) {
  const w = narrow ? 0.198 : 0.215;
  const half = [[0, 0.35], [w, 0.35], [0.248, 0.27], [0.27, 0.17], [0.276, 0.095], ...(narrow ? [[0.27, 0.06], [0.256, 0.034], [0.232, 0.014], [0.19, 0.002]] : [[0.272, 0.05], [0.262, 0.022], [0.244, 0.006], [0.2, 0]]), [0.12, 0.001], [0.045, 0.01], [0.022, 0.035], [0.008, 0.06], [0, 0.072]];
  const sideSeam = [[0, 0.244], [0.022, 0.262], [0.05, 0.272], [0.095, 0.288], [0.17, 0.288], [0.27, 0.248], [0.35, w]];
  return { ...SPECS.shorts, half, points: { ...SPECS.shorts.points, OT: [w, 0.35], ST: [0.272, 0.05] }, worn: { ...SPECS.shorts.worn, sideSeam, legOut: [narrow ? 0.214 : 0.226, 0.246], ...(narrow ? { hemRound: [0.03, 0.085] } : {}) } };
}
const DRAWN_NAMES = { singlet: 'Singlet', 'netball-dress': 'Netball dress', jersey: 'Jersey', tee: 'Training Tee', polo: 'Polo', pocketpolo: 'Polo with pocket', nfljersey: 'Football jersey', 'shooting-shirt': 'Shooting shirt' };
/** The garment a drawing goes on: the one it was checked as (its parts), else the design's own top, else a singlet. */
const drawnGarment = (...choices) => choices.find((g) => typeof g === 'string' && Object.hasOwn(DRAWN, g)) ?? 'singlet';
/** The parts a layout's panels make: a raglan top, shorts, or both. */
function layoutParts(panels) {
  const roles = new Set(panels.map((p) => p.role));
  const top = ['front', 'back', 'sleeveL', 'sleeveR'].some((r) => roles.has(r));
  const legs = roles.has('legL') || roles.has('legR');
  return top && legs ? ['shorts', 'raglan'] : legs ? ['shorts'] : ['raglan'];
}
/**
 * FIXER40 31 Dec (TESTER18 509, the varsity AI mock-up on the Sweatshirt and the Puffer vest): the fit read the garment somewhere
 * else than the check screen's front (fitlayout.js: an AI mock-up in a scene, whose "front" was a light in the sky, cut out of its
 * scene; or the two biggest shapes): its own colour then far from the one it was given. The inside cloth then takes the
 * garment's colour (the fit's), not the front's: the sky's blue showed as grainy strips with jagged edges down the Sweatshirt's
 * sleeves and inside the Puffer vest's arm holes. The same garment read in both places (a flat drawing) keeps its inside as before.
 */
function fitElsewhere(given, plain) {
  if (!HEX6.test(given ?? '') || !HEX6.test(plain ?? '')) return false;
  const ch = (h, i) => parseInt(h.slice(1 + 2 * i, 3 + 2 * i), 16);
  return [0, 1, 2].reduce((d, i) => d + Math.abs(ch(given, i) - ch(plain, i)), 0) > 60;
}
/** The panels used (roles in the order found; 'none' left out), each body panel without its hem fold strip when fold is on. */
function namePanels(image, found, roles, fold) {
  return found.map((p, i) => {
    const role = Object.hasOwn(ROLE_NAMES, roles[i]) ? roles[i] : 'none';
    return { ...p, role, hemFold: fold && (role === 'front' || role === 'back') ? hemFold(image, p) : null };
  }).filter((p) => p.role !== 'none');
}
/** The design's print layout ready to put on the kit (its file asked of the host when the viewer has not read it). */
async function prepareLayout() {
  const want = design.layout;
  if (!want || want.asset == null) { if (layout) dropLayout(); return; }
  const drawing = want.kind === 'drawing';
  // Joined unless the layout says not (layouts saved before the choice existed join too, as the mock-ups show).
  const fold = !drawing && want.hemFold !== false, join = !drawing && want.joinLines !== false;
  const garment = drawing ? /* FIXER20-KT */ kitTop() ?? drawnGarment(want.parts?.[0], design.garment) : null;
  const key = JSON.stringify([want.asset, want.roles ?? null, fold, join, garment]);
  if (layout?.key === key) { shiftDrawing(want); return; } // AIDRAG: (the same picture, moved)
  dropLayout();
  if (layoutMissing.has(want.asset)) return;
  let file = layoutFiles.get(fileKey(want.asset, drawing));
  if (!file) {
    // Other hosts (older versions) are never asked: the kit is shown without it.
    if (!hostLayouts) return;
    try {
      const src = await new Promise((resolve, reject) => {
        layoutAsked = { asset: want.asset, resolve, reject };
        setTimeout(() => reject(new Error('The print layout file did not arrive.')), 180000);
        post({ type: 'layoutWanted', asset: want.asset, name: want.name ?? '' });
      });
      file = await readLayoutFile(src, drawing);
      keepFile(fileKey(want.asset, drawing), file);
    } catch (error) {
      layoutMissing.add(want.asset);
      post({ type: 'layoutError', asset: want.asset, message: error.message });
      return;
    } finally { layoutAsked = null; }
  }
  // The same file gives the same panels; if it ever gave a different number, they are named by their labels.
  const roles = Array.isArray(want.roles) && want.roles.length === file.found.length ? want.roles : file.found.map((p) => p.role);
  const panels = namePanels(file.image, file.found, roles, fold);
  if (drawing) {
    // A singlet is cut like the drawing (its straps, armholes and sides), so the print goes on with its shapes kept.
    const front = panels.find((p) => p.role === 'front') ?? panels.find((p) => p.role === 'back');
    // A jersey, tee or polo takes the drawing's sleeve length.
    const cut = !front ? null : garment === 'singlet' ? drawnCut(front, SPECS.singlet) : DRAWN[garment]?.CT ? drawnSleeves(front, garment, SPECS[garment]) : null;
    layout = { key, image: file.image, panels, drawing: true, garment, cut };
    document.body.dataset.layout = String(want.asset);
    shiftDrawing(want); // AIDRAG
    return;
  }
  // The white line between a sleeve's band and the sleeve, left out when the layout says so (as in the mock-ups).
  const sleeves = panels.filter((p) => p.role === 'sleeveL' || p.role === 'sleeveR');
  let image = join && sleeves.length ? joinLines(file.image, sleeves) : file.image;
  // The pocket marks on the leg pieces become pocket openings, as on the made shorts.
  const legs = panels.filter((p) => p.role === 'legL' || p.role === 'legR');
  // Each with its side line (where the 3D side seam goes), so the openings face the front with their lip as made.
  if (legs.length) image = drawPockets(image, legs.map((p) => ({ ...p, side: panelSides(p).left?.[1] })));
  layout = { key, image, panels };
  // Which file is on the kit (for checks from outside, such as automated tests).
  document.body.dataset.layout = String(want.asset);
}
/**
 * AIDRAG 2026-12-07 (user: an AI design on the model can be dragged): a design picture moved on the garment,
 * design.layout.shift = { front: [dx, dy], back: [dx, dy] } in parts of that side's width / height in the picture
 * (-1..1; right and down are positive). The picture inside each side's outline is slid by that much (what it uncovers
 * takes the side's own colour) before it is put on the garment; its outline, colours and cut stay as read. No shift:
 * the picture as it is (layout.print null), exactly as before.
 */
function shiftDrawing(want) {
  if (!layout?.drawing) return;
  const of = (role) => { const v = want?.shift?.[role]; return Array.isArray(v) && v.length === 2 && v.every((n) => Number.isFinite(n)) ? v.map((n) => Math.round(Math.max(-1, Math.min(1, n)) * 1000) / 1000) : [0, 0]; };
  const shift = { front: of('front'), back: of('back') }, key = JSON.stringify(shift);
  if ((layout.shiftKey ?? null) === key) return;
  const none = !shift.front[0] && !shift.front[1] && !shift.back[0] && !shift.back[1];
  if (none && !layout.print) { layout.shiftKey = key; return; }
  layout.shiftKey = key;
  layout.print = none ? null : shiftedDrawing(layout.image, layout.panels, shift);
  parts.forEach((p) => { p.painter.layoutBase = null; });
}
function shiftedDrawing(image, panels, shift) {
  const c = document.createElement('canvas'); c.width = image.width; c.height = image.height;
  const g = c.getContext('2d'); g.drawImage(image, 0, 0);
  for (const p of panels) {
    const s = shift[p.role];
    if (!s || (!s[0] && !s[1]) || !p.outline?.length) continue;
    g.save();
    g.beginPath(); p.outline.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.clip();
    g.fillStyle = panelColour(image, p, 0.45, 0.8, true) ?? '#000000';
    g.fillRect(p.x0 - 2, p.y0 - 2, p.x1 - p.x0 + 4, p.y1 - p.y0 + 4);
    // (Only the side's own drawing moves: the page around it stays out.)
    const w = Math.ceil(p.x1 - p.x0) + 4, h = Math.ceil(p.y1 - p.y0) + 4, own = document.createElement('canvas'); own.width = w; own.height = h;
    const o = own.getContext('2d'); o.translate(-(p.x0 - 2), -(p.y0 - 2));
    o.beginPath(); p.outline.forEach(([x, y], i) => (i ? o.lineTo(x, y) : o.moveTo(x, y))); o.closePath(); o.clip(); o.drawImage(image, 0, 0);
    g.drawImage(own, p.x0 - 2 + s[0] * (p.x1 - p.x0), p.y0 - 2 + s[1] * (p.y1 - p.y0));
    g.restore();
  }
  return c;
}
/** The host's answer to layoutWanted: {asset, src} or {asset, error}. */
function layoutFile({ asset, src, error } = {}) {
  if (!layoutAsked || layoutAsked.asset !== asset) return;
  if (src) layoutAsked.resolve(src); else layoutAsked.reject(new Error(error || 'The print layout file could not be loaded.'));
}
/** A garment drawing's binding colour (MODELQ4 2026-11-17): the commonest vivid colour in a thin strip just inside the
 * drawing's outline over its upper part (neck, straps, armholes), not the body's colour `body`; null when there is none. */
// (`edge`: the outline points to read along; a sleeved top's band is its collar, so only its neckline is read: its sleeves'
// edges (another colour) were taken for the band, CLIENT598 2026-11-18, the RL Jersey's band came out navy, not yellow.)
function bindingColour(image, panel, body, edge = panel.outline) {
  const x0 = Math.max(0, Math.floor(panel.x0) - 4), y0 = Math.max(0, Math.floor(panel.y0) - 4), w = Math.min(image.width - x0, Math.ceil(panel.x1) - x0 + 8), h = Math.min(image.height - y0, Math.ceil(panel.y1) - y0 + 8);
  const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h);
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(image, x0, y0, c.width, c.height, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height).data, mid = [(panel.x0 + panel.x1) / 2 - x0, (panel.y0 + panel.y1) / 2 - y0], bins = new Map(), o = edge;
  const rgb = (hx) => [1, 3, 5].map((k) => parseInt(hx.slice(k, k + 2), 16)), b0 = rgb(body), pw = panel.x1 - panel.x0;
  const at = (x, y) => { const k = (y * c.width + x) * 4; return [d[k], d[k + 1], d[k + 2]]; };
  const bg = at(0, 0), isBg = (p) => Math.hypot(p[0] - bg[0], p[1] - bg[1], p[2] - bg[2]) < 40;
  for (let i = 0; i < o.length; i++) {
    const px = o[i][0] - x0, py = o[i][1] - y0;
    if (py - 4 > (panel.y1 - panel.y0) * 0.45) continue;
    const l = Math.hypot(mid[0] - px, mid[1] - py) || 1, ux = (mid[0] - px) / l, uy = (mid[1] - py) / l;
    // from the drawing's own edge (the first pixel off the background) a strip 3.5% of its width in
    let s0 = null;
    for (let s = 0; s < 0.05 * pw && s0 === null; s += 1) { const x = Math.round(px + ux * s), y = Math.round(py + uy * s); if (x >= 0 && y >= 0 && x < c.width && y < c.height && !isBg(at(x, y))) s0 = s; }
    if (s0 === null) continue;
    for (let s = s0 + 1; s <= s0 + 0.035 * pw; s += 1) {
      const x = Math.round(px + ux * s), y = Math.round(py + uy * s); if (x < 0 || y < 0 || x >= c.width || y >= c.height) continue;
      const [r, gg, bb] = at(x, y), mx = Math.max(r, gg, bb), mn = Math.min(r, gg, bb);
      if (mx - mn < 60 || mx < 90 || Math.hypot(r - b0[0], gg - b0[1], bb - b0[2]) < 80) continue;
      const key = `${r >> 5},${gg >> 5},${bb >> 5}`, e = bins.get(key) ?? bins.set(key, [0, 0, 0, 0]).get(key);
      e[0] += r; e[1] += gg; e[2] += bb; e[3]++;
    }
  }
  const best = [...bins.values()].sort((a, b) => b[3] - a[3])[0];
  if (!best || best[3] < 12) return null;
  return `#${best.slice(0, 3).map((v) => Math.round(v / best[3]).toString(16).padStart(2, '0')).join('')}`;
}
/** Each part's print, drawn from the layout's panels (once per part), and its collar or waistband colour. */
function warpParts() {
  /* FIXER21-FIT */ for (const part of parts) if (part.tripo && !(layout && part.varsityLayout?.fit)) fitRestore(part.tripo);
  /* FIXER25-FIT: the tile's own objects (ids 'tile-...', a netball bib's GA) are not printed over an upload on a model with a fit (as the
  // American football jersey's, texture.js paintLayers): they sat at the hem */ for (const part of parts) if (part.painter.model && part.painter.model.drawn === 'fit' && !(layout && part.varsityLayout?.fit)) part.painter.model.drawn = undefined;
  if (!layout) return;
  const byRole = Object.fromEntries(layout.panels.map((p) => [p.role, p]));
  for (const part of parts) {
    /* FIXER20-KT: a kept tile's other garments keep their own look */ if (kitKeep() && (fitKit() /* FIXER25-FIT: a kept multi-part tile: its top(s) take the upload, its shorts / pants keep their own look */ ? ['shorts', 'trackpants', 'bballshorts'].includes(part.painter.kind) : part.painter.kind !== layout.garment && !(bottomsTile() && fitPart(part)))) continue; /* FIXER21-FIT: a bottoms tile's own model takes the upload */
    if (part.painter.layoutBase || part.garment.socks || part.garment.skirt || part.garment.cap || part.garment.hat) continue;
    const { painter } = part, shorts = painter.kind === 'shorts';
    // (A drawing on a ready-made model with its own sleeves measured: its sleeves printed on them (layout-warp.js
    // MODEL_SLEEVES), and grown past the garment's outline where the model's own places reach, its band swatches kept
    // (drawingGrow).)
    const own = layout.drawing ? modelFlatOf(part.tripo?.data) : null;
    const grow = own ? drawingGrow(painter, painter.model?.swatch?.length ? painter.model.swatch : BAND_SWATCH) : null;
    // (FIXER19-VL 11 Dec: a factory print layout on the varsity jacket's model: each layout piece on its own piece of the model,
    // read from the file as it is (its sleeves' white lines not joined: the model's cuffs are pieces of their own).)
    /* FIXER21-FIT: one upload path: a model with a fit takes every upload through it (fitlayout.js) */ const fitImg = layoutFiles.get(design.layout?.asset)?.image ?? layout.print ?? layout.image, fitMain = byRole.front ?? byRole.back ?? byRole.legL ?? byRole.legR;
    let fitGiven = null;   // FIXER40 m-sw40: the colour the fit was given (the check screen's front's)
    part.varsityLayout = part.tripo && FIT_MODELS.has(tripoOf(painter.kind)) ? fitLayout(layout.drawing ? layout.print ?? layout.image : fitImg, layout.panels, painter, part.tripo, (fitGiven = fitMain ? panelColour(layout.image, fitMain, 0.45, 0.8, !!layout.drawing) : design.main), { drawing: !!layout.drawing }) : null;
    /* FIXER25-FIT */ if (part.varsityLayout?.fit && painter.model && !painter.model.drawn) painter.model.drawn = 'fit';
    /* FIXER28-EC: under a fitted upload the model's places are the fit's own (fitlayout.js), so its per-pixel edge lines (edgeCut) are off there */ if (part.varsityLayout?.fit) { const geo = part.tripo.geometry, cd = geo.getAttribute('cutD'); if (cd && geo.userData.fitBase?.attrs?.cutD !== cd) { for (let i = 1; i < cd.array.length; i += 2) cd.array[i] = 0; cd.needsUpdate = true; } }
    if (!part.varsityLayout) part.varsityLayout = !layout.drawing && part.tripo && tripoOf(painter.kind) === VARSITY_JACKET ? varsityLayout(renderer, layoutFiles.get(design.layout?.asset)?.image ?? layout.image, layout.panels, painter, part.tripo, byRole.front ?? byRole.back ? panelColour(layout.image, byRole.front ?? byRole.back, 0.45, 0.8) : design.main) : null;
    painter.layoutBase = part.varsityLayout?.canvas ?? warpLayout(renderer, own?.erase && layout.drawing ? eraseOutline(layout.print ?? layout.image, layout.image, layout.panels, own.erase, own.shrink) : layout.print ?? layout.image, regionsFor(painter, layout.panels, layout.image, { drawing: !!layout.drawing, own }), painter.canvas.width, painter.canvas.height, grow);
    const main = shorts ? byRole.legL ?? byRole.legR : byRole.front ?? byRole.back;
    // (A drawing: its commonest colour, never a blend of its colours: CLIENT598.)
    painter.layoutFill = main ? panelColour(layout.image, main, 0.45, 0.8, !!layout.drawing) : design.main;
    part.layoutRim = shorts ? (main ? panelColour(layout.image, main, 0, 0.06) : null) : byRole.neck ? panelColour(layout.image, byRole.neck) : painter.layoutFill;
    // A drawing's collar: the colour of its neckline's trim, just in from the edge.
    if (layout.drawing && main) {
      const w = main.x1 - main.x0, middle = [(main.x0 + main.x1) / 2, (main.y0 + main.y1) / 2];
      part.layoutRim = lineColour(layout.image, drawingSides(main.outline, !!DRAWN[layout.garment]?.CT).sides[0], middle, Math.max(4, 0.012 * w));
    }
    // The inside's colour: the print's commonest colour (label.js).
    part.layoutInside = main ? mainColour(layout.image, main) : null;
    /* FIXER21-FIT: a model under the one upload path: its collar / bands in the upload's own trim colour, its inside its body's */ if (part.varsityLayout?.fit && (!part.varsityLayout.drawing || part.varsityLayout.bottoms)) { if (part.varsityLayout.trim) part.layoutRim = part.layoutBand = part.varsityLayout.trim; } if (part.varsityLayout?.fit) { painter.layoutFill = part.varsityLayout.plain ?? painter.layoutFill; part.layoutInside = (fitElsewhere(fitGiven, part.varsityLayout.plain) ? null : part.layoutInside) ?? part.varsityLayout.plain; } /* (and its fill and inside the upload's own body colour, never the tile's: a top's picture on shorts) */
    /* FIXER19-VL2: the varsity model's inside in its layout's body colour (a lighter mean showed as a grey patch on the shoulders) */ if (part.varsityLayout?.body) part.layoutInside = part.varsityLayout.body;
    // (A ready-made model (MODELQ4): its bands take the drawing's own binding colour (bindingColour), else the neckline's.)
    part.layoutBand = null;
    // (And a model printed from its swatches (its bindings' and inside's plain colours: the basketball singlet, the netball
    // bib; MODELQ6 2026-11-17): its bindings the drawing's binding colour, its inside the drawing's own colour (texture.js).)
    if (layout.drawing && main && (part.tripo?.partKeys || painter.model?.swatch?.length)) {
      const w = main.x1 - main.x0, middle = [(main.x0 + main.x1) / 2, (main.y0 + main.y1) / 2], neckline = drawingSides(main.outline, !!DRAWN[layout.garment]?.CT).sides[0];
      part.layoutBand = bindingColour(layout.image, main, lineColour(layout.image, neckline, middle, Math.max(8, 0.06 * w)), DRAWN[layout.garment]?.CT ? neckline : main.outline) ?? part.layoutRim;
    }
    painter.layoutSwatch = (layout.drawing || part.varsityLayout?.fit /* FIXER25-FIT: a print layout / mockup on a model with a fit too (the basketball singlet's bindings and inside kept the tile's colour) */) && painter.model?.swatch?.length && (!painter.model.keys || painter.model.areas) ? { band: part.layoutBand ?? part.layoutRim, inside: part.layoutInside ?? painter.layoutFill } : null;
    // The trim colour (the neck trim's), for the shorts' eyelets and cord tips.
    part.layoutAccent = byRole.neck ? panelColour(layout.image, byRole.neck) : null;
  }
}
/**
 * A new print layout from the host ({id, src: data URL of a PDF, SVG or picture, name, asset: the host's id for the
 * file}): its panels found, named from their labels and shown for checking. Posts {type: 'layout', id, roles, hemFold,
 * parts, panels} (the host then puts it on with setDesign({layout: {asset, name, roles, hemFold, parts}})),
 * {type: 'layout', id, cancelled: true} or {type: 'layout', id, error}.
 * A garment drawing (`drawing: true`; `garment`: the host's guess of what it is): its front and back found and shown
 * for checking with the garment; posts {type: 'layout', id, kind: 'drawing', roles, parts: [garment], panels} (put on
 * with setDesign({garment, layout: {asset, name, roles, kind: 'drawing', parts}})).
 */
async function checkLayout({ id, src, name = 'Print layout', asset = null, drawing = false, garment = null, known = false } = {}) {
  try {
    const file = await readLayoutFile(src, drawing);
    if (asset != null) { keepFile(fileKey(asset, drawing), file); layoutMissing.delete(asset); }
    // The host hides its own buttons over the 3D view while the check screen is open.
    post({ type: 'modal', open: true });
    let options = {};
    if (drawing) {
      // Only garment shapes are named front and back (a mock-up's detail panels, a photo's shapes are not); with no
      // clean pair the person is told, and chooses (the check screen will not put a non-garment shape on the kit).
      // (FIXER41 30 Dec, the user: a flat drawing's pieces drawn apart (its front and back plain boxes, its two sleeves beside them:
      // layout.js `piece`) are the garment's too; one of them read as a garment shape no longer greyed out the others)
      let usable = file.found.map((p) => garmentShape(p) || !!p.piece);
      // (Client 1201: no shape read as a garment: the check screen still opens with the drawn shapes, so the person marks
      // the front and the back, instead of nothing going on the kit.)
      if (!usable.some(Boolean)) usable = file.found.map((p) => !p.frame && (p.x1 - p.x0) * (p.y1 - p.y0) > 0.02 * (file.image?.width ?? 1) * (file.image?.height ?? 1));
      // A picture from the host's own AI (`known`: task 9.116) with no garment shape to read: said at once, with no
      // check screen that could only be cancelled (the host keeps the design's colours, crest and lettering).
      if (known && !usable.some(Boolean)) {
        post({ type: 'modal', open: false });
        throw new Error('its garment shapes could not be read');
      }
      file.found.forEach((p, i) => { if (!usable[i]) p.role = 'none'; });
      const big = Math.max(0, ...file.found.filter((_, i) => usable[i]).map((p) => (p.x1 - p.x0) * (p.y1 - p.y0)));
      const many = file.found.filter((p, i) => usable[i] && (p.x1 - p.x0) * (p.y1 - p.y0) > 0.5 * big).length > 2;
      const named = file.found.filter((p) => p.role === 'front' || p.role === 'back').length;
      // The garment it is: the one asked for when the host knows it (`known`: a 3DEEZI TEAM request names it), else from
      // its shape: sleeves make it a jersey, tee or polo (the one asked for, else a jersey). The person can still change it.
      const main = file.found.find((p) => p.role === 'front') ?? file.found.find((p) => p.role === 'back');
      const sleeved = main ? sleevedShape(main.outline) || file.found.some((p) => p.piece && /^sleeve[LR]$/.test(p.role)) : false;   /* FIXER41: or its sleeves drawn apart */
      const guess = /* FIXER20-KT */ kitTop() ?? (known && Object.hasOwn(DRAWN, garment) ? garment : sleeved ? (['jersey', 'nfljersey', 'shooting-shirt', 'tee', 'polo', 'pocketpolo'].includes(garment) ? garment : ['jersey', 'nfljersey', 'shooting-shirt', 'tee', 'polo', 'pocketpolo'].includes(design.garment) ? design.garment : 'jersey') : [garment, design.garment].includes('netball-dress') ? 'netball-dress' : 'singlet');
      options = {
        drawing: true,
        garments: Object.fromEntries(Object.keys(DRAWN).map((g) => [g, DRAWN_NAMES[g] ?? g])),
        garment: guess,
        dots: file.found.map((p, i) => (usable[i] && !p.piece ? Object.values(drawingSides(p.outline, sleevedShape(p.outline)).corners).map((k) => p.outline[k]) : [])),
        usable,
        warning: !named || many ? 'This looks like a photo or presentation mockup. Use your flat design (front and back drawn side by side), or choose the front and back below.' : '',
        remark: file.found.plain === false ? 'This picture is a photo mockup: its lighting and folds are printed onto the 3D kit as they are (a flat drawing gives the cleanest kit).' : '',
      };
    }
    const choice = await confirmPanels(file.image, file.found, name, options).finally(() => post({ type: 'modal', open: false }));
    if (!choice) { post({ type: 'layout', id, cancelled: true }); return; }
    const used = namePanels(file.image, file.found, choice.roles, !drawing && choice.fold);
    const panels = used.map((p) => ({ role: p.role, label: p.label }));
    if (drawing) post({ type: 'layout', id, kind: 'drawing', roles: choice.roles, parts: [drawnGarment(choice.garment)], panels, /* FIXER21-FIT */ keep: fitKeepsGarment() });
    else post({ type: 'layout', id, roles: choice.roles, hemFold: choice.fold, joinLines: choice.join, parts: layoutParts(used), panels, /* FIXER27-FIT: a print layout on a tile whose parts all take uploads (the RL kit): its garment kept */ keep: fitKeepsGarment() });
  } catch (error) {
    post({ type: 'layout', id, error: error.message });
  }
}

// ---------- design board (2D print panels) and picking
let boardPending = false;
const board = createBoard({
  getParts: () => parts,
  getDesign: () => design,
  onSelect: (id) => post({ type: 'selection', id }),
  // Board edits repaint locally (throttled) and are reported to the host on release.
  onLayers: (layers, final) => {
    design.layers = layers;
    if (final) post({ type: 'layers', layers });
    repaintSoon();
  },
  // The fixed marks (wordmark, crest, sponsor, name, number) moved, resized, turned or hidden.
  onMarks: (marks, final) => {
    design.marks = marks;
    if (final) post({ type: 'marks', marks });
    repaintSoon();
  },
});
function repaintSoon() {
  if (boardPending) return;
  boardPending = true;
  enqueuePaint(async () => { boardPending = false; await paintAll(); }).catch(() => {});
}

const raycaster = new THREE.Raycaster();
/** Normalised screen point (0..1) -> where it lands on the kit. */
function pickAt(nx, ny) {
  if (![nx, ny].every(Number.isFinite) || nx < 0 || nx > 1 || ny < 0 || ny > 1) return { hit: false };
  const onBoard = board.pick(nx, ny);
  if (onBoard) { const zone = zoneAt(onBoard.kind, onBoard.x, onBoard.y, onBoard.side); return { hit: true, ...onBoard, zone, partKey: partAt(onBoard.kind, zone, onBoard.side, onBoard.x, onBoard.y) }; }
  if (board.visible) return { hit: false };
  raycaster.setFromCamera(new THREE.Vector2(nx * 2 - 1, -(ny * 2 - 1)), camera);
  const meshes = [];
  kit.traverse((o) => { if (o.isMesh && o.userData.part !== undefined) meshes.push(o); });
  const hit = raycaster.intersectObjects(meshes, false)[0];
  if (!hit?.uv) return { hit: false };
  const painter = parts[hit.object.userData.part].painter;
  const at = painter.fromCanvas(hit.uv.x * painter.canvas.width, (1 - hit.uv.y) * painter.canvas.height);
  const zone = zoneAt(painter.kind, at.x, at.y, at.side);
  // (FIXER43 30 Dec, m-wpb2: and the Waterproof Jacket's own area there (hood, lining, rib), so a tap on its cuffs or hem band
  // opens their own colour in the app, not the front's.)
  const area = waterproofPieceArea(painter, hit);
  return { hit: true, part: painter.partName, kind: painter.kind, ...at, zone, partKey: piecePartAt(painter, hit, at) ?? partAt(painter.kind, zone, at.side, at.x, at.y), ...(area ? { area } : {}) };
}

// ---------- tap the kit to pick a colour (the Colours panel: host command colourPick on / off)
let colourPicking = false;
/** Tap the kit to choose a part (the host's part panel: command partPick on / off). */
let partPicking = false;
/** Which part of a kit group a mesh is: 'fabric', 'rim', 'rib', 'zip', 'cords', 'snaps', 'welt', 'inside', 'label', 'cord', 'metal'. */
function partOf(o, part) {
  const inGroup = (g) => { for (let x = o; x; x = x.parent) if (x === g) return true; return false; };
  if (o === part.rim) return 'rim';
  if (o.material === part.inside) return 'inside';
  if (part.label && inGroup(part.label)) return 'label';
  if (part.cord && inGroup(part.cord.group)) return o.material === part.cord.metal ? 'metal' : 'cord';
  const h = part.hoodie, t = part.track, v = part.varsity;
  if (h?.zip && inGroup(h.zip.group)) return 'zip';
  if (h?.cords && inGroup(h.cords.group)) return 'cords';
  if (h && o.material === h.rib) return 'rib';
  if (h && o.material === h.channel) return 'channel';
  if (t) {
    if (t.zips.some((z) => inGroup(z.group))) return 'zip';
    if (t.cords && inGroup(t.cords.group)) return 'cords';
    if (o.material === t.rib) return 'rib';
    if (o.material === t.garage || o.material === t.channel) return 'collarTrim';
  }
  if (v && o.material === v.snaps) return 'snaps';
  if (v && o.material === v.rib) return 'vrib';
  return 'fabric';
}
/** A tap at a normalised screen point -> {hit, slot, area, zone, part} and the 3D hit (for the glow). */
function colourAt(nx, ny) {
  if (board.visible) return { hit: false };
  raycaster.setFromCamera(new THREE.Vector2(nx * 2 - 1, -(ny * 2 - 1)), camera);
  const meshes = [];
  parts.forEach((part) => part.rim.parent.traverse((o) => { if (o.isMesh && o.visible && !o.userData.glow) meshes.push(o); }));
  const hit = raycaster.intersectObjects(meshes, false).find((h) => h.object.visible);
  if (!hit) return { hit: false };
  const part = parts.find((p) => { for (let x = hit.object; x; x = x.parent) if (x === p.rim.parent) return true; return false; });
  if (!part) return { hit: false };
  const painter = part.painter, kind = painter.kind;
  let piece = partOf(hit.object, part);
  const mat = Array.isArray(hit.object.material) ? hit.object.material[hit.face?.materialIndex ?? 0] : hit.object.material;
  if ((part.hoodie?.lining ?? part.track?.lining ?? []).includes(mat)) piece = 'lining';
  let zone = null, pixel = null, at = null;
  if ((piece === 'fabric' || piece === 'vrib') && hit.uv) {
    const px = hit.uv.x * painter.canvas.width, py = (1 - hit.uv.y) * painter.canvas.height;
    at = painter.fromCanvas(px, py);
    zone = zoneAt(kind, at.x, at.y, at.side);
    try { const d = painter.ctx.getImageData(Math.floor(px), Math.floor(py), 1, 1).data; pixel = [d[0], d[1], d[2]]; } catch { /* no pixel */ }
  }
  // (The Rugby League shorts' printed waistband (painter.modelBand) is picked as the made shorts' waistband rib is.)
  if (piece === 'fabric' && at && part.tripo && painter.modelBand && at.y >= painter.modelBand) { piece = 'rim'; zone = null; pixel = null; at = null; }
  const areaBy = { lining: part.track ? 'collar' : part.varsity ? null : 'lining', rib: part.track ? 'cuffs' : 'rib', zip: 'zip', channel: 'hood', collarTrim: 'collar', snaps: 'snaps', cords: part.hoodie ? 'lining' : null };
  const fixedBy = { rim: 'secondary', cord: 'main', metal: 'accent', cords: part.track ? 'secondary' : null, label: 'main' };
  let area = areaBy[piece] ?? null, fixed = fixedBy[piece] ?? null;
  if (piece === 'inside') { if (part.varsity) area = 'lining'; else fixed = 'main'; }
  if (piece === 'vrib' && zone !== 'body') area = null;
  // (FIXER34 24 Dec, the user's yes: the Waterproof Jacket's hood, hood lining and cuffs and hem band are model pieces drawn in
  // their own colours, not in the print under them: a tap on one is that part's area row, whatever the print there shows.)
  if (piece === 'fabric' && !area && !fixed && HEX6.test(design.zoneColors?.waterproofJacket ?? '')) area = waterproofPieceArea(painter, hit);
  // (The basketball singlet's model, BBSINGLET: its bindings and inside are printed from plain swatches beside the pattern
  // (texture.js paintModelSwatches): a tap there is the neck trim (the collar part, as a rib), an armhole's binding (the
  // trim colour) or the inside (the body's colour).)
  const swatch = painter.model && at?.side === 'front' ? (painter.model.swatch ?? []).findIndex(([sx, sy]) => Math.abs(at.x - sx) < 0.021 && Math.abs(at.y - sy) < 0.021) : -1;
  if (swatch >= 0) { if (swatch === 0) piece = 'rim'; fixed = swatch === 2 ? 'main' : 'secondary'; zone = null; at = null; pixel = null; }
  // A print layout's own colours are not the kit's: the zone decides.
  const result = colourFor(design, { kind, zone: zone ?? (piece === 'rim' ? 'collar' : 'trim'), pixel: layout ? null : pixel, area, fixed, fullPrint: fullPrintAt(painter, zone) });
  // (The netball bib's edge binding and side ties: their own colour areas, NBBIB.)
  if (swatch >= 0 && painter.model?.areas?.[swatch]) result.area = painter.model.areas[swatch];
  // The part (task 9.134): the print's part there, the collar or waistband rib; none on the jackets' own trims.
  const partKey = piece === 'rim' ? (painter.partName === 'shorts' ? 'waistband' : 'collar') : piece === 'fabric' && at ? (piecePartAt(painter, hit, at) ?? partAt(kind, zone, at.side, at.x, at.y)) : null;
  const where = at ? { side: at.side, x: at.x, y: at.y } : {};
  return { hit: true, ...result, pixel, zone: zone ?? (piece === 'rim' ? 'collar' : 'trim'), part: painter.partName, partKey, ...where, garment: design.garment, point: hit.point, normal: hit.face?.normal ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : null, object: hit.object, material: piece === 'fabric' ? null : mat, piece: part };
}
/**
 * (FIXER34 24 Dec) The Waterproof Jacket's own area under a hit: 'hood', 'lining' or 'rib' when the model piece there is one
 * of them (its key plain:zone:<area>|...), else null. The piece as piecepaint.js piecePartAt finds it (the two pieces each
 * point lies between, the hit point's side of their line).
 */
function waterproofPieceArea(painter, hit) {
  const keys = painter.model?.pieces ? painter.model.keys : null, geo = hit?.object?.geometry, uv = geo?.getAttribute('uv'), pc = geo?.getAttribute('piece');
  if (!keys || !hit.face || !hit.uv || !uv || !pc) return null;
  const vs = [hit.face.a, hit.face.b, hit.face.c], [p0, p1, p2] = vs.map((v) => [uv.getX(v), uv.getY(v)]);
  const d = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p2[0] - p0[0]) * (p1[1] - p0[1]), u = hit.uv.x - p0[0], w = hit.uv.y - p0[1];
  const l1 = Math.abs(d) < 1e-14 ? 1 / 3 : (u * (p2[1] - p0[1]) - (p2[0] - p0[0]) * w) / d, l2 = Math.abs(d) < 1e-14 ? 1 / 3 : ((p1[0] - p0[0]) * w - u * (p1[1] - p0[1])) / d;
  const l = [1 - l1 - l2, l1, l2], mix = (get) => vs.reduce((s, v, i) => s + l[i] * get(v), 0), ix = (v) => Math.floor(v + 0.5) - 1;
  const brD = (q) => (q >= 99.5 && q < 199.5 ? q - (q >= 149.5 ? 150 : 100) : q), a = ix(mix((v) => brD(pc.getX(v)))), b = ix(mix((v) => brD(pc.getY(v)))), z = mix((v) => pc.getZ(v));
  const k = a === b || z >= 0 ? a : b;
  return /^plain:zone:(hood|lining|rib)\|/.exec(k >= 0 ? keys[k] ?? '' : '')?.[1] ?? null;
}
/** Whether the pattern where `zone` is, is a full-colour uploaded print (its own colours, not the kit's). */
function fullPrintAt(painter, zone) {
  const picture = zone ? design.zones?.[zone] : null;
  const tile = typeof picture === 'string' && picture !== 'None' ? painter.zoneTile(design, picture) : null;
  return tile ? !!tile.fullColour : !!painter._print;
}
/**
 * (FIXER43 30 Dec, user: "when I click on number, why do sleeve change color?") The glow layer shows `picture`: a part's
 * mask or a tapped pattern's pixels (a quarter of the print's size) or a chosen object's outline (half of it). A texture
 * keeps the size it was first shown at (three.js), and a picture of another size went into it only in part or not at all:
 * after a sleeve tap a tap on the number lit the sleeve, after Parts > Front the whole front, and a sleeve tap after the
 * number lit shrunken shapes on the chest. A picture of another size gets a texture of its own.
 */
function glowShows(mat, picture) {
  const map = mat.map, size = map?.userData.size;
  if (map && size?.[0] === picture.width && size?.[1] === picture.height) { map.image = picture; map.needsUpdate = true; return; }
  map?.dispose();
  mat.map = new THREE.CanvasTexture(picture);
  mat.map.userData.size = [picture.width, picture.height];
  mat.needsUpdate = true;
}
/**
 * A whole part lights up (task 9.134): a flash, or held (the part chosen in the host's panel, a drag over it) until
 * cleared; the collar and the waistband (3D rib) glow on their own. False when the part is not on this piece.
 */
let heldGlow = null;
function partGlow(piece, key, { hold = false } = {}) {
  if (!piece || !key) return false;
  if (key === 'collar' || key === 'waistband') {
    const m = piece.rim.material;
    if (!piece.rim.visible || !m.emissive) return false;
    gsap.killTweensOf(m.emissive);
    const e = { v: hold ? 0.3 : 0.5 };
    m.emissive.setScalar(e.v);
    if (!hold) gsap.to(e, { v: 0, duration: 0.9, ease: 'power2.out', onUpdate: () => m.emissive.setScalar(e.v) });
    if (hold) heldGlow = { piece, key };
    return true;
  }
  const mask = piece.painter.partMask(key);
  if (!mask) return false;
  const mat = piece.glow.material;
  glowShows(mat, mask);
  piece.glow.visible = true;
  gsap.killTweensOf(mat);
  if (hold) { heldGlow = { piece, key }; gsap.to(mat, { opacity: 0.42, duration: 0.2 }); }
  else { mat.opacity = 0.75; gsap.to(mat, { opacity: 0, duration: 1, ease: 'power2.out', onComplete: () => { if (heldGlow?.piece !== piece) piece.glow.visible = false; } }); }
  return true;
}
/** The pattern's pixels (those near the tapped ink colour) flash. False when none is found. */
let glowCanvas = null;
function patternGlow(piece, ink) {
  const src = piece.painter.canvas, W = Math.round(src.width / 4), H = Math.round(src.height / 4);
  // (LIVEFIX L1 2026-11-12: one canvas kept and cleared, not a new one per tap.)
  const m = (glowCanvas ??= document.createElement('canvas'));
  if (m.width !== W || m.height !== H) { m.width = W; m.height = H; }
  const g = m.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H); g.drawImage(src, 0, 0, W, H);
  const img = g.getImageData(0, 0, W, H), d = img.data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    const on = Math.abs(d[i] - ink[0]) + Math.abs(d[i + 1] - ink[1]) + Math.abs(d[i + 2] - ink[2]) < 60;
    d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = on ? 255 : 0; if (on) n++;
  }
  if (!n) return false;
  g.putImageData(img, 0, 0);
  const mat = piece.glow.material;
  glowShows(mat, m);
  piece.glow.visible = true;
  gsap.killTweensOf(mat);
  mat.opacity = 0.75;
  gsap.to(mat, { opacity: 0, duration: 1, ease: 'power2.out', onComplete: () => { if (heldGlow?.piece !== piece) piece.glow.visible = false; } });
  return true;
}
/** The held glow goes out. */
function clearGlow() {
  const held = heldGlow;
  heldGlow = null;
  if (!held) return;
  if (held.key === 'collar' || held.key === 'waistband') { held.piece.rim.material.emissive?.setScalar(0); return; }
  const mat = held.piece.glow.material;
  gsap.killTweensOf(mat);
  gsap.to(mat, { opacity: 0, duration: 0.2, onComplete: () => { if (!heldGlow) held.piece.glow.visible = false; } });
}
/** The host's part panel: light up a part ({part: 'top' | 'shorts', key, hold}) or clear the held glow (null). */
function glowPart(arg) {
  if (!arg || !(arg.key || arg.keys?.length)) { clearGlow(); return; }
  if (arg.hold) clearGlow();
  // keys (task 9.137): several parts at once (every part a kit colour covers), on whichever piece each is.
  const pieceOf = (key) => (/^shorts|^waistband/.test(key) ? 'shorts' : 'top');
  const keys = arg.keys ?? [arg.key];
  for (const piece of parts) {
    const mine = keys.filter((key) => (arg.keys ? pieceOf(key) : arg.part ?? pieceOf(key)) === piece.painter.partName);
    for (const rib of mine.filter((key) => key === 'collar' || key === 'waistband')) partGlow(piece, rib, { hold: !!arg.hold });
    const printed = mine.filter((key) => key !== 'collar' && key !== 'waistband');
    if (printed.length) partGlow(piece, printed.length === 1 ? printed[0] : printed, { hold: !!arg.hold });
  }
}
/** The tapped part glows briefly: the whole part (task 9.134), else a bright ring where it was tapped and a separate trim's own glow. */
function glowAt({ point, normal, material, piece, partKey, slot, pixel }) {
  // A tap on the pattern (task 9.137): only the pattern's own pixels (the tapped ink colour) light up.
  if ((slot === 'pattern' || slot === 'pattern-image') && pixel && piece && patternGlow(piece, pixel)) return;
  if (partKey && partGlow(piece, partKey)) return;
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.028, 0.044, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthTest: false, toneMapped: false, side: THREE.DoubleSide }));
  ring.renderOrder = 999;
  ring.position.copy(point);
  if (normal) ring.lookAt(point.clone().add(normal)); else ring.lookAt(camera.position);
  scene.add(ring);
  const s = { k: 0.6, o: 0.95 };
  gsap.to(s, { k: 2.2, o: 0, duration: 0.7, ease: 'power2.out', onUpdate: () => { ring.scale.setScalar(s.k); ring.material.opacity = s.o; }, onComplete: () => { scene.remove(ring); ring.geometry.dispose(); ring.material.dispose(); } });
  if (material?.emissive) {
    const was = material.emissive.clone(), e = { v: 0.45 };
    gsap.to(e, { v: 0, duration: 0.7, ease: 'power2.out', onUpdate: () => material.emissive.copy(was).lerp(new THREE.Color(0xffffff), e.v), onComplete: () => material.emissive.copy(was) });
  }
}
/** Drag to kit: the part under the pointer glows while something is dragged over the kit (host command dragHover). */
let hoverRing = null;
function dragHover(arg) {
  const at = arg && Number.isFinite(arg.x) && Number.isFinite(arg.y) ? arg : null;
  const found = at ? colourAt(at.x, at.y) : { hit: false };
  if (!found.hit) {
    if (hoverRing) hoverRing.visible = false;
    clearGlow();
    if (at) post({ type: 'dragHover', hit: false });
    return;
  }
  if (found.partKey) {
    if (hoverRing) hoverRing.visible = false;
    if (heldGlow?.piece !== found.piece || heldGlow?.key !== found.partKey) { clearGlow(); partGlow(found.piece, found.partKey, { hold: true }); }
    const where = pickAt(at.x, at.y);
    post({ type: 'dragHover', ...where, hit: where.hit !== false });
    return;
  }
  clearGlow();
  if (!hoverRing) {
    hoverRing = new THREE.Mesh(new THREE.RingGeometry(0.03, 0.05, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthTest: false, toneMapped: false, side: THREE.DoubleSide }));
    hoverRing.renderOrder = 999;
    scene.add(hoverRing);
  }
  hoverRing.visible = true;
  hoverRing.position.copy(found.point);
  if (found.normal) hoverRing.lookAt(found.point.clone().add(found.normal)); else hoverRing.lookAt(camera.position);
  const where = pickAt(at.x, at.y);
  post({ type: 'dragHover', ...where, hit: where.hit !== false });
}
// ---------- objects on the 3D kit (task 9.144): tap the crest, a word, the name, the number or a logo to select it;
// drag to move, pinch or the bar to resize, turn, change the crest's shape, edit the words, remove. A tap on an empty
// chest spot offers "Add logo here" / "Add text here". The host turns it on (command objectEdit) in its Studio; the
// changes reach it as the board's do ({type:'marks'} / {type:'layers'}), words as {type:'markText', field, value}.
let barPending = false;
let objectEditing = false, selected = null, addSpot = null, hostImages = false, dragObj = null;
// The apps (command insets, 2026-11-06): the edges of this frame the app hides ({top, right, bottom, left} px; null on
// the website). There the bar is compact, opens where it doesn't cover the tapped object, and can be dragged anywhere.
let appView = null, tapAt = null;
const MARK_LABEL = { wordmark: 'Team name', sockWord: 'Team name', brand: '3DEEZI logo', sponsor: 'Sponsor', crest: 'Crest', name: 'Back name', number: 'Number', frontNumber: 'Front number' };
const MARK_FIELD = { wordmark: 'logoText', sockWord: 'logoText', name: 'backName', number: 'number', frontNumber: 'number' };
const SHAPE_LABEL = { shield: 'Shield', circle: 'Circle', square: 'Square', rounded: 'Rounded', diamond: 'Diamond' };
const pieceFor = (part) => parts.find((p) => p.painter.partName === part);
/** Every object drawn on a piece: its layers (on top) first, then the fixed marks. */
function objectsOn(painter) {
  return [
    ...[...(painter.layerBoxes ?? [])].reverse().map((b) => ({ ...b, kind: 'layer' })),
    ...(painter.marks ?? []).map((m) => ({ ...m, kind: 'mark' })),
  ];
}
function inBox(o, side, x, y, pad = 0.012) {
  if (o.side !== side || !Number.isFinite(o.w) || !Number.isFinite(o.h)) return false;
  const back = side === 'back', t = (-(o.rot ?? 0) * Math.PI) / 180;
  const vx = (x - o.x) * (back ? -1 : 1), vy = -(y - o.y);
  const lx = vx * Math.cos(t) - vy * Math.sin(t), ly = vx * Math.sin(t) + vy * Math.cos(t);
  return Math.abs(lx) <= o.w / 2 + pad && Math.abs(ly) <= o.h / 2 + pad;
}
function objectAt(found) {
  if (!found?.hit || !Number.isFinite(found.x) || !Number.isFinite(found.y)) return null;
  const piece = pieceFor(found.part);
  if (!piece) return null;
  let hits = objectsOn(piece.painter).filter((o) => inBox(o, found.side, found.x, found.y));
  // (FIXER40 28 Dec, upload follow-up, TESTER20: a picture covers what is drawn under it (objectsOn lists the top one first;
  //  the marks always lie under the customer's objects): a press inside a picture goes to the picture or to what is drawn
  //  over it, never to the front number hidden under a new pattern picture. Words cover nothing (the gaps between letters).)
  const cover = hits.findIndex((o) => o.kind === 'layer' && layerOf(o.id)?.type === 'image' && inBox(o, found.side, found.x, found.y, 0));
  if (cover >= 0) hits = hits.slice(0, cover + 1);
  // The smallest one under the finger (a logo on top of a big word).
  hits.sort((a, b) => a.w * a.h - b.w * b.h);
  const o = hits[0];
  return o ? { part: found.part, kind: o.kind, key: o.key, id: o.id, name: o.name } : null;
}
/** The selected object as drawn now. */
function selectedBox() {
  if (!selected) return null;
  const piece = pieceFor(selected.part);
  return piece ? objectsOn(piece.painter).find((o) => o.kind === selected.kind && (o.kind === 'mark' ? o.key === selected.key : o.id === selected.id)) ?? null : null;
}
const layerOf = (id) => (design.layers ?? []).find((l) => l.id === id);
function markOf(key) { design.marks = { ...(design.marks ?? {}) }; return (design.marks[key] = { ...(design.marks[key] ?? {}) }); }
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const turn = (r) => ((((r + 180) % 360) + 360) % 360) - 180;
function sendObjects(kind) {
  if (kind === 'mark') post({ type: 'marks', marks: design.marks ?? {} });
  else post({ type: 'layers', layers: design.layers ?? [] });
}
/** Change the selected object: {x, y} | {scaleBy} | {scale} (marks: absolute; layers: times the base) | {rotBy} | {shape} | {color} | {text} | {remove}. */
function changeSelected(change, final = true) {
  // A text layer emptied while typing is not drawn, but stays selected and editable.
  const box = selectedBox() ?? (selected?.kind === 'layer' && layerOf(selected.id) ? { kind: 'layer' } : null);
  if (!box) return;
  if (selected.kind === 'mark') {
    const o = markOf(selected.key);
    if ('x' in change) { o.x = clamp(change.x, -1, 1); o.y = clamp(change.y, -0.5, 1.5); }
    if (change.scaleBy) o.scale = clamp((o.scale ?? 1) * change.scaleBy, 0.1, 6);
    if (change.scale) o.scale = clamp(change.scale, 0.1, 6);
    if (change.rotBy) o.rot = turn((o.rot ?? box.rot ?? 0) + change.rotBy);
    if (change.shape) o.shape = change.shape;
    if (change.color) o.color = change.color;
    if (change.remove) o.hidden = true;
  } else {
    design.layers = (design.layers ?? []).map((l) => ({ ...l }));
    const l = layerOf(selected.id);
    if (!l) return;
    if ('x' in change) { l.x = clamp(change.x, -1, 1); l.y = clamp(change.y, -0.5, 1.5); }
    if (change.scaleBy || change.scale) {
      const b = change.scale ? selected.base ?? {} : {}, k = change.scaleBy ?? change.scale;
      if (l.type === 'text') l.size = clamp((b.size ?? l.size ?? 0.06) * k, 0.005, 0.4);
      else { l.w = clamp((b.w ?? l.w ?? 0.1) * k, 0.005, 1); if (l.h != null) l.h = clamp((b.h ?? l.h) * k, 0.005, 1); }
    }
    if (change.rotBy) l.rot = turn((l.rot ?? 0) + change.rotBy);
    if (change.color) l.color = change.color;
    if ('text' in change) l.text = String(change.text).slice(0, 120);
    if (change.remove) design.layers = design.layers.filter((x) => x.id !== selected.id);
  }
  const kind = box.kind;
  if (change.remove) select(null);
  repaintSoon();
  if (final) sendObjects(kind);
}
function setMarkText(name, value) {
  const field = MARK_FIELD[name];
  if (!field) return;
  value = name === 'number' || name === 'frontNumber' ? String(value).replace(/\D/g, '').slice(0, 3) : String(value).slice(0, 40);
  design[field] = value;
  repaintSoon();
  markTextPending[field] = value;
  clearTimeout(markTextTimer);
  markTextTimer = setTimeout(flushMarkText, 700);
}
let markTextTimer, markTextPending = {};
function flushMarkText() {
  clearTimeout(markTextTimer);
  const all = markTextPending; markTextPending = {};
  for (const [field, value] of Object.entries(all)) post({ type: 'markText', field, value });
}

// The outline: the selected object's box drawn on the part's glow layer (it follows the kit's shape).
function outlineSelected() {
  const box = selectedBox();
  // (A word emptied while typing keeps its selection and the box being typed in.)
  if (!box) { if (selected && !dragObj && !bar.contains(document.activeElement)) select(null); else if (heldGlow?.key === 'object') clearGlow(); return; }
  const piece = pieceFor(selected.part), P = piece.painter, q = 0.5;
  const m = document.createElement('canvas'); m.width = Math.round(P.canvas.width * q); m.height = Math.round(P.canvas.height * q);
  const g = m.getContext('2d'), c = P.toCanvas(box.side === 'back', box.x, box.y);
  g.scale(q, q); g.translate(c.x, c.y); g.scale(c.s, c.s); g.rotate(((box.rot ?? 0) * Math.PI) / 180);
  const pad = 0.008, w = box.w + 2 * pad, h = box.h + 2 * pad, px = 1 / (c.s * q);
  g.strokeStyle = '#fff'; g.lineWidth = 3 * px; g.setLineDash([10 * px, 6 * px]);
  g.strokeRect(-w / 2, -h / 2, w, h);
  g.setLineDash([]); g.fillStyle = '#fff';
  const hs = 10 * px;
  for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) g.fillRect((x * w) / 2 - hs / 2, (y * h) / 2 - hs / 2, hs, hs);
  if (heldGlow && heldGlow.key !== 'object') clearGlow();
  for (const p of parts) if (p !== piece && p.glow) p.glow.visible = false;
  const mat = piece.glow.material;
  glowShows(mat, m);
  piece.glow.visible = true;
  gsap.killTweensOf(mat);
  mat.opacity = 0.95;
  heldGlow = { piece, key: 'object' };
}
function select(obj) {
  flushMarkText();
  selected = obj;
  addSpot = null;
  if (obj) outlineSelected();
  else if (heldGlow?.key === 'object') clearGlow();
  drawBar();
  post({ type: 'objectSelected', on: !!obj, kind: obj?.kind ?? null, key: obj?.key ?? null, id: obj?.id ?? null });
}
// Upload pattern (client 23 Dec, TESTER17): the host's command selectLayer {id} asks for its new picture selected on the kit,
// with its bar, as a tap would. The design with that layer comes after the command: it is chosen once a paint has drawn it
// (a few seconds at most), only while objects can be edited on the kit.
let layerWanted = null;
function selectWanted() {
  if (!layerWanted) return;
  if (Date.now() > layerWanted.until) { layerWanted = null; return; }
  if (!objectEditing || board.visible) return;
  for (const p of parts) {
    const o = (p.painter.layerBoxes ?? []).find((b) => b.id === layerWanted.id);
    if (o) { layerWanted = null; select({ part: p.painter.partName, kind: 'layer', key: o.key, id: o.id, name: o.name }); return; }
  }
}

// The small bar over the kit.
const bar = document.createElement('div');
bar.id = 'object-bar';
bar.setAttribute('role', 'toolbar');
const barCss = document.createElement('style');
barCss.textContent = `#object-bar{position:fixed;left:50%;bottom:78px;transform:translateX(-50%);z-index:30;display:none;flex-direction:column;gap:6px;align-items:stretch;width:max-content;max-width:calc(100vw - 16px);box-sizing:border-box;padding:8px 10px;border-radius:14px;background:rgba(14,18,26,.92);color:#fff;font:600 13px Inter,system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.35)}
#object-bar.on{display:flex}#object-bar b{margin-right:2px}#object-bar button{min-height:34px;min-width:34px;padding:0 10px;border:1px solid rgba(255,255,255,.25);border-radius:9px;background:rgba(255,255,255,.08);color:#fff;font:inherit;cursor:pointer}
#object-bar button:hover{background:rgba(255,255,255,.18)}#object-bar button[aria-pressed=true]{background:#2fd0e0;color:#071018;border-color:#2fd0e0}#object-bar button.danger{border-color:#ff7a7a;color:#ffb3b3}
#object-bar input[type=range]{width:100px}#object-bar input[type=text]{width:130px;min-height:32px;border-radius:8px;border:1px solid rgba(255,255,255,.3);background:#0b0f16;color:#fff;padding:0 8px;font:inherit}
#object-bar input[type=color]{width:36px;height:32px;border:0;background:none;padding:0}#object-bar .row{display:flex;gap:6px;flex-wrap:wrap;align-items:center;justify-content:center;max-width:100%}
@media (max-width:640px){#object-bar{left:28px;right:28px;transform:none;width:auto;bottom:74px;padding:6px;flex-direction:column;align-items:stretch;gap:5px}#object-bar .row{flex-wrap:wrap;max-width:100%;justify-content:center;gap:5px}#object-bar span,#object-bar b{white-space:nowrap}#object-bar button{min-height:36px;padding:0 8px}#object-bar input[type=range]{width:80px}}
body.in-app #object-bar{left:6px;top:6px;right:auto;bottom:auto;transform:none;width:max-content;padding:4px 6px 6px;gap:4px;border-radius:12px;font-size:12px;cursor:grab;touch-action:none}
body.in-app #object-bar.dragging{cursor:grabbing;opacity:.9}
body.in-app #object-bar .grip{display:flex;align-items:center;justify-content:center;gap:8px;height:16px;color:#b8c7d6;font-size:11px}
body.in-app #object-bar .grip i{width:30px;height:4px;border-radius:2px;background:rgba(255,255,255,.45)}
body.in-app #object-bar .row{flex-wrap:wrap;gap:4px}body.in-app #object-bar button{min-height:30px;min-width:30px;padding:0 7px;border-radius:8px}
body.in-app #object-bar input[type=range]{width:48px}body.in-app #object-bar input[type=text]{width:112px;min-height:30px}
body.in-app #object-bar input[type=color]{width:32px;height:28px}body.in-app #object-bar select{min-height:30px;border-radius:8px;border:1px solid rgba(255,255,255,.25);background:#1a2130;color:#fff;font:inherit;padding:0 4px}`;
document.head.append(barCss);
document.body.append(bar);
for (const t of ['pointerdown', 'pointerup', 'click', 'wheel', 'touchstart']) bar.addEventListener(t, (e) => e.stopPropagation());
function el(tag, props = {}, ...kids) { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (k.startsWith('aria') || k === 'title' || k === 'role') e.setAttribute(k === 'ariaLabel' ? 'aria-label' : k === 'ariaPressed' ? 'aria-pressed' : k, v); else e[k] = v; } e.append(...kids); return e; }
function btn(label, onclick, extra = {}) { return el('button', { type: 'button', textContent: label, onclick, ...extra }); }
function drawBar() {
  bar.replaceChildren();
  // The apps: a grip with the object's name on top (drag it, or any empty part of the bar).
  const grip = (name) => el('div', { className: 'grip', title: 'Drag to move' }, el('i'), el('b', { textContent: name }));
  if (addSpot) {
    if (appView) bar.append(grip('Empty spot'));
    bar.append(el('div', { className: 'row' }, ...(appView ? [] : [el('b', { textContent: 'Empty spot' })]),
      btn('Add logo here', () => addHere('logo')),
      btn('Add text here', () => addHere('text')),
      btn('Upload picture here', () => addHere('upload')),
      btn('✕', () => { addSpot = null; drawBar(); }, { ariaLabel: 'Close', title: 'Close' })));
    bar.classList.add('on'); bar.scrollLeft = 0; requestAnimationFrame(() => { bar.scrollLeft = 0; });
    placeBar('spot');
    return;
  }
  const box = selectedBox();
  if (!selected || !box) { bar.classList.remove('on'); placeBar(null); return; }
  const l = selected.kind === 'layer' ? layerOf(selected.id) : null;
  const name = selected.kind === 'mark' ? MARK_LABEL[selected.name] ?? selected.name : l?.type === 'text' ? 'Text' : l?.name || 'Logo';
  const size = el('input', { type: 'range', min: '0.3', max: '3', step: '0.05', title: 'Size', ariaLabel: 'Size' });
  if (selected.kind === 'mark') size.value = String(design.marks?.[selected.key]?.scale ?? 1);
  else { size.value = '1'; selected.base = { size: l?.size, w: l?.w, h: l?.h }; }
  size.oninput = () => changeSelected({ scale: Number(size.value) }, false);
  size.onchange = () => sendObjects(selected.kind);
  if (appView) bar.append(grip(name));
  bar.append(el('div', { className: 'row' }, ...(appView ? [] : [el('b', { textContent: name })]),
    btn('−', () => changeSelected({ scaleBy: 1 / 1.12 }), { title: 'Smaller', ariaLabel: 'Smaller' }), size,
    btn('+', () => changeSelected({ scaleBy: 1.12 }), { title: 'Bigger', ariaLabel: 'Bigger' }),
    btn('⟲', () => changeSelected({ rotBy: -15 }), { title: 'Turn left', ariaLabel: 'Turn left' }),
    btn('⟳', () => changeSelected({ rotBy: 15 }), { title: 'Turn right', ariaLabel: 'Turn right' }),
    btn('Remove', () => changeSelected({ remove: true }), { className: 'danger' }),
    btn('Done', () => select(null))));
  if (selected.kind === 'mark' && selected.name === 'crest') {
    const now = design.marks?.[selected.key]?.shape ?? 'shield';
    // (The apps: the shapes in one compact list.)
    const shapes = appView
      ? [el('select', { ariaLabel: 'Shape', onchange: (e) => { changeSelected({ shape: e.target.value }); setTimeout(drawBar, 0); } },
        ...Object.entries(SHAPE_LABEL).map(([k, v]) => el('option', { value: k, textContent: v, selected: now === k })))]
      : Object.entries(SHAPE_LABEL).map(([k, v]) => btn(v, () => { changeSelected({ shape: k }); setTimeout(drawBar, 0); }, { ariaPressed: String(now === k) }));
    bar.append(el('div', { className: 'row' }, el('span', { textContent: 'Shape' }), ...shapes,
      btn('Copy to other chest', () => copyCrest(box))));
  }
  const text = selected.kind === 'mark' ? (MARK_FIELD[selected.name] ? String(design[MARK_FIELD[selected.name]] ?? '') : null) : l?.type === 'text' ? String(l.text ?? '') : null;
  if (text !== null || l?.type === 'shape') {
    const row = el('div', { className: 'row' });
    if (text !== null) {
      const input = el('input', { type: 'text', value: text, ariaLabel: 'Words', maxLength: selected.name === 'number' || selected.name === 'frontNumber' ? 3 : 40 });
      input.oninput = () => (selected.kind === 'mark' ? setMarkText(selected.name, input.value) : changeSelected({ text: input.value }, false));
      input.onchange = () => { if (selected?.kind === 'layer') sendObjects('layer'); else flushMarkText(); };
      input.addEventListener('keydown', (e) => e.stopPropagation());
      row.append(el('span', { textContent: 'Words' }), input);
    }
    const now = selected.kind === 'mark' ? design.marks?.[selected.key]?.color ?? design.accent : l?.color ?? design.accent;
    const colour = el('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(now ?? '') ? now : '#ffffff', ariaLabel: 'Colour', title: 'Colour' });
    colour.oninput = () => changeSelected({ color: colour.value }, false);
    colour.onchange = () => sendObjects(selected.kind);
    row.append(el('span', { textContent: 'Colour' }), colour);
    bar.append(row);
  }
  bar.classList.add('on'); bar.scrollLeft = 0; requestAnimationFrame(() => { bar.scrollLeft = 0; });
  placeBar(`${selected.kind}:${selected.key ?? selected.id}`);
}

// ---- The apps: where the bar sits, and dragging it (no-ops on the website, appView null).
let barFor = null, barAt = null, nudge = null;
/** The bar's last place for this session, chosen by dragging it. */
let barSpot = (() => { try { return JSON.parse(sessionStorage.getItem('3deezi-object-bar')) ?? null; } catch { return null; } })();
/** The part of this frame the user sees, less a small margin. */
function appArea() {
  const v = appView, m = 6;
  return { l: v.left + m, t: v.top + m, r: innerWidth - v.right - m, b: innerHeight - v.bottom - m };
}
function fitBar(x, y) {
  const a = appArea();
  return { x: clamp(x, a.l, Math.max(a.l, a.r - bar.offsetWidth)), y: clamp(y, a.t, Math.max(a.t, a.b - bar.offsetHeight)) };
}
function moveBar(at) { barAt = at; bar.style.left = `${at.x}px`; bar.style.top = `${at.y}px`; }
/** `key`: what the bar is for (null: closed). A new object gets a fresh place that doesn't cover it (the tap): the last
 * place the user dragged it to, else the foot of the 3D, else its top; when neither leaves it clear (a short 3D), the
 * camera moves the object into the free part. The same object keeps where the bar is. */
function placeBar(key) {
  if (!appView) return;
  if (!key) { barFor = null; unnudge(); return; }
  const a = appArea();
  bar.style.maxWidth = `${Math.max(120, a.r - a.l)}px`;
  if (key === barFor && barAt) return moveBar(fitBar(barAt.x, barAt.y));
  barFor = key;
  unnudge();
  const w = bar.offsetWidth, h = bar.offsetHeight, mid = (a.l + a.r - w) / 2;
  const item = tapAt ? { x: tapAt.x * innerWidth, y: tapAt.y * innerHeight } : null, near = 30;
  const clear = (p) => !item || item.y < p.y - near || item.y > p.y + h + near || item.x < p.x - near || item.x > p.x + w + near;
  const foot = fitBar(mid, a.b - h), top = fitBar(mid, a.t);
  const at = [barSpot && fitBar(barSpot.x, barSpot.y), foot, top].find((p) => p && clear(p));
  if (at) return moveBar(at);
  // Neither: the bar on the side away from the object, the object moved into the free part.
  const up = item.y > (a.t + a.b) / 2;
  moveBar(up ? top : foot);
  const free = up ? [top.y + h, a.b] : [a.t, foot.y];
  nudgeTo(item.y, (free[0] + free[1]) / 2);
}
/** Moves the camera straight up or down so a point at screen y `from` shows at `to` (px), smoothly. */
function nudgeTo(from, to) {
  const dist = camera.position.distanceTo(controls.target);
  const perPx = (2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / innerHeight;
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
  // (Within the panning limits of the controls' change handler.)
  const dy = clamp(controls.target.y + up.y * (to - from) * perPx, 0.05, 0.7) - controls.target.y;
  if (Math.abs(up.y) < 0.2 || Math.abs(dy) < 1e-4) return;
  const shift = up.multiplyScalar(dy / up.y);
  shiftCamera(shift);
  nudge = shift;
}
function unnudge() { if (nudge) shiftCamera(nudge.clone().negate()); nudge = null; }
function shiftCamera(v) {
  const done = { k: 0 };
  let last = 0;
  gsap.to(done, { k: 1, duration: 0.45, ease: 'power2.out', onUpdate: () => {
    const step = v.clone().multiplyScalar(done.k - last); last = done.k;
    camera.position.add(step); controls.target.add(step);
  } });
}
let barDrag = null;
bar.addEventListener('pointerdown', (e) => {
  // A press on the grip or an empty part of the bar moves it; its buttons, lists and fields work as before.
  if (!appView || e.button > 0 || e.target.closest('button,input,select,option,label')) return;
  barDrag = { id: e.pointerId, dx: e.clientX - bar.offsetLeft, dy: e.clientY - bar.offsetTop };
  try { bar.setPointerCapture(e.pointerId); } catch { /* fine */ }
  bar.classList.add('dragging');
  e.preventDefault();
});
bar.addEventListener('pointermove', (e) => {
  if (barDrag?.id !== e.pointerId) return;
  moveBar(fitBar(e.clientX - barDrag.dx, e.clientY - barDrag.dy));
});
const dropBar = (e) => {
  if (barDrag?.id !== e.pointerId) return;
  barDrag = null;
  bar.classList.remove('dragging');
  barSpot = { x: barAt.x, y: barAt.y };
  try { sessionStorage.setItem('3deezi-object-bar', JSON.stringify(barSpot)); } catch { /* fine */ }
};
bar.addEventListener('pointerup', dropBar);
bar.addEventListener('pointercancel', dropBar);
addEventListener('resize', () => { if (appView && barFor && barAt) moveBar(fitBar(barAt.x, barAt.y)); });
const newId = (what) => `kit-${what}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
function addLayer(layer) {
  design.layers = [...(design.layers ?? []), layer];
  post({ type: 'layers', layers: design.layers });
  addSpot = null;
  selected = { part: layer.part, kind: 'layer', id: layer.id };
  barPending = true;
  repaintSoon();
}
/** The club's logo, or the 3DEEZI shield drawn as a picture (a copy of the crest elsewhere is an ordinary logo layer). */
/** The crest as a picture, in its chosen badge shape (task 9.144): the club's logo or the 3DEEZI "3D" (a copy of the
 * crest elsewhere is an ordinary logo layer). */
async function crestPicture(shape = design.marks?.top_crest?.shape ?? design.marks?.front_crest?.shape) {
  const round = shape && shape !== 'shield';
  if (design.logoImage && !round) return design.logoImage;
  const logo = design.logoImage ? await new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = design.logoImage; }) : null;
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'), k = 256 / 0.074;
  g.translate(128, 128); g.scale(k, k);
  g.beginPath();
  const s = 0.066;
  if (shape === 'circle') g.ellipse(0, 0, s / 2, s / 2, 0, 0, Math.PI * 2);
  else if (shape === 'square') g.rect(-s / 2, -s / 2, s, s);
  else if (shape === 'rounded') g.roundRect(-s / 2, -s / 2, s, s, s * 0.22);
  else if (shape === 'diamond') { g.moveTo(0, -s / 2); g.lineTo(s / 2, 0); g.lineTo(0, s / 2); g.lineTo(-s / 2, 0); g.closePath(); }
  else { [[0, 0.034], [0.028, 0.018], [0.022, -0.02], [0, -0.036], [-0.022, -0.02], [-0.028, 0.018]].forEach(([x, y], i) => (i ? g.lineTo(x, -y) : g.moveTo(x, -y))); g.closePath(); }
  g.fillStyle = design.accent; g.fill();
  if (logo) { g.save(); g.clip(); const f = Math.min((s * 0.8) / logo.width, (s * 0.8) / logo.height); g.drawImage(logo, (-logo.width * f) / 2, (-logo.height * f) / 2, logo.width * f, logo.height * f); g.restore(); }
  else { g.fillStyle = design.main; g.font = '700 0.03px Rajdhani, Inter, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('3D', 0, 0.002); }
  return c.toDataURL('image/png');
}
async function copyCrest(box) {
  // The same shape and size, the turn mirrored, on the other chest.
  const part = selected.part;
  addLayer({ id: newId('logo'), name: 'Crest copy', type: 'image', part, side: box.side, x: clamp(-box.x, -1, 1), y: box.y, w: clamp(Math.max(box.w, 0.03), 0.005, 1), rot: turn(-(box.rot ?? 0)), src: await crestPicture(design.marks?.[selected.key]?.shape ?? 'shield') });
}
async function addHere(what) {
  const at = addSpot;
  if (!at) return;
  const base = { part: at.part, side: at.side, x: at.x, y: at.y, rot: 0 };
  if (what === 'text') return addLayer({ ...base, id: newId('text'), name: 'Text', type: 'text', text: 'TEXT', size: 0.035, color: design.accent });
  if (what === 'logo') return addLayer({ ...base, id: newId('logo'), name: 'Logo', type: 'image', w: 0.07, src: await crestPicture() });
  const id = newId('img');
  const got = await choosePicture(id);
  if (!got) return;
  const data = await processImage(got, { maxSize: 600 }).catch(() => null);
  if (data) addLayer({ ...base, id, name: 'Logo', type: 'image', w: 0.07, src: data });
}
const pictureWaits = new Map();
/** A picture from the device: the app's own picker (feature images), else a file input here. */
function choosePicture(id) {
  if (hostImages) return new Promise((resolve) => { pictureWaits.set(id, resolve); post({ type: 'wantImage', id }); });
  return new Promise((resolve) => {
    const input = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp' });
    input.onchange = () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => resolve(null); r.readAsDataURL(f);
    };
    input.click();
  });
}
function imageChosen({ id, data } = {}) { const w = pictureWaits.get(id); pictureWaits.delete(id); w?.(typeof data === 'string' && data ? data : null); }
/** An empty spot on either chest (where a crest sits), on the front of a top. */
function chestSpot(found) {
  if (!found?.hit || found.part !== 'top' || found.side !== 'front') return false;
  const crest = (pieceFor('top')?.painter.marks ?? []).find((m) => m.name === 'crest')?.def ?? { x: 0.105, y: 0.6 };
  return Math.abs(Math.abs(found.x) - Math.abs(crest.x)) < 0.07 && Math.abs(found.y - crest.y) < 0.07;
}
/** A tap (task 9.144): an object wins over a part or colour tap. True when the tap was taken. */
function objectTap(nx, ny) {
  if (!objectEditing || board.visible) return false;
  tapAt = { x: nx, y: ny };
  const found = pickAt(nx, ny);
  const obj = objectAt(found);
  if (obj) { select(obj); return true; }
  if (selected) select(null);
  if (chestSpot(found)) { addSpot = { part: found.part, side: found.side, x: found.x, y: found.y }; drawBar(); }
  else if (addSpot) { addSpot = null; drawBar(); }
  return false;
}
// Drag the selected object; a second finger resizes it (pinch).
const fingers = new Map();
const norm = (e) => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
const scaleNow = () => (selected?.kind === 'mark' ? design.marks?.[selected.key]?.scale ?? 1 : 1);
canvas.addEventListener('pointerdown', (e) => {
  if (!objectEditing || !selected || board.visible) return;
  if (dragObj) {
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.size === 2) {
      const [a, b] = [...fingers.values()], l = layerOf(selected.id);
      dragObj.pinch = { d0: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, s0: scaleNow() };
      if (l) selected.base = { size: l.size, w: l.w, h: l.h };
    }
    e.stopImmediatePropagation(); e.preventDefault(); return;
  }
  const found = pickAt(...norm(e)), obj = objectAt(found), box = selectedBox();
  if (!obj || !box || obj.kind !== selected.kind || (obj.key ?? obj.id) !== (selected.key ?? selected.id)) return;
  fingers.clear(); fingers.set(e.pointerId, [e.clientX, e.clientY]);
  dragObj = { dx: box.x - found.x, dy: box.y - found.y, side: found.side, moved: false };
  try { canvas.setPointerCapture(e.pointerId); } catch { /* fine */ }
  e.stopImmediatePropagation(); e.preventDefault();
});
canvas.addEventListener('pointermove', (e) => {
  if (!dragObj) return;
  e.stopImmediatePropagation();
  if (fingers.has(e.pointerId)) fingers.set(e.pointerId, [e.clientX, e.clientY]);
  if (dragObj.pinch && fingers.size >= 2) {
    const [a, b] = [...fingers.values()], k = Math.hypot(a[0] - b[0], a[1] - b[1]) / dragObj.pinch.d0;
    changeSelected({ scale: selected.kind === 'mark' ? dragObj.pinch.s0 * k : k }, false);
    dragObj.moved = true; return;
  }
  const at = pickAt(...norm(e));
  if (!at.hit || at.part !== selected.part || at.side !== dragObj.side) return;
  dragObj.moved = true;
  changeSelected({ x: at.x + dragObj.dx, y: at.y + dragObj.dy }, false);
}, true);
const endDrag = (e) => {
  if (!dragObj) return;
  fingers.delete(e.pointerId);
  e.stopImmediatePropagation();
  if (fingers.size) { dragObj.pinch = null; return; }
  const moved = dragObj.moved;
  dragObj = null;
  if (moved) { sendObjects(selected.kind); drawBar(); }
};
canvas.addEventListener('pointerup', endDrag, true);
canvas.addEventListener('pointercancel', endDrag, true);
let tapDown = null;
// Only a press that starts and ends on the 3D canvas itself (the main button, one finger) counts as a tap.
canvas.addEventListener('pointerdown', (e) => { tapDown = e.isPrimary && e.button === 0 && e.target === canvas ? { x: e.clientX, y: e.clientY, t: performance.now() } : null; });
canvas.addEventListener('pointercancel', () => { tapDown = null; });
canvas.addEventListener('pointerup', (e) => {
  const down = tapDown;
  tapDown = null;
  if (!down || e.target !== canvas || performance.now() - down.t > 300 || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
  // An object on the kit (task 9.144) wins over a part or colour tap.
  { const r0 = canvas.getBoundingClientRect(); if (objectTap((e.clientX - r0.left) / r0.width, (e.clientY - r0.top) / r0.height)) { setTimeout(() => { clearTimeout(idle); controls.autoRotate = false; }, 0); return; } }
  if (!(colourPicking || partPicking)) return;
  // A colour tap is not a turn: the kit stays where it is (no idle auto-turn 6 s later, which made the host's
  // Front / Back / Side buttons seem dead when that view was already chosen).
  setTimeout(() => { clearTimeout(idle); controls.autoRotate = false; }, 0);
  const r = canvas.getBoundingClientRect();
  let found = colourAt((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  // A finger on a thin pattern stripe often lands just beside it: a pattern within ~8 px wins (task 9.137).
  if (found.hit && found.slot !== 'pattern' && found.slot !== 'pattern-image') {
    near: for (const d of [4, 8]) for (const [dx, dy] of [[0, d], [0, -d], [d, 0], [-d, 0], [d, d], [-d, -d], [d, -d], [-d, d]]) {
      const m = colourAt((e.clientX + dx - r.left) / r.width, (e.clientY + dy - r.top) / r.height);
      if (m.hit && (m.slot === 'pattern' || m.slot === 'pattern-image') && m.part === found.part) { found = m; break near; }
    }
  }
  if (!found.hit) {
    if (colourPicking) post({ type: 'colourPick', hit: false });
    if (partPicking) post({ type: 'partPick', hit: false });
    return;
  }
  // (A part chosen in the panel stays lit until the host says otherwise; the tap's flash is on top.)
  glowAt(found);
  const { point, normal, object, material, piece, ...msg } = found;
  if (colourPicking) post({ type: 'colourPick', ...msg });
  if (partPicking) post({ type: 'partPick', ...msg });
});

// ---------- controls
const controls = new OrbitControls(camera, canvas);
controls.target.copy(CENTER);
controls.enableDamping = true;
controls.dampingFactor = 0.075;
controls.rotateSpeed = 0.75;
controls.zoomSpeed = 0.8;
controls.panSpeed = 0.5;
controls.minDistance = 0.75;
controls.maxDistance = 3.4;
controls.minPolarAngle = Math.PI * 0.3;
controls.maxPolarAngle = Math.PI * 0.6;
controls.autoRotateSpeed = 1.1;
setCamera(HOME);

let idle;
controls.addEventListener('start', () => {
  controls.autoRotate = false;
  clearTimeout(idle);
  gsap.killTweensOf(snap);
});
controls.addEventListener('end', () => {
  // (Client 23 Dec: the garment never turns by itself: no idle turn after the customer lets go. The 360° view, when
  //  chosen, still turns; it is the customer's own choice.)
  clearTimeout(idle);
});
controls.addEventListener('change', () => {
  // Keep panning near the garment.
  controls.target.x = THREE.MathUtils.clamp(controls.target.x, -0.35, 0.35);
  controls.target.y = THREE.MathUtils.clamp(controls.target.y, 0.05, 0.7);
  controls.target.z = THREE.MathUtils.clamp(controls.target.z, -0.2, 0.2);
});

// Double-tap resets the camera.
let lastTap = 0, lastTapAt = null;
canvas.addEventListener('pointerup', (e) => {
  // (FIXER33-DBLTAP (f), user 24 Dec: the taps' own times, so a slow frame drawn between the two taps does not split a
  // double-tap.)
  const now = e.timeStamp || performance.now();
  const r = canvas.getBoundingClientRect(), at = [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  // (Not while tapping the kit to pick colours: two quick taps there are two picks. FIXER33-DBLTAP (f): two quick taps
  // beside the garment (the empty stage, e.g. near the 3D view's edge) go back to Front then too; looked up only for a
  // second quick tap.)
  const beside = (p) => !colourAt(p[0], p[1]).hit;
  if (now - lastTap < 300 && (!colourPicking || (lastTapAt && beside(at) && beside(lastTapAt)))) {
    setView('Front');
    // (FIXER43-VB, TESTER20 334: the page's view bar lights Front too, not the view chosen before.)
    post({ type: 'view', view: 'Front' });
  }
  lastTap = now;
  lastTapAt = at;
});

const snap = { radius: 0, theta: 0, phi: 0 };
/** The angle a view turn is going to while it runs (FRAMEFIX); var: frameKit may read it before this line has run. */
var turning = null;
function setCamera({ radius, theta, phi }) {
  camera.position.setFromSpherical(new THREE.Spherical(radius, phi, theta)).add(controls.target);
  camera.lookAt(controls.target);
}

function setView(view) {
  const angles = { Front: -.15, Side: Math.PI / 2, Back: Math.PI, '360°': null };
  const offset = new THREE.Vector3().subVectors(camera.position, controls.target);
  const s = new THREE.Spherical().setFromVector3(offset);
  controls.autoRotate = view === '360°';
  // A chosen view stays: no idle auto-turn left over from an earlier drag.
  clearTimeout(idle);
  if (angles[view] == null) return;
  // (FIXER33-GLIDE (e), user 24 Dec: what is left of a drag's or the 360° turn's glide (the controls' slow-down) stopped, so
  // the view ends exactly on its angle: on a slow computer Front after 360° ended 20-30° off the front.)
  controls._sphericalDelta?.set(0, 0, 0);
  controls._panOffset?.set(0, 0, 0);
  nudge = null; // (the view's own camera; a shift for the object bar is not taken back)
  let goal = angles[view];
  // Turn the short way round.
  while (goal - s.theta > Math.PI) goal -= Math.PI * 2;
  while (goal - s.theta < -Math.PI) goal += Math.PI * 2;
  turning = goal;
  Object.assign(snap, { radius: s.radius, theta: s.theta, phi: s.phi });
  gsap.killTweensOf(snap);
  gsap.to(controls.target, { x: CENTER.x, y: CENTER.y, z: CENTER.z, duration: 0.9, ease: 'power3.inOut' });
  gsap.to(snap, {
    radius: HOME.radius,
    theta: goal,
    phi: HOME.phi,
    duration: 0.9,
    ease: 'power3.inOut',
    onUpdate: () => setCamera(snap),
    onComplete: () => { turning = null; },
  });
}

// ---------- post-processing (bloom for the glow ring)
const composer = new EffectComposer(renderer);
// The tiers' edges: high multisamples the scene (both buffers, as they take turns), low smooths them with FXAA.
if (Q?.msaa) composer.renderTarget1.samples = composer.renderTarget2.samples = Q.msaa;
composer.addPass(new RenderPass(scene, camera));
// High threshold: only the emissive rings glow, never the fabric (in the tiers also the stadium's floodlights).
// (LT2 2026-11-02, "the lighting is too overwhelming": the bloom about half, so the floodlights' haze no longer veils the kit.)
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), Q ? (mobile ? 0.22 : 0.26) : (mobile ? 0.42 : 0.5), Q ? 0.36 : 0.42, 1.65);
// 2026-11-02, calmer stadium lights (tiers only): the stadium's floodlights, light bars, floor reflections and their
// glow dimmed to about half after the bloom, only where the frame shows the stadium (its alpha 0, render-quality.js).
// The kit and the stage keep every level they had, the floodlights' soft glow over the kit included.
const calm = Q ? calmStadium() : null;
if (calm) composer.addPass(calm.mask);
composer.addPass(bloom);
if (calm) composer.addPass(calm.pass);
composer.addPass(new OutputPass());
// FXAA: on in the low tier; on high, ready for when a slow graphics card makes it step down (stepDown).
const fxaa = Q ? new FXAAPass() : null;
if (fxaa) { fxaa.enabled = !!Q.fxaa; composer.addPass(fxaa); }
/**
 * The high tier on a graphics card too slow for it (found from the frame times while it runs, only when the tier was
 * detected rather than asked for with ?quality): first the multisampling gives way to FXAA, then the podium's mirror
 * goes. It never steps back up, so the picture does not flicker between the two.
 */
let steps = 0, speedFrom = Infinity, speed = [];
const adaptive = QUALITY === 'high' && !params.has('quality');
function stepDown() {
  if (steps === 0 && composer.renderTarget1.samples) {
    composer.renderTarget1.samples = composer.renderTarget2.samples = 0;
    composer.renderTarget1.dispose();
    composer.renderTarget2.dispose();
    fxaa.enabled = true;
  } else if (mirror) mirror.visible = false;
  steps++;
  document.body.dataset.quality = `high-${steps}`;
}
function watchSpeed(dt) {
  if (!adaptive || steps >= 2 || performance.now() < speedFrom || document.hidden || canvas.style.visibility === 'hidden') return;
  speed.push(dt);
  if (speed.length < 90) return;
  const average = speed.reduce((a, b) => a + b, 0) / speed.length;
  speed = [];
  // Slower than about 26 frames a second.
  if (average > 0.038) stepDown();
}

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  camera.aspect = w / h;
  // Keep the whole kit in frame on tall phone screens.
  camera.fov = w / h < 0.75 ? 30 / Math.max(0.62, (w / h) / 0.75) : 30;
  camera.updateProjectionMatrix();
  coverBackground();
  // (The apps' Studio, ?tight: the kit framed again to the view's new shape. The frame starts at another size, so the
  // first framing was too far: the kit looked small until a panel's change framed it again (QATEST 2026-11-19, the kit
  // "zoomed" when Colours opened). Now it is as big as the view allows from the start and keeps that size.)
  if (params.has('tight') && kit.children.length) frameKit();
}

/**
 * The calm stadium: `mask` keeps the frame's alpha (the stadium 0, the kit and the stage 1) before the bloom adds to it;
 * `pass`, after the bloom, dims the stadium's bright parts (the darkest stands as they are, bright lights to about
 * half, the floodlights' cores and glow pressed down further) and gives the frame alpha 1.
 */
function calmStadium() {
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.UnsignedByteType, depthBuffer: false });
  const copy = new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main() { gl_FragColor = vec4(clamp(texture2D(tDiffuse, vUv).a, 0.0, 1.0)); }',
    depthTest: false, depthWrite: false,
  }));
  class MaskPass extends Pass {
    constructor() { super(); this.needsSwap = false; }
    setSize(w, h) { target.setSize(w, h); }
    render(renderer, writeBuffer, readBuffer) {
      copy.material.uniforms.tDiffuse.value = readBuffer.texture;
      renderer.setRenderTarget(target);
      copy.render(renderer);
    }
  }
  const pass = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, tMask: { value: target.texture } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform sampler2D tMask; varying vec2 vUv;
      void main() {
        vec4 c = texture2D(tDiffuse, vUv);
        float lum = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
        float k = (1.0 - 0.62 * smoothstep(0.004, 0.1, lum)) / (1.0 + 1.6 * max(lum - 0.3, 0.0));
        gl_FragColor = vec4(mix(c.rgb * k, c.rgb, texture2D(tMask, vUv).r), 1.0);
      }`,
  });
  // (ShaderPass copies its uniforms, the mask's texture with them: point it back at the target.)
  pass.uniforms.tMask.value = target.texture;
  return { mask: new MaskPass(), pass };
}

/** Crops the stadium photo like CSS background-size: cover, so it never stretches. */
function coverBackground() {
  backgroundChooser.cover();
}
addEventListener('resize', resize);
resize();

// ---------- loop
const clock = new THREE.Clock();
/** Set when the page has given its graphics back (pagehide, below): nothing is drawn after that. */
let released = false;
function frame() {
  // A frame drawn after the release would try to rebuild the freed materials on the lost context.
  if (released) return;
  const dt = clock.getDelta(), t = clock.elapsedTime;
  kit.position.y = 0.0025 * Math.sin(t * .7);
  shadow.scale.set(1.15 - kit.position.y * 3, 0.55 - kit.position.y * 1.5, 1);
  // The architectural stage stays still while the garment turns.
  controls.update(dt);
  watchSpeed(dt);
  composer.render();
  requestAnimationFrame(frame);
}

function reveal() {
  kit.scale.setScalar(0.82);
  gsap.fromTo(kit.scale, { x: 0.82, y: 0.82, z: 0.82 }, { x: 1, y: 1, z: 1, duration: 1.2, ease: 'back.out(1.6)' });
  gsap.fromTo(kit.rotation, { y: -1.2 }, { y: 0, duration: 1.4, ease: 'power3.out' });
  gsap.fromTo(bloom, { strength: 2.2 }, { strength: bloom.strength, duration: 1.4, ease: 'power2.out' });
}

/** capture() drawn at a larger size (the apps' High Resolution export, 21 Dec): the view's pixel ratio raised so the
 * longer side is about `long` px (never above the graphics card's limit), then put back. The screen is not resized. */
function captureBig(view, long = 2400) {
  const was = renderer.getPixelRatio(), side = Math.max(innerWidth, innerHeight);
  const limit = Math.min(renderer.capabilities.maxTextureSize || 4096, 4096);
  const ratio = Math.min(Math.max(was, long / side), limit / side);
  renderer.setPixelRatio(ratio);
  composer.setPixelRatio(ratio);
  try { return capture(view, 'image/jpeg'); }
  finally { renderer.setPixelRatio(was); composer.setPixelRatio(was); composer.render(); }
}

function capture(view, type = 'image/png') {
  // Render the requested view off-camera, then put the user's camera back.
  const saved = camera.position.clone(), target = controls.target.clone();
  if (view) {
    controls.target.copy(CENTER);
    setCamera({ ...HOME, theta: { Front: 0, Side: Math.PI / 2, Back: Math.PI }[view] ?? 0 });
  }
  // (No glow in a picture: a part lit in the part panel, a drag's ring, a rib's glow.)
  const lit = parts.filter((p) => p.glow?.visible), ring = hoverRing?.visible ? hoverRing : null;
  const ribs = parts.map((p) => [p.rim.material.emissive, p.rim.material.emissive?.clone()]).filter(([e]) => e);
  lit.forEach((p) => (p.glow.visible = false));
  if (ring) ring.visible = false;
  ribs.forEach(([e]) => e.setScalar(0));
  composer.render();
  const data = renderer.domElement.toDataURL(type, 0.92);
  lit.forEach((p) => (p.glow.visible = true));
  if (ring) ring.visible = true;
  ribs.forEach(([e, was]) => e.copy(was));
  controls.target.copy(target);
  camera.position.copy(saved);
  camera.lookAt(target);
  return data;
}

/** Records one clean seven-second turn of the rendered canvas and restores the user's view exactly. */
async function turnVideo() {
  const saved = { camera: camera.position.clone(), target: controls.target.clone(), turn: kit.rotation.y, auto: controls.autoRotate, enabled: controls.enabled };
  const lit = parts.filter((p) => p.glow?.visible), ring = hoverRing?.visible ? hoverRing : null;
  const ribs = parts.map((p) => [p.rim.material.emissive, p.rim.material.emissive?.clone()]).filter(([e]) => e);
  lit.forEach((p) => (p.glow.visible = false));
  if (ring) ring.visible = false;
  ribs.forEach(([e]) => e.setScalar(0));
  controls.autoRotate = false;
  controls.enabled = false;
  controls.target.copy(CENTER);
  setCamera({ ...HOME, theta: 0 });
  kit.rotation.y = 0;
  composer.render();
  try {
    return await recordTurnVideo(renderer.domElement, (progress) => {
      kit.rotation.y = progress * Math.PI * 2;
      composer.render();
    });
  } finally {
    kit.rotation.y = saved.turn;
    controls.autoRotate = saved.auto;
    controls.enabled = saved.enabled;
    controls.target.copy(saved.target);
    camera.position.copy(saved.camera);
    camera.lookAt(saved.target);
    lit.forEach((p) => (p.glow.visible = true));
    if (ring) ring.visible = true;
    ribs.forEach(([e, was]) => e.copy(was));
    composer.render();
  }
}

/**
 * Garment style's NECK DETAIL (NK1 2026-11-02): a close-up of the top's neck from the front, a little from above (so
 * the inside of the back shows through the opening), as a square JPEG data URL of `size` pixels; null without a top.
 * The user's camera is put back afterwards.
 */
function neckShot(size = 480) {
  const part = parts.find((p) => p.painter.partName !== 'shorts' && p.garment?.neck?.length > 4 && !p.garment.socks && !p.garment.cap && !p.garment.hat && !p.garment.skirt);
  if (!part) return null;
  const turn = kit.rotation.y;
  kit.rotation.y = 0;
  kit.updateMatrixWorld(true);
  const neck = part.tripo?.neck ?? part.garment.neck, group = part.rim.parent, front = neck.filter((p) => p.z > 0);
  const centre = new THREE.Vector3(), box = new THREE.Box3();
  for (const p of neck) box.expandByPoint(group.localToWorld(p.clone()));
  front.forEach((p) => centre.add(group.localToWorld(p.clone())));
  centre.divideScalar(Math.max(1, front.length));
  // Framed on the opening: its width with room round it (a collar, the shoulders' start), its middle a little low.
  const width = Math.max(0.2, (box.max.x - box.min.x) * 1.9), aim = new THREE.Vector3(0, (centre.y + box.max.y) / 2 - 0.02 * width, (box.min.z + box.max.z) / 2);
  const saved = { position: camera.position.clone(), target: controls.target.clone(), fov: camera.fov };
  const distance = width / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const down = THREE.MathUtils.degToRad(14);
  camera.position.set(aim.x, aim.y + Math.sin(down) * distance, aim.z + Math.cos(down) * distance);
  camera.lookAt(aim);
  const lit = parts.filter((p) => p.glow?.visible), ring = hoverRing?.visible ? hoverRing : null;
  lit.forEach((p) => (p.glow.visible = false));
  if (ring) ring.visible = false;
  composer.render();
  const src = renderer.domElement, side = Math.min(src.width, src.height), out = document.createElement('canvas');
  out.width = out.height = size;
  out.getContext('2d').drawImage(src, (src.width - side) / 2, (src.height - side) / 2, side, side, 0, 0, size, size);
  lit.forEach((p) => (p.glow.visible = true));
  if (ring) ring.visible = true;
  kit.rotation.y = turn;
  camera.fov = saved.fov;
  controls.target.copy(saved.target);
  camera.position.copy(saved.position);
  camera.lookAt(saved.target);
  composer.render();
  return out.toDataURL('image/jpeg', 0.86);
}

// ---------- helpers
function radial(inner, outer) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, inner);
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function backdrop() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 1024;
  const g = c.getContext('2d');
  g.fillStyle = '#03060a';
  g.fillRect(0, 0, 512, 1024);
  const glow = g.createRadialGradient(256, 560, 20, 256, 560, 620);
  glow.addColorStop(0, 'rgba(0,110,190,0.42)');
  glow.addColorStop(0.45, 'rgba(0,40,90,0.22)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, 512, 1024);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------- public bridge (called from Flutter via runJavaScript)
// Automated tests only (?debug): reach the camera for close-ups.
if (new URLSearchParams(location.search).has('debug')) {
  window.__v = {
    camera, controls, scene, kit, setCamera, get parts() { return parts; }, get layout() { return layout; }, panelSides, regionsFor, quality: QUALITY, renderer, composer, stepDown, recordVideo: turnVideo,
    /** The cost of a frame (ms, the graphics card waited for): the median of `n` frames as the kit turns. */
    bench: (n = 30) => {
      const gl = renderer.getContext(), px = new Uint8Array(4), turn = kit.rotation.y, times = [];
      for (let i = -3; i < n; i++) {
        const t0 = performance.now();
        kit.rotation.y = turn + i * 0.07;
        composer.render();
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        if (i >= 0) times.push(performance.now() - t0);
      }
      kit.rotation.y = turn;
      return times.sort((a, b) => a - b)[times.length >> 1];
    },
  };
}

window.viewer = {
  setDesign: (json) => applyDesign(typeof json === 'string' ? JSON.parse(json) : json, true),
  setView,
  capture: (view) => post({ type: 'capture', view, data: capture(view) }),
  captureDataUrl: capture,
  /** {id}: posts a clean 6-8 second full-turn WebM, or MP4 when supported. */
  recordVideo: async ({ id } = {}) => {
    try { await paintQueue; const made = await turnVideo(); post({ type: 'video', id, data: await blobDataUrl(made.blob), mime: made.blob.type, extension: made.extension }); }
    catch (error) { post({ type: 'video', id, error: error.message }); }
  },
  textureDataUrl: () => parts[0].painter.canvas.toDataURL('image/jpeg', 0.8),
  reset: () => setView('Front'),
  /** 'studio' | 'charcoal' | 'navy' | 'grey' | 'white', or {dataUrl}; the on-screen chooser calls the same path. */
  setBackground: (value) => backgroundChooser.set(value),
  background: () => backgroundChooser.value,
  /** {id} -> posts {type: 'neckShot', id, data}: the neck close-up (Garment style's NECK DETAIL) once the design is on. */
  neckShot: async ({ id } = {}) => { await paintQueue; post({ type: 'neckShot', id, data: neckShot() }); },
  /** {id, x, y} normalised -> posts {type:'pick', id, hit, part, side, x, y, zone}. */
  pick: ({ id, x, y }) => post({ type: 'pick', id, ...pickAt(x, y) }),
  /** Tap the kit to pick a colour: on (the Colours panel is open) or off. A short tap then posts {type:'colourPick', hit, slot, area, zone, part, garment}. */
  colourPick: (on) => { colourPicking = !!on; },
  /** Tap the kit to choose a part (task 9.134): a short tap posts {type:'partPick', hit, partKey, part, side, x, y, zone, slot, area} and lights the whole part. */
  partPick: (on) => { partPicking = !!on; },
  /** Objects on the 3D kit (task 9.144): on in the host's Studio (a tap selects the crest, words, logos). */
  objectEdit: (on) => { objectEditing = !!on; if (!on) { addSpot = null; if (selected) select(null); else drawBar(); } },
  /** The app's answer to {type:'wantImage', id}: {id, data} (a data URL, or null when cancelled). */
  imageChosen,
  /** Lights up a whole part: {part: 'top' | 'shorts', key, hold?} (hold: until glowPart null). */
  glowPart,
  /** Drag to kit: {x, y} normalised glows the part there and posts {type:'dragHover', hit, part, side, x, y, zone}; null clears it. */
  dragHover,
  /** For automated checks: what a tap at a normalised point would pick (no glow, nothing posted). */
  colourAt: (x, y) => { const { point, normal, object, material, piece, ...msg } = colourAt(x, y); return msg; },
  /** {id, src, removeBg, tint, maxSize} -> posts {type:'image', id, data | error}. */
  processImage: ({ id, src, ...options }) =>
    // A PDF (Artwork to 3D, task 9.153: a vector logo from the app) is drawn as a picture first, sharp at full size.
    (/^data:application\/pdf/i.test(String(src ?? '').slice(0, 48)) ? readLayout(src, { long: Math.min(2048, Number(options.maxSize) || 1024) }).then((r) => r.image.toDataURL('image/png')) : Promise.resolve(src))
      .then((s) => processImage(s, { ...options, ...options.options })).then(
      (data) => post({ type: 'image', id, data }),
      (e) => post({ type: 'image', id, error: e.message }),
    ),
  /** Shows or hides the 2D design board. */
  board: async (on) => {
    await paintQueue;
    await board.show(on);
    canvas.style.visibility = on || !hostDesignShown ? 'hidden' : 'visible';
    if (on) controls.autoRotate = false;
    post({ type: 'board', on: !!on });
  },
  select: (id) => board.select(id),
  /** Upload pattern (client 23 Dec): {id} of a new picture layer, selected on the kit with its bar once it is drawn. */
  selectLayer: (id) => { layerWanted = typeof id === 'string' && id ? { id, until: Date.now() + 15000 } : null; selectWanted(); },
  /** Zooms the design board: 'in', 'out' or 'fit'. */
  boardZoom: (how) => board.zoom(how),
  /** {id, src, name, asset, drawing?, garment?, known?}: a new factory print layout or garment drawing, checked on screen; see checkLayout. */
  checkLayout,
  /** {asset, src | error}: the file the viewer asked for (layoutWanted). */
  layoutFile,
  /** What the host can do: {layouts: true} = it answers layoutWanted. */
  features: (what = {}) => { if (what?.layouts) hostLayouts = true; if (what?.images) hostImages = true; },
  /** The apps: {top, right, bottom, left} px of this frame they hide (2026-11-06); the object bar then stays in the rest. */
  insets: (v = {}) => {
    const n = (k) => Math.max(0, Number(v?.[k]) || 0), first = !appView;
    appView = { top: n('top'), right: n('right'), bottom: n('bottom'), left: n('left') };
    backgroundChooser.insets(appView);
    document.body.classList.add('in-app');
    if (first && (selected || addSpot)) drawBar();
    else if (barFor && barAt) moveBar(fitBar(barAt.x, barAt.y));
  },
  /** The design board's items and zoom (read only, for automated checks; not a host command). */
  boardItems: () => board.inspect(),
  /** A large front picture (the apps' "High Resolution" export): about `long` px on its longer side, as JPEG. */
  captureHiRes: ({ id, view = 'Front', long = 2400 } = {}) => {
    try { post({ type: 'captureHiRes', id, data: captureBig(view, long) }); }
    catch (error) { post({ type: 'captureHiRes', id, error: error.message }); }
  },
  captureBoard: async ({ id } = {}) => {
    try { await paintQueue; post({ type: 'captureBoard', id, data: await board.capture() }); }
    catch (error) { post({ type: 'captureBoard', id, error: error.message }); }
  },
  // One entry point for both hosts: {cmd, arg}.
  receive: (msg) => {
    try {
      const m = typeof msg === 'string' ? JSON.parse(msg) : msg;
      const allowed = ['setDesign', 'setView', 'capture', 'captureHiRes', 'recordVideo', 'reset', 'setBackground', 'pick', 'processImage', 'board', 'select', 'selectLayer', 'boardZoom', 'captureBoard', 'checkLayout', 'layoutFile', 'features', 'colourPick', 'dragHover', 'partPick', 'glowPart', 'objectEdit', 'imageChosen', 'neckShot', 'insets'];
      if (m && allowed.includes(m.cmd)) Promise.resolve(window.viewer[m.cmd](m.arg)).catch((error) => post({ type: 'error', command: m.cmd, message: error.message }));
    } catch (error) { post({ type: 'error', message: error.message }); }
  },
};
addEventListener('message', (e) => {
  if (e.source === window.parent && e.origin === location.origin && typeof e.data === 'string') window.viewer.receive(e.data);
});

// ---------- leaving
/**
 * When the page really goes (the host removed the viewer's frame: the website's pages, the app leaving the Studio), the
 * graphics card is freed at once: every geometry, texture and render target, then the WebGL context itself. Otherwise
 * a removed frame's context is freed only when the browser collects it, and a long session that opens the Studio many
 * times can run out of WebGL contexts or graphics memory. A page kept in the back/forward cache (persisted) keeps all.
 */
addEventListener('pagehide', (event) => {
  if (event.persisted || released) return;
  released = true;
  try {
    backgroundChooser.dispose();
    const textures = new Set([...reliefs.values()]);
    scene.traverse((o) => {
      o.geometry?.dispose();
      for (const m of [o.material ?? []].flat()) {
        for (const v of Object.values(m)) if (v?.isTexture) textures.add(v);
        m.dispose();
      }
    });
    if (scene.background?.isTexture) textures.add(scene.background);
    if (scene.environment) textures.add(scene.environment);
    textures.forEach((t) => t.dispose());
    // The podium's mirror and floor reflections, the post-processing buffers and the environment's prefilter.
    scene.traverse((o) => { if (o.isReflector) o.getRenderTarget().dispose(); });
    composer.dispose();
    pmrem.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  } catch { /* leaving anyway */ }
});

(async () => {
  await environmentReady;
  if (HQ) await loadHQ();
  await applyDesign(design);
  // (Client 23 Dec: no turn when the garment opens either: it stays still until the customer turns it or picks 360°.)
  frame();
  document.body.classList.add('ready');
  speedFrom = performance.now() + 3000;
  post({ type: 'ready' });
})().catch((error) => post({ type: 'error', message: error.message }));
