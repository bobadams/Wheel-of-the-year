import { RING_START, RING_END } from '../data/ringDefs.js';
import { ringOrder, ringState, displayState, ringHasData } from '../state.js';

/**
 * Inner radius and thickness for every ring that will actually be drawn.
 *
 * A ring earns a slot only if the user has it switched on *and* this location
 * has data for it. The space is then divided between the survivors, so a ring
 * with nothing to draw costs nothing.
 *
 * It used to be laid out on `visible` alone, while drawRing() quietly returned
 * on empty data: the band was reserved, nothing was painted in it, and every
 * other ring was made thinner to make room for the blank. Switching Humidity on
 * for a location ERA5 has no dew point for therefore made the wheel worse with
 * no visible cause — the ring you asked for never appeared, and the ones you
 * already had shrank.
 */
export function computeRingLayouts() {
  const drawn = new Set(ringOrder.filter(id => ringState[id].visible && ringHasData(id)));
  if (drawn.size === 0) return {};
  const gap = displayState.ringGap;
  const totalSpace = RING_END - RING_START - gap * (drawn.size - 1);
  const baseThick = totalSpace / drawn.size;
  // Position from outside in so the outermost ring always ends at RING_END;
  // reducing a ring's thickness expands the center hole instead of leaving a gap at the edge.
  let cursor = RING_END;
  const layouts = {};
  [...ringOrder].reverse().forEach(id => {
    if (!drawn.has(id)) return;
    const thick = baseThick * ringState[id].thickness;
    layouts[id] = { innerFrac: cursor - thick, thickFrac: thick };
    cursor -= thick + gap;
  });
  return layouts;
}
