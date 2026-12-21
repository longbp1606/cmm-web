(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var csrf = '', C = null, dirty = false, conflict = false, activeTab = 'site';

  /* ---------- helpers ---------- */
  function el(tag, props, children) {
    var n = document.createElement(tag);
    if (props) Object.keys(props).forEach(function (k) {
      if (k === 'text') n.textContent = props[k];
      else if (k === 'class') n.className = props[k];
      else if (k === 'on') Object.keys(props.on).forEach(function (ev) { n.addEventListener(ev, props.on[ev]); });
      else n.setAttribute(k, props[k]);
    });
    (children || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }
  function uid(p) { return p + Math.random().toString(36).slice(2, 10); }
  function eventTitle(id) { var e = C.events.filter(function (x) { return x.id === id; })[0]; return e ? e.title : ''; }
  function eventOptions() {
    return C.events.slice().sort(function (a, b) { return new Date(b.start) - new Date(a.start); }).map(function (e) {
      return [e.id, e.title + ' (' + new Date(e.start).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }) + ')'];
    });
  }
  var tt;
  function toast(m) { var t = $('toast'); t.textContent = m; t.hidden = false; clearTimeout(tt); tt = setTimeout(function () { t.hidden = true; }, 3200); }

  function api(method, url, body) {
    var opt = { method: method, credentials: 'same-origin', headers: {} };
    if (method !== 'GET') { opt.headers['Content-Type'] = 'application/json'; opt.headers['X-CSRF-Token'] = csrf; }
    if (body !== undefined) opt.body = JSON.stringify(body);
    return fetch(url, opt).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) {
          var e = new Error(j.error || 'Request failed (' + r.status + ')'); e.status = r.status;
          if (r.status === 401) showLogin('Your session ended. Sign in again.');
          throw e;
        }
        return j;
      });
    });
  }
  function readFile(file) {
    return new Promise(function (resolve, reject) {
      if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) return reject(new Error('Choose a PNG, JPG, WebP or GIF image.'));
      if (file.size > 6 * 1024 * 1024) return reject(new Error('That image is over 6 MB.'));
      var r = new FileReader(); r.onload = function () { resolve(r.result); }; r.onerror = function () { reject(new Error('Could not read that file.')); }; r.readAsDataURL(file);
    });
  }
  function toLocalInput(iso) {
    var d = new Date(iso); if (isNaN(d)) return '';
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function fromLocalInput(v) { var d = new Date(v); return isNaN(d) ? new Date().toISOString() : d.toISOString(); }
  function eventDay(id) { var e = C.events.filter(function (x) { return x.id === id; })[0]; return e && e.start ? toLocalInput(e.start).slice(0, 10) : ''; }
  function todayStr() { return new Date().toISOString().slice(0, 10); }

  /* ---------- unsaved-changes bar ---------- */
  function markDirty() { dirty = true; updateBar(); }
  function updateBar() {
    var bar = $('savebar');
    bar.hidden = !(dirty || conflict);
    bar.classList.toggle('conflict', conflict);
    $('save-msg').textContent = conflict ? 'The site was changed somewhere else. Reload to get the latest version.' : 'You have unsaved changes.';
    $('save').textContent = conflict ? 'Reload' : 'Save changes';
  }
  window.addEventListener('beforeunload', function (e) { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
  $('save').addEventListener('click', function () {
    if (conflict) { dirty = false; conflict = false; loadAll(); return; }
    var badYt = C.talent.items.filter(function (x) { return String(x.youtube || '').trim() && !ytInfo(x.youtube); })[0];
    if (badYt) { showTab('talent'); toast('Talent "' + badYt.name + '": the link is not a YouTube video or playlist. Fix it or clear it, then save.'); return; }
    C.pieces.forEach(function (p) { var d = eventDay(p.event); if (d) p.date = d; });   // a photo takes its event's date
    var btn = $('save'); btn.disabled = true;
    api('PUT', '/api/admin/content', { rev: C.rev, content: C }).then(function (c) {
      C = c; dirty = false; updateBar(); renderPanels(); toast('Saved. The site is updated.');
    }).catch(function (e) {
      if (e.status === 409) { conflict = true; updateBar(); } else toast(e.message);
    }).then(function () { btn.disabled = false; });
  });

  var EMPTY_THUMB = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" fill="#e3eaf0"/><path d="M18 66l18-20 14 14 10-10 18 16v8H18z" fill="#b8c7d4"/><circle cx="66" cy="32" r="7" fill="#b8c7d4"/></svg>');
  /* ---------- form building blocks ---------- */
  function imageField(item, key, label, rename, opts) {
    opts = opts || {};
    var thumb = el('img', { class: 'thumb', alt: '' });
    var seed = item.id || 'hero', cat = '';
    function show() { thumb.src = item[key] || (opts.bg ? EMPTY_THUMB : window.StarArt.make(seed, cat)); }
    show();
    var input = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', hidden: '' });
    var pick = el('button', { type: 'button', class: 'btn sm', text: item[key] ? 'Replace image' : 'Upload image', on: { click: function () { input.click(); } } });
    var clear = el('button', { type: 'button', class: 'btn sm', text: opts.bg ? 'Remove image' : 'Use sample art', on: { click: function () { item[key] = ''; show(); pick.textContent = 'Upload image'; hint.textContent = current(); hint.classList.remove('err'); markDirty(); } } });
    function current() { return item[key] ? 'Saved in the uploads folder as ' + item[key].split('/').pop() : (opts.bg ? 'No image. The plain theme colour is used.' : 'Showing generated sample art'); }
    var hint = el('p', { class: 'hint', text: current() });
    /* Tell the admin when a picture is too small to look sharp as a background. */
    function sizeNote(f) {
      if (!opts.minW || !window.createImageBitmap) return;
      createImageBitmap(f).then(function (bm) {
        var w = bm.width, h = bm.height; if (bm.close) bm.close();
        hint.textContent = current() + '. Picture size: ' + w + ' × ' + h + ' px.' + (w < opts.minW ? ' That is small for a background and may look blurry. Aim for at least ' + opts.minW + ' px wide.' : (w / h < 1.3 ? ' This is nearly square, so a lot of it will be cropped on wide screens. A 16:9 landscape picture fits best.' : ' Good size.'));
        hint.classList.toggle('err', w < opts.minW);
      }).catch(function () { /* not readable in this browser, skip the note */ });
    }
    function upload(f, name) {
      pick.disabled = true; pick.textContent = 'Uploading…';
      return readFile(f).then(function (data) { return api('POST', '/api/admin/upload', { data: data, name: name }); })
        .then(function (r) { item[key] = r.path; show(); hint.textContent = current(); hint.classList.remove('err'); markDirty(); sizeNote(f); })
        .catch(function (e) { toast(e.message); })
        .then(function () { pick.disabled = false; pick.textContent = 'Replace image'; input.value = ''; });
    }
    /* With rename on, the admin sees the file name first and can change it before it is saved. */
    var namer = el('div', { class: 'namer', hidden: '' });
    input.addEventListener('change', function () {
      var f = input.files[0]; if (!f) return;
      if (!rename) { upload(f); return; }
      var ext = (/\.([A-Za-z0-9]+)$/.exec(f.name) || [0, ''])[1].toLowerCase();
      var box = el('input', { class: 'field', type: 'text', maxlength: '70', 'aria-label': 'File name' });
      box.value = f.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^[-_]+|[-_]+$/g, '');
      var go = el('button', { type: 'button', class: 'btn sm primary', text: 'Save image', on: { click: function () { namer.hidden = true; upload(f, box.value); } } });
      var no = el('button', { type: 'button', class: 'btn sm', text: 'Cancel', on: { click: function () { namer.hidden = true; input.value = ''; } } });
      namer.innerHTML = ''; namer.hidden = false;
      namer.appendChild(el('label', null, [document.createTextNode('File name'), box, el('span', { class: 'hint', text: 'Letters, numbers, - and _ only. The ending (.' + (ext || 'png') + ') is set from the picture itself. A name already in use gets -2, -3 and so on, so nothing is overwritten.' })]));
      namer.appendChild(el('div', { class: 'acts' }, [go, no]));
      box.focus();
    });
    return el('div', { class: 'imgfield' }, [thumb, el('div', null, [el('div', { class: 'acts' }, [pick, clear, input]), el('strong', { text: label, class: 'muted' })]), hint, namer]);
  }

  /* A mirror of the server's YouTube link check, so the admin can say what a pasted link is before saving. */
  function ytInfo(v) {
    v = String(v || '').trim(); if (!v) return null;
    var u; try { u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(v) ? v : 'https://' + v); } catch (e) { return null; }
    var host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, ''), vid = '', idRe = /^[A-Za-z0-9_-]{6,64}$/;
    if (host === 'youtu.be') vid = u.pathname.slice(1).split('/')[0];
    else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      if (u.pathname === '/watch') vid = u.searchParams.get('v') || '';
      else { var m = /^\/(?:embed|shorts|live|v)\/([^/?]+)/.exec(u.pathname); if (m) vid = m[1]; }
      if (!vid && u.pathname !== '/playlist' && u.pathname !== '/embed/videoseries') return null;
    } else return null;
    var list = u.searchParams.get('list') || '';
    if (idRe.test(list)) return 'playlist';
    return idRe.test(vid) ? 'video' : null;
  }
  function ytHint(v) { var k = ytInfo(v); return !String(v || '').trim() ? 'Paste a YouTube video or playlist link. A playlist gets a Shuffle button.' : k === 'playlist' ? '✓ Playlist. Visitors get a Shuffle button, and it starts on a random video each time the page loads.' : k === 'video' ? '✓ Single video.' : '✗ That is not a YouTube video or playlist link. Use a link like youtube.com/watch?v=… or youtube.com/playlist?list=…'; }

  function field(item, f) {
    if (f.type === 'image') return imageField(item, f.key, f.label, f.rename, f.opts);
    if (f.type === 'checkbox') {
      var cb = el('input', { type: 'checkbox' }); cb.checked = !!item[f.key];
      cb.addEventListener('change', function () { item[f.key] = cb.checked; markDirty(); });
      return el('label', { class: 'check-row' }, [cb, el('span', { text: f.label })]);
    }
    if (f.type === 'youtube') {
      var yl = el('label', { class: 'wide' }, [el('span', { text: f.label })]), yi = el('input', { class: 'field', type: 'text', maxlength: '300', placeholder: 'https://www.youtube.com/…' });
      yi.value = item[f.key] || ''; var yh = el('p', { class: 'hint', text: ytHint(yi.value) });
      yi.addEventListener('input', function () { item[f.key] = yi.value; yh.textContent = ytHint(yi.value); yh.classList.toggle('err', !!yi.value.trim() && !ytInfo(yi.value)); markDirty(); });
      yh.classList.toggle('err', !!yi.value.trim() && !ytInfo(yi.value));
      yl.appendChild(yi); yl.appendChild(yh); return yl;
    }
    var lab = el('label', { class: f.wide ? 'wide' : '' }, [el('span', { text: f.label })]);
    var inp;
    if (f.type === 'textarea') { inp = el('textarea', { class: 'field', rows: f.rows || 3 }); inp.value = item[f.key] || ''; }
    else if (f.type === 'select') {
      inp = el('select', { class: 'field' });
      f.options().forEach(function (o) { var v = Array.isArray(o) ? o[0] : o, t = Array.isArray(o) ? o[1] : o; inp.appendChild(el('option', { value: v, text: t })); });
      inp.value = item[f.key];
    } else if (f.type === 'localdt') { inp = el('input', { class: 'field', type: 'datetime-local' }); inp.value = item[f.key] || '';
    } else if (f.type === 'datetime') { inp = el('input', { class: 'field', type: 'datetime-local' }); inp.value = toLocalInput(item[f.key]); }
    else {
      inp = el('input', { class: 'field', type: f.type || 'text' }); inp.value = item[f.key] == null ? '' : item[f.key];
      if (f.suggest) {                                   // offer the generations already in use, so spelling stays consistent
        var dl = el('datalist', { id: uid('dl') }); f.suggest().forEach(function (g) { dl.appendChild(el('option', { value: g })); });
        inp.setAttribute('list', dl.id); lab.appendChild(dl);
      }
    }
    if (f.max) inp.maxLength = f.max;
    if (f.type === 'number') inp.min = 0;
    inp.addEventListener('input', function () {
      item[f.key] = f.type === 'number' ? Math.max(0, parseInt(inp.value || '0', 10) || 0) : f.type === 'datetime' ? fromLocalInput(inp.value) : inp.value;
      if (f.onChange) f.onChange(item, inp);
      markDirty();
    });
    lab.appendChild(inp);
    return lab;
  }

  /* One editor for every list: gallery, events, FAQ. */
  function listEditor(host, list, cfg) {
    host.innerHTML = '';
    var add = el('button', { type: 'button', class: 'btn primary', text: cfg.addLabel, on: { click: function () { list[cfg.append ? 'push' : 'unshift'](cfg.make(group && group.value && group.value !== '__none' ? group.value : '')); markDirty(); redraw(); if (cfg.afterChange) cfg.afterChange(); } } });
    var tools = el('div', { class: 'addrow' }, [add]);
    var group = null;
    if (cfg.group) {
      group = el('select', { class: 'field', 'aria-label': 'Filter by event' });
      [['', 'All events']].concat(cfg.group.options()).forEach(function (o) { group.appendChild(el('option', { value: o[0], text: o[1] })); });
      group.addEventListener('change', redraw);
      tools.appendChild(group);
    }
    var filter = null;
    if (cfg.searchable) {
      filter = el('input', { class: 'field', type: 'search', placeholder: 'Filter this list', 'aria-label': 'Filter list' });
      filter.addEventListener('input', redraw);
      tools.appendChild(filter);
    }
    var box = el('div', { class: 'stack' });
    host.appendChild(tools); host.appendChild(box);

    function redraw() {
      box.innerHTML = '';
      var q = filter ? filter.value.trim().toLowerCase() : '';
      var shown = 0;
      list.forEach(function (item, i) {
        if (cfg.include && !cfg.include(item)) return;
        if (q && (cfg.title(item)).toLowerCase().indexOf(q) < 0) return;
        if (group && group.value && item[cfg.group.key] !== (group.value === '__none' ? '' : group.value)) return;
        shown++;
        var head = el('div', { class: 'item-head' }, [
          el('strong', { text: cfg.title(item) || cfg.noun }),
          el('div', { class: 'mini' }, [
            el('button', { type: 'button', class: 'btn sm', 'aria-label': 'Move up', text: '↑', on: { click: function () { if (i > 0) { var t = list[i - 1]; list[i - 1] = list[i]; list[i] = t; markDirty(); redraw(); if (cfg.afterChange) cfg.afterChange(); } } } }),
            el('button', { type: 'button', class: 'btn sm', 'aria-label': 'Move down', text: '↓', on: { click: function () { if (i < list.length - 1) { var t = list[i + 1]; list[i + 1] = list[i]; list[i] = t; markDirty(); redraw(); if (cfg.afterChange) cfg.afterChange(); } } } }),
            el('button', { type: 'button', class: 'btn sm danger', text: 'Delete', on: { click: function () { if (confirm('Delete this ' + cfg.noun + '?')) { list.splice(i, 1); markDirty(); redraw(); if (cfg.afterChange) cfg.afterChange(); } } } })
          ])
        ]);
        var fields = el('div', { class: 'fields' });
        cfg.fields().forEach(function (f) { fields.appendChild(field(item, f)); });
        box.appendChild(el('div', { class: 'item' }, [head, fields]));
      });
      if (!shown) box.appendChild(el('div', { class: 'list-empty', text: (q || (group && group.value)) ? 'Nothing matches that filter.' : cfg.empty }));
    }
    redraw();
  }

  /* ---------- panels ---------- */
  var TABS = [['site', 'Main'], ['gallery', 'Gallery'], ['events', 'Upcoming'], ['alt', 'Alternative'], ['talent', 'Talent'], ['faq', 'FAQ'], ['account', 'Account']];

  function panel(id, title, note) {
    var p = el('section', { class: 'panel', id: 'panel-' + id, role: 'tabpanel', hidden: '' }, [el('h2', { text: title })]);
    if (note) p.appendChild(el('p', { class: 'muted', text: note }));
    return p;
  }

  function sitePanel() {
    var p = panel('site', 'Main', 'The words and the main picture at the top of your home page.');
    var s = C.site, f = el('div', { class: 'stack' });
    var box = el('div', { class: 'item' }, [el('div', { class: 'fields' }, [
      field(s, { key: 'name', label: 'Site name', max: 60 }),
      field(s, { key: 'eyebrow', label: 'Line above the headline', max: 100 }),
      field(s, { key: 'headline', label: 'Headline', max: 140, wide: true }),
      field(s, { key: 'lead', label: 'Intro paragraphs. A blank line starts a new paragraph.', type: 'textarea', rows: 8, max: 1500, wide: true }),
      field(s, { key: 'footer', label: 'Footer text', type: 'textarea', max: 600, wide: true }),
      imageField(s, 'heroImage', 'Fallback picture. The top of the home page plays a random slideshow of gallery photos, and shows this only while the gallery has no photos.')
    ])]);
    f.appendChild(box);
    var TIP = ' Best size: 2560 × 1440 px (16:9, landscape). Smallest that still looks sharp: 1920 × 1080 px. JPG or WebP under 1 MB loads fastest (up to 6 MB is accepted). Keep the main subject near the middle, because phones crop the left and right edges.';
    var bg = el('div', { class: 'item' }, [el('h3', { text: 'Section backgrounds' }),
      el('p', { class: 'hint', text: 'Each picture fills the background of one part of the home page and stays in place while visitors scroll.' + TIP }),
      el('div', { class: 'fields' }, [
        imageField(s, 'bgMain', '1. Main part: the top banner and gallery', false, { bg: true, minW: 1920 }),
        imageField(s, 'bgCalendar', '2. Calendar: the event calendar section', false, { bg: true, minW: 1920 }),
        imageField(s, 'bgCommunity', '3. FAQ: the questions section down to the footer', false, { bg: true, minW: 1920 }),
        field(s, { key: 'bgVeil', label: 'Veil over the backgrounds, so the text stays easy to read', type: 'select', options: function () { return [['0', 'None (picture at full strength)'], ['40', 'Light'], ['70', 'Medium (recommended)'], ['85', 'Strong']]; } })
      ])]);
    f.appendChild(bg); p.appendChild(f);
    return p;
  }

  function galleryPanel() {
    var p = panel('gallery', 'Gallery', 'Add, replace and remove pictures, and choose which event each belongs to.');
    var mgr = el('div', { class: 'item' });
    var host = el('div', { class: 'gap-top' });
    p.appendChild(mgr); p.appendChild(host);

    function eventTitleOf(id) { var e = C.events.filter(function (x) { return x.id === id; })[0]; return e ? e.title : 'No event'; }
    function pieceCount(id) { return C.pieces.filter(function (x) { return x.event === id; }).length; }

    function drawPieces() {
      listEditor(host, C.pieces, {
        noun: 'piece', addLabel: 'Add a piece', empty: 'No pieces yet. Add the first one.', searchable: true,
        group: { key: 'event', options: function () { return eventOptions().concat([['__none', 'No event']]); } },
        title: function (i) { var e = C.events.filter(function (x) { return x.id === i.event; })[0]; return (e ? e.title : 'No event') + ' · ' + (eventDay(i.event) || i.date || ''); },
        make: function (ev) { return { id: uid('p'), title: 'Photo', artist: '', event: ev || '', date: eventDay(ev) || todayStr(), likes: 0, image: '', highlight: false }; },
        fields: function () { return [
          { type: 'image', key: 'image', label: 'Picture' },
          { key: 'event', label: 'Event', type: 'select', options: function () { return [['', 'No event']].concat(eventOptions()); },
            onChange: function (item, sel) {                       // picking an event copies its date onto the photo
              var d = eventDay(item.event); if (!d) return;
              item.date = d;
              var box = sel.closest('.item'), hd = box && box.querySelector('.item-head strong');
              if (hd) hd.textContent = eventTitleOf(item.event) + ' · ' + d;
            } },
        ]; }
      });
    }

    function drawMgr() {
      mgr.innerHTML = '';
      mgr.appendChild(el('div', { class: 'item-head' }, [
        el('h3', { text: 'Events in the gallery' }),
        el('button', { type: 'button', class: 'btn primary sm', text: 'Add an event', on: { click: function () {
          var d = new Date(); d.setHours(0, 0, 0, 0);
          C.events.unshift({ id: uid('e'), title: 'New event', desc: '', start: d.toISOString(), place: '' });
          markDirty(); drawMgr(); drawPieces();
        } } })
      ]));
      mgr.appendChild(el('p', { class: 'muted', text: 'Rename an event or change its date here. Events dated in the past only appear as gallery buttons. Upcoming events also show on the Upcoming page. Add a description, place or link in the Upcoming tab (older events are under "Past events and meet-ups").' }));
      var rows = el('div', { class: 'stack' });
      var sorted = C.events.slice().sort(function (a, b) { return new Date(b.start) - new Date(a.start); });
      if (!sorted.length) rows.appendChild(el('div', { class: 'list-empty', text: 'No events yet. Add the first one.' }));
      sorted.forEach(function (ev) {
        var title = el('input', { class: 'field', type: 'text', maxlength: '80', 'aria-label': 'Event name' }); title.value = ev.title;
        title.addEventListener('input', function () { ev.title = title.value; markDirty(); });
        title.addEventListener('change', drawPieces);
        var date = el('input', { class: 'field', type: 'date', 'aria-label': 'Event date' }); date.value = toLocalInput(ev.start).slice(0, 10);
        date.addEventListener('change', function () {
          if (!date.value) return;
          var d = new Date(ev.start); if (isNaN(d)) d = new Date();
          var parts = date.value.split('-'); d.setFullYear(+parts[0], +parts[1] - 1, +parts[2]);
          ev.start = d.toISOString(); markDirty(); drawMgr(); drawPieces();
        });
        var n = pieceCount(ev.id);
        var del = el('button', { type: 'button', class: 'btn sm danger', text: 'Remove', on: { click: function () {
          if (!confirm('Remove "' + ev.title + '"? Its ' + n + (n === 1 ? ' picture stays' : ' pictures stay') + ' in the gallery and moves to "No event".')) return;
          C.pieces.forEach(function (x) { if (x.event === ev.id) x.event = ''; });
          C.events.splice(C.events.indexOf(ev), 1);
          markDirty(); drawMgr(); drawPieces();
        } } });
        rows.appendChild(el('div', { class: 'evrow' }, [title, date, el('span', { class: 'muted', text: n + (n === 1 ? ' picture' : ' pictures') }), del]));
      });
      mgr.appendChild(rows);
    }
    drawMgr(); drawPieces();
    return p;
  }

  function isUpcoming(e) { return new Date(e.start).getTime() >= Date.now() - 3 * 3600e3; }
  function eventFields() {
    return [
      { key: 'title', label: 'Name', max: 80 },
      { key: 'start', label: 'Date and time (your local time)', type: 'datetime' },
      { key: 'link', label: 'Link on the name (optional, for example https://...)', type: 'url', max: 500, wide: true },
      { key: 'place', label: 'Where', max: 80 },
      { key: 'desc', label: 'Description', type: 'textarea', max: 300, wide: true }
    ];
  }
  function rebuildEvents() {
    var old = $('panel-events'); if (!old) return;
    var det = old.querySelector('details.past'), wasOpen = det && det.open;
    var fresh = eventsPanel(); old.replaceWith(fresh); fresh.hidden = false;
    if (wasOpen) fresh.querySelector('details.past').open = true;
  }
  function eventsPanel() {
    var p = panel('events', 'Upcoming events', 'These show on the Upcoming page and in the calendar. Add a link and the event name becomes a clickable link that opens in a new tab. An event moves to the past list a few hours after it starts.');
    var upHost = el('div'); p.appendChild(upHost);
    listEditor(upHost, C.events, {
      noun: 'event', addLabel: 'Add an upcoming event', empty: 'No upcoming events yet. Add one.', include: isUpcoming, afterChange: rebuildEvents,
      title: function (i) { return i.title; },
      make: function () { return { id: uid('e'), title: 'New event', desc: '', link: '', start: new Date(Date.now() + 7 * 864e5).toISOString(), place: 'Online' }; },
      fields: eventFields
    });
    var det = el('details', { class: 'past' }, [el('summary', { text: 'Past events and meet-ups' })]);
    var pastHost = el('div', { class: 'gap-top' }); det.appendChild(pastHost); p.appendChild(det);
    listEditor(pastHost, C.events, {
      noun: 'event', addLabel: 'Add a past event', empty: 'No past events yet.', include: function (e) { return !isUpcoming(e); }, afterChange: rebuildEvents,
      title: function (i) { return i.title; },
      make: function () { return { id: uid('e'), title: 'Past event', desc: '', link: '', start: new Date(Date.now() - 864e5).toISOString(), place: 'In person' }; },
      fields: eventFields
    });
    return p;
  }

  /* ---------- Alternative: tabs made of blocks ---------- */
  var openTabs = {};
  var WIDTH_OPTS = function () { return [['full', 'Full width'], ['left', 'Left column'], ['right', 'Right column']]; };
  function tabOptions() { return C.alt.tabs.map(function (t) { return [t.id, 'Tab: ' + t.label]; }); }

  /* Where a button or ticket leads: a web address, or one of the tabs. */
  function linkControls(b) {
    var sel = el('select', { class: 'field' });
    sel.appendChild(el('option', { value: '', text: 'A web address' }));
    tabOptions().forEach(function (o) { sel.appendChild(el('option', { value: o[0], text: o[1] })); });
    sel.value = b.tab || '';
    var urlLab = field(b, { key: 'url', label: 'Web address (leave empty to grey the button out)', type: 'url', max: 500, wide: true });
    function sync() { urlLab.hidden = !!sel.value; }
    sel.addEventListener('change', function () { b.tab = sel.value; sync(); markDirty(); });
    sync();
    return [el('label', null, [el('span', { text: 'Opens' }), sel]), urlLab];
  }

  function tableEditor(b) {
    var wrap = el('div', { class: 'tbl-edit' });
    function cell(get, set, label) {
      var i = el('input', { class: 'field', type: 'text', maxlength: '200', 'aria-label': label }); i.value = get();
      i.addEventListener('input', function () { set(i.value); markDirty(); }); return i;
    }
    function draw() {
      wrap.innerHTML = '';
      var tbl = el('table'), hr = el('tr');
      b.cols.forEach(function (c, ci) {
        var th = el('th', null, [cell(function () { return b.cols[ci]; }, function (v) { b.cols[ci] = v; }, 'Column ' + (ci + 1) + ' heading')]);
        if (b.cols.length > 1) th.appendChild(el('button', { type: 'button', class: 'btn sm danger', text: 'Remove column', on: { click: function () { b.cols.splice(ci, 1); b.rows.forEach(function (r) { r.splice(ci, 1); }); markDirty(); draw(); } } }));
        hr.appendChild(th);
      });
      hr.appendChild(el('th'));
      tbl.appendChild(el('thead', null, [hr]));
      var tb = el('tbody');
      b.rows.forEach(function (r, ri) {
        var tr = el('tr');
        b.cols.forEach(function (c, ci) { tr.appendChild(el('td', null, [cell(function () { return b.rows[ri][ci] || ''; }, function (v) { b.rows[ri][ci] = v; }, 'Row ' + (ri + 1) + ', column ' + (ci + 1))])); });
        tr.appendChild(el('td', null, [el('button', { type: 'button', class: 'btn sm danger', text: 'Remove row', on: { click: function () { b.rows.splice(ri, 1); markDirty(); draw(); } } })]));
        tb.appendChild(tr);
      });
      tbl.appendChild(tb);
      wrap.appendChild(el('div', { class: 'tbl-scroll' }, [tbl]));
      wrap.appendChild(el('div', { class: 'acts' }, [
        el('button', { type: 'button', class: 'btn sm', text: 'Add a row', on: { click: function () { b.rows.push(b.cols.map(function () { return ''; })); markDirty(); draw(); } } }),
        el('button', { type: 'button', class: 'btn sm', text: 'Add a column', on: { click: function () { if (b.cols.length >= 6) { toast('A table can have up to 6 columns.'); return; } b.cols.push('Column ' + (b.cols.length + 1)); b.rows.forEach(function (r) { r.push(''); }); markDirty(); draw(); } } })
      ]));
      wrap.appendChild(el('p', { class: 'hint', text: 'The first row holds the column headings. Clear them all to hide the heading row.' }));
    }
    draw(); return wrap;
  }

  function subList(b, key, noun, addLabel, make, fields, titleFn) {
    var host = el('div', { class: 'sublist' });
    listEditor(host, b[key], { noun: noun, addLabel: addLabel, append: true, empty: 'Nothing here yet.', make: make, fields: function () { return fields; }, title: titleFn || function (i) { return i.title || i.text || i.name || i.caption || i.what || i.date || ''; } });
    return host;
  }

  var BLOCKS = {
    hero: { name: 'Title banner', make: function () { return { title: 'New title', tagline: '', lead: '' }; },
      sum: function (b) { return b.title; }, build: function (b) { return [field(b, { key: 'title', label: 'Big title', max: 80 }), field(b, { key: 'tagline', label: 'Tagline', max: 160, wide: true }), field(b, { key: 'lead', label: 'Intro line', type: 'textarea', rows: 2, max: 400, wide: true })]; } },
    heading: { name: 'Heading', make: function () { return { text: 'New heading', sub: '', level: 'big' }; },
      sum: function (b) { return b.text; }, build: function (b) { return [field(b, { key: 'text', label: 'Heading', max: 80 }), field(b, { key: 'level', label: 'Size', type: 'select', options: function () { return [['big', 'Large'], ['small', 'Small']]; } }), field(b, { key: 'sub', label: 'Line under the heading (optional)', max: 200, wide: true })]; } },
    text: { name: 'Text', make: function () { return { text: 'Write something here.', style: 'plain' }; },
      sum: function (b) { return b.text; }, build: function (b) { return [field(b, { key: 'text', label: 'Text. A blank line starts a new paragraph.', type: 'textarea', rows: 5, max: 2000, wide: true }), field(b, { key: 'style', label: 'Look', type: 'select', options: function () { return [['plain', 'Normal text'], ['note', 'Highlighted note']]; } })]; } },
    image: { name: 'Picture', make: function () { return { image: '', caption: '', alt: '' }; },
      sum: function (b) { return b.caption || (b.image ? 'Picture' : 'No picture yet'); }, build: function (b) { return [field(b, { key: 'image', type: 'image', label: 'Picture' }), field(b, { key: 'caption', label: 'Caption (optional)', max: 160, wide: true }), field(b, { key: 'alt', label: 'Description for screen readers (optional)', max: 120, wide: true })]; } },
    gallery: { name: 'Picture gallery', make: function () { return { items: [] }; },
      sum: function (b) { return b.items.length + ' pictures'; }, build: function (b) { return [subList(b, 'items', 'picture', 'Add a picture', function () { return { id: uid('x'), image: '', caption: '' }; }, [{ key: 'image', type: 'image', label: 'Picture' }, { key: 'caption', label: 'Caption (optional)', max: 100, wide: true }], function (i) { return i.caption || (i.image ? 'Picture' : 'No picture yet'); })]; } },
    table: { name: 'Table', make: function () { return { cols: ['Column 1', 'Column 2'], rows: [['', ''], ['', '']], caption: '' }; },
      sum: function (b) { return b.cols.length + ' columns, ' + b.rows.length + ' rows'; }, build: function (b) { return [field(b, { key: 'caption', label: 'Table title (optional)', max: 160, wide: true }), tableEditor(b)]; } },
    list: { name: 'List', make: function () { return { style: 'bullet', items: [{ id: uid('x'), text: 'First item' }] }; },
      sum: function (b) { return b.items.length + ' items'; }, build: function (b) { return [field(b, { key: 'style', label: 'Style', type: 'select', options: function () { return [['bullet', 'Bullets'], ['number', 'Numbered'], ['check', 'Ticks']]; } }), subList(b, 'items', 'item', 'Add an item', function () { return { id: uid('x'), text: 'New item' }; }, [{ key: 'text', label: 'Item', max: 200, wide: true }])]; } },
    cards: { name: 'Cards', make: function () { return { bullets: false, items: [{ id: uid('x'), title: 'Card title', text: '', image: '' }] }; },
      sum: function (b) { return b.items.length + ' cards'; }, build: function (b) { return [field(b, { key: 'bullets', type: 'checkbox', label: 'Show each card\'s text as a bullet list (one line per bullet, no pictures)' }), subList(b, 'items', 'card', 'Add a card', function () { return { id: uid('x'), title: 'New card', text: '', image: '' }; }, [{ key: 'title', label: 'Title', max: 80 }, { key: 'text', label: 'Text', type: 'textarea', rows: 3, max: 500, wide: true }, { key: 'image', type: 'image', label: 'Picture (optional)' }])]; } },
    timeline: { name: 'Timeline', make: function () { return { items: [{ id: uid('x'), time: '7:00 PM', title: 'First thing', note: '' }] }; },
      sum: function (b) { return b.items.length + ' rows'; }, build: function (b) { return [subList(b, 'items', 'row', 'Add a row', function () { return { id: uid('x'), time: '', title: 'New item', note: '' }; }, [{ key: 'time', label: 'Time', max: 30 }, { key: 'title', label: 'What happens', max: 80 }, { key: 'note', label: 'Short note', max: 160, wide: true }], function (i) { return (i.time ? i.time + '  ' : '') + i.title; })]; } },
    eventinfo: { name: 'Date, time and venue', make: function () { return {}; }, sum: function () { return 'From Page settings'; },
      build: function () { return [el('p', { class: 'muted wide', text: 'Shows the date, time and venue from Page settings at the top of this tab. Change them there.' })]; } },
    countdown: { name: 'Countdown', make: function () { return { label: 'Doors open in' }; }, sum: function (b) { return b.label; },
      build: function (b) { return [field(b, { key: 'label', label: 'Label above the numbers', max: 40 }), el('p', { class: 'muted wide', text: 'Counts down to "Doors open" in Page settings.' })]; } },
    strip: { name: 'Sideways picture strip', make: function () { return { label: 'Scroll sideways', items: [{ id: uid('x'), title: 'New picture', by: '', url: '', image: '' }] }; },
      sum: function (b) { return b.items.length + ' cards'; }, build: function (b) { return [field(b, { key: 'label', label: 'Small label above the strip', max: 40 }), subList(b, 'items', 'card', 'Add a card', function () { return { id: uid('x'), title: 'New picture', by: '', url: '', image: '' }; }, [{ key: 'title', label: 'Title', max: 60 }, { key: 'by', label: 'Credit', max: 60 }, { key: 'url', label: 'Link (optional)', type: 'url', max: 500, wide: true }, { key: 'image', type: 'image', label: 'Picture' }])]; } },
    ticket: { name: 'Ticket card', make: function () { return { label: 'Ticket', price: '$0', ref: '', buttonLabel: 'Register', note: '', tab: '', url: '', includes: [{ id: uid('x'), text: 'Entry' }] }; },
      sum: function (b) { return b.label + ' ' + b.price; }, build: function (b) { return [field(b, { key: 'label', label: 'Label', max: 40 }), field(b, { key: 'price', label: 'Price', max: 20 }), field(b, { key: 'ref', label: 'Reference code (optional)', max: 30 }), field(b, { key: 'buttonLabel', label: 'Button text (empty for no button)', max: 40 })].concat(linkControls(b), [field(b, { key: 'note', label: 'Message shown while the button has no link', max: 200, wide: true }), el('strong', { class: 'wide muted', text: 'What the ticket includes' }), subList(b, 'includes', 'item', 'Add an item', function () { return { id: uid('x'), text: 'New item' }; }, [{ key: 'text', label: 'Item', max: 80, wide: true }])]); } },
    steps: { name: 'Numbered steps', make: function () { return { items: [{ id: uid('x'), date: '', what: 'First step' }] }; },
      sum: function (b) { return b.items.length + ' steps'; }, build: function (b) { return [subList(b, 'items', 'step', 'Add a step', function () { return { id: uid('x'), date: '', what: 'New step' }; }, [{ key: 'date', label: 'Date (any text)', max: 30 }, { key: 'what', label: 'What happens', max: 100 }], function (i) { return (i.date ? i.date + '  ' : '') + i.what; })]; } },
    button: { name: 'Button', make: function () { return { label: 'Button', style: 'primary', note: '', tab: '', url: '' }; }, sum: function (b) { return b.label; },
      build: function (b) { return [field(b, { key: 'label', label: 'Button text', max: 60 }), field(b, { key: 'style', label: 'Look', type: 'select', options: function () { return [['primary', 'Solid'], ['ghost', 'Outline'], ['big', 'Large solid']]; } })].concat(linkControls(b), [field(b, { key: 'note', label: 'Message shown while the button has no link', max: 200, wide: true })]); } },
    links: { name: 'Link pills', make: function () { return { items: [{ id: uid('x'), name: 'Website', url: '' }] }; },
      sum: function (b) { return b.items.length + ' links'; }, build: function (b) { return [subList(b, 'items', 'link', 'Add a link', function () { return { id: uid('x'), name: 'New link', url: '' }; }, [{ key: 'name', label: 'Name', max: 40 }, { key: 'url', label: 'Address (empty shows the name without a link)', type: 'url', max: 500 }])]; } }
  };
  var BLOCK_ORDER = ['heading', 'text', 'image', 'table', 'list', 'cards', 'gallery', 'timeline', 'button', 'links', 'hero', 'strip', 'ticket', 'steps', 'eventinfo', 'countdown'];

  /* Slider that moves a tab's background picture up or down, with a small preview of what shows. */
  function bgPosField(t) {
    if (t.bgY == null) t.bgY = 50;
    var prev = el('div', { class: 'bgprev', role: 'img', 'aria-label': 'Preview of the background position' });
    var range = el('input', { type: 'range', min: '0', max: '100', step: '1', 'aria-label': 'Move the picture up or down' });
    var out = el('span', { class: 'muted' });
    function paint() {
      prev.style.setProperty('background-image', t.bg ? 'url("' + t.bg + '")' : 'none');
      prev.style.setProperty('background-position', 'center ' + t.bgY + '%');
      out.textContent = t.bgY === 0 ? 'Top of the picture' : t.bgY === 100 ? 'Bottom of the picture' : t.bgY === 50 ? 'Centred' : t.bgY + '% down';
    }
    range.value = String(t.bgY);
    range.addEventListener('input', function () { t.bgY = parseInt(range.value, 10) || 0; paint(); markDirty(); });
    paint();
    return el('label', { class: 'wide' }, [
      el('span', { text: 'Move the picture up or down to choose which part shows. The preview is a rough guide: the real page crops differently on a taller or wider window.' }),
      el('div', { class: 'row-inline' }, [el('span', { class: 'muted', text: 'Up' }), range, el('span', { class: 'muted', text: 'Down' }), out]),
      prev
    ]);
  }

  function altPanel() {
    var A = C.alt;
    var p = panel('alt', 'Alternative', 'The Starlit Eve page at /alternative. It is not linked from the home page menu, so share the address directly. Add, rename, reorder and remove its tabs, and build each tab from blocks: text, pictures, tables, lists, cards and more.');
    p.appendChild(el('p', null, [el('a', { class: 'btn sm', href: '/alternative', target: '_blank', rel: 'noopener', text: 'Open the Alternative page' })]));

    p.appendChild(el('h3', { text: 'Page settings', class: 'gap-top' }));
    p.appendChild(el('p', { class: 'muted', text: 'Used across the page: the name in the sidebar, the date box, the countdown and the notice at the end. Times are the clock time at the venue, not your own time zone.' }));
    var fe = el('div', { class: 'fields' });
    [{ key: 'brand', label: 'Page name (top left)', max: 40 },
      { key: 'doors', label: 'Doors open', type: 'localdt' }, { key: 'start', label: 'Starts', type: 'localdt' }, { key: 'end', label: 'Ends', type: 'localdt' },
      { key: 'tzOffset', label: 'Time zone offset from UTC, for the countdown (for example +08:00)', max: 6 },
      { key: 'tzLabel', label: 'Time zone name shown on the page (for example MYT)', max: 8 },
      { key: 'footer', label: 'Notice at the bottom of the last tab', type: 'textarea', rows: 2, max: 400, wide: true }
    ].forEach(function (f) { fe.appendChild(field(A, f)); });
    p.appendChild(el('div', { class: 'item' }, [fe]));

    p.appendChild(el('h3', { text: 'Locations', class: 'gap-top' }));
    p.appendChild(el('p', { class: 'muted', text: 'Where the event happens. Add one for each place if it runs in more than one. The map link is optional and turns the name into a link. They show in the date box, the countdown line and the "Date, time and venue" block.' }));
    if (!Array.isArray(A.venues)) A.venues = A.venue ? [{ id: uid('v'), name: A.venue, mapUrl: A.mapUrl || '' }] : [];
    var vh = el('div'); p.appendChild(vh);
    listEditor(vh, A.venues, {
      noun: 'location', addLabel: 'Add a location', empty: 'No location yet. Add one.', append: true,
      title: function (i) { return i.name; },
      make: function () { return { id: uid('v'), name: 'New location', mapUrl: '' }; },
      fields: function () { return [{ key: 'name', label: 'Name', max: 100 }, { key: 'mapUrl', label: 'Map link (optional)', type: 'url', max: 500, wide: true }]; }
    });

    p.appendChild(el('h3', { text: 'Tabs', class: 'gap-top' }));
    p.appendChild(el('p', { class: 'muted', text: 'Each tab is one screen of the page. Blocks set to "Left column" and "Right column" that follow each other sit side by side. A tab taller than the window scrolls.' }));
    var addTab = el('button', { type: 'button', class: 'btn primary', text: 'Add a tab', on: { click: function () { var t = { id: uid('t'), label: 'New tab', blocks: [] }; A.tabs.push(t); openTabs[t.id] = true; markDirty(); drawTabs(); } } });
    p.appendChild(el('div', { class: 'addrow' }, [addTab]));
    var host = el('div', { class: 'stack' }); p.appendChild(host);

    function move(list, i, d) { var k = i + d; if (k < 0 || k >= list.length) return; var t = list[i]; list[i] = list[k]; list[k] = t; markDirty(); drawTabs(); }

    function blockCard(tab, b, bi) {
      var def = BLOCKS[b.type];
      var head = el('div', { class: 'item-head' }, [
        el('strong', { text: def.name + (def.sum(b) ? ' · ' + String(def.sum(b)).replace(/\s+/g, ' ').slice(0, 50) : '') }),
        el('div', { class: 'mini' }, [
          el('button', { type: 'button', class: 'btn sm', 'aria-label': 'Move block up', text: '↑', on: { click: function () { move(tab.blocks, bi, -1); } } }),
          el('button', { type: 'button', class: 'btn sm', 'aria-label': 'Move block down', text: '↓', on: { click: function () { move(tab.blocks, bi, 1); } } }),
          el('button', { type: 'button', class: 'btn sm danger', text: 'Delete', on: { click: function () { if (confirm('Delete this ' + def.name.toLowerCase() + ' block?')) { tab.blocks.splice(bi, 1); markDirty(); drawTabs(); } } } })
        ])
      ]);
      var fields = el('div', { class: 'fields' }, [field(b, { key: 'width', label: 'Where it sits', type: 'select', options: WIDTH_OPTS })]);
      def.build(b).forEach(function (n) { fields.appendChild(n); });
      return el('div', { class: 'item blockcard' }, [head, fields]);
    }

    function tabCard(t, ti) {
      var det = el('details', { class: 'tabcard' }, [el('summary', { text: (ti + 1) + '. ' + t.label + '  (' + t.blocks.length + (t.blocks.length === 1 ? ' block)' : ' blocks)') })]);
      if (openTabs[t.id]) det.open = true;
      det.addEventListener('toggle', function () { openTabs[t.id] = det.open; });
      var name = el('input', { class: 'field', type: 'text', maxlength: '30', 'aria-label': 'Tab name' }); name.value = t.label;
      name.addEventListener('input', function () { t.label = name.value; markDirty(); });
      name.addEventListener('change', drawTabs);
      det.appendChild(el('div', { class: 'tabhead' }, [
        el('label', null, [el('span', { text: 'Tab name' }), name]),
        el('div', { class: 'mini' }, [
          el('button', { type: 'button', class: 'btn sm', text: '↑ Earlier', on: { click: function () { move(A.tabs, ti, -1); } } }),
          el('button', { type: 'button', class: 'btn sm', text: 'Later ↓', on: { click: function () { move(A.tabs, ti, 1); } } }),
          el('button', { type: 'button', class: 'btn sm danger', text: 'Delete tab', on: { click: function () {
            if (A.tabs.length < 2) { toast('Keep at least one tab. Rename it or empty it instead.'); return; }
            if (confirm('Delete the tab "' + t.label + '" and everything on it? Buttons that pointed to it lose their link.')) { A.tabs.splice(ti, 1); markDirty(); drawTabs(); }
          } } })
        ])
      ]));
      /* the picture behind this tab */
      if (t.veil == null) t.veil = 60;
      det.appendChild(el('div', { class: 'item' }, [el('h3', { text: 'Tab background' }),
        el('p', { class: 'hint', text: 'A picture behind this tab only. Best size: 2560 × 1440 px (16:9, landscape); the smallest that still looks sharp is 1920 × 1080 px. JPG or WebP under 1 MB loads fastest (up to 6 MB is accepted). Leave it empty for the plain colour.' }),
        el('div', { class: 'fields' }, [
          imageField(t, 'bg', 'Background picture', false, { bg: true, minW: 1920 }),
          bgPosField(t),
          field(t, { key: 'veil', label: 'Veil over the picture, so the text stays easy to read', type: 'select', options: function () { return [['0', 'None (picture at full strength)'], ['40', 'Light'], ['60', 'Medium (recommended)'], ['80', 'Strong']]; }, onChange: function (item, sel) { item.veil = parseInt(sel.value, 10); } })
        ])]));
      var stack = el('div', { class: 'stack' });
      if (!t.blocks.length) stack.appendChild(el('div', { class: 'list-empty', text: 'This tab is empty. Add a block below.' }));
      t.blocks.forEach(function (b, bi) { stack.appendChild(blockCard(t, b, bi)); });
      det.appendChild(stack);
      var sel = el('select', { class: 'field', 'aria-label': 'Block type' });
      BLOCK_ORDER.forEach(function (k) { sel.appendChild(el('option', { value: k, text: BLOCKS[k].name })); });
      det.appendChild(el('div', { class: 'addrow gap-top' }, [sel, el('button', { type: 'button', class: 'btn primary', text: 'Add block', on: { click: function () {
        var b = BLOCKS[sel.value].make(); b.id = uid('b'); b.type = sel.value; b.width = 'full'; t.blocks.push(b); openTabs[t.id] = true; markDirty(); drawTabs();
      } } })]));
      return det;
    }

    function drawTabs() {
      host.innerHTML = '';
      A.tabs.forEach(function (t, i) { host.appendChild(tabCard(t, i)); });
    }
    drawTabs();
    return p;
  }

  function talentPanel() {
    var T = C.talent;
    var p = panel('talent', 'Talent', 'The Talent page at /talent, linked from the home page menu. Each person has a name, generation (used for the filter on the page), short bio, picture and a viewing window for a YouTube video or playlist.');
    p.appendChild(el('p', null, [el('a', { class: 'btn sm', href: '/talent', target: '_blank', rel: 'noopener', text: 'Open the Talent page' })]));
    var fe = el('div', { class: 'fields' });
    [{ key: 'title', label: 'Page title', max: 60 }, { key: 'intro', label: 'Intro line (optional)', type: 'textarea', rows: 2, max: 400, wide: true }].forEach(function (f) { fe.appendChild(field(T, f)); });
    p.appendChild(el('div', { class: 'item' }, [fe]));
    p.appendChild(el('h3', { text: 'People', class: 'gap-top' }));
    var host = el('div'); p.appendChild(host);
    listEditor(host, T.items, {
      noun: 'person', addLabel: 'Add a person', empty: 'No one yet. Add a person.', title: function (i) { return i.name; },
      make: function () { return { id: uid('tl'), name: 'New talent', generation: '', birthday: '', bio: '', image: '', youtube: '' }; },
      fields: function () { return [
        { key: 'name', label: 'Name', max: 60 }, { key: 'generation', label: 'Generation. People with the same text are grouped under one filter button.', max: 60, suggest: function () { var seen = {}; return C.talent.items.map(function (x) { return (x.generation || '').trim(); }).filter(function (g) { if (!g || seen[g]) return false; seen[g] = 1; return true; }); } },
        { key: 'birthday', label: 'Birthday (pick from the calendar). It is added to the main calendar in pink every year, and the year counts the birthdays, so 22 March 2017 shows as the 10th birthday on 22 March 2027.', type: 'date' },
        { key: 'bio', label: 'Short bio (optional)', type: 'textarea', rows: 3, max: 600, wide: true },
        { key: 'image', type: 'image', label: 'Picture', rename: true },
        { key: 'youtube', type: 'youtube', label: 'YouTube video or playlist link' }
      ]; }
    });
    return p;
  }

  function faqPanel() {
    var p = panel('faq', 'FAQ', 'Questions and answers shown at the bottom of the home page.');
    var host = el('div'); p.appendChild(host);
    listEditor(host, C.faq, {
      noun: 'question', addLabel: 'Add a question', empty: 'No questions yet.', title: function (i) { return i.q; },
      make: function () { return { id: uid('f'), q: 'New question', a: '' }; },
      fields: function () { return [{ key: 'q', label: 'Question', max: 160, wide: true }, { key: 'a', label: 'Answer', type: 'textarea', max: 800, wide: true, rows: 4 }]; }
    });
    return p;
  }

  function accountPanel() {
    var p = panel('account', 'Account', 'Change your password. Other signed-in devices are signed out.');
    var cur = el('input', { class: 'field', type: 'password', id: 'pw-cur', autocomplete: 'current-password' });
    var nxt = el('input', { class: 'field', type: 'password', id: 'pw-new', autocomplete: 'new-password' });
    var rep = el('input', { class: 'field', type: 'password', id: 'pw-rep', autocomplete: 'new-password' });
    var err = el('p', { class: 'err', role: 'alert' });
    var form = el('form', { class: 'item narrow' }, [
      el('label', { for: 'pw-cur' }, [el('span', { text: 'Current password' }), cur]),
      el('label', { for: 'pw-new' }, [el('span', { text: 'New password (10+ characters)' }), nxt]),
      el('label', { for: 'pw-rep' }, [el('span', { text: 'Repeat new password' }), rep]),
      err, el('div', null, [el('button', { class: 'btn primary', type: 'submit', text: 'Change password' })])
    ]);
    form.addEventListener('submit', function (e) {
      e.preventDefault(); err.textContent = '';
      if (nxt.value.length < 10) { err.textContent = 'Use at least 10 characters.'; return; }
      if (nxt.value !== rep.value) { err.textContent = 'The two new passwords do not match.'; return; }
      api('POST', '/api/admin/password', { current: cur.value, next: nxt.value })
        .then(function () { form.reset(); toast('Password changed.'); }).catch(function (e2) { err.textContent = e2.message; });
    });
    p.appendChild(form);
    return p;
  }

  function renderPanels() {
    var host = $('panels'); host.innerHTML = '';
    [sitePanel(), galleryPanel(), eventsPanel(), altPanel(), talentPanel(), faqPanel(), accountPanel()].forEach(function (p) { host.appendChild(p); });
    showTab(activeTab);
  }
  function buildTabs() {
    var t = $('tabs'); t.innerHTML = '';
    TABS.forEach(function (x) {
      t.appendChild(el('button', { type: 'button', class: 'tab', role: 'tab', 'data-tab': x[0], text: x[1], on: { click: function () { showTab(x[0]); } } }));
    });
  }
  function showTab(id) {
    activeTab = id;
    [].forEach.call(document.querySelectorAll('.tab'), function (b) { b.setAttribute('aria-selected', b.getAttribute('data-tab') === id); });
    [].forEach.call(document.querySelectorAll('.panel'), function (p) { p.hidden = p.id !== 'panel-' + id; });
    if (id === 'events') rebuildEvents();
    if (id === 'gallery') { var old = $('panel-gallery'), fresh = galleryPanel(); old.replaceWith(fresh); fresh.hidden = false; }
  }

  /* ---------- sign in / out ---------- */
  function show(id) { ['boot', 'login', 'app'].forEach(function (x) { $(x).hidden = x !== id; }); }
  function showLogin(msg) {
    show('login'); $('login-err').textContent = msg || ''; $('l-pass').value = '';
  }
  function loadAll() {
    return api('GET', '/api/content').then(function (c) {
      C = c; dirty = false; conflict = false; updateBar(); buildTabs(); renderPanels(); show('app');
    });
  }
  $('login-form').addEventListener('submit', function (e) {
    e.preventDefault(); $('login-err').textContent = '';
    var b = $('login-btn'); b.disabled = true;
    fetch('/api/login', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: $('l-user').value, password: $('l-pass').value }) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (res) {
        b.disabled = false;
        if (!res.ok) { $('login-err').textContent = res.j.error || 'Could not sign in.'; return; }
        csrf = res.j.csrf; $('l-pass').value = ''; return loadAll();
      }).catch(function () { b.disabled = false; $('login-err').textContent = 'Could not reach the server.'; });
  });
  $('logout').addEventListener('click', function () {
    if (dirty && !confirm('You have unsaved changes. Sign out anyway?')) return;
    dirty = false;
    api('POST', '/api/logout').catch(function () { /* ignore */ }).then(function () { location.reload(); });
  });

  fetch('/api/me', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (me) {
    if (me.authed) { csrf = me.csrf; return loadAll(); }
    if (!me.setup) $('login-note').textContent = 'No admin account exists yet. On the server, run "node setup.js" first.';
    showLogin('');
  }).catch(function () { showLogin('Could not reach the server.'); });
})();
