'use strict';
/*
 * Community MikoMask server. No npm dependencies; needs Node 18 or newer.
 *
 *   node setup.js     create the admin account (once)
 *   node server.js    start the site on http://127.0.0.1:3000
 *
 * Environment: PORT, HOST, DATA_DIR, COOKIE_SECURE=1 (behind HTTPS), TRUST_PROXY=1 (behind a reverse proxy)
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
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
const SESSION_MS = 8 * 60 * 60 * 1000;
const MAX_IMAGE = 6 * 1024 * 1024;

for (const d of [DATA, UPLOADS, PENDING]) fs.mkdirSync(d, { recursive: true });

/* ---------- small helpers ---------- */
const rand = (n) => crypto.randomBytes(n).toString('hex');
const today = () => new Date().toISOString().slice(0, 10);

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return fallback; }
}
function writeJSON(file, obj, mode) {
  const tmp = file + '.' + rand(4) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), { mode: mode || 0o644 });
  fs.renameSync(tmp, file);
}
function httpError(status, message) { const e = new Error(message); e.status = status; return e; }

/* ---------- content model ---------- */
function defaultContent() {
  const d = (days, hour) => { const x = new Date(); x.setUTCDate(x.getUTCDate() + days); x.setUTCHours(hour, 0, 0, 0); return x.toISOString(); };
  const P = (id, title, artist, event, date, likes, highlight) => ({ id, title, artist, event, date, likes, image: '', highlight: !!highlight });
  return {
    rev: 1,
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
    ],
    alt: defaultAlt(),
    talent: defaultTalent()
  };
}

const IMG_PATH_RE = /^\/uploads\/[a-z0-9][a-z0-9_-]{0,79}\.(png|jpg|gif|webp)$/;   // random ids and admin-chosen names
const str = (v, max) => (typeof v === 'string' ? v.replace(/\u0000/g, '').trim().slice(0, max) : '');
const arr = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
const imgPath = (v) => (typeof v === 'string' && IMG_PATH_RE.test(v) ? v : '');
/** Only plain web links are kept. "example.com/x" becomes https://example.com/x; javascript: and other schemes are dropped. */
function cleanUrl(v) {
  let s = str(v, 500);
  if (!s) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s;
  try {
    const u = new URL(s);
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.includes('.') ? u.href : '';
  } catch (e) { return ''; }
}
const dateOnly = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v)) ? v : today());
const isoDate = (v) => { const d = new Date(v); return isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString(); };

function uniqueId(v, seen, prefix) {
  let id = typeof v === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : prefix + rand(5);
  while (seen.has(id)) id = prefix + rand(5);
  seen.add(id);
  return id;
}

/** The first version of the Alternative page stored fixed fields. They are only used to build the starting tabs and blocks. */
function legacyDefaultAlt() {
  const L = (arr) => arr.map((text, i) => ({ id: 'i' + i, text }));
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

/** A real calendar date as YYYY-MM-DD (the year only has to be a sensible number); anything else becomes ''. */
const cleanDate = (v) => {
  const m = typeof v === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(v) : null;
  if (!m) return '';
  const y = +m[1], mo = +m[2], d = +m[3], t = new Date(Date.UTC(y, mo - 1, d));
  return y >= 1900 && y <= 2100 && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? v : '';
};
const localDT = (v, fb) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) && !isNaN(Date.parse(v)) ? v : fb);
/** The Alternative page. Missing or broken fields fall back to the defaults so the page always renders. */
function cleanLegacyAlt(input, seen) {
  const d = legacyDefaultAlt();
  const a = input && typeof input === 'object' ? input : {};
  const t = (k, max) => (typeof a[k] === 'string' ? str(a[k], max) : d[k]);
  const list = (k, max, fn) => (Array.isArray(a[k]) ? arr(a[k], max).map((x) => fn(x || {})) : d[k].map((x) => fn(x)));
  return {
    brand: t('brand', 40) || d.brand, title: t('title', 80) || d.title, tagline: t('tagline', 160), lead: t('lead', 400), about: t('about', 600), aboutNote: t('aboutNote', 240),
    doors: localDT(a.doors, d.doors), start: localDT(a.start, d.start), end: localDT(a.end, d.end),
    tzOffset: typeof a.tzOffset === 'string' && /^[+-]\d{2}:\d{2}$/.test(a.tzOffset.trim()) ? a.tzOffset.trim() : d.tzOffset, tzLabel: t('tzLabel', 8),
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
const BLOCK_TYPES = ['hero', 'heading', 'text', 'image', 'gallery', 'table', 'list', 'cards', 'timeline', 'eventinfo', 'countdown', 'strip', 'ticket', 'steps', 'button', 'links'];
const WIDTHS = ['full', 'left', 'right'];
const pick = (v, allowed, fb) => (allowed.includes(v) ? v : fb);

function cleanBlock(b, seen, tabIds) {
  b = b && typeof b === 'object' ? b : {};
  if (!BLOCK_TYPES.includes(b.type)) return null;
  const out = { id: uniqueId(b.id, seen, 'b'), type: b.type, width: pick(b.width, WIDTHS, 'full') };
  const items = (k, max, fn) => arr(b[k], max).map((x) => fn(x && typeof x === 'object' ? x : {}));
  const link = () => { out.tab = typeof b.tab === 'string' && tabIds.has(b.tab) ? b.tab : ''; out.url = out.tab ? '' : cleanUrl(b.url); };
  switch (b.type) {
    case 'hero': out.title = str(b.title, 80); out.tagline = str(b.tagline, 160); out.lead = str(b.lead, 400); break;
    case 'heading': out.text = str(b.text, 80); out.sub = str(b.sub, 200); out.level = pick(b.level, ['big', 'small'], 'big'); break;
    case 'text': out.text = str(b.text, 2000); out.style = pick(b.style, ['plain', 'note'], 'plain'); break;
    case 'image': out.image = imgPath(b.image); out.caption = str(b.caption, 160); out.alt = str(b.alt, 120); break;
    case 'gallery': out.items = items('items', 24, (x) => ({ id: uniqueId(x.id, seen, 'x'), image: imgPath(x.image), caption: str(x.caption, 100) })); break;
    case 'table': {
      const cols = arr(b.cols, 6).map((c) => str(c, 60));
      out.cols = cols.length ? cols : [''];
      out.rows = arr(b.rows, 40).map((r) => out.cols.map((_, i) => str(Array.isArray(r) ? r[i] : '', 200)));
      out.caption = str(b.caption, 160); break;
    }
    case 'list': out.items = items('items', 30, (x) => ({ id: uniqueId(x.id, seen, 'x'), text: str(x.text, 200) })); out.style = pick(b.style, ['bullet', 'number', 'check'], 'bullet'); break;
    case 'cards': out.items = items('items', 20, (x) => ({ id: uniqueId(x.id, seen, 'x'), title: str(x.title, 80), text: str(x.text, 500), image: imgPath(x.image) })); out.bullets = b.bullets === true; break;
    case 'timeline': out.items = items('items', 30, (x) => ({ id: uniqueId(x.id, seen, 'x'), time: str(x.time, 30), title: str(x.title, 80), note: str(x.note, 160) })); break;
    case 'countdown': out.label = str(b.label, 40); break;
    case 'strip': out.label = str(b.label, 40); out.items = items('items', 20, (x) => ({ id: uniqueId(x.id, seen, 'x'), title: str(x.title, 60), by: str(x.by, 60), url: cleanUrl(x.url), image: imgPath(x.image) })); break;
    case 'ticket':
      out.label = str(b.label, 40); out.price = str(b.price, 20); out.ref = str(b.ref, 30); out.buttonLabel = str(b.buttonLabel, 40); out.note = str(b.note, 200); link();
      out.includes = items('includes', 12, (x) => ({ id: uniqueId(x.id, seen, 'x'), text: str(x.text, 80) })); break;
    case 'steps': out.items = items('items', 12, (x) => ({ id: uniqueId(x.id, seen, 'x'), date: str(x.date, 30), what: str(x.what, 100) })); break;
    case 'button': out.label = str(b.label, 60) || 'Button'; out.style = pick(b.style, ['primary', 'ghost', 'big'], 'primary'); out.note = str(b.note, 200); link(); break;
    case 'links': out.items = items('items', 12, (x) => ({ id: uniqueId(x.id, seen, 'x'), name: str(x.name, 40), url: cleanUrl(x.url) })); break;
    default: break;
  }
  return out;
}

function cleanTabs(rawTabs, seen) {
  let tabs = arr(rawTabs, 12).map((t) => {
    t = t && typeof t === 'object' ? t : {};
    const veil = Number(t.veil);
    return { id: uniqueId(t.id, seen, 't'), label: str(t.label, 30) || 'Tab', bg: imgPath(t.bg), bgY: Number.isFinite(Number(t.bgY)) ? Math.max(0, Math.min(100, Math.round(Number(t.bgY)))) : 50, veil: Number.isFinite(veil) ? Math.max(0, Math.min(95, Math.round(veil))) : 60, raw: arr(t.blocks, 40) };
  });
  if (!tabs.length) tabs = [{ id: uniqueId('home', seen, 't'), label: 'Home', raw: [], bg: '', bgY: 50, veil: 60 }];
  const ids = new Set(tabs.map((t) => t.id));
  return tabs.map((t) => ({ id: t.id, label: t.label, bg: t.bg, bgY: t.bgY, veil: t.veil, blocks: t.raw.map((b) => cleanBlock(b, seen, ids)).filter(Boolean) }));
}

/** Builds the starting tabs from the first version's fixed fields, so nothing already written is lost. */
function tabsFromLegacy(A) {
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
      Object.assign({ type: 'ticket', width: 'left', label: A.ticketLabel, price: A.price, ref: A.ref, buttonLabel: 'Register', includes: A.includes }, reg),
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
function cleanVenues(a, d) {
  const raw = Array.isArray(a.venues) ? a.venues : [{ name: typeof a.venue === 'string' ? a.venue : d.venue, mapUrl: typeof a.mapUrl === 'string' ? a.mapUrl : d.mapUrl }];
  const seen = new Set();
  return arr(raw, 6).map((v) => {
    v = v || {};
    const mapUrl = cleanUrl(v.mapUrl), name = str(v.name, 100) || (mapUrl ? 'Location' : '');
    return name ? { id: uniqueId(v.id, seen, 'v'), name, mapUrl } : null;
  }).filter(Boolean);
}
function altSettings(a, d) {
  const t = (k, max) => (typeof a[k] === 'string' ? str(a[k], max) : d[k]);
  const venues = cleanVenues(a, d);
  return {
    brand: t('brand', 40) || d.brand,
    doors: localDT(a.doors, d.doors), start: localDT(a.start, d.start), end: localDT(a.end, d.end),
    tzOffset: typeof a.tzOffset === 'string' && /^[+-]\d{2}:\d{2}$/.test(a.tzOffset.trim()) ? a.tzOffset.trim() : d.tzOffset, tzLabel: t('tzLabel', 8),
    venues, venue: venues[0] ? venues[0].name : '', mapUrl: venues[0] ? venues[0].mapUrl : '',   // venue and mapUrl mirror the first location
    footer: t('footer', 400)
  };
}

function defaultAlt() {
  const d = legacyDefaultAlt();
  return Object.assign(altSettings({}, d), { tabs: cleanTabs(tabsFromLegacy(d), new Set()) });
}

/** The Alternative page: a few page-wide settings plus any number of tabs, each made of blocks. */
function cleanAlt(input, seen) {
  const a = input && typeof input === 'object' ? input : {};
  const d = legacyDefaultAlt();
  if (Array.isArray(a.tabs)) return Object.assign(altSettings(a, d), { tabs: cleanTabs(a.tabs, seen) });
  const L = cleanLegacyAlt(a, new Set());                       // first-version data, or nothing at all
  return Object.assign(altSettings(L, d), { tabs: cleanTabs(tabsFromLegacy(L), seen) });
}

function altImages(alt) {
  const out = [];
  alt.tabs.forEach((t) => { if (t.bg) out.push(t.bg); });
  alt.tabs.forEach((t) => t.blocks.forEach((b) => {
    if (b.image) out.push(b.image);
    (b.items || []).forEach((x) => { if (x && x.image) out.push(x.image); });
  }));
  return out;
}

/* ---------- Talent page: people with a picture and a YouTube video or playlist ---------- */
const YT_ID = /^[A-Za-z0-9_-]{6,64}$/;
/** Accepts a watch, youtu.be, embed, shorts, live or playlist link. Anything with a list= becomes a playlist. Returns null for other sites. */
function parseYouTube(v) {
  const raw = str(v, 300);
  if (!raw) return null;
  let u;
  try { u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : 'https://' + raw); } catch (e) { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  let vid = '';
  if (host === 'youtu.be') vid = u.pathname.slice(1).split('/')[0];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') vid = u.searchParams.get('v') || '';
    else { const m = /^\/(?:embed|shorts|live|v)\/([^/?]+)/.exec(u.pathname); if (m) vid = m[1]; }
    if (!vid && u.pathname !== '/playlist' && u.pathname !== '/embed/videoseries') return null;
  } else return null;
  const list = u.searchParams.get('list') || '';
  if (YT_ID.test(list)) return { kind: 'playlist', id: list, url: 'https://www.youtube.com/playlist?list=' + list };
  if (YT_ID.test(vid)) return { kind: 'video', id: vid, url: 'https://www.youtube.com/watch?v=' + vid };
  return null;
}
function defaultTalent() {
  return {
    title: 'Talent', intro: 'Pick a name to watch their videos. Playlists have a Shuffle button and start on a random video each time the page loads.',
    items: [{ id: 'tl1', name: 'Talent name', generation: 'Add a generation', birthday: '', bio: 'Edit this card in the admin: change the name, add a picture and paste a YouTube video or playlist link.', image: '', youtube: '', kind: '', vid: '' }]
  };
}
function cleanTalent(input, seen) {
  const d = defaultTalent();
  const t = input && typeof input === 'object' ? input : {};
  const src = Array.isArray(t.items) ? t.items : (input === undefined || input === null ? d.items : []);
  return {
    title: str(t.title, 60) || d.title,
    intro: typeof t.intro === 'string' ? str(t.intro, 400) : d.intro,
    items: arr(src, 40).map((x) => {
      x = x && typeof x === 'object' ? x : {};
      const yt = parseYouTube(x.youtube);
      return { id: uniqueId(x.id, seen, 'tl'), name: str(x.name, 60) || 'Talent', generation: str(x.generation !== undefined ? x.generation : x.role, 60), birthday: cleanDate(x.birthday), bio: str(x.bio, 600), image: imgPath(x.image), youtube: yt ? yt.url : '', kind: yt ? yt.kind : '', vid: yt ? yt.id : '' };
    })
  };
}

/** Validates and normalises everything the admin sends. Unknown keys are dropped. */
function cleanContent(input, rev) {
  if (!input || typeof input !== 'object') throw httpError(400, 'Content is missing.');
  const s = input.site || {};
  const seen = new Set();
  const events = arr(input.events, 60).map((e) => {
    e = e || {};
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
      bgVeil: s.bgVeil === undefined ? 70 : Math.min(95, Math.max(0, parseInt(s.bgVeil, 10) || 0))
    },
    events,
    pieces: arr(input.pieces, 500).map((p) => {
      p = p || {};
      return {
        id: uniqueId(p.id, seen, 'p'),
        title: str(p.title, 80) || 'Untitled',
        artist: str(p.artist, 40),
        event: typeof p.event === 'string' && eventIds.has(p.event) ? p.event : '',
        date: dateOnly(p.date),
        likes: Math.min(10000000, Math.max(0, parseInt(p.likes, 10) || 0)),
        image: imgPath(p.image),
        highlight: p.highlight === true
      };
    }),
    links: arr(input.links, 12).map((l) => {
      l = l || {};
      return { id: uniqueId(l.id, seen, 'l'), title: str(l.title, 60) || 'Link', desc: str(l.desc, 200), value: str(l.value, 120) };
    }),
    rules: arr(input.rules, 12).map((r) => {
      r = r || {};
      return { id: uniqueId(r.id, seen, 'r'), title: str(r.title, 60) || 'Rule', text: str(r.text, 240) };
    }),
    faq: arr(input.faq, 30).map((f) => {
      f = f || {};
      return { id: uniqueId(f.id, seen, 'f'), q: str(f.q, 160) || 'Question', a: str(f.a, 800) };
    }),
    alt: cleanAlt(input.alt, seen),
    talent: cleanTalent(input.talent, seen)
  };
}

let content = readJSON(CONTENT_FILE, null);
if (!content) { content = defaultContent(); writeJSON(CONTENT_FILE, content); }
else {
  // Older versions used category tags. Re-saving through cleanContent upgrades the file to the event-based shape.
  const upgraded = cleanContent(content, Number(content.rev) || 1);
  if (JSON.stringify(upgraded) !== JSON.stringify(content)) { content = upgraded; writeJSON(CONTENT_FILE, content); }
}
let submissions = readJSON(SUBS_FILE, []);

/* ---------- images ---------- */
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };
const MIME_BY_EXT = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

function sniff(buf) {
  if (buf.length > 12 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 6 && buf.slice(0, 4).toString('latin1') === 'GIF8') return 'image/gif';
  if (buf.length > 12 && buf.slice(0, 4).toString('latin1') === 'RIFF' && buf.slice(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}
/** Accepts a data URL, checks size and the real file signature, returns {buf, ext}. */
function decodeImage(dataUrl) {
  const m = typeof dataUrl === 'string' && /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) throw httpError(400, 'Send a PNG, JPG, GIF or WebP image.');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > MAX_IMAGE) throw httpError(413, 'That image is over 6 MB.');
  const real = sniff(buf);
  if (!real || real !== m[1]) throw httpError(400, 'That file is not a valid image of the type it claims.');
  return { buf, ext: EXT[real] };
}

/** A file name the admin typed, reduced to lowercase letters, digits, - and _ (no path tricks, no extension). */
function safeBase(v) {
  return String(v).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\.(png|jpe?g|gif|webp)$/i, '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^[-_]+|[-_]+$/g, '').slice(0, 70);
}

function pruneUploads() {
  const used = new Set(content.pieces.map((p) => p.image).concat([content.site.heroImage, content.site.bgMain, content.site.bgCalendar, content.site.bgCommunity], altImages(content.alt), content.talent.items.map((x) => x.image)).filter(Boolean).map((p) => path.basename(p)));
  for (const name of fs.readdirSync(UPLOADS)) {
    if (used.has(name)) continue;
    const f = path.join(UPLOADS, name);
    try { if (Date.now() - fs.statSync(f).mtimeMs > 10 * 60 * 1000) fs.unlinkSync(f); } catch (e) { /* ignore */ }
  }
}

/* ---------- admin account, sessions, rate limits ---------- */
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
function getAdmin() { return readJSON(ADMIN_FILE, null); }
function checkPassword(admin, user, pw) {
  const salt = admin ? admin.salt : 'x'.repeat(32);
  const got = hashPw(String(pw), salt);                       // always hash, so timing does not reveal valid usernames
  const want = admin ? Buffer.from(admin.hash, 'hex') : Buffer.alloc(64);
  return !!admin && crypto.timingSafeEqual(got, want) && user === admin.user;
}

const sessions = new Map();
function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function getSession(req) {
  const id = parseCookies(req).sa_session;
  const s = id && sessions.get(id);
  if (!s) return null;
  if (s.exp < Date.now()) { sessions.delete(id); return null; }
  return { id, ...s };
}
const cookieAttrs = () => 'Path=/; HttpOnly; SameSite=Strict' + (COOKIE_SECURE ? '; Secure' : '');

const failures = new Map();
function recent(map, key, windowMs) {
  const now = Date.now();
  const list = (map.get(key) || []).filter((t) => now - t < windowMs);
  map.set(key, list);
  return list;
}
function clientIp(req) {
  if (TRUST_PROXY && req.headers['x-forwarded-for']) return String(req.headers['x-forwarded-for']).split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of sessions) if (v.exp < now) sessions.delete(k);
  for (const m of [failures, submitHits]) for (const [k, v] of m) if (!v.some((t) => now - t < 3600e3)) m.delete(k);
}, 10 * 60 * 1000).unref();
const submitHits = new Map();

/* ---------- http plumbing ---------- */
const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin'
};
/** The Talent page embeds YouTube players. Only that page gets the extra allowances. */
const TALENT_CSP = "default-src 'self'; img-src 'self' data:; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self' https://www.youtube.com; connect-src 'self'; frame-src https://www.youtube-nocookie.com https://www.youtube.com; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
function send(res, status, body, headers) {
  res.writeHead(status, Object.assign({}, SECURITY_HEADERS, headers));
  res.end(body);
}
function json(res, status, obj, headers) {
  send(res, status, JSON.stringify(obj), Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }, headers));
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(httpError(413, 'That request is too large.')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch (e) { reject(httpError(400, 'The request was not valid JSON.')); }
    });
    req.on('error', reject);
  });
}
function requireAdmin(req) {
  const s = getSession(req);
  if (!s) throw httpError(401, 'Please sign in.');
  if (req.method !== 'GET') {
    const origin = req.headers.origin;
    if (origin) { let host = ''; try { host = new URL(origin).host; } catch (e) { /* bad origin */ } if (host !== req.headers.host) throw httpError(403, 'Blocked cross-site request.'); }
    const token = String(req.headers['x-csrf-token'] || '');
    const a = Buffer.from(token), b = Buffer.from(s.csrf);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw httpError(403, 'Security token missing. Reload the page and try again.');
  }
  s.exp = Math.min(s.exp, Date.now() + SESSION_MS);
  return s;
}
function checkOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return;
  let host = ''; try { host = new URL(origin).host; } catch (e) { /* bad origin */ }
  if (host !== req.headers.host) throw httpError(403, 'Blocked cross-site request.');
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.gif': 'image/gif', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8' };
function serveFile(res, file, headers, mime) {
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain; charset=utf-8' });
    send(res, 200, buf, Object.assign({ 'Content-Type': mime }, headers));
  });
}
const PAGES = new Set(['/', '/upcoming', '/talent', '/alternative']);
function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw httpError(405, 'Method not allowed.');
  if (pathname === '/admin' || pathname === '/admin/') pathname = '/admin.html';
  /* The public pages are one React app (public/build/app.js). Every page address gets the same small shell. */
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const LEGACY = { '/index.html': '/', '/upcoming.html': '/upcoming', '/talent.html': '/talent', '/alternative.html': '/alternative' };
  if (LEGACY[clean]) { res.writeHead(301, { Location: LEGACY[clean] }); return res.end(); }
  const isApp = PAGES.has(clean);
  if (isApp) pathname = '/app.html';
  let m;
  if ((m = /^\/uploads\/([a-z0-9][a-z0-9_-]{0,79}\.(png|jpg|gif|webp))$/.exec(pathname))) {
    return serveFile(res, path.join(UPLOADS, m[1]), { 'Cache-Control': 'public, max-age=31536000, immutable' }, MIME_BY_EXT[m[2]]);
  }
  let rel;
  try { rel = decodeURIComponent(pathname); } catch (e) { throw httpError(400, 'Bad path.'); }
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) throw httpError(403, 'Forbidden.');
  const headers = { 'Cache-Control': 'no-cache' };
  if (rel === '/admin.html') headers['X-Robots-Tag'] = 'noindex';
  if (isApp && clean === '/talent') { headers['Content-Security-Policy'] = TALENT_CSP; headers['Referrer-Policy'] = 'strict-origin-when-cross-origin'; }
  serveFile(res, file, headers, MIME[path.extname(file)] || 'application/octet-stream');
}

/* ---------- routes ---------- */
async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  const method = req.method;

  if (p === '/api/content' && method === 'GET') return json(res, 200, content);

  if (p === '/api/me' && method === 'GET') {
    const s = getSession(req);
    return json(res, 200, s ? { authed: true, user: s.user, csrf: s.csrf } : { authed: false, setup: !!getAdmin() });
  }

  if (p === '/api/login' && method === 'POST') {
    checkOrigin(req);
    const ip = clientIp(req);
    if (recent(failures, ip, 15 * 60 * 1000).length >= 5) throw httpError(429, 'Too many attempts. Try again in 15 minutes.');
    const body = await readBody(req, 4096);
    const admin = getAdmin();
    if (!admin) throw httpError(503, 'No admin account yet. Run "node setup.js" on the server.');
    if (!checkPassword(admin, str(body.user, 60), typeof body.password === 'string' ? body.password.slice(0, 200) : '')) {
      failures.get(ip).push(Date.now());
      throw httpError(401, 'Wrong username or password.');
    }
    failures.delete(ip);
    const id = rand(32), csrf = rand(24);
    sessions.set(id, { user: admin.user, csrf, exp: Date.now() + SESSION_MS });
    return json(res, 200, { user: admin.user, csrf }, { 'Set-Cookie': `sa_session=${id}; Max-Age=${SESSION_MS / 1000}; ${cookieAttrs()}` });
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
    if (recent(submitHits, ip, 3600e3).length >= 5) throw httpError(429, 'You have sent several pieces already. Try again in an hour.');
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
    submitHits.get(ip) ? submitHits.get(ip).push(Date.now()) : submitHits.set(ip, [Date.now()]);
    return json(res, 201, { ok: true });
  }

  if (p.startsWith('/api/admin/')) {
    const s = requireAdmin(req);

    if (p === '/api/admin/content' && method === 'PUT') {
      const b = await readBody(req, 1024 * 1024);
      if (b.rev !== content.rev) throw httpError(409, 'The site was changed somewhere else. Reload to get the latest version.');
      content = cleanContent(b.content, content.rev + 1);
      writeJSON(CONTENT_FILE, content);
      pruneUploads();
      return json(res, 200, content);
    }

    if (p === '/api/admin/upload' && method === 'POST') {
      const b = await readBody(req, 9 * 1024 * 1024);
      const { buf, ext } = decodeImage(b.data);
      let base = typeof b.name === 'string' ? safeBase(b.name) : '';
      if (!base) base = rand(12);
      let name = base + '.' + ext;
      for (let n = 2; fs.existsSync(path.join(UPLOADS, name)); n++) name = base.slice(0, 74) + '-' + n + '.' + ext;   // never overwrite an existing file
      fs.writeFileSync(path.join(UPLOADS, name), buf);
      return json(res, 201, { path: '/uploads/' + name });
    }

    if (p === '/api/admin/pending' && method === 'GET') return json(res, 200, { items: submissions });

    let m = /^\/api\/admin\/pending\/([a-f0-9]{24})(\/image|\/approve)?$/.exec(p);
    if (m) {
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
        writeJSON(CONTENT_FILE, content);
        submissions = submissions.filter((x) => x.id !== sub.id);
        writeJSON(SUBS_FILE, submissions);
        return json(res, 200, content);
      }
      if (!m[2] && method === 'DELETE') {
        try { fs.unlinkSync(file); } catch (e) { /* already gone */ }
        submissions = submissions.filter((x) => x.id !== sub.id);
        writeJSON(SUBS_FILE, submissions);
        return json(res, 200, { ok: true });
      }
    }

    if (p === '/api/admin/password' && method === 'POST') {
      const b = await readBody(req, 4096);
      const admin = getAdmin();
      if (!checkPassword(admin, admin.user, typeof b.current === 'string' ? b.current : '')) throw httpError(403, 'Your current password is not right.');
      if (typeof b.next !== 'string' || b.next.length < 10) throw httpError(400, 'Use at least 10 characters for the new password.');
      const salt = rand(16);
      writeJSON(ADMIN_FILE, { user: admin.user, salt, hash: hashPw(b.next, salt).toString('hex') }, 0o600);
      for (const [id] of sessions) if (id !== s.id) sessions.delete(id);
      return json(res, 200, { ok: true });
    }

    throw httpError(404, 'Not found.');
  }

  if (p.startsWith('/api/')) throw httpError(404, 'Not found.');
  return serveStatic(req, res, p);
}

const server = http.createServer(async (req, res) => {
  try { await handle(req, res); }
  catch (e) {
    if (res.headersSent) return res.end();
    if (e.status) return json(res, e.status, { error: e.message });
    console.error(e);
    json(res, 500, { error: 'Something went wrong on the server.' });
  }
});

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log(`Community MikoMask running at http://${HOST}:${PORT}`);
    console.log(getAdmin() ? `Admin sign-in: http://${HOST}:${PORT}/admin` : 'No admin account yet. Run: node setup.js');
  });
}
module.exports = { cleanDate, safeBase, server, cleanContent, sniff, cleanUrl, parseYouTube };
