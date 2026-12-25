import { describe, expect, it } from 'vitest';
import { machine, noEdits, sanitizeEdits, type Edits } from '../src/assembly';
import { presetOwner } from '../src/parts';
import { simulateBreaking, splitBar } from '../src/physics/fracture';
import { G, type Mechanism } from '../src/physics/model';
import { cocked, energy, initialState, simulate } from '../src/physics/solver';
import { lift } from '../src/physics3d/lift';
import { simulate3 } from '../src/physics3d/solver3';
import { build, defaultsFor, KINDS, type Kind } from '../src/presets';
import { compile, sanitizeSketch, toSketch } from '../src/sketch';
import type { Spec } from '../src/parts';

const kinds = Object.keys(KINDS) as Kind[];
// a 4 m, 40 kg bar on a pin at its left end, held level by a rope at the right one, 500 N down at 3 m
const bar: Mechanism = {
  bodies: [
    { name: 'barra', mass: 40, inertia: (40 * 16) / 12, pos: [2, 3], angle: 0, shape: { kind: 'rod', length: 4 } },
    { name: 'pedra', mass: 1, inertia: 1e-3, pos: [0, 100], angle: 0, shape: { kind: 'disk', radius: 0.05 } },
  ],
  joints: [{ kind: 'pin', a: 0, pa: [-2, 0], b: 'ground', pb: [0, 3] }, { kind: 'rope', a: 0, pa: [2, 0], b: 'ground', pb: [4, 6], length: 3 }],
  loads: [{ body: 0, local: [1, 0], F: [0, -500] }],
  projectile: 1, sling: 1, axle: 0, releaseAngle: -Infinity, air: { density: 0, cd: 0 },
};

describe('cargas aplicadas', () => {
  it('viga biapoiada com carga: reações e momento sob a carga como na conta à mão, 2D e 3D', () => {
    const S = simulate(bar, { tMax: 0.002, loadEvery: 1 }).loads![0], W = 40 * G;
    const T = W / 2 + (500 * 3) / 4;
    expect(-S.F[1][1] === 0 ? 0 : Math.abs(S.F[1][1])).toBeCloseTo(T, 4);
    expect(S.F[0][1]).toBeCloseTo(W / 2 + 500 / 4, 4);
    const M = T * 1 - (W / 4) * 0.5; // right of the load: the rope's pull, less the weight of the last metre
    expect(Math.abs(S.rods[0]!.M[30])).toBeCloseTo(M, 3);
    expect(Math.abs(simulate3(lift(bar), { tMax: 0.002, loadEvery: 1 }).loads![0].rods[0]!.M[30])).toBeCloseTo(M, 2);
  });
  it('a energia fecha com a carga agindo', () => {
    const m = { ...bar, joints: [bar.joints[0], { ...bar.joints[1], length: 50 }] } as Mechanism; // the rope is slack: it swings
    const r = simulate(m, { tMax: 0.5 }), e = r.frames.map((f) => f.ke + f.pe);
    expect(r.frames.at(-1)!.ke).toBeGreaterThan(500);
    expect(Math.abs(e.at(-1)! - e[0])).toBeLessThan(1e-4 * r.frames.at(-1)!.ke);
  });
  it('na máquina pronta e no editor livre dá o mesmo tiro; o arquivo a guarda', () => {
    const p = defaultsFor('hinged'), edits: Edits = { ...noEdits(), added: [{ id: 'x1', kind: 'load', name: 'carga 1', host: 'arm', at: -1, force: 3000, angle: -90, spec: {} }] };
    expect(sanitizeEdits(JSON.parse(JSON.stringify(edits)))).toEqual(edits);
    const m = machine('hinged', p, edits), r = simulate(m);
    expect(r.range).toBeGreaterThan(simulate(machine('hinged', p)).range); // it pulls the short arm down
    const sk = sanitizeSketch(JSON.parse(JSON.stringify(toSketch(m, { troughMu: p.troughMu }))));
    expect(Math.abs(simulate(compile(sk)).range / r.range - 1)).toBeLessThan(0.01);
  });
});

describe('máquina armada e parada', () => {
  it('gatilho da máquina de contrapeso fixo: equilíbrio de momentos no eixo', () => {
    const p = { ...defaultsFor('fixed') }, m = build('fixed', p), c = cocked(m)!;
    const q = c.S.q, arm = (m.joints[m.axle] as { a: number }).a, x0 = (m.joints[m.axle] as { pb: number[] }).pb[0];
    const M = m.bodies.reduce((s, b, i) => (i === m.projectile ? s : s - b.mass * G * (q[3 * i] - x0)), 0);
    const tip = q[3 * arm] + Math.cos(q[3 * arm + 2]) * (m.joints[m.sling] as { a: number; pa: number[]; pb: number[] }).pb[0] * ((m.joints[m.sling] as { b?: unknown }).b === arm ? 1 : 0);
    if ((m.joints[m.sling] as { b?: unknown }).b === arm) expect(c.trigger).toBeCloseTo(Math.abs(M / (tip - x0)), 0);
    expect(c.trigger).toBeGreaterThan(100);
  });
  it('as 14 máquinas têm uma pose armada, com esforço finito em toda barra', () => {
    for (const k of kinds) {
      const c = cocked(build(k, defaultsFor(k)));
      expect(c, k).toBeDefined();
      expect(c!.S.rods.every((r) => !r || r.M.every(Number.isFinite)), k).toBe(true);
    }
  });
});

describe('quebrar e continuar', () => {
  const spec: Spec = { arm: { mat: 'pinus-elliottii', shape: 'rect', b: 0.025, h: 0.1 } }; // too thin
  const shot = (k: Kind, s: Spec) => {
    const p = defaultsFor(k), m = build(k, p), r = simulate(m, { loadEvery: 2 });
    return { m, r, b: simulateBreaking(m, s, 'rupture', r, presetOwner(m)) };
  };

  it('a barra vira duas: massa, momento linear e angular e energia iguais antes e depois', () => {
    const m = build('hinged', defaultsFor('hinged')), arm = (m.joints[m.axle] as { a: number }).a;
    const S = simulate(m, { loadEvery: 2, afterRelease: 0 }).loads!.at(-1)!, s = { q: S.q, v: S.v! };
    const two = splitBar(m, s, arm, 0.4), st = { q: initialState(two.m).q, v: two.v };
    const sums = (mm: Mechanism, x: { q: Float64Array; v: Float64Array }) => mm.bodies.reduce((a, b, i) => {
      const [px, py, w] = [b.mass * x.v[3 * i], b.mass * x.v[3 * i + 1], x.v[3 * i + 2]];
      return [a[0] + b.mass, a[1] + px, a[2] + py, a[3] + b.inertia * w + x.q[3 * i] * py - x.q[3 * i + 1] * px];
    }, [0, 0, 0, 0]);
    const A = [...sums(m, s), energy(m, s).ke, energy(m, s).pe], B = [...sums(two.m, st), energy(two.m, st).ke, energy(two.m, st).pe];
    A.forEach((v, k) => expect(Math.abs(B[k] - v), `grandeza ${k}`).toBeLessThan(1e-9 * Math.max(1, Math.abs(v))));
    expect(two.m.bodies.length).toBe(m.bodies.length + 1);
  });
  it('sem nada fraco não há quebra, e o tiro é o mesmo', () => {
    expect(shot('hinged', { arm: { mat: 'aco-a36', shape: 'rect', b: 0.2, h: 0.4 }, sling: { F: 1e7 }, axle: { mat: 'aco-1045' } }).b).toBeUndefined();
  });
  it('braço fraco: quebra antes da soltura, os pedaços caem no chão e o tiro perde alcance; quadros uniformes', () => {
    const { r, b } = shot('hinged', spec);
    expect(b!.breaks[0].check.id).toBe('arm');
    expect(b!.breaks.length).toBeLessThanOrEqual(5);
    expect(b!.r.range).toBeLessThan(r.range);
    b!.r.frames.forEach((f, i) => expect(Math.abs(f.t - i * 1e-3)).toBeLessThan(1e-6));
    const { m, r: last } = b!.segs.at(-1)!, end = last.frames.at(-1)!;
    m.bodies.forEach((bd, i) => bd.shape.kind === 'rod' && [-1, 1].forEach((s) => expect(end.q[3 * i + 1] + (s * bd.shape.kind.length ? s * Math.sin(end.q[3 * i + 2]) * (bd.shape as { length: number }).length / 2 : 0)).toBeGreaterThan(-0.05)));
    // friction, air and thuds only take energy away
    const e = b!.r.frames.map((f) => f.ke + f.pe);
    e.forEach((v, i) => i && expect(v - e[i - 1]).toBeLessThan(0.002 * Math.max(...b!.r.frames.map((f) => f.ke))));
  });
  it('funda fraca: a pedra sai na hora em que ela arrebenta', () => {
    const { b } = shot('hinged', { arm: { mat: 'aco-a36', shape: 'rect', b: 0.2, h: 0.4 }, sling: { F: 1500 } });
    const t = b!.breaks.find((x) => x.check.id === 'sling')!.t;
    expect(b!.r.release!.t).toBeCloseTo(t, 6);
  });
  it.each(kinds)('braço de papelão não trava nem diverge: %s', (k) => {
    const { b } = shot(k, { arm: { mat: 'pinus-elliottii', shape: 'rect', b: 0.002, h: 0.004 } });
    expect(b).toBeDefined();
    expect(Number.isFinite(b!.r.range)).toBe(true);
    expect(b!.r.frames.every((f) => f.q.every((x) => Number.isFinite(x) && Math.abs(x) < 1e4))).toBe(true);
  });
});
