// The 3DEEZI preset pictures on each 3D model (client 29 Dec 2026: "when user clicks certain garment, the presets should
// also be that garment"). The Studio's Preset designs cards (website StudioArtwork.tsx PresetThumb, app studio_tools.dart
// TeamPresets.image) show presets/kits/<model key>_<preset id>.webp, <model key> = the garment id and its model flags
// (modelFlags.ts presetPictureKey). This makes those pictures: for every model key in the catalogue, each general 3DEEZI
// preset is put on the tile's look the way the Studio's apply() does (colours, pattern and gradients; the tile's model,
// marks and player details stay), drawn from the front in the built viewer and cut square round the garment.
// (From CLIENT1211's render.cjs + mkjobs.py of 11 Dec, FIXER40 29 Dec.)
//
// From website/, one test browser (through recipe/run-browser.sh):
//   node viewer/recipe/preset-pictures.cjs                 the keys with a picture missing (website copy), Netball first
//   node viewer/recipe/preset-pictures.cjs --keys a,b      only these model keys (e.g. a NEW MODEL: its key, see --list)
//   node viewer/recipe/preset-pictures.cjs --sport netball the keys of that sport's tiles
//   node viewer/recipe/preset-pictures.cjs --all           every key again (after a preset or a model's colours change)
//   node viewer/recipe/preset-pictures.cjs --list          the keys and their tiles; no browser
// Options: --out <dir> (pictures there only, for a look first; default: website/public/media/presets/kits AND the app's
// assets/images/presets/kits), --limit-min <n> (stop after the key that passes n minutes, default 12: one lane turn;
// prints NEXT, run again for the rest), --gpu (draw on the graphics card; default the software renderer), --size <px> (200),
// --png (with --out: a .png copy of each picture too, for a look in tools that cannot open webp).
// Prints "DONE <key> <ms>" per key, then "ALL DONE" or "NEXT". The app shows new pictures after its next build.
const fs = require('fs'), path = require('path'), url = require('url'), { execFileSync } = require('child_process');
const WEB = path.resolve(__dirname, '..', '..'), ROOT = path.resolve(WEB, '..');
const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i < 0 ? dflt : process.argv[i + 1]; };
const has = (name) => process.argv.includes(name);
const SIZE = +arg('--size', 200), LIMIT = +arg('--limit-min', 12) * 60000, OUT = arg('--out', null);
const KITS = [path.join(WEB, 'public/media/presets/kits'), path.join(ROOT, 'assets/images/presets/kits')];

// 1) the catalogue (config/catalog.php, as the website serves it), the model flags and the general presets
const raw = execFileSync('php', ['-r', "require 'vendor/autoload.php'; $app = require 'bootstrap/app.php'; $app->make(Illuminate\\Contracts\\Console\\Kernel::class)->bootstrap(); echo json_encode(config('catalog'));"], { cwd: WEB, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 });
const cat = JSON.parse(raw.slice(raw.indexOf('{')));
const flags = [...fs.readFileSync(path.join(WEB, 'resources/js/modelFlags.ts'), 'utf8').match(/MODEL_FLAGS = \[([^\]]*)\]/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
const CHOICE = new Set(['fbV', 'placketButtons']); // a choice on a model, not a model (as presetPictureKey)
const presets = JSON.parse(fs.readFileSync(path.join(WEB, 'public/media/presets.json'), 'utf8')).filter((p) => p.sport == null && !(p.garment && p.design?.layout?.kind === 'drawing'));
const DEFAULT = { garment: 'jersey', main: '#0b1016', secondary: '#00c2cc', accent: '#36e3ee', pattern: 'Chevron', logoText: '3DEEZI', backName: 'YOUR NAME', number: '23', logoImage: null, patternColor: '#0b6f78', patternBody: 0.06 };
const keyOf = (garment, zc) => [garment, ...flags.filter((f) => !CHOICE.has(f) && typeof zc?.[f] === 'string').sort()].join('.');

// 2) one job per model key: its first tile's look, Netball first (the client's example), then the catalogue's order, then plain garments
// A model's pictures serve every tile on it (Netball's Training singlet also shows on the Tennis and AFL ones): a netball
// position (the tile's GA / GS letters) is left off; a plain number stays (FIXER40 29 Dec).
const neutral = (d) => ({ ...d, layers: Array.isArray(d.layers) ? d.layers.filter((l) => !String(l?.id ?? '').startsWith('tile-position')) : d.layers, number: /^\d*$/.test(String(d.number ?? '')) ? d.number : '' });
const seen = new Map();
const sports = [...cat.sports].sort((a, b) => (a.id === 'netball' ? 0 : 1) - (b.id === 'netball' ? 0 : 1));
for (const s of sports) for (const t of s.tiles ?? []) {
  if (!t.garment) continue; const d = neutral({ ...DEFAULT, garment: t.garment, ...(t.design ?? {}) }); const k = keyOf(t.garment, d.zoneColors);
  if (seen.has(k)) { seen.get(k).tiles.push(`${s.id}: ${t.name}`); seen.get(k).sports.add(s.id); } else seen.set(k, { key: k, tiles: [`${s.id}: ${t.name}`], sports: new Set([s.id]), design: d });
}
for (const g of cat.garments ?? []) if (!seen.has(g.id)) seen.set(g.id, { key: g.id, tiles: [`garment: ${g.name}`], sports: new Set(['garment']), design: { ...DEFAULT, garment: g.id } });
const STRIP = new Set(['layers', 'garment', 'logoText', 'number', 'backName', 'logoImage', 'sponsorImage', 'marks']);
const lookOf = (base, p) => { // StudioArtwork.tsx apply(): the preset's style on the kit; the model flags stay, other area colours go
  const style = Object.fromEntries(Object.entries(p.design).filter(([a]) => !STRIP.has(a)));
  const kept = Object.fromEntries(flags.filter((f) => typeof base.zoneColors?.[f] === 'string').map((f) => [f, base.zoneColors[f]]));
  return { ...base, gradient: null, gradients: null, patternColorOwn: null, parts: null, ...style, zoneColors: Object.keys(kept).length ? kept : null, zones: style.zones && typeof style.zones === 'object' && !Array.isArray(style.zones) ? style.zones : {}, patternImage: null, layout: null };
};
let jobs = [...seen.values()];
const keysArg = arg('--keys', null), sportArg = arg('--sport', null);
if (keysArg) { const want = keysArg.split(',').map((k) => k.trim()).filter(Boolean); const miss = want.filter((k) => !seen.has(k)); if (miss.length) console.log('NOT IN THE CATALOGUE (still made, from the plain garment look):', miss.join(' ')); jobs = want.map((k) => seen.get(k) ?? { key: k, tiles: ['(not in the catalogue)'], sports: new Set(), design: { ...DEFAULT, garment: k.split('.')[0] } }); }
else if (sportArg) jobs = jobs.filter((j) => j.sports.has(sportArg));
else if (!has('--all')) { const there = new Set(fs.existsSync(KITS[0]) ? fs.readdirSync(KITS[0]) : []); jobs = jobs.filter((j) => presets.some((p) => !there.has(`${j.key}_${p.id}.webp`))); }
if (has('--list')) { jobs.forEach((j, i) => console.log(i, j.key, '|', j.tiles.slice(0, 5).join(', ') + (j.tiles.length > 5 ? ` (+${j.tiles.length - 5})` : ''))); console.log(jobs.length, 'keys,', presets.length, 'presets each'); process.exit(0); }
if (!jobs.length) { console.log('ALL DONE (nothing missing)'); process.exit(0); }

// 3) the pictures
(async () => {
  const { chromium } = require(path.join(ROOT, '.tools/browser/node_modules/playwright'));
  const t00 = Date.now(), outs = OUT ? [path.resolve(OUT)] : KITS; outs.forEach((d) => fs.mkdirSync(d, { recursive: true }));
  const html = path.join(WEB, 'public/media/viewer/index.html');
  const launch = () => chromium.launch({ channel: 'chrome', args: has('--gpu') ? ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--allow-file-access-from-files'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--allow-file-access-from-files'] });
  let browser = await launch(), done = 0, told = false;
  try {
    for (const job of jobs) {
      if (Date.now() - t00 > LIMIT) break;
      if (!browser.isConnected()) { console.log('browser gone: starting it again'); browser = await launch(); } // (11 Dec: a key crashed the browser)
      const t0 = Date.now(), errors = [];
      const page = await browser.newPage({ viewport: { width: 390, height: 525 } });
      page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
      page.on('console', (m) => { if (m.type() === 'error' && !/GPU stall|GL Driver Message/.test(m.text())) errors.push('console ' + m.text().slice(0, 160)); });
      const guard = setTimeout(() => { console.log('SLOW', job.key); page.close().catch(() => {}); }, 230000);
      try {
        await page.addInitScript(() => { window.Viewer = { postMessage: () => {} }; });
        await page.goto(url.pathToFileURL(html).href + '?host=t&still&debug&layouts');
        await page.waitForFunction(() => document.body.classList.contains('ready') && window.__v, null, { timeout: 120000 });
        await page.waitForTimeout(800);
        if (!told) { told = true; console.log('GL', await page.evaluate(() => { const g = document.createElement('canvas').getContext('webgl'); const d = g && g.getExtension('WEBGL_debug_renderer_info'); return g ? (d ? g.getParameter(d.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER)) : 'no webgl'; })); }
        await page.evaluate(() => {
          const pixels = async (src) => { const img = new Image(); img.src = src; await img.decode(); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0); return { img, data: g.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height }; };
          // the viewer's opening turn (kit rotation -1.2 -> 0, scale .82 -> 1, a GSAP tween) runs long while a heavy model
          // blocks the page: every picture waits for the kit at rest (29 Dec: the American football jersey came out turned)
          const still = async () => { const k = window.__v.kit, t0 = performance.now(); while (performance.now() - t0 < 60000 && (Math.abs(k.rotation.y) > 0.002 || Math.abs(k.scale.x - 1) > 0.002)) await new Promise((r) => setTimeout(r, 100)); };
          window.__r = {
            shots: [], bg: null,
            async background() { await still(); window.__v.kit.visible = false; const s = window.viewer.captureDataUrl('Front'); window.__v.kit.visible = true; this.bg = await pixels(s); this.shots = []; },
            async shot(at) { await still(); const s = await pixels(window.viewer.captureDataUrl('Front')); s.b = this.box(s); s.data = null; if (at == null) this.shots.push(s); else this.shots[at] = s; },
            // the garment's box: pixels clearly off the empty scene, in rows/columns with a few of them (noise left out)
            box(s) {
              const { w, h } = s, a = s.data, b = this.bg.data, rows = new Array(h).fill(0), cols = new Array(w).fill(0);
              for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) > 26) { rows[y]++; cols[x]++; } }
              const first = (v) => v.findIndex((n) => n >= 3), last = (v) => v.length - 1 - [...v].reverse().findIndex((n) => n >= 3);
              return first(rows) < 0 ? null : { x0: first(cols), x1: last(cols), y0: first(rows), y1: last(rows) };
            },
            crop(kit, size, png) { // one square for all of a key's pictures: a full kit its top (with the start of the shorts), else the whole garment with room round it
              let u = null; for (const s of this.shots) { const b = s.b; if (b) u = u ? { x0: Math.min(u.x0, b.x0), x1: Math.max(u.x1, b.x1), y0: Math.min(u.y0, b.y0), y1: Math.max(u.y1, b.y1) } : b; }
              const { w: W, h: H } = this.shots[0]; const empty = !u; if (!u) u = { x0: 0, x1: W - 1, y0: 0, y1: H - 1 };
              const bw = u.x1 - u.x0 + 1, bh = u.y1 - u.y0 + 1, cx = (u.x0 + u.x1) / 2; let side, top;
              if (kit) { side = Math.min(bh, Math.max(bw * 1.25, bh * 0.6)); top = u.y0 - side * 0.06; } else { side = Math.max(bw, bh) * 1.14; top = (u.y0 + u.y1) / 2 - side / 2; }
              side = Math.min(side, W, H); const left = Math.max(0, Math.min(W - side, cx - side / 2)); top = Math.max(0, Math.min(H - side, top));
              const cs = this.shots.map((s) => { const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(s.img, left, top, side, side, 0, 0, size, size); return c; });
              return { empty, box: u, crop: [Math.round(left), Math.round(top), Math.round(side)], out: cs.map((c) => c.toDataURL('image/webp', 0.82)), png: png ? cs.map((c) => c.toDataURL('image/png')) : null };
            },
          };
        });
        const bad = [];
        // the first look, time for the model to settle (29 Dec: a slow load's first picture caught it still turning),
        // the empty scene for the crop box, then every preset's picture
        await page.evaluate((d) => window.viewer.setDesign(d).catch(() => {}), lookOf(job.design, presets[0]));
        await page.waitForTimeout(2500);
        await page.evaluate(() => window.__r.background());
        for (const [i, p] of presets.entries()) {
          const r = await page.evaluate((d) => window.viewer.setDesign(d).then(() => 'ok', (e) => 'THREW ' + e.message), lookOf(job.design, p));
          if (r !== 'ok') bad.push(p.id + ' ' + r);
          await page.waitForTimeout(i === 0 ? 600 : 250);
          await page.evaluate(() => window.__r.shot());
        }
        // the first preset once more at the end: a heavy model (American football jersey) was still turning in on it
        await page.evaluate((d) => window.viewer.setDesign(d).catch(() => {}), lookOf(job.design, presets[0]));
        await page.waitForTimeout(600);
        await page.evaluate(() => window.__r.shot(0));
        const res = await page.evaluate(([kit, size, png]) => window.__r.crop(kit, size, png), [job.key.startsWith('fullkit'), SIZE, !!(OUT && has('--png'))]);
        // (29 Dec: once the graphics card drew nothing for a heavy model: 12 blank pictures) nothing of the garment drawn: no files
        if (res.empty) throw new Error('nothing drawn (blank pictures, none written; try again, or without --gpu)');
        for (const d of outs) presets.forEach((p, i) => fs.writeFileSync(path.join(d, `${job.key}_${p.id}.webp`), Buffer.from(res.out[i].split(',')[1], 'base64')));
        if (res.png) presets.forEach((p, i) => fs.writeFileSync(path.join(outs[0], `${job.key}_${p.id}.png`), Buffer.from(res.png[i].split(',')[1], 'base64')));
        done++;
        console.log('DONE', job.key, Date.now() - t0, 'ms box', JSON.stringify(res.box), 'crop', res.crop.join(','), bad.length ? 'ERR ' + bad.join('; ') : '', errors.length ? '| ' + [...new Set(errors)].slice(0, 3).join(' | ') : '');
      } catch (e) { console.log('FAIL', job.key, e.message.slice(0, 160)); } finally { clearTimeout(guard); await Promise.race([page.close().catch(() => {}), new Promise((r) => setTimeout(r, 5000))]); }
    }
  } finally { await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 8000))]); }
  console.log(done >= jobs.length ? 'ALL DONE' : `NEXT (${jobs.length - done} keys left; run again)`);
  process.exit(0);
})();
