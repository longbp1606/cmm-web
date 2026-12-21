import { toggleTheme } from '../lib';

/** Switches the main pages between light and dark. */
export function ThemeButton() {
  return <button className="btn icon-btn" id="theme" type="button" aria-label="Toggle light and dark theme" onClick={() => { toggleTheme('annex-theme'); }}>◐</button>;
}
