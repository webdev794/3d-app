// MODEL-PAINTER hook (admin tool /admin/model-painter, 2026-11-26; an internal extra, remove with ModelPainter REMOVE.md).
// A garment tile's hand-painted colour-area map (media/model-maps/, saved by the Model Painter) is put in place of its
// model's own pieces (data piece / pieceTri / partKeys / triPart) for designs from THAT tile only (its model + tile name,
// design.productName). Every other tile, and every tile without a saved map, keeps the model's own areas: nothing changes.
// The model's shape is never touched; only which colour area each bit of cloth is in.
const FIELDS = ['piece', 'pieceTri', 'partKeys', 'triPart'];
// (27 Nov, user: a painted spot covers whatever showed there.) Two more things a map may carry, both from what the painter
// saw while painting: `flipTri` (triangles, 3 bytes each) that face the outside the wrong way round, so the site showed
// their back (a dark speck / the inside's colour), turned round; `uninner` (points, 3 bytes each) that the model marks as
// inside but that were painted where they show outside, unmarked. Only the triangles' corner order and the inside marks
// change: never the shape. (The model's own idx / inner are put back for every other tile.)
const DERIVED = ['idx', 'inner', 'nor'];
const b64u = (s) => { const t = atob(s), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; };
const u8b64 = (u) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
const ids3 = (s) => { const u = s ? b64u(s) : new Uint8Array(0), out = []; for (let e = 0; e + 2 < u.length; e += 3) out.push(u[e] | (u[e + 1] << 8) | (u[e + 2] << 16)); return out; };
function derived(own, map, D) {
  const out = { idx: own.idx, inner: own.inner, nor: own.nor };
  const flips = ids3(map.flipTri);
  if (flips.length && typeof own.idx === 'string') {
    const I = new Uint16Array(b64u(own.idx).buffer.slice(0)), T = I.length / 3, isF = new Uint8Array(T);
    for (const t of flips) if (t < T) { isF[t] = 1; const a = I[t * 3 + 1]; I[t * 3 + 1] = I[t * 3 + 2]; I[t * 3 + 2] = a; }
    out.idx = u8b64(new Uint8Array(I.buffer));
    // (a turned triangle's corner whose normal points against the triangle's new (outer) side: reversed, so it is lit as
    //  the outside; the model's points themselves never move)
    if (typeof own.nor === 'string' && typeof D.pos === 'string') {
      const N = new Int8Array(b64u(own.nor).buffer.slice(0)), Q = new Uint16Array(b64u(D.pos).buffer.slice(0)), n = N.length / 3, done = new Uint8Array(n);
      const X = (v, c) => D.lo[c] + (Q[v * 3 + c] / 65535) * (D.hi[c] - D.lo[c]);
      for (const t of flips) {
        if (t >= T) continue;
        const v = [I[t * 3], I[t * 3 + 1], I[t * 3 + 2]], e1 = [0, 1, 2].map((c) => X(v[1], c) - X(v[0], c)), e2 = [0, 1, 2].map((c) => X(v[2], c) - X(v[0], c));
        const f = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        for (const w of v) if (w < n && !done[w] && N[w * 3] * f[0] + N[w * 3 + 1] * f[1] + N[w * 3 + 2] * f[2] < 0) { done[w] = 1; for (let c = 0; c < 3; c++) N[w * 3 + c] = Math.max(-127, -N[w * 3 + c]); }
      }
      out.nor = u8b64(new Uint8Array(N.buffer));
    }
  }
  const un = ids3(map.uninner);
  if (un.length && typeof own.inner === 'string') { const u = b64u(own.inner); for (const i of un) if (i < u.length) u[i] = 0; out.inner = u8b64(u); }
  return out;
}
let index = null, indexLoad = null, tag = '';
const files = new Map();

// (FIXER31 23 Dec, the user (TESTER14, -754): on a slow server (one request at a time) the list came after the old 4 s and the
// Windbreaker's painted map was left off: a read now waits up to 20 s, and one that fails (no answer in time, no connection,
// not readable) is tried once more, both together never more than 30 s (the Studio gives a design 60 s). A list that comes at
// once, or says there are no maps, opens the 3D at once, as before.)
const fetchOnce = (url, ms) => {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null, t = setTimeout(() => ctl?.abort(), ms);
  return fetch(url, { cache: 'no-cache', signal: ctl?.signal }).then((r) => (r.ok ? r.json() : null)).catch(() => null).finally(() => clearTimeout(t));
};
const fetchJson = (url) => {
  const t0 = Date.now();
  return fetchOnce(url, 20000).then((j) => j ?? fetchOnce(url, Math.max(5000, 30000 - (Date.now() - t0))));
};
// (FIXER44 30 Dec, the app: its viewer page is the app's own copy (assets/viewer, no model-maps folder next to it; on a phone a
// file:// page), so the app gives its website's maps folder in the page address (maps=<site>/media/model-maps/): its tiles
// take the same painted maps as the website's, also a map painted later. Only an http(s) folder is taken. The website's own
// page gives none: the folder next to the page, as before. A list or map that can't be read: the model's own areas.)
const given = (() => { try { const m = new URLSearchParams(location.search).get('maps'); return m && /^https?:\/\//i.test(m) ? new URL(m.endsWith('/') ? m : `${m}/`).href : null; } catch { return null; } })();
const base = () => { if (given) return given; try { return new URL('../model-maps/', location.href).href; } catch { return null; } };

/** The saved maps' list ({ "<model>|<tile name>": "<file>" }), read once per page; {} when there is none or it can't be read. */
function loadIndex() {
  if (index) return Promise.resolve(index);
  if (!base() || !/^https?:$/.test(new URL(base()).protocol)) { index = {}; return Promise.resolve(index); }
  indexLoad ??= fetchJson(base() + 'index.json').then((j) => (index = j && typeof j === 'object' && j.maps ? j.maps : {}));
  return indexLoad;
}

/** Each loaded model's map for this design put in place (or its own areas put back). Never throws; waits only for a slow list. */
export async function useAreaMaps(design) {
  try {
    const all = window.TRIPO_MESHES ?? {}, tile = design?.productName ?? '';
    // (The Model Painter's own preview: its unsaved map, on its viewer only.)
    const preview = window.__modelPainterPreview ?? null;
    const maps = preview || !tile ? {} : await loadIndex();
    const on = [];
    for (const [name, D] of Object.entries(all)) {
      if (!D || typeof D !== 'object') continue;
      let map = null;
      if (preview && preview.model === name) map = preview.data;
      else if (!preview && tile && maps[`${name}|${tile}`]) {
        const file = maps[`${name}|${tile}`];
        if (!files.has(file)) files.set(file, await fetchJson(base() + encodeURI(file)));
        map = files.get(file);
      }
      if (map && map.model === name && map.count === D.count && typeof map.piece === 'string') {
        D.__mpOwn ??= Object.fromEntries([...FIELDS, ...DERIVED].map((f) => [f, D[f]]));
        for (const f of FIELDS) D[f] = Object.prototype.hasOwnProperty.call(map, f) ? map[f] : D.__mpOwn[f];
        // (AFJ 2026-12-04: the model's own per-pixel area (data `slab`) belongs to its own pieces: not under a painted map.)
        D.__mpOwn.slab ??= D.slab ?? null; D.slab = Object.prototype.hasOwnProperty.call(map, 'slab') ? map.slab : undefined;
        Object.assign(D, derived(D.__mpOwn, map, D));
        // (FIXER41 28 Dec: a map marked keepInside keeps its own areas on the inside too (tripomesh.js MPIN skipped).)
        D.__mpKeepIn = map.keepInside === true;
        on.push(`${name}:${map.id ?? ''}`);
      } else if (D.__mpOwn) {
        for (const f of [...FIELDS, ...DERIVED]) D[f] = D.__mpOwn[f];
        if (D.__mpOwn.slab !== undefined) D.slab = D.__mpOwn.slab ?? undefined;
        delete D.__mpOwn; delete D.__mpKeepIn;
      }
    }
    tag = on.length ? `:areamap:${on.join(',')}` : '';
  } catch (error) { console.warn('Model Painter map:', error); }
}
/** Part of every cache key built from a model's data: a map in place builds its own shapes. '' with none (as before). */
export const areaMapTag = () => tag;
