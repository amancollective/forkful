import test from 'node:test';
import assert from 'node:assert/strict';
import { readEstimate, itemTotals, mealTotals, dayOf, weekOf, slotFor, mealsCsv, estimatePrompt, addDays } from '../src/meals.js';

test('an estimate from the AI is checked and tidied', () => {
  const e = readEstimate({ title: '', items: [{ name: '  Toast\n', portion: '1 slice', kcal: '120.44', protein: -3, carbs: 'lots', fat: 99999 }, { name: '' }], note: 'Hard to see the butter.' });
  assert.equal(e.title, 'Toast');
  assert.equal(e.items.length, 1);
  assert.deepEqual(e.items[0], { name: 'Toast', portion: '1 slice', scale: 1, kcal: 120.4, protein: 0, carbs: 0, fat: 500 });
  assert.equal(readEstimate({}).items.length, 0);
});

test('portions scale an item, and meals and days add up', () => {
  const curry = { name: 'Curry', kcal: 320, protein: 26, carbs: 12, fat: 18, scale: 1.5 };
  assert.deepEqual(itemTotals(curry), { kcal: 480, protein: 39, carbs: 18, fat: 27 });
  const meals = [
    { day: '2026-12-21', time: '19:00', slot: 'dinner', items: [{ name: 'Pasta', kcal: 640, scale: 1 }] },
    { day: '2026-12-21', time: '08:00', slot: 'breakfast', items: [curry] },
    { day: '2026-12-19', time: '12:00', slot: 'lunch', items: [{ name: 'Soup', kcal: 300, scale: 0.5 }] },
  ];
  assert.equal(mealTotals(meals[1]).kcal, 480);
  const d = dayOf(meals, '2026-12-21');
  assert.deepEqual(d.meals.map((m) => m.time), ['08:00', '19:00']);
  assert.equal(d.totals.kcal, 1120);
  const w = weekOf(meals, '2026-12-21');
  assert.equal(w.days.length, 7);
  assert.equal(w.days[0].day, '2026-12-15');
  assert.equal(w.logged, 2);
  assert.equal(w.meals, 3);
  assert.equal(w.average.kcal, Math.round((1120 + 150) / 2));
  assert.equal(weekOf([], '2026-12-21').average, null);
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
});

test('the time of day suggests the meal', () => {
  assert.deepEqual([7, 12, 16, 19, 23, 2].map(slotFor), ['breakfast', 'lunch', 'snack', 'dinner', 'snack', 'snack']);
});

test('the AI is told to describe, not judge', () => {
  const p = estimatePrompt();
  assert.match(p, /Never comment on whether the meal is healthy/);
  assert.match(p, /never suggest eating more or less/);
});

test('the CSV has one row per food, and a formula in a name is made harmless', () => {
  const csv = mealsCsv([{ day: '2026-12-21', time: '12:30', slot: 'lunch', title: '=HYPERLINK("x")', items: [{ name: 'Rice, white', portion: '1 cup', kcal: 210, protein: 4, carbs: 45, fat: 0.5, scale: 2 }] }]);
  const rows = csv.trim().split('\r\n');
  assert.equal(rows.length, 2);
  assert.match(rows[1], /^2026-12-21,12:30,Lunch,"'=HYPERLINK\(""x""\)","Rice, white",1 cup,x2,420,8,90,1$/);
});
