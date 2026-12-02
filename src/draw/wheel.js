import { RING_DEFS } from '../data/ringDefs.js';
import { canvas, ringOrder, ringState, displayState, currentData, smoothedData, actuals, seasons } from '../state.js';
import { computeRingLayouts } from './layout.js';
import { computeNormBounds } from './normalize.js';
import { drawRing } from './ring.js';
import { drawSeasonBand, drawSeasonLabels } from './seasons.js';
import { drawMoon, drawTicks, drawAxes, drawCenter } from './decorations.js';
import { drawHolidays } from './holidays.js';
import { drawMinMaxMarkers } from './labels.js';
import { drawWindBarbs } from './windBarbs.js';
import { drawActualsLine, drawTodayDot } from './actuals.js';
import { INK } from './theme.js';
import { cumulativeFor } from '../data/cumulative.js';

const ACTUALS_RINGS = ['temp', 'rain', 'evi', 'wind', 'pm25', 'visibility', 'snow', 'cloud', 'dewpoint'];

/**
 * Paint the whole wheel into whatever `canvas` currently points at.
 *
 * Everything is placed relative to `canvas.W`, `CX` and `CY`, so the same
 * sequence draws the 660 px screen wheel and the three-foot printed one; the
 * poster simply points those fields at a region of a much larger page before
 * calling in. Order matters — the annotation registers are drawn last so their
 * halos sit on top of the ring fills they cross.
 */
export function paintWheel(opts = {}) {
  const layouts = computeRingLayouts();
  const normBounds = computeNormBounds(currentData);

  // The seasons band paints its bodies with the rings and its names with the
  // annotation, so the slot it landed in is kept for that second pass.
  let seasonSlot = null;

  ringOrder.forEach(id => {
    const s = ringState[id];
    if (!s.visible || !layouts[id]) return;
    const r = RING_DEFS.find(r => r.id === id);
    const { innerFrac, thickFrac } = layouts[id];
    // A categorical ring has no per-day value to normalize, so it paints itself.
    if (r.categorical) {
      seasonSlot = [innerFrac * canvas.W, thickFrac * canvas.W, s.opacity];
      drawSeasonBand(seasons.seasons, ...seasonSlot);
      return;
    }
    // In cumulative mode the ring is a running total since the season start, so
    // it stands in for both the display series and the raw one `blankZero`
    // tests — the blank then falls on the days before the season's first rain
    // rather than on every dry day of the year.
    const cum = cumulativeFor(id);
    const ringData = cum ? cum.normals
      : s.smooth && smoothedData[id] ? smoothedData[id] : currentData[id];
    const { lo, hi } = normBounds[id];
    drawRing(ringData, lo, hi, innerFrac * canvas.W, thickFrac * canvas.W, s.color, s.opacity, r.blankZero, cum ? cum.normals : currentData[id]);
  });

  if (actuals && displayState.actuals) {
    ACTUALS_RINGS.forEach(id => {
      const r = RING_DEFS.find(r => r.id === id);
      if (!r || !actuals[id] || !layouts[id]) return;
      // Cumulative actuals run season start → today and are handed over in that
      // order; the gap between this line and the ring's edge is the season's
      // surplus or deficit against normal.
      const cum = cumulativeFor(id);
      const entries = cum ? cum.entries : actuals[id];
      if (entries?.length) drawActualsLine(r, entries, layouts[id], normBounds, { ordered: !!cum });
    });
    drawTodayDot(layouts, normBounds);
  }

  // The solstice cross goes down before the annotation, not after it: it is a
  // structural line rather than a mark to be read, and drawn last it ruled
  // straight through month names and extreme labels alike. Underneath, every
  // halo above it breaks it cleanly.
  if (displayState.axis)      drawAxes();
  if (seasonSlot)             drawSeasonLabels(seasons.seasons, ...seasonSlot);
  drawMinMaxMarkers(layouts, normBounds);
  if (displayState.windBarbs) drawWindBarbs(layouts);
  if (displayState.ticks)     drawTicks();
  if (displayState.moon)      drawMoon();
  if (displayState.holidays)  drawHolidays();
  drawCenter(opts.center);
}

/** Fill the current target with the paper color. */
export function paintPaper(w, h) {
  const { ctx } = canvas;
  ctx.save();
  ctx.fillStyle = INK.paper;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}
