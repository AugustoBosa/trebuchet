// Linear elastic finite elements for one bar: 20-node hexahedra with 2×2×2 integration, solved directly.
// Direct instead of iterative: a bar 60 times longer than deep makes conjugate gradients crawl, while its matrix,
// ordered along the bar, has a thin profile that Cholesky factors in about a second.
import { meshBar, REF, type Bar, type Mesh } from './mesh';

export interface Elastic { E: [number, number, number]; G: [number, number, number]; nu: [number, number, number] } // x y z; xy yz zx; xy yz xz
// von Mises against `metal`, or Tsai-Hill for wood: along the grain, across it (tension, compression), shear
export type Limits = { metal: number } | { X: number; Yt: number; Yc: number; S: number };
// a slice of the bar with the force and couple acting on it (at its middle), bar axes
export interface Slice { x: number; w: number; fx: number; fy: number; c: number }
export interface FeaJob { bar: Bar; mat: Elastic; lim: Limits; slices: Slice[]; pin?: { fx: number; fy: number }; fine?: number }
export interface Peak { fs: number; x: number; y: number; z: number }
export interface FeaResult {
  mesh: Mesh; u: Float64Array; use: Float32Array; // use: utilization at each node (1 = the limit)
  s: Float64Array; // σx σy σz τxy τyz τzx at each node
  worst: Peak; rest?: Peak; // rest: away from the hole
  sag: number; // the largest displacement across the bar, against the line through its ends
  elements: number;
  volume: number; // of the whole bar
}

export const isotropic = (E: number, nu = 0.3): Elastic => { const G = E / (2 * (1 + nu)); return { E: [E, E, E], G: [G, G, G], nu: [nu, nu, nu] }; };
// x along the grain, y radial, z tangential. Ratios of a typical hardwood (yellow-poplar, Wood Handbook FPL-GTR-190
// table 5-1): the species sheets give only the stiffness along the grain, so these are estimates
export const woodLike = (E: number): Elastic => ({ E: [E, 0.092 * E, 0.043 * E], G: [0.075 * E, 0.011 * E, 0.069 * E], nu: [0.318, 0.703, 0.392] });

export function utilization(l: Limits, s: ArrayLike<number>, o = 0): number {
  const [x, y, z, xy, yz, zx] = [s[o], s[o + 1], s[o + 2], s[o + 3], s[o + 4], s[o + 5]];
  if ('metal' in l) return Math.sqrt(((x - y) ** 2 + (y - z) ** 2 + (z - x) ** 2) / 2 + 3 * (xy * xy + yz * yz + zx * zx)) / l.metal;
  const X2 = 1 / l.X ** 2, Yy = 1 / (y > 0 ? l.Yt : l.Yc) ** 2, Yz = 1 / (z > 0 ? l.Yt : l.Yc) ** 2;
  return Math.sqrt(Math.max(0, x * x * X2 + y * y * Yy + z * z * Yz - X2 * x * (y + z) - (Yy + Yz - X2) * y * z + (xy * xy + yz * yz + zx * zx) / l.S ** 2));
}

// stiffness matrix of the material, stresses ordered σx σy σz τxy τyz τzx
function moduli({ E, G, nu }: Elastic): number[][] {
  const a = 1 / E[0], b = 1 / E[1], c = 1 / E[2], d = -nu[0] / E[0], e = -nu[1] / E[1], f = -nu[2] / E[0]; // compliance: d = xy, e = yz, f = xz
  const det = a * (b * c - e * e) - d * (d * c - e * f) + f * (d * e - b * f), D = Array.from({ length: 6 }, () => [0, 0, 0, 0, 0, 0]);
  D[0][0] = (b * c - e * e) / det; D[1][1] = (a * c - f * f) / det; D[2][2] = (a * b - d * d) / det;
  D[0][1] = D[1][0] = (f * e - d * c) / det; D[0][2] = D[2][0] = (d * e - b * f) / det; D[1][2] = D[2][1] = (d * f - a * e) / det;
  D[3][3] = G[0]; D[4][4] = G[1]; D[5][5] = G[2];
  return D;
}

// shape functions of the 20-node brick and their derivatives, 4 numbers per node
function shapes(x: number, y: number, z: number): Float64Array {
  const o = new Float64Array(80);
  REF.forEach(([a, b, c], i) => {
    const A = 1 + a * x, B = 1 + b * y, C = 1 + c * z;
    if (i < 8) {
      const k = a * x + b * y + c * z - 2;
      o.set([(A * B * C * k) / 8, (a * B * C * (k + A)) / 8, (b * A * C * (k + B)) / 8, (c * A * B * (k + C)) / 8], 4 * i);
    } else if (!a) o.set([((1 - x * x) * B * C) / 4, (-2 * x * B * C) / 4, ((1 - x * x) * b * C) / 4, ((1 - x * x) * B * c) / 4], 4 * i);
    else if (!b) o.set([((1 - y * y) * A * C) / 4, ((1 - y * y) * a * C) / 4, (-2 * y * A * C) / 4, ((1 - y * y) * A * c) / 4], 4 * i);
    else o.set([((1 - z * z) * A * B) / 4, ((1 - z * z) * a * B) / 4, ((1 - z * z) * A * b) / 4, (-2 * z * A * B) / 4], 4 * i);
  });
  return o;
}
const g2 = 1 / Math.sqrt(3), g3 = Math.sqrt(0.6);
const GP = [-g2, g2].flatMap((z) => [-g2, g2].flatMap((y) => [-g2, g2].map((x): [number, number, number] => [x, y, z])));
const SH = GP.map((g) => shapes(...g));
const FACE = [[-g3, 5 / 9], [0, 8 / 9], [g3, 5 / 9]].flatMap(([x, a], _, all) => all.map(([z, b]) => ({ w: a * b, sh: shapes(x, -1, z) }))); // on η = −1, the hole's wall
// Gauss-point values → the element's nodes (trilinear)
const OUT = REF.map(([a, b, c]) => GP.map(([x, y, z]) => ((1 + 3 * a * x) * (1 + 3 * b * y) * (1 + 3 * c * z)) / 8));

export type Fix = (x: number, y: number, z: number) => [boolean, boolean, boolean];
type Field = (x: number, y: number) => [number, number]; // force per volume

export function solve(job: FeaJob, extra: { fix?: Fix; body?: Field } = {}): FeaResult {
  const mesh = meshBar(job.bar, job.fine), { p, el } = mesh, N = p.length / 3, ne = el.length / 20, n = 3 * N;
  const D = moduli(job.mat);

  // geometry at every integration point: derivatives in x y z, volume, position
  const dN = new Float64Array(ne * 8 * 60), vol = new Float64Array(ne * 8), at = new Float64Array(ne * 16);
  for (let e = 0; e < ne; e++) for (let g = 0; g < 8; g++) {
    const sh = SH[g], J = [0, 0, 0, 0, 0, 0, 0, 0, 0], o = e * 8 + g;
    for (let i = 0; i < 20; i++) {
      const k = 3 * el[20 * e + i];
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) J[3 * r + c] += sh[4 * i + 1 + r] * p[k + c];
      (at[2 * o] += sh[4 * i] * p[k]), (at[2 * o + 1] += sh[4 * i] * p[k + 1]);
    }
    const [a, b, c, d, f, h, k, l, m] = J, det = a * (f * m - h * l) - b * (d * m - h * k) + c * (d * l - f * k);
    if (!(det > 0)) throw new Error('mesh');
    vol[o] = det;
    const I = [f * m - h * l, c * l - b * m, b * h - c * f, h * k - d * m, a * m - c * k, c * d - a * h, d * l - f * k, b * k - a * l, a * f - b * d];
    for (let i = 0; i < 20; i++) for (let r = 0; r < 3; r++) dN[(o * 20 + i) * 3 + r] = (I[3 * r] * sh[4 * i + 1] + I[3 * r + 1] * sh[4 * i + 2] + I[3 * r + 2] * sh[4 * i + 3]) / det;
  }

  // --- loads
  const F = new Float64Array(n);
  const spread = (field: Field) => {
    for (let o = 0; o < ne * 8; o++) {
      const [bx, by] = field(at[2 * o], at[2 * o + 1]);
      if (!bx && !by) continue;
      const e = o >> 3, sh = SH[o & 7];
      for (let i = 0; i < 20; i++) { const k = 3 * el[20 * e + i], w = sh[4 * i] * vol[o]; (F[k] += bx * w), (F[k + 1] += by * w); }
    }
  };
  // volume, first and second moments of the part of the bar a kernel keeps
  const moments = (keep: (x: number) => boolean) => {
    let V = 0, X = 0, Q = 0;
    for (let o = 0; o < ne * 8; o++) if (keep(at[2 * o])) (V += vol[o]), (X += at[2 * o] * vol[o]), (Q += at[2 * o + 1] ** 2 * vol[o]);
    return { V, X: X / V, Q };
  };
  const slot = Math.max(...Array.from({ length: ne }, (_, e) => at[16 * e + 2] - at[16 * e])) || 0; // widest gap between points: a slice must catch some
  for (const s of job.slices) {
    const half = Math.max(s.w / 2, slot), keep = (x: number) => Math.abs(x - s.x) <= half, m = moments(keep);
    if (!m.V) continue;
    const c = s.c / 2 - (s.fy / 2) * (m.X - s.x); // half the bar takes half the load; what the kernel shifts, the couple puts back
    spread((x, y) => (keep(x) ? [s.fx / 2 / m.V - (c * y) / m.Q, s.fy / 2 / m.V] : [0, 0]));
  }
  if (extra.body) spread(extra.body);
  // the axle pushes on the side of the hole it bears against: pressure ∝ cos of the angle to the force
  if (job.pin && mesh.bore.length) {
    const x0 = job.bar.hole!.x, P = Math.hypot(job.pin.fx, job.pin.fy), d = [job.pin.fx / (P || 1), job.pin.fy / (P || 1)], f = new Float64Array(n);
    let got = 0;
    for (const e of mesh.bore) for (const { w, sh } of FACE) {
      const T = [0, 0, 0, 0, 0, 0], X = [0, 0];
      for (let i = 0; i < 20; i++) {
        const k = 3 * el[20 * e + i];
        for (let c = 0; c < 3; c++) (T[c] += sh[4 * i + 1] * p[k + c]), (T[3 + c] += sh[4 * i + 3] * p[k + c]);
        (X[0] += sh[4 * i] * p[k]), (X[1] += sh[4 * i] * p[k + 1]);
      }
      const area = Math.hypot(T[1] * T[5] - T[2] * T[4], T[2] * T[3] - T[0] * T[5], T[0] * T[4] - T[1] * T[3]) * w, r = Math.hypot(X[0] - x0, X[1]);
      const nx = (X[0] - x0) / r, ny = X[1] / r, cos = Math.max(0, nx * d[0] + ny * d[1]);
      got += cos * cos * area;
      for (let i = 0; i < 20; i++) { const k = 3 * el[20 * e + i], q = sh[4 * i] * cos * area; (f[k] += q * nx), (f[k + 1] += q * ny); }
    }
    if (P) f.forEach((v, i) => (F[i] += (v * P) / 2 / got));
  }
  // free bar: whatever imbalance rounding left becomes a rigid acceleration, so the supports below carry nothing
  if (!extra.fix) {
    let Rx = 0, Ry = 0, Mz = 0, V = 0, X = 0;
    for (let i = 0; i < N; i++) (Rx += F[3 * i]), (Ry += F[3 * i + 1]), (Mz += p[3 * i] * F[3 * i + 1] - p[3 * i + 1] * F[3 * i]);
    vol.forEach((v, o) => ((V += v), (X += v * at[2 * o])));
    X /= V;
    let I = 0;
    vol.forEach((v, o) => (I += v * ((at[2 * o] - X) ** 2 + at[2 * o + 1] ** 2)));
    const al = (Mz - X * Ry) / I;
    spread((x, y) => [-Rx / V + al * y, -Ry / V - al * (x - X)]);
  }

  // --- supports: the mirror plane, and just enough to stop a free bar from drifting
  const fixed = new Uint8Array(n), near = (x: number) => { let b = 0; for (let i = 1; i < N; i++) if (Math.hypot(p[3 * i] - x, p[3 * i + 1], p[3 * i + 2]) < Math.hypot(p[3 * b] - x, p[3 * b + 1], p[3 * b + 2])) b = i; return b; };
  for (let i = 0; i < N; i++) {
    if (p[3 * i + 2] < 1e-9 * mesh.depth) fixed[3 * i + 2] = 1;
    extra.fix?.(p[3 * i], p[3 * i + 1], p[3 * i + 2]).forEach((f, c) => f && (fixed[3 * i + c] = 1));
  }
  const ends = [near(-job.bar.L / 2), near(job.bar.L / 2)];
  if (!extra.fix) fixed[3 * ends[0]] = fixed[3 * ends[0] + 1] = fixed[3 * ends[1] + 1] = 1;

  // --- stiffness in profile storage: row i keeps columns first[i]..i
  const first = Int32Array.from({ length: n }, (_, i) => i);
  for (let e = 0; e < ne; e++) {
    let lo = N;
    for (let i = 0; i < 20; i++) lo = Math.min(lo, el[20 * e + i]);
    for (let i = 0; i < 20; i++) for (let c = 0; c < 3; c++) first[3 * el[20 * e + i] + c] = Math.min(first[3 * el[20 * e + i] + c], 3 * lo);
  }
  const row = new Float64Array(n + 1); // offset of column 0 of each row
  let size = 0;
  for (let i = 0; i < n; i++) (row[i] = size - first[i]), (size += i - first[i] + 1);
  const K = new Float64Array(size), DB = new Float64Array(18);
  const iso = (i: number, o: number) => { // D·B of one node: 6 stresses × 3 displacements
    const [x, y, z] = [dN[(o * 20 + i) * 3], dN[(o * 20 + i) * 3 + 1], dN[(o * 20 + i) * 3 + 2]];
    for (let r = 0; r < 3; r++) (DB[3 * r] = D[r][0] * x), (DB[3 * r + 1] = D[r][1] * y), (DB[3 * r + 2] = D[r][2] * z);
    DB.fill(0, 9);
    (DB[9] = D[3][3] * y), (DB[10] = D[3][3] * x), (DB[13] = D[4][4] * z), (DB[14] = D[4][4] * y), (DB[15] = D[5][5] * z), (DB[17] = D[5][5] * x);
  };
  for (let o = 0; o < ne * 8; o++) {
    const e = o >> 3, w = vol[o];
    for (let j = 0; j < 20; j++) {
      iso(j, o);
      const J = 3 * el[20 * e + j];
      for (let i = 0; i < 20; i++) {
        const I = 3 * el[20 * e + i];
        if (I < J) continue;
        const x = dN[(o * 20 + i) * 3] * w, y = dN[(o * 20 + i) * 3 + 1] * w, z = dN[(o * 20 + i) * 3 + 2] * w;
        for (let c = 0; c < 3; c++) {
          if (J + c <= I) K[row[I] + J + c] += x * DB[c] + y * DB[9 + c] + z * DB[15 + c];
          if (J + c <= I + 1) K[row[I + 1] + J + c] += y * DB[3 + c] + x * DB[9 + c] + z * DB[12 + c];
          K[row[I + 2] + J + c] += z * DB[6 + c] + y * DB[12 + c] + x * DB[15 + c];
        }
      }
    }
  }
  const u = F.slice();
  for (let i = 0; i < n; i++) {
    if (fixed[i]) (u[i] = 0), K.fill(0, row[i] + first[i], row[i] + i), (K[row[i] + i] = 1);
    else for (let j = first[i]; j < i; j++) if (fixed[j]) K[row[i] + j] = 0;
  }
  // Cholesky, row by row
  for (let i = 0; i < n; i++) {
    const ri = row[i], fi = first[i];
    for (let j = fi; j < i; j++) {
      const rj = row[j];
      let s = K[ri + j];
      for (let k = Math.max(fi, first[j]); k < j; k++) s -= K[ri + k] * K[rj + k];
      K[ri + j] = s / K[rj + j];
    }
    let s = K[ri + i];
    for (let k = fi; k < i; k++) s -= K[ri + k] ** 2;
    if (!(s > 0)) throw new Error('singular');
    K[ri + i] = Math.sqrt(s);
    let b = u[i];
    for (let k = fi; k < i; k++) b -= K[ri + k] * u[k];
    u[i] = b / K[ri + i];
  }
  for (let i = n - 1; i >= 0; i--) {
    u[i] /= K[row[i] + i];
    for (let k = first[i]; k < i; k++) u[k] -= K[row[i] + k] * u[i];
  }

  // --- stresses: at the integration points, carried to the nodes and averaged there
  const s = new Float64Array(6 * N), cnt = new Uint16Array(N);
  for (let e = 0; e < ne; e++) {
    const sg = GP.map((_, g) => {
      const t = [0, 0, 0, 0, 0, 0];
      for (let i = 0; i < 20; i++) { iso(i, e * 8 + g); const k = 3 * el[20 * e + i]; for (let r = 0; r < 6; r++) t[r] += DB[3 * r] * u[k] + DB[3 * r + 1] * u[k + 1] + DB[3 * r + 2] * u[k + 2]; }
      return t;
    });
    for (let i = 0; i < 20; i++) { const k = el[20 * e + i]; cnt[k]++; for (let r = 0; r < 6; r++) for (let g = 0; g < 8; g++) s[6 * k + r] += OUT[i][g] * sg[g][r]; }
  }
  for (let i = 0; i < N; i++) for (let r = 0; r < 6; r++) s[6 * i + r] /= cnt[i];

  const use = new Float32Array(N), hole = mesh.bore.length ? job.bar.hole! : undefined;
  let w = 0, rest = -1, sag = 0;
  const uy = (i: number) => u[3 * i + 1], x0 = p[3 * ends[0]], span = p[3 * ends[1]] - x0;
  for (let i = 0; i < N; i++) {
    use[i] = utilization(job.lim, s, 6 * i);
    if (use[i] > use[w]) w = i;
    if (hole && Math.hypot(p[3 * i] - hole.x, p[3 * i + 1]) > 2 * hole.r && (rest < 0 || use[i] > use[rest])) rest = i;
    const line = uy(ends[0]) + ((uy(ends[1]) - uy(ends[0])) * (p[3 * i] - x0)) / span;
    sag = Math.max(sag, Math.abs(uy(i) - line));
  }
  const peak = (i: number): Peak => ({ fs: 1 / use[i], x: p[3 * i], y: p[3 * i + 1], z: p[3 * i + 2] });
  return { mesh, u, s, use, worst: peak(w), ...(rest >= 0 ? { rest: peak(rest) } : {}), sag, elements: ne, volume: 2 * vol.reduce((t, v) => t + v, 0) };
}

// The slices that make a bar's N, V and M (positions k along it), as the forces and couples that produce them.
// pinX: the force of the slice there goes to the hole's wall instead of being spread over the section.
export function slicesOf(q: { x: ArrayLike<number>; N: ArrayLike<number>; V: ArrayLike<number>; M: ArrayLike<number> }, factor = 1, pinX?: number): { slices: Slice[]; pin?: { fx: number; fy: number } } {
  const K = q.x.length - 1, dx = q.x[1] - q.x[0];
  // what is held at the very start of the bar shows up only as the first section's forces
  const slices: Slice[] = [{ x: q.x[0], w: dx, fx: -q.N[0], fy: -q.V[0], c: -q.M[0] }];
  let pin: { fx: number; fy: number } | undefined;
  for (let k = 0; k < K; k++) {
    const x = (q.x[k] + q.x[k + 1]) / 2, fx = q.N[k] - q.N[k + 1], fy = q.V[k] - q.V[k + 1], c = q.M[k] - q.M[k + 1] - q.V[k + 1] * dx - (fy * dx) / 2;
    if (pinX !== undefined && pinX > q.x[k] + 1e-9 && pinX <= q.x[k + 1] + 1e-9) (pin = { fx: fx * factor, fy: fy * factor }), slices.push({ x, w: dx, fx: 0, fy: 0, c: c - fy * (pinX - x) });
    else slices.push({ x, w: dx, fx, fy, c });
  }
  return { slices: slices.map((s) => ({ ...s, fx: s.fx * factor, fy: s.fy * factor, c: s.c * factor })), ...(pin ? { pin } : {}) };
}
