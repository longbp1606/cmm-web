import { useEffect, useRef, useState, type RefObject } from 'react';
import { Link, usePath } from '../lib';
import { ThemeButton } from './ThemeButton';

export type TabId = 'home' | 'gallery' | 'calendar' | 'upcoming' | 'talent';
type Tab = {
  id: TabId;
  label: string;
  to: string;
  /** For a tab that jumps to a part of the home page: the id of that section. */
  section?: string;
};

/**
 * The tabs every main page shows, in order. This is the only list, so every page always has the same tabs.
 * Gallery and Calendar are sections of the home page (#gallery and #events), so from another page they go back to it.
 */
export const NAV_TABS: readonly Tab[] = [
  { id: 'home', label: 'Home', to: '/' },
  { id: 'gallery', label: 'Gallery', to: '/#gallery', section: 'gallery' },
  { id: 'calendar', label: 'Calendar', to: '/#events', section: 'events' },
  { id: 'upcoming', label: 'Upcoming', to: '/upcoming' },
  { id: 'talent', label: 'Talent', to: '/talent' }
];

const PAGE_TABS: Record<string, TabId> = { '/': 'home', '/upcoming': 'upcoming', '/talent': 'talent' };

/** On the home page: the section tab whose section crosses the line just under the header, or Home when none does. */
function sectionInView(): TabId {
  const line = (document.querySelector('header.nav')?.getBoundingClientRect().bottom ?? 0) + 24;
  for (const t of NAV_TABS) {
    const el = t.section ? document.getElementById(t.section) : null;
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.top <= line && r.bottom > line) return t.id;
  }
  return 'home';
}

/** Which tab is current: the page you are on, or on the home page the section you have scrolled to. */
function useActiveTab(): TabId | null {
  const path = usePath();
  const page = PAGE_TABS[path] ?? null;
  const [section, setSection] = useState<TabId>('home');
  useEffect(() => {
    if (page !== 'home') return;
    let raf = 0;
    const update = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { setSection(sectionInView()); }); };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    window.addEventListener('hashchange', update);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      window.removeEventListener('hashchange', update);
    };
  }, [page]);
  return page === 'home' ? section : page;
}

/**
 * Follows the page scroll on the header element:
 * - data-scrolled is set once the page has moved down at all; the CSS then gives the bar its frosted-glass look;
 * - --progress goes from 0 at the top to 1 at the bottom of the page; the CSS draws the bottom line that long.
 * Both are written straight onto the element (the page's security policy blocks style attributes, and this way
 * scrolling never re-renders React).
 */
function useScrollState(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = ref.current; if (!el) return;
    let raf = 0;
    function paint() {
      if (!el) return;
      const y = Math.max(0, window.scrollY);
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (y > 0) el.dataset.scrolled = ''; else delete el.dataset.scrolled;
      el.style.setProperty('--progress', String(max > 0 ? Math.min(1, y / max) : 0));
    }
    const update = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(paint); };
    paint();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    /* The page grows as pictures load or the gallery page changes, which moves the bottom, so the bar is redrawn then too. */
    const grow = new ResizeObserver(update);
    grow.observe(document.body);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      grow.disconnect();
    };
  }, [ref]);
}

/**
 * The header floats above the page (position: fixed), so it takes no room of its own. Its height goes into --nav-h on
 * the page root, which the CSS uses to start the content below it and to stop section jumps from hiding under it.
 * Measured rather than fixed, because the tabs wrap onto a second line on narrow screens.
 */
function useHeightVar(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const root = document.documentElement;
    const measure = () => { root.style.setProperty('--nav-h', el.offsetHeight + 'px'); };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => { watch.disconnect(); root.style.removeProperty('--nav-h'); };
  }, [ref]);
}

/** The top bar of the main pages (Home, Upcoming, Talent). It floats above the page: transparent at the top, frosted glass once scrolled, with a reading-progress line along the bottom. */
export function Header({ name }: { name: string }) {
  const active = useActiveTab();
  const bar = useRef<HTMLElement>(null);
  useScrollState(bar);
  useHeightVar(bar);
  return (
    <header className="nav" ref={bar}>
      <div className="nav-in">
        <Link className="brand" to="/">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4z" fill="var(--accent)" /></svg>
          <span id="brand-name">{name}</span>
        </Link>
        <nav className="nav-tabs" aria-label="Main">
          {NAV_TABS.map((t) => (
            <Link key={t.id} className="link" to={t.to} aria-current={t.id === active ? (t.section ? 'location' : 'page') : undefined}>{t.label}</Link>
          ))}
        </nav>
        <ThemeButton />
      </div>
      <div className="nav-progress" aria-hidden="true"></div>
    </header>
  );
}
