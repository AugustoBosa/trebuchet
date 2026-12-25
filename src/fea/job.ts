// What the finite elements get from the shot: the bar's real section, the hole of its pin, and the forces of the instant
// at which that bar is worst off.
import { barMat } from '../materials';
import type { Mechanism } from '../physics/model';
import type { LoadSample } from '../physics/solver';
import { barOf, loadFactor, partOf, stressOf, strength, type Mode, type Specs } from '../structure';
import { holeFits } from './mesh';
import { isotropic, slicesOf, woodLike, type FeaJob } from './solve';

export interface Setup { job: FeaJob; t: number; beam: number; sideways: boolean; tight?: number } // beam: FS of the ordinary check at that instant; tight: radius of a hole left out, it doesn't fit

export function feaJob(m: Mechanism, loads: LoadSample[], b: number, spec: Specs, mode: Mode): Setup | undefined {
  const bar = barOf(m, b, partOf(m, spec)(`b:${b}`));
  if (!bar) return undefined;
  let u = -1, S: LoadSample | undefined;
  for (const x of loads) {
    const v = Math.max(...(stressOf(m, [x], spec, mode).get(`b:${b}`) ?? [-1]));
    if (v > u) (u = v), (S = x);
  }
  const q = S?.rods[b];
  if (!S || !q) return undefined;
  // the axle's hole, else that of any other pin with a size
  const pins = m.joints.flatMap((j, i) => (j.kind === 'pin' && (j.a === b || j.b === b) && (i === m.axle || j.friction?.radius) ? [{ i, p: j.a === b ? j.pa : j.pb, r: j.friction?.radius ?? 0.05 }] : [])).sort((x, y) => +(y.i === m.axle) - +(x.i === m.axle));
  const hole = pins.filter((h) => Math.abs(h.p[1]) < 1e-6).map((h) => ({ x: h.p[0], r: h.r })).find((h) => holeFits({ L: bar.L, sec: bar.eff, hole: h }));
  const zero = q.x.map(() => 0), { mat } = bar;
  const comp = strength(mat, 'comp', mode);
  return {
    t: S.t, beam: 1 / u, sideways: !!q.Ml?.some((v, k) => v > 0.05 * Math.abs(q.M[k]) && v > 1),
    ...(pins.length && !hole ? { tight: pins[0].r } : {}),
    job: {
      bar: { L: bar.L, sec: bar.eff, ...(hole ? { hole } : {}) },
      mat: mat.metal ? isotropic(mat.E) : woodLike(mat.E),
      // across the grain: the tables give none, so a quarter of f_c0 in compression (as in NBR 7190) and a tenth in tension
      lim: mat.metal ? { metal: strength(mat, 'bend', mode) } : { X: strength(mat, 'bend', mode), Yt: 0.1 * comp, Yc: comp / 4, S: strength(mat, 'shear', mode) },
      ...slicesOf(bar.hanger ? { ...q, V: zero, M: zero } : q, loadFactor(mode), hole?.x),
    },
  };
}
