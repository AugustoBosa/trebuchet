// Parts the user adds to (or takes off) a ready-made machine. They are appended to what build() returns, so a machine
// without edits is exactly build()'s, and every index of the original parts stays. An added part hangs from a host part
// at a share of its length: when the arm grows or turns, the part goes with it.
import { barMat, section, type PartSpec } from './materials';
import type { Mechanism, Vec } from './physics/model';
import { build, type Kind, type Params } from './presets';
import { frameEst } from './solids';
import { presetOwner, sanitizeSpec } from './parts';

// at: −1 … 1 along the host. On the arm 0 is the axle, 1 the long arm's tip and −1 the short arm's end; on other bars 0 is the middle.
interface Base { id: string; name: string; host: string; at: number; spec: PartSpec }
export type Added = Base & (
  | { kind: 'bar'; length: number; angle: number; join: 'weld' | 'pin' } // angle (°) from the host's direction, 0 = toward at = 1
  | { kind: 'load'; force: number; angle: number } // a constant push (N) in a fixed direction of the world (°, 0 = forward, −90 = down)
  | { kind: 'mass'; mass: number; rho: number; drop: number } // drop (m): hung from a hinged hanger that long; 0 = fixed on the host
  | { kind: 'rope'; to: string; toAt: number; slack: number } // to: another part (toAt along it) or 'ground' (toAt: m in front of the axle)
);
export interface Edits { added: Added[]; removed: string[] }
export const noEdits = (): Edits => ({ added: [], removed: [] });
export const isAdded = (id: string | undefined) => !!id && /^x\d+$/.test(id);
// without these there is no shot
export const removable = (id: string) => !['arm', 'axle', 'frame', 'proj', 'sling', 'leg'].includes(id);
// the parts' materials and sections, added ones included
export const allSpecs = (spec: Record<string, PartSpec>, e: Edits | undefined): Record<string, PartSpec> =>
  e?.added.length ? { ...spec, ...Object.fromEntries(e.added.map((a) => [a.id, a.spec])) } : spec;

const rot = (a: number, [x, y]: Vec): Vec => [Math.cos(a) * x - Math.sin(a) * y, Math.sin(a) * x + Math.cos(a) * y];
const jointX = (m: Mechanism, j: number, b: number) => {
  const q = m.joints[j] as { a: number; pa?: Vec; b?: unknown; pb?: Vec };
  return (q.a === b ? q.pa?.[0] : q.b === b ? q.pb?.[0] : 0) ?? 0;
};
// a bar parts can hang from: its body and the local x of at = −1, 0 and 1
export function hostLine(m: Mechanism, id: string) {
  const own = presetOwner(m), arm = (m.joints[m.axle] as { a: number }).a;
  let i = m.bodies.findIndex((b, k) => b.shape.kind === 'rod' && own.get(`b:${k}`) === id);
  if (i < 0) i = arm;
  const h = (m.bodies[i].shape as { length: number }).length / 2;
  if (i !== arm) return { i, x0: 0, lo: -h, hi: h };
  const x0 = jointX(m, m.axle, arm), s = jointX(m, m.sling, arm) >= x0 ? 1 : -1;
  return { i, x0, lo: -s * h, hi: s * h };
}
type Line = ReturnType<typeof hostLine>;
export const xAt = (l: Line, at: number) => (at < 0 ? l.x0 - at * (l.lo - l.x0) : l.x0 + at * (l.hi - l.x0));
export const atOf = (l: Line, x: number) => {
  const side = (x - l.x0) * Math.sign(l.hi - l.lo), end = side < 0 ? l.lo : l.hi;
  return Math.abs(end - l.x0) < 1e-9 ? 0 : Math.max(-1, Math.min(1, (Math.sign(side) * (x - l.x0)) / (end - l.x0)));
};
export const hosts = (m: Mechanism): string[] => {
  const own = presetOwner(m);
  return [...new Set(m.bodies.flatMap((b, i) => (b.shape.kind === 'rod' ? [own.get(`b:${i}`)!] : [])))];
};

function without(m: Mechanism, removed: string[]): { m: Mechanism; own: Map<string, string> } {
  const was = presetOwner(m), gone = (k: string) => removed.includes(was.get(k)!) && removable(was.get(k)!);
  const own = new Map<string, string>(), body = new Map<number, number>(), joint = new Map<number, number>();
  const bodies = m.bodies.filter((_, i) => !gone(`b:${i}`) && (body.set(i, body.size), true));
  const joints = m.joints.filter((j, i) => !gone(`j:${i}`) && body.has(j.a) && (!('b' in j) || j.b === 'ground' || body.has(j.b)) && (joint.set(i, joint.size), true))
    .map((j) => ({ ...j, a: body.get(j.a)!, ...('b' in j && j.b !== 'ground' ? { b: body.get(j.b)! } : {}) }) as typeof j);
  if (!body.has(m.projectile) || !joint.has(m.sling) || !joint.has(m.axle)) return { m, own: new Map(was) }; // a hand-made file took off something the shot needs
  const keep = <T extends { body: number }>(list: T[] | undefined, t: string) => {
    let n = 0;
    return list?.filter((x, i) => !gone(`${t}:${i}`) && body.has(x.body) && (own.set(`${t}:${n++}`, was.get(`${t}:${i}`)!), true)).map((x) => ({ ...x, body: body.get(x.body)! }));
  };
  const springs = keep(m.springs, 's'), pulls = keep(m.pulls, 'p');
  for (const [k, id] of was) {
    const n = k[0] === 'b' ? body.get(+k.slice(2)) : k[0] === 'j' || k[0] === 'f' ? joint.get(+k.slice(2)) : undefined;
    if (n !== undefined) own.set(`${k[0]}:${n}`, id);
  }
  return { own, m: { ...m, bodies, joints, springs, pulls, projectile: body.get(m.projectile)!, counterweight: m.counterweight === undefined ? undefined : body.get(m.counterweight), sling: joint.get(m.sling)!, axle: joint.get(m.axle)! } };
}

export function applyEdits(base: Mechanism, e: Edits | undefined): Mechanism {
  if (!e || (!e.added.length && !e.removed.length)) return base;
  const cut = without(base, e.removed);
  const m: Mechanism = { ...cut.m, own: cut.own };
  const own = cut.own;
  const pose = (l: Line, at: number) => {
    const b = m.bodies[l.i], x = xAt(l, at), d = rot(b.angle, [x, 0]);
    return { p: [b.pos[0] + d[0], b.pos[1] + d[1]] as Vec, local: [x, 0] as Vec, angle: b.angle };
  };
  for (const a of e.added) {
    const line = hostLine(m, a.host), h = pose(line, a.at), n = m.bodies.length;
    if (a.kind === 'load') {
      m.loads = [...(m.loads ?? []), { body: line.i, local: h.local, F: pushOf(a.force, a.angle) }];
      own.set(`l:${m.loads.length - 1}`, a.id);
      continue;
    }
    if (a.kind === 'bar') {
      const angle = h.angle + (line.hi < line.lo ? Math.PI : 0) + (a.angle * Math.PI) / 180, c = rot(angle, [a.length / 2, 0]);
      const mass = barMat(a.spec.mat).rho * section(barSpec(a)).A * a.length;
      m.bodies.push({ name: a.name, mass, inertia: (mass * a.length ** 2) / 12, pos: [h.p[0] + c[0], h.p[1] + c[1]], angle, shape: { kind: 'rod', length: a.length } });
      const at = { a: n, pa: [-a.length / 2, 0] as Vec, b: line.i, pb: h.local };
      m.joints.push(a.join === 'pin' ? { kind: 'pin', ...at } : { kind: 'weld', ...at, angle: angle - h.angle });
    } else if (a.kind === 'mass') {
      const r = Math.cbrt(a.mass / a.rho / ((4 / 3) * Math.PI));
      m.bodies.push({ name: a.name, mass: a.mass, inertia: 0.4 * a.mass * r * r, pos: [h.p[0], h.p[1] - a.drop], angle: 0, shape: { kind: 'disk', radius: r } });
      const at = { a: n, pa: [0, a.drop] as Vec, b: line.i, pb: h.local };
      m.joints.push(a.drop > 0 ? { kind: 'pin', ...at } : { kind: 'weld', ...at, angle: -h.angle });
      m.weights = [...(m.weights ?? []), n];
    } else {
      const to = a.to === 'ground' ? undefined : hostLine(m, a.to);
      const end = to ? pose(to, a.toAt) : { p: [axleX(m) + a.toAt, 0] as Vec, local: [axleX(m) + a.toAt, 0] as Vec };
      if (to?.i === line.i) continue; // both ends on the same rigid bar: it would do nothing
      m.joints.push({ kind: 'rope', a: line.i, pa: h.local, b: to ? to.i : 'ground', pb: end.local, length: Math.hypot(end.p[0] - h.p[0], end.p[1] - h.p[1]) + a.slack });
    }
    if (m.bodies.length > n) own.set(`b:${n}`, a.id);
    own.set(`j:${m.joints.length - 1}`, a.id);
  }
  return m;
}
export const pushOf = (force: number, deg: number): Vec => rot((deg * Math.PI) / 180, [force, 0]);
export const barSpec = (a: Extract<Added, { kind: 'bar' }>): PartSpec => ({ ...frameEst(a.length), ...a.spec });
export const axleX = (m: Mechanism) => {
  const l = hostLine(m, 'arm'), b = m.bodies[l.i];
  return b.pos[0] + rot(b.angle, [l.x0, 0])[0];
};
// a ready-made machine with its edits: the one way the app builds it
export const machine = (kind: Kind, p: Params, e?: Edits) => applyEdits(build(kind, p), e);

// --- tools ---
const nextId = (e: Edits) => `x${1 + Math.max(0, ...e.added.map((a) => +a.id.slice(1)))}`;
export function insert(e: Edits, m: Mechanism, kind: Added['kind'], host: string): string {
  const id = nextId(e), n = id.slice(1), line = hostLine(m, host), b = m.bodies[line.i], L = Math.abs(line.hi - line.lo);
  const onArm = host === 'arm', dir = b.angle + (line.hi < line.lo ? Math.PI : 0), r3 = (v: number) => +v.toPrecision(2);
  if (kind === 'bar') {
    const length = r3(0.2 * L);
    e.added.push({ id, kind, name: `barra ${n}`, host, at: 0.5, length, angle: Math.cos(dir) >= 0 ? 90 : -90, join: 'weld', spec: frameEst(length) }); // pointing up
  } else if (kind === 'mass') e.added.push({ id, kind, name: `massa ${n}`, host, at: onArm ? -0.5 : 0, mass: r3(b.mass * 0.5), rho: 2400, drop: 0, spec: {} });
  else if (kind === 'load') e.added.push({ id, kind, name: `carga ${n}`, host, at: onArm ? 1 : 0, force: r3(b.mass * 9.81) || 100, angle: -90, spec: {} }); // its host's own weight once more
  else { // straight down to the ground: slack as soon as that end drops
    const at = onArm ? -1 : 0, x = b.pos[0] + rot(b.angle, [xAt(line, at), 0])[0];
    e.added.push({ id, kind, name: `corda ${n}`, host, at, to: 'ground', toAt: +(x - axleX(m)).toFixed(2), slack: 0, spec: {} });
  }
  return id;
}
// mirror: the copy goes to the other side of the axle (of the middle, on other bars)
export function copyPart(e: Edits, id: string, mirror: boolean): string | undefined {
  const a = e.added.find((x) => x.id === id);
  if (!a) return undefined;
  const c = structuredClone(a), n = (c.id = nextId(e)).slice(1);
  c.name = /^(barra|massa|corda|carga) \d+$/.test(a.name) ? a.name.replace(/\d+$/, n) : `${a.name} ${n}`.slice(0, 40);
  if (mirror) {
    c.at = -a.at;
    if (c.kind === 'bar') c.angle = ((180 - c.angle + 540) % 360) - 180;
    if (c.kind === 'load') c.angle = ((180 - c.angle + 540) % 360) - 180;
    if (c.kind === 'rope') c.toAt = -c.toAt;
  } else c.at = a.at > 0.85 ? a.at - 0.15 : a.at + 0.15;
  e.added.push(c);
  return c.id;
}
// an added part goes with whatever hangs from it; an original one is remembered as removed
export function removePart(e: Edits, id: string) {
  if (!isAdded(id)) removable(id) && !e.removed.includes(id) && e.removed.push(id);
  const gone = new Set([id]);
  e.added = e.added.filter((a) => !(gone.has(a.id) || gone.has(a.host) || (a.kind === 'rope' && gone.has(a.to))) || (gone.add(a.id), false));
}

// untrusted JSON → edits: known kinds, finite numbers, hosts that come earlier in the list
export function sanitizeEdits(raw: unknown): Edits {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, out = noEdits();
  const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  const own = (v: unknown) => typeof v === 'string' && /^([a-z]{2,8}|b:\d{1,3}|j:\d{1,3})$/.test(v);
  const ref = (v: unknown) => (own(v) || out.added.some((a) => a.id === v && a.kind === 'bar') ? (v as string) : 'arm');
  for (const x of (Array.isArray(r.added) ? r.added : []).slice(0, 60) as Record<string, unknown>[]) {
    if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !/^x\d{1,4}$/.test(x.id) || out.added.some((a) => a.id === x.id)) continue;
    const base = { id: x.id, name: String(x.name ?? x.id).slice(0, 40), host: ref(x.host), at: num(x.at, 0, -1, 1), spec: sanitizeSpec(x.spec) ?? {} };
    if (x.kind === 'bar') out.added.push({ ...base, kind: 'bar', length: num(x.length, 1, 0.02, 50), angle: num(x.angle, 90, -180, 180), join: x.join === 'pin' ? 'pin' : 'weld' });
    else if (x.kind === 'mass') out.added.push({ ...base, kind: 'mass', mass: num(x.mass, 10, 1e-3, 1e5), rho: num(x.rho, 2400, 100, 20000), drop: num(x.drop, 0, 0, 20) });
    else if (x.kind === 'load') out.added.push({ ...base, kind: 'load', force: num(x.force, 100, 0, 1e7), angle: num(x.angle, -90, -180, 180) });
    else if (x.kind === 'rope') out.added.push({ ...base, kind: 'rope', to: x.to === 'ground' ? 'ground' : ref(x.to), toAt: num(x.toAt, 0, -100, 100), slack: num(x.slack, 0, 0, 50) });
  }
  if (Array.isArray(r.removed)) out.removed = [...new Set(r.removed.filter(own) as string[])].filter(removable).slice(0, 40);
  return out;
}
