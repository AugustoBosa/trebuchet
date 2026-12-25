// Linear elastic space frame (direct stiffness, Euler–Bernoulli bars with 12 degrees of freedom, rigid joints).
// Local axes of a bar: x from a to b; z sideways (x × up); y = z × x, the direction of the section's height h, as the
// 3D view draws it. Iz bends in the local x–y plane, Iy in x–z.
import type { P3 } from '../frame';
import { solve } from './solver';

export interface Bar3 { a: number; b: number; E: number; G: number; A: number; Iy: number; Iz: number; J: number; w: number } // w: weight per meter (N/m)
export interface SpaceFrame { nodes: P3[]; held: ('pin' | 'fix' | undefined)[]; bars: Bar3[] }
export interface LoadCase { P?: [node: number, force: P3][]; weight?: boolean }
export interface Internal { N: number; Vy: number; Vz: number; My: number; Mz: number } // N: + = tension

function axes(p: P3, q: P3): { L: number; R: P3[] } {
  const d: P3 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], L = Math.hypot(...d), x: P3 = [d[0] / L, d[1] / L, d[2] / L];
  const n = Math.hypot(x[0], x[2]), z: P3 = n < 1e-6 ? [0, 0, 1] : [-x[2] / n, 0, x[0] / n];
  return { L, R: [x, [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]], z] };
}
function stiffness(m: Bar3, L: number): number[][] {
  const k = Array.from({ length: 12 }, () => new Array<number>(12).fill(0));
  const put = (i: number, j: number, v: number) => (k[i][j] = k[j][i] = v);
  for (const [i, v] of [[0, (m.E * m.A) / L], [3, (m.G * m.J) / L]]) put(i, i, v), put(i + 6, i + 6, v), put(i, i + 6, -v);
  // bending in x–y (v, θz) and in x–z (w, θy): the same block, the couples with the opposite sign
  for (const [v, r, I, s] of [[1, 5, m.Iz, 1], [2, 4, m.Iy, -1]]) {
    const c = (m.E * I) / L ** 3;
    put(v, v, 12 * c), put(v + 6, v + 6, 12 * c), put(v, v + 6, -12 * c);
    put(v, r, 6 * L * c * s), put(v, r + 6, 6 * L * c * s), put(v + 6, r, -6 * L * c * s), put(v + 6, r + 6, -6 * L * c * s);
    put(r, r, 4 * L * L * c), put(r + 6, r + 6, 4 * L * L * c), put(r, r + 6, 2 * L * L * c);
  }
  return k;
}

// Internal forces at `n` even cuts of every bar, per load case: out[case][bar][cut]; d: node displacements (6 per node).
export function solveFrame(f: SpaceFrame, cases: LoadCase[], n = 5): { d: Float64Array[]; bars: Internal[][][] } {
  const free: number[] = [], at = new Int32Array(6 * f.nodes.length).fill(-1);
  f.nodes.forEach((_, i) => { for (let c = 0; c < 6; c++) if (!f.held[i] || (f.held[i] === 'pin' && c > 2)) (at[6 * i + c] = free.length), free.push(6 * i + c); });
  const K = free.map(() => new Float64Array(free.length));
  const parts = f.bars.map((m) => {
    const { L, R } = axes(f.nodes[m.a], f.nodes[m.b]), k = stiffness(m, L), dof = [m.a, m.b].flatMap((i) => [0, 1, 2, 3, 4, 5].map((c) => 6 * i + c));
    // global = Tᵀ k T, T = R on each of the four triples
    const kT = k.map((row) => row.map((_, j) => [0, 1, 2].reduce((s, q) => s + row[3 * Math.floor(j / 3) + q] * R[q][j % 3], 0)));
    for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) {
      const I = at[dof[i]], J = at[dof[j]];
      if (I >= 0 && J >= 0) for (let q = 0; q < 3; q++) K[I][J] += R[q][i % 3] * kT[3 * Math.floor(i / 3) + q][j];
    }
    const qy = R.map((ax) => -m.w * ax[1]); // own weight in the bar's axes, N/m
    const eq = [(qy[0] * L) / 2, (qy[1] * L) / 2, (qy[2] * L) / 2, 0, (-qy[2] * L * L) / 12, (qy[1] * L * L) / 12, (qy[0] * L) / 2, (qy[1] * L) / 2, (qy[2] * L) / 2, 0, (qy[2] * L * L) / 12, (-qy[1] * L * L) / 12];
    return { L, R, dof, kT, q: qy, eq };
  });
  const out = cases.map((c) => {
    const F = new Float64Array(6 * f.nodes.length), d = new Float64Array(6 * f.nodes.length);
    for (const [i, p] of c.P ?? []) for (let q = 0; q < 3; q++) F[6 * i + q] += p[q];
    if (c.weight) for (const p of parts) for (let i = 0; i < 12; i++) for (let q = 0; q < 3; q++) F[p.dof[i]] += p.R[q][i % 3] * p.eq[3 * Math.floor(i / 3) + q];
    if (free.length) solve(K.map((r) => r.slice()), Float64Array.from(free, (g) => F[g])).forEach((x, i) => (d[free[i]] = x));
    const bars = parts.map((p) => {
      const e = p.kT.map((row, i) => row.reduce((s, v, j) => s + v * d[p.dof[j]], 0) - (c.weight ? p.eq[i] : 0)); // what the nodes do to the bar
      const [qx, qy, qz] = c.weight ? p.q : [0, 0, 0];
      return Array.from({ length: n }, (_, k): Internal => {
        const x = (p.L * k) / (n - 1);
        return { N: -(e[0] + qx * x), Vy: e[1] + qy * x, Vz: e[2] + qz * x, Mz: e[1] * x + (qy * x * x) / 2 - e[5], My: e[2] * x + (qz * x * x) / 2 + e[4] };
      });
    });
    return { d, bars };
  });
  return { d: out.map((o) => o.d), bars: out.map((o) => o.bars) };
}
