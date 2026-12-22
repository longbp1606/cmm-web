import { Fragment, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Alt, AltTab, Block, BlockOf, BlockType, ButtonBlock, Content, CountdownBlock, StripBlock, StripItem, TicketBlock, Venue } from '../../shared/content';
import { toggleTheme } from '../lib';
import { altIconFor, type AltIcon } from '../../shared/alt-icons';
import { ALT_ICON_DEFS, iconPaths } from '../alt-icon-defs';

const DOWS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'], MONS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const LONG_DOWS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], LONG_MONS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** A wall-clock time at the venue, split up. */
type Parts = { y: number; mo: number; d: number; h: number; mi: number };
/** "2027-03-19T19:00" is the wall-clock time at the venue. */
function parts(s: string): Parts | null { const m = /^(\d+)-(\d+)-(\d+)T(\d+):(\d+)/.exec(s || ''); return m ? { y: +m[1]!, mo: +m[2]! - 1, d: +m[3]!, h: +m[4]!, mi: +m[5]! } : null; }
function t12(p: Parts): string { return (p.h % 12 || 12) + ':' + (p.mi < 10 ? '0' : '') + p.mi + ' ' + (p.h < 12 ? 'AM' : 'PM'); }
function ordinal(n: number): string { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || 'th'); }
/** "Saturday, February 13th" */
function longDate(p: Parts): string { return LONG_DOWS[new Date(p.y, p.mo, p.d).getDay()] + ', ' + LONG_MONS[p.mo] + ' ' + ordinal(p.d); }
function dow(p: Parts): string { return DOWS[new Date(p.y, p.mo, p.d).getDay()]!; }

type Linked = TicketBlock | ButtonBlock;
function href(b: Linked): string { return b.tab ? '#' + b.tab : b.url || ''; }
function extProps(b: Linked): { target?: string; rel?: string } { return !b.tab && b.url ? { target: '_blank', rel: 'noopener noreferrer' } : {}; }
function Paras({ text }: { text: string }) {
  return String(text || '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).map((p, i) => (
    <p key={i}>{p.split('\n').map((l, k) => <Fragment key={k}>{k > 0 && <br />}{l}</Fragment>)}</p>
  ));
}
/** Each tab can have its own background picture. Styles are set from script because the page's security policy blocks style attributes. */
function setTabBg(el: HTMLElement | null, t: AltTab): void {
  if (!el) return;
  if (t.bg) el.style.setProperty('--tab-bg', 'url("' + t.bg + '")'); else el.style.removeProperty('--tab-bg');
  el.style.setProperty('--tab-y', (t.bgY == null ? 50 : t.bgY) + '%');
  el.style.setProperty('--tab-veil', (t.veil == null ? 60 : t.veil) + '%');
}
/** An event can have several locations. Older saved data has just venue and mapUrl. */
function venuesOf(A: Alt): Venue[] { return A.venues || (A.venue ? [{ id: 'v', name: A.venue, mapUrl: A.mapUrl || '' }] : []); }
function eventMeta(A: Alt): string {
  const d = parts(A.doors), place = venuesOf(A).map((v) => v.name).join(' / ');
  return d ? [dow(d) + ' ' + d.d + ' ' + MONS[d.mo], place, t12(d) + (A.tzLabel ? ' ' + A.tzLabel : '')].filter(Boolean).join(' · ') : place;
}

function SampleArt({ a, i, uid }: { a: StripItem; i: number; uid: string }) {
  const h = 195 + i * 22, gid = 'sg' + uid + '-' + i;
  return (
    <svg viewBox="0 0 300 380" role="img" aria-label={a.title} preserveAspectRatio="xMidYMid slice">
      <defs><linearGradient id={gid} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={'hsl(' + h + ',85%,78%)'} /><stop offset="1" stopColor={'hsl(' + (h + 50) + ',80%,62%)'} /></linearGradient></defs>
      <rect width="300" height="380" fill={'url(#' + gid + ')'} />
      {[0, 1, 2, 3, 4, 5, 6].map((k) => <circle key={k} cx={(k * 53 + i * 37) % 280 + 10} cy={(k * 71 + i * 23) % 330 + 20} r={3 + (k + i) % 4 * 2} fill="#fff" opacity=".75" />)}
      <path d={'M0 300 Q75 ' + (250 + i * 8) + ' 150 290 T300 270 V380 H0Z'} fill="#fff" opacity=".35" />
    </svg>
  );
}

type Remaining = { d: number | string; h: string; m: string; s: string; label: string | null };
function Countdown({ b, A }: { b: CountdownBlock; A: Alt }) {
  const [v, set] = useState<Remaining | null>(null);
  useEffect(() => {
    if (!parts(A.doors)) return;
    const target = Date.parse(A.doors + ':00' + A.tzOffset), endAt = Date.parse(A.end + ':00' + A.tzOffset);
    function tick() {
      const now = Date.now(), live = target - now <= 0, sec = Math.floor(Math.max(0, target - now) / 1000);
      const pad = (n: number) => String(n).padStart(2, '0');
      set({ d: Math.floor(sec / 86400), h: pad(Math.floor(sec % 86400 / 3600)), m: pad(Math.floor(sec % 3600 / 60)), s: pad(sec % 60), label: live ? (now > endAt ? 'This event has ended' : 'Doors are open') : null });
    }
    tick(); const id = setInterval(tick, 1000);
    return () => { clearInterval(id); };
  }, [A.doors, A.end, A.tzOffset]);
  const x: Remaining = v || { d: '--', h: '--', m: '--', s: '--', label: null };
  return (
    <div className="blk count-card cd" role="timer" aria-live="off">
      <p className="count-label">{x.label || b.label || 'Doors open in'}</p>
      <div className="count"><div><b>{x.d}</b><span>days</span></div><div><b>{x.h}</b><span>hours</span></div><div><b>{x.m}</b><span>mins</span></div><div><b>{x.s}</b><span>secs</span></div></div>
      <p className="count-meta">{eventMeta(A)}</p>
    </div>
  );
}

function Strip({ b }: { b: StripBlock }) {
  const uid = useId().replace(/[^a-z0-9]/gi, ''), ref = useRef<HTMLDivElement>(null);
  function scroll(dir: number) {
    const st = ref.current, card = st?.firstElementChild;
    if (st && card instanceof HTMLElement) st.scrollBy({ left: dir * (card.offsetWidth + 16), behavior: 'smooth' });
  }
  return (
    <div className="blk strip-wrap">
      <div className="strip-head">
        <p className="label small">{b.label}</p>
        <div className="strip-btns"><button className="icon-btn" type="button" aria-label="Previous" onClick={() => { scroll(-1); }}>←</button><button className="icon-btn" type="button" aria-label="Next" onClick={() => { scroll(1); }}>→</button></div>
      </div>
      <div className="strip" tabIndex={0} aria-label={b.label || 'Artwork'} ref={ref}>
        {b.items.map((a, i) => {
          const inner = <>{a.image ? <img src={a.image} alt={a.title} /> : <SampleArt a={a} i={i} uid={uid} />}<span className="cap"><b>{a.title}</b><i>{a.by}</i></span></>;
          return a.url ? <a key={a.id || i} className="art" href={a.url} target="_blank" rel="noopener noreferrer">{inner}</a> : <div key={a.id || i} className="art">{inner}</div>;
        })}
      </div>
    </div>
  );
}

/** One renderer per block type. The mapped type makes sure every type has one, and each gets its own block shape. */
const R: { [K in BlockType]: (b: BlockOf<K>, A: Alt) => ReactNode } = {
  hero: (b) => <div className="blk blk-hero">{b.title && <h1>{b.title}</h1>}{b.tagline && <p className="tagline">{b.tagline}</p>}{b.lead && <p className="lead">{b.lead}</p>}</div>,
  heading: (b) => <div className="blk">{b.text && (b.level === 'small' ? <h3>{b.text}</h3> : <h2>{b.text}</h2>)}{b.sub && <p className="sub">{b.sub}</p>}</div>,
  text: (b) => (b.text ? <div className={'blk ' + (b.style === 'note' ? 'note' : 'prose')}><Paras text={b.text} /></div> : null),
  image: (b) => (b.image ? <figure className="blk blk-image"><img src={b.image} alt={b.alt || b.caption} />{b.caption && <figcaption>{b.caption}</figcaption>}</figure> : null),
  gallery: (b) => <div className="blk gallery">{b.items.filter((x) => x.image).map((x, i) => <figure key={x.id || i}><img src={x.image} alt={x.caption} loading="lazy" />{x.caption && <figcaption>{x.caption}</figcaption>}</figure>)}</div>,
  table: (b) => {
    const head = b.cols.some(Boolean);
    return (
      <div className="blk"><div className="tbl-wrap"><table>
        {b.caption && <caption>{b.caption}</caption>}
        {head && <thead><tr>{b.cols.map((c, i) => <th scope="col" key={i}>{c}</th>)}</tr></thead>}
        <tbody>{b.rows.map((r, i) => <tr key={i}>{r.map((c, k) => <td key={k}>{c}</td>)}</tr>)}</tbody>
      </table></div></div>
    );
  },
  list: (b) => { const Tag = b.style === 'number' ? 'ol' : 'ul'; return <Tag className={'blk blist ' + b.style}>{b.items.map((x, i) => <li key={x.id || i}>{x.text}</li>)}</Tag>; },
  cards: (b) => (
    <ul className="blk cards">{b.items.map((c, i) => {
      if (b.bullets) return <li className="card" key={c.id || i}><h4>{c.title}</h4><ul>{String(c.text || '').split('\n').filter(Boolean).map((l, k) => <li key={k}>{l}</li>)}</ul></li>;
      return <li className="card" key={c.id || i}><span className={'avatar hue' + (i % 6)} aria-hidden="true">{c.image ? <img src={c.image} alt="" /> : '✦'}</span><b>{c.title}</b><span>{c.text}</span></li>;
    })}</ul>
  ),
  timeline: (b) => <ol className="blk tt">{b.items.map((r, i) => <li key={r.id || i}><time>{r.time}</time><div><b>{r.title}</b><span>{r.note}</span></div></li>)}</ol>,
  eventinfo: (_b, A) => {
    const d = parts(A.doors), s = parts(A.start), e = parts(A.end), places = venuesOf(A);
    return (
      <dl className="blk facts">
        {d && <div><dt><span className="fact-ico"><Icon name="calendar" /></span>Date</dt><dd>{dow(d) + ' ' + d.d + ' ' + MONS[d.mo] + ' ' + d.y}</dd></div>}
        {s && e && <div><dt><span className="fact-ico"><Icon name="clock" /></span>Time</dt><dd>{t12(s) + ' to ' + t12(e) + (d ? ' (doors ' + t12(d) + ')' : '')}</dd></div>}
        {places.length > 0 && (
          <div>
            <dt><span className="fact-ico"><Icon name="location" /></span>{places.length > 1 ? 'Locations' : 'Venue'}</dt>
            <dd>{places.map((v, i) => <span className="place" key={v.id || i}>{v.mapUrl ? <a href={v.mapUrl} target="_blank" rel="noopener noreferrer">{v.name} ↗</a> : v.name}</span>)}</dd>
          </div>
        )}
      </dl>
    );
  },
  countdown: (b, A) => <Countdown b={b} A={A} />,
  strip: (b) => <Strip b={b} />,
  ticket: (b) => {
    const h = href(b);
    return (
      <article className="blk ticket">
        <p className="ticket-top">{b.label}</p><p className="price">{b.price}</p>
        <ul className="incl">{b.includes.map((x, i) => <li key={x.id || i}>{x.text}</li>)}</ul>
        {b.buttonLabel && (h ? <a className="btn block" href={h} {...extProps(b)}>{b.buttonLabel}</a> : <span className="btn block disabled" aria-disabled="true">{b.buttonLabel}</span>)}
        {!h && b.note && <p className="ref">{b.note}</p>}
        {b.ref && <p className="ref">Ref <code>{b.ref}</code></p>}
      </article>
    );
  },
  steps: (b) => <ol className="blk steps">{b.items.map((x, i) => <li key={x.id || i}><time>{x.date}</time><span>{x.what}</span></li>)}</ol>,
  button: (b) => {
    const h = href(b), cls = 'btn' + (b.style === 'ghost' ? ' ghost' : b.style === 'big' ? ' big' : '');
    return (
      <div className="blk blk-button">
        {h ? <a className={cls} href={h} {...extProps(b)}>{b.label}{!b.tab ? ' ↗' : ''}</a> : <><span className={cls + ' disabled'} aria-disabled="true">{b.label}</span>{b.note && <p className="note">{b.note}</p>}</>}
      </div>
    );
  },
  links: (b) => <ul className="blk socials">{b.items.map((x, i) => <li key={x.id || i}>{x.url ? <a href={x.url} target="_blank" rel="noopener noreferrer">{x.name} ↗</a> : <span className="off">{x.name}</span>}</li>)}</ul>
};
function Block({ b, A }: { b: Block; A: Alt }) {
  /* TypeScript cannot tie b.type to R[b.type] on its own; the mapped type above already guarantees they match. */
  const render = R[b.type] as (b: Block, A: Alt) => ReactNode;
  return render ? <>{render(b, A)}</> : null;
}

/** Blocks marked "left" or "right" sit side by side; a "full" block gets a row to itself. */
function Rows({ blocks, A }: { blocks: Block[]; A: Alt }) {
  const rows: ReactNode[] = [];
  let i = 0;
  while (i < blocks.length) {
    const first = blocks[i]!;
    if (first.width === 'full') { rows.push(<div className="row" key={first.id || i}><Block b={first} A={A} /></div>); i++; continue; }
    const L: ReactNode[] = [], Rt: ReactNode[] = [], key = first.id || i;
    for (let b = blocks[i]; b && b.width !== 'full'; b = blocks[++i]) (b.width === 'right' ? Rt : L).push(<Block key={b.id || i} b={b} A={A} />);
    rows.push(<div className={'row cols' + (L.length && Rt.length ? '' : ' single')} key={key}>{L.length > 0 && <div className="col">{L}</div>}{Rt.length > 0 && <div className="col">{Rt}</div>}</div>);
  }
  return <>{rows}</>;
}

/** A Font Awesome icon as inline SVG. */
function Icon({ name }: { name: AltIcon }) {
  const { box, paths } = iconPaths(ALT_ICON_DEFS[name]);
  return <svg className="ico" viewBox={box} aria-hidden="true" focusable="false">{paths.map((d, i) => <path key={i} d={d} fill="currentColor" />)}</svg>;
}

const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export default function Alternative({ C }: { C: Content }) {
  const A = C.alt, tabs = A.tabs;
  const [cur, setCur] = useState(0);
  const main = useRef<HTMLElement>(null), track = useRef<HTMLDivElement>(null), curRef = useRef(0);
  /* The glide: every way of scrolling (wheel, bar, checkpoints, keys) sets a target, and each frame moves part of the way there. */
  const glide = useRef({ pos: 0, target: 0, ease: 0.14, raf: 0, last: 0 });
  const d = parts(A.doors);

  function panels(): HTMLElement[] { return main.current ? Array.from(main.current.children) as HTMLElement[] : []; }
  function maxScroll(): number { const m = main.current; return m ? Math.max(0, m.scrollWidth - m.clientWidth) : 0; }
  function stopGlide() { const g = glide.current; cancelAnimationFrame(g.raf); g.raf = 0; }
  /** Scrolls to x. ease is the share of the distance covered per frame: small is soft, large is quick. */
  function glideTo(x: number, ease = 0.14) {
    const m = main.current, g = glide.current; if (!m) return;
    if (!g.raf) g.pos = m.scrollLeft;                                     // start from wherever the page is now
    g.target = Math.max(0, Math.min(maxScroll(), x)); g.ease = ease;
    if (reducedMotion()) { stopGlide(); m.scrollLeft = g.pos = g.target; return; }
    if (!g.raf) { g.last = performance.now(); g.raf = requestAnimationFrame(step); }
  }
  function step(now: number) {
    const m = main.current, g = glide.current; if (!m) { g.raf = 0; return; }
    const dt = Math.min(64, now - g.last); g.last = now;
    const k = 1 - Math.pow(1 - g.ease, dt / 16.67);                       // the same feel at 60 Hz and 120 Hz
    const left = g.target - g.pos;
    if (Math.abs(left) < 0.5) { g.pos = g.target; m.scrollLeft = g.pos; g.raf = 0; return; }
    g.pos += left * k; m.scrollLeft = g.pos;                              // keep our own position: the browser rounds scrollLeft
    g.raf = requestAnimationFrame(step);
  }
  function go(i: number, instant = false) {
    const m = main.current; if (!m) return;
    i = Math.max(0, Math.min(tabs.length - 1, i));
    if (instant) { stopGlide(); m.scrollLeft = i * m.clientWidth; return; }
    glideTo(i * m.clientWidth, 0.1);
  }
  function mark(i: number) {
    curRef.current = i; setCur(i);
    const t = tabs[i]; if (!t) return;
    if (history.replaceState) history.replaceState(null, '', i === 0 ? location.pathname + location.search : '#' + t.id);
  }
  function indexOfTab(id: string): number { return tabs.findIndex((t) => t.id === id); }
  /**
   * Runs on every scroll frame, straight on the elements (no React render): fills the progress bar, lights the checkpoints
   * already reached, and gives each tab on screen its offset, which the CSS turns into a gentle parallax and fade.
   */
  function paint() {
    const m = main.current, tr = track.current; if (!m) return;
    const w = m.clientWidth || 1, x = m.scrollLeft, max = maxScroll(), p = max ? Math.min(1, Math.max(0, x / max)) : 0, n = tabs.length;
    if (tr) {
      tr.style.setProperty('--p', p.toFixed(4));
      tr.setAttribute('aria-valuenow', String(Math.round(p * 100)));
      tr.querySelectorAll<HTMLElement>('.cp').forEach((b, i) => { b.toggleAttribute('data-done', n < 2 || i / (n - 1) <= p + 0.002); });
    }
    panels().forEach((el, i) => {
      const o = i - x / w;                                                 // 0 on screen, -1 one page to the left, 1 one to the right
      if (Math.abs(o) > 1.2 && el.dataset.o === '1') return;               // far off screen and already parked
      const c = Math.max(-1, Math.min(1, o));
      el.style.setProperty('--o', c.toFixed(4)); el.style.setProperty('--oa', Math.abs(c).toFixed(4));
      el.dataset.o = Math.abs(o) > 1.2 ? '1' : '';
    });
  }

  useEffect(() => { document.title = A.brand || 'Alternative'; }, [A.brand]);
  useEffect(() => {
    const k0 = indexOfTab(location.hash.slice(1));
    mark(Math.max(0, k0)); if (k0 > 0) go(k0, true);
    paint();
  }, []);
  useEffect(() => {
    const m = main.current; if (!m) return;
    let raf = 0;
    function onScroll() {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => { paint(); const i = Math.round(m!.scrollLeft / m!.clientWidth); if (i !== curRef.current) mark(i); });
    }
    function onClick(e: MouseEvent) {
      const a = e.target instanceof Element ? e.target.closest('a[href^="#"]') : null; if (!a) return;
      const k = indexOfTab((a.getAttribute('href') || '').slice(1)); if (k < 0) return; e.preventDefault(); go(k);
    }
    function onKey(e: KeyboardEvent) {
      const t = e.target;
      if (t instanceof HTMLElement && (/INPUT|TEXTAREA|SELECT/.test(t.tagName) || t.classList.contains('strip'))) return;
      const k = { ArrowRight: curRef.current + 1, ArrowLeft: curRef.current - 1, Home: 0, End: tabs.length - 1 }[e.key];
      if (k !== undefined) { go(k); e.preventDefault(); }
    }
    /* The mouse wheel glides sideways. A tab taller than the window scrolls down first, then the page moves on. */
    function onWheel(e: WheelEvent) {
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;        // pinch zoom, or a sideways trackpad swipe the browser already handles
      if (e.target instanceof Element && (e.target.closest('.strip') || e.target.closest('.tbl-wrap'))) return;
      const p = (e.target instanceof Element && e.target.closest<HTMLElement>('main > .tab')) || panels()[curRef.current]; if (!p) return;
      const atTop = p.scrollTop <= 0, atEnd = p.scrollTop + p.clientHeight >= p.scrollHeight - 2;
      if ((e.deltaY > 0 && !atEnd) || (e.deltaY < 0 && !atTop)) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? m!.clientWidth : 1, g = glide.current;
      glideTo((g.raf ? g.target : m!.scrollLeft) + e.deltaY * unit * 1.6, 0.12);   // notches add up, so fast wheeling goes further
    }
    /* A finger or a trackpad takes over at once: the glide must not fight it. */
    function onTouch() { stopGlide(); }
    function onResize() { go(curRef.current, true); paint(); }
    function onHash() { const k = indexOfTab(location.hash.slice(1)); if (k >= 0 && k !== curRef.current) go(k); }
    m.addEventListener('scroll', onScroll, { passive: true }); m.addEventListener('wheel', onWheel, { passive: false }); m.addEventListener('touchstart', onTouch, { passive: true });
    document.addEventListener('click', onClick); document.addEventListener('keydown', onKey); window.addEventListener('resize', onResize); window.addEventListener('hashchange', onHash);
    return () => {
      cancelAnimationFrame(raf); stopGlide();
      m.removeEventListener('scroll', onScroll); m.removeEventListener('wheel', onWheel); m.removeEventListener('touchstart', onTouch);
      document.removeEventListener('click', onClick); document.removeEventListener('keydown', onKey); window.removeEventListener('resize', onResize); window.removeEventListener('hashchange', onHash);
    };
  }, [tabs]);

  /* The progress bar works as the page's scroll bar: press or drag anywhere on it to scroll there. */
  function seek(e: React.PointerEvent<HTMLDivElement>, ease: number) {
    const rail = track.current?.querySelector('.prog-rail'); if (!rail) return;
    const r = rail.getBoundingClientRect(), x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    glideTo(x * maxScroll(), ease);
  }
  function onBarDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || (e.target instanceof Element && e.target.closest('.cp'))) return;   // a checkpoint does its own thing
    e.currentTarget.setPointerCapture(e.pointerId); e.currentTarget.classList.add('dragging'); seek(e, 0.12);
  }
  function onBarMove(e: React.PointerEvent<HTMLDivElement>) { if (e.currentTarget.hasPointerCapture(e.pointerId)) seek(e, 0.3); }   // dragging follows closely
  function onBarUp(e: React.PointerEvent<HTMLDivElement>) {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    e.currentTarget.releasePointerCapture(e.pointerId); e.currentTarget.classList.remove('dragging');
  }
  function onBarKey(e: React.KeyboardEvent<HTMLDivElement>) {
    const m = main.current; if (!m || e.target !== e.currentTarget) return;
    const s = { ArrowRight: 1, ArrowLeft: -1, PageDown: 4, PageUp: -4 }[e.key];
    if (s) { e.preventDefault(); e.stopPropagation(); const g = glide.current; glideTo((g.raf ? g.target : m.scrollLeft) + s * m.clientWidth / 4); }
  }

  /* The tabs only change with the content, so the page is not drawn again each time the current tab changes mid-scroll. */
  const sections = useMemo(() => tabs.map((t, i) => (
    <section className={'tab' + (t.bg ? ' has-bg' : '')} id={'tab-' + t.id} data-id={t.id} key={t.id} ref={(el) => { setTabBg(el, t); }}>
      <div className="tab-in">
        <p className="label"><span>{String(i + 1).padStart(2, '0')}</span> {t.label}</p>
        <div className="blocks"><Rows blocks={t.blocks} A={A} /></div>
        {i === tabs.length - 1 && A.footer && <footer className="foot"><p>{A.footer}</p></footer>}
      </div>
    </section>
  )), [A, tabs]);

  return (
    <>
      <a className="skip" href="#departure">Skip to the content</a>
      <header className="top">
        <a className="logo" href="/alternative" aria-label="Back to the start"><span className="logo-star" aria-hidden="true">✦</span> <span>{A.brand}</span></a>
        <div className="datebox" aria-label="Event date">
          <div className="dbox-date">{d ? longDate(d) : ''}</div>
          <div className="dbox-links">
            {venuesOf(A).filter((v) => v.mapUrl).map((v, i, all) => <a key={v.id || i} href={v.mapUrl} title={v.name} target="_blank" rel="noopener noreferrer">{all.length > 1 ? 'Day ' + (i + 1) : 'Day'} ↗</a>)}
          </div>
        </div>
        <nav className="nav" aria-label="Sections">{tabs.map((t, i) => <a key={t.id} href={'#' + t.id} className={i === cur ? 'on' : undefined}>{t.label}</a>)}</nav>
        <a className="back" href="/">← Back to the gallery</a>
        <button id="theme" className="icon-btn" type="button" aria-label="Toggle dark mode" onClick={() => { toggleTheme('eve-theme'); }}><span aria-hidden="true">◐</span><span className="tl"> Theme</span></button>
      </header>

      <main id="departure" aria-live="polite" ref={main}>{sections}</main>

      {tabs.length > 1 && (
        <div className="pager">
          <div className="prog" ref={track} role="scrollbar" aria-controls="departure" aria-orientation="horizontal" aria-label="Page progress"
            aria-valuemin={0} aria-valuemax={100} aria-valuenow={0} tabIndex={0}
            onPointerDown={onBarDown} onPointerMove={onBarMove} onPointerUp={onBarUp} onPointerCancel={onBarUp} onKeyDown={onBarKey}>
            <div className="prog-rail" aria-hidden="true"><div className="prog-fill"></div></div>
            <ol className="cps">
              {tabs.map((t, i) => (
                <li key={t.id}>
                  <button type="button" className="cp" aria-label={(i + 1) + '. ' + t.label} aria-current={i === cur ? 'step' : undefined} onClick={() => { go(i); }}>
                    <Icon name={altIconFor(t)} />
                    <span className="cp-label">{t.label}</span>
                  </button>
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </>
  );
}
