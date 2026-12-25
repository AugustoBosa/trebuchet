// Runs optimizations and sweeps off the UI thread. Cancel = terminate the worker.
import { bestRelease, evaluate, linspace, nelderMead, paramMapper, structU, sweepSpan, withSectionMass, type Env3, type Objective, type OptParams, type OptVar, type Struct } from './optimize';
import { addMats } from './materials';
import { fromUnit, trySketch, type SketchStruct, type SketchVar } from './optimize-sketch';
import type { Kind, Params } from './presets';
import type { Sketch } from './sketch';

export type Request =
  | { type: 'optimize'; kind: Kind; params: OptParams; vars: OptVar[]; armTotal?: number; objective: Objective; maxEvals?: number; env3?: Env3; struct?: Struct }
  | { type: 'sweep'; kind: Kind; params: OptParams; x: keyof Params; y?: keyof Params; objective: Objective; env3?: Env3; whatif?: boolean } // whatif (1D): a second curve with the release angle re-optimized at each point
  | { type: 'sketch'; sk: Sketch; vars: SketchVar[]; u: number[]; objective: Objective; target?: number; struct?: SketchStruct; maxEvals: number } // the free editor's drawing, from the point u
  | { type: 'screen'; kind: Kind; params: OptParams; structs: Struct[] }; // worst utilization of each variant, one quick shot each

export type Reply =
  | { type: 'progress'; evals: number; best?: number; done?: number; total?: number }
  | { type: 'optimized'; params: OptParams; value: number; start: number; evals: number; fs?: number } // fs: worst part's safety factor (with struct)
  | { type: 'swept'; xs: number[]; ys?: number[]; z: number[][] }
  | { type: 'screened'; u: number[] }
  | { type: 'sketched'; u: number[]; value: number; real: number; fs?: number; evals: number }; // value: with the penalty for parts that break

const post = (r: Reply) => postMessage(r);

// mats: the user's own materials, which this thread doesn't have
onmessage = (e: MessageEvent<Request & { mats?: unknown }>) => {
  const q = e.data;
  addMats(q.mats, true);
  if (q.type === 'optimize') {
    const map = paramMapper(q.params, q.vars, q.armTotal);
    const start = evaluate(q.kind, q.params, q.objective, q.env3, q.struct);
    const res = nelderMead((u) => -evaluate(q.kind, map.toParams(u), q.objective, q.env3, q.struct), map.toUnit(q.params), {
      maxEvals: q.maxEvals ?? 60 + 40 * q.vars.length,
      onIter: (_, fx, evals) => post({ type: 'progress', evals, best: -fx }),
    });
    // with a section, the arm's mass follows the found lengths: report it with the rest
    const params = q.struct ? withSectionMass(map.toParams(res.x), q.struct.spec) : map.toParams(res.x);
    post({ type: 'optimized', params, value: -res.fx, start, evals: res.evals, ...(q.struct ? { fs: 1 / structU(q.kind, params, q.struct) } : {}) });
  } else if (q.type === 'sketch') {
    const go = (u: number[]) => trySketch(q.sk, fromUnit(q.vars, u), q.objective, q.target, q.struct);
    const res = nelderMead((u) => -go(u).score, q.u, { maxEvals: q.maxEvals }), u = res.x.map((x) => Math.max(0, Math.min(1, x))), end = go(u);
    post({ type: 'sketched', u, value: end.score, real: end.v, evals: res.evals, ...(q.struct ? { fs: end.fs } : {}) });
  } else if (q.type === 'screen') {
    post({ type: 'screened', u: q.structs.map((st) => structU(q.kind, q.params, st)) });
  } else {
    const xs = linspace(...sweepSpan(q.x, q.params[q.x]), q.y ? 16 : 40);
    if (q.whatif && !q.y) {
      const asIs: number[] = [], best: number[] = [];
      xs.forEach((xv, i) => {
        const p = { ...q.params, [q.x]: xv };
        asIs.push(evaluate(q.kind, p, q.objective, q.env3));
        best.push(bestRelease(q.kind, p, q.objective, q.env3).value);
        post({ type: 'progress', evals: i + 1, done: i + 1, total: xs.length });
      });
      return post({ type: 'swept', xs, z: [asIs, best] });
    }
    const ys = q.y ? linspace(...sweepSpan(q.y, q.params[q.y]), 12) : undefined;
    const z: number[][] = [];
    const rows = ys ?? [undefined];
    rows.forEach((yv, j) => {
      z.push(xs.map((xv) => evaluate(q.kind, { ...q.params, [q.x]: xv, ...(q.y && yv !== undefined ? { [q.y]: yv } : {}) }, q.objective, q.env3)));
      post({ type: 'progress', evals: (j + 1) * xs.length, done: j + 1, total: rows.length });
    });
    post({ type: 'swept', xs, ys, z });
  }
};
