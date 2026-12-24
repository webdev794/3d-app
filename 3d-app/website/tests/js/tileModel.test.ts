/**
 * (FIXER38 23 Dec 2026, coordinator: nothing a customer saved may change.) A design opened in the Studio goes on its sport's
 * tile (resources/js/modelFlags.ts tileOfDesign) and takes that tile's model (withTileModel). A design whose tile is gone (the
 * School Leavers' "Leavers polo" came off the page; the Darts shirt was renamed) keeps the model it was saved on.
 * Run: npx esbuild tests/js/tileModel.test.ts --bundle --platform=node --outfile=<temp>/t.cjs
 *        --banner:js="globalThis.document={querySelector:()=>null};" && node --test <temp>/t.cjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keepModelFlags, presetPictureKey, tileOfDesign, withTileModel } from '../../resources/js/modelFlags';
import type { Design } from '../../resources/js/components/KitViewer';

// The tiles as config/catalog.php gives them (only what tileOfDesign reads: name, garment, fit, the look's zoneColors).
const tile = (name: string, garment: string, zoneColors: Record<string, string>, fit = 'exact') => ({ name, garment, fit, design: { zoneColors } });
const leavers = [
    tile('Zip-up leavers jersey', 'polo', { lsPoloZip: '#ffffff', collar: '#ffffff', rib: '#14213d' }),
    tile('Button-up leavers jersey', 'polo', { placketButtons: '#ffffff', longsleevePolo: '#ffffff', collar: '#ffffff', rib: '#14213d' }),
    tile('Short-sleeve leavers jersey', 'jersey', { scJersey: '#27282a' }, 'nearest'),
];
const darts = [
    tile('Polo shirt with buttons', 'polo', { quarterZip: '#c9ccd1', collarPiping: '#16b4f0' }),
    tile('Polo shirt with zip', 'polo', { quarterZip: '#c9ccd1', collarPiping: '#16b4f0', poloZip: '#27282a' }),
    tile('Long-sleeve polo', 'polo', { longsleevePolo: '#ffffff', collar: '#ffffff', rib: '#14213d' }),
];
const football = [
    tile('Football jersey', 'jersey', { scJersey: '#27282a' }),
    tile("Women's football jersey", 'jersey', { womenFootballJersey: '#ffffff' }),
];
type Saved = { garment: string; productName?: string | null; zoneColors?: Record<string, string> | null };
const opened = (tiles: ReturnType<typeof tile>[], saved: Saved) => {
    const d = saved as unknown as Pick<Design, 'garment' | 'zoneColors' | 'neck'>;
    return withTileModel(d, tileOfDesign(tiles, saved)) === d;
};

test('an old Leavers polo (its tile came off the page) stays the short-sleeve polo it was saved as', () => {
    const saved = { garment: 'polo', productName: 'Leavers polo', zoneColors: { collar: '#ffffff' } };
    assert.equal(tileOfDesign(leavers, saved), undefined);
    assert.ok(opened(leavers, saved), 'nothing changes when it opens');
    assert.ok(opened(leavers, { garment: 'polo', productName: 'Leavers polo', zoneColors: null }));
});

test('an old Darts shirt keeps its button polo, never the zip one', () => {
    const saved = { garment: 'polo', productName: 'Darts shirt', zoneColors: { quarterZip: '#c9ccd1', collarPiping: '#16b4f0' } };
    assert.equal(tileOfDesign(darts, saved)?.name, 'Polo shirt with buttons');
    assert.ok(opened(darts, saved), 'no zip added');
});

test('an old Leavers jersey goes on the renamed tile of its own model', () => {
    assert.equal(tileOfDesign(leavers, { garment: 'jersey', productName: 'Leavers jersey', zoneColors: { scJersey: '#27282a' } })?.name, 'Short-sleeve leavers jersey');
});

test('a design whose tile is gone keeps a model no tile has', () => {
    const saved = { garment: 'polo', productName: 'Pool polo', zoneColors: { poloZip: '#27282a' } };
    assert.equal(tileOfDesign(leavers, saved), undefined);
    assert.ok(opened(leavers, saved));
});

test('a tile chosen by name still wins (its model)', () => {
    const saved = { garment: 'polo', productName: 'Button-up leavers jersey', zoneColors: { lsPoloZip: '#ffffff' } };
    assert.equal(tileOfDesign(leavers, saved)?.name, 'Button-up leavers jersey');
    const d = withTileModel(saved as unknown as Pick<Design, 'garment' | 'zoneColors' | 'neck'>, tileOfDesign(leavers, saved));
    assert.deepEqual(d.zoneColors, { longsleevePolo: '#ffffff', placketButtons: '#ffffff' });
});

test('a design with no tile name, or on a made shape, still goes on the sport\'s own tile (FIXER30)', () => {
    assert.equal(tileOfDesign(football, { garment: 'jersey', productName: '', zoneColors: { cuffStripe: '#e2bf3a' } })?.name, 'Football jersey');
    assert.equal(tileOfDesign(leavers, { garment: 'jersey', zoneColors: null })?.name, 'Short-sleeve leavers jersey');
    assert.equal(tileOfDesign(football, { garment: 'jersey', productName: 'Club jersey', zoneColors: null })?.name, 'Football jersey');
});

test('the Button-up leavers jersey keeps its own buttons; another long-sleeve polo has none (FIXER38 24 Dec)', () => {
    const own = leavers[1].design.zoneColors;
    // a preset keeps them, as a model; the preset pictures are the long-sleeve polo's
    assert.equal(keepModelFlags(own, { collar: '#000000' })?.placketButtons, '#ffffff');
    assert.equal(presetPictureKey('polo', own), 'polo.longsleevePolo');
    type D = Pick<Design, 'garment' | 'zoneColors' | 'neck'>;
    // a design saved before the buttons gets them on its tile; on another long-sleeve polo tile they go
    const old = { garment: 'polo', productName: 'Button-up leavers jersey', zoneColors: { longsleevePolo: '#ffffff' } };
    assert.equal((withTileModel(old as unknown as D, tileOfDesign(leavers, old)).zoneColors as Record<string, string>).placketButtons, '#ffffff');
    const moved = { garment: 'polo', productName: 'Long-sleeve polo', zoneColors: { longsleevePolo: '#ffffff', placketButtons: '#ffffff' } };
    assert.deepEqual(withTileModel(moved as unknown as D, tileOfDesign(darts, moved)).zoneColors, { longsleevePolo: '#ffffff' });
});
