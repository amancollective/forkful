// Meals, photos and settings, kept in the data folder: forkful.json for your meals,
// photos/ for the pictures you logged, and config.json for settings and your key.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { SLOTS, cleanItem, slotFor } from './meals.js';

export class InputError extends Error {}
const newId = () => crypto.randomBytes(6).toString('hex');
const line = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
export const PHOTO = /^[a-f0-9]{16}\.jpg$/;

function writeJson(file, data, mode) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data), mode ? { mode } : undefined);
  fs.renameSync(tmp, file);
}
function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return fallback; throw e; }
}

export const DEFAULT_SETTINGS = { show: 'all', keepPhotos: true, ai: { provider: 'anthropic', key: '', model: '' } };

export class Store {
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
