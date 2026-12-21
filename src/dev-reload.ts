/*
 * Live reload for files Vite does not bundle. Used only by `npm run dev`: import.meta.hot does not exist in the built site,
 * so all of this is left out of it. The events come from the cmm-dev-backend plugin in vite.config.mts.
 */

/** Payload of 'cmm:public-changed': the changed file, relative to public/, with forward slashes (e.g. "style.css"). */
type PublicChange = { file: string };

/**
 * Stylesheets in public/ are swapped in place, without a reload, so nothing on the page is lost (form input, scroll position,
 * an open dialog). Other public files (images) reload the page when `reloadOnOther` is set.
 * `reloadOnContent` also reloads the page when data/content.json changes.
 */
export function liveReload(opts: { reloadOnContent: boolean; reloadOnOther: boolean }): void {
  const hot = import.meta.hot;
  if (!hot) return;
  hot.on('cmm:public-changed', ({ file }: PublicChange) => {
    if (file.endsWith('.css')) { swapCss('/' + file); return; }
    if (opts.reloadOnOther) location.reload();
  });
  if (opts.reloadOnContent) hot.on('cmm:content-changed', () => { location.reload(); });
}

/** Replaces each <link> to `href` with a fresh copy, and removes the old one once the new one has loaded (no flash of unstyled page). */
function swapCss(href: string): void {
  document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]').forEach((old) => {
    if (new URL(old.href, location.href).pathname !== href) return;
    const fresh = old.cloneNode() as HTMLLinkElement;
    fresh.href = href + '?t=' + Date.now();
    fresh.onload = fresh.onerror = () => { old.remove(); };
    old.after(fresh);
  });
}
