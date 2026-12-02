import { RING_DEFS } from './data/ringDefs.js';
import { PRESETS } from './data/presets.js';
import { gaussianSmooth } from './utils/smooth.js';
import { computeSeasons } from './data/seasons.js';
import { hasSeries } from './data/locationCache.js';

// Ring display order (innermost → outermost)
export const ringOrder = ['temp', 'rain', 'daylight', 'evi', 'wind', 'dewpoint', 'pm25', 'visibility', 'snow', 'cloud', 'seasons'];

// The untouched state of one ring. Exported because src/data/prefs.js diffs
// against it: only the fields a user actually changed are persisted, so a later
// build's new default color (or visibility) still reaches everyone who never
// overrode it.
export function defaultRingState(r) {
  return { visible: r.defaultVisible !== false, color: r.color, thickness: 1.0, opacity: 1.0, smooth: true, normMode: r.defaultNormMode, collapsed: true, cumulative: false };
}

// Per-ring UI state
export const ringState = {};
RING_DEFS.forEach(r => { ringState[r.id] = defaultRingState(r); });

// Global display toggles
export const DISPLAY_DEFAULTS = { moon: true, axis: true, ticks: true, actuals: true, actualsSmooth: false, windBarbs: false, ringGap: 0.010, holidays: true, holidayChristian: true, holidayJewish: true, holidayWicca: true, holidayIslamic: true };
export const displayState = { ...DISPLAY_DEFAULTS };

function precomputeSmoothed(data) {
  const out = {};
  ['temp', 'rain', 'daylight', 'evi', 'wind', 'dewpoint', 'pm25', 'visibility', 'snow', 'cloud'].forEach(id => {
    if (Array.isArray(data[id])) out[id] = gaussianSmooth(data[id]);
  });
  return out;
}

// Currently displayed climate data
export let currentData = PRESETS[0].data;
export let activePreset = 'Oakland';
export let smoothedData = precomputeSmoothed(PRESETS[0].data);

// This location's climatological seasons, derived from the normals above (see
// src/data/seasons.js). Recomputed alongside smoothedData on every data change
// rather than cached: it costs a few milliseconds, and deriving it in one place
// makes it impossible for the band to disagree with the rings it came from —
// each stage of a load simply sharpens it as more series arrive.
export let seasons = computeSeasons(PRESETS[0].data);

export function setCurrentData(data) {
  currentData = data;
  smoothedData = precomputeSmoothed(data);
  seasons = computeSeasons(data);
}
export function mergeCurrentData(patch) {
  currentData = { ...currentData, ...patch };
  smoothedData = precomputeSmoothed(currentData);
  seasons = computeSeasons(currentData);
}
export function setActivePreset(name) { activePreset = name; }

/**
 * Has this ring anything to draw at this location?
 *
 * Deliberately separate from `ringState[id].visible`. That field is the user's
 * choice and is persisted, so recording an absent measurement there would read
 * back as "the user switched this off" and keep the ring off at the next
 * location, which may well have it. Emptiness belongs to the place, not to the
 * person, so it is asked fresh each draw.
 */
export function ringHasData(id) {
  const r = RING_DEFS.find(d => d.id === id);
  // The seasons band carries no series of its own — what it has to draw is the
  // seasons, and a place with no annual cycle legitimately has none.
  if (r?.categorical) return seasons.seasons.length > 0;
  return hasSeries(currentData[id]);
}

// Actuals overlay (past ~11 months of real observations)
export let actuals = null;
export let todayDOY = null;

export function setActuals(a) { actuals = a; }
export function setTodayDOY(d) { todayDOY = d; }

// Canvas dimensions (set during init, updated on resize)
// svgExport: true while exportSVG() is running — draw code uses this to skip
//   Unicode-glyph paths and always emit drawn SVG paths instead.
// print:     true while the poster is being composed. Some annotation earns its
//   space only at wall size — full month names, the whole set of centre figures
//   — and this is what tells the draw code it is drawing for paper rather than
//   for a 7-inch square on a screen.
export const canvas = { el: null, ctx: null, W: 0, H: 0, CX: 0, CY: 0, svgExport: false, print: false };
