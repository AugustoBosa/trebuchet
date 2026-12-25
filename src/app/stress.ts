// What every part carries, by color: at the instant shown, at its worst over the shot, or cocked and still. The same
// values feed the 2D drawing, the 3D view and the N / V / M charts of one bar.
import { css, drawChart, type ChartSpec } from '../charts';
import { tr } from '../i18n';
import { br } from '../labels';
import { anchor } from '../physics/bending';
import type { Mechanism } from '../physics/model';
import { cocked, type LoadSample, type Result } from '../physics/solver';
import type { Mechanism3 } from '../physics3d/model3';
import type { Result3 } from '../physics3d/solver3';
import { stressOf, type Mode, type Specs } from '../structure';

export type StressMode = '' | 'now' | 'max' | 'cocked';
// a stretch of the shot with the same parts: one, or one more for each break
export interface Stage { m: Mechanism; r: Result; t0: number; spec: Specs; m3?: Mechanism3; r3?: Result3 }
export const stageAt = (stages: Stage[], t: number) => stages.reduce((a, s) => (s.t0 <= t + 1e-9 ? s : a), stages[0]);

const poses = new WeakMap<Mechanism, ReturnType<typeof cocked> | null>();
export function cockedOf(m: Mechanism) {
  if (!poses.has(m)) poses.set(m, cocked(m) ?? null);
  return poses.get(m) ?? undefined;
}
// the load samples a choice looks at; none after release: the parts are no longer checked
function samples(st: Stage, first: Stage, t: number, what: StressMode): LoadSample[] {
  const all = st.r.loads ?? [];
  if (what === 'cocked') return [cockedOf(first.m)?.S ?? []].flat();
  if (what !== 'now') return all;
  const dt = all.length > 1 ? all[1].t - all[0].t : 1, k = Math.round((t - st.t0) / dt);
  return all[k] ? [all[k]] : [];
}
const memo = new WeakMap<Stage, Map<string, Map<string, number[]>>>(); // the two that do not change with time
export function stressMap(stages: Stage[], t: number, what: StressMode, by: Mode): Map<string, number[]> | undefined {
  if (!what || !stages.length) return undefined;
  const st = stageAt(stages, t), key = what + by, S = () => stressOf(what === 'cocked' ? stages[0].m : st.m, samples(st, stages[0], t, what), what === 'cocked' ? stages[0].spec : st.spec, by);
  if (what === 'now') return S();
  if (!memo.has(st)) memo.set(st, new Map());
  const had = memo.get(st)!;
  if (!had.has(key)) {
    const map = S(), k = stages.indexOf(st);
    // after a break, a part's highest stress may be from before it
    if (what === 'max' && k > 0) stressMap(stages, stages[k - 1].t0, what, by)!.forEach((u, id) => map.set(id, map.get(id)?.length === u.length ? map.get(id)!.map((x, i) => Math.max(x, u[i])) : map.get(id) ?? u));
    had.set(key, map);
  }
  return had.get(key);
}

// N, V and M along bar b: now (or cocked), and the most and least each section sees over the whole shot
export function drawForces(els: HTMLCanvasElement[], stages: Stage[], t: number, what: StressMode, b: number) {
  if (!els[0]?.clientWidth) return; // in a closed panel
  const st = stages[0], q = st.r.loads?.flatMap((S) => S.rods[b] ?? []) ?? [];
  if (!q.length) return;
  const last = q.length - 1, k = Math.min(last, Math.round(t / ((st.r.loads![1]?.t ?? 1) - st.r.loads![0].t || 1)));
  const now = what === 'cocked' ? cockedOf(st.m)?.S.rods[b] ?? q[0] : q[k], x = Array.from(now.x, (v) => v - now.x[0]);
  const arm = (st.m.joints[st.m.axle] as { a: number }).a === b, s0 = { q: st.r.loads![0].q, v: st.r.loads![0].q };
  const ax = arm ? (anchor(st.m, s0, st.m.joints[st.m.axle], b)?.[0] ?? 0) - now.x[0] : undefined;
  const list: [('N' | 'V' | 'M'), string, string][] = [['N', tr('Força normal N (+ tração)', 'Axial force N (+ tension)'), 'kN'], ['V', tr('Força cortante V', 'Shear force V'), 'kN'], ['M', tr('Momento fletor M', 'Bending moment M'), 'kN·m']];
  list.forEach(([f, title, unit], i) => {
    const env = (pick: (...v: number[]) => number) => x.map((_, j) => q.reduce((m, S) => pick(m, S[f][j]), q[0][f][j]) / 1000);
    const spec: ChartSpec = { title, unit, t: x, xUnit: 'm', ...(ax === undefined ? {} : { marker: ax, markerLabel: tr('eixo', 'axle') }), series: [
      { label: tr('máximo', 'highest'), color: css('--series-2'), values: env(Math.max) }, { label: tr('mínimo', 'lowest'), color: css('--series-3'), values: env(Math.min) },
      { label: what === 'cocked' ? tr('armada', 'cocked') : `t = ${br(q === undefined ? 0 : st.r.loads![k].t, 2)} s`, color: css('--series-1'), values: Array.from(now[f], (v) => v / 1000) }] };
    drawChart(els[i], spec);
  });
}
