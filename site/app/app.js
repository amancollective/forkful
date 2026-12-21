/* Forkful's app: log a meal with a photo or a sentence, check the estimate, and see your day and week.
   On GitHub Pages (or with #demo) it runs a demo: the same code as the server, on a pretend disk in
   this browser tab, with a small built-in food list in place of the AI. Nothing is sent anywhere. */
(function () {
  'use strict';
  var E = window.ForkfulEngine;
  var F = E.meals;
  if (location.hash.indexOf('#demo') === 0) { try { sessionStorage.setItem('forkful-demo', '1'); } catch (e) { /* private mode */ } history.replaceState(null, '', location.pathname + '#/'); }
  var DEMO = location.hostname.endsWith('github.io') || location.protocol === 'file:' || (function () { try { return sessionStorage.getItem('forkful-demo') === '1'; } catch (e) { return false; } })();
  var S = null;
  var route = { view: 'day', arg: null };
  var ui = { busy: false, draft: null, said: '' };
  var $ = function (id) { return document.getElementById(id); };

  /* ------------------------------------------------------------ small helpers */
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v === undefined || v === null || v === false) return;
      if (k === 'text') n.textContent = v;
      else if (k === 'class') n.className = v;
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
      else if (k === 'value') n.value = v;
      else if (k === 'checked' || k === 'disabled' || k === 'selected') n[k] = Boolean(v);
      else n.setAttribute(k, v === true ? '' : v);
    });
    (kids || []).forEach(function (c) { if (c !== null && c !== undefined && c !== false) n.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c); });
    return n;
  }
  function toast(text) {
    var t = $('toast');
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { t.hidden = true; }, 4200);
  }
  var plural = function (n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); };
  var pad = function (n) { return String(n).padStart(2, '0'); };
  function today() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function nowTime() { var d = new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function dayName(day, long) {
    if (day === today()) return 'Today';
    if (day === F.addDays(today(), -1)) return 'Yesterday';
    return new Date(day + 'T12:00:00').toLocaleDateString(undefined, long ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' });
  }
  var big = function (n) { return Math.round(n).toLocaleString(); };
  var show = function () { return S.settings.show; };
  function macroText(t) { return 'protein ~' + big(t.protein) + ' g, carbs ~' + big(t.carbs) + ' g, fat ~' + big(t.fat) + ' g'; }
  var meal = function (id) { return S.meals.filter(function (m) { return m.id === id; })[0] || null; };
  function field(label, input, hint) { return el('label', {}, [label, hint ? el('span', { class: 'hint', text: hint }) : null, input]); }
  function photoUrl(m) { return m.photo ? (DEMO ? null : '/api/photos/' + m.photo) : null; }
  function dayHash(day) { return day === today() ? '#/' : '#/day/' + day; }

  /* ------------------------------------------------------------ talking to the server, or the demo */
  async function api(method, path, body, headers) {
    if (DEMO) return demo(method, path, body);
    var raw = body instanceof Blob;
    var res = await fetch(path, { method: method, credentials: 'same-origin', headers: Object.assign({ 'X-Forkful': '1' }, body !== undefined ? { 'Content-Type': raw ? 'image/jpeg' : 'application/json' } : {}, headers || {}), body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
    var data = {};
    try { data = await res.json(); } catch (e) { /* not JSON */ }
    if (res.status === 401) { showLogin(data.passwordSet); throw new Error(data.error || 'Please sign in.'); }
    if (!res.ok) throw new Error(data.error || 'Something went wrong. Try again.');
    if (data.meals) S = data;
    return data;
  }
  async function act(method, path, body, done) {
    try { var r = await api(method, path, body); if (done) toast(done); render(); return r; } catch (e) { toast(e.message); return null; }
  }

  /* ------------------------------------------------------------ the demo */
  var D = null;
  // A small list of common foods, so the demo can estimate a sentence without an AI. Rough figures.
  var FOODS = [
    [/\beggs?\b/, 'Eggs', '1 egg', 78, 6, 0.6, 5], [/\btoast\b|\bbread\b/, 'Toast', '1 slice, buttered', 120, 3, 14, 6],
    [/\bcoffee\b|\blatte\b/, 'Coffee with milk', '1 mug', 30, 2, 3, 1], [/\btea\b/, 'Tea with milk', '1 mug', 20, 1, 2, 1],
    [/\boat(s|meal)?\b|\bporridge\b/, 'Porridge', '1 bowl', 230, 8, 38, 5], [/\bbanana\b/, 'Banana', '1 medium', 105, 1, 27, 0.4],
    [/\bapple\b/, 'Apple', '1 medium', 95, 0.5, 25, 0.3], [/\byog(h)?urt\b/, 'Yogurt', '1 small pot', 110, 6, 14, 3],
    [/\bberr(y|ies)\b/, 'Berries', 'a handful', 40, 0.5, 9, 0.3], [/\bgranola\b/, 'Granola', 'a small bowl', 200, 5, 30, 7],
    [/\bcurry\b/, 'Chicken curry', 'about 1 cup', 320, 26, 12, 18], [/\brice\b/, 'Rice', 'about 1 cup', 210, 4, 45, 0.5],
    [/\bsalad\b/, 'Side salad', 'small bowl', 40, 2, 6, 1], [/\bpasta\b|\bspaghetti\b/, 'Pasta with tomato sauce', 'about 1½ cups', 420, 14, 76, 8],
    [/\bpizza\b/, 'Pizza', '1 slice', 285, 12, 36, 10], [/\bsandwich\b/, 'Sandwich', '1 sandwich', 350, 18, 38, 13],
    [/\bsoup\b/, 'Vegetable soup', '1 bowl', 150, 5, 22, 4], [/\bchicken\b/, 'Chicken breast', '1 piece', 230, 43, 0, 5],
    [/\bsalmon\b|\bfish\b/, 'Salmon', '1 fillet', 280, 30, 0, 17], [/\bpotato(es)?\b|\bfries\b|\bchips\b/, 'Potatoes', '1 serving', 220, 4, 37, 7],
    [/\bburger\b/, 'Burger', '1 burger', 540, 28, 40, 29], [/\bburrito\b/, 'Burrito', '1 burrito', 620, 26, 75, 22],
    [/\bsushi\b/, 'Sushi', '6 pieces', 300, 12, 50, 5], [/\bnoodles?\b|\bramen\b/, 'Noodles', '1 bowl', 450, 16, 62, 15],
    [/\bchocolate\b/, 'Chocolate bar', '1 bar', 230, 3, 26, 13], [/\bcookies?\b|\bbiscuits?\b/, 'Cookie', '1 cookie', 150, 2, 20, 7],
    [/\bjuice\b/, 'Orange juice', '1 glass', 110, 2, 26, 0.5], [/\bglass of milk\b/, 'Milk', '1 glass', 120, 8, 12, 5],
    [/\bbeer\b/, 'Beer', '1 bottle', 150, 1.5, 13, 0], [/\bwine\b/, 'Wine', '1 glass', 125, 0, 4, 0],
    [/\bavocado\b/, 'Avocado', 'half', 120, 1.5, 6, 11], [/\bcheese\b/, 'Cheese', '1 slice', 110, 7, 0.5, 9],
    [/\bsteak\b|\bbeef\b/, 'Steak', '1 steak', 450, 46, 0, 29], [/\btacos?\b/, 'Taco', '1 taco', 170, 9, 15, 8],
  ];
  var COUNTS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, '1': 1, '2': 2, '3': 3, '4': 4 };
  function demoEstimate(text) {
    var said = String(text).toLowerCase();
    var items = [];
    FOODS.forEach(function (f) {
      var hit = f[0].exec(said);
      if (!hit) return;
      if (f[1] === 'Chicken breast' && /\bcurry\b/.test(said)) return;
      var before = said.slice(0, hit.index).trim().split(/\s+/).slice(-2);
      var n = COUNTS[before[1]] || COUNTS[before[0]] || 1;
      var portion = n > 1 && /^1 \w+$/.test(f[2]) ? n + ' ' + f[2].slice(2) + 's' : n > 1 ? n + ' × ' + f[2] : f[2];
      items.push({ name: f[1], portion: portion, kcal: f[3] * n, protein: f[4] * n, carbs: f[5] * n, fat: f[6] * n });
    });
    if (!items.length) throw new Error('The demo\'s food list doesn\'t know that one. Try "two eggs on toast and a coffee", or add the food yourself. With your own key, the AI estimates anything.');
    return F.readEstimate({ title: items.map(function (i) { return i.name; }).slice(0, 3).join(', '), items: items, note: 'In the demo, estimates come from a small built-in list. With your own key, an AI looks at what you actually ate.' });
  }
  function demoState() { return JSON.parse(JSON.stringify(E.appState(D, { passwordSet: true, demo: true, aiKey: 'demo' }))); }
  async function demo(method, path, body) {
    var route = path.split('?')[0];
    var data = {};
    if (route === '/api/estimate') data.estimate = demoEstimate(body.text || '');
    else if (route === '/api/estimate-photo') throw new Error('In the demo, photos stay on your phone and nothing can estimate them. Describe the meal instead. With your own key, photos work.');
    else if (route === '/api/discard-photo') data = {};
    else if (route !== '/api/state') { var r = E.handle(D, method, route, body); if (!r) throw new Error('Not found.'); data = r.data; }
    S = Object.assign(demoState(), data);
    return S;
  }
  function demoSeed() {
    D = new E.Store('demo');
    var I = function (name, portion, kcal, p, c, f) { return { name: name, portion: portion, kcal: kcal, protein: p, carbs: c, fat: f }; };
    var porridge = ['07:45', 'Porridge with banana', [I('Porridge', '1 bowl', 230, 8, 38, 5), I('Banana', '1 medium', 105, 1, 27, 0.4)]];
    var curry = ['12:40', 'Chicken curry with rice', [I('Chicken curry', 'about 1 cup', 320, 26, 12, 18), I('Rice', 'about 1 cup', 210, 4, 45, 0.5), I('Side salad', 'small bowl', 40, 2, 6, 1)]];
    var eggs = ['08:10', 'Eggs on toast', [I('Eggs', '2 eggs', 156, 12, 1.2, 10), I('Toast', '1 slice, buttered', 120, 3, 14, 6), I('Coffee with milk', '1 mug', 30, 2, 3, 1)]];
    var week = [
      [porridge, curry, ['19:30', 'Salmon with potatoes', [I('Salmon', '1 fillet', 280, 30, 0, 17), I('Potatoes', '1 serving', 220, 4, 37, 7), I('Green beans', 'a handful', 30, 2, 6, 0.2)]]],
      [eggs, ['13:15', 'Sandwich and soup', [I('Sandwich', '1 sandwich', 350, 18, 38, 13), I('Vegetable soup', '1 bowl', 150, 5, 22, 4)]], ['16:00', 'Chocolate bar', [I('Chocolate bar', '1 bar', 230, 3, 26, 13)]], ['20:00', 'Pasta', [I('Pasta with tomato sauce', 'about 1½ cups', 420, 14, 76, 8), I('Parmesan', '1 tablespoon', 22, 2, 0.2, 1.4)]]],
      [['07:30', 'Yogurt with granola', [I('Yogurt', '1 small pot', 110, 6, 14, 3), I('Granola', 'a small bowl', 200, 5, 30, 7), I('Berries', 'a handful', 40, 0.5, 9, 0.3)]], ['12:30', 'Sushi', [I('Sushi', '8 pieces', 400, 16, 66, 7), I('Miso soup', '1 bowl', 40, 3, 5, 1)]], ['19:45', 'Tacos', [I('Tacos', '3 tacos', 510, 27, 45, 24), I('Guacamole', '2 tablespoons', 50, 0.6, 3, 4.5)]]],
      [['08:20', 'Coffee and a croissant', [I('Croissant', '1 large', 270, 5, 30, 14), I('Coffee with milk', '1 mug', 30, 2, 3, 1)]], ['13:00', 'Burrito bowl', [I('Burrito bowl', '1 bowl', 620, 30, 70, 22)]], ['19:00', 'Pizza night', [I('Pizza', '3 slices', 855, 36, 108, 30), I('Side salad', 'small bowl', 40, 2, 6, 1)]]],
      [['09:30', 'Pancakes', [I('Pancakes', '3 small', 300, 8, 42, 10), I('Maple syrup', '2 tablespoons', 105, 0, 27, 0), I('Berries', 'a handful', 40, 0.5, 9, 0.3)]], ['14:00', 'Leftover curry', [I('Chicken curry', 'about 1 cup', 320, 26, 12, 18), I('Rice', 'about 1 cup', 210, 4, 45, 0.5)]], ['20:15', 'Steak and chips', [I('Steak', '1 steak', 450, 46, 0, 29), I('Chips', '1 serving', 320, 4, 41, 15)]]],
      [porridge, ['12:45', 'Noodle soup', [I('Noodles', '1 bowl', 450, 16, 62, 15)]], ['19:20', 'Roast chicken dinner', [I('Chicken breast', '1 piece', 230, 43, 0, 5), I('Roast potatoes', '1 serving', 250, 4, 38, 9), I('Carrots', 'a serving', 40, 1, 9, 0.2)]]],
      [eggs, curry],
    ];
    week.forEach(function (meals, i) {
      var day = F.addDays(today(), i - 6);
      meals.forEach(function (m) {
        if (day === today() && m[0] > nowTime()) return;
        D.add({ day: day, time: m[0], title: m[1], how: i % 2 ? 'photo' : 'text', items: JSON.parse(JSON.stringify(m[2])) });
      });
    });
  }

  /* ------------------------------------------------------------ photos: made smaller on the phone first */
  function shrink(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var scale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * scale));
        c.height = Math.max(1, Math.round(img.naturalHeight * scale));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) { if (b) resolve(b); else reject(new Error('That photo couldn\'t be read. Try another.')); }, 'image/jpeg', 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('This browser can\'t open that photo. Try a JPEG or PNG, or describe the meal instead.')); };
      img.src = url;
    });
  }
  function newDraft(est, extra) {
    var day = route.view === 'log' && route.arg ? route.arg : today();
    var d = { day: day, time: day === today() ? nowTime() : '12:00', title: est ? est.title : '', items: est ? est.items : [], note: est ? est.note : '', said: ui.said, how: 'manual', photo: null, preview: null };
    d.slot = F.slotFor(Number(d.time.slice(0, 2)));
    return Object.assign(d, extra || {});
  }
  async function fromPhoto(file) {
    if (!file || ui.busy) return;
    ui.busy = 'Looking at your photo…'; render();
    var preview = null;
    try {
      var blob = await shrink(file);
      preview = URL.createObjectURL(blob);
      var r = await api('POST', '/api/estimate-photo' + (ui.said.trim() ? '?text=' + encodeURIComponent(ui.said.trim()) : ''), blob);
      ui.draft = newDraft(r.estimate, { how: 'photo', photo: r.photo, preview: preview });
      if (!r.estimate.items.length) toast(r.estimate.note || 'No food found in that photo. Add it yourself, or try another.');
    } catch (e) { if (preview) URL.revokeObjectURL(preview); toast(e.message); }
    ui.busy = false; render();
  }
  async function fromText() {
    if (ui.busy) return;
    if (!ui.said.trim()) { toast('Say what you ate first, like "two eggs on toast and a coffee".'); return; }
    ui.busy = 'Estimating…'; render();
    try { var r = await api('POST', '/api/estimate', { text: ui.said }); ui.draft = newDraft(r.estimate, { how: 'text' }); if (!r.estimate.items.length) toast(r.estimate.note || 'Nothing to estimate there. Add the food yourself.'); } catch (e) { toast(e.message); }
    ui.busy = false; render();
  }
  function dropDraft() {
    var d = ui.draft;
    if (d && d.preview) URL.revokeObjectURL(d.preview);
    if (d && d.photo && !d.id) api('POST', '/api/discard-photo', { photo: d.photo }).catch(function () { /* removed within a day anyway */ });
    ui.draft = null;
  }

  /* ------------------------------------------------------------ the day */
  function mealCard(m) {
    var t = F.mealTotals(m);
    var url = photoUrl(m);
    return el('a', { class: 'meal', href: '#/meal/' + m.id }, [
      url ? el('img', { class: 'thumb', src: url, alt: '' }) : el('span', { class: 'thumb none', 'aria-hidden': 'true', text: (m.title || '?').slice(0, 1) }),
      el('span', { class: 'what' }, [el('b', { text: m.title }), el('span', { class: 'mute', text: m.time + (m.items.length > 1 ? ' · ' + plural(m.items.length, 'food') : '') })]),
      show() === 'none' ? null : el('span', { class: 'num kc', text: '~' + big(t.kcal) }),
    ]);
  }
  function macros(t) {
    return el('div', { class: 'macros' }, [['Protein', t.protein], ['Carbs', t.carbs], ['Fat', t.fat]].map(function (x) { return el('div', {}, [el('span', { class: 'mute', text: x[0] }), el('b', { class: 'num', text: '~' + big(x[1]) + ' g' })]); }));
  }
  function arrows(back, backLabel, next, nextLabel) {
    return [el('a', { class: 'btn icon', href: back, 'aria-label': backLabel, text: '‹' }), next ? el('a', { class: 'btn icon', href: next, 'aria-label': nextLabel, text: '›' }) : el('span', { class: 'btn icon ghost', 'aria-hidden': 'true' })];
  }
  function viewDay() {
    var day = route.arg || today();
    var d = F.dayOf(S.meals, day);
    var a = arrows('#/day/' + F.addDays(day, -1), 'The day before', day < today() ? dayHash(F.addDays(day, 1)) : null, 'The day after');
    var nav = el('div', { class: 'daynav' }, [a[0], el('h1', { text: dayName(day, true) }), a[1]]);
    var sum = el('section', { class: 'card summary' }, d.meals.length ? [
      show() === 'none' ? el('p', { class: 'big', text: plural(d.meals.length, 'meal') + ' logged' }) : el('p', { class: 'big' }, [el('span', { class: 'num', text: big(d.totals.kcal) }), el('span', { class: 'unit', text: ' kcal' })]),
      show() === 'none' ? null : el('p', { class: 'mute', text: plural(d.meals.length, 'meal') + ' logged · estimates' }),
      show() === 'all' ? macros(d.totals) : null,
    ] : [el('p', { class: 'big', text: 'Nothing logged' + (day === today() ? ' yet' : '') }), el('p', { class: 'mute', text: 'Take a photo or say what you ate. It takes a few seconds.' })]);
    var groups = Object.keys(S.slots).map(function (slot) {
      var list = d.meals.filter(function (m) { return m.slot === slot; });
      if (!list.length) return null;
      return el('section', { class: 'slot' }, [el('h2', { text: S.slots[slot] }), el('div', { class: 'meals' }, list.map(mealCard))]);
    });
    return [nav, sum, el('a', { class: 'btn primary wide', href: day === today() ? '#/log' : '#/log/' + day, text: day === today() ? 'Log a meal' : 'Log a meal for ' + dayName(day) })].concat(groups);
  }

  /* ------------------------------------------------------------ logging */
  function viewLog() {
    if (ui.draft) return viewEditor(ui.draft);
    var cam = el('input', { type: 'file', accept: 'image/*', capture: 'environment', class: 'visually-hidden', id: 'cam', onchange: function (ev) { fromPhoto(ev.target.files[0]); ev.target.value = ''; } });
    var pick = el('input', { type: 'file', accept: 'image/*', class: 'visually-hidden', id: 'pick', onchange: function (ev) { fromPhoto(ev.target.files[0]); ev.target.value = ''; } });
    var said = el('textarea', { rows: '3', id: 'said', placeholder: 'Two eggs on toast and a coffee with milk', value: ui.said, maxlength: '500', oninput: function (ev) { ui.said = ev.target.value; } });
    var day = route.arg && route.arg !== today() ? route.arg : null;
    return [
      el('h1', { text: day ? 'Log a meal for ' + dayName(day) : 'Log a meal' }),
      ui.busy ? el('section', { class: 'card busy', role: 'status' }, [el('span', { class: 'spin', 'aria-hidden': 'true' }), el('p', { text: ui.busy })]) : null,
      el('section', { class: 'card photo-card' }, [
        el('h2', { text: 'A photo' }),
        el('p', { class: 'mute', text: 'Point at your plate. Forkful works out what\'s there and about how much.' }),
        el('div', { class: 'acts' }, [cam, pick, el('label', { class: 'btn primary', for: 'cam', text: 'Take a photo' }), el('label', { class: 'btn', for: 'pick', text: 'Choose one' })]),
      ]),
      el('section', { class: 'card form' }, [
        el('h2', { text: 'Or say what you ate' }),
        field('What was it?', said, 'Say it the way you\'d tell a friend. You can add a note here before a photo too, like "no dressing".'),
        el('div', { class: 'acts' }, [el('button', { class: 'btn primary', type: 'button', disabled: Boolean(ui.busy), text: 'Estimate it', onclick: fromText }), el('button', { class: 'btn', type: 'button', text: 'Add it myself', onclick: function () { ui.draft = newDraft(null, { title: ui.said.trim().slice(0, 80) }); render(); } })]),
      ]),
      S.settings.ai.hasKey ? null : el('p', { class: 'hint', text: 'Estimates need an AI key, which you add in Settings. Without one, you can still add foods yourself.' }),
    ];
  }

  function viewEditor(d) {
    var editing = Boolean(d.id);
    var totalLine = el('p', { class: 'total' });
    function refresh() {
      var t = F.add(d.items.map(F.itemTotals));
      if (show() === 'none') { totalLine.replaceChildren(el('span', { text: plural(d.items.length, 'food') })); return; }
      totalLine.replaceChildren(el('span', {}, [el('b', { class: 'num', text: big(t.kcal) }), ' kcal in all', show() === 'all' ? el('span', { class: 'mute', text: ': ' + macroText(t) }) : null]), el('span', { class: 'tag', text: 'Estimate' }));
    }
    function scaleText(s) { return s === 0.5 ? 'half' : s === 1.5 ? '1½ times' : s === 2 ? 'twice' : ''; }
    function itemRow(it, i) {
      var nums = el('span', { class: 'num' });
      var sub = el('span', { class: 'mute' });
      function upd() {
        var t = F.itemTotals(it);
        nums.textContent = show() === 'none' ? '' : '~' + big(t.kcal) + ' kcal' + (show() === 'all' ? ' · P ' + big(t.protein) + ' · C ' + big(t.carbs) + ' · F ' + big(t.fat) : '');
        sub.textContent = (it.portion || 'Portion') + (it.scale !== 1 ? ', ' + scaleText(it.scale) : '');
      }
      upd();
      var chips = el('div', { class: 'chips', role: 'group', 'aria-label': 'Portion of ' + it.name });
      S.scales.forEach(function (s) {
        chips.appendChild(el('button', { type: 'button', class: 'chip', 'aria-pressed': String(it.scale === s), 'aria-label': s === 1 ? 'As estimated' : scaleText(s), text: s === 0.5 ? '½' : s === 1.5 ? '1½' : s === 1 ? '1' : '2', onclick: function (ev) {
          it.scale = s;
          chips.querySelectorAll('.chip').forEach(function (c) { c.setAttribute('aria-pressed', 'false'); });
          ev.currentTarget.setAttribute('aria-pressed', 'true');
          upd(); refresh();
        } }));
      });
      return el('div', { class: 'item' }, [
        el('div', { class: 'item-top' }, [
          el('input', { class: 'name', value: it.name, 'aria-label': 'Food', maxlength: '80', oninput: function (ev) { it.name = ev.target.value; } }),
          el('button', { type: 'button', class: 'btn icon ghost', 'aria-label': 'Remove ' + it.name, text: '×', onclick: function () { d.items.splice(i, 1); render(); } }),
        ]),
        el('div', { class: 'item-sub' }, [sub, nums]),
        chips,
      ]);
    }
    var addName = el('input', { placeholder: 'Add a food', 'aria-label': 'Food to add', maxlength: '80' });
    var addKcal = el('input', { type: 'number', inputmode: 'numeric', min: '0', max: '5000', placeholder: 'kcal', 'aria-label': 'Calories, if you know them' });
    var dayIn = el('input', { type: 'date', value: d.day, max: today(), onchange: function (ev) { d.day = ev.target.value; } });
    var timeIn = el('input', { type: 'time', value: d.time, onchange: function (ev) { d.time = ev.target.value; } });
    var slotSel = el('select', { onchange: function (ev) { d.slot = ev.target.value; } }, Object.keys(S.slots).map(function (k) { return el('option', { value: k, selected: d.slot === k, text: S.slots[k] }); }));
    var title = el('input', { value: d.title, maxlength: '80', placeholder: 'Lunch', oninput: function (ev) { d.title = ev.target.value; } });
    async function save() {
      var body = { day: d.day, time: d.time, slot: d.slot, title: d.title, items: d.items, said: d.said, note: d.note };
      if (!editing) { body.how = d.how; if (d.photo) body.photo = d.photo; }
      var r = await act(editing ? 'PUT' : 'POST', editing ? '/api/meals/' + d.id : '/api/meals', body, editing ? 'Saved.' : S.slots[d.slot] + ' logged.');
      if (!r) return;
      if (d.preview) URL.revokeObjectURL(d.preview);
      ui.draft = null; ui.said = '';
      if (location.hash === dayHash(d.day)) render(); else location.hash = dayHash(d.day);
    }
    var pic = d.preview || (editing ? photoUrl(d) : null);
    var view = [
      el('h1', { text: editing ? d.title || 'Your meal' : 'Check the estimate' }),
      pic ? el('img', { class: 'shot', src: pic, alt: 'Your photo of the meal' }) : null,
      d.note ? el('p', { class: 'note', text: d.note }) : null,
      el('section', { class: 'card items' }, [
        d.items.length ? el('p', { class: 'hint', text: 'Change a portion if it looks off, or a name if it\'s not quite right.' }) : el('p', { class: 'mute', text: 'No foods yet. Add one below.' }),
      ].concat(d.items.map(itemRow)).concat([
        el('form', { class: 'add', onsubmit: function (ev) {
          ev.preventDefault();
          var it = F.cleanItem({ name: addName.value, kcal: addKcal.value });
          if (!it) { toast('Name the food first.'); return; }
          d.items.push(it);
          if (!d.title) d.title = it.name;
          render();
        } }, [addName, show() === 'none' ? null : addKcal, el('button', { class: 'btn', type: 'submit', text: 'Add' })]),
        totalLine,
      ])),
      el('section', { class: 'card form' }, [
        field('Name', title),
        el('div', { class: 'three' }, [field('Meal', slotSel), field('Day', dayIn), field('Time', timeIn)]),
      ]),
      el('div', { class: 'acts end' }, [
        editing ? el('button', { class: 'btn danger', type: 'button', text: 'Delete', onclick: async function () {
          if (!confirm('Delete this meal' + (d.photo ? ' and its photo' : '') + '?')) return;
          var r = await act('DELETE', '/api/meals/' + d.id, undefined, 'Deleted.');
          if (r) { ui.draft = null; location.hash = dayHash(d.day); }
        } }) : null,
        el('button', { class: 'btn', type: 'button', text: 'Cancel', onclick: function () { var back = d.day; dropDraft(); if (editing) location.hash = dayHash(back); else render(); } }),
        el('button', { class: 'btn primary', type: 'button', text: editing ? 'Save changes' : 'Save', onclick: save }),
      ]),
    ];
    refresh();
    return view;
  }

  /* ------------------------------------------------------------ the week */
  function viewWeek() {
    var end = route.arg && route.arg < today() ? route.arg : today();
    var w = F.weekOf(S.meals, end);
    var useKcal = show() !== 'none';
    var top = Math.max.apply(null, w.days.map(function (d) { return useKcal ? d.kcal : d.count; }).concat([1]));
    var bars = el('div', { class: 'bars', role: 'img', 'aria-label': w.days.map(function (d) { return dayName(d.day) + ': ' + (useKcal ? 'about ' + big(d.kcal) + ' kcal' : plural(d.count, 'meal')); }).join(', ') });
    w.days.forEach(function (d) {
      var v = useKcal ? d.kcal : d.count;
      var bar = el('span', { class: 'bar' + (d.count ? '' : ' empty') });
      bar.style.height = Math.max(3, Math.round((v / top) * 100)) + '%';
      bars.appendChild(el('a', { class: 'col', href: dayHash(d.day), 'aria-hidden': 'true', tabindex: '-1' }, [el('span', { class: 'val num', text: v ? (useKcal ? big(v) : String(v)) : '' }), el('span', { class: 'track' }, [bar]), el('span', { class: 'lbl', text: new Date(d.day + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short' }) })]));
    });
    var stats = [['Days with meals', w.logged + ' of 7'], ['Meals logged', String(w.meals)]];
    if (useKcal && w.average) stats.push(['A typical day', '~' + big(w.average.kcal) + ' kcal']);
    var csv = DEMO
      ? el('button', { class: 'btn', type: 'button', text: 'Download all meals (CSV)', onclick: function () { var a = el('a', { href: URL.createObjectURL(new Blob(['\ufeff' + F.mealsCsv(S.meals)], { type: 'text/csv' })), download: 'forkful-meals.csv' }); document.body.appendChild(a); a.click(); a.remove(); } })
      : el('a', { class: 'btn', href: '/api/export.csv', download: 'forkful-meals.csv', text: 'Download all meals (CSV)' });
    var a = arrows('#/week/' + F.addDays(end, -7), 'The week before', end < today() ? (F.addDays(end, 7) >= today() ? '#/week' : '#/week/' + F.addDays(end, 7)) : null, 'The week after');
    return [
      el('div', { class: 'daynav' }, [a[0], el('h1', { text: end === today() ? 'This week' : 'Week to ' + dayName(end) }), a[1]]),
      el('section', { class: 'card' }, [el('h2', { text: useKcal ? 'Each day, in kcal' : 'Meals each day' }), bars, useKcal ? el('p', { class: 'hint', text: 'Estimates, from what you logged. A day with a meal left out looks lower than it was.' }) : null]),
      el('div', { class: 'stats' }, stats.map(function (s) { return el('div', { class: 'card stat' }, [el('span', { class: 'mute', text: s[0] }), el('b', { class: 'num', text: s[1] })]); })),
      show() === 'all' && w.average ? el('section', { class: 'card' }, [el('h2', { text: 'On a typical day' }), macros(w.average), el('p', { class: 'hint', text: 'The average of the days you logged meals.' })]) : null,
      el('div', { class: 'acts' }, [csv]),
    ];
  }

  /* ------------------------------------------------------------ settings */
  function viewSettings() {
    var s = S.settings;
    var shows = el('div', { class: 'choices' }, [['all', 'Calories, and protein, carbs and fat'], ['kcal', 'Calories only'], ['none', 'No numbers, just what I ate']].map(function (o) {
      return el('label', { class: 'check' }, [el('input', { type: 'radio', name: 'show', value: o[0], checked: s.show === o[0], onchange: function () { act('PUT', '/api/settings', { show: o[0] }, 'Saved.'); } }), o[1]]);
    }));
    var keep = el('input', { type: 'checkbox', checked: s.keepPhotos, onchange: function (ev) { act('PUT', '/api/settings', { keepPhotos: ev.target.checked }, 'Saved.'); } });
    var provider = el('select', { disabled: s.ai.keyFromServer }, [el('option', { value: 'anthropic', selected: s.ai.provider === 'anthropic', text: 'Claude (Anthropic)' }), el('option', { value: 'openai', selected: s.ai.provider === 'openai', text: 'OpenAI' })]);
    var key = el('input', { type: 'password', autocomplete: 'off', placeholder: s.ai.hasKey ? 'A key is saved. Type a new one to replace it.' : 'Paste your API key', disabled: s.ai.keyFromServer });
    var model = el('input', { value: s.ai.model, placeholder: 'Leave empty for the default', maxlength: '80' });
    return [
      el('h1', { text: 'Settings' }),
      el('section', { class: 'card form' }, [el('h2', { text: 'Numbers' }), el('p', { class: 'mute', text: 'Choose what you want to see. Forkful never sets targets, and it shows every meal the same way.' }), shows]),
      el('section', { class: 'card form' }, [el('h2', { text: 'Photos' }),
        el('label', { class: 'check' }, [keep, 'Keep photos with my meals']),
        el('p', { class: 'hint', text: 'When this is off, a photo is used for the estimate and then removed.' }),
        el('div', { class: 'acts' }, [el('button', { class: 'btn danger', type: 'button', text: 'Remove all photos', onclick: function () { if (confirm('Remove every photo? Your meals stay.')) act('DELETE', '/api/photos', undefined, 'Photos removed.'); } })])]),
      el('section', { class: 'card form' }, [el('h2', { text: 'AI estimates' }),
        s.ai.keyFromServer ? el('p', { class: 'mute', text: 'Your key is set on the server, so it can\'t be changed here.' }) : null,
        field('Service', provider), field('API key', key, 'Kept on your server. It never comes back to this page.'), field('Model', model, 'Optional. Leave it empty for the default.'),
        el('p', { class: 'hint', text: 'Each estimate sends your photo or your words to the AI service you choose, and nothing else.' }),
        el('div', { class: 'acts' }, [el('button', { class: 'btn primary', type: 'button', text: 'Save', onclick: function () {
          var body = { ai: { model: model.value } };
          if (!s.ai.keyFromServer) { body.ai.provider = provider.value; if (key.value) body.ai.key = key.value; }
          act('PUT', '/api/settings', body, 'Saved.');
        } })])]),
      el('section', { class: 'card' }, [el('h2', { text: 'On your phone' }), el('p', { class: 'mute', text: 'Open Forkful in your phone\'s browser and choose Add to Home Screen (in Safari\'s Share menu, or Chrome\'s menu). It then opens like an app.' })]),
      el('p', { class: 'hint', text: 'Forkful gives estimates, not medical advice. If you have a health condition, follow your doctor\'s or dietitian\'s guidance.' }),
      DEMO ? null : el('section', { class: 'card' }, [el('button', { class: 'btn', type: 'button', text: 'Sign out', onclick: async function () { await fetch('/api/logout', { method: 'POST', headers: { 'X-Forkful': '1' } }); location.reload(); } })]),
    ];
  }

  /* ------------------------------------------------------------ sign-in and routing */
  function showLogin(passwordSet) {
    $('shell').hidden = true;
    $('login').hidden = false;
    $('login-error').textContent = passwordSet === false ? 'Forkful only opens on the computer it runs on until you set FORKFUL_PASSWORD.' : '';
    $('login-password').focus();
  }
  $('login-form').addEventListener('submit', async function (ev) {
    ev.preventDefault();
    var res = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forkful': '1' }, body: JSON.stringify({ password: $('login-password').value }) });
    var data = {};
    try { data = await res.json(); } catch (e) { /* not JSON */ }
    if (!res.ok) { $('login-error').textContent = data.error || 'That didn\'t work.'; return; }
    boot();
  });
  function readRoute() {
    var parts = location.hash.replace(/^#\/?/, '').split('/');
    var arg = /^\d{4}-\d{2}-\d{2}$/.test(parts[1] || '') && parts[1] <= today() ? parts[1] : null;
    var was = ui.draft;
    if (parts[0] === 'meal' && /^[a-f0-9]{12}$/.test(parts[1] || '')) route = { view: 'meal', arg: parts[1] };
    else if (['log', 'week', 'day'].indexOf(parts[0]) >= 0) route = { view: parts[0], arg: arg };
    else route = { view: parts[0] === 'settings' ? 'settings' : 'day', arg: null };
    if (route.view === 'meal') {
      if (was && !was.id) dropDraft();
      var m = meal(route.arg);
      if (!ui.draft || ui.draft.id !== route.arg) ui.draft = m ? JSON.parse(JSON.stringify(m)) : null;
    } else if (was && (route.view !== 'log' || was.id)) dropDraft();
  }
  function render() {
    if (!S) return;
    var main = $('main');
    var views;
    if (route.view === 'meal') views = ui.draft ? viewEditor(ui.draft) : [el('h1', { text: 'That meal isn\'t here any more' }), el('a', { class: 'btn', href: '#/', text: 'Back to today' })];
    else views = route.view === 'log' ? viewLog() : route.view === 'week' ? viewWeek() : route.view === 'settings' ? viewSettings() : viewDay();
    main.replaceChildren.apply(main, views.filter(Boolean));
    var nav = route.view === 'meal' ? 'day' : route.view;
    document.querySelectorAll('[data-nav]').forEach(function (a) { if (a.dataset.nav === nav) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  }
  window.addEventListener('hashchange', function () { readRoute(); render(); window.scrollTo(0, 0); $('main').focus({ preventScroll: true }); });

  async function boot() {
    if (DEMO) { $('demo-bar').hidden = false; demoSeed(); S = demoState(); }
    else await api('GET', '/api/state');
    $('login').hidden = true;
    $('shell').hidden = false;
    readRoute();
    render();
  }
  boot().catch(function (e) { if (!$('login').hidden) return; document.body.appendChild(el('p', { class: 'error pad', text: e.message })); });
})();
