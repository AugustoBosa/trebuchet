// Cut drawings in DXF (R12, the version every CAD and laser shop reads): each bar in true size, in millimeters, with
// its side, its top, its section and the holes of its pins.
import type { Line } from './bom';
import { bodyName, br } from './labels';
import { tr } from './i18n';
import type { Mechanism } from './physics/model';
import { lookOf, outline, type SpecOf } from './solids';
import type { PartSpec } from './materials';

export interface Piece { name: string; qty: number; L: number; sec: PartSpec; mat: string; holes: { x: number; y: number; r?: number }[] } // m; r unknown: only the center is marked

// lines of the parts list that are bars; same-named ones with different holes are drawn apart
export function pieces(m: Mechanism, specs: SpecOf, lines: Line[], only?: Set<string>): Piece[] {
  const look = lookOf(m, specs), out: Piece[] = [];
  for (const l of lines) {
    if (l.cut === undefined) continue;
    const groups = new Map<string, Piece>();
    for (const ref of l.refs) {
      const [k, i, role] = ref.split(':');
      if (only && !only.has(role ? `f:${i}` : ref) && !(role && only.has(`j:${i}`))) continue;
      const j = m.joints[+i];
      if (k !== 'b' && k !== 'f' && k !== 't' && (j?.kind === 'rope' || j?.kind === 'cam')) continue; // ropes: nothing to cut out
      const sec = k === 'f' ? look(`j:${i}`, 'frame').sec : k === 't' ? look(`j:${i}`, 'tower').sec : look(ref).sec;
      const holes = k !== 'b' ? [] : m.joints.flatMap((p, n) => {
        if (p.kind !== 'pin' || (p.a !== +i && p.b !== +i)) return [];
        const at = p.a === +i ? p.pa : p.pb, r = p.friction?.radius ?? (n === m.axle ? 0.05 : undefined);
        return [{ x: at[0] + l.cut! / 2, y: at[1], ...(r ? { r } : {}) }];
      }).filter((h, n, all) => all.findIndex((o) => Math.hypot(o.x - h.x, o.y - h.y) < 1e-6) === n).sort((a, b) => a.x - b.x);
      const id = JSON.stringify(holes), had = groups.get(id);
      if (had) had.qty++;
      else groups.set(id, { name: l.name || (k === 'b' ? bodyName(m.bodies[+i].name) : ''), qty: 1, L: l.cut, sec, mat: l.mat, holes });
    }
    out.push(...groups.values());
  }
  return out;
}

const LAYERS: [string, number][] = [['CUT', 7], ['HOLE', 1], ['CENTER', 4], ['HIDDEN', 8], ['TEXT', 3]];
export function dxf(list: Piece[]): string {
  const out: string[] = [], put = (...v: (string | number)[]) => { for (let i = 0; i < v.length; i += 2) out.push(String(v[i]), String(v[i + 1])); };
  const n = (v: number) => +v.toFixed(4);
  const line = (x0: number, y0: number, x1: number, y1: number, layer = 'CUT') => put(0, 'LINE', 8, layer, 10, n(x0), 20, n(y0), 30, 0, 11, n(x1), 21, n(y1), 31, 0);
  const circle = (x: number, y: number, r: number, layer = 'CUT') => put(0, 'CIRCLE', 8, layer, 10, n(x), 20, n(y), 30, 0, 40, n(r));
  const box = (x: number, y: number, w: number, h: number, layer = 'CUT') => (line(x, y, x + w, y, layer), line(x + w, y, x + w, y + h, layer), line(x + w, y + h, x, y + h, layer), line(x, y + h, x, y, layer));
  const plain = (s: string) => Array.from(s, (c) => (c.charCodeAt(0) < 127 ? c : `\\U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`)).join('').replace(/[\r\n]/g, ' ');
  put(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 0, 'ENDSEC', 0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', 70, LAYERS.length);
  for (const [l, c] of LAYERS) put(0, 'LAYER', 2, l, 70, 0, 62, c, 6, 'CONTINUOUS');
  put(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
  let y = 0;
  for (const p of list) {
    const o = outline(p.sec), w = (k: 0 | 1, q = o.outer) => 1000 * (Math.max(...q.map((v) => v[k])) - Math.min(...q.map((v) => v[k])));
    const round = p.sec.shape === 'round' || p.sec.shape === 'ctube', L = 1000 * p.L, B = w(0), H = w(1), gap = Math.max(40, H), size = Math.max(4, Math.min(30, L / 40));
    const fits = (h: { y: number; r?: number }) => !!h.r && 1000 * (Math.abs(h.y) + h.r) < H / 2; // a hole wider than the bar would cut it in two: only its center is marked
    y -= H + size * 2.5;
    // side: the face the pins go through
    box(0, y, L, H);
    line(-0.02 * L, y + H / 2, 1.02 * L, y + H / 2, 'CENTER');
    for (const h of p.holes) {
      const cx = 1000 * h.x, cy = y + H / 2 + 1000 * h.y, c = 1000 * (h.r ?? 0) + 5;
      if (fits(h)) circle(cx, cy, 1000 * h.r!, 'HOLE');
      line(cx - c, cy, cx + c, cy, 'CENTER'), line(cx, cy - c, cx, cy + c, 'CENTER');
    }
    // section, to the right
    const sx = L + gap + B / 2, sy = y + H / 2;
    if (round) circle(sx, sy, B / 2), o.inner && circle(sx, sy, w(0, o.inner) / 2);
    else box(sx - B / 2, y, B, H), o.inner && box(sx - w(0, o.inner) / 2, sy - w(1, o.inner) / 2, w(0, o.inner), w(1, o.inner));
    const holes = p.holes.map((h) => `${h.r ? `Ø${br(2000 * h.r, 1)} ` : ''}@ ${br(1000 * h.x, 0)}`).join('; ');
    const label = `${p.qty}x ${p.name} - ${br(L, 0)} x ${round ? `Ø${br(B, 1)}` : `${br(B, 1)} x ${br(H, 1)}`} mm - ${p.mat}${holes ? ` - ${tr('furos', 'holes')}: ${holes}` : ''}${p.holes.some((h) => h.r && !fits(h)) ? ` - ${tr('ATENÇÃO: furo maior que a barra, só o centro foi marcado', 'WARNING: hole wider than the bar, only its center is marked')}` : ''}`;
    put(0, 'TEXT', 8, 'TEXT', 10, 0, 20, n(y + H + size * 0.6), 30, 0, 40, n(size), 1, plain(label));
    // from above, under it (a round bar looks the same)
    if (!round) {
      y -= B + gap / 2;
      box(0, y, L, B);
      for (const h of p.holes) if (fits(h)) for (const s of [-1, 1]) line(1000 * (h.x + s * h.r!), y, 1000 * (h.x + s * h.r!), y + B, 'HIDDEN');
    }
    y -= gap;
  }
  put(0, 'ENDSEC', 0, 'EOF');
  return out.join('\r\n') + '\r\n';
}
