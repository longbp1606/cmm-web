import { useEffect, useState, type AnchorHTMLAttributes, type MouseEvent } from 'react';
import type { Content, SiteEvent } from '../shared/content';

export { makeArt } from './art';

/* ---------- theme ---------- */
/** The localStorage key that remembers each design's light or dark choice. */
export type ThemeKey = 'annex-theme' | 'eve-theme';

/** Runs apply() inside a view transition, so the new theme is revealed by the growing mask in theme-fx.css. */
export function themeSwitch(apply: () => void): void {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce || typeof document.startViewTransition !== 'function') { apply(); return; }
  try { document.startViewTransition(apply); } catch { apply(); }
}
export function applyStoredTheme(key: ThemeKey): void {
  try { const t = localStorage.getItem(key); if (t) document.documentElement.setAttribute('data-theme', t); } catch { /* storage blocked */ }
}
export function toggleTheme(key: ThemeKey): void {
  const root = document.documentElement;
  let cur = root.getAttribute('data-theme');
  if (!cur) cur = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  const next = cur === 'dark' ? 'light' : 'dark';
  themeSwitch(() => { root.setAttribute('data-theme', next); });
  try { localStorage.setItem(key, next); } catch { /* storage blocked */ }
}

/* ---------- content from the server ---------- */
let cache: Promise<Content> | null = null;
export function loadContent(): Promise<Content> {
  if (!cache) {
    cache = fetch('/api/content', { credentials: 'same-origin' })
      .then((r) => { if (!r.ok) throw new Error('load'); return r.json() as Promise<Content>; })
      .catch((e: unknown) => { cache = null; throw e; });
  }
  return cache;
}
export type ContentState = { C: Content | null; err: boolean };
export function useContent(): ContentState {
  const [v, set] = useState<ContentState>({ C: null, err: false });
  useEffect(() => {
    let live = true;
    loadContent().then((C) => { if (live) set({ C, err: false }); }).catch(() => { if (live) set({ C: null, err: true }); });
    return () => { live = false; };
  }, []);
  return v;
}

/* ---------- tiny router (History API) ---------- */
export function cleanPath(p: string): string { p = p || '/'; return p.length > 1 ? p.replace(/\/+$/, '') : p; }
export function cssFor(path: string): string { return cleanPath(path) === '/alternative' ? '/alt.css' : '/style.css'; }
/* Security headers (CSP, referrer policy) come with the page load. Talent needs the YouTube allowances and the other pages must not have them, so crossing into or out of Talent is a normal page load. */
function pageGroup(path: string): 'alt' | 'talent' | 'main' { const p = cleanPath(path); return p === '/alternative' ? 'alt' : p === '/talent' ? 'talent' : 'main'; }
export function needsReload(a: string, b: string): boolean { return pageGroup(a) !== pageGroup(b); }
const prefersReducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;
export function scrollToHash(hash: string): void {
  if (!hash || hash.length < 2) { window.scrollTo(0, 0); return; }
  const el = document.getElementById(decodeURIComponent(hash.slice(1)));
  if (el) el.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
}
function startOfDay(d: Date): number { return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }
/** "Tomorrow", "In 3 days", "In 2 weeks"… */
export function relative(start: Date): string {
  const now = new Date();
  if (start.getTime() <= now.getTime()) return 'Happening now';
  const days = Math.round((startOfDay(start) - startOfDay(now)) / 864e5);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days < 14) return 'In ' + days + ' days';
  if (days < 60) return 'In ' + Math.round(days / 7) + ' weeks';
  return 'In ' + Math.round(days / 30) + ' months';
}
/** The Upcoming page lists events that have not started yet, plus ones that began in the last 3 hours. */
export function isUpcoming(e: SiteEvent): boolean { return new Date(e.start).getTime() >= Date.now() - 3 * 3600e3; }
export function usePath(): string {
  const [p, set] = useState(cleanPath(location.pathname));
  useEffect(() => {
    const f = () => { set(cleanPath(location.pathname)); };
    window.addEventListener('popstate', f); window.addEventListener('app-navigate', f);
    return () => { window.removeEventListener('popstate', f); window.removeEventListener('app-navigate', f); };
  }, []);
  return p;
}
/** Moves to `u` without a reload. The caller has already checked it stays on this site and in the same page group. */
function pushRoute(u: URL): void {
  const same = cleanPath(u.pathname) === cleanPath(location.pathname);
  history.pushState(null, '', u.pathname + u.search + u.hash);
  if (!same) window.dispatchEvent(new Event('app-navigate'));
  requestAnimationFrame(() => { scrollToHash(u.hash); });
}
/** Go to another page of the site without a reload (same rules as Link). */
export function navigate(to: string): void {
  const u = new URL(to, location.href);
  if (u.origin !== location.origin || needsReload(u.pathname, location.pathname)) { location.href = to; return; }
  pushRoute(u);
}
export type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & { to: string };
/** A link that changes page without a reload. Going to or from Talent or the Alternative page is a normal page load. */
export function Link({ to, onClick, children, ...rest }: LinkProps) {
  function click(e: MouseEvent<HTMLAnchorElement>) {
    if (onClick) onClick(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const u = new URL(to, location.href);
    if (u.origin !== location.origin || needsReload(u.pathname, location.pathname)) return;
    e.preventDefault();
    pushRoute(u);
  }
  return <a {...rest} href={to} onClick={click}>{children}</a>;
}
