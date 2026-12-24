/**
 * (23 Dec 2026, the user: "A red Primary must turn the body red".) A design saved while its tile's look fixed the body
 * colour changes once to the new way when opened (resources/js/modelFlags.ts withPrimaryBody, the Studio).
 * Run: npx esbuild tests/js/primaryBody.test.ts --bundle --platform=node --outfile=<temp>/t.cjs
 *        --banner:js="globalThis.document={querySelector:()=>null};" && node --test <temp>/t.cjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withPrimaryBody } from '../../resources/js/modelFlags';
import type { Design } from '../../resources/js/components/KitViewer';

type D = Pick<Design, 'garment' | 'main' | 'zoneColors'>;
const design = (garment: string, main: string, zoneColors: Record<string, string>) => ({ garment, main, zoneColors } as D);
// The tiles as config/catalog.php gives them now: the Primary is the old body colour, no fixed body.
const waterproof = { garment: 'trackjacket', design: { main: '#24272b', zoneColors: { waterproofJacket: '#ffffff', shoulder: '#24272b', zip: '#16b4f0' } } };
const trackJacket = { garment: 'trackjacket', design: { main: '#1d2123', zoneColors: { tjModel: '#ffffff', side: '#16b4f0' } } };
// The varsity jackets keep their look (their Primary already colours the body): a saved body there stays.
const varsity = { garment: 'varsity', design: { main: '#27282a', zoneColors: { body: '#1d1d1e', sleeves: '#d9a704' } } };
const dress = { garment: 'netball-dress', design: { main: '#30508a', zoneColors: { side: '#ffffff' } } };
const tennisDress = { garment: 'netball-dress', design: { main: '#27282a', zoneColors: {} } };

test('a saved Waterproof Jacket with the old fixed body: the Primary takes the body colour, the fixed body goes', () => {
    const saved = design('trackjacket', '#27282a', { waterproofJacket: '#ffffff', body: '#24272b', shoulder: '#24272b', zip: '#16b4f0' });
    const out = withPrimaryBody(saved, waterproof);
    assert.equal(out.main, '#24272b');
    assert.deepEqual(out.zoneColors, { waterproofJacket: '#ffffff', shoulder: '#24272b', zip: '#16b4f0' });
    assert.equal(withPrimaryBody(out, waterproof), out, 'nothing more to change');
});

test('a Primary the customer chose while the body was fixed stays, and so does the body (24 Dec, -762 tester)', () => {
    const saved = design('trackjacket', '#c00000', { tjModel: '#ffffff', body: '#1D2123', side: '#16b4f0' });
    assert.equal(withPrimaryBody(saved, trackJacket), saved);
    const dressRed = design('netball-dress', '#c00000', { body: '#30508a' });
    assert.equal(withPrimaryBody(dressRed, dress), dressRed);
});

test('a Primary already equal to the old body colour: the fixed body goes (same look)', () => {
    const saved = design('trackjacket', '#1d2123', { tjModel: '#ffffff', body: '#1d2123', side: '#16b4f0' });
    const out = withPrimaryBody(saved, trackJacket);
    assert.equal(out.main, '#1d2123');
    assert.equal(out.zoneColors?.body, undefined);
});

test('a Primary gradient keeps the fixed body (the gradient would cover the body)', () => {
    const saved = { ...design('trackjacket', '#27282a', { waterproofJacket: '#ffffff', body: '#24272b' }), gradient: { from: '#ff0000', to: '#0000ff', angle: 90 } };
    assert.equal(withPrimaryBody(saved, waterproof), saved);
});

test('a body the customer chose stays', () => {
    const saved = design('trackjacket', '#27282a', { waterproofJacket: '#ffffff', body: '#ff0000' });
    assert.equal(withPrimaryBody(saved, waterproof), saved);
});

test('the Netball dress too; the varsity jackets are left alone', () => {
    const saved = design('varsity', '#27282a', { body: '#1d1d1e', sleeves: '#d9a704' });
    assert.equal(withPrimaryBody(saved, varsity), saved);
    const d = withPrimaryBody(design('netball-dress', '#30508a', { body: '#30508a' }), dress);
    assert.equal(d.main, '#30508a');
    assert.equal(d.zoneColors, null);
});

test('a tile that still fixes the body, another tile of the garment and another garment are left alone', () => {
    const womens = { garment: 'trackjacket', design: { main: '#459a8f', zoneColors: { womenWindbreaker: '#ffffff', body: '#459a8f' } } };
    const saved = design('trackjacket', '#27282a', { womenWindbreaker: '#ffffff', body: '#459a8f' });
    assert.equal(withPrimaryBody(saved, womens), saved);
    const onTennis = design('netball-dress', '#27282a', { body: '#30508a' });
    assert.equal(withPrimaryBody(onTennis, tennisDress), onTennis);
    const otherGarment = design('jersey', '#27282a', { body: '#24272b' });
    assert.equal(withPrimaryBody(otherGarment, waterproof), otherGarment);
    const noTile = design('trackjacket', '#27282a', { body: '#24272b' });
    assert.equal(withPrimaryBody(noTile, undefined), noTile);
});

test('a tile with the same garment but another model keeps a saved body', () => {
    // A Basketball Tracksuit (tsJacket, Primary #27282a, never a fixed body): a body of #1d2123 there was chosen.
    const basketball = { garment: 'trackjacket', design: { main: '#27282a', zoneColors: { tsJacket: '#ffffff', tsPants: '#ffffff' } } };
    const saved = design('trackjacket', '#27282a', { tsJacket: '#ffffff', tsPants: '#ffffff', body: '#1d2123' });
    assert.equal(withPrimaryBody(saved, basketball), saved);
});
