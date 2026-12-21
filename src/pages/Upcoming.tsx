import { useEffect } from 'react';
import type { Content } from '../../shared/content';
import { Link, isUpcoming, relative, scrollToHash } from '../lib';
import { Header, Footer } from '../shared';

export default function Upcoming({ C }: { C: Content }) {
  const name = C.site.name;
  useEffect(() => { document.title = 'Upcoming events · ' + name; }, [name]);
  useEffect(() => { if (location.hash) scrollToHash(location.hash); }, []);
  const list = C.events.filter(isUpcoming).sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
  return (
    <>
      <Header name={name} />
      <main className="wrap">
        <section className="up-hero" aria-labelledby="up-h">
          <p className="eyebrow">Upcoming</p>
          <h1 id="up-h">What is coming up</h1>
          <p className="lead">Times are shown in your own time zone.</p>
        </section>
        <div className="up-list">
          {list.map((ev) => {
            const d = new Date(ev.start);
            return (
              <article className="event" id={'ev-' + ev.id} key={ev.id}>
                <div className="date"><b>{d.getDate()}</b><span>{d.toLocaleDateString(undefined, { month: 'short' })}</span></div>
                <div>
                  <h2 className="up-title">{ev.link ? <a className="up-link" href={ev.link} target="_blank" rel="noopener noreferrer" title="Opens in a new tab">{ev.title} <span aria-hidden="true">↗</span></a> : ev.title}</h2>
                  {ev.desc && <p>{ev.desc}</p>}
                  <p className="when">{d.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }) + ' · ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) + (ev.place ? ' · ' + ev.place : '')}</p>
                  <span className="rel">{relative(d)}</span>
                </div>
              </article>
            );
          })}
        </div>
        {list.length === 0 && <div className="empty up-empty">No events are scheduled right now. Check back soon.</div>}
        <div className="up-actions">
          <Link className="btn" to="/">&larr; Back to the site</Link>
          <Link className="btn" to="/#events">Open the calendar</Link>
        </div>
        <Footer text={C.site.footer} />
      </main>
    </>
  );
}
