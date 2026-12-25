// Break and go on: when a part passes its strength the machine is rebuilt without it, from that very instant, and the
// shot continues. A bar splits in two at the crack (mass, momentum and energy kept), a rope or pin lets go. Pieces fall
// on the ground. Only until release: what breaks after the stone has left changes nothing about it.
import { assess, checker, type Check, type Mode, type Specs } from '../structure';
import { anchor } from './bending';
import type { State } from './constraints';
import type { Joint, Mechanism, Vec } from './model';
import { simulate, type LoadSample, type Result } from './solver';

export const MAX_BREAKS = 5;
export interface Break { t: number; check: Check & { fail: NonNullable<Check['fail']> }; key: string; body?: number }  // body: the cracked bar's index at that moment (its first piece keeps it)
export interface Segment { m: Mechanism; t0: number; r: Result } // from t0 until the next one
export interface BrokenShot { r: Result; breaks: Break[]; segs: Segment[]; specs: Specs }

// the mechanism frozen at a state: its bodies start there
function at(m: Mechanism, s: State): Mechanism {
  return { ...m, joints: [...m.joints], bodies: m.bodies.map((b, i) => ({ ...b, pos: [s.q[3 * i], s.q[3 * i + 1]], angle: s.q[3 * i + 2] })) };
}

// Bar b cracks at local x: piece 1 [−L/2, x] keeps its index, piece 2 goes to the end of the list. Every joint, spring,
// crew and load stays with the piece it holds.
export function splitBar(m: Mechanism, s: State, b: number, x: number): { m: Mechanism; v: Float64Array } {
  const out = at(m, s), body = out.bodies[b], n = m.bodies.length;
  if (body.shape.kind !== 'rod') return { m: out, v: s.v.slice() };
  const L = body.shape.length, h = L / 2, cut = Math.max(-0.45 * L, Math.min(0.45 * L, x)); // ponytail: no crumbs, both pieces ≥ 5 % of the bar
  const l = [cut + h, h - cut], c = [(cut - h) / 2, (cut + h) / 2], e: Vec = [Math.cos(body.angle), Math.sin(body.angle)], w = s.v[3 * b + 2];
  // an uneven bar (inertia ≠ mL²/12): the difference is shared so that the two pieces still add up to it
  const extra = body.inertia - (body.mass * L * L) / 12, share = l[0] ** 3 + l[1] ** 3;
  const piece = (k: 0 | 1) => {
    const mass = (body.mass * l[k]) / L, even = (mass * l[k] ** 2) / 12;
    return { ...body, mass, inertia: Math.max(0.1 * even, even + (extra * l[k] ** 3) / share), pos: [body.pos[0] + c[k] * e[0], body.pos[1] + c[k] * e[1]] as Vec, shape: { kind: 'rod' as const, length: l[k] } };
  };
  out.bodies[b] = piece(0), out.bodies.push(piece(1));
  const v = new Float64Array(3 * n + 3);
  v.set(s.v);
  for (const k of [0, 1] as const) v.set([s.v[3 * b] - w * c[k] * e[1], s.v[3 * b + 1] + w * c[k] * e[0], w], 3 * (k ? n : b));
  const side = (px: number): 0 | 1 => (px <= cut ? 0 : 1), idx = (k: 0 | 1) => (k ? n : b), move = (p: Vec, k: 0 | 1): Vec => [p[0] - c[k], p[1]];
  out.joints = m.joints.map((j0) => {
    const loc = anchor(m, s, j0, b);
    if (!loc) return j0;
    const k = side(loc[0]), j = { ...j0 } as Joint & { pa?: Vec; pb?: Vec; hub?: Vec; b?: number | 'ground' };
    if (j0.a === b) (j.a = idx(k)), j.pa && (j.pa = move(j.pa, k));
    else (j.b = idx(k)), j.pb && (j.pb = move(j.pb, k)), j.hub && (j.hub = move(j.hub, k));
    // a stub's tiny inertia against a big journal couple would only chatter
    if (j.kind === 'pin' && j.friction && out.bodies[idx(k)].inertia < 0.02 * body.inertia) j.friction = { ...j.friction, mu: 0 };
    return j;
  });
  const follow = <T extends { body: number; local: Vec }>(list: T[] | undefined) => list?.map((p) => (p.body === b ? { ...p, body: idx(side(p.local[0])), local: move(p.local, side(p.local[0])) } : p));
  (out.springs = follow(m.springs)), (out.pulls = follow(m.pulls)), (out.loads = follow(m.loads));
  out.flex = m.flex?.map((f) => {
    const hinge = m.joints.find((j) => 'b' in j && ((j.a === f.a && j.b === f.b) || (j.a === f.b && j.b === f.a))), px = hinge && anchor(m, s, hinge, b)?.[0];
    const to = idx(side(px ?? 0));
    return { ...f, a: f.a === b ? to : f.a, b: f.b === b ? to : f.b };
  });
  if (m.own) out.own = new Map(m.own).set(`b:${n}`, m.own.get(`b:${b}`) ?? `b:${b}`);
  return { m: out, v };
}

// both ends of every bar and every weight may now land
function withGround(m: Mechanism): Mechanism {
  const joints = m.joints.filter((j) => !(j.kind === 'floor' && j.debris));
  if (joints.length !== m.joints.length) m = { ...m, joints }; // they come last, so no index moves
  m.bodies.forEach((b, i) => {
    if (i === m.projectile || joints.some((j) => j.kind === 'floor' && j.a === i && b.shape.kind === 'disk')) return;
    if (b.shape.kind === 'disk') joints.push({ kind: 'floor', a: i, pa: [0, 0], y: b.shape.radius, mu: 0.5, debris: true });
    else for (const s of [-1, 1]) joints.push({ kind: 'floor', a: i, pa: [(s * b.shape.length) / 2, 0], y: 0, mu: 0.5, debris: true });
  });
  return { ...m, joints };
}

export function simulateBreaking(m0: Mechanism, spec: Specs, mode: Mode, first: Result, owner: Map<string, string>): BrokenShot | undefined {
  const segs: Segment[] = [], breaks: Break[] = [], orig = m0.bodies.map((_, i) => i);
  // the pieces of a bar are still that bar's material and section
  const specs: Specs = typeof spec === 'function' ? (key, role) => spec(key[0] === 'b' ? `b:${orig[+key.slice(2)]}` : key, role) : spec;
  let m: Mechanism = { ...m0, own: m0.own ?? owner }, r = first, t0 = 0;
  for (;;) {
    // the first stretch comes whole; the others stop at the sample where something breaks
    const f = breaks.length < MAX_BREAKS ? assess(m, breaks.length ? { loads: r.loads?.slice(-1) } : r, specs, mode).failure : undefined;
    if (!f) break;
    const S = r.loads!.find((x) => x.t === f.fail.t) as Required<LoadSample>, key = f.fail.key, i = +key.slice(2);
    if (S.t > 0) segs.push({ m, t0, r: { ...r, frames: r.frames.filter((x) => x.t < S.t - 1e-9) } }); // two parts at once: no time between them
    t0 += S.t;
    breaks.push({ t: t0, check: f, key: key[0] === 'b' ? `b:${orig[i]}` : key, ...(key[0] === 'b' ? { body: i } : {}) });
    const now: Mechanism = { ...m, joints: S.joints ?? m.joints }, st: State = { q: S.q, v: S.v };
    let next: { m: Mechanism; v: Float64Array };
    if (key[0] === 'b') (next = splitBar(now, st, i, f.fail.x ?? 0)), orig.push(orig[i]);
    else {
      next = { m: at(now, st), v: S.v.slice() };
      next.m.joints[i] = { ...next.m.joints[i], gone: true };
    }
    m = withGround(next.m);
    let u = 0;
    const walk = checker(m, specs, mode), worst = (S: LoadSample) => ((u = 0), walk(S, (_id, _key, _label, x) => void (u = Math.max(u, x))), u > 1);
    r = simulate(m, { dt: 1e-3, frameEvery: 1, loadEvery: 1, stopAt: breaks.length < MAX_BREAKS ? worst : undefined, v0: next.v, active0: S.active.slice(0, m.joints.findIndex((j) => j.kind === 'floor' && j.debris)), base: m0, tMax: 3, afterRelease: 1.5 });
  }
  if (!breaks.length) return undefined;
  segs.push({ m, t0, r });
  // one result for the whole shot: frames end to end, the peaks of all the stretches
  const peakForce = m.joints.map((_, j) => Math.max(...segs.map((s) => s.r.peakForce[j] ?? 0)));
  const bend = segs.flatMap((s) => (s.r.peakBending ? [{ ...s.r.peakBending, t: s.r.peakBending.t + s.t0 }] : [])).filter((b) => b.t <= breaks[0].t + 1e-9).sort((a, b) => b.moment - a.moment)[0];
  const { error: _, ...end } = r;
  return { breaks, segs, specs, r: { ...end, frames: segs.flatMap((s) => s.r.frames.map((f) => ({ ...f, t: f.t + s.t0 }))), peakForce, peakBending: bend, loads: first.loads, ...(r.release ? { release: { ...r.release, t: r.release.t + t0 } } : {}) } };
}
