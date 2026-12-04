// Orbit geometry for round dials and rings (pure, no DOM): the Vandaag day clock
// (SPEC-PLANETARIUM §6a), the Focus ring and the brand mark.
// Angles are degrees clockwise from 12 o'clock; SVG y grows downwards.
// Import with a relative path in tests (vitest has no "@/" alias).

/** Default dial: 06:00 → 24:00 on a 300° open ring that starts at 210° (about 7 o'clock). */
export const DAY_DIAL = { from: 360, to: 1440, start: 210, sweep: 300 } as const;

export type DialRange = { from?: number; to?: number; start?: number; sweep?: number };
export type Centre = number | readonly [number, number];

/** Minutes since 00:00 → angle in degrees on the dial (no clamping; see clampMin). */
export function ang(min: number, range: DialRange = {}): number {
  const from = range.from ?? DAY_DIAL.from;
  const to = range.to ?? DAY_DIAL.to;
  const start = range.start ?? DAY_DIAL.start;
  const sweep = range.sweep ?? DAY_DIAL.sweep;
  return start + ((min - from) / (to - from)) * sweep;
}

/** Clamp minutes into the dial range (06:00–24:00 by default). */
export function clampMin(min: number, range: DialRange = {}): number {
  const from = range.from ?? DAY_DIAL.from;
  const to = range.to ?? DAY_DIAL.to;
  return Math.min(to, Math.max(from, min));
}

/** Point at angle `deg` and radius `r` around centre `c` (a number = same x and y). */
export function pt(c: Centre, deg: number, r: number): [number, number] {
  const [cx, cy] = typeof c === "number" ? [c, c] : c;
  const t = (deg * Math.PI) / 180;
  return [cx + r * Math.sin(t), cy - r * Math.cos(t)];
}

/**
 * SVG path data for a clockwise arc from angle d1 to d2 (d2 > d1, span < 360) at radius r.
 * Coordinates are rounded to 2 decimals, as in the prototype.
 */
export function arc(c: Centre, r: number, d1: number, d2: number): string {
  const p1 = pt(c, d1, r);
  const p2 = pt(c, d2, r);
  const large = d2 - d1 > 180 ? 1 : 0;
  return `M ${p1[0].toFixed(2)} ${p1[1].toFixed(2)} A ${r} ${r} 0 ${large} 1 ${p2[0].toFixed(2)} ${p2[1].toFixed(2)}`;
}

/**
 * Arc for a time block [startMin, endMin] with an inset at both ends (degrees), so round caps
 * of adjacent blocks keep a visible gap. Returns null when nothing is left after the inset
 * (draw a dot at `midAngle` instead) or when the block lies outside the range.
 */
export function blockArc(c: Centre, r: number, startMin: number, endMin: number, inset: number, range: DialRange = {}): string | null {
  const s = clampMin(startMin, range);
  const e = clampMin(endMin, range);
  if (e <= s) return null;
  const d1 = ang(s, range) + inset;
  const d2 = ang(e, range) - inset;
  if (d2 - d1 <= 0.5) return null;
  return arc(c, r, d1, d2);
}

/** Angle halfway between two times (for a block too short to draw as an arc). */
export function midAngle(startMin: number, endMin: number, range: DialRange = {}): number {
  return ang((clampMin(startMin, range) + clampMin(endMin, range)) / 2, range);
}
