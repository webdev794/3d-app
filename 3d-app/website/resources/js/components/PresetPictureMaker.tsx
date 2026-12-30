import { useEffect, useRef, useState } from 'react';
import { VIEWER_VERSION, type Design } from './KitViewer';
import { jobFailed, jobMade, jobWanted, type PictureJob } from '../presetPictures';

/**
 * Hand-saved preset cards on the open garment (user 30 Dec, presetPictures.ts): a hidden copy of the Studio's 3D viewer
 * puts each preset's look on the open garment, takes a still from the front and cuts it square round the garment, as
 * viewer/recipe/preset-pictures.cjs does for the 12 3DEEZI presets. One picture at a time, after the Studio's own 3D view
 * is up; the view goes as soon as nothing is left to draw (the viewer then frees its graphics memory). The same for the
 * pictures for everyone a staff member's browser sends to the server (step 2): a fresh view every few 3D models.
 */

type Pixels = { img: HTMLImageElement; data: Uint8ClampedArray; w: number; h: number };
type Box = { x0: number; x1: number; y0: number; y1: number };
type ViewerWindow = Window & {
    viewer?: { setDesign: (design: Design) => Promise<unknown>; captureDataUrl: (view: string) => string; setBackground?: (value: string) => boolean; background?: () => { id?: string } };
    __v?: { kit: { visible: boolean; rotation: { y: number }; scale: { x: number; setScalar: (n: number) => void } } };
};

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const within = <T,>(work: Promise<T>, ms: number) => Promise.race([work, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('The 3D view took too long.')), ms))]);
/** A computer's browser with room for a second 3D view (phones keep the preset's colours on these cards). */
export const roomForPictures = () => { const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory; return !/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) && (memory === undefined || memory >= 4); };

async function pixels(src: string): Promise<Pixels> {
    const img = new Image();
    img.src = src;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width; canvas.height = img.height;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    if (!g) throw new Error('No 2D canvas.');
    g.drawImage(img, 0, 0);
    return { img, data: g.getImageData(0, 0, canvas.width, canvas.height).data, w: canvas.width, h: canvas.height };
}
/** The garment's box: pixels clearly off the empty scene, in rows and columns with a few of them (noise left out). */
function boxOf(shot: Pixels, empty: Pixels): Box | null {
    const { w, h, data: a } = shot, b = empty.data;
    if (empty.w !== w || empty.h !== h) return null;
    const rows = new Array<number>(h).fill(0), cols = new Array<number>(w).fill(0);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) > 26) { rows[y]++; cols[x]++; } }
    const first = (v: number[]) => v.findIndex(n => n >= 3), last = (v: number[]) => v.length - 1 - [...v].reverse().findIndex(n => n >= 3);
    return first(rows) < 0 ? null : { x0: first(cols), x1: last(cols), y0: first(rows), y1: last(rows) };
}
const union = (a: Box | null, b: Box | null): Box | null => (a && b ? { x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1) } : a ?? b);
/** One square round the garment (a full kit: its top with the start of the shorts), 200 px, as the 3DEEZI preset pictures. */
function cut(shot: Pixels, u: Box, kit: boolean, size = 200): string {
    const { w: W, h: H } = shot, bw = u.x1 - u.x0 + 1, bh = u.y1 - u.y0 + 1, cx = (u.x0 + u.x1) / 2;
    let side: number, top: number;
    if (kit) { side = Math.min(bh, Math.max(bw * 1.25, bh * 0.6)); top = u.y0 - side * 0.06; } else { side = Math.max(bw, bh) * 1.14; top = (u.y0 + u.y1) / 2 - side / 2; }
    side = Math.min(side, W, H);
    const left = Math.max(0, Math.min(W - side, cx - side / 2));
    top = Math.max(0, Math.min(H - side, top));
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const g = canvas.getContext('2d');
    if (!g) throw new Error('No 2D canvas.');
    g.imageSmoothingQuality = 'high';
    g.drawImage(shot.img, left, top, side, side, 0, 0, size, size);
    const webp = canvas.toDataURL('image/webp', 0.82);
    return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.85);
}
/** The viewer's opening turn (rotation -1.2 to 0, size .82 to 1) over: the kit at rest; put at rest if it takes too long. */
async function atRest(view: ViewerWindow) {
    const kit = view.__v?.kit; if (!kit) return;
    const t0 = performance.now();
    while (performance.now() - t0 < 8000 && (Math.abs(kit.rotation.y) > 0.002 || Math.abs(kit.scale.x - 1) > 0.002)) await wait(100);
    if (Math.abs(kit.rotation.y) > 0.002 || Math.abs(kit.scale.x - 1) > 0.002) { kit.rotation.y = 0; kit.scale.setScalar(1); }
}
/** The usual studio background, as on the 3DEEZI pictures, without changing the background the customer chose. */
function studioBackground(view: ViewerWindow) {
    if (!view.viewer?.setBackground || view.viewer.background?.().id === 'studio') return;
    const KEY = '3deezi.studio-background.v1';
    let was: string | null;
    try { was = localStorage.getItem(KEY); } catch { return; }
    try { view.viewer.setBackground('studio'); } finally { try { if (was === null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, was); } catch { /* as it was */ } }
}
/** A light look of the garment: where the garment is in the picture even when a preset's colours are close to the scene's. */
/** 3D models drawn in one view before a fresh one (its graphics memory freed). */
const MODELS_PER_VIEW = 8;
const light = (design: Design): Design => ({ ...design, main: '#f2f2f2', secondary: '#f2f2f2', accent: '#f2f2f2', patternColor: '#f2f2f2', pattern: 'None', zones: {}, gradient: null, gradients: null, patternImage: null, layout: null, parts: null });

export default function PresetPictureMaker({ jobs }: { jobs: PictureJob[] }) {
    const frame = useRef<HTMLIFrameElement>(null);
    const latest = useRef(jobs);
    latest.current = jobs;
    const [go, setGo] = useState(false);
    const [round, setRound] = useState(0);
    const appBase = document.querySelector('meta[name="app-base"]')?.getAttribute('content')?.replace(/\/$/, '') || '';
    // (Only once the Studio's own 3D view is up: the two never load at the same moment.)
    useEffect(() => {
        if (go) return;
        let calm = 0;
        const timer = setInterval(() => { calm = document.querySelector('.kit-viewer[aria-busy="true"]') ? 0 : calm + 1; if (calm >= 2) setGo(true); }, 700);
        return () => clearInterval(timer);
    }, [go]);
    useEffect(() => {
        if (!go) return;
        let stop = false;
        const view = () => frame.current?.contentWindow as ViewerWindow | null | undefined;
        void (async () => {
            let model = '', empty: Pixels | null = null, outline: Box | null = null, models = 0;
            try {
                const t0 = Date.now();
                while (!stop && !(view()?.viewer && view()?.__v && frame.current?.contentDocument?.body?.classList.contains('ready'))) {
                    if (Date.now() - t0 > 60000) throw new Error('The 3D view did not start.');
                    await wait(250);
                }
                if (stop) return;
                studioBackground(view()!);
                while (!stop) {
                    const job = latest.current.find(jobWanted);
                    if (!job) { await wait(400); continue; }
                    const v = view();
                    if (!v?.viewer || !v.__v) throw new Error('The 3D view went.');
                    try {
                        const jobModel = job.key.split('|')[0];
                        if (jobModel !== model || !empty) {
                            // (A fresh view every few models: the next round starts with this job.)
                            if (model && ++models >= MODELS_PER_VIEW) { setRound(n => n + 1); return; }
                            // A new model: the empty scene, and the garment in a light look, for where the garment is.
                            await within(v.viewer.setDesign(light(job.design)), 60000);
                            await atRest(v);
                            await wait(150);
                            const kit = v.__v.kit;
                            kit.visible = false;
                            let scene: string;
                            try { scene = v.viewer.captureDataUrl('Front'); } finally { kit.visible = true; }
                            empty = await pixels(scene);
                            outline = boxOf(await pixels(v.viewer.captureDataUrl('Front')), empty);
                            model = jobModel;
                        }
                        await within(v.viewer.setDesign(job.design), 60000);
                        await atRest(v);
                        await wait(150);
                        if (stop) return;
                        const shot = await pixels(v.viewer.captureDataUrl('Front'));
                        const box = union(outline, boxOf(shot, empty));
                        if (!box) throw new Error('Nothing drawn.');
                        await jobMade(job, cut(shot, box, job.kit));
                    } catch (error) {
                        console.warn('Preset picture not made:', (error as Error).message);
                        jobFailed(job);
                    }
                    // (The page stays smooth between pictures.)
                    await wait(250);
                }
            } catch (error) {
                console.warn('Preset pictures:', (error as Error).message);
                latest.current.filter(jobWanted).forEach(jobFailed);
            }
        })();
        return () => { stop = true; };
    }, [go, round]);
    if (!go) return null;
    return <iframe key={round} ref={frame} title="Preset pictures" aria-hidden="true" tabIndex={-1} src={`${appBase}/media/viewer/index.html?host=preset-pictures&still&mobile&layouts&debug&v=${VIEWER_VERSION}`}
        style={{ position: 'fixed', left: 0, top: 0, width: 390, height: 525, opacity: 0, pointerEvents: 'none', zIndex: -1, border: 0 }} />;
}
