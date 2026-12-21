import { useEffect, useRef, useState } from 'react';
import type { Content, Talent as TalentPage, TalentItem } from '../../shared/content';
import { Link, makeArt } from '../lib';
import { Header, Footer } from '../shared';

/* ---------- the parts of the YouTube IFrame Player API this page uses ---------- */
type YTPlaylistRequest = { listType: 'playlist'; list: string; index?: number };
interface YTPlayer {
  getPlaylist(): string[] | null;
  cuePlaylist(req: YTPlaylistRequest): void;
  setShuffle(on: boolean): void;
  playVideoAt(index: number): void;
  destroy(): void;
}
type YTStateEvent = { data: number; target: YTPlayer };
type YTPlayerOptions = {
  host?: string; width?: string; height?: string;
  playerVars?: Record<string, string | number>;
  events?: { onStateChange?: (e: YTStateEvent) => void };
};
declare global {
  interface Window {
    YT?: { Player: new (el: HTMLElement, opts: YTPlayerOptions) => YTPlayer };
    onYouTubeIframeAPIReady?: () => void;
  }
}
const YT_CUED = 5;

const ALLOW = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
function embedSrc(t: TalentItem): string {
  return t.kind === 'playlist'
    ? 'https://www.youtube-nocookie.com/embed/videoseries?list=' + encodeURIComponent(t.vid) + '&rel=0&playsinline=1'
    : 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(t.vid) + '?rel=0&playsinline=1';
}
function PlainFrame({ t, title }: { t: TalentItem; title: string }) {
  return <iframe src={embedSrc(t)} title={title} allow={ALLOW} allowFullScreen referrerPolicy="strict-origin-when-cross-origin"></iframe>;
}

/* ---------- YouTube player API (playlists only) ---------- */
/** 0 not requested, 1 loading, 2 ready, 3 failed */
let apiState: 0 | 1 | 2 | 3 = 0;
const queue: { ok: () => void; fail: () => void }[] = [];
function withApi(ok: () => void, fail: () => void): void {
  if (window.YT && window.YT.Player) return ok();
  queue.push({ ok, fail });
  if (apiState) return;
  apiState = 1;
  window.onYouTubeIframeAPIReady = () => { apiState = 2; queue.splice(0).forEach((q) => { q.ok(); }); };
  const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api';
  s.onerror = () => { apiState = 3; queue.splice(0).forEach((q) => { q.fail(); }); };
  document.head.appendChild(s);
}

/** A playlist opens on a different random video every time the page loads, and the Shuffle button picks another one. */
function PlaylistPlayer({ t }: { t: TalentItem }) {
  const box = useRef<HTMLDivElement>(null), playerRef = useRef<YTPlayer | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'fallback'>('loading');
  useEffect(() => {
    let dead = false, stage = 0;
    const el = box.current;
    function fallback() { if (!dead) setStatus('fallback'); }
    withApi(() => {
      if (dead || !el || !window.YT) return;
      try {
        const holder = document.createElement('div'); el.appendChild(holder);   // the player replaces this node, so React never owns it
        playerRef.current = new window.YT.Player(holder, {
          host: 'https://www.youtube-nocookie.com', width: '100%', height: '100%',
          playerVars: { listType: 'playlist', list: t.vid, rel: 0, playsinline: 1 },
          events: {
            onStateChange(e) {
              if (e.data !== YT_CUED) return;
              if (stage === 0) {
                stage = 1;
                const ids = e.target.getPlaylist ? e.target.getPlaylist() : null;
                if (ids && ids.length > 1) e.target.cuePlaylist({ listType: 'playlist', list: t.vid, index: Math.floor(Math.random() * ids.length) });
                else stage = 2;
              } else if (stage === 1) { stage = 2; e.target.setShuffle(true); }   // shuffled order for what plays next
            }
          }
        });
        setStatus('ready');
      } catch { fallback(); }
    }, fallback);
    return () => {
      dead = true;
      try { playerRef.current?.destroy(); } catch { /* ignore */ }
      playerRef.current = null;
      if (el) el.innerHTML = '';
    };
  }, [t.vid]);
  function shuffleNow() {
    const p = playerRef.current; if (!p || !p.getPlaylist) return;
    const ids = p.getPlaylist() || [];
    p.setShuffle(true);
    p.playVideoAt(ids.length ? Math.floor(Math.random() * ids.length) : 0);
  }
  return (
    <>
      <div className="tal-player" aria-label={'Video of ' + t.name}>
        {status === 'loading' && <div className="tal-wait">Loading video…</div>}
        {status === 'fallback' ? <PlainFrame t={t} title={t.name + ' playlist'} /> : <div ref={box} className="tal-yt-box"></div>}
      </div>
      <div className="tal-actions">
        {status === 'ready' && <button className="btn tal-shuffle" type="button" onClick={shuffleNow}>⤮ Shuffle</button>}
        <a className="tal-yt" href={t.youtube} target="_blank" rel="noopener noreferrer">Open on YouTube ↗</a>
      </div>
    </>
  );
}

/** A "hololive friends with u" plush photo (saved as <name>-fwu.png/jpg). The figure sits small on a card, so it is shown zoomed in. */
const isFwu = (src: string): boolean => /-fwu\.(png|jpg|webp)$/.test(src);

function birthday(t: TalentItem): string {
  const p = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t.birthday || ''); if (!p) return '';
  return new Date(2000, +p[2]! - 1, +p[3]!).toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
}

function Portfolio({ t }: { t: TalentItem }) {
  const img = t.image || makeArt(t.id, '');
  const bday = birthday(t);
  return (
    <>
      <header className="tal-head">
        <span className={'tal-photo big' + (isFwu(t.image) ? ' fwu' : '')}><img src={img} alt="" /></span>
        <div><h2 id="tal-name">{t.name}</h2>{t.generation && <p className="tal-role">{t.generation}</p>}{bday && <p className="tal-bday">Birthday: {bday}</p>}</div>
      </header>
      {t.bio && <p className="tal-bio">{t.bio}</p>}
      {t.kind === 'playlist' && <PlaylistPlayer t={t} />}
      {t.kind === 'video' && (
        <>
          <div className="tal-player" aria-label={'Video of ' + t.name}><PlainFrame t={t} title={t.name + ' video'} /></div>
          <div className="tal-actions"><a className="tal-yt" href={t.youtube} target="_blank" rel="noopener noreferrer">Open on YouTube ↗</a></div>
        </>
      )}
      {!t.kind && <p className="tal-none">No video added yet.</p>}
    </>
  );
}

export default function Talent({ C }: { C: Content }) {
  const T: TalentPage = C.talent || { title: 'Talent', intro: '', items: [] };
  const [open, setOpen] = useState<number | null>(null);            // index of the open portfolio
  const [gen, setGen] = useState('');
  const dlg = useRef<HTMLDialogElement>(null), lastIcon = useRef<HTMLElement | null>(null);

  useEffect(() => { document.title = T.title + ' · ' + C.site.name; }, [T.title, C.site.name]);
  /* a link like /talent#tl2 opens that person's portfolio */
  useEffect(() => {
    function fromHash() {
      const hit = T.items.findIndex((t) => t.id === location.hash.slice(1));
      if (hit >= 0) { lastIcon.current = document.querySelector<HTMLElement>('.tal-icon[data-i="' + hit + '"]'); setOpen(hit); }
    }
    fromHash(); window.addEventListener('hashchange', fromHash);
    return () => { window.removeEventListener('hashchange', fromHash); };
  }, []);
  useEffect(() => {
    const d = dlg.current; if (!d || open == null) return;
    if (!d.open) d.showModal();
    const item = T.items[open];
    if (item && history.replaceState) history.replaceState(null, '', '#' + item.id);
  }, [open]);
  function closed() {
    setOpen(null);                                                    // removes the player, which also stops the video
    if (history.replaceState) history.replaceState(null, '', location.pathname + location.search);
    lastIcon.current?.focus();
  }

  const gens: string[] = []; T.items.forEach((t) => { if (t.generation && !gens.includes(t.generation)) gens.push(t.generation); });
  const t = open != null ? T.items[open] : undefined;
  return (
    <>
      <Header name={C.site.name} />
      <main className="wrap">
        <section className="up-hero" aria-labelledby="t-h">
          <p className="eyebrow">Talent</p>
          <h1 id="t-h">{T.title}</h1>
          {T.intro && <p className="lead">{T.intro}</p>}
        </section>

        {gens.length > 1 && (
          <div className="chips tal-filter" role="group" aria-label="Filter by generation">
            {['All', ...gens].map((g, k) => { const v = k ? g : ''; return <button key={g} className="chip" type="button" aria-pressed={gen === v} onClick={() => { setGen(v); }}>{g}</button>; })}
          </div>
        )}
        <ul className="tal-grid" aria-label="People">
          {T.items.map((p, i) => (
            <li key={p.id} hidden={!!gen && p.generation !== gen}>
              <button className="tal-icon" type="button" data-i={i} title={p.name} aria-label={p.name + (p.generation ? ', ' + p.generation : '') + '. Open portfolio'}
                onClick={(e) => { lastIcon.current = e.currentTarget; setOpen(i); }}>
                <img className={isFwu(p.image) ? 'fwu' : undefined} src={p.image || makeArt(p.id, '')} alt="" />
              </button>
            </li>
          ))}
        </ul>
        {T.items.length > 0 && <p className="tal-hint">Select a picture to open their portfolio.</p>}
        <dialog className="tal-dialog" ref={dlg} aria-labelledby="tal-name" onClose={closed}
          onClick={(e) => { if (e.target === dlg.current) dlg.current.close(); }}>
          {t && (
            <div className="tal-body">
              <button className="tal-close btn icon-btn" type="button" aria-label="Close" onClick={() => { dlg.current?.close(); }}>✕</button>
              <Portfolio key={t.id} t={t} />
            </div>
          )}
        </dialog>
        {T.items.length === 0 && <div className="empty up-empty">No one has been added yet. Check back soon.</div>}

        <div className="up-actions"><Link className="btn" to="/">&larr; Back to the site</Link></div>
        <Footer text={C.site.footer} />
      </main>
    </>
  );
}
