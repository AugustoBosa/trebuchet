// Mesh of one bar with its real section and, where it fits, the hole the axle goes through: 20-node hexahedra.
// x along the bar (0 at its center), y in the plane of the throw, z across. The planar shot loads both sides alike, so
// only the z ≥ 0 half is meshed (uz = 0 on z = 0) and mirrored on display.
import { section, type PartSpec } from '../materials';

export interface Bar { L: number; sec: PartSpec; hole?: { x: number; r: number } }
export interface Mesh {
  p: Float64Array; // x, y, z of each node, sorted along x (keeps the stiffness matrix's profile thin)
  el: Int32Array; // 20 nodes per element
  bore: number[]; // elements whose face 0,4,3,7 side (η = −1) is the hole's wall
  outer: Int32Array; // 8 nodes per outer face (4 corners, then 4 mid-sides), the cut z = 0 left out
  depth: number; // from the bar's axis to its top
}

// nodes of the reference cube: 8 corners, then 12 mid-edges
export const REF: [number, number, number][] = [
  [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1],
  [0, -1, -1], [1, 0, -1], [0, 1, -1], [-1, 0, -1], [0, -1, 1], [1, 0, 1], [0, 1, 1], [-1, 0, 1], [-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0],
];
const MIRROR = REF.map(([a, b, c]) => REF.findIndex((r) => r[0] === -a && r[1] === b && r[2] === c)); // the same element with ξ reversed
const FACES = [0, 1, 2].flatMap((ax) => [-1, 1].map((s) => {
  const [u, v] = [0, 1, 2].filter((k) => k !== ax), on = (a: number, b: number) => REF.findIndex((r) => r[ax] === s && r[u] === a && r[v] === b);
  return [on(-1, -1), on(1, -1), on(1, 1), on(-1, 1), on(0, -1), on(1, 0), on(0, 1), on(-1, 0)];
}));

// half the depth that is free for a hole: inside the walls of a tube
export const inner = (sec: PartSpec) => {
  const s = section(sec), R = s.depth / 2, tube = sec.shape === 'rtube' || sec.shape === 'ctube';
  return tube ? R - Math.min(sec.t ?? 0.002, 0.45 * R) : R;
};
export const holeFits = (b: Bar) => !!b.hole && b.hole.r > 0 && b.hole.r <= 0.7 * inner(b.sec) && Math.abs(b.hole.x) + inner(b.sec) < b.L / 2;

type XY = (s: number, t: number) => [number, number];
export function meshBar(b: Bar, fine = 1): Mesh {
  const { sec, L } = b, S = section(sec), shape = sec.shape ?? 'rect', R = S.depth / 2, Hi = inner(sec), t = R - Hi;
  const circle = shape === 'round' || shape === 'ctube', tube = shape === 'rtube' || shape === 'ctube';
  const B = circle ? R : (sec.b ?? 0.05) / 2, Bi = B - t;
  const Ri = Hi, top = shape === 'round' ? 0.995 * R : shape === 'ctube' ? R - 0.05 * t : R; // a round top ends in a narrow flat: no elements of zero width
  const a = shape === 'round' ? top : Hi; // half side of the square block around the hole
  const zo = (y: number) => (circle ? Math.sqrt(Math.max(0, R * R - y * y)) : B);
  const zi = (y: number) => (shape === 'ctube' ? Math.sqrt(Math.max(0, Ri * Ri - y * y)) : Bi);
  const th = shape === 'round' ? Math.asin(0.995) : Math.PI / 2;
  const Y = (v: number) => (circle ? (shape === 'round' ? R : Ri) * Math.sin(th * v) : a * v); // even steps of the angle on a round section
  const n = 4 * fine, nz = 2 * fine;
  const hole = holeFits(b) ? b.hole! : undefined;

  const ids = new Map<string, number>(), pts: number[] = [], el: number[] = [], bore: number[] = [], q = 1e6 / R;
  const node = (x: number, y: number, z: number) => {
    const k = `${Math.round(x * q)},${Math.round(y * q)},${Math.round(z * q)}`;
    let i = ids.get(k);
    if (i === undefined) ids.set(k, (i = pts.push(x, y, z) / 3 - 1));
    return i;
  };
  // one element from the plane patch xy over [s0,s1] × [t0,t1] and the depth from z0(y) to z1(y)
  const hexa = (xy: XY, s0: number, s1: number, t0: number, t1: number, z0: (y: number) => number, z1: (y: number) => number, wall = false) => {
    let e = REF.map(([u, v, w]) => {
      const [x, y] = xy(s0 + ((s1 - s0) * (u + 1)) / 2, t0 + ((t1 - t0) * (v + 1)) / 2), lo = z0(y);
      return node(x, y, lo + ((z1(y) - lo) * (w + 1)) / 2);
    });
    const P = (i: number) => pts.slice(3 * e[i], 3 * e[i] + 2), [A, C, D] = [P(0), P(1), P(3)];
    if ((C[0] - A[0]) * (D[1] - A[1]) - (C[1] - A[1]) * (D[0] - A[0]) < 0) e = MIRROR.map((k) => e[k]);
    if (wall) bore.push(el.length / 20);
    el.push(...e);
  };
  const layers = (lo: (y: number) => number, hi: (y: number) => number, k: number, f: (a: (y: number) => number, b: (y: number) => number) => void) => {
    for (let i = 0; i < k; i++) f((y) => lo(y) + ((hi(y) - lo(y)) * i) / k, (y) => lo(y) + ((hi(y) - lo(y)) * (i + 1)) / k);
  };
  const zero = () => 0;
  // the part between the walls (all of a solid bar), and a tube's top and bottom walls
  const core = (xy: XY, s0: number, s1: number, t0: number, t1: number, wall = false) => layers(tube ? zi : zero, zo, shape === 'rtube' ? fine : nz, (p, r) => hexa(xy, s0, s1, t0, t1, p, r, wall));
  const caps = (x0: number, x1: number) => {
    if (!tube) return;
    for (const s of [-1, 1]) for (let i = 0; i < fine; i++) {
      const y = (k: number) => s * (Hi + ((top - Hi) * k) / fine), xy: XY = (u, v) => [u, v];
      if (shape === 'ctube') layers(zero, zo, nz, (p, r) => hexa(xy, x0, x1, y(i), y(i + 1), p, r));
      else layers(zero, zi, nz, (p, r) => hexa(xy, x0, x1, y(i), y(i + 1), p, r)), layers(zi, zo, fine, (p, r) => hexa(xy, x0, x1, y(i), y(i + 1), p, r));
    }
  };
  const strip = (x0: number, x1: number) => {
    const nx = Math.max(1, Math.min(120 * fine, Math.ceil(((x1 - x0) * fine) / (2 * R))));
    for (let i = 0; i < nx; i++) {
      const u0 = x0 + ((x1 - x0) * i) / nx, u1 = x0 + ((x1 - x0) * (i + 1)) / nx;
      for (let j = 0; j < n; j++) core((s, v) => [s, Y(v)], u0, u1, -1 + (2 * j) / n, -1 + (2 * (j + 1)) / n);
      caps(u0, u1);
    }
  };
  if (!hole) strip(-L / 2, L / 2);
  else {
    // rings in geometric progression, each at most half as wide again as the radius it starts from
    const q = a / hole.r, nr = fine * Math.max(2, Math.ceil(Math.log(q) / Math.log(1.5)));
    strip(-L / 2, hole.x - a);
    // four sides of the square, each point tied to its angle on the hole
    for (let side = 0; side < 4; side++) for (let j = 0; j < n; j++) for (let k = 0; k < nr; k++) {
      const xy: XY = (v, g) => {
        const [cx, cy] = [[1, v], [-v, 1], [-1, -v], [v, -1]][side], ang = (Math.PI / 4) * (2 * side + v), f = (q ** g - 1) / (q - 1);
        const h = [hole.x + hole.r * Math.cos(ang), hole.r * Math.sin(ang)], o = [hole.x + a * cx, Y(cy)];
        return [h[0] + f * (o[0] - h[0]), h[1] + f * (o[1] - h[1])];
      };
      core(xy, -1 + (2 * j) / n, -1 + (2 * (j + 1)) / n, k / nr, (k + 1) / nr, k === 0);
    }
    for (let i = 0; i < n; i++) caps(hole.x + a * (-1 + (2 * i) / n), hole.x + a * (-1 + (2 * (i + 1)) / n));
    strip(hole.x + a, L / 2);
  }

  // nodes in order of x
  const N = pts.length / 3, order = Array.from({ length: N }, (_, i) => i).sort((i, j) => pts[3 * i] - pts[3 * j] || pts[3 * i + 1] - pts[3 * j + 1]);
  const to = new Int32Array(N), p = new Float64Array(3 * N);
  order.forEach((old, i) => ((to[old] = i), p.set(pts.slice(3 * old, 3 * old + 3), 3 * i)));
  const E = Int32Array.from(el, (i) => to[i]);
  const seen = new Map<string, number[] | null>();
  for (let e = 0; e < E.length; e += 20) for (const f of FACES) {
    const ns = f.map((k) => E[e + k]), key = ns.slice(0, 4).sort((x, y) => x - y).join();
    seen.set(key, seen.has(key) ? null : ns);
  }
  const outer = [...seen.values()].filter((f): f is number[] => !!f && !f.every((i) => Math.abs(p[3 * i + 2]) < 1e-9 * R));
  return { p, el: E, bore, outer: Int32Array.from(outer.flat()), depth: R };
}
