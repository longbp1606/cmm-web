import { createRoot } from 'react-dom/client';
import './styles/tailwind.css';
import { liveReload } from './dev-reload';
import { applyStoredTheme, cleanPath, cssFor, usePath, useContent } from './lib';
import Home from './pages/Home';
import Upcoming from './pages/Upcoming';
import Talent from './pages/Talent';
import Alternative from './pages/Alternative';

function App() {
  const path = usePath(), s = useContent();
  if (s.err) return <main className="wrap"><p className="lead">The site could not load. Please refresh.</p></main>;
  if (!s.C) return <main className="wrap"><p className="lead">Loading…</p></main>;
  if (path === '/upcoming') return <Upcoming C={s.C} />;
  if (path === '/talent') return <Talent C={s.C} />;
  if (path === '/alternative') return <Alternative C={s.C} />;
  return <Home C={s.C} />;
}

/** Each design has its own stylesheet, so load the right one before the first paint. */
function loadCss(href: string): Promise<void> {
  return new Promise((resolve) => {
    if (document.querySelector('link[rel="stylesheet"][href="' + href + '"]')) return resolve();
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href;
    l.onload = l.onerror = () => { resolve(); };
    document.head.appendChild(l);
    setTimeout(resolve, 4000);
  });
}

const route = cleanPath(location.pathname);
applyStoredTheme(route === '/alternative' ? 'eve-theme' : 'annex-theme');
void loadCss(cssFor(route)).then(() => { createRoot(document.getElementById('root')!).render(<App />); });

/* npm run dev only: show changes to public/ files and data/content.json without a manual refresh */
liveReload({ reloadOnContent: true, reloadOnOther: true });
