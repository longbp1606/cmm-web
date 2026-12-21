/*
 * npm run build:static: turns the built site into a read-only static site for hosts that cannot run the Node server (Vercel).
 *
 * After `npm run build`, dist/ holds the pages but no data. This adds what the pages ask the server for:
 *   dist/api/content.json   the content from data/content.json, cleaned exactly as the server would serve it
 *   dist/uploads/...        only the pictures that content points to
 * vercel.json then maps /api/content and the page addresses onto these files.
 *
 * The admin needs the server (login, saving, uploads), so dist/admin.html is removed: /admin is a 404 on a static host.
 * data/admin.json, pending submissions and unused uploads are never copied.
 */
import fs from 'node:fs';
import path from 'node:path';
import { findRoot } from './root';
import { cleanContent, usedImages } from './server';

const ROOT = findRoot(__dirname);
const DATA = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
const DIST = path.join(ROOT, 'dist');
const NAME_RE = /^[a-z0-9][a-z0-9_-]{0,79}\.(png|jpg|gif|webp)$/;   // the same names the server agrees to serve

if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html is missing. Run "npm run build" first.');
  process.exit(1);
}

const stored: unknown = JSON.parse(fs.readFileSync(path.join(DATA, 'content.json'), 'utf8'));
const content = cleanContent(stored, Number((stored as { rev?: unknown }).rev) || 1);

fs.mkdirSync(path.join(DIST, 'api'), { recursive: true });
fs.writeFileSync(path.join(DIST, 'api', 'content.json'), JSON.stringify(content));

const out = path.join(DIST, 'uploads');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
let copied = 0;
const missing: string[] = [];
for (const name of usedImages(content)) {
  const from = path.join(DATA, 'uploads', name);
  if (!NAME_RE.test(name) || !fs.existsSync(from)) { missing.push(name); continue; }
  fs.copyFileSync(from, path.join(out, name));
  copied++;
}

fs.rmSync(path.join(DIST, 'admin.html'), { force: true });

console.log('Static export: dist/api/content.json (rev ' + content.rev + '), ' + copied + ' pictures in dist/uploads, admin page removed.');
if (missing.length) console.warn('Pictures the content points to but data/uploads does not have (they will not show): ' + missing.join(', '));
