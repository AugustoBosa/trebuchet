import { css, fitCanvas, FONT } from './charts';
import { axleEnds, frameMembers, gapOf } from './frame';
import { br } from './labels';
import type { PartSpec } from './materials';
import { camRope } from './physics/constraints';
import type { Mechanism, Vec } from './physics/model';
import type { Result } from './physics/solver';
import { CUBE, cwLook, lookOf, type Finish, type Look, type SpecOf, heat } from './solids';

export interface Bounds {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

// world ↔ screen with y up, fitting the bounds into w×h
export function view(w: number, h: number, b: Bounds) {
  const s = Math.min(w / (b.x1 - b.x0), h / (b.y1 - b.y0));
  const ox = (w - s * (b.x1 - b.x0)) / 2 - s * b.x0;
  const oy = h - (h - s * (b.y1 - b.y0)) / 2 + s * b.y0;
  return {
    s,
    P: (p: Vec): Vec => [ox + s * p[0], oy - s * p[1]],
    W: (x: number, y: number): Vec => [(x - ox) / s, (oy - y) / s],
  };
}
export type View = ReturnType<typeof view>;

export const world = (q: Float64Array, b: number, local: Vec): Vec => {
  const c = Math.cos(q[3 * b + 2]);
  const s = Math.sin(q[3 * b + 2]);
  return [q[3 * b] + c * local[0] - s * local[1], q[3 * b + 1] + s * local[0] + c * local[1]];
};

export function painter(g: CanvasRenderingContext2D, v: View) {
  return {
    line(a: Vec, b: Vec, color: string, width: number, dash: number[] = []) {
      g.setLineDash(dash);
      g.strokeStyle = color;
      g.lineWidth = width;
      g.beginPath(); g.moveTo(...v.P(a)); g.lineTo(...v.P(b)); g.stroke();
      g.setLineDash([]);
    },
    disk(c: Vec, rad: number, color: string) {
      g.fillStyle = color;
      g.beginPath(); g.arc(...v.P(c), Math.max(3, rad * v.s), 0, 2 * Math.PI); g.fill();
    },
  };
}

// --- parts at their real thickness, hatched by material like a section on a drawing sheet
const FILL: Record<Finish, string> = { wood: '#cfa06a', steel: '#a3abb3', alu: '#d3d8dc', stone: '#b5b1a6', rope: '#d8c9a4', cable: '#9aa0a6' };
const EDGE = '#33291f'; // hatch lines: dark on every fill, in both themes
function outlined(g: CanvasRenderingContext2D, pts: Vec[], look: Look, edge: string, width: number) {
  const trace = () => (g.beginPath(), pts.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))), g.closePath());
  g.save();
  g.lineCap = 'butt';
  trace();
  g.fillStyle = FILL[look.finish];
  g.fill();
  const [a, b, , d] = pts, L = Math.hypot(b[0] - a[0], b[1] - a[1]), T = Math.hypot(d[0] - a[0], d[1] - a[1]);
  if (T >= 6 && L > 0) {
    g.clip();
    g.strokeStyle = EDGE;
    g.globalAlpha = 0.4;
    g.lineWidth = 0.7;
    const at = (u: number, v: number): Vec => [a[0] + ((b[0] - a[0]) * u) / L + ((d[0] - a[0]) * v) / T, a[1] + ((b[1] - a[1]) * u) / L + ((d[1] - a[1]) * v) / T];
    g.beginPath();
    if (look.finish === 'wood') for (let v = 3; v < T; v += 3.5) g.moveTo(...at(0, v)), g.lineTo(...at(L, v)); // grain
    else if (look.finish === 'stone') for (let v = 4, k = 0; v < T; v += 6, k++) for (let u = 4 + (k % 2) * 4; u < L; u += 8) g.moveTo(...at(u, v)), g.lineTo(...at(u + 1.5, v + 1.5)); // specks
    else for (let u = -T; u < L; u += look.finish === 'alu' ? 9 : 6) g.moveTo(...at(u, 0)), g.lineTo(...at(u + T, T)); // 45°
    g.stroke();
    const wall = (look.sec.shape === 'rtube' || look.sec.shape === 'ctube') && ((look.sec.t ?? 0.002) / (look.sec.shape === 'ctube' ? look.sec.d! : look.sec.h!)) * T;
    if (wall && wall >= 1.5) { // a tube's inner faces: hidden lines
      g.globalAlpha = 0.9;
      g.setLineDash([5, 3]);
      g.beginPath();
      for (const v of [wall, T - wall]) g.moveTo(...at(0, v)), g.lineTo(...at(L, v));
      g.stroke();
    }
  }
  g.restore();
  trace();
  g.strokeStyle = edge;
  g.lineWidth = width;
  g.lineJoin = 'miter';
  g.stroke();
}
// a bar between two world points; never thinner than 3 px
export function drawBar(g: CanvasRenderingContext2D, v: View, a: Vec, b: Vec, look: Look, edge: string, width = 1, u?: number[]) {
  const A = v.P(a), B = v.P(b), L = Math.hypot(B[0] - A[0], B[1] - A[1]);
  if (L < 1e-6) return;
  const depth = look.sec.shape === 'round' || look.sec.shape === 'ctube' ? look.sec.d : look.sec.h;
  const k = Math.max(3, (depth ?? 0.05) * v.s) / 2 / L, n: Vec = [-(B[1] - A[1]) * k, (B[0] - A[0]) * k];
  outlined(g, [[A[0] - n[0], A[1] - n[1]], [B[0] - n[0], B[1] - n[1]], [B[0] + n[0], B[1] + n[1]], [A[0] + n[0], A[1] + n[1]]], look, edge, width);
  if (!u?.length) return;
  // utilization along it (from a to b)
  const fill = g.createLinearGradient(A[0], A[1], B[0], B[1]);
  u.forEach((x, i) => fill.addColorStop(u.length > 1 ? i / (u.length - 1) : 0, heat(x)));
  g.fillStyle = fill;
  g.strokeStyle = edge;
  g.lineWidth = width;
  g.beginPath(); g.moveTo(A[0] - n[0], A[1] - n[1]); g.lineTo(B[0] - n[0], B[1] - n[1]); g.lineTo(B[0] + n[0], B[1] + n[1]); g.lineTo(A[0] + n[0], A[1] + n[1]); g.closePath(); g.fill(); g.stroke();
}
// a counterweight: a square turned with its body, as big as the real cube
export function drawBox(g: CanvasRenderingContext2D, v: View, c: Vec, angle: number, mass: number, rad: number, edge: string, width = 1) {
  const s = (CUBE * rad) / 2, ca = Math.cos(angle), sa = Math.sin(angle);
  outlined(g, ([[-s, s], [s, s], [s, -s], [-s, -s]] as Vec[]).map(([x, y]) => v.P([c[0] + ca * x - sa * y, c[1] + sa * x + ca * y])), cwLook(mass, rad), edge, width);
}
// an applied load: an arrow of fixed length whose head touches the point it pushes
export const ARROW = 46; // px
export function drawArrow(g: CanvasRenderingContext2D, v: View, p: Vec, F: Vec, color: string, width = 2) {
  const [x, y] = v.P(p), n = Math.hypot(...F) || 1, u: Vec = [F[0] / n, -F[1] / n];
  g.strokeStyle = g.fillStyle = color;
  g.lineWidth = width;
  g.beginPath(); g.moveTo(x - ARROW * u[0], y - ARROW * u[1]); g.lineTo(x - 9 * u[0], y - 9 * u[1]); g.stroke();
  g.beginPath(); g.moveTo(x, y); g.lineTo(x - 11 * u[0] - 5 * u[1], y - 11 * u[1] + 5 * u[0]); g.lineTo(x - 11 * u[0] + 5 * u[1], y - 11 * u[1] - 5 * u[0]); g.closePath(); g.fill();
}
// the ground: its line, and short strokes below it
export function drawGround(g: CanvasRenderingContext2D, v: View, w: number, color: string) {
  const y = v.P([0, 0])[1], off = ((v.P([0, 0])[0] % 12) + 12) % 12; // strokes stay with the ground when it is dragged
  g.save();
  g.strokeStyle = color;
  g.lineWidth = 2;
  g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke();
  g.lineWidth = 1;
  g.globalAlpha = 0.6;
  g.beginPath();
  for (let x = off; x < w + 12; x += 12) g.moveTo(x, y + 1), g.lineTo(x - 8, y + 9);
  g.stroke();
  g.restore();
}

export function flightPos(r: Result, t: number): Vec {
  return r.flight[Math.min(r.flight.length - 1, Math.round((t - r.release!.t) / 1e-3))];
}

// hl: keys of the selected part (b:i body, j:i joint, s:i spring, p:i crew pull), drawn in the accent color;
// broken: the part that failed (red, with a ring where a bar cracked: body + local x)
// under: drawn over the paper and below the machine, in place of the plain ground (film.ts)
export function drawMachine(c: HTMLCanvasElement, m: Mechanism, r: Result, t: number, b: Bounds, hl?: Set<string>, broken?: { keys: Set<string>; body?: number; x?: number }, specs?: SpecOf, hide?: Set<string>, stress?: Map<string, number[]>, under?: (g: CanvasRenderingContext2D, v: View, w: number, h: number) => void): View {
  const { g, w, h } = fitCanvas(c);
  const v = view(w, h, b);
  const { line, disk } = painter(g, v);
  const look = lookOf(m, specs);
  const ink = css('--ink');
  const accent = css('--accent');
  const muted = css('--muted');
  const span = b.x1 - b.x0;
  const danger = css('--danger');
  const bad = (k: string) => !!broken?.keys.has(k);
  const on = (k: string) => !!hl?.has(k) || bad(k);
  const tint = (k: string, base: string) => (bad(k) ? danger : on(k) ? accent : base);
  const cord = (k: string, base: string) => (stress?.has(k) && !on(k) ? heat(stress.get(k)![0]) : tint(k, base)); // ropes have no inside: the line itself
  const wide = (k: string, w: number) => (on(k) ? w + 2 : w);
  g.clearRect(0, 0, w, h);
  g.lineCap = 'round';

  if (under) under(g, v, w, h);
  else drawGround(g, v, w, muted);
  g.lineCap = 'round';
  const dtF = r.frames.length > 1 ? r.frames[1].t - r.frames[0].t : 1;
  const f = r.frames[Math.min(r.frames.length - 1, Math.round(t / dtF))];
  m.joints.forEach((j, ji) => {
    const k = `j:${ji}`, fk = `f:${ji}`;
    if (j.kind === 'pin' && j.b === 'ground' && !hide?.has(fk)) for (const [a, b, i] of frameLines(j.pb, specs?.(k, 'frame'), ji === m.axle)) drawBar(g, v, a, b, look(k, 'frame'), tint(fk, ink), wide(fk, 1), stress?.get(`${fk}:${i}`));
    if (hide?.has(k) || (j.kind === 'floor' && j.debris)) return;
    const mu = tint(k, muted);
    if (j.kind === 'slider') {
      const kk = span / Math.hypot(...j.dir);
      line([j.origin[0] - kk * j.dir[0], Math.max(0, j.origin[1] - kk * j.dir[1])], [j.origin[0] + kk * j.dir[0], j.origin[1] + kk * j.dir[1]], mu, wide(k, 3), [8, 6]);
    } else if ((j.kind === 'pin' || j.kind === 'weld') && j.b !== 'ground' && m.bodies[j.a].shape.kind === 'disk' && (j.pa[0] || j.pa[1])) {
      drawBar(g, v, world(f.q, j.a, [0, 0]), j.gone ? world(f.q, j.a, j.pa) : world(f.q, j.b, j.pb), look(k), tint(k, ink), wide(k, 1), stress?.get(k)); // hanger of a hinged counterweight
    } else if (j.kind === 'roller') {
      drawBar(g, v, [j.at[0], 0], j.at, look(k, 'frame'), tint(k, ink), wide(k, 1));
      disk(j.at, 0.06 * span / 10, mu);
    } else if (j.kind === 'floor' && m.bodies[j.a].shape.kind === 'rod') {
      line([b.x0 - span, j.y], [b.x1 + span, j.y], mu, wide(k, 3), [8, 6]); // track the wheels land on
    } else if (on(k) && (j.kind === 'pin' || j.kind === 'weld' || j.kind === 'foot' || j.kind === 'spike' || j.kind === 'stop' || j.kind === 'floor')) {
      ring(jointPoint(m, f.q, j)); // a joint with no drawing of its own: mark where it is
    } else if (j.kind === 'cam') {
      // drum at its current radius; rope off its back side, up over the pulley (if any) and down to the counterweight
      const hub = world(f.q, j.b, j.hub);
      const { r } = camRope(j, (j.dir ?? 1) * (j.theta0 - f.q[3 * j.b + 2]));
      g.strokeStyle = mu;
      g.lineWidth = wide(k, 2);
      g.beginPath(); g.arc(...v.P(hub), r * v.s, 0, 2 * Math.PI); g.stroke();
      const cw = world(f.q, j.a, [0, 0]);
      const side: Vec = [hub[0] - (j.dir ?? 1) * r, hub[1]];
      if (j.over) {
        const pr = (j.over[0] - cw[0]) / 2; // pulley spans the two rope sides
        const c: Vec = [cw[0] + pr, j.over[1]];
        drawBar(g, v, [0.5 * (c[0] + j.over[0]), 0], c, look(k, 'tower'), tint(k, ink), wide(k, 1), stress?.get(`t:${ji}`)); // post
        g.beginPath(); g.arc(...v.P(c), Math.abs(pr) * v.s, Math.PI, 0); g.stroke();
        if (j.gone) return;
        line(side, j.over, cord(k, ink), wide(k, 1.5));
        line([cw[0], j.over[1]], cw, cord(k, ink), wide(k, 1.5));
      } else if (!j.gone) line(side, cw, cord(k, ink), wide(k, 1.5));
    } else if (j.kind === 'rope' && j !== m.joints[m.sling]) {
      if (!j.gone) line(world(f.q, j.a, j.pa), j.b === 'ground' ? j.pb : world(f.q, j.b, j.pb), cord(k, muted), wide(k, 1.5));
    }
  });
  (m.springs ?? []).forEach((sp, i) => hide?.has(`s:${i}`) || line(world(f.q, sp.body, sp.local), sp.anchor, accent, wide(`s:${i}`, 2.5), [2, 3])); // spring
  (m.pulls ?? []).forEach((pl, i) => {
    if (hide?.has(`p:${i}`)) return;
    const a = world(f.q, pl.body, pl.local);
    line(a, [a[0], 0], accent, wide(`p:${i}`, 1.5), [3, 4]); // crew rope
  });
  (m.loads ?? []).forEach((l, i) => hide?.has(`l:${i}`) || drawArrow(g, v, world(f.q, l.body, l.local), l.F, tint(`l:${i}`, accent), wide(`l:${i}`, 2)));
  m.bodies.forEach((bd, i) => {
    const k = `b:${i}`;
    if (bd.shape.kind === 'rod' && !hide?.has(k)) drawBar(g, v, world(f.q, i, [-bd.shape.length / 2, 0]), world(f.q, i, [bd.shape.length / 2, 0]), look(k), tint(k, ink), wide(k, 1), stress?.get(k));
  });
  // axles and pins, at their real size
  m.joints.forEach((j, ji) => {
    if (j.kind !== 'pin' || hide?.has(`j:${ji}`) || (j.gone && j.b !== 'ground')) return;
    const k = `j:${ji}`, p = j.b === 'ground' ? j.pb : world(f.q, j.b, j.pb), rad = Math.max(2.5, (j.friction?.radius ?? (j.b === 'ground' ? 0.05 : 0)) * v.s);
    g.fillStyle = stress?.has(k) ? heat(stress.get(k)![0]) : FILL.steel;
    g.strokeStyle = tint(k, ink);
    g.lineWidth = wide(k, 1);
    g.beginPath(); g.arc(...v.P(p), rad, 0, 2 * Math.PI); g.fill(); g.stroke();
  });
  const sling = m.joints[m.sling];
  const released = r.release && t >= r.release.t;
  const proj: Vec = released ? flightPos(r, t) : [f.q[3 * m.projectile], f.q[3 * m.projectile + 1]];
  if (sling.kind === 'rope' && !sling.gone && !released && !hide?.has(`j:${m.sling}`)) {
    const other = sling.a === m.projectile ? { b: sling.b, p: sling.pb } : { b: sling.a as number | 'ground', p: sling.pa };
    line(other.b === 'ground' ? other.p : world(f.q, other.b, other.p), proj, cord(`j:${m.sling}`, accent), wide(`j:${m.sling}`, 2));
  }
  m.bodies.forEach((bd, i) => {
    if (bd.shape.kind !== 'disk' || i === m.projectile || hide?.has(`b:${i}`)) return;
    const k = `b:${i}`, c = world(f.q, i, [0, 0]);
    if (i === m.counterweight) drawBox(g, v, c, f.q[3 * i + 2], bd.mass, bd.shape.radius, tint(k, ink), wide(k, 1));
    else disk(c, bd.shape.radius, tint(k, ink));
  });
  const ps = m.bodies[m.projectile].shape;
  if (!hide?.has(`b:${m.projectile}`)) disk(proj, ps.kind === 'disk' ? ps.radius : 0.1, accent);
  if (on(`b:${m.projectile}`)) ring(proj, ps.kind === 'disk' ? ps.radius : 0.1);
  if (broken?.body !== undefined) ring(world(f.q, broken.body, [broken.x ?? 0, 0]), 0, danger);
  return v;

  function ring(p: Vec, rad = 0, color = accent) {
    g.strokeStyle = color;
    g.lineWidth = 2;
    g.beginPath(); g.arc(...v.P(p), Math.max(3, rad * v.s) + 6, 0, 2 * Math.PI); g.stroke();
  }
}

// where a joint sits (for the ones drawn as nothing but their bodies)
function jointPoint(m: Mechanism, q: Float64Array, j: Mechanism['joints'][number]): Vec {
  if (j.kind === 'foot') return j.at;
  if (j.kind === 'roller') return j.at;
  if (j.kind === 'stop') return world(q, j.a, [0, 0]);
  if (j.kind === 'floor') {
    const s = m.bodies[j.a].shape;
    const p = world(q, j.a, j.pa);
    return s.kind === 'disk' ? [p[0], p[1] - s.radius] : p;
  }
  if (j.kind === 'cam') return world(q, j.b, j.hub);
  return world(q, j.a, j.pa);
}

// A point to hang a label on, for each thing a key names: x, y in the plane of the throw, z toward the viewer.
// x: a place along a rod (its local coordinate); without it, somewhere clear of the joints
export function anchorOf(m: Mechanism, q: Float64Array, key: string, specs?: SpecOf, x?: number): [number, number, number] | undefined {
  const i = +key.slice(2), mid = (a: Vec, b: Vec): [number, number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0];
  if (key[0] === 'b') {
    const s = m.bodies[i]?.shape;
    return s && [...world(q, i, [s.kind === 'rod' ? (x ?? 0.18 * s.length) : 0, 0]), 0];
  }
  if (key[0] === 's') { const s = m.springs?.[i]; return s && mid(world(q, s.body, s.local), s.anchor); }
  if (key[0] === 'p') { const s = m.pulls?.[i], a = s && world(q, s.body, s.local); return a && mid(a, [a[0], 0]); }
  if (key[0] === 'l') { const s = m.loads?.[i]; return s && [...world(q, s.body, s.local), 0]; }
  const j = m.joints[i];
  if (!j) return undefined;
  if (key[0] === 't') return j.kind === 'cam' && j.over ? [j.over[0], j.over[1] / 2, 0] : undefined;
  const front = j.kind === 'pin' && j.b === 'ground' ? (gapOf(specs?.(key, 'frame')) * j.pb[1]) / 2 : 0;
  if (key[0] === 'f') {
    const leg = j.kind === 'pin' && j.b === 'ground' ? frameLines(j.pb, specs?.(key, 'frame'), i === m.axle).find(([, , k]) => k >= 0) : undefined;
    return leg && [0.45 * leg[0][0] + 0.55 * leg[1][0], 0.45 * leg[0][1] + 0.55 * leg[1][1], front];
  }
  if (j.kind === 'rope') return mid(world(q, j.a, j.pa), j.b === 'ground' ? j.pb : world(q, j.b, j.pb));
  if ((j.kind === 'pin' || j.kind === 'weld') && j.b !== 'ground' && (j.pa[0] || j.pa[1])) return mid(world(q, j.a, [0, 0]), world(q, j.b, j.pb));
  if (j.kind === 'cam' && !j.over) return mid(world(q, j.a, [0, 0]), world(q, j.b, j.hub));
  return [...jointPoint(m, q, j), front];
}

// the frame seen from the side: legs, ties and base (the braces hide behind the legs)
const frameLines = (top: Vec, s: PartSpec | undefined, full: boolean): [Vec, Vec, number][] =>
  frameMembers(axleEnds(top[0], top[1], s), s, full).flatMap((x, i) => (x.a[2] > 0 && x.role !== 'brace' && x.role !== 'cross' ? [[[x.a[0], x.a[1]], [x.b[0], x.b[1]], i]] : []));

export const segDist = (p: Vec, a: Vec, b: Vec) => {
  const ab: Vec = [b[0] - a[0], b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1]) / (ab[0] ** 2 + ab[1] ** 2 || 1)));
  return Math.hypot(p[0] - a[0] - t * ab[0], p[1] - a[1] - t * ab[1]);
};

// The part under a click (world point p, tolerance tol in m) at pose q: b:i, j:i, s:i or p:i, or undefined.
// Joints and ropes win a near-tie against the bodies they sit on, so a pin on an arm can be picked.
export function partAt(m: Mechanism, q: Float64Array, p: Vec, tol: number, b: Bounds, specs?: SpecOf, hide?: Set<string>): string | undefined {
  let best: string | undefined, bestD = Infinity;
  const consider = (key: string, d: number, bonus = 0) => d <= tol && !hide?.has(key) && d - bonus < bestD && ((bestD = d - bonus), (best = key));
  const span = b.x1 - b.x0;
  m.bodies.forEach((bd, i) => {
    const s = bd.shape;
    if (s.kind === 'rod') consider(`b:${i}`, segDist(p, world(q, i, [-s.length / 2, 0]), world(q, i, [s.length / 2, 0])));
    else {
      const d = Math.max(0, Math.hypot(p[0] - q[3 * i], p[1] - q[3 * i + 1]) - s.radius);
      consider(`b:${i}`, d, d ? 0 : tol); // inside the drawn disk: it, not the rope or pin ending at its center
    }
  });
  const jb = 0.5 * tol;
  m.joints.forEach((j, ji) => {
    const k = `j:${ji}`;
    if ((j.gone && j.kind !== 'pin') || (j.kind === 'floor' && j.debris)) return;
    if (j.kind === 'pin' && j.b === 'ground') {
      consider(k, Math.max(0, Math.hypot(p[0] - j.pb[0], p[1] - j.pb[1]) - (j.friction?.radius ?? 0.05)), jb);
      for (const [a, c] of frameLines(j.pb, specs?.(k, 'frame'), ji === m.axle)) consider(`f:${ji}`, segDist(p, a, c));
    } else if (j.kind === 'slider') {
      const kk = span / Math.hypot(...j.dir);
      consider(k, segDist(p, [j.origin[0] - kk * j.dir[0], Math.max(0, j.origin[1] - kk * j.dir[1])], [j.origin[0] + kk * j.dir[0], j.origin[1] + kk * j.dir[1]]));
    } else if ((j.kind === 'pin' || j.kind === 'weld') && j.b !== 'ground' && m.bodies[j.a].shape.kind === 'disk' && (j.pa[0] || j.pa[1])) {
      consider(k, segDist(p, world(q, j.a, [0, 0]), world(q, j.b, j.pb)), jb);
    } else if (j.kind === 'roller') {
      consider(k, segDist(p, [j.at[0], 0], j.at), jb);
    } else if (j.kind === 'floor' && m.bodies[j.a].shape.kind === 'rod') {
      consider(k, Math.abs(p[1] - j.y));
    } else if (j.kind === 'cam') {
      const hub = world(q, j.b, j.hub);
      const { r } = camRope(j, (j.dir ?? 1) * (j.theta0 - q[3 * j.b + 2]));
      const cw = world(q, j.a, [0, 0]);
      const side: Vec = [hub[0] - (j.dir ?? 1) * r, hub[1]];
      consider(k, Math.min(Math.abs(Math.hypot(p[0] - hub[0], p[1] - hub[1]) - r), j.over ? Math.min(segDist(p, side, j.over), segDist(p, [cw[0], j.over[1]], cw)) : segDist(p, side, cw)), jb);
    } else if (j.kind === 'rope') {
      const A = world(q, j.a, j.pa), B = j.b === 'ground' ? j.pb : world(q, j.b, j.pb);
      consider(k, segDist(p, A, B), jb);
    } else {
      const jp = jointPoint(m, q, j);
      consider(k, Math.hypot(p[0] - jp[0], p[1] - jp[1]), jb);
    }
  });
  (m.springs ?? []).forEach((sp, i) => consider(`s:${i}`, segDist(p, world(q, sp.body, sp.local), sp.anchor), jb));
  (m.loads ?? []).forEach((l, i) => {
    const a = world(q, l.body, l.local), n = (6 * tol) / (Math.hypot(...l.F) || 1); // ≈ the arrow's length on screen
    consider(`l:${i}`, segDist(p, a, [a[0] - n * l.F[0], a[1] - n * l.F[1]]), jb);
  });
  (m.pulls ?? []).forEach((pl, i) => {
    const a = world(q, pl.body, pl.local);
    consider(`p:${i}`, segDist(p, a, [a[0], 0]), jb);
  });
  return best;
}
