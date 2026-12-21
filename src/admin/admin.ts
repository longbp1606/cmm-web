/* The admin editor at /admin. Plain DOM code (no React): it loads the content, builds a form for each part of the site, and saves it all at once. */
import type {
  AltTab, Block, BlockOf, BlockType, ButtonBlock, Content, Faq, LoginResponse, MeResponse, Piece, SiteEvent, TableBlock, TalentItem, TicketBlock, UploadResponse, Venue
} from '../../shared/content';
import { parseYouTube } from '../../shared/youtube';
import { makeArt } from '../art';
import '../styles/tailwind.css';
import { liveReload } from '../dev-reload';

/* npm run dev only: restyle when public/*.css changes. Never reloads, so unsaved edits are kept. */
liveReload({ reloadOnContent: false, reloadOnOther: false });

/* ---------- small DOM helpers ---------- */
function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const n = document.getElementById(id);
  if (!n) throw new Error('The admin page is missing #' + id);
  return n as T;
}
type Listeners = { [K in keyof HTMLElementEventMap]?: (e: HTMLElementEventMap[K]) => void };
/** text and class set those properties, on adds listeners, anything else becomes an attribute. */
type ElProps = { text?: string; class?: string; on?: Listeners; [attr: string]: unknown };
type Child = Node | null | undefined | false;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props?: ElProps | null, children?: Child[]): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (props) for (const [k, v] of Object.entries(props)) {
    if (v === undefined) continue;
    if (k === 'text') n.textContent = String(v);
    else if (k === 'class') n.className = String(v);
    else if (k === 'on') for (const [ev, fn] of Object.entries(v as Record<string, EventListener>)) n.addEventListener(ev, fn);
    else n.setAttribute(k, String(v));
  }
  for (const c of children || []) if (c) n.appendChild(c);
  return n;
}
/** The forms edit items field by field, by name. This is the one place where an item is treated as a plain record. */
const rec = (o: object): Record<string, unknown> => o as Record<string, unknown>;
const asText = (v: unknown): string => (v == null ? '' : String(v));

/* ---------- state ---------- */
let csrf = '';
let C!: Content;               // set by loadAll() before any panel is drawn
let dirty = false, conflict = false, activeTab = 'site';

function uid(p: string): string { return p + Math.random().toString(36).slice(2, 10); }
const byStartDesc = (a: SiteEvent, b: SiteEvent) => new Date(b.start).getTime() - new Date(a.start).getTime();
type SelectOption = [value: string, label: string];
function eventOptions(): SelectOption[] {
  return C.events.slice().sort(byStartDesc).map((e): SelectOption => [e.id, e.title + ' (' + new Date(e.start).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }) + ')']);
}
const findEvent = (id: string): SiteEvent | undefined => C.events.find((x) => x.id === id);
let toastTimer: ReturnType<typeof setTimeout> | undefined;
function toast(m: string): void { const t = $('toast'); t.textContent = m; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3200); }

/* ---------- server calls ---------- */
type ApiFailure = Error & { status: number };
function api<T>(method: string, url: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (method !== 'GET') { headers['Content-Type'] = 'application/json'; headers['X-CSRF-Token'] = csrf; }
  return fetch(url, { method, credentials: 'same-origin', headers, body: body === undefined ? undefined : JSON.stringify(body) }).then((r) =>
    r.json().catch(() => ({})).then((j: unknown) => {
      if (!r.ok) {
        const msg = j && typeof j === 'object' && typeof (j as { error?: unknown }).error === 'string' ? (j as { error: string }).error : 'Request failed (' + r.status + ')';
        if (r.status === 401) showLogin('Your session ended. Sign in again.');
        throw Object.assign(new Error(msg), { status: r.status }) as ApiFailure;
      }
      return j as T;
    }));
}
const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) return reject(new Error('Choose a PNG, JPG, WebP or GIF image.'));
    if (file.size > 6 * 1024 * 1024) return reject(new Error('That image is over 6 MB.'));
    const r = new FileReader();
    r.onload = () => { resolve(String(r.result)); };
    r.onerror = () => { reject(new Error('Could not read that file.')); };
    r.readAsDataURL(file);
  });
}

/* ---------- dates ---------- */
/** An ISO time as the value of a datetime-local input, in the admin's own time zone. */
function toLocalInput(iso: string): string {
  const d = new Date(iso); if (isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
}
function fromLocalInput(v: string): string { const d = new Date(v); return isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString(); }
function eventDay(id: string): string { const e = findEvent(id); return e && e.start ? toLocalInput(e.start).slice(0, 10) : ''; }
function todayStr(): string { return new Date().toISOString().slice(0, 10); }

/* ---------- unsaved-changes bar ---------- */
function markDirty(): void { dirty = true; updateBar(); }
function updateBar(): void {
  const bar = $('savebar');
  bar.hidden = !(dirty || conflict);
  bar.classList.toggle('conflict', conflict);
  $('save-msg').textContent = conflict ? 'The site was changed somewhere else. Reload to get the latest version.' : 'You have unsaved changes.';
  $('save').textContent = conflict ? 'Reload' : 'Save changes';
}
window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
$<HTMLButtonElement>('save').addEventListener('click', () => {
  if (conflict) { dirty = false; conflict = false; void loadAll(); return; }
  const badYt = C.talent.items.find((x) => String(x.youtube || '').trim() && !ytKind(x.youtube));
  if (badYt) { showTab('talent'); toast('Talent "' + badYt.name + '": the link is not a YouTube video or playlist. Fix it or clear it, then save.'); return; }
  C.pieces.forEach((p) => { const d = eventDay(p.event); if (d) p.date = d; });   // a photo takes its event's date
  const btn = $<HTMLButtonElement>('save'); btn.disabled = true;
  api<Content>('PUT', '/api/admin/content', { rev: C.rev, content: C }).then((c) => {
    C = c; dirty = false; updateBar(); renderPanels(); toast('Saved. The site is updated.');
  }).catch((e: unknown) => {
    if ((e as Partial<ApiFailure>).status === 409) { conflict = true; updateBar(); } else toast(errorText(e));
  }).then(() => { btn.disabled = false; });
});

/* ---------- form building blocks ---------- */
type StringKeys<T> = Extract<keyof T, string>;
type FieldInput = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
type ImageOpts = { /** a background: shows a blank placeholder instead of sample art */ bg?: boolean; /** warn below this width, in pixels */ minW?: number };
type FieldType = 'text' | 'textarea' | 'select' | 'localdt' | 'datetime' | 'number' | 'url' | 'date' | 'image' | 'checkbox' | 'youtube';
type FieldDef<T> = {
  key: StringKeys<T>;
  label: string;
  type?: FieldType;
  max?: number;
  rows?: number;
  wide?: boolean;
  options?: () => SelectOption[];
  /** values offered while typing, so spelling stays consistent */
  suggest?: () => string[];
  onChange?: (item: T, input: FieldInput) => void;
  /** images only: let the admin choose the file name before uploading */
  rename?: boolean;
  opts?: ImageOpts;
};

const EMPTY_THUMB = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" fill="#e3eaf0"/><path d="M18 66l18-20 14 14 10-10 18 16v8H18z" fill="#b8c7d4"/><circle cx="66" cy="32" r="7" fill="#b8c7d4"/></svg>');

function imageField<T extends object>(item: T, key: StringKeys<T>, label: string, rename = false, opts: ImageOpts = {}): HTMLElement {
  const r = rec(item);
  const value = (): string => asText(r[key]);
  const thumb = el('img', { class: 'thumb', alt: '' });
  const seed = asText(r.id) || 'hero';
  function show() { thumb.src = value() || (opts.bg ? EMPTY_THUMB : makeArt(seed, '')); }
  show();
  const input = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', hidden: '' });
  const pick = el('button', { type: 'button', class: 'btn sm', text: value() ? 'Replace image' : 'Upload image', on: { click: () => { input.click(); } } });
  function current(): string { return value() ? 'Saved in the uploads folder as ' + value().split('/').pop() : (opts.bg ? 'No image. The plain theme colour is used.' : 'Showing generated sample art'); }
  const hint = el('p', { class: 'hint', text: current() });
  const clear = el('button', { type: 'button', class: 'btn sm', text: opts.bg ? 'Remove image' : 'Use sample art', on: { click: () => { r[key] = ''; show(); pick.textContent = 'Upload image'; hint.textContent = current(); hint.classList.remove('err'); markDirty(); } } });
  /* Tell the admin when a picture is too small to look sharp as a background. */
  function sizeNote(f: File) {
    const minW = opts.minW;
    if (!minW || !window.createImageBitmap) return;
    createImageBitmap(f).then((bm) => {
      const w = bm.width, h = bm.height; bm.close();
      hint.textContent = current() + '. Picture size: ' + w + ' × ' + h + ' px.' + (w < minW ? ' That is small for a background and may look blurry. Aim for at least ' + minW + ' px wide.' : (w / h < 1.3 ? ' This is nearly square, so a lot of it will be cropped on wide screens. A 16:9 landscape picture fits best.' : ' Good size.'));
      hint.classList.toggle('err', w < minW);
    }).catch(() => { /* not readable in this browser, skip the note */ });
  }
  function upload(f: File, name?: string) {
    pick.disabled = true; pick.textContent = 'Uploading…';
    return readFile(f).then((data) => api<UploadResponse>('POST', '/api/admin/upload', { data, name }))
      .then((res) => { r[key] = res.path; show(); hint.textContent = current(); hint.classList.remove('err'); markDirty(); sizeNote(f); })
      .catch((e: unknown) => { toast(errorText(e)); })
      .then(() => { pick.disabled = false; pick.textContent = 'Replace image'; input.value = ''; });
  }
  /* With rename on, the admin sees the file name first and can change it before it is saved. */
  const namer = el('div', { class: 'namer', hidden: '' });
  input.addEventListener('change', () => {
    const f = input.files?.[0]; if (!f) return;
    if (!rename) { void upload(f); return; }
    const ext = (/\.([A-Za-z0-9]+)$/.exec(f.name)?.[1] || '').toLowerCase();
    const box = el('input', { class: 'field', type: 'text', maxlength: '70', 'aria-label': 'File name' });
    box.value = f.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^[-_]+|[-_]+$/g, '');
    const go = el('button', { type: 'button', class: 'btn sm primary', text: 'Save image', on: { click: () => { namer.hidden = true; void upload(f, box.value); } } });
    const no = el('button', { type: 'button', class: 'btn sm', text: 'Cancel', on: { click: () => { namer.hidden = true; input.value = ''; } } });
    namer.innerHTML = ''; namer.hidden = false;
    namer.appendChild(el('label', null, [document.createTextNode('File name'), box, el('span', { class: 'hint', text: 'Letters, numbers, - and _ only. The ending (.' + (ext || 'png') + ') is set from the picture itself. A name already in use gets -2, -3 and so on, so nothing is overwritten.' })]));
    namer.appendChild(el('div', { class: 'acts' }, [go, no]));
    box.focus();
  });
  return el('div', { class: 'imgfield' }, [thumb, el('div', null, [el('div', { class: 'acts' }, [pick, clear, input]), el('strong', { text: label, class: 'muted' })]), hint, namer]);
}

/** What a pasted YouTube link is, using the same check as the server, so the admin can say so before saving. */
function ytKind(v: unknown): 'video' | 'playlist' | null { return parseYouTube(v)?.kind ?? null; }
function ytHint(v: string): string {
  const k = ytKind(v);
  if (!String(v || '').trim()) return 'Paste a YouTube video or playlist link. A playlist gets a Shuffle button.';
  if (k === 'playlist') return '✓ Playlist. Visitors get a Shuffle button, and it starts on a random video each time the page loads.';
  if (k === 'video') return '✓ Single video.';
  return '✗ That is not a YouTube video or playlist link. Use a link like youtube.com/watch?v=… or youtube.com/playlist?list=…';
}

function field<T extends object>(item: T, f: FieldDef<T>): HTMLElement {
  const r = rec(item);
  if (f.type === 'image') return imageField(item, f.key, f.label, f.rename, f.opts);
  if (f.type === 'checkbox') {
    const cb = el('input', { type: 'checkbox' }); cb.checked = !!r[f.key];
    cb.addEventListener('change', () => { r[f.key] = cb.checked; markDirty(); });
    return el('label', { class: 'check-row' }, [cb, el('span', { text: f.label })]);
  }
  if (f.type === 'youtube') {
    const yl = el('label', { class: 'wide' }, [el('span', { text: f.label })]), yi = el('input', { class: 'field', type: 'text', maxlength: '300', placeholder: 'https://www.youtube.com/…' });
    yi.value = asText(r[f.key]);
    const yh = el('p', { class: 'hint', text: ytHint(yi.value) });
    const mark = () => { yh.classList.toggle('err', !!yi.value.trim() && !ytKind(yi.value)); };
    yi.addEventListener('input', () => { r[f.key] = yi.value; yh.textContent = ytHint(yi.value); mark(); markDirty(); });
    mark();
    yl.appendChild(yi); yl.appendChild(yh); return yl;
  }
  const lab = el('label', { class: f.wide ? 'wide' : '' }, [el('span', { text: f.label })]);
  let inp: FieldInput;
  if (f.type === 'textarea') { inp = el('textarea', { class: 'field', rows: f.rows || 3 }); inp.value = asText(r[f.key]); }
  else if (f.type === 'select') {
    const sel = el('select', { class: 'field' });
    (f.options ? f.options() : []).forEach(([v, t]) => { sel.appendChild(el('option', { value: v, text: t })); });
    sel.value = asText(r[f.key]);
    inp = sel;
  } else if (f.type === 'localdt') { inp = el('input', { class: 'field', type: 'datetime-local' }); inp.value = asText(r[f.key]); }
  else if (f.type === 'datetime') { inp = el('input', { class: 'field', type: 'datetime-local' }); inp.value = toLocalInput(asText(r[f.key])); }
  else {
    const box = el('input', { class: 'field', type: f.type || 'text' }); box.value = asText(r[f.key]);
    if (f.type === 'number') box.min = '0';
    if (f.suggest) {                                   // offer the values already in use, so spelling stays consistent
      const dl = el('datalist', { id: uid('dl') }); f.suggest().forEach((g) => { dl.appendChild(el('option', { value: g })); });
      box.setAttribute('list', dl.id); lab.appendChild(dl);
    }
    inp = box;
  }
  if (f.max && !(inp instanceof HTMLSelectElement)) inp.maxLength = f.max;
  const input = inp;
  input.addEventListener('input', () => {
    r[f.key] = f.type === 'number' ? Math.max(0, parseInt(input.value || '0', 10) || 0) : f.type === 'datetime' ? fromLocalInput(input.value) : input.value;
    if (f.onChange) f.onChange(item, input);
    markDirty();
  });
  lab.appendChild(input);
  return lab;
}

/** How one list is edited: gallery, events, FAQ, people, and the lists inside blocks. */
type ListCfg<T> = {
  noun: string;
  addLabel: string;
  empty: string;
  title: (item: T) => string;
  /** a new item; `group` is the event picked in the filter, if any */
  make: (group: string) => T;
  fields: () => FieldDef<T>[];
  /** add new items at the end instead of the top */
  append?: boolean;
  searchable?: boolean;
  /** a filter by one field, such as the event */
  group?: { key: StringKeys<T>; options: () => SelectOption[] };
  /** only items that pass are shown, such as upcoming events */
  include?: (item: T) => boolean;
  afterChange?: () => void;
};

/** One editor for every list: add, move up and down, delete, and a form per item. */
function listEditor<T extends object>(host: HTMLElement, list: T[], cfg: ListCfg<T>): void {
  host.innerHTML = '';
  let group: HTMLSelectElement | null = null;
  let filter: HTMLInputElement | null = null;
  const changed = () => { markDirty(); redraw(); if (cfg.afterChange) cfg.afterChange(); };
  const add = el('button', { type: 'button', class: 'btn primary', text: cfg.addLabel, on: { click: () => {
    const item = cfg.make(group && group.value && group.value !== '__none' ? group.value : '');
    if (cfg.append) list.push(item); else list.unshift(item);
    changed();
  } } });
  const tools = el('div', { class: 'addrow' }, [add]);
  if (cfg.group) {
    const g = el('select', { class: 'field', 'aria-label': 'Filter by event' });
    const opts: SelectOption[] = [['', 'All events'], ...cfg.group.options()];
    opts.forEach(([v, t]) => { g.appendChild(el('option', { value: v, text: t })); });
    g.addEventListener('change', redraw);
    tools.appendChild(g); group = g;
  }
  if (cfg.searchable) {
    filter = el('input', { class: 'field', type: 'search', placeholder: 'Filter this list', 'aria-label': 'Filter list' });
    filter.addEventListener('input', redraw);
    tools.appendChild(filter);
  }
  const box = el('div', { class: 'stack' });
  host.appendChild(tools); host.appendChild(box);

  function swap(i: number, k: number) { const t = list[i]!; list[i] = list[k]!; list[k] = t; changed(); }
  function redraw() {
    box.innerHTML = '';
    const q = filter ? filter.value.trim().toLowerCase() : '';
    let shown = 0;
    list.forEach((item, i) => {
      if (cfg.include && !cfg.include(item)) return;
      if (q && !cfg.title(item).toLowerCase().includes(q)) return;
      if (group && group.value && cfg.group && rec(item)[cfg.group.key] !== (group.value === '__none' ? '' : group.value)) return;
      shown++;
      const head = el('div', { class: 'item-head' }, [
        el('strong', { text: cfg.title(item) || cfg.noun }),
        el('div', { class: 'mini' }, [
          el('button', { type: 'button', class: 'btn sm', 'aria-label': 'Move up', text: '↑', on: { click: () => { if (i > 0) swap(i, i - 1); } } }),
          el('button', { type: 'button', class: 'btn sm', 'aria-label': 'Move down', text: '↓', on: { click: () => { if (i < list.length - 1) swap(i, i + 1); } } }),
          el('button', { type: 'button', class: 'btn sm danger', text: 'Delete', on: { click: () => { if (confirm('Delete this ' + cfg.noun + '?')) { list.splice(i, 1); changed(); } } } })
        ])
      ]);
      const fields = el('div', { class: 'fields' });
      cfg.fields().forEach((f) => { fields.appendChild(field(item, f)); });
      box.appendChild(el('div', { class: 'item' }, [head, fields]));
    });
    if (!shown) box.appendChild(el('div', { class: 'list-empty', text: (q || (group && group.value)) ? 'Nothing matches that filter.' : cfg.empty }));
  }
  redraw();
}

/* ---------- panels ---------- */
const TABS: [id: string, label: string][] = [['site', 'Main'], ['gallery', 'Gallery'], ['events', 'Upcoming'], ['alt', 'Alternative'], ['talent', 'Talent'], ['faq', 'FAQ'], ['account', 'Account']];

function panel(id: string, title: string, note?: string): HTMLElement {
  const p = el('section', { class: 'panel', id: 'panel-' + id, role: 'tabpanel', hidden: '' }, [el('h2', { text: title })]);
  if (note) p.appendChild(el('p', { class: 'muted', text: note }));
  return p;
}
const VEIL_OPTIONS = (medium: number, strong: number): SelectOption[] => [['0', 'None (picture at full strength)'], ['40', 'Light'], [String(medium), 'Medium (recommended)'], [String(strong), 'Strong']];

function sitePanel(): HTMLElement {
  const p = panel('site', 'Main', 'The words and the main picture at the top of your home page.');
  const s = C.site, f = el('div', { class: 'stack' });
  f.appendChild(el('div', { class: 'item' }, [el('div', { class: 'fields' }, [
    field(s, { key: 'name', label: 'Site name', max: 60 }),
    field(s, { key: 'eyebrow', label: 'Line above the headline', max: 100 }),
    field(s, { key: 'headline', label: 'Headline', max: 140, wide: true }),
    field(s, { key: 'lead', label: 'About section (below the title banner). A blank line starts a new paragraph.', type: 'textarea', rows: 8, max: 1500, wide: true }),
    field(s, { key: 'footer', label: 'Footer text', type: 'textarea', max: 600, wide: true }),
    imageField(s, 'heroImage', 'Fallback picture. The top of the home page plays a random slideshow of gallery photos, and shows this only while the gallery has no photos.')
  ])]));
  const TIP = ' Best size: 2560 × 1440 px (16:9, landscape). Smallest that still looks sharp: 1920 × 1080 px. JPG or WebP under 1 MB loads fastest (up to 6 MB is accepted). Keep the main subject near the middle, because phones crop the left and right edges.';
  f.appendChild(el('div', { class: 'item' }, [el('h3', { text: 'Section backgrounds' }),
    el('p', { class: 'hint', text: 'Each picture fills the background of one part of the home page and stays in place while visitors scroll.' + TIP }),
    el('div', { class: 'fields' }, [
      imageField(s, 'bgMain', '1. Main part: the top banner and gallery', false, { bg: true, minW: 1920 }),
      imageField(s, 'bgCalendar', '2. Calendar: the event calendar section', false, { bg: true, minW: 1920 }),
      imageField(s, 'bgCommunity', '3. FAQ: the questions section down to the footer', false, { bg: true, minW: 1920 }),
      field(s, { key: 'bgVeil', label: 'Veil over the backgrounds, so the text stays easy to read', type: 'select', options: () => VEIL_OPTIONS(70, 85), onChange: (item, sel) => { item.bgVeil = parseInt(sel.value, 10) || 0; } })
    ])]));
  p.appendChild(f);
  return p;
}

function galleryPanel(): HTMLElement {
  const p = panel('gallery', 'Gallery', 'Add, replace and remove pictures, and choose which event each belongs to.');
  const mgr = el('div', { class: 'item' });
  const host = el('div', { class: 'gap-top' });
  p.appendChild(mgr); p.appendChild(host);

  const eventTitleOf = (id: string): string => findEvent(id)?.title || 'No event';
  const pieceCount = (id: string): number => C.pieces.filter((x) => x.event === id).length;

  function drawPieces() {
    listEditor<Piece>(host, C.pieces, {
      noun: 'piece', addLabel: 'Add a piece', empty: 'No pieces yet. Add the first one.', searchable: true,
      group: { key: 'event', options: () => [...eventOptions(), ['__none', 'No event']] },
      title: (i) => eventTitleOf(i.event) + ' · ' + (eventDay(i.event) || i.date || ''),
      make: (ev) => ({ id: uid('p'), title: 'Photo', artist: '', event: ev || '', date: eventDay(ev) || todayStr(), likes: 0, image: '', highlight: false }),
      fields: () => [
        { type: 'image', key: 'image', label: 'Picture' },
        { key: 'event', label: 'Event', type: 'select', options: () => [['', 'No event'], ...eventOptions()],
          onChange: (item, sel) => {                       // picking an event copies its date onto the photo
            const d = eventDay(item.event); if (!d) return;
            item.date = d;
            const hd = sel.closest('.item')?.querySelector('.item-head strong');
            if (hd) hd.textContent = eventTitleOf(item.event) + ' · ' + d;
          } }
      ]
    });
  }

  function drawMgr() {
    mgr.innerHTML = '';
    mgr.appendChild(el('div', { class: 'item-head' }, [
      el('h3', { text: 'Events in the gallery' }),
      el('button', { type: 'button', class: 'btn primary sm', text: 'Add an event', on: { click: () => {
        const d = new Date(); d.setHours(0, 0, 0, 0);
        C.events.unshift({ id: uid('e'), title: 'New event', desc: '', start: d.toISOString(), place: '', link: '' });
        markDirty(); drawMgr(); drawPieces();
      } } })
    ]));
    mgr.appendChild(el('p', { class: 'muted', text: 'Rename an event or change its date here. Events dated in the past only appear as gallery buttons. Upcoming events also show on the Upcoming page. Add a description, place or link in the Upcoming tab (older events are under "Past events and meet-ups").' }));
    const rows = el('div', { class: 'stack' });
    const sorted = C.events.slice().sort(byStartDesc);
    if (!sorted.length) rows.appendChild(el('div', { class: 'list-empty', text: 'No events yet. Add the first one.' }));
    sorted.forEach((ev) => {
      const title = el('input', { class: 'field', type: 'text', maxlength: '80', 'aria-label': 'Event name' }); title.value = ev.title;
      title.addEventListener('input', () => { ev.title = title.value; markDirty(); });
      title.addEventListener('change', drawPieces);
      const date = el('input', { class: 'field', type: 'date', 'aria-label': 'Event date' }); date.value = toLocalInput(ev.start).slice(0, 10);
      date.addEventListener('change', () => {
        if (!date.value) return;
        let d = new Date(ev.start); if (isNaN(d.getTime())) d = new Date();
        const [y, mo, day] = date.value.split('-').map(Number);
        d.setFullYear(y!, mo! - 1, day!);
        ev.start = d.toISOString(); markDirty(); drawMgr(); drawPieces();
      });
      const n = pieceCount(ev.id);
      const del = el('button', { type: 'button', class: 'btn sm danger', text: 'Remove', on: { click: () => {
        if (!confirm('Remove "' + ev.title + '"? Its ' + n + (n === 1 ? ' picture stays' : ' pictures stay') + ' in the gallery and moves to "No event".')) return;
        C.pieces.forEach((x) => { if (x.event === ev.id) x.event = ''; });
        C.events.splice(C.events.indexOf(ev), 1);
        markDirty(); drawMgr(); drawPieces();
      } } });
      rows.appendChild(el('div', { class: 'evrow' }, [title, date, el('span', { class: 'muted', text: n + (n === 1 ? ' picture' : ' pictures') }), del]));
    });
    mgr.appendChild(rows);
  }
  drawMgr(); drawPieces();
  return p;
}

function isUpcoming(e: SiteEvent): boolean { return new Date(e.start).getTime() >= Date.now() - 3 * 3600e3; }
function eventFields(): FieldDef<SiteEvent>[] {
  return [
    { key: 'title', label: 'Name', max: 80 },
    { key: 'start', label: 'Date and time (your local time)', type: 'datetime' },
    { key: 'link', label: 'Link on the name (optional, for example https://...)', type: 'url', max: 500, wide: true },
    { key: 'place', label: 'Where', max: 80 },
    { key: 'desc', label: 'Description', type: 'textarea', max: 300, wide: true }
  ];
}
/** Redraws the events panel in place, so an event that moved between upcoming and past shows in the right list. */
function rebuildEvents(): void {
  const old = document.getElementById('panel-events'); if (!old) return;
  const wasOpen = old.querySelector<HTMLDetailsElement>('details.past')?.open;
  const fresh = eventsPanel(); old.replaceWith(fresh); fresh.hidden = false;
  const det = fresh.querySelector<HTMLDetailsElement>('details.past');
  if (wasOpen && det) det.open = true;
}
function eventsPanel(): HTMLElement {
  const p = panel('events', 'Upcoming events', 'These show on the Upcoming page and in the calendar. Add a link and the event name becomes a clickable link that opens in a new tab. An event moves to the past list a few hours after it starts.');
  const upHost = el('div'); p.appendChild(upHost);
  listEditor<SiteEvent>(upHost, C.events, {
    noun: 'event', addLabel: 'Add an upcoming event', empty: 'No upcoming events yet. Add one.', include: isUpcoming, afterChange: rebuildEvents,
    title: (i) => i.title,
    make: () => ({ id: uid('e'), title: 'New event', desc: '', link: '', start: new Date(Date.now() + 7 * 864e5).toISOString(), place: 'Online' }),
    fields: eventFields
  });
  const det = el('details', { class: 'past' }, [el('summary', { text: 'Past events and meet-ups' })]);
  const pastHost = el('div', { class: 'gap-top' }); det.appendChild(pastHost); p.appendChild(det);
  listEditor<SiteEvent>(pastHost, C.events, {
    noun: 'event', addLabel: 'Add a past event', empty: 'No past events yet.', include: (e) => !isUpcoming(e), afterChange: rebuildEvents,
    title: (i) => i.title,
    make: () => ({ id: uid('e'), title: 'Past event', desc: '', link: '', start: new Date(Date.now() - 864e5).toISOString(), place: 'In person' }),
    fields: eventFields
  });
  return p;
}

/* ---------- Alternative: tabs made of blocks ---------- */
const openTabs: Record<string, boolean> = {};
const WIDTH_OPTS = (): SelectOption[] => [['full', 'Full width'], ['left', 'Left column'], ['right', 'Right column']];
const tabOptions = (): SelectOption[] => C.alt.tabs.map((t): SelectOption => [t.id, 'Tab: ' + t.label]);

/** Where a button or ticket leads: a web address, or one of the tabs. */
function linkControls(b: TicketBlock | ButtonBlock): HTMLElement[] {
  const sel = el('select', { class: 'field' });
  sel.appendChild(el('option', { value: '', text: 'A web address' }));
  tabOptions().forEach(([v, t]) => { sel.appendChild(el('option', { value: v, text: t })); });
  sel.value = b.tab || '';
  const urlLab = field(b, { key: 'url', label: 'Web address (leave empty to grey the button out)', type: 'url', max: 500, wide: true });
  const sync = () => { urlLab.hidden = !!sel.value; };
  sel.addEventListener('change', () => { b.tab = sel.value; sync(); markDirty(); });
  sync();
  return [el('label', null, [el('span', { text: 'Opens' }), sel]), urlLab];
}

function tableEditor(b: TableBlock): HTMLElement {
  const wrap = el('div', { class: 'tbl-edit' });
  function cell(get: () => string, set: (v: string) => void, label: string) {
    const i = el('input', { class: 'field', type: 'text', maxlength: '200', 'aria-label': label }); i.value = get();
    i.addEventListener('input', () => { set(i.value); markDirty(); }); return i;
  }
  function draw() {
    wrap.innerHTML = '';
    const tbl = el('table'), hr = el('tr');
    b.cols.forEach((_c, ci) => {
      const th = el('th', null, [cell(() => b.cols[ci]!, (v) => { b.cols[ci] = v; }, 'Column ' + (ci + 1) + ' heading')]);
      if (b.cols.length > 1) th.appendChild(el('button', { type: 'button', class: 'btn sm danger', text: 'Remove column', on: { click: () => { b.cols.splice(ci, 1); b.rows.forEach((r) => { r.splice(ci, 1); }); markDirty(); draw(); } } }));
      hr.appendChild(th);
    });
    hr.appendChild(el('th'));
    tbl.appendChild(el('thead', null, [hr]));
    const tb = el('tbody');
    b.rows.forEach((row, ri) => {
      const tr = el('tr');
      b.cols.forEach((_c, ci) => { tr.appendChild(el('td', null, [cell(() => row[ci] || '', (v) => { row[ci] = v; }, 'Row ' + (ri + 1) + ', column ' + (ci + 1))])); });
      tr.appendChild(el('td', null, [el('button', { type: 'button', class: 'btn sm danger', text: 'Remove row', on: { click: () => { b.rows.splice(ri, 1); markDirty(); draw(); } } })]));
      tb.appendChild(tr);
    });
    tbl.appendChild(tb);
    wrap.appendChild(el('div', { class: 'tbl-scroll' }, [tbl]));
    wrap.appendChild(el('div', { class: 'acts' }, [
      el('button', { type: 'button', class: 'btn sm', text: 'Add a row', on: { click: () => { b.rows.push(b.cols.map(() => '')); markDirty(); draw(); } } }),
      el('button', { type: 'button', class: 'btn sm', text: 'Add a column', on: { click: () => { if (b.cols.length >= 6) { toast('A table can have up to 6 columns.'); return; } b.cols.push('Column ' + (b.cols.length + 1)); b.rows.forEach((r) => { r.push(''); }); markDirty(); draw(); } } })
    ]));
    wrap.appendChild(el('p', { class: 'hint', text: 'The first row holds the column headings. Clear them all to hide the heading row.' }));
  }
  draw(); return wrap;
}

/** The first text field an item has, used as its heading in a list. */
function defaultTitle(i: object): string {
  const r = rec(i);
  for (const k of ['title', 'text', 'name', 'caption', 'what', 'date']) if (typeof r[k] === 'string' && r[k]) return r[k] as string;
  return '';
}
/** A list editor for the items inside a block (pictures, cards, rows…). */
function subList<I extends object>(list: I[], noun: string, addLabel: string, make: () => I, fields: FieldDef<I>[], title: (i: I) => string = defaultTitle): HTMLElement {
  const host = el('div', { class: 'sublist' });
  listEditor(host, list, { noun, addLabel, append: true, empty: 'Nothing here yet.', make, fields: () => fields, title });
  return host;
}

/** The editable fields of a block: everything except what every block shares. */
type BlockFields<B extends Block> = Omit<B, 'id' | 'type' | 'width'>;
type BlockDef<B extends Block> = { name: string; make: () => BlockFields<B>; sum: (b: B) => string; build: (b: B) => Node[] };
const LINK_NOTE = 'Message shown while the button has no link';

const BLOCKS: { [K in BlockType]: BlockDef<BlockOf<K>> } = {
  hero: { name: 'Title banner', make: () => ({ title: 'New title', tagline: '', lead: '' }),
    sum: (b) => b.title, build: (b) => [field(b, { key: 'title', label: 'Big title', max: 80 }), field(b, { key: 'tagline', label: 'Tagline', max: 160, wide: true }), field(b, { key: 'lead', label: 'Intro line', type: 'textarea', rows: 2, max: 400, wide: true })] },
  heading: { name: 'Heading', make: () => ({ text: 'New heading', sub: '', level: 'big' }),
    sum: (b) => b.text, build: (b) => [field(b, { key: 'text', label: 'Heading', max: 80 }), field(b, { key: 'level', label: 'Size', type: 'select', options: () => [['big', 'Large'], ['small', 'Small']] }), field(b, { key: 'sub', label: 'Line under the heading (optional)', max: 200, wide: true })] },
  text: { name: 'Text', make: () => ({ text: 'Write something here.', style: 'plain' }),
    sum: (b) => b.text, build: (b) => [field(b, { key: 'text', label: 'Text. A blank line starts a new paragraph.', type: 'textarea', rows: 5, max: 2000, wide: true }), field(b, { key: 'style', label: 'Look', type: 'select', options: () => [['plain', 'Normal text'], ['note', 'Highlighted note']] })] },
  image: { name: 'Picture', make: () => ({ image: '', caption: '', alt: '' }),
    sum: (b) => b.caption || (b.image ? 'Picture' : 'No picture yet'), build: (b) => [field(b, { key: 'image', type: 'image', label: 'Picture' }), field(b, { key: 'caption', label: 'Caption (optional)', max: 160, wide: true }), field(b, { key: 'alt', label: 'Description for screen readers (optional)', max: 120, wide: true })] },
  gallery: { name: 'Picture gallery', make: () => ({ items: [] }),
    sum: (b) => b.items.length + ' pictures', build: (b) => [subList(b.items, 'picture', 'Add a picture', () => ({ id: uid('x'), image: '', caption: '' }), [{ key: 'image', type: 'image', label: 'Picture' }, { key: 'caption', label: 'Caption (optional)', max: 100, wide: true }], (i) => i.caption || (i.image ? 'Picture' : 'No picture yet'))] },
  table: { name: 'Table', make: () => ({ cols: ['Column 1', 'Column 2'], rows: [['', ''], ['', '']], caption: '' }),
    sum: (b) => b.cols.length + ' columns, ' + b.rows.length + ' rows', build: (b) => [field(b, { key: 'caption', label: 'Table title (optional)', max: 160, wide: true }), tableEditor(b)] },
  list: { name: 'List', make: () => ({ style: 'bullet', items: [{ id: uid('x'), text: 'First item' }] }),
    sum: (b) => b.items.length + ' items', build: (b) => [field(b, { key: 'style', label: 'Style', type: 'select', options: () => [['bullet', 'Bullets'], ['number', 'Numbered'], ['check', 'Ticks']] }), subList(b.items, 'item', 'Add an item', () => ({ id: uid('x'), text: 'New item' }), [{ key: 'text', label: 'Item', max: 200, wide: true }])] },
  cards: { name: 'Cards', make: () => ({ bullets: false, items: [{ id: uid('x'), title: 'Card title', text: '', image: '' }] }),
    sum: (b) => b.items.length + ' cards', build: (b) => [field(b, { key: 'bullets', type: 'checkbox', label: 'Show each card\'s text as a bullet list (one line per bullet, no pictures)' }), subList(b.items, 'card', 'Add a card', () => ({ id: uid('x'), title: 'New card', text: '', image: '' }), [{ key: 'title', label: 'Title', max: 80 }, { key: 'text', label: 'Text', type: 'textarea', rows: 3, max: 500, wide: true }, { key: 'image', type: 'image', label: 'Picture (optional)' }])] },
  timeline: { name: 'Timeline', make: () => ({ items: [{ id: uid('x'), time: '7:00 PM', title: 'First thing', note: '' }] }),
    sum: (b) => b.items.length + ' rows', build: (b) => [subList(b.items, 'row', 'Add a row', () => ({ id: uid('x'), time: '', title: 'New item', note: '' }), [{ key: 'time', label: 'Time', max: 30 }, { key: 'title', label: 'What happens', max: 80 }, { key: 'note', label: 'Short note', max: 160, wide: true }], (i) => (i.time ? i.time + '  ' : '') + i.title)] },
  eventinfo: { name: 'Date, time and venue', make: () => ({}), sum: () => 'From Page settings',
    build: () => [el('p', { class: 'muted wide', text: 'Shows the date, time and venue from Page settings at the top of this tab. Change them there.' })] },
  countdown: { name: 'Countdown', make: () => ({ label: 'Doors open in' }), sum: (b) => b.label,
    build: (b) => [field(b, { key: 'label', label: 'Label above the numbers', max: 40 }), el('p', { class: 'muted wide', text: 'Counts down to "Doors open" in Page settings.' })] },
  strip: { name: 'Sideways picture strip', make: () => ({ label: 'Scroll sideways', items: [{ id: uid('x'), title: 'New picture', by: '', url: '', image: '' }] }),
    sum: (b) => b.items.length + ' cards', build: (b) => [field(b, { key: 'label', label: 'Small label above the strip', max: 40 }), subList(b.items, 'card', 'Add a card', () => ({ id: uid('x'), title: 'New picture', by: '', url: '', image: '' }), [{ key: 'title', label: 'Title', max: 60 }, { key: 'by', label: 'Credit', max: 60 }, { key: 'url', label: 'Link (optional)', type: 'url', max: 500, wide: true }, { key: 'image', type: 'image', label: 'Picture' }])] },
  ticket: { name: 'Ticket card', make: () => ({ label: 'Ticket', price: '$0', ref: '', buttonLabel: 'Register', note: '', tab: '', url: '', includes: [{ id: uid('x'), text: 'Entry' }] }),
    sum: (b) => b.label + ' ' + b.price,
    build: (b) => [
      field(b, { key: 'label', label: 'Label', max: 40 }), field(b, { key: 'price', label: 'Price', max: 20 }), field(b, { key: 'ref', label: 'Reference code (optional)', max: 30 }), field(b, { key: 'buttonLabel', label: 'Button text (empty for no button)', max: 40 }),
      ...linkControls(b),
      field(b, { key: 'note', label: LINK_NOTE, max: 200, wide: true }), el('strong', { class: 'wide muted', text: 'What the ticket includes' }),
      subList(b.includes, 'item', 'Add an item', () => ({ id: uid('x'), text: 'New item' }), [{ key: 'text', label: 'Item', max: 80, wide: true }])
    ] },
  steps: { name: 'Numbered steps', make: () => ({ items: [{ id: uid('x'), date: '', what: 'First step' }] }),
    sum: (b) => b.items.length + ' steps', build: (b) => [subList(b.items, 'step', 'Add a step', () => ({ id: uid('x'), date: '', what: 'New step' }), [{ key: 'date', label: 'Date (any text)', max: 30 }, { key: 'what', label: 'What happens', max: 100 }], (i) => (i.date ? i.date + '  ' : '') + i.what)] },
  button: { name: 'Button', make: () => ({ label: 'Button', style: 'primary', note: '', tab: '', url: '' }), sum: (b) => b.label,
    build: (b) => [field(b, { key: 'label', label: 'Button text', max: 60 }), field(b, { key: 'style', label: 'Look', type: 'select', options: () => [['primary', 'Solid'], ['ghost', 'Outline'], ['big', 'Large solid']] }), ...linkControls(b), field(b, { key: 'note', label: LINK_NOTE, max: 200, wide: true })] },
  links: { name: 'Link pills', make: () => ({ items: [{ id: uid('x'), name: 'Website', url: '' }] }),
    sum: (b) => b.items.length + ' links', build: (b) => [subList(b.items, 'link', 'Add a link', () => ({ id: uid('x'), name: 'New link', url: '' }), [{ key: 'name', label: 'Name', max: 40 }, { key: 'url', label: 'Address (empty shows the name without a link)', type: 'url', max: 500 }])] }
};
const BLOCK_ORDER: BlockType[] = ['heading', 'text', 'image', 'table', 'list', 'cards', 'gallery', 'timeline', 'button', 'links', 'hero', 'strip', 'ticket', 'steps', 'eventinfo', 'countdown'];
/** TypeScript cannot tie b.type to BLOCKS[b.type] on its own; the mapped type of BLOCKS already guarantees they match. */
const defFor = (b: Block): BlockDef<Block> => BLOCKS[b.type] as unknown as BlockDef<Block>;
function newBlock(type: BlockType): Block {
  return { ...BLOCKS[type].make(), id: uid('b'), type, width: 'full' } as Block;
}

/** Slider that moves a tab's background picture up or down, with a small preview of what shows. */
function bgPosField(t: AltTab): HTMLElement {
  if (t.bgY == null) t.bgY = 50;
  const prev = el('div', { class: 'bgprev', role: 'img', 'aria-label': 'Preview of the background position' });
  const range = el('input', { type: 'range', min: '0', max: '100', step: '1', 'aria-label': 'Move the picture up or down' });
  const out = el('span', { class: 'muted' });
  function paint() {
    prev.style.setProperty('background-image', t.bg ? 'url("' + t.bg + '")' : 'none');
    prev.style.setProperty('background-position', 'center ' + t.bgY + '%');
    out.textContent = t.bgY === 0 ? 'Top of the picture' : t.bgY === 100 ? 'Bottom of the picture' : t.bgY === 50 ? 'Centred' : t.bgY + '% down';
  }
  range.value = String(t.bgY);
  range.addEventListener('input', () => { t.bgY = parseInt(range.value, 10) || 0; paint(); markDirty(); });
  paint();
  return el('label', { class: 'wide' }, [
    el('span', { text: 'Move the picture up or down to choose which part shows. The preview is a rough guide: the real page crops differently on a taller or wider window.' }),
    el('div', { class: 'row-inline' }, [el('span', { class: 'muted', text: 'Up' }), range, el('span', { class: 'muted', text: 'Down' }), out]),
    prev
  ]);
}

function altPanel(): HTMLElement {
  const A = C.alt;
  const p = panel('alt', 'Alternative', 'The Starlit Eve page at /alternative. It is not linked from the home page menu, so share the address directly. Add, rename, reorder and remove its tabs, and build each tab from blocks: text, pictures, tables, lists, cards and more.');
  p.appendChild(el('p', null, [el('a', { class: 'btn sm', href: '/alternative', target: '_blank', rel: 'noopener', text: 'Open the Alternative page' })]));

  p.appendChild(el('h3', { text: 'Page settings', class: 'gap-top' }));
  p.appendChild(el('p', { class: 'muted', text: 'Used across the page: the name in the sidebar, the date box, the countdown and the notice at the end. Times are the clock time at the venue, not your own time zone.' }));
  const fe = el('div', { class: 'fields' });
  const settings: FieldDef<typeof A>[] = [
    { key: 'brand', label: 'Page name (top left)', max: 40 },
    { key: 'doors', label: 'Doors open', type: 'localdt' }, { key: 'start', label: 'Starts', type: 'localdt' }, { key: 'end', label: 'Ends', type: 'localdt' },
    { key: 'tzOffset', label: 'Time zone offset from UTC, for the countdown (for example +08:00)', max: 6 },
    { key: 'tzLabel', label: 'Time zone name shown on the page (for example MYT)', max: 8 },
    { key: 'footer', label: 'Notice at the bottom of the last tab', type: 'textarea', rows: 2, max: 400, wide: true }
  ];
  settings.forEach((f) => { fe.appendChild(field(A, f)); });
  p.appendChild(el('div', { class: 'item' }, [fe]));

  p.appendChild(el('h3', { text: 'Locations', class: 'gap-top' }));
  p.appendChild(el('p', { class: 'muted', text: 'Where the event happens. Add one for each place if it runs in more than one. The map link is optional and turns the name into a link. They show in the date box, the countdown line and the "Date, time and venue" block.' }));
  if (!Array.isArray(A.venues)) A.venues = A.venue ? [{ id: uid('v'), name: A.venue, mapUrl: A.mapUrl || '' }] : [];
  const vh = el('div'); p.appendChild(vh);
  listEditor<Venue>(vh, A.venues, {
    noun: 'location', addLabel: 'Add a location', empty: 'No location yet. Add one.', append: true,
    title: (i) => i.name,
    make: () => ({ id: uid('v'), name: 'New location', mapUrl: '' }),
    fields: () => [{ key: 'name', label: 'Name', max: 100 }, { key: 'mapUrl', label: 'Map link (optional)', type: 'url', max: 500, wide: true }]
  });

  p.appendChild(el('h3', { text: 'Tabs', class: 'gap-top' }));
  p.appendChild(el('p', { class: 'muted', text: 'Each tab is one screen of the page. Blocks set to "Left column" and "Right column" that follow each other sit side by side. A tab taller than the window scrolls.' }));
  const addTab = el('button', { type: 'button', class: 'btn primary', text: 'Add a tab', on: { click: () => {
    const t: AltTab = { id: uid('t'), label: 'New tab', bg: '', bgY: 50, veil: 60, blocks: [] };
    A.tabs.push(t); openTabs[t.id] = true; markDirty(); drawTabs();
  } } });
  p.appendChild(el('div', { class: 'addrow' }, [addTab]));
  const host = el('div', { class: 'stack' }); p.appendChild(host);

  function move<T>(list: T[], i: number, d: number) { const k = i + d; if (k < 0 || k >= list.length) return; const t = list[i]!; list[i] = list[k]!; list[k] = t; markDirty(); drawTabs(); }

  function blockCard(tab: AltTab, b: Block, bi: number): HTMLElement {
    const def = defFor(b), sum = def.sum(b);
    const head = el('div', { class: 'item-head' }, [
      el('strong', { text: def.name + (sum ? ' · ' + String(sum).replace(/\s+/g, ' ').slice(0, 50) : '') }),
      el('div', { class: 'mini' }, [
        el('button', { type: 'button', class: 'btn sm', 'aria-label': 'Move block up', text: '↑', on: { click: () => { move(tab.blocks, bi, -1); } } }),
        el('button', { type: 'button', class: 'btn sm', 'aria-label': 'Move block down', text: '↓', on: { click: () => { move(tab.blocks, bi, 1); } } }),
        el('button', { type: 'button', class: 'btn sm danger', text: 'Delete', on: { click: () => { if (confirm('Delete this ' + def.name.toLowerCase() + ' block?')) { tab.blocks.splice(bi, 1); markDirty(); drawTabs(); } } } })
      ])
    ]);
    const fields = el('div', { class: 'fields' }, [field(b, { key: 'width', label: 'Where it sits', type: 'select', options: WIDTH_OPTS })]);
    def.build(b).forEach((n) => { fields.appendChild(n); });
    return el('div', { class: 'item blockcard' }, [head, fields]);
  }

  function tabCard(t: AltTab, ti: number): HTMLElement {
    const det = el('details', { class: 'tabcard' }, [el('summary', { text: (ti + 1) + '. ' + t.label + '  (' + t.blocks.length + (t.blocks.length === 1 ? ' block)' : ' blocks)') })]);
    if (openTabs[t.id]) det.open = true;
    det.addEventListener('toggle', () => { openTabs[t.id] = det.open; });
    const name = el('input', { class: 'field', type: 'text', maxlength: '30', 'aria-label': 'Tab name' }); name.value = t.label;
    name.addEventListener('input', () => { t.label = name.value; markDirty(); });
    name.addEventListener('change', drawTabs);
    det.appendChild(el('div', { class: 'tabhead' }, [
      el('label', null, [el('span', { text: 'Tab name' }), name]),
      el('div', { class: 'mini' }, [
        el('button', { type: 'button', class: 'btn sm', text: '↑ Earlier', on: { click: () => { move(A.tabs, ti, -1); } } }),
        el('button', { type: 'button', class: 'btn sm', text: 'Later ↓', on: { click: () => { move(A.tabs, ti, 1); } } }),
        el('button', { type: 'button', class: 'btn sm danger', text: 'Delete tab', on: { click: () => {
          if (A.tabs.length < 2) { toast('Keep at least one tab. Rename it or empty it instead.'); return; }
          if (confirm('Delete the tab "' + t.label + '" and everything on it? Buttons that pointed to it lose their link.')) { A.tabs.splice(ti, 1); markDirty(); drawTabs(); }
        } } })
      ])
    ]));
    /* the picture behind this tab */
    if (t.veil == null) t.veil = 60;
    det.appendChild(el('div', { class: 'item' }, [el('h3', { text: 'Tab background' }),
      el('p', { class: 'hint', text: 'A picture behind this tab only. Best size: 2560 × 1440 px (16:9, landscape); the smallest that still looks sharp is 1920 × 1080 px. JPG or WebP under 1 MB loads fastest (up to 6 MB is accepted). Leave it empty for the plain colour.' }),
      el('div', { class: 'fields' }, [
        imageField(t, 'bg', 'Background picture', false, { bg: true, minW: 1920 }),
        bgPosField(t),
        field(t, { key: 'veil', label: 'Veil over the picture, so the text stays easy to read', type: 'select', options: () => VEIL_OPTIONS(60, 80), onChange: (item, sel) => { item.veil = parseInt(sel.value, 10); } })
      ])]));
    const stack = el('div', { class: 'stack' });
    if (!t.blocks.length) stack.appendChild(el('div', { class: 'list-empty', text: 'This tab is empty. Add a block below.' }));
    t.blocks.forEach((b, bi) => { stack.appendChild(blockCard(t, b, bi)); });
    det.appendChild(stack);
    const sel = el('select', { class: 'field', 'aria-label': 'Block type' });
    BLOCK_ORDER.forEach((k) => { sel.appendChild(el('option', { value: k, text: BLOCKS[k].name })); });
    det.appendChild(el('div', { class: 'addrow gap-top' }, [sel, el('button', { type: 'button', class: 'btn primary', text: 'Add block', on: { click: () => {
      t.blocks.push(newBlock(sel.value as BlockType)); openTabs[t.id] = true; markDirty(); drawTabs();
    } } })]));
    return det;
  }

  function drawTabs() {
    host.innerHTML = '';
    A.tabs.forEach((t, i) => { host.appendChild(tabCard(t, i)); });
  }
  drawTabs();
  return p;
}

function talentPanel(): HTMLElement {
  const T = C.talent;
  const p = panel('talent', 'Talent', 'The Talent page at /talent, linked from the home page menu. Each person has a name, generation (used for the filter on the page), short bio, picture and a viewing window for a YouTube video or playlist.');
  p.appendChild(el('p', null, [el('a', { class: 'btn sm', href: '/talent', target: '_blank', rel: 'noopener', text: 'Open the Talent page' })]));
  const fe = el('div', { class: 'fields' });
  fe.appendChild(field(T, { key: 'title', label: 'Page title', max: 60 }));
  fe.appendChild(field(T, { key: 'intro', label: 'Intro line (optional)', type: 'textarea', rows: 2, max: 400, wide: true }));
  p.appendChild(el('div', { class: 'item' }, [fe]));
  p.appendChild(el('h3', { text: 'People', class: 'gap-top' }));
  const host = el('div'); p.appendChild(host);
  const generations = (): string[] => [...new Set(C.talent.items.map((x) => (x.generation || '').trim()).filter(Boolean))];
  listEditor<TalentItem>(host, T.items, {
    noun: 'person', addLabel: 'Add a person', empty: 'No one yet. Add a person.', title: (i) => i.name,
    make: () => ({ id: uid('tl'), name: 'New talent', generation: '', birthday: '', bio: '', image: '', youtube: '', kind: '', vid: '' }),
    fields: () => [
      { key: 'name', label: 'Name', max: 60 },
      { key: 'generation', label: 'Generation. People with the same text are grouped under one filter button.', max: 60, suggest: generations },
      { key: 'birthday', label: 'Birthday (pick from the calendar). It is added to the main calendar in pink every year, and the year counts the birthdays, so 22 March 2017 shows as the 10th birthday on 22 March 2027.', type: 'date' },
      { key: 'bio', label: 'Short bio (optional)', type: 'textarea', rows: 3, max: 600, wide: true },
      { key: 'image', type: 'image', label: 'Picture', rename: true },
      { key: 'youtube', type: 'youtube', label: 'YouTube video or playlist link' }
    ]
  });
  return p;
}

function faqPanel(): HTMLElement {
  const p = panel('faq', 'FAQ', 'Questions and answers shown at the bottom of the home page.');
  const host = el('div'); p.appendChild(host);
  listEditor<Faq>(host, C.faq, {
    noun: 'question', addLabel: 'Add a question', empty: 'No questions yet.', title: (i) => i.q,
    make: () => ({ id: uid('f'), q: 'New question', a: '' }),
    fields: () => [{ key: 'q', label: 'Question', max: 160, wide: true }, { key: 'a', label: 'Answer', type: 'textarea', max: 800, wide: true, rows: 4 }]
  });
  return p;
}

function accountPanel(): HTMLElement {
  const p = panel('account', 'Account', 'Change your password. Other signed-in devices are signed out.');
  const cur = el('input', { class: 'field', type: 'password', id: 'pw-cur', autocomplete: 'current-password' });
  const nxt = el('input', { class: 'field', type: 'password', id: 'pw-new', autocomplete: 'new-password' });
  const rep = el('input', { class: 'field', type: 'password', id: 'pw-rep', autocomplete: 'new-password' });
  const err = el('p', { class: 'err', role: 'alert' });
  const form = el('form', { class: 'item narrow' }, [
    el('label', { for: 'pw-cur' }, [el('span', { text: 'Current password' }), cur]),
    el('label', { for: 'pw-new' }, [el('span', { text: 'New password (10+ characters)' }), nxt]),
    el('label', { for: 'pw-rep' }, [el('span', { text: 'Repeat new password' }), rep]),
    err, el('div', null, [el('button', { class: 'btn primary', type: 'submit', text: 'Change password' })])
  ]);
  form.addEventListener('submit', (e) => {
    e.preventDefault(); err.textContent = '';
    if (nxt.value.length < 10) { err.textContent = 'Use at least 10 characters.'; return; }
    if (nxt.value !== rep.value) { err.textContent = 'The two new passwords do not match.'; return; }
    api('POST', '/api/admin/password', { current: cur.value, next: nxt.value })
      .then(() => { form.reset(); toast('Password changed.'); }).catch((e2: unknown) => { err.textContent = errorText(e2); });
  });
  p.appendChild(form);
  return p;
}

function renderPanels(): void {
  const host = $('panels'); host.innerHTML = '';
  [sitePanel(), galleryPanel(), eventsPanel(), altPanel(), talentPanel(), faqPanel(), accountPanel()].forEach((p) => { host.appendChild(p); });
  showTab(activeTab);
}
function buildTabs(): void {
  const t = $('tabs'); t.innerHTML = '';
  TABS.forEach(([id, label]) => {
    t.appendChild(el('button', { type: 'button', class: 'tab', role: 'tab', 'data-tab': id, text: label, on: { click: () => { showTab(id); } } }));
  });
}
function showTab(id: string): void {
  activeTab = id;
  document.querySelectorAll('.tab').forEach((b) => { b.setAttribute('aria-selected', String(b.getAttribute('data-tab') === id)); });
  document.querySelectorAll<HTMLElement>('.panel').forEach((p) => { p.hidden = p.id !== 'panel-' + id; });
  if (id === 'events') rebuildEvents();
  if (id === 'gallery') { const fresh = galleryPanel(); $('panel-gallery').replaceWith(fresh); fresh.hidden = false; }
}

/* ---------- sign in / out ---------- */
function show(id: 'boot' | 'login' | 'app'): void { (['boot', 'login', 'app'] as const).forEach((x) => { $(x).hidden = x !== id; }); }
function showLogin(msg: string): void {
  show('login'); $('login-err').textContent = msg || ''; $<HTMLInputElement>('l-pass').value = '';
}
function loadAll(): Promise<void> {
  return api<Content>('GET', '/api/content').then((c) => {
    C = c; dirty = false; conflict = false; updateBar(); buildTabs(); renderPanels(); show('app');
  });
}
$<HTMLFormElement>('login-form').addEventListener('submit', (e) => {
  e.preventDefault(); $('login-err').textContent = '';
  const b = $<HTMLButtonElement>('login-btn'); b.disabled = true;
  fetch('/api/login', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: $<HTMLInputElement>('l-user').value, password: $<HTMLInputElement>('l-pass').value }) })
    .then((r) => r.json().catch(() => ({})).then((j: unknown) => ({ ok: r.ok, j: j as Partial<LoginResponse> & { error?: string } })))
    .then((res) => {
      b.disabled = false;
      if (!res.ok || !res.j.csrf) { $('login-err').textContent = res.j.error || 'Could not sign in.'; return; }
      csrf = res.j.csrf; $<HTMLInputElement>('l-pass').value = ''; return loadAll();
    }).catch(() => { b.disabled = false; $('login-err').textContent = 'Could not reach the server.'; });
});
$('logout').addEventListener('click', () => {
  if (dirty && !confirm('You have unsaved changes. Sign out anyway?')) return;
  dirty = false;
  api('POST', '/api/logout').catch(() => { /* ignore */ }).then(() => { location.reload(); });
});

fetch('/api/me', { credentials: 'same-origin' }).then((r) => r.json() as Promise<MeResponse>).then((me): Promise<void> | void => {
  if (me.authed) { csrf = me.csrf; return loadAll(); }
  if (!me.setup) $('login-note').textContent = 'No admin account exists yet. On the server, run "npm run setup" first.';
  showLogin('');
  return undefined;
}).catch(() => { showLogin('Could not reach the server.'); });
