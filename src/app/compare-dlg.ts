// Two designs side by side: both machines cocked, their flights on one pair of axes and their numbers.
import { bom, costOf } from '../bom';
import { allSpecs, machine as assemble } from '../assembly';
import { niceStep } from '../charts';
import { tr } from '../i18n';
import { br } from '../labels';
import { borrowMats } from '../materials';
import { simulate, stillResult, type Result } from '../physics/solver';
import type { Mechanism } from '../physics/model';
import { presetSpecs, sketchSpecs } from '../parts';
import { lift } from '../physics3d/lift';
import { solids } from '../sheet';
import { defaultsFor, defaultSpec, KINDS, type Kind } from '../presets';
import { drawMachine, type Bounds } from '../render';
import { compile } from '../sketch';
import type { SpecOf } from '../solids';
import { listDesigns, type Design } from '../storage';
import { assess, byPart } from '../structure';
import { esc } from './tree';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
interface Shot { m: Mechanism; r: Result; specs: SpecOf; v: (number | undefined)[] }

const LABELS: [string, string, number, true?][] = [
  [tr('Alcance', 'Range'), 'm', 1, true], [tr('Eficiência', 'Efficiency'), '%', 1, true], [tr('Velocidade de saída', 'Release speed'), 'm/s', 1], [tr('Altura máxima do voo', 'Highest point of the flight'), 'm', 1],
  [tr('Tempo de voo', 'Flight time'), 's', 2], [tr('Pico de força no eixo', 'Peak force on the axle'), 'kN', 2], [tr('Pico de tração na funda', 'Peak sling tension'), 'kN', 2],
  [tr('Menor FS (ruptura)', 'Lowest SF (rupture)'), '', 2, true], [tr('Massa das peças', 'Mass of the parts'), 'kg', 1], [tr('Custo das peças com preço', 'Cost of the priced parts'), '', 2],
];
export function shoot(d: Design): Shot {
  const m = d.kind === 'free' ? compile(d.sketch!) : assemble(d.kind, d.params, d.edits), specs = d.kind === 'free' ? sketchSpecs(d.sketch!) : presetSpecs(m, allSpecs(d.spec ?? {}, d.edits)), r = simulate(m, { afterRelease: 0, loadEvery: 4 });
  if (r.error) throw new Error(r.error);
  const u = Math.max(0, ...[...byPart(assess(m, r, specs, 'rupture')).values()].map((c) => c.u)), lines = bom(m, specs, () => undefined);
  const cost = lines.reduce((s, l) => s + (costOf(l, d.prices?.[l.key]) ?? 0), 0);
  return { m, r, specs, v: [r.range, r.inputEnergy > 0 ? 100 * r.efficiency : undefined, r.release?.speed, r.flight.length ? Math.max(...r.flight.map((p) => p[1])) : undefined, r.flight.length ? (r.flight.length - 1) * 1e-3 : undefined,
    r.peakForce[m.axle] / 1000, r.peakForce[m.sling] / 1000, u > 0 ? 1 / u : undefined, lines.reduce((s, l) => s + (l.mass ?? 0), 0), cost || undefined] };
}

// what the drawing has to hold: every piece of the machine at rest
function boxOf({ m, specs }: Shot): Bounds {
  const p = solids(m, lift(m), specs).flatMap((s) => (s.round ? [-1, 1].map((k) => [s.mid[0] + k * s.round!, s.mid[1] + k * s.round!]) : s.pts)), x = p.map((v) => v[0]), y = p.map((v) => v[1]);
  const pad = 0.05 * (Math.max(...x) - Math.min(...x));
  return { x0: Math.min(...x) - pad, x1: Math.max(...x) + pad, y0: Math.min(0, ...y) - pad, y1: Math.max(...y) + pad };
}

function flightsSvg(rs: Result[], names: string[]): string {
  const W = 900, pad = 40, pts = rs.map((r) => r.flight.filter((_, i) => i % 10 === 0 || i === r.flight.length - 1)), all = pts.flat();
  if (!all.length) return '';
  const x0 = Math.min(0, ...all.map((p) => p[0])), x1 = Math.max(1, ...all.map((p) => p[0])), y1 = Math.max(1, ...all.map((p) => p[1])), k = Math.min((W - pad - 20) / (x1 - x0), 260 / y1), H = y1 * k + 48; // same scale both ways
  const X = (x: number) => pad + (x - x0) * k, Y = (y: number) => H - 26 - y * k, step = niceStep(x1 - x0, 10), ticks = Array.from({ length: Math.floor((x1 - x0) / step) + 1 }, (_, i) => (Math.ceil(x0 / step) + i) * step).filter((x) => x <= x1), up = niceStep(y1, 4);
  return `<svg viewBox="0 0 ${W} ${H.toFixed(0)}" role="img" aria-label="${tr('Trajetórias dos dois projetos', 'Flights of both designs')}">
    ${ticks.map((x) => `<path class="grid" d="M${X(x)} 14V${Y(0)}"/><text x="${X(x)}" y="${H - 8}" text-anchor="middle">${br(x, step < 1 ? 1 : 0)}${x === ticks[ticks.length - 1] ? ' m' : ''}</text>`).join('')}
    ${Array.from({ length: Math.floor(y1 / up) }, (_, i) => (i + 1) * up).map((y) => `<path class="grid" d="M${pad} ${Y(y)}H${W - 20}"/><text x="${pad - 6}" y="${Y(y) + 4}" text-anchor="end">${br(y, up < 1 ? 1 : 0)}</text>`).join('')}
    <path class="soil" d="M${pad} ${Y(0)}H${W - 20}"/>
    ${pts.map((p, i) => (p.length ? `<path class="fl f${i}" d="M${p.map((q) => `${X(q[0]).toFixed(1)} ${Y(q[1]).toFixed(1)}`).join('L')}"><title>${esc(names[i])}</title></path>` : '')).join('')}</svg>`;
}

export function mountCompare(now: () => Design) {
  const dlg = $<HTMLDialogElement>('cmp-dlg'), sel = [$<HTMLSelectElement>('cmp-a'), $<HTMLSelectElement>('cmp-b')], out = $('cmp-out');
  let list = new Map<string, Design>();
  // a saved design's own materials are only borrowed: comparing it doesn't register them
  const draw = () => borrowMats(Object.assign({}, ...sel.map((s) => list.get(s.value)?.mats)), paint);
  const paint = () => {
    const ds = sel.map((s) => list.get(s.value)!), names = ds.map((d) => d.name);
    let two: Shot[];
    try {
      two = ds.map(shoot);
    } catch (e) {
      sel.forEach((_, i) => ($<HTMLCanvasElement>(`cmp-m${i}`).hidden = true));
      return void (out.innerHTML = `<p role="alert">${esc((e as Error).message)}</p>`);
    }
    const boxes = two.map((s) => boxOf(s)), w = Math.max(...boxes.map((b) => b.x1 - b.x0)), h = Math.max(...boxes.map((b) => b.y1 - b.y0));
    two.forEach((s, i) => { // one scale for both, so their sizes compare
      const c = $<HTMLCanvasElement>(`cmp-m${i}`), b = boxes[i], x = (b.x0 + b.x1) / 2;
      c.hidden = false;
      drawMachine(c, s.m, stillResult(s.m), 0, { x0: x - w / 2, x1: x + w / 2, y0: b.y0, y1: b.y0 + h }, undefined, undefined, s.specs);
    });
    const rows = LABELS.flatMap(([label, unit, dg, more], i) => {
      const [a, b] = two.map((s) => s.v[i]);
      if (a === undefined && b === undefined) return [];
      const d = a !== undefined && b !== undefined ? b - a : undefined, show = (v: number | undefined) => (v === undefined ? '—' : v > 1000 && !unit && more ? '> 1000' : `${br(v, dg)} ${unit}`.trim());
      const same = d === undefined || Math.abs(d) < 0.5 * 10 ** -dg, cls = same || !more ? '' : d! > 0 ? 'ok' : 'bad';
      return [`<tr><th scope="row">${label}</th><td class="n">${show(a)}</td><td class="n">${show(b)}</td><td class="n ${cls}">${d === undefined ? '—' : same ? '=' : `${d > 0 ? '+' : '−'}${br(Math.abs(d), dg)}${a ? ` (${d > 0 ? '+' : '−'}${br(Math.abs((100 * d) / a), 0)} %)` : ''}`}</td></tr>`];
    });
    out.innerHTML = `<div class="flights">${flightsSvg(two.map((s) => s.r), names)}</div><div class="scroll"><table class="fs"><thead><tr><th></th><th scope="col"><i class="key k0"></i>${esc(names[0])}</th><th scope="col"><i class="key k1"></i>${esc(names[1])}</th><th scope="col">${tr('Diferença', 'Difference')}</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>
      <p class="muted">${tr('Tiros no motor plano, sem vento e sem quebra.', 'Shots on the planar engine, without wind or breaking.')}</p>`;
  };
  sel.forEach((s) => s.addEventListener('change', draw));
  return () => {
    const cur = now(), saved = listDesigns();
    list = new Map([['now', { ...cur, name: `${cur.name} (${tr('aberto agora', 'open now')})` }], ...saved.map((d, i): [string, Design] => [`s${i}`, d]),
      ...(Object.keys(KINDS) as Kind[]).map((k): [string, Design] => [`k:${k}`, { version: 2, name: KINDS[k].label, kind: k, params: defaultsFor(k), spec: defaultSpec(k) }])]);
    const group = (label: string, keys: string[]) => (keys.length ? `<optgroup label="${label}">${keys.map((k) => `<option value="${k}">${esc(list.get(k)!.name)}</option>`).join('')}</optgroup>` : '');
    const keys = [...list.keys()], html = `<option value="now">${esc(list.get('now')!.name)}</option>${group(tr('Projetos salvos', 'Saved projects'), keys.filter((k) => k[0] === 's'))}${group(tr('Máquinas prontas', 'Ready-made machines'), keys.filter((k) => k[0] === 'k'))}`;
    sel.forEach((s) => (s.innerHTML = html));
    sel[0].value = 'now';
    // against the first saved one, else the same machine as it comes, else another machine
    const changed = cur.kind !== 'free' && (cur.edits || JSON.stringify([cur.params, cur.spec]) !== JSON.stringify([defaultsFor(cur.kind), defaultSpec(cur.kind)]));
    sel[1].value = saved.length ? 's0' : changed ? `k:${cur.kind}` : cur.kind === 'fixed' ? 'k:hinged' : 'k:fixed';
    dlg.showModal();
    draw();
  };
}
