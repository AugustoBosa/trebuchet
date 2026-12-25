// Frozen results of the 14 machines at their default values, in both solvers: the interface, the parts model and the
// drawings may change, these numbers may not. Update the snapshot only for a deliberate change in the physics.
import { expect, it } from 'vitest';
import { simulate } from '../src/physics/solver';
import { lift } from '../src/physics3d/lift';
import { simulate3 } from '../src/physics3d/solver3';
import { build, defaultsFor, KINDS, type Kind } from '../src/presets';

const n = (v: number) => +v.toPrecision(7);
it.each(Object.keys(KINDS) as Kind[])('%s: range, efficiency and axle peak do not move', (kind) => {
  const m = build(kind, defaultsFor(kind));
  const a = simulate(m, { afterRelease: 0 }), b = simulate3(lift(m), { afterRelease: 0 });
  expect({
    range: n(a.range), efficiency: n(a.efficiency), axle: n(a.peakForce[m.axle]),
    range3: n(b.range), efficiency3: n(b.efficiency), axle3: n(b.peakForce[m.axle]),
  }).toMatchSnapshot();
}, 60_000);
