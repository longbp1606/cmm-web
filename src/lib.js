import { useEffect, useState } from 'react';

/* ---------- sample artwork (used until real pictures are uploaded) ---------- */
function rng(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function hash(s) { var x = 7; for (var i = 0; i < s.length; i++) x = (x * 31 + s.charCodeAt(i)) | 0; return Math.abs(x); }
var RATIOS = [1.25, 1, 1.4, .85, 1.15, 1.3, .9, 1.1];
export function makeArt(seedText, cat) {
  var seed = hash(String(seedText)), ratio = RATIOS[seed % 8], r = rng(seed * 7919 + 13), w = 400, h = Math.round(w * ratio);
  var hue = [188, 198, 208, 218, 228, 326, 48][Math.floor(r() * 7)], h2 = (hue + 40 + Math.floor(r() * 60)) % 360;
  var s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w + ' ' + h + '"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="hsl(' + hue + ',55%,14%)"/><stop offset="1" stop-color="hsl(' + h2 + ',60%,34%)"/></linearGradient></defs><rect width="' + w + '" height="' + h + '" fill="url(#g)"/>';
  for (var i = 0; i < 40; i++) s += '<circle cx="' + (r() * w).toFixed(1) + '" cy="' + (r() * h * .6).toFixed(1) + '" r="' + (r() * 1.6 + .3).toFixed(2) + '" fill="#fff" opacity="' + (r() * .7 + .2).toFixed(2) + '"/>';
  var mx = (w * (.25 + r() * .5)).toFixed(0), my = (h * (.2 + r() * .2)).toFixed(0), mr = (40 + r() * 40).toFixed(0);
  s += '<circle cx="' + mx + '" cy="' + my + '" r="' + (mr * 1.7) + '" fill="hsl(' + h2 + ',80%,75%)" opacity=".12"/><circle cx="' + mx + '" cy="' + my + '" r="' + mr + '" fill="hsl(' + ((hue + 20) % 360) + ',90%,88%)"/>';
  var layers = cat === 'Crafts' ? 3 : 4;
  for (var l = 0; l < layers; l++) {
    var y = h * (.55 + l * .12), amp = 8 + r() * 14, k = 1 + r() * 2, d = 'M0 ' + h + ' L0 ' + y.toFixed(1);
    for (var x = 0; x <= w; x += 20) d += ' L' + x + ' ' + (y + Math.sin(x / w * Math.PI * 2 * k + l) * amp).toFixed(1);
    d += ' L' + w + ' ' + h + ' Z';
    s += '<path d="' + d + '" fill="hsl(' + ((hue + l * 25) % 360) + ',45%,' + (10 + l * 7) + '%)" opacity=".92"/>';
  }
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s + '</svg>');
}

/* ---------- theme ---------- */
/* Runs apply() inside a view transition, so the new theme is revealed by the growing mask in theme-fx.css. */
export function themeSwitch(apply) {
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce || typeof document.startViewTransition !== 'function') { apply(); return; }
  try { document.startViewTransition(apply); } catch (e) { apply(); }
}
export function applyStoredTheme(key) {
  try { var t = localStorage.getItem(key); if (t) document.documentElement.setAttribute('data-theme', t); } catch (e) { /* storage blocked */ }
}
export function toggleTheme(key) {
  var root = document.documentElement, cur = root.getAttribute('data-theme');
  if (!cur) cur = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  var next = cur === 'dark' ? 'light' : 'dark';
  themeSwitch(function () { root.setAttribute('data-theme', next); });
  try { localStorage.setItem(key, next); } catch (e) { /* storage blocked */ }
}

/* ---------- content from the server ---------- */
var cache = null;
export function loadContent() {
  if (!cache) cache = fetch('/api/content', { credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw new Error('load'); return r.json(); }).catch(function (e) { cache = null; throw e; });
  return cache;
}
export function useContent() {
  var s = useState({ C: null, err: false }), v = s[0], set = s[1];
  useEffect(function () {
    var live = true;
    loadContent().then(function (C) { if (live) set({ C: C, err: false }); }).catch(function () { if (live) set({ C: null, err: true }); });
    return function () { live = false; };
  }, []);
  return v;
}

/* ---------- tiny router (History API) ---------- */
export function cleanPath(p) { p = p || '/'; return p.length > 1 ? p.replace(/\/+$/, '') : p; }
export function cssFor(path) { return cleanPath(path) === '/alternative' ? '/alt.css' : '/style.css'; }
/* Security headers (CSP, referrer policy) come with the page load. Talent needs the YouTube allowances and the other pages must not have them, so crossing into or out of Talent is a normal page load. */
function pageGroup(path) { var p = cleanPath(path); return p === '/alternative' ? 'alt' : p === '/talent' ? 'talent' : 'main'; }
export function needsReload(a, b) { return pageGroup(a) !== pageGroup(b); }
export function scrollToHash(hash) {
  if (!hash || hash.length < 2) { window.scrollTo(0, 0); return; }
  var el = document.getElementById(decodeURIComponent(hash.slice(1)));
  if (el) el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
function startOfDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }
export function relative(start) {
  var now = new Date();
  if (start.getTime() <= now.getTime()) return 'Happening now';
  var days = Math.round((startOfDay(start) - startOfDay(now)) / 864e5);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days < 14) return 'In ' + days + ' days';
  if (days < 60) return 'In ' + Math.round(days / 7) + ' weeks';
  return 'In ' + Math.round(days / 30) + ' months';
}
/* The Upcoming page lists events that have not started yet, plus ones that began in the last 3 hours. */
export function isUpcoming(e) { return new Date(e.start).getTime() >= Date.now() - 3 * 3600e3; }
export function usePath() {
  var s = useState(cleanPath(location.pathname)), p = s[0], set = s[1];
  useEffect(function () {
    function f() { set(cleanPath(location.pathname)); }
    window.addEventListener('popstate', f); window.addEventListener('app-navigate', f);
    return function () { window.removeEventListener('popstate', f); window.removeEventListener('app-navigate', f); };
  }, []);
  return p;
}
/* Go to another page of the site without a reload (same rules as Link). */
export function navigate(to) {
  var u = new URL(to, location.href);
  if (u.origin !== location.origin || needsReload(u.pathname, location.pathname)) { location.href = to; return; }
  var same = cleanPath(u.pathname) === cleanPath(location.pathname);
  history.pushState(null, '', u.pathname + u.search + u.hash);
  if (!same) window.dispatchEvent(new Event('app-navigate'));
  requestAnimationFrame(function () { scrollToHash(u.hash); });
}
/* A link that changes page without a reload. Going to or from the Alternative page (which has its own stylesheet) is a normal page load. */
export function Link(props) {
  var to = props.to, rest = Object.assign({}, props); delete rest.to;
  function onClick(e) {
    if (props.onClick) props.onClick(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var u = new URL(to, location.href);
    if (u.origin !== location.origin || needsReload(u.pathname, location.pathname)) return;
    e.preventDefault();
    var same = cleanPath(u.pathname) === cleanPath(location.pathname);
    history.pushState(null, '', u.pathname + u.search + u.hash);
    if (!same) window.dispatchEvent(new Event('app-navigate'));
    requestAnimationFrame(function () { scrollToHash(u.hash); });
  }
  return <a {...rest} href={to} onClick={onClick}>{props.children}</a>;
}
