'use strict';
/* End-to-end check: node test/smoke.js  (uses a throwaway data folder and a random port) */
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), assert = require('assert');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'annex-'));
process.env.DATA_DIR = tmp;
process.env.ALLOW_SUBMISSIONS = '1';
const { server, cleanContent, cleanUrl } = require('../server.js');
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAAASUVORK5CYII=';

(async () => {
  const salt = 'ab'.repeat(16);
  fs.writeFileSync(path.join(tmp, 'admin.json'), JSON.stringify({ user: 'boss', salt, hash: crypto.scryptSync('correct horse battery', salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex') }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  let cookie = '', csrf = '';
  const call = async (method, url, body, extra) => {
    const r = await fetch(base + url, { method, headers: Object.assign({ 'Content-Type': 'application/json', Cookie: cookie, 'X-CSRF-Token': csrf }, extra), body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = r.headers.get('set-cookie'); if (sc && sc.startsWith('sa_session=') && !sc.startsWith('sa_session=;')) cookie = sc.split(';')[0];
    let j = null; try { j = await r.clone().json(); } catch (e) { /* not json */ }
    return { status: r.status, json: j, res: r };
  };
  const ok = (name) => console.log('  ok  ' + name);

  let r = await call('GET', '/api/content'); assert.equal(r.status, 200); assert(r.json.pieces.length > 0); ok('public content loads');
  assert(r.json.pieces.every((p) => !p.event || r.json.events.some((e) => e.id === p.event))); assert(r.json.pieces.some((p) => p.highlight)); ok('pieces belong to real events and some are highlights');
  const legacy = cleanContent({ categories: ['Fan art'], events: [{ id: 'x1', title: 'T', start: '2026-01-01T00:00:00Z' }], pieces: [{ id: 'a', title: 'Old', cat: 'Fan art' }, { id: 'b', title: 'New', event: 'x1', highlight: true }, { id: 'c', title: 'Bad', event: 'gone' }] }, 5);
  assert.equal(legacy.categories, undefined); assert.equal(legacy.pieces[0].event, ''); assert.equal(legacy.pieces[1].event, 'x1'); assert.equal(legacy.pieces[2].event, ''); ok('old category data upgrades cleanly');
  assert.equal(cleanUrl('javascript:alert(1)'), ''); assert.equal(cleanUrl('data:text/html,x'), ''); assert.equal(cleanUrl('example.com/join'), 'https://example.com/join'); assert.equal(cleanUrl('http://a.example/x'), 'http://a.example/x'); assert.equal(cleanUrl('  '), ''); assert.equal(cleanContent({ events: [{ id: 'q', title: 'T', start: '2026-01-01T00:00:00Z', link: 'vbscript:x' }] }, 1).events[0].link, ''); ok('event links keep only safe web addresses');
  { const d = cleanContent({}, 1).alt; assert.equal(d.tabs.length, 7); assert.equal(d.tabs[0].blocks[0].title, 'The Night Before'); assert.equal(d.tabs[4].blocks[1].tab, 'register'); ok('missing Alternative data falls back to the default tabs'); }
  { const a = cleanContent({ alt: { title: 'Old title', hGuests: 'Old guests', guests: [{ name: 'G', role: 'R', image: '/etc/passwd' }], registerUrl: 'forms.example.com/x', tzOffset: 'bad', doors: 'nope' } }, 1).alt;
    assert.equal(a.tabs[0].blocks[0].title, 'Old title'); assert.equal(a.tabs[2].blocks[0].text, 'Old guests'); assert.equal(a.tabs[2].blocks[1].items[0].title, 'G'); assert.equal(a.tabs[2].blocks[1].items[0].image, '');
    assert.equal(a.tabs[4].blocks[1].url, 'https://forms.example.com/x'); assert.equal(a.tzOffset, '+08:00'); assert.equal(a.doors, '2027-03-19T19:00'); ok('first-version Alternative data is converted into tabs and blocks'); }
  { const img = '/uploads/' + 'a'.repeat(24) + '.png';
    const a = cleanContent({ alt: { brand: 'B', tabs: [
      { id: 'one', label: '  First  ', blocks: [
        { type: 'table', width: 'left', cols: ['A', 'B'], rows: [['1', '2', 'extra'], ['only']], caption: 'T' },
        { type: 'button', label: 'Go', tab: 'two', url: 'x.example.com' }, { type: 'button', label: 'Bad', tab: 'nope', url: 'javascript:alert(1)' },
        { type: 'image', image: img, caption: 'c' }, { type: 'image', image: 'http://evil/x.png' }, { type: 'script', text: 'x' }, { type: 'list', style: 'weird', items: [{ text: 'a' }] },
        { type: 'cards', bullets: true, items: [{ title: 'T', text: 'a\nb', image: img }] }, { type: 'text', text: '<b>hi</b>', style: 'note' }
      ] },
      { id: 'two', label: '', blocks: 'not a list' }, { id: 'one', label: 'Dup id', blocks: [] } ] } }, 1).alt;
    assert.equal(a.tabs.length, 3); assert.equal(a.tabs[0].label, 'First'); assert.equal(a.tabs[1].label, 'Tab'); assert.notEqual(a.tabs[2].id, 'one'); assert.deepEqual(a.tabs[1].blocks, []);
    const b = a.tabs[0].blocks; assert.equal(b.length, 8, 'unknown block type dropped');
    assert.deepEqual(b[0].rows, [['1', '2'], ['only', '']]); assert.equal(b[0].width, 'left');
    assert.equal(b[1].tab, 'two'); assert.equal(b[1].url, ''); assert.equal(b[2].tab, ''); assert.equal(b[2].url, '');
    assert.equal(b[3].image, img); assert.equal(b[4].image, ''); assert.equal(b[5].style, 'bullet'); assert.equal(b[6].items[0].image, img); assert.equal(b[7].text, '<b>hi</b>');
    assert.equal(cleanContent({ alt: { tabs: [] } }, 1).alt.tabs.length, 1); ok('Alternative tabs and blocks are cleaned (tables, links, images, unknown types, empty page)'); }
  { const img = '/uploads/' + 'b'.repeat(24) + '.png';
    const t = cleanContent({ talent: { title: ' People ', items: [
      { name: 'A', youtube: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLabcdefghijk123', image: img },
      { name: 'B', youtube: 'youtu.be/dQw4w9WgXcQ?t=9', image: 'http://evil/x.png' }, { name: 'C', youtube: 'https://evil.example/watch?v=dQw4w9WgXcQ' }, { name: '', youtube: 'javascript:alert(1)' } ] } }, 1).talent;
    assert.equal(t.title, 'People'); assert.equal(t.items.length, 4);
    assert.deepEqual([t.items[0].kind, t.items[0].vid, t.items[0].image], ['playlist', 'PLabcdefghijk123', img]); assert.deepEqual([t.items[1].kind, t.items[1].vid, t.items[1].image], ['video', 'dQw4w9WgXcQ', '']);
    assert.deepEqual([t.items[2].kind, t.items[2].youtube], ['', '']); assert.equal(t.items[3].name, 'Talent');
    assert.equal(cleanContent({ talent: { items: [{ name: 'Old', role: 'Gen 3' }, { name: 'New', generation: ' Gen 4 ', role: 'x' }] } }, 1).talent.items.map((i) => i.generation).join('|'), 'Gen 3|Gen 4'); assert.equal(require('../server').safeBase('Ünï Cörn Photo!.PNG'), 'uni-corn-photo'); assert.equal(require('../server').safeBase('../../etc/passwd'), 'etc-passwd'); assert.equal(cleanContent({ talent: { items: [{ name: 'X', image: '/uploads/my-pic_1.png' }, { name: 'Y', image: '/uploads/../x.png' }] } }, 1).talent.items.map((i) => i.image).join('|'), '/uploads/my-pic_1.png|'); assert.equal(cleanContent({ site: { name: 'x', bgMain: '/uploads/bg-one.jpg', bgCalendar: 'http://evil/x.png', bgVeil: 500 } }, 1).site.bgVeil, 95); assert.equal(cleanContent({ site: { name: 'x', bgMain: '/uploads/bg-one.jpg', bgCalendar: 'http://evil/x.png' } }, 1).site.bgMain, '/uploads/bg-one.jpg'); assert.equal(cleanContent({ site: { name: 'x', bgCalendar: 'http://evil/x.png' } }, 1).site.bgCalendar + cleanContent({}, 1).site.bgVeil, '70'); assert.deepEqual(['2001-03-05', '2001-02-30', '3000-01-01', 'x', '2000-02-29'].map(require('../server').cleanDate), ['2001-03-05', '', '', '', '2000-02-29']); assert.equal(cleanContent({ talent: { items: [{ name: 'B', birthday: '1999-12-31' }] } }, 1).talent.items[0].birthday, '1999-12-31'); assert.equal(cleanContent({}, 1).talent.items.length, 1); assert.equal(cleanContent({ talent: { items: [] } }, 1).talent.items.length, 0); ok('Talent people are cleaned (YouTube links, images, empty list)'); }
  r = await call('GET', '/'); assert.equal(r.status, 200); assert(r.res.headers.get('content-security-policy')); ok('home page served with CSP');
  r = await call('GET', '/upcoming'); assert.equal(r.status, 200); assert((await r.res.text()).includes('id="root"')); ok('upcoming page served (React shell)');
  r = await call('GET', '/alternative'); assert.equal(r.status, 200); assert((await r.res.text()).includes('/build/app.js')); r = await call('GET', '/alt.css'); assert.equal(r.status, 200); r = await call('GET', '/build/app.js'); assert.equal(r.status, 200); assert(r.res.headers.get('content-type').includes('javascript')); ok('alternative page and React bundle served');
  r = await call('GET', '/talent'); assert.equal(r.status, 200); assert(r.res.headers.get('content-security-policy').includes('frame-src https://www.youtube-nocookie.com')); assert((await r.res.text()).includes('id="root"')); r = await call('GET', '/upcoming'); assert(!r.res.headers.get('content-security-policy').includes('youtube')); ok('talent page allows YouTube embeds and no other page does');
  r = await call('GET', '/talent/'); assert.equal(r.status, 200); r = await call('GET', '/index.html'); assert(r.res.url.endsWith('/') && !r.res.url.includes('index.html')); ok('trailing slash works, old page addresses redirect');
  r = await call('GET', '/../server.js'); assert.notEqual(r.status, 200); ok('path traversal blocked');
  r = await call('PUT', '/api/admin/content', { rev: 1, content: {} }); assert.equal(r.status, 401); ok('editing needs login');
  r = await call('POST', '/api/login', { user: 'boss', password: 'wrong' }); assert.equal(r.status, 401); ok('wrong password rejected');
  r = await call('POST', '/api/login', { user: 'boss', password: 'correct horse battery' }); assert.equal(r.status, 200); csrf = r.json.csrf; assert(cookie); ok('login works');
  r = await call('PUT', '/api/admin/content', { rev: 1, content: {} }, { 'X-CSRF-Token': 'nope' }); assert.equal(r.status, 403); ok('bad CSRF token rejected');
  r = await call('PUT', '/api/admin/content', { rev: 1, content: {} }, { Origin: 'http://evil.example' }); assert.equal(r.status, 403); ok('cross-site origin rejected');

  r = await call('POST', '/api/admin/upload', { data: 'data:image/png;base64,' + Buffer.from('<svg onload=alert(1)>').toString('base64') }); assert.equal(r.status, 400); ok('fake image rejected');
  r = await call('POST', '/api/admin/upload', { data: png }); assert.equal(r.status, 201); const imgPath = r.json.path; ok('image uploaded');
  r = await call('GET', imgPath); assert.equal(r.status, 200); assert.equal(r.res.headers.get('content-type'), 'image/png'); ok('uploaded image served');

  let c = (await call('GET', '/api/content')).json;
  c.site.headline = 'Edited headline <b>x</b>'; c.pieces[0].image = imgPath; c.pieces[0].title = 'Changed title'; c.pieces[1].image = '/etc/passwd'; c.evil = 1;
  r = await call('PUT', '/api/admin/content', { rev: c.rev, content: c }); assert.equal(r.status, 200);
  assert.equal(r.json.rev, c.rev + 1); assert.equal(r.json.pieces[0].image, imgPath); assert.equal(r.json.pieces[1].image, ''); assert.equal(r.json.evil, undefined); ok('content saved and sanitised');
  r = await call('PUT', '/api/admin/content', { rev: c.rev, content: c }); assert.equal(r.status, 409); ok('stale edit gets a conflict');
  assert.equal((await call('GET', '/api/content')).json.site.headline, 'Edited headline <b>x</b>'); ok('public site shows the edit');

  process.env.ALLOW_SUBMISSIONS = '';
  { const off = await call('POST', '/api/submissions', { title: 'x' }); assert.equal(off.status, 404); ok('public uploads are off by default'); }
  process.env.ALLOW_SUBMISSIONS = '1';
  csrf = ''; // public visitor submission
  const saved = cookie; cookie = '';
  r = await call('POST', '/api/submissions', { title: 'Visitor art', artist: '@fan', event: 'e-meet1', consent: false, image: png }); assert.equal(r.status, 400); ok('submission needs consent');
  r = await call('POST', '/api/submissions', { title: 'Visitor art', artist: '@fan', event: 'nope', consent: true, image: png }); assert.equal(r.status, 400); ok('unknown event rejected');
  r = await call('POST', '/api/submissions', { title: 'Visitor art', artist: '@fan', event: 'e-meet1', consent: true, image: png }); assert.equal(r.status, 201); ok('visitor submission accepted');
  cookie = saved; csrf = (await call('GET', '/api/me')).json.csrf;
  const before = (await call('GET', '/api/content')).json.pieces.length;
  assert(!(await call('GET', '/api/content')).json.pieces.some((p) => p.title === 'Visitor art')); ok('submission hidden until approved');
  r = await call('GET', '/api/admin/pending'); assert.equal(r.json.items.length, 1); const sid = r.json.items[0].id;
  r = await call('POST', '/api/admin/pending/' + sid + '/approve'); assert.equal(r.status, 200); assert.equal(r.json.pieces.length, before + 1); assert.equal(r.json.pieces[0].title, 'Visitor art'); assert.equal(r.json.pieces[0].event, 'e-meet1'); ok('approval publishes the piece under its event');

  r = await call('POST', '/api/admin/password', { current: 'correct horse battery', next: 'short' }); assert.equal(r.status, 400);
  r = await call('POST', '/api/admin/password', { current: 'correct horse battery', next: 'a brand new passphrase' }); assert.equal(r.status, 200); ok('password change works');
  r = await call('POST', '/api/logout'); cookie = ''; r = await call('PUT', '/api/admin/content', { rev: 1, content: {} }); assert.equal(r.status, 401); ok('logout ends the session');

  for (let i = 0; i < 5; i++) await call('POST', '/api/login', { user: 'boss', password: 'bad' + i });
  r = await call('POST', '/api/login', { user: 'boss', password: 'a brand new passphrase' }); assert.equal(r.status, 429); ok('login is rate limited');
  console.log('All checks passed.');
  server.close(); fs.rmSync(tmp, { recursive: true, force: true });
})().catch((e) => { console.error('FAILED:', e.message); console.error(e.stack); process.exit(1); });
