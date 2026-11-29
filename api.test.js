import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAirQuality, geocode, fetchAirQuality, generatePlan, ApiError } from '../src/api.js';

const json = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

const rawAir = {
  current: { time: '2026-11-29T14:15', us_aqi: 183.4, pm2_5: 95.2, pm10: 140, nitrogen_dioxide: 40, sulphur_dioxide: null, ozone: 20, carbon_monoxide: 600 },
  hourly: { time: ['2026-11-29T14:00', '2026-11-29T15:00'], us_aqi: [180, null] },
};

test('parseAirQuality normalises values and nulls missing pollutants', () => {
  const out = parseAirQuality(rawAir);
  assert.equal(out.aqi, 183);
  assert.equal(out.pollutants.pm2_5, 95.2);
  assert.equal(out.pollutants.so2, null);
  assert.deepEqual(out.hourly.aqi, [180, null]);
});

test('parseAirQuality throws a friendly error when there is no AQI', () => {
  assert.throws(() => parseAirQuality({ current: {} }), (e) => e instanceof ApiError && e.kind === 'nodata');
  assert.throws(() => parseAirQuality(null), ApiError);
});

test('geocode returns places and throws notfound when empty', async () => {
  const ok = await geocode('Delhi', { fetchImpl: async () => json({ results: [{ name: 'Delhi', admin1: 'Delhi', country: 'India', latitude: 28.6, longitude: 77.2 }, { name: 'bad' }] }) });
  assert.equal(ok.length, 1);
  assert.equal(ok[0].country, 'India');
  await assert.rejects(geocode('Nowhereville', { fetchImpl: async () => json({}) }), (e) => e.kind === 'notfound');
});

test('fetchAirQuality builds a rounded-coordinate request and parses the reply', async () => {
  let requested;
  const out = await fetchAirQuality(23.2599, 77.4126, { fetchImpl: async (url) => { requested = url; return json(rawAir); } });
  assert.match(requested, /latitude=23\.26/);
  assert.match(requested, /longitude=77\.41/);
  assert.equal(out.aqi, 183);
});

test('network failures and HTTP errors become ApiErrors', async () => {
  await assert.rejects(geocode('Delhi', { fetchImpl: async () => { throw new TypeError('offline'); } }), (e) => e.kind === 'network');
  await assert.rejects(geocode('Delhi', { fetchImpl: async () => json({}, 500) }), (e) => e.kind === 'server');
});

const geminiOk = (text) => json({ candidates: [{ content: { parts: [{ text }] } }] });

test('generatePlan sends the key in a header, not the URL', async () => {
  let seen;
  const out = await generatePlan({ prompt: 'hi', apiKey: 'SECRET', models: ['m1'], fetchImpl: async (url, init) => { seen = { url, init }; return geminiOk('{"ok":1}'); } });
  assert.equal(out.text, '{"ok":1}');
  assert.equal(out.model, 'm1');
  assert.ok(!seen.url.includes('SECRET'));
  assert.equal(seen.init.headers['x-goog-api-key'], 'SECRET');
});

test('generatePlan falls through to the next model when one is retired', async () => {
  const tried = [];
  const out = await generatePlan({ prompt: 'x', apiKey: 'k', models: ['old', 'new'], fetchImpl: async (url) => { tried.push(url); return url.includes('/old:') ? json({}, 404) : geminiOk('fine'); } });
  assert.equal(out.model, 'new');
  assert.equal(tried.length, 2);
});

test('generatePlan stops immediately on auth and rate-limit errors', async () => {
  let calls = 0;
  await assert.rejects(generatePlan({ prompt: 'x', apiKey: 'k', models: ['a', 'b'], fetchImpl: async () => { calls += 1; return json({}, 403); } }), (e) => e.kind === 'auth');
  assert.equal(calls, 1);
  await assert.rejects(generatePlan({ prompt: 'x', apiKey: 'k', models: ['a', 'b'], fetchImpl: async () => json({}, 429) }), (e) => e.kind === 'rate');
  await assert.rejects(generatePlan({ prompt: 'x', apiKey: 'k', models: ['a'], fetchImpl: async () => json({ error: { message: 'API key not valid' } }, 400) }), (e) => e.kind === 'auth');
});

test('generatePlan reports unavailability when every model fails', async () => {
  await assert.rejects(generatePlan({ prompt: 'x', apiKey: 'k', models: ['a', 'b'], fetchImpl: async () => json({}, 404) }), (e) => e.kind === 'model');
});

import { generatePlanGroq, PROVIDERS, GROQ_MODELS } from '../src/api.js';

const groqOk = (text) => json({ choices: [{ message: { content: text } }] });

test('generatePlanGroq uses Bearer auth, JSON mode and reads the chat completion text', async () => {
  let seen;
  const out = await generatePlanGroq({ prompt: 'hi', apiKey: 'gsk_SECRET', models: ['openai/gpt-oss-120b'], fetchImpl: async (url, init) => { seen = { url, init, body: JSON.parse(init.body) }; return groqOk('{"ok":1}'); } });
  assert.equal(out.text, '{"ok":1}');
  assert.equal(seen.url, 'https://api.groq.com/openai/v1/chat/completions');
  assert.equal(seen.init.headers.Authorization, 'Bearer gsk_SECRET');
  assert.ok(!seen.url.includes('gsk_SECRET'));
  assert.deepEqual(seen.body.response_format, { type: 'json_object' });
  assert.equal(seen.body.reasoning_effort, 'low');
  assert.equal(seen.body.messages[0].content, 'hi');
});

test('generatePlanGroq skips retired models, and only sends reasoning_effort to gpt-oss', async () => {
  const bodies = [];
  const out = await generatePlanGroq({ prompt: 'x', apiKey: 'k', models: ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile'], fetchImpl: async (url, init) => { const b = JSON.parse(init.body); bodies.push(b); return b.model.startsWith('openai/') ? json({}, 404) : groqOk('fine'); } });
  assert.equal(out.model, 'llama-3.3-70b-versatile');
  assert.equal('reasoning_effort' in bodies[1], false);
});

test('generatePlanGroq maps 401 and 429 to auth and rate errors', async () => {
  await assert.rejects(generatePlanGroq({ prompt: 'x', apiKey: 'bad', fetchImpl: async () => json({}, 401) }), (e) => e.kind === 'auth');
  await assert.rejects(generatePlanGroq({ prompt: 'x', apiKey: 'k', fetchImpl: async () => json({}, 429) }), (e) => e.kind === 'rate');
});

test('PROVIDERS exposes both services with their default model chains', () => {
  assert.equal(PROVIDERS.groq.models, GROQ_MODELS);
  assert.equal(typeof PROVIDERS.gemini.generate, 'function');
  assert.equal(Object.hasOwn(PROVIDERS, 'constructor'), false);
});
