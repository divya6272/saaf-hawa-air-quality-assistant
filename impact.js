/**
 * impact.js — transparent, approximate commute emissions so users can see the direct
 * effect of their choices. Factors are rounded, indicative figures (kg CO₂ per
 * passenger-km); real values vary by vehicle, fuel, occupancy and grid mix.
 */

export const COMMUTE_MODES = Object.freeze({
  car: { label: 'Car', kgCO2PerKm: 0.17 },
  two_wheeler: { label: 'Motorbike / scooter', kgCO2PerKm: 0.07 },
  bus: { label: 'Bus', kgCO2PerKm: 0.09 },
  metro: { label: 'Metro / train', kgCO2PerKm: 0.04 },
  cycle_walk: { label: 'Cycle / walk', kgCO2PerKm: 0 },
});

export const WORKING_DAYS_PER_MONTH = 22;
const round1 = (n) => Math.round(n * 10) / 10;

export function isCommuteMode(mode) {
  return typeof mode === 'string' && Object.hasOwn(COMMUTE_MODES, mode);
}

/** Estimated monthly CO₂ (kg) for a round trip each working day; null for invalid input. */
export function monthlyCommuteCO2({ mode, km, daysPerMonth = WORKING_DAYS_PER_MONTH }) {
  if (!isCommuteMode(mode) || !Number.isFinite(km) || km < 0 || km > 200) return null;
  return round1(COMMUTE_MODES[mode].kgCO2PerKm * km * 2 * daysPerMonth);
}

/** Monthly CO₂ (kg) saved by switching `from` -> `to` (negative if it would be worse). */
export function switchSavings({ from, to, km, daysPerMonth = WORKING_DAYS_PER_MONTH }) {
  const before = monthlyCommuteCO2({ mode: from, km, daysPerMonth });
  const after = monthlyCommuteCO2({ mode: to, km, daysPerMonth });
  return before === null || after === null ? null : round1(before - after);
}

/** One row per mode, for the comparison table. */
export function commuteTable(km, daysPerMonth = WORKING_DAYS_PER_MONTH) {
  return Object.entries(COMMUTE_MODES).map(([mode, { label }]) => ({
    mode,
    label,
    kgPerMonth: monthlyCommuteCO2({ mode, km, daysPerMonth }),
  }));
}
