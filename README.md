# Saaf Hawa — Urban Air Quality Assistant

**Hack2Skill PromptWars · Challenge 6: Urban Air Quality Assistant**

Saaf Hawa ("clean air") helps families and communities get through severe winter smog. Enter a city and it shows the live air quality, then builds a plan matched to the household: a low-emission daily routine, indoor air hacks, and sustainable swaps, each with a plain explanation of **what the choice actually changes**.

- **Live demo:** _add your deployed link_
- **Demo video:** _add your unlisted video link_

## How it answers the challenge

| The brief asks for | What Saaf Hawa does |
|---|---|
| Help families navigate severe smog | Live US AQI, pollutant levels vs WHO 2021 guidelines, and the **cleanest 2-hour windows in the next 24 h** for airing the house, errands and exercise |
| Low-emission daily routines | A Morning / Afternoon / Evening routine that changes with the AQI band and the household (children, older adults, breathing conditions) |
| Indoor air quality hacks | 4–6 low-cost tips (wet-mopping, kitchen ventilation, Corsi-Rosenthal box, clean-room set-up) each with the reason it works and a cost tag |
| Sustainable alternatives tailored to location and lifestyle | Swaps based on commute mode, distance and cooking fuel; location comes from the city or device position |
| Explain the direct impact of choices | Every swap has a "What it changes" line, plus a commute table showing estimated monthly CO₂ per mode for the user's own distance |

## How it works

```
city / geolocation ─► Open-Meteo geocoding + air-quality API (no key)
                          │
                          ├─► AQI band, pollutants, cleanest windows   (pure functions)
                          ▼
household profile ─► Gemini (user's own key) ─► validated JSON plan
                          │  no key / API error / unusable reply
                          └─► rule-based plan with the same shape
```

The app is fully useful without an AI key: the built-in rule engine produces a complete plan. Adding a Groq or Gemini key upgrades it to a fully personalised plan, optionally in Hindi.

## GenAI usage

**Services:** Groq (OpenAI-compatible chat completions, `openai/gpt-oss-120b` with fallbacks) or Google Gemini (`generateContent`), chosen in Settings and called directly from the browser with a key the user provides.

1. **Personalised plan** — one structured call turns live AQI data, pollutant levels, cleanest hours and the household profile into a routine, indoor tips and sustainable swaps with impact explanations.
2. **Hindi output** — the same call can answer in Hindi for the many families this problem affects.

Prompt design: facts are passed as a JSON block labelled as data (not instructions); the model may only quote numbers present in that data; the reply must match a fixed schema; no diagnosis or medication advice.

## Evaluation criteria

**Code quality (high impact).** Small ES modules with one job each: `aqi`, `impact`, `advice`, `plan`, `api`, `utils` are pure and DOM-free; `dom`, `render`, `app` handle the UI. No framework or build step. JSDoc on non-obvious functions.

**Problem-statement alignment (high impact).** See the table above; every sentence of the brief maps to a feature.

**Security (medium).**
- Nothing is rendered with `innerHTML`. All text, including AI output, goes through `createElement`/`createTextNode`, so markup in a reply stays inert (tested).
- Strict Content-Security-Policy: scripts only from `'self'`, network only to the three API hosts.
- AI replies are untrusted: parsed, type-checked, length-limited and capped in list size before use.
- The API key stays in `sessionStorage` (cleared when the tab closes), travels in the request header (`Authorization` / `x-goog-api-key`) rather than the URL, and is never logged or committed.
- City input is sanitised (also limits prompt injection); the place name is JSON-escaped inside the prompt; coordinates are rounded to 2 decimals before leaving the browser; no accounts, no backend, no stored personal data.
- Request timeouts and `Object.hasOwn` checks against prototype-key tricks.

**Efficiency (medium).** No dependencies and no bundle; one AI call per plan; air-quality responses cached for 10 minutes; requests time out instead of hanging; the model chain skips retired models without extra user steps.

**Testing (low).** `npm test` runs 41 tests on Node's built-in runner: AQI boundaries, cleanest-window selection, emission maths, profile normalisation, plan validation (including hostile input), prompt construction, and the API layer with a mocked `fetch` (key in header, model fall-through, auth and rate-limit handling). The tests caught a real bug in `formatWindow` during development.

**Accessibility (low).** Skip link, landmarks, real `<label>`s, fieldset/legend; status changes announced via `aria-live`; focus moves to each new result heading; the AQI is never colour-only (number + text label + labelled scale); data tables with captions and header scopes; keyboard-operable native `<dialog>`; text-size and high-contrast controls; read-aloud for the plan; `prefers-reduced-motion` respected; works at 400% zoom.

## Run locally

```bash
npm start      # serves the folder (or just open index.html through any static server)
npm test       # 41 unit tests
```

Open the page, check a city. For AI plans click **Settings** and pick Groq or Gemini and paste a free key ([Groq](https://console.groq.com/keys), [Google AI Studio](https://aistudio.google.com/apikey)).

## Deploy (GitHub Pages)

Repo → **Settings → Pages** → Deploy from branch → `main` / root. Live at `https://<username>.github.io/<repo>/`.

## Honest limits

- Air-quality values are modelled estimates (Open-Meteo / CAMS), not readings from a street-level monitor, and use the US AQI scale, not India's NAQI. Local sensors may differ.
- Commute emissions use rounded, indicative factors; real figures vary by vehicle, load and fuel.
- AI plans can contain mistakes. The app says so, never gives medical advice, and the built-in plan is always available.
- AI model names change; the app tries a list in order per provider and the model can be overridden in Settings.

## Future scope

Ward-level sensor data (CPCB), push alerts when the cleanest window opens, a community mode (shared school/neighbourhood plan), and more languages.

Data: [Open-Meteo.com](https://open-meteo.com/) (CC BY 4.0). MIT licence.
