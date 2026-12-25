import { describe, expect, it } from 'vitest';
import { type Bar } from '../src/fea/mesh';
import { isotropic, slicesOf, solve, utilization, woodLike, type Slice } from '../src/fea/solve';
import { feaJob } from '../src/fea/job';
import { section, type PartSpec } from '../src/materials';
import { simulate } from '../src/physics/solver';
import { build, defaultsFor, KINDS, type Kind } from '../src/presets';


const steel = isotropic(200e9), lim = { metal: 250e6 };
const shapes: [string, PartSpec][] = [
  ['retângulo', { shape: 'rect', b: 0.05, h: 0.1 }], ['redondo', { shape: 'round', d: 0.1 }],
  ['tubo retangular', { shape: 'rtube', b: 0.05, h: 0.1, t: 0.005 }], ['tubo redondo', { shape: 'ctube', d: 0.1, t: 0.005 }],
];
const clamp = (L: number) => (x: number): [boolean, boolean, boolean] => (x < -L / 2 + 1e-6 ? [true, true, true] : [false, false, false]);
const tip = (r: { mesh: { p: Float64Array }; u: Float64Array }, c: number) => r.u[r.u.length - 3 + c];
// transverse load at the free end, spread over the last slice
const cantilever = (sec: PartSpec, L: number, P: number, mat = steel, fine = 1) => {
  const w = 0.02 * L, slices: Slice[] = [{ x: L / 2 - w / 2, w, fx: 0, fy: -P, c: -P * (w / 2) }];
  return solve({ bar: { L, sec }, mat, lim, slices, fine }, { fix: clamp(L) });
};

describe('elementos finitos: do tiro à peça', () => {
  const kinds = Object.keys(KINDS) as Kind[];
  it.each(kinds)('braço no pior instante: %s', (k) => {
    const m = build(k, defaultsFor(k)), arm = (m.joints[m.axle] as { a: number }).a;
    const s = feaJob(m, simulate(m, { afterRelease: 0, frameEvery: 1e9, loadEvery: 4 }).loads!, arm, {}, 'rupture')!;
    const { slices, pin } = s.job, all = [...slices, ...(pin ? [{ x: s.job.bar.hole!.x, fx: pin.fx, fy: pin.fy, c: 0 }] : [])];
    // a free bar: the forces taken from the shot balance among themselves
    const big = Math.max(...all.map((f) => Math.hypot(f.fx, f.fy))), L = s.job.bar.L;
    expect(Math.abs(all.reduce((t, f) => t + f.fx, 0)) / big).toBeLessThan(0.02);
    expect(Math.abs(all.reduce((t, f) => t + f.fy, 0)) / big).toBeLessThan(0.02);
    expect(Math.abs(all.reduce((t, f) => t + f.c + f.x * f.fy, 0)) / (big * L)).toBeLessThan(0.02);
    const r = solve(s.job);
    expect((r.rest ?? r.worst).fs / s.beam).toBeGreaterThan(0.6);
    expect((r.rest ?? r.worst).fs / s.beam).toBeLessThan(1.5);
  });
});

it('viga 6 × 16 cm: o furo do eixo cabe, leva a força do pino e é o ponto fraco', () => {
  const m = build('fixed', defaultsFor('fixed')), arm = (m.joints[m.axle] as { a: number }).a, loads = simulate(m, { afterRelease: 0, frameEvery: 1e9, loadEvery: 4 }).loads!;
  const s = feaJob(m, loads, arm, { arm: { shape: 'rect', b: 0.06, h: 0.16 } }, 'rupture')!, r = solve(s.job);
  expect(s.job.bar.hole!.r).toBe(0.05);
  expect(Math.hypot(s.job.pin!.fx, s.job.pin!.fy)).toBeGreaterThan(1000);
  expect(Math.hypot(r.worst.x - s.job.bar.hole!.x, r.worst.y)).toBeLessThan(0.08);
  expect(r.worst.fs).toBeLessThan(r.rest!.fs);
  expect(feaJob(m, loads, arm, {}, 'rupture')!.tight).toBe(0.05); // the default arm is thinner than its axle
});

describe('elementos finitos: uma barra', () => {
  it.each(shapes)('viga em balanço, %s: PL³/3EI com menos de 2 %% de erro', (_, sec) => {
    const L = 2, P = 500, r = cantilever(sec, L, P), S = section(sec);
    const G = 200e9 / 2.6, shear = (S.k * P * L) / (G * S.A), want = (P * L ** 3) / (3 * 200e9 * S.I);
    expect(Math.abs(-tip(r, 1) - want - shear) / want).toBeLessThan(0.02);
  });
  it('madeira: a rigidez da flecha é a do longo da fibra', () => {
    const L = 2, P = 200, sec: PartSpec = { shape: 'rect', b: 0.05, h: 0.1 }, E = 12e9, r = cantilever(sec, L, P, woodLike(E));
    const want = (P * L ** 3) / (3 * E * section(sec).I) + (1.2 * P * L) / (0.075 * E * section(sec).A);
    expect(Math.abs(-tip(r, 1) - want) / want).toBeLessThan(0.02);
  });
  it.each(shapes)('volume da malha, %s = área × comprimento, menos o furo', (_, sec) => {
    const L = 0.6, V = section(sec).A * L, vol = (b: Bar) => solve({ bar: b, mat: steel, lim, slices: [] }).volume;
    expect(Math.abs(vol({ L, sec }) / V - 1)).toBeLessThan(0.01);
    const drilled = vol({ L, sec, hole: { x: 0.1, r: 0.02 } }) / V;
    expect(drilled).toBeLessThan(0.995);
    if (sec.shape === 'rect') expect(drilled).toBeCloseTo(1 - (Math.PI * 0.02 ** 2 * 0.05) / V, 3);
  });
  // gross-section factors for a finite width (Heywood): (2 + (1 − d/H)³) / (1 − d/H)
  it.each([0.05, 0.1, 0.15])('chapa com furo de raio %s em altura 1: Kt com menos de 5 %% de erro', (r0) => {
    const L = 2, h = 1, b = 0.05, s = 1e6, F = s * b * h, w = 0.05, k = 1 - 2 * r0, want = (2 + k ** 3) / k;
    const slices: Slice[] = [{ x: L / 2 - w / 2, w, fx: F, fy: 0, c: 0 }, { x: -L / 2 + w / 2, w, fx: -F, fy: 0, c: 0 }];
    const r = solve({ bar: { L, sec: { shape: 'rect', b, h }, hole: { x: 0, r: r0 } }, mat: steel, lim, slices });
    let top = 0;
    for (let i = 0; i < r.mesh.p.length / 3; i++) if (Math.abs(r.mesh.p[3 * i]) < 1e-9 && Math.abs(r.mesh.p[3 * i + 1] - r0) < 1e-6) top = Math.max(top, r.s[6 * i]);
    expect(top / s / want).toBeGreaterThan(0.95);
    expect(top / s / want).toBeLessThan(1.05);
  });
  it('refinar a malha converge', () => {
    const sec: PartSpec = { shape: 'rect', b: 0.05, h: 0.1 }, u = [1, 2].map((f) => -tip(cantilever(sec, 1, 500, steel, f), 1));
    expect(Math.abs(u[1] - u[0]) / u[1]).toBeLessThan(0.01);
  });
  it('barra solta em equilíbrio: flexão de quatro pontos, σ = M/W e nada nos apoios', () => {
    const L = 2, sec: PartSpec = { shape: 'rect', b: 0.05, h: 0.1 }, P = 1000, w = 0.05, a = 0.5, s = (x: number, fy: number): Slice => ({ x, w, fx: 0, fy, c: 0 });
    const r = solve({ bar: { L, sec }, mat: steel, lim, slices: [s(-0.75, P), s(-0.25, -P), s(0.25, -P), s(0.75, P)] });
    let top = 0;
    for (let i = 0; i < r.mesh.p.length / 3; i++) if (Math.abs(r.mesh.p[3 * i]) < 0.1) top = Math.max(top, Math.abs(r.s[6 * i]));
    expect(top / ((P * a) / section(sec).W)).toBeCloseTo(1, 1);
    expect(r.worst.fs).toBeCloseTo(250e6 / ((P * a) / section(sec).W), 0);
  });
  it('fatias refazem N, V e M', () => {
    const K = 40, L = 2, x = Array.from({ length: K + 1 }, (_, i) => -L / 2 + (L * i) / K), P = 100; // hung at the middle, P/2 down at both ends
    const V = x.map((v, i) => (i === K ? 0 : v < -1e-9 ? P / 2 : -P / 2)), M = x.map((v) => -(P / 2) * (L / 2 - Math.abs(v))), { slices } = slicesOf({ x, N: x.map(() => 0), V, M });
    expect(slices.reduce((t, s) => t + s.fy, 0)).toBeCloseTo(0, 6);
    for (const at of [-0.5, 0.5]) {
      const cut = x.findIndex((v) => v >= at - 1e-9), far = slices.filter((s) => s.x > x[cut]);
      expect(far.reduce((t, s) => t + s.fy, 0)).toBeCloseTo(V[cut], 6);
      expect(far.reduce((t, s) => t + s.c + s.fy * (s.x - x[cut]), 0)).toBeCloseTo(M[cut], 6);
    }
  });
  it('Tsai-Hill: cada resistência sozinha dá utilização 1', () => {
    const w = { X: 50e6, Yt: 3e6, Yc: 6e6, S: 8e6 };
    expect(utilization(w, [50e6, 0, 0, 0, 0, 0])).toBeCloseTo(1, 6);
    expect(utilization(w, [0, 3e6, 0, 0, 0, 0])).toBeCloseTo(1, 6);
    expect(utilization(w, [0, -6e6, 0, 0, 0, 0])).toBeCloseTo(1, 6);
    expect(utilization(w, [0, 0, 0, 8e6, 0, 0])).toBeCloseTo(1, 6);
  });
});
