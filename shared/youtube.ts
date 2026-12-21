import type { YouTubeKind } from './content';

export type YouTubeLink = { kind: YouTubeKind; id: string; url: string };

const YT_ID = /^[A-Za-z0-9_-]{6,64}$/;

/**
 * Reads a YouTube address: watch, youtu.be, embed, shorts, live or playlist. Anything with a list= becomes a playlist.
 * Returns null for other sites and for links without a usable id. Used by the server to store links, and by the admin to explain them.
 */
export function parseYouTube(v: unknown): YouTubeLink | null {
  const raw = typeof v === 'string' ? v.replace(/\u0000/g, '').trim().slice(0, 300) : '';
  if (!raw) return null;
  let u: URL;
  try { u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : 'https://' + raw); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  let vid = '';
  if (host === 'youtu.be') vid = u.pathname.slice(1).split('/')[0] ?? '';
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') vid = u.searchParams.get('v') || '';
    else { const m = /^\/(?:embed|shorts|live|v)\/([^/?]+)/.exec(u.pathname); if (m) vid = m[1] ?? ''; }
    if (!vid && u.pathname !== '/playlist' && u.pathname !== '/embed/videoseries') return null;
  } else return null;
  const list = u.searchParams.get('list') || '';
  if (YT_ID.test(list)) return { kind: 'playlist', id: list, url: 'https://www.youtube.com/playlist?list=' + list };
  if (YT_ID.test(vid)) return { kind: 'video', id: vid, url: 'https://www.youtube.com/watch?v=' + vid };
  return null;
}
