// Runs Forkful.
//   /app/          the app: log a meal with a photo or a sentence, and see your day and week
// Settings:
//   PORT, HOST              where to listen (default 127.0.0.1:8080; set HOST=0.0.0.0 on a server)
//   FORKFUL_PASSWORD        your password (needed when not on your own computer)
//   FORKFUL_AI_KEY          your Claude or OpenAI API key for estimates (or enter it in Settings)
//   FORKFUL_AI_PROVIDER     anthropic (default) or openai
//   FORKFUL_AI_MODEL        a model name, if you want a different one from the default
//   FORKFUL_DATA_DIR        where everything is kept (default ./data)
//   FORKFUL_TRUST_PROXY     set to 1 behind a proxy such as Render's
//   FORKFUL_SECRET          signs sign-in cookies (made and kept in the data folder if not set)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Store, InputError } from './src/store.js';
import { estimate, AiError, MAX_PHOTO } from './src/ai.js';
import { mealsCsv } from './src/meals.js';
import { appState, handle } from './src/api.js';
import { sameText, loadSecret, sessions, readCookie, sessionCookie, limiter, COOKIE } from './src/auth.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.join(here, 'site');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json' };
const CSP = "default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const LOOPBACK = (ip) => ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';

export function staticFile(urlPath) {
  let rel;
  try { rel = decodeURIComponent(urlPath); } catch { return null; }
  if (rel.endsWith('/')) rel += 'index.html';
  const parts = rel.split('/').filter(Boolean);
  if (!parts.length || !['app', 'shared', 'fonts', 'logo.svg', 'favicon.svg', 'index.html', 'docs.css', 'example.png', 'icon-192.png', 'icon-512.png', 'manifest.webmanifest'].includes(parts[0])) return null;
  if (parts.some((p) => p === '..' || p.startsWith('.'))) return null;
  const file = path.join(SITE, ...parts);
  return file.startsWith(SITE + path.sep) ? file : null;
}

export function createServer({ env = process.env, dataDir, log = console.log, now = () => Date.now(), fetch: doFetch = fetch } = {}) {
  const dir = dataDir ?? env.FORKFUL_DATA_DIR ?? path.join(here, 'data');
  const store = new Store(dir, { now });
  const password = env.FORKFUL_PASSWORD || '';
  const trustProxy = env.FORKFUL_TRUST_PROXY === '1';
  const auth = sessions(loadSecret(env, dir), { now });
  const version = crypto.createHash('sha256').update(password).digest('hex').slice(0, 12);
  const loginLimit = limiter({ max: 10, windowMs: 15 * 60e3, now });
  const base = env.FORKFUL_AI_BASE || undefined;
  const ai = () => { const s = store.settings.ai; return { provider: env.FORKFUL_AI_PROVIDER || s.provider, model: env.FORKFUL_AI_MODEL || s.model, key: env.FORKFUL_AI_KEY || s.key, fetch: doFetch, apiBase: base }; };

  const send = (res, status, data, extra = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra });
    res.end(JSON.stringify(data));
  };
  const redirect = (res, to) => { res.writeHead(302, { Location: to, 'Cache-Control': 'no-store' }); res.end(); };
  const remoteOf = (req) => (trustProxy ? String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.socket.remoteAddress : req.socket.remoteAddress);
  const signedIn = (req) => {
    const s = auth.read(readCookie(req.headers.cookie, COOKIE));
    if (s?.who === 'owner' && password && s.version === version) return true;
    return !password && LOOPBACK(remoteOf(req)) && !(req.headers['x-forwarded-for'] && !trustProxy);
  };
  async function readBody(req, max = 200000) {
    const chunks = [];
    let total = 0;
    for await (const c of req) { total += c.length; if (total > max) throw new InputError(max >= MAX_PHOTO ? 'That photo is too big. Try a smaller one.' : 'That\'s too big.'); chunks.push(c); }
    return Buffer.concat(chunks);
  }
  async function readJson(req) {
    const b = await readBody(req);
    try { return JSON.parse(b.toString('utf8') || '{}'); } catch { throw new InputError("The request isn't valid JSON."); }
  }
  const state = () => appState(store, { aiKey: env.FORKFUL_AI_KEY || undefined, aiKeyFromServer: Boolean(env.FORKFUL_AI_KEY), aiProvider: env.FORKFUL_AI_PROVIDER || undefined, passwordSet: Boolean(password) });
  const guard = async (fn) => { try { return await fn(); } catch (e) { if (e instanceof AiError) throw new InputError(e.message); throw e; } };

  async function routes(req, res, url) {
    const method = req.method;
    const route = url.pathname.replace(/\/+$/, '');
    let m;
    if (route === '/api/login' && method === 'POST') {
      if (req.headers['x-forkful'] !== '1') return send(res, 403, { error: 'Sign in from the app.' });
      if (!loginLimit.take(remoteOf(req))) return send(res, 429, { error: 'Too many tries. Wait 15 minutes and try again.' });
      const b = await readJson(req);
      if (!password || !sameText(String(b.password ?? ''), password)) return send(res, 401, { error: password ? 'That password isn\'t right.' : 'Set FORKFUL_PASSWORD to sign in from another device.' });
      return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(auth.make('owner', version), { secure: trustProxy || req.socket.encrypted, days: 60 }) });
    }
    if (route === '/api/logout' && method === 'POST') return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie('', {}) });
    if (!signedIn(req)) return send(res, 401, { error: 'Please sign in.', passwordSet: Boolean(password) });
    if (method !== 'GET' && req.headers['x-forkful'] !== '1') return send(res, 403, { error: 'Changes must come from the app.' });

    if (route === '/api/state' && method === 'GET') return send(res, 200, state());
    if (route === '/api/estimate' && method === 'POST') {
      const b = await readJson(req);
      return send(res, 200, { estimate: await guard(() => estimate(ai(), { text: b.text })) });
    }
    if (route === '/api/estimate-photo' && method === 'POST') {
      const data = await readBody(req, MAX_PHOTO);
      if (data.length < 100 || data[0] !== 0xff || data[1] !== 0xd8 || data[2] !== 0xff) throw new InputError('That photo couldn\'t be read. Try another, or describe the meal instead.');
      const photo = store.addPhoto(data);
      try {
        return send(res, 200, { estimate: await guard(() => estimate(ai(), { photo: data, text: url.searchParams.get('text') ?? '' })), photo });
      } catch (e) { store.dropPhoto(photo); store.save(); throw e; }
    }
    if (route === '/api/discard-photo' && method === 'POST') {
      const b = await readJson(req);
      if (String(b.photo) in store.pending) { store.dropPhoto(String(b.photo)); store.save(); }
      return send(res, 200, { ok: true });
    }
    if (route === '/api/export.csv' && method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="forkful-meals.csv"', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      return res.end('\ufeff' + mealsCsv(store.meals));
    }
    if ((m = route.match(/^\/api\/photos\/([a-f0-9]{16}\.jpg)$/)) && method === 'GET') {
      const used = store.meals.some((x) => x.photo === m[1]) || m[1] in store.pending;
      const file = used ? store.photoPath(m[1]) : null;
      if (!file || !fs.existsSync(file)) return send(res, 404, { error: 'That photo isn\'t here any more.' });
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
      return fs.createReadStream(file).pipe(res);
    }
    const r = handle(store, method, route, method === 'GET' || method === 'DELETE' ? {} : await readJson(req));
    if (r) return send(res, r.status, { ...state(), ...r.data });
    return send(res, 404, { error: 'Not found.' });
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname === '/health') return send(res, 200, { ok: true });
      if (url.pathname.startsWith('/api/')) return await routes(req, res, url);
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }); return res.end(); }
      if (url.pathname === '/' || url.pathname === '/app') return redirect(res, '/app/');
      const file = staticFile(url.pathname);
      if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Not found.'); }
      const headers = { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Permissions-Policy': 'camera=(self), microphone=()' };
      if (file.endsWith('.html')) headers['Content-Security-Policy'] = CSP;
      res.writeHead(200, headers);
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file).pipe(res);
    } catch (e) {
      const status = e instanceof InputError ? 400 : 500;
      if (status === 500) log(e);
      if (res.headersSent) return res.end();
      send(res, status, { error: status === 500 ? 'Something went wrong.' : e.message });
    }
  });
  store.tidy();
  const tidy = setInterval(() => store.tidy(), 3600e3);
  tidy.unref();
  server.on('close', () => clearInterval(tidy));
  Object.assign(server, { store, password });
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 8080;
  let server;
  try { server = createServer(); } catch (e) { console.error(e.message); process.exit(1); }
  server.listen(port, process.env.HOST || '127.0.0.1', () => {
    console.log(`Forkful is running at http://localhost:${port}/app/`);
    if (!server.password) console.log('  No FORKFUL_PASSWORD set, so it only works from this computer.');
  });
  process.on('SIGTERM', () => process.exit(0));
  process.on('SIGINT', () => process.exit(0));
}
