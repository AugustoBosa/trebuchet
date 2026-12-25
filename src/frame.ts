// The frame under the axle: two A-frames with their ties, side braces and base. It stands still, so it takes no part in
// the motion: changing it changes the drawing, the checks and the parts list, never the range.
import type { PartSpec } from './materials';

export type P3 = [number, number, number];
export type Role = 'leg' | 'tie' | 'brace' | 'sill' | 'cross';
export interface Member { role: Role; a: P3; b: P3 }
export const SPREAD = 0.5, GAP = 0.5; // of the axle's height: each foot's distance from the axle's foot; between the two A-frames
export const spreadOf = (s: PartSpec | undefined) => s?.spread ?? SPREAD;
export const gapOf = (s: PartSpec | undefined) => s?.gap ?? GAP;

// ends: where the axle rests on each A-frame. full: with ties, braces and base (else only the legs).
export function frameMembers(ends: [P3, P3], s: PartSpec | undefined, full = true): Member[] {
  const out: Member[] = [], k = spreadOf(s), off = new Set(s?.off ?? []);
  const mix = (a: P3, b: P3, t: number): P3 => [0, 1, 2].map((i) => a[i] + t * (b[i] - a[i])) as P3;
  if (Math.min(ends[0][1], ends[1][1]) < 0.02) return out; // an axle on the ground needs no legs
  const outer = (i: number) => ends[i][2] + (off.has('brace') ? 0 : (ends[i][2] >= ends[1 - i][2] ? 0.22 : -0.22) * ends[i][1]);
  ends.forEach((top, i) => {
    const feet = [-1, 1].map((d): P3 => [top[0] + d * k * top[1], 0, top[2]]);
    for (const f of feet) out.push({ role: 'leg', a: f, b: top });
    if (!full) return;
    if (!off.has('tie')) out.push({ role: 'tie', a: mix(feet[0], top, 0.45), b: mix(feet[1], top, 0.45) });
    if (!off.has('brace')) for (const f of feet) out.push({ role: 'brace', a: [f[0], 0, outer(i)], b: mix(f, top, 0.45) });
    if (!off.has('base')) out.push({ role: 'sill', a: feet[0], b: feet[1] });
  });
  if (full && !off.has('base')) for (const d of [-1, 1]) out.push({ role: 'cross', a: [ends[0][0] + d * k * ends[0][1], 0, outer(0)], b: [ends[1][0] + d * k * ends[1][1], 0, outer(1)] });
  return out;
}
// the two ends of an axle of height h, centered on the machine
export const axleEnds = (x: number, h: number, s: PartSpec | undefined): [P3, P3] => [[x, h, (-gapOf(s) * h) / 2], [x, h, (gapOf(s) * h) / 2]];
export const lengthOf = (m: Member) => Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1], m.b[2] - m.a[2]);
