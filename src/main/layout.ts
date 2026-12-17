// Pure geometry: how the character grid maps onto displays. No Electron imports, so it is testable.
export interface Disp { id: number; x: number; y: number; w: number; h: number; scale: number }
export interface Slice { c0: number; c1: number; r0: number; r1: number }
export interface WindowPlan { display: Disp; slice: Slice; phaseX: number; phaseY: number }
export interface CanvasPlan { cols: number; rows: number; cellW: number; cellH: number; windows: WindowPlan[] }

/** Letter cells have a 2:3 aspect ratio at every display density. */
export const CELL_ASPECT = 2 / 3;

/**
 * Extra cells sent beyond each window's edge. The fractional drift and the bloom blur read a little past
 * the window; without this a black gap or a darkened edge shows at every window border.
 */
export const MARGIN = 6;

/**
 * mode 'continuous': one grid over the union of all displays, cut into one slice per display, so
 * the picture flows across gaps as if the displays were one window. 'independent': one grid per
 * display. 'primary': one grid, main display only.
 */
export function plan(displays: Disp[], primaryId: number, mode: 'continuous' | 'independent' | 'primary', detailRows: number): { canvases: CanvasPlan[]; blank: Disp[] } {
  const primary = displays.find((d) => d.id === primaryId) ?? displays[0];
  const build = (group: Disp[], refH: number): CanvasPlan => {
    const x0 = Math.min(...group.map((d) => d.x)), y0 = Math.min(...group.map((d) => d.y));
    const x1 = Math.max(...group.map((d) => d.x + d.w)), y1 = Math.max(...group.map((d) => d.y + d.h));
    const cellH = refH / detailRows, cellW = cellH * CELL_ASPECT;
    const cols = Math.ceil((x1 - x0) / cellW), rows = Math.ceil((y1 - y0) / cellH);
    return {
      cols, rows, cellW, cellH,
      windows: group.map((d) => {
        const ox = d.x - x0, oy = d.y - y0;
        const c0 = Math.floor(ox / cellW), r0 = Math.floor(oy / cellH);
        const c1 = Math.min(cols, Math.ceil((ox + d.w) / cellW)), r1 = Math.min(rows, Math.ceil((oy + d.h) / cellH));
        const m0 = Math.max(0, c0 - MARGIN), m1 = Math.min(cols, c1 + MARGIN), q0 = Math.max(0, r0 - MARGIN), q1 = Math.min(rows, r1 + MARGIN);
        return { display: d, slice: { c0: m0, c1: m1, r0: q0, r1: q1 }, phaseX: ox - m0 * cellW, phaseY: oy - q0 * cellH };
      }),
    };
  };
  if (mode === 'primary') return { canvases: [build([primary], primary.h)], blank: displays.filter((d) => d !== primary) };
  if (mode === 'independent') return { canvases: displays.map((d) => build([d], d.h)), blank: [] };
  return { canvases: [build(displays, primary.h)], blank: [] };
}
