import { describe, expect, it } from 'vitest';
import { nelderMead } from '../src/optimize';
import { fromUnit, sketchVars, toUnit, trySketch, withVars } from '../src/optimize-sketch';
import { build, defaultsFor, KINDS, type Kind } from '../src/presets';
import { simulate } from '../src/physics/solver';
import { compile, toSketch } from '../src/sketch';

const sketch = (k: Kind) => toSketch(build(k, defaultsFor(k)), defaultsFor(k));

describe('otimizador do editor livre', () => {
  it('escrever as medidas atuais não muda o alcance', () => {
    for (const k of ['fixed', 'hinged', 'spring', 'murlin'] as Kind[]) {
      const sk = sketch(k), vars = sketchVars(sk), same = Object.fromEntries(vars.map((v) => [v.id, v.value]));
      const range = (s: typeof sk) => simulate(compile(s), { afterRelease: 0 }).range;
      expect(vars.length, k).toBeGreaterThan(5);
      expect(range(withVars(sk, same)) / range(sk), k).toBeCloseTo(1, 2);
    }
  });

  it('cada medida vira a pedida, e a funda segue com o mesmo comprimento', () => {
    const sk = sketch('fixed'), val = (s: typeof sk, id: string) => sketchVars(s).find((v) => v.id === id)!.value;
    const sling = val(sk, 'rope:' + sk.joints.findIndex((j) => j.kind === 'rope'));
    for (const v of sketchVars(sk).filter((x) => /^(end|height|rope|release)/.test(x.id))) {
      const s = withVars(sk, { [v.id]: 1.05 * v.value });
      expect(val(s, v.id), v.id).toBeCloseTo(1.05 * v.value, 6);
      if (!v.id.startsWith('rope')) expect(val(s, 'rope:' + sk.joints.findIndex((j) => j.kind === 'rope')), v.id).toBeCloseTo(sling, 6);
    }
  });

  it('acha um tiro melhor, e com peças que não quebram respeita o FS', () => {
    const sk = sketch('hinged'), vars = sketchVars(sk).filter((v) => v.id === 'release' || v.id.startsWith('rope'));
    const st = { mode: 'rupture' as const, fsMin: 1.2 }, x0 = toUnit(vars, Object.fromEntries(vars.map((v) => [v.id, v.value])));
    for (const s of [undefined, st]) {
      const res = nelderMead((u) => -trySketch(sk, fromUnit(vars, u), 'range', undefined, s).score, x0, { maxEvals: 40 });
      const got = trySketch(sk, fromUnit(vars, res.x), 'range', undefined, s), was = trySketch(sk, {}, 'range', undefined, s);
      expect(got.score).toBeGreaterThan(was.score);
    }
  });

  it('nenhuma máquina pronta copiada dá erro ao listar as medidas', () => {
    for (const k of Object.keys(KINDS).filter((x) => x !== 'free') as Kind[]) expect(sketchVars(sketch(k)).every((v) => Number.isFinite(v.value) && v.hi > v.lo), k).toBe(true);
  });
});
