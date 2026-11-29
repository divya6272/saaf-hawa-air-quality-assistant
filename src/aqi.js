/**
 * aqi.js — AQI categories, pollutant reference data and "best time" windows.
 * Pure functions only. AQI values follow the US AQI scale (what the data source provides).
 */

export const AQI_BANDS = Object.freeze([
  { id: 'good', severity: 0, max: 50, label: 'Good', meaning: 'Air quality is satisfactory and poses little or no risk.' },
  { id: 'moderate', severity: 1, max: 100, label: 'Moderate', meaning: 'Acceptable for most people, but unusually sensitive people may notice effects.' },
  { id: 'usg', severity: 2, max: 150, label: 'Unhealthy for sensitive groups', meaning: 'Children, older adults and people with lung or heart conditions may be affected.' },
  { id: 'unhealthy', severity: 3, max: 200, label: 'Unhealthy', meaning: 'Everyone may begin to feel effects; sensitive groups may feel more serious ones.' },
  { id: 'very-unhealthy', severity: 4, max: 300, label: 'Very unhealthy', meaning: 'Health alert: everyone may experience more serious effects.' },
  { id: 'hazardous', severity: 5, max: Infinity, label: 'Hazardous', meaning: 'Emergency conditions: everyone is likely to be affected.' },
]);

/** Pollutants shown to the user. `who` = WHO 2021 24-hour guideline (µg/m³) where one exists. */
export const POLLUTANTS = Object.freeze([
  { key: 'pm2_5', label: 'PM2.5', who: 15, note: 'Fine particles from traffic, burning and industry; they reach deep into the lungs.' },
  { key: 'pm10', label: 'PM10', who: 45, note: 'Dust and coarser particles from roads, construction and burning.' },
  { key: 'no2', label: 'NO₂', who: 25, note: 'Mostly vehicle exhaust; irritates airways.' },
  { key: 'so2', label: 'SO₂', who: 40, note: 'From burning coal and oil.' },
  { key: 'o3', label: 'Ozone', who: null, note: 'Forms in sunlight from other pollutants; more common in warm weather.' },
  { key: 'co', label: 'CO', who: null, note: 'Colourless gas from incomplete burning.' },
]);

/** Returns the AQI band for a reading, or null for invalid input. */
export function categorize(aqi) {
  if (typeof aqi !== 'number' || !Number.isFinite(aqi) || aqi < 0) return null;
  const rounded = Math.round(aqi);
  return AQI_BANDS.find((band) => rounded <= band.max) ?? null;
}

/** How many times the WHO guideline a pollutant level is (1 dp), or null if not comparable. */
export function whoMultiple(key, value) {
  const pollutant = POLLUTANTS.find((p) => p.key === key);
  if (!pollutant || pollutant.who === null || typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.round((value / pollutant.who) * 10) / 10;
}

/** '2026-11-29T14:15' -> '2026-11-29T14:00' */
export function floorToHour(iso) {
  return typeof iso === 'string' && iso.length >= 13 ? `${iso.slice(0, 13)}:00` : '';
}

/**
 * Finds the cleanest consecutive-hour windows in an hourly AQI forecast.
 * @param {string[]} times  ISO local times ('YYYY-MM-DDTHH:00')
 * @param {(number|null)[]} values  hourly AQI aligned with `times`
 * @param {string} nowIso  current local time; only windows starting at/after this hour are considered
 * @returns {{start:string,hours:number,avg:number}[]} non-overlapping windows, in time order
 */
export function bestWindows(times, values, nowIso, { windowHours = 2, count = 2, horizon = 24 } = {}) {
  if (!Array.isArray(times) || !Array.isArray(values) || times.length !== values.length) return [];
  const from = floorToHour(nowIso);
  const startIdx = times.findIndex((t) => t >= from);
  if (startIdx === -1) return [];
  const end = Math.min(times.length, startIdx + horizon);

  const candidates = [];
  for (let i = startIdx; i + windowHours <= end; i += 1) {
    const slice = values.slice(i, i + windowHours);
    if (slice.some((v) => !Number.isFinite(v))) continue;
    candidates.push({ i, avg: slice.reduce((a, b) => a + b, 0) / windowHours });
  }
  candidates.sort((a, b) => a.avg - b.avg || a.i - b.i);

  const picked = [];
  for (const c of candidates) {
    if (picked.every((p) => Math.abs(p.i - c.i) >= windowHours)) picked.push(c);
    if (picked.length === count) break;
  }
  return picked
    .sort((a, b) => a.i - b.i)
    .map((p) => ({ start: times[p.i], hours: windowHours, avg: Math.round(p.avg) }));
}

const pad = (n) => String(n).padStart(2, '0');

/** {start:'...T14:00', hours:2} -> '14:00–16:00' */
export function formatWindow({ start, hours }) {
  const match = /T(\d{2}):/.exec(String(start));
  if (!match) return '';
  const h = Number(match[1]);
  return `${pad(h)}:00–${pad((h + hours) % 24)}:00`;
}

/** 'Today' or 'Tomorrow' relative to the current local time. */
export function dayLabel(start, nowIso) {
  return String(start).slice(0, 10) === String(nowIso).slice(0, 10) ? 'Today' : 'Tomorrow';
}
