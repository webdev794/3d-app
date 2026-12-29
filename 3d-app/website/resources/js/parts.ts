/**
 * Task 9.134: one part of the kit with a look of its own (design.parts) and objects on that part only (layer.clip).
 * The 3D viewer paints them (viewer/src/texture.js); the app agents build against scratchpad TP1/parts.md.
 */
export const topParts = ['front', 'back', 'leftSleeve', 'rightSleeve', 'collar', 'sides', 'hem'] as const;
export const shortsParts = ['shortsFront', 'shortsBack', 'shortsSides', 'shortsHem', 'waistband'] as const;
/** The socks' printed parts besides their front and back (viewer sockprint.js): the top band, the hoops, the heel and toe. */
export const sockParts = ['sockBand', 'sockHoops', 'sockFoot'] as const;
/** The cap's printed parts besides its front and back (viewer capprint.js): the brim, under the brim, the piping, the side sweeps. */
export const capParts = ['capBrim', 'capUnder', 'capPiping', 'capSweep', 'capSweepLow'] as const;
/** The skirt's own printed part besides its front, back, side panels and hem (viewer skirtprint.js): the waistband. */
export const skirtParts = ['skirtBand'] as const;
/** The bucket hat's printed parts besides its front and back (viewer hatprint.js): its top, brim, under the brim, the bound edge. */
export const hatParts = ['hatTop', 'hatBrim', 'hatUnder', 'hatBinding'] as const;
/** The beanie's printed parts besides its front and back (viewer beanieprint.js, CP1): the cuff, the stripes, the pom-pom. */
export const beanieParts = ['beanieCuff', 'beanieStripe', 'beaniePom'] as const;
/** A ready-made model's own part (viewer partKeys 'part:innerNeck|main'): the American football jersey's inner neck, the under-shirt look inside its collar (item 227). */
// (FIXER38 24 Dec, client: "place sleeve trim here") 'cuffs', the Sleeve trim: the arm bands or sleeve cuffs of a model that has
// its own (viewer partKeys 'part:leftCuff' / 'part:rightCuff': sleeveTrimOn), a colour only; without it they look as before.
export const modelParts = ['innerNeck', 'cuffs'] as const;
export type PartKey = (typeof modelParts)[number] | (typeof topParts)[number] | (typeof shortsParts)[number] | (typeof sockParts)[number] | (typeof capParts)[number] | (typeof skirtParts)[number] | (typeof hatParts)[number] | (typeof beanieParts)[number];
export const allParts: PartKey[] = [...topParts, ...modelParts, ...shortsParts, ...sockParts, ...capParts, ...skirtParts, ...hatParts, ...beanieParts];

/** A part's own look: every field optional; a part without any follows the kit. */
export interface PartFade { from: string; to: string | null; angle: number }
export interface PartStyle {
    /** Its own colour (a plain part: the kit's pattern is not drawn on it). */
    colour?: string | null;
    /** A fade across it, over its colour; to null fades out into what is under it. Angle 0 = top to bottom. */
    fade?: PartFade | null;
    /** A pattern on this part only: a pattern name or the user's own pattern picture. */
    pattern?: string | null;
    /** That pattern's colour (else the kit's Pattern colour). */
    patternColour?: string | null;
    /** 0..1: its own pattern's opacity, or (without one) the kit's pattern's on this part. */
    patternOpacity?: number | null;
}

export const partLabels: Record<PartKey, string> = {
    front: 'Front', back: 'Back', leftSleeve: 'Left sleeve', rightSleeve: 'Right sleeve', collar: 'Collar', innerNeck: 'Inner neck', cuffs: 'Sleeve trim', sides: 'Side panels', hem: 'Hem',
    shortsFront: 'Shorts front', shortsBack: 'Shorts back', shortsSides: 'Shorts side stripes', shortsHem: 'Shorts hems', waistband: 'Waistband',
    sockBand: 'Top band', sockHoops: 'Hoops', sockFoot: 'Heel & toe',
    capBrim: 'Brim', capUnder: 'Under the brim', capPiping: 'Piping', capSweep: 'Side sweep', capSweepLow: 'Lower side sweep',
    skirtBand: 'Waistband',
    hatTop: 'Top', hatBrim: 'Brim', hatUnder: 'Under the brim', hatBinding: 'Brim edge',
    beanieCuff: 'Cuff', beanieStripe: 'Stripes', beaniePom: 'Pom-pom',
};
/** The collar and the waistband are 3D rib: a colour only. (The inner neck too: a plain piece of the model; and the sleeve trim, a model's own arm bands or cuffs.) */
export const ribPart = (key: PartKey) => key === 'collar' || key === 'waistband' || key === 'innerNeck' || key === 'cuffs';

const isHex = (v: unknown) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
/**
 * (FIXER38 24 Dec, client: "place sleeve trim here") A garment whose ready-made model has its own arm bands or sleeve cuffs
 * (viewer partKeys 'part:leftCuff' / 'part:rightCuff', main.js paintPlains): the Training / Muscle singlet's and the Women's
 * singlet's (flags trainingSinglet, womenSinglet), the Football jersey's (scJersey, also in its Full kit) and the training
 * tee's (every tee but the raglan tee, the rash guard and the women's tee: viewer recipemodels.js, its `wide` model); and
 * the Basketball singlet's armhole bands (bballSinglet: texture.js paintModelSwatches) and the netball dress's armhole
 * binding (netballdress.js); and the AFL guernsey's arm hole bands (aflGuernsey: its model's own piece 'part:cuffs|collar',
 * FIXER43 29 Dec). Not the netball bib: its armholes are one binding with its sides and hem (its Edge binding
 * colour). Their colour is the Sleeve trim, part 'cuffs' (Style, Parts). The apps keep the same list (lib/part_editing.dart
 * hasSleeveTrim).
 */
export function sleeveTrimOn(garment: string, areas?: Record<string, unknown> | null): boolean {
    const on = (flag: string) => isHex(areas?.[flag]);
    if (garment === 'singlet') return on('trainingSinglet') || on('womenSinglet') || on('bballSinglet') || on('aflGuernsey');
    if (garment === 'netball-dress') return true;
    if (garment === 'jersey' || garment === 'fullkit') return on('scJersey');
    return garment === 'tee' && !on('raglanTee') && !on('rashGuard') && !on('womenTee');
}
export const isShortsPart = (key: PartKey) => (shortsParts as readonly string[]).includes(key);

/** The parts a garment has (as the viewer finds them); `areas` (design.zoneColors) names a ready-made model with parts of its own. */
export function partsOf(garment: string, areas?: Record<string, unknown> | null): PartKey[] {
    if (areas?.afJersey && (garment === 'nfljersey' || garment === 'fullkit')) return partsOf(garment).flatMap(key => (key === 'collar' ? [key, 'innerNeck' as PartKey] : [key]));
    // (FIXER38 24 Dec) A model with its own arm bands or sleeve cuffs: their Sleeve trim after the collar.
    const parts = garmentParts(garment);
    return sleeveTrimOn(garment, areas) ? parts.flatMap(key => (key === 'collar' ? [key, 'cuffs' as PartKey] : [key])) : parts;
}
/** The garment's own parts (partsOf without a model's own). */
function garmentParts(garment: string): PartKey[] {
    const jacket = ['hoodie', 'ziphoodie', 'trackjacket', 'varsity'].includes(garment);
    const sleeveless = garment === 'singlet' || garment === 'netball-dress';
    const top = topParts.filter(key => !(jacket && key === 'collar') && !(sleeveless && (key === 'leftSleeve' || key === 'rightSleeve')));
    if (garment === 'socks') return ['front', 'back', ...sockParts];
    if (garment === 'cap' || garment === 'five-panel-cap') return ['front', 'back', ...capParts];
    if (garment === 'beanie') return ['front', 'back', ...beanieParts];
    if (garment === 'skirt') return ['front', 'back', 'sides', 'hem', ...skirtParts];
    if (garment === 'bucket-hat') return ['front', 'back', ...hatParts];
    if (garment === 'shorts') return [...shortsParts];
    if (garment === 'fullkit') return [...topParts, ...shortsParts];
    return top;
}

/** Where a new object goes on a part chosen from the list (garment metres; a tap gives its own place). */
export const partSpots: Record<PartKey, { side: 'front' | 'back'; x: number; y: number }> = {
    front: { side: 'front', x: 0, y: 0.22 }, back: { side: 'back', x: 0, y: 0.2 },
    leftSleeve: { side: 'front', x: 0.37, y: 0.6 }, rightSleeve: { side: 'front', x: -0.37, y: 0.6 },
    collar: { side: 'front', x: 0, y: 0.7 }, innerNeck: { side: 'front', x: 0, y: 0.7 }, cuffs: { side: 'front', x: 0.37, y: 0.6 }, sides: { side: 'front', x: 0.265, y: 0.3 }, hem: { side: 'front', x: 0, y: 0.07 },
    shortsFront: { side: 'front', x: -0.12, y: 0.25 }, shortsBack: { side: 'back', x: 0.12, y: 0.25 },
    shortsSides: { side: 'front', x: 0.26, y: 0.2 }, shortsHem: { side: 'front', x: -0.15, y: 0.05 }, waistband: { side: 'front', x: 0, y: 0.4 },
    sockBand: { side: 'front', x: 0, y: 0.62 }, sockHoops: { side: 'front', x: 0, y: 0.56 }, sockFoot: { side: 'front', x: 0, y: 0.03 },
    capBrim: { side: 'front', x: 0, y: 0.046 }, capUnder: { side: 'back', x: 0, y: 0.046 }, capPiping: { side: 'front', x: 0.102, y: 0.14 }, capSweep: { side: 'front', x: 0.135, y: 0.117 }, skirtBand: { side: 'front', x: 0, y: 0.32 }, capSweepLow: { side: 'front', x: 0.145, y: 0.096 },
    hatTop: { side: 'front', x: 0, y: 0.25 }, hatBrim: { side: 'front', x: 0, y: 0.03 }, hatUnder: { side: 'back', x: 0, y: 0.19 }, hatBinding: { side: 'front', x: 0, y: 0.002 },
    beanieCuff: { side: 'front', x: 0.1, y: 0.03 }, beanieStripe: { side: 'front', x: 0.1, y: 0.049 }, beaniePom: { side: 'front', x: 0, y: 0.24 },
};

/** A garment's own spot for a part, where it is elsewhere than the usual one (the skirt's side panels: viewer skirtprint.js). */
export const garmentSpots: Record<string, Partial<Record<PartKey, { side: 'front' | 'back'; x: number; y: number }>>> = {
    skirt: { sides: { side: 'front', x: 0.23, y: 0.12 } },
    'bucket-hat': { front: { side: 'front', x: 0, y: 0.11 }, back: { side: 'back', x: 0, y: 0.11 } },
    beanie: { front: { side: 'front', x: 0, y: 0.13 }, back: { side: 'back', x: 0, y: 0.13 } },
};

const HEX = /^#[0-9a-f]{6}$/i;
/** A part's look without its empty fields; null when nothing is left (the part follows the kit again). */
export function cleanPart(style: PartStyle | null | undefined): PartStyle | null {
    if (!style) return null;
    const out: PartStyle = {};
    if (style.colour && HEX.test(style.colour)) out.colour = style.colour;
    if (style.fade && HEX.test(style.fade.from)) out.fade = { from: style.fade.from, to: style.fade.to && HEX.test(style.fade.to) ? style.fade.to : null, angle: Math.round(Number(style.fade.angle) || 0) };
    if (style.pattern && style.pattern !== 'None') out.pattern = style.pattern;
    if (out.pattern && style.patternColour && HEX.test(style.patternColour)) out.patternColour = style.patternColour;
    if (typeof style.patternOpacity === 'number' && style.patternOpacity < 1) out.patternOpacity = Math.max(0, Math.round(style.patternOpacity * 100) / 100);
    return Object.keys(out).length ? out : null;
}
/** design.parts with one part's look changed (or cleared); null when no part has a look of its own. */
export function withPart(parts: Partial<Record<PartKey, PartStyle>> | null | undefined, key: PartKey, style: PartStyle | null): Partial<Record<PartKey, PartStyle>> | null {
    const next = { ...(parts ?? {}) };
    const clean = cleanPart(style);
    if (clean) next[key] = clean; else delete next[key];
    return Object.keys(next).length ? next : null;
}
/** One line for the design sheet and the kit page: "Own colour #FF0000 · fade #FFCC00 → out ↓ · Hoops 60%". */
export function partSummary(style: PartStyle): string {
    const bits: string[] = [];
    if (style.colour) bits.push(`Own colour ${style.colour.toUpperCase()}`);
    if (style.fade) bits.push(`Fade ${style.fade.from.toUpperCase()} → ${style.fade.to ? style.fade.to.toUpperCase() : 'clear'} (${style.fade.angle}°)`);
    const opacity = typeof style.patternOpacity === 'number' ? ` ${Math.round(style.patternOpacity * 100)}%` : '';
    if (style.pattern) bits.push(`Pattern ${/^(data:|\/|https?:)/.test(style.pattern) ? 'My pattern' : style.pattern}${style.patternColour ? ` ${style.patternColour.toUpperCase()}` : ''}${opacity}`);
    else if (opacity) bits.push(`Kit pattern${opacity}`);
    return bits.join(' · ');
}
/**
 * The colours the parts add to the kit (their own colours, fades and pattern colours), each once, lower case: the
 * Mockup's true colours after the kit's three (the app's partColours, part_editing.dart).
 */
export function partColours(parts: Partial<Record<PartKey, PartStyle>> | null | undefined): string[] {
    const out: string[] = [];
    for (const key of allParts) {
        const s = parts?.[key];
        if (!s) continue;
        for (const hex of [s.colour, s.fade?.from, s.fade?.to, s.patternColour]) {
            if (hex && HEX.test(hex) && !out.includes(hex.toLowerCase())) out.push(hex.toLowerCase());
        }
    }
    return out;
}
