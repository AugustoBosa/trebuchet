// The drawing sheet: three views of the cocked machine to a standard scale (first-angle projection, as in NBR 10067),
// dimensions, numbered parts, parts list and title block, as one SVG in real millimeters.
import type { Line } from './bom';
import { axleEnds, frameMembers } from './frame';
import { tr } from './i18n';
import { br } from './labels';
import type { PartSpec } from './materials';
import type { Mechanism } from './physics/model';
import { add, rotate, type Mechanism3, type V3 } from './physics3d/model3';
import { initialState3 } from './physics3d/solver3';
import { CUBE, lookOf, outline, type SpecOf } from './solids';

export type Paper = 'A4' | 'A3';
export const PAPER: Record<Paper, { w: number; h: number; col: number }> = { A4: { w: 297, h: 210, col: 98 }, A3: { w: 420, h: 297, col: 132 } }; // col: list and title block
const SCALES = [1, 2, 5, 10, 20, 25, 50, 75, 100, 200, 250, 500, 1000];
type P2 = [number, number];
interface Solid { ref: string; pts: V3[]; mid: V3; rope?: boolean; round?: number }
export interface Dim { from: V3; to: V3; value: number; view: 'side' | 'left'; off: number; flat?: 'x' | 'y' } // flat: measured along the page's x or y
export interface SheetInput { m: Mechanism; m3: Mechanism3; specs: SpecOf; lines: Line[]; name: string; kind: string; author: string; date: string; facts: [string, string][]; paper: Paper }

const unit = (v: V3): V3 => { const n = Math.hypot(...v) || 1; return [v[0] / n, v[1] / n, v[2] / n]; };
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function beam(ref: string, a: V3, b: V3, sec: PartSpec): Solid {
  const u = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]), z: V3 = Math.abs(u[2]) > 0.99 ? [1, 0, 0] : [0, 0, 1], v = unit(cross(z, u)), w = cross(u, v);
  return { ref, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], pts: [a, b].flatMap((p) => outline(sec).outer.map(([k, h]) => add(p, [w[0] * k + v[0] * h, w[1] * k + v[1] * h, w[2] * k + v[2] * h]))) };
}

// every piece at rest, by the same rules as the 3D view
export function solids(m: Mechanism, m3: Mechanism3, specs: SpecOf): Solid[] {
  const { q } = initialState3(m3), look = lookOf(m, specs), out: Solid[] = [];
  const at = (b: number | 'ground', p: V3): V3 => (b === 'ground' ? p : add([q[7 * b], q[7 * b + 1], q[7 * b + 2]], rotate(q, 7 * b + 3, p)));
  const cord = (ref: string, a: V3, b: V3) => void out.push({ ref, pts: [a, b], mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], rope: true });
  m3.bodies.forEach((b, i) => {
    const key = `b:${i}`, c = at(i, [0, 0, 0]);
    if (b.shape.kind === 'rod') {
      const L = b.shape.length;
      return out.push({ ref: key, mid: c, pts: [-L / 2, L / 2].flatMap((x) => outline(look(key).sec).outer.map(([z, y]) => at(i, [x, y, z]))) });
    }
    const r = b.shape.radius, s = (CUBE * r) / 2;
    if (i === m3.counterweight) out.push({ ref: key, mid: c, pts: [-s, s].flatMap((x) => [-s, s].flatMap((y) => [-s, s].map((z) => at(i, [x, y, z])))) });
    else out.push({ ref: key, mid: c, pts: [c], round: r });
  });
  m3.joints.forEach((j, i) => {
    const key = `j:${i}`;
    if (j.kind === 'pin' && j.b === 'ground') {
      const f = specs(key, 'frame'), flat = axleEnds(j.pb[0], j.pb[1], f), half = Math.max(0.02, (flat[1][2] - flat[0][2]) / 2);
      const ends = [-1, 1].map((k): V3 => add(j.pb, [k * half * j.axisB[0], k * half * j.axisB[1], k * half * j.axisB[2]])) as [V3, V3];
      for (const x of frameMembers(ends, f, i === m3.axle)) out.push(beam(`f:${i}:${x.role}`, x.a, x.b, look(key, 'frame').sec));
      out.push(beam(key, ...(ends.map((e, k) => add(e, [0, 1, 2].map((c) => (k ? 0.1 : -0.1) * half * j.axisB[c]) as V3)) as [V3, V3]), look(key).sec));
    } else if ((j.kind === 'pin' || j.kind === 'weld') && j.b !== 'ground' && m3.bodies[j.a].shape.kind === 'disk' && (j.pa[0] || j.pa[1])) out.push(beam(key, at(j.a, [0, 0, 0]), at(j.a, j.pa), look(key).sec));
    else if (j.kind === 'rope') cord(key, at(j.a, j.pa), at(j.b, j.pb));
    else if (j.kind === 'cam') {
      const hub = at(j.b, j.hub), cw = at(j.a, [0, 0, 0]);
      if (j.over) cord(key, hub, j.over), cord(key, j.over, cw), out.push(beam(`t:${i}`, [j.over[0], 0, j.over[2]], j.over, look(key, 'tower').sec));
      else cord(key, hub, cw);
    }
  });
  return out;
}

// what a builder measures first; the numbers come from the model, never from the picture
export function dimensions(m: Mechanism, m3: Mechanism3, all: Solid[], specs: SpecOf): Dim[] {
  const out: Dim[] = [], { q } = initialState3(m3), ax = m3.joints[m3.axle];
  const at = (b: number | 'ground', p: V3): V3 => (b === 'ground' ? p : add([q[7 * b], q[7 * b + 1], q[7 * b + 2]], rotate(q, 7 * b + 3, p)));
  const gap = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const along = (from: V3, to: V3, off: number, value = gap(from, to)) => value > 1e-3 && out.push({ from, to, value, view: 'side', off });
  if (ax.kind === 'pin') {
    const p = at(ax.b, ax.pb), b = m3.bodies[ax.a];
    if (b.shape.kind === 'rod') for (const s of [-1, 1]) along(at(ax.a, [(s * b.shape.length) / 2, 0, 0]), p, s * 9);
    if (ax.b === 'ground' && p[1] > 0.02) {
      const frame = all.filter((s) => s.ref.startsWith(`f:${m3.axle}:`)).flatMap((s) => s.pts), legs = axleEnds(p[0], p[1], specs(`j:${m3.axle}`, 'frame'));
      const feet = frameMembers(legs, specs(`j:${m3.axle}`, 'frame')).filter((x) => x.role === 'leg').map((x) => x.a);
      out.push({ from: [p[0], 0, 0], to: p, value: p[1], view: 'left', off: 10, flat: 'y' });
      if (frame.length) {
        out.push({ from: feet[0], to: feet[1], value: gap(feet[0], feet[1]), view: 'side', off: 17, flat: 'x' });
        out.push({ from: [p[0], 0, legs[0][2]], to: [p[0], 0, legs[1][2]], value: legs[1][2] - legs[0][2], view: 'left', off: 8, flat: 'x' });
      }
    }
  }
  const sl = m.joints[m.sling], sl3 = m3.joints[m3.sling];
  if (sl.kind === 'rope' && sl3.kind === 'rope') along(at(sl3.a, sl3.pa), at(sl3.b, sl3.pb), 9, sl.length);
  m3.joints.forEach((j) => j.kind === 'pin' && j.b !== 'ground' && m3.bodies[j.a].shape.kind === 'disk' && along(at(j.a, [0, 0, 0]), at(j.a, j.pa), 12));
  const pts = all.flatMap((s) => (s.round ? [add(s.mid, [s.round, s.round, 0]), add(s.mid, [-s.round, -s.round, 0])] : s.pts)), x = pts.map((p) => p[0]), y = pts.map((p) => p[1]);
  const x0 = Math.min(...x), x1 = Math.max(...x), y1 = Math.max(...y);
  out.push({ from: [x0, 0, 0], to: [x1, 0, 0], value: x1 - x0, view: 'side', off: 24, flat: 'x' }, { from: [x0, 0, 0], to: [x0, y1, 0], value: y1, view: 'side', off: 8, flat: 'y' });
  return out;
}

const hull = (pts: P2[]): P2[] => {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]), half = (q: P2[]) => {
    const o: P2[] = [];
    for (const c of q) {
      while (o.length > 1 && (o[o.length - 1][0] - o[o.length - 2][0]) * (c[1] - o[o.length - 2][1]) - (o[o.length - 1][1] - o[o.length - 2][1]) * (c[0] - o[o.length - 2][0]) <= 1e-12) o.pop();
      o.push(c);
    }
    return o.slice(0, -1);
  };
  return [...half(p), ...half(p.reverse())];
};
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const f = (v: number) => +v.toFixed(3);

export function sheet(o: SheetInput): { svg: string; scale: number; dims: Dim[] } {
  const { w: W, h: H, col } = PAPER[o.paper], all = solids(o.m, o.m3, o.specs), dims = dimensions(o.m, o.m3, all, o.specs);
  const pts = all.flatMap((s) => (s.round ? [-1, 1].map((k): V3 => add(s.mid, [k * s.round!, k * s.round!, k * s.round!])) : s.pts));
  const lo = [0, 1, 2].map((c) => Math.min(...pts.map((p) => p[c]))), hi = [0, 1, 2].map((c) => Math.max(...pts.map((p) => p[c])));
  lo[1] = Math.min(0, lo[1]);
  const [dx, dy, dz] = [0, 1, 2].map((c) => hi[c] - lo[c]);
  // drawing area: inside the frame (25 mm binding margin), left of the column; 20 / 24 mm of the views' surroundings hold dimensions
  const X0 = 25, Y0 = 7, AW = W - 32 - col, AH = H - 14, top = 30, gapX = 30, gapY = 37;
  const N = SCALES.find((n) => ((dx + dz) * 1000) / n + 20 + gapX + 16 <= AW && ((dy + dz) * 1000) / n + top + gapY + 8 <= AH) ?? SCALES[SCALES.length - 1], k = 1000 / N;
  const padX = Math.max(0, (AW - (dx + dz) * k - 20 - gapX - 16) / 3), padY = Math.max(0, (AH - (dy + dz) * k - top - gapY - 8) / 3);
  const ox = X0 + 20 + padX - lo[0] * k, oy = Y0 + top + padY + hi[1] * k; // the page point of x = 0, y = 0 in the main view
  const lx = X0 + 20 + 2 * padX + dx * k + gapX - lo[2] * k, ty = oy - lo[1] * k + gapY + padY - lo[2] * k;
  const side = (p: V3): P2 => [ox + p[0] * k, oy - p[1] * k], left = (p: V3): P2 => [lx + p[2] * k, oy - p[1] * k], above = (p: V3): P2 => [ox + p[0] * k, ty + p[2] * k];
  const out: string[] = [], line = (a: P2, b: P2, c = 't') => out.push(`<path class="${c}" d="M${f(a[0])} ${f(a[1])}L${f(b[0])} ${f(b[1])}"/>`);
  const text = (x: number, y: number, s: string, size = 2.5, extra = '') => out.push(`<text x="${f(x)}" y="${f(y)}" font-size="${size}"${extra}>${esc(s)}</text>`);

  // --- views: far pieces first, each one covering what is behind it
  const view = (P: (p: V3) => P2, depth: (p: V3) => number) => {
    for (const s of [...all].sort((a, b) => depth(a.mid) - depth(b.mid))) {
      if (s.rope) line(P(s.pts[0]), P(s.pts[1]), 'r');
      else if (s.round) { const c = P(s.mid); out.push(`<circle class="o" cx="${f(c[0])}" cy="${f(c[1])}" r="${f(Math.max(0.4, s.round * k))}"/>`); }
      else out.push(`<path class="o" d="M${hull(s.pts.map(P)).map((p) => p.map(f).join(' ')).join('L')}Z"/>`);
    }
  };
  line([ox + lo[0] * k - 4, oy], [ox + hi[0] * k + 4, oy], 'g');
  line([lx + lo[2] * k - 4, oy], [lx + hi[2] * k + 4, oy], 'g');
  view(side, (p) => p[2]);
  view(left, (p) => -p[0]);
  view(above, (p) => p[1]);
  const low = oy - lo[1] * k;
  text(ox + lo[0] * k, Y0 + 5, tr('Vista lateral', 'Side view'), 3, ' class="b"');
  text(lx + lo[2] * k, Y0 + 5, tr('Vista de trás', 'Rear view'), 3, ' class="b"');
  text(ox + lo[0] * k, ty + lo[2] * k - 3, tr('Vista de cima', 'Top view'), 3, ' class="b"');

  // --- dimensions
  const digits = Math.max(dx, dy) < 2 ? 3 : 2;
  for (const d of dims) {
    const P = d.view === 'side' ? side : left;
    let A = P(d.from), B = P(d.to), n: P2;
    if (d.flat === 'x') (A = [A[0], low]), (B = [B[0], low]), (n = [0, d.off]);
    else if (d.flat === 'y') { const x = d.view === 'side' ? ox + lo[0] * k : lx + hi[2] * k; (n = [d.view === 'side' ? -d.off : d.off, 0]), (A = [x, A[1]]), (B = [x, B[1]]); }
    else { const L = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1, s = d.off < 0 ? [B, A] : [A, B]; n = [((s[1][1] - s[0][1]) / L) * Math.abs(d.off), (-(s[1][0] - s[0][0]) / L) * Math.abs(d.off)]; }
    const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
    if (L < 7) continue; // no room: the parts list has the length
    const nl = Math.hypot(...n), a: P2 = [A[0] + n[0], A[1] + n[1]], b: P2 = [B[0] + n[0], B[1] + n[1]], e: P2 = [(n[0] / nl) * 1.5, (n[1] / nl) * 1.5];
    line([A[0] + e[0], A[1] + e[1]], [a[0] + e[0], a[1] + e[1]]), line([B[0] + e[0], B[1] + e[1]], [b[0] + e[0], b[1] + e[1]]), line(a, b);
    const u: P2 = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    for (const [p, s] of [[a, 1], [b, -1]] as const) out.push(`<path d="M${f(p[0])} ${f(p[1])}l${f(s * 2.4 * u[0] - 0.4 * u[1])} ${f(s * 2.4 * u[1] + 0.4 * u[0])}l${f(0.8 * u[1])} ${f(-0.8 * u[0])}z"/>`);
    let deg = (Math.atan2(u[1], u[0]) * 180) / Math.PI;
    if (deg > 90.01) deg -= 180; else if (deg < -89.99) deg += 180;
    out.push(`<text class="h" font-size="2.5" text-anchor="middle" transform="translate(${f((a[0] + b[0]) / 2)} ${f((a[1] + b[1]) / 2)}) rotate(${f(deg)})" y="-0.8">${br(d.value, digits)}</text>`);
  }

  // --- numbers of the parts list, in a row over the side view
  const marks = o.lines.flatMap((l, i) => {
    const s = all.filter((x) => l.refs.includes(x.ref)).sort((a, b) => b.mid[2] - a.mid[2])[0];
    return s ? [{ n: i + 1, p: side(s.mid) }] : [];
  }).sort((a, b) => a.p[0] - b.p[0]);
  const step = Math.min(8, (AW - 8) / Math.max(1, marks.length)), mid = marks.reduce((s, x) => s + x.p[0], 0) / Math.max(1, marks.length);
  const start = Math.max(X0 + 5, Math.min(X0 + AW - 5 - step * (marks.length - 1), mid - (step * (marks.length - 1)) / 2)), by = Y0 + 12;
  marks.forEach((x, i) => {
    const c: P2 = [start + i * step, by];
    line([c[0], by + 3], x.p, 'l');
    out.push(`<circle cx="${f(x.p[0])}" cy="${f(x.p[1])}" r="0.5"/><circle class="o" cx="${f(c[0])}" cy="${by}" r="3"/>`);
    text(c[0], by + 0.9, String(x.n), 2.5, ' text-anchor="middle"');
  });

  // --- title block and parts list
  const cx = W - 7 - col, R = W - 7, B = H - 7, rh = 5.2, facts = o.facts, th = 38 + Math.ceil(facts.length / 3) * 9;
  line([cx, Y0], [cx, B], 'f');
  let y = B - th;
  line([cx, y], [R, y], 'f');
  // cut to the width: about 0.52 em per character
  const fit = (s: string, w: number, size: number) => { const max = Math.floor(w / (0.52 * size)); return s.length > max ? `${s.slice(0, max - 1)}…` : s; };
  text(cx + 3, y + 7, fit(o.name, col - 6, 5), 5, ' class="b"');
  text(cx + 3, y + 12, fit(o.kind, col - 6, 3), 3);
  y += 15;
  const cells = (list: [string, string][]) => {
    const w = col / 3;
    line([cx, y], [R, y]);
    list.forEach(([a, b], i) => (i && line([cx + i * w, y], [cx + i * w, y + 9]), text(cx + i * w + 2, y + 3.2, a, 2), text(cx + i * w + 2, y + 7.4, fit(b, w - 4, 3.2), 3.2, ' class="b"')));
    y += 9;
  };
  for (let i = 0; i < facts.length; i += 3) cells(facts.slice(i, i + 3));
  cells([[tr('Escala', 'Scale'), `1:${N}`], [tr('Folha', 'Sheet'), o.paper], [tr('Data', 'Date'), o.date]]);
  line([cx, y], [R, y]);
  text(cx + 2, y + 4, `${tr('Autor', 'Author')}: ${fit(o.author || '—', col - 40, 2.8)}`, 2.8);
  text(cx + 2, y + 9, tr('Cotas em metros. Máquina armada.', 'Dimensions in meters. Machine cocked.'), 2.5);
  // first-angle symbol: a cone from the side, then from its left end
  const sx = R - 20, sy = y + 6.5;
  out.push(`<path class="t" d="M${sx - 5} ${sy - 1.6}L${sx + 2} ${sy - 3.2}V${sy + 3.2}L${sx - 5} ${sy + 1.6}Z"/><circle class="t" cx="${sx + 9}" cy="${sy}" r="3.2"/><circle class="t" cx="${sx + 9}" cy="${sy}" r="1.6"/>`);

  const cols: [string, number, (l: Line, i: number) => string][] = [
    ['Nº', 0.07, (_, i) => String(i + 1)], [tr('Peça', 'Part'), 0.31, (l) => l.name], [tr('Qtd.', 'Qty'), 0.08, (l) => String(l.qty)], [tr('Corte (m)', 'Cut (m)'), 0.13, (l) => (l.cut === undefined ? '—' : br(l.cut, 2))],
    [tr('Seção', 'Section'), 0.19, (l) => l.sec], [tr('Material', 'Material'), 0.22, (l) => l.mat]];
  const room = Math.floor((B - th - Y0 - 11) / rh), shown = o.lines.length > room ? o.lines.slice(0, room - 1) : o.lines;
  text(cx + 2, Y0 + 4, tr('Lista de materiais', 'Parts list'), 2.8, ' class="b"');
  let ly = Y0 + 6;
  const row = (cell: (c: (typeof cols)[number]) => string, bold = false) => {
    let x = cx;
    line([cx, ly], [R, ly]);
    for (const c of cols) text(x + 1.2, ly + 3.6, fit(cell(c), c[1] * col - 1.6, 2.2), 2.2, bold ? ' class="b"' : ''), (x += c[1] * col);
    ly += rh;
  };
  row((c) => c[0], true);
  shown.forEach((l, i) => row((c) => c[2](l, i)));
  line([cx, ly], [R, ly]);
  if (shown.length < o.lines.length) text(cx + 2, ly + 4, tr('Mais {n} linhas: baixe a lista em CSV.', '{n} more lines: download the list as CSV.', { n: o.lines.length - shown.length }), 2.2);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}" font-family="Arial, Helvetica, sans-serif"><title>${esc(o.name)}</title>
<style>path{stroke-linejoin:round}.o{fill:#fff;stroke:#000;stroke-width:.3}.t{fill:none;stroke:#000;stroke-width:.15}.l{fill:none;stroke:#555;stroke-width:.12}.r{fill:none;stroke:#000;stroke-width:.35}.g{stroke:#000;stroke-width:.5}.f{fill:none;stroke:#000;stroke-width:.6}.b{font-weight:700}.h{paint-order:stroke;stroke:#fff;stroke-width:.9}</style>
<rect width="${W}" height="${H}" fill="#fff"/>
${out.join('\n')}
<rect class="f" x="25" y="7" width="${W - 32}" height="${H - 14}"/></svg>`;
  return { svg, scale: N, dims };
}
