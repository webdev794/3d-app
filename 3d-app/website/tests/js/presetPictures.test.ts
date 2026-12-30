/**
 * (FIXER40 30 Dec 2026, user: "Correct model should show in 'All designs', just fix it.") Preset cards on the open garment:
 * a preset saved by hand shows the open garment wearing it (resources/js/presetPictures.ts, drawn by
 * components/PresetPictureMaker.tsx), never the still of the garment it was saved on; choosing a preset never brings
 * another model along.
 * Run: npx esbuild tests/js/presetPictures.test.ts --bundle --platform=node --outfile=<temp>/t.cjs
 *        --banner:js="globalThis.document={querySelector:()=>null};" && node --test <temp>/t.cjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Design } from '../../resources/js/components/KitViewer';
import { keepModelFlags } from '../../resources/js/modelFlags';
import { handSavedPicture, keepPicture, madePicture, modelOf, pictureJob, pictureLook, presetPatch, pictureWanted, failPicture, shownPicture } from '../../resources/js/presetPictures';

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { if (v.length > 300_000) throw new Error('full'); store.set(k, v); }, removeItem: (k: string) => store.delete(k) };

const helmet = { garment: 'cap', main: '#112233', secondary: '#445566', accent: '#778899', pattern: 'None', logoText: 'TIGERS', backName: 'SMITH', number: '7', logoImage: null, zoneColors: { helmetModel: '#ffffff' }, marks: { top_name: { hidden: true } }, layers: [{ id: 'l1', type: 'text', part: 'top', side: 'front', x: 0, y: 0.3, text: 'HI' }] } as unknown as Design;
const chevron = { garment: 'tee', main: '#cc0000', secondary: '#ffffff', accent: '#000000', pattern: 'Chevron', patternColor: '#ffffff', logoText: 'OLD', number: '99', zones: {}, zoneColors: { trainingTee: '#ffffff', lining: '#123456' }, layers: [{ id: 'x' }] } as unknown as Partial<Design>;

test('choosing a preset: the same change as before for the 3DEEZI presets (no model flags)', () => {
    const general = { main: '#101010', secondary: '#f0f0f0', accent: '#00ffcc', pattern: 'Stripes', patternColor: '#333333', zones: { yoke: 'Diagonal' } } as unknown as Partial<Design>;
    const { layers: _l, garment: _g, logoText: _w, number: _n, backName: _b, logoImage: _o, sponsorImage: _s, marks: _m, ...style } = general;
    const before = { gradient: null, gradients: null, patternColorOwn: null, parts: null, ...style, zoneColors: keepModelFlags(helmet.zoneColors as Record<string, string>, (style.zoneColors ?? null) as Record<string, string> | null), zones: style.zones, patternImage: null, layout: null };
    assert.deepEqual(presetPatch(helmet, general), before);
});

test('a preset saved by hand on another model never brings that model along', () => {
    const patch = presetPatch(helmet, chevron);
    assert.deepEqual(patch.zoneColors, { lining: '#123456', helmetModel: '#ffffff' });
    assert.equal('garment' in patch, false);
    assert.equal(modelOf({ ...helmet, ...patch }), 'cap.helmetModel');
});

test('the card look: the open garment and its model, the usual words in their usual places, no artwork, the preset look', () => {
    const look = pictureLook(helmet, chevron);
    assert.equal(look.garment, 'cap');
    assert.equal(modelOf(look), 'cap.helmetModel');
    assert.equal(look.marks, undefined);
    assert.equal(look.logoText, '3DEEZI');
    assert.equal(look.number, '23');
    assert.deepEqual(look.layers, []);
    assert.equal(look.main, '#cc0000');
    assert.equal(look.pattern, 'Chevron');
});

test('a picture name: model | preset | look; the customer\'s own words do not make a new one, a changed preset does', () => {
    const job = pictureJob(helmet, 'my-abc', chevron);
    assert.match(job.key, /^cap\.helmetModel\|my-abc\|[0-9a-z]+$/);
    assert.equal(job.kit, false);
    assert.equal(pictureJob({ ...helmet, logoText: 'LIONS', number: '12', main: '#000000', marks: {} }, 'my-abc', chevron).key, job.key);
    assert.notEqual(pictureJob(helmet, 'my-abc', { ...chevron, main: '#00ff00' }).key, job.key);
    assert.notEqual(pictureJob({ ...helmet, garment: 'beanie', zoneColors: { beanieModel: '#ffffff' } } as Design, 'my-abc', chevron).key, job.key);
    assert.equal(pictureJob({ ...helmet, garment: 'fullkit', zoneColors: null } as Design, 'p', chevron).kit, true);
});

test('which picture a hand-saved card shows', () => {
    const saved = { design: chevron, garment: 'tee', thumbnail: 'data:image/png;base64,AAAA' };
    assert.equal(handSavedPicture(saved, 'tee.trainingTee'), 'saved');
    assert.equal(handSavedPicture(saved, 'cap.helmetModel'), 'made');
    assert.equal(handSavedPicture({ ...saved, thumbnail: null }, 'tee.trainingTee'), 'made');
    assert.equal(handSavedPicture({ ...saved, design: { ...chevron, layout: { asset: 3, name: 'x', roles: [] } } }, 'cap.helmetModel'), 'colours');
});

test('pictures are kept for next time, within a budget; one that failed is not tried again this visit', () => {
    const job = pictureJob(helmet, 'my-abc', chevron);
    assert.equal(pictureWanted(job), true);
    keepPicture(job.key, 'data:image/webp;base64,' + 'A'.repeat(1000));
    assert.equal(madePicture(job.key)?.length, 1023);
    assert.equal(pictureWanted(job), false);
    assert.ok(store.get('3deezi.presetPictures.v1')?.includes(job.key));
    for (let i = 0; i < 30; i++) keepPicture(`k${i}`, 'data:image/webp;base64,' + 'B'.repeat(20000));
    const kept = JSON.parse(store.get('3deezi.presetPictures.v1')!) as { k: string }[];
    assert.ok(kept.length < 31 && kept[0].k === 'k29', 'newest first, oldest dropped');
    const other = pictureJob(helmet, 'team-x', chevron);
    failPicture(other.key);
    assert.equal(pictureWanted(other), false);
});

test('choosing a preset keeps its card picture (the same look, whatever the order of its keys)', () => {
    const jersey = { garment: 'jersey', main: '#f5c400', secondary: '#1a1a5c', accent: '#ffffff', pattern: 'None', logoText: '3DEEZI', number: '23', zoneColors: { rugbyJersey: '#32324c' }, productName: 'Jersey' } as unknown as Design;
    const red = { ...chevron, zones: [], zoneColors: null, fabric: null, backName: 'X' } as unknown as Partial<Design>;
    const applied = { ...jersey, ...presetPatch(jersey, red) } as Design;
    assert.equal(pictureJob(applied, 'my-x', red).key, pictureJob(jersey, 'my-x', red).key);
    assert.notEqual(pictureJob({ ...applied, fit: 'tight' }, 'my-x', red).key, pictureJob(jersey, 'my-x', red).key);
});

test('while a changed look is drawn again the card keeps its last picture on this model; then only the new one is kept', () => {
    const old = pictureJob(helmet, 'my-keep', chevron), changed = pictureJob(helmet, 'my-keep', { ...chevron, main: '#0000ff' });
    keepPicture(old.key, 'data:image/webp;base64,OLD');
    assert.equal(shownPicture(changed.key), 'data:image/webp;base64,OLD');
    assert.equal(pictureWanted(changed), true);
    assert.equal(shownPicture(pictureJob(helmet, 'my-other', chevron).key), undefined);
    assert.equal(shownPicture(pictureJob({ ...helmet, garment: 'beanie', zoneColors: { beanieModel: '#ffffff' } } as Design, 'my-keep', chevron).key), undefined, 'never another model');
    keepPicture(changed.key, 'data:image/webp;base64,NEW');
    assert.equal(shownPicture(changed.key), 'data:image/webp;base64,NEW');
    assert.equal(madePicture(old.key), undefined);
});

test('pictures for everyone: each 3D model the server keeps, in its first tile\'s look (Netball first), only the missing ones, model by model', async () => {
    const { pictureBases, sharedJobs, queueShared, sharedProgress, jobWanted, jobMade, jobFailed, sharedPicture } = await import('../../resources/js/presetPictures');
    const catalog = { sports: [
        { id: 'tennis', tiles: [{ garment: 'singlet', design: { zoneColors: { trainingSinglet: '#ffffff' }, number: '7' } }, { garment: null }] },
        { id: 'netball', tiles: [{ garment: 'singlet', design: { zoneColors: { trainingSinglet: '#eeeeee' }, neck: 'v' } }, { garment: 'netball-dress' }] },
    ], garments: [{ id: 'tee' }, { id: 'netball-dress' }] };
    const bases = pictureBases(catalog, ['netball-dress', 'singlet.trainingSinglet', 'tee', 'cap.helmetModel']);
    assert.deepEqual([...bases.keys()], ['netball-dress', 'singlet.trainingSinglet', 'tee', 'cap.helmetModel']);
    assert.equal(bases.get('singlet.trainingSinglet')!.neck, 'v', 'the Netball tile first');
    assert.equal(bases.get('tee')!.garment, 'tee');
    assert.equal(bases.get('cap.helmetModel')!.garment, 'cap', 'a model with no tile: its plain garment');
    const posted: string[] = [];
    const preset = { id: 'team-abc', design: chevron, pictures: { tee: 'https://x/media/presets/saved/team-abc/tee.webp?v=1' } };
    assert.equal(sharedPicture(preset, 'tee'), preset.pictures.tee);
    assert.equal(sharedPicture({ pictures: null }, 'tee'), undefined);
    const jobs = sharedJobs(preset, bases, async (model, picture) => { if (model === 'cap.helmetModel') throw new Error('422'); posted.push(`${model}=${picture}`); });
    assert.deepEqual(jobs.map(j => j.key), ['netball-dress|team-abc|shared', 'singlet.trainingSinglet|team-abc|shared', 'cap.helmetModel|team-abc|shared']);
    assert.equal(modelOf(jobs[1].design), 'singlet.trainingSinglet');
    assert.equal(jobs[1].design.main, '#cc0000');
    queueShared(jobs); queueShared(jobs);
    assert.equal(sharedProgress().jobs.length, 3, 'queued once');
    assert.deepEqual(sharedProgress().jobs.map(j => j.key.split('|')[0]), ['cap.helmetModel', 'netball-dress', 'singlet.trainingSinglet'], 'model by model');
    await jobMade(jobs[0], 'data:image/webp;base64,AAA');
    await jobMade(jobs[2], 'data:image/webp;base64,BBB');
    jobFailed(jobs[1]);
    assert.deepEqual(posted, ['netball-dress=data:image/webp;base64,AAA']);
    assert.deepEqual({ ...sharedProgress(), jobs: 0, left: sharedProgress().left.length }, { jobs: 0, left: 0, sent: 1, failed: 2 });
    assert.equal(jobWanted(jobs[0]), false);
    queueShared(jobs);
    assert.equal(sharedProgress().jobs.length, 3, 'sent or given up this visit: not again');
    assert.equal(madePicture(jobs[0].key), undefined, 'never kept in this browser');
});
