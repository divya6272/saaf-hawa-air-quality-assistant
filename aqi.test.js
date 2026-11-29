import test from 'node:test';
import assert from 'node:assert/strict';
import { categorize, whoMultiple, floorToHour, bestWindows, formatWindow, dayLabel } from '../src/aqi.js';

test('categorize maps boundaries to the right band', () => {
  assert.equal(categorize(0).id, 'good');
  assert.equal(categorize(50).id, 'good');
  assert.equal(categorize(51).id, 'moderate');
  assert.equal(categorize(150).id, 'usg');
  assert.equal(categorize(151).id, 'unhealthy');
  assert.equal(categorize(250).id, 'very-unhealthy');
  assert.equal(categorize(999).id, 'hazardous');
});

test('categorize rejects invalid readings', () => {
  assert.equal(categorize(-1), null);
  assert.equal(categorize(NaN), null);
  assert.equal(categorize('80'), null);
});

test('whoMultiple compares against WHO 24h guidelines', () => {
  assert.equal(whoMultiple('pm2_5', 150), 10);
  assert.equal(whoMultiple('pm10', 90), 2);
  assert.equal(whoMultiple('o3', 80), null);
  assert.equal(whoMultiple('unknown', 5), null);
  assert.equal(whoMultiple('pm2_5', null), null);
});

test('floorToHour truncates minutes', () => {
  assert.equal(floorToHour('2026-11-29T14:15'), '2026-11-29T14:00');
  assert.equal(floorToHour(undefined), '');
});

const times = Array.from({ length: 12 }, (_, i) => `2026-11-29T${String(i + 8).padStart(2, '0')}:00`);

test('bestWindows picks the cleanest non-overlapping windows in time order', () => {
  //                 08   09   10   11  12  13  14   15   16   17   18   19
  const values =    [300, 280, 250, 90, 80, 85, 220, 240, 100, 95, 260, 300];
  const out = bestWindows(times, values, '2026-11-29T08:30', { count: 2 });
  assert.equal(out.length, 2);
  assert.equal(out[0].start, '2026-11-29T12:00'); // 80+85 -> 82.5, the lowest 2-hour average
  assert.equal(out[0].avg, 83);
  assert.equal(out[1].start, '2026-11-29T16:00'); // 100+95
  assert.ok(out[0].start < out[1].start);
});

test('bestWindows ignores the past, null hours and bad input', () => {
  const values = [10, 10, 10, 90, 80, 85, 220, 240, 100, 95, 260, 300];
  const out = bestWindows(times, values, '2026-11-29T11:10', { count: 1 });
  assert.equal(out[0].start, '2026-11-29T12:00');
  assert.deepEqual(bestWindows(times, [1, 2], 'x'), []);
  assert.deepEqual(bestWindows(times, values, '2027-01-01T00:00'), []);
  const withNulls = values.map(() => null);
  assert.deepEqual(bestWindows(times, withNulls, '2026-11-29T08:00'), []);
});

test('formatWindow and dayLabel produce readable text', () => {
  assert.equal(formatWindow({ start: '2026-11-29T14:00', hours: 2 }), '14:00–16:00');
  assert.equal(formatWindow({ start: '2026-11-29T23:00', hours: 2 }), '23:00–01:00');
  assert.equal(formatWindow({ start: 'bad', hours: 2 }), '');
  assert.equal(dayLabel('2026-11-29T14:00', '2026-11-29T09:00'), 'Today');
  assert.equal(dayLabel('2026-11-30T02:00', '2026-11-29T09:00'), 'Tomorrow');
});
