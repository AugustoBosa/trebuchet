import { describe, expect, it } from 'vitest';
import { solveFrame, type Bar3, type SpaceFrame } from '../src/physics/frame3';

const bar = (a: number, b: number, o: Partial<Bar3> = {}): Bar3 => ({ a, b, E: 200e9, G: 77e9, A: 1e-3, Iy: 2e-7, Iz: 8e-7, J: 5e-7, w: 0, ...o });
const close = (a: number, b: number, tol = 1e-6) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol * Math.max(1e-12, Math.abs(b)));

describe('pórtico espacial', () => {
  it('viga em balanço: PL³/3EI nos dois planos, PL/AE, momento PL no engaste, em qualquer direção', () => {
    for (const dir of [[1, 0, 0], [0.6, 0, 0.8], [0.6, 0.8, 0], [0, 1, 0]] as const) {
      const L = 3, P = 500, f: SpaceFrame = { nodes: [[0, 0, 0], [L * dir[0], L * dir[1], L * dir[2]]], held: ['fix', undefined], bars: [bar(0, 1)] };
      const n = Math.hypot(dir[0], dir[2]);
      const z = n < 1e-6 ? [0, 0, 1] : [-dir[2] / n, 0, dir[0] / n]; // sideways
      const y = [z[1] * dir[2] - z[2] * dir[1], z[2] * dir[0] - z[0] * dir[2], z[0] * dir[1] - z[1] * dir[0]];
      const push = (u: ArrayLike<number>) => solveFrame(f, [{ P: [[1, [P * u[0], P * u[1], P * u[2]]]] }]);
      const tip = (r: ReturnType<typeof push>, u: ArrayLike<number>) => r.d[0][6] * u[0] + r.d[0][7] * u[1] + r.d[0][8] * u[2];
      const a = push(y), b = push(z), c = push(dir);
      close(tip(a, y), (P * L ** 3) / (3 * 200e9 * 8e-7)), close(Math.abs(a.bars[0][0][0].Mz), P * L), close(a.bars[0][0][4].Mz + 1, 1);
      close(tip(b, z), (P * L ** 3) / (3 * 200e9 * 2e-7)), close(Math.abs(b.bars[0][0][0].My), P * L);
      close(tip(c, dir), (P * L) / (200e9 * 1e-3)), close(c.bars[0][0][2].N, P);
    }
  });

  it('peso próprio: balanço com wL²/2 no engaste e wL²/8 no meio', () => {
    const f: SpaceFrame = { nodes: [[0, 1, 0], [4, 1, 0]], held: ['fix', undefined], bars: [bar(0, 1, { w: 100 })] };
    const [c] = solveFrame(f, [{ weight: true }]).bars[0];
    close(Math.abs(c[0].Mz), 800), close(Math.abs(c[2].Mz), 200), close(solveFrame(f, [{ weight: true }]).d[0][7], (-100 * 4 ** 4) / (8 * 200e9 * 8e-7));
  });

  it('treliça de duas barras: forças do equilíbrio do nó', () => {
    const thin = { Iy: 1e-13, Iz: 1e-13, J: 1e-13 }; // no bending stiffness to speak of
    const f: SpaceFrame = { nodes: [[-3, 0, 0], [3, 0, 0], [0, 4, 0]], held: ['fix', 'fix', undefined], bars: [bar(0, 2, thin), bar(1, 2, thin)] };
    const [[l], [r]] = solveFrame(f, [{ P: [[2, [600, -1000, 0]]] }]).bars[0];
    close(l.N, (600 / 0.6 - 1000 / 0.8) / 2, 1e-5), close(r.N, (-600 / 0.6 - 1000 / 0.8) / 2, 1e-5);
  });
});
