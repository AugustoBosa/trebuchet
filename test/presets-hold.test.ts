// Every ready-made machine survives its own shot, with at least twice the strength it needs in every part; and the
// arm's section weighs what the machine is simulated with, so that margin belongs to the shot shown.
import { expect, it } from 'vitest';
import { barMat, section } from '../src/materials';
import { simulate } from '../src/physics/solver';
import { build, defaultsFor, defaultSpec, KINDS, type Kind } from '../src/presets';
import { sanitize } from '../src/storage';
import { assess, byPart } from '../src/structure';

const weakest = (kind: Kind, cwMass?: number) => {
  const m = build(kind, { ...defaultsFor(kind), ...(cwMass ? { cwMass } : {}) }), r = simulate(m, { afterRelease: 1.5, loadEvery: 2 });
  expect(r.release).toBeDefined();
  return { m, fs: Object.fromEntries([...byPart(assess(m, r, defaultSpec(kind), 'rupture'))].map(([id, c]) => [id, 1 / c.u])) };
};
it.each(Object.keys(KINDS) as Kind[])('%s: no part breaks, all hold twice the load', (kind) => {
  const { m, fs } = weakest(kind), arm = m.bodies[0], s = defaultSpec(kind).arm;
  expect(Object.entries(fs).filter(([, v]) => v < 2)).toEqual([]);
  expect(Object.keys(fs)).toContain('arm');
  expect(barMat(s.mat).rho * section(s).A * (arm.shape as { length: number }).length / arm.mass).toBeCloseTo(1, 1.7);
});
it('the counterweights shown on the front page do not break the machine either', () => {
  for (const cw of [500, 1500]) expect(Math.min(...Object.values(weakest('hinged', cw).fs))).toBeGreaterThan(1);
});
it('an untouched ready machine saved before the parts were sized gets them; an edited one is left alone', () => {
  expect(sanitize({ kind: 'hinged', params: defaultsFor('hinged') }).spec).toEqual(defaultSpec('hinged'));
  expect(sanitize({ kind: 'hinged', params: { ...defaultsFor('hinged'), longArm: 6 } }).spec).toBeUndefined();
});
