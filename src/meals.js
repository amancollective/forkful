// Meals and the food in them: checking an estimate, scaling a portion, and the day and week totals.
// Every number here is an estimate. Forkful doesn't set targets, and nothing here judges a meal.

export const SLOTS = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' };
export const SCALES = [0.5, 1, 1.5, 2];
export const NUTRIENTS = ['kcal', 'protein', 'carbs', 'fat'];
const MAX = { kcal: 5000, protein: 500, carbs: 1000, fat: 500 };

const text = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const num = (v, max) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.min(Math.round(n * 10) / 10, max) : 0; };

/** The usual meal for a time of day, given as an hour from 0 to 23. */
export function slotFor(hour) {
  if (hour >= 4 && hour < 11) return 'breakfast';
  if (hour >= 11 && hour < 15) return 'lunch';
  if (hour >= 17 && hour < 22) return 'dinner';
  return 'snack';
}

/** What the AI is asked to return. */
export const SCHEMA = {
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

export function estimatePrompt() {
  return [
    'You estimate what is in a meal from a photo or a short description, for a food diary.',
    'List each food you can see or that is described, with its portion in everyday measures (cups, slices, pieces, a small bowl) and your best estimate of its calories (kcal) and its protein, carbs and fat in grams.',
    'Estimate the portion actually shown or described, not a standard serving. When something is hard to judge, make your best guess and say what was hard in the note.',
    'Describe only what is there. Never comment on whether the meal is healthy, good or bad, and never suggest eating more or less.',
    'If there is no food or drink in the photo or description, return no items and say so kindly in the note.',
  ].join('\n');
}

/** An item checked and tidied, from the AI or from you. scale is the portion you chose, 1 being the estimate. */
export function cleanItem(raw = {}) {
  const name = text(raw.name, 80);
  if (!name) return null;
  const scale = SCALES.includes(Number(raw.scale)) ? Number(raw.scale) : 1;
  const it = { name, portion: text(raw.portion, 60), scale };
  for (const k of NUTRIENTS) it[k] = num(raw[k], MAX[k]);
  return it;
}

/** An estimate from the AI, made safe to show and keep. */
export function readEstimate(raw = {}) {
  const items = (Array.isArray(raw.items) ? raw.items : []).map(cleanItem).filter(Boolean).slice(0, 20);
  return { title: text(raw.title, 80) || (items[0]?.name ?? ''), items, note: text(raw.note, 300) };
}

/** An item's numbers at the portion you chose. */
export function itemTotals(it) {
  const s = it.scale ?? 1;
  return Object.fromEntries(NUTRIENTS.map((k) => [k, Math.round((it[k] ?? 0) * s)]));
}

export function add(list) {
  const t = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  for (const x of list) for (const k of NUTRIENTS) t[k] += x[k] ?? 0;
  return t;
}

export function mealTotals(meal) { return add((meal.items ?? []).map(itemTotals)); }

/** Meals on one day (YYYY-MM-DD), in time order, with the day's totals. */
export function dayOf(meals, day) {
  const list = meals.filter((m) => m.day === day).sort((a, b) => (a.time ?? '').localeCompare(b.time ?? ''));
  return { day, meals: list, totals: add(list.map(mealTotals)) };
}

export function addDays(day, n) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The 7 days ending on a day, oldest first, each with its meal count and totals, and the average of the days with meals. */
export function weekOf(meals, endDay) {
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
export function mealsCsv(meals) {
  const rows = [['Date', 'Time', 'Meal', 'What', 'Food', 'Portion', 'Portion size', 'kcal (estimate)', 'Protein g', 'Carbs g', 'Fat g']];
  const sorted = [...meals].sort((a, b) => `${a.day} ${a.time}`.localeCompare(`${b.day} ${b.time}`));
  for (const m of sorted) {
    if (!m.items?.length) rows.push([m.day, m.time, SLOTS[m.slot] ?? m.slot, m.title, '', '', '', '', '', '', '']);
    for (const it of m.items ?? []) { const t = itemTotals(it); rows.push([m.day, m.time, SLOTS[m.slot] ?? m.slot, m.title, it.name, it.portion, `x${it.scale}`, t.kcal, t.protein, t.carbs, t.fat]); }
  }
  return rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
