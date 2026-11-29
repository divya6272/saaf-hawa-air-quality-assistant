import test from 'node:test';
import assert from 'node:assert/strict';
import { clampText, sanitizeCity, extractJSON, createTtlCache } from '../src/utils.js';

test('clampText collapses whitespace and truncates with ellipsis', () => {
  assert.equal(clampText('  a   b \n c '), 'a b c');
  const out = clampText('x'.repeat(50), 10);
  assert.equal(out.length, 10);
  assert.ok(out.endsWith('…'));
  assert.equal(clampText(42), '');
});

test('sanitizeCity keeps real city names, including non-Latin scripts', () => {
  assert.equal(sanitizeCity('  New   Delhi '), 'New Delhi');
  assert.equal(sanitizeCity("Cote d'Ivoire, Abidjan"), "Cote d'Ivoire, Abidjan");
  assert.equal(sanitizeCity('भोपाल'), 'भोपाल');
});

test('sanitizeCity strips markup and rejects unusable input', () => {
  assert.equal(sanitizeCity('<script>alert(1)</script>'), 'scriptalert1script');
  assert.equal(sanitizeCity('a'), '');
  assert.equal(sanitizeCity('x'.repeat(81)), '');
  assert.equal(sanitizeCity(null), '');
});

test('extractJSON handles fences, surrounding prose and garbage', () => {
  assert.deepEqual(extractJSON('{"a":1}'), { a: 1 });
  assert.deepEqual(extractJSON('Here:\n```json\n{"a":2}\n```'), { a: 2 });
  assert.deepEqual(extractJSON('Sure! {"a":3} done'), { a: 3 });
  assert.equal(extractJSON('nope', 'fb'), 'fb');
  assert.equal(extractJSON(undefined, null), null);
});

test('createTtlCache expires entries after the ttl', () => {
  let t = 0;
  const cache = createTtlCache(1000, () => t);
  cache.set('k', 'v');
  assert.equal(cache.get('k'), 'v');
  t = 1001;
  assert.equal(cache.get('k'), undefined);
  cache.set('k2', 1);
  cache.clear();
  assert.equal(cache.get('k2'), undefined);
});
