/* Sample artwork, used until real pictures are uploaded: a starry night sky with hills, the same picture for the same seed every time. */

function rng(a: number): () => number {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function hash(s: string): number { let x = 7; for (let i = 0; i < s.length; i++) x = (x * 31 + s.charCodeAt(i)) | 0; return Math.abs(x); }
const RATIOS = [1.25, 1, 1.4, .85, 1.15, 1.3, .9, 1.1];
const HUES = [188, 198, 208, 218, 228, 326, 48];

/** An SVG data URL. `seedText` picks the picture (usually an item id); `cat` 'Crafts' draws one hill fewer. */
export function makeArt(seedText: string, cat = ''): string {
  const seed = hash(String(seedText)), ratio = RATIOS[seed % 8]!, r = rng(seed * 7919 + 13), w = 400, h = Math.round(w * ratio);
  const hue = HUES[Math.floor(r() * 7)]!, h2 = (hue + 40 + Math.floor(r() * 60)) % 360;
  let s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w + ' ' + h + '"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="hsl(' + hue + ',55%,14%)"/><stop offset="1" stop-color="hsl(' + h2 + ',60%,34%)"/></linearGradient></defs><rect width="' + w + '" height="' + h + '" fill="url(#g)"/>';
  for (let i = 0; i < 40; i++) s += '<circle cx="' + (r() * w).toFixed(1) + '" cy="' + (r() * h * .6).toFixed(1) + '" r="' + (r() * 1.6 + .3).toFixed(2) + '" fill="#fff" opacity="' + (r() * .7 + .2).toFixed(2) + '"/>';
  const mx = (w * (.25 + r() * .5)).toFixed(0), my = (h * (.2 + r() * .2)).toFixed(0), mr = 40 + r() * 40;
  s += '<circle cx="' + mx + '" cy="' + my + '" r="' + (Number(mr.toFixed(0)) * 1.7) + '" fill="hsl(' + h2 + ',80%,75%)" opacity=".12"/><circle cx="' + mx + '" cy="' + my + '" r="' + mr.toFixed(0) + '" fill="hsl(' + ((hue + 20) % 360) + ',90%,88%)"/>';
  const layers = cat === 'Crafts' ? 3 : 4;
  for (let l = 0; l < layers; l++) {
    const y = h * (.55 + l * .12), amp = 8 + r() * 14, k = 1 + r() * 2;
    let d = 'M0 ' + h + ' L0 ' + y.toFixed(1);
    for (let x = 0; x <= w; x += 20) d += ' L' + x + ' ' + (y + Math.sin(x / w * Math.PI * 2 * k + l) * amp).toFixed(1);
    d += ' L' + w + ' ' + h + ' Z';
    s += '<path d="' + d + '" fill="hsl(' + ((hue + l * 25) % 360) + ',45%,' + (10 + l * 7) + '%)" opacity=".92"/>';
  }
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s + '</svg>');
}
