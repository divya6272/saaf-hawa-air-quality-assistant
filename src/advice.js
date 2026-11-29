/**
 * advice.js — rule-based plan used when no AI key is set (or the AI call fails),
 * so the app is always useful. Output has the same shape as the AI plan.
 */
import { formatWindow } from './aqi.js';
import { isCommuteMode, switchSavings } from './impact.js';

const COOKING = new Set(['lpg', 'electric', 'biomass']);
const LANGUAGES = new Set(['English', 'Hindi']);

/** Coerces raw form values into a safe, fully-defaulted profile. */
export function normalizeProfile(raw = {}) {
  const km = Number(raw.km);
  return {
    children: Boolean(raw.children),
    elderly: Boolean(raw.elderly),
    respiratory: Boolean(raw.respiratory),
    hasPurifier: Boolean(raw.hasPurifier),
    commute: isCommuteMode(raw.commute) ? raw.commute : '',
    km: Number.isFinite(km) && km > 0 ? Math.min(km, 200) : 0,
    cooking: COOKING.has(raw.cooking) ? raw.cooking : '',
    language: LANGUAGES.has(raw.language) ? raw.language : 'English',
  };
}

function commuteAlternative(profile) {
  const { commute, km } = profile;
  const kmText = km > 0 ? `${km} km` : '';
  const saved = (from, to) => (km > 0 ? switchSavings({ from, to, km }) : null);

  if (commute === 'car') {
    const s = saved('car', 'metro');
    return {
      swap: 'Swap some car trips for the metro, a bus or a shared ride.',
      why: 'Fewer vehicles on the road means less exhaust, a major source of fine particles and nitrogen dioxide in cities.',
      impact: s > 0
        ? `Going by metro instead of car on a ${kmText} one-way commute saves about ${s} kg CO₂ a month (approximate).`
        : 'Every car trip you skip removes its exhaust from your street.',
    };
  }
  if (commute === 'two_wheeler') {
    const s = saved('two_wheeler', 'metro');
    return {
      swap: 'Use the metro or a bus for longer trips and keep the bike for short hops.',
      why: 'Shared transport moves more people for each litre of fuel burned.',
      impact: s > 0
        ? `On a ${kmText} one-way commute, metro instead of a motorbike saves about ${s} kg CO₂ a month (approximate).`
        : 'Fewer engine-starts on short trips cuts the exhaust in your neighbourhood.',
    };
  }
  if (commute === 'bus' || commute === 'metro') {
    const s = saved('car', commute);
    return {
      swap: 'Keep using public transport; it is already one of the cleanest ways to travel.',
      why: 'Shared vehicles cut the exhaust produced per person.',
      impact: s > 0
        ? `Compared with driving a ${kmText} one-way commute, you avoid about ${s} kg CO₂ a month (approximate).`
        : 'Each day on public transport is a car trip that does not add to local smog.',
    };
  }
  if (commute === 'cycle_walk') {
    return {
      swap: 'Keep walking or cycling, but choose quieter streets away from heavy traffic.',
      why: 'Pollution drops noticeably a few streets away from busy roads.',
      impact: 'Your commute adds no exhaust to the air, and a quieter route lowers what you breathe in.',
    };
  }
  return null;
}

/**
 * @param {{band:{label:string,meaning:string,severity:number}, aqi:number,
 *          profile:ReturnType<typeof normalizeProfile>, windows?:{start:string,hours:number}[]}} input
 */
export function buildOfflinePlan({ band, aqi, profile, windows = [] }) {
  const sev = band.severity;
  const sensitive = profile.children || profile.elderly || profile.respiratory;
  const clean = windows[0] ? formatWindow(windows[0]) : null;

  const summary = `${band.label} air (AQI ${aqi}). ${band.meaning}${
    sensitive && sev >= 1 ? ' Take extra care for the children, older adults or people with breathing problems at home.' : ''
  }`;

  const morning = sev >= 3
    ? { action: 'Skip outdoor workouts and playground time; go out only when needed, wearing a well-fitted N95/FFP2 mask.', why: 'PM2.5 particles are small enough to reach deep into the lungs, and a loose cloth mask filters very little of them.' }
    : sev === 2
      ? { action: sensitive ? 'Keep outdoor time short and gentle for children, older adults and anyone with breathing problems.' : 'Carry on as normal, but keep hard exercise short.', why: 'Sensitive groups react at lower pollution levels than healthy adults.' }
      : { action: 'Good time for a walk or outdoor exercise.', why: 'Pollution is low enough that being active outside does more good than harm.' };

  const afternoon = clean
    ? { action: `Plan errands, outdoor exercise and airing the house for ${clean}, the cleanest stretch in the forecast.`, why: 'It is the lowest-pollution window coming up, so your exposure is smallest.' }
    : { action: 'Do outdoor errands around mid-day.', why: 'Winter pollution tends to settle near the ground at night and early morning, and eases as the sun warms the air.' };

  const evening = sev >= 2
    ? { action: 'Close windows before sunset and do not burn wood, leaves, waste or coal.', why: 'Cool evening air traps smoke near the ground, so whatever is burned or let in stays with you.' }
    : { action: 'Normal evening plans are fine; still avoid burning waste or leaves.', why: 'Open burning is a major local source of fine particles.' };

  const indoor = [];
  if (sev >= 2) {
    indoor.push(clean
      ? { tip: `Open windows only during ${clean}; keep them shut the rest of the day.`, why: 'Indoor air follows outdoor air, so airing in the cleanest hours lets in the least pollution.', cost: 'Free' }
      : { tip: 'Keep windows shut early morning and at night; air the house briefly at mid-day.', why: 'Indoor air follows outdoor air, and pollution is usually worst at those hours.', cost: 'Free' });
  }
  indoor.push({ tip: 'Wet-mop floors and damp-dust surfaces instead of dry sweeping.', why: 'Dry sweeping lifts settled dust back into the air you breathe.', cost: 'Free' });
  indoor.push({ tip: 'Run the chimney or exhaust fan whenever you cook.', why: 'Cooking releases fine particles and fumes that stay indoors without ventilation.', cost: 'Free' });
  indoor.push({ tip: 'Skip incense, mosquito coils, candles and coal or wood heaters indoors.', why: 'Each one adds fine particles to indoor air that smog has already affected.', cost: 'Free' });
  if (profile.hasPurifier) {
    indoor.push({ tip: 'Run your purifier in the room where you spend most time, with the door shut, and check the filter is not overdue.', why: 'A clogged filter cleans very little.', cost: 'Free' });
  } else if (sev >= 2) {
    indoor.push({ tip: 'Build a Corsi-Rosenthal box: a box fan with four MERV-13 filters taped into a cube.', why: 'It cleans a room cheaply with hardware-store parts.', cost: 'Low' });
  }
  if (sev >= 3 && sensitive) {
    indoor.push({ tip: 'Make one room the clean room: shut the door, seal gaps with draft strips and keep the purifier or box fan running there.', why: 'A small sealed space is far easier to keep clean than the whole home.', cost: 'Low' });
  }

  const alternatives = [];
  const commute = commuteAlternative(profile);
  if (commute) alternatives.push(commute);
  if (profile.cooking === 'biomass') {
    alternatives.push({ swap: 'Move from wood, dung or coal cooking to LPG or an induction cooktop.', why: 'Burning solid fuel is a leading source of household smoke.', impact: 'Cuts the smoke in your kitchen sharply, and the smoke your neighbours breathe too.' });
  }
  alternatives.push({ swap: 'Segregate waste and never burn leaves or rubbish; ask your local body about composting.', why: 'Open burning releases fine particles and toxic fumes at ground level.', impact: 'One fewer fire improves the air for your whole lane.' });
  alternatives.push({ swap: 'Use layers, blankets or an electric heater instead of burning coal or wood for warmth.', why: 'Winter heating fires add smoke when the air is already trapped close to the ground.', impact: 'Keeps smoke out of your home and out of the neighbourhood.' });
  if (sev >= 3) {
    alternatives.push({ swap: 'If your workplace allows it, work from home on the worst smog days.', why: 'Fewer trips means less exposure for you and less traffic on the road.', impact: 'Every trip skipped lowers both your exposure and the exhaust on your street.' });
  }

  return {
    summary,
    routine: [
      { when: 'Morning', ...morning },
      { when: 'Afternoon', ...afternoon },
      { when: 'Evening', ...evening },
    ],
    indoor: indoor.slice(0, 6),
    alternatives: alternatives.slice(0, 5),
  };
}
