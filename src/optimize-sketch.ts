// The free editor's optimizer: which measures of a drawing can vary, how to write them back, and the score of one try.
// Planar engine only (ponytail: a drawing with depth is scored by its side view; simulate3 here if that ever matters).
import { tr } from './i18n';
import { MARGIN, FAST_DT, planarScore, type Objective, type OptParams } from './optimize';
import { bodyName } from './labels';
import { sketchParts, sketchSpecs, type Input } from './parts';
import type { Vec } from './physics/model';
import { simulate } from './physics/solver';
import { compile, type SBody, type SJoint, type Sketch } from './sketch';
import { assess, type Mode } from './structure';

export interface SketchVar { id: string; label: string; unit: string; value: number; lo: number; hi: number }
export interface SketchStruct { mode: Mode; fsMin: number }
type Rope = Extract<SJoint, { kind: 'rope' }>;

const dist = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const points = (o: SBody | SJoint): Vec[] => (o.kind === 'rod' ? [o.a, o.b] : o.kind === 'disk' ? [o.c] : o.kind === 'rope' ? [o.pa, o.pb] : [o.at]);
const all = (sk: Sketch) => [...new Set([...sk.bodies, ...sk.joints].flatMap(points))];
const move = (list: Vec[], dx: number, dy: number) => list.forEach((p) => ((p[0] += dx), (p[1] += dy)));
const together = (sk: Sketch, p: Vec) => all(sk).filter((q) => dist(p, q) < 1e-6);

// the point a bar's end is measured from: a pin along the bar, else its other end
function measured(sk: Sketch, i: number, end: 'a' | 'b'): Vec {
  const b = sk.bodies[i] as Extract<SBody, { kind: 'rod' }>;
  const pin = sk.joints.find((j) => j.kind === 'pin' && (j.a === i || j.b === i) && dist(j.at, b.a) > 0.02 && dist(j.at, b.b) > 0.02) as { at: Vec } | undefined;
  return pin?.at ?? (end === 'a' ? b.b : b.a);
}
const stone = (sk: Sketch) => sk.bodies.findIndex((b) => b.kind === 'disk' && b.role === 'projectile');
const slings = (sk: Sketch) => { const s = stone(sk); return sk.joints.flatMap((j, i) => (j.kind === 'rope' && (j.a === s || j.b === s) ? [i] : [])); };
const axle = (sk: Sketch) => sk.joints.find((j) => j.kind === 'pin' && j.b === 'ground' && j.at[1] > 0.02) as { at: Vec } | undefined;
const grounded = (sk: Sketch) => sk.joints.some((j) => j.kind === 'floor' || j.kind === 'foot' || j.kind === 'spike'); // stands on the ground: can't be lifted as a whole

type Num = Extract<Input, { kind: 'number' }>;
// the numbers with a unit on the parts' cards (coefficients are conditions, not choices), the first of each name
const cards = (sk: Sketch) => {
  const out = new Map<string, { label: string; input: Num }>();
  for (const p of sketchParts({ sk })) for (const r of p.rows)
    if (r.input?.kind === 'number' && r.input.unit && r.input.value > 0 && !out.has(`${p.id}|${r.label}`)) out.set(`${p.id}|${r.label}`, { label: `${p.title}: ${r.label}`, input: r.input });
  return out;
};

export function sketchVars(sk: Sketch): SketchVar[] {
  const v = (id: string, label: string, unit: string, value: number, lo = 0.5 * value, hi = 1.5 * value) => ({ id, label, unit, value, lo, hi });
  const ax = axle(sk);
  return [
    v('release', tr('Ângulo de soltura', 'Release angle'), '°', sk.releaseDeg, Math.max(-20, sk.releaseDeg - 30), Math.min(110, sk.releaseDeg + 30)),
    ...slings(sk).map((i, n) => v(`rope:${i}`, n ? tr('Funda {n}: comprimento', 'Sling {n}: length', { n: n + 1 }) : tr('Funda: comprimento', 'Sling: length'), 'm', dist((sk.joints[i] as Rope).pa, (sk.joints[i] as Rope).pb))),
    ...(ax && !grounded(sk) ? [v('height', tr('Altura do eixo', 'Axle height'), 'm', ax.at[1])] : []),
    ...sk.bodies.flatMap((b, i) => (b.kind !== 'rod' ? [] : (['a', 'b'] as const).map((e) => {
      const from = measured(sk, i, e), pinned = from !== b.a && from !== b.b;
      return v(`end:${i}:${e}`, pinned ? tr('{peca}: do pino à ponta {p}', '{peca}: from the pin to end {p}', { peca: bodyName(b.name), p: e.toUpperCase() }) : tr('{peca}: comprimento, movendo a ponta {p}', '{peca}: length, moving end {p}', { peca: bodyName(b.name), p: e.toUpperCase() }), 'm', dist(from, b[e]));
    }))),
    ...[...cards(sk)].map(([k, c]) => v(`card:${k}`, c.label, c.input.unit!, c.input.value)),
  ].filter((x) => x.hi > x.lo);
}

// The drawing with those measures: bars keep their direction, whatever sits on a moved end goes along, and the sling
// keeps its length (the stone slides along the ground to where it reaches).
export function withVars(sk0: Sketch, values: Record<string, number>): Sketch {
  const sk = structuredClone(sk0), s = stone(sk);
  const ropes = slings(sk).map((i) => ({ j: sk.joints[i] as Rope, L: values[`rope:${i}`] ?? dist((sk.joints[i] as Rope).pa, (sk.joints[i] as Rope).pb) }));
  const ax = axle(sk);
  if (values.height !== undefined && ax) {
    const held = s < 0 ? [] : together(sk, (sk.bodies[s] as { c: Vec }).c);
    move(all(sk).filter((p) => !held.includes(p)), 0, values.height - ax.at[1]);
  }
  for (const [id, L] of Object.entries(values)) {
    const [kind, i, e] = id.split(':');
    if (kind !== 'end') continue;
    const end = (sk.bodies[+i] as Extract<SBody, { kind: 'rod' }>)[e as 'a' | 'b'], from = measured(sk, +i, e as 'a' | 'b'), k = L / dist(from, end) - 1;
    move(together(sk, end), (end[0] - from[0]) * k, (end[1] - from[1]) * k);
  }
  for (const [id, x] of Object.entries(values)) if (id.startsWith('card:')) cards(sk).get(id.slice(5))?.input.set(x);
  if (values.release !== undefined) sk.releaseDeg = values.release;
  if (ropes.length) {
    const { j, L } = ropes[0], [c, tip] = j.a === s ? [j.pa, j.pb] : [j.pb, j.pa], dy = c[1] - tip[1];
    if (L <= Math.abs(dy)) throw new Error('sling');
    move(together(sk, c), tip[0] + (c[0] >= tip[0] ? 1 : -1) * Math.sqrt(L * L - dy * dy) - c[0], 0);
  }
  return sk;
}

const lowest = (sk: Sketch) => Math.min(...sk.bodies.flatMap((b) => (b.kind === 'rod' ? [b.a[1], b.b[1]] : [b.c[1] - b.r])));

// one shot of the drawing with those values: its score (0 = impossible) and its weakest part's safety factor
export function trySketch(sk0: Sketch, values: Record<string, number>, objective: Objective, target?: number, st?: SketchStruct): { v: number; score: number; fs?: number } {
  try {
    const sk = withVars(sk0, values);
    if (lowest(sk) < Math.min(0, lowest(sk0)) - 0.02) return { v: 0, score: 0 }; // dug into the ground
    const m = compile(sk), r = simulate(m, { afterRelease: 0, frameEvery: 1e9, dt: FAST_DT, tMax: 4, ...(st ? { loadEvery: 1 } : {}) });
    if (r.error || !r.release) return { v: 0, score: 0 };
    const v = planarScore(r, m, objective, { target } as OptParams);
    if (!st) return { v, score: v };
    const u = Math.max(0, ...(assess(m, r, sketchSpecs(sk), st.mode)?.checks ?? []).map((c) => c.u)), over = u * st.fsMin * MARGIN;
    return { v, score: over <= 1 ? v : over === Infinity ? 0 : v * over ** -8, fs: 1 / u };
  } catch {
    return { v: 0, score: 0 };
  }
}

export const toUnit = (vars: SketchVar[], values: Record<string, number>) => vars.map((x) => (values[x.id] - x.lo) / (x.hi - x.lo));
export const fromUnit = (vars: SketchVar[], u: number[]) => Object.fromEntries(vars.map((x, i) => [x.id, x.lo + Math.max(0, Math.min(1, u[i])) * (x.hi - x.lo)]));
