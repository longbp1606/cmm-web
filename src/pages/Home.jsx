import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, isUpcoming, makeArt, navigate, relative, scrollToHash } from '../lib.js';
import { SiteNav, Footer } from '../shared.jsx';

function shuffle(a) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
function imgOf(it) { return it.image || makeArt(it.id, ''); }
function two(n) { return String(n).padStart(2, '0'); }
function dayKey(d) { return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()); }
var reduceMotion = function () { return matchMedia('(prefers-reduced-motion: reduce)').matches; };

function EventLink({ e }) {
  return e.link
    ? <a className="up-link" href={e.link} target="_blank" rel="noopener noreferrer" title="Opens in a new tab">{e.title} <span aria-hidden="true">↗</span></a>
    : e.title;
}

/* A part of the page with an optional background picture (set in the admin). The picture stays put while the page scrolls. */
function Zone({ img, veil, children }) {
  var ref = useRef(null);
  useEffect(function () {
    var el = ref.current;
    if (img) el.style.setProperty('--bg-img', 'url("' + img + '")'); else el.style.removeProperty('--bg-img');
    el.style.setProperty('--veil', veil + '%');
  }, [img, veil]);
  return <div ref={ref} className={'bg-zone' + (img ? ' has-img' : '')}>{children}</div>;
}

/* ---------- lightbox ---------- */
function Lightbox({ list, index, caption, onClose, onStep }) {
  var closeRef = useRef(null);
  useEffect(function () { closeRef.current && closeRef.current.focus(); }, []);
  useEffect(function () {
    function key(e) { if (e.key === 'Escape') onClose(); else if (e.key === 'ArrowLeft') onStep(-1); else if (e.key === 'ArrowRight') onStep(1); }
    document.addEventListener('keydown', key);
    return function () { document.removeEventListener('keydown', key); };
  }, [onClose, onStep]);
  var it = list[index]; if (!it) return null;
  var cap = caption(it);
  return (
    <div className="lb" role="dialog" aria-modal="true" aria-label="Artwork viewer" onClick={function (e) { if (e.target === e.currentTarget) onClose(); }}>
      <button className="close" ref={closeRef} type="button" aria-label="Close viewer" onClick={onClose}>✕</button>
      <button className="nb prev" type="button" aria-label="Previous piece" onClick={function () { onStep(-1); }}>‹</button>
      <button className="nb next" type="button" aria-label="Next piece" onClick={function () { onStep(1); }}>›</button>
      <div className="lb-in">
        <img src={imgOf(it)} alt={cap.title} />
        <div className="lb-meta"><div><h3>{cap.title}</h3><span>{cap.date}</span></div></div>
      </div>
    </div>
  );
}

/* ---------- the featured picture: a random slideshow of gallery photos, a new one every 10 seconds ---------- */
function shuffled(a) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
function HeroSlides({ pictures, fallback }) {
  var order = useState(function () { return shuffled(pictures.length ? pictures : [fallback]); })[0];
  var st = useState(0), i = st[0], setI = st[1];
  var ss = useState(0), shown = ss[0], setShown = ss[1];                 // the picture that is faded in; it trails `i` by one frame so the new one can fade
  useEffect(function () {
    if (order.length < 2) return;
    var id = setInterval(function () { setI(function (n) { return (n + 1) % order.length; }); }, 10000);
    return function () { clearInterval(id); };
  }, [order]);
  useEffect(function () { var f = requestAnimationFrame(function () { requestAnimationFrame(function () { setShown(i); }); }); return function () { cancelAnimationFrame(f); }; }, [i]);
  useEffect(function () { var nxt = new Image(); nxt.src = order[(i + 1) % order.length]; }, [i, order]);   // load the next one ahead of time
  return (
    <div className="hero-art">
      <div className="hero-slides" aria-live="off">
        {order.map(function (src, k) {
          if (k !== i && k !== shown) return null;   // only the incoming and the outgoing picture exist, so it cross-fades without loading everything
          return <img key={src + k} className={k === shown ? 'on' : ''} src={src} alt={k === shown ? 'Featured photo' : ''} aria-hidden={k === shown ? undefined : 'true'} />;
        })}
      </div>
      <span className="tag">Featured</span>
    </div>
  );
}

/* ---------- the two cards beside the calendar ---------- */
function SideEvent({ kind, e, hasPhotos, onJump }) {
  var past = kind === 'past';
  var d = e && new Date(e.start);
  return (
    <aside className={'cal-side ' + kind} aria-label={past ? 'Most recent event' : 'Next event'}>
      <p className="eyebrow">{past ? 'Most recent event' : 'Next event'}</p>
      {!e ? <p className="muted">{past ? 'No past events yet.' : 'Nothing is scheduled yet. Check back soon.'}</p> : (
        <>
          <h3><EventLink e={e} /></h3>
          <p className="when">{d.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }) + ' · ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) + (e.place ? ' · ' + e.place : '')}</p>
          {e.desc && <p>{e.desc}</p>}
          {past
            ? (hasPhotos(e) ? <button className="btn sm" type="button" onClick={function () { onJump(e.id); }}>See photos</button> : <span className="muted">No photos yet</span>)
            : <><span className="rel">{relative(d)}</span><Link className="btn sm" to={'/upcoming#ev-' + e.id}>See details</Link></>}
        </>
      )}
    </aside>
  );
}

/* ---------- month calendar: days with events are marked, a day with photos opens that event in the gallery ---------- */
function ordinal(n) { var s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
/* "Sui-chan's 10th birthday": the years since the year picked in the admin. In the year itself it is just "birthday". */
function bdayTitle(t) { return t.name + "'s " + (t.n > 0 ? ordinal(t.n) + ' ' : '') + 'birthday'; }

/* Birthdays repeat every year. A 29 February birthday is shown on 28 February in years that have no 29th. */
function birthdayMap(people, year) {
  var m = {}, leap = new Date(year, 1, 29).getMonth() === 1;
  people.forEach(function (t) {
    var p = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t.birthday || ''); if (!p) return;
    var mo = p[2], d = p[3]; if (mo === '02' && d === '29' && !leap) d = '28';
    if (year < +p[1]) return;                                        // not born yet in that year
    var k = year + '-' + mo + '-' + d; (m[k] = m[k] || []).push(Object.assign({}, t, { n: year - +p[1] }));
  });
  return m;
}

/* Details shown when pointing at (or tabbing to) a day that has events. Birthdays are not part of it. */
function DayTip({ id, evs, col }) {
  var side = col <= 1 ? ' left' : col >= 5 ? ' right' : '';
  return (
    <span className={'day-tip' + side} role="tooltip" id={id}>
      {evs.map(function (e) {
        var d = new Date(e.start), coming = isUpcoming(e);
        return (
          <span className="tip-ev" key={e.id}>
            <b>{e.title}</b>
            <span className="tip-when">{d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) + ' · ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) + (e.place ? ' · ' + e.place : '')}</span>
            {e.desc && <span className="tip-desc">{e.desc}</span>}
            <span className="tip-status">{coming ? 'Upcoming · ' + relative(d) : 'Past event'}</span>
          </span>
        );
      })}
    </span>
  );
}

function Calendar({ C, hasPhotos, onJump }) {
  var now = new Date();
  var s = useState({ year: now.getFullYear(), month: now.getMonth() }), cal = s[0], setCal = s[1];
  var d = useState(null), sel = d[0], setSel = d[1];
  var byDay = useMemo(function () {
    var m = {};
    C.events.forEach(function (e) { var k = dayKey(new Date(e.start)); (m[k] = m[k] || []).push(e); });
    return m;
  }, [C]);
  var people = (C.talent && C.talent.items) || [];
  var bdays = useMemo(function () { return birthdayMap(people, cal.year); }, [C, cal.year]);
  var todayKey = dayKey(new Date()), m = cal.month;
  var first = new Date(cal.year, m, 1), lead = (first.getDay() + 6) % 7, days = new Date(cal.year, m + 1, 0).getDate();
  var dow = []; for (var i = 0; i < 7; i++) dow.push(new Date(2024, 0, 1 + i).toLocaleDateString(undefined, { weekday: 'short' }));   // 1 Jan 2024 is a Monday
  function go(delta) {
    var mo = cal.month + delta, y = cal.year;
    if (mo < 0) { mo = 11; y--; } else if (mo > 11) { mo = 0; y++; }
    setCal({ year: y, month: mo }); setSel(null);
  }
  function pick(key) {
    var evs = byDay[key] || [], withPhotos = evs.filter(hasPhotos), coming = evs.filter(isUpcoming);
    if (bdays[key]) { setSel({ key: key, evs: evs, bd: bdays[key] }); return; }     // a birthday always opens the day details
    if (coming.length) { navigate('/upcoming#ev-' + coming[0].id); return; }          // a coming event opens the Upcoming page
    if (evs.length === 1 && withPhotos.length === 1) onJump(withPhotos[0].id); else setSel({ key: key, evs: evs });
  }
  var cells = [];
  for (var b = 0; b < lead; b++) cells.push(<span key={'b' + b} className="day blank"></span>);
  for (var n = 1; n <= days; n++) {
    var k = cal.year + '-' + two(m + 1) + '-' + two(n), evs = byDay[k], bd = bdays[k], cls = 'day' + (k === todayKey ? ' today' : '');
    if (evs || bd) {
      evs = evs || [];
      var photos = evs.some(hasPhotos), coming = evs.some(isUpcoming);
      var label = new Date(cal.year, m, n).toLocaleDateString(undefined, { dateStyle: 'long' }) + ': ' + evs.map(function (e) { return e.title; }).concat((bd || []).map(bdayTitle)).join(', ') + (bd ? '. Show details.' : coming ? '. Opens the Upcoming page.' : photos ? '. See photos.' : '. No photos yet.');
      cells.push(<button key={k} type="button" className={cls + ' has-event' + (photos ? ' has-photos' : '') + (bd ? ' has-birthday' : '')} aria-label={label} aria-describedby={evs.length ? 'tip-' + k : undefined} onClick={pick.bind(null, k)}>{n}{evs.length > 0 && <DayTip id={'tip-' + k} evs={evs} col={(lead + n - 1) % 7} />}</button>);
    } else cells.push(<span key={k} className={cls}>{n}</span>);
  }
  return (
    <div className="yearcal" aria-labelledby="cal-h">
      <div className="cal-head">
        <h3 id="cal-h">Calendar</h3>
        <div className="cal-nav">
          <button className="btn sm" type="button" aria-label="Previous month" onClick={function () { go(-1); }}>‹</button>
          <strong aria-live="polite">{first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</strong>
          <button className="btn sm" type="button" aria-label="Next month" onClick={function () { go(1); }}>›</button>
          <button className="btn sm" type="button" onClick={function () { var t = new Date(); setCal({ year: t.getFullYear(), month: t.getMonth() }); setSel(null); }}>Today</button>
        </div>
      </div>
      <p className="cal-legend"><span className="key photos"></span> Event <span className="key birthday"></span> Birthday</p>
      <div className="months">
        <div className="month">
          <div className="dow">{dow.map(function (x) { return <span key={x}>{x}</span>; })}</div>
          <div className="days">{cells}</div>
        </div>
      </div>
      {sel && (
        <div className="event-info cal-day">
          <h3>{new Date(sel.key + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</h3>
          {(sel.bd || []).map(function (t) {
            return (
              <div className="cal-ev birthday" key={t.id}>
                <div><strong>{bdayTitle(t)}</strong>{t.generation && <p>{t.generation}</p>}</div>
                <Link className="btn sm" to={'/talent#' + t.id}>See profile</Link>
              </div>
            );
          })}
          {sel.evs.map(function (e) {
            var t = new Date(e.start);
            return (
              <div className="cal-ev" key={e.id}>
                <div><strong><EventLink e={e} /></strong><p>{t.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) + (e.place ? ' · ' + e.place : '')}</p></div>
                {isUpcoming(e) ? <Link className="btn sm" to={'/upcoming#ev-' + e.id}>See details</Link> : hasPhotos(e) ? <button className="btn sm" type="button" onClick={function () { onJump(e.id); }}>See photos</button> : <span className="muted">No photos yet</span>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function Home({ C }) {
  var s = C.site, veil = s.bgVeil == null ? 70 : s.bgVeil;
  var EV = useMemo(function () { var m = {}; C.events.forEach(function (e) { m[e.id] = e; }); return m; }, [C]);
  function evKey(it) { return it.event && EV[it.event] ? it.event : '__none'; }
  function evTitle(it) { return EV[it.event] ? EV[it.event].title : ''; }
  /* A photo is captioned with its event's title and date. Photos without an event use "Other photos" and their own date. */
  function caption(it) {
    var e = EV[it.event], d = e ? new Date(e.start) : new Date(it.date + 'T00:00:00');
    return { title: e ? e.title : 'Other photos', date: isNaN(d) ? '' : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) };
  }
  function hasPhotos(ev) { return C.pieces.some(function (p) { return p.event === ev.id; }); }

  var heroFallback = s.heroImage || makeArt('hero', '');

  var es = useState('All'), eventSel = es[0], setEvent = es[1];
  var ss = useState('new'), sort = ss[0], setSort = ss[1];
  var pgs = useState({ key: '', n: 1 }), pgState = pgs[0], setPg = pgs[1];   // gallery page; it goes back to 1 whenever the event or the sort changes
  var rank = useRef({});
  var lbs = useState(null), lb = lbs[0], setLb = lbs[1];             // { list, i }
  var lastFocus = useRef(null);
  var galleryRef = useRef(null);

  useEffect(function () { document.title = s.name; }, [s.name]);
  useEffect(function () { if (location.hash) scrollToHash(location.hash); }, []);

  /* event filter buttons: only events that have pictures */
  var counts = {}; C.pieces.forEach(function (p) { var k = evKey(p); counts[k] = (counts[k] || 0) + 1; });
  var evs = C.events.filter(function (e) { return counts[e.id]; }).sort(function (a, b) { return new Date(b.start) - new Date(a.start); });
  var chips = [['All', 'All events']].concat(evs.map(function (e) { return [e.id, e.title]; }));
  if (counts.__none) chips.push(['__none', 'Other photos']);
  var event = chips.some(function (x) { return x[0] === eventSel; }) ? eventSel : 'All';

  var view = useMemo(function () {
    var list = C.pieces.filter(function (it) {
      if (event !== 'All' && evKey(it) !== event) return false;
      return true;
    });
    function r(it) { if (rank.current[it.id] == null) rank.current[it.id] = Math.random(); return rank.current[it.id]; }
    if (sort === 'az') list.sort(function (a, b) { return caption(a).title.localeCompare(caption(b).title) || b.date.localeCompare(a.date); });
    else if (sort === 'random') list.sort(function (a, b) { return r(a) - r(b); });
    else list.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
    return list;
  }, [C, event, sort, EV]);

  var openLb = function (list, i) { lastFocus.current = document.activeElement; setLb({ list: list, i: i }); };
  var closeLb = function () { setLb(null); if (lastFocus.current && lastFocus.current.focus) lastFocus.current.focus(); };
  var stepLb = function (d) { setLb(function (v) { if (!v || !v.list.length) return v; return { list: v.list, i: (v.i + d + v.list.length) % v.list.length }; }); };

  function jumpToEvent(id) {
    setEvent(id);
    if (galleryRef.current) galleryRef.current.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth' });
  }
  var byStart = C.events.slice().sort(function (a, b) { return new Date(a.start) - new Date(b.start); });
  var nextUp = byStart.filter(isUpcoming)[0] || null;
  var lastPast = byStart.filter(function (e) { return !isUpcoming(e); }).pop() || null;
  var PER_PAGE = 15, pages = Math.max(1, Math.ceil(view.length / PER_PAGE));
  var pkey = event + '|' + sort, pageNo = Math.min(pgState.key === pkey ? pgState.n : 1, pages), first = (pageNo - 1) * PER_PAGE;
  function goPage(n) {
    setPg({ key: pkey, n: n });
    if (galleryRef.current) galleryRef.current.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth' });
  }
  var pageNums = []; for (var pn = 1; pn <= pages; pn++) if (pn === 1 || pn === pages || Math.abs(pn - pageNo) <= 1) pageNums.push(pn);
  var cur = EV[event], count = (pages > 1 ? 'Showing ' + (first + 1) + '–' + Math.min(first + PER_PAGE, view.length) + ' of ' : '') + view.length + (view.length === 1 ? ' piece' : ' pieces') + (cur ? ' from ' + cur.title : (event === '__none' ? ' with no event' : ''));

  return (
    <>
      <SiteNav name={s.name} home />
      <Zone img={s.bgMain} veil={veil}>
      <main className="wrap" id="top">
        <div className="hero">
          <div>
            <p className="eyebrow">{s.eyebrow}</p>
            <h1>{s.headline}</h1>
            {String(s.lead || '').split(/\n\s*\n/).filter(Boolean).map(function (para, k) { return <p className="lead" key={k}>{para}</p>; })}
            <div className="cta"><a className="btn primary" href="#gallery">Browse the gallery</a></div>
          </div>
          <HeroSlides pictures={C.pieces.filter(function (p) { return p.image; }).map(imgOf)} fallback={heroFallback} />
        </div>

        <section id="gallery" className="sec-first" aria-labelledby="g-h" ref={galleryRef}>
          <div className="sec-head"><div><p className="eyebrow">Gallery</p><h2 id="g-h">Fan creations</h2><p>Pick an event to see only its pictures. Every piece credits its maker.</p></div></div>
          <div className="tools">
            <div className="chips" role="group" aria-label="Filter by event">
              {chips.map(function (x) { return <button key={x[0]} type="button" className="chip" aria-pressed={x[0] === event} onClick={function () { setEvent(x[0]); }}>{x[1]}</button>; })}
            </div>
            <select className="field" id="sort" aria-label="Sort gallery" value={sort} onChange={function (e) { if (e.target.value === 'random') rank.current = {}; setSort(e.target.value); }}>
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
            {view.slice(first, first + PER_PAGE).map(function (it, j) {
              var cp = caption(it), i = first + j;
              return (
                <figure className="piece" key={it.id}>
                  <button className="open" type="button" aria-label={'Open ' + cp.title} onClick={function () { openLb(view, i); }}>
                    <img src={imgOf(it)} alt={cp.title} loading="lazy" />
                  </button>
                  <figcaption><div className="grow-min"><div className="t">{cp.title}</div><div className="a">{cp.date}</div></div></figcaption>
                </figure>
              );
            })}
          </div>
          {pages > 1 && (
            <nav className="pager" aria-label="Gallery pages">
              <button className="btn sm" type="button" disabled={pageNo === 1} onClick={function () { goPage(pageNo - 1); }}>‹ Previous</button>
              {pageNums.map(function (n, k) {
                return (
                  <span key={n} className="pager-n">
                    {k > 0 && n - pageNums[k - 1] > 1 && <span className="pager-gap" aria-hidden="true">…</span>}
                    <button className="chip" type="button" aria-label={'Page ' + n} aria-current={n === pageNo ? 'page' : undefined} aria-pressed={n === pageNo} onClick={function () { goPage(n); }}>{n}</button>
                  </span>
                );
              })}
              <button className="btn sm" type="button" disabled={pageNo === pages} onClick={function () { goPage(pageNo + 1); }}>Next ›</button>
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
          <div>{C.faq.map(function (f) { return <details key={f.id || f.q}><summary>{f.q}</summary><p>{f.a}</p></details>; })}</div>
        </section>
        <Footer text={s.footer} />
      </main>
      </Zone>

      {lb && <Lightbox list={lb.list} index={lb.i} caption={caption} onClose={closeLb} onStep={stepLb} />}
    </>
  );
}
