import { describe, expect, it } from 'vitest';
import { machine } from '../src/assembly';
import { shoot } from '../src/app/compare-dlg';
import { bom } from '../src/bom';
import { dxf, pieces } from '../src/dxf';
import { presetSpecs, type Spec } from '../src/parts';
import { lift } from '../src/physics3d/lift';
import { defaultsFor, KINDS, type Kind } from '../src/presets';
import { PAPER, sheet, type Paper } from '../src/sheet';

const kinds = Object.keys(KINDS) as Kind[];
const setup = (k: Kind, spec: Spec = {}) => {
  const p = defaultsFor(k), m = machine(k, p, undefined), specs = presetSpecs(m, spec);
  return { p, m, specs, lines: bom(m, specs, (key) => key) };
};
const draw = (k: Kind, paper: Paper) => { const { m, specs, lines } = setup(k); return { ...sheet({ m, m3: lift(m), specs, lines, name: 'A & <b>', kind: k, author: '', date: '', facts: [], paper }), lines }; };

describe('prancha', () => {
  it.each(kinds.flatMap((k) => (['A4', 'A3'] as const).map((p) => [k, p] as const)))('%s em %s: tudo dentro da folha, todas as peças numeradas', (k, paper) => {
    const { svg, lines } = draw(k, paper), { w, h, col } = PAPER[paper];
    expect(svg).not.toMatch(/NaN|Infinity|undefined/);
    for (const d of svg.matchAll(/ class="o" d="M([^"]+)Z"/g)) for (const p of d[1].split('L')) {
      const [x, y] = p.split(' ').map(Number);
      expect(x).toBeGreaterThan(25); expect(x).toBeLessThan(w - 7 - col); expect(y).toBeGreaterThan(7); expect(y).toBeLessThan(h - 7);
    }
    for (const [, x, y] of svg.matchAll(/<path d="M([\d.]+) ([\d.]+)l/g)) { // arrowheads of the dimensions
      expect(+x).toBeLessThan(w - 7 - col - 1); expect(+x).toBeGreaterThan(26); expect(+y).toBeLessThan(h - 8);
    }
    expect(svg.match(/<circle cx="[^"]+" cy="[^"]+" r="0\.5"/g)!.length).toBe(lines.length);
    expect(svg).toContain('A &#38; &#60;b&#62;');
  });
  it('as cotas são os valores do modelo', () => {
    const p = defaultsFor('fixed'), v = draw('fixed', 'A3').dims.map((d) => d.value);
    for (const want of [p.pivotHeight, p.longArm, p.shortArm, p.slingLength]) expect(Math.min(...v.map((x) => Math.abs(x - want)))).toBeLessThan(1e-9);
  });
});

describe('DXF', () => {
  // group code / value pairs → entities
  const read = (text: string) => {
    const t = text.trimEnd().split('\r\n'), out: Record<string, string>[] = [];
    for (let i = 0; i < t.length; i += 2) t[i] === '0' ? out.push({ 0: t[i + 1] }) : out.length && (out[out.length - 1][t[i]] = t[i + 1]);
    return out;
  };
  it('braço 6 × 16: comprimento, seção e furo do eixo em milímetros', () => {
    const { p, m, specs, lines } = setup('fixed', { arm: { shape: 'rect', b: 0.06, h: 0.16 } });
    const list = pieces(m, specs, lines, new Set(['b:0'])), e = read(dxf(list)), L = 1000 * (p.longArm + p.shortArm);
    expect(list.length).toBe(1);
    expect(e[0]).toMatchObject({ 0: 'SECTION', 2: 'HEADER' });
    expect(e[e.length - 1][0]).toBe('EOF');
    const cut = e.filter((x) => x[0] === 'LINE' && x[8] === 'CUT'), len = cut.map((x) => Math.hypot(+x[11] - +x[10], +x[21] - +x[20]));
    for (const want of [L, 60, 160]) expect(len.some((v) => Math.abs(v - want) < 1e-3)).toBe(true);
    const holes = e.filter((x) => x[0] === 'CIRCLE' && x[8] === 'HOLE');
    expect(holes.length).toBe(1);
    expect(+holes[0][40]).toBeCloseTo(1000 * p.axleRadius, 6);
    expect(Math.min(+holes[0][10], L - +holes[0][10])).toBeCloseTo(1000 * p.shortArm, 3);
  });
  it('furo maior que a barra (eixo de 10 cm no braço padrão de 9,6 cm) não vira corte, só aviso', () => {
    const { m, specs, lines } = setup('fixed'), text = dxf(pieces(m, specs, lines, new Set(['b:0'])));
    expect(read(text).some((x) => x[8] === 'HOLE')).toBe(false);
    expect(text).toContain('furo maior que a barra');
  });
  it.each(kinds)('%s: todas as barras da lista, nenhuma corda', (k) => {
    const { m, specs, lines } = setup(k), list = pieces(m, specs, lines), text = dxf(list);
    expect(list.reduce((s, x) => s + x.qty, 0)).toBe(lines.filter((l) => l.cut !== undefined && l.mass !== undefined).reduce((s, l) => s + l.qty, 0));
    expect(text).not.toMatch(/NaN|undefined|[^\x00-\x7f]/);
  });
});

it('comparar: o mesmo tiro dá os mesmos números, e o alcance é o da simulação', () => {
  const d = { version: 2 as const, name: 'x', kind: 'fixed' as const, params: defaultsFor('fixed') }, a = shoot(d), b = shoot({ ...d, params: { ...d.params, cwMass: 2 * d.params.cwMass } });
  expect(shoot(d).v).toEqual(a.v);
  expect(a.v[0]).toBeCloseTo(183.8, 0);
  expect(b.v[0]!).toBeGreaterThan(a.v[0]!);
});
