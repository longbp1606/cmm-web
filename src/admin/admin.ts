/* The admin editor at /admin. Plain DOM code (no React): it loads the content, builds a form for each part of the site, and saves it all at once. */
import type {
  AltTab, Block, BlockOf, BlockType, ButtonBlock, Content, Faq, LoginResponse, Me, MeResponse, Piece, SiteEvent, TableBlock, TalentItem, TicketBlock, UploadResponse, Venue
} from '../../shared/content';
import { parseYouTube } from '../../shared/youtube';
import { makeArt } from '../art';
import '../styles/tailwind.css';
import { liveReload } from '../dev-reload';
import { faArrowDown, faArrowUp, faEye, faPen, faTrashCan, type IconDefinition } from '@fortawesome/free-solid-svg-icons';
import { ALT_ICONS, altIconFor } from '../../shared/alt-icons';
import { ALT_ICON_DEFS } from '../alt-icon-defs';
import {
  CONTENT_PERMISSIONS, MIN_PASSWORD, PERMISSIONS, PERMISSION_INFO, ROLES, ROLE_INFO, USERNAME_RE, canManageRole, effectivePermissions,
  type Member, type MemberInput, type MembersResponse, type Permission, type Role
} from '../../shared/accounts';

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
/** A Font Awesome icon as inline SVG (no web font or injected CSS, so the strict CSP is unchanged). */
function faIcon(def: IconDefinition): SVGSVGElement {
  const [w, h, , , d] = def.icon, NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
  svg.setAttribute('class', 'fa-ico');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const p of Array.isArray(d) ? d : [d]) {
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', p); path.setAttribute('fill', 'currentColor');
    svg.appendChild(path);
  }
  return svg;
}
/** The forms edit items field by field, by name. This is the one place where an item is treated as a plain record. */
const rec = (o: object): Record<string, unknown> => o as Record<string, unknown>;
const asText = (v: unknown): string => (v == null ? '' : String(v));

/* ---------- state ---------- */
let csrf = '';
/** The signed-in account: its role and permissions decide which sections can be edited. Set at sign-in. */
let ME!: Me;
const canDo = (p: Permission): boolean => !!ME && ME.perms.includes(p);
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
/** Above 0 while a dialog edits a copy: its fields' changes only count once the dialog saves. */
let dirtyHold = 0;
function markDirty(): void { if (dirtyHold > 0) return; dirty = true; updateBar(); }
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
/**
 * The sidebar: sections, grouped, each with optional sub-items that jump to a part of the section.
 * A sub-item [id, label] points at the element the panel marks with mark(el, section, id).
 */
/** perm: the permission that edits the section (without it the section is view only). A sub-item's perm hides it without that permission. */
type NavItem = { id: string; label: string; perm?: Permission; subs?: [id: string, label: string, perm?: Permission][] };
const NAV: { group?: string; items: NavItem[] }[] = [
  { group: 'Page content', items: [
    { id: 'site', label: 'Main', perm: 'site', subs: [['text', 'Text'], ['backgrounds', 'Section backgrounds']] },
    { id: 'gallery', label: 'Gallery', perm: 'gallery', subs: [['events', 'Events'], ['pictures', 'Pictures']] },
    { id: 'events', label: 'Upcoming', perm: 'events', subs: [['upcoming', 'Upcoming events'], ['past', 'Past events']] },
    { id: 'alt', label: 'Alternative', perm: 'alt', subs: [['settings', 'Page settings'], ['locations', 'Locations'], ['tabs', 'Tabs']] },
    { id: 'talent', label: 'Talent', perm: 'talent', subs: [['page', 'Page text'], ['people', 'Talents']] },
    { id: 'faq', label: 'FAQ', perm: 'faq' }
  ] },
  { items: [{ id: 'account', label: 'Account', subs: [['me', 'My account'], ['members', 'Members', 'accounts'], ['roles', 'Roles & permissions', 'accounts']] }] }
];
const TABS: [id: string, label: string][] = NAV.flatMap((g) => g.items.map((i): [string, string] => [i.id, i.label]));
/** Marks a part of a section as the target of a sidebar sub-item. */
function mark<E extends HTMLElement>(e: E, section: string, sub: string): E { e.id = 'sub-' + section + '-' + sub; e.classList.add('sub-target'); return e; }
const navItem = (id: string): NavItem | undefined => NAV.flatMap((g) => g.items).find((i) => i.id === id);
/** Makes part of the page view only: every control in it is turned off, with a note saying why. */
function lockArea(area: HTMLElement, note: string): void {
  area.classList.add('locked');
  area.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement>('input, select, textarea, button').forEach((c) => { if (!c.hasAttribute('data-keep')) c.disabled = true; });
  const after = area.querySelector(':scope > h2 + p.muted') || area.querySelector(':scope > h2') || area.querySelector(':scope > .item-head');
  const n = el('p', { class: 'lock-note', role: 'note', text: '🔒 ' + note });
  if (after) after.after(n); else area.prepend(n);
}
/** A section the signed-in account may not edit is shown view only. */
function applyLock(p: HTMLElement): void {
  const it = navItem(p.id.replace(/^panel-/, ''));
  if (it?.perm && !canDo(it.perm)) lockArea(p, 'View only. Your account (' + ROLE_INFO[ME.role].label + ') cannot change this section.');
}

function panel(id: string, title: string, note?: string): HTMLElement {
  const p = el('section', { class: 'panel', id: 'panel-' + id, 'aria-label': title, hidden: '' }, [el('h2', { text: title })]);
  if (note) p.appendChild(el('p', { class: 'muted', text: note }));
  return p;
}
const VEIL_OPTIONS = (medium: number, strong: number): SelectOption[] => [['0', 'None (picture at full strength)'], ['40', 'Light'], [String(medium), 'Medium (recommended)'], [String(strong), 'Strong']];

function sitePanel(): HTMLElement {
  const p = panel('site', 'Main', 'The words and the main picture at the top of your home page.');
  const s = C.site, f = el('div', { class: 'stack' });
  f.appendChild(mark(el('div', { class: 'item' }, [el('div', { class: 'fields' }, [
    field(s, { key: 'name', label: 'Site name', max: 60 }),
    field(s, { key: 'eyebrow', label: 'Line above the headline', max: 100 }),
    field(s, { key: 'headline', label: 'Headline', max: 140, wide: true }),
    field(s, { key: 'lead', label: 'About section (below the title banner). A blank line starts a new paragraph.', type: 'textarea', rows: 8, max: 1500, wide: true }),
    field(s, { key: 'footer', label: 'Footer text', type: 'textarea', max: 600, wide: true }),
    imageField(s, 'heroImage', 'Fallback picture. The top of the home page plays a random slideshow of gallery photos, and shows this only while the gallery has no photos.')
  ])]), 'site', 'text'));
  const TIP = ' Best size: 2560 × 1440 px (16:9, landscape). Smallest that still looks sharp: 1920 × 1080 px. JPG or WebP under 1 MB loads fastest (up to 6 MB is accepted). Keep the main subject near the middle, because phones crop the left and right edges.';
  f.appendChild(mark(el('div', { class: 'item' }, [el('h3', { text: 'Section backgrounds' }),
    el('p', { class: 'hint', text: 'Each picture fills the background of one part of the home page and stays in place while visitors scroll.' + TIP }),
    el('div', { class: 'fields' }, [
      imageField(s, 'bgMain', '1. Main part: the top banner and gallery', false, { bg: true, minW: 1920 }),
      imageField(s, 'bgCalendar', '2. Calendar: the event calendar section', false, { bg: true, minW: 1920 }),
      imageField(s, 'bgCommunity', '3. FAQ: the questions section down to the footer', false, { bg: true, minW: 1920 }),
      field(s, { key: 'bgVeil', label: 'Veil over the backgrounds, so the text stays easy to read', type: 'select', options: () => VEIL_OPTIONS(70, 85), onChange: (item, sel) => { item.bgVeil = parseInt(sel.value, 10) || 0; } })
    ])]), 'site', 'backgrounds'));
  p.appendChild(f);
  return p;
}

function galleryPanel(): HTMLElement {
  const p = panel('gallery', 'Gallery', 'Add, replace and remove pictures, and choose which event each belongs to.');
  const mgr = mark(el('div', { class: 'item' }), 'gallery', 'events');
  const host = mark(el('div', { class: 'gap-top' }), 'gallery', 'pictures');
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
  if (canDo('gallery') && !canDo('events')) lockArea(mgr, 'View only. Changing events needs the "Upcoming events" permission.');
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
  const fresh = eventsPanel(); applyLock(fresh); old.replaceWith(fresh); fresh.hidden = false;
  const det = fresh.querySelector<HTMLDetailsElement>('details.past');
  if (wasOpen && det) det.open = true;
}
function eventsPanel(): HTMLElement {
  const p = panel('events', 'Upcoming events', 'These show on the Upcoming page and in the calendar. Add a link and the event name becomes a clickable link that opens in a new tab. An event moves to the past list a few hours after it starts.');
  const upHost = mark(el('div'), 'events', 'upcoming'); p.appendChild(upHost);
  listEditor<SiteEvent>(upHost, C.events, {
    noun: 'event', addLabel: 'Add an upcoming event', empty: 'No upcoming events yet. Add one.', include: isUpcoming, afterChange: rebuildEvents,
    title: (i) => i.title,
    make: () => ({ id: uid('e'), title: 'New event', desc: '', link: '', start: new Date(Date.now() + 7 * 864e5).toISOString(), place: 'Online' }),
    fields: eventFields
  });
  const det = mark(el('details', { class: 'past' }, [el('summary', { text: 'Past events and meet-ups' })]), 'events', 'past');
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

/** The icon on a tab's checkpoint in the page's progress bar. Automatic picks one from the tab name. */
function iconPicker(t: AltTab, nameInput: HTMLInputElement): HTMLElement {
  const group = 'ico-' + t.id;
  const box = el('div', { class: 'ico-pick', role: 'radiogroup', 'aria-label': 'Checkpoint icon' });
  const autoIco = el('span', { class: 'ico-auto' });
  const showAuto = () => { autoIco.replaceChildren(faIcon(ALT_ICON_DEFS[altIconFor({ label: t.label })])); };
  const option = (value: string, label: string, ico: Node) => {
    const input = el('input', { type: 'radio', name: group, value, 'aria-label': label });
    input.checked = (t.icon || '') === value;
    input.addEventListener('change', () => { t.icon = value; markDirty(); });
    return el('label', { class: 'ico-opt' + (value ? '' : ' auto'), title: label }, [input, ico, value ? null : el('span', { text: 'Auto' })]);
  };
  box.appendChild(option('', 'Automatic: picked from the tab name', autoIco));
  for (const [n, label] of ALT_ICONS) box.appendChild(option(n, label, faIcon(ALT_ICON_DEFS[n])));
  showAuto(); nameInput.addEventListener('input', showAuto);
  return el('div', { class: 'item' }, [
    el('h3', { text: 'Checkpoint icon' }),
    el('p', { class: 'hint', text: 'Shown on this tab\'s checkpoint in the progress bar at the bottom of the page. Auto picks one from the tab name.' }),
    box
  ]);
}

function altPanel(): HTMLElement {
  const A = C.alt;
  const p = panel('alt', 'Alternative', 'The Starlit Eve page at /alternative. It is not linked from the home page menu, so share the address directly. Add, rename, reorder and remove its tabs, and build each tab from blocks: text, pictures, tables, lists, cards and more.');
  p.appendChild(el('p', null, [el('a', { class: 'btn sm', href: '/alternative', target: '_blank', rel: 'noopener', text: 'Open the Alternative page' })]));

  p.appendChild(mark(el('h3', { text: 'Page settings', class: 'gap-top' }), 'alt', 'settings'));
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

  p.appendChild(mark(el('h3', { text: 'Locations', class: 'gap-top' }), 'alt', 'locations'));
  p.appendChild(el('p', { class: 'muted', text: 'Where the event happens. Add one for each place if it runs in more than one. The map link is optional and turns the name into a link. They show in the date box, the countdown line and the "Date, time and venue" block.' }));
  if (!Array.isArray(A.venues)) A.venues = A.venue ? [{ id: uid('v'), name: A.venue, mapUrl: A.mapUrl || '' }] : [];
  const vh = el('div'); p.appendChild(vh);
  listEditor<Venue>(vh, A.venues, {
    noun: 'location', addLabel: 'Add a location', empty: 'No location yet. Add one.', append: true,
    title: (i) => i.name,
    make: () => ({ id: uid('v'), name: 'New location', mapUrl: '' }),
    fields: () => [{ key: 'name', label: 'Name', max: 100 }, { key: 'mapUrl', label: 'Map link (optional)', type: 'url', max: 500, wide: true }]
  });

  p.appendChild(mark(el('h3', { text: 'Tabs', class: 'gap-top' }), 'alt', 'tabs'));
  p.appendChild(el('p', { class: 'muted', text: 'Each tab is one screen of the page. Blocks set to "Left column" and "Right column" that follow each other sit side by side. A tab taller than the window scrolls.' }));
  const addTab = el('button', { type: 'button', class: 'btn primary', text: 'Add a tab', on: { click: () => {
    const t: AltTab = { id: uid('t'), label: 'New tab', bg: '', bgY: 50, veil: 60, icon: '', blocks: [] };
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
    det.appendChild(iconPicker(t, name));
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
  p.appendChild(mark(el('div', { class: 'item' }, [fe]), 'talent', 'page'));
  p.appendChild(talentTable(T.items));
  return p;
}

/* ---------- Talent: people table, filters, bulk actions and the add / edit dialog ---------- */
const TALENT_CAP = 100;   // the server keeps at most this many
const talentGenerations = (): string[] => [...new Set(C.talent.items.map((x) => (x.generation || '').trim()).filter(Boolean))];
const isFwuImage = (src: string): boolean => /-fwu\.(png|jpe?g|webp)$/i.test(src);
function talentThumb(t: TalentItem, cls = 'tal-thumb'): HTMLElement {
  const img = el('img', { alt: '', loading: 'lazy', src: t.image || makeArt(t.id, '') });
  return el('span', { class: cls + (t.image && isFwuImage(t.image) ? ' fwu' : '') }, [img]);
}
function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] || 'th');
  return n + s;
}
/** A birthday as "22 Mar 2017" and, under it, when the next one is and which it is. */
function birthdayInfo(v: string): { date: string; next: string; days: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || ''); if (!m) return null;
  const y = +m[1]!, mo = +m[2]! - 1, d = +m[3]!;
  const now = new Date(), today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let next = new Date(today.getFullYear(), mo, d);
  if (next < today) next = new Date(today.getFullYear() + 1, mo, d);
  const days = Math.round((next.getTime() - today.getTime()) / 86400000), count = next.getFullYear() - y;
  const when = days === 0 ? 'today' : days === 1 ? 'tomorrow' : 'in ' + days + ' days';
  return { date: new Date(y, mo, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }), next: (count > 0 ? ordinal(count) + ' ' : '') + when, days };
}
function ytChip(v: string): HTMLElement {
  if (!String(v || '').trim()) return el('span', { class: 'chip-sm none', text: 'None' });
  const k = ytKind(v);
  return k ? el('span', { class: 'chip-sm yt-' + k, text: k === 'playlist' ? '▶ Playlist' : '▶ Video' }) : el('span', { class: 'chip-sm bad', text: '✗ Not YouTube', title: 'Open the person and fix the link before saving' });
}

function talentTable(list: TalentItem[]): HTMLElement {
  const canEdit = canDo('talent');
  const wrap = mark(el('div', { class: 'acct-block' }), 'talent', 'people');
  const count = el('span', { class: 'count-pill' });
  const add = el('button', { type: 'button', class: 'btn primary', text: '+ Add talent', on: { click: () => { talentDialog(list, null, draw); } } });
  const search = el('input', { class: 'field', type: 'search', placeholder: 'Search name, generation or bio', 'aria-label': 'Search talent', 'data-keep': '' });
  const genSel = el('select', { class: 'field', 'aria-label': 'Filter by generation', 'data-keep': '' });
  const sortSel = el('select', { class: 'field', 'aria-label': 'Sort', 'data-keep': '' }, [
    el('option', { value: 'page', text: 'Page order' }), el('option', { value: 'name', text: 'Name A–Z' }), el('option', { value: 'bday', text: 'Next birthday' })
  ]);
  const selected = new Set<string>();
  const bulkCount = el('strong');
  const bulk = el('div', { class: 'bulkbar', hidden: '', role: 'region', 'aria-label': 'Selected talent' }, [
    bulkCount,
    el('button', { type: 'button', class: 'btn sm', text: 'Set generation…', on: { click: () => { bulkGeneration(); } } }),
    el('button', { type: 'button', class: 'btn sm danger', text: 'Delete selected', on: { click: () => { bulkDelete(); } } }),
    el('button', { type: 'button', class: 'btn sm', text: 'Clear selection', on: { click: () => { selected.clear(); draw(); } } })
  ]);
  const host = el('div', { class: 'members' });
  wrap.append(
    el('div', { class: 'item-head gap-top' }, [el('h3', null, [el('span', { text: 'Talents ' }), count]), add]),
    el('p', { class: 'muted', text: canEdit
      ? 'The table is the order on the Talent page. Use ↑ ↓ to move someone, Edit to change them. Changes go live when you press Save changes.'
      : 'Everyone on the Talent page, in page order. Open someone to see their details.' }),
    el('div', { class: 'members-tools' }, [search, genSel, sortSel]),
    bulk, host
  );
  search.addEventListener('input', draw); genSel.addEventListener('change', draw); sortSel.addEventListener('change', draw);

  function fillGenerations(): void {
    const cur = genSel.value, gens = talentGenerations(), none = list.filter((x) => !(x.generation || '').trim()).length;
    genSel.innerHTML = '';
    genSel.appendChild(el('option', { value: '', text: 'All generations' }));
    for (const g of gens) genSel.appendChild(el('option', { value: g, text: g + ' (' + list.filter((x) => (x.generation || '').trim() === g).length + ')' }));
    if (none) genSel.appendChild(el('option', { value: '__none', text: 'No generation (' + none + ')' }));
    genSel.value = [...genSel.options].some((o) => o.value === cur) ? cur : '';
  }
  function visible(): TalentItem[] {
    const q = search.value.trim().toLowerCase(), g = genSel.value;
    const rows = list.filter((t) => {
      const gen = (t.generation || '').trim();
      if (g === '__none' ? gen : g && gen !== g) return false;
      return !q || [t.name, gen, t.bio].some((s) => (s || '').toLowerCase().includes(q));
    });
    if (sortSel.value === 'name') rows.sort((a, b) => a.name.localeCompare(b.name));
    if (sortSel.value === 'bday') rows.sort((a, b) => (birthdayInfo(a.birthday)?.days ?? 1e9) - (birthdayInfo(b.birthday)?.days ?? 1e9));
    return rows;
  }
  /** Moves someone past the next person shown, so moving works inside a filter too. */
  function move(rows: TalentItem[], t: TalentItem, d: number): void {
    const k = rows.indexOf(t) + d; if (k < 0 || k >= rows.length) return;
    const i = list.indexOf(t), j = list.indexOf(rows[k]!);
    list.splice(i, 1); list.splice(j, 0, t);
    markDirty(); draw();
  }
  function remove(ids: Set<string>): void {
    for (let i = list.length - 1; i >= 0; i--) if (ids.has(list[i]!.id)) list.splice(i, 1);
    ids.forEach((id) => selected.delete(id));
    markDirty(); draw();
  }
  function bulkDelete(): void {
    const n = selected.size;
    if (n && confirm('Delete ' + n + (n === 1 ? ' person' : ' people') + ' from the Talent page? You can still undo this by reloading before you save.')) { remove(new Set(selected)); toast(n + ' deleted. Press Save changes to publish.'); }
  }
  function bulkGeneration(): void {
    promptDialog('Set generation', 'Generation for the ' + selected.size + ' selected', '', talentGenerations(), (v) => {
      list.forEach((t) => { if (selected.has(t.id)) t.generation = v.trim(); });
      markDirty(); draw(); toast('Generation updated. Press Save changes to publish.');
    });
  }

  function draw(): void {
    fillGenerations();
    for (const id of [...selected]) if (!list.some((t) => t.id === id)) selected.delete(id);
    const rows = visible(), pageOrder = sortSel.value === 'page';
    count.textContent = rows.length === list.length ? String(list.length) : rows.length + ' / ' + list.length;
    add.disabled = !canEdit || list.length >= TALENT_CAP;
    add.title = list.length >= TALENT_CAP ? 'The Talent page holds up to ' + TALENT_CAP + ' people' : '';
    bulk.hidden = !canEdit || !selected.size;
    bulkCount.textContent = selected.size + ' selected';
    host.innerHTML = '';
    if (!rows.length) {
      host.appendChild(el('div', { class: 'list-empty', text: list.length ? 'No one matches that search or filter.' : 'No one yet. Add the first person.' }));
      return;
    }
    const allBox = el('input', { type: 'checkbox', 'aria-label': 'Select everyone shown' });
    allBox.checked = rows.every((t) => selected.has(t.id));
    allBox.indeterminate = !allBox.checked && rows.some((t) => selected.has(t.id));
    allBox.addEventListener('change', () => { rows.forEach((t) => { if (allBox.checked) selected.add(t.id); else selected.delete(t.id); }); draw(); });

    const body = el('tbody');
    rows.forEach((t, r) => {
      const open = () => { talentDialog(list, t, draw); };
      const bd = birthdayInfo(t.birthday);
      const box = el('input', { type: 'checkbox', 'aria-label': 'Select ' + t.name });
      box.checked = selected.has(t.id);
      box.addEventListener('change', () => { if (box.checked) selected.add(t.id); else selected.delete(t.id); draw(); });
      /* icon-only buttons: the label is the tooltip and what screen readers say */
      const btn = (ico: IconDefinition, label: string, cls: string, fn: () => void, attrs: ElProps = {}) =>
        el('button', { type: 'button', class: 'btn sm icon-sq ' + cls, title: label, 'aria-label': label + ' ' + t.name, ...attrs, on: { click: fn } }, [faIcon(ico)]);
      const moveTip = pageOrder ? undefined : 'Switch to Page order to move people';
      body.appendChild(el('tr', { class: selected.has(t.id) ? 'is-picked' : '' }, [
        canEdit ? el('td', { class: 'pick-cell' }, [box]) : null,
        el('td', { 'data-label': 'Talent' }, [el('div', { class: 'who' }, [talentThumb(t), el('div', { class: 'grow-min' }, [
          el('button', { type: 'button', class: 'linkish', text: t.name || '(no name)', 'data-keep': '', on: { click: open } }),
          el('div', { class: 'muted clamp1', text: t.bio || 'No bio' })
        ])])]),
        el('td', { 'data-label': 'Generation' }, [t.generation ? el('span', { class: 'chip-sm', text: t.generation }) : el('span', { class: 'muted', text: '—' })]),
        el('td', { 'data-label': 'Birthday' }, bd ? [el('div', { text: bd.date }), el('div', { class: 'muted small', text: bd.next })] : [el('span', { class: 'muted', text: '—' })]),
        el('td', { 'data-label': 'YouTube' }, [ytChip(t.youtube)]),
        el('td', { class: 'acts-cell' }, [el('div', { class: 'acts' }, canEdit ? [
          btn(faArrowUp, 'Move up', '', () => { move(rows, t, -1); }, { title: moveTip || 'Move up', disabled: !pageOrder || r === 0 ? '' : undefined }),
          btn(faArrowDown, 'Move down', '', () => { move(rows, t, 1); }, { title: moveTip || 'Move down', disabled: !pageOrder || r === rows.length - 1 ? '' : undefined }),
          btn(faPen, 'Edit', '', open),
          btn(faTrashCan, 'Delete', 'danger', () => { if (confirm('Delete "' + t.name + '" from the Talent page?')) { remove(new Set([t.id])); toast('Deleted. Press Save changes to publish.'); } })
        ] : [btn(faEye, 'View', '', open, { 'data-keep': '' })])])
      ]));
    });
    host.appendChild(el('div', { class: 'tbl-scroll' }, [el('table', { class: 'members-table talent-table' }, [
      el('thead', null, [el('tr', null, [
        canEdit ? el('th', { scope: 'col', class: 'pick-cell' }, [allBox]) : null,
        ...['Talent', 'Generation', 'Birthday', 'YouTube', ''].map((h) => el('th', { scope: 'col', text: h }))
      ])]), body
    ])]));
  }
  draw();
  return wrap;
}

/** Add (t = null) or edit someone. The dialog works on a copy, so Cancel leaves the list as it was. */
function talentDialog(list: TalentItem[], t: TalentItem | null, redraw: () => void): void {
  const canEdit = canDo('talent');
  const draft: TalentItem = t ? { ...t } : { id: uid('tl'), name: '', generation: '', birthday: '', bio: '', image: '', youtube: '', kind: '', vid: '' };
  const start = JSON.stringify(draft);
  const err = el('p', { class: 'err', role: 'alert' });
  dirtyHold++;   // the fields mark the page as changed; that waits until Save in this dialog

  const preview = el('div', { class: 'tal-preview' });
  const drawPreview = () => {
    preview.innerHTML = '';
    preview.append(talentThumb(draft, 'tal-thumb lg'), el('div', null, [
      el('strong', { text: draft.name || 'New talent' }),
      el('div', { class: 'muted', text: draft.generation || 'No generation' })
    ]));
  };
  drawPreview();
  const fields: FieldDef<TalentItem>[] = [
    { key: 'name', label: 'Name', max: 60, onChange: drawPreview },
    { key: 'generation', label: 'Generation (same text = same filter button)', max: 60, suggest: talentGenerations, onChange: drawPreview },
    { key: 'birthday', label: 'Birthday', type: 'date' },
    { key: 'youtube', type: 'youtube', label: 'YouTube video or playlist link' },
    { key: 'bio', label: 'Short bio (optional)', type: 'textarea', rows: 3, max: 600, wide: true }
  ];
  const grid = el('div', { class: 'fields' }, fields.map((f) => field(draft, f)));
  const nameInput = grid.querySelector<HTMLInputElement>('input');
  const bdHint = el('p', { class: 'hint wide', text: 'The birthday shows on the main calendar in pink every year, and the year counts the birthdays: 22 March 2017 shows as the 10th birthday in 2027.' });
  grid.insertBefore(bdHint, grid.children[3] || null);
  /* the image field redraws its own thumbnail; refresh the preview when it changes */
  const picture = field(draft, { key: 'image', type: 'image', label: 'Picture', rename: true });
  new MutationObserver(drawPreview).observe(picture, { subtree: true, attributes: true, attributeFilter: ['src'] });

  const saveBtn = el('button', { type: 'submit', class: 'btn primary', text: t ? 'Save' : 'Add talent' });
  const againBtn = !t ? el('button', { type: 'button', class: 'btn', text: 'Add & add another', on: { click: () => { submit(true); } } }) : null;
  const delBtn = t ? el('button', { type: 'button', class: 'btn danger', text: 'Delete', on: { click: () => {
    if (!confirm('Delete "' + t.name + '" from the Talent page?')) return;
    const i = list.indexOf(t); if (i >= 0) list.splice(i, 1);
    finish(); markDirty(); redraw(); toast('Deleted. Press Save changes to publish.');
  } } }) : null;
  const form = el('form', { class: 'mdlg-body', method: 'dialog', novalidate: '' }, [
    el('header', { class: 'mdlg-head' }, [
      el('h2', { id: 'tal-title', text: !t ? 'Add talent' : canEdit ? 'Edit ' + t.name : t.name }),
      el('button', { type: 'button', class: 'btn icon-btn', 'aria-label': 'Close', text: '✕', 'data-keep': '', on: { click: () => { tryClose(); } } })
    ]),
    el('div', { class: 'tal-top' }, [preview, picture]),
    grid,
    err,
    el('footer', { class: 'mdlg-foot' }, canEdit ? [
      delBtn ? el('span', { class: 'foot-left' }, [delBtn]) : null,
      el('button', { type: 'button', class: 'btn', text: 'Cancel', on: { click: () => { tryClose(); } } }),
      againBtn, saveBtn
    ] : [el('button', { type: 'button', class: 'btn', text: 'Close', 'data-keep': '', on: { click: () => { tryClose(); } } })])
  ]);
  if (!canEdit) { lockArea(form, 'View only. Your account cannot change the Talent page.'); form.querySelector('.mdlg-head')!.after(form.querySelector('.lock-note')!); }
  const dlg = el('dialog', { class: 'mdlg', 'aria-labelledby': 'tal-title' }, [form]);

  let closed = false;
  function finish(): void { if (closed) return; closed = true; dirtyHold--; dlg.close(); }
  function tryClose(): void {
    if (canEdit && JSON.stringify(draft) !== start && !confirm('Discard your changes to this person?')) return;
    finish();
  }
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); tryClose(); });   // Esc
  dlg.addEventListener('click', (e) => { if (e.target === dlg) tryClose(); });
  dlg.addEventListener('close', () => { if (!closed) { closed = true; dirtyHold--; } dlg.remove(); });

  function submit(again: boolean): void {
    err.textContent = '';
    draft.name = draft.name.trim(); draft.generation = (draft.generation || '').trim();
    if (!draft.name) { err.textContent = 'Give this person a name.'; nameInput?.focus(); return; }
    if (String(draft.youtube || '').trim() && !ytKind(draft.youtube)) { err.textContent = 'The YouTube link is not a video or playlist. Fix it or clear it.'; return; }
    const twin = list.find((x) => x !== t && x.name.trim().toLowerCase() === draft.name.toLowerCase());
    if (twin && !confirm('"' + twin.name + '" is already on the page. Save another person with the same name?')) return;
    if (t) Object.assign(t, draft);
    else {
      if (list.length >= TALENT_CAP) { err.textContent = 'The Talent page holds up to ' + TALENT_CAP + ' people.'; return; }
      /* a new person goes after the last one of the same generation, or at the end */
      let at = list.length;
      if (draft.generation) for (let i = list.length - 1; i >= 0; i--) if ((list[i]!.generation || '').trim() === draft.generation) { at = i + 1; break; }
      list.splice(at, 0, draft);
    }
    const name = draft.name;
    finish(); markDirty(); redraw();
    toast((t ? 'Saved ' : 'Added ') + name + '. Press Save changes to publish.');
    if (again) talentDialog(list, null, redraw);
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); submit(false); });
  document.body.appendChild(dlg);
  dlg.showModal();
  if (canEdit) nameInput?.focus();
}

/** A small dialog that asks for one line of text, with suggestions. */
function promptDialog(title: string, label: string, value: string, suggest: string[], done: (v: string) => void): void {
  const input = el('input', { class: 'field', id: 'pd-in', maxlength: '60', autocomplete: 'off' });
  input.value = value;
  const dl = el('datalist', { id: uid('dl') }, suggest.map((s) => el('option', { value: s })));
  input.setAttribute('list', dl.id);
  const form = el('form', { class: 'mdlg-body', method: 'dialog' }, [
    el('header', { class: 'mdlg-head' }, [el('h2', { id: 'pd-title', text: title }),
      el('button', { type: 'button', class: 'btn icon-btn', 'aria-label': 'Close', text: '✕', on: { click: () => { dlg.close(); } } })]),
    el('label', { for: 'pd-in' }, [el('span', { text: label }), input, dl, el('span', { class: 'hint', text: 'Leave empty to clear it.' })]),
    el('footer', { class: 'mdlg-foot' }, [
      el('button', { type: 'button', class: 'btn', text: 'Cancel', on: { click: () => { dlg.close(); } } }),
      el('button', { type: 'submit', class: 'btn primary', text: 'Apply' })
    ])
  ]);
  const dlg = el('dialog', { class: 'mdlg mdlg-sm', 'aria-labelledby': 'pd-title' }, [form]);
  dlg.addEventListener('close', () => { dlg.remove(); });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  form.addEventListener('submit', (e) => { e.preventDefault(); dlg.close(); done(input.value); });
  document.body.appendChild(dlg);
  dlg.showModal(); input.focus(); input.select();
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

/* ---------- Account: my account, members, roles and permissions ---------- */
let MEMBERS: Member[] = [];

function roleBadge(role: Role): HTMLElement { return el('span', { class: 'role-badge role-' + role, text: ROLE_INFO[role].label }); }
function avatar(m: { user: string; name: string }): HTMLElement {
  return el('span', { class: 'avatar', 'aria-hidden': 'true', text: ((m.name || m.user).trim()[0] || '?').toUpperCase() });
}
function accessChips(perms: Permission[]): HTMLElement {
  if (PERMISSIONS.every((x) => perms.includes(x))) return el('span', { class: 'chip-sm all', text: 'Everything' });
  if (!perms.length) return el('span', { class: 'chip-sm none', text: 'View only' });
  return el('span', { class: 'chips-sm' }, perms.map((x) => el('span', { class: 'chip-sm', text: PERMISSION_INFO[x].label })));
}
function sinceText(iso: string): string {
  if (!iso) return 'Never';
  const t = new Date(iso).getTime(); if (isNaN(t)) return 'Never';
  const s = Math.round((t - Date.now()) / 1000), rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [['second', 60], ['minute', 60], ['hour', 24], ['day', 30], ['month', 12], ['year', Infinity]];
  let v = s;
  for (const [unit, n] of steps) { if (Math.abs(v) < n) return rtf.format(Math.round(v), unit); v /= n; }
  return '';
}
/** A random password that is easy to pass on: 16 letters and digits. */
function makePassword(): string {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789', out = new Uint32Array(16);
  crypto.getRandomValues(out);
  return Array.from(out, (n) => abc[n % abc.length]).join('');
}

function accountPanel(): HTMLElement {
  const p = panel('account', 'Account', canDo('accounts')
    ? 'Your own sign-in, the people who can use this admin, and what each role may do.'
    : 'Your sign-in and password.');
  p.appendChild(myAccountSection());
  if (canDo('accounts')) { p.appendChild(membersSection()); p.appendChild(rolesSection()); }
  return p;
}

function myAccountSection(): HTMLElement {
  const wrap = mark(el('div', { class: 'acct-block' }), 'account', 'me');
  wrap.appendChild(el('h3', { text: 'My account', class: 'gap-top' }));
  wrap.appendChild(el('div', { class: 'item profile' }, [
    avatar(ME),
    el('div', { class: 'profile-main' }, [
      el('div', { class: 'profile-name' }, [el('strong', { text: ME.name || ME.user }), roleBadge(ME.role)]),
      el('span', { class: 'muted', text: '@' + ME.user }),
      el('p', { class: 'muted', text: ROLE_INFO[ME.role].desc })
    ]),
    el('div', { class: 'profile-access' }, [
      el('span', { class: 'eyebrow', text: 'Can edit' }), accessChips(ME.perms),
      el('button', { type: 'button', class: 'btn sm', text: 'Change password', 'aria-haspopup': 'dialog', on: { click: passwordDialog } })
    ])
  ]));
  return wrap;
}

/** Change your own password, in a dialog. */
function passwordDialog(): void {
  const cur = el('input', { class: 'field', type: 'password', id: 'pw-cur', required: '', autocomplete: 'current-password' });
  const nxt = el('input', { class: 'field', type: 'password', id: 'pw-new', required: '', minlength: String(MIN_PASSWORD), maxlength: '200', autocomplete: 'new-password' });
  const rep = el('input', { class: 'field', type: 'password', id: 'pw-rep', required: '', autocomplete: 'new-password' });
  const show = el('input', { type: 'checkbox', id: 'pw-show' });
  show.addEventListener('change', () => { for (const f of [cur, nxt, rep]) f.type = show.checked ? 'text' : 'password'; });
  const err = el('p', { class: 'err', role: 'alert' });
  const save = el('button', { type: 'submit', class: 'btn primary', text: 'Change password' });
  const form = el('form', { class: 'mdlg-body', method: 'dialog' }, [
    el('header', { class: 'mdlg-head' }, [
      el('h2', { id: 'pw-title', text: 'Change password' }),
      el('button', { type: 'button', class: 'btn icon-btn', 'aria-label': 'Close', text: '✕', on: { click: () => { dlg.close(); } } })
    ]),
    el('p', { class: 'hint', text: 'Your other signed-in devices are signed out. This one stays signed in.' }),
    el('label', { for: 'pw-cur' }, [el('span', { text: 'Current password' }), cur]),
    el('label', { for: 'pw-new' }, [el('span', { text: 'New password (' + MIN_PASSWORD + '+ characters)' }), nxt]),
    el('label', { for: 'pw-rep' }, [el('span', { text: 'Repeat new password' }), rep]),
    el('label', { class: 'check-row', for: 'pw-show' }, [show, el('span', { text: 'Show passwords' })]),
    err,
    el('footer', { class: 'mdlg-foot' }, [
      el('button', { type: 'button', class: 'btn', text: 'Cancel', on: { click: () => { dlg.close(); } } }),
      save
    ])
  ]);
  const dlg = el('dialog', { class: 'mdlg mdlg-sm', 'aria-labelledby': 'pw-title' }, [form]);
  dlg.addEventListener('close', () => { dlg.remove(); });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  form.addEventListener('submit', (e) => {
    e.preventDefault(); err.textContent = '';
    if (nxt.value.length < MIN_PASSWORD) { err.textContent = 'Use at least ' + MIN_PASSWORD + ' characters.'; nxt.focus(); return; }
    if (nxt.value !== rep.value) { err.textContent = 'The two new passwords do not match.'; rep.focus(); return; }
    save.disabled = true;
    api('POST', '/api/admin/password', { current: cur.value, next: nxt.value })
      .then(() => { dlg.close(); toast('Password changed.'); })
      .catch((e2: unknown) => { err.textContent = errorText(e2); save.disabled = false; });
  });
  document.body.appendChild(dlg);
  dlg.showModal();
  cur.focus();
}

function membersSection(): HTMLElement {
  const wrap = mark(el('div', { class: 'acct-block' }), 'account', 'members');
  const count = el('span', { class: 'count-pill' });
  const search = el('input', { class: 'field', type: 'search', placeholder: 'Search by name or username', 'aria-label': 'Search members' });
  const roleSel = el('select', { class: 'field', 'aria-label': 'Filter by role' }, [
    el('option', { value: '', text: 'All roles' }), ...ROLES.map((r) => el('option', { value: r, text: ROLE_INFO[r].label }))
  ]);
  const add = el('button', { type: 'button', class: 'btn primary', text: '+ Add member', on: { click: () => { memberDialog(null, draw); } } });
  const host = el('div', { class: 'members' }, [el('div', { class: 'list-empty', text: 'Loading members…' })]);
  wrap.append(
    el('div', { class: 'item-head gap-top' }, [el('h3', null, [el('span', { text: 'Members ' }), count]), add]),
    el('div', { class: 'members-tools' }, [search, roleSel]),
    host
  );
  search.addEventListener('input', draw); roleSel.addEventListener('change', draw);

  function draw(): void {
    count.textContent = String(MEMBERS.length);
    const q = search.value.trim().toLowerCase(), r = roleSel.value;
    const rows = MEMBERS
      .filter((m) => (!r || m.role === r) && (!q || m.user.toLowerCase().includes(q) || m.name.toLowerCase().includes(q)))
      .sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || a.user.localeCompare(b.user));
    host.innerHTML = '';
    if (!rows.length) { host.appendChild(el('div', { class: 'list-empty', text: MEMBERS.length ? 'No member matches.' : 'No members yet.' })); return; }
    const body = el('tbody');
    for (const m of rows) {
      const self = m.id === ME.id, may = self || canManageRole(ME.role, m.role);   // everyone may edit their own name, username and password
      const why = self ? 'You cannot turn off or delete your own account' : may ? '' : 'Only an owner can change ' + ROLE_INFO[m.role].label.toLowerCase() + ' accounts';
      const act = (label: string, cls: string, fn: () => void, off = false) =>
        el('button', { type: 'button', class: 'btn sm ' + cls, text: label, title: off ? why : undefined, disabled: off ? '' : undefined, on: { click: fn } });
      body.appendChild(el('tr', { class: m.disabled ? 'is-off' : '' }, [
        el('td', { 'data-label': 'Member' }, [el('div', { class: 'who' }, [avatar(m), el('div', null, [
          el('strong', { text: m.name || m.user }), self ? el('span', { class: 'you', text: 'You' }) : null,
          el('div', { class: 'muted', text: '@' + m.user })
        ])])]),
        el('td', { 'data-label': 'Role' }, [roleBadge(m.role)]),
        el('td', { 'data-label': 'Can edit' }, [accessChips(m.perms)]),
        el('td', { 'data-label': 'Status' }, [el('span', { class: 'status ' + (m.disabled ? 'off' : 'on'), text: m.disabled ? 'Turned off' : 'Active' })]),
        el('td', { 'data-label': 'Last sign-in', class: 'muted', title: m.lastLogin ? new Date(m.lastLogin).toLocaleString() : undefined, text: sinceText(m.lastLogin) }),
        el('td', { class: 'acts-cell' }, [el('div', { class: 'acts' }, [
          act('Edit', '', () => { memberDialog(m, draw); }, !may),
          act(m.disabled ? 'Turn on' : 'Turn off', '', () => { patchMember(m, { disabled: !m.disabled }, m.disabled ? 'Turned on.' : 'Turned off. They are signed out.', draw); }, !may || self),
          act('Delete', 'danger', () => {
            if (!confirm('Delete the account "' + m.user + '"? They are signed out and can no longer sign in. This cannot be undone.')) return;
            api<MembersResponse>('DELETE', '/api/admin/users/' + m.id).then((res) => { MEMBERS = res.users; draw(); toast('Account deleted.'); }).catch((e: unknown) => { toast(errorText(e)); });
          }, !may || self)
        ])])
      ]));
    }
    host.appendChild(el('div', { class: 'tbl-scroll' }, [el('table', { class: 'members-table' }, [
      el('thead', null, [el('tr', null, ['Member', 'Role', 'Can edit', 'Status', 'Last sign-in', ''].map((h) => el('th', { scope: 'col', text: h })))]), body
    ])]));
  }
  api<MembersResponse>('GET', '/api/admin/users').then((res) => { MEMBERS = res.users; draw(); })
    .catch((e: unknown) => { host.innerHTML = ''; host.appendChild(el('div', { class: 'list-empty', text: errorText(e) })); });
  return wrap;
}

function patchMember(m: Member, body: MemberInput, done: string, redraw: () => void): void {
  api<MembersResponse>('PATCH', '/api/admin/users/' + m.id, body).then((res) => { MEMBERS = res.users; redraw(); toast(done); }).catch((e: unknown) => { toast(errorText(e)); });
}

/** Add (m = null) or edit a member, in a dialog. */
function memberDialog(m: Member | null, redraw: () => void): void {
  const self = !!m && m.id === ME.id;
  const user = el('input', { class: 'field', id: 'md-user', required: '', maxlength: '60', autocomplete: 'off', pattern: USERNAME_RE.source.slice(1, -1) });
  const name = el('input', { class: 'field', id: 'md-name', maxlength: '60', autocomplete: 'off' });
  const pw = el('input', { class: 'field', id: 'md-pw', type: 'text', minlength: String(MIN_PASSWORD), maxlength: '200', autocomplete: 'new-password', spellcheck: 'false' });
  const on = el('input', { type: 'checkbox', id: 'md-on' });
  const err = el('p', { class: 'err', role: 'alert' });
  user.value = m ? m.user : ''; name.value = m ? m.name : ''; on.checked = m ? !m.disabled : true; on.disabled = self;
  if (!m) pw.required = true;

  let role: Role = m ? m.role : 'editor';
  const picked = new Set<Permission>(m && m.role === 'editor' ? m.perms : ['gallery']);
  const roleCards = el('div', { class: 'role-cards', role: 'radiogroup', 'aria-label': 'Role' });
  const permBox = el('div', { class: 'perm-grid' });
  const permNote = el('p', { class: 'hint' });

  function drawRoles(): void {
    roleCards.innerHTML = '';
    for (const r of ROLES) {
      const allowed = canManageRole(ME.role, r) && (!self || r === m!.role);
      const input = el('input', { type: 'radio', name: 'md-role', value: r });
      input.checked = r === role; input.disabled = !allowed;
      input.addEventListener('change', () => { role = r; drawPerms(); });
      roleCards.appendChild(el('label', { class: 'role-card' + (allowed ? '' : ' off'), title: allowed ? undefined : (self ? 'You cannot change your own role' : 'Only an owner can give this role') }, [
        input, el('span', { class: 'role-card-body' }, [roleBadge(r), el('span', { class: 'muted', text: ROLE_INFO[r].desc })])
      ]));
    }
  }
  function drawPerms(): void {
    permBox.innerHTML = '';
    const eff = effectivePermissions(role, [...picked]);
    for (const x of PERMISSIONS) {
      const box = el('input', { type: 'checkbox', value: x });
      box.checked = eff.includes(x);
      box.disabled = role !== 'editor' || !(CONTENT_PERMISSIONS as readonly string[]).includes(x);
      box.addEventListener('change', () => { if (box.checked) picked.add(x); else picked.delete(x); });
      permBox.appendChild(el('label', { class: 'perm' + (box.disabled ? ' perm-locked' : '') }, [box, el('span', null, [
        el('strong', { text: PERMISSION_INFO[x].label }), el('span', { class: 'muted', text: PERMISSION_INFO[x].desc })
      ])]));
    }
    permNote.textContent = role === 'editor' ? 'Tick the sections this editor may change. Editors never manage accounts.'
      : role === 'viewer' ? 'Viewers can look at every section but cannot save.' : ROLE_INFO[role].label + 's always have these permissions.';
  }
  drawRoles(); drawPerms();

  const gen = el('button', { type: 'button', class: 'btn sm', text: 'Generate', on: { click: () => { pw.value = makePassword(); pw.select(); } } });
  const form = el('form', { class: 'mdlg-body', method: 'dialog' }, [
    el('header', { class: 'mdlg-head' }, [
      el('h2', { id: 'md-title', text: m ? 'Edit ' + (m.name || m.user) : 'Add a member' }),
      el('button', { type: 'button', class: 'btn icon-btn', 'aria-label': 'Close', text: '✕', on: { click: () => { dlg.close(); } } })
    ]),
    el('div', { class: 'fields' }, [
      el('label', { for: 'md-user' }, [el('span', { text: 'Username (used to sign in)' }), user]),
      el('label', { for: 'md-name' }, [el('span', { text: 'Display name (optional)' }), name])
    ]),
    el('fieldset', { class: 'mdlg-set' }, [el('legend', { text: 'Role' }), roleCards]),
    el('fieldset', { class: 'mdlg-set' }, [el('legend', { text: 'Permissions' }), permNote, permBox]),
    el('div', { class: 'fields' }, [
      el('label', { for: 'md-pw', class: 'wide' }, [
        el('span', { text: m ? 'New password (leave empty to keep the current one)' : 'Password (' + MIN_PASSWORD + '+ characters)' }),
        el('div', { class: 'row-inline' }, [pw, gen]),
        el('span', { class: 'hint', text: 'Share it with them privately. They can change it under Account → My account.' })
      ]),
      el('label', { class: 'check-row wide', for: 'md-on' }, [on, el('span', { text: self ? 'Account is on (you cannot turn off your own account)' : 'Account is on (turned-off accounts cannot sign in)' })])
    ]),
    err,
    el('footer', { class: 'mdlg-foot' }, [
      el('button', { type: 'button', class: 'btn', text: 'Cancel', on: { click: () => { dlg.close(); } } }),
      el('button', { type: 'submit', class: 'btn primary', text: m ? 'Save member' : 'Add member' })
    ])
  ]);
  const dlg = el('dialog', { class: 'mdlg', 'aria-labelledby': 'md-title' }, [form]);
  dlg.addEventListener('close', () => { dlg.remove(); });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  form.addEventListener('submit', (e) => {
    e.preventDefault(); err.textContent = '';
    if (!USERNAME_RE.test(user.value.trim())) { err.textContent = 'Usernames may use letters, numbers and . _ @ - only.'; return; }
    if ((pw.value || !m) && pw.value.length < MIN_PASSWORD) { err.textContent = 'Use at least ' + MIN_PASSWORD + ' characters for the password.'; return; }
    if (role === 'editor' && !picked.size && !confirm('This editor has no sections ticked, so they can only look. Save anyway?')) return;
    const body: MemberInput = { user: user.value.trim(), name: name.value.trim(), role, perms: role === 'editor' ? [...picked] : [], disabled: !on.checked };
    if (pw.value) body.password = pw.value;
    if (self) { delete body.role; delete body.disabled; }
    const req = m ? api<MembersResponse>('PATCH', '/api/admin/users/' + m.id, body) : api<MembersResponse>('POST', '/api/admin/users', body);
    req.then((res) => {
      MEMBERS = res.users; redraw(); dlg.close();
      toast(m ? 'Member saved.' : 'Member added. Give them their username and password.');
    }).catch((e2: unknown) => { err.textContent = errorText(e2); });
  });
  document.body.appendChild(dlg);
  dlg.showModal();
  (m ? name : user).focus();
}

function rolesSection(): HTMLElement {
  const wrap = mark(el('div', { class: 'acct-block' }), 'account', 'roles');
  wrap.appendChild(el('h3', { text: 'Roles & permissions', class: 'gap-top' }));
  wrap.appendChild(el('p', { class: 'muted', text: 'What each role may do. The server checks every save, so a section someone may not edit keeps its value whatever their browser sends.' }));
  const cell = (r: Role, x: Permission): HTMLElement => {
    if (r === 'editor' && x !== 'accounts') return el('td', { class: 'pick', text: 'If ticked' });
    if (r === 'admin' && x === 'accounts') return el('td', { class: 'yes', text: '✓ Editors & viewers' });
    return effectivePermissions(r, []).includes(x) ? el('td', { class: 'yes', text: '✓' }) : el('td', { class: 'no', text: '—' });
  };
  wrap.appendChild(el('div', { class: 'tbl-scroll' }, [el('table', { class: 'roles-table' }, [
    el('thead', null, [el('tr', null, [el('th', { scope: 'col', text: 'Permission' }), ...ROLES.map((r) => el('th', { scope: 'col' }, [roleBadge(r)]))])]),
    el('tbody', null, PERMISSIONS.map((x) => el('tr', null, [
      el('th', { scope: 'row' }, [el('strong', { text: PERMISSION_INFO[x].label }), el('span', { class: 'muted', text: PERMISSION_INFO[x].desc })]),
      ...ROLES.map((r) => cell(r, x))
    ])))
  ])]));
  wrap.appendChild(el('ul', { class: 'role-notes muted' }, ROLES.map((r) => el('li', null, [roleBadge(r), el('span', { text: ' ' + ROLE_INFO[r].desc })]))));
  return wrap;
}

function renderPanels(): void {
  const host = $('panels'); host.innerHTML = '';
  [sitePanel(), galleryPanel(), eventsPanel(), altPanel(), talentPanel(), faqPanel(), accountPanel()].forEach((p) => { applyLock(p); host.appendChild(p); });
  showTab(activeTab);
}
/* ---------- sidebar navigation ---------- */
const GROUPS_KEY = 'cmm-admin-closed-groups';
function closedGroups(): string[] { try { return JSON.parse(localStorage.getItem(GROUPS_KEY) || '[]') as string[]; } catch { return []; } }

/** Builds the sidebar from NAV: collapsible groups, sections, and the sub-items of each section. */
function buildTabs(): void {
  const nav = $('tabs'); nav.innerHTML = '';
  const closed = closedGroups();
  NAV.forEach((g, gi) => {
    const list = el('ul', { class: 'nav-list', id: 'nav-group-' + gi });
    g.items.forEach((it) => {
      const li = el('li', { class: 'nav-item', 'data-tab': it.id }, [
        el('button', { type: 'button', class: 'tab', 'data-tab': it.id, on: { click: () => { showTab(it.id); window.scrollTo({ top: 0 }); closeMenu(false); } } }, [
          el('span', { text: it.label }),
          it.perm && !canDo(it.perm) ? el('span', { class: 'view-only', title: 'View only', text: 'View only' }) : null
        ])
      ]);
      const subs = (it.subs || []).filter(([, , perm]) => !perm || canDo(perm));
      if (subs.length) {
        li.appendChild(el('ul', { class: 'sub-list' }, subs.map(([sub, label]) => el('li', null, [
          el('button', { type: 'button', class: 'nav-sub', 'data-sub': it.id + '-' + sub, text: label, on: { click: () => { goToSub(it.id, sub); closeMenu(false); } } })
        ]))));
      }
      list.appendChild(li);
    });
    if (!g.group) { nav.appendChild(list); return; }
    const open = !closed.includes(g.group);
    list.hidden = !open;
    const head = el('button', { type: 'button', class: 'group-btn', 'aria-expanded': String(open), 'aria-controls': list.id, on: { click: () => {
      const now = list.hidden; list.hidden = !now; head.setAttribute('aria-expanded', String(now));
      const rest = closedGroups().filter((x) => x !== g.group);
      try { localStorage.setItem(GROUPS_KEY, JSON.stringify(now ? rest : [...rest, g.group])); } catch { /* storage blocked */ }
    } } }, [el('span', { text: g.group }), el('span', { class: 'chev', 'aria-hidden': 'true' })]);
    nav.appendChild(el('div', { class: 'nav-group' }, [head, list]));
  });
  $('side-site').textContent = C.site.name || '';
}
function showTab(id: string): void {
  activeTab = id;
  document.querySelectorAll<HTMLElement>('.nav-item').forEach((li) => {
    const on = li.getAttribute('data-tab') === id;
    li.classList.toggle('on', on);
    const b = li.querySelector('.tab'); if (on) b?.setAttribute('aria-current', 'page'); else b?.removeAttribute('aria-current');
    if (on) {                                                       // a closed group opens when one of its sections is shown
      const list = li.closest<HTMLElement>('.nav-list');
      if (list?.hidden) { list.hidden = false; document.querySelector('[aria-controls="' + list.id + '"]')?.setAttribute('aria-expanded', 'true'); }
    }
  });
  document.querySelectorAll<HTMLElement>('.panel').forEach((p) => { p.hidden = p.id !== 'panel-' + id; });
  const tab = TABS.find((x) => x[0] === id); $('mobile-cur').textContent = tab ? tab[1] : '';
  if (id === 'events') rebuildEvents();
  if (id === 'gallery') { const fresh = galleryPanel(); applyLock(fresh); $('panel-gallery').replaceWith(fresh); fresh.hidden = false; }
  spySubs();
}
/** Shows a section and scrolls to one of its parts (opening it, if it is a closed <details>). */
function goToSub(id: string, sub: string): void {
  if (activeTab !== id) showTab(id);
  const target = document.getElementById('sub-' + id + '-' + sub); if (!target) return;
  if (target instanceof HTMLDetailsElement) target.open = true;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  setCurrentSub(id + '-' + sub);
}
function setCurrentSub(key: string): void {
  document.querySelectorAll<HTMLElement>('.nav-sub').forEach((b) => { if (b.getAttribute('data-sub') === key) b.setAttribute('aria-current', 'location'); else b.removeAttribute('aria-current'); });
}
/** Highlights the sub-item of the part being read: the last part whose top has passed the upper fifth of the window. */
function spySubs(): void {
  const panelEl = document.getElementById('panel-' + activeTab);
  const parts = panelEl ? [...panelEl.querySelectorAll<HTMLElement>('.sub-target')] : [];
  if (!parts.length) { setCurrentSub(''); return; }
  const line = window.innerHeight * 0.2;
  let cur = parts[0]!;
  for (const p of parts) if (p.getBoundingClientRect().top <= line) cur = p;
  if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) cur = parts[parts.length - 1]!;   // at the very bottom, the last part
  setCurrentSub(cur.id.slice(4));
}
let spyQueued = false;
window.addEventListener('scroll', () => { if (spyQueued) return; spyQueued = true; requestAnimationFrame(() => { spyQueued = false; spySubs(); }); }, { passive: true });

/* ---------- the sidebar as a drawer (narrow screens) ---------- */
function openMenu(): void {
  $('sidebar').classList.add('open'); $('side-scrim').hidden = false; $('menu-btn').setAttribute('aria-expanded', 'true');
  document.querySelector<HTMLElement>('.tab[aria-current]')?.focus();
}
function closeMenu(returnFocus: boolean): void {
  if (!$('sidebar').classList.contains('open')) return;
  $('sidebar').classList.remove('open'); $('side-scrim').hidden = true; $('menu-btn').setAttribute('aria-expanded', 'false');
  if (returnFocus) $('menu-btn').focus();
}
$('menu-btn').addEventListener('click', () => { if ($('sidebar').classList.contains('open')) closeMenu(true); else openMenu(); });
$('side-scrim').addEventListener('click', () => { closeMenu(true); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(true); });

/* ---------- sign in / out ---------- */
function show(id: 'boot' | 'login' | 'app'): void { (['boot', 'login', 'app'] as const).forEach((x) => { $(x).hidden = x !== id; }); }
function showLogin(msg: string): void {
  show('login'); $('login-err').textContent = msg || ''; $<HTMLInputElement>('l-pass').value = '';
}
function loadAll(): Promise<void> {
  return api<Content>('GET', '/api/content').then((c) => {
    C = c; dirty = false; conflict = false; updateBar();
    const first = TABS.find(([id]) => { const it = navItem(id); return !it?.perm || canDo(it.perm); });
    if (!navItem(activeTab)?.perm || !canDo(navItem(activeTab)!.perm!)) activeTab = first ? first[0] : 'account';
    buildTabs(); renderPanels(); show('app');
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
      ME = res.j as Me; csrf = res.j.csrf; $<HTMLInputElement>('l-pass').value = ''; return loadAll();
    }).catch(() => { b.disabled = false; $('login-err').textContent = 'Could not reach the server.'; });
});
$('logout').addEventListener('click', () => {
  if (dirty && !confirm('You have unsaved changes. Sign out anyway?')) return;
  dirty = false;
  api('POST', '/api/logout').catch(() => { /* ignore */ }).then(() => { location.reload(); });
});

fetch('/api/me', { credentials: 'same-origin' }).then((r) => r.json() as Promise<MeResponse>).then((me): Promise<void> | void => {
  if (me.authed) { ME = me; csrf = me.csrf; return loadAll(); }
  if (!me.setup) $('login-note').textContent = 'No admin account exists yet. On the server, run "npm run setup" first.';
  showLogin('');
  return undefined;
}).catch(() => { showLogin('Could not reach the server.'); });
