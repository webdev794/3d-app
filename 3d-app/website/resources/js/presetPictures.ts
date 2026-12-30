import type { Design } from './components/KitViewer';
import { MODEL_FLAGS, keepModelFlags, presetPictureKey } from './modelFlags';

/**
 * Preset cards on the garment that is open (user 30 Dec: "Correct model should show in 'All designs', just fix it.").
 * The 12 3DEEZI presets have pictures made beforehand on every 3D model (viewer/recipe/preset-pictures.cjs). A preset
 * saved by hand (Save as my preset / Save as 3DEEZI preset) keeps only the still of the garment it was saved on; on
 * another model its card picture is drawn in this browser by a hidden copy of the Studio's 3D viewer
 * (components/PresetPictureMaker.tsx) and kept here for next time. Never the other garment's still: until its picture
 * is made (or when it cannot be), the card shows the preset's colours.
 */

/** Area patterns as an object ({} for none, also for the [] an empty one becomes in PHP). */
const areasOf = (value: unknown): NonNullable<Design['zones']> => value && typeof value === 'object' && !Array.isArray(value) ? value as NonNullable<Design['zones']> : {};
type Colours = Record<string, string> | null;
/** A preset's own area colours without model flags: a preset saved by hand on another model never brings that model along. */
const withoutModels = (colours: Colours) => { if (!colours) return colours; const out = { ...colours }; for (const flag of MODEL_FLAGS) delete out[flag]; return out; };

/**
 * What choosing a preset changes on the kit (Preset designs): the whole look (colours, pattern, gradients, a design
 * picture or print layout); the kit's garment, its 3D model and neck, its marks, words and logos stay. Keys older saves
 * lack are cleared so the look matches.
 */
export function presetPatch(design: Pick<Design, 'zoneColors'>, source: Partial<Design>): Partial<Design> {
    const { layers: _layers, garment: _garment, logoText: _wordmark, number: _number, backName: _name, logoImage: _logo, sponsorImage: _sponsor, marks: _marks, ...style } = source;
    // (A hoodie's own area colours go too: its lining, rib and zip then follow the preset's colours. The kit's ready-made
    // 3D model stays: its zoneColors flag is kept, modelFlags.ts.)
    return { gradient: null, gradients: null, patternColorOwn: null, parts: null, ...style, zoneColors: keepModelFlags(design.zoneColors as Colours, withoutModels(style.zoneColors as Colours)), zones: areasOf(style.zones), patternImage: style.patternImage ?? null, layout: style.layout ?? null };
}

/** The 3D model a design shows (its garment and model flags): the name of its preset pictures. */
export const modelOf = (design: Partial<Pick<Design, 'garment' | 'zoneColors'>>, garment?: string | null) => presetPictureKey(design.garment ?? garment ?? 'jersey', design.zoneColors as Colours);

/**
 * The open garment as the prepared preset pictures show it, wearing `preset`: its model, neck, fit and fabric; the usual
 * words, number and their places (3DEEZI, YOUR NAME, 23); no artwork. Then the preset's look as choosing it puts it on.
 * (Moving a logo or typing a name never draws the cards again.)
 */
export function pictureLook(design: Design, preset: Partial<Design>): Design {
    const { marks: _marks, productName: _product, sportName: _sport, app: _app, ...garment } = design;
    const base: Design = { ...garment, logoText: '3DEEZI', backName: 'YOUR NAME', number: '23', logoImage: null, sponsorImage: null, layers: [], layout: null, patternImage: null };
    return { ...base, ...presetPatch(base, preset) } as Design;
}

/** A look as text whatever the order of its keys (choosing a preset puts them in another order); unset = null = left out. */
export function lookText(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map(lookText).join(',')}]`;
    if (value && typeof value === 'object') {
        const object = value as Record<string, unknown>;
        return `{${Object.keys(object).sort().filter(k => object[k] !== undefined && object[k] !== null).map(k => `${JSON.stringify(k)}:${lookText(object[k])}`).join(',')}}`;
    }
    return JSON.stringify(value) ?? 'null';
}

/** A short name for a look (FNV-1a): a changed preset or garment look gets a new picture. */
export function lookHash(text: string) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(36);
}

/**
 * One picture to make: its name (model | preset | look), the design to draw, and how to cut it (a full kit: its top);
 * `send`: a picture for everyone, sent to the server (else kept in this browser).
 */
export type PictureJob = { key: string; design: Design; kit: boolean; send?: (picture: string) => Promise<unknown> };
export function pictureJob(design: Design, id: string, preset: Partial<Design>): PictureJob {
    const look = pictureLook(design, preset), model = modelOf(look);
    return { key: `${model}|${id}|${lookHash(lookText(look))}`, design: look, kit: model.startsWith('fullkit') };
}

/**
 * A 3DEEZI preset saved by hand has a picture for everyone on each 3D model (step 2, PresetController::picture): the server
 * lists them in `pictures` (model key => address); a customer's own preset has none.
 */
export type SharedPictures = { pictures?: Record<string, string> | null };
export const sharedPicture = (preset: SharedPictures, model: string): string | undefined => preset.pictures?.[model] || undefined;

/**
 * Which picture a hand-saved card shows on the open model `model`: 'saved' (its own still: it was saved on this model),
 * 'made' (drawn here) or 'colours' (a design picture or print layout, which is not drawn here: never another garment).
 */
export function handSavedPicture(preset: { design: Partial<Design>; garment?: string | null; thumbnail?: string | null }, model: string): 'saved' | 'made' | 'colours' {
    if (preset.thumbnail && modelOf(preset.design, preset.garment) === model) return 'saved';
    return preset.design.layout ? 'colours' : 'made';
}

// ---- the pictures made in this browser (kept for next time; the newest first, within a budget)
const KEPT = '3deezi.presetPictures.v1';
const BUDGET = 400_000;
type Made = { k: string; src: string };
let made: Made[] | null = null;
const failed = new Set<string>();
const listeners = new Set<() => void>();
const madeList = (): Made[] => {
    if (made) return made;
    try { const kept = JSON.parse(localStorage.getItem(KEPT) || '[]'); made = Array.isArray(kept) ? kept.filter((m): m is Made => typeof m?.k === 'string' && typeof m?.src === 'string' && m.src.startsWith('data:image/')) : []; } catch { made = []; }
    return made;
};
/** The picture made for `key`, if any. */
export const madePicture = (key: string): string | undefined => madeList().find(m => m.k === key)?.src;
/** Its model and preset (`model|id|`): a card's earlier pictures on this model. */
const cardOf = (key: string) => { const end = key.lastIndexOf('|'); return end < 0 ? key : key.slice(0, end + 1); };
/** What a card shows: the picture for `key`, else (while a changed look is drawn again) its last one on this model. */
export const shownPicture = (key: string): string | undefined => madePicture(key) ?? madeList().find(m => cardOf(m.k) === cardOf(key))?.src;
/** A picture that could not be made this visit (the card keeps the colours; a reload tries again). */
export const pictureFailed = (key: string) => failed.has(key);
/** Still to make: not made, not failed this visit. */
export const pictureWanted = (job: PictureJob) => !madePicture(job.key) && !failed.has(job.key);
export function keepPicture(key: string, src: string) {
    let size = 0;
    const list = [{ k: key, src }, ...madeList().filter(m => cardOf(m.k) !== cardOf(key))].filter(m => (size += m.k.length + m.src.length) <= BUDGET);
    made = list;
    // (A full store keeps fewer, then none: the pictures stay for this visit.)
    for (let n = list.length; n > 0; n = Math.floor(n / 2)) { try { localStorage.setItem(KEPT, JSON.stringify(list.slice(0, n))); break; } catch { /* full */ } }
    listeners.forEach(f => f());
}
export function failPicture(key: string) { failed.add(key); listeners.forEach(f => f()); }
/** Called whenever a picture is made or given up. */
export function onPictures(f: () => void) { listeners.add(f); return () => { listeners.delete(f); }; }

// ---- one hidden 3D view per page (the Studio shows the presets list in two places)
let maker: object | null = null;
/** The panel `me` may draw pictures now (it holds the page's one hidden view until it lets go). */
export function holdMaker(me: object) { if (!maker) maker = me; return maker === me; }
export function dropMaker(me: object) { if (maker === me) { maker = null; listeners.forEach(f => f()); } }

// ---- pictures for everyone (step 2): a 3DEEZI preset saved by hand, drawn on every 3D model in a staff member's
// computer browser (Save as 3DEEZI preset; Admin › Presets › Make pictures for every garment) and sent to the server.

/** The look the shared pictures put a preset on, as viewer/recipe/preset-pictures.cjs does for the 12 3DEEZI presets. */
const PICTURE_DEFAULT = { garment: 'jersey', main: '#0b1016', secondary: '#00c2cc', accent: '#36e3ee', pattern: 'Chevron', logoText: '3DEEZI', backName: 'YOUR NAME', number: '23', logoImage: null, patternColor: '#0b6f78', patternBody: 0.06 } as unknown as Design;
type CatalogLike = { sports?: { id: string; tiles?: { garment?: string | null; design?: object | null }[] }[]; garments?: { id: string }[] };
/**
 * Each 3D model (model key) the server has pictures for, in the look of its first tile (Netball first, then the
 * catalogue's order; a plain garment's own look last), as viewer/recipe/preset-pictures.cjs.
 */
export function pictureBases(catalog: CatalogLike, models: string[]): Map<string, Design> {
    const tiles = new Map<string, Design>();
    const sports = [...(catalog.sports ?? [])].sort((a, b) => (a.id === 'netball' ? 0 : 1) - (b.id === 'netball' ? 0 : 1));
    for (const sport of sports) for (const tile of sport.tiles ?? []) {
        if (!tile.garment) continue;
        const design = { ...PICTURE_DEFAULT, garment: tile.garment, ...(tile.design ?? {}) } as Design;
        const model = modelOf(design);
        if (!tiles.has(model)) tiles.set(model, design);
    }
    return new Map(models.map(model => [model, tiles.get(model) ?? { ...PICTURE_DEFAULT, garment: model.split('.')[0] } as Design]));
}
/** The pictures `preset` still lacks for everyone, model by model; `send` sends one to the server. */
export function sharedJobs(preset: { id: string; design: Partial<Design> } & SharedPictures, bases: Map<string, Design>, send: (model: string, picture: string) => Promise<unknown>): PictureJob[] {
    const jobs: PictureJob[] = [];
    for (const [model, base] of bases) {
        if (sharedPicture(preset, model)) continue;
        const design = pictureLook(base, preset.design);
        jobs.push({ key: `${model}|${preset.id}|shared`, design, kit: model.startsWith('fullkit'), send: picture => send(model, picture) });
    }
    return jobs;
}
const sent = new Set<string>(), unsent = new Set<string>();
let shared: PictureJob[] = [];
/** Adds pictures to draw and send (the ones already queued, sent or given up this visit are left out). */
export function queueShared(jobs: PictureJob[]) {
    const queued = new Set(shared.map(j => j.key));
    const fresh = jobs.filter(j => !queued.has(j.key) && !sent.has(j.key) && !unsent.has(j.key));
    if (!fresh.length) return;
    // (Model by model: each 3D model is put up once for all the presets it is drawn in.)
    shared = [...shared, ...fresh].sort((a, b) => a.key.localeCompare(b.key));
    listeners.forEach(f => f());
}
/** The pictures for everyone: all queued this visit, still to draw, sent and given up. */
export function sharedProgress() {
    const left = shared.filter(j => !sent.has(j.key) && !unsent.has(j.key));
    return { jobs: shared, left, sent: shared.filter(j => sent.has(j.key)).length, failed: shared.filter(j => unsent.has(j.key)).length };
}
/** Still to draw (a picture for everyone, or one kept in this browser). */
export const jobWanted = (job: PictureJob) => (job.send ? !sent.has(job.key) && !unsent.has(job.key) : pictureWanted(job));
/** A picture made: sent to the server (a picture for everyone) or kept in this browser. */
export async function jobMade(job: PictureJob, picture: string) {
    if (!job.send) { keepPicture(job.key, picture); return; }
    try { await job.send(picture); sent.add(job.key); } catch { unsent.add(job.key); }
    listeners.forEach(f => f());
}
/** A picture that could not be made (or sent). */
export function jobFailed(job: PictureJob) {
    if (!job.send) { failPicture(job.key); return; }
    unsent.add(job.key);
    listeners.forEach(f => f());
}
