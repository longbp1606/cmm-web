/*
 * Community MikoMask server. No runtime npm dependencies; needs Node 18 or newer.
 *
 *   npm run build     type-check, build the React front end into dist/ and compile this server into build/
 *   npm run setup     create the admin account (once)
 *   npm start         start the site on http://127.0.0.1:3000
 *
 * Environment: PORT, HOST, DATA_DIR, COOKIE_SECURE=1 (behind HTTPS), TRUST_PROXY=1 (behind a reverse proxy), ALLOW_SUBMISSIONS=1
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  Alt, AltTab, Block, BlockType, BlockWidth, Content, Faq, LinkItem, Me, Piece, Rule, SiteEvent, Talent, TalentItem, Venue
} from '../shared/content';
import {
  CONTENT_PERMISSIONS, MIN_PASSWORD, ROLES, USERNAME_RE, canManageRole, effectivePermissions, type Permission, type Role
} from '../shared/accounts';
import { activeOwners, hashPw, newId, readAccounts, toMember, withPassword, writeAccounts, type Account } from './accounts';
import { BLOCK_TYPES } from '../shared/content';
import { parseYouTube } from '../shared/youtube';
import { isAltIcon } from '../shared/alt-icons';
import { findRoot } from './root';

/** Untrusted JSON from a request or an old file. Every field is checked before use. */
type Raw = Record<string, unknown>;
type HttpError = Error & { status: number };

const ROOT = findRoot(__dirname);
const PUBLIC = path.join(ROOT, 'dist');   // the Vite build: index.html, admin.html, assets/ and everything copied from public/
const DATA = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
const UPLOADS = path.join(DATA, 'uploads');
const PENDING = path.join(DATA, 'pending');
const CONTENT_FILE = path.join(DATA, 'content.json');
const ADMIN_FILE = path.join(DATA, 'admin.json');
const SUBS_FILE = path.join(DATA, 'submissions.json');
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const COOKIE_SECURE = process.env.COOKIE_SECURE === '1';
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
/** Set by npm run dev (vite.config.mts): the Vite dev server's address. Pages and the admin are then served by Vite, and this server only answers /api and /uploads. */
const DEV_FRONTEND = /^https?:\/\/[^/\s]+$/.test(process.env.DEV_FRONTEND || '') ? process.env.DEV_FRONTEND! : '';
const SESSION_MS = 8 * 60 * 60 * 1000;
const MAX_IMAGE = 6 * 1024 * 1024;

for (const d of [DATA, UPLOADS, PENDING]) fs.mkdirSync(d, { recursive: true });

/* ---------- small helpers ---------- */
const rand = (n: number): string => crypto.randomBytes(n).toString('hex');
const today = (): string => new Date().toISOString().slice(0, 10);

function readJSON<T>(file: string, fallback: T): T {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) as T; } catch { return fallback; }
}
function writeJSON(file: string, obj: unknown, mode?: number): void {
  const tmp = file + '.' + rand(4) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), { mode: mode || 0o644 });
  fs.renameSync(tmp, file);
}
function httpError(status: number, message: string): HttpError {
  return Object.assign(new Error(message), { status });
}
const isHttpError = (e: unknown): e is HttpError => e instanceof Error && typeof (e as Partial<HttpError>).status === 'number';

/* ---------- validation helpers ---------- */
const IMG_PATH_RE = /^\/uploads\/[a-z0-9][a-z0-9_-]{0,79}\.(png|jpg|gif|webp)$/;   // random ids and admin-chosen names
const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? v as Raw : {});
const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\u0000/g, '').trim().slice(0, max) : '');
const arr = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : []);
const imgPath = (v: unknown): string => (typeof v === 'string' && IMG_PATH_RE.test(v) ? v : '');
const pick = <T extends string>(v: unknown, allowed: readonly T[], fb: T): T => (allowed.includes(v as T) ? v as T : fb);
/** Only plain web links are kept. "example.com/x" becomes https://example.com/x; javascript: and other schemes are dropped. */
export function cleanUrl(v: unknown): string {
  let s = str(v, 500);
  if (!s) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s;
  try {
    const u = new URL(s);
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.includes('.') ? u.href : '';
  } catch { return ''; }
}
const dateOnly = (v: unknown): string => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v)) ? v : today());
const isoDate = (v: unknown): string => { const d = new Date(v as string); return isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString(); };

function uniqueId(v: unknown, seen: Set<string>, prefix: string): string {
  let id = typeof v === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : prefix + rand(5);
  while (seen.has(id)) id = prefix + rand(5);
  seen.add(id);
  return id;
}

/** A real calendar date as YYYY-MM-DD (the year only has to be a sensible number); anything else becomes ''. */
export function cleanDate(v: unknown): string {
  const m = typeof v === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(v) : null;
  if (!m) return '';
  const y = +m[1]!, mo = +m[2]!, d = +m[3]!, t = new Date(Date.UTC(y, mo - 1, d));
  return y >= 1900 && y <= 2100 && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? m[0] : '';
}
const localDT = (v: unknown, fb: string): string => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) && !isNaN(Date.parse(v)) ? v : fb);
const tzOffset = (v: unknown, fb: string): string => (typeof v === 'string' && /^[+-]\d{2}:\d{2}$/.test(v.trim()) ? v.trim() : fb);

/* ---------- Alternative page, first version ---------- */
/** The first version of the Alternative page stored fixed fields. They are only used to build the starting tabs and blocks. */
type LegacyAlt = {
  brand: string; title: string; tagline: string; lead: string; about: string; aboutNote: string;
  doors: string; start: string; end: string; tzOffset: string; tzLabel: string;
  venue: string; mapUrl: string;
  hAbout: string; hGuests: string; subGuests: string; hTimetable: string; hEntry: string; ticketLabel: string; hInfo: string; foodTitle: string;
  price: string; ref: string;
  includes: { id: string; text: string }[];
  registerUrl: string; registerNote: string; seeYou: string; infoNote: string;
  guests: { id: string; name: string; role: string; image: string }[];
  timetable: { id: string; time: string; what: string; note: string }[];
  steps: { id: string; date: string; what: string }[];
  menu: { id: string; group: string; items: string }[];
  rules: { id: string; text: string }[];
  socials: { id: string; name: string; url: string }[];
  art: { id: string; title: string; by: string; url: string; image: string }[];
  footer: string;
};
type LegacyText = keyof { [K in keyof LegacyAlt as LegacyAlt[K] extends string ? K : never]: true };

function legacyDefaultAlt(): LegacyAlt {
  const L = (list: string[]) => list.map((text, i) => ({ id: 'i' + i, text }));
  return {
    brand: 'Starlit Eve',
    title: 'The Night Before',
    tagline: 'A cosy pre-party for the Community MikoMask meet-up.',
    lead: 'Come early, meet your fellow fans, and ease into the big day over snacks, games and fan art.',
    about: 'A relaxed gathering the night before the main meet-up. Pick up your badge, say hello to people you only know by username, and warm up for tomorrow.',
    aboutNote: 'Everyone who joins gets a lanyard to wear at the main event the next day.',
    doors: '2027-03-19T19:00', start: '2027-03-19T19:30', end: '2027-03-19T22:30', tzOffset: '+08:00', tzLabel: 'MYT',
    venue: 'Sample Cafe, Kuala Lumpur', mapUrl: 'https://maps.google.com/?q=Kuala+Lumpur',
    hAbout: 'Ease in the evening before', hGuests: 'Guest stars', subGuests: 'The full lineup is announced closer to the date.',
    hTimetable: 'The evening, hour by hour', hEntry: 'Get your ticket', ticketLabel: 'Pre-party pass', hInfo: 'Good to know', foodTitle: 'Food & drinks',
    price: '$25', ref: 'SE-0319-KL',
    includes: L(['Entry to the pre-party', 'Lanyard for the main event', 'Welcome drink and snacks', 'Raffle ticket']),
    registerUrl: '', registerNote: 'Registration opens soon. The link will appear here.', seeYou: 'See you on the 19th!',
    infoNote: 'All food is halal. The menu may change on the day.',
    guests: [
      { id: 'g1', name: 'Guest to be announced', role: 'Special guest', image: '' },
      { id: 'g2', name: 'Guest to be announced', role: 'Fan artist', image: '' },
      { id: 'g3', name: 'Guest to be announced', role: 'Community host', image: '' }
    ],
    timetable: [
      { id: 't1', time: '7:00 PM', what: 'Doors open', note: 'Badge pick-up and seating' },
      { id: 't2', time: '7:30 PM', what: 'Welcome and icebreakers', note: 'Meet your table' },
      { id: 't3', time: '8:15 PM', what: 'Fan art showcase', note: 'Slideshow of community pieces' },
      { id: 't4', time: '9:00 PM', what: 'Games and raffle', note: 'Prizes from the community' },
      { id: 't5', time: '10:15 PM', what: 'Group photo and goodbyes', note: 'Be home to rest up' }
    ],
    steps: [
      { id: 's1', date: 'Jan 15', what: 'Registration opens' }, { id: 's2', date: 'Feb 28', what: 'Payment check' },
      { id: 's3', date: 'Mar 10', what: 'Registration closes' }, { id: 's4', date: 'Mar 19', what: 'Check-in at the door' }
    ],
    menu: [
      { id: 'm1', group: 'Main', items: 'Chicken rice\nVeggie pasta\nFries platter' },
      { id: 'm2', group: 'Desserts', items: 'Matcha cake\nFruit tarts' },
      { id: 'm3', group: 'Beverages', items: 'Iced tea\nLemonade\nCoffee' }
    ],
    rules: L(['Be kind. Everyone here is a fan like you.', 'Register first. Only registered guests can enter.', 'Ask before taking photos of other people.', 'The venue closes at 10:30 PM sharp.', 'Have fun and look after each other.']),
    socials: [{ id: 'k1', name: 'Website', url: '' }, { id: 'k2', name: 'X', url: '' }, { id: 'k3', name: 'Instagram', url: '' }, { id: 'k4', name: 'Discord', url: '' }],
    art: [
      { id: 'a1', title: 'Sky ribbons', by: 'Sample art', url: '', image: '' }, { id: 'a2', title: 'Night market', by: 'Sample art', url: '', image: '' },
      { id: 'a3', title: 'Paper lanterns', by: 'Sample art', url: '', image: '' }, { id: 'a4', title: 'Starlit table', by: 'Sample art', url: '', image: '' }
    ],
    footer: 'Starlit Eve is an unofficial fan-made event page. It is not affiliated with, endorsed by or connected to COVER Corp. or hololive production.'
  };
}

/** First-version Alternative data. Missing or broken fields fall back to the defaults so the page always renders. */
function cleanLegacyAlt(input: unknown, seen: Set<string>): LegacyAlt {
  const d = legacyDefaultAlt();
  const a = obj(input);
  const t = (k: LegacyText, max: number): string => (typeof a[k] === 'string' ? str(a[k], max) : d[k]);
  const list = <K extends keyof LegacyAlt, T>(k: K, max: number, fn: (x: Raw) => T): T[] =>
    (Array.isArray(a[k]) ? arr(a[k], max).map((x) => fn(obj(x))) : (d[k] as unknown as Raw[]).map((x) => fn(x)));
  return {
    brand: t('brand', 40) || d.brand, title: t('title', 80) || d.title, tagline: t('tagline', 160), lead: t('lead', 400), about: t('about', 600), aboutNote: t('aboutNote', 240),
    doors: localDT(a.doors, d.doors), start: localDT(a.start, d.start), end: localDT(a.end, d.end),
    tzOffset: tzOffset(a.tzOffset, d.tzOffset), tzLabel: t('tzLabel', 8),
    venue: t('venue', 100), mapUrl: typeof a.mapUrl === 'string' ? cleanUrl(a.mapUrl) : d.mapUrl,
    hAbout: t('hAbout', 80), hGuests: t('hGuests', 80), subGuests: t('subGuests', 160), hTimetable: t('hTimetable', 80), hEntry: t('hEntry', 80),
    ticketLabel: t('ticketLabel', 40), hInfo: t('hInfo', 80), foodTitle: t('foodTitle', 60),
    price: t('price', 20), ref: t('ref', 30), registerUrl: typeof a.registerUrl === 'string' ? cleanUrl(a.registerUrl) : d.registerUrl, registerNote: t('registerNote', 200), seeYou: t('seeYou', 80),
    infoNote: t('infoNote', 240), footer: t('footer', 400),
    includes: list('includes', 12, (x) => ({ id: uniqueId(x.id, seen, 'i'), text: str(x.text, 80) })),
    guests: list('guests', 12, (x) => ({ id: uniqueId(x.id, seen, 'g'), name: str(x.name, 60), role: str(x.role, 60), image: imgPath(x.image) })),
    timetable: list('timetable', 20, (x) => ({ id: uniqueId(x.id, seen, 't'), time: str(x.time, 20), what: str(x.what, 80), note: str(x.note, 120) })),
    steps: list('steps', 10, (x) => ({ id: uniqueId(x.id, seen, 's'), date: str(x.date, 20), what: str(x.what, 80) })),
    menu: list('menu', 8, (x) => ({ id: uniqueId(x.id, seen, 'm'), group: str(x.group, 40), items: typeof x.items === 'string' ? x.items.replace(/\u0000/g, '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 15).map((l) => l.slice(0, 60)).join('\n') : '' })),
    rules: list('rules', 12, (x) => ({ id: uniqueId(x.id, seen, 'r'), text: str(x.text, 200) })),
    socials: list('socials', 10, (x) => ({ id: uniqueId(x.id, seen, 'k'), name: str(x.name, 30), url: cleanUrl(x.url) })),
    art: list('art', 12, (x) => ({ id: uniqueId(x.id, seen, 'a'), title: str(x.title, 60), by: str(x.by, 60), url: cleanUrl(x.url), image: imgPath(x.image) }))
  };
}

/* ---------- Alternative page: tabs made of blocks ---------- */
const WIDTHS: readonly BlockWidth[] = ['full', 'left', 'right'];

function cleanBlock(input: unknown, seen: Set<string>, tabIds: Set<string>): Block | null {
  const b = obj(input);
  if (!BLOCK_TYPES.includes(b.type as BlockType)) return null;
  const type = b.type as BlockType;
  const id = uniqueId(b.id, seen, 'b'), width = pick(b.width, WIDTHS, 'full');
  /* Keys stay in the order id, type, width, then the block's own fields, as content.json has always stored them, so loading old files does not rewrite them. */
  const base = <T extends BlockType>(t: T) => ({ id, type: t, width });
  const items = <T>(k: string, max: number, fn: (x: Raw) => T): T[] => arr(b[k], max).map((x) => fn(obj(x)));
  const link = (): { tab: string; url: string } => {
    const tab = typeof b.tab === 'string' && tabIds.has(b.tab) ? b.tab : '';
    return { tab, url: tab ? '' : cleanUrl(b.url) };
  };
  const xid = (x: Raw) => uniqueId(x.id, seen, 'x');
  switch (type) {
    case 'hero': return { ...base(type), title: str(b.title, 80), tagline: str(b.tagline, 160), lead: str(b.lead, 400) };
    case 'heading': return { ...base(type), text: str(b.text, 80), sub: str(b.sub, 200), level: pick(b.level, ['big', 'small'] as const, 'big') };
    case 'text': return { ...base(type), text: str(b.text, 2000), style: pick(b.style, ['plain', 'note'] as const, 'plain') };
    case 'image': return { ...base(type), image: imgPath(b.image), caption: str(b.caption, 160), alt: str(b.alt, 120) };
    case 'gallery': return { ...base(type), items: items('items', 24, (x) => ({ id: xid(x), image: imgPath(x.image), caption: str(x.caption, 100) })) };
    case 'table': {
      const named = arr(b.cols, 6).map((c) => str(c, 60));
      const cols = named.length ? named : [''];
      const rows = arr(b.rows, 40).map((r) => cols.map((_, i) => str(Array.isArray(r) ? r[i] : '', 200)));
      return { ...base(type), cols, rows, caption: str(b.caption, 160) };
    }
    case 'list': return { ...base(type), items: items('items', 30, (x) => ({ id: xid(x), text: str(x.text, 200) })), style: pick(b.style, ['bullet', 'number', 'check'] as const, 'bullet') };
    case 'cards': return { ...base(type), items: items('items', 20, (x) => ({ id: xid(x), title: str(x.title, 80), text: str(x.text, 500), image: imgPath(x.image) })), bullets: b.bullets === true };
    case 'timeline': return { ...base(type), items: items('items', 30, (x) => ({ id: xid(x), time: str(x.time, 30), title: str(x.title, 80), note: str(x.note, 160) })) };
    case 'eventinfo': return { ...base(type) };
    case 'countdown': return { ...base(type), label: str(b.label, 40) };
    case 'strip': return { ...base(type), label: str(b.label, 40), items: items('items', 20, (x) => ({ id: xid(x), title: str(x.title, 60), by: str(x.by, 60), url: cleanUrl(x.url), image: imgPath(x.image) })) };
    case 'ticket':
      return {
        ...base(type), label: str(b.label, 40), price: str(b.price, 20), ref: str(b.ref, 30), buttonLabel: str(b.buttonLabel, 40), note: str(b.note, 200), ...link(),
        includes: items('includes', 12, (x) => ({ id: xid(x), text: str(x.text, 80) }))
      };
    case 'steps': return { ...base(type), items: items('items', 12, (x) => ({ id: xid(x), date: str(x.date, 30), what: str(x.what, 100) })) };
    case 'button': return { ...base(type), label: str(b.label, 60) || 'Button', style: pick(b.style, ['primary', 'ghost', 'big'] as const, 'primary'), note: str(b.note, 200), ...link() };
    case 'links': return { ...base(type), items: items('items', 12, (x) => ({ id: xid(x), name: str(x.name, 40), url: cleanUrl(x.url) })) };
  }
}

const clampInt = (v: unknown, min: number, max: number, fb: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fb;
};

function cleanTabs(rawTabs: unknown, seen: Set<string>): AltTab[] {
  let tabs = arr(rawTabs, 12).map((input) => {
    const t = obj(input);
    return { id: uniqueId(t.id, seen, 't'), label: str(t.label, 30) || 'Tab', bg: imgPath(t.bg), bgY: clampInt(t.bgY, 0, 100, 50), veil: clampInt(t.veil, 0, 95, 60), icon: isAltIcon(t.icon) ? t.icon : '', raw: arr(t.blocks, 40) };
  });
  if (!tabs.length) tabs = [{ id: uniqueId('home', seen, 't'), label: 'Home', raw: [], bg: '', bgY: 50, veil: 60, icon: '' }];
  const ids = new Set(tabs.map((t) => t.id));
  return tabs.map((t) => ({
    id: t.id, label: t.label, bg: t.bg, bgY: t.bgY, veil: t.veil, icon: t.icon,
    blocks: t.raw.map((b) => cleanBlock(b, seen, ids)).filter((b): b is Block => b !== null)
  }));
}

/** Builds the starting tabs from the first version's fixed fields, so nothing already written is lost. The result goes through cleanTabs. */
function tabsFromLegacy(A: LegacyAlt): Raw[] {
  const reg = A.registerUrl ? { url: A.registerUrl } : { tab: 'register' };
  return [
    { id: 'start', label: 'Start', blocks: [
      { type: 'hero', width: 'left', title: A.title, tagline: A.tagline, lead: A.lead },
      { type: 'button', width: 'left', label: 'Register to join', tab: 'entry', style: 'primary' },
      { type: 'button', width: 'left', label: 'See the timetable', tab: 'timetable', style: 'ghost' },
      { type: 'countdown', width: 'left', label: 'Doors open in' },
      { type: 'strip', width: 'right', label: 'Scroll sideways', items: A.art }
    ] },
    { id: 'about', label: 'About', blocks: [
      { type: 'heading', text: A.hAbout },
      { type: 'text', width: 'left', text: A.about },
      { type: 'eventinfo', width: 'right' },
      { type: 'text', style: 'note', text: A.aboutNote }
    ] },
    { id: 'guests', label: 'Guests', blocks: [
      { type: 'heading', text: A.hGuests, sub: A.subGuests },
      { type: 'cards', items: A.guests.map((g) => ({ title: g.name, text: g.role, image: g.image })) }
    ] },
    { id: 'timetable', label: 'Timetable', blocks: [
      { type: 'heading', text: A.hTimetable },
      { type: 'timeline', items: A.timetable.map((r) => ({ time: r.time, title: r.what, note: r.note })) }
    ] },
    { id: 'entry', label: 'Entry', blocks: [
      { type: 'heading', text: A.hEntry },
      { type: 'ticket', width: 'left', label: A.ticketLabel, price: A.price, ref: A.ref, buttonLabel: 'Register', includes: A.includes, ...reg },
      { type: 'steps', width: 'right', items: A.steps }
    ] },
    { id: 'info', label: 'Info', blocks: [
      { type: 'heading', text: A.hInfo },
      { type: 'heading', level: 'small', text: A.foodTitle },
      { type: 'cards', bullets: true, items: A.menu.map((m) => ({ title: m.group, text: m.items })) },
      { type: 'text', style: 'note', text: A.infoNote }
    ] },
    { id: 'register', label: 'Register', blocks: [
      { type: 'heading', width: 'left', text: A.seeYou },
      { type: 'button', width: 'left', label: 'Register now', style: 'big', url: A.registerUrl, note: A.registerNote },
      { type: 'heading', width: 'left', level: 'small', text: 'Find us' },
      { type: 'links', width: 'left', items: A.socials.map((x) => ({ name: x.name, url: x.url })) },
      { type: 'heading', width: 'right', level: 'small', text: 'House rules' },
      { type: 'list', width: 'right', style: 'number', items: A.rules }
    ] }
  ];
}

/** An event can happen in more than one place. Older data has one venue and one map link, which become the first location. */
function cleanVenues(a: Raw, d: LegacyAlt): Venue[] {
  const raw = Array.isArray(a.venues) ? a.venues : [{ name: typeof a.venue === 'string' ? a.venue : d.venue, mapUrl: typeof a.mapUrl === 'string' ? a.mapUrl : d.mapUrl }];
  const seen = new Set<string>();
  return arr(raw, 6).map((input) => {
    const v = obj(input);
    const mapUrl = cleanUrl(v.mapUrl), name = str(v.name, 100) || (mapUrl ? 'Location' : '');
    return name ? { id: uniqueId(v.id, seen, 'v'), name, mapUrl } : null;
  }).filter((v): v is Venue => v !== null);
}
function altSettings(a: Raw, d: LegacyAlt): Omit<Alt, 'tabs'> {
  const t = (k: LegacyText, max: number): string => (typeof a[k] === 'string' ? str(a[k], max) : d[k]);
  const venues = cleanVenues(a, d);
  return {
    brand: t('brand', 40) || d.brand,
    doors: localDT(a.doors, d.doors), start: localDT(a.start, d.start), end: localDT(a.end, d.end),
    tzOffset: tzOffset(a.tzOffset, d.tzOffset), tzLabel: t('tzLabel', 8),
    venues, venue: venues[0] ? venues[0].name : '', mapUrl: venues[0] ? venues[0].mapUrl : '',   // venue and mapUrl mirror the first location
    footer: t('footer', 400)
  };
}

/** The Alternative page: a few page-wide settings plus any number of tabs, each made of blocks. */
function cleanAlt(input: unknown, seen: Set<string>): Alt {
  const a = obj(input);
  const d = legacyDefaultAlt();
  if (Array.isArray(a.tabs)) return { ...altSettings(a, d), tabs: cleanTabs(a.tabs, seen) };
  const L = cleanLegacyAlt(a, new Set());                       // first-version data, or nothing at all
  return { ...altSettings(L, d), tabs: cleanTabs(tabsFromLegacy(L), seen) };
}

function altImages(alt: Alt): string[] {
  const out: string[] = [];
  for (const t of alt.tabs) if (t.bg) out.push(t.bg);
  for (const t of alt.tabs) for (const b of t.blocks) {
    if ('image' in b && b.image) out.push(b.image);
    if ('items' in b) for (const x of b.items) if ('image' in x && x.image) out.push(x.image);
  }
  return out;
}

/* ---------- Talent page: people with a picture and a YouTube video or playlist ---------- */
function defaultTalent(): Talent {
  return {
    title: 'Talent', intro: 'Pick a name to watch their videos. Playlists have a Shuffle button and start on a random video each time the page loads.',
    items: [{ id: 'tl1', name: 'Talent name', generation: 'Add a generation', birthday: '', bio: 'Edit this card in the admin: change the name, add a picture and paste a YouTube video or playlist link.', image: '', youtube: '', kind: '', vid: '' }]
  };
}
function cleanTalent(input: unknown, seen: Set<string>): Talent {
  const d = defaultTalent();
  const t = obj(input);
  const src: unknown[] = Array.isArray(t.items) ? t.items : (input === undefined || input === null ? d.items : []);
  return {
    title: str(t.title, 60) || d.title,
    intro: typeof t.intro === 'string' ? str(t.intro, 400) : d.intro,
    items: arr(src, 100).map((input2): TalentItem => {
      const x = obj(input2);
      const yt = parseYouTube(x.youtube);
      return {
        id: uniqueId(x.id, seen, 'tl'), name: str(x.name, 60) || 'Talent', generation: str(x.generation !== undefined ? x.generation : x.role, 60),
        birthday: cleanDate(x.birthday), bio: str(x.bio, 600), image: imgPath(x.image),
        youtube: yt ? yt.url : '', kind: yt ? yt.kind : '', vid: yt ? yt.id : ''
      };
    })
  };
}

/* ---------- the whole content ---------- */
/** Validates and normalises everything the admin sends, and upgrades older files. Unknown keys are dropped. */
export function cleanContent(input: unknown, rev: number): Content {
  if (!input || typeof input !== 'object') throw httpError(400, 'Content is missing.');
  const c = input as Raw;
  const s = obj(c.site);
  const seen = new Set<string>();
  const events = arr(c.events, 60).map((x): SiteEvent => {
    const e = obj(x);
    return { id: uniqueId(e.id, seen, 'e'), title: str(e.title, 80) || 'Event', desc: str(e.desc, 300), start: isoDate(e.start), place: str(e.place, 80), link: cleanUrl(e.link) };
  });
  const eventIds = new Set(events.map((e) => e.id));
  return {
    rev,
    site: {
      name: str(s.name, 60) || 'Untitled site',
      eyebrow: str(s.eyebrow, 100),
      headline: str(s.headline, 140),
      lead: str(s.lead, 1500),
      footer: str(s.footer, 600),
      heroImage: imgPath(s.heroImage),
      bgMain: imgPath(s.bgMain), bgCalendar: imgPath(s.bgCalendar), bgCommunity: imgPath(s.bgCommunity),
      bgVeil: s.bgVeil === undefined ? 70 : Math.min(95, Math.max(0, parseInt(String(s.bgVeil), 10) || 0))
    },
    events,
    pieces: arr(c.pieces, 500).map((x): Piece => {
      const p = obj(x);
      return {
        id: uniqueId(p.id, seen, 'p'),
        title: str(p.title, 80) || 'Untitled',
        artist: str(p.artist, 40),
        event: typeof p.event === 'string' && eventIds.has(p.event) ? p.event : '',
        date: dateOnly(p.date),
        likes: Math.min(10000000, Math.max(0, parseInt(String(p.likes), 10) || 0)),
        image: imgPath(p.image),
        highlight: p.highlight === true
      };
    }),
    links: arr(c.links, 12).map((x): LinkItem => {
      const l = obj(x);
      return { id: uniqueId(l.id, seen, 'l'), title: str(l.title, 60) || 'Link', desc: str(l.desc, 200), value: str(l.value, 120) };
    }),
    rules: arr(c.rules, 12).map((x): Rule => {
      const r = obj(x);
      return { id: uniqueId(r.id, seen, 'r'), title: str(r.title, 60) || 'Rule', text: str(r.text, 240) };
    }),
    faq: arr(c.faq, 30).map((x): Faq => {
      const f = obj(x);
      return { id: uniqueId(f.id, seen, 'f'), q: str(f.q, 160) || 'Question', a: str(f.a, 800) };
    }),
    alt: cleanAlt(c.alt, seen),
    talent: cleanTalent(c.talent, seen)
  };
}

/** Sample content for a brand-new site. It goes through cleanContent like everything else. */
function defaultContent(): Content {
  const d = (days: number, hour: number) => { const x = new Date(); x.setUTCDate(x.getUTCDate() + days); x.setUTCHours(hour, 0, 0, 0); return x.toISOString(); };
  const P = (id: string, title: string, artist: string, event: string, date: string, likes: number, highlight: boolean) => ({ id, title, artist, event, date, likes, image: '', highlight });
  return cleanContent({
    site: {
      name: 'Community MikoMask',
      eyebrow: 'Unofficial fan community · hololive-inspired',
      headline: 'A sky-blue stage for everything fans make.',
      lead: 'Community MikoMask is a fan gallery for photos and art from our meet-ups and from the wider hololive fandom. Browse by event, or look at the highlights picked fresh each visit.',
      footer: 'Community MikoMask is an unofficial fan project. It is not affiliated with or endorsed by COVER Corp. or hololive production. All names and trademarks belong to their owners.',
      heroImage: '', bgMain: '', bgCalendar: '', bgCommunity: '', bgVeil: 70
    },
    events: [
      { id: 'e-meet1', title: '1st meet up', desc: 'Our very first in-person hangout: cafe, art swap and karaoke.', start: '2026-03-22T07:00:00.000Z', place: 'In person' },
      { id: 'e-meet2', title: '2nd meet up', desc: 'A bigger crowd, a cosplay lineup and a merch trade table.', start: '2026-08-16T07:00:00.000Z', place: 'In person' },
      { id: 'e-xmas', title: '1st official offline Christmas', desc: 'Secret Santa, decorations and a group photo in Santa hats.', start: '2026-12-13T09:00:00.000Z', place: 'In person' },
      { id: 'e1', title: 'Year-end watch party', desc: 'Bring snacks and react together to the best clips of the year.', start: d(8, 13), place: 'Online' },
      { id: 'e2', title: 'Fan art jam: winter skies', desc: 'Two hours of drawing with a shared theme. All skill levels.', start: d(22, 12), place: 'Online' },
      { id: 'e3', title: '3rd meet up', desc: 'Planning is open. Share your ideas in chat.', start: d(60, 8), place: 'In person' }
    ],
    pieces: [
      P('p1', 'Group photo outside the cafe', 'kopi.cos', 'e-meet1', '2026-03-22', 214, true),
      P('p2', 'Fan art swap table', 'mirai_ink', 'e-meet1', '2026-03-22', 156, true),
      P('p3', 'Handmade plush on display', 'wool_and_wire', 'e-meet1', '2026-03-22', 98, false),
      P('p4', 'First karaoke round', 'looploop', 'e-meet1', '2026-03-22', 77, true),
      P('p5', 'Cosplay lineup on the rooftop', 'skyline.rin', 'e-meet2', '2026-08-16', 188, true),
      P('p6', 'Merch trade table', 'tiny_kiln', 'e-meet2', '2026-08-16', 91, false),
      P('p7', 'Sketchbook signing', 'soba.sketch', 'e-meet2', '2026-08-16', 134, false),
      P('p8', 'Sunset group shot', 'latte.lens', 'e-meet2', '2026-08-16', 245, true),
      P('p9', 'Secret Santa exchange', 'nami_makes', 'e-xmas', '2026-12-13', 167, true),
      P('p10', 'Light-blue tree decorations', 'needle_nova', 'e-xmas', '2026-12-13', 120, false),
      P('p11', 'Group photo in Santa hats', 'kopi.cos', 'e-xmas', '2026-12-13', 262, true),
      P('p12', 'Resin charm gift sets', 'tiny_kiln', 'e-xmas', '2026-12-13', 83, false),
      P('p13', 'Winter fan art wall', 'pixel_pomelo', 'e-xmas', '2026-12-13', 139, true)
    ],
    links: [
      { id: 'l1', title: 'Chat server', desc: 'Daily talk, stream reactions and art feedback.', value: 'chat.example/starlit' },
      { id: 'l2', title: 'Social feed', desc: 'Weekly highlights and event reminders.', value: '@starlitannex' },
      { id: 'l3', title: 'Newsletter', desc: 'One short email a month with new pieces.', value: 'news.example/starlit' }
    ],
    rules: [
      { id: 'r1', title: 'Be kind', text: 'Critique the work, never the person.' },
      { id: 'r2', title: 'Credit makers', text: 'Name the artist or photographer and link the source.' },
      { id: 'r3', title: 'Respect talents', text: 'No harassment, leaks or private info about streamers or fans.' },
      { id: 'r4', title: 'Ask before posting people', text: 'Only share meet-up photos of members who are fine with it.' }
    ],
    faq: [
      { id: 'f1', q: 'Is Community MikoMask official?', a: 'No. It is an independent fan project and has no connection to any agency, company or streamer.' },
      { id: 'f2', q: 'How do I find photos from a meet up?', a: 'Use the event buttons above the gallery. Each one shows only the pictures from that event.' },
      { id: 'f3', q: 'Can I take my photo down?', a: 'Yes. Contact a moderator and it will be removed.' }
    ]
    // alt and talent are left out, so cleanContent fills in their defaults
  }, 1);
}

let content: Content;
/** content.json's size and change time as of the last read or write, to notice when it is edited by hand. */
let contentStamp = '';
const fileStamp = (file: string): string => { try { const st = fs.statSync(file); return st.size + ':' + st.mtimeMs; } catch { return ''; } };
function saveContent(): void { writeJSON(CONTENT_FILE, content); contentStamp = fileStamp(CONTENT_FILE); }
/**
 * Picks up changes made to content.json while the server runs (by hand, or by a script), so they show without a restart.
 * The revision goes up, so an admin page opened before the change cannot save over it. A file that does not parse
 * (for example half-saved in an editor) is ignored until it does.
 */
function syncContent(): void {
  const stamp = fileStamp(CONTENT_FILE);
  if (!stamp || stamp === contentStamp) return;
  const stored = readJSON<unknown>(CONTENT_FILE, null);
  if (!stored || typeof stored !== 'object') return;
  try {
    const next = cleanContent(stored, Math.max(Number((stored as Raw).rev) || 1, content.rev + 1));
    content = next;
    saveContent();
    console.log('Reloaded ' + path.relative(ROOT, CONTENT_FILE) + ' after it changed on disk (rev ' + content.rev + ').');
  } catch (e) {
    contentStamp = stamp;
    console.error('Could not reload ' + CONTENT_FILE + ':', e instanceof Error ? e.message : e);
  }
}
{
  const stored = readJSON<unknown>(CONTENT_FILE, null);
  if (!stored || typeof stored !== 'object') { content = defaultContent(); saveContent(); }
  else {
    // Older versions used category tags. Re-saving through cleanContent upgrades the file to the current shape.
    content = cleanContent(stored, Number((stored as Raw).rev) || 1);
    if (JSON.stringify(content) !== JSON.stringify(stored)) saveContent();
  }
  contentStamp = fileStamp(CONTENT_FILE);
}

type Submission = { id: string; title: string; artist: string; event: string; ext: ImageExt; created: string };
let submissions = readJSON<Submission[]>(SUBS_FILE, []);

/* ---------- images ---------- */
type ImageMime = 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp';
type ImageExt = 'png' | 'jpg' | 'gif' | 'webp';
const EXT: Record<ImageMime, ImageExt> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };
const MIME_BY_EXT: Record<ImageExt, ImageMime> = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

/** The real type of an image, read from its first bytes. */
export function sniff(buf: Buffer): ImageMime | null {
  if (buf.length > 12 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 6 && buf.subarray(0, 4).toString('latin1') === 'GIF8') return 'image/gif';
  if (buf.length > 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}
/** Accepts a data URL, checks size and the real file signature. */
function decodeImage(dataUrl: unknown): { buf: Buffer; ext: ImageExt } {
  const m = typeof dataUrl === 'string' ? /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl) : null;
  if (!m) throw httpError(400, 'Send a PNG, JPG, GIF or WebP image.');
  const buf = Buffer.from(m[2]!, 'base64');
  if (buf.length > MAX_IMAGE) throw httpError(413, 'That image is over 6 MB.');
  const real = sniff(buf);
  if (!real || real !== m[1]) throw httpError(400, 'That file is not a valid image of the type it claims.');
  return { buf, ext: EXT[real] };
}

/** A file name the admin typed, reduced to lowercase letters, digits, - and _ (no path tricks, no extension). */
export function safeBase(v: unknown): string {
  return String(v).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\.(png|jpe?g|gif|webp)$/i, '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^[-_]+|[-_]+$/g, '').slice(0, 70);
}

/** File names (in uploads/) of every picture the content points to. */
export function usedImages(c: Content): string[] {
  const s = c.site;
  return [...new Set(
    [...c.pieces.map((p) => p.image), s.heroImage, s.bgMain, s.bgCalendar, s.bgCommunity, ...altImages(c.alt), ...c.talent.items.map((x) => x.image)]
      .filter(Boolean).map((p) => path.basename(p))
  )];
}

/** Deletes uploads nothing points to any more, once they are 10 minutes old (so a picture uploaded but not yet saved survives). */
function pruneUploads(): void {
  const used = new Set(usedImages(content));
  for (const name of fs.readdirSync(UPLOADS)) {
    if (used.has(name)) continue;
    const f = path.join(UPLOADS, name);
    try { if (Date.now() - fs.statSync(f).mtimeMs > 10 * 60 * 1000) fs.unlinkSync(f); } catch { /* ignore */ }
  }
}

/* ---------- admin account, sessions, rate limits ---------- */
/** Which parts of the content each content permission covers. */
const CONTENT_KEYS: Record<typeof CONTENT_PERMISSIONS[number], (keyof Content)[]> = {
  site: ['site', 'links', 'rules'], gallery: ['pieces'], events: ['events'], alt: ['alt'], talent: ['talent'], faq: ['faq']
};
const roleOf = (v: unknown): Role => ((ROLES as readonly unknown[]).includes(v) ? v as Role : 'viewer');
const pickPerms = (v: unknown): Permission[] => (Array.isArray(v) ? CONTENT_PERMISSIONS.filter((x) => v.includes(x)) : []);

/** A signed-in browser. It holds only the account id: the account itself is looked up on every request, so a changed role,
 *  a disabled or a deleted account takes effect at once. */
type Session = { uid: string; csrf: string; exp: number };

let accounts: Account[] = readAccounts(ADMIN_FILE);
let accountsStamp = '';
/** Reloads data/admin.json if it changed on disk (for example after `npm run setup` while the server runs). */
function syncAccounts(): void {
  const stamp = fileStamp(ADMIN_FILE);
  if (stamp === accountsStamp) return;
  accounts = readAccounts(ADMIN_FILE); accountsStamp = stamp;
}
function saveAccounts(): void { writeAccounts(ADMIN_FILE, accounts); accountsStamp = fileStamp(ADMIN_FILE); }
const hasAccounts = (): boolean => { syncAccounts(); return accounts.length > 0; };
const findAccount = (uid: string): Account | undefined => accounts.find((a) => a.id === uid);
const permsOf = (a: Account): Permission[] => effectivePermissions(a.role, a.perms);
const can = (a: Account, p: Permission): boolean => permsOf(a).includes(p);
/** Checks a password in constant time, whether or not the account exists, so timing does not reveal valid usernames. */
function checkPassword(acc: Account | undefined, pw: string): boolean {
  const got = hashPw(String(pw), acc ? acc.salt : 'x'.repeat(32));
  const want = acc ? Buffer.from(acc.hash, 'hex') : Buffer.alloc(64);
  return crypto.timingSafeEqual(got, want) && !!acc;
}
/** Signs an account out everywhere, except (optionally) the session that made the change. */
function endSessions(uid: string, keep?: string): void { for (const [id, v] of sessions) if (v.uid === uid && id !== keep) sessions.delete(id); }
const meOf = (a: Account, csrf: string): Me => ({ id: a.id, user: a.user, name: a.name, role: a.role, perms: permsOf(a), csrf });

const sessions = new Map<string, Session>();
function parseCookies(req: http.IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
type LiveSession = Session & { id: string; acc: Account };
function getSession(req: http.IncomingMessage): LiveSession | null {
  const id = parseCookies(req).sa_session;
  const s = id ? sessions.get(id) : undefined;
  if (!id || !s) return null;
  syncAccounts();
  const acc = findAccount(s.uid);
  if (s.exp < Date.now() || !acc || acc.disabled) { sessions.delete(id); return null; }
  return { id, ...s, acc };
}
const cookieAttrs = (): string => 'Path=/; HttpOnly; SameSite=Strict' + (COOKIE_SECURE ? '; Secure' : '');

const failures = new Map<string, number[]>();
const submitHits = new Map<string, number[]>();
function recent(map: Map<string, number[]>, key: string, windowMs: number): number[] {
  const now = Date.now();
  const list = (map.get(key) || []).filter((t) => now - t < windowMs);
  map.set(key, list);
  return list;
}
function clientIp(req: http.IncomingMessage): string {
  if (TRUST_PROXY && req.headers['x-forwarded-for']) return String(req.headers['x-forwarded-for']).split(',')[0]!.trim();
  return req.socket.remoteAddress || 'unknown';
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of sessions) if (v.exp < now) sessions.delete(k);
  for (const m of [failures, submitHits]) for (const [k, v] of m) if (!v.some((t) => now - t < 3600e3)) m.delete(k);
}, 10 * 60 * 1000).unref();

/* ---------- http plumbing ---------- */
type Headers = Record<string, string>;
export const SECURITY_HEADERS: Headers = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin'
};
/** The Talent page embeds YouTube players. Only that page gets the extra allowances. */
export const TALENT_CSP = "default-src 'self'; img-src 'self' data:; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self' https://www.youtube.com; connect-src 'self'; frame-src https://www.youtube-nocookie.com https://www.youtube.com; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
function send(res: http.ServerResponse, status: number, body: string | Buffer, headers?: Headers): void {
  res.writeHead(status, { ...SECURITY_HEADERS, ...headers });
  res.end(body);
}
function json(res: http.ServerResponse, status: number, data: unknown, headers?: Headers): void {
  send(res, status, JSON.stringify(data), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', ...headers });
}
function readBody(req: http.IncomingMessage, limit: number): Promise<Raw> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []; let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > limit) { reject(httpError(413, 'That request is too large.')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? obj(JSON.parse(Buffer.concat(chunks).toString('utf8'))) : {}); }
      catch { reject(httpError(400, 'The request was not valid JSON.')); }
    });
    req.on('error', reject);
  });
}
function checkOrigin(req: http.IncomingMessage): void {
  const origin = req.headers.origin;
  if (!origin) return;
  let host = ''; try { host = new URL(origin).host; } catch { /* bad origin */ }
  if (host !== req.headers.host) throw httpError(403, 'Blocked cross-site request.');
}
function requireAdmin(req: http.IncomingMessage): LiveSession {
  const s = getSession(req);
  if (!s) throw httpError(401, 'Please sign in.');
  if (req.method !== 'GET') {
    checkOrigin(req);
    const a = Buffer.from(String(req.headers['x-csrf-token'] || '')), b = Buffer.from(s.csrf);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw httpError(403, 'Security token missing. Reload the page and try again.');
  }
  return s;
}

const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.gif': 'image/gif', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2', '.json': 'application/json; charset=utf-8' };
function serveFile(res: http.ServerResponse, file: string, headers: Headers, mime: string): void {
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain; charset=utf-8' });
    send(res, 200, buf, { 'Content-Type': mime, ...headers });
  });
}
const PAGES = new Set(['/', '/upcoming', '/talent', '/alternative']);
const LEGACY_PAGES: Record<string, string> = { '/index.html': '/', '/upcoming.html': '/upcoming', '/talent.html': '/talent', '/alternative.html': '/alternative' };
function serveStatic(req: http.IncomingMessage, res: http.ServerResponse, pathname: string): void {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw httpError(405, 'Method not allowed.');
  /* npm run dev: a page opened on this port would be the last build (or nothing), so send it to the same address on Vite. */
  if (DEV_FRONTEND && !pathname.startsWith('/uploads/')) { res.writeHead(307, { Location: DEV_FRONTEND + (req.url || '/'), 'Cache-Control': 'no-store' }); res.end(); return; }
  if (pathname === '/admin' || pathname === '/admin/') pathname = '/admin.html';
  /* The public pages are one React app built by Vite. Every page address gets the same small shell (dist/index.html). */
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const moved = LEGACY_PAGES[clean];
  if (moved) { res.writeHead(301, { Location: moved }); res.end(); return; }
  const isApp = PAGES.has(clean);
  if (isApp) pathname = '/index.html';
  const up = /^\/uploads\/([a-z0-9][a-z0-9_-]{0,79}\.(png|jpg|gif|webp))$/.exec(pathname);
  if (up) return serveFile(res, path.join(UPLOADS, up[1]!), { 'Cache-Control': 'public, max-age=31536000, immutable' }, MIME_BY_EXT[up[2] as ImageExt]);
  let rel: string;
  try { rel = decodeURIComponent(pathname); } catch { throw httpError(400, 'Bad path.'); }
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) throw httpError(403, 'Forbidden.');
  /* Vite puts a content hash in every file name under assets/, so those never change and can be cached for a year. */
  const headers: Headers = { 'Cache-Control': rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' };
  if (rel === '/admin.html') headers['X-Robots-Tag'] = 'noindex';
  if (isApp && clean === '/talent') { headers['Content-Security-Policy'] = TALENT_CSP; headers['Referrer-Policy'] = 'strict-origin-when-cross-origin'; }
  serveFile(res, file, headers, MIME[path.extname(file)] || 'application/octet-stream');
}

/* ---------- routes ---------- */
async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const url = new URL(req.url || '/', 'http://localhost');
  const p = url.pathname;
  const method = req.method;
  if (p.startsWith('/api/')) syncContent();

  if (p === '/api/content' && method === 'GET') return json(res, 200, content);

  if (p === '/api/me' && method === 'GET') {
    const s = getSession(req);
    return json(res, 200, s ? { authed: true, ...meOf(s.acc, s.csrf) } : { authed: false, setup: hasAccounts() });
  }

  if (p === '/api/login' && method === 'POST') {
    checkOrigin(req);
    const ip = clientIp(req);
    const tries = recent(failures, ip, 15 * 60 * 1000);
    if (tries.length >= 5) throw httpError(429, 'Too many attempts. Try again in 15 minutes.');
    const body = await readBody(req, 4096);
    if (!hasAccounts()) throw httpError(503, 'No admin account yet. Run "npm run setup" on the server.');
    const name = str(body.user, 60);
    const acc = accounts.find((a) => a.user === name);
    if (!checkPassword(acc, typeof body.password === 'string' ? body.password.slice(0, 200) : '')) {
      tries.push(Date.now());
      throw httpError(401, 'Wrong username or password.');
    }
    if (acc!.disabled) throw httpError(403, 'This account is turned off. Ask an owner or admin to turn it back on.');
    failures.delete(ip);
    acc!.lastLogin = new Date().toISOString(); saveAccounts();
    const id = rand(32), csrf = rand(24);
    sessions.set(id, { uid: acc!.id, csrf, exp: Date.now() + SESSION_MS });
    return json(res, 200, meOf(acc!, csrf), { 'Set-Cookie': `sa_session=${id}; Max-Age=${SESSION_MS / 1000}; ${cookieAttrs()}` });
  }

  if (p === '/api/logout' && method === 'POST') {
    const s = getSession(req);
    if (s) sessions.delete(s.id);
    return json(res, 200, { ok: true }, { 'Set-Cookie': `sa_session=; Max-Age=0; ${cookieAttrs()}` });
  }

  if (p === '/api/submissions' && method === 'POST') {
    if (process.env.ALLOW_SUBMISSIONS !== '1') throw httpError(404, 'Not found.');   // public uploads are off unless you set ALLOW_SUBMISSIONS=1
    checkOrigin(req);
    const ip = clientIp(req);
    const hits = recent(submitHits, ip, 3600e3);
    if (hits.length >= 5) throw httpError(429, 'You have sent several pieces already. Try again in an hour.');
    const b = await readBody(req, 9 * 1024 * 1024);
    const title = str(b.title, 80), artist = str(b.artist, 40);
    if (!title) throw httpError(400, 'Add a title for your piece.');
    if (!artist) throw httpError(400, 'Add the name you want credited.');
    if (b.consent !== true) throw httpError(400, 'Confirm you made this or have permission to share it.');
    const eventId = typeof b.event === 'string' ? b.event : '';
    if (eventId && !content.events.some((e) => e.id === eventId)) throw httpError(400, 'Choose an event from the list.');
    if (submissions.length >= 200) throw httpError(503, 'The review queue is full. Please try again later.');
    const { buf, ext } = decodeImage(b.image);
    const id = rand(12);
    fs.writeFileSync(path.join(PENDING, id + '.' + ext), buf);
    submissions.push({ id, title, artist, event: eventId, ext, created: new Date().toISOString() });
    writeJSON(SUBS_FILE, submissions);
    hits.push(Date.now());
    return json(res, 201, { ok: true });
  }

  if (p.startsWith('/api/admin/')) {
    const s = requireAdmin(req);

    if (p === '/api/admin/content' && method === 'PUT') {
      const b = await readBody(req, 1024 * 1024);
      const allowed = permsOf(s.acc);
      if (!CONTENT_PERMISSIONS.some((x) => allowed.includes(x))) throw httpError(403, 'Your account can look but not save. Ask an owner or admin for editing rights.');
      if (b.rev !== content.rev) throw httpError(409, 'The site was changed somewhere else. Reload to get the latest version.');
      const next = cleanContent(b.content, content.rev + 1);
      /* Parts this account may not edit keep their current value, whatever the browser sent. */
      for (const perm of CONTENT_PERMISSIONS) if (!allowed.includes(perm)) for (const key of CONTENT_KEYS[perm]) (next as Record<string, unknown>)[key] = content[key];
      content = next;
      saveContent();
      pruneUploads();
      return json(res, 200, content);
    }

    if (p === '/api/admin/upload' && method === 'POST') {
      if (!CONTENT_PERMISSIONS.some((x) => can(s.acc, x))) throw httpError(403, 'Your account cannot upload pictures.');
      const b = await readBody(req, 9 * 1024 * 1024);
      const { buf, ext } = decodeImage(b.data);
      const base = (typeof b.name === 'string' ? safeBase(b.name) : '') || rand(12);
      let name = base + '.' + ext;
      for (let n = 2; fs.existsSync(path.join(UPLOADS, name)); n++) name = base.slice(0, 74) + '-' + n + '.' + ext;   // never overwrite an existing file
      fs.writeFileSync(path.join(UPLOADS, name), buf);
      return json(res, 201, { path: '/uploads/' + name });
    }

    if (p === '/api/admin/pending' && method === 'GET') return json(res, 200, { items: submissions });

    const m = /^\/api\/admin\/pending\/([a-f0-9]{24})(\/image|\/approve)?$/.exec(p);
    if (m) {
      if (!can(s.acc, 'gallery')) throw httpError(403, 'Your account cannot change the gallery.');
      const sub = submissions.find((x) => x.id === m[1]);
      if (!sub) throw httpError(404, 'That submission no longer exists.');
      const file = path.join(PENDING, sub.id + '.' + sub.ext);
      if (m[2] === '/image' && method === 'GET') return serveFile(res, file, { 'Cache-Control': 'no-store' }, MIME_BY_EXT[sub.ext]);
      if (m[2] === '/approve' && method === 'POST') {
        fs.renameSync(file, path.join(UPLOADS, sub.id + '.' + sub.ext));
        const ids = new Set(content.pieces.map((x) => x.id));
        content.pieces.unshift({
          id: uniqueId('p' + sub.id.slice(0, 8), ids, 'p'), title: sub.title, artist: sub.artist,
          event: content.events.some((e) => e.id === sub.event) ? sub.event : '', date: today(), likes: 0, highlight: false,
          image: '/uploads/' + sub.id + '.' + sub.ext
        });
        content.rev += 1;
        saveContent();
        submissions = submissions.filter((x) => x.id !== sub.id);
        writeJSON(SUBS_FILE, submissions);
        return json(res, 200, content);
      }
      if (!m[2] && method === 'DELETE') {
        try { fs.unlinkSync(file); } catch { /* already gone */ }
        submissions = submissions.filter((x) => x.id !== sub.id);
        writeJSON(SUBS_FILE, submissions);
        return json(res, 200, { ok: true });
      }
    }

    if (p === '/api/admin/password' && method === 'POST') {
      const b = await readBody(req, 4096);
      if (!checkPassword(s.acc, typeof b.current === 'string' ? b.current : '')) throw httpError(403, 'Your current password is not right.');
      if (typeof b.next !== 'string' || b.next.length < MIN_PASSWORD) throw httpError(400, 'Use at least ' + MIN_PASSWORD + ' characters for the new password.');
      Object.assign(s.acc, withPassword({}, b.next.slice(0, 200)));
      saveAccounts();
      endSessions(s.acc.id, s.id);
      return json(res, 200, { ok: true });
    }

    /* ---------- accounts (members of the admin) ---------- */
    if (p === '/api/admin/users' || p.startsWith('/api/admin/users/')) {
      if (!can(s.acc, 'accounts')) throw httpError(403, 'Your account cannot manage accounts.');
      const list = (): unknown => ({ users: accounts.map(toMember) });
      if (p === '/api/admin/users' && method === 'GET') return json(res, 200, list());

      if (p === '/api/admin/users' && method === 'POST') {
        const b = await readBody(req, 8192);
        const user = str(b.user, 60);
        if (!USERNAME_RE.test(user)) throw httpError(400, 'Usernames may use letters, numbers and . _ @ - only.');
        if (accounts.some((a) => a.user.toLowerCase() === user.toLowerCase())) throw httpError(409, 'That username is taken.');
        const role = roleOf(b.role);
        if (!canManageRole(s.acc.role, role)) throw httpError(403, 'You cannot create ' + role + ' accounts.');
        if (typeof b.password !== 'string' || b.password.length < MIN_PASSWORD) throw httpError(400, 'Use at least ' + MIN_PASSWORD + ' characters for the password.');
        const acc: Account = withPassword({
          id: newId(), user, name: str(b.name, 60), role, perms: role === 'editor' ? pickPerms(b.perms) : [],
          disabled: b.disabled === true, created: new Date().toISOString(), lastLogin: ''
        }, b.password.slice(0, 200));
        accounts.push(acc); saveAccounts();
        return json(res, 201, list());
      }

      const um = /^\/api\/admin\/users\/([A-Za-z0-9_-]{1,40})$/.exec(p);
      const target = um ? findAccount(um[1]!) : undefined;
      if (!um || !target) throw httpError(404, 'That account no longer exists.');
      const self = target.id === s.acc.id;
      /* Anyone who manages accounts may edit their own name, username and password; their role and on/off state are refused below. */
      if (!self && !canManageRole(s.acc.role, target.role)) throw httpError(403, 'You cannot change ' + target.role + ' accounts.');

      if (method === 'PATCH') {
        const b = await readBody(req, 8192);
        const next: Account = { ...target };
        if (b.user !== undefined) {
          const user = str(b.user, 60);
          if (!USERNAME_RE.test(user)) throw httpError(400, 'Usernames may use letters, numbers and . _ @ - only.');
          if (accounts.some((a) => a.id !== target.id && a.user.toLowerCase() === user.toLowerCase())) throw httpError(409, 'That username is taken.');
          next.user = user;
        }
        if (b.name !== undefined) next.name = str(b.name, 60);
        if (b.role !== undefined) {
          next.role = roleOf(b.role);
          if (self && next.role !== target.role) throw httpError(400, 'You cannot change your own role.');
          if (!canManageRole(s.acc.role, next.role)) throw httpError(403, 'You cannot give the ' + next.role + ' role.');
        }
        if (b.perms !== undefined || b.role !== undefined) next.perms = next.role === 'editor' ? pickPerms(b.perms !== undefined ? b.perms : target.perms) : [];
        if (b.disabled !== undefined) {
          if (self && b.disabled === true) throw httpError(400, 'You cannot turn off your own account.');
          next.disabled = b.disabled === true;
        }
        let reset = false;
        if (b.password !== undefined && b.password !== '') {
          if (typeof b.password !== 'string' || b.password.length < MIN_PASSWORD) throw httpError(400, 'Use at least ' + MIN_PASSWORD + ' characters for the password.');
          Object.assign(next, withPassword({}, b.password.slice(0, 200))); reset = true;
        }
        const after = accounts.map((a) => (a.id === target.id ? next : a));
        if (!activeOwners(after).length) throw httpError(400, 'Keep at least one active owner.');
        accounts = after; saveAccounts();
        if (next.disabled || reset) endSessions(target.id, self ? s.id : undefined);
        return json(res, 200, list());
      }

      if (method === 'DELETE') {
        if (self) throw httpError(400, 'You cannot delete your own account.');
        const after = accounts.filter((a) => a.id !== target.id);
        if (!activeOwners(after).length) throw httpError(400, 'Keep at least one active owner.');
        accounts = after; saveAccounts(); endSessions(target.id);
        return json(res, 200, list());
      }
      throw httpError(405, 'Method not allowed.');
    }

    throw httpError(404, 'Not found.');
  }

  if (p.startsWith('/api/')) throw httpError(404, 'Not found.');
  return serveStatic(req, res, p);
}

export const server = http.createServer(async (req, res) => {
  try { await handle(req, res); }
  catch (e) {
    if (res.headersSent) { res.end(); return; }
    if (isHttpError(e)) return json(res, e.status, { error: e.message });
    console.error(e);
    json(res, 500, { error: 'Something went wrong on the server.' });
  }
});

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    if (DEV_FRONTEND) {
      console.log(`API for the dev server running at http://${HOST}:${PORT} (pages opened here go to ${DEV_FRONTEND})`);
      console.log(hasAccounts() ? `Admin sign-in: ${DEV_FRONTEND}/admin` : 'No admin account yet. Run: npm run setup');
      return;
    }
    console.log(`Community MikoMask running at http://${HOST}:${PORT}`);
    console.log(hasAccounts() ? `Admin sign-in: http://${HOST}:${PORT}/admin` : 'No admin account yet. Run: npm run setup');
    if (!fs.existsSync(path.join(PUBLIC, 'index.html'))) console.log('The front end is not built yet, so only the API works. Run: npm install && npm run build');
  });
}

export { parseYouTube };
