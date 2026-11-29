/**
 * utils.js — small, pure helpers shared across modules.
 * No DOM access, so everything here is unit-testable in Node.
 */

/** Collapses whitespace and trims text to `max` characters (adds an ellipsis when cut). */
export function clampText(value, max = 280) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/**
 * Validates and cleans a city name typed by the user. Keeps letters (any script),
 * combining marks, digits, spaces and , . ' - only. Returns '' when unusable.
 * This also limits what can reach the AI prompt (prompt-injection hygiene).
 */
export function sanitizeCity(input) {
  if (typeof input !== 'string') return '';
  const cleaned = input
    .replace(/[^\p{L}\p{M}\p{N}\s,.'-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length >= 2 && cleaned.length <= 80 ? cleaned : '';
}

/**
 * Pulls the first JSON value out of a model reply, tolerating ```json fences and
 * stray prose around it. Returns `fallback` if nothing parses.
 */
export function extractJSON(raw, fallback = null) {
  if (typeof raw !== 'string') return fallback;
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : raw).trim();
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.search(/[[{]/);
    if (start === -1) return fallback;
    const close = candidate[start] === '{' ? '}' : ']';
    const end = candidate.lastIndexOf(close);
    if (end <= start) return fallback;
    try {
      return JSON.parse(candidate.slice(start, end + 1));
    } catch {
      return fallback;
    }
  }
}

/** Tiny in-memory cache with a time-to-live. `now` is injectable for tests. */
export function createTtlCache(ttlMs, now = () => Date.now()) {
  const store = new Map();
  return {
    get(key) {
      const entry = store.get(key);
      if (!entry) return undefined;
      if (now() - entry.at > ttlMs) {
        store.delete(key);
        return undefined;
      }
      return entry.value;
    },
    set(key, value) {
      store.set(key, { value, at: now() });
    },
    clear() {
      store.clear();
    },
  };
}
