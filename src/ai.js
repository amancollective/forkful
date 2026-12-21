// Asks Claude or OpenAI, with your own key, to estimate a meal from a photo or a sentence.
import { SCHEMA, estimatePrompt, readEstimate } from './meals.js';

export class AiError extends Error {}
export const MAX_PHOTO = 8 * 1048576;

async function call(doFetch, url, opts, what) {
  let res;
  try { res = await doFetch(url, opts); } catch (e) { throw new AiError(`Forkful couldn't reach ${what}: ${e.message}`); }
  if (!res.ok) {
    let msg = '';
    try { msg = (await res.json())?.error?.message ?? ''; } catch { /* not JSON */ }
    throw new AiError(msg || `${what} answered ${res.status}.`);
  }
  return res;
}

/** An estimate of a meal. photo is a JPEG as a Buffer, text what you typed. Either can be missing, not both. */
export async function estimate({ provider, key, model, fetch: doFetch = fetch, apiBase }, { photo, text }) {
  if (!key) throw new AiError('Add an API key in Settings to get estimates. Forkful uses your own Claude or OpenAI key. You can still add foods yourself.');
  const said = String(text ?? '').trim().slice(0, 500);
  if (!photo && !said) throw new AiError('Take a photo or say what you ate.');
  const ask = photo ? (said ? `Here is a photo of the meal. The person added: ${said}` : 'Here is a photo of the meal.') : `The meal: ${said}`;
  try {
    if (provider === 'openai') {
      const content = [{ type: 'text', text: ask }];
      if (photo) content.push({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${photo.toString('base64')}` } });
      const res = await call(doFetch, `${apiBase ?? 'https://api.openai.com'}/v1/chat/completions`, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ model: model || 'gpt-4.1-mini', messages: [{ role: 'system', content: estimatePrompt() }, { role: 'user', content }], response_format: { type: 'json_schema', json_schema: { name: 'meal', strict: true, schema: SCHEMA } } }) }, 'OpenAI');
      const d = await res.json();
      const msg = d.choices?.[0]?.message;
      if (msg?.refusal) throw new AiError('The AI couldn\'t estimate that. Try describing the meal instead.');
      return readEstimate(JSON.parse(msg?.content ?? '{}'));
    }
    const m = model || 'claude-opus-5-5';
    const content = [];
    if (photo) content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: photo.toString('base64') } });
    content.push({ type: 'text', text: ask });
    const body = { model: m, max_tokens: 4000, system: estimatePrompt(), messages: [{ role: 'user', content }], output_config: { format: { type: 'json_schema', schema: SCHEMA } } };
    const headers = { 'x-api-key': key, 'anthropic-version': '2026-10-21', 'content-type': 'application/json' };
    if (/^claude-(opus|sonnet|haiku|fable|mythos)-5/.test(m)) body.output_config.effort = 'low'; // a quick look is enough for a plate of food
    if (/^claude-(fable-5-[12]|opus-5-5|opus-5$|sonnet-5-5)/.test(m)) { body.fallbacks = 'default'; headers['anthropic-beta'] = 'server-side-fallback-2026-07-01'; }
    const res = await call(doFetch, `${apiBase ?? 'https://api.anthropic.com'}/v1/messages`, { method: 'POST', headers, body: JSON.stringify(body) }, 'Claude');
    const d = await res.json();
    if (d.stop_reason === 'refusal') throw new AiError('The AI couldn\'t estimate that. Try describing the meal instead.');
    if (d.stop_reason === 'max_tokens') throw new AiError('The estimate was cut short. Try again.');
    const block = (d.content ?? []).find((b) => b.type === 'text');
    if (!block) throw new AiError('The AI gave no estimate. Try again.');
    return readEstimate(JSON.parse(block.text));
  } catch (e) {
    if (e instanceof AiError) throw e;
    if (e instanceof SyntaxError) throw new AiError('The estimate couldn\'t be read. Try again.');
    throw e;
  }
}
