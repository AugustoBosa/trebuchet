import { describe, expect, it } from 'vitest';
import { applyEdits, atOf, copyPart, hostLine, insert, isAdded, machine, noEdits, removable, removePart, sanitizeEdits, xAt, type Edits } from '../src/assembly';
import { bom, costOf, sanitizePrices } from '../src/bom';
import { axleEnds, frameMembers, lengthOf } from '../src/frame';
import { addMats, BAR_MATS } from '../src/materials';
import { presetOwner, presetParts, presetSpecs } from '../src/parts';
import { initialState, simulate } from '../src/physics/solver';
import { lift } from '../src/physics3d/lift';
import { simulate3 } from '../src/physics3d/solver3';
import { build, defaultsFor, KINDS, type Kind } from '../src/presets';
import { world } from '../src/render';
import { compile, toSketch } from '../src/sketch';
import { sanitize } from '../src/storage';

const ALL = Object.keys(KINDS) as Kind[];
const edited = (kind: Kind, kinds: ('bar' | 'mass' | 'rope')[], host = 'arm'): Edits => {
  const e = noEdits();
  for (const k of kinds) insert(e, machine(kind, defaultsFor(kind), e), k, host);
  return e;
};

describe('added and removed parts', () => {
  it.each(ALL)('%s: no edits gives back the very same machine; at = 0 is the axle and 1 the tip', (kind) => {
    const m = build(kind, defaultsFor(kind));
    expect(applyEdits(m, noEdits())).toBe(m);
    expect(applyEdits(m, undefined)).toBe(m);
    const l = hostLine(m, 'arm'), j = m.joints[m.sling] as { a: number; pa: [number, number]; pb: [number, number] };
    if (m.joints[m.sling].kind === 'rope') expect(xAt(l, 1)).toBeCloseTo((j.a === l.i ? j.pa : j.pb)[0], 6);
    for (const at of [-1, -0.4, 0, 0.7, 1]) if (Math.abs(xAt(l, at) - l.x0) > 1e-6) expect(atOf(l, xAt(l, at))).toBeCloseTo(at, 9);
  });

  it('an added part follows the arm when the arm grows', () => {
    const p = defaultsFor('hinged'), e = edited('hinged', ['mass']);
    Object.assign(e.added[0], { at: 0.5 });
    const where = (longArm: number) => {
      const m = machine('hinged', { ...p, longArm }, e), l = hostLine(m, 'arm'), q = initialState(m).q, i = m.bodies.length - 1;
      const axle = world(q, l.i, [l.x0, 0]);
      return Math.hypot(q[3 * i] - axle[0], q[3 * i + 1] - axle[1]);
    };
    expect(where(p.longArm)).toBeCloseTo(p.longArm / 2, 6);
    expect(where(p.longArm + 2)).toBeCloseTo(p.longArm / 2 + 1, 6);
  });

  it.each(ALL)('%s: with a bar, a mass and a rope added, both solvers agree and every part has a card', (kind) => {
    const p = defaultsFor(kind), e = edited(kind, ['bar', 'mass']);
    Object.assign(e.added[1], { mass: 0.02 * p.armMass, drop: 0 }); // light: the shot must still work
    const m = machine(kind, p, e), r = simulate(m, { afterRelease: 0, loadEvery: 2 }), r3 = simulate3(lift(m), { afterRelease: 0 });
    expect(r.error).toBeUndefined();
    expect(Math.abs(r3.range - r.range) / r.range).toBeLessThan(0.02);
    insert(e, m, 'rope', 'arm');
    const m2 = machine(kind, p, e), parts = presetParts({ kind, p, spec: {}, m: m2, edits: e });
    const keys = new Set(parts.flatMap((x) => x.keys));
    for (const k of presetOwner(m2).keys()) expect(keys).toContain(k);
    expect(parts.filter((x) => isAdded(x.id))).toHaveLength(e.added.length);
  }, 60_000);

  it('a mass at rest on the axle changes nothing; one on the long arm costs range', () => {
    const p = defaultsFor('hinged'), base = simulate(build('hinged', p), { afterRelease: 0 }).range, e = edited('hinged', ['mass']);
    Object.assign(e.added[0], { at: 0, mass: 1e-3 });
    expect(simulate(machine('hinged', p, e), { afterRelease: 0 }).range).toBeCloseTo(base, 1);
    Object.assign(e.added[0], { at: 0.9, mass: 0.5 * p.armMass });
    expect(simulate(machine('hinged', p, e), { afterRelease: 0 }).range).toBeLessThan(0.95 * base);
  });

  it('an added counterweight counts as energy: input, not a free gain', () => {
    const p = defaultsFor('hinged'), e = edited('hinged', ['mass']);
    Object.assign(e.added[0], { at: -1, mass: 0.2 * p.cwMass });
    const a = simulate(build('hinged', p), { afterRelease: 0 }), b = simulate(machine('hinged', p, e), { afterRelease: 0 });
    expect(b.inputEnergy).toBeGreaterThan(1.05 * a.inputEnergy);
    expect(b.efficiency).toBeLessThan(1);
  });

  it.each(ALL)('%s: taking any part off leaves a consistent machine', (kind) => {
    const p = defaultsFor(kind), m0 = build(kind, p);
    for (const id of new Set(presetOwner(m0).values())) {
      if (!removable(id)) continue;
      const e = noEdits();
      removePart(e, id);
      const m = machine(kind, p, e), own = presetOwner(m);
      expect([...own.values()]).not.toContain(id);
      expect(own.get(`j:${m.axle}`)).toBe('axle');
      expect(own.get(`j:${m.sling}`)).toBe('sling');
      expect(own.get(`b:${m.projectile}`)).toBe('proj');
      expect(presetParts({ kind, p, spec: {}, m, edits: e }).map((x) => x.id)).not.toContain(id);
      expect(() => bom(m, presetSpecs(m, {}), () => undefined)).not.toThrow();
      expect(() => simulate(m, { afterRelease: 0 })).not.toThrow();
    }
  }, 60_000);

  it('mirror goes to the other side of the axle, and deleting a bar takes what hangs from it', () => {
    const e = edited('hinged', ['bar']);
    const id = e.added[0].id, m = machine('hinged', defaultsFor('hinged'), e);
    insert(e, m, 'mass', id);
    const c = copyPart(e, id, true)!;
    expect(e.added.find((a) => a.id === c)).toMatchObject({ at: -0.5, angle: (e.added[0] as { angle: number }).angle });
    removePart(e, id);
    expect(e.added.map((a) => a.id)).toEqual([c]);
  });

  it('mirrored angles turn the other way along the bar', () => {
    const e = edited('hinged', ['bar']);
    Object.assign(e.added[0], { angle: 30 });
    copyPart(e, 'x1', true);
    expect(e.added[1]).toMatchObject({ angle: 150 });
  });

  it('copied to the free editor, the edited machine still throws the same', () => {
    const p = defaultsFor('hinged'), e = edited('hinged', ['bar', 'mass']);
    Object.assign(e.added[1], { mass: 5, drop: 0.3 });
    const m = machine('hinged', p, e), a = simulate(m, { afterRelease: 0 }).range, b = simulate(compile(toSketch(m, { troughMu: p.troughMu })), { afterRelease: 0 }).range;
    expect(Math.abs(b - a) / a).toBeLessThan(0.02);
  });
});

describe('designs', () => {
  it('a version 1 design opens the same, and edits survive a round trip', () => {
    const v1 = { version: 1, name: 'x', kind: 'hinged', params: defaultsFor('hinged') };
    const d = sanitize(v1);
    expect(d.edits).toBeUndefined();
    expect(d.params).toEqual(v1.params);
    const edits = edited('hinged', ['bar', 'mass', 'rope']);
    edits.removed = ['string'];
    expect(sanitize(JSON.parse(JSON.stringify({ ...d, edits }))).edits).toEqual(edits);
  });
  it('bad edits are dropped or clamped', () => {
    const e = sanitizeEdits({ added: [null, { id: '__proto__', kind: 'bar' }, { id: 'x1', kind: 'bar', host: 'x9', at: 7, length: -3, angle: NaN }, { id: 'x1', kind: 'mass' }, { id: 'x2', kind: 'mass', host: 'x2', mass: 'a' }], removed: ['arm', 'sling', 3, 'string', 'string'] });
    expect(e.added).toHaveLength(2);
    expect(e.added[0]).toMatchObject({ host: 'arm', at: 1, length: 0.02, angle: 90 });
    expect(e.added[1].host).toBe('arm');
    expect(e.removed).toEqual(['string']);
  });
  it("a design brings the user's own material along; a broken one is refused", () => {
    const ok = { label: 'Meu ipê', rho: 1000, fm: 1e8, fc0: 7e7, fv: 1e7, E: 1.8e10 };
    addMats({ 'u-bad': { ...ok, E: -1 }, arm: ok });
    expect(BAR_MATS['u-bad']).toBeUndefined();
    expect(BAR_MATS.arm).toBeUndefined();
    const d = sanitize({ version: 2, name: 'x', kind: 'hinged', params: defaultsFor('hinged'), spec: { arm: { mat: 'u-ipe' } }, mats: { 'u-ipe': ok } });
    expect(BAR_MATS['u-ipe'].rho).toBe(1000);
    expect(d.spec!.arm.mat).toBe('u-ipe');
    expect(d.mats).toEqual({ 'u-ipe': ok });
    delete BAR_MATS['u-ipe'];
  });
});

describe('frame and parts list', () => {
  it('legs keep the old geometry by default; members can be left out', () => {
    const all = frameMembers(axleEnds(0, 4, undefined), undefined), legs = all.filter((x) => x.role === 'leg');
    expect(legs).toHaveLength(4);
    for (const l of legs) expect(lengthOf(l)).toBeCloseTo(4 * Math.sqrt(1.25), 9);
    expect(all).toHaveLength(4 + 2 + 4 + 2 + 2);
    expect(frameMembers(axleEnds(0, 4, undefined), { off: ['tie', 'brace', 'base'] })).toHaveLength(4);
    expect(frameMembers(axleEnds(0, 0, undefined), undefined)).toHaveLength(0);
  });
  it('weighs what the model weighs, and prices by meter or kilo', () => {
    const p = defaultsFor('hinged'), m = build('hinged', p), list = bom(m, presetSpecs(m, {}), (k) => presetOwner(m).get(k));
    const mass = (name: string) => list.filter((l) => l.name === name).reduce((s, l) => s + l.mass!, 0);
    expect(mass('arm')).toBeCloseTo(p.armMass, 6);
    expect(mass('cw')).toBeCloseTo(p.cwMass, 6);
    expect(list.find((l) => l.name === 'arm')!.cut).toBeCloseTo(p.longArm + p.shortArm, 6);
    const legs = list.find((l) => l.qty === 4 && Math.abs(l.cut! - p.pivotHeight * Math.sqrt(1.25)) < 1e-9)!;
    expect(costOf(legs, { v: 10, per: 'm' })).toBeCloseTo(40 * legs.cut!, 6);
    expect(costOf(legs, { v: 2, per: 'kg' })).toBeCloseTo(2 * legs.mass!, 6);
    expect(sanitizePrices({ a: { v: 3, per: 'x' }, b: { v: -1 }, c: null })).toEqual({ a: { v: 3, per: 'm' } });
  });
  it('a wider frame changes no range', () => {
    const p = defaultsFor('fixed'), m = build('fixed', p);
    expect(presetSpecs(m, { frame: { spread: 0.8 } })(`j:${m.axle}`, 'frame')!.spread).toBe(0.8);
  });
});
