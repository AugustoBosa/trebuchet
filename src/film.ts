// The shot as one picture: ghosts of the machine at equal times, the stone's path, a ruler on the ground and a 2 m
// pole for scale. Drawn under the machine (drawMachine's `under`); the front page and the Simulate mode share it.
import { css, fitCanvas, FONT } from './charts';
import { tr } from './i18n';
import { br } from './labels';
import type { Mechanism, Vec } from './physics/model';
import type { Result } from './physics/solver';
import { world, type Bounds, type View } from './render';

interface Stretch { m: Mechanism; r: Result; t0: number } // the shot, or one more for each break
interface Ghost { t: number; rods: [Vec, Vec][]; ropes: [Vec, Vec][]; stone: Vec }
export interface Film { ghosts: Ghost[]; path: Vec[]; box: Bounds; pole: number }

const COUNT = 10;
export function film(stretches: Stretch[], last: Result): Film {
  const end = last.release?.t ?? stretches.at(-1)!.t0 + stretches.at(-1)!.r.frames.at(-1)!.t;
  const xs: number[] = [0], ys: number[] = [0], path: Vec[] = [], ghosts: Ghost[] = [];
  let feet = 0;
  stretches.forEach((st, k) => {
    const { m, r, t0 } = st, until = Math.min(end, stretches[k + 1]?.t0 ?? Infinity), step = Math.max(1, Math.round(r.frames.length / 300));
    const rods = m.bodies.flatMap((b, i) => (b.shape.kind === 'rod' ? [[i, b.shape.length / 2] as const] : []));
    const line = (q: Float64Array): [Vec, Vec][] => rods.map(([i, h]) => [world(q, i, [-h, 0]), world(q, i, [h, 0])]);
    r.frames.forEach((f, n) => {
      if (n % step || t0 + f.t > until + 1e-9) return;
      const p: Vec = [f.q[3 * m.projectile], f.q[3 * m.projectile + 1]];
      path.push(p);
      for (const e of [p, ...line(f.q).flat(), ...(m.counterweight === undefined ? [] : [[f.q[3 * m.counterweight], f.q[3 * m.counterweight + 1]] as Vec])]) xs.push(e[0]), ys.push(e[1]);
    });
    for (let i = ghosts.length + 1; i <= COUNT && (end * i) / COUNT <= until + 1e-9; i++) {
      const t = (end * i) / COUNT, dt = r.frames.length > 1 ? r.frames[1].t - r.frames[0].t : 1;
      const q = r.frames[Math.min(r.frames.length - 1, Math.round((t - t0) / dt))].q;
      ghosts.push({ t, rods: line(q), stone: [q[3 * m.projectile], q[3 * m.projectile + 1]],
        ropes: m.joints.flatMap((j) => (j.kind === 'rope' && !j.gone || ((j.kind === 'pin' || j.kind === 'weld') && j.b !== 'ground' && (j.pa[0] || j.pa[1]) && m.bodies[j.a].shape.kind === 'disk') ? [[world(q, j.a, j.kind === 'rope' ? j.pa : [0, 0]), j.b === 'ground' ? (j.pb as Vec) : world(q, j.b as number, j.pb)] as [Vec, Vec]] : [])) });
    }
    for (const j of m.joints) if (j.kind === 'pin' && j.b === 'ground') (feet = Math.max(feet, j.pb[0] + 0.5 * j.pb[1])), xs.push(j.pb[0] - 0.5 * j.pb[1], j.pb[0] + 0.5 * j.pb[1]), ys.push(j.pb[1]);
  });
  last.flight.forEach((p, i) => (i % 20 === 0 || i === last.flight.length - 1) && path.push(p));
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y1 = Math.max(...ys), H = y1;
  return { ghosts, path, pole: feet + 0.12 * H + 0.3, box: { x0: x0 - 0.05 * H, x1: Math.max(x1, feet + 0.35 * H) + 0.1 * H, y0: -0.09 * H, y1: y1 + 0.1 * H } };
}

// 1, 2 or 5 × 10ⁿ
const nice = (v: number) => { const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 5, 10].map((k) => k * p).find((s) => s >= v)!; };
// the ground as a ruler: a tick every fifth of a labelled step
export function drawRuler(g: CanvasRenderingContext2D, v: View, w: number, room = 95) {
  const y = v.P([0, 0])[1], big = nice(room / v.s), small = big / 5, [a, b] = [v.W(0, 0)[0], v.W(w, 0)[0]];
  g.save();
  g.fillStyle = css('--ink');
  g.fillRect(0, y - 1, w, 2.5);
  g.font = `12px ${FONT}`;
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  for (let k = Math.ceil(a / small); k * small <= b; k++) {
    const x = v.P([k * small, 0])[0], major = k % 5 === 0;
    g.fillStyle = css('--ink');
    g.fillRect(x, y, major ? 1.6 : 1, major ? 13 : 7);
    if (major) (g.fillStyle = css('--muted')), g.fillText(`${br(k * small, big < 1 ? 1 : 0)} m`, x + 5, y + 16);
  }
  g.restore();
}

export function drawFilm(g: CanvasRenderingContext2D, v: View, w: number, f: Film, t: number, still = false) {
  drawRuler(g, v, w);
  g.save();
  g.lineCap = g.lineJoin = 'round';
  const line = (a: Vec, b: Vec, width: number) => ((g.lineWidth = width), g.beginPath(), g.moveTo(...v.P(a)), g.lineTo(...v.P(b)), g.stroke());
  g.strokeStyle = g.fillStyle = css('--ink');
  f.ghosts.forEach((s, i) => {
    if (!still && s.t > t) return;
    g.globalAlpha = 0.07 + 0.16 * ((i + 1) / f.ghosts.length);
    for (const [a, b] of s.rods) line(a, b, Math.max(1.8, 0.09 * v.s));
    for (const [a, b] of s.ropes) line(a, b, 1);
    g.beginPath(); g.arc(...v.P(s.stone), Math.max(2.8, 0.09 * v.s), 0, 7); g.fill();
  });
  g.globalAlpha = 1;
  g.strokeStyle = css('--accent');
  g.lineWidth = 1.8;
  g.beginPath(); f.path.forEach((p, i) => (i ? g.lineTo(...v.P(p)) : g.moveTo(...v.P(p)))); g.stroke();
  // the 2 m pole
  const half = Math.max(2.5, 0.035 * v.s), top = v.P([f.pole, 2]), foot = v.P([f.pole, 0]);
  if (foot[1] - top[1] > 26 && top[0] < w - 10) {
    for (let i = 0; i < 4; i++) (g.fillStyle = css(i % 2 ? '--raised' : '--accent')), g.fillRect(top[0] - half, v.P([0, (i + 1) / 2])[1], 2 * half, (foot[1] - top[1]) / 4);
    g.strokeStyle = css('--ink');
    g.lineWidth = 1;
    g.strokeRect(top[0] - half, top[1], 2 * half, foot[1] - top[1]);
    g.fillStyle = css('--muted');
    g.font = `12px ${FONT}`;
    g.textAlign = 'center';
    g.fillText('2 m', top[0], top[1] - 7);
  }
  g.restore();
}

// The whole flight to scale, a dot every second. It is also a clock: x picks the instant, and what lies left of the
// release point is the swing.
const fields = new WeakMap<HTMLCanvasElement, { v: View; r: Result }>();
export function drawField(c: HTMLCanvasElement, r: Result, m: Mechanism, stone: Vec, t: number) {
  if (!c.clientWidth || !c.clientHeight) return;
  const { g, w, h } = fitCanvas(c);
  g.clearRect(0, 0, w, h);
  const xs = r.flight.map((p) => p[0]), top = r.flight.reduce((a, p) => (p[1] > a[1] ? p : a), [0, 0] as Vec);
  const x0 = Math.min(0, ...xs), x1 = Math.max(0, ...xs), long = Math.max(x1 - x0, 1);
  const s = Math.min((w - 110) / long, (h - 62) / Math.max(top[1], 0.02 * long)), ox = (w - 20 - long * s) / 2 + 20 - x0 * s, oy = h - 28;
  const v: View = { s, P: (p) => [ox + s * p[0], oy - s * p[1]], W: (x, y) => [(x - ox) / s, (oy - y) / s] };
  fields.set(c, { v, r });
  drawRuler(g, v, w, 120);
  const text = (t: string, x: number, y: number, align: CanvasTextAlign, color = '--ink') => ((g.font = `600 13px ${FONT}`), (g.textAlign = align), (g.fillStyle = css(color)), g.fillText(t, x, y));
  if (!r.release || r.flight.length < 2) return text(tr('A pedra não saiu da funda neste tiro.', 'The stone did not leave the sling in this shot.'), w / 2, h / 2, 'center', '--muted');
  const now = Math.min(r.flight.length - 1, Math.round((t - r.release.t) * 1000)), step = Math.max(1, Math.round(r.flight.length / 400));
  const trace = (last: number, color: string, width: number) => {
    g.strokeStyle = css(color);
    g.lineWidth = width;
    g.beginPath();
    for (let i = 0; i <= last; i += step) i ? g.lineTo(...v.P(r.flight[i])) : g.moveTo(...v.P(r.flight[i]));
    g.lineTo(...v.P(r.flight[last]));
    g.stroke();
  };
  g.lineJoin = 'round';
  trace(r.flight.length - 1, '--muted', 1.4);
  if (now > 0) trace(now, '--accent', 2.6);
  for (let i = 0; i < r.flight.length; i += 1000) (g.fillStyle = css(i <= now ? '--accent' : '--muted')), g.beginPath(), g.arc(...v.P(r.flight[i]), 2.6, 0, 7), g.fill();
  if (top[1] * s > 30) text(tr('{h} m de altura', '{h} m high', { h: br(top[1], 1) }), v.P(top)[0], v.P(top)[1] - 9, 'center');
  const land = v.P(r.flight.at(-1)!);
  text(`${br(r.range, 1)} m`, Math.min(land[0] + 8, w - 62), oy - 9, 'left');
  const ax = m.joints[m.axle], axle: Vec = ax.kind === 'pin' && ax.b === 'ground' ? [ax.pb[0], ax.pb[1]] : [0, 0], a = v.P(axle);
  g.fillStyle = css('--ink');
  g.fillRect(a[0] - 2, Math.min(a[1], oy - 7), 4, Math.max(7, oy - a[1])); // the machine, at this scale
  g.beginPath(); g.arc(...v.P(now >= 0 ? r.flight[now] : stone), 6, 0, 7);
  g.fillStyle = css('--accent'); g.fill();
  g.strokeStyle = css('--ink'); g.lineWidth = 1.4; g.stroke();
}
export function timeOnField(c: HTMLCanvasElement, clientX: number): number | undefined {
  const f = fields.get(c), rel = f?.r.release;
  if (!f || !rel || f.r.flight.length < 2) return undefined;
  const x = clientX - c.getBoundingClientRect().left, from = f.v.P(f.r.flight[0])[0], X = f.v.W(x, 0)[0];
  if (x < from) return (rel.t * Math.max(0, x - 8)) / Math.max(1, from - 8);
  let k = 0;
  f.r.flight.forEach((p, i) => Math.abs(p[0] - X) < Math.abs(f.r.flight[k][0] - X) && (k = i));
  return rel.t + k / 1000;
}
