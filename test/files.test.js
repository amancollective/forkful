import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { browserEngine } from '../scripts/build-engine.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

test('the browser copy of the code is up to date (run "npm run build" if this fails)', () => {
  assert.equal(fs.readFileSync(path.join(root, 'site/shared/engine.js'), 'utf8'), browserEngine());
});

test('the browser copy keeps meals like the server', () => {
  const window = {};
  new Function('window', 'crypto', 'btoa', fs.readFileSync(path.join(root, 'site/shared/engine.js'), 'utf8'))(window, globalThis.crypto, globalThis.btoa);
  const E = window.ForkfulEngine;
  const store = new E.Store('demo');
  const r = E.handle(store, 'POST', '/api/meals', { day: '2026-12-21', time: '08:00', title: 'Eggs on toast', items: [{ name: 'Eggs', kcal: 180, scale: 2 }] });
  assert.equal(r.status, 201);
  assert.equal(E.meals.dayOf(store.meals, '2026-12-21').totals.kcal, 360);
  assert.equal(E.appState(store).meals[0].slot, 'breakfast');
  assert.equal(E.handle(store, 'GET', '/api/nothing', {}), null);
});

test('the app builds its pages without inserting HTML from data', () => {
  assert.ok(!/innerHTML|insertAdjacentHTML|document\.write/.test(fs.readFileSync(path.join(root, 'site/app/app.js'), 'utf8')));
});
