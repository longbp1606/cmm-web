import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Content, Piece, SiteEvent, TalentItem } from '../../shared/content';
import { Link, isUpcoming, makeArt, navigate, relative, scrollToHash } from '../lib';
import { Header, Footer } from '../shared';

type Caption = { title: string; date: string };
type Birthday = TalentItem & { /** which birthday it is that year; 0 in the birth year */ n: number };
type DayPick = { key: string; evs: SiteEvent[]; bd?: Birthday[] };
type SortMode = 'new' | 'az' | 'random';
/** Gallery filter: 'All', an event id, or '__none' for photos without an event. */
type EventFilter = string;

function imgOf(it: Piece): string { return it.image || makeArt(it.id, ''); }
function two(n: number): string { return String(n).padStart(2, '0'); }
function dayKey(d: Date): string { return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()); }
const byStartAsc = (a: SiteEvent, b: SiteEvent) => new Date(a.start).getTime() - new Date(b.start).getTime();
const reduceMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;
const timeOf = (d: Date) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

function EventLink({ e }: { e: SiteEvent }) {
  return e.link
    ? <a className="up-link" href={e.link} target="_blank" rel="noopener noreferrer" title="Opens in a new tab">{e.title} <span aria-hidden="true">↗</span></a>
    : <>{e.title}</>;
}

/** A part of the page with an optional background picture (set in the admin). The picture stays put while the page scrolls. */
function Zone({ img, veil, children }: { img: string; veil: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    if (img) el.style.setProperty('--bg-img', 'url("' + img + '")'); else el.style.removeProperty('--bg-img');
    el.style.setProperty('--veil', veil + '%');
  }, [img, veil]);
  return <div ref={ref} className={'bg-zone' + (img ? ' has-img' : '')}>{children}</div>;
}

/* ---------- lightbox ---------- */
type LightboxProps = { list: Piece[]; index: number; caption: (it: Piece) => Caption; onClose: () => void; onStep: (d: number) => void };
function Lightbox({ list, index, caption, onClose, onStep }: LightboxProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { closeRef.current?.focus(); }, []);
  useEffect(() => {
    function key(e: KeyboardEvent) { if (e.key === 'Escape') onClose(); else if (e.key === 'ArrowLeft') onStep(-1); else if (e.key === 'ArrowRight') onStep(1); }
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); };
  }, [onClose, onStep]);
  const it = list[index]; if (!it) return null;
  const cap = caption(it);
  return (
    <div className="lb" role="dialog" aria-modal="true" aria-label="Artwork viewer" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <button className="close" ref={closeRef} type="button" aria-label="Close viewer" onClick={onClose}>✕</button>
      <button className="nb prev" type="button" aria-label="Previous piece" onClick={() => { onStep(-1); }}>‹</button>
      <button className="nb next" type="button" aria-label="Next piece" onClick={() => { onStep(1); }}>›</button>
      <div className="lb-in">
        <img src={imgOf(it)} alt={cap.title} />
        <div className="lb-meta"><div><h3>{cap.title}</h3><span>{cap.date}</span></div></div>
      </div>
    </div>
  );
}

/* ---------- the featured picture: a random slideshow of gallery photos, a new one every 10 seconds ---------- */
function shuffled<T>(a: T[]): T[] {
  a = a.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; }
  return a;
}
function HeroSlides({ pictures, fallback }: { pictures: string[]; fallback: string }) {
  const [order] = useState(() => shuffled(pictures.length ? pictures : [fallback]));
  const [i, setI] = useState(0);
  const [shown, setShown] = useState(0);                 // the picture that is faded in; it trails `i` by one frame so the new one can fade
  useEffect(() => {
    if (order.length < 2) return;
    const id = setInterval(() => { setI((n) => (n + 1) % order.length); }, 10000);
    return () => { clearInterval(id); };
  }, [order]);
  useEffect(() => { const f = requestAnimationFrame(() => { requestAnimationFrame(() => { setShown(i); }); }); return () => { cancelAnimationFrame(f); }; }, [i]);
  useEffect(() => { const nxt = new Image(); nxt.src = order[(i + 1) % order.length]!; }, [i, order]);   // load the next one ahead of time
  return (
    <div className="hero-art">
      <div className="hero-slides" aria-live="off">
        {order.map((src, k) => {
          if (k !== i && k !== shown) return null;   // only the incoming and the outgoing picture exist, so it cross-fades without loading everything
          return <img key={src + k} className={k === shown ? 'on' : ''} src={src} alt={k === shown ? 'Featured photo' : ''} aria-hidden={k === shown ? undefined : 'true'} />;
        })}
      </div>
      <span className="tag">Featured</span>
    </div>
  );
}

/* ---------- the two cards beside the calendar ---------- */
type SideEventProps = { kind: 'past' | 'next'; e: SiteEvent | null; hasPhotos: (e: SiteEvent) => boolean; onJump: (id: string) => void };
function SideEvent({ kind, e, hasPhotos, onJump }: SideEventProps) {
  const past = kind === 'past';
  let body: ReactNode;
  if (!e) body = <p className="muted">{past ? 'No past events yet.' : 'Nothing is scheduled yet. Check back soon.'}</p>;
  else {
    const d = new Date(e.start);
    body = (
      <>
        <h3><EventLink e={e} /></h3>
        <p className="when">{d.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }) + ' · ' + timeOf(d) + (e.place ? ' · ' + e.place : '')}</p>
        {e.desc && <p>{e.desc}</p>}
        {past
          ? (hasPhotos(e) ? <button className="btn sm" type="button" onClick={() => { onJump(e.id); }}>See photos</button> : <span className="muted">No photos yet</span>)
          : <><span className="rel">{relative(d)}</span><Link className="btn sm" to={'/upcoming#ev-' + e.id}>See details</Link></>}
      </>
    );
  }
  return (
    <aside className={'cal-side ' + kind} aria-label={past ? 'Most recent event' : 'Next event'}>
      <p className="eyebrow">{past ? 'Most recent event' : 'Next event'}</p>
      {body}
    </aside>
  );
}

/* ---------- month calendar: days with events are marked, a day with photos opens that event in the gallery ---------- */
function ordinal(n: number): string { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]!); }
/** "Sui-chan's 10th birthday": the years since the year picked in the admin. In the year itself it is just "birthday". */
function bdayTitle(t: Birthday): string { return t.name + "'s " + (t.n > 0 ? ordinal(t.n) + ' ' : '') + 'birthday'; }

/** Birthdays repeat every year. A 29 February birthday is shown on 28 February in years that have no 29th. */
function birthdayMap(people: TalentItem[], year: number): Record<string, Birthday[]> {
  const m: Record<string, Birthday[]> = {}, leap = new Date(year, 1, 29).getMonth() === 1;
  people.forEach((t) => {
    const p = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t.birthday || ''); if (!p) return;
    const born = +p[1]!, mo = p[2]!; let d = p[3]!;
    if (mo === '02' && d === '29' && !leap) d = '28';
    if (year < born) return;                                        // not born yet in that year
    const k = year + '-' + mo + '-' + d;
    (m[k] = m[k] || []).push({ ...t, n: year - born });
  });
  return m;
}

/** Details shown when pointing at (or tabbing to) a day that has events. Birthdays are not part of it. */
function DayTip({ id, evs, col }: { id: string; evs: SiteEvent[]; col: number }) {
  const side = col <= 1 ? ' left' : col >= 5 ? ' right' : '';
  return (
    <span className={'day-tip' + side} role="tooltip" id={id}>
      {evs.map((e) => {
        const d = new Date(e.start), coming = isUpcoming(e);
        return (
          <span className="tip-ev" key={e.id}>
            <b>{e.title}</b>
            <span className="tip-when">{d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) + ' · ' + timeOf(d) + (e.place ? ' · ' + e.place : '')}</span>
            {e.desc && <span className="tip-desc">{e.desc}</span>}
            <span className="tip-status">{coming ? 'Upcoming · ' + relative(d) : 'Past event'}</span>
          </span>
        );
      })}
    </span>
  );
}

type CalendarProps = { C: Content; hasPhotos: (e: SiteEvent) => boolean; onJump: (id: string) => void };
function Calendar({ C, hasPhotos, onJump }: CalendarProps) {
  const now = new Date();
  const [cal, setCal] = useState({ year: now.getFullYear(), month: now.getMonth() });
  const [sel, setSel] = useState<DayPick | null>(null);
  const byDay = useMemo(() => {
    const m: Record<string, SiteEvent[]> = {};
    C.events.forEach((e) => { const k = dayKey(new Date(e.start)); (m[k] = m[k] || []).push(e); });
    return m;
  }, [C]);
  const bdays = useMemo(() => birthdayMap(C.talent?.items || [], cal.year), [C, cal.year]);
  const todayKey = dayKey(new Date()), m = cal.month;
  const first = new Date(cal.year, m, 1), lead = (first.getDay() + 6) % 7, days = new Date(cal.year, m + 1, 0).getDate();
  const dow: string[] = []; for (let i = 0; i < 7; i++) dow.push(new Date(2024, 0, 1 + i).toLocaleDateString(undefined, { weekday: 'short' }));   // 1 Jan 2024 is a Monday
  function go(delta: number) {
    let mo = cal.month + delta, y = cal.year;
    if (mo < 0) { mo = 11; y--; } else if (mo > 11) { mo = 0; y++; }
    setCal({ year: y, month: mo }); setSel(null);
  }
  function pick(key: string) {
    const evs = byDay[key] || [], withPhotos = evs.filter(hasPhotos), coming = evs.filter(isUpcoming);
    const bd = bdays[key];
    if (bd) { setSel({ key, evs, bd }); return; }                                     // a birthday always opens the day details
    if (coming[0]) { navigate('/upcoming#ev-' + coming[0].id); return; }              // a coming event opens the Upcoming page
    if (evs.length === 1 && withPhotos[0]) onJump(withPhotos[0].id); else setSel({ key, evs });
  }
  const cells: ReactNode[] = [];
  for (let b = 0; b < lead; b++) cells.push(<span key={'b' + b} className="day blank"></span>);
  for (let n = 1; n <= days; n++) {
    const k = cal.year + '-' + two(m + 1) + '-' + two(n), bd = bdays[k], cls = 'day' + (k === todayKey ? ' today' : '');
    if (byDay[k] || bd) {
      const evs = byDay[k] || [];
      const photos = evs.some(hasPhotos), coming = evs.some(isUpcoming);
      const label = new Date(cal.year, m, n).toLocaleDateString(undefined, { dateStyle: 'long' }) + ': ' + evs.map((e) => e.title).concat((bd || []).map(bdayTitle)).join(', ') + (bd ? '. Show details.' : coming ? '. Opens the Upcoming page.' : photos ? '. See photos.' : '. No photos yet.');
      cells.push(<button key={k} type="button" className={cls + ' has-event' + (photos ? ' has-photos' : '') + (bd ? ' has-birthday' : '')} aria-label={label} aria-describedby={evs.length ? 'tip-' + k : undefined} onClick={() => { pick(k); }}>{n}{evs.length > 0 && <DayTip id={'tip-' + k} evs={evs} col={(lead + n - 1) % 7} />}</button>);
    } else cells.push(<span key={k} className={cls}>{n}</span>);
  }
  return (
    <div className="yearcal" aria-labelledby="cal-h">
      <div className="cal-head">
        <h3 id="cal-h">Calendar</h3>
        <div className="cal-nav">
          <button className="btn sm" type="button" aria-label="Previous month" onClick={() => { go(-1); }}>‹</button>
          <strong aria-live="polite">{first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</strong>
          <button className="btn sm" type="button" aria-label="Next month" onClick={() => { go(1); }}>›</button>
          <button className="btn sm" type="button" onClick={() => { const t = new Date(); setCal({ year: t.getFullYear(), month: t.getMonth() }); setSel(null); }}>Today</button>
        </div>
      </div>
      <p className="cal-legend"><span className="key photos"></span> Event <span className="key birthday"></span> Birthday</p>
      <div className="months">
        <div className="month">
          <div className="dow">{dow.map((x) => <span key={x}>{x}</span>)}</div>
          <div className="days">{cells}</div>
        </div>
      </div>
      {sel && (
        <div className="event-info cal-day">
          <h3>{new Date(sel.key + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</h3>
          {(sel.bd || []).map((t) => (
            <div className="cal-ev birthday" key={t.id}>
              <div><strong>{bdayTitle(t)}</strong>{t.generation && <p>{t.generation}</p>}</div>
              <Link className="btn sm" to={'/talent#' + t.id}>See profile</Link>
            </div>
          ))}
          {sel.evs.map((e) => (
            <div className="cal-ev" key={e.id}>
              <div><strong><EventLink e={e} /></strong><p>{timeOf(new Date(e.start)) + (e.place ? ' · ' + e.place : '')}</p></div>
              {isUpcoming(e) ? <Link className="btn sm" to={'/upcoming#ev-' + e.id}>See details</Link> : hasPhotos(e) ? <button className="btn sm" type="button" onClick={() => { onJump(e.id); }}>See photos</button> : <span className="muted">No photos yet</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Home({ C }: { C: Content }) {
  const s = C.site, veil = s.bgVeil == null ? 70 : s.bgVeil;
  const EV = useMemo(() => { const m: Record<string, SiteEvent> = {}; C.events.forEach((e) => { m[e.id] = e; }); return m; }, [C]);
  function evKey(it: Piece): string { return it.event && EV[it.event] ? it.event : '__none'; }
  /** A photo is captioned with its event's title and date. Photos without an event use "Other photos" and their own date. */
  function caption(it: Piece): Caption {
    const e = EV[it.event], d = e ? new Date(e.start) : new Date(it.date + 'T00:00:00');
    return { title: e ? e.title : 'Other photos', date: isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) };
  }
  function hasPhotos(ev: SiteEvent): boolean { return C.pieces.some((p) => p.event === ev.id); }

  const heroFallback = s.heroImage || makeArt('hero', '');
  const about = String(s.lead || '').split(/\n\s*\n/).map((para) => para.trim()).filter(Boolean);   // the intro text, one entry per paragraph

  const [eventSel, setEvent] = useState<EventFilter>('All');
  const [sort, setSort] = useState<SortMode>('new');
  const [pgState, setPg] = useState({ key: '', n: 1 });   // gallery page; it goes back to 1 whenever the event or the sort changes
  const rank = useRef<Record<string, number>>({});
  const [lb, setLb] = useState<{ list: Piece[]; i: number } | null>(null);
  const lastFocus = useRef<Element | null>(null);
  const galleryRef = useRef<HTMLElement>(null);

  useEffect(() => { document.title = s.name; }, [s.name]);
  useEffect(() => { if (location.hash) scrollToHash(location.hash); }, []);

  /* event filter buttons: only events that have pictures */
  const counts: Record<string, number> = {}; C.pieces.forEach((p) => { const k = evKey(p); counts[k] = (counts[k] || 0) + 1; });
  const evs = C.events.filter((e) => counts[e.id]).sort((a, b) => byStartAsc(b, a));
  const chips: [EventFilter, string][] = [['All', 'All events'], ...evs.map((e): [string, string] => [e.id, e.title])];
  if (counts.__none) chips.push(['__none', 'Other photos']);
  const event = chips.some((x) => x[0] === eventSel) ? eventSel : 'All';

  const view = useMemo(() => {
    const list = C.pieces.filter((it) => event === 'All' || evKey(it) === event);
    const r = (it: Piece): number => { if (rank.current[it.id] == null) rank.current[it.id] = Math.random(); return rank.current[it.id]!; };
    if (sort === 'az') list.sort((a, b) => caption(a).title.localeCompare(caption(b).title) || b.date.localeCompare(a.date));
    else if (sort === 'random') list.sort((a, b) => r(a) - r(b));
    else list.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    return list;
  }, [C, event, sort, EV]);

  const openLb = (list: Piece[], i: number) => { lastFocus.current = document.activeElement; setLb({ list, i }); };
  const closeLb = () => { setLb(null); if (lastFocus.current instanceof HTMLElement) lastFocus.current.focus(); };
  const stepLb = (d: number) => { setLb((v) => (!v || !v.list.length ? v : { list: v.list, i: (v.i + d + v.list.length) % v.list.length })); };

  function toGallery() { galleryRef.current?.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth' }); }
  function jumpToEvent(id: string) { setEvent(id); toGallery(); }
  const byStart = C.events.slice().sort(byStartAsc);
  const nextUp = byStart.filter(isUpcoming)[0] || null;
  const lastPast = byStart.filter((e) => !isUpcoming(e)).pop() || null;
  const PER_PAGE = 15, pages = Math.max(1, Math.ceil(view.length / PER_PAGE));
  const pkey = event + '|' + sort, pageNo = Math.min(pgState.key === pkey ? pgState.n : 1, pages), first = (pageNo - 1) * PER_PAGE;
  function goPage(n: number) { setPg({ key: pkey, n }); toGallery(); }
  const pageNums: number[] = []; for (let pn = 1; pn <= pages; pn++) if (pn === 1 || pn === pages || Math.abs(pn - pageNo) <= 1) pageNums.push(pn);
  const cur = EV[event];
  const count = (pages > 1 ? 'Showing ' + (first + 1) + '–' + Math.min(first + PER_PAGE, view.length) + ' of ' : '') + view.length + (view.length === 1 ? ' piece' : ' pieces') + (cur ? ' from ' + cur.title : (event === '__none' ? ' with no event' : ''));

  return (
    <>
      <Header name={s.name} />
      <Zone img={s.bgMain} veil={veil}>
      <main className="wrap" id="top">
        <div className="hero">
          <div>
            <p className="eyebrow">{s.eyebrow}</p>
            <h1>{s.headline}</h1>
            <div className="cta"><a className="btn primary" href="#gallery">Browse the gallery</a></div>
          </div>
          <HeroSlides pictures={C.pieces.filter((p) => p.image).map(imgOf)} fallback={heroFallback} />
        </div>

        {about.length > 0 && (
          <section className="about sec-first" aria-labelledby="a-h">
            <p className="eyebrow">About</p>
            <h2 id="a-h">About {s.name}</h2>
            {about.map((para, k) => <p className="lead" key={k}>{para}</p>)}
          </section>
        )}

        <section id="gallery" className={about.length > 0 ? undefined : 'sec-first'} aria-labelledby="g-h" ref={galleryRef}>
          <div className="sec-head"><div><p className="eyebrow">Gallery</p><h2 id="g-h">Fan creations</h2><p>Pick an event to see only its pictures. Every piece credits its maker.</p></div></div>
          <div className="tools">
            <div className="chips" role="group" aria-label="Filter by event">
              {chips.map((x) => <button key={x[0]} type="button" className="chip" aria-pressed={x[0] === event} onClick={() => { setEvent(x[0]); }}>{x[1]}</button>)}
            </div>
            <select className="field" id="sort" aria-label="Sort gallery" value={sort} onChange={(e) => { const v = e.target.value as SortMode; if (v === 'random') rank.current = {}; setSort(v); }}>
              <option value="new">Newest first</option>
              <option value="az">Event A–Z</option>
              <option value="random">Shuffle</option>
            </select>
          </div>
          {cur && (
            <div className="event-info">
              <h3>{cur.title}</h3>
              <p>{new Date(cur.start).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) + (cur.place ? ' · ' + cur.place : '')}</p>
              {cur.desc && <p>{cur.desc}</p>}
            </div>
          )}
          <p className="count" aria-live="polite">{count}</p>
          <div className="masonry">
            {view.slice(first, first + PER_PAGE).map((it, j) => {
              const cp = caption(it), i = first + j;
              return (
                <figure className="piece" key={it.id}>
                  <button className="open" type="button" aria-label={'Open ' + cp.title} onClick={() => { openLb(view, i); }}>
                    <img src={imgOf(it)} alt={cp.title} loading="lazy" />
                  </button>
                  <figcaption><div className="grow-min"><div className="t">{cp.title}</div><div className="a">{cp.date}</div></div></figcaption>
                </figure>
              );
            })}
          </div>
          {pages > 1 && (
            <nav className="pager" aria-label="Gallery pages">
              <button className="btn sm" type="button" disabled={pageNo === 1} onClick={() => { goPage(pageNo - 1); }}>‹ Previous</button>
              {pageNums.map((n, k) => (
                <span key={n} className="pager-n">
                  {k > 0 && n - pageNums[k - 1]! > 1 && <span className="pager-gap" aria-hidden="true">…</span>}
                  <button className="chip" type="button" aria-label={'Page ' + n} aria-current={n === pageNo ? 'page' : undefined} aria-pressed={n === pageNo} onClick={() => { goPage(n); }}>{n}</button>
                </span>
              ))}
              <button className="btn sm" type="button" disabled={pageNo === pages} onClick={() => { goPage(pageNo + 1); }}>Next ›</button>
            </nav>
          )}
          {view.length === 0 && <div className="empty">Nothing matches those filters. Try another event.</div>}
        </section>
      </main>
      </Zone>

      <Zone img={s.bgCalendar} veil={veil}>
      <div className="band"><div className="wrap">
        <section id="events" aria-labelledby="e-h">
          <div className="sec-head"><div><p className="eyebrow">Calendar</p><h2 id="e-h">Event calendar</h2>
            <p>Click a marked date to see photos from that event. Planning ahead? See everything on the <a href="/upcoming">Upcoming page</a>.</p></div></div>
          <div className="cal-layout">
            <SideEvent kind="past" e={lastPast} hasPhotos={hasPhotos} onJump={jumpToEvent} />
            <Calendar C={C} hasPhotos={hasPhotos} onJump={jumpToEvent} />
            <SideEvent kind="next" e={nextUp} hasPhotos={hasPhotos} onJump={jumpToEvent} />
          </div>
        </section>
      </div></div>
      </Zone>

      <Zone img={s.bgCommunity} veil={veil}>
      <main className="wrap">
        <section id="faq" aria-labelledby="q-h">
          <div className="sec-head"><div><p className="eyebrow">FAQ</p><h2 id="q-h">Questions</h2></div></div>
          <div>{C.faq.map((f) => <details key={f.id || f.q}><summary>{f.q}</summary><p>{f.a}</p></details>)}</div>
        </section>
        <Footer text={s.footer} />
      </main>
      </Zone>

      {lb && <Lightbox list={lb.list} index={lb.i} caption={caption} onClose={closeLb} onStep={stepLb} />}
    </>
  );
}
