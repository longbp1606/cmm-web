import { createRoot } from 'react-dom/client';
import { applyStoredTheme, cleanPath, cssFor, usePath, useContent } from './lib.js';
import Home from './pages/Home.jsx';
import Upcoming from './pages/Upcoming.jsx';
import Talent from './pages/Talent.jsx';
import Alternative from './pages/Alternative.jsx';

function App() {
  var path = usePath(), s = useContent();
  if (s.err) return <main className="wrap"><p className="lead">The site could not load. Please refresh.</p></main>;
  if (!s.C) return <main className="wrap"><p className="lead">Loading…</p></main>;
  if (path === '/upcoming') return <Upcoming C={s.C} />;
  if (path === '/talent') return <Talent C={s.C} />;
  if (path === '/alternative') return <Alternative C={s.C} />;
  return <Home C={s.C} />;
}

/* Each design has its own stylesheet, so load the right one before the first paint. */
function loadCss(href) {
  return new Promise(function (resolve) {
    if (document.querySelector('link[rel="stylesheet"][href="' + href + '"]')) return resolve();
    var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href;
    l.onload = l.onerror = function () { resolve(); };
    document.head.appendChild(l);
    setTimeout(resolve, 4000);
  });
}

var route = cleanPath(location.pathname);
applyStoredTheme(route === '/alternative' ? 'eve-theme' : 'annex-theme');
loadCss(cssFor(route)).then(function () { createRoot(document.getElementById('root')).render(<App />); });
