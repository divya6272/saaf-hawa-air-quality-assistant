/**
 * app.js — wires the page together: events, state, and the flow
 * city -> live air data -> household profile -> plan (AI or built-in).
 */
import { sanitizeCity, extractJSON, createTtlCache } from './utils.js';
import { categorize, bestWindows } from './aqi.js';
import { geocode, fetchAirQuality, PROVIDERS, ApiError } from './api.js';
import { normalizeProfile, buildOfflinePlan } from './advice.js';
import { buildPrompt, normalizePlan } from './plan.js';
import { renderReading, renderWindows, renderPollutants, renderPlan, renderImpact, renderPlaceChoices } from './render.js';

const $ = (id) => document.getElementById(id);
const KEY_STORE = 'saafhawa.aiKey';
const MODEL_STORE = 'saafhawa.aiModel';
const PROVIDER_STORE = 'saafhawa.aiProvider';
const DEFAULT_PROVIDER = 'groq';
const airCache = createTtlCache(10 * 60 * 1000);
const state = { air: null, band: null, windows: [], placeLabel: '', plan: null, language: 'English', speaking: false };

/* ---------- storage (session only; wrapped because storage can be blocked) ---------- */
const store = {
  get: (k) => { try { return sessionStorage.getItem(k) ?? ''; } catch { return ''; } },
  set: (k, v) => { try { sessionStorage.setItem(k, v); } catch { /* storage unavailable */ } },
  remove: (k) => { try { sessionStorage.removeItem(k); } catch { /* storage unavailable */ } },
};

/* ---------- small UI helpers ---------- */
function setStatus(message, kind = 'info') {
  const el = $('status');
  el.textContent = message;
  el.className = `status ${kind}`;
}

function setBusy(button, busy, idleText, busyText) {
  button.disabled = busy;
  button.textContent = busy ? busyText : idleText;
}

function reveal(id) {
  $(id).hidden = false;
}

function errorMessage(err) {
  return err instanceof ApiError ? err.message : 'Something went wrong. Please try again.';
}

function currentProvider() {
  const id = store.get(PROVIDER_STORE);
  return Object.hasOwn(PROVIDERS, id) ? id : DEFAULT_PROVIDER;
}

/* ---------- air data ---------- */
async function loadAir(latitude, longitude, placeLabel) {
  const key = `${latitude.toFixed(2)},${longitude.toFixed(2)}`;
  let data = airCache.get(key);
  if (!data) {
    data = await fetchAirQuality(latitude, longitude);
    airCache.set(key, data);
  }
  const band = categorize(data.aqi);
  if (!band) throw new ApiError('Received an unreadable air-quality value.', { kind: 'nodata' });

  Object.assign(state, {
    air: data,
    band,
    placeLabel,
    plan: null,
    windows: bestWindows(data.hourly.times, data.hourly.aqi, data.time),
  });

  document.body.dataset.band = band.id;
  renderReading($('reading'), { aqi: data.aqi, band, placeLabel, time: data.time });
  renderWindows($('windows'), state.windows, data.time);
  renderPollutants($('pollutants'), data.pollutants);
  reveal('air-section');
  reveal('profile-section');
  $('plan-section').hidden = true;
  $('air-heading').focus();
  setStatus(`Showing air quality for ${placeLabel}.`);
}

async function showPlace(place, all) {
  const label = [place.name, place.admin1, place.country].filter(Boolean).join(', ');
  await loadAir(place.latitude, place.longitude, label);
  renderPlaceChoices($('place-choices'), all.filter((p) => p !== place), (picked) => {
    runSafely(() => showPlace(picked, all));
  });
}

async function runSafely(task) {
  try {
    await task();
  } catch (err) {
    setStatus(errorMessage(err), 'error');
  }
}

async function onCitySubmit(event) {
  event.preventDefault();
  const city = sanitizeCity($('city-input').value);
  if (!city) {
    setStatus('Enter a city name between 2 and 80 characters.', 'error');
    return;
  }
  const button = $('city-submit');
  setBusy(button, true, 'Check air quality', 'Checking…');
  setStatus(`Looking up ${city}…`);
  await runSafely(async () => {
    const places = await geocode(city);
    await showPlace(places[0], places);
  });
  setBusy(button, false, 'Check air quality', 'Checking…');
}

function onLocate() {
  if (!('geolocation' in navigator)) {
    setStatus('Location is not available in this browser. Type your city instead.', 'error');
    return;
  }
  setStatus('Finding your location…');
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      renderPlaceChoices($('place-choices'), [], () => {});
      runSafely(() => loadAir(pos.coords.latitude, pos.coords.longitude, 'Your location'));
    },
    (err) => setStatus(err.code === 1 ? 'Location permission was denied. Type your city instead.' : 'Could not get your location. Type your city instead.', 'error'),
    { timeout: 10000, maximumAge: 600000 },
  );
}

/* ---------- plan ---------- */
async function onProfileSubmit(event) {
  event.preventDefault();
  if (!state.air) {
    setStatus('Check the air quality for your city first.', 'error');
    return;
  }
  const profile = normalizeProfile(Object.fromEntries(new FormData($('profile-form'))));
  const button = $('plan-submit');
  setBusy(button, true, 'Build my plan', 'Building…');
  setStatus('Building your plan…');

  const input = { band: state.band, aqi: state.air.aqi, profile, windows: state.windows };
  let plan = null;
  let source = { kind: 'offline', notice: '' };
  const apiKey = store.get(KEY_STORE);

  if (apiKey) {
    try {
      const provider = PROVIDERS[currentProvider()];
      const custom = store.get(MODEL_STORE);
      const prompt = buildPrompt({ ...input, placeLabel: state.placeLabel, pollutants: state.air.pollutants });
      const { text, model } = await provider.generate({ prompt, apiKey, models: custom ? [custom, ...provider.models] : provider.models });
      plan = normalizePlan(extractJSON(text));
      if (plan) source = { kind: 'ai', model, provider: provider.label };
      else source.notice = 'The AI reply could not be used, so this plan uses the built-in guidance.';
    } catch (err) {
      source.notice = `${errorMessage(err)} Showing built-in guidance instead.`;
    }
  }
  if (!plan) plan = buildOfflinePlan(input);

  state.plan = plan;
  state.language = source.kind === 'ai' ? profile.language : 'English';
  renderPlan($('plan'), plan, source, state.language === 'Hindi' ? 'hi' : 'en');
  renderImpact($('impact'), profile);
  reveal('plan-section');
  $('plan-heading').focus();
  setStatus('Your plan is ready.');
  setBusy(button, false, 'Build my plan', 'Building…');
}

function onSpeak() {
  if (!('speechSynthesis' in window) || !state.plan) return;
  if (state.speaking) {
    speechSynthesis.cancel();
    return;
  }
  const { summary, routine, indoor, alternatives } = state.plan;
  const text = [summary, ...routine.map((r) => `${r.when}. ${r.action}`), ...indoor.map((i) => i.tip), ...alternatives.map((a) => `${a.swap} ${a.impact}`)].join(' ');
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = state.language === 'Hindi' ? 'hi-IN' : 'en-IN';
  const done = () => { state.speaking = false; $('speak-btn').textContent = 'Read plan aloud'; };
  utterance.onend = done;
  utterance.onerror = done;
  state.speaking = true;
  $('speak-btn').textContent = 'Stop reading';
  speechSynthesis.speak(utterance);
}

/* ---------- settings dialog ---------- */
function initSettings() {
  const dialog = $('settings');
  $('settings-btn').addEventListener('click', () => {
    $('provider-input').value = currentProvider();
    $('key-input').value = store.get(KEY_STORE);
    $('model-input').value = store.get(MODEL_STORE);
    dialog.showModal();
  });
  $('key-clear').addEventListener('click', () => {
    store.remove(KEY_STORE);
    store.remove(MODEL_STORE);
    store.remove(PROVIDER_STORE);
    $('key-input').value = '';
    $('model-input').value = '';
    setStatus('Key removed from this browser tab.');
  });
  dialog.addEventListener('close', () => {
    if (dialog.returnValue !== 'save') return;
    const key = $('key-input').value.trim();
    store.set(PROVIDER_STORE, $('provider-input').value);
    const model = $('model-input').value.trim();
    if (key) store.set(KEY_STORE, key); else store.remove(KEY_STORE);
    if (/^[\w.-]{3,60}$/.test(model)) store.set(MODEL_STORE, model); else store.remove(MODEL_STORE);
    setStatus(key ? 'Key saved for this browser tab only.' : 'No key set. Plans will use the built-in guidance.');
  });
}

/* ---------- accessibility controls ---------- */
function initAccessibility() {
  let step = 0;
  const apply = () => { document.documentElement.style.fontSize = `${100 + step * 12}%`; };
  $('font-inc').addEventListener('click', () => { step = Math.min(step + 1, 4); apply(); });
  $('font-dec').addEventListener('click', () => { step = Math.max(step - 1, -1); apply(); });
  $('contrast-toggle').addEventListener('click', (e) => {
    const on = document.body.classList.toggle('hc');
    e.currentTarget.setAttribute('aria-pressed', String(on));
  });
  if (!('speechSynthesis' in window)) $('speak-btn').hidden = true;
}

function init() {
  $('city-form').addEventListener('submit', onCitySubmit);
  $('geo-btn').addEventListener('click', onLocate);
  $('profile-form').addEventListener('submit', onProfileSubmit);
  $('speak-btn').addEventListener('click', onSpeak);
  initSettings();
  initAccessibility();
}

document.addEventListener('DOMContentLoaded', init);
