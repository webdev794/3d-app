import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Box, Check, ChevronRight, Cpu, FolderOpen, House, LoaderCircle, LogOut, Menu, PenTool, Shirt, ShieldCheck, Sparkles, Users, X } from 'lucide-react';
import { api, draftKey, getToken, keepDraft, media, setToken, type Catalog, type Project, type User } from './api';
import { defaultDesign, type Design } from './types';
import { tileOfDesign } from './modelFlags';
import { AiDesigner, ConvertPage, GarmentSelection, SportSelection, backForSport, tileMarks } from './pages/Create';
import PricingPage from './pages/Pricing';
import AdminPage from './pages/Admin';
import OrdersBoardPage from './pages/OrdersBoard';
import OrderUploadPage from './pages/OrderUpload';
import OrderFormPage from './pages/OrderForm';
import OrderSummaryPage from './pages/OrderSummary';
import OrderFormMakerPage from './pages/OrderFormMaker';
import OrdersLandingPage from './pages/OrdersLanding';
import InvoicePayPage from './pages/InvoicePay';
import OrderCheckoutPage from './pages/OrderCheckout';
import Studio from './pages/Studio';
import ArtboardPage from './pages/Artboard';
import { ProjectsPage, AssetsPage, DashboardPage, ProfilePage } from './pages/Library';
import Home, { DownloadsPage } from './pages/Home';
import Assist from './components/Assist';
import ForgotPassword from './components/ForgotPassword';
import NotificationBell from './components/NotificationBell';
import { AboutPage, PrivacyPage, SupportPage, TermsPage } from './pages/InfoPages';
import '../css/site-footer.css';
import OrdersMenu from './components/OrdersMenu';
// PROJECTS ▾ (client 2026-10-26): My projects, Convert, Approved and Assets in one menu, built like ORDERS ▾, and a tab row on their pages.
import ProjectsMenu, { ProjectsTabs } from './components/ProjectsMenu';
import { TeamPage, TeamRequestPage, TeamRequestsPage } from './pages/Team';
import '../css/team-header.css';
import { DesignerPage } from './pages/AdminTeam';
import { QuickPills, useHeaderFit } from './components/QuickPills';
// Account menu (client 2026-10-26): the user's letter in a circle opens Dashboard, My profile, Edit profile, Sign out.
import AccountMenu, { AccountGroup } from './components/AccountMenu';
import EditProfilePage from './pages/EditProfile';
import { SupplierApplyPage, SuppliersPage } from './pages/Suppliers';
// SIGNAGE & MARQUEES (client mockups 297 / 298, 2026-11-02): the landing page and the Marquee Studio.
import { MarqueeStudio, SignagePage, isMarqueeProject, marqueeDraftFromProject, storeMarqueeDraft } from './pages/Signage';

export interface Draft { id?: number; version?: number; name: string; sport: string; garment: string; mode: 'ai' | 'dyo'; design: Design; thumbnail?: string | null; /** AI pattern motif still to be generated for this design. */ patternMotif?: string; /** A design picture (a saved asset) the Studio puts on the 3D kit when it opens (checked on screen first). */ pendingDrawing?: { asset: number; name: string; /** The garment is the one asked for (a 3DEEZI TEAM request): the check screen opens on it, not on a guess from the picture. */ known?: boolean; /** A note shown with the result (task 9.116: "Shown on our singlet: the closest 3D garment …"). */ note?: string; /** Artwork to 3D (task 9.153): 'layout' is a factory print layout (panels checked, then mapped), of file type `type`. */ kind?: 'layout'; type?: string; /** (FIXER28 17 Dec, client-1217) The chosen tile's garment and model stay: a picture its model does not take is not put on (the kit keeps the design's colours) rather than the kit switched to another garment. */ stay?: boolean } }
export const newDraft = (): Draft => ({ name: 'Untitled kit', sport: 'rugby-league', garment: 'jersey', mode: 'dyo', design: { ...defaultDesign } });
const garmentIds: Record<string, Design['garment']> = { jersey: 'jersey', nfljersey: 'nfljersey', 'football jersey': 'nfljersey', compression: 'compression', 'compression top': 'compression', 'shooting-shirt': 'shooting-shirt', 'shooting shirt': 'shooting-shirt', socks: 'socks', cap: 'cap', 'five-panel-cap': 'five-panel-cap', '5 panel cap': 'five-panel-cap', '5-panel cap': 'five-panel-cap', beanie: 'beanie', 'bucket-hat': 'bucket-hat', 'bucket hat': 'bucket-hat', skirt: 'skirt', 'netball skirt': 'skirt', 'tennis skirt': 'skirt', skort: 'skirt', 'hockey skort': 'skirt', shorts: 'shorts', tee: 'tee', 'training tee': 'tee', singlet: 'singlet', 'netball-dress': 'netball-dress', 'netball dress': 'netball-dress', dress: 'netball-dress', polo: 'polo', pocketpolo: 'pocketpolo', 'polo with pocket': 'pocketpolo', hoodie: 'hoodie', ziphoodie: 'ziphoodie', 'zip hoodie': 'ziphoodie', varsity: 'varsity', 'varsity jacket': 'varsity', trackjacket: 'trackjacket', 'track jacket': 'trackjacket', 'track suit jacket': 'trackjacket', 'tracksuit jacket': 'trackjacket', fullkit: 'fullkit', 'full kit': 'fullkit' };
/** Seeded projects can store a null garment and older AI concepts a display name ("Jersey"); every draft gets a valid id so it stays saveable. */
function normalizeDraft(draft: Draft): Draft {
  const pick = (g?: string | null) => (g ? garmentIds[String(g).toLowerCase()] : undefined);
  const garment = pick(draft.design?.garment) || pick(draft.garment) || defaultDesign.garment;
  if (draft.garment === garment && draft.design?.garment === garment) return draft;
  return { ...draft, garment, design: { ...defaultDesign, ...draft.design, garment } };
}
function loadDraft(): Draft {
  try {
    const saved = sessionStorage.getItem(draftKey);
    return saved ? normalizeDraft({ ...newDraft(), ...JSON.parse(saved) }) : newDraft();
  } catch { return newDraft(); }
}

/** (FIXER40 29 Dec, user: a hard refresh of the Studio opened an old Rugby jersey; "maybe url should add in parameter") The
 * Studio's address names the open garment: /studio?sport=<catalog sport id>&tile=<the tile's name as a key>, e.g.
 * ?sport=headwear&tile=beanie. A load or refresh opens that tile on its current model; the saved design comes back on top only
 * when it is on that same tile. No keys: as before. An unknown tile opens the sport's first tile; an unknown sport changes nothing. */
export const tileKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const onStudio = (path: string) => /\/studio\/?$/.test(path);

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checkingSession, setCheckingSession] = useState(!!getToken());
  const [authOpen, setAuthOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [catalogError, setCatalogError] = useState('');
  const [draft, setDraftRaw] = useState<Draft>(loadDraft);
  const setDraft = useCallback((next: Draft | ((prev: Draft) => Draft)) => setDraftRaw(prev => normalizeDraft(typeof next === 'function' ? next(prev) : next)), []);
  const [notice, setNotice] = useState('');
  const afterAuth = useRef<(() => void) | null>(null);
  const navigate = useNavigate();
  const location = useLocation();

  const loadCatalog = () => { setCatalogError(''); api<Catalog>('/catalog').then(setCatalog).catch(e => setCatalogError(e.message)); };
  useEffect(loadCatalog, []);
  // Warm the loader emblem so it shows the moment a generation starts.
  useEffect(() => { new Image().src = media('showroom/emblem-256.webp'); }, []);
  useEffect(() => {
    if (getToken()) api<User>('/auth/me').then(setUser).catch(() => setToken(null)).finally(() => setCheckingSession(false));
    const expire = () => { setToken(null); setUser(null); setNotice('Your session has expired. Sign in again to continue.'); setAuthOpen(true); };
    window.addEventListener('session-expired', expire);
    return () => window.removeEventListener('session-expired', expire);
  }, []);
  useEffect(() => { keepDraft(draft); /* Large image edits that the browser refuses remain in memory. */ }, [draft]);
  // (FIXER40 29 Dec) The Studio's address keys: read once, when the catalogue is in; then kept in step with the open garment
  // (the address is replaced, never a new history step).
  const addressTile = useRef<URLSearchParams | null>(onStudio(window.location.pathname) ? new URLSearchParams(window.location.search) : null);
  useEffect(() => {
    const q = addressTile.current; if (!catalog || !q) return; addressTile.current = null;
    const sport = catalog.sports.find(s => s.id === q.get('sport')); if (!sport) return;
    const tiles = (sport.tiles ?? []).filter(t => t.garment && t.fit !== 'soon');
    const want = q.get('tile'), tile = tiles.find(t => tileKey(t.name) === want) ?? tiles[0]; if (!tile?.garment) return;
    setDraft(d => {
      if (d.sport === sport.id && tileOfDesign(sport.tiles, d.design)?.name === tile.name) return d;
      const fresh = newDraft(), garment = tile.garment as Design['garment'], look = { trackStyle: undefined, neck: undefined, fit: undefined, ...tile.design } as Partial<Design>;
      const base = { ...fresh.design, ...backForSport(fresh.design, catalog, fresh.sport, sport.id) };
      return { ...fresh, sport: sport.id, garment, design: { ...base, ...look, ...tileMarks(base, look, garment), garment, productName: tile.name } };
    });
  }, [catalog]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!onStudio(location.pathname) || addressTile.current || !catalog) return;
    const sport = catalog.sports.find(s => s.id === draft.sport), tile = tileOfDesign(sport?.tiles, draft.design);
    const url = new URL(window.location.href);
    if (sport && tile) { url.searchParams.set('sport', sport.id); url.searchParams.set('tile', tileKey(tile.name)); } else { url.searchParams.delete('sport'); url.searchParams.delete('tile'); }
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url.href);
  }, [location.pathname, catalog, draft.sport, draft.design]);

  useEffect(() => { setMenuOpen(false); window.scrollTo({ top: 0 }); }, [location.pathname]);
  useEffect(() => { if (notice) { const timer = setTimeout(() => setNotice(''), 6500); return () => clearTimeout(timer); } }, [notice]);

  // A sign-in-only button pressed while the saved session is still being checked (/auth/me, just after a page load)
  // waits for the check: then it runs (signed in) or opens the sign-in window and runs after it (signed out). It
  // never opens the sign-in window for a visitor who is signed in. Read through a ref, so an older copy of
  // requireAuth held by a page sees the latest state too.
  const session = useRef({ user, checkingSession });
  session.current = { user, checkingSession };
  const waitingAuth = useRef<{ action: (() => void) | null } | null>(null);
  function requireAuth(action?: () => void) {
    const now = session.current;
    if (now.user) action?.();
    else if (now.checkingSession) waitingAuth.current = { action: action || null };
    else { afterAuth.current = action || null; setAuthOpen(true); }
  }
  useEffect(() => {
    const waiting = waitingAuth.current;
    if (!waiting || (checkingSession && !user)) return;
    waitingAuth.current = null;
    if (user) waiting.action?.();
    else { afterAuth.current = waiting.action; setAuthOpen(true); }
  }, [checkingSession, user]);
  function start(mode: 'ai' | 'dyo') { setDraft({ ...newDraft(), mode }); navigate(mode === 'ai' ? '/create/ai' : '/create/sport'); }
  // Design Your Own opened by its address or a plain link starts a new kit: a saved project, an AI design or a design
  // picture left in the draft must not come back on the new garment (and a save must not overwrite that project).
  // "Change sport" in the Studio and the garment step's back button pass { keep: true } to change the current kit's sport.
  useEffect(() => {
    if (location.pathname !== '/create/sport' || (location.state as { keep?: boolean } | null)?.keep) return;
    setDraft(d => (d.id || d.mode !== 'dyo' || d.pendingDrawing || d.design.layout) ? { ...newDraft(), mode: 'dyo' } : d);
  }, [location.pathname, location.state]);
  function openProject(project: Project) { if (isMarqueeProject(project)) { storeMarqueeDraft(marqueeDraftFromProject(project)); navigate('/signage/marquee'); return; } setDraft({ ...project, design: { ...defaultDesign, ...project.design } }); navigate('/studio'); }
  /** A 3DEEZI TEAM design picture (a saved asset) onto the 3D kit: the Studio checks it on the garment the request names (a design picture fits a singlet, jersey, tee or polo, with or without the pocket), then puts it on as drawn (as the AI designer's "MAKE IT 3D"). */
  function openDesignPicture(picture: { asset: number; name: string; garment: string; sport: string }) {
    const base = newDraft();
    // Like the AI designer's MAKE IT 3D: a hoodie takes the design's colours and logo (no design picture on hoodies yet).
    // The track jacket too: it lands on itself, never on a singlet.
    if (picture.garment === 'hoodie' || picture.garment === 'ziphoodie' || picture.garment === 'trackjacket') {
      const hoodie = picture.garment as Design['garment'];
      setDraft({ ...base, name: picture.name || 'My design', sport: picture.sport || base.sport, garment: hoodie, mode: 'dyo', design: { ...base.design, garment: hoodie, layout: null } });
      navigate('/studio');
      setNotice(hoodie === 'trackjacket' ? 'The track jacket takes your design’s colours and logo; full print designs on it are coming. Your design picture is in your Assets.' : 'Hoodies take your design’s colours and logo; full print designs on hoodies are coming. Your design picture is in your Assets.');
      return;
    }
    // Socks: the design picture's colours and logo on the socks themselves (a print sheet is drawn for tops).
    if (picture.garment === 'socks') {
      setDraft({ ...base, name: picture.name || 'My design', sport: picture.sport || base.sport, garment: 'socks', mode: 'dyo', design: { ...base.design, garment: 'socks', layout: null } });
      navigate('/studio');
      setNotice('The socks take your design’s colours and logo. Your design picture is in your Assets.');
      return;
    }
    // The cap: the design picture's colours and logo on the cap itself (a print sheet is drawn for tops).
    if (picture.garment === 'cap') {
      setDraft({ ...base, name: picture.name || 'My design', sport: picture.sport || base.sport, garment: 'cap', mode: 'dyo', design: { ...base.design, garment: 'cap', layout: null } });
      navigate('/studio');
      setNotice('The cap takes your design’s colours and logo. Your design picture is in your Assets.');
      return;
    }
    // The skirt: the design picture's colours and logo on the skirt itself (a print sheet is drawn for tops).
    // The bucket hat: the design picture's colours and logo on the hat itself.
    if (picture.garment === 'bucket-hat') {
      setDraft({ ...base, name: picture.name || 'My design', sport: picture.sport || base.sport, garment: 'bucket-hat', mode: 'dyo', design: { ...base.design, garment: 'bucket-hat', layout: null } });
      navigate('/studio');
      setNotice('The bucket hat takes your design’s colours and logo. Your design picture is in your Assets.');
      return;
    }
    if (picture.garment === 'skirt') {
      setDraft({ ...base, name: picture.name || 'My design', sport: picture.sport || base.sport, garment: 'skirt', mode: 'dyo', design: { ...base.design, garment: 'skirt', layout: null } });
      navigate('/studio');
      setNotice('The skirt takes your design’s colours and logo. Your design picture is in your Assets.');
      return;
    }
    const known = ['singlet', 'netball-dress', 'jersey', 'nfljersey', 'tee', 'polo', 'pocketpolo'].includes(picture.garment);
    const top = (known ? picture.garment : 'singlet') as Design['garment'];
    setDraft({ ...base, name: picture.name || 'My design', sport: picture.sport || base.sport, garment: top, mode: 'dyo', design: { ...base.design, garment: top, layout: null }, pendingDrawing: { asset: picture.asset, name: picture.name, known } });
    navigate('/studio');
  }
  async function logout() {
    try { await api('/auth/logout', { method: 'POST' }); } catch { /* Clear local credentials even when a session has already expired. */ }
    setToken(null); setUser(null); setDraft(newDraft()); navigate('/'); setNotice('You have signed out.');
  }
  function protectedPage(content: ReactNode) {
    if (checkingSession) return <div className="page-shell empty-state"><LoaderCircle className="spin" /><p>Restoring your workspace…</p></div>;
    return user ? content : <div className="page-shell"><div className="auth-gate panel"><ShieldCheck size={38} /><span className="eyebrow">YOUR PERSONAL WORKSPACE</span><h1>Make it yours.</h1><p>Sign in to save your kits, keep every version, and bring your assets together.</p><button className="button button-primary" onClick={() => requireAuth()}>Sign in or create an account <ArrowRight size={18} /></button></div></div>;
  }

  // AI · DYO · HOME show as much as the header has room for (QuickPills.tsx, quick-pills.css).
  const headerRef = useRef<HTMLElement>(null);
  useHeaderFit(headerRef, [user?.id, user?.is_admin, user?.is_designer, location.pathname, checkingSession]);
  const studio = location.pathname.startsWith('/studio') || location.pathname.startsWith('/artboard') || (location.pathname.startsWith('/admin') && !!user?.is_admin);
  return <>
    {!studio && <header ref={headerRef} className={`site-header ${location.pathname === '/' ? 'is-home' : ''}`}><div className="header-inner">
      <Link to="/" className="brand" aria-label="3DEEZI home"><img src={media('images/brand-final.png')} alt="3DEEZI" /><span>AI SPORTSWEAR DESIGNER</span></Link>
      <nav className={`main-nav ${menuOpen ? 'is-open' : ''}`} aria-label="Main navigation">
        <NavLink to="/" end className={() => 'nav-home'} onClick={() => setMenuOpen(false)}><House size={15} /> Home</NavLink><NavLink to="/" end>Create</NavLink><ProjectsMenu onNavigate={() => setMenuOpen(false)} /><OrdersMenu onNavigate={() => setMenuOpen(false)} /><NavLink to="/signage" className="nav-signage">Signage &amp; Marquees</NavLink><NavLink to="/suppliers">Suppliers</NavLink><NavLink to="/team" className="nav-team">3DEEZI Team</NavLink><NavLink to="/downloads">Downloads</NavLink><NavLink to="/pricing">Subscriptions</NavLink>{user?.is_admin && <NavLink className="nav-admin" to="/admin"><ShieldCheck size={15} /> Admin</NavLink>}{user?.is_designer && !user.is_admin && <NavLink className="nav-admin" to="/designer"><PenTool size={15} /> Designer</NavLink>}
        <button className="nav-quick" onClick={() => { setMenuOpen(false); start('ai'); }}><Sparkles size={15} /> AI Powered Sportswear</button><button className="nav-quick" onClick={() => { setMenuOpen(false); start('dyo'); }}><Shirt size={15} /> Design Your Own</button>
        {user && <AccountGroup user={user} onSignOut={logout} onNavigate={() => setMenuOpen(false)} />}
      </nav>
      <div className="header-actions">{user?.is_admin && <Link className="button button-outline admin-link" to="/admin" title="Admin"><ShieldCheck size={15} /><span className="admin-text">Admin</span></Link>}{user?.is_designer && !user.is_admin && <Link className="button button-outline admin-link designer-link" to="/designer" title="3DEEZI TEAM designer: my design requests"><PenTool size={15} /><span className="admin-text">Designer</span></Link>}<NotificationBell signedIn={!!user} />{user ? <AccountMenu user={user} onSignOut={logout} onOpen={() => setMenuOpen(false)} /> : <button className="button button-quiet header-signin" onClick={() => requireAuth()}>Sign in</button>}<QuickPills onStart={start} /><button className="icon-button mobile-toggle" aria-label="Toggle menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(v => !v)}>{menuOpen ? <X /> : <Menu />}</button></div>
    </div></header>}
    {catalogError && <div className="server-banner" role="alert">{catalogError} <button onClick={loadCatalog}>Retry connection</button></div>}
    <main><Routes>
      <Route path="/" element={<Home onStart={start} />} />
      <Route path="/create/ai" element={<AiDesigner catalog={catalog} draft={draft} onChange={setDraft} requireAuth={requireAuth} onStudio={() => navigate('/studio')} onNotice={setNotice} signedIn={!!user} checking={checkingSession} onOpenProject={openProject} />} />
      <Route path="/create/sport" element={<SportSelection catalog={catalog} selected={draft.sport} onSelect={(sport, sportName) => setDraft(d => ({ ...d, sport, mode: 'dyo', design: { ...d.design, ...backForSport(d.design, catalog, d.sport, sport), sportName: sportName || undefined } }))} onNext={() => navigate('/create/garment')} />} />
      <Route path="/create/garment" element={<GarmentSelection catalog={catalog} draft={draft} onSelect={({ garment, productName, design }) => setDraft(d => ({ ...d, garment, design: { ...d.design, ...design, ...tileMarks(d.design, design, garment), garment: garment as Design['garment'], productName } }))} onNext={() => navigate('/studio')} onBack={() => navigate('/create/sport', { state: { keep: true } })} />} />
      {/* Convert is in the PROJECTS menu (client 2026-10-26): the Projects tab row above it, as on My projects, Approved and Assets. */}
      <Route path="/convert" element={<><ProjectsTabs shell /><ConvertPage catalog={catalog} draft={draft} onChange={setDraft} requireAuth={requireAuth} onStudio={() => navigate('/studio')} onNotice={setNotice} /></>} />
      <Route path="/admin" element={protectedPage(user && (user.is_admin ? <AdminPage me={user} onNotice={setNotice} onLogout={logout} catalog={catalog} /> : <NotAdmin />))} />
      <Route path="/admin/:section" element={protectedPage(user && (user.is_admin ? <AdminPage me={user} onNotice={setNotice} onLogout={logout} catalog={catalog} /> : <NotAdmin />))} />
      <Route path="/admin/:section/:itemId" element={protectedPage(user && (user.is_admin ? <AdminPage me={user} onNotice={setNotice} onLogout={logout} catalog={catalog} /> : <NotAdmin />))} />
      {/* 3DEEZI TEAM designers (non-admins): the requests assigned to them (AdminTeam.tsx). */}
      <Route path="/designer" element={protectedPage(user && <DesignerPage user={user} onNotice={setNotice} />)} />
      <Route path="/designer/:itemId" element={protectedPage(user && <DesignerPage user={user} onNotice={setNotice} />)} />
      {/* ORDERS in the header opens the Orders page (OrdersMenu.tsx ORDERS_PAGE); /orders stays My Orders. */}
      <Route path="/order-now" element={<OrdersLandingPage user={user} />} />
      <Route path="/orders" element={protectedPage(<OrdersBoardPage onNotice={setNotice} />)} />
      <Route path="/orders/:orderId" element={protectedPage(<OrdersBoardPage onNotice={setNotice} />)} />
      <Route path="/orders/upload" element={<OrderUploadPage user={user} checking={checkingSession} requireAuth={requireAuth} onNotice={setNotice} />} />
      {/* The order form maker (client 2026-11-13): design pictures and one prompt make the PDF order form. Its share page stays. */}
      <Route path="/orders/assistant" element={<OrderFormMakerPage user={user} requireAuth={requireAuth} />} />
      <Route path="/orders/summary/:token" element={<OrderSummaryPage />} />
      <Route path="/orders/new" element={<OrderFormPage user={user} restoring={checkingSession} requireAuth={requireAuth} catalog={catalog} onNotice={setNotice} />} />
      <Route path="/invoices/:number" element={<InvoicePayPage user={user} checking={checkingSession} requireAuth={requireAuth} />} />
      {/* COMPLETE YOUR PAYMENT and its Confirmation: after REVIEW & APPROVE ORDER (the app's pay link works here too). */}
      <Route path="/orders/:ref/pay" element={<OrderCheckoutPage user={user} checking={checkingSession} requireAuth={requireAuth} step="pay" />} />
      <Route path="/orders/:ref/confirmation" element={<OrderCheckoutPage user={user} checking={checkingSession} requireAuth={requireAuth} step="confirmation" />} />
      {/* 3DEEZI TEAM (human designers): the page and form, My design requests, one request. */}
      <Route path="/team" element={<TeamPage user={user} requireAuth={requireAuth} catalog={catalog} />} />
      <Route path="/team/requests" element={protectedPage(<TeamRequestsPage />)} />
      <Route path="/team/requests/:requestId" element={protectedPage(<TeamRequestPage onNotice={setNotice} onStudio={openDesignPicture} />)} />
      <Route path="/pricing" element={<PricingPage onStart={() => start('dyo')} />} />
      {/* Preferred suppliers (task 9.118): the page and "Become a preferred supplier" (pages/Suppliers.tsx). */}
      <Route path="/suppliers" element={<SuppliersPage user={user} />} />
      <Route path="/suppliers/apply" element={<SupplierApplyPage user={user} checking={checkingSession} requireAuth={requireAuth} />} />
      <Route path="/signage" element={<SignagePage />} />
      <Route path="/signage/marquee" element={<MarqueeStudio user={user} requireAuth={requireAuth} onNotice={setNotice} />} />
      <Route path="/downloads" element={<DownloadsPage />} />
      <Route path="/about" element={<AboutPage />} />
      <Route path="/support" element={<SupportPage user={user} />} />
      <Route path="/privacy" element={<PrivacyPage />} />
      <Route path="/terms" element={<TermsPage />} />
      <Route path="/artboard" element={<ArtboardPage draft={draft} onChange={setDraft} user={user} onNotice={setNotice} requireAuth={requireAuth} onStart={mode => mode === 'home' ? navigate('/') : start(mode)} />} />
      <Route path="/studio" element={<Studio draft={draft} onChange={setDraft} catalog={catalog} requireAuth={requireAuth} onNotice={setNotice} user={user} />} />
      <Route path="/projects" element={protectedPage(<ProjectsPage onOpen={openProject} onCreate={() => start('dyo')} />)} />
      <Route path="/approved" element={protectedPage(<ProjectsPage approvedOnly onOpen={openProject} onCreate={() => start('dyo')} />)} />
      <Route path="/assets" element={protectedPage(<AssetsPage />)} />
      <Route path="/dashboard" element={protectedPage(<DashboardPage onOpen={openProject} onCreate={() => start('dyo')} />)} />
      <Route path="/profile" element={protectedPage(user && <ProfilePage user={user} onLogout={logout} />)} />
      <Route path="/profile/edit" element={protectedPage(user && <EditProfilePage user={user} onSaved={setUser} />)} />
      <Route path="*" element={<div className="page-shell empty-state"><h1>Off the field?</h1><p>This page doesn’t exist. Your next kit starts here.</p><Link className="button button-primary" to="/">Back to create <ArrowRight size={18} /></Link></div>} />
    </Routes></main>
    <Assist />
    {/* The footer (client design 2026-10-20): 3DEEZI ASSIST's button settles into .footer-assist while it is on screen (Assist.tsx). */}
    {!studio && <footer className="site-footer"><div className="footer-inner">
      <Link to="/" className="foot-brand" aria-label="3DEEZI home"><img src={media('images/brand-final.png')} alt="3DEEZI" width={1712} height={272} loading="lazy" decoding="async" /></Link>
      <nav className="foot-links" aria-label="About 3DEEZI"><NavLink to="/about">About</NavLink><NavLink to="/support">Support</NavLink><NavLink to="/privacy">Privacy</NavLink><NavLink to="/terms">Terms</NavLink></nav>
      <span className="foot-rule" aria-hidden="true" />
      <div className="footer-assist" data-assist-dock="" />
    </div></footer>}
    {authOpen && <AuthModal onClose={() => { setAuthOpen(false); afterAuth.current = null; }} onSuccess={(nextUser, token) => { setToken(token); setUser(nextUser); setAuthOpen(false); setNotice(`Welcome, ${nextUser.name.split(' ')[0]}. Your workspace is ready.`); const callback = afterAuth.current; afterAuth.current = null; callback?.(); }} />}
    {notice && <div className="toast" role="status"><Check size={18} /><span>{notice}</span><button className="icon-button" aria-label="Dismiss notification" onClick={() => setNotice('')}><X size={16} /></button></div>}
  </>;
}

function NotAdmin() {
  return <div className="page-shell"><div className="auth-gate panel"><ShieldCheck size={38} /><span className="eyebrow">ADMIN PANEL</span><h1>Administrators only.</h1><p>Your account doesn’t have administrator access. Ask an administrator to give it to you under Admin → Users.</p><Link className="button button-primary" to="/">Back to create <ArrowRight size={18} /></Link></div></div>;
}


function AuthModal({ onClose, onSuccess }: { onClose: () => void; onSuccess: (user: User, token: string) => void }) {
  const [register, setRegister] = useState(false);
  /** "Forgot password?": the email typed so far, while the code flow shows (null = the sign-in form). */
  const [forgot, setForgot] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setBusy(true);
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try { const result = await api<{user: User;token:string}>(register ? '/auth/register' : '/auth/login', { method: 'POST', body: JSON.stringify(values) }); onSuccess(result.user, result.token); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <dialog ref={dialog} className="modal auth-modal" onCancel={onClose} onClick={e => { if (e.target === dialog.current) onClose(); }}><button className="icon-button modal-close" onClick={onClose} aria-label="Close sign in"><X /></button><div className="auth-art"><img src={media('images/art/onboarding.jpg')} alt="Custom 3DEEZI jersey" /><div><span className="eyebrow">YOUR SPORT. YOUR WAY.</span><h2>Dream it.<br />Design it.<br /><span>Wear it.</span></h2></div></div><div className="auth-form"><img className="auth-logo" src={media('images/brand-final.png')} alt="3DEEZI" />{forgot !== null ? <ForgotPassword email={forgot} onBack={() => { setForgot(null); setError(''); }} onSuccess={onSuccess} /> : <><h2>{register ? 'Join the next generation.' : 'Welcome to your studio.'}</h2><p className="muted">{register ? 'Create an account and bring your next kit to life.' : 'Sign in to pick up where you left off.'}</p><form onSubmit={submit}>{register && <label className="field">Your name<input name="name" autoComplete="name" required maxLength={100} placeholder="Alex Morgan" /></label>}<label className="field">Email address<input type="email" name="email" autoComplete="email" required placeholder="you@yourclub.com" /></label><label className="field">Password<input type="password" name="password" autoComplete={register ? 'new-password' : 'current-password'} required minLength={register ? 8 : 1} placeholder={register ? 'At least 8 characters' : 'Enter your password'} /></label>{!register && <button type="button" className="auth-forgot-link" onClick={e => { setForgot(((e.currentTarget.form?.elements.namedItem('email') as HTMLInputElement | null)?.value ?? '').trim()); setError(''); }}>Forgot password?</button>}{register && <label className="field">Confirm password<input type="password" name="password_confirmation" autoComplete="new-password" required minLength={8} placeholder="Re-enter your password" /></label>}{error && <p className="error-message" role="alert">{error}</p>}<button className="button button-primary full-width" disabled={busy}>{busy ? <LoaderCircle className="spin" size={18} /> : null}{register ? 'CREATE ACCOUNT' : 'SIGN IN'}<ArrowRight size={18} /></button></form><p className="auth-switch">{register ? 'Already on the team?' : 'New to 3DEEZI?'} <button onClick={() => { setRegister(!register); setError(''); }}>{register ? 'Sign in' : 'Create an account'}</button></p></>}<div className="auth-secure"><ShieldCheck size={14} /> Your designs. Your own workspace.</div></div></dialog>;
}
