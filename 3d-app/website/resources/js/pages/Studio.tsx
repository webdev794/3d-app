import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Box, Camera, Check, ChevronRight, Component, Package, Download, Expand, Grid2X2, Pencil,Hash, ImagePlus, Layers, LoaderCircle, Maximize, MoreVertical, Palette, Plus, Redo2, RotateCcw, Save, SendHorizontal, Shirt, SlidersHorizontal, Sparkles, Type, Undo2, WandSparkles, X, PenTool, FileText, ZoomIn, ZoomOut, Copy, Move, Video } from 'lucide-react';
import { api, fetchFile, media, saveBlob, type Catalog, type Project, type User } from '../api';
import { OrderKitDialog } from './Orders';
import { paymentPath } from '../components/OrderReviewApprove';
import { designSheetPdf } from '../designSheet';
import { type Design, type View, type Zone, type ArtworkLayer } from '../types';
import PartsPanel, { type PartSpot } from '../components/PartsPanel';
import { isShortsPart, partColours, partLabels, partsOf, ribPart, withPart, type PartKey } from '../parts';
import KitViewer, { type ColourPick, type KitViewerHandle, type PartPick, type HoodieArea, isHoodie, isVarsity, varsityAreas, varsityColour, varsityMaterials, varsityMaterialOf, isTrack, trackAreasOf, trackColour, trackAreaLabel, isBballShorts, bballAreas, bballColour, isBballSinglet, bballSingletAreas, isNetballBib, bibAreas, isNetballDress, dressAreas, dressColour, fabricTypes, fabricNotes, fabricOf } from '../components/KitViewer';
import ColorWheel from '../components/ColorWheel';
import { comingSoon, garmentArt, garmentLook, productName, sportGarmentTiles, sportLabel, tileMarks } from './Create';
import { customName } from '../customChoice';
import type { GarmentTile } from '../api';
import type { Draft } from '../App';
import { isPatternPicture, modeOf, preparePattern } from '../components/OwnPatterns';
import { PatternsFloat, type PatternDrop } from '../components/PatternsFloat';
import { kitFrontLayer, wantsPictureOnKit } from '../accessoryArt';
import { ArtworkPanel, PresetPanel, checkDrawing, checkPrintLayout, designSignature, drawingGarment, ownPatch, patternNames, readAsset, readImage, type ArtworkDrop, type OwnDesign, type ShelvedLayouts } from '../components/StudioArtwork';
import { defaultDesign } from '../types';
import { onAssist } from '../assistBridge';
import { EditImageButton } from '../components/ImageEditor';
import { PlayerShotButton, kitColours } from '../components/PlayerShot';
import ProductMockupDialog from '../components/ProductMockupDialog';
import GradientFlyout, { gradientOf, gradientPatch, makeGradient, stopsOf, cssGradient, type GradientSlot } from '../components/GradientFlyout';
import type { Gradient } from '../components/KitViewer';
import { WordLook } from '../components/WordLook';
import { StylePanel, NeckDetail, StyleIcon } from '../components/StylePanel';
import { presetPictureKey, tileOfDesign, withPrimaryBody, withTileModel } from '../modelFlags';
import '../../css/studio-tools.css';

type Tool = 'ai' | 'garment' | 'style' | 'colours' | 'parts' | 'patterns' | 'logos' | 'text' | 'numbers' | 'presets';
type Message = { from: 'you' | '3deezi'; text: string };
const tools = [{ id: 'ai', label: 'AI', icon: Sparkles }, { id: 'garment', label: 'Garment', icon: Shirt }, { id: 'style', label: 'Style', icon: StyleIcon }, { id: 'colours', label: 'Colours', icon: Palette }, { id: 'parts', label: 'Parts', icon: Component }, { id: 'patterns', label: 'Patterns', icon: Grid2X2 }, { id: 'logos', label: 'Artwork', icon: ImagePlus }, { id: 'text', label: 'Text', icon: Type }, { id: 'numbers', label: 'Numbers', icon: Hash }, { id: 'presets', label: 'Presets', icon: Layers }] as const;
/** A colour (#hex, rgb() or a name such as "dark blue") as #rrggbb, or null. */
function cssColour(text: string) {
  const g = document.createElement('canvas').getContext('2d')!;
  for (const tryName of [text.trim(), text.trim().replace(/[\s-]+/g, '')]) {
    g.fillStyle = '#010203'; g.fillStyle = tryName; const a = g.fillStyle;
    g.fillStyle = '#040506'; g.fillStyle = tryName;
    if (a === g.fillStyle) return a;
  }
  return null;
}
/** The design keys a design picture or print layout hides (Studio uncover). */
const isHex = (v?: string | null): v is string => !!v && /^#[0-9a-f]{6}$/i.test(v);
const mixHex = (a: string, b: string, t: number) => `#${[1, 3, 5].map(i => { const x = parseInt(a.slice(i, i + 2), 16), y = parseInt(b.slice(i, i + 2), 16); return Math.round(x + (y - x) * t).toString(16).padStart(2, '0'); }).join('')}`;
/**
 * The colour the 3D kit really paints the pattern in (viewer texture.js), for the PATTERN tab: the user's own Pattern
 * colour; else (as before) a mix of the Primary and Secondary for the whole-garment pattern, the Secondary when only
 * areas have patterns, the Pattern colour for an uploaded pattern in Kit colours.
 */
export function patternInkOf(d: Design): string {
  if (d.patternColorOwn && isHex(d.patternColor)) return d.patternColor;
  if (d.patternImage) return isHex(d.patternColor) ? d.patternColor : d.secondary;
  const whole = !!d.pattern && d.pattern !== 'Solid' && d.pattern !== 'None';
  if (!whole && Object.values(d.zones ?? {}).some(z => z && z !== 'None')) return d.secondary;
  return isHex(d.main) && isHex(d.secondary) ? mixHex(d.main, d.secondary, 0.35) : d.patternColor || d.secondary;
}
const lookKeys = ['main', 'secondary', 'accent', 'pattern', 'patternColor', 'patternImage', 'patternBody', 'patternScale', 'gradient', 'gradients', 'zones', 'parts'] as const;
/**
 * A design picture (AI design, My design picture) is the whole look of the garment, so the kit's fixed wordmark, crest,
 * sponsor, name and number are not drawn on it. One the customer sets or changes is shown on top of the picture
 * (layout.marks) and stays editable; emptied, it comes off again.
 */
const pictureMarks = { logoText: 'top_wordmark', backName: 'top_name', number: 'top_number', logoImage: 'top_crest', sponsorImage: 'top_sponsor' } as const;
function overPicture(patch: Partial<Design>, design: Design): Partial<Design> {
  const on = design.layout;
  if (!on || on.kind !== 'drawing' || 'layout' in patch) return patch;
  const shown = new Set<string>(on.marks ?? []);
  for (const [field, key] of Object.entries(pictureMarks)) if (field in patch) { if (patch[field as keyof typeof pictureMarks]) shown.add(key); else shown.delete(key); }
  const places = patch.marks as Record<string, unknown> | undefined, before = (design.marks ?? {}) as Record<string, unknown>;
  if (places) for (const key of Object.values(pictureMarks)) if (places[key] && JSON.stringify(places[key]) !== JSON.stringify(before[key])) shown.add(key);
  const next = [...shown].sort();
  if (next.join() === [...(on.marks ?? [])].sort().join()) return patch;
  return { ...patch, layout: { ...on, marks: next } };
}
/** How far a design picture can be moved on the garment (a share of the side's size). */
const MOVE_LIMIT = 0.4;
/** A hoodie's own colour areas in the Colours panel (the zip only on the zip hoodie). */
const hoodieAreas: { key: HoodieArea; label: string }[] = [{ key: 'hood', label: 'Hood' }, { key: 'lining', label: 'Hood lining' }, { key: 'rib', label: 'Cuffs & waistband' }, { key: 'pocket', label: 'Pocket' }, { key: 'zip', label: 'Zip' }, { key: 'stripe', label: 'Sleeve stripe' }];
const colourSlots = [{ key: 'main', label: 'Primary' }, { key: 'secondary', label: 'Secondary' }, { key: 'accent', label: 'Accent' }, { key: 'patternColor', label: 'Pattern' }] as const;
const palettes = [['#0b1016', '#00c2cc', '#36e3ee'], ['#08233e', '#efb84a', '#ffffff'], ['#f2f4f6', '#0076cd', '#0b1830'], ['#261133', '#ad47da', '#fb92d3'], ['#0c2824', '#31c29a', '#ffffff'], ['#240c12', '#ec3e5b', '#f9e6d4']];
const suggestions = ['Make it red and gold', 'Add bold chevrons', 'Darker body, brighter trims', 'Number 7 for SMITH', 'Give it a tribal shoulder print'];
/**
 * Patterns › Apply to area: only the areas the garment has, as the 3D viewer paints them (viewer zones.js). Shorts
 * have no shoulders or sleeves and a singlet no sleeves (a pattern there painted nothing); the full kit's jersey has both.
 */
// (RUGBYV 2026-11-20: a track jacket on its 3D model (flags tjModel, tsJacket) has its stand-up collar only: no hood choice.)
const trackModelOn = (d: { zoneColors?: object | null }) => ['tjModel', 'tsJacket', 'windbreakerJacket', 'pufferVest', 'womenWindbreaker'].some((f) => /^#[0-9a-f]{6}$/i.test((d.zoneColors as Record<string, string | undefined> | null | undefined)?.[f] ?? ''));
function patternAreas(garment: string, trackStyle?: string | null): { key: Zone; label: string }[] {
  // The socks, the cap and the bucket hat: the viewer paints a pattern on the whole garment only (zones.js: one area).
  if (garment === 'socks' || garment === 'cap' || garment === 'five-panel-cap' || garment === 'beanie' || garment === 'bucket-hat') return [{ key: 'body', label: 'Body' }];
  const shorts = garment === 'shorts', skirt = garment === 'skirt';
  return [
    { key: 'body', label: shorts || skirt ? 'Body' : 'Chest & body' },
    ...(shorts || skirt ? [] : [{ key: 'yoke' as const, label: 'Shoulders' }]),
    ...(shorts || skirt || garment === 'singlet' || garment === 'netball-dress' ? [] : [{ key: 'sleeves' as const, label: 'Sleeves' }]),
    { key: 'sides', label: 'Side panels' },
    { key: 'hem', label: shorts ? 'Leg hems' : 'Hem' },
    ...(garment === 'pocketpolo' ? [{ key: 'pocket' as const, label: 'Chest pocket' }] : []),
    ...(isHoodie(garment) ? [{ key: 'pocket' as const, label: 'Kangaroo pocket' }, { key: 'hood' as const, label: 'Hood' }] : []),
    ...(isTrack(garment) ? [{ key: 'hood' as const, label: trackStyle === 'hood' ? 'Hood' : 'Collar' }] : []),
  ];
}

export default function Studio({ draft, onChange, catalog, requireAuth, onNotice, user, initialBoard = false }: { draft: Draft; onChange: (draft: Draft) => void; catalog: Catalog | null; requireAuth: (action?: () => void) => void; onNotice: (text: string) => void; user: User | null; initialBoard?: boolean }) {
  // Phones open with no tool panel, so the 3D kit fills the screen (client 2026-10-23, 172.jpg); a tool opens its panel below it.
  const [tool, setTool] = useState<Tool | null>(initialBoard ? 'logos' : (window.matchMedia?.('(max-width: 600px)').matches ? null : 'colours'));
  const [board, setBoard] = useState(initialBoard);
  // A factory print layout on the kit (ArtworkPanel); kept in the 3D viewer for this visit.
  // The 3D viewer's own screen (print layout check) is open: the stage's chips and buttons step aside.
  const [viewerModal, setViewerModal] = useState(false);
  // A design picture on its way onto the 3D model (from the AI designer or Artwork to 3D): the 3D view stays covered by a
  // loading sign until its check screen opens, and after "Put on" until the kit is painted with it (client 8 Dec, phones:
  // no default kit and no in-between kit before the result). `settling` = the saved picture being waited for.
  const [settling, setSettling] = useState<number | null>(null);
  useEffect(() => { if (settling == null) return undefined; const t = setTimeout(() => setSettling(null), 45000); return () => clearTimeout(t); }, [settling]);
  const [selectedLayer, setSelectedLayer] = useState<string | null>(null);
  const [dragging, setDragging] = useState<ArtworkDrop | null>(null);
  // A pattern held from the floating Patterns panel (client 607): the 3D frame is shielded so the pointer stays here.
  const [patternDrag, setPatternDrag] = useState(false);
  const [zone, setZone] = useState<Zone | 'all'>('all');
  // The areas the 3D kit can show (PATTERNDND, client 607: a model split into pieces shows an area on its matching parts only).
  const [viewerAreas, setViewerAreas] = useState<Zone[] | null>(null);
  // The garment's own areas; after a garment change an area it doesn't have falls back to the whole garment.
  const areas = patternAreas(draft.design.garment, draft.design.trackStyle).filter(a => !viewerAreas || viewerAreas.includes(a.key));
  const area = zone !== 'all' && areas.some(a => a.key === zone) ? zone : 'all';
  useEffect(() => { if (area !== zone) setZone(area); }, [area, zone]);
  const [slot, setSlot] = useState<(typeof colourSlots)[number]['key']>('main');
  // Tap the kit to pick a colour (Colours panel): the area row it picked lights up for a moment; the tip shows until the first tap.
  const [pickedArea, setPickedArea] = useState<string | null>(null);
  const [tapTip, setTapTip] = useState(() => { try { return localStorage.getItem('3deezi.tapColourTip') !== 'seen'; } catch { return true; } });
  const pickTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // An uploaded pattern in Full colour keeps its own colours: the Pattern tab says how to recolour it.
  const [fullColourPattern, setFullColourPattern] = useState(false);
  useEffect(() => {
    let live = true;
    const pictures = [draft.design.patternImage, ...Object.values(draft.design.zones ?? {})].filter(isPatternPicture);
    if (!pictures.length) { setFullColourPattern(false); return; }
    void Promise.all(pictures.map(src => modeOf(src).catch(() => 'kit' as const))).then(modes => { if (live) setFullColourPattern(modes.includes('full')); });
    return () => { live = false; };
  }, [draft.design.patternImage, draft.design.zones]);
  // Parts (task 9.134): the part chosen in the Parts panel (a tap on the kit or its list), where it was tapped, and the
  // part a tap in the Colours panel was on (its "Edit on its own" link).
  const [partSel, setPartSel] = useState<PartKey | null>(null);
  const [partSpot, setPartSpot] = useState<PartSpot | null>(null);
  const [colourPart, setColourPart] = useState<PartKey | null>(null);
  const openPart = (key: PartKey, flash = true) => { setPartSel(key); setPartSpot(null); setTool('parts'); setGradientOpen(false); if (flash) viewer.current?.glowPart({ part: isShortsPart(key) ? 'shorts' : 'top', key }); };
  // What you tap is what you change (task 9.137): a tap on the pattern changes the pattern.
  const [partFocus, setPartFocus] = useState<{ section: 'pattern'; at: number } | null>(null);
  const onPartPick = (picked: PartPick) => {
    const onPattern = picked.slot === 'pattern' || picked.slot === 'pattern-image';
    if (onPattern && tool !== 'parts') {
      // No panel open: Colours on the PATTERN tab.
      setTool('colours'); setSlot('patternColor'); setGradientOpen(false); setColourPart(null);
      if (picked.slot === 'pattern-image') onNotice('Switch to Kit colours to recolour this pattern.');
      return;
    }
    if (!picked.partKey) { onNotice('That piece takes its colours in Colours (its own areas).'); return; }
    setPartSel(picked.partKey);
    setPartSpot(picked.side && typeof picked.x === 'number' && typeof picked.y === 'number' ? { key: picked.partKey, side: picked.side, x: picked.x, y: picked.y } : null);
    setTool('parts');
    // Parts open: the tapped part, on its PATTERN section when the tap was on the pattern.
    setPartFocus(onPattern ? { section: 'pattern', at: Date.now() } : null);
  };
  /** Every part a kit colour covers (task 9.137), to light them all: changing that colour changes all of them. */
  function coveredParts(slot: 'main' | 'secondary' | 'accent' | 'patternColor'): PartKey[] {
    const d = latest.current.design, own = d.parts ?? {};
    return partsOf(d.garment, d.zoneColors).filter(key => {
      const style = own[key];
      if (slot === 'patternColor') return !style?.colour && !style?.pattern && style?.patternOpacity !== 0 && !ribPart(key);
      if (style?.colour) return false;
      const trim = key === 'sides' || key === 'shortsSides' || key === 'collar' || key === 'waistband' || key === 'cuffs';
      return slot === 'secondary' ? trim : slot === 'main' ? !trim : false;
    });
  }
  const onColourPick = (picked: ColourPick) => {
    setColourPart(picked.slot === 'pattern' || picked.slot === 'pattern-image' ? null : picked.partKey ?? null);
    if (tapTip) { setTapTip(false); try { localStorage.setItem('3deezi.tapColourTip', 'seen'); } catch { /* private window */ } }
    if (picked.slot === 'pattern-image') { onNotice('Switch to Kit colours to recolour this pattern.'); setSlot('patternColor'); return; }
    const slotNow = picked.slot === 'pattern' ? 'patternColor' : picked.slot;
    setSlot(slotNow);
    // Light up every part this colour covers (both sleeves, the body...), so it is clear what will change.
    const covered = coveredParts(slotNow);
    if (covered.length > 1 && slotNow !== 'patternColor') viewer.current?.glowPart({ keys: covered });
    setGradientOpen(false);
    setPickedArea(picked.area);
    clearTimeout(pickTimer.current);
    pickTimer.current = setTimeout(() => setPickedArea(null), 1600);
    if (picked.area) requestAnimationFrame(() => colourPanel.current?.querySelector(`[data-area="${picked.area}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  };
  // GRADIENT PRESETS, the flyout beside the Colours panel.
  const [gradientOpen, setGradientOpen] = useState(false);
  const colourPanel = useRef<HTMLElement>(null);
  /** The side panel that was open when Patterns opened (client 607): kept beside the kit while Patterns floats. */
  const keptPanel = useRef<Tool | null>(null);
  const [, setKeptTick] = useState(0);
  const gradientButton = useRef<HTMLButtonElement>(null);
  const [view, setView] = useState<View>('front');
  const [rotating, setRotating] = useState(false);
  const [ready, setReady] = useState(false);
  const [past, setPast] = useState<Design[]>([]);
  const [future, setFuture] = useState<Design[]>([]);
  const [modal, setModal] = useState<'save' | 'export' | 'showcase' | null>(null);
  const [menu, setMenu] = useState(false);
  const [ordering, setOrdering] = useState(false);
  const [scene, setScene] = useState(catalog?.showcase_scenes?.[0] || 'Stadium tunnel');
  const [showcaseBack, setShowcaseBack] = useState(false);
  const [showcases, setShowcases] = useState<string[]>([]);
  const [selectedShowcase, setSelectedShowcase] = useState(0);
  const [mockupOpen, setMockupOpen] = useState(false);
  const [patternBusy, setPatternBusy] = useState(false);
  const [motif, setMotif] = useState('');
  const [ask, setAsk] = useState('');
  const [askImage, setAskImage] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [chat, setChat] = useState<Message[]>([]);
  const latest = useRef(draft);
  latest.current = draft;
  // A design opened on a tile with its own 3D model always shows that model (client 2026-11-17, 571.png): the tile's
  // model flags win over a saved design's (a draft, project, preset or YOUR DESIGN made before or on another tile).
  // (FIXER30 21 Dec: also a design with no tile name, as an older saved project: its sport's own tile of that garment, modelFlags.ts tileOfDesign.)
  const tileNow = tileOfDesign(catalog?.sports.find(s => s.id === draft.sport)?.tiles, draft.design);
  // (23 Dec, the user) A design saved while its tile's look fixed the body colour: once per opened design and tile, the
  // Primary takes that body colour and drives the body from then on (modelFlags.ts withPrimaryBody).
  const bodyChecked = useRef('');
  useEffect(() => {
    const current = latest.current, opened = `${current.id ?? ''}|${current.sport}|${tileNow?.name ?? ''}`;
    let design = withTileModel(current.design, tileNow);
    if (tileNow && bodyChecked.current !== opened) { bodyChecked.current = opened; design = withPrimaryBody(design, tileNow); }
    if (design !== current.design) onChange({ ...current, design });
  }, [tileNow, draft.design]); // eslint-disable-line react-hooks/exhaustive-deps
  const liveBase = useRef<Design | null>(null);
  const aiEnabled = !!catalog?.provider.is_ai;
  // Phones: the Ask bar's input is narrow, so its hint is short (not cut off).
  const narrow = window.matchMedia?.('(max-width: 600px)').matches ?? false;
  const navigate = useNavigate();
  useEffect(() => { setBoard(initialBoard); if (initialBoard) setTool('logos'); }, [initialBoard]);
  function openBoard(on: boolean) { setBoard(on); if (on) setTool('logos'); setRotating(false); }
  // 3DEEZI ASSIST can turn the kit, open a tool panel, switch the garment or the 2D panels, and export.
  const readyNow = useRef(ready);
  readyNow.current = ready;
  useEffect(() => onAssist('studio', async (action, value) => {
    const panels: Record<string, Tool> = { ai: 'ai', garment: 'garment', style: 'style', colours: 'colours', patterns: 'patterns', logos: 'logos', text: 'text', numbers: 'numbers', presets: 'presets' };
    if (action === 'view') {
      if (value === '360') { setRotating(true); return '360° rotation'; }
      if (!['front', 'back', 'side'].includes(value)) throw new Error('The views are front, back, side and 360.');
      setView(value as View); setRotating(false);
      return `${value[0].toUpperCase()}${value.slice(1)} view`;
    }
    if (action === 'panel') {
      if (value === 'close') { setTool(null); return 'Panel closed'; }
      if (!panels[value]) throw new Error('There is no such Studio panel.');
      setTool(panels[value]);
      return `${tools.find(t => t.id === value)?.label ?? value} panel open`;
    }
    if (action === 'garment') {
      // The selected sport's own tile first (client 2026-11-02: Soccer stays Soccer apparel).
      const own = railTiles.find(t => t.fit !== 'soon' && (t.garment === value || t.name.toLowerCase() === value.toLowerCase()));
      if (own) { switchTile(own); return `Garment: ${own.name}`; }
      if (railSport) throw new Error(`That garment is not one of the ${railSport.name} garments.`);
      const g = garments.find(item => item.id === value);
      if (!g) throw new Error('That garment is not available.');
      edit({ garment: g.id as Design['garment'] });
      return `Garment: ${g.name}`;
    }
    if (action === 'board') { openBoard(value === '2d'); return value === '2d' ? '2D print panels' : '3D view'; }
    if (action === 'export') {
      const formats = { pdf: 'Design sheet (PDF)', png: '3D mockup (PNG)', 'front-back': 'Front & back (PNG)', artboard: 'Print panels (PNG)', json: 'Design specification (JSON)' } as const;
      if (!(value in formats)) throw new Error('Exports are pdf, png, front-back, artboard and json.');
      // Just opened: wait for the 3D viewer.
      for (let i = 0; i < 150 && !readyNow.current; i++) await new Promise(r => setTimeout(r, 100));
      if (!readyNow.current) throw new Error('The 3D viewer is still starting. Please try again.');
      await exportDesign(value as keyof typeof formats);
      return `${formats[value as keyof typeof formats]} downloaded`;
    }
    if (action === 'design') {
      // Direct edits, as in the panels: number, name, wordmark, colours, pattern (one undo step).
      const patch: Partial<Design> = {}, said: string[] = [];
      for (const pair of value.split(',').map(x => x.trim()).filter(Boolean)) {
        const [key, ...rest] = pair.split('='), v = rest.join('=').trim();
        if (key === 'number') { const n = v.replace(/\D/g, '').slice(0, 3); if (!n) throw new Error('The number needs digits.'); patch.number = n; said.push(`number ${n}`); }
        else if (key === 'name') { patch.backName = v.toUpperCase().slice(0, 20); said.push(`name ${patch.backName}`); }
        else if (key === 'wordmark') { patch.logoText = v.toUpperCase().slice(0, 20); said.push(`wordmark ${patch.logoText}`); }
        else if (['main', 'secondary', 'accent', 'patternColor'].includes(key)) {
          const hex = cssColour(v); if (!hex) throw new Error(`"${v}" is not a colour I know.`);
          patch[key as 'main' | 'secondary' | 'accent' | 'patternColor'] = hex; if (key === 'patternColor') patch.patternColorOwn = true; said.push(`${colourSlots.find(c => c.key === key)?.label ?? key} ${hex}`);
        } else if (key === 'pattern') {
          const name = patternNames.find(n => n.toLowerCase() === v.toLowerCase()); if (!name) throw new Error(`Patterns are: ${patternNames.join(', ')}.`);
          Object.assign(patch, { pattern: name === 'None' ? 'Solid' : name, patternImage: null, zones: {} }); said.push(`pattern ${name}`);
        } else throw new Error(`I can't set "${key}" here.`);
      }
      if (!said.length) throw new Error('Nothing to change.');
      edit(patch);
      return `Changed ${said.join(', ')}`;
    }
    if (action === 'studioAi') {
      // Anything else about the kit's look: the Studio's own AI, as if typed in the Ask 3DEEZI bar.
      if (!aiEnabled) throw new Error('AI is not connected on this server.');
      if (!user) { requireAuth(() => void askAi(value)); throw new Error('Sign in first: the sign-in window is open, and the change is made after you sign in.'); }
      return `Studio AI: ${await aiEdit(value)}`;
    }
    throw new Error('The Studio cannot do that.');
  }));

  // A design from AI concepts, Convert or an AI edit arrives with a motif: generate its print.
  // Never for a design picture (MAKE IT 3D, Put my design on the 3D kit): the picture is the whole design.
  const isDrawing = (d: Draft) => !!d.pendingDrawing || d.design.layout?.kind === 'drawing';
  const drawing = isDrawing(draft);
  useEffect(() => {
    if (!draft.patternMotif) return;
    if (drawing) { onChange({ ...latest.current, patternMotif: undefined }); return; }
    if (!aiEnabled || draft.design.patternImage || patternBusy) return;
    setPatternBusy(true);
    api<{ patternImage: string }>('/ai/pattern', { method: 'POST', body: JSON.stringify({ motif: draft.patternMotif }) })
      .then(({ patternImage }) => {
        const current = latest.current;
        // A design picture arrived meanwhile: it stays as drawn, without this print.
        if (isDrawing(current)) { onChange({ ...current, patternMotif: undefined }); return; }
        onChange({ ...current, patternMotif: undefined, design: { ...current.design, patternImage } }); onNotice('AI print pattern applied to your kit.');
      })
      .catch(e => { onChange({ ...latest.current, patternMotif: undefined }); if (!isDrawing(latest.current)) onNotice(`Pattern not generated: ${(e as Error).message}`); })
      .finally(() => setPatternBusy(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.patternMotif, aiEnabled, drawing]);
  const [name, setName] = useState(draft.name === 'Untitled kit' ? '' : draft.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dirty, setDirty] = useState(!draft.id);
  const viewer = useRef<KitViewerHandle>(null);
  const stage = useRef<HTMLDivElement>(null);
  const askUpload = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const chatEnd = useRef<HTMLDivElement>(null);
  useEffect(() => { if (modal) dialog.current?.showModal(); }, [modal]);
  // A design picture sent from the AI designer: checked in the 3D view, then on the kit exactly as drawn.
  const drawingStarted = useRef<number | null>(null);
  useEffect(() => {
    const pending = draft.pendingDrawing;
    if (!pending || !ready || !viewer.current || drawingStarted.current === pending.asset) return;
    drawingStarted.current = pending.asset;
    void (async () => {
      try {
        let src = await readImage(await fetchFile(`/assets/${pending.asset}/file`));
        // (Artwork to 3D: the file's own type, as a print layout's or a flat garment picture's, CLIENT598.)
        if (pending.type) src = `data:${pending.type};base64,${src.slice(src.indexOf(',') + 1)}`;
        // Artwork to 3D (task 9.153): a print layout's panels checked, then each on its print area of the garment.
        if (pending.kind === 'layout') {
          const done = await checkPrintLayout(viewer.current!, src, pending.name, pending.asset, latest.current.design.garment);
          if (done) { setSettling(pending.asset); edit(done.patch, { pendingDrawing: undefined }); onNotice(`Your print layout is on the 3D kit: ${done.panels} panel${done.panels === 1 ? '' : 's'}. Change colours, names and numbers, then save.`); }
          else { onChange({ ...latest.current, pendingDrawing: undefined }); onNotice('Print layout not put on. Use Artwork › Upload print layout to try again.'); }
          return;
        }
        const asked = drawingGarment(latest.current.design);
        const patch = await checkDrawing(viewer.current!, src, pending.name, pending.asset, asked, !!pending.known);
        // (FIXER28 17 Dec, client-1217: the tile chosen in the AI designer keeps its garment and 3D model: a picture its model
        // does not take is not put on, and the kit stays that tile in the design's colours, symbol and lettering.)
        if (patch && pending.stay && patch.garment !== asked) {
          onChange({ ...latest.current, pendingDrawing: undefined });
          onNotice([pending.note, `Your ${productName(latest.current.design, catalog).toLowerCase()} takes your design’s colours, symbol and lettering.`].filter(Boolean).join(' '));
          return;
        }
        // The picture carries its own lettering: the position letters read from it (task 9.116) are not added again.
        const layers = latest.current.design.layers?.filter(l => !l.id.startsWith('position-'));
        if (patch) { setSettling(pending.asset); edit({ ...patch, ...(layers && layers.length !== latest.current.design.layers?.length ? { layers } : {}) }, { pendingDrawing: undefined }); onNotice([pending.note, 'Your design is on the 3D kit as drawn. Save the project to keep it.'].filter(Boolean).join(' ')); }
        else { onChange({ ...latest.current, pendingDrawing: undefined }); if (pending.note) onNotice(pending.note); }
      } catch (e) {
        onChange({ ...latest.current, pendingDrawing: undefined });
        // An AI design (task 9.116) is already on the kit in its colours, symbol and lettering: never a refusal.
        onNotice(pending.note !== undefined || latest.current.mode === 'ai' && pending.known ? [pending.note, `The picture itself could not go on the 3D kit (${(e as Error).message}), so the kit takes your design’s colours, symbol and lettering.`].filter(Boolean).join(' ') : `Design picture: ${(e as Error).message}`);
      }
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.pendingDrawing, ready]);
  // The last design picture and print layout on the kit this visit: a preset or Remove takes them off, Artwork puts them back.
  const [shelved, setShelved] = useState<ShelvedLayouts>({});
  useEffect(() => { const on = draft.design.layout; if (on) setShelved(s => ({ ...s, [on.kind === 'drawing' ? 'drawing' : 'print']: { layout: on, garment: draft.design.garment } })); }, [draft.design.layout, draft.design.garment]);
  // YOUR DESIGN (Preset designs): the user's own design before the first preset, kept with the kit in this browser.
  const ownKey = `3deezi.own.${draft.id ?? 'new'}`;
  // (An unsaved kit's is kept only for that same kit, as it was last shown: a new kit never shows another kit's design
  // and still, as the card did (THUMB 2026-11-12, images/526 and 534).)
  const readOwn = (key: string): { own: OwnDesign | null; preset: boolean } => {
    try {
      const kept = JSON.parse(localStorage.getItem(key) || 'null');
      if (kept && key.endsWith('.new') && kept.kit !== designSignature(draft.design)) { localStorage.removeItem(key); return { own: null, preset: false }; }
      return kept ?? { own: null, preset: false };
    } catch { return { own: null, preset: false }; }
  };
  const [ownState, setOwnState] = useState(() => readOwn(ownKey));
  const ownLoaded = useRef(ownKey);
  useEffect(() => { if (ownLoaded.current === ownKey) return; ownLoaded.current = ownKey; const kept = readOwn(ownKey); if (kept.own || ownState.own === null) setOwnState(kept); }, [ownKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { try { if (ownState.own) localStorage.setItem(ownKey, JSON.stringify({ ...ownState, kit: designSignature(draft.design) })); } catch { /* full or private: kept for this visit */ } }, [ownState, ownKey, draft.design]);
  // While the kit is the user's own (not a preset), YOUR DESIGN follows it; a fresh kit untouched since it started has none.
  useEffect(() => {
    const now = designSignature(draft.design), own = ownState.own;
    if (own && designSignature(own.design) === now) { if (ownState.preset) setOwnState(s => ({ ...s, preset: false })); return; }
    // (User 28 Dec: "why it show different model in my design?" Another garment or 3D model opened (a tile, the rail):
    // YOUR DESIGN starts again on it, without the other garment's still, also after a preset.)
    const modelOf = (d: Design) => presetPictureKey(d.garment ?? 'jersey', d.zoneColors as Record<string, string> | null);
    const otherModel = !!own && modelOf(own.design) !== modelOf(draft.design);
    if (ownState.preset && !otherModel) return;
    if (!own && now === designSignature({ ...defaultDesign, garment: draft.design.garment })) return;
    setOwnState(s => ({ own: { design: draft.design, thumb: otherModel ? undefined : s.own?.thumb }, preset: false }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.design]);
  // YOUR DESIGN's still follows the user's own kit (THUMB 2026-11-12): a moment after the changes stop, the 3D view
  // (once it has the design on) gives a still of the whole kit, so the card shows the kit as it is now, not the colour
  // swatch (or an older kit's still) until a preset is chosen. The last still shows meanwhile.
  const ownSig = useMemo(() => (ownState.own && !ownState.preset ? designSignature(ownState.own.design) : null), [ownState.own, ownState.preset]);
  useEffect(() => {
    if (!ready || !ownSig || ownState.own?.shot === ownSig) return;
    let live = true;
    const timer = setTimeout(() => {
      captureThumbnail(240).then(thumb => {
        if (live && thumb) setOwnState(s => (s.own && !s.preset && designSignature(s.own.design) === ownSig ? { ...s, own: { ...s.own, thumb, shot: ownSig } } : s));
      }, () => undefined);
    }, 1200);
    return () => { live = false; clearTimeout(timer); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, ownSig, ownState.own?.shot]);
  /** A preset is about to replace the kit: keep the user's own design (with a still of it) for YOUR DESIGN. */
  async function beforePreset() {
    if (ownState.preset) return;
    // A fresh kit that starts from a preset has no design of its own.
    if (!ownState.own) { setOwnState({ own: null, preset: true }); return; }
    // (A still of the kit as it is now; the last one stays when the 3D view cannot give one.)
    let { thumb, shot } = ownState.own;
    const now = designSignature(latest.current.design);
    if (shot !== now) { try { const still = await captureThumbnail(240); if (still) { thumb = still; shot = now; } } catch { /* the last still (or the swatch) shows */ } }
    setOwnState({ own: { design: latest.current.design, thumb, shot }, preset: true });
  }
  function restoreOwn() {
    const own = ownState.own; if (!own) return;
    edit(ownPatch(own.design)); setOwnState(s => ({ ...s, preset: false }));
    onNotice('Your design is back on the kit. Undo returns to the preset.');
  }
  useEffect(() => { chatEnd.current?.scrollIntoView({ block: 'nearest' }); }, [chat, asking]);
  useEffect(() => { const beforeUnload = (event: BeforeUnloadEvent) => { if (dirty) event.preventDefault(); }; window.addEventListener('beforeunload', beforeUnload); return () => window.removeEventListener('beforeunload', beforeUnload); }, [dirty]);

  /**
   * A design picture or print layout is painted instead of the colours, pattern and gradients: a change to them takes it
   * off, so the change shows (Undo, or Artwork, puts it back).
   */
  function uncover(patch: Partial<Design>, design: Design): Partial<Design> {
    const on = design.layout;
    if (!on || 'layout' in patch || !lookKeys.some(key => key in patch)) return patch;
    const picture = on.kind === 'drawing';
    onNotice(`${picture ? 'Design picture' : 'Print layout'} taken off so your change shows: Undo, or Artwork › ${picture ? 'My design picture' : 'Factory print layout'}, puts it back.`);
    return { ...patch, layout: null };
  }
  /** One undoable change. */
  function edit(patch: Partial<Design>, extra: Partial<Draft> = {}) {
    const current = latest.current;
    setPast(history => [...history.slice(-39), liveBase.current ?? { ...current.design }]); liveBase.current = null; setFuture([]);
    patch = overPicture(uncover(patch, current.design), current.design);
    // Another 3D garment is no longer the sport's tile it was chosen as ("Netball dress"): it takes its own name.
    if (patch.garment && patch.garment !== current.design.garment && current.design.productName && !('productName' in patch)) patch = { ...patch, productName: undefined };
    const design = { ...current.design, ...patch };
    onChange({ ...current, ...extra, design, garment: design.garment }); setDirty(true);
  }
  /** Another garment from the rail or the Garment panel opens looking like its picture there (garmentLook): one undo step. */
  // Task 9.173: a Tracksuit (the track jacket over its pants, shown by the look's pants stripe) is its own item in the
  // garment lists; Track jacket there is the jacket alone.
  const isSuit = (d: Design) => d.garment === 'trackjacket' && /^#[0-9a-f]{6}$/i.test((d.zoneColors as Record<string, string> | null | undefined)?.pantsStripe ?? '');
  function switchGarment(id: string) {
    const current = latest.current;
    if (id === 'tracksuit') {
      if (isSuit(current.design)) return;
      const sports = catalog?.sports ?? [];
      const tile = [...sports.filter(s => s.id === current.sport), ...sports.filter(s => s.id !== current.sport)].flatMap(s => s.tiles ?? []).find(t => t.garment === 'trackjacket' && (t.design?.zoneColors as Record<string, string> | undefined)?.pantsStripe);
      if (!tile) return;
      const design = { trackStyle: undefined, neck: undefined, fit: undefined, ...tile.design };
      edit({ ...design, ...tileMarks(current.design, design), garment: 'trackjacket', productName: tile.name });
      return;
    }
    if (id === current.design.garment && !(id === 'trackjacket' && isSuit(current.design))) return;
    const look = garmentLook(catalog, current.sport, id, current.design);
    edit({ ...look, ...(id === 'trackjacket' ? { zoneColors: look?.zoneColors ?? null, productName: '' } : {}), garment: id as Design['garment'] });
  }
  /** A sport tile from the garment lists (client 2026-11-02): opens as choosing it on Design Your Own does. */
  function switchTile(t: GarmentTile) {
    if (!t.garment || t.fit === 'soon') return;
    const current = latest.current;
    const design = { trackStyle: undefined, neck: undefined, fit: undefined, ...t.design };
    edit({ ...design, ...tileMarks(current.design, design, t.garment), garment: t.garment as Design['garment'], productName: t.name });
  }
  const garmentOn = (id: string) => id === 'tracksuit' ? isSuit(draft.design) : id === draft.design.garment && !(id === 'trackjacket' && isSuit(draft.design));
  /** Live updates while dragging the colour wheel; `commit` makes them one undo step. */
  function preview(patch: Partial<Design>) { const current = latest.current; liveBase.current ??= { ...current.design }; onChange({ ...current, design: { ...current.design, ...overPicture(uncover(patch, current.design), current.design) } }); setDirty(true); }
  /** Words typed on the 3D: a typing burst (the same word, under 3 s apart) is one undo step. */
  const typed = useRef<{ field: string; timer: number } | null>(null);
  function typeWord(field: 'logoText' | 'backName' | 'number', value: string) {
    if (typed.current) { clearTimeout(typed.current.timer); if (typed.current.field !== field) commit(); }
    preview({ [field]: value });
    typed.current = { field, timer: window.setTimeout(() => { typed.current = null; commit(); }, 3000) };
  }
  // MOVE DESIGN: a design picture is dragged on the garment (front or back, the side in view).
  const [moving, setMoving] = useState(false);
  const moveFrom = useRef<{ x: number; y: number; base: [number, number]; side: 'front' | 'back'; size: number } | null>(null);
  const moveNext = useRef<{ timer: number | null; shift: [number, number] | null }>({ timer: null, shift: null });
  const pictureOn = draft.design.layout?.kind === 'drawing';
  const moveSide = view === 'back' ? 'back' as const : 'front' as const;
  const pictureMoved = !!draft.design.layout?.shift && Object.values(draft.design.layout.shift).some(v => v && (v[0] || v[1]));
  useEffect(() => { if (!pictureOn && moving) setMoving(false); }, [pictureOn, moving]);
  /** The chosen side faces the customer and stays still while the design is dragged. */
  function moveOpen() { const side = view === 'back' ? 'back' : 'front'; setView(side); setRotating(false); viewer.current?.turnTo(side); setMoving(true); }
  function moveSend() {
    const next = moveNext.current, from = moveFrom.current, on = latest.current.design.layout;
    next.timer = null;
    if (!next.shift || !from || !on) return;
    preview({ layout: { ...on, shift: { ...on.shift, [from.side]: next.shift } } }); next.shift = null;
  }
  function moveStart(e: React.PointerEvent<HTMLDivElement>) {
    const on = latest.current.design.layout; if (!on) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const at = on.shift?.[moveSide];
    moveFrom.current = { x: e.clientX, y: e.clientY, base: [at?.[0] ?? 0, at?.[1] ?? 0], side: moveSide, size: Math.max(240, e.currentTarget.clientHeight) };
  }
  function moveBy(e: React.PointerEvent<HTMLDivElement>) {
    const from = moveFrom.current; if (!from) return;
    const fit = (n: number) => Math.round(Math.max(-MOVE_LIMIT, Math.min(MOVE_LIMIT, n)) * 1000) / 1000;
    moveNext.current.shift = [fit(from.base[0] + (e.clientX - from.x) / (from.size * 0.5)), fit(from.base[1] + (e.clientY - from.y) / (from.size * 0.62))];
    moveNext.current.timer ??= window.setTimeout(moveSend, 110);
  }
  function moveEnd() {
    if (!moveFrom.current) return;
    if (moveNext.current.timer) clearTimeout(moveNext.current.timer);
    moveSend(); moveFrom.current = null; commit();
  }
  function moveReset() { const on = latest.current.design.layout; if (on) edit({ layout: { ...on, shift: undefined } }); }
  function commit() { if (!liveBase.current) return; const base = liveBase.current; liveBase.current = null; setPast(history => [...history.slice(-39), base]); setFuture([]); }
  function undo() { const previous = past.at(-1); if (!previous) return; setFuture(items => [draft.design, ...items]); setPast(items => items.slice(0, -1)); onChange({ ...draft, design: previous, garment: previous.garment }); setDirty(true); }
  function redo() { const next = future[0]; if (!next) return; setPast(items => [...items, draft.design]); setFuture(items => items.slice(1)); onChange({ ...draft, design: next, garment: next.garment }); setDirty(true); }
  function applyPattern(pattern: string) { edit(area === 'all' ? { pattern: pattern === 'None' ? 'Solid' : pattern, patternImage: null, zones: {} } : { zones: { ...draft.design.zones, [area]: pattern } }); }
  /** Drag to kit: the part under the pointer glows live (about 30 times a second; the last place is always sent). */
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hoverPoint = useRef<{ x: number; y: number } | null>(null);
  function hoverAt(clientX: number, clientY: number) {
    const rect = (stage.current?.querySelector('.studio-viewer iframe') ?? stage.current)?.getBoundingClientRect();
    if (!rect) return;
    hoverPoint.current = { x: (clientX - rect.left) / rect.width, y: (clientY - rect.top) / rect.height };
    if (hoverTimer.current) return;
    viewer.current?.dragHover(hoverPoint.current);
    hoverTimer.current = setTimeout(() => { hoverTimer.current = undefined; if (hoverPoint.current) viewer.current?.dragHover(hoverPoint.current); }, 33);
  }
  useEffect(() => { if (!dragging) { clearTimeout(hoverTimer.current); hoverTimer.current = undefined; hoverPoint.current = null; viewer.current?.dragHover(null); } }, [dragging]);
  /** The pointer over the 3D frame, normalised (null when it is off the frame). */
  function frameAt(clientX: number, clientY: number) {
    const rect = (stage.current?.querySelector('.studio-viewer iframe') ?? stage.current)?.getBoundingClientRect();
    const stageBox = stage.current?.getBoundingClientRect();
    if (!rect || !stageBox || clientX < stageBox.left || clientX > stageBox.right || clientY < stageBox.top || clientY > stageBox.bottom) return null;
    const x = (clientX - rect.left) / rect.width, y = (clientY - rect.top) / rect.height;
    return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null;
  }
  function hoverOff() { clearTimeout(hoverTimer.current); hoverTimer.current = undefined; hoverPoint.current = null; viewer.current?.dragHover(null); }
  /**
   * A pattern dragged from the Patterns panel and let go (client 607): it goes on the part that lit up under the pointer
   * (the front, the back, a sleeve, the side panels, the hem: design.parts, as the Parts panel), else on the garment area
   * there; let go off the garment, nothing changes. One undo step.
   */
  async function dropPattern(drop: PatternDrop, clientX: number, clientY: number) {
    hoverOff();
    const at = frameAt(clientX, clientY), missed = `${drop.label} not applied: let go over the garment to put it there.`;
    if (!at || !viewer.current) { onNotice(missed); return; }
    try {
      const hit = await viewer.current.pick(at.x, at.y);
      if (!hit.hit) { onNotice(missed); return; }
      const d = latest.current.design, key = hit.partKey;
      // (Track pants: the pattern goes on the whole pants, front and back, never on the jacket: PATTERNDND.)
      if (hit.kind === 'trackpants') {
        const none = drop.pattern === 'None', look = (k: PartKey) => { const style = d.parts?.[k] ?? {}; return { ...style, pattern: none ? null : drop.pattern, patternOpacity: none ? 0 : style.pattern ? style.patternOpacity : null }; };
        edit({ parts: withPart(withPart(d.parts, 'shortsFront', look('shortsFront')), 'shortsBack', look('shortsBack')) });
        onNotice(none ? 'Pattern taken off the pants.' : `${drop.label} applied to the pants.`);
        return;
      }
      if (key && partsOf(d.garment, d.zoneColors).includes(key) && !ribPart(key)) {
        const style = d.parts?.[key] ?? {}, none = drop.pattern === 'None';
        edit({ parts: withPart(d.parts, key, { ...style, pattern: none ? null : drop.pattern, patternOpacity: none ? 0 : style.pattern ? style.patternOpacity : null }) });
        onNotice(none ? `Pattern taken off the ${partLabels[key].toLowerCase()}.` : `${drop.label} applied to the ${partLabels[key].toLowerCase()}.`);
        return;
      }
      const where = hit.zone ? patternAreas(d.garment, d.trackStyle).find(a => a.key === hit.zone) : undefined;
      if (where) { edit({ zones: { ...d.zones, [where.key]: drop.pattern } }); onNotice(`${drop.label} applied to the ${where.label.toLowerCase()}.`); return; }
      onNotice(key && ribPart(key) ? `The ${partLabels[key].toLowerCase()} takes a colour only: drop the pattern on the front, back or a sleeve.` : missed);
    } catch (e) { onNotice((e as Error).message); }
  }
  async function dropArtwork(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault(); const payload = dragging; setDragging(null);
    if (!payload || !viewer.current || !stage.current) return;
    // The 3D frame's own box: on phones it is drawn a little wider than the stage (studio-tools.css), so the kit shows larger.
    const rect = (stage.current.querySelector('.studio-viewer iframe') ?? stage.current).getBoundingClientRect();
    try {
      const hit = await viewer.current.pick((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
      if (!hit.hit || !hit.part || !hit.side || hit.x === undefined || hit.y === undefined) { onNotice('Drop directly onto the garment or a 2D panel.'); return; }
      if (payload.pattern && hit.zone) { const where = patternAreas(latest.current.design.garment, latest.current.design.trackStyle).find(a => a.key === hit.zone)?.label ?? hit.zone; edit({ zones: { ...latest.current.design.zones, [hit.zone]: payload.pattern } }); onNotice(`${payload.label ?? payload.pattern} applied to the ${where.toLowerCase()}.`); return; }
      if (payload.asset) {
        const src = await readAsset(payload.asset); const currentLayers = latest.current.design.layers || [];
        if (currentLayers.length >= 40) { onNotice('A design can contain up to 40 artwork layers.'); return; }
        const id = crypto.randomUUID(); const layer: ArtworkLayer = { id, type: 'image', name: payload.asset.name, src, part: hit.part, side: hit.side, x: hit.x, y: hit.y, w: 0.12 };
        edit({ layers: [...currentLayers, layer] }); setSelectedLayer(id); viewer.current.select(id);
        onNotice(`${payload.asset.name} placed on the ${hit.side}.`);
      }
    } catch (e) { onNotice((e as Error).message); }
  }
  useEffect(() => { const key = (e: KeyboardEvent) => { if (!(e.ctrlKey || e.metaKey) || (e.target as HTMLElement).matches('input,textarea')) return; if (e.key === 'z' && !e.shiftKey) { e.preventDefault(); undo(); } if (e.key === 'y' || (e.key === 'z' && e.shiftKey)) { e.preventDefault(); redo(); } }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); });

  async function captureThumbnail(size = 800, view: 'front' | 'back' = 'front') {
    if (!ready || !viewer.current) return undefined;
    const source = await viewer.current.capture(view);
    const image = await new Promise<HTMLImageElement>((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = reject; img.src = source; });
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, size / image.width, size / image.height);
    canvas.width = Math.round(image.width * scale); canvas.height = Math.round(image.height * scale);
    canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.82);
  }
  // 9.147: a saved project under a different name (or "Save as new copy") becomes a new project; the old one stays as it was.
  async function save(event: React.FormEvent, asCopy = false) {
    event.preventDefault(); setBusy(true); setError('');
    const id = draft.id && !asCopy && name.trim() === draft.name.trim() ? draft.id : null;
    try { const thumbnail = await captureThumbnail();
      // The back view too (the order confirmation form's BACK picture, images/338); an AI design keeps its own back render.
      const back = draft.mode === 'ai' && (draft.design as { renderBack?: string | null }).renderBack ? undefined : await captureThumbnail(800, 'back').catch(() => undefined);
      const design = back ? { ...draft.design, renderBack: back } : draft.design;
      const project = await api<Project>(id ? `/projects/${id}` : '/projects', { method: id ? 'PATCH' : 'POST', body: JSON.stringify({ name: name.trim(), sport: draft.sport, garment: draft.garment, mode: draft.mode, design, status: 'draft', ...(thumbnail ? { thumbnail } : {}), ...(id ? { expected_version: draft.version } : {}) }) }); try { if (ownState.own) localStorage.setItem(`3deezi.own.${project.id}`, JSON.stringify(ownState)); } catch { /* full */ } ownLoaded.current = `3deezi.own.${project.id}`; onChange({ ...project }); setDirty(false); setModal(null); onNotice(id || !draft.id ? `${project.name} saved · Version ${project.version}` : `Saved as a new project: ${project.name} (${draft.name} is unchanged)`); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  function blobData(blob: Blob) { return new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => reject(new Error('Unable to read this image.')); r.readAsDataURL(blob); }); }
  async function aiPattern() {
    if (motif.trim().length < 3) return;
    edit({ patternImage: null }, { patternMotif: motif.trim() }); setMotif('');
  }
  /** "Ask 3DEEZI to change anything." */
  /** The Studio AI changes the kit from words (and an optional reference image); returns its reply. */
  async function aiEdit(instruction: string, image: string | null = null) {
    const r = await api<{ design: Partial<Design>; reply: string; motif: string | null }>('/ai/edit', { method: 'POST', body: JSON.stringify({ instruction, design: latest.current.design, image }) });
    edit(r.motif ? { ...r.design, patternImage: null } : r.design, r.motif ? { patternMotif: r.motif } : {});
    return r.reply + (r.motif ? ' Creating the new print now…' : '');
  }
  /**
   * The picture attached in the Ask 3DEEZI bar put on the kit as the customer's own artwork (ARTUP, client 2026-11-18
   * "the upload artwork doesn't work": "put my logo on the front" with the logo attached came back as an AI-made print).
   * On the front as an image object (moved and resized like any artwork), or printed all over when asked. No AI, no sign-in.
   */
  async function putPicture(image: string, how: 'front' | 'allover', said = '') {
    setAskImage(null); setAsk('');
    const done = how === 'allover' ? 'Your picture is printed all over the kit. Undo takes it off.' : 'Your artwork is on the front of the kit. Drag and resize it on the kit or in the 2D panels.';
    try {
      if (how === 'allover') edit({ pattern: 'Solid', patternImage: await preparePattern(image, 'full'), patternScale: 0.16, zones: {} }, { patternMotif: undefined });
      else {
        const img = new Image(); img.src = image; await img.decode().catch(() => undefined);
        const layers = latest.current.design.layers ?? [];
        if (layers.length >= 40) { onNotice('A design can contain up to 40 artwork layers.'); return; }
        const layer = kitFrontLayer(latest.current.design.garment, image, 'My artwork', (img.naturalWidth || 1) / Math.max(1, img.naturalHeight || 1));
        edit({ layers: [...layers, layer] }); setSelectedLayer(layer.id); viewer.current?.select(layer.id);
      }
      setChat(c => [...c, { from: 'you', text: said || 'Put my picture on the kit' }, { from: '3deezi', text: done }]);
      onNotice(done);
    } catch (e) { onNotice(`Your picture could not go on the kit: ${(e as Error).message}`); }
  }
  async function askAi(text = ask) {
    const instruction = text.trim();
    if (!instruction || asking) return;
    // "Put my logo on the front" with a picture attached: the picture itself, never redrawn by the AI.
    const how = askImage ? wantsPictureOnKit(instruction) : null;
    if (askImage && how) { await putPicture(askImage, how, instruction); return; }
    if (!aiEnabled) { onNotice('AI is not connected on this server.'); return; }
    setAsking(true); setAsk(''); setChat(c => [...c, { from: 'you', text: instruction }]);
    const image = askImage; setAskImage(null);
    try {
      const reply = await aiEdit(instruction, image);
      setChat(c => [...c, { from: '3deezi', text: reply }]);
      if (tool !== 'ai') onNotice(reply);
    } catch (e) { setChat(c => [...c, { from: '3deezi', text: `Sorry, that didn’t work: ${(e as Error).message}` }]); }
    finally { setAsking(false); }
  }
  async function generateShowcase() {
    if (!viewer.current) { setError('The 3D viewer is still starting. Please try again.'); return; }
    setBusy(true); setError('');
    try {
      const image = await viewer.current.capture(showcaseBack ? 'back' : 'front');
      const result = await api<{ image: string }>('/ai/showcase', { method: 'POST', body: JSON.stringify({ image, scene, back: showcaseBack, sport: sportLabel(draft, catalog), garment: productName(draft.design, catalog), logoText: showcaseBack ? (draft.design.backName || draft.design.logoText) : draft.design.logoText, number: draft.design.number, name: draft.name }) });
      setShowcases(items => [...items, result.image]); setSelectedShowcase(showcases.length);
      onNotice('Showcase ready · also saved in your Assets.');
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function exportDesign(format: 'png' | 'video' | 'front-back' | 'json' | 'artboard' | 'pdf') {
    setBusy(true); setError(''); const filename = (draft.name || '3deezi-kit').replace(/[^a-z0-9-]/gi, '-').toLowerCase();
    try {
      if (format === 'json') saveBlob(new Blob([JSON.stringify({ schema: '3deezi.design.v1', name: draft.name, sport: draft.sport, garment: draft.garment, mode: draft.mode, version: draft.version || 1, design: draft.design }, null, 2)], { type: 'application/json' }), `${filename}.json`);
      else if (format === 'video') {
        if (!viewer.current) throw new Error('The 3D viewer is still starting. Please try again.');
        const made = await viewer.current.recordVideo();
        saveBlob(await (await fetch(made.data)).blob(), `${filename}-turn.${made.extension}`);
      }
      else if (format === 'artboard') {
        if (!viewer.current) throw new Error('The 2D panels are still starting. Please try again.');
        const png = await viewer.current.captureBoard(); saveBlob(await (await fetch(png)).blob(), `${filename}-print-panels.png`);
      } else if (format === 'pdf') {
        // One-page design sheet: front and back views with colours, pattern, text and artwork.
        if (!viewer.current) throw new Error('The 3D viewer is still starting. Please try again.');
        const front = await viewer.current.capture('front'), back = await viewer.current.capture('back');
        const panels = await viewer.current.captureBoard().catch(() => null);
        const sheet = await designSheetPdf({ name: draft.name || 'Untitled kit', sport: sportLabel(draft, catalog), garment: productName(draft.design, catalog), version: draft.version || 1, design: draft.design, front, back, panels });
        saveBlob(sheet, `${filename}-design-sheet.pdf`);
      } else {
        if (!viewer.current) throw new Error('The 3D viewer is still starting. Please try again.');
        const front = await viewer.current.capture(format === 'png' ? view : 'front');
        if (format === 'png') saveBlob(await (await fetch(front)).blob(), `${filename}-${view}.png`);
        else { const back = await viewer.current.capture('back'); const load = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = reject; img.src = src; }); const images = await Promise.all([load(front), load(back)]); const canvas = document.createElement('canvas'); canvas.width = images[0].width * 2; canvas.height = images[0].height; const context = canvas.getContext('2d'); if (!context) throw new Error('Image export is unavailable in this browser.'); images.forEach((img, i) => context.drawImage(img, i * images[0].width, 0)); const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(result => result ? resolve(result) : reject(new Error('Could not create the image.')), 'image/png')); saveBlob(blob, `${filename}-front-back.png`); }
      }
      onNotice('Your design export is ready.');
    } catch (e) { setError((e as Error).message || 'Export failed. Please try again.'); } finally { setBusy(false); }
  }
  const garmentOrder = ['fullkit', 'jersey', 'nfljersey', 'compression', 'shooting-shirt', 'shorts', 'tee', 'singlet', 'netball-dress', 'polo', 'pocketpolo', 'hoodie', 'ziphoodie', 'trackjacket', 'varsity', 'socks', 'cap', 'five-panel-cap', 'bucket-hat', 'beanie', 'skirt'];
  const garments = [...(catalog?.garments ?? [])].sort((a, b) => garmentOrder.indexOf(a.id) - garmentOrder.indexOf(b.id));
  /** The garment lists' items: the 3D garments, with Tracksuit after Track jacket. */
  const garmentItems = garments.flatMap(g => g.id === 'trackjacket' ? [g, { id: 'tracksuit', name: 'Tracksuit' }] : [g]);
  /**
   * The garment lists follow the selected sport (client 2026-11-02): its Design Your Own tiles, in that order, with their
   * pictures and names (COMING SOON ones greyed). No sport or a typed ("Custom…") one keeps every 3D garment.
   */
  const railSport = customName(draft.design.sportName) ? undefined : catalog?.sports.find(s => s.id === draft.sport);
  const railTiles = railSport ? sportGarmentTiles(railSport, catalog?.garments ?? []) : [];
  const hasStripe = (t: GarmentTile) => !!(t.design?.zoneColors as Record<string, string> | undefined)?.pantsStripe;
  const tileOn = railTiles.find(t => t.fit !== 'soon' && t.garment === draft.design.garment && !!draft.design.productName && t.name === draft.design.productName)
    ?? (draft.design.productName ? undefined : railTiles.find(t => t.fit !== 'soon' && t.garment === draft.design.garment && (t.garment !== 'trackjacket' || hasStripe(t) === isSuit(draft.design))));
  type RailItem = { key: string; name: string; art: string; soon: boolean; on: boolean; open: () => void };
  const railItems: RailItem[] = railSport
    ? [...railTiles.map(t => ({ key: `t-${t.name}`, name: t.name, art: garmentArt(t.image || t.garment || 'jersey'), soon: t.fit === 'soon' || !t.garment, on: t === tileOn, open: () => switchTile(t) })),
      // A kit on a garment none of the sport's tiles has (an older project) still shows what is on the 3D.
      ...(tileOn ? [] : [{ key: `g-${draft.design.garment}`, name: productName(draft.design, catalog), art: garmentArt(draft.design.garment), soon: false, on: true, open: () => undefined }])]
    : [...garmentItems.map(g => ({ key: `g-${g.id}`, name: g.name, art: garmentArt(g.id), soon: false, on: garmentOn(g.id), open: () => switchGarment(g.id) })),
      ...comingSoon.map(g => ({ key: `s-${g.id}`, name: g.name, art: garmentArt(g.id), soon: true, on: false, open: () => undefined }))];
  const pick = (t: Tool) => { setTool(current => current === t ? (t === 'patterns' ? keptPanel.current : null) : t); setError(''); setGradientOpen(false); };
  const colourValue = slot === 'patternColor' ? patternInkOf(draft.design) : draft.design[slot];
  // The selected colour zone's gradient (Accent stays solid: names, numbers and the wordmark).
  const gradientSlot: GradientSlot | null = slot === 'accent' ? null : slot;
  const zoneGradient = gradientSlot ? gradientOf(draft.design, gradientSlot) : null;
  const zoneStops = zoneGradient ? stopsOf(zoneGradient) : null;
  const applyGradient = (g: Gradient | null) => { if (gradientSlot) edit(gradientPatch(latest.current.design, gradientSlot, g)); };
  const previewGradient = (g: Gradient) => { if (gradientSlot) preview(gradientPatch(latest.current.design, gradientSlot, g)); };
  /** From or To changed: the first or last stop; the stops between are kept. */
  const gradientEnd = (end: 'from' | 'to', hex: string) => { if (!zoneGradient || !zoneStops) return; const stops = zoneStops.map((s, i) => (end === 'from' ? i === 0 : i === zoneStops.length - 1) ? { ...s, color: hex } : s); previewGradient(makeGradient(stops, zoneGradient.angle, null)); };

  // Patterns floats over the 3D view (client 607, 19 Nov): it never takes room from it, so the kit keeps its size and place.
  // (Side by side (desktop, over 900 px): the panel open beside the kit stays open under it, so the 3D view does not grow
  // when Patterns opens and shrink back when it closes. Stacked (phone): Patterns takes the panel's place, as the mockup.)
  if (tool !== 'patterns') keptPanel.current = tool;
  const docked = tool === 'patterns' ? keptPanel.current : tool; // (phones too: the panel stays under Patterns, so the 3D frame keeps its size: PATTERNDND, QATEST PAT2)
  const closePanel = () => { if (tool === 'patterns') { keptPanel.current = null; setKeptTick(n => n + 1); } else setTool(null); };
  return <div className={`dyo studio-extended ${board ? 'artboard-mode' : ''} ${docked === 'presets' ? 'presets-in-panel' : ''} ${docked ? `tool-open tool-${docked}` : ''} ${tool === 'patterns' ? 'patterns-open' : ''}`}>
    <header className="dyo-top">
      <Link to="/" className="dyo-brand" aria-label="3DEEZI home"><img src={media('images/brand-final.png')} alt="3DEEZI" /><span>AI SPORTSWEAR DESIGNER</span></Link>
      <span className="dyo-title">{board ? '2D PANELS' : 'DYO STUDIO'}</span>
      <label className="dyo-name"><span>Project name</span><input value={draft.name} maxLength={120} onChange={e => { onChange({ ...draft, name: e.target.value }); setDirty(true); }} aria-label="Project name" /></label>
      <div className="dyo-actions">
        <button className="button button-outline studio-mode-button" onClick={() => navigate('/artboard')}><PenTool size={16} /> Artboard</button><button className="button button-outline studio-mode-button" onClick={() => openBoard(!board)}>{board ? <Shirt size={16} /> : <Layers size={16} />}{board ? '3D view' : '2D panels'}</button>
        <button className="round-button" onClick={undo} disabled={!past.length} title="Undo (Ctrl+Z)" aria-label="Undo"><Undo2 size={18} /></button>
        <button className="round-button" onClick={redo} disabled={!future.length} title="Redo (Ctrl+Y)" aria-label="Redo"><Redo2 size={18} /></button>
        <button className="button button-outline studio-save" onClick={() => requireAuth(() => { setError(''); setName(draft.name === 'Untitled kit' ? '' : draft.name); setModal('save'); })}><Save size={16} /> Save{dirty && <i className="dirty-dot" aria-label="Unsaved changes" />}</button>
        <button className="button button-gradient" onClick={() => { setError(''); setModal('export'); }}><Download size={16} /> Export</button>
        <div className="dyo-menu"><button className="round-button" onClick={() => setMenu(m => !m)} aria-label="More" aria-expanded={menu}><MoreVertical size={18} /></button>
          {menu && <div className="menu-pop" onClick={() => setMenu(false)}>{aiEnabled && <button onClick={() => requireAuth(() => { setError(''); setModal('showcase'); })}><WandSparkles size={15} /> Photoreal showcase</button>}{aiEnabled && <button onClick={() => requireAuth(() => setMockupOpen(true))}><Camera size={15} /> Mockup</button>}<button onClick={() => requireAuth(() => { if (!draft.id || dirty) { onNotice('Save your project first, then order it.'); setName(draft.name === 'Untitled kit' ? '' : draft.name); setModal('save'); } else setOrdering(true); })}><Package size={15} /> Order this kit</button><button onClick={() => navigate('/orders')}><Box size={15} /> My orders</button><button onClick={() => navigate('/create/ai')}><Sparkles size={15} /> New AI design</button><button onClick={() => navigate('/create/sport', { state: { keep: true } })}><Shirt size={15} /> Change sport</button><button onClick={() => navigate('/projects')}><Box size={15} /> My projects</button></div>}
        </div>
      </div>
    </header>

    <div className={`dyo-body ${docked ? 'panel-open' : ''}`}>
      <nav className="dyo-rail" aria-label="Design tools">{tools.map(t => <button key={t.id} className={tool === t.id ? 'active' : ''} onClick={() => pick(t.id)} aria-pressed={tool === t.id}><t.icon size={22} /><span>{t.label}</span></button>)}</nav>

      {docked && <section className="dyo-panel" ref={colourPanel} aria-label={tools.find(t => t.id === docked)?.label}>
        <div className="panel-head"><h2>{docked === 'style' ? 'Garment style' : tools.find(t => t.id === docked)?.label}</h2><button className="icon-button" onClick={closePanel} aria-label="Close panel"><X size={18} /></button></div>
        <div className="panel-body">
          {docked === 'colours' && <>
            {tapTip && <p className="field-hint tap-colour-tip">Tip: tap the kit to pick a colour.</p>}
            {colourPart && <p className="field-hint">This colour is on every part shown in it.</p>}
            {colourPart && <button type="button" className="button button-secondary full-width part-only" onClick={() => openPart(colourPart)}>Only the {partLabels[colourPart].toLowerCase()} <ChevronRight size={15} /></button>}
            {partsOf(draft.design.garment, draft.design.zoneColors).filter(k => draft.design.parts?.[k]?.colour).map(k => <p key={'own' + k} className="field-hint part-own-note">{partLabels[k]} has its own colour (set in Parts) <button type="button" className="text-button" onClick={() => edit({ parts: withPart(draft.design.parts, k, { ...draft.design.parts![k]!, colour: null }) })}>Use kit colour</button></p>)}
            {slot === 'patternColor' && partsOf(draft.design.garment, draft.design.zoneColors).filter(k => draft.design.parts?.[k]?.pattern || draft.design.parts?.[k]?.colour).map(k => <p key={k} className="field-hint part-own-note">{draft.design.parts?.[k]?.pattern ? `The ${partLabels[k].toLowerCase()} has its own pattern colour (Parts).` : `The ${partLabels[k].toLowerCase()} has its own plain colour (Parts): the pattern is not on it.`}</p>)}
            <div className="slot-tabs" role="tablist">{colourSlots.map(s => <button key={s.key} role="tab" aria-selected={slot === s.key} className={slot === s.key ? 'active' : ''} onClick={() => setSlot(s.key)}>{s.label}</button>)}</div>
            {slot === 'patternColor' && fullColourPattern && <p className="field-hint full-colour-tip">Switch to Kit colours to recolour this pattern.</p>}
            <ColorWheel value={colourValue} onChange={hex => preview(slot === 'patternColor' ? { patternColor: hex, patternColorOwn: true } : { [slot]: hex })} onCommit={commit} onDone={() => { setTool(null); setGradientOpen(false); }} />
            <h4>READY-MADE PALETTES</h4><div className="preset-palettes">{palettes.map((palette, index) => <button key={index} aria-label={`Apply palette ${index + 1}`} onClick={() => edit({ main: palette[0], secondary: palette[1], accent: palette[2], patternColor: palette[1], patternColorOwn: null })}>{palette.map((c, i) => <span key={i} style={{ background: c }} />)}</button>)}</div>
            {isHoodie(draft.design.garment) && <div className="hoodie-areas"><h4>HOODIE AREAS</h4>{hoodieAreas.filter(a => a.key !== 'zip' || draft.design.garment === 'ziphoodie').map(a => { const own = draft.design.zoneColors?.[a.key]; const fallback = a.key === 'lining' || a.key === 'zip' || a.key === 'stripe' ? draft.design.secondary : draft.design.main; return <label key={a.key} data-area={a.key} className={`hoodie-area ${pickedArea === a.key ? 'picked' : ''}`}><input type="color" aria-label={`${a.label} colour`} value={own || fallback} onChange={e => preview({ zoneColors: { ...draft.design.zoneColors, [a.key]: e.target.value } })} onBlur={commit} /><span>{a.label}</span>{own ? <button type="button" className="icon-button" aria-label={`${a.label}: back to the kit colours`} title="Back to the kit colours" onClick={() => { const next = { ...draft.design.zoneColors }; delete next[a.key]; edit({ zoneColors: next }); }}><X size={13} /></button> : <small>{a.key === 'stripe' ? 'None' : a.key === 'lining' || a.key === 'zip' ? 'Secondary' : 'Primary'}</small>}</label>; })}</div>}
            {isVarsity(draft.design.garment) && <div className="hoodie-areas varsity-areas"><h4>VARSITY AREAS</h4>{varsityAreas.map(a => { const own = draft.design.zoneColors?.[a.key]; return <label key={a.key} data-area={a.key} className={`hoodie-area ${pickedArea === a.key ? 'picked' : ''}`}><input type="color" aria-label={`${a.label} colour`} value={varsityColour(draft.design, a.key)} onChange={e => preview({ zoneColors: { ...draft.design.zoneColors, [a.key]: e.target.value } })} onBlur={commit} /><span>{a.label}</span>{own ? <button type="button" className="icon-button" aria-label={`${a.label}: back to the kit colours`} title="Back to the kit colours" onClick={() => { const next = { ...draft.design.zoneColors }; delete next[a.key]; edit({ zoneColors: next }); }}><X size={13} /></button> : <small>{a.follows}</small>}</label>; })}</div>}
            {isTrack(draft.design.garment) && <div className="hoodie-areas track-areas"><h4>TRACK JACKET AREAS</h4>{trackAreasOf(draft.design).map(a => { const own = !a.slot && draft.design.zoneColors?.[a.key]; const label = trackAreaLabel(a.key, draft.design.trackStyle); return <label key={a.key} data-area={a.key} className={`hoodie-area ${pickedArea === a.key ? 'picked' : ''}`}><input type="color" aria-label={`${label} colour`} value={trackColour(draft.design, a.key)} onChange={e => preview(a.slot ? { [a.slot]: e.target.value } : { zoneColors: { ...draft.design.zoneColors, [a.key]: e.target.value } })} onBlur={commit} /><span>{label}</span>{own ? <button type="button" className="icon-button" aria-label={`${label}: back to the kit colours`} title="Back to the kit colours" onClick={() => { const next = { ...draft.design.zoneColors }; delete next[a.key]; edit({ zoneColors: next }); }}><X size={13} /></button> : <small>{a.follows}</small>}</label>; })}</div>}
            {isBballShorts(draft.design as never) && <div className="hoodie-areas bball-areas"><h4>BASKETBALL SHORTS AREAS</h4>{bballAreas.map(a => { const own = (draft.design.zoneColors as Record<string, string> | null | undefined)?.[a.key]; return <label key={a.key} data-area={a.key} className={`hoodie-area ${pickedArea === a.key ? 'picked' : ''}`}><input type="color" aria-label={`${a.label} colour`} value={bballColour(draft.design as never, a.key)} onChange={e => preview({ zoneColors: { ...draft.design.zoneColors, [a.key]: e.target.value } as never })} onBlur={commit} /><span>{a.label}</span>{own ? <button type="button" className="icon-button" aria-label={`${a.label}: back to the kit colours`} title="Back to the kit colours" onClick={() => { const next = { ...draft.design.zoneColors } as Record<string, string>; delete next[a.key]; edit({ zoneColors: next as never }); }}><X size={13} /></button> : <small>{a.follows}</small>}</label>; })}</div>}
            {isBballSinglet(draft.design as never) && <div className="hoodie-areas bball-singlet-areas"><h4>BASKETBALL SINGLET AREAS</h4>{bballSingletAreas.map(a => { const own = (draft.design.zoneColors as Record<string, string> | null | undefined)?.[a.key]; return <label key={a.key} data-area={a.key} className={`hoodie-area ${pickedArea === a.key ? 'picked' : ''}`}><input type="color" aria-label={`${a.label} colour`} value={own && /^#[0-9a-f]{6}$/i.test(own) ? own : draft.design.main} onChange={e => preview({ zoneColors: { ...draft.design.zoneColors, [a.key]: e.target.value } as never })} onBlur={commit} /><span>{a.label}</span>{own ? <button type="button" className="icon-button" aria-label={`${a.label}: back to the kit colours`} title="Back to the kit colours" onClick={() => { const next = { ...draft.design.zoneColors } as Record<string, string>; delete next[a.key]; edit({ zoneColors: next as never }); }}><X size={13} /></button> : <small>{a.follows}</small>}</label>; })}</div>}
            {isNetballBib(draft.design as never) && <div className="hoodie-areas bib-areas"><h4>NETBALL BIB AREAS</h4>{bibAreas.map(a => { const own = (draft.design.zoneColors as Record<string, string> | null | undefined)?.[a.key]; return <label key={a.key} data-area={a.key} className={`hoodie-area ${pickedArea === a.key ? 'picked' : ''}`}><input type="color" aria-label={`${a.label} colour`} value={bballColour(draft.design as never, a.key as never)} onChange={e => preview({ zoneColors: { ...draft.design.zoneColors, [a.key]: e.target.value } as never })} onBlur={commit} /><span>{a.label}</span>{own ? <button type="button" className="icon-button" aria-label={`${a.label}: back to the kit colours`} title="Back to the kit colours" onClick={() => { const next = { ...draft.design.zoneColors } as Record<string, string>; delete next[a.key]; edit({ zoneColors: next as never }); }}><X size={13} /></button> : <small>{a.follows}</small>}</label>; })}</div>}
            {isNetballDress(draft.design.garment) && <div className="hoodie-areas dress-areas"><h4>NETBALL DRESS AREAS</h4>{dressAreas.map(a => { const own = (draft.design.zoneColors as Record<string, string> | null | undefined)?.[a.key]; return <label key={a.key} data-area={a.key} className={`hoodie-area ${pickedArea === a.key ? 'picked' : ''}`}><input type="color" aria-label={`${a.label} colour`} value={dressColour(draft.design as never, a.key)} onChange={e => preview({ zoneColors: { ...draft.design.zoneColors, [a.key]: e.target.value } as never })} onBlur={commit} /><span>{a.label}</span>{own ? <button type="button" className="icon-button" aria-label={`${a.label}: back to the kit colours`} title="Back to the kit colours" onClick={() => { const next = { ...draft.design.zoneColors } as Record<string, string>; delete next[a.key]; edit({ zoneColors: next as never }); }}><X size={13} /></button> : <small>{a.follows}</small>}</label>; })}</div>}
            {/* The fabric the kit is made of (the 3D viewer shows it: mesh holes, a satin sheen, a matt cotton feel); the varsity is wool and leather. */}
            <div className="fabric-controls"><h4>{isVarsity(draft.design.garment) ? 'MATERIAL' : 'FABRIC TYPE'}</h4>{isVarsity(draft.design.garment)
              ? <><div className="slot-tabs" role="radiogroup" aria-label="Material">{varsityMaterials.map(m => { const on = varsityMaterialOf(draft.design).fabric === m.fabric; return <button key={m.fabric} type="button" role="radio" aria-checked={on} className={on ? 'active' : ''} onClick={() => { if (!on) edit({ fabric: m.fabric }); }}>{m.label}</button>; })}</div>
                <p className="field-hint">{varsityMaterialOf(draft.design).note} Zoom in on the 3D jacket to see it up close.</p></>
              : <><div className="slot-tabs" role="radiogroup" aria-label="Fabric type">{fabricTypes.map(type => { const on = fabricOf(draft.design) === type; return <button key={type} type="button" role="radio" aria-checked={on} className={on ? 'active' : ''} onClick={() => { if (!on) edit({ fabric: type }); }}>{type}</button>; })}</div>
                <p className="field-hint">{fabricNotes[fabricOf(draft.design)]} Zoom in on the 3D kit to see it up close.</p></>}</div>
            <div className="gradient-controls"><h4>GRADIENT FILL</h4>{gradientSlot ? <>
              <button ref={gradientButton} type="button" className="gradient-choose" aria-expanded={gradientOpen} onClick={() => setGradientOpen(o => !o)}>CHOOSE GRADIENT <ChevronRight size={17} /></button>
              {zoneGradient && zoneStops ? <>
                <div className="gradient-colours"><label>From<input aria-label="Gradient start colour" type="color" value={zoneStops[0].color} onChange={e => gradientEnd('from', e.target.value)} onBlur={commit} /></label><label>To<input aria-label="Gradient end colour" type="color" value={zoneStops[zoneStops.length - 1].color} onChange={e => gradientEnd('to', e.target.value)} onBlur={commit} /></label></div>
                {zoneStops.length > 2 && <div className="gradient-stops-preview" style={{ background: cssGradient(zoneStops, 90) }} title={`${zoneStops.length} colours: ${zoneStops.map(s => s.color.toUpperCase()).join(', ')}`}><span>{zoneStops.length} COLOURS</span></div>}
                <label className="field">Angle · {zoneGradient.angle}°<input type="range" min={0} max={360} step={5} value={zoneGradient.angle} onChange={e => previewGradient({ ...zoneGradient, angle: Number(e.target.value) })} onPointerUp={commit} onKeyUp={commit} aria-label="Gradient angle" /></label>
                <button type="button" className="gradient-off" onClick={() => applyGradient(null)}><X size={14} /> Turn gradient off · solid colour</button>
              </> : <p className="field-hint">Solid colour. Choose a gradient to blend colours across this zone.</p>}
            </> : <p className="field-hint">Names, numbers and the wordmark stay a solid colour. Choose Primary, Secondary or Pattern for a gradient fill.</p>}</div>
            {gradientOpen && gradientSlot && <GradientFlyout slot={gradientSlot} slotLabel={colourSlots.find(c => c.key === gradientSlot)?.label.toUpperCase() ?? ''} gradient={zoneGradient} base={colourValue} fallback={gradientSlot === 'main' ? draft.design.secondary : draft.design.main} apply={applyGradient} preview={previewGradient} commit={commit} onClose={() => setGradientOpen(false)} anchor={colourPanel} opener={gradientButton} />}
          </>}
          {docked === 'logos' && <><ArtworkPanel design={draft.design} edit={edit} shelved={shelved} viewer={viewer} selected={selectedLayer} onSelect={setSelectedLayer} requireAuth={requireAuth} onNotice={onNotice} onDrag={setDragging} ready={ready} board={board} onBoard={() => openBoard(true)} />
            {(draft.design.logoImage || draft.design.sponsorImage) && <h4>EXISTING FIXED LOGOS</h4>}
            {draft.design.logoImage && <div className="applied-logo"><img src={draft.design.logoImage} alt="Existing team logo" /><span>Chest crest</span><button className="icon-button" aria-label="Remove existing team logo" onClick={() => edit({ logoImage: null })}><X size={16} /></button></div>}
            {draft.design.sponsorImage && <div className="applied-logo"><img src={draft.design.sponsorImage} alt="Existing sponsor" /><span>Sponsor</span><button className="icon-button" aria-label="Remove existing sponsor" onClick={() => edit({ sponsorImage: null })}><X size={16} /></button></div>}
          </>}
          {docked === 'text' && <>
            <label className="field">Team wordmark<input value={draft.design.logoText} maxLength={20} onChange={e => edit({ logoText: e.target.value })} placeholder="YOUR TEAM" /></label>
            {pictureOn && <p className="field-hint picture-hint">Your design picture is on the kit. Type a team name here to put it on top of the picture: you can then move, restyle or remove it. Lettering that is part of the picture itself cannot be changed.</p>}
            <WordLook design={draft.design} markKey="top_wordmark" word={(draft.design.logoText || 'TEAM').toUpperCase()} edit={edit} preview={preview} commit={commit} title="Wordmark" />
            <div className="studio-tip"><Type size={18} /><p>Short team names create a stronger, more readable wordmark.</p></div>
            <button className="button button-secondary full-width" onClick={() => { setTool('logos'); openBoard(true); }}><Plus size={16} /> Add movable text in 2D panels</button>
          </>}
          {docked === 'parts' && <PartsPanel focus={partFocus} design={draft.design} selected={partSel} spot={partSpot} onSelect={key => openPart(key)} edit={edit} preview={preview} commit={commit} onNotice={onNotice} onDone={() => setTool(null)} />}
          {docked === 'numbers' && <>
            <div className="number-preview" style={{ color: draft.design.accent, background: draft.design.main }}><small>{draft.design.backName || 'YOUR NAME'}</small><strong>{draft.design.number || '23'}</strong></div>
            {/* Netball (task 9.116): the position letters (GS, WD…) in the number's place. */}
            {catalog?.sports.find(s => s.id === draft.sport)?.positions?.length
              ? <label className="field">Position letters<input value={draft.design.number} maxLength={3} onChange={e => edit({ number: e.target.value.replace(/[^A-Za-z]/g, '').toUpperCase() })} placeholder="GS" /></label>
              : <label className="field">Player number<input inputMode="numeric" value={draft.design.number} maxLength={3} onChange={e => edit({ number: e.target.value.replace(/\D/g, '') })} placeholder="23" /></label>}
            <label className="field">Player name<input value={draft.design.backName || ''} maxLength={20} onChange={e => edit({ backName: e.target.value })} placeholder="YOUR NAME" /></label>
            {pictureOn && <p className="field-hint picture-hint">Your design picture is on the kit. A number or name you type here is put on top of the picture; clear the box to take it off.</p>}
            <WordLook design={draft.design} markKey="top_name" word={(draft.design.backName || draft.design.logoText || 'NAME').toUpperCase()} edit={edit} preview={preview} commit={commit} title="Name" />
            <WordLook design={draft.design} markKey="top_number" word={draft.design.number || '23'} edit={edit} preview={preview} commit={commit} title="Number" />
            <button className="button button-secondary full-width" onClick={() => { setView('back'); setRotating(false); viewer.current?.turnTo('back'); }}>View the back <ArrowRight size={16} /></button>
          </>}
          {docked === 'garment' && <div className="panel-garments" data-sport={railSport?.id}>{railItems.map(g => <button key={g.key} className={g.soon ? 'soon' : g.on ? 'selected' : ''} disabled={g.soon} title={g.soon ? 'Coming soon' : undefined} onClick={g.open} data-tile={g.name}><img src={g.art} alt="" onError={e => { const fb = garmentArt('jersey'); if (!e.currentTarget.src.endsWith(fb)) e.currentTarget.src = fb; }} /><span>{g.name}</span>{g.soon ? <small>SOON</small> : g.on && <Check size={15} />}</button>)}</div>}
          {docked === 'garment' && isTrack(draft.design.garment) && <div className="track-style"><h4>TRACK JACKET STYLE</h4><div className="slot-tabs" role="radiogroup" aria-label="Track jacket style">{([['collar', 'Stand-up collar'], ['hood', 'Hood']] as const).filter(([id]) => id !== 'hood' || !trackModelOn(draft.design)).map(([id, label]) => { const on = (trackModelOn(draft.design) ? 'collar' : draft.design.trackStyle ?? 'collar') === id; return <button key={id} type="button" role="radio" aria-checked={on} className={on ? 'active' : ''} onClick={() => edit({ trackStyle: id })}>{label}</button>; })}</div></div>}
          {docked === 'style' && <StylePanel design={draft.design} sport={draft.sport} product={productName(draft.design, catalog)} edit={edit} onGarment={() => setTool('garment')} onMoreColours={() => openPart('collar')} onMoreSleeveColours={() => openPart('cuffs')} />}
          {docked === 'presets' && <PresetPanel design={draft.design} edit={edit} onNotice={onNotice} own={ownState.own} onOwn={restoreOwn} beforePreset={beforePreset} user={user} snapshot={() => captureThumbnail(360)} sport={draft.sport} sportName={catalog?.sports.find(s => s.id === draft.sport)?.name} />}
          {docked === 'ai' && <div className="ai-chat">
            {!aiEnabled && <p className="muted">AI is not connected on this server.</p>}
            {chat.length === 0 && <div className="ai-hello"><Sparkles size={20} /><p>Tell me what to change, like you would in ChatGPT. Colours, patterns, names, numbers. Attach an image to match its style.</p></div>}
            {chat.map((m, i) => <p key={i} className={`bubble ${m.from === 'you' ? 'mine' : ''}`}>{m.text}</p>)}
            {asking && <p className="bubble typing"><LoaderCircle className="spin" size={14} /> Designing…</p>}
            <div ref={chatEnd} />
            <div className="prompt-chips">{suggestions.map(s => <button key={s} type="button" disabled={asking || !aiEnabled} onClick={() => askAi(s)}>{s}</button>)}</div>
            {aiEnabled && <button className="button button-secondary full-width" onClick={() => requireAuth(() => { setError(''); setModal('showcase'); })}><WandSparkles size={16} /> Photoreal showcase</button>}
            {aiEnabled && <button className="button button-secondary full-width" onClick={() => requireAuth(() => setMockupOpen(true))}><Camera size={16} /> Mockup</button>}
            {aiEnabled && <PlayerShotButton disabled={!ready} requireAuth={requireAuth} kit={{ sport: sportLabel(draft, catalog), garment: productName(draft.design, catalog), name: draft.name, colours: kitColours(draft.design), logoText: draft.design.logoText, backName: draft.design.backName || draft.design.logoText, number: draft.design.number }} pictures={async () => viewer.current ? [await viewer.current.capture('front'), await viewer.current.capture('back')] : []} />}
          </div>}
          {error && !modal && <p className="error-message" role="alert">{error}</p>}
        </div>
      </section>}

      <div className={`dyo-stage ${viewerModal ? 'viewer-modal' : ''}`} ref={stage}>
        <KitViewer ref={viewer} onAreas={setViewerAreas} colourPick={tool === 'colours' && !board} onColourPick={onColourPick} partPick={(tool === 'parts' || tool === null) && !board} onPartPick={onPartPick} objectEdit={!board} onMarkText={typeWord} design={draft.design} view={view} rotating={rotating} board={board} onLayers={layers => edit({ layers })} onMarks={marks => edit({ marks })} onModal={setViewerModal} onShown={shown => setSettling(was => (was != null && new RegExp(`"asset":${was}\\b`).test(shown) ? null : was))} onLayoutError={message => { setSettling(null); onNotice(`Print layout: ${message} The kit is shown without it (Artwork › Factory print layout).`); }} onSelection={setSelectedLayer} onView={v => { setView(v); setRotating(false); }} onReady={() => setReady(true)} className="studio-viewer" />
        {((draft.pendingDrawing && !viewerModal) || settling != null) && <div className="stage-placing" role="status"><LoaderCircle className="spin" size={34} /><strong>Putting your design on the 3D model…</strong><span>Your garment and your picture are loading. This takes a moment.</span></div>}
        {tool === 'style' && !board && !viewerModal && <NeckDetail design={draft.design} viewer={viewer} ready={ready} />}
        {tool === 'patterns' && !viewerModal && <PatternsFloat design={draft.design} area={area} areas={areas} onArea={setZone} applyPattern={applyPattern} ink={patternInkOf(draft.design)} signedIn={!!user} requireAuth={requireAuth} edit={edit} onNotice={onNotice} onClose={() => setTool(keptPanel.current)} onDragging={setPatternDrag}
          drag={{ hover: (x, y) => { if (frameAt(x, y)) hoverAt(x, y); else hoverOff(); }, leave: hoverOff, drop: dropPattern }}
          place={async (src, name) => { const img = new Image(); img.src = src; await img.decode().catch(() => undefined); const layers = latest.current.design.layers ?? []; if (layers.length >= 40) { onNotice('A design can contain up to 40 artwork layers.'); return false; } const layer = kitFrontLayer(latest.current.design.garment, src, name, (img.naturalWidth || 1) / Math.max(1, img.naturalHeight || 1)); edit({ layers: [...layers, layer] }); setSelectedLayer(layer.id); viewer.current?.select(layer.id); /* (TESTER17: selected on the kit with its bar, the panel closed so it does not cover it) */ viewer.current?.selectOnKit(layer.id); setTool(keptPanel.current); return true; }}
          more={<>
            {(isPatternPicture(draft.design.patternImage) || Object.values(draft.design.zones ?? {}).some(isPatternPicture)) && <label className="field">Pattern size<input type="range" min="0.1" max="1" step="0.05" value={draft.design.patternScale ?? 0.3} onChange={e => preview({ patternScale: Number(e.target.value) })} onPointerUp={commit} /><span className="field-hint">Small repeats → large repeats</span></label>}
            {aiEnabled && <div className="ai-pattern"><h4>AI PRINT FROM WORDS</h4><div className="inline-field"><input value={motif} onChange={e => setMotif(e.target.value)} onKeyDown={e => e.key === 'Enter' && aiPattern()} placeholder="e.g. Maori-inspired koru waves" maxLength={200} /><button className="button button-gradient" disabled={patternBusy || motif.trim().length < 3} onClick={aiPattern}>{patternBusy ? <LoaderCircle className="spin" size={16} /> : <WandSparkles size={16} />}</button></div>{draft.design.patternImage && <button className="button button-secondary full-width" onClick={() => edit({ patternImage: null })}><X size={14} /> Remove AI print</button>}</div>}
            <label className="field">Pattern coverage<input type="range" min="0" max="1" step="0.05" value={draft.design.patternBody ?? 0.1} onChange={e => preview({ patternBody: Number(e.target.value) })} onPointerUp={commit} /><span className="field-hint">{draft.design.garment === 'shorts' ? 'Leg hems → Full shorts' : draft.design.garment === 'fullkit' ? 'Shoulders & leg hems → Full kit' : 'Shoulders → Full body'}</span></label>
          </>} />}
        {patternDrag && <div className="pattern-drop-shield" aria-hidden="true" />}
        {dragging && <div className="studio-drop-target" onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; hoverAt(e.clientX, e.clientY); }} onDragLeave={() => { hoverPoint.current = null; viewer.current?.dragHover(null); }} onDrop={dropArtwork}><span>Drop {dragging.pattern ? `${dragging.label ?? dragging.pattern} on an area` : 'artwork onto your garment'}</span></div>}
        {board && <div className="artboard-controls"><span>Drag anything to move it · corners resize · top handle rotates · scroll or pinch to zoom</span><div className="board-buttons"><button className="board-to-3d" onClick={() => openBoard(false)} title="Back to the 3D kit"><Shirt size={14} /> 3D view</button><button disabled={!ready} onClick={() => viewer.current?.zoomBoard('out')} aria-label="Zoom out" title="Zoom out"><ZoomOut size={15} /></button><button disabled={!ready} onClick={() => viewer.current?.zoomBoard('in')} aria-label="Zoom in" title="Zoom in"><ZoomIn size={15} /></button><button disabled={!ready} onClick={() => viewer.current?.zoomBoard('fit')} title="Show the whole board"><Maximize size={14} /> Fit</button>{Object.keys(draft.design.marks ?? {}).length > 0 && <button onClick={() => edit({ marks: {} })} title="Put the wordmark, crest, sponsor, name and number back where they were (shows any you removed)"><RotateCcw size={14} /> Reset layout</button>}<button disabled={!ready || busy} onClick={() => void exportDesign('artboard')}><Download size={14} /> Export board</button></div></div>}
        <div className="stage-chips"><label className="stage-name" title="Project name"><input value={draft.name} maxLength={120} placeholder="Project name" onChange={e => { onChange({ ...draft, name: e.target.value }); setDirty(true); }} aria-label="Project name" /><Pencil size={12} aria-hidden="true" /></label>{patternBusy &&<span><LoaderCircle className="spin" size={13} /> Creating AI print…</span>}<span>{sportLabel(draft, catalog)} · {draft.design.layout ? `${draft.design.layout.kind === 'drawing' ? 'Design picture' : 'Print layout'} · ${draft.design.layout.name}` : productName(draft.design, catalog)}</span></div>
        {pictureOn && !board && moving && <div className="design-move-shield" onPointerDown={moveStart} onPointerMove={moveBy} onPointerUp={moveEnd} onPointerCancel={moveEnd} aria-label="Drag to move the design" />}
        {pictureOn && !board && <div className={`design-move-bar${moving ? ' on' : ''}`}>{moving ? <><span>Drag the design on the {moveSide}</span>{pictureMoved && <button onClick={moveReset}><RotateCcw size={13} /> Reset</button>}<button className="done" onClick={() => setMoving(false)}>Done</button></> : <button disabled={!ready} onClick={moveOpen} title="Drag your design to another place on the garment"><Move size={14} /> Move design</button>}</div>}
        <div className="view-controls">{(['front', 'back', 'side'] as View[]).map(v => <button key={v} className={view === v && !rotating ? 'active' : ''} onClick={() => { setView(v); setRotating(false); viewer.current?.turnTo(v); }}>{v}</button>)}<button className={rotating ? 'active' : ''} onClick={() => setRotating(r => !r)} aria-pressed={rotating}><RotateCcw size={14} /> 360°</button><button className="fullscreen" aria-label="Fullscreen preview" onClick={() => { stage.current?.requestFullscreen?.().catch(() => onNotice('Fullscreen is unavailable in this browser.')); }}><Expand size={16} /></button></div>
      </div>

      <aside className="studio-presets-aside" aria-label="Ready to use designs"><PresetPanel design={draft.design} edit={edit} onNotice={onNotice} own={ownState.own} onOwn={restoreOwn} beforePreset={beforePreset} user={user} snapshot={() => captureThumbnail(360)} sport={draft.sport} sportName={catalog?.sports.find(s => s.id === draft.sport)?.name} /></aside>
      <aside className="dyo-garments" aria-label="Garments" data-sport={railSport?.id}>{railItems.map(g => <button key={g.key} className={g.soon ? 'soon' : g.on ? 'selected' : ''} disabled={g.soon} title={g.soon ? 'Coming soon' : undefined} onClick={g.open} aria-pressed={g.soon ? undefined : g.on} data-tile={g.name}><img src={g.art} alt="" onError={e => { const fb = garmentArt('jersey'); if (!e.currentTarget.src.endsWith(fb)) e.currentTarget.src = fb; }} /><span>{g.name}</span>{g.soon && <small>SOON</small>}</button>)}</aside>
    </div>

    <form className="dyo-prompt" onSubmit={e => { e.preventDefault(); if (askImage && wantsPictureOnKit(ask)) void askAi(); else requireAuth(() => askAi()); }}>
      <button type="button" className="round-button" aria-label="Attach a reference image" title="Attach a picture: put it on the kit, or send it to the AI as a reference" onClick={() => askUpload.current?.click()}><ImagePlus size={18} /></button>
      <button type="button" className="round-button" aria-label="Add your logo" title="Add your logo" onClick={() => setTool('logos')}><Plus size={18} /></button>
      {askImage && <span className="ask-image"><img src={askImage} alt="Reference" /><button type="button" onClick={() => setAskImage(null)} aria-label="Remove image"><X size={12} /></button></span>}
      {askImage && <button type="button" className="ask-image-put" title="Put this picture on the kit as your own artwork (no AI)" onClick={() => void putPicture(askImage, wantsPictureOnKit(ask) ?? 'front', ask.trim())}>Put on kit</button>}
      <input value={ask} onChange={e => setAsk(e.target.value)} placeholder={aiEnabled ? (narrow ? 'Ask 3DEEZI…' : 'Ask 3DEEZI to change anything…') : (narrow ? 'AI not connected' : 'AI is not connected on this server')} disabled={!aiEnabled || asking} maxLength={600} aria-label="Ask 3DEEZI to change anything" />
      <button className="send-button" disabled={!aiEnabled || asking || !ask.trim()} aria-label="Send">{asking ? <LoaderCircle className="spin" size={18} /> : <SendHorizontal size={18} />}</button>
      <button type="button" className="round-button" aria-label="Open the AI panel" title="AI panel" onClick={() => setTool('ai')}><SlidersHorizontal size={18} /></button>
    </form>
    <input type="file" hidden ref={askUpload} accept="image/png,image/jpeg,image/webp" onChange={async e => { const file = e.target.files?.[0]; e.target.value = ''; if (!file) return; if (file.size > 5 * 1024 * 1024) { onNotice('Use a reference image smaller than 5 MB.'); return; } setAskImage(await blobData(file)); }} />

    {ordering && user && draft.id && <OrderKitDialog projectId={draft.id} projectName={draft.name} user={user} onClose={() => setOrdering(false)} onOrdered={order => { setOrdering(false); const pay = paymentPath(order); if (pay) { onNotice(`Order ${order.number} sent.`); navigate(pay); } else onNotice(`Order ${order.number} sent · we’ll confirm the price.`); }} />}
    {mockupOpen && <ProductMockupDialog viewer={viewer} ready={ready} onClose={() => setMockupOpen(false)} onNotice={onNotice} meta={{ name: draft.name, sport: sportLabel(draft, catalog), garment: productName(draft.design, catalog), logoText: draft.design.logoText, backName: draft.design.backName, number: draft.design.number, colors: [...new Set([draft.design.main, draft.design.secondary, draft.design.accent].map(c => c.toLowerCase()).concat(partColours(draft.design.parts)))] }} />}
    {modal && <dialog ref={dialog} className="modal compact-modal" onCancel={() => !busy && setModal(null)}><button className="icon-button modal-close" disabled={busy} onClick={() => setModal(null)} aria-label="Close dialog"><X /></button><span className="eyebrow">{modal === 'save' ? 'KEEP THE GOOD IDEAS' : modal === 'showcase' ? 'PHOTOREAL SHOWCASE' : 'READY TO SHARE'}</span><h2>{modal === 'save' ? 'Save your project.' : modal === 'showcase' ? 'Your design, for real.' : 'Take your design with you.'}</h2>{modal === 'showcase' ? <div className="showcase-panel"><p className="muted">The live 3D kit is captured and turned into a photoreal marketing image. The design itself stays exactly as you made it.</p><div className="showcase-frame">{showcases.length ? <img src={showcases[selectedShowcase]} alt="Photoreal showcase of your design" /> : <span>{busy ? 'Creating your showcase… about a minute' : 'Choose a scene and generate.'}</span>}{busy && <LoaderCircle className="spin showcase-spinner" size={28} />}</div>{showcases.length > 1 && <div className="showcase-strip">{showcases.map((src, i) => <button key={i} className={i === selectedShowcase ? 'selected' : ''} onClick={() => setSelectedShowcase(i)}><img src={src} alt={`Showcase ${i + 1}`} /></button>)}</div>}<div className="prompt-chips">{(catalog?.showcase_scenes || []).map(s => <button type="button" key={s} className={scene === s ? 'selected' : ''} disabled={busy} onClick={() => setScene(s)}>{s}</button>)}</div><div className="prompt-chips">{([['Front', false], ['Back', true]] as const).map(([label, back]) => <button type="button" key={label} className={showcaseBack === back ? 'selected' : ''} disabled={busy} onClick={() => setShowcaseBack(back)}>{label}</button>)}</div>{error && <p className="error-message" role="alert">{error}</p>}<div className="showcase-actions"><button className="button button-gradient" disabled={busy || !ready} onClick={generateShowcase}>{busy ? <LoaderCircle className="spin" size={17} /> : <WandSparkles size={17} />}{busy ? 'GENERATING…' : 'GENERATE SHOWCASE'}</button>{showcases.length > 0 && <button className="button button-secondary" disabled={busy} onClick={async () => saveBlob(await (await fetch(showcases[selectedShowcase])).blob(), `${(draft.name || '3deezi-kit').replace(/[^a-z0-9-]/gi, '-').toLowerCase()}-showcase-${selectedShowcase + 1}.jpg`)}><Download size={16} /> Download</button>}{showcases.length > 0 && <EditImageButton disabled={busy} src={showcases[selectedShowcase]} title={`Showcase ${selectedShowcase + 1}`} fileName={`${(draft.name || '3deezi-kit').replace(/[^a-z0-9-]/gi, '-').toLowerCase()}-showcase-${selectedShowcase + 1}`} ai={aiEnabled} requireAuth={requireAuth} keepAs={`${draft.name || 'Kit'} showcase (edited)`} onUse={image => { const at = selectedShowcase; setShowcases(items => items.map((s, i) => i === at ? image : s)); onNotice('Showcase updated · also saved in your Assets.'); }} />}</div><p className="field-hint">Every showcase is also saved in your Assets.</p></div> : modal === 'save' ? <form onSubmit={save}><p className="muted">{draft.id ? (name.trim() && name.trim() !== draft.name.trim() ? `A new name saves a new project: “${draft.name}” stays as it is.` : `Save a new version of your kit. Version ${draft.version || 1} will stay in your history. Type a different name, or use Save as new copy, to keep this one and start a new project.`) : 'Your kit will be saved to your personal Projects library.'}</p><label className="field">Project name<input autoFocus value={name} onChange={e => setName(e.target.value)} required maxLength={120} placeholder="e.g. Coastal Warriors — Home kit" /></label><div className="save-summary"><span>{sportLabel(draft, catalog)}</span><span>{productName(draft.design, catalog)}</span><span>{draft.id && name.trim() !== draft.name.trim() ? 'NEW PROJECT' : `VERSION ${(draft.version || 0) + 1}`}</span></div>{error && <p className="error-message" role="alert">{error}</p>}<button className="button button-gradient full-width" disabled={busy || !name.trim()}>{busy ? <LoaderCircle className="spin" size={17} /> : <Save size={17} />}{draft.id && name.trim() !== draft.name.trim() ? 'SAVE AS NEW PROJECT' : 'SAVE PROJECT'}<ArrowRight size={17} /></button>{draft.id && name.trim() === draft.name.trim() && <button type="button" className="button button-secondary full-width" style={{ marginTop: 8 }} disabled={busy || !name.trim()} onClick={e => void save(e as unknown as React.FormEvent, true)}><Copy size={17} />SAVE AS NEW COPY</button>}</form> : <><p className="muted">Download your print panels, a 3D scene capture, a PDF design sheet or the editable design specification.</p><div className="export-options"><button disabled={busy || !ready} onClick={() => exportDesign('artboard')}><Layers /><span><strong>2D print panels</strong><small>Front and back print panels / PNG image</small></span><Download size={18} /></button><button disabled={busy || !ready} onClick={() => exportDesign('png')}><Box /><span><strong>3D mockup</strong><small>Current view · PNG image</small></span><Download size={18} /></button><button disabled={busy || !ready} onClick={() => exportDesign('video')}><Video /><span><strong>3D video</strong><small>One full turn · WebM or MP4</small></span><Download size={18} /></button><button disabled={busy || !ready} onClick={() => exportDesign('front-back')}><Shirt /><span><strong>Front & back</strong><small>Two views · One PNG image</small></span><Download size={18} /></button><button disabled={busy || !ready} onClick={() => exportDesign('pdf')}><FileText /><span><strong>Design sheet</strong><small>Front & back views, colours and details · PDF</small></span><Download size={18} /></button><button disabled={busy} onClick={() => exportDesign('json')}><Grid2X2 /><span><strong>Design specification</strong><small>Colours, pattern, and player details · JSON</small></span><Download size={18} /></button></div>{busy && <p className="export-progress"><LoaderCircle className="spin" size={17} /> Preparing your download…</p>}{error && <p className="error-message" role="alert">{error}</p>}<p className="field-hint">Mockups are for design review. These exports do not include manufacturing patterns or a production tech pack.</p></>}</dialog>}
  </div>;
}
