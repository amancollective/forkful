import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server.mjs';

export const KEY = 'sk-ant-test-0123456789abcdef';
export const OPENAI = 'sk-openai-test-0123456789abcdef';
export const LUNCH = { title: 'Chicken curry with rice', items: [{ name: 'Chicken curry', portion: 'about 1 cup', kcal: 320, protein: 26, carbs: 12, fat: 18 }, { name: 'Rice', portion: 'about 1 cup', kcal: 210, protein: 4, carbs: 45, fat: 0.5 }, { name: 'Side salad', portion: 'small bowl', kcal: 40, protein: 2, carbs: 6, fat: 1 }], note: '' };
/** The smallest file that starts like a JPEG, which is all Forkful checks before passing it on. */
export const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);

/** A pretend AI service, answering like Claude or OpenAI. */
export function fakeAi({ answer = () => LUNCH, stop = 'end_turn' } = {}) {
  const calls = [];
  const fetch = async (url, opts) => {
    const u = new URL(url);
    const reply = (st, b) => ({ ok: st < 400, status: st, json: async () => b });
    const body = JSON.parse(opts.body);
    calls.push({ path: u.pathname, headers: opts.headers, body });
    if (u.pathname === '/v1/messages') {
      if (opts.headers['x-api-key'] !== KEY) return reply(401, { error: { message: 'invalid x-api-key' } });
      return reply(200, { stop_reason: stop, content: stop === 'refusal' ? [] : [{ type: 'text', text: JSON.stringify(answer(body)) }] });
    }
    if (u.pathname === '/v1/chat/completions') {
      if (opts.headers.Authorization !== `Bearer ${OPENAI}`) return reply(401, { error: { message: 'Incorrect API key provided' } });
      return reply(200, { choices: [{ message: { content: JSON.stringify(answer(body)) } }] });
    }
    return reply(404, { error: { message: 'Unknown' } });
  };
  return { fetch, calls };
}

export async function start({ env = {}, fetch, now } = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'forkful-'));
  const server = createServer({ env, dataDir, log: () => {}, fetch, now });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  async function api(method, url, body, headers = {}) {
    const res = await globalThis.fetch(base + url, {
      method, redirect: 'manual',
      headers: { 'X-Forkful': '1', ...(body !== undefined ? { 'Content-Type': Buffer.isBuffer(body) ? 'image/jpeg' : 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, data, headers: res.headers };
  }
  const close = () => new Promise((r) => { server.close(r); server.closeAllConnections(); fs.rmSync(dataDir, { recursive: true, force: true }); });
  return { server, base, api, dataDir, close };
}
