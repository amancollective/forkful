// Made from src/ by scripts/build-engine.mjs. Don't edit this copy; run "npm run build".
(function () {
'use strict';
var disk = new Map();
var nodeFs = {
  mkdirSync: function () {},
  writeFileSync: function (f, data) { disk.set(f, data); },
  renameSync: function (a, b) { disk.set(b, disk.get(a)); disk.delete(a); },
  readFileSync: function (f) { if (!disk.has(f)) { var e = new Error('missing'); e.code = 'ENOENT'; throw e; } return disk.get(f); },
  rmSync: function (f) { disk.delete(f); },
};
var nodePath = {
  join: function () { return Array.prototype.slice.call(arguments).join('/'); },
  basename: function (p) { return String(p).split(/[\\/]/).pop(); },
  extname: function (p) { var b = nodePath.basename(p), i = b.lastIndexOf('.'); return i > 0 ? b.slice(i) : ''; },
};
var nodeCrypto = {
  randomBytes: function (n) {
    var a = crypto.getRandomValues(new Uint8Array(n));
    return { toString: function (enc) {
      if (enc === 'hex') return Array.from(a, function (x) { return x.toString(16).padStart(2, '0'); }).join('');
      return btoa(String.fromCharCode.apply(null, a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    } };
  },
};
var process = { pid: 1 };
var mods = {};
mods.meals = (function () {
// Meals and the food in them: checking an estimate, scaling a portion, and the day and week totals.
// Every number here is an estimate. Forkful doesn't set targets, and nothing here judges a meal.

const SLOTS = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' };
const SCALES = [0.5, 1, 1.5, 2];
const NUTRIENTS = ['kcal', 'protein', 'carbs', 'fat'];
const MAX = { kcal: 5000, protein: 500, carbs: 1000, fat: 500 };

const text = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const num = (v, max) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.min(Math.round(n * 10) / 10, max) : 0; };

/** The usual meal for a time of day, given as an hour from 0 to 23. */
function slotFor(hour) {
  if (hour >= 4 && hour < 11) return 'breakfast';
  if (hour >= 11 && hour < 15) return 'lunch';
  if (hour >= 17 && hour < 22) return 'dinner';
  return 'snack';
}

/** What the AI is asked to return. */
const SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['title', 'items', 'note'],
  properties: {
    title: { type: 'string', description: 'A short name for the meal, like "Chicken curry with rice".' },
    items: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['name', 'portion', 'kcal', 'protein', 'carbs', 'fat'],
        properties: {
          name: { type: 'string', description: 'The food, in a few everyday words.' },
          portion: { type: 'string', description: 'The amount in everyday measures, like "about 1 cup" or "2 slices".' },
          kcal: { type: 'number' }, protein: { type: 'number', description: 'grams' }, carbs: { type: 'number', description: 'grams' }, fat: { type: 'number', description: 'grams' },
        },
      },
    },
    note: { type: 'string', description: 'One short sentence if something was hard to tell, such as a hidden sauce or an unclear portion. Empty if not.' },
  },
};

function estimatePrompt() {
  return [
    'You estimate what is in a meal from a photo or a short description, for a food diary.',
    'List each food you can see or that is described, with its portion in everyday measures (cups, slices, pieces, a small bowl) and your best estimate of its calories (kcal) and its protein, carbs and fat in grams.',
    'Estimate the portion actually shown or described, not a standard serving. When something is hard to judge, make your best guess and say what was hard in the note.',
    'Describe only what is there. Never comment on whether the meal is healthy, good or bad, and never suggest eating more or less.',
    'If there is no food or drink in the photo or description, return no items and say so kindly in the note.',
  ].join('\n');
}

/** An item checked and tidied, from the AI or from you. scale is the portion you chose, 1 being the estimate. */
function cleanItem(raw = {}) {
  const name = text(raw.name, 80);
  if (!name) return null;
  const scale = SCALES.includes(Number(raw.scale)) ? Number(raw.scale) : 1;
  const it = { name, portion: text(raw.portion, 60), scale };
  for (const k of NUTRIENTS) it[k] = num(raw[k], MAX[k]);
  return it;
}

/** An estimate from the AI, made safe to show and keep. */
function readEstimate(raw = {}) {
  const items = (Array.isArray(raw.items) ? raw.items : []).map(cleanItem).filter(Boolean).slice(0, 20);
  return { title: text(raw.title, 80) || (items[0]?.name ?? ''), items, note: text(raw.note, 300) };
}

/** An item's numbers at the portion you chose. */
function itemTotals(it) {
  const s = it.scale ?? 1;
  return Object.fromEntries(NUTRIENTS.map((k) => [k, Math.round((it[k] ?? 0) * s)]));
}

function add(list) {
  const t = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  for (const x of list) for (const k of NUTRIENTS) t[k] += x[k] ?? 0;
  return t;
}

function mealTotals(meal) { return add((meal.items ?? []).map(itemTotals)); }

/** Meals on one day (YYYY-MM-DD), in time order, with the day's totals. */
function dayOf(meals, day) {
  const list = meals.filter((m) => m.day === day).sort((a, b) => (a.time ?? '').localeCompare(b.time ?? ''));
  return { day, meals: list, totals: add(list.map(mealTotals)) };
}

function addDays(day, n) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The 7 days ending on a day, oldest first, each with its meal count and totals, and the average of the days with meals. */
function weekOf(meals, endDay) {
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const day = addDays(endDay, -i);
    const d = dayOf(meals, day);
    days.push({ day, count: d.meals.length, ...d.totals });
  }
  const logged = days.filter((d) => d.count);
  const average = logged.length ? Object.fromEntries(NUTRIENTS.map((k) => [k, Math.round(logged.reduce((a, d) => a + d[k], 0) / logged.length)])) : null;
  return { days, logged: logged.length, meals: days.reduce((a, d) => a + d.count, 0), average };
}

const cell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

/** Every item of every meal as a CSV file, one row per item, oldest first. */
function mealsCsv(meals) {
  const rows = [['Date', 'Time', 'Meal', 'What', 'Food', 'Portion', 'Portion size', 'kcal (estimate)', 'Protein g', 'Carbs g', 'Fat g']];
  const sorted = [...meals].sort((a, b) => `${a.day} ${a.time}`.localeCompare(`${b.day} ${b.time}`));
  for (const m of sorted) {
    if (!m.items?.length) rows.push([m.day, m.time, SLOTS[m.slot] ?? m.slot, m.title, '', '', '', '', '', '', '']);
    for (const it of m.items ?? []) { const t = itemTotals(it); rows.push([m.day, m.time, SLOTS[m.slot] ?? m.slot, m.title, it.name, it.portion, `x${it.scale}`, t.kcal, t.protein, t.carbs, t.fat]); }
  }
  return rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

return { SLOTS, SCALES, NUTRIENTS, slotFor, SCHEMA, estimatePrompt, cleanItem, readEstimate, itemTotals, add, mealTotals, dayOf, addDays, weekOf, mealsCsv };
})();
mods.store = (function () {
// Meals, photos and settings, kept in the data folder: forkful.json for your meals,
// photos/ for the pictures you logged, and config.json for settings and your key.
const fs = nodeFs;
const path = nodePath;
const crypto = nodeCrypto;
const { SLOTS, cleanItem, slotFor } = mods.meals;

class InputError extends Error {}
const newId = () => crypto.randomBytes(6).toString('hex');
const line = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const PHOTO = /^[a-f0-9]{16}\.jpg$/;

function writeJson(file, data, mode) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data), mode ? { mode } : undefined);
  fs.renameSync(tmp, file);
}
function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return fallback; throw e; }
}

const DEFAULT_SETTINGS = { show: 'all', keepPhotos: true, ai: { provider: 'anthropic', key: '', model: '' } };

class Store {
  constructor(dir, { now = () => Date.now() } = {}) {
    this.dir = dir;
    this.now = now;
    this.photoDir = path.join(dir, 'photos');
    fs.mkdirSync(this.photoDir, { recursive: true });
    this.file = path.join(dir, 'forkful.json');
    this.configFile = path.join(dir, 'config.json');
    const d = readJson(this.file, {});
    this.meals = d.meals ?? [];
    this.pending = d.pending ?? {};
    const c = readJson(this.configFile, {});
    this.settings = { ...DEFAULT_SETTINGS, ...c, ai: { ...DEFAULT_SETTINGS.ai, ...c.ai } };
  }
  save() { writeJson(this.file, { meals: this.meals, pending: this.pending }); }
  saveConfig() { writeJson(this.configFile, this.settings, 0o600); }
  get(id) { const m = this.meals.find((x) => x.id === id); if (!m) throw new InputError('That meal isn\'t here any more.'); return m; }

  /** Keeps a photo you're about to log. It stays pending until a meal uses it, and is removed after a day if none does. */
  addPhoto(data) {
    const name = `${crypto.randomBytes(8).toString('hex')}.jpg`;
    fs.writeFileSync(path.join(this.photoDir, name), data);
    this.pending[name] = this.now();
    this.save();
    return name;
  }
  photoPath(name) { return PHOTO.test(String(name)) ? path.join(this.photoDir, name) : null; }
  dropPhoto(name) {
    const p = this.photoPath(name);
    if (p) fs.rmSync(p, { force: true });
    delete this.pending[name];
  }
  /** Removes photos that no meal used within a day. */
  tidy() {
    let changed = false;
    for (const [name, at] of Object.entries(this.pending)) if (this.now() - at > 864e5) { this.dropPhoto(name); changed = true; }
    if (changed) this.save();
  }

  mealFrom(b, old = {}) {
    const day = b.day ?? old.day, time = b.time ?? old.time ?? '12:00';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day)) || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) throw new InputError('Choose the day you ate it.');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(time))) throw new InputError('Choose a time like 12:30.');
    const slot = b.slot ?? old.slot ?? slotFor(Number(time.slice(0, 2)));
    if (!SLOTS[slot]) throw new InputError('Choose breakfast, lunch, dinner or a snack.');
    const items = b.items !== undefined ? (Array.isArray(b.items) ? b.items : []).map(cleanItem).filter(Boolean).slice(0, 30) : old.items ?? [];
    const title = line(b.title ?? old.title, 80) || items[0]?.name || '';
    if (!title && !items.length) throw new InputError('Say what you ate, or add a food.');
    return { day, time, slot, title, items, said: line(b.said ?? old.said, 500), note: line(b.note ?? old.note, 300) };
  }

  add(b = {}) {
    const m = { id: newId(), ...this.mealFrom(b), photo: null, how: ['photo', 'text', 'manual'].includes(b.how) ? b.how : 'manual', createdAt: new Date(this.now()).toISOString() };
    if (b.photo) {
      if (!(b.photo in this.pending)) throw new InputError('That photo isn\'t here any more. Take it again.');
      delete this.pending[b.photo];
      if (this.settings.keepPhotos) m.photo = b.photo; else this.dropPhoto(b.photo);
    }
    this.meals.push(m);
    this.save();
    return m;
  }
  update(id, b = {}) {
    const m = this.get(id);
    Object.assign(m, this.mealFrom(b, m));
    this.save();
    return m;
  }
  remove(id) {
    const m = this.get(id);
    if (m.photo) this.dropPhoto(m.photo);
    this.meals = this.meals.filter((x) => x.id !== id);
    this.save();
  }
  /** Removes every photo, keeping the meals. */
  removePhotos() {
    for (const m of this.meals) if (m.photo) { this.dropPhoto(m.photo); m.photo = null; }
    this.save();
  }

  setSettings(b = {}) {
    const s = this.settings;
    if (b.show !== undefined) { if (!['all', 'kcal', 'none'].includes(b.show)) throw new InputError('Choose which numbers to show.'); s.show = b.show; }
    if (b.keepPhotos !== undefined) s.keepPhotos = Boolean(b.keepPhotos);
    const key = (k) => { const v = String(k).trim(); if (v && !/^[A-Za-z0-9_\-.]{20,300}$/.test(v)) throw new InputError('That doesn\'t look like an API key.'); return v; };
    if (b.ai) {
      if (b.ai.provider !== undefined) { if (!['anthropic', 'openai'].includes(b.ai.provider)) throw new InputError('Choose Claude or OpenAI.'); s.ai.provider = b.ai.provider; }
      if (b.ai.model !== undefined) s.ai.model = line(b.ai.model, 80);
      if (b.ai.key !== undefined) s.ai.key = key(b.ai.key);
    }
    this.saveConfig();
  }
}

return { InputError, PHOTO, DEFAULT_SETTINGS, Store };
})();
mods.api = (function () {
/* The app's JSON API, apart from sign-in, photos and the AI. The server uses it, and so does the
   demo on GitHub Pages, which runs this same code in the browser with a pretend disk. */
const { InputError } = mods.store;
const { SLOTS, SCALES } = mods.meals;

const R = (s) => new RegExp(`^${s.replace(/:id/g, '([a-f0-9]{12})')}$`);

function appState(store, extra = {}) {
  const s = store.settings;
  const key = extra.aiKey ?? s.ai.key;
  return {
    meals: store.meals,
    slots: SLOTS, scales: SCALES,
    settings: { show: s.show, keepPhotos: s.keepPhotos, ai: { provider: extra.aiProvider ?? s.ai.provider, model: s.ai.model, hasKey: Boolean(key), keyFromServer: Boolean(extra.aiKeyFromServer) } },
    setup: { passwordSet: Boolean(extra.passwordSet), demo: Boolean(extra.demo) },
  };
}

/** Runs one API call. Returns { status, data }, or null if no route matches. */
function handle(store, method, route, body) {
  let m;
  const is = (verb, pattern) => method === verb && (m = route.match(R(pattern)));
  const ok = (status = 200, data = {}) => ({ status, data });
  const b = body ?? {};
  if (is('PUT', '/api/settings')) { store.setSettings(b); return ok(); }
  if (is('POST', '/api/meals')) { const meal = store.add(b); return ok(201, { id: meal.id }); }
  if (is('PUT', '/api/meals/:id')) { store.update(m[1], b); return ok(); }
  if (is('DELETE', '/api/meals/:id')) { store.remove(m[1]); return ok(); }
  if (is('DELETE', '/api/photos')) { store.removePhotos(); return ok(); }
  return null;
}



return { appState, handle };
})();
window.ForkfulEngine = { Store: mods.store.Store, InputError: mods.store.InputError, handle: mods.api.handle, appState: mods.api.appState, meals: mods.meals, disk: disk };
})();
