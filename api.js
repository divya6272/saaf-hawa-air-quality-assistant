/**
 * api.js — network layer. Air-quality data comes from Open-Meteo (no key needed);
 * personalised plans come from the Gemini API using the user's own key.
 * `fetchImpl` is injectable so everything is testable without a network.
 */

const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const AIR_URL = 'https://air-quality-api.open-meteo.com/v1/air-quality';
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

/** Tried in order; the app moves on when a model is retired or unavailable to the key. */
export const DEFAULT_MODELS = Object.freeze(['gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-flash']);

export class ApiError extends Error {
  constructor(message, { status = 0, kind = 'unknown' } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.kind = kind;
  }
}

const defaultFetch = (...args) => globalThis.fetch(...args);

async function fetchWithTimeout(url, init, timeoutMs, fetchImpl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } catch (err) {
    throw err?.name === 'AbortError'
      ? new ApiError('The request took too long. Please try again.', { kind: 'timeout' })
      : new ApiError('Network problem. Check your connection and try again.', { kind: 'network' });
  } finally {
    clearTimeout(timer);
  }
}

async function getJson(url, { fetchImpl = defaultFetch, timeoutMs = 10000 } = {}) {
  const res = await fetchWithTimeout(url, { method: 'GET' }, timeoutMs, fetchImpl);
  if (!res.ok) throw new ApiError(`The data service returned an error (${res.status}).`, { status: res.status, kind: 'server' });
  return res.json();
}

/** Looks up places by name. Throws ApiError(kind:'notfound') when nothing matches. */
export async function geocode(name, deps) {
  const params = new URLSearchParams({ name, count: '5', language: 'en', format: 'json' });
  const data = await getJson(`${GEOCODE_URL}?${params}`, deps);
  const places = (data?.results ?? [])
    .filter((r) => Number.isFinite(r.latitude) && Number.isFinite(r.longitude))
    .map((r) => ({
      name: String(r.name ?? ''),
      admin1: String(r.admin1 ?? ''),
      country: String(r.country ?? ''),
      latitude: r.latitude,
      longitude: r.longitude,
    }));
  if (places.length === 0) throw new ApiError(`No place found for "${name}". Try the nearest big city.`, { kind: 'notfound' });
  return places;
}

/** Normalises the Open-Meteo air-quality payload. Throws when there is no current AQI. */
export function parseAirQuality(raw) {
  const c = raw?.current;
  if (!c || !Number.isFinite(c.us_aqi)) throw new ApiError('There is no air-quality data for this location yet.', { kind: 'nodata' });
  const num = (v) => (Number.isFinite(v) ? v : null);
  return {
    time: String(c.time ?? ''),
    aqi: Math.round(c.us_aqi),
    pollutants: {
      pm2_5: num(c.pm2_5),
      pm10: num(c.pm10),
      no2: num(c.nitrogen_dioxide),
      so2: num(c.sulphur_dioxide),
      o3: num(c.ozone),
      co: num(c.carbon_monoxide),
    },
    hourly: {
      times: Array.isArray(raw.hourly?.time) ? raw.hourly.time : [],
      aqi: Array.isArray(raw.hourly?.us_aqi) ? raw.hourly.us_aqi.map(num) : [],
    },
  };
}

export async function fetchAirQuality(latitude, longitude, deps) {
  const params = new URLSearchParams({
    latitude: latitude.toFixed(2),
    longitude: longitude.toFixed(2),
    current: 'us_aqi,pm2_5,pm10,nitrogen_dioxide,sulphur_dioxide,ozone,carbon_monoxide',
    hourly: 'us_aqi',
    forecast_days: '2',
    timezone: 'auto',
  });
  return parseAirQuality(await getJson(`${AIR_URL}?${params}`, deps));
}

async function readErrorText(res) {
  try {
    return JSON.stringify((await res.json())?.error ?? {});
  } catch {
    return '';
  }
}

/** Tried in order for Groq; gpt-oss models are the current production ones. */
export const GROQ_MODELS = Object.freeze(['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'llama-3.3-70b-versatile']);
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';

/**
 * Shared loop for every AI provider: tries each model in order, skips ones that are
 * retired or unavailable to the key, and stops straight away on auth or rate-limit errors.
 */
async function runModelChain({ models, buildRequest, extractText, fetchImpl, timeoutMs }) {
  const authError = new ApiError('The AI service rejected that API key. Check it in Settings.', { kind: 'auth' });
  let lastError;

  for (const model of models) {
    try {
      const { url, init } = buildRequest(model);
      const res = await fetchWithTimeout(url, init, timeoutMs, fetchImpl);
      if (res.status === 401 || res.status === 403) throw authError;
      if (res.status === 429) throw new ApiError('The AI service rate limit was reached. Wait a moment and try again.', { status: 429, kind: 'rate' });
      if (res.status === 400 && /API_KEY_INVALID|API key not valid|invalid_api_key/i.test(await readErrorText(res))) throw authError;
      if (!res.ok) {
        lastError = new ApiError(`Model ${model} is unavailable (${res.status}).`, { status: res.status, kind: 'model' });
        continue;
      }
      const text = extractText(await res.json());
      if (!text) {
        lastError = new ApiError('The AI service returned an empty answer.', { kind: 'empty' });
        continue;
      }
      return { text, model };
    } catch (err) {
      if (err instanceof ApiError && (err.kind === 'auth' || err.kind === 'rate')) throw err;
      lastError = err;
    }
  }
  throw lastError ?? new ApiError('The AI service is unavailable right now.', { kind: 'unavailable' });
}

/** Gemini: the key travels in a header (not the URL) and is never logged. */
export function generatePlan({ prompt, apiKey, models = DEFAULT_MODELS, fetchImpl = defaultFetch, timeoutMs = 30000 }) {
  const body = JSON.stringify({
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.4, maxOutputTokens: 3000, responseMimeType: 'application/json' },
  });
  return runModelChain({
    models,
    fetchImpl,
    timeoutMs,
    buildRequest: (model) => ({
      url: `${GEMINI_BASE}/${encodeURIComponent(model)}:generateContent`,
      init: { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey }, body },
    }),
    extractText: (data) => (data?.candidates?.[0]?.content?.parts ?? []).map((p) => p?.text ?? '').join(''),
  });
}

/** Groq: OpenAI-compatible chat completions with JSON mode. */
export function generatePlanGroq({ prompt, apiKey, models = GROQ_MODELS, fetchImpl = defaultFetch, timeoutMs = 30000 }) {
  return runModelChain({
    models,
    fetchImpl,
    timeoutMs,
    buildRequest: (model) => ({
      url: GROQ_URL,
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: prompt }],
          temperature: 0.4,
          max_completion_tokens: 4000,
          response_format: { type: 'json_object' },
          ...(model.startsWith('openai/gpt-oss') ? { reasoning_effort: 'low' } : {}),
        }),
      },
    }),
    extractText: (data) => data?.choices?.[0]?.message?.content ?? '',
  });
}

/** Providers the user can pick in Settings. */
export const PROVIDERS = Object.freeze({
  groq: { label: 'Groq', models: GROQ_MODELS, generate: generatePlanGroq },
  gemini: { label: 'Gemini', models: DEFAULT_MODELS, generate: generatePlan },
});
