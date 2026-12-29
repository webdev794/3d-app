/**
 * (FIXER38 24 Dec 2026, client: "place sleeve trim here, then will be easy") The Sleeve trim: a garment whose 3D model has its
 * own arm bands or sleeve cuffs has the part 'cuffs' (Studio › Style › Sleeve trim, Parts › Sleeve trim), a colour only.
 * Run: npx esbuild tests/js/sleeveTrim.test.ts --bundle --platform=node --outfile=<temp>/t.cjs && node --test <temp>/t.cjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allParts, partColours, partLabels, partsOf, ribPart, sleeveTrimOn, withPart } from '../../resources/js/parts';

test('a model with its own arm bands or sleeve cuffs has the Sleeve trim, after the collar', () => {
    assert.deepEqual(partsOf('singlet', { trainingSinglet: '#ffffff' }), ['front', 'back', 'collar', 'cuffs', 'sides', 'hem']);
    const yes: [string, Record<string, string>][] = [['singlet', { womenSinglet: '#1e2a44' }], ['jersey', { scJersey: '#27282a' }], ['fullkit', { scJersey: '#27282a' }], ['tee', {}], ['tee', { trainingTee: '#f2e52a' }], ['singlet', { bballSinglet: '#42444c' }], ['singlet', { aflGuernsey: '#3e71aa' }], ['singlet', { flow: '#2a78c8', bballSinglet: '#27282a' }], ['netball-dress', {}], ['netball-dress', { binding: '#2295dc' }]];
    for (const [garment, areas] of yes) assert.ok(partsOf(garment, areas).includes('cuffs') && sleeveTrimOn(garment, areas), `${garment} ${JSON.stringify(areas)}`);
    const no: [string, Record<string, string>][] = [['singlet', {}], ['singlet', { netballBib: '#ffffff' }], ['singlet', { flow: '#2a78c8', netballBib: '#ffffff' }], ['singlet', { sportsBra: '#ffffff' }], ['jersey', {}], ['jersey', { rugbyJersey: '#ffffff' }], ['fullkit', {}], ['tee', { womenTee: '#ffffff' }], ['tee', { raglanTee: '#ffffff' }], ['tee', { rashGuard: '#ffffff' }], ['polo', {}], ['pocketpolo', {}], ['nfljersey', { afJersey: '#ffffff' }], ['shorts', {}]];
    for (const [garment, areas] of no) assert.ok(!partsOf(garment, areas).includes('cuffs') && !sleeveTrimOn(garment, areas), `${garment} ${JSON.stringify(areas)}`);
});

test('the Sleeve trim takes a colour only and is listed with the parts', () => {
    assert.equal(partLabels.cuffs, 'Sleeve trim');
    assert.ok(ribPart('cuffs'));
    assert.ok(allParts.includes('cuffs'));
    const parts = withPart({ collar: { colour: '#16b4f0' } }, 'cuffs', { colour: '#ff0000' });
    assert.deepEqual(parts, { collar: { colour: '#16b4f0' }, cuffs: { colour: '#ff0000' } });
    assert.deepEqual(partColours(parts), ['#16b4f0', '#ff0000']);
    assert.equal(withPart(parts, 'cuffs', null)?.cuffs, undefined);
});
