/**
 * (FIXER40 29 Dec 2026, user: a hard refresh of the Studio opened an older Rugby jersey) keepDraft: a design the browser
 * refuses (too big, a large picture in it) is kept without its big pictures, so a reload opens this garment, never an
 * older draft left from before; when even that is refused, the older one is removed.
 * Run: npx esbuild tests/js/keepDraft.test.ts --bundle --platform=node --format=esm --outfile=<temp>/t.mjs && node --test <temp>/t.mjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

const store = new Map<string, string>();
let limit = 1e9;
(globalThis as unknown as { sessionStorage: Storage }).sessionStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { if (v.length > limit) throw new Error('QuotaExceededError'); store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
} as unknown as Storage;
(globalThis as unknown as { document: unknown }).document = { querySelector: () => null };
const { keepDraft, draftKey } = await import('../../resources/js/api');

test('a draft that fits is kept whole', () => {
    limit = 1e9; store.clear();
    assert.equal(keepDraft({ sport: 'headwear', design: { garment: 'beanie' } }), true);
    assert.equal(JSON.parse(store.get(draftKey)!).design.garment, 'beanie');
});

test('a refused draft is kept without its big pictures, never the older one', () => {
    limit = 100000; store.clear();
    store.set(draftKey, JSON.stringify({ sport: 'rugby-league', design: { garment: 'jersey' } }));
    const big = 'data:image/png;base64,' + 'A'.repeat(300000);
    assert.equal(keepDraft({ sport: 'headwear', design: { garment: 'beanie', main: '#123456', patternImage: big } }), false);
    const kept = JSON.parse(store.get(draftKey)!);
    assert.equal(kept.sport, 'headwear'); assert.equal(kept.design.garment, 'beanie'); assert.equal(kept.design.main, '#123456');
    assert.equal(kept.design.patternImage, null);
});

test('when even that is refused, the older draft is removed', () => {
    limit = 10; store.clear();
    store.set(draftKey, 'x');
    assert.equal(keepDraft({ sport: 'headwear', design: { garment: 'beanie' } }), false);
    assert.equal(store.has(draftKey), false);
});
