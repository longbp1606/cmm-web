import { Link, toggleTheme } from './lib.js';

export function ThemeButton() {
  return <button className="btn icon-btn" id="theme" type="button" aria-label="Toggle light and dark theme" onClick={function () { toggleTheme('annex-theme'); }}>◐</button>;
}

/* The top bar. On the home page the section links jump within the page; elsewhere they go back to it. */
export function SiteNav({ name, home }) {
  var p = home ? '' : '/';
  return (
    <header className="nav">
      <div className="nav-in">
        <Link className="brand" to={home ? '#top' : '/'}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4z" fill="var(--accent)" /></svg>
          <span id="brand-name">{name}</span>
        </Link>
        {!home && <Link className="link" to="/">Home</Link>}
        <Link className="link" to={p + '#gallery'}>Gallery</Link>
        <Link className="link" to={p + '#events'}>Calendar</Link>
        <Link className="link" to="/upcoming">Upcoming</Link>
        <Link className="link" to="/talent">Talent</Link>
        {home && <Link className="link" to="#faq">FAQ</Link>}
        <ThemeButton />
      </div>
      <div className="stripe" aria-hidden="true"></div>
    </header>
  );
}

var X_URL = 'https://x.com/holofancmm';
export function Footer({ text }) {
  return (
    <footer>
      <p className="social">
        <a className="social-x" href={X_URL} target="_blank" rel="noopener noreferrer" aria-label="Follow us on X (opens in a new tab)" title="X">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path fill="currentColor" d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" /></svg>
        </a>
      </p>
      <p>{text}</p>
      <p className="copy">© 2026 Community MikoMask</p>
    </footer>
  );
}
