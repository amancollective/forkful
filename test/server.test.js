import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { start, fakeAi, KEY, OPENAI, JPEG, LUNCH } from './helpers.js';
import { staticFile } from '../server.mjs';

test('without a password, only this computer can use it', async () => {
  const s = await start();
  try {
    assert.equal((await s.api('GET', '/api/state')).status, 200);
    assert.equal((await s.api('GET', '/api/state', undefined, { 'X-Forwarded-For': '203.0.113.9' })).status, 401);
    assert.equal((await s.api('PUT', '/api/settings', {}, { 'X-Forkful': '' })).status, 403);
  } finally { await s.close(); }
});

test('with a password, you sign in first', async () => {
  const s = await start({ env: { FORKFUL_PASSWORD: 'a long password' } });
  try {
    assert.equal((await s.api('GET', '/api/state')).status, 401);
    assert.equal((await s.api('POST', '/api/login', { password: 'wrong' })).status, 401);
    assert.equal((await s.api('POST', '/api/login', { password: 'a long password' })).status, 200);
    assert.equal((await s.api('GET', '/api/state')).status, 200);
  } finally { await s.close(); }
});

test('a meal from a sentence: estimate, adjust a portion, save, and the day adds up', async () => {
  const ai = fakeAi();
  const s = await start({ env: { FORKFUL_AI_KEY: KEY }, fetch: ai.fetch });
  try {
    const e = await s.api('POST', '/api/estimate', { text: 'chicken curry, rice and a side salad' });
    assert.equal(e.status, 200);
    assert.equal(e.data.estimate.items.length, 3);
    const req = ai.calls[0];
    assert.equal(req.body.model, 'claude-opus-5-5');
    assert.equal(req.body.output_config.effort, 'low');
    assert.equal(req.body.fallbacks, 'default');
    assert.equal(req.headers['anthropic-beta'], 'server-side-fallback-2026-07-01');
    assert.match(req.body.messages[0].content.at(-1).text, /chicken curry, rice/);
    assert.ok(!req.body.messages[0].content.some((c) => c.type === 'image'));
    const items = e.data.estimate.items.map((it, i) => (i === 1 ? { ...it, scale: 1.5 } : it));
    const saved = await s.api('POST', '/api/meals', { day: '2026-12-21', time: '12:40', title: e.data.estimate.title, items, how: 'text', said: 'chicken curry, rice and a side salad' });
    assert.equal(saved.status, 201);
    const meal = saved.data.meals[0];
    assert.equal(meal.slot, 'lunch');
    assert.equal(meal.items[1].scale, 1.5);
    assert.ok(!JSON.stringify(saved.data).includes(KEY));
    const csv = (await s.api('GET', '/api/export.csv')).data.toString('utf8');
    assert.match(csv, /Rice,about 1 cup,x1.5,315/);
    assert.equal((await s.api('PUT', `/api/meals/${meal.id}`, { slot: 'dinner', items: [items[0]] })).data.meals[0].items.length, 1);
    assert.equal((await s.api('DELETE', `/api/meals/${meal.id}`)).data.meals.length, 0);
  } finally { await s.close(); }
});

test('a meal from a photo: the photo goes to the AI, then stays with the meal until you delete it', async () => {
  const ai = fakeAi();
  const s = await start({ env: { FORKFUL_AI_KEY: KEY }, fetch: ai.fetch });
  try {
    const e = await s.api('POST', '/api/estimate-photo?text=no%20dressing', JPEG);
    assert.equal(e.status, 200);
    const img = ai.calls[0].body.messages[0].content[0];
    assert.equal(img.type, 'image');
    assert.equal(img.source.media_type, 'image/jpeg');
    assert.equal(Buffer.from(img.source.data, 'base64').length, JPEG.length);
    assert.match(ai.calls[0].body.messages[0].content[1].text, /no dressing/);
    const photo = e.data.photo;
    const file = path.join(s.dataDir, 'photos', photo);
    assert.ok(fs.existsSync(file));
    const saved = await s.api('POST', '/api/meals', { day: '2026-12-21', time: '13:00', ...LUNCH, how: 'photo', photo });
    assert.equal(saved.data.meals[0].photo, photo);
    const got = await s.api('GET', `/api/photos/${photo}`);
    assert.equal(got.headers.get('content-type'), 'image/jpeg');
    assert.equal(got.data.length, JPEG.length);
    assert.equal((await s.api('POST', '/api/meals', { day: '2026-12-21', time: '13:00', ...LUNCH, photo })).status, 400);
    await s.api('DELETE', `/api/meals/${saved.data.meals[0].id}`);
    assert.ok(!fs.existsSync(file));
    assert.equal((await s.api('GET', `/api/photos/${photo}`)).status, 404);
  } finally { await s.close(); }
});

test('photos can be left out: not kept, discarded, or something that isn\'t a photo', async () => {
  const ai = fakeAi();
  let t = Date.parse('2026-12-21T12:00:00Z');
  const s = await start({ env: { FORKFUL_AI_KEY: KEY }, fetch: ai.fetch, now: () => t });
  try {
    assert.equal((await s.api('POST', '/api/estimate-photo', Buffer.from('<svg>not a photo</svg>'.repeat(10)))).status, 400);
    await s.api('PUT', '/api/settings', { keepPhotos: false });
    const a = await s.api('POST', '/api/estimate-photo', JPEG);
    const saved = await s.api('POST', '/api/meals', { day: '2026-12-21', time: '13:00', ...LUNCH, photo: a.data.photo });
    assert.equal(saved.data.meals[0].photo, null);
    assert.ok(!fs.existsSync(path.join(s.dataDir, 'photos', a.data.photo)));
    const b = await s.api('POST', '/api/estimate-photo', JPEG);
    await s.api('POST', '/api/discard-photo', { photo: b.data.photo });
    assert.ok(!fs.existsSync(path.join(s.dataDir, 'photos', b.data.photo)));
    const c = await s.api('POST', '/api/estimate-photo', JPEG);
    t += 2 * 864e5;
    s.server.store.tidy();
    assert.ok(!fs.existsSync(path.join(s.dataDir, 'photos', c.data.photo)));
    assert.deepEqual(fs.readdirSync(path.join(s.dataDir, 'photos')), []);
  } finally { await s.close(); }
});

test('OpenAI works too, and problems come back as plain messages', async () => {
  const ai = fakeAi();
  const s = await start({ fetch: ai.fetch });
  try {
    const none = await s.api('POST', '/api/estimate', { text: 'toast' });
    assert.equal(none.status, 400);
    assert.match(none.data.error, /Add an API key in Settings/);
    assert.equal((await s.api('POST', '/api/meals', { day: '2026-12-21', time: '07:30', title: 'Toast', items: [{ name: 'Toast', kcal: 120 }] })).data.meals[0].slot, 'breakfast');
    assert.equal((await s.api('POST', '/api/meals', { day: 'yesterday', title: 'Toast' })).status, 400);
    assert.equal((await s.api('POST', '/api/meals', { day: '2026-12-21', time: '07:30' })).status, 400);
    await s.api('PUT', '/api/settings', { ai: { provider: 'openai', key: OPENAI } });
    const e = await s.api('POST', '/api/estimate-photo', JPEG);
    assert.equal(e.status, 200);
    const req = ai.calls.at(-1);
    assert.equal(req.body.model, 'gpt-4.1-mini');
    assert.match(req.body.messages[1].content[1].image_url.url, /^data:image\/jpeg;base64,/);
    const state = (await s.api('GET', '/api/state')).data;
    assert.equal(state.settings.ai.hasKey, true);
    assert.ok(!JSON.stringify(state).includes(OPENAI));
    assert.equal((await s.api('PUT', '/api/settings', { ai: { key: 'not a key' } })).status, 400);
    assert.equal((await s.api('PUT', '/api/settings', { show: 'loud' })).status, 400);
  } finally { await s.close(); }
  const r = await start({ env: { FORKFUL_AI_KEY: KEY }, fetch: fakeAi({ stop: 'refusal' }).fetch });
  try {
    const e = await r.api('POST', '/api/estimate', { text: 'toast' });
    assert.equal(e.status, 400);
    assert.match(e.data.error, /couldn't estimate that/);
  } finally { await r.close(); }
});

test('only the app\'s own files are served, and pages get a strict policy', async () => {
  assert.equal(staticFile('/../server.mjs'), null);
  assert.equal(staticFile('/data/config.json'), null);
  assert.ok(staticFile('/app/'));
  const s = await start();
  try {
    const r = await fetch(`${s.base}/app/`);
    assert.match(r.headers.get('content-security-policy'), /script-src 'self'/);
    assert.equal((await fetch(`${s.base}/api/photos/../config.json`)).status, 404);
  } finally { await s.close(); }
});
