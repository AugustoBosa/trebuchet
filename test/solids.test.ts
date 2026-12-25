import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { barMat, section, SIZES } from '../src/materials';
import { barGeometry } from '../src/materials3d';
import { presetSpecs } from '../src/parts';
import { build, defaultsFor, KINDS, type Kind } from '../src/presets';
import { CUBE, lookOf } from '../src/solids';

// signed volume of a closed mesh
function volume(g: THREE.BufferGeometry) {
  const p = (g.index ? g.toNonIndexed() : g).getAttribute('position');
  const v = [0, 1, 2].map(() => new THREE.Vector3());
  let V = 0;
  for (let i = 0; i < p.count; i += 3) {
    v.forEach((x, k) => x.fromBufferAttribute(p, i + k));
    V += v[0].dot(v[1].clone().cross(v[2])) / 6;
  }
  return V;
}

describe('drawn solids', () => {
  it.each(SIZES.map((s) => [s.label, s.spec] as const))('%s: the mesh has the volume A·L', (_, spec) => {
    const L = 3, V = volume(barGeometry(spec, L));
    expect(V / (section(spec).A * L)).toBeGreaterThan(0.985); // round sections are 48-sided
    expect(V / (section(spec).A * L)).toBeLessThan(1.001);
  });
  it('the section is drawn with h in the plane of the throw (y) and b across (z)', () => {
    const g = barGeometry({ shape: 'rect', b: 0.06, h: 0.16 }, 2);
    g.computeBoundingBox();
    const s = g.boundingBox!.getSize(new THREE.Vector3());
    [2, 0.16, 0.06].forEach((v, k) => expect(s.getComponent(k)).toBeCloseTo(v, 6));
  });
  it.each(Object.keys(KINDS) as Kind[])('%s: every estimated bar weighs what the solver uses', (kind) => {
    const m = build(kind, defaultsFor(kind)), look = lookOf(m);
    m.bodies.forEach((b, i) => {
      if (b.shape.kind !== 'rod') return;
      expect(section(look(`b:${i}`).sec).A * b.shape.length * barMat(undefined).rho / b.mass).toBeCloseTo(1, 6);
    });
  });
  it('a chosen section and material reach the drawing', () => {
    const m = build('hinged', defaultsFor('hinged'));
    const spec = { arm: { mat: 'aco-1020', shape: 'rtube' as const, b: 0.05, h: 0.1, t: 0.002 }, frame: { mat: 'al-6061', shape: 'round' as const, d: 0.1 } };
    const look = lookOf(m, presetSpecs(m, spec));
    const arm = (m.joints[m.axle] as { a: number }).a;
    expect(look(`b:${arm}`)).toMatchObject({ finish: 'steel', sec: spec.arm });
    expect(look(`j:${m.axle}`, 'frame')).toMatchObject({ finish: 'alu', sec: spec.frame });
    expect(look(`j:${m.axle}`)).toMatchObject({ finish: 'steel' });
  });
  it("the counterweight's box has the sphere's volume", () => expect(CUBE ** 3).toBeCloseTo((4 / 3) * Math.PI, 9));
});
