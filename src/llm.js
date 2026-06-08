// llm.js — direct OpenRouter calls from the browser + defensive JSON extraction.
// No output from a model should ever crash the game loop (GDD §7.4).

const ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// "mock" / empty / demo model ids run a local scripted bot — no network call.
export function isMockModel(model) {
  const m = (model || '').trim().toLowerCase();
  return m === '' || m === 'mock' || m === 'local' || m === 'demo' || m === 'random';
}

// Fetch the OpenRouter model catalog and split it into free vs paid (sorted ids).
// The /models endpoint is public, so this works even without a key (demo mode).
// Result is cached for the session. Throws on network error (caller falls back).
let _catalogCache = null;
export async function fetchModelCatalog(apiKey) {
  if (_catalogCache) return _catalogCache;
  const headers = {};
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const res = await fetch('https://openrouter.ai/api/v1/models', { headers });
  if (!res.ok) throw new Error(`http_${res.status}`);
  const data = await res.json();
  const free = [];
  const paid = [];
  for (const m of data?.data || []) {
    const p = m.pricing || {};
    const isFree = (p.prompt === '0' && p.completion === '0') || /:free$/.test(m.id);
    (isFree ? free : paid).push(m.id);
  }
  free.sort();
  paid.sort();
  _catalogCache = { free, paid };
  return _catalogCache;
}

// Low-level call with an AbortController timeout. Throws on non-2xx (err.code set).
async function callRaw({ apiKey, model, messages, timeoutMs = 30000, temperature = 0.8, maxTokens = 1200, signal }) {
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  if (signal) {
    if (signal.aborted) ctrl.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'http://localhost',
        'X-Title': 'Agora LLM RTS',
      },
      body: JSON.stringify({ model, messages, temperature, max_tokens: maxTokens }),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      const err = new Error(`http_${res.status}`);
      err.code = res.status;
      err.body = body.slice(0, 500);
      throw err;
    }
    const data = await res.json();
    // OpenRouter can return HTTP 200 with an embedded provider error (e.g. an
    // upstream 429/400). Surface it so backoff/logging react instead of silently
    // treating it as an empty reply.
    if (data?.error) {
      const err = new Error(data.error.message || 'provider_error');
      err.code = data.error.code ?? 'provider_error';
      err.body = JSON.stringify(data.error).slice(0, 500);
      throw err;
    }
    const msg = data?.choices?.[0]?.message;
    // Capture the reasoning trace if the model exposes one (e.g. gpt-oss, o-series).
    const reasoning =
      (typeof msg?.reasoning === 'string' && msg.reasoning.trim()) ||
      (Array.isArray(msg?.reasoning_details)
        ? msg.reasoning_details
            .map((r) => r?.text || '')
            .join('\n')
            .trim()
        : '') ||
      '';
    if (msg?.content && msg.content.trim()) return { text: msg.content, reasoning };
    // Some reasoning models leave `content` empty and put the answer in `reasoning`.
    if (reasoning) return { text: reasoning, reasoning };
    const empty = new Error('empty_response');
    empty.code = 'empty';
    throw empty;
  } catch (e) {
    if (e.name === 'AbortError') {
      const err = new Error('timeout');
      err.code = 'timeout';
      throw err;
    }
    throw e;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

// Retry only on 429 (rate limit), with growing backoff — free models throttle hard.
async function callWithBackoff(opts) {
  const delays = [1000, 2500, 5000];
  let lastErr;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      return await callRaw(opts);
    } catch (e) {
      lastErr = e;
      if (e.code === 429 && attempt < delays.length) {
        await sleep(delays[attempt]);
        continue;
      }
      throw e;
    }
  }
  throw lastErr;
}

// Pull the first balanced {...} JSON object out of arbitrary model text.
// Handles code fences, leading prose, and strings containing braces.
export function extractFirstJsonObject(text) {
  if (typeof text !== 'string') return null;
  let s = text.trim();
  // Try a clean parse first (the happy path).
  try {
    const v = JSON.parse(s);
    if (v && typeof v === 'object') return v;
  } catch {
    /* fall through to scanning */
  }
  s = s.replace(/```json/gi, '```'); // drop language hint on fences
  const start = s.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < s.length; i++) {
    const ch = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
    } else if (ch === '"') {
      inStr = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(s.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

const IDLE = { message: null, orders: [] };

// High-level: call + extract JSON, with ONE corrective retry on parse failure.
// Always resolves to { decision, raw, reasoning, error, attempts } — never rejects.
// `reasoning` is the model's chain-of-thought trace when it exposes one.
export async function requestDecision({ apiKey, model, messages, timeoutMs, signal }) {
  let first;
  try {
    first = await callWithBackoff({ apiKey, model, messages, timeoutMs, signal });
  } catch (e) {
    return { decision: { ...IDLE }, raw: '', reasoning: '', error: `request_failed:${e.code ?? ''}:${e.message}`, attempts: 1 };
  }
  let decision = extractFirstJsonObject(first.text);
  if (decision) return { decision, raw: first.text, reasoning: first.reasoning || '', error: null, attempts: 1 };

  // Retry once, telling the model to send only JSON.
  const retryMessages = [
    ...messages,
    { role: 'assistant', content: first.text },
    { role: 'user', content: 'Invalid JSON. Reply with ONLY the JSON object, no prose, no code fences.' },
  ];
  let second;
  try {
    second = await callWithBackoff({ apiKey, model, messages: retryMessages, timeoutMs, signal });
  } catch (e) {
    return { decision: { ...IDLE }, raw: first.text, reasoning: first.reasoning || '', error: `retry_failed:${e.code ?? ''}:${e.message}`, attempts: 2 };
  }
  decision = extractFirstJsonObject(second.text);
  if (decision) return { decision, raw: second.text, reasoning: second.reasoning || '', error: null, attempts: 2 };
  return {
    decision: { ...IDLE },
    raw: second.text || first.text,
    reasoning: second.reasoning || first.reasoning || '',
    error: 'unparseable_json',
    attempts: 2,
  };
}
