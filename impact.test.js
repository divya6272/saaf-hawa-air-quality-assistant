import test from 'node:test';
import assert from 'node:assert/strict';
import { monthlyCommuteCO2, switchSavings, commuteTable, isCommuteMode } from '../src/impact.js';

test('monthlyCommuteCO2 uses a round trip over 22 working days', () => {
  // 0.17 kg/km * 10 km * 2 * 22 = 74.8
  assert.equal(monthlyCommuteCO2({ mode: 'car', km: 10 }), 74.8);
  assert.equal(monthlyCommuteCO2({ mode: 'cycle_walk', km: 10 }), 0);
});

test('monthlyCommuteCO2 rejects invalid input, including prototype keys', () => {
  assert.equal(monthlyCommuteCO2({ mode: 'rocket', km: 5 }), null);
  assert.equal(monthlyCommuteCO2({ mode: 'constructor', km: 5 }), null);
  assert.equal(monthlyCommuteCO2({ mode: 'car', km: -1 }), null);
  assert.equal(monthlyCommuteCO2({ mode: 'car', km: 500 }), null);
  assert.equal(monthlyCommuteCO2({ mode: 'car', km: NaN }), null);
});

test('switchSavings is positive when moving to a cleaner mode', () => {
  assert.equal(switchSavings({ from: 'car', to: 'metro', km: 10 }), 57.2); // 74.8 - 17.6
  assert.ok(switchSavings({ from: 'metro', to: 'car', km: 10 }) < 0);
  assert.equal(switchSavings({ from: 'car', to: 'nope', km: 10 }), null);
});

test('commuteTable lists every mode and isCommuteMode agrees', () => {
  const rows = commuteTable(10);
  assert.equal(rows.length, 5);
  assert.ok(rows.every((r) => isCommuteMode(r.mode) && typeof r.kgPerMonth === 'number'));
});
