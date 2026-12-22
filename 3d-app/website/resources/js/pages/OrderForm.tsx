/**
 * Create Order Form (/orders/new): an order built from scratch. ① contact and team, ② garments (type, fit, a saved
 * design or uploaded artwork, sizes and quantities, optional player names and numbers), ③ artwork and design
 * instructions; the order summary and 3DEEZI Assist beside them; Save draft and Review order along the bottom.
 * REVIEW & APPROVE ORDER (components/OrderReviewApprove.tsx) shows it read-only: mockups, garments, the size table, delivery
 * and the price; ticking the confirm box enables Approve & continue to payment, which makes ONE order (3DZ-…, idempotency key).
 *
 * Drafts: kept on this device as you type (localStorage, also signed out) and saved to the account with Save draft
 * (order drafts API, orders-api.md §3). Signed out, the page asks to sign in and carries on with the draft after.
 */
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Camera, Check, CircleCheck, Sparkles, FileSpreadsheet, FileUp, ChevronDown, ClipboardPaste, CreditCard, Info, LoaderCircle, LogIn, Palette, Paperclip, Plus, Settings, Shirt, Trash2, TriangleAlert, X } from 'lucide-react';
import { api, ApiError, fetchFile, media, type Catalog, type Project, type User } from '../api';
import { clearIdempotencyKey, idempotencyKey, orderApi, uploadOrderFile, type OrderDetail, type OrderFile, type Payment } from '../orderApi';
import { AssistCard, ContactDetailsCard, FileDropBox, OrderBottomBar, OrderField, OrderPageHeader, OrderPageLayout, OrderSection, OrderSteps, OrderSummaryCard, checkFiles, emptyContact, type ContactDetails, type SummaryRow, type UploadItem } from '../components/OrderPageParts';
import { PriceBreakdown, PricingChoices, type Quote as PayQuote } from '../components/OrderPayment';
import { OrderReviewApprove, OrderSentPanel, ReviewApproveHeader, layoutFor, paymentPath, type ReviewDesign, type ReviewFile, type ReviewGarment, type ReviewRow } from '../components/OrderReviewApprove';
import { designRowName } from '../components/orderReviewData';
import { moneyOr } from '../money';
import { CUSTOM, CUSTOM_MAX, CUSTOM_PLACEHOLDER, customName, typedName } from '../customChoice';
import { DEFAULT_LEAD_WEEKS, DeliveryFieldsCard, EMPTY_DELIVERY, MOBILE_MESSAGE, choiceDestination, dateText, deliveryErrors, deliveryPayload, deliveryText, mobileError, pickDelivery, validMobile, type DeliveryErrors, type DeliveryFields } from '../components/OrderDeliveryFields';
import { ALL_SIZES, SET_NAMES, rareText, rowSizes, siteSize, sizeFit, sizeGroups } from '../orderSizes';
import { fillOrder, readSizesHere, type AssistItem, type FillReply, type SizesReply } from '../orderPaste';
import '../../css/order-form.css';
import { MadeByField } from './Suppliers';
import type { MadeByOptions, Supplier } from '../supplierApi';

/* ================================================================================================ API shapes */
// Orders: orderApi.ts (orders-api.md). Prices: payments-api.md §2–3 (shapes below until its components are in).

interface Option { id: string; name: string }
/** The parts of the order options (GET /orders/options) this form uses. */
interface FormOptions { garments: Option[]; sports: Option[]; fits: Option[]; sizes: string[]; files: { artwork: { extensions: string[]; max_kb: number }; max_files: number } }
interface Player { name: string; number: string; size?: string }
interface FormItem { garment: string; sport?: string; fit?: string; label?: string; project_id?: number; sizes: Record<string, number>; players?: Player[] }
interface PricingChoice { destination?: string; extras?: string[]; discount_code?: string }
/** The order fields (orders-api.md §2) with the customer's pricing choices (payments-api.md R3). */
interface FormFields { contact_name: string; contact_email: string; phone: string; team_name: string; notes: string; items: FormItem[]; pricing?: PricingChoice;
  /** The date required and Deliver / Pick up with the address (components/OrderDeliveryFields.tsx, 2026-10-22). */
  needed_by: string; delivery: string; address: Record<string, string>;
  /** "Made by" (preferred suppliers): none is 3DEEZI. */
  supplier_id?: number }
interface Money { name: string; code?: string | null; amount: string }
interface QuoteLine { key: string; name: string; quantity: number; unit_price: string | null; total: string | null; priced: boolean; unit?: string }
interface Quote {
  status: 'priced' | 'quote_required'; currency: string; quantity?: number; lines: QuoteLine[]; extras?: QuoteLine[];
  shipping?: { destination?: string | null; name: string; amount: string | null; priced: boolean } | null; discounts?: Money[]; subtotal: string | null;
  tax?: { name: string; rate: string; amount: string | null; included: boolean; applies: boolean } | null; total: string | null;
  reasons?: { code: string; message: string }[]; discount_code?: { code: string; valid: boolean; message: string | null } | null;
}
interface PricingOptions { currency: string; extras: { code: string; name: string; unit: string; unit_price: string; auto: boolean }[]; destinations: { code: string; name: string }[]; default_destination: string; discount_codes: boolean }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = Record<string, any>;

const DEFAULT_OPTIONS: FormOptions = {
  garments: [['jersey', 'Jersey'], ['shorts', 'Shorts'], ['tee', 'Training tee'], ['singlet', 'Singlet'], ['polo', 'Polo'], ['hoodie', 'Hoodie'], ['jacket', 'Jacket'], ['warmup', 'Warm-up top'], ['pants', 'Track pants'], ['socks', 'Socks'], ['cap', 'Cap'], ['other', 'Other']].map(([id, name]) => ({ id, name })),
  sports: [],
  fits: [['mens', 'Mens'], ['womens', 'Womens'], ['youth', 'Kids'], ['unisex', 'Unisex']].map(([id, name]) => ({ id, name })),
  sizes: ALL_SIZES,
  files: { artwork: { extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'pdf', 'ai', 'eps', 'cdr', 'psd', 'tif', 'tiff', 'heic'], max_kb: 25600 }, max_files: 15 },
};
const MAX_ROWS = 60, MAX_PLAYERS = 300, STORE = '3deezi.order-form';
/** Garments with a picture (public/media/showroom/garment-<id>.webp); the rest show a shirt icon. */
const ART = new Set(['jersey', 'shorts', 'tee', 'singlet', 'polo', 'socks', 'hoodie']);
const WORDS: Record<string, [string, string]> = { jersey: ['jersey', 'jerseys'], shorts: ['shorts', 'shorts'], tee: ['tee', 'tees'], singlet: ['singlet', 'singlets'], polo: ['polo', 'polos'], hoodie: ['hoodie', 'hoodies'], jacket: ['jacket', 'jackets'], warmup: ['warm-up top', 'warm-up tops'], pants: ['track pants', 'track pants'], socks: ['socks', 'socks'], cap: ['cap', 'caps'], other: ['item', 'items'] };
/**
 * A product ordered on another garment's row, named by its label: the netball dress is priced and made on a singlet row
 * (Order::PROJECT_ROWS), but the customer sees "Netball dress" everywhere (QA 2026-11-10). Its word and its picture.
 */
const LABEL_WORDS: Record<string, { words: [string, string]; picture: string }> = { dress: { words: ['dress', 'dresses'], picture: 'netball-dress' } };
const labelProduct = (r: { garment: string; label: string }) => (r.garment !== 'other' ? LABEL_WORDS[(r.label.trim().split(/\s+/).pop() ?? '').toLowerCase().replace(/es$/, '')] : undefined);
/** A saved design's product name on its own garment's row; a dress made in the app's Studio has no name of its own: "Netball dress" (LINKTEST r3). */
const designName = (project: Project | null | undefined, rowGarment: string) => designRowName(project, rowGarment) || (project?.garment === 'netball-dress' && rowGarment === 'singlet' ? 'Netball dress' : '');
/** A row as the customer sees it: a saved design's product on its own garment's row ("Netball dress" on a singlet row) names it (LINKTEST r2). */
type Shown = { garment: string; label: string; designName?: boolean };
const shownRow = <T extends { garment: string; label: string; project_id: number | null }>(r: T, project?: Project | null): T & Shown => {
  const name = !r.label.trim() && project && project.id === r.project_id ? designName(project, r.garment) : '';
  return name ? { ...r, label: name, designName: true } : r;
};
/** "7 netball dresses" (the product's whole name), "7 netball bibs", else the garment's word ("7 singlets"). */
const rowWord = (r: Shown, n: number) => {
  const p = labelProduct(r), label = r.label.trim();
  if (p) { const lead = label.split(/\s+/).slice(0, -1).join(' ').toLowerCase(); return `${lead ? `${lead} ` : ''}${p.words[n === 1 ? 0 : 1]}`; }
  return r.designName && label ? label.toLowerCase() : (WORDS[r.garment] ?? WORDS.other)[n === 1 ? 0 : 1];
};

/* ================================================================================================ the form's data */

interface PlayerRow { key: string; name: string; number: string; size: string }
interface Row { key: string; garment: string; sport: string; fit: string; label: string; project_id: number | null; sizes: Record<string, number>; players: PlayerRow[]; open: boolean; more: boolean; file_ids: number[]; /** "Custom…" chosen: the sport is typed (screen only; a typed sport shows it too). */ custom?: boolean;
  /** A quantity read from the notes with no sizes ("5 hoodies"): shown until the sizes are added (screen and draft only, never ordered). */ wanted?: number }
interface FormState { contact: ContactDetails; rows: Row[]; notes: string; pricing: PricingChoice; delivery: DeliveryFields; /** Made by: null is 3DEEZI (the default). */ supplier_id: number | null }

let seq = 0;
const makeKey = (prefix: string) => `${prefix}${Date.now().toString(36)}${(seq++).toString(36)}`;
const newRow = (p: Partial<Row> = {}): Row => ({ key: makeKey('r'), garment: 'jersey', sport: '', fit: 'mens', label: '', project_id: null, sizes: {}, players: [], open: false, more: false, file_ids: [], ...p });
const freshForm = (sport: string): FormState => ({ contact: emptyContact(), rows: [newRow({ sport, open: true })], notes: '', pricing: {}, delivery: { ...EMPTY_DELIVERY }, supplier_id: null });
const sum = (sizes: Record<string, number>) => Object.values(sizes).reduce((a, b) => a + (Number(b) || 0), 0);
const withoutDestination = ({ destination: _was, ...rest }: PricingChoice): PricingChoice => rest;
const digits = (v: string, n = 3) => v.replace(/\D/g, '').slice(0, n);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** The order row for a saved design's garment: a full kit starts as its jersey, a zip hoodie is a hoodie, the pocket polo a polo. */
const PROJECT_ROWS: Record<string, string> = { fullkit: 'jersey', ziphoodie: 'hoodie', pocketpolo: 'polo', varsity: 'jacket', trackjacket: 'jacket', 'netball-dress': 'singlet' };
const orderGarment = (garment: string, o: { garments: Option[] }) => { const g = PROJECT_ROWS[garment] ?? garment; return o.garments.some(x => x.id === g) ? g : 'jersey'; };
/** A saved design's garment as the Studio names it ("Zip hoodie", "Full kit"). */
const DESIGN_GARMENTS: Record<string, string> = { fullkit: 'Full kit', tee: 'Training tee', pocketpolo: 'Polo with pocket', ziphoodie: 'Zip hoodie', varsity: 'Varsity jacket', trackjacket: 'Track jacket', 'netball-dress': 'Netball dress' };
const designGarment = (garment: string) => DESIGN_GARMENTS[garment] ?? capital(garment);
const word = (garment: string, n: number) => (WORDS[garment] ?? WORDS.other)[n === 1 ? 0 : 1];
const str = (v: unknown, max: number) => (typeof v === 'string' ? v : '').slice(0, max);
function cleanSizes(value: unknown, allowed: string[]) {
  const out: Record<string, number> = {};
  if (value && typeof value === 'object') for (const [k, v] of Object.entries(value as Loose)) { const n = Math.floor(Number(v)); if (allowed.includes(k) && n > 0) out[k] = Math.min(10000, n); }
  return out;
}
const sizesText = (sizes: Record<string, number>, order: string[]) => order.filter(s => sizes[s]).map(s => `${sizes[s]} ${s}`).join(', ');

function rowName(r: Row, o: FormOptions, project?: Project | null) {
  if (r.garment === 'other') return r.label.trim() || 'Other garment';
  // A row the Order Assistant made keeps its design's name.
  if (r.label.trim()) return r.label.trim();
  // A saved design made as one of its sport's garments ("Netball dress", task 9.99) is ordered by that name on rows of
  // that garment; on another garment's row ("Netball bibs" on a Rugby League jersey row) the row keeps its own name.
  const product = project && project.id === r.project_id ? designName(project, r.garment) : '';
  if (product) return product;
  const garment = o.garments.find(g => g.id === r.garment)?.name ?? capital(r.garment);
  // A sport typed in "Custom…" (client 2026-11-02) as typed.
  const sport = o.sports.find(s => s.id === r.sport)?.name ?? (r.sport.trim() || undefined);
  return sport ? `${sport} ${garment}` : garment;
}
const typeLabel = (r: Row & Shown) => (r.garment === 'other' ? r.label.trim() || 'Other garments' : capital(rowWord(r, 2)));
const isPicture = (src: unknown): src is string => typeof src === 'string' && /^(data:image\/|https?:\/\/|\/)/.test(src);
function projectPicture(p: Project | undefined | null): string | null {
  if (!p) return null;
  const front = (p.design as Loose | undefined)?.renderFront;
  return isPicture(p.thumbnail) ? p.thumbnail : isPicture(front) ? front : null;
}
const garmentPicture = (garment: string) => (ART.has(garment) ? media(`showroom/garment-${garment}.webp`) : null);
/** A row's own garment picture: a product on another garment's row ("Netball dress") shows that product. */
const rowPicture = (r: { garment: string; label: string }) => { const p = labelProduct(r); return p ? media(`showroom/garment-${p.picture}.webp`) : garmentPicture(r.garment); };

/** The order fields to send (orders-api.md §2): no screen-only keys, nothing empty. */
function toOrderFields(f: FormState, sizes: string[]): FormFields {
  const pricing = Object.fromEntries(Object.entries(f.pricing).filter(([, v]) => (Array.isArray(v) ? v.length : !!v))) as PricingChoice;
  return {
    contact_name: f.contact.contact_name.trim(), contact_email: f.contact.contact_email.trim(), phone: f.contact.phone.trim(), team_name: f.contact.team_name.trim(), notes: f.notes.trim(),
    items: f.rows.map(r => {
      const players = r.players.filter(p => p.name.trim() || p.number).map(p => ({ name: p.name.trim(), number: p.number, ...(p.size ? { size: p.size } : {}) }));
      return { garment: r.garment, ...(r.sport.trim() ? { sport: r.sport.trim() } : {}), ...(r.fit ? { fit: r.fit } : {}), ...(r.label.trim() ? { label: r.label.trim().slice(0, 60) } : {}), ...(r.project_id ? { project_id: r.project_id } : {}), sizes: cleanSizes(r.sizes, sizes), ...(players.length ? { players } : {}) };
    }),
    ...(Object.keys(pricing).length ? { pricing } : {}),
    ...deliveryPayload(f.delivery),
    ...(f.supplier_id ? { supplier_id: f.supplier_id } : {}),
  };
}
/** A draft keeps the order fields plus the screen's own keys (row ids, open rows, artwork per garment, blank player rows). */
function toDraftData(f: FormState, sizes: string[]) {
  const fields = toOrderFields(f, sizes);
  return { ...fields, notes: f.notes, items: f.rows.map((r, i) => ({ ...fields.items[i], players: r.players.map(p => ({ name: p.name, number: p.number, size: p.size })), key: r.key, open: r.open, more: r.more, file_ids: r.file_ids, ...(r.wanted ? { wanted: r.wanted } : {}) })) };
}
function fromData(d: Loose | null | undefined, sizes: string[]): FormState {
  const items: Loose[] = Array.isArray(d?.items) ? d!.items : [];
  return {
    contact: { contact_name: str(d?.contact_name, 120), contact_email: str(d?.contact_email, 190), team_name: str(d?.team_name, 120), phone: str(d?.phone, 40) },
    notes: str(d?.notes, 4000),
    pricing: d?.pricing && typeof d.pricing === 'object' ? (d.pricing as PricingChoice) : {},
    // An older draft has none of these: Deliver, in Australia, until chosen.
    delivery: { ...EMPTY_DELIVERY, ...pickDelivery(d) },
    supplier_id: Number(d?.supplier_id) || null,
    rows: items.slice(0, MAX_ROWS).map(it => {
      const s = cleanSizes(it?.sizes, sizes), project = Number(it?.project_id) || null;
      const players: Loose[] = Array.isArray(it?.players) ? it.players : [];
      return newRow({
        ...(typeof it?.key === 'string' && it.key ? { key: it.key } : {}),
        garment: str(it?.garment, 30) || 'jersey', sport: str(it?.sport, 40), fit: str(it?.fit, 20), label: str(it?.label, 60), project_id: project, sizes: s,
        players: players.slice(0, MAX_PLAYERS).map(p => ({ key: makeKey('p'), name: str(p?.name, 40), number: digits(String(p?.number ?? '')), size: str(p?.size, 10) })),
        open: typeof it?.open === 'boolean' ? it.open : sum(s) > 0 || !!project, more: !!it?.more,
        file_ids: Array.isArray(it?.file_ids) ? it.file_ids.filter((n: unknown) => Number.isInteger(n)) : [],
        ...(Number(it?.wanted) > 0 ? { wanted: Math.min(10000, Math.floor(Number(it.wanted))) } : {}),
      });
    }),
  };
}

/** Problems that stop the review, by field (the API's error keys, orders-api.md §6). */
function validate(f: FormState, o: FormOptions, art = false): Record<string, string> {
  const p: Record<string, string> = {};
  if (!f.contact.contact_name.trim()) p.contact_name = 'Add the contact name.';
  if (f.contact.contact_email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.contact.contact_email.trim())) p.contact_email = 'Check the email address.';
  // The minimum to order (client 2026-11-05): team name and date required are optional.
  // Mobile, date required and delivery, as on Upload Your Order (the server checks the same).
  const mobile = mobileError(f.contact.phone);
  if (mobile) p.phone = mobile;
  const where = deliveryErrors(f.delivery);
  if (!f.delivery.needed_by) delete where.needed_by;
  Object.assign(p, where);
  if (!f.rows.length) p.items = 'Add at least one garment.';
  // Artwork is required (client 2026-11-05): a saved design on a garment, artwork for a garment or for the whole order.
  else if (!art && !f.rows.some(r => r.project_id || r.file_ids.length)) p.artwork = 'Add your artwork: choose a saved design or upload your logo or artwork.';
  f.rows.forEach((r, i) => {
    if (!sum(r.sizes)) p[`items.${i}.sizes`] = `Add sizes and quantities for ${rowName(r, o)}.`;
    if (r.players.length > MAX_PLAYERS) p[`items.${i}.players`] = `A garment can have up to ${MAX_PLAYERS} player names.`;
  });
  return p;
}
/**
 * Which step a problem belongs to (client 2026-11-05, two steps): 0 Garments & artwork, 1 Details & review (name,
 * date required, email, mobile, address, on the review page).
 */
function pageOf(key: string) { return key.startsWith('items') || key === 'artwork' || key === 'notes' || key === 'general' ? 0 : 1; }
const SHEET_TYPES = ['pdf', 'xlsx', 'xls', 'csv'];

/** The server's 422 errors on the same keys: a garment's other problems show under its row. */
function serverProblems(e: ApiError): Record<string, string> {
  const p: Record<string, string> = {};
  for (const [key, messages] of Object.entries(e.errors ?? {})) {
    const row = key.match(/^items\.(\d+)\.(sizes|players)?/);
    const at = row ? `items.${row[1]}.${row[2] ?? 'sizes'}` : ['contact_name', 'contact_email', 'team_name', 'phone', 'notes', 'items', 'needed_by', 'delivery', 'supplier_id'].includes(key) ? key
      : key.startsWith('address.') ? key.slice(8) : key === 'address' ? 'delivery' : 'general';
    p[at] = p[at] ? `${p[at]} ${messages[0]}` : messages[0];
  }
  if (!Object.keys(p).length) p.general = e.message;
  return p;
}

/* ================================================================================================ this device's copy */

interface Stored { v: 1; draftId: number | null; savedAt: string | null; saved: string; changedAt: string; data: Loose; files: OrderFile[] }
const storeKey = (owner: number | null) => `${STORE}.${owner ?? 'guest'}`;
function readStore(owner: number | null): Stored | null {
  try { const s = JSON.parse(localStorage.getItem(storeKey(owner)) || 'null'); return s && s.v === 1 && s.data ? s : null; } catch { return null; }
}
function writeStore(owner: number | null, s: Stored | null) {
  try { if (s) localStorage.setItem(storeKey(owner), JSON.stringify(s)); else localStorage.removeItem(storeKey(owner)); } catch { /* full or blocked: the form still works */ }
}

/* ================================================================================================ "Help me add sizes" */

/** The server's reader (orders-api.md §7); this page's own (orderPaste.ts) when that can't be reached or reads nothing. */
async function readSizes(text: string, o: FormOptions): Promise<SizesReply> {
  // The order form's own reader first (OrderFormReader, no AI, LINKTEST 2026-11-13): players ("John Smith 7 M" is one
  // jersey for #7, never 7 jerseys), "3 XL x 5", "Polo XS: 2"; what it can't place comes back to check.
  try {
    const notes = await orderApi.readNotes(text);
    const found = (notes.items ?? []).filter(i => sum(i.sizes ?? {}) > 0);
    if (found.length) {
      // No garment word: the sizes are for the garment chosen (or the first with no sizes), not a guessed jersey.
      const named = /\b(jerseys?|guernseys?|shorts?|tees?|t-?shirts?|shirts?|singlets?|polos?|hoodies?|hoodys?|jackets?|warm-?ups?|pants|trackpants|trackies|socks?|caps?|hats?|dress(es)?|bibs?)\b/i.test(text);
      return { items: found.map(i => ({ garment: named ? i.garment : null, sport: i.sport ?? null, fit: i.fit ?? null, sizes: i.sizes, players: i.players ?? undefined })), unknown: notes.unknown ?? [] };
    }
  } catch { /* the next reader */ }
  try {
    const read = await orderApi.assist(text);
    // "XS x 3 , S x 5 …" (order 537): read here when the server's reader found no sizes.
    if (!read.items?.some(i => sum(i.sizes ?? {}) > 0)) { const here = readSizesHere(text, o.sizes); if (here.items.some(i => sum(i.sizes) > 0)) return here; }
    return read;
  } catch (e) { const status = (e as ApiError).status; if (!status || status === 404 || status === 405 || status >= 500) return readSizesHere(text, o.sizes); throw e; }
}

/* ================================================================================================ the page */

interface Props { user: User | null; restoring: boolean; requireAuth: (action?: () => void) => void; catalog: Catalog | null; onNotice: (text: string) => void }

export default function OrderFormPage(props: Props) {
  if (props.restoring) return <div className="page-shell empty-state"><LoaderCircle className="spin" /><p>Restoring your workspace…</p></div>;
  return <OrderForm {...props} />;
}

type Step = 'form' | 'review' | 'done';
type Upload = UploadItem & { rowKey?: string };
type Pending = 'save' | 'review' | 'upload';

function OrderForm({ user, requireAuth, catalog, onNotice }: Props) {
  const [params, setParams] = useSearchParams();
  /** The review, for the Order Assistant's Review & Approve (set where review() is defined). */
  const reviewRef = useRef<(() => Promise<void>) | null>(null);
  const firstSport = catalog?.sports[0]?.id ?? 'rugby-league';
  // This device's copy: the account's, or the one filled in signed out (it becomes the account's when its owner signs in).
  const [initial] = useState(() => {
    const own = user ? readStore(user.id) : null, guest = readStore(null);
    const fromGuest = !!guest && (!user || !own || guest.changedAt > own.changedAt);
    const s = fromGuest ? guest : own;
    return { s, fromGuest: fromGuest && !!user };
  });
  const [options, setOptions] = useState<FormOptions>(() => ({ ...DEFAULT_OPTIONS, sports: catalog?.sports.map(({ id, name, hidden }) => ({ id, name, hidden })) ?? [] }));
  const [form, setFormState] = useState<FormState>(() => (initial.s ? fromData(initial.s.data, DEFAULT_OPTIONS.sizes) : freshForm(firstSport)));
  const [draftId, setDraftId] = useState<number | null>(initial.fromGuest ? null : initial.s?.draftId ?? null);
  const [files, setFiles] = useState<OrderFile[]>(initial.fromGuest ? [] : initial.s?.files ?? []);
  const [saved, setSaved] = useState<{ at: string | null; snapshot: string }>(() => (initial.fromGuest || !initial.s ? { at: null, snapshot: '' } : { at: initial.s.savedAt, snapshot: initial.s.saved }));
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [step, setStep] = useState<Step>('form');
  /** One step per screen (client 2026-11-03, images/337): 0 Details, 1 Garments, 2 Artwork & files. */
  const [page, setPageState] = useState(0);
  const [artOpen, setArtOpen] = useState<string | null>(null);
  const [designsOpen, setDesignsOpen] = useState(false);
  const [sheet, setSheet] = useState<{ name: string; state: 'uploading' | 'error'; text?: string } | null>(null);
  // "Paste your order here" (ORDERPASTE, client 2026-11-13; before: "Write or snap your notes", 2026-11-03): anything
  // pasted or typed, and pasted screenshots, photos and order files, filled into the order with one button.
  const [notesText, setNotesText] = useState('');
  /** Pasted screenshots, photos of notes and order files (read by 3DEEZI AI as order forms; client 2026-11-04, 391.jpg). */
  const [noteFiles, setNoteFiles] = useState<File[]>([]);
  /** The rows the last fill made: a second fill replaces them instead of adding them again (392.jpg: 8 and 12). */
  const notesBuilt = useRef<Set<string>>(new Set());
  /** The garment already on the form that the last fill's sizes went on ("XS x 3, S x 5" names no garment), as it was. */
  const notesFilled = useRef<{ key: string; was: Pick<Row, 'sizes' | 'players' | 'fit' | 'open' | 'wanted'> } | null>(null);
  const [building, setBuilding] = useState<{ busy: boolean; built?: boolean; text?: string; check?: string[]; missing?: string[]; noSizes?: string[];
    /** What was filled, a line per garment; the details filled from the text; the form before (Undo). */ lines?: string[]; details?: string[]; undo?: FormState; hint?: string }>({ busy: false });
  const builtCard = useRef<HTMLDivElement>(null);
  const sheetInput = useRef<HTMLInputElement>(null);
  const artInput = useRef<HTMLInputElement>(null);
  const [tried, setTried] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [assistOpen, setAssistOpen] = useState<'sizes' | 'designs' | null>(null);
  const [playersOpen, setPlayersOpen] = useState(() => form.rows.some(r => r.players.length > 0));
  const [playersFor, setPlayersFor] = useState<string | null>(null);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [removed, setRemoved] = useState<{ row: Row; index: number } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [quote, setQuote] = useState<{ data: Quote | null; loading: boolean; error: string }>({ data: null, loading: false, error: '' });
  const [pricingOptions, setPricingOptions] = useState<PricingOptions | null | undefined>(undefined);
  /** REVIEW & APPROVE ORDER's box: "I confirm the selected garments, sizes, quantities and final mockups are correct". */
  const [approved, setApproved] = useState(false);
  const navigate = useNavigate();

  // The latest values for requests that finish later and for handlers registered once.
  const formRef = useRef(form); formRef.current = form;
  const filesRef = useRef(files); filesRef.current = files;
  const uploadsRef = useRef(uploads); uploadsRef.current = uploads;
  // Artwork added after "Add your artwork" was shown: the message goes.
  useEffect(() => { if (errors.artwork && (files.some(f => f.kind !== 'order_form') || form.rows.some(r => r.project_id || r.file_ids.length))) setErrors(({ artwork: _done, ...rest }) => rest); }, [files, form.rows, errors.artwork]);
  const userRef = useRef(user); userRef.current = user;
  const draftRef = useRef(draftId); draftRef.current = draftId;
  const authRef = useRef(requireAuth); authRef.current = requireAuth;
  const touched = useRef(!!initial.s);
  const changedAt = useRef(initial.s?.changedAt ?? new Date().toISOString());
  const guestAdopted = useRef(initial.fromGuest);
  const pending = useRef<Pending | null>(null);
  const pendingFiles = useRef<{ files: File[]; rowKey?: string } | null>(null);
  const savePromise = useRef<Promise<number | null> | null>(null);
  const submitLock = useRef(false);
  const transfers = useRef(new Map<string, { file: File; rowKey?: string; cancel?: AbortController }>());
  const previews = useRef(new Map<number, string>());

  /** A change made by the customer (kept on this device straight away). */
  function setForm(next: FormState | ((f: FormState) => FormState)) {
    touched.current = true;
    changedAt.current = new Date().toISOString();
    setFormState(prev => { const value = typeof next === 'function' ? next(prev) : next; formRef.current = value; return value; });
  }
  const updateRow = (key: string, patch: Partial<Row>) => setForm(f => ({ ...f, rows: f.rows.map(r => (r.key === key ? { ...r, ...patch } : r)) }));

  /* ------------------------------------------------------------------------------ loading */
  /** The usual production and delivery time (Admin › Settings): a sooner date required gets a gentle warning. */
  const [leadWeeks, setLeadWeeks] = useState(DEFAULT_LEAD_WEEKS);
  /** "Made by" choices (GET /orders/options): 3DEEZI first. */
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const madeByName = (suppliers.find(s => s.id === form.supplier_id) ?? suppliers.find(s => s.default))?.name ?? '3DEEZI';
  // A saved choice no longer offered (a draft opened later, a supplier hidden since) goes back to 3DEEZI, as shown.
  useEffect(() => { if (form.supplier_id && suppliers.length && !suppliers.some(s => s.id === form.supplier_id)) setFormState(f => ({ ...f, supplier_id: null })); }, [suppliers, form.supplier_id]);
  useEffect(() => {
    let live = true;
    orderApi.options().then(o => {
      if (!live || !o) return;
      if (typeof o.lead_time_weeks === 'number') setLeadWeeks(o.lead_time_weeks);
      // Made by: 3DEEZI, Mantis and the approved suppliers; a choice no longer offered goes back to 3DEEZI.
      const makers = (o as unknown as MadeByOptions).suppliers ?? [];
      setSuppliers(makers);
      const kept = formRef.current.supplier_id;
      if (kept && makers.length && !makers.some(s => s.id === kept)) { formRef.current = { ...formRef.current, supplier_id: null }; setFormState(formRef.current); }
      // ?maker=mantis (the Orders page's "Make with Mantis"): start with that maker when it is offered.
      const want = params.get('maker')?.toLowerCase();
      const pick = want && !formRef.current.supplier_id ? makers.find(s => s.name.toLowerCase() === want) : undefined;
      if (pick && !pick.default) { formRef.current = { ...formRef.current, supplier_id: pick.id }; setFormState(formRef.current); }
      setOptions(prev => ({
        garments: o.garments?.length ? o.garments : prev.garments, sports: o.sports?.length ? o.sports : prev.sports, fits: o.fits?.length ? o.fits : prev.fits, sizes: o.sizes?.length ? o.sizes : prev.sizes,
        files: { artwork: { ...prev.files.artwork, ...(o.files?.artwork ?? {}) }, max_files: o.files?.max_files ?? prev.files.max_files },
      }));
    }).catch(() => { /* not on this server yet: the usual garments, fits and sizes, and the catalog's sports */ });
    return () => { live = false; };
  }, []);
  useEffect(() => { if (catalog?.sports.length) setOptions(prev => (prev.sports.length ? prev : { ...prev, sports: catalog.sports.map(({ id, name, hidden }) => ({ id, name, hidden })) })); }, [catalog]);

  // Signed out: ask to sign in straight away (the form stays, and carries on after signing in).
  useEffect(() => { if (!userRef.current) authRef.current(); }, []);

  // Signed in (on opening, or after signing in here): the account's details, its saved designs, the saved draft,
  // then whatever was waiting for the sign-in (Save draft, Review order, files).
  useEffect(() => {
    if (!user) { setProjects(null); return; }
    let live = true;
    const f = formRef.current;
    const contact = { ...f.contact, contact_name: f.contact.contact_name || user.name, contact_email: f.contact.contact_email || user.email };
    if (contact.contact_name !== f.contact.contact_name || contact.contact_email !== f.contact.contact_email) { formRef.current = { ...f, contact }; setFormState(formRef.current); }
    if (readStore(null) && touched.current && !draftRef.current) guestAdopted.current = true;
    api<Project[]>('/projects').then(p => live && setProjects(p)).catch(() => live && setProjects([]));

    const wanted = Number(params.get('draft')) || null;
    const id = wanted ?? draftRef.current;
    if (id) {
      orderApi.draft(id).then(d => {
        if (!live) return;
        const serverNewer = !!d.updated_at && d.updated_at > changedAt.current;
        if (id !== draftRef.current || serverNewer) {
          const next = fromData(d.data as Loose, options.sizes);
          formRef.current = next; setFormState(next); touched.current = true;
          setSaved({ at: d.updated_at ?? null, snapshot: JSON.stringify(toDraftData(next, options.sizes)) });
          setPlayersOpen(next.rows.some(r => r.players.length > 0));
        }
        draftRef.current = d.id; setDraftId(d.id);
        if (Array.isArray(d.files)) setFiles(d.files);
      }).catch(e => {
        if (!live || (e as ApiError).status !== 404) return;
        if (wanted && wanted !== draftRef.current) onNotice('That draft can’t be found: it may have been sent or deleted.');
        else { draftRef.current = null; setDraftId(null); setFiles([]); setSaved({ at: null, snapshot: '' }); onNotice('Your saved draft is no longer in your account (it may have been sent). What you entered is still here.'); }
      });
      if (wanted) setParams(p => { p.delete('draft'); return p; }, { replace: true });
    }

    const waiting = pending.current;
    pending.current = null;
    if (waiting === 'save') void saveDraft();
    else if (waiting === 'review') void review();
    else if (waiting === 'upload' && pendingFiles.current) { const p = pendingFiles.current; pendingFiles.current = null; void addFiles(p.files, p.rowKey); }
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  /* ------------------------------------------------------------------------------ this device's copy */
  const snapshot = useMemo(() => JSON.stringify(toDraftData(form, options.sizes)), [form, options.sizes]);
  const dirty = snapshot !== saved.snapshot;
  const persist = useRef(() => {});
  persist.current = () => {
    if (!touched.current && !draftRef.current) return;
    const owner = userRef.current?.id ?? null;
    writeStore(owner, { v: 1, draftId: draftRef.current, savedAt: saved.at, saved: saved.snapshot, changedAt: changedAt.current, data: toDraftData(formRef.current, options.sizes), files });
    if (owner !== null && guestAdopted.current) { writeStore(null, null); guestAdopted.current = false; }
  };
  useEffect(() => { if (step === 'done') return; const t = setTimeout(() => persist.current(), 250); return () => clearTimeout(t); }, [form, draftId, files, saved, user?.id, step]);
  useEffect(() => {
    const leave = (e: BeforeUnloadEvent) => {
      if (step !== 'done') persist.current();
      if ([...transfers.current.values()].some(t => t.cancel)) { e.preventDefault(); e.returnValue = ''; }
    };
    window.addEventListener('beforeunload', leave);
    return () => window.removeEventListener('beforeunload', leave);
  }, [step]);

  /* ------------------------------------------------------------------------------ sign-in, saving */
  /** Opens the sign-in; what was asked for carries on once signed in (see the effect on user above). */
  function needSignIn(kind: Pending) { authRef.current(() => { pending.current = kind; }); }

  function saveDraft(quiet = false): Promise<number | null> {
    if (!userRef.current) { needSignIn('save'); return Promise.resolve(null); }
    const run = (savePromise.current ?? Promise.resolve(null)).catch(() => null).then(() => sendDraft(quiet));
    savePromise.current = run;
    void run.finally(() => { if (savePromise.current === run) savePromise.current = null; });
    return run;
  }
  async function sendDraft(quiet: boolean): Promise<number | null> {
    setSaving(true); setSaveError('');
    const data = toDraftData(formRef.current, options.sizes), sent = JSON.stringify(data);
    const create = () => orderApi.createDraft('form', data);
    try {
      let draft: { id: number; updated_at?: string };
      if (draftRef.current) {
        try { draft = await orderApi.saveDraft(draftRef.current, data); }
        catch (e) {
          if ((e as ApiError).status !== 404) throw e;
          draft = await create();
          setFiles([]);
          onNotice('Your earlier draft was no longer in your account, so this was saved as a new draft. Add your files again.');
        }
      } else draft = await create();
      draftRef.current = draft.id; setDraftId(draft.id);
      setSaved({ at: draft.updated_at ?? new Date().toISOString(), snapshot: sent });
      if (!quiet) onNotice('Draft saved. It stays in your account until you send it.');
      return draft.id;
    } catch (e) {
      const message = (e as Error).message;
      setSaveError(message);
      if (!quiet) onNotice(`The draft wasn’t saved: ${message}`);
      return null;
    } finally { setSaving(false); }
  }
  /** "Copy form link" (client 394): the editable form for the signed-in owner and for admins (others get a sign-in / not found). */
  async function copyFormLink() {
    if (!userRef.current) { authRef.current(); return; }
    const id = await ensureDraft();
    if (!id) { onNotice('The draft could not be saved.'); return; }
    const link = `${window.location.origin}${window.location.pathname.replace(/orders\/.*$/, '')}orders/new?draft=${id}`;
    try { await navigator.clipboard.writeText(link); onNotice('Form link copied. You and 3DEEZI admins can open it to edit this order form.'); }
    catch { window.prompt('Copy this form link', link); }
  }
  async function ensureDraft() {
    if (savePromise.current) await savePromise.current.catch(() => null);
    return draftRef.current ?? (await saveDraft(true));
  }

  /* ------------------------------------------------------------------------------ files */
  const busyUploads = uploads.filter(u => u.status === 'uploading').length;
  async function addFiles(list: File[], rowKey?: string) {
    const { ok, refused } = checkFiles(list, { extensions: options.files.artwork.extensions, maxKb: options.files.artwork.max_kb, maxFiles: options.files.max_files, already: files.length + busyUploads });
    if (refused.length) onNotice(refused.join(' '));
    if (!ok.length) return;
    if (!userRef.current) { pendingFiles.current = { files: ok, rowKey }; needSignIn('upload'); return; }
    const id = await ensureDraft();
    if (id) ok.forEach(file => startUpload(id, file, rowKey));
  }
  function startUpload(draft: number, file: File, rowKey?: string, key = makeKey('u')) {
    const preview = /^image\/(png|jpeg|webp|gif|svg\+xml)$/.test(file.type) ? URL.createObjectURL(file) : null;
    const item: Upload = { id: key, name: file.name, size: file.size, status: 'uploading', progress: 0, preview, rowKey };
    setUploads(u => [...u.filter(x => x.id !== key), item]);
    const cancel = new AbortController();
    transfers.current.set(key, { file, rowKey, cancel });
    uploadOrderFile(draft, file, 'artwork', fraction => setUploads(u => u.map(x => (x.id === key ? { ...x, progress: fraction * 100 } : x))), cancel.signal).then(done => {
      transfers.current.delete(key);
      if (preview) previews.current.set(done.id, preview);
      setFiles(fs => [...fs.filter(f => f.id !== done.id), done]);
      setUploads(u => u.filter(x => x.id !== key));
      if (rowKey) setForm(f => ({ ...f, rows: f.rows.map(r => (r.key === rowKey ? { ...r, file_ids: [...r.file_ids, done.id] } : r)) }));
    }).catch((e: ApiError) => {
      if (cancel.signal.aborted) { transfers.current.delete(key); if (preview) URL.revokeObjectURL(preview); setUploads(u => u.filter(x => x.id !== key)); return; }
      transfers.current.set(key, { file, rowKey });
      setUploads(u => u.map(x => (x.id === key ? { ...x, status: 'error', error: e.message } : x)));
    });
  }
  function retryUpload(item: UploadItem) {
    const t = transfers.current.get(item.id);
    if (t && draftRef.current) startUpload(draftRef.current, t.file, t.rowKey, item.id);
  }
  function dropUpload(item: UploadItem) {
    const t = transfers.current.get(item.id);
    if (t?.cancel) { t.cancel.abort(); return; }
    transfers.current.delete(item.id);
    if (item.preview?.startsWith('blob:')) URL.revokeObjectURL(item.preview);
    setUploads(u => u.filter(x => x.id !== item.id));
  }
  async function removeFile(fileId: number) {
    const file = files.find(f => f.id === fileId), id = draftRef.current;
    if (!file || !id) return;
    const rowsWith = formRef.current.rows.filter(r => r.file_ids.includes(fileId)).map(r => r.key);
    setFiles(fs => fs.filter(f => f.id !== fileId));
    setForm(f => ({ ...f, rows: f.rows.map(r => ({ ...r, file_ids: r.file_ids.filter(n => n !== fileId) })) }));
    try { await orderApi.removeDraftFile(id, fileId); }
    catch (e) {
      if ((e as ApiError).status === 404) return;
      setFiles(fs => [...fs, file]);
      setForm(f => ({ ...f, rows: f.rows.map(r => (rowsWith.includes(r.key) ? { ...r, file_ids: [...r.file_ids, fileId] } : r)) }));
      onNotice(`${file.name} wasn’t removed: ${(e as Error).message}`);
    }
  }

  /* ------------------------------------------------------------------------------ garments */
  function addRow() {
    const rows = formRef.current.rows;
    if (rows.length >= MAX_ROWS) return;
    const last = rows.at(-1), sport = last?.sport ?? firstSport;
    const used = new Set(rows.filter(r => r.sport === sport).map(r => r.garment));
    const garment = ['jersey', 'shorts', 'socks', 'tee', 'polo', 'singlet', 'hoodie', 'jacket', 'warmup', 'pants', 'cap'].find(g => !used.has(g) && options.garments.some(o => o.id === g)) ?? 'jersey';
    const row = newRow({ garment, sport, fit: last?.fit || 'mens', open: !rows.length });
    setForm(f => ({ ...f, rows: [...f.rows, row] }));
    setFocusKey(row.key);
  }
  /** "+ Womens sizes" / "+ Kids sizes": the same garment (sport, design) again, just after it, in that fit. */
  function addFitRow(key: string, fit: string) {
    const rows = formRef.current.rows, at = rows.findIndex(r => r.key === key);
    if (at < 0 || rows.length >= MAX_ROWS) return;
    const from = rows[at];
    const row = newRow({ garment: from.garment, sport: from.sport, label: from.label, project_id: from.project_id, fit, open: true });
    setForm(f => { const next = [...f.rows]; next.splice(next.findIndex(r => r.key === key) + 1, 0, row); return { ...f, rows: next }; });
    setFocusKey(row.key);
  }
  function removeRow(key: string) {
    const index = formRef.current.rows.findIndex(r => r.key === key);
    if (index < 0) return;
    setRemoved({ row: formRef.current.rows[index], index });
    setForm(f => ({ ...f, rows: f.rows.filter(r => r.key !== key) }));
  }
  function undoRemove() {
    if (!removed) return;
    setForm(f => { const rows = [...f.rows]; rows.splice(Math.min(removed.index, rows.length), 0, removed.row); return { ...f, rows }; });
    setRemoved(null);
  }
  useEffect(() => { if (!removed) return; const t = setTimeout(() => setRemoved(null), 9000); return () => clearTimeout(t); }, [removed]);

  /** "Help me add sizes": replaces the sizes of the matching garment (or the one chosen), else adds a garment. */
  function applySizes(items: AssistItem[], target: string) {
    const rows = [...formRef.current.rows], filled: string[] = [], missing: string[] = [];
    items.forEach((read, n) => {
      let item = read;
      const sizes = cleanSizes(item.sizes, options.sizes);
      // Only womens or only kids sizes: that fit, so the row shows that size set.
      const sets = new Set(Object.keys(sizes).map(sizeFit));
      if (!item.fit && sets.size === 1 && !sets.has('mens')) item = { ...item, fit: [...sets][0] };
      const noun = item.garment ? word(item.garment, 2) : 'garments';
      if (!sum(sizes)) { missing.push(item.stated ? `${item.stated} ${noun}` : noun); return; }
      const fits = (r: Row) => r.garment === item.garment && (!item.sport || r.sport === item.sport) && (!item.fit || r.fit === item.fit);
      let i = target !== 'auto' && n === 0 ? rows.findIndex(r => r.key === target) : -1;
      if (i < 0 && item.garment) { i = rows.findIndex(r => fits(r) && !sum(r.sizes)); if (i < 0) i = rows.findIndex(fits); }
      if (i < 0 && !item.garment) { i = rows.findIndex(r => !sum(r.sizes)); if (i < 0 && rows.length) i = 0; }
      // Players read with the sizes ("John Smith 7 M"): their names and numbers go on the garment too.
      const players = (item.players ?? []).slice(0, MAX_PLAYERS).map(p => ({ key: makeKey('p'), name: String(p?.name ?? '').slice(0, 40), number: String(p?.number ?? '').replace(/\D/g, '').slice(0, 3), size: String(p?.size ?? '') }));
      if (i < 0) {
        if (rows.length >= MAX_ROWS) return;
        const last = rows.at(-1);
        rows.push(newRow({ garment: item.garment ?? 'jersey', sport: item.sport ?? last?.sport ?? firstSport, fit: item.fit ?? (sets.size === 1 ? 'mens' : last?.fit ?? 'mens'), sizes, players, open: true }));
        i = rows.length - 1;
      } else rows[i] = { ...rows[i], sizes, open: true, ...(players.length ? { players } : {}), ...(item.fit && !rows[i].fit ? { fit: item.fit } : {}) };
      const counted = sum(sizes);
      filled.push(`${rowName(rows[i], options)}: ${sizesText(sizes, options.sizes)} (${counted})${players.length ? `, ${players.length} player${players.length === 1 ? '' : 's'} with their numbers` : ''}${item.stated && item.stated !== counted ? `. You said ${item.stated}, the sizes add up to ${counted}` : ''}`);
    });
    if (filled.length) setForm(f => ({ ...f, rows }));
    return { ok: filled.length > 0, text: [filled.length ? `Filled ${filled.join('; ')}.` : '', missing.length ? `Which sizes for the ${missing.join(' and the ')}? For example “18 jerseys M” or “12 shorts: 6 M, 6 L”.` : ''].filter(Boolean).join(' ') || 'No sizes found. Try “12 jerseys: 2 S, 4 M, 6 L”.' };
  }
  /** "Use one of my saved designs": on the chosen garment, else the matching one, else a new garment. */
  function applyDesign(p: Project, target: string) {
    const rows = [...formRef.current.rows];
    const garment = orderGarment(p.garment, options);
    let i = target === 'new' ? -1 : target !== 'auto' ? rows.findIndex(r => r.key === target) : rows.findIndex(r => r.garment === garment && !r.project_id);
    if (i < 0 && target === 'auto') i = rows.findIndex(r => r.garment === garment);
    // A design's typed sport ("Custom…") is the row's sport.
    const typed = customName((p.design as Loose | undefined)?.sportName);
    const sport = (fallback: string) => typed || (options.sports.some(s => s.id === p.sport) ? p.sport : fallback);
    // "The garment it names (or a new one)" (LINKTEST 2026-11-13: a netball dress went on the empty Rugby League Jersey
    // row and was ordered as jerseys): an empty row of another garment becomes the design's garment; else a new row.
    let switched = false;
    // A dress's sizes are womens sizes (W8 to W24).
    const dressFit = p.garment === 'netball-dress' ? { fit: 'womens' } : {};
    if (i < 0 && target === 'auto') { i = rows.findIndex(r => !r.project_id && !sum(r.sizes) && !r.players.length && !r.file_ids.length && !r.wanted); switched = i >= 0; }
    if (i < 0) {
      if (rows.length >= MAX_ROWS) return `A form can have up to ${MAX_ROWS} garments.`;
      rows.push(newRow({ garment, sport: sport(rows.at(-1)?.sport ?? firstSport), project_id: p.id, open: true, ...dressFit }));
      i = rows.length - 1;
    } else rows[i] = { ...rows[i], project_id: p.id, open: true, ...(switched ? { garment, sport: sport(rows[i].sport), label: '', custom: false, ...dressFit } : {}) };
    setForm(f => ({ ...f, rows }));
    return `${rowName(rows[i], options, p)} now uses “${p.name}”.`;
  }

  /* ------------------------------------------------------------------------------ review and confirm */
  reviewRef.current = review;
  /** Artwork for the whole order counts (files that are not the order sheet). */
  function hasArt() { return filesRef.current.some(f => f.kind !== 'order_form'); }
  /** Step 1 → step 2: the garments, sizes and artwork are checked here; the details on step 2, before Approve. */
  async function review() {
    // An upload still running: wait for it (its artwork counts once it is in).
    if (uploadsRef.current.some(u => u.status === 'uploading')) { onNotice('Wait for your files to finish uploading, then continue.'); return; }
    const all = validate(formRef.current, options, hasArt());
    const problems = Object.fromEntries(Object.entries(all).filter(([k]) => pageOf(k) === 0));
    setTried(Object.keys(problems).length > 0); setErrors(problems);
    if (Object.keys(problems).length) {
      setPage(0, false);
      // Missing artwork (e.g. Review & Approve from the Order Assistant): its message, at the foot of a long section,
      // is brought to the middle of the screen, not hidden under 3DEEZI ASSIST on a phone.
      setTimeout(() => { const first = document.querySelector<HTMLElement>('.op-page [aria-invalid="true"], .op-page .has-error'); (first?.id === 'of-artwork' ? first.querySelector<HTMLElement>('[role="alert"]') ?? first : first)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); (first?.matches('input,select,textarea') ? first : first?.querySelector<HTMLElement>('input,select,button'))?.focus({ preventScroll: true }); }, 30);
      return;
    }
    if (!userRef.current) { needSignIn('review'); return; }
    if (busyUploads) { onNotice('Wait for your files to finish uploading, then review the order.'); return; }
    setSubmitError('');
    setApproved(false);
    setStep('review');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    void saveDraft(true);
  }
  async function confirm() {
    if (submitLock.current) return;
    const problems = validate(formRef.current, options, hasArt());
    if (Object.keys(problems).length) {
      setErrors(problems); setTried(true);
      // Step 1 problems go back to the garments; the details are on this page (step 2).
      if (Object.keys(problems).some(k => pageOf(k) === 0)) { setStep('form'); setPage(0, false); return; }
      setTimeout(() => { const first = document.querySelector<HTMLElement>('#of-contact [aria-invalid="true"], #of-contact .has-error'); first?.scrollIntoView({ behavior: 'smooth', block: 'center' }); first?.focus?.(); }, 60);
      return;
    }
    if (!userRef.current) { needSignIn('review'); return; }
    submitLock.current = true; setSubmitting(true); setSubmitError('');
    try {
      if (savePromise.current) await savePromise.current.catch(() => null);
      // ONE key for this submission (orderApi keeps it for the tab): a retry or a second click gets the same order back.
      const scope = `form-${draftRef.current ?? 'new'}`, key = idempotencyKey(scope);
      const fields = toOrderFields(formRef.current, options.sizes);
      const placed = draftRef.current ? await orderApi.submitDraft(draftRef.current, key, fields) : await orderApi.submit({ source: 'form', ...fields }, key);
      clearIdempotencyKey(scope);
      writeStore(userRef.current?.id ?? null, null);
      touched.current = false;
      setDraftId(null); draftRef.current = null; setFiles([]); setUploads([]);
      setOrder(placed); setStep('done');
      // Approve & continue to payment made the order and its invoice: on to COMPLETE YOUR PAYMENT once that page is live (else Order sent).
      const payPage = paymentPath(placed);
      if (payPage) { navigate(payPage); return; }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      const err = e as ApiError;
      if (err.status === 422) { const sp = serverProblems(err); setErrors(sp); setTried(true); if (Object.keys(sp).some(k => pageOf(k) === 0)) { setStep('form'); setPage(0, false); } onNotice('Please check the details marked in red.'); }
      else if (err.status === 404 && draftRef.current) setSubmitError('This draft was already sent or deleted. Check My Orders before sending it again.');
      else setSubmitError(err.message);
    } finally { submitLock.current = false; setSubmitting(false); }
  }
  function setPage(n: number, scroll = true) {
    setPageState(n);
    if (scroll) requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
  }
  /** Continue: this screen's checks first (the review still checks everything). */
  function goTo(target: number) {
    if (target <= page) { setPage(target); return; }
    if (target >= 1) { void review(); return; }
    const problems = validate(formRef.current, options, hasArt());
    // Contact and delivery may wait until Review (client 2026-11-05: "too much info to input"): only the garments
    // and sizes are needed to go on; the review still checks everything.
    const bad = Object.keys(problems).filter(k => pageOf(k) < target && pageOf(k) > 0);
    if (bad.length) {
      setTried(true); setErrors(problems);
      setPage(Math.min(...bad.map(pageOf)), false);
      setTimeout(() => { const first = document.querySelector<HTMLElement>('.op-page [aria-invalid="true"], .op-page .has-error'); first?.scrollIntoView({ behavior: 'smooth', block: 'center' }); (first?.matches('input,select,textarea') ? first : first?.querySelector<HTMLElement>('input,select,button'))?.focus({ preventScroll: true }); }, 30);
      return;
    }
    setPage(target);
  }
  /**
   * "Fill my order" (ORDERPASTE, client 2026-11-13): the pasted or typed text read on the server (3DEEZI AI when signed
   * in, the built-in reading otherwise; this page's own for a size list when the server can't be reached), pasted
   * screenshots, photos and files read by 3DEEZI AI as order forms. The garments, sizes and players fill the form;
   * a size list naming no garment ("XS x 3, S x 5") goes on the garment already on the form; the team, contact, date
   * and delivery written in the text fill the empty fields. What was filled is listed, and what to check under it.
   */
  async function fillFromPaste() {
    const text = notesText.trim();
    if (!text && !noteFiles.length) { setBuilding({ busy: false, text: 'Paste or type your order first (e.g. “XS x 3, S x 5, M x 5”), or add a screenshot or file of it.' }); return; }
    if (noteFiles.length && !userRef.current) { authRef.current(); return; }
    setBuilding({ busy: true, text: userRef.current ? '3DEEZI AI is reading your order…' : 'Reading your order…' });
    const read: { items: Loose[]; unknown: string[]; unsized: Loose[]; form: FillReply['form'] | null; ai: boolean; named: boolean; status: FillReply['ai'] | null } =
      { items: [], unknown: [], unsized: [], form: null, ai: false, named: noteFiles.length > 0, status: null };
    try {
      if (text) {
        const r = await fillOrder(text, options.sizes);
        // The built-in reader names a product on another garment's row itself ("Netball dress" on a singlet row): kept.
        read.items.push(...((Array.isArray(r.items) ? r.items : []) as Loose[]).map(it => ({ ...it, keepLabel: true })));
        // A garment read with no sizes ("5 hoodies") is built as a row and asked for its sizes below, not "not read".
        read.unsized.push(...((Array.isArray(r.unsized) ? r.unsized : []) as Loose[]).filter(u => u && typeof u === 'object'));
        const asked = new Set(read.unsized.map(u => String(u.text ?? '')));
        read.unknown.push(...((Array.isArray(r.unknown) ? r.unknown : []) as string[]).filter(u => !asked.has(u)));
        read.form = r.form ?? null; read.ai = r.source === 'ai'; read.named = read.named || r.garment_named !== false; read.status = r.ai;
      }
      if (noteFiles.length) {
        const id = await ensureDraft();
        if (!id) throw new Error('The draft could not be saved.');
        const ids: number[] = [];
        for (const f of noteFiles) { const done = await uploadOrderFile(id, f, 'order_form'); ids.push(done.id); setFiles(fs => [...fs.filter(x => x.id !== done.id), done]); }
        const d = await orderApi.readDraft(id);
        for (const sgg of d.suggested ?? []) if (ids.includes(sgg.file_id)) {
          read.items.push(...((sgg.items ?? []) as Loose[])); read.unknown.push(...(sgg.unknown ?? []));
          if (sgg.source === 'ai') { read.ai = true; read.form ??= sgg.form ?? null; }
        }
      }
    } catch (e) { setBuilding({ busy: false, text: (e as Error).message || 'Your order could not be read. Try again.' }); return; }
    // The form as it is now (changes made while it was read stay), for the fill and for Undo; the garment the last fill
    // put its sizes on as it was before that (a new fill replaces the last one).
    const before = formRef.current, prev = notesFilled.current;
    const base: FormState = prev ? { ...before, rows: before.rows.map(r => (r.key === prev.key ? { ...r, ...prev.was } : r)) } : before;
    let built: Row[] = read.items.filter(it => it && typeof it === 'object').slice(0, MAX_ROWS).map(it => {
      const sizes = cleanSizes((it.sizes ?? {}) as Record<string, number>, options.sizes);
      const players: Loose[] = Array.isArray(it.players) ? it.players : [];
      const garment = options.garments.some(g => g.id === it.garment) ? String(it.garment) : 'jersey';
      const sets = new Set(Object.keys(sizes).map(sizeFit));
      return newRow({ garment, sport: typeof it.sport === 'string' && it.sport ? it.sport : formRef.current.rows[0]?.sport || firstSport,
        fit: typeof it.fit === 'string' && it.fit ? it.fit : sets.size === 1 ? [...sets][0] : 'mens', sizes, open: true,
        label: (garment !== it.garment || it.keepLabel) && typeof it.label === 'string' ? it.label.slice(0, 60) : '',
        players: players.slice(0, MAX_PLAYERS).map(p => ({ key: makeKey('p'), name: String(p?.name ?? '').slice(0, 40), number: String(p?.number ?? '').replace(/\D/g, '').slice(0, 3), size: String(p?.size ?? '') })) });
    });
    // "5 hoodies": a row with no sizes yet, its quantity shown until the sizes are added, and asked in the check list.
    const noSizes: string[] = [];
    for (const u of read.unsized.slice(0, Math.max(0, MAX_ROWS - built.length))) {
      const garment = options.garments.some(g => g.id === u.garment) ? String(u.garment) : 'other';
      const label = typeof u.label === 'string' ? u.label.slice(0, 60) : garment === 'other' ? String(u.name ?? u.text ?? '').slice(0, 60) : '';
      const wanted = Math.max(1, Math.min(10000, Math.floor(Number(u.qty) || 1)));
      // A dress's sizes are womens sizes (W8 to W24).
      const row = newRow({ garment, label, sport: typeof u.sport === 'string' && u.sport ? u.sport : formRef.current.rows[0]?.sport || firstSport,
        fit: typeof u.fit === 'string' && u.fit ? u.fit : labelProduct({ garment, label }) ? 'womens' : 'mens', sizes: {}, open: true, wanted });
      built.push(row);
      const size = String(u.size ?? '').trim();
      noSizes.push(`${rowName(row, options)} × ${wanted}: ${size ? `size “${size}” is not one of our sizes, please choose the sizes` : 'no sizes given, please add them'}`);
    }
    const signInHint = read.status === 'sign_in' ? 'Sign in and 3DEEZI AI reads anything you paste: notes in any words, lists and screenshots.' : undefined;
    if (!built.length) { setBuilding({ busy: false, text: 'No garments or sizes found. Try “XS x 3, S x 5, M x 5” or a list like “Smith 7 M”.', check: read.unknown, hint: signInHint }); return; }
    // No garment named ("XS x 3, S x 5 …", order 537): the sizes go on the garment already on the form (its design and
    // sport stay), the one the last fill used, else the first with no sizes yet.
    const into = !read.named && built.length === 1 && sum(built[0].sizes) > 0
      ? base.rows.find(r => r.key === prev?.key && !sum(r.sizes) && !r.players.length) ?? base.rows.find(r => !sum(r.sizes) && !r.players.length && !notesBuilt.current.has(r.key))
      : undefined;
    const intoPatch: Partial<Row> | null = into ? (() => {
      const sets = new Set(Object.keys(built[0].sizes).map(sizeFit));
      // The row's fit follows the sizes pasted (mens sizes on a womens row are mens; a unisex row stays unisex).
      const fit = sets.size === 1 ? [...sets][0] : null;
      return { sizes: built[0].sizes, players: built[0].players.length ? built[0].players : into.players, open: true, wanted: undefined, ...(fit && !(fit === 'mens' && into.fit === 'unisex') ? { fit } : {}) };
    })() : null;
    if (into) built = [];
    // Team, contact, date and delivery written in the text (3DEEZI AI): only the empty fields.
    const details: string[] = [];
    const withDetails = (f: FormState): FormState => {
      const w = read.form;
      if (!w) return f;
      const contact = { ...f.contact }, delivery = { ...f.delivery };
      const take = <K extends keyof typeof contact>(k: K, v: string | undefined, name: string) => { if (v && !contact[k].trim()) { contact[k] = v as (typeof contact)[K]; details.push(name); } };
      take('team_name', w.team_name, 'team name'); take('contact_name', w.contact_name, 'contact name'); take('contact_email', w.contact_email, 'email'); take('phone', w.phone, 'mobile');
      if (w.needed_by && !delivery.needed_by && w.needed_by >= new Date().toISOString().slice(0, 10)) { delivery.needed_by = w.needed_by; details.push('date required'); }
      const empty = !delivery.street.trim() && !delivery.suburb.trim() && !delivery.postcode.trim();
      if (w.delivery === 'pickup' && empty) { delivery.delivery = 'pickup'; details.push('pick up'); }
      else if (empty && w.address && (w.address.street || w.address.suburb || w.address.postcode)) {
        for (const k of ['street', 'suburb', 'state', 'postcode', 'country'] as const) if (w.address[k]) delivery[k] = w.address[k].slice(0, k === 'street' ? 200 : 80);
        delivery.delivery = 'deliver'; details.push('delivery address');
      }
      return { ...f, contact, delivery };
    };
    const withBuilt = (f: FormState): FormState => {
      const kept = f.rows.filter(r => !notesBuilt.current.has(r.key) && (r.key === into?.key || sum(r.sizes) > 0 || r.project_id || r.players.length))
        .map(r => (r.key === into?.key && intoPatch ? { ...r, ...intoPatch } : r));
      return withDetails({ ...f, rows: [...kept, ...built].slice(0, MAX_ROWS), notes: f.notes || (text ? `From my notes:
${text}`.slice(0, 4000) : f.notes) });
    };
    // What is still missing is checked on the form as filled (not the one from before).
    details.length = 0;
    const builtForm = withBuilt(base);
    setForm(builtForm);
    notesBuilt.current = new Set(built.map(r => r.key));
    notesFilled.current = into ? { key: into.key, was: { sizes: into.sizes, players: into.players, fit: into.fit, open: into.open, wanted: into.wanted } } : null;
    setNoteFiles([]);
    const changed = builtForm.rows.filter(r => r.key === into?.key || built.some(b => b.key === r.key));
    const count = changed.reduce((n, r) => n + (sum(r.sizes) || (r.wanted ?? 0)), 0);
    const lines = changed.map(r => `${rowName(r, options, projects?.find(p => p.id === r.project_id))}: ${sum(r.sizes) ? `${sizesText(r.sizes, options.sizes)} (${sum(r.sizes)})` : `${r.wanted ?? 0}, sizes to add`}${r.players.length ? ` · ${r.players.length} player${r.players.length === 1 ? '' : 's'}` : ''}`);
    // Straight on to the filled garments (client 394): Details already typed stays; what is still missing is listed, not blocking.
    const plain = (k: string) => {
      const row = k.match(/^items\.(\d+)\.(\w+)/);
      if (row) return `${row[2] === 'players' ? 'players' : 'sizes'} for garment ${Number(row[1]) + 1}`;
      return k === 'artwork' ? 'your logo or design (artwork)' : k === 'items' ? 'garments' : k === 'general' ? 'order details' : k.replace(/_/g, ' ');
    };
    const missing = [...new Set(Object.keys(validate(builtForm, options, hasArt())).filter(k => pageOf(k) === 0).map(plain))];
    setBuilding({ busy: false, built: true, text: `Filled your order: ${count} garment${count === 1 ? '' : 's'}${read.ai ? ', read by 3DEEZI AI' : ''}. Check it below, then continue.`,
      lines, details: [...details], undo: before, check: read.unknown, missing, noSizes, hint: read.unknown.length ? signInHint : undefined });
    setPage(1, false);
    requestAnimationFrame(() => builtCard.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  }
  /** Undo the last fill: the form as it was before it. */
  function undoFill() {
    if (!building.undo) return;
    setForm(building.undo);
    notesBuilt.current = new Set(); notesFilled.current = null;
    setBuilding({ busy: false });
  }
  /** Ctrl+V of a screenshot (or copied picture files) into the paste box: kept to be read with the text. */
  function onPasteFiles(e: React.ClipboardEvent) {
    const list = Array.from(e.clipboardData?.files ?? []).filter(f => f.type.startsWith('image/') || /\.(pdf|xlsx|xls|csv|ods|docx?|txt)$/i.test(f.name));
    if (!list.length) return;
    if (!e.clipboardData.getData('text/plain')) e.preventDefault();
    const named = list.map((f, i) => (f.name && f.name !== 'image.png' ? f : new File([f], `screenshot-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}${i ? `-${i + 1}` : ''}.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, { type: f.type })));
    setNoteFiles(p => [...p, ...named].slice(0, 4));
  }
  /**
   * Edit Order / Review & Approve from the Order Assistant (?assistant={token}, task TL-3): its collated rows (a row
   * per design, garment and fit, named by the design; "any sport": a reunion is no rugby order) replace the empty
   * ones; the team name is its title when empty.
   */
  const assistantToken = params.get('assistant');
  const assistantReview = params.get('review') === '1';
  const assistantDone = useRef(false);
  useEffect(() => {
    if (!assistantToken || assistantDone.current || !user) return;
    assistantDone.current = true;
    orderApi.assistantOrder(assistantToken).then(o => {
      const items = o.analysis?.items ?? [];
      if (!items.length) return;
      const built = items.slice(0, MAX_ROWS).map(it => newRow({
        garment: options.garments.some(g => g.id === it.garment) ? it.garment : 'other', sport: '',
        fit: it.fit || 'mens', sizes: cleanSizes(it.sizes, options.sizes), label: (it.label || '').slice(0, 60), open: false,
      }));
      setForm(f => ({ ...f, rows: [...f.rows.filter(r => sum(r.sizes) > 0 || r.project_id || r.players.length), ...built].slice(0, MAX_ROWS),
        contact: { ...f.contact, team_name: f.contact.team_name || (o.title || '').slice(0, 120) } }));
      const next = new URLSearchParams(params); next.delete('assistant'); next.delete('review'); setParams(next, { replace: true });
      onNotice(`Added ${built.length} garment rows (${o.analysis?.totals.garments ?? 0} garments) from the Order Assistant.`);
      if (assistantReview) setTimeout(() => void reviewRef.current?.(), 50); else setPage(1);
    }).catch(() => onNotice('The Order Assistant’s order could not be opened. Try again from the Order Assistant.'));
  }, [assistantToken, user]);

  /** "Have an order sheet?": the same reading as Upload order (OrderFormReader); its sizes come into the garments. */
  async function addSheet(file: File) {
    const ext = (file.name.split('.').pop() ?? '').toLowerCase();
    if (!SHEET_TYPES.includes(ext)) { onNotice('Choose a PDF, Excel (.xlsx, .xls) or CSV order sheet.'); return; }
    if (file.size > 25600 * 1024) { onNotice('Files can be up to 25 MB.'); return; }
    if (!userRef.current) { authRef.current(); return; }
    setSheet({ name: file.name, state: 'uploading' });
    const id = await ensureDraft();
    if (!id) { setSheet({ name: file.name, state: 'error', text: 'The draft could not be saved.' }); return; }
    try {
      const done = await uploadOrderFile(id, file, 'order_form');
      setFiles(fs => [...fs.filter(f => f.id !== done.id), done]);
      setSheet(null);
      const items = (done.suggested?.items ?? []).map(it => ({ garment: it.garment || null, sport: it.sport ?? null, fit: it.fit ?? null, sizes: it.sizes ?? {} }));
      if (items.length) { const r = applySizes(items, 'auto'); onNotice(r.text); }
      else onNotice(ext === 'pdf' ? 'Order sheet added. 3DEEZI reads a PDF sheet for you: check the sizes in Review.' : 'Order sheet added, but no sizes were found in it. Add them under Garments.');
    } catch (e) { setSheet({ name: file.name, state: 'error', text: (e as Error).message }); }
  }
  function startAnother() {
    const next = freshForm(firstSport);
    if (user) next.contact = { ...next.contact, contact_name: user.name, contact_email: user.email };
    formRef.current = next; setFormState(next); touched.current = false;
    setSaved({ at: null, snapshot: '' }); setOrder(null); setTried(false); setErrors({}); setStep('form'); setPageState(0); setQuote({ data: null, loading: false, error: '' });
    window.scrollTo({ top: 0 });
  }

  // The price for the review step (payments-api.md §3), again when the delivery, extras or discount code change.
  // Only where prices are switched on (GET /pricing/options answers); otherwise the review says 3DEEZI confirms it.
  const pricingKey = JSON.stringify(form.pricing);
  // Deliver / Pick up and the country are chosen on the review too: a new choice prices again (QA10 2026-11-11: picked
  // up, the review still added the Australia shipping that the pay page then left out).
  const destinationKey = choiceDestination(form.delivery) ?? '';
  useEffect(() => {
    if (step !== 'review' || !pricingOptions) { setQuote({ data: null, loading: pricingOptions === undefined && step === 'review', error: '' }); return; }
    let live = true;
    const fields = toOrderFields(formRef.current, options.sizes);
    // Rows using a design made as a sport's garment are priced under that name ("Netball bibs"), as the order will be;
    // only rows of that garment (the server's rule, OrderSubmission).
    const items = fields.items.map((item, i) => {
      const r = formRef.current.rows[i];
      const product = r && r.garment !== 'other' && r.project_id ? designName(projects?.find(p => p.id === r.project_id), r.garment) : '';
      return product && !item.label ? { ...item, label: product.slice(0, 60) } : item;
    });
    // As the order will be priced: the review's destination, else Deliver / Pick up and the country (as the server does).
    const choice = choiceDestination(formRef.current.delivery);
    // Picked up: never a "Delivery to" region (it is never charged shipping, the server's rule too).
    const withChoice = (p: PricingChoice) => (choice === 'PICKUP' ? { ...p, destination: choice } : p.destination || !choice ? p : { ...p, destination: choice });
    setQuote(q => ({ ...q, loading: true, error: '' }));
    const t = setTimeout(() => {
      api<Quote>('/pricing/quote', { method: 'POST', body: JSON.stringify({ items, pricing: withChoice(fields.pricing ?? {}), ...(choice === 'PICKUP' ? { delivery: 'pickup' } : {}) }) })
        .then(q => { if (live) setQuote({ data: q, loading: false, error: '' }); })
        .catch(e => { if (live) setQuote({ data: null, loading: false, error: [0, 404, 405].includes((e as ApiError).status) ? '' : (e as Error).message }); });
    }, 200);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, pricingKey, destinationKey, pricingOptions, projects]);
  useEffect(() => { if (step === 'review' && pricingOptions === undefined) api<PricingOptions>('/pricing/options').then(setPricingOptions).catch(() => setPricingOptions(null)); }, [step, pricingOptions]);

  /* ------------------------------------------------------------------------------ what the side shows */
  const totalQty = form.rows.reduce((n, r) => n + sum(r.sizes), 0);
  const summaryRows: SummaryRow[] = useMemo(() => {
    const groups = new Map<string, { label: string; qty: number; missing: number; wanted: number }>();
    for (const row of form.rows) {
      const r = shownRow(row, projects?.find(p => p.id === row.project_id));
      const key = r.garment === 'other' ? `other:${r.label.trim().toLowerCase()}` : labelProduct(r) || r.designName ? `${r.garment}:${rowWord(r, 2)}` : r.garment;
      const g = groups.get(key) ?? { label: typeLabel(r), qty: 0, missing: 0, wanted: 0 };
      const n = sum(r.sizes);
      // "5 hoodies" read with no sizes: counted as wanted until the sizes are added.
      g.qty += n; if (!n) { g.missing++; g.wanted += r.wanted ?? 0; }
      groups.set(key, g);
    }
    return [...groups.entries()].map(([key, g]) => ({ key, label: g.label, ...(g.qty && !g.missing ? { value: g.qty } : {}), pending: g.qty + g.wanted ? `${g.qty + g.wanted} · sizes needed` : 'Sizes needed' }));
  }, [form.rows, projects]);
  const problems = useMemo(() => validate(form, options, files.some(f => f.kind !== 'order_form')), [form, options, files]);
  const hint = !form.rows.length ? 'Add a garment to start your order.'
    : form.rows.some(r => !sum(r.sizes)) ? 'Complete garment quantities before review.'
    : problems.artwork ? 'Add your artwork before review.'
    // Step 2 asks the details (name, date required, email, mobile, address).
    : `Ready for step 2: ${totalQty} ${totalQty === 1 ? 'piece' : 'pieces'}.`;
  const hintTone = Object.keys(problems).some(k => pageOf(k) === 0) ? 'info' : 'ok';
  // Section 1 follows what is typed now (a fixed field loses its message at once); the rest as last checked.
  const shownErrors: Record<string, string | undefined> = tried ? { ...errors, ...Object.fromEntries(['contact_name', 'contact_email', 'team_name', 'phone'].map(k => [k, problems[k]])) } : {};
  const describe = () => {
    const f = formRef.current, names = (r: Row) => projects?.find(p => p.id === r.project_id)?.name;
    return [
      `ORDER FORM (/orders/new, the customer's Create Order Form; not the Artboard). Step: ${step === 'review' ? 'REVIEW & APPROVE ORDER (final mockups, garments, sizes table, delivery & notes; ticking the confirm box enables Approve & continue to payment, which places the order; Back to Edit returns to the form)' : step === 'done' ? 'order sent' : 'filling it in'}.`,
      `Team / organisation: ${f.contact.team_name.trim() || '(empty)'}. Contact name ${f.contact.contact_name.trim() ? 'filled' : 'empty'}, email ${f.contact.contact_email.trim() ? 'filled' : 'empty'}, phone ${f.contact.phone.trim() ? 'filled' : 'empty'}.`,
      `Garments (${f.rows.length}):`,
      ...f.rows.map((r, i) => `${i + 1}. ${rowName(r, options)}, ${options.fits.find(x => x.id === r.fit)?.name ?? 'no fit'}, ${r.project_id ? `saved design "${names(r) ?? r.project_id}"` : 'no saved design'}, sizes: ${sizesText(r.sizes, options.sizes) || 'not filled yet'}${r.players.length ? `, ${r.players.length} player names` : ''}.`),
      `Made by: ${madeByName}${suppliers.length > 1 ? ` (choices: ${suppliers.map(s => s.name).join(', ')}; the "Made by" box in section 1)` : ''}.`,
      `Artwork files: ${files.length}. Design instructions: ${f.notes.trim() ? 'written' : 'empty'}. Draft ${draftRef.current ? 'saved in the account' : 'not saved to the account yet'}.`,
      'On this page: the PASTE YOUR ORDER HERE box at the top takes anything pasted or typed (notes like "XS x 3, S x 5", names with numbers and sizes, cells copied from Excel, a screenshot with Ctrl+V or Add a screenshot, photo or file) and FILL MY ORDER fills the garments, sizes and players by itself (3DEEZI AI when signed in), lists what was filled, what to check, and has Undo; + ADD GARMENT adds a garment; "Add sizes" opens its size boxes, chosen by the Fit (Mens and Unisex XS to 4XL, "+ 5XL–8XL" for more; Womens W8 to W20, "+ W22, W24"; Kids 6Y to 16Y, "+ 2Y, 4Y"); "+ Womens sizes" / "+ Kids sizes" under a garment adds the same garment in that fit; the 3DEEZI Assist card has "Help me add sizes" (type e.g. "12 jerseys: 2 S, 4 M, 6 L") and "Use one of my saved designs"; "+ Add player names & numbers" takes a list (Paste from Excel); section 3 takes logos and artwork and the design instructions; Save draft keeps it in the account; REVIEW ORDER opens REVIEW & APPROVE ORDER with the mockups, sizes and price, then the confirm box and Approve & continue to payment place it and give a 3DZ- reference.',
    ].join('\n').slice(0, 2900);
  };

  const statusText = saving ? 'Saving…' : !user ? (touched.current ? 'Kept on this device · sign in to save it to your account' : '')
    : saveError ? `Not saved: ${saveError}` : saved.at ? (dirty ? 'Unsaved changes · kept on this device' : `Draft saved ${new Date(saved.at).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })}`)
    : touched.current ? 'Not saved to your account yet · kept on this device' : '';

  const artFiles = files.filter(f => f.kind !== 'order_form');
  // One logo covers the whole order (QA8): the artwork kept for no one garment, else the order's only artwork, is used by
  // every garment with no design or artwork of its own (never asked for each garment).
  const looseArt = artFiles.filter(f => !form.rows.some(r => r.file_ids.includes(f.id)));
  const orderArt = looseArt.length ? looseArt : artFiles.length === 1 ? artFiles : [];
  const usesOrderArt = (r: Row) => !r.project_id && !artFiles.some(f => r.file_ids.includes(f.id)) && orderArt.length > 0;
  const sheets = files.filter(f => f.kind === 'order_form');
  const dropItems: UploadItem[] = [
    ...artFiles.map(f => { const row = form.rows.find(r => r.file_ids.includes(f.id)); return { id: `f${f.id}`, name: f.name, size: f.size, status: 'done' as const, preview: f.thumb ?? previews.current.get(f.id) ?? null, ...(row ? { note: orderArt.includes(f) && form.rows.some(usesOrderArt) ? 'for the whole order' : `for ${rowName(row, options)}` } : {}) }; }),
    ...uploads.map(u => { const row = u.rowKey ? form.rows.find(r => r.key === u.rowKey) : null; return { ...u, ...(row ? { note: `for ${rowName(row, options)}` } : {}) }; }),
  ];
  const playersRow = form.rows.find(r => r.key === playersFor) ?? form.rows.find(r => ['jersey', 'tee', 'singlet', 'polo', 'hoodie'].includes(r.garment)) ?? form.rows[0];
  const playerCount = form.rows.reduce((n, r) => n + r.players.length, 0);

  /* ------------------------------------------------------------------------------ the screen */
  if (step === 'done' && order) {
    // The invoice made for the order (payments-api.md §2): "Pay now" only while one can be paid (none while payments are off).
    const pay: Payment | null = order.invoice ?? order.payment ?? null;
    const payable = !!pay?.invoice_number && !!pay.can_pay;
    return <OrderPageLayout className="of-page of-ai is-done"
      header={<>{aiBackground}<ReviewApproveHeader step="sent" firstStep="Order details" subtitle="Thank you. Your order is with the 3DEEZI team." /></>}
      main={<OrderSentPanel number={order.number} name={user?.name.split(' ')[0]} message="We’ll check your order and send you the design to approve. You can follow every step in My Orders."
        onView={() => navigate(`/orders?order=${order.id}`, { state: { order: order.id, number: order.number } })}
        pay={payable ? { label: <><CreditCard size={18} /> Pay now{pay!.amount_due != null ? ` · ${money(String(pay!.amount_due), pay!.currency || 'AUD')}` : ''}</>, onClick: () => navigate(`/invoices/${encodeURIComponent(pay!.invoice_number!)}`) } : null}
        note={pay?.status === 'quote_required' ? <p className="ora-sent-note"><Info size={16} /> We’re confirming your price and will send your invoice when it’s ready.</p> : null}
        another={{ label: 'Start another order', onClick: startAnother }} />} />;
  }

  const reviewing = step === 'review';
  // REVIEW & APPROVE ORDER (client design 2026-10-22, components/OrderReviewApprove.tsx): read only; Back to Edit returns to the form.
  if (reviewing) {
    const c = form.contact;
    const designRow = form.rows.find(r => r.project_id && projects?.some(p => p.id === r.project_id));
    const designProject = designRow ? projects?.find(p => p.id === designRow.project_id) ?? null : null;
    const back = designRow?.players.find(p => p.name.trim() || p.number);
    const reviewDesign: ReviewDesign | null = designProject ? { id: `${designProject.id}:${designProject.updated_at}`, name: designProject.name, garment: designProject.garment, design: designProject.design as ReviewDesign['design'], thumbnail: designProject.thumbnail, back: back ? { name: back.name.trim(), number: back.number } : null } : null;
    const garments: ReviewGarment[] = form.rows.map(r => {
      const project = projects?.find(p => p.id === r.project_id), d = project?.design as Loose | undefined;
      const fit = options.fits.find(f => f.id === r.fit)?.name, own = files.some(f => r.file_ids.includes(f.id)) || usesOrderArt(r);
      return {
        key: r.key, garment: r.garment, name: rowName(r, options, project), column: typeLabel(shownRow(r, project)),
        sub: [fit ? `${fit} fit` : '', project ? `Design: ${project.name}` : r.project_id ? 'Saved design' : own ? 'Your artwork' : ''].filter(Boolean).join(' · '),
        colours: project ? [d?.main, d?.secondary] : [],
        // A full kit's rows (jersey, shorts) show their own garment; a single-garment design shows its saved picture.
        thumb: (project && project.garment !== 'fullkit' ? projectPicture(project) : null) ?? rowPicture(r) ?? projectPicture(project),
        sizes: cleanSizes(r.sizes, options.sizes),
        players: r.players.filter(p => p.name.trim() || p.number).map(p => ({ name: p.name.trim(), number: p.number, size: p.size })),
      };
    });
    const reviewFiles: ReviewFile[] = files.map(f => ({ id: f.id, name: f.name, kind: f.kind, extension: f.extension, size: f.size, thumb: f.thumb, preview: previews.current.get(f.id) ?? null, download: f.download }));
    // The rows as the order takes them (with the row key and its artwork), for the layout rule and the per-garment sections.
    const reviewRows: ReviewRow[] = form.rows.map(r => ({ key: r.key, garment: r.garment, sport: r.sport || null, fit: r.fit || null, label: r.label.trim() || null, project_id: r.project_id,
      sizes: cleanSizes(r.sizes, options.sizes), players: r.players.filter(p => p.name.trim() || p.number).map(p => ({ name: p.name.trim(), number: p.number, size: p.size || null })), file_ids: r.file_ids }));
    const layout = layoutFor(reviewRows);
    const priced = quote.data?.status === 'priced';
    const toForm = (id?: string) => {
      setStep('form');
      setPageState(0);
      requestAnimationFrame(() => requestAnimationFrame(() => (id ? document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) : window.scrollTo({ top: 0, behavior: 'smooth' }))));
    };
    return <OrderPageLayout className="of-page of-ai is-review"
      header={<>{aiBackground}<ReviewApproveHeader step="review" firstStep="Garments & artwork" layout={layout} /></>}
      main={<>
{<div id="of-contact"><ContactDetailsCard number={1} title="Your details" team={false} value={form.contact} onChange={contact => setForm(f => ({ ...f, contact }))} errors={shownErrors} phone={{ label: 'Mobile', placeholder: 'e.g. 0412 345 678', required: true }}>
        <DeliveryFieldsCard value={form.delivery} errors={(tried ? problems : {}) as DeliveryErrors} leadWeeks={leadWeeks} onChange={next => setForm(f => ({ ...f, delivery: { ...f.delivery, ...next },
          // A "Delivery to" chosen on the review was for the earlier Deliver / Pick up or country: the price follows the new one.
          pricing: ('delivery' in next || 'country' in next) && f.pricing.destination ? withoutDestination(f.pricing) : f.pricing }))} />
      </ContactDetailsCard></div>}
<OrderReviewApprove garments={garments} confirmationLinks={draftId ? () => orderApi.confirmationLinks(draftId) : undefined} shareLink={draftId ? () => orderApi.confirmationLinks(draftId, true, true).then(l => l.pdf) : undefined} sizeOrder={options.sizes} design={reviewDesign} artwork={reviewFiles} files={reviewFiles} filesLabel="Artwork"
        layout={layout} rows={reviewRows} projects={projects} options={options} quote={quote.data as unknown as PayQuote | null} quoteLoading={quote.loading} quoteError={quote.error}
        onEditGarment={i => { const row = form.rows.filter(r => sum(r.sizes) > 0)[i]; if (row) updateRow(row.key, { open: true }); toForm('of-garments'); }}
        onDownload={f => { const file = files.find(x => x.id === f.id); if (file) orderApi.download(file).catch(e => onNotice(`Couldn’t download ${file.name}: ${(e as Error).message}`)); }}
        fetchFile={f => fetchFile(String(f.download))}
        delivery={{ contactName: c.contact_name, team: c.team_name, email: c.contact_email, phone: c.phone, phoneProblem: c.phone.trim() && !validMobile(c.phone) ? MOBILE_MESSAGE : null,
          neededBy: form.delivery.needed_by, dateOptional: true, neededByText: form.delivery.needed_by ? dateText(form.delivery.needed_by) : '', method: form.delivery.delivery === 'pickup' ? 'pickup' : 'deliver',
          address: form.delivery.delivery === 'pickup' ? null : deliveryText(form.delivery), notes: form.notes, ...(suppliers.length > 1 ? { madeBy: madeByName } : {}) }}
        onEditDelivery={() => document.getElementById('of-contact')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
        onEditGarments={() => toForm('of-garments')}
        price={priced || (quote.loading && !quote.data) ? <PriceBreakdown quote={quote.data as unknown as PayQuote | null} loading={quote.loading} error={quote.error} /> : undefined}
        priceNote={quote.error ? `The price couldn’t be worked out (${quote.error}). 3DEEZI confirms it after review.` : quote.data?.reasons?.map(r => r.message).join(' ') || '3DEEZI confirms the price after review, before you pay anything.'}
        priceOptions={pricingOptions ? <PricingChoices value={form.pricing} onChange={pricing => setForm(f => ({ ...f, pricing }))} choice={choiceDestination(form.delivery)} shipping={quote.data?.shipping} /> : undefined}
        agreed={approved} onAgree={setApproved} busy={submitting} error={submitError}
        onBack={() => toForm()} onApprove={() => void confirm()} assistContext={describe} /></>} />;
  }
  const side = <>
    <OrderSummaryCard name={form.contact.team_name.trim() || 'Your team'} rows={summaryRows} empty="No garments added yet." hint={hint} tone={hintTone} />
    <AssistCard context={describe} actions={[
      { key: 'sizes', icon: <Shirt size={26} strokeWidth={1.6} />, label: 'Help me add sizes', open: assistOpen === 'sizes', onClick: () => setAssistOpen(o => (o === 'sizes' ? null : 'sizes')), panel: <SizesHelper rows={form.rows} options={options} onApply={applySizes} /> },
      { key: 'designs', icon: <Palette size={26} strokeWidth={1.6} />, label: 'Use one of my saved designs', open: assistOpen === 'designs', onClick: () => setAssistOpen(o => (o === 'designs' ? null : 'designs')), panel: <DesignsHelper rows={form.rows} options={options} projects={projects} signedIn={!!user} onSignIn={() => authRef.current()} onPick={applyDesign} /> },
    ]} />
  </>;

  const main = <>
      {!user && <div className="of-signin" role="note"><LogIn size={20} /><p><strong>Sign in to save and send your order.</strong> What you enter here is kept on this device.</p><button type="button" className="of-btn is-primary" onClick={() => authRef.current()}>Sign in</button></div>}
      {tried && shownErrors.general && <p className="of-general-error" role="alert"><TriangleAlert size={16} /> {shownErrors.general}</p>}
      {<section className="op-card of-notes of-paste-box" aria-labelledby="of-notes-title" data-testid="notes-box">
        <h2 id="of-notes-title"><ClipboardPaste size={20} /> Paste your order here</h2>
        <p className="op-hint">Paste or type it any way you like: “XS x 3, S x 5, M x 5…”, names with numbers and sizes, cells copied from Excel, or a screenshot (Ctrl+V). 3DEEZI AI fills in your order; you just check it.</p>
        <textarea className="op-input of-notes-text" rows={6} maxLength={20000} value={notesText} onChange={e => setNotesText(e.target.value)} onPaste={onPasteFiles}
          placeholder={'e.g. XS x 3, S x 5, M x 5, L x 5, XL x 8, 2XL x 8\nor a list of players: Smith 7 M, Jones 10 L'} aria-label="Paste your order here" data-testid="paste-text" />
        {noteFiles.length > 0 && <ul className="of-sheet-files" aria-label="Pictures and files to read">
          {noteFiles.map((f, i) => <li key={`f${i}`}>{f.type.startsWith('image/') ? <Camera size={15} /> : <FileUp size={15} />}<span>{f.name} · {f.type.startsWith('image/') ? 'picture' : 'order file'}</span><button type="button" onClick={() => setNoteFiles(l => l.filter((_, k) => k !== i))} aria-label={`Remove ${f.name}`}><X size={14} /></button></li>)}
        </ul>}
        <div className="of-notes-actions">
          <button type="button" className="of-btn is-primary of-fill-btn" onClick={() => void fillFromPaste()} disabled={building.busy} data-testid="build-form">{building.busy ? <LoaderCircle className="spin" size={18} /> : <Sparkles size={18} />} Fill my order</button>
          <label className="op-link of-paste-add" data-testid="notes-upload-file"><Paperclip size={16} /> Add a screenshot, photo or file<input type="file" hidden multiple accept=".pdf,.xlsx,.xls,.csv,.ods,.doc,.docx,.txt,image/*" onChange={e => { const l = Array.from(e.target.files ?? []); e.target.value = ''; setNoteFiles(p => [...p, ...l].slice(0, 4)); }} /></label>
        </div>
        {building.text && !building.built && <p className="of-notes-status" role="status" data-testid="notes-status">{building.text}</p>}
        {!building.built && ((building.check?.length ?? 0) > 0 || building.hint) && <div className="of-notes-check"><strong>Please check</strong><ul>
          {(building.check ?? []).slice(0, 8).map((l, i) => <li key={i}>Not read: “{l}”</li>)}{building.hint && <li>{building.hint}</li>}</ul></div>}
      </section>}
      {building.text && !building.busy && building.built && <div className="op-card of-notes-built" role="status" data-testid="notes-built" ref={builtCard}>
        <p className="of-notes-status"><CircleCheck size={18} className="is-ok" /> {building.text}</p>
        {building.lines && building.lines.length > 0 && <ul className="of-filled" data-testid="filled-lines">{building.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>}
        {building.details && building.details.length > 0 && <p className="of-filled-also">Also filled in: {building.details.join(', ')}.</p>}
        {((building.missing?.length ?? 0) + (building.noSizes?.length ?? 0) + (building.check?.length ?? 0) > 0 || building.hint) && <div className="of-notes-check" data-testid="notes-no-sizes"><strong>Please check</strong><ul>
          {(building.noSizes ?? []).map((l, i) => <li key={`n${i}`}>{l}</li>)}
          {(building.check ?? []).slice(0, 10).map((l, i) => <li key={`c${i}`}>{/[():]|^please check/i.test(l) ? l : `Not read: “${l}”`}</li>)}
          {building.missing && building.missing.length > 0 && <li>Still to add: {building.missing.join(', ')}.</li>}
          {building.hint && <li>{building.hint}</li>}</ul></div>}
        <div className="of-notes-actions">
          {building.undo && <button type="button" className="of-btn" onClick={undoFill} data-testid="undo-fill"><ArrowLeft size={16} /> Undo</button>}
          <button type="button" className="of-btn" onClick={() => void copyFormLink()} data-testid="copy-form-link"><Paperclip size={16} /> Copy form link</button>
        </div></div>}
      {<OrderSection number={1} title="Garments & sizes" id="of-garments" className={shownErrors.items ? 'has-error' : ''}
        action={<button type="button" className="op-link caps" onClick={addRow} disabled={form.rows.length >= MAX_ROWS}><Plus size={18} /> Add garment</button>}>
        {form.rows.length ? <ul className="of-rows">{form.rows.map((r, i) => <GarmentRow key={r.key} row={r} index={i} options={options} projects={projects} signedIn={!!user} focus={r.key === focusKey}
          files={files.filter(f => r.file_ids.includes(f.id))} uploading={uploads.filter(u => u.rowKey === r.key && u.status === 'uploading').length}
          error={shownErrors[`items.${i}.sizes`] ?? shownErrors[`items.${i}.players`]}
          onChange={patch => updateRow(r.key, patch)} onAddFit={fit => addFitRow(r.key, fit)} canAdd={form.rows.length < MAX_ROWS} onRemove={() => removeRow(r.key)} onFiles={list => addFiles(list, r.key)} onSignIn={() => authRef.current()}
          onDetach={id => updateRow(r.key, { file_ids: r.file_ids.filter(n => n !== id) })} />)}</ul>
          : <p className="of-empty">No garments yet. Use <b>+ Add garment</b> to add a jersey, shorts or anything else for your team.</p>}
        {shownErrors.items && <p className="of-row-error" role="alert"><TriangleAlert size={14} /> {shownErrors.items}</p>}
        {removed && <p className="of-undo" role="status">{rowName(removed.row, options)} removed. <button type="button" className="op-link" onClick={undoRemove}>Undo</button></p>}
        <div className="of-players-wrap">
          <button type="button" className="op-link of-players-toggle" onClick={() => setPlayersOpen(o => !o)} aria-expanded={playersOpen} disabled={!form.rows.length}>
            <Plus size={20} /> {playerCount ? `Player names & numbers (${playerCount})` : 'Add player names & numbers'} <span className="quiet">(optional)</span><ChevronDown size={18} className={`of-caret${playersOpen ? ' is-up' : ''}`} />
          </button>
          {playersOpen && playersRow && <PlayersPanel rows={form.rows} row={playersRow} options={options} onRow={setPlayersFor}
            onChange={players => updateRow(playersRow.key, { players })} onSizes={sizes => updateRow(playersRow.key, { sizes, open: true })} />}
        </div>
      </OrderSection>}
      {<OrderSection number={2} title="Artwork" id="of-artwork" className={shownErrors.artwork ? 'has-error' : ''}>
        <div className="of-artwork">
          <div className="of-art-actions">
            <button type="button" className="of-btn" aria-expanded={designsOpen} onClick={() => setDesignsOpen(o => !o)}><Palette size={18} /> Choose saved design</button>
            <button type="button" className="of-btn" onClick={() => artInput.current?.click()}><FileUp size={18} /> Upload artwork</button>
            <input ref={artInput} type="file" hidden multiple accept={options.files.artwork.extensions.map(e => `.${e}`).join(',')} aria-label="Upload artwork"
              onChange={e => { const list = Array.from(e.target.files ?? []); e.target.value = ''; const row = form.rows.find(r => !r.project_id && !r.file_ids.length); if (list.length) void addFiles(list, row?.key); }} />
          </div>
          {designsOpen && <div className="of-art-designs"><DesignsHelper rows={form.rows} options={options} projects={projects} signedIn={!!user} onSignIn={() => authRef.current()} onPick={applyDesign} /></div>}
          {form.rows.length > 0 && <ul className="of-art-rows" aria-label="Artwork for each garment">
            {form.rows.map(r => {
              const project = projects?.find(p => p.id === r.project_id), own = artFiles.filter(f => r.file_ids.includes(f.id)), name = rowName(r, options, project);
              // No design or artwork of its own: the order's artwork (one logo for the whole order, QA8).
              const art = own.length ? own : usesOrderArt(r) ? orderArt : [];
              const picture = projectPicture(project) ?? art.find(f => f.thumb)?.thumb ?? (art[0] ? previews.current.get(art[0].id) : null) ?? rowPicture(r);
              const busy = uploads.some(u => u.rowKey === r.key && u.status === 'uploading'), added = !!r.project_id || art.length > 0;
              return <li key={r.key} className="of-art-row">
                <div className="of-art-thumb">{picture ? <img src={picture} alt="" /> : <Shirt size={30} aria-hidden="true" />}</div>
                <div className="of-art-text"><strong>{name}</strong>
                  <span className={added ? 'is-ok' : ''}>{busy ? <><LoaderCircle className="spin" size={14} /> Uploading…</> : added ? <><CircleCheck size={15} /> {project || r.project_id ? 'Front & back artwork added' : own.length ? `Artwork added (${own.length})` : 'Uses the order’s artwork'}</> : 'Add artwork'}</span></div>
                <button type="button" className="op-link" aria-expanded={artOpen === r.key} onClick={() => setArtOpen(o => (o === r.key ? null : r.key))} aria-label={`${added ? 'Change' : 'Add'} artwork for ${name}`}>{added ? 'Change' : 'Add'}</button>
                {artOpen === r.key && <div className="of-art-pick">
                  <DesignPicker labelledBy={`of-art-${r.key}-l`} value={r.project_id} projects={projects} options={options} signedIn={!!user} onPick={project_id => { updateRow(r.key, { project_id }); setArtOpen(null); }}
                    onUpload={() => (document.getElementById(`of-art-${r.key}`) as HTMLInputElement | null)?.click()} onSignIn={() => authRef.current()} />
                  {own.length > 0 && <ul className="of-row-files">{own.map(f => <li key={f.id}><Paperclip size={13} /><span>{f.name}</span><button type="button" onClick={() => updateRow(r.key, { file_ids: r.file_ids.filter(n => n !== f.id) })} aria-label={`Don’t use ${f.name} for ${name}`}><X size={12} /></button></li>)}</ul>}
                </div>}
                <span id={`of-art-${r.key}-l`} hidden>Artwork for {name}</span>
                <input id={`of-art-${r.key}`} type="file" hidden multiple accept={options.files.artwork.extensions.map(e => `.${e}`).join(',')} aria-label={`Upload artwork for ${name}`}
                  onChange={e => { const list = Array.from(e.target.files ?? []); e.target.value = ''; if (list.length) { void addFiles(list, r.key); setArtOpen(null); } }} />
              </li>;
            })}
          </ul>}
          <div className={`of-sheet${sheets.length || sheet ? ' has-file' : ''}`}
            onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) void addSheet(f); }}>
            <div className="of-sheet-head"><FileSpreadsheet size={28} aria-hidden="true" />
              <div><strong>Have an order sheet?</strong><small>.pdf .xlsx .xls</small></div>
              <button type="button" className="of-btn" onClick={() => sheetInput.current?.click()} disabled={sheet?.state === 'uploading'}>Upload sheet</button></div>
            <input ref={sheetInput} type="file" hidden accept=".pdf,.xlsx,.xls,.csv" aria-label="Upload an order sheet" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void addSheet(f); }} />
            {(sheets.length > 0 || sheet) && <ul className="of-sheet-files">
              {sheets.map(f => <li key={f.id}><CircleCheck size={16} className="is-ok" /><span>{f.name}</span><button type="button" onClick={() => void removeFile(f.id)} aria-label={`Remove ${f.name}`}><X size={14} /></button></li>)}
              {sheet && <li className={sheet.state === 'error' ? 'is-error' : ''}>{sheet.state === 'uploading' ? <LoaderCircle className="spin" size={16} /> : <TriangleAlert size={16} />}<span>{sheet.name}{sheet.text ? ` · ${sheet.text}` : ''}</span><button type="button" onClick={() => setSheet(null)} aria-label={`Remove ${sheet.name}`}><X size={14} /></button></li>}
            </ul>}
            {sheets.length > 0 && <p className="of-sheet-note">Check imported sizes and quantities in Review.</p>}
          </div>
          <FileDropBox items={dropItems} onFiles={list => void addFiles(list)} onRemove={item => (item.id.startsWith('f') && item.status === 'done' ? void removeFile(Number(item.id.slice(1))) : dropUpload(item))} onRetry={retryUpload}
            extensions={options.files.artwork.extensions} maxKb={options.files.artwork.max_kb} maxFiles={options.files.max_files} label="Upload logos, artwork or a reference"
            hint={`Artwork for the whole order · PNG, JPG, SVG, PDF, AI or EPS · up to ${Math.round(options.files.artwork.max_kb / 1024)} MB each`} />
          {shownErrors.artwork && <p className="of-row-error" role="alert"><TriangleAlert size={14} /> {shownErrors.artwork}</p>}
          <p className="of-confirm-hint">Confirmation download: PDF / Excel (available on the next step)</p>
        </div>
      </OrderSection>}
    </>;

  return <OrderPageLayout className="of-page of-ai"
    header={<>{aiBackground}<OrderPageHeader current="Create Order Form" title={<><img className="of-logo" src={media('images/brand-final.png')} alt="" aria-hidden="true" width={1712} height={272} /><span>Create order form</span></>} subtitle="Build your order step by step." />
      <OrderSteps steps={[{ label: 'Garments & artwork', target: 'of-garments' }, { label: 'Details & review' }]} current={0} onGo={goTo} onReview={() => void review()} /></>}
    main={main} side={side}
    bar={<OrderBottomBar secondary={{ label: 'Save draft', onClick: () => void saveDraft(), busy: saving }} extra={user ? { label: 'Copy form link', onClick: () => void copyFormLink() } : undefined} primary={{ label: 'Next: details & review', onClick: () => void review() }} note="Step 1 of 2" status={statusText} />} />;
}

/**
 * The AI section's look (client 2026-11-18, 584: "our create a form section ... looks like the AI section"): the AI
 * designer's studio picture behind the page, as on /create/ai and the Order Form Maker (styles: order-form.css .of-ai).
 */
const aiBackground = <picture className="of-ai-bg" aria-hidden="true">
  <source media="(max-aspect-ratio: 4/5)" type="image/webp" srcSet={`${media('images/ai-designer/bg-tall-640.webp')} 640w, ${media('images/ai-designer/bg-tall-1024.webp')} 1024w`} sizes="100vw" />
  <img src={media('images/ai-designer/bg-1440.webp')} srcSet={`${media('images/ai-designer/bg-960.webp')} 960w, ${media('images/ai-designer/bg-1440.webp')} 1440w, ${media('images/ai-designer/bg-2048.webp')} 2048w`} sizes="100vw" alt="" decoding="async" />
</picture>;

/* ================================================================================================ a garment */

function GarmentRow({ row, index, options, projects, signedIn, focus, files, uploading, error, canAdd, onChange, onAddFit, onRemove, onFiles, onSignIn, onDetach }: {
  row: Row; index: number; options: FormOptions; projects: Project[] | null; signedIn: boolean; focus: boolean; files: OrderFile[]; uploading: number; error?: string; canAdd: boolean;
  onChange: (patch: Partial<Row>) => void; onAddFit: (fit: string) => void; onRemove: () => void; onFiles: (files: File[]) => void; onSignIn: () => void; onDetach: (fileId: number) => void;
}) {
  const id = useId();
  const name = rowName(row, options, projects?.find(p => p.id === row.project_id));
  const qty = sum(row.sizes);
  const fileInput = useRef<HTMLInputElement>(null);
  const firstSize = useRef<HTMLInputElement>(null);
  const [focusSizes, setFocusSizes] = useState(false);
  useEffect(() => { if (focusSizes && row.open) { firstSize.current?.focus(); setFocusSizes(false); } }, [focusSizes, row.open]);
  const project = projects?.find(p => p.id === row.project_id);
  const picture = projectPicture(project) ?? files.find(f => f.thumb)?.thumb ?? rowPicture(row);
  // The fit's size set (Mens XS–8XL, Womens W8–W24, Kids 2Y–16Y), its rare sizes with "More sizes", and any other size with a quantity (an older "Kids").
  const { shown, rare } = rowSizes(row.fit, row.sizes, row.more, options.sizes);
  const set = row.fit === 'womens' || row.fit === 'youth' ? row.fit : 'mens';
  const otherFits = (['mens', 'womens', 'youth'] as const).filter(f => f !== set && options.fits.some(o => o.id === f));
  /** "Custom…" (client 2026-11-02): a sport we do not list, typed, and any of our garments (or one typed: Other). */
  const customSport = !!row.custom || (!!row.sport && !options.sports.some(s => s.id === row.sport));
  const value = customSport ? CUSTOM : `${row.sport}|${row.garment}`;
  const listed = customSport || ((!row.sport || options.sports.some(s => s.id === row.sport)) && options.garments.some(g => g.id === row.garment));
  // A product on another garment's row ("Netball dress" on a singlet row) is shown by its own name, first; choosing a
  // garment from the list makes the row that garment (the product name goes).
  // A saved design's product on its own garment's row ("Netball dress" on a singlet row) too (LINKTEST r2).
  const seen = shownRow(row, project);
  const product = !customSport && (!!labelProduct(row) || !!seen.designName);
  function setSize(size: string, text: string) {
    const n = Math.min(10000, Number(digits(text, 5)) || 0), sizes = { ...row.sizes };
    if (n) sizes[size] = n; else delete sizes[size];
    onChange({ sizes });
  }
  return <li className={`of-row${row.open ? '' : ' is-compact'}${error ? ' has-error' : ''}`}>
    <div className="of-thumb">{picture ? <img src={picture} alt={project ? `${project.name}` : name} className={picture === rowPicture(row) ? 'is-art' : undefined} /> : <Shirt size={44} strokeWidth={1.3} aria-hidden="true" />}</div>
    <p className="of-row-title" aria-hidden="true">{name}<small>{qty ? `${qty} ${rowWord(seen, qty)}` : row.wanted ? `${row.wanted} ${rowWord(seen, row.wanted)} · sizes needed` : 'Sizes needed'}</small></p>
    <div className="of-row-main">
      <div className="of-row-fields">
        <OrderField label="Garment" className="of-garment">
          <select className="op-input" value={value} autoFocus={focus} aria-label={`Garment ${index + 1}`} onChange={e => { const drop = product ? { label: '' } : {}; if (e.target.value === CUSTOM) { onChange({ custom: true, sport: '', ...drop }); return; } if (product && e.target.selectedIndex === 0) return; const [sport, garment] = e.target.value.split('|'); onChange({ custom: false, sport, garment, ...drop }); }}>
            {(!listed || product) && <option value={value}>{name}</option>}
            {options.sports.filter(s => !(s as { hidden?: boolean }).hidden || s.id === row.sport).map(s => <optgroup key={s.id} label={s.name}>{options.garments.map(g => <option key={g.id} value={`${s.id}|${g.id}`}>{g.id === 'other' ? `${s.name}: other garment` : `${s.name} ${g.name}`}</option>)}</optgroup>)}
            <optgroup label={options.sports.length ? 'Any sport' : 'Garments'}>{options.garments.map(g => <option key={g.id} value={`|${g.id}`}>{g.id === 'other' ? 'Other garment' : g.name}</option>)}</optgroup>
            <optgroup label="Custom"><option value={CUSTOM}>Custom…</option></optgroup>
          </select>
        </OrderField>
        <OrderField label="Fit" className="of-fit">
          <select className="op-input" value={row.fit} aria-label={`Fit for garment ${index + 1}`} onChange={e => onChange({ fit: e.target.value })}>
            {!row.fit && <option value="">Choose</option>}
            {options.fits.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </OrderField>
        {row.open
          ? <div className="op-field of-design"><span className="op-label" id={`${id}d`}>Design</span><DesignPicker labelledBy={`${id}d`} value={row.project_id} projects={projects} options={options} signedIn={signedIn} onPick={project_id => onChange({ project_id })} onUpload={() => fileInput.current?.click()} onSignIn={onSignIn} /></div>
          : <button type="button" className="op-link of-add-sizes" onClick={() => { onChange({ open: true }); setFocusSizes(true); }}><Settings size={21} /> Add sizes</button>}
      </div>
      {customSport && <div className="of-custom">
        <OrderField label="Type your sport" className="of-other"><input className="op-input" maxLength={CUSTOM_MAX} value={row.sport} placeholder="e.g. Lacrosse, Bowling" autoFocus={!row.sport} onChange={e => onChange({ sport: typedName(e.target.value) })} /></OrderField>
        <OrderField label="Garment" className="of-other"><select className="op-input" value={row.garment} aria-label={`Garment type ${index + 1}`} onChange={e => onChange({ garment: e.target.value })}>{options.garments.map(g => <option key={g.id} value={g.id}>{g.id === 'other' ? 'Custom…' : g.name}</option>)}</select></OrderField>
      </div>}
      {row.garment !== 'other' && row.label && <OrderField label="Name / design" className="of-other"><input className="op-input" maxLength={60} value={row.label} onChange={e => onChange({ label: e.target.value })} /></OrderField>}
      {row.garment === 'other' && <OrderField label={customSport ? 'Type your garment' : 'What is it?'} className="of-other"><input className="op-input" maxLength={60} value={row.label} placeholder={customSport ? CUSTOM_PLACEHOLDER : 'e.g. Long-sleeve compression top'} onChange={e => onChange({ label: e.target.value })} /></OrderField>}
      {row.open && <div className="of-sizes">
        <div className="of-sizes-head">
          <span className="of-sizes-label" id={`${id}s`}>Sizes &amp; quantities</span>
          {rare.length > 0 && <button type="button" className="of-more" aria-expanded={row.more} onClick={() => onChange({ more: !row.more })} title={row.more ? undefined : `More sizes: ${rare.join(', ')}`}>{row.more ? 'Fewer sizes' : `+ ${rareText(rare)}`}</button>}
        </div>
        <div className="of-size-boxes" role="group" aria-labelledby={`${id}s`}>
          {shown.map((s, i) => <label key={s} className="of-size"><span>{s}</span><input ref={i === 0 ? firstSize : undefined} className="op-input" inputMode="numeric" autoComplete="off" maxLength={5} value={row.sizes[s] ? String(row.sizes[s]) : ''} placeholder="0" aria-label={`${name}, size ${s}`} onChange={e => setSize(s, e.target.value)} onFocus={e => e.currentTarget.select()} /></label>)}
        </div>
        <div className="of-subtotal" aria-live="polite"><span>Subtotal</span><strong>{qty}</strong><span>{rowWord(seen, qty)}</span></div>
        {canAdd && otherFits.length > 0 && <p className="of-fit-add"><span>Same garment, also in</span>{otherFits.map(f => <button key={f} type="button" className="op-link" onClick={() => onAddFit(f)} aria-label={`Add ${name} in ${SET_NAMES[f]} sizes`}><Plus size={14} /> {SET_NAMES[f]} sizes</button>)}</p>}
      </div>}
      {(files.length > 0 || uploading > 0) && <ul className="of-row-files" aria-label={`Artwork for ${name}`}>
        {files.map(f => <li key={f.id}><Paperclip size={13} /><span>{f.name}</span><button type="button" onClick={() => onDetach(f.id)} aria-label={`Don’t use ${f.name} for ${name}`} title="Not for this garment"><X size={12} /></button></li>)}
        {uploading > 0 && <li><LoaderCircle className="spin" size={13} /> Uploading {uploading} file{uploading === 1 ? '' : 's'}…</li>}
      </ul>}
      {error && <p className="of-row-error" role="alert"><TriangleAlert size={14} /> {error}</p>}
    </div>
    <button type="button" className="op-icon-btn of-bin" onClick={onRemove} aria-label={`Remove ${name}`} title="Remove garment"><Trash2 size={21} /></button>
    <input ref={fileInput} type="file" hidden multiple accept={options.files.artwork.extensions.map(e => `.${e}`).join(',')} aria-label={`Upload artwork for ${name}`} onChange={e => { const list = Array.from(e.target.files ?? []); e.target.value = ''; if (list.length) onFiles(list); }} />
  </li>;
}

/** The Design field: a list of the customer's saved designs with their pictures, or artwork to upload for this garment. */
function DesignPicker({ labelledBy, value, projects, options, signedIn, onPick, onUpload, onSignIn }: {
  labelledBy: string; value: number | null; projects: Project[] | null; options: FormOptions; signedIn: boolean; onPick: (id: number | null) => void; onUpload: () => void; onSignIn: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const listId = useId();
  const chosen = projects?.find(p => p.id === value) ?? null;
  const items: { key: string; label: string; sub?: string; picture?: string | null; run: () => void }[] = [
    ...(value ? [{ key: 'none', label: 'No saved design', sub: 'We design it with you', run: () => onPick(null) }] : []),
    ...(projects ?? []).map(p => ({ key: `p${p.id}`, label: p.name, sub: [(p.design as Loose | undefined)?.sportName || options.sports.find(s => s.id === p.sport)?.name, (p.design as Loose | undefined)?.productName || designGarment(p.garment)].filter(Boolean).join(' · '), picture: projectPicture(p) ?? garmentPicture(PROJECT_ROWS[p.garment] ?? p.garment), run: () => onPick(p.id) })),
    { key: 'upload', label: 'Upload artwork for this garment…', sub: 'Logos, a mock-up or a reference picture', run: onUpload },
  ];
  useEffect(() => {
    if (!open) return;
    setActive(Math.max(0, items.findIndex(i => i.key === `p${value}`)));
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => { if (open) document.getElementById(`${listId}-${items[active]?.key}`)?.scrollIntoView({ block: 'nearest' }); }, [active, open]); // eslint-disable-line react-hooks/exhaustive-deps
  function choose(i: number) { setOpen(false); items[i]?.run(); }
  function key(e: ReactKeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) setOpen(true); else setActive(a => Math.min(items.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(0, a - 1)); }
    else if ((e.key === 'Enter' || e.key === ' ') && open) { e.preventDefault(); choose(active); }
    else if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); }
    else if (e.key === 'Tab') setOpen(false);
  }
  const picture = projectPicture(chosen) ?? (chosen ? garmentPicture(chosen.garment) : null);
  return <div className="of-picker" ref={root}>
    <button type="button" className="op-input of-picker-button" aria-haspopup="listbox" aria-expanded={open} aria-labelledby={`${labelledBy} ${listId}-v`} aria-controls={open ? listId : undefined} aria-activedescendant={open && items[active] ? `${listId}-${items[active].key}` : undefined} onClick={() => setOpen(o => !o)} onKeyDown={key}>
      {picture && <img src={picture} alt="" />}<span id={`${listId}-v`}>{chosen ? chosen.name : value ? 'Saved design' : 'Choose saved design'}</span><ChevronDown size={16} />
    </button>
    {open && <div className="of-picker-pop">
      {!signedIn ? <p className="of-picker-note">Your saved designs show here when you’re signed in. <button type="button" className="op-link" onClick={() => { setOpen(false); onSignIn(); }}>Sign in</button></p>
        : projects === null ? <p className="of-picker-note"><LoaderCircle className="spin" size={14} /> Loading your designs…</p>
        : projects.length === 0 ? <p className="of-picker-note">No saved designs yet. Design a kit in the Studio and save it to choose it here.</p> : null}
      <ul role="listbox" id={listId} aria-label="Saved designs">
        {items.map((item, i) => <li key={item.key} id={`${listId}-${item.key}`} role="option" aria-selected={item.key === `p${value}`} className={`${i === active ? 'is-active' : ''}${item.key === 'upload' ? ' is-upload' : ''}`} onPointerEnter={() => setActive(i)} onPointerDown={e => e.preventDefault()} onClick={() => choose(i)}>
          {item.key === 'upload' ? <span className="of-picker-icon"><Paperclip size={18} /></span> : item.key === 'none' ? <span className="of-picker-icon"><X size={18} /></span> : item.picture ? <img src={item.picture} alt="" /> : <span className="of-picker-icon"><Shirt size={18} /></span>}
          <span className="of-picker-text"><b>{item.label}</b>{item.sub && <small>{item.sub}</small>}</span>
          {item.key === `p${value}` && <Check size={16} className="of-picker-tick" />}
        </li>)}
      </ul>
    </div>}
  </div>;
}

/* ================================================================================================ names and numbers */

/** Players pasted from Excel: one a line, cells split by tabs (or commas, semicolons); size and number (up to 3 digits) in any column. */
function parsePlayerLines(text: string, sizes: string[]): Player[] {
  const sizeOf = (cell: string) => { const found = siteSize(cell); return found && sizes.includes(found) ? found : null; };
  const out: Player[] = [];
  for (const line of text.split(/\r?\n/)) {
    const cells = line.split(line.includes('\t') ? '\t' : /[,;]/).map(c => c.trim().replace(/^"(.*)"$/, '$1').trim()).filter(Boolean);
    if (!cells.length) continue;
    let sizeAt = -1, numberAt = -1;
    cells.forEach((c, i) => { if (sizeOf(c)) sizeAt = i; });
    cells.forEach((c, i) => { if (i !== sizeAt && /^#?\d{1,3}$/.test(c)) numberAt = i; });
    const name = cells.filter((_, i) => i !== sizeAt && i !== numberAt).join(' ').slice(0, 40);
    if (sizeAt < 0 && numberAt < 0 && /\b(names?|numbers?|no|sizes?|players?)\b/i.test(name)) continue;
    out.push({ name, number: numberAt < 0 ? '' : cells[numberAt].replace('#', ''), size: sizeAt < 0 ? '' : sizeOf(cells[sizeAt])! });
  }
  return out;
}

function PlayersPanel({ rows, row, options, onRow, onChange, onSizes }: { rows: Row[]; row: Row; options: FormOptions; onRow: (key: string) => void; onChange: (players: PlayerRow[]) => void; onSizes: (sizes: Record<string, number>) => void }) {
  const [paste, setPaste] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const name = rowName(row, options), players = row.players;
  const counted: Record<string, number> = {};
  for (const p of players) if (p.size && (p.name.trim() || p.number)) counted[p.size] = (counted[p.size] ?? 0) + 1;
  const countedTotal = sum(counted), ordered = sum(row.sizes);
  const same = countedTotal === ordered && Object.keys(counted).every(s => counted[s] === row.sizes[s]);
  const set = (key: string, patch: Partial<PlayerRow>) => onChange(players.map(p => (p.key === key ? { ...p, ...patch } : p)));
  function add() { const p = { key: makeKey('p'), name: '', number: '', size: players.at(-1)?.size ?? '' }; onChange([...players, p]); setFocusKey(p.key); }
  function addPasted() {
    const found = parsePlayerLines(paste ?? '', options.sizes);
    if (!found.length) { setMessage('No players found. Put one player on each line: name, number, size.'); return; }
    const kept = players.filter(p => p.name.trim() || p.number);
    const added = found.slice(0, Math.max(0, MAX_PLAYERS - kept.length));
    onChange([...kept, ...added.map(p => ({ key: makeKey('p'), name: p.name, number: p.number, size: p.size ?? '' }))]);
    setPaste(null);
    const noSize = added.filter(p => !p.size).length, left = found.length - added.length;
    setMessage(`Added ${added.length} player${added.length === 1 ? '' : 's'}.${noSize ? ` Choose a size for ${noSize} of them.` : ''}${left ? ` The list is full at ${MAX_PLAYERS}: ${left} not added.` : ''}`);
  }
  return <div className="of-players" id="of-players">
    {rows.length > 1 && <OrderField label="Names and numbers for" className="of-players-for">
      <select className="op-input" value={row.key} onChange={e => { onRow(e.target.value); setMessage(''); }}>{rows.map((r, i) => <option key={r.key} value={r.key}>{`${i + 1}. ${rowName(r, options)}${r.players.length ? ` (${r.players.length})` : ''}`}</option>)}</select>
    </OrderField>}
    {players.length > 0 && <div className="of-player is-head" aria-hidden="true"><span>#</span><span>Name</span><span>Number</span><span>Size</span><span /></div>}
    {players.map((p, i) => <div key={p.key} className="of-player">
      <span className="of-player-no">{i + 1}</span>
      <input className="op-input" aria-label={`Player ${i + 1} name`} maxLength={40} value={p.name} placeholder="Name" autoFocus={p.key === focusKey} onChange={e => set(p.key, { name: e.target.value })} />
      <input className="op-input" aria-label={`Player ${i + 1} number`} inputMode="numeric" maxLength={3} value={p.number} placeholder="No." onChange={e => set(p.key, { number: digits(e.target.value) })} />
      <select className="op-input" aria-label={`Player ${i + 1} size`} value={p.size} onChange={e => set(p.key, { size: e.target.value })}><option value="">Size</option>{p.size && !options.sizes.includes(p.size) && <option value={p.size}>{p.size}</option>}{sizeGroups(options.sizes, row.fit).map(g => <optgroup key={g.fit} label={`${g.name} sizes`}>{g.sizes.map(s => <option key={s} value={s}>{s}</option>)}</optgroup>)}</select>
      <button type="button" className="op-icon-btn" onClick={() => onChange(players.filter(x => x.key !== p.key))} aria-label={`Remove player ${i + 1}`} title="Remove"><Trash2 size={16} /></button>
    </div>)}
    <div className="of-player-actions">
      <button type="button" className="of-btn" onClick={add} disabled={players.length >= MAX_PLAYERS}><Plus size={15} /> Add a player</button>
      <button type="button" className="of-btn" onClick={() => { setPaste(''); setMessage(''); }}><ClipboardPaste size={15} /> Paste from Excel</button>
    </div>
    {paste !== null && <div className="of-paste">
      <textarea className="op-input" rows={5} autoFocus value={paste} onChange={e => setPaste(e.target.value)} placeholder={'SMITH\t7\tM\nJONES\t10\tL'} aria-label="Players to paste" />
      <p className="op-hint">Copy the name, number and size columns in Excel and paste them here: one player on each line.</p>
      <div className="of-player-actions"><button type="button" className="of-btn is-primary" onClick={addPasted} disabled={!paste.trim()}>Add these players</button><button type="button" className="of-btn" onClick={() => setPaste(null)}>Cancel</button></div>
    </div>}
    {message && <p className="op-hint" role="status">{message}</p>}
    <p className="of-players-count">{players.length} player{players.length === 1 ? '' : 's'} for {name} · {ordered} ordered
      {countedTotal > 0 && !same && <> · <button type="button" className="op-link" onClick={() => onSizes(counted)}>Use the players’ sizes ({countedTotal})</button></>}
    </p>
  </div>;
}

/* ================================================================================================ 3DEEZI Assist panels */

function TargetSelect({ rows, options, value, onChange, extra }: { rows: Row[]; options: FormOptions; value: string; onChange: (v: string) => void; extra?: ReactNode }) {
  return <OrderField label="For" className="of-target">
    <select className="op-input" value={value} onChange={e => onChange(e.target.value)}>
      <option value="auto">The garment it names (or a new one)</option>
      {rows.map((r, i) => <option key={r.key} value={r.key}>{`${i + 1}. ${rowName(r, options)}`}</option>)}
      {extra}
    </select>
  </OrderField>;
}

function SizesHelper({ rows, options, onApply }: { rows: Row[]; options: FormOptions; onApply: (items: AssistItem[], target: string) => { ok: boolean; text: string } }) {
  const [text, setText] = useState('');
  const [target, setTarget] = useState('auto');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  async function fill(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true); setResult(null);
    try {
      const reply = await readSizes(text.trim(), options);
      const done = onApply(reply.items ?? [], target);
      setResult(reply.unknown?.length ? { ...done, text: `${done.text} I couldn’t read: ${reply.unknown.join(', ')}.` } : done);
      if (done.ok) setText('');
    } catch (err) {
      setResult({ ok: false, text: (err as ApiError).status === 429 ? 'You’re asking quickly. Wait a moment and try again.' : (err as Error).message });
    } finally { setBusy(false); }
  }
  return <form className="of-helper" onSubmit={fill}>
    <p>Tell me the sizes in your own words, and I’ll fill them in.</p>
    <div className="of-helper-row">
      <input className="op-input" value={text} onChange={e => setText(e.target.value)} maxLength={1500} placeholder="e.g. 12 jerseys: 2 S, 4 M, 6 L" aria-label="Sizes in your own words" />
      <button type="submit" className="of-btn is-primary" disabled={busy || !text.trim()}>{busy ? <LoaderCircle className="spin" size={15} /> : null}Fill sizes</button>
    </div>
    <div className="of-chips">{['18 jerseys M', '12 jerseys: 2 S, 4 M, 6 L', '12 shorts: 6 M, 6 L'].map(x => <button type="button" key={x} onClick={() => setText(x)}>{x}</button>)}</div>
    {rows.length > 1 && <TargetSelect rows={rows} options={options} value={target} onChange={setTarget} />}
    {result && <p className={`of-helper-result${result.ok ? ' is-ok' : ''}`} role="status">{result.ok ? <Check size={15} /> : <Info size={15} />}<span>{result.text}</span></p>}
  </form>;
}

function DesignsHelper({ rows, options, projects, signedIn, onSignIn, onPick }: { rows: Row[]; options: FormOptions; projects: Project[] | null; signedIn: boolean; onSignIn: () => void; onPick: (p: Project, target: string) => string }) {
  const [target, setTarget] = useState('auto');
  const [result, setResult] = useState('');
  if (!signedIn) return <div className="of-helper"><p>Sign in to see the designs you’ve saved in the Studio.</p><button type="button" className="of-btn is-primary" onClick={onSignIn}><LogIn size={15} /> Sign in</button></div>;
  if (projects === null) return <div className="of-helper"><p><LoaderCircle className="spin" size={15} /> Loading your designs…</p></div>;
  if (!projects.length) return <div className="of-helper"><p>No saved designs yet. Design a kit, save it, and it shows here.</p><Link className="of-btn" to="/create/sport">Design a kit <ArrowRight size={15} /></Link></div>;
  return <div className="of-helper">
    <TargetSelect rows={rows} options={options} value={target} onChange={setTarget} extra={<option value="new">A new garment</option>} />
    <ul className="of-designs">{projects.slice(0, 24).map(p => { const pic = projectPicture(p) ?? garmentPicture(PROJECT_ROWS[p.garment] ?? p.garment); return <li key={p.id}><button type="button" onClick={() => setResult(onPick(p, target))} aria-label={`Use ${p.name}`}>
      <span className="of-design-pic">{pic ? <img src={pic} alt="" loading="lazy" /> : <Shirt size={26} />}</span><b>{p.name}</b><small>{[(p.design as Loose | undefined)?.sportName || options.sports.find(s => s.id === p.sport)?.name, (p.design as Loose | undefined)?.productName || designGarment(p.garment)].filter(Boolean).join(' · ')}</small>
    </button></li>; })}</ul>
    {result && <p className="of-helper-result is-ok" role="status"><Check size={15} /><span>{result}</span></p>}
  </div>;
}

/* ================================================================================================ money */

/** "A$1,870.00", the site's one price style (money.ts); "—" without an amount. */
const money = (v: string | null | undefined, currency: string) => moneyOr(v, currency, '—');

