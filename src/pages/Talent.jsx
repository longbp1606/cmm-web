import { useEffect, useRef, useState } from 'react';
import { Link, makeArt } from '../lib.js';
import { SiteNav, Footer } from '../shared.jsx';

var ALLOW = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
function embedSrc(t) {
  return t.kind === 'playlist'
    ? 'https://www.youtube-nocookie.com/embed/videoseries?list=' + encodeURIComponent(t.vid) + '&rel=0&playsinline=1'
    : 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(t.vid) + '?rel=0&playsinline=1';
}
function PlainFrame({ t, title }) {
  return <iframe src={embedSrc(t)} title={title} allow={ALLOW} allowFullScreen referrerPolicy="strict-origin-when-cross-origin"></iframe>;
}

/* ---------- YouTube player API (playlists only) ---------- */
var apiState = 0, queue = [];
function withApi(ok, fail) {
  if (window.YT && window.YT.Player) return ok();
  queue.push({ ok: ok, fail: fail });
  if (apiState) return;
  apiState = 1;
  window.onYouTubeIframeAPIReady = function () { apiState = 2; queue.splice(0).forEach(function (q) { q.ok(); }); };
  var s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api';
  s.onerror = function () { apiState = 3; queue.splice(0).forEach(function (q) { q.fail(); }); };
  document.head.appendChild(s);
}

/* A playlist opens on a different random video every time the page loads, and the Shuffle button picks another one. */
function PlaylistPlayer({ t }) {
  var box = useRef(null), playerRef = useRef(null);
  var s = useState('loading'), status = s[0], setStatus = s[1];    // loading | ready | fallback
  useEffect(function () {
    var dead = false, stage = 0, el = box.current, holder = null;
    function fallback() { if (!dead) setStatus('fallback'); }
    withApi(function () {
      if (dead) return;
      try {
        holder = document.createElement('div'); el.appendChild(holder);   // the player replaces this node, so React never owns it
        playerRef.current = new window.YT.Player(holder, {
          host: 'https://www.youtube-nocookie.com', width: '100%', height: '100%',
          playerVars: { listType: 'playlist', list: t.vid, rel: 0, playsinline: 1 },
          events: {
            onStateChange: function (e) {
              if (e.data !== 5) return;                                   // 5 = cued and ready
              if (stage === 0) {
                stage = 1;
                var ids = e.target.getPlaylist ? e.target.getPlaylist() : null;
                if (ids && ids.length > 1) e.target.cuePlaylist({ listType: 'playlist', list: t.vid, index: Math.floor(Math.random() * ids.length) });
                else stage = 2;
              } else if (stage === 1) { stage = 2; e.target.setShuffle(true); }   // shuffled order for what plays next
            }
          }
        });
        setStatus('ready');
      } catch (err) { fallback(); }
    }, fallback);
    return function () {
      dead = true;
      try { if (playerRef.current && playerRef.current.destroy) playerRef.current.destroy(); } catch (e) { /* ignore */ }
      playerRef.current = null; el.innerHTML = '';
    };
  }, [t.vid]);
  function shuffleNow() {
    var p = playerRef.current; if (!p || !p.getPlaylist) return;
    var ids = p.getPlaylist() || [];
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

function birthday(t) {
  var p = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t.birthday || ''); if (!p) return '';
  return new Date(2000, +p[2] - 1, +p[3]).toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
}

function Portfolio({ t }) {
  var img = t.image || makeArt(t.id, '');
  return (
    <>
      <header className="tal-head">
        <img className="tal-photo big" src={img} alt="" />
        <div><h2 id="tal-name">{t.name}</h2>{t.generation && <p className="tal-role">{t.generation}</p>}{birthday(t) && <p className="tal-bday">Birthday: {birthday(t)}</p>}</div>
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

export default function Talent({ C }) {
  var T = C.talent || { title: 'Talent', intro: '', items: [] };
  var os = useState(null), open = os[0], setOpen = os[1];            // index of the open portfolio
  var gs = useState(''), gen = gs[0], setGen = gs[1];
  var dlg = useRef(null), lastIcon = useRef(null);

  useEffect(function () { document.title = T.title + ' · ' + C.site.name; }, [T.title, C.site.name]);
  /* a link like /talent#tl2 opens that person's portfolio */
  useEffect(function () {
    function fromHash() {
      var hit = T.items.findIndex(function (t) { return t.id === location.hash.slice(1); });
      if (hit >= 0) { lastIcon.current = document.querySelector('.tal-icon[data-i="' + hit + '"]'); setOpen(hit); }
    }
    fromHash(); window.addEventListener('hashchange', fromHash);
    return function () { window.removeEventListener('hashchange', fromHash); };
  }, []);
  useEffect(function () {
    var d = dlg.current; if (!d) return;
    if (open != null && !d.open) d.showModal();
    if (open != null && history.replaceState) history.replaceState(null, '', '#' + T.items[open].id);
  }, [open]);
  function closed() {
    setOpen(null);                                                    // removes the player, which also stops the video
    if (history.replaceState) history.replaceState(null, '', location.pathname + location.search);
    if (lastIcon.current && lastIcon.current.focus) lastIcon.current.focus();
  }

  var gens = []; T.items.forEach(function (t) { if (t.generation && gens.indexOf(t.generation) < 0) gens.push(t.generation); });
  var t = open != null ? T.items[open] : null;
  return (
    <>
      <SiteNav name={C.site.name} />
      <main className="wrap">
        <section className="up-hero" aria-labelledby="t-h">
          <p className="eyebrow">Talent</p>
          <h1 id="t-h">{T.title}</h1>
          {T.intro && <p className="lead">{T.intro}</p>}
        </section>

        {gens.length > 1 && (
          <div className="chips tal-filter" role="group" aria-label="Filter by generation">
            {['All'].concat(gens).map(function (g, k) { var v = k ? g : ''; return <button key={g} className="chip" type="button" aria-pressed={gen === v} onClick={function () { setGen(v); }}>{g}</button>; })}
          </div>
        )}
        <ul className="tal-grid" aria-label="People">
          {T.items.map(function (p, i) {
            return (
              <li key={p.id} hidden={!!gen && p.generation !== gen}>
                <button className="tal-icon" type="button" data-i={i} title={p.name} aria-label={p.name + (p.generation ? ', ' + p.generation : '') + '. Open portfolio'}
                  onClick={function (e) { lastIcon.current = e.currentTarget; setOpen(i); }}>
                  <img src={p.image || makeArt(p.id, '')} alt="" />
                </button>
              </li>
            );
          })}
        </ul>
        {T.items.length > 0 && <p className="tal-hint">Select a picture to open their portfolio.</p>}
        <dialog className="tal-dialog" ref={dlg} aria-labelledby="tal-name" onClose={closed}
          onClick={function (e) { if (e.target === dlg.current) dlg.current.close(); }}>
          {t && (
            <div className="tal-body">
              <button className="tal-close btn icon-btn" type="button" aria-label="Close" onClick={function () { dlg.current.close(); }}>✕</button>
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
