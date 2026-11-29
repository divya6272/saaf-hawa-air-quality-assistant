import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeProfile, buildOfflinePlan } from '../src/advice.js';
import { categorize } from '../src/aqi.js';

const windows = [{ start: '2026-11-29T14:00', hours: 2, avg: 120 }];

test('normalizeProfile defaults and clamps untrusted form values', () => {
  const p = normalizeProfile({ children: 'on', commute: 'hoverboard', km: '9999', cooking: 'coal', language: 'Klingon' });
  assert.equal(p.children, true);
  assert.equal(p.commute, '');
  assert.equal(p.km, 200);
  assert.equal(p.cooking, '');
  assert.equal(p.language, 'English');
  assert.equal(normalizeProfile().km, 0);
});

test('offline plan has the expected shape and sizes', () => {
  const plan = buildOfflinePlan({ band: categorize(180), aqi: 180, profile: normalizeProfile({ children: true }), windows });
  assert.equal(plan.routine.length, 3);
  assert.ok(plan.indoor.length >= 4 && plan.indoor.length <= 6);
  assert.ok(plan.alternatives.length >= 2 && plan.alternatives.length <= 5);
  assert.match(plan.summary, /AQI 180/);
  assert.match(plan.summary, /extra care/);
});

test('severe air triggers mask, clean-room and work-from-home advice', () => {
  const profile = normalizeProfile({ respiratory: true });
  const plan = buildOfflinePlan({ band: categorize(320), aqi: 320, profile, windows });
  const text = JSON.stringify(plan);
  assert.match(text, /N95/);
  assert.match(text, /clean room/);
  assert.match(text, /work from home/);
  assert.match(text, /14:00–16:00/);
});

test('good air gives relaxed advice without alarm', () => {
  const plan = buildOfflinePlan({ band: categorize(30), aqi: 30, profile: normalizeProfile(), windows: [] });
  assert.match(plan.routine[0].action, /walk or outdoor exercise/);
  assert.doesNotMatch(JSON.stringify(plan), /N95/);
});

test('commute swap quotes the computed monthly saving', () => {
  const profile = normalizeProfile({ commute: 'car', km: 10 });
  const plan = buildOfflinePlan({ band: categorize(150), aqi: 150, profile, windows });
  assert.match(plan.alternatives[0].impact, /57\.2 kg CO₂/);
});

test('biomass cooking gets a cleaner-fuel swap; purifier owners are not told to build a box', () => {
  const profile = normalizeProfile({ cooking: 'biomass', hasPurifier: true });
  const plan = buildOfflinePlan({ band: categorize(160), aqi: 160, profile, windows });
  assert.match(JSON.stringify(plan.alternatives), /LPG or an induction/);
  assert.doesNotMatch(JSON.stringify(plan.indoor), /Corsi-Rosenthal/);
});
