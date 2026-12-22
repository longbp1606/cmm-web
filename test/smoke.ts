/* End-to-end check: npm test  (builds first, then uses a throwaway data folder and a random port) */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert';
import type * as ServerModule from '../server/server';
import type { Block, BlockOf, BlockType } from '../shared/content';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'annex-'));
process.env.DATA_DIR = tmp;
process.env.ALLOW_SUBMISSIONS = '1';
/* Loaded only now, because the server reads DATA_DIR as soon as it loads (an import would run before the lines above). */
const { server, cleanContent, cleanUrl, safeBase, cleanDate, SECURITY_HEADERS, TALENT_CSP } = require('../server/server') as typeof ServerModule;

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAAASUVORK5CYII=';

/** Checks a block's type and narrows it, so its fields can be read. */
function blk<K extends BlockType>(b: Block | undefined, type: K): BlockOf<K> {
  assert.ok(b && b.type === type, `expected a ${type} block, got ${b ? b.type : 'nothing'}`);
  return b as BlockOf<K>;
}

/** The API's JSON varies by route, and the test reads many shapes from it, so it stays loosely typed here. */
type Reply = { status: number; json: any; res: Response };

async function main(): Promise<void> {
  const salt = 'ab'.repeat(16);
  fs.writeFileSync(path.join(tmp, 'admin.json'), JSON.stringify({ user: 'boss', salt, hash: crypto.scryptSync('correct horse battery', salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex') }));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = 'http://127.0.0.1:' + address.port;
  let cookie = '', csrf = '';
  const call = async (method: string, url: string, body?: unknown, extra?: Record<string, string>): Promise<Reply> => {
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', Cookie: cookie, 'X-CSRF-Token': csrf, ...extra }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = r.headers.get('set-cookie'); if (sc && sc.startsWith('sa_session=') && !sc.startsWith('sa_session=;')) cookie = sc.split(';')[0]!;
    let j: unknown = null; try { j = await r.clone().json(); } catch { /* not json */ }
    return { status: r.status, json: j, res: r };
  };
  const ok = (name: string) => console.log('  ok  ' + name);

  let r = await call('GET', '/api/content'); assert.equal(r.status, 200); assert(r.json.pieces.length > 0); ok('public content loads');
  assert(r.json.pieces.every((p: { event: string }) => !p.event || r.json.events.some((e: { id: string }) => e.id === p.event))); assert(r.json.pieces.some((p: { highlight: boolean }) => p.highlight)); ok('pieces belong to real events and some are highlights');

  const legacy = cleanContent({ categories: ['Fan art'], events: [{ id: 'x1', title: 'T', start: '2026-01-01T00:00:00Z' }], pieces: [{ id: 'a', title: 'Old', cat: 'Fan art' }, { id: 'b', title: 'New', event: 'x1', highlight: true }, { id: 'c', title: 'Bad', event: 'gone' }] }, 5);
  assert.equal((legacy as Record<string, unknown>).categories, undefined); assert.equal(legacy.pieces[0]!.event, ''); assert.equal(legacy.pieces[1]!.event, 'x1'); assert.equal(legacy.pieces[2]!.event, ''); ok('old category data upgrades cleanly');

  assert.equal(cleanUrl('javascript:alert(1)'), ''); assert.equal(cleanUrl('data:text/html,x'), ''); assert.equal(cleanUrl('example.com/join'), 'https://example.com/join'); assert.equal(cleanUrl('http://a.example/x'), 'http://a.example/x'); assert.equal(cleanUrl('  '), '');
  assert.equal(cleanContent({ events: [{ id: 'q', title: 'T', start: '2026-01-01T00:00:00Z', link: 'vbscript:x' }] }, 1).events[0]!.link, ''); ok('event links keep only safe web addresses');

  {
    const d = cleanContent({}, 1).alt;
    assert.equal(d.tabs.length, 7); assert.equal(blk(d.tabs[0]!.blocks[0], 'hero').title, 'The Night Before'); assert.equal(blk(d.tabs[4]!.blocks[1], 'ticket').tab, 'register');
    ok('missing Alternative data falls back to the default tabs');
  }
  {
    const a = cleanContent({ alt: { title: 'Old title', hGuests: 'Old guests', guests: [{ name: 'G', role: 'R', image: '/etc/passwd' }], registerUrl: 'forms.example.com/x', tzOffset: 'bad', doors: 'nope' } }, 1).alt;
    assert.equal(blk(a.tabs[0]!.blocks[0], 'hero').title, 'Old title'); assert.equal(blk(a.tabs[2]!.blocks[0], 'heading').text, 'Old guests');
    const guests = blk(a.tabs[2]!.blocks[1], 'cards'); assert.equal(guests.items[0]!.title, 'G'); assert.equal(guests.items[0]!.image, '');
    assert.equal(blk(a.tabs[4]!.blocks[1], 'ticket').url, 'https://forms.example.com/x'); assert.equal(a.tzOffset, '+08:00'); assert.equal(a.doors, '2027-03-19T19:00');
    ok('first-version Alternative data is converted into tabs and blocks');
  }
  {
    const img = '/uploads/' + 'a'.repeat(24) + '.png';
    const a = cleanContent({ alt: { brand: 'B', tabs: [
      { id: 'one', label: '  First  ', blocks: [
        { type: 'table', width: 'left', cols: ['A', 'B'], rows: [['1', '2', 'extra'], ['only']], caption: 'T' },
        { type: 'button', label: 'Go', tab: 'two', url: 'x.example.com' }, { type: 'button', label: 'Bad', tab: 'nope', url: 'javascript:alert(1)' },
        { type: 'image', image: img, caption: 'c' }, { type: 'image', image: 'http://evil/x.png' }, { type: 'script', text: 'x' }, { type: 'list', style: 'weird', items: [{ text: 'a' }] },
        { type: 'cards', bullets: true, items: [{ title: 'T', text: 'a\nb', image: img }] }, { type: 'text', text: '<b>hi</b>', style: 'note' }
      ] },
      { id: 'two', label: '', blocks: 'not a list' }, { id: 'one', label: 'Dup id', blocks: [] } ] } }, 1).alt;
    assert.equal(a.tabs.length, 3); assert.equal(a.tabs[0]!.label, 'First'); assert.equal(a.tabs[1]!.label, 'Tab'); assert.notEqual(a.tabs[2]!.id, 'one'); assert.deepEqual(a.tabs[1]!.blocks, []);
    const b = a.tabs[0]!.blocks; assert.equal(b.length, 8, 'unknown block type dropped');
    const table = blk(b[0], 'table'); assert.deepEqual(table.rows, [['1', '2'], ['only', '']]); assert.equal(table.width, 'left');
    assert.equal(blk(b[1], 'button').tab, 'two'); assert.equal(blk(b[1], 'button').url, ''); assert.equal(blk(b[2], 'button').tab, ''); assert.equal(blk(b[2], 'button').url, '');
    assert.equal(blk(b[3], 'image').image, img); assert.equal(blk(b[4], 'image').image, ''); assert.equal(blk(b[5], 'list').style, 'bullet'); assert.equal(blk(b[6], 'cards').items[0]!.image, img); assert.equal(blk(b[7], 'text').text, '<b>hi</b>');
    assert.equal(cleanContent({ alt: { tabs: [] } }, 1).alt.tabs.length, 1);
    const icons = cleanContent({ alt: { tabs: [{ id: 'a', label: 'A', icon: 'ticket' }, { id: 'b', label: 'B', icon: '<svg onload=x>' }, { id: 'c', label: 'C' }] } }, 1).alt.tabs.map((t) => t.icon);
    assert.deepEqual(icons, ['ticket', '', ''], 'only known checkpoint icons are kept');
    ok('Alternative tabs and blocks are cleaned (tables, links, images, icons, unknown types, empty page)');
  }
  {
    const img = '/uploads/' + 'b'.repeat(24) + '.png';
    const t = cleanContent({ talent: { title: ' People ', items: [
      { name: 'A', youtube: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLabcdefghijk123', image: img },
      { name: 'B', youtube: 'youtu.be/dQw4w9WgXcQ?t=9', image: 'http://evil/x.png' }, { name: 'C', youtube: 'https://evil.example/watch?v=dQw4w9WgXcQ' }, { name: '', youtube: 'javascript:alert(1)' } ] } }, 1).talent;
    assert.equal(t.title, 'People'); assert.equal(t.items.length, 4);
    assert.deepEqual([t.items[0]!.kind, t.items[0]!.vid, t.items[0]!.image], ['playlist', 'PLabcdefghijk123', img]); assert.deepEqual([t.items[1]!.kind, t.items[1]!.vid, t.items[1]!.image], ['video', 'dQw4w9WgXcQ', '']);
    assert.deepEqual([t.items[2]!.kind, t.items[2]!.youtube], ['', '']); assert.equal(t.items[3]!.name, 'Talent');
    assert.equal(cleanContent({ talent: { items: [{ name: 'Old', role: 'Gen 3' }, { name: 'New', generation: ' Gen 4 ', role: 'x' }] } }, 1).talent.items.map((i) => i.generation).join('|'), 'Gen 3|Gen 4');
    assert.equal(safeBase('Ünï Cörn Photo!.PNG'), 'uni-corn-photo'); assert.equal(safeBase('../../etc/passwd'), 'etc-passwd');
    assert.equal(cleanContent({ talent: { items: [{ name: 'X', image: '/uploads/my-pic_1.png' }, { name: 'Y', image: '/uploads/../x.png' }] } }, 1).talent.items.map((i) => i.image).join('|'), '/uploads/my-pic_1.png|');
    assert.equal(cleanContent({ site: { name: 'x', bgMain: '/uploads/bg-one.jpg', bgCalendar: 'http://evil/x.png', bgVeil: 500 } }, 1).site.bgVeil, 95);
    assert.equal(cleanContent({ site: { name: 'x', bgMain: '/uploads/bg-one.jpg', bgCalendar: 'http://evil/x.png' } }, 1).site.bgMain, '/uploads/bg-one.jpg');
    assert.equal(cleanContent({ site: { name: 'x', bgCalendar: 'http://evil/x.png' } }, 1).site.bgCalendar + cleanContent({}, 1).site.bgVeil, '70');
    assert.deepEqual(['2001-03-05', '2001-02-30', '3000-01-01', 'x', '2000-02-29'].map(cleanDate), ['2001-03-05', '', '', '', '2000-02-29']);
    assert.equal(cleanContent({ talent: { items: [{ name: 'B', birthday: '1999-12-31' }] } }, 1).talent.items[0]!.birthday, '1999-12-31');
    assert.equal(cleanContent({}, 1).talent.items.length, 1); assert.equal(cleanContent({ talent: { items: [] } }, 1).talent.items.length, 0);
    ok('Talent people are cleaned (YouTube links, images, empty list)');
  }

  r = await call('GET', '/'); assert.equal(r.status, 200); assert(r.res.headers.get('content-security-policy')); ok('home page served with CSP');
  r = await call('GET', '/upcoming'); assert.equal(r.status, 200); assert((await r.res.text()).includes('id="root"')); ok('upcoming page served (React shell)');
  r = await call('GET', '/alternative'); assert.equal(r.status, 200);
  {
    const bundle = /<script type="module"[^>]*src="(\/assets\/[^"]+\.js)"/.exec(await r.res.text()); assert(bundle, 'page loads the Vite bundle (run npm run build first)');
    r = await call('GET', '/alt.css'); assert.equal(r.status, 200); r = await call('GET', bundle[1]!); assert.equal(r.status, 200);
    assert(r.res.headers.get('content-type')!.includes('javascript')); assert(r.res.headers.get('cache-control')!.includes('immutable'));
  }
  ok('alternative page and React bundle served');
  r = await call('GET', '/admin'); assert.equal(r.status, 200); assert(/<script type="module"[^>]*src="\/assets\/[^"]+\.js"/.test(await r.res.text())); assert.equal(r.res.headers.get('x-robots-tag'), 'noindex'); ok('admin page served with its bundle');
  r = await call('GET', '/talent'); assert.equal(r.status, 200); assert(r.res.headers.get('content-security-policy')!.includes('frame-src https://www.youtube-nocookie.com')); assert((await r.res.text()).includes('id="root"'));
  r = await call('GET', '/upcoming'); assert(!r.res.headers.get('content-security-policy')!.includes('youtube')); ok('talent page allows YouTube embeds and no other page does');
  r = await call('GET', '/talent/'); assert.equal(r.status, 200); r = await call('GET', '/index.html'); assert(r.res.url.endsWith('/') && !r.res.url.includes('index.html')); ok('trailing slash works, old page addresses redirect');
  r = await call('GET', '/../server.js'); assert.notEqual(r.status, 200); ok('path traversal blocked');
  {
    type VercelHeaders = { source: string; headers: { key: string; value: string }[] }[];
    const v = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'vercel.json'), 'utf8')) as { headers: VercelHeaders };
    const rule = (src: string) => Object.fromEntries(v.headers.find((h) => h.source === src)!.headers.map((h) => [h.key, h.value]));
    assert.deepEqual(rule('/(.*)'), SECURITY_HEADERS); assert.equal(rule('/talent')['Content-Security-Policy'], TALENT_CSP);
    ok('vercel.json sends the same security headers as the server');
  }
  r = await call('PUT', '/api/admin/content', { rev: 1, content: {} }); assert.equal(r.status, 401); ok('editing needs login');
  r = await call('POST', '/api/login', { user: 'boss', password: 'wrong' }); assert.equal(r.status, 401); ok('wrong password rejected');
  r = await call('POST', '/api/login', { user: 'boss', password: 'correct horse battery' }); assert.equal(r.status, 200); csrf = r.json.csrf; assert(cookie); ok('login works');
  assert.equal(r.json.role, 'owner'); assert(r.json.perms.includes('accounts')); ok('the old one-account file signs in as an Owner');

  /* ---------- accounts, roles and permissions ---------- */
  {
    /** A second browser: its own cookie and CSRF token. */
    const browser = async (user: string, password: string) => {
      let ck = '', tok = '';
      const go = async (method: string, url: string, body?: unknown): Promise<Reply> => {
        const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', Cookie: ck, 'X-CSRF-Token': tok }, body: body === undefined ? undefined : JSON.stringify(body) });
        const sc = res.headers.get('set-cookie'); if (sc && sc.startsWith('sa_session=') && !sc.startsWith('sa_session=;')) ck = sc.split(';')[0]!;
        let j: unknown = null; try { j = await res.clone().json(); } catch { /* not json */ }
        return { status: res.status, json: j, res };
      };
      const login = await go('POST', '/api/login', { user, password }); tok = login.json?.csrf || '';
      return { go, login };
    };
    const pw = 'a long enough pass';
    r = await call('POST', '/api/admin/users', { user: 'ed', name: 'Ed', role: 'editor', perms: ['faq', 'accounts'], password: pw }); assert.equal(r.status, 201);
    const ed = r.json.users.find((u: { user: string }) => u.user === 'ed');
    assert.deepEqual(ed.perms, ['faq']); assert.equal(JSON.stringify(r.json).includes('hash'), false); ok('owner adds an editor; editors cannot get the accounts permission; hashes never leave the server');
    r = await call('POST', '/api/admin/users', { user: 'ED', role: 'viewer', password: pw }); assert.equal(r.status, 409);
    r = await call('POST', '/api/admin/users', { user: 'short', role: 'viewer', password: 'short' }); assert.equal(r.status, 400); ok('usernames are unique and passwords need 10+ characters');
    const meId: string = (await call('GET', '/api/me')).json.id;
    r = await call('DELETE', '/api/admin/users/' + meId); assert.equal(r.status, 400);
    r = await call('PATCH', '/api/admin/users/' + meId, { disabled: true }); assert.equal(r.status, 400);
    r = await call('PATCH', '/api/admin/users/' + meId, { role: 'viewer' }); assert.equal(r.status, 400); ok('nobody can delete, turn off or demote themselves');

    r = await call('POST', '/api/admin/users', { user: 'adm', role: 'admin', password: pw }); assert.equal(r.status, 201);
    const adm = await browser('adm', pw); assert.equal(adm.login.status, 200);
    assert.equal((await adm.go('POST', '/api/admin/users', { user: 'own2', role: 'owner', password: pw })).status, 403);
    assert.equal((await adm.go('PATCH', '/api/admin/users/' + meId, { name: 'x' })).status, 403);
    assert.equal((await adm.go('POST', '/api/admin/users', { user: 'vic', role: 'viewer', password: pw })).status, 201); ok('admins manage editors and viewers only, never owners');
    const admId: string = (await adm.go('GET', '/api/me')).json.id;
    assert.equal((await adm.go('PATCH', '/api/admin/users/' + admId, { name: 'Ad Min' })).status, 200);
    assert.equal((await adm.go('PATCH', '/api/admin/users/' + admId, { role: 'owner' })).status, 400); ok('anyone managing accounts can rename themselves, but not promote themselves');

    const edB = await browser('ed', pw); assert.equal(edB.login.status, 200); assert.deepEqual(edB.login.json.perms, ['faq']);
    assert.equal((await edB.go('GET', '/api/admin/users')).status, 403);
    const before = (await call('GET', '/api/content')).json;
    const changed = JSON.parse(JSON.stringify(before)); changed.site.headline = 'Editor was here'; changed.faq[0].q = 'Editor question';
    r = await edB.go('PUT', '/api/admin/content', { rev: before.rev, content: changed }); assert.equal(r.status, 200);
    assert.equal(r.json.site.headline, before.site.headline); assert.equal(r.json.faq[0].q, 'Editor question'); ok('an editor saves only the sections they may edit; the rest keeps its value');

    const vic = await browser('vic', pw); const cur = (await call('GET', '/api/content')).json;
    assert.equal((await vic.go('PUT', '/api/admin/content', { rev: cur.rev, content: cur })).status, 403);
    assert.equal((await vic.go('POST', '/api/admin/upload', { data: png })).status, 403); ok('a viewer cannot save or upload');

    r = await call('PATCH', '/api/admin/users/' + ed.id, { role: 'editor', perms: ['site'] }); assert.equal(r.status, 200);
    assert.deepEqual((await edB.go('GET', '/api/me')).json.perms, ['site']); ok('permission changes apply at once, without signing in again');
    r = await call('PATCH', '/api/admin/users/' + ed.id, { disabled: true }); assert.equal(r.status, 200);
    assert.equal((await edB.go('GET', '/api/me')).json.authed, false);
    assert.equal((await browser('ed', pw)).login.status, 403); ok('turning an account off signs it out and blocks sign-in');
    r = await call('PATCH', '/api/admin/users/' + ed.id, { disabled: false, password: 'a brand new password' }); assert.equal(r.status, 200);
    assert.equal((await browser('ed', 'a brand new password')).login.status, 200); ok('an owner can turn an account back on and reset its password');
    r = await call('DELETE', '/api/admin/users/' + ed.id); assert.equal(r.status, 200); assert(!r.json.users.some((u: { id: string }) => u.id === ed.id));
    assert.equal((await browser('ed', 'a brand new password')).login.status, 401); ok('a deleted account cannot sign in');

    const stored = JSON.parse(fs.readFileSync(path.join(tmp, 'admin.json'), 'utf8'));
    assert.equal(stored.version, 2); assert.equal(stored.users.find((u: { user: string }) => u.user === 'boss').role, 'owner'); ok('admin.json is upgraded to the accounts format');
  }
  r = await call('PUT', '/api/admin/content', { rev: 1, content: {} }, { 'X-CSRF-Token': 'nope' }); assert.equal(r.status, 403); ok('bad CSRF token rejected');
  r = await call('PUT', '/api/admin/content', { rev: 1, content: {} }, { Origin: 'http://evil.example' }); assert.equal(r.status, 403); ok('cross-site origin rejected');
  r = await call('POST', '/api/admin/upload', { data: 'data:image/png;base64,' + Buffer.from('<svg onload=alert(1)>').toString('base64') }); assert.equal(r.status, 400); ok('fake image rejected');
  r = await call('POST', '/api/admin/upload', { data: png }); assert.equal(r.status, 201); const imgPath: string = r.json.path; ok('image uploaded');
  r = await call('GET', imgPath); assert.equal(r.status, 200); assert.equal(r.res.headers.get('content-type'), 'image/png'); ok('uploaded image served');
  const c = (await call('GET', '/api/content')).json;
  c.site.headline = 'Edited headline <b>x</b>'; c.pieces[0].image = imgPath; c.pieces[0].title = 'Changed title'; c.pieces[1].image = '/etc/passwd'; c.evil = 1;
  r = await call('PUT', '/api/admin/content', { rev: c.rev, content: c }); assert.equal(r.status, 200);
  assert.equal(r.json.rev, c.rev + 1); assert.equal(r.json.pieces[0].image, imgPath); assert.equal(r.json.pieces[1].image, ''); assert.equal(r.json.evil, undefined); ok('content saved and sanitised');
  r = await call('PUT', '/api/admin/content', { rev: c.rev, content: c }); assert.equal(r.status, 409); ok('stale edit gets a conflict');
  assert.equal((await call('GET', '/api/content')).json.site.headline, 'Edited headline <b>x</b>'); ok('public site shows the edit');
  {
    const file = path.join(tmp, 'content.json'), onDisk = JSON.parse(fs.readFileSync(file, 'utf8'));
    onDisk.talent.items.push({ id: 'tl-hand', name: 'Added by hand', generation: 'Gen X', youtube: 'https://www.youtube.com/playlist?list=UUp6993wxpyDPHUpavwDFqgg' });
    fs.writeFileSync(file, JSON.stringify(onDisk, null, 2) + '\n'.repeat(3));   // a different size, so the change is seen even on coarse file clocks
    const fresh = (await call('GET', '/api/content')).json;
    assert(fresh.talent.items.some((t: { id: string; kind: string }) => t.id === 'tl-hand' && t.kind === 'playlist')); assert(fresh.rev > onDisk.rev);
    r = await call('PUT', '/api/admin/content', { rev: onDisk.rev, content: c }); assert.equal(r.status, 409);
    ok('hand edits to content.json show without a restart and stale admin pages cannot overwrite them');
  }
  process.env.ALLOW_SUBMISSIONS = '';
  { const off = await call('POST', '/api/submissions', { title: 'x' }); assert.equal(off.status, 404); ok('public uploads are off by default'); }
  process.env.ALLOW_SUBMISSIONS = '1';
  csrf = ''; // public visitor submission
  const saved = cookie; cookie = '';
  r = await call('POST', '/api/submissions', { title: 'Visitor art', artist: '@fan', event: 'e-meet1', consent: false, image: png }); assert.equal(r.status, 400); ok('submission needs consent');
  r = await call('POST', '/api/submissions', { title: 'Visitor art', artist: '@fan', event: 'nope', consent: true, image: png }); assert.equal(r.status, 400); ok('unknown event rejected');
  r = await call('POST', '/api/submissions', { title: 'Visitor art', artist: '@fan', event: 'e-meet1', consent: true, image: png }); assert.equal(r.status, 201); ok('visitor submission accepted');
  cookie = saved; csrf = (await call('GET', '/api/me')).json.csrf;
  const before: number = (await call('GET', '/api/content')).json.pieces.length;
  assert(!(await call('GET', '/api/content')).json.pieces.some((p: { title: string }) => p.title === 'Visitor art')); ok('submission hidden until approved');
  r = await call('GET', '/api/admin/pending'); assert.equal(r.json.items.length, 1); const sid: string = r.json.items[0].id;
  r = await call('POST', '/api/admin/pending/' + sid + '/approve'); assert.equal(r.status, 200); assert.equal(r.json.pieces.length, before + 1); assert.equal(r.json.pieces[0].title, 'Visitor art'); assert.equal(r.json.pieces[0].event, 'e-meet1'); ok('approval publishes the piece under its event');
  r = await call('POST', '/api/admin/password', { current: 'correct horse battery', next: 'short' }); assert.equal(r.status, 400);
  r = await call('POST', '/api/admin/password', { current: 'correct horse battery', next: 'a brand new passphrase' }); assert.equal(r.status, 200); ok('password change works');
  r = await call('POST', '/api/logout'); cookie = ''; r = await call('PUT', '/api/admin/content', { rev: 1, content: {} }); assert.equal(r.status, 401); ok('logout ends the session');
  for (let i = 0; i < 5; i++) await call('POST', '/api/login', { user: 'boss', password: 'bad' + i });
  r = await call('POST', '/api/login', { user: 'boss', password: 'a brand new passphrase' }); assert.equal(r.status, 429); ok('login is rate limited');
  console.log('All checks passed.');
  server.close(); fs.rmSync(tmp, { recursive: true, force: true });
}

main().catch((e: unknown) => {
  console.error('FAILED:', e instanceof Error ? e.message : e);
  if (e instanceof Error) console.error(e.stack);
  process.exit(1);
});
