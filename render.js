/**
 * render.js — turns data into DOM. No network or business logic lives here.
 */
import { h, mount } from './dom.js';
import { AQI_BANDS, POLLUTANTS, whoMultiple, formatWindow, dayLabel } from './aqi.js';
import { commuteTable } from './impact.js';

const SCALE_MAX = 400;

export function renderReading(el, { aqi, band, placeLabel, time }) {
  const marker = h('span', { class: 'marker', 'aria-hidden': 'true' });
  marker.style.setProperty('--pos', `${Math.min(aqi, SCALE_MAX) / SCALE_MAX * 100}%`);
  const scale = h(
    'div',
    { class: 'scale', role: 'img', 'aria-label': `US AQI scale from 0 to 400 and above. Current reading ${aqi}: ${band.label}.` },
    AQI_BANDS.map((b) => h('span', { class: `seg seg-${b.id}`, 'aria-hidden': 'true' })),
    marker,
  );
  mount(
    el,
    h('p', { class: 'place' }, placeLabel, time ? ` · updated ${time.replace('T', ' ')}` : ''),
    h('p', { class: 'aqi-line' }, h('span', { class: 'aqi-num' }, String(aqi)), h('span', { class: `chip chip-${band.id}` }, band.label)),
    h('p', { class: 'meaning' }, band.meaning),
    scale,
    h('p', { class: 'scale-note' }, 'US AQI scale. Higher means more polluted.'),
  );
}

export function renderWindows(el, windows, nowIso) {
  if (windows.length === 0) {
    mount(el, h('p', { class: 'muted' }, 'No hourly forecast is available for this location.'));
    return;
  }
  mount(
    el,
    h(
      'ul',
      { class: 'windows' },
      windows.map((w) => h('li', {}, h('strong', {}, `${dayLabel(w.start, nowIso)} ${formatWindow(w)}`), ` — expected AQI about ${w.avg}`)),
    ),
  );
}

function compareText(key, value) {
  const multiple = whoMultiple(key, value);
  if (multiple === null) return '—';
  return multiple <= 1 ? 'Within guideline' : `${multiple}× the guideline`;
}

export function renderPollutants(el, pollutants) {
  const rows = POLLUTANTS.filter((p) => pollutants[p.key] !== null && pollutants[p.key] !== undefined).map((p) =>
    h(
      'tr',
      {},
      h('th', { scope: 'row' }, p.label, h('span', { class: 'note' }, p.note)),
      h('td', {}, String(Math.round(pollutants[p.key] * 10) / 10)),
      h('td', {}, p.who === null ? '—' : String(p.who)),
      h('td', {}, compareText(p.key, pollutants[p.key])),
    ),
  );
  if (rows.length === 0) {
    mount(el, h('p', { class: 'muted' }, 'Pollutant details are not available for this location.'));
    return;
  }
  mount(
    el,
    h(
      'div',
      { class: 'table-wrap' },
      h(
        'table',
        {},
        h('caption', {}, 'Pollutant levels right now, in µg/m³, compared with WHO 24-hour guidelines'),
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Pollutant'), h('th', { scope: 'col' }, 'Now'), h('th', { scope: 'col' }, 'WHO guideline'), h('th', { scope: 'col' }, 'Compared with guideline'))),
        h('tbody', {}, rows),
      ),
    ),
  );
}

export function renderPlan(el, plan, source, languageCode) {
  const t = (tag, cls, text) => h(tag, { class: cls, lang: languageCode }, text);
  const sourceText = source.kind === 'ai'
    ? `Personalised with ${source.provider} (${source.model}). Check anything important before acting on it.`
    : 'Built from the app’s own guidance. Add a Gemini key in Settings for a fully personalised plan.';

  mount(
    el,
    h('p', { class: `source source-${source.kind}` }, sourceText),
    source.notice ? h('p', { class: 'notice', role: 'status' }, source.notice) : null,
    t('p', 'plan-summary', plan.summary),
    h('h3', {}, 'Your day'),
    h('ol', { class: 'routine' }, plan.routine.map((r) => h('li', {}, t('strong', '', r.when), t('p', '', r.action), r.why ? t('p', 'why', r.why) : null))),
    h('h3', {}, 'Cleaner air at home'),
    h(
      'ul',
      { class: 'tips' },
      plan.indoor.map((i) => h('li', {}, t('p', 'tip', i.tip), i.cost ? h('span', { class: 'cost' }, `Cost: ${i.cost}`) : null, i.why ? t('p', 'why', i.why) : null)),
    ),
    h('h3', {}, 'Sustainable swaps and what they change'),
    h(
      'ul',
      { class: 'swaps' },
      plan.alternatives.map((a) => h('li', {}, t('p', 'tip', a.swap), a.why ? t('p', 'why', a.why) : null, a.impact ? h('p', { class: 'impact', lang: languageCode }, h('strong', {}, 'What it changes: '), a.impact) : null)),
    ),
  );
}

export function renderImpact(el, profile) {
  if (!profile.commute || profile.km <= 0) {
    mount(el, h('p', { class: 'muted' }, 'Add your commute mode and one-way distance above to see how travel choices change emissions.'));
    return;
  }
  const rows = commuteTable(profile.km);
  const max = Math.max(...rows.map((r) => r.kgPerMonth), 1);
  mount(
    el,
    h('p', {}, 'Cleaner travel does two things: it cuts climate-warming CO₂, and because less fuel is burned it also lowers the exhaust particles and nitrogen dioxide on your street.'),
    h(
      'div',
      { class: 'table-wrap' },
      h(
        'table',
        { class: 'impact-table' },
        h('caption', {}, `Estimated CO₂ per month for a ${profile.km} km one-way commute, 22 working days (approximate emission factors)`),
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Mode'), h('th', { scope: 'col' }, 'kg CO₂ per month'), h('th', { scope: 'col' }, 'Compared'))),
        h(
          'tbody',
          {},
          rows.map((r) => {
            const bar = h('span', { class: 'bar' });
            bar.style.setProperty('--w', `${(r.kgPerMonth / max) * 100}%`);
            return h(
              'tr',
              { class: r.mode === profile.commute ? 'current' : null },
              h('th', { scope: 'row' }, r.label, r.mode === profile.commute ? h('span', { class: 'note' }, 'Your commute') : null),
              h('td', {}, String(r.kgPerMonth)),
              h('td', {}, bar),
            );
          }),
        ),
      ),
    ),
  );
}

/** "Did you mean" buttons for other matching places. */
export function renderPlaceChoices(el, places, onPick) {
  if (places.length === 0) {
    mount(el);
    return;
  }
  mount(
    el,
    h('span', { class: 'choices-label' }, 'Not the right place?'),
    places.map((p) => h('button', { type: 'button', class: 'link-btn', onclick: () => onPick(p) }, [p.name, p.admin1, p.country].filter(Boolean).join(', '))),
  );
}
