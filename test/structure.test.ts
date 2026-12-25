import { describe, expect, it } from 'vitest';
import { BAR_MATS, barMat, section, type PartSpec } from '../src/materials';
import { G, type Mechanism } from '../src/physics/model';
import { simulate } from '../src/physics/solver';
import { sketchSpecs } from '../src/parts';
import { build, defaultsFor, KINDS, type Kind } from '../src/presets';
import { compile, toSketch } from '../src/sketch';
import { assess, byPart, ropeBreaking, strength, stressOf } from '../src/structure';

const KIND_LIST = Object.keys(KINDS) as Kind[];
describe('seções', () => {
  it('retângulo, tubo retangular e tubo redondo contra contas à mão', () => {
    const r = section({ shape: 'rect', b: 0.06, h: 0.16 });
    expect(r.A).toBeCloseTo(0.0096, 10);
    expect(r.W).toBeCloseTo((0.06 * 0.16 ** 2) / 6, 12);
    expect(r.Imin).toBeCloseTo((0.16 * 0.06 ** 3) / 12, 14);
    const t = section({ shape: 'rtube', b: 0.05, h: 0.05, t: 0.002 });
    expect(t.A).toBeCloseTo(0.05 ** 2 - 0.046 ** 2, 12);
    expect(t.I).toBeCloseTo((0.05 ** 4 - 0.046 ** 4) / 12, 14);
    const c = section({ shape: 'ctube', d: 0.0483, t: 0.003 });
    expect(c.A).toBeCloseTo((Math.PI * (0.0483 ** 2 - 0.0423 ** 2)) / 4, 12);
    expect(section({ shape: 'round', d: 0.1 }).W).toBeCloseTo((Math.PI * 0.1 ** 3) / 32, 12);
  });

  it('nomes antigos de material viram o equivalente brasileiro', () => {
    expect(barMat('d40')).toBe(BAR_MATS['euc-citriodora']);
    expect(barMat('s235')).toBe(BAR_MATS['aco-a36']);
  });
});

describe('verificação estrutural', () => {
  const p = defaultsFor('hinged');
  const m = build('hinged', p);
  const r = simulate(m, { loadEvery: 2 });

  it('critério de projeto: razão fixa contra a ruptura na flexão da madeira', () => {
    const spec = { arm: { mat: 'jatoba', shape: 'rect' as const, b: 0.12, h: 0.3 } };
    const rup = assess(m, r, spec, 'rupture').checks.find((c) => c.label === 'Braço: flexão + normal')!;
    const des = assess(m, r, spec, 'design').checks.find((c) => c.label === 'Braço: flexão + normal')!;
    const j = BAR_MATS.jatoba;
    expect(des.u / rup.u).toBeCloseTo((1.4 * j.fm) / ((0.88 * 0.7 * j.fc0) / 1.4), 6);
  });

  it('um sarrafo de 2,5 × 10 cm quebra no articulado padrão, no braço, antes da soltura', () => {
    const a = assess(m, r, { arm: { mat: 'cupiuba', shape: 'rect', b: 0.025, h: 0.1 } }, 'rupture');
    expect(a.failure?.id).toBe('arm');
    expect(a.failure!.fail.t).toBeLessThan(r.release!.t);
    expect(a.failure!.fail.detail).toMatch(/σ = .* > /);
  });

  it('funda: carga do catálogo substitui a estimativa', () => {
    expect(ropeBreaking({ mat: 'nylon', d: 0.012 })).toBeCloseTo((250e6 * Math.PI * 0.012 ** 2) / 4, 3);
    const a = assess(m, r, { sling: { F: r.peakForce[m.sling] / 2 } }, 'rupture');
    expect(byPart(a).get('sling')!.u).toBeCloseTo(2, 1);
  });
});

describe('pórtico', () => {
  // a 2 m, 100 t rod balanced on its center (the frame's own weight is nothing next to it): the frame carries m·g straight down, split over 2 A-frames × 2 legs
  const m: Mechanism = {
    bodies: [
      { name: 'barra', mass: 1e5, inertia: (1e5 * 4) / 12, pos: [0, 3], angle: 0, shape: { kind: 'rod', length: 2 } },
      { name: 'pedra', mass: 1, inertia: 1e-3, pos: [0, 100], angle: 0, shape: { kind: 'disk', radius: 0.05 } },
    ],
    joints: [{ kind: 'pin', a: 0, pa: [0, 0], b: 'ground', pb: [0, 3], friction: { mu: 0, radius: 0.02 } }],
    projectile: 1, sling: 0, axle: 0, releaseAngle: -Infinity, air: { density: 0, cd: 0 },
  };
  const r = simulate(m, { tMax: 0.003, loadEvery: 1 });
  const base = { mat: 'pinus-elliottii', shape: 'rect' as const, b: 0.05, h: 0.05 };
  const buck = (frame: PartSpec, part: string) => assess(m, r, { frame }, 'rupture').checks.find((c) => c.label === `Pórtico: flambagem (${part})`)!;
  const Pcr = (L: number) => (Math.PI ** 2 * BAR_MATS['pinus-elliottii'].E * section(base).Imin) / L ** 2;

  it('só com as pernas: a conta dos dois cavaletes, m·g·√1,25/4 em cada uma, contra a carga de Euler', () => {
    const N = (1e5 * G * Math.sqrt(1.25)) / 4, L = 3 * Math.sqrt(1.25);
    expect(buck({ ...base, off: ['tie', 'brace', 'base'] }, 'pernas').u / (N / Pcr(L))).toBeCloseTo(1, 2);
  });
  it('travessas e contraventos encurtam o trecho livre da perna e tracionam', () => {
    const N = (1e5 * G * Math.sqrt(1.25)) / 4, L = 3 * Math.sqrt(1.25);
    const u = buck(base, 'pernas').u;
    expect(u).toBeLessThan((1.05 * N) / Pcr(0.55 * L)), expect(u).toBeGreaterThan((0.8 * N) / Pcr(0.55 * L));
    expect(buck(base, 'travessas').u).toBeLessThan(0.1 * u);
  });
});

describe('verificação de qualquer peça', () => {
  it('toda barra, pino com raio e corda da máquina tem ao menos uma verificação, também no editor livre', () => {
    for (const kind of KIND_LIST) {
      const p = defaultsFor(kind), sk = toSketch(build(kind, p), { troughMu: p.troughMu }), m = compile(sk);
      const r = simulate(m, { loadEvery: 20, afterRelease: 0, frameEvery: 1e9 });
      const keys = new Set(assess(m, r, sketchSpecs(sk), 'rupture').checks.map((c) => c.key));
      m.bodies.forEach((b, i) => b.shape.kind === 'rod' && expect(keys, `${kind} ${b.name}`).toContain(`b:${i}`));
      m.joints.forEach((j, i) => j.kind === 'pin' && j.friction && expect(keys, `${kind} pino ${i}`).toContain(`j:${i}`));
      expect(keys).toContain(`j:${m.sling}`);
    }
  });
  it('mapa de tensões: o maior valor ao longo da peça é o da verificação', () => {
    const m = build('hinged', defaultsFor('hinged')), r = simulate(m, { loadEvery: 2 });
    const a = assess(m, r, {}, 'rupture'), arm = (m.joints[m.axle] as { a: number }).a;
    const top = Math.max(...stressOf(m, r.loads!, {}).get(`b:${arm}`)!);
    expect(top).toBeCloseTo(Math.max(...a.checks.filter((c) => c.id === 'arm').map((c) => c.u)), 9);
  });
});

describe('torre da polia do MURLIN', () => {
  const m = build('murlin', defaultsFor('murlin'));
  const r = simulate(m, { loadEvery: 2 });
  const tower = (b: number) => assess(m, r, { tower: { mat: 'aco-a36', shape: 'rect', b, h: b } }, 'rupture').checks.filter((c) => c.id === 'tower');

  it('aparece com as duas verificações e a torre fina é pior que a grossa', () => {
    const fino = tower(0.03), grosso = tower(0.15);
    expect(fino.map((c) => c.label)).toEqual(['Torre da polia: flexão + normal', 'Torre da polia: flambagem (engastada)']);
    fino.forEach((c, k) => expect(c.u).toBeGreaterThan(grosso[k].u));
  });

  it('sem seção informada usa a que a ficha mostra (15 × 15 cm)', () => {
    expect(assess(m, r, {}, 'rupture').checks.filter((c) => c.id === 'tower')).toEqual(assess(m, r, { tower: { shape: 'rect', b: 0.15, h: 0.15 } }, 'rupture').checks.filter((c) => c.id === 'tower'));
  });
});

describe('haste do contrapeso', () => {
  it('copiada para o editor livre dá o mesmo FS da máquina pronta', () => {
    const p = defaultsFor('hinged'), m = build('hinged', p), sk = toSketch(m, p), c = compile(sk);
    const worst = (a: ReturnType<typeof assess>, id: string) => Math.max(...a.checks.filter((x) => x.id === id).map((x) => x.u));
    const own = worst(assess(m, simulate(m, { loadEvery: 2 }), {}, 'rupture'), 'hanger'), i = c.bodies.findIndex((b) => b.name === 'haste');
    expect(worst(assess(c, simulate(c, { loadEvery: 2 }), sketchSpecs(sk), 'rupture'), `b:${i}`) / own).toBeCloseTo(1, 1);
  });
});
