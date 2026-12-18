import * as THREE from 'three';

const PRESETS = [
  { id: 'studio', label: 'Current studio', colour: '#071426' },
  { id: 'charcoal', label: 'Charcoal', colour: '#14171c' },
  { id: 'navy', label: 'Navy', colour: '#071a2d' },
  { id: 'grey', label: 'Light grey', colour: '#c8ccd2' },
  { id: 'white', label: 'White', colour: '#ffffff' },
];

const STORAGE_KEY = '3deezi.studio-background.v1';
// Keep well below the usual 5 MB localStorage quota, leaving room for the rest of the app.
const MAX_STORED_PICTURE = 1_500_000;

const storedChoice = () => {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    return value && typeof value.id === 'string' ? value : null;
  } catch { return null; }
};

const storeChoice = (id, dataUrl = null) => {
  const picture = typeof dataUrl === 'string' && dataUrl.length <= MAX_STORED_PICTURE && /^data:image\/(?:png|jpeg|webp);base64,/i.test(dataUrl) ? dataUrl : null;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(picture ? { id, dataUrl: picture } : { id })); } catch {
    // A full/private store must never stop the Studio opening. Keep only the small choice if possible.
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ id })); } catch { /* storage unavailable */ }
  }
};

const css = `
#background-choice{position:fixed;right:12px;top:12px;z-index:25;font:600 12px Inter,system-ui,sans-serif;color:#eef8ff;touch-action:manipulation}
#background-choice button{font:inherit}
.bg-open{display:flex;align-items:center;gap:7px;min-height:36px;padding:0 12px;border:1px solid rgba(120,220,245,.52);border-radius:18px;background:rgba(5,14,24,.82);color:#eef8ff;box-shadow:0 5px 22px rgba(0,0,0,.28);backdrop-filter:blur(12px);cursor:pointer}
.bg-open:hover,.bg-open[aria-expanded=true]{background:rgba(10,28,43,.94);border-color:#39d9ef}.bg-open i{width:14px;height:14px;border-radius:50%;background:var(--bg-chip,#071426);border:1px solid rgba(255,255,255,.72);box-shadow:0 0 0 1px rgba(0,0,0,.3) inset}
.bg-panel{position:absolute;right:0;top:44px;width:230px;padding:11px;border:1px solid rgba(120,220,245,.42);border-radius:14px;background:rgba(5,14,24,.94);box-shadow:0 10px 36px rgba(0,0,0,.42);backdrop-filter:blur(16px)}
.bg-panel[hidden]{display:none}.bg-title{display:flex;align-items:center;justify-content:space-between;margin:0 2px 9px}.bg-title strong{font-size:13px}.bg-close{width:28px;height:28px;border:0;border-radius:50%;background:transparent;color:#dfeff7;cursor:pointer}.bg-close:hover{background:rgba(255,255,255,.1)}
.bg-presets{display:grid;grid-template-columns:repeat(3,1fr);gap:7px}.bg-preset{display:flex;flex-direction:column;align-items:center;gap:5px;padding:6px 3px;border:1px solid transparent;border-radius:9px;background:transparent;color:#cfe0e9;cursor:pointer}.bg-preset:hover{background:rgba(255,255,255,.07)}.bg-preset[aria-pressed=true]{border-color:#35d8eb;background:rgba(53,216,235,.12);color:white}.bg-preset i{display:block;width:42px;height:30px;border-radius:6px;background:var(--swatch);border:1px solid rgba(255,255,255,.35);box-shadow:0 1px 5px rgba(0,0,0,.25);background-size:cover;background-position:center}.bg-preset span{max-width:66px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10px}
.bg-upload{display:flex;width:100%;align-items:center;justify-content:center;gap:7px;min-height:36px;margin-top:9px;border:1px solid rgba(255,255,255,.22);border-radius:9px;background:rgba(255,255,255,.07);color:#eef8ff;cursor:pointer}.bg-upload:hover{background:rgba(255,255,255,.13)}.bg-hint{margin:8px 3px 1px;color:#91a7b4;font-size:10px;line-height:1.35;font-weight:500}
@media (max-width:600px){#background-choice{right:8px;top:56px}.bg-open{min-height:34px;padding:0 10px}.bg-open span{display:none}.bg-panel{max-width:calc(100vw - 28px)}}body.in-app #background-choice{right:8px;top:8px}.in-app .bg-open{min-height:34px;padding:0 10px}.in-app .bg-open span{display:none}.in-app .bg-panel{max-width:calc(100vw - 28px)}
`;

/**
 * Background selector shared by the website iframe and Flutter WebView.
 * Changing scene.background means every existing capture/download path gets
 * exactly the background visible in the Studio, without special capture code.
 */
export function createBackgroundChooser(scene, initialStudio, changed = () => {}) {
  const style = document.createElement('style');
  style.textContent = css;
  document.head.append(style);

  const root = document.createElement('div');
  root.id = 'background-choice';
  root.innerHTML = `<button class="bg-open" type="button" aria-expanded="false" aria-controls="background-panel" title="Choose Studio background"><i></i><span>BACKGROUND</span></button>
    <section class="bg-panel" id="background-panel" hidden aria-label="Studio background">
      <div class="bg-title"><strong>Studio background</strong><button class="bg-close" type="button" aria-label="Close">&#10005;</button></div>
      <div class="bg-presets"></div>
      <button class="bg-upload" type="button">&#8679; Upload your picture</button>
      <input type="file" accept="image/png,image/jpeg,image/webp" hidden>
      <p class="bg-hint">Your picture stays on this device. Mockups and downloaded 3D pictures use the background shown here.</p>
    </section>`;
  document.body.append(root);

  const open = root.querySelector('.bg-open'), panel = root.querySelector('.bg-panel');
  const presets = root.querySelector('.bg-presets'), input = root.querySelector('input');
  let studio = initialStudio, active = 'studio', custom = null, uploadUrl = '', customDataUrl = '';
  let hostInsets = {};
  const place = () => {
    let clippedRight = 0;
    try {
      const frame = window.frameElement, rect = frame?.getBoundingClientRect();
      if (rect && window.parent !== window) {
        const scale = rect.width / innerWidth || 1;
        clippedRight = Math.max(0, rect.right - window.parent.innerWidth) / scale;
      }
    } catch { /* cross-origin hosts can still provide explicit insets */ }
    // (Only the app's insets or a frame cut off at the side move it: otherwise the stylesheet's own places apply, as
    // before: 12px on a wide screen, below the project name (top 56px) on a phone.)
    const own = hostInsets.top != null || hostInsets.right != null;
    root.style.top = own ? `${Math.max(8, (Number(hostInsets.top) || 0) + 8)}px` : '';
    root.style.right = own || clippedRight > 0 ? `${Math.max(8, (Number(hostInsets.right) || 0) + clippedRight + 8)}px` : '';
  };
  place();
  window.addEventListener('resize', place);
  try { window.parent.addEventListener('resize', place); } catch { /* cross-origin parent */ }

  const buttonFor = (id) => presets.querySelector(`[data-background="${id}"]`);
  const show = (yes) => { panel.hidden = !yes; open.setAttribute('aria-expanded', String(yes)); };
  const mark = (id, label, swatch) => {
    active = id;
    for (const button of presets.querySelectorAll('.bg-preset')) button.setAttribute('aria-pressed', String(button.dataset.background === id));
    open.style.setProperty('--bg-chip', swatch || '#071426');
    open.title = `Studio background: ${label}`;
    changed({ id, label });
  };
  const use = (id, remember = true) => {
    const preset = PRESETS.find((p) => p.id === id);
    if (id === 'studio') scene.background = studio;
    else if (id === 'upload' && custom) scene.background = custom;
    else if (preset) scene.background = new THREE.Color(preset.colour);
    else return false;
    const label = id === 'upload' ? 'Your picture' : preset.label;
    mark(id, label, id === 'upload' && uploadUrl ? `url("${uploadUrl}")` : preset?.colour);
    cover();
    if (remember) storeChoice(id, id === 'upload' ? customDataUrl : null);
    return true;
  };

  const uploadButton = () => {
    let button = buttonFor('upload');
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'bg-preset';
      button.dataset.background = 'upload';
      button.innerHTML = '<i></i><span>Your picture</span>';
      button.addEventListener('click', () => { use('upload'); show(false); });
      presets.append(button);
    }
    return button;
  };

  const loadCustom = (dataUrl, remember = true) => {
    if (!/^data:image\/(?:png|jpeg|webp);base64,/i.test(dataUrl)) return false;
    new THREE.TextureLoader().load(dataUrl, (texture) => {
      if (custom) custom.dispose();
      if (uploadUrl.startsWith('blob:')) URL.revokeObjectURL(uploadUrl);
      custom = texture;
      uploadUrl = dataUrl;
      customDataUrl = dataUrl.length <= MAX_STORED_PICTURE ? dataUrl : '';
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
      uploadButton().style.setProperty('--swatch', `url("${dataUrl}")`);
      use('upload', false);
      if (remember) storeChoice('upload', customDataUrl);
      show(false);
    });
    return true;
  };

  for (const preset of PRESETS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'bg-preset';
    button.dataset.background = preset.id;
    button.setAttribute('aria-pressed', String(preset.id === active));
    button.style.setProperty('--swatch', preset.colour);
    button.innerHTML = `<i></i><span>${preset.label}</span>`;
    button.addEventListener('click', () => { use(preset.id); show(false); });
    presets.append(button);
  }

  open.addEventListener('click', () => show(panel.hidden));
  root.querySelector('.bg-close').addEventListener('click', () => show(false));
  root.querySelector('.bg-upload').addEventListener('click', () => input.click());
  document.addEventListener('pointerdown', (event) => { if (!panel.hidden && !root.contains(event.target)) show(false); });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') show(false); });
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (!file) return;
    if (!/^image\/(?:png|jpeg|webp)$/.test(file.type)) return;
    const reader = new FileReader();
    reader.addEventListener('load', () => loadCustom(String(reader.result || '')));
    reader.readAsDataURL(file);
    input.value = '';
  });

  const cover = () => {
    const texture = scene.background;
    if (!texture?.isTexture || !texture.image?.width) return;
    const view = innerWidth / innerHeight, image = texture.image.width / texture.image.height;
    texture.repeat.set(view > image ? 1 : view / image, view > image ? image / view : 1);
    texture.offset.set(view > image ? 0 : (1 - view / image) / 2, view > image ? (1 - image / view) / 2 : 0);
    texture.needsUpdate = true;
  };
  const setStudio = (texture) => {
    studio = texture;
    if (active === 'studio') scene.background = texture;
    cover();
  };
  const set = (value) => {
    if (typeof value === 'string') return use(value);
    if (value?.dataUrl) return loadCustom(value.dataUrl);
    return false;
  };

  mark('studio', 'Current studio', PRESETS[0].colour);
  const saved = storedChoice();
  if (saved?.id === 'upload' && saved.dataUrl) loadCustom(saved.dataUrl, false);
  else if (saved?.id !== 'upload' && PRESETS.some((preset) => preset.id === saved?.id)) use(saved.id, false);
  return {
    set, setStudio, cover,
    insets(v = {}) {
      hostInsets = v;
      place();
    },
    get value() { return { id: active, label: active === 'upload' ? 'Your picture' : PRESETS.find((p) => p.id === active)?.label }; },
    dispose() { custom?.dispose(); if (uploadUrl.startsWith('blob:')) URL.revokeObjectURL(uploadUrl); window.removeEventListener('resize', place); try { window.parent.removeEventListener('resize', place); } catch { /* cross-origin parent */ } root.remove(); style.remove(); },
  };
}
