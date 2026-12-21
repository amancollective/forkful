/* The app's JSON API, apart from sign-in, photos and the AI. The server uses it, and so does the
   demo on GitHub Pages, which runs this same code in the browser with a pretend disk. */
import { InputError } from './store.js';
import { SLOTS, SCALES } from './meals.js';

const R = (s) => new RegExp(`^${s.replace(/:id/g, '([a-f0-9]{12})')}$`);

export function appState(store, extra = {}) {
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
export function handle(store, method, route, body) {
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

export { InputError };
