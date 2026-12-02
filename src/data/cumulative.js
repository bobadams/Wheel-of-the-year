/**
 * Cumulative mode — a ring read as a running total since the start of the
 * location's own rain season, rather than as a value per day.
 *
 * Rainfall is the series where the day's own number is rarely the question:
 * nobody needs to know that Nov 14 averages 0.11", they want to know how much
 * has fallen so far this rain year and whether that is ahead of or behind
 * normal. Cumulative mode answers both at once, because the normals ring and
 * the actuals overlay accumulate from the same origin — the gap between the
 * dashed line and the ring's edge *is* the seasonal surplus or deficit.
 *
 * ── Where the rain year starts
 *
 * At the driest point of the year, snapped to the first of the nearest month.
 *
 *   · The trough is where cutting the year costs least. Accumulating from the
 *     dead of the dry season puts a location's whole wet season inside one
 *     ring, so no rain a resident counts as "this season" lands in the previous
 *     one. Cutting at the *onset* instead — the classic cumulative-anomaly
 *     pivot, where the rate first crosses the annual mean — moves Oakland's
 *     start to Nov 7 and files October's 0.85" under last season, which is not
 *     how anyone there counts it.
 *   · It is a property of the data rather than a convention, so a monsoon, a
 *     Mediterranean winter-wet and a uniform maritime year all get a sensible
 *     origin, in either hemisphere, with no table of water-year dates.
 *
 * It deliberately does NOT come from the derived seasons (src/data/seasons.js),
 * even though those name a wet season where there is one. A season boundary is
 * drawn where the rain has already arrived — Oakland's cool wet season opens
 * Nov 23, two and a half inches into its year — and a place whose seasons came
 * out thermal has no rain boundary to offer at all. The accumulation needs an
 * origin that exists everywhere and loses nothing.
 *
 * The window is 31 days: the driest *month*, not the driest single day, which
 * would chase noise in the normals. Snapping to a month boundary is cosmetic,
 * but every water year in actual use starts on the 1st — "since Aug 1" reads as
 * a season where "since Jul 22" reads as an arbitrary offset.
 *
 * Nothing here is persisted or cached: a cumulative series is derived from
 * normals and actuals the app already holds, costs a couple of thousand
 * operations, and could only go stale if stored.
 */

import { currentData, actuals, todayDOY, ringState } from '../state.js';
import { N, MONTH_START, doyLabel } from './calendar.js';

// Rings that offer the mode. Only a flux can be accumulated: a running total of
// temperature or daylight is meaningless, and snow *depth* is a state rather
// than a rate — it is already the accumulation.
export const CUMULATIVE_RINGS = new Set(['rain']);

const SEASON_WINDOW = 31;

/** The month boundary nearest `doy`, measured the short way round the year. */
function snapToMonth(doy) {
  let best = MONTH_START[0], bestDist = Infinity;
  for (const m of MONTH_START) {
    const diff = Math.abs(m - doy);
    const dist = Math.min(diff, N - diff);
    if (dist < bestDist) { bestDist = dist; best = m; }
  }
  return best;
}

/**
 * The DOY the local rain year begins: the centre of the driest 31-day stretch,
 * snapped to the first of the nearest month. See the note at the top of the
 * file for why the trough rather than the onset.
 */
export function seasonStart(daily) {
  const half = Math.floor(SEASON_WINDOW / 2);
  let best = Infinity, bestD = 0;
  for (let d = 0; d < N; d++) {
    let sum = 0;
    for (let k = -half; k <= half; k++) {
      const v = daily[(d + k + N) % N];
      sum += Number.isFinite(v) ? v : 0;
    }
    if (sum < best - 1e-9) { best = sum; bestD = d; }
  }
  return snapToMonth(bestD);
}

/** The last day of the season that begins on `start`. */
export const seasonEnd = start => (start + N - 1) % N;

/**
 * A 365-point running total of `daily`, accumulated forward from `start` and
 * stored back in DOY order so the drawing code can index it like any other ring
 * series. `out[start]` is the first day's rain; `out[seasonEnd(start)]` is the
 * whole year's.
 */
export function cumulativeSeries(daily, start) {
  const out = new Array(N).fill(0);
  let run = 0;
  for (let i = 0; i < N; i++) {
    const d = (start + i) % N;
    const v = daily[d];
    run += Number.isFinite(v) ? v : 0;
    out[d] = Math.round(run * 1000) / 1000;
  }
  return out;
}

/**
 * Accumulate the actuals overlay the same way, from the season start up to
 * `endDOY` (today).
 *
 * The result is in *walk* order — season start → today, wrapping past the end
 * of the array — not DOY order, because that is the order the arc has to be
 * drawn in. It is also why `drawActualsLine` has to be told not to re-sort it.
 *
 * Driving this off the `{ doy, value }` display entries rather than the
 * date-keyed store is safe: that window holds at most one observation per day
 * of the year and covers the trailing year, so walking forward from the season
 * start visits exactly this season's days, in date order.
 */
export function cumulativeEntries(entries, start, endDOY) {
  if (!entries?.length) return null;
  const byDoy = new Map();
  for (const e of entries) if (Number.isFinite(e.value)) byDoy.set(e.doy, e.value);

  const out = [];
  let run = 0, began = false;
  for (let i = 0; i < N; i++) {
    const d = (start + i) % N;
    const v = byDoy.get(d);
    if (Number.isFinite(v)) { run += v; began = true; }
    // Nothing is drawn before the season's first observation: a store reaching
    // only partway back would otherwise open with a flat zero run that never
    // happened.
    if (began) out.push({ doy: d, value: Math.round(run * 1000) / 1000 });
    if (d === endDOY) break;
  }
  return out.length ? out : null;
}

// Rebuilt only when its inputs change — the tooltip asks for it on every
// mousemove, and the poster asks for it once per ring per sheet.
let cache = null;

/**
 * The cumulative bundle for one ring, or null when the ring is not in the mode
 * (or has no data yet). Everything that draws rainfall goes through this, so
 * the ring, the overlay, the extreme marker, the legend, the tooltip and the
 * chart cannot disagree about where the year starts.
 *
 * @returns {?{ start: number, startLabel: string, normals: number[], total: number,
 *   entries: ?Array<{doy: number, value: number}>, byDoy: Map<number, number>,
 *   latest: ?number, hi: number }}
 */
export function cumulativeFor(id) {
  if (!ringState[id]?.cumulative) return null;
  const daily = currentData[id];
  if (!Array.isArray(daily) || daily.length !== N || !daily.some(v => Number.isFinite(v))) return null;

  const raw = actuals?.[id] ?? null;
  if (cache && cache.id === id && cache.daily === daily && cache.raw === raw && cache.today === todayDOY) {
    return cache.val;
  }

  const start   = seasonStart(daily);
  const normals = cumulativeSeries(daily, start);
  const total   = normals[seasonEnd(start)];
  const entries = cumulativeEntries(raw, start, todayDOY);
  const latest  = entries ? entries[entries.length - 1].value : null;

  const val = {
    start,
    startLabel: doyLabel(start),
    normals,
    total,
    entries,
    byDoy: new Map((entries ?? []).map(e => [e.doy, e.value])),
    latest,
    // A year running wetter than normal still has to fit inside the ring, so
    // the ceiling is whichever of the two totals is larger.
    hi: Math.max(total, latest ?? 0) || 1,
  };
  cache = { id, daily, raw, today: todayDOY, val };
  return val;
}
