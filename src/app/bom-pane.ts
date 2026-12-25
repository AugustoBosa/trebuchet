// The parts list tab: what to buy, how long to cut it, what it weighs and what it costs.
import { costOf, type Line, type Prices } from '../bom';
import { tr } from '../i18n';
import { br } from '../labels';
import { esc } from './tree';

export const HEAD = () => [tr('Peça', 'Part'), tr('Qtd.', 'Qty'), tr('Corte (m)', 'Cut (m)'), tr('Seção', 'Section'), tr('Material', 'Material'), tr('Massa (kg)', 'Mass (kg)')];
export const totals = (lines: Line[], prices: Prices) => ({
  mass: lines.reduce((s, l) => s + (l.mass ?? 0), 0),
  cost: lines.reduce((s, l) => s + (costOf(l, prices[l.key]) ?? 0), 0),
  missing: lines.filter((l) => costOf(l, prices[l.key]) === undefined).length,
});

export function bomHtml(lines: Line[], prices: Prices): string {
  if (!lines.length) return `<p class="muted">${tr('A lista aparece quando a máquina estiver montada.', 'The list appears once the machine is put together.')}</p>`;
  const t = totals(lines, prices), seen = new Set<string>();
  const price = (l: Line) => {
    const p = prices[l.key];
    if (seen.has(l.key)) return `<td class="n muted">${p ? br(p.v, 2) : '″'}</td>`; // one price per material and size: typed on its first line
    seen.add(l.key);
    const by = (l.cut === undefined ? ['kg'] : l.mass === undefined ? ['m'] : ['m', 'kg']) as ('m' | 'kg')[], per = p && by.includes(p.per) ? p.per : by[0], what = esc(`${l.mat}, ${l.sec}`);
    return `<td class="n price"><input type="number" min="0" step="any" data-price="${esc(l.key)}" value="${p?.v ?? ''}" aria-label="${tr('Preço', 'Price')}: ${what}">
      <select data-per="${esc(l.key)}" aria-label="${tr('Preço por', 'Price per')}: ${what}"${by.length < 2 ? ' disabled' : ''}>${by.map((u) => `<option value="${u}"${u === per ? ' selected' : ''}>/ ${u}</option>`).join('')}</select></td>`;
  };
  const row = (l: Line) => {
    const c = costOf(l, prices[l.key]);
    return `<tr><td>${esc(l.name)}</td><td class="n">${l.qty}</td><td class="n">${l.cut === undefined ? '—' : br(l.cut, 2)}</td><td>${esc(l.sec)}</td><td>${esc(l.mat)}</td><td class="n">${l.mass === undefined ? '—' : br(l.mass, 1)}</td>${price(l)}<td class="n">${c === undefined ? '—' : br(c, 2)}</td></tr>`;
  };
  return `<div class="scroll"><table class="fs bom"><thead><tr>${[...HEAD(), tr('Preço', 'Price'), tr('Custo', 'Cost')].map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead>
    <tbody>${lines.map(row).join('')}</tbody>
    <tfoot><tr><th scope="row" colspan="5">${tr('Total', 'Total')}</th><td class="n">${br(t.mass, 1)}</td><td></td><td class="n">${br(t.cost, 2)}</td></tr></tfoot></table></div>
    <p class="muted">${t.missing ? tr('{n} linhas ainda sem preço.', '{n} lines still without a price.', { n: t.missing }) : ''} ${tr('Não entram: pinos entre peças, molas, trilhos, roletes, parafusos e a sobra de corte.', 'Left out: pins between parts, springs, tracks, rollers, bolts and cutting waste.')}</p>`;
}
export const bomRows = (lines: Line[], prices: Prices): (string | number)[][] => {
  const t = totals(lines, prices);
  return [
    [...HEAD(), tr('Preço', 'Price'), tr('Unidade do preço', 'Price unit'), tr('Custo', 'Cost')],
    ...lines.map((l) => { const p = prices[l.key], c = costOf(l, p); return [l.name, l.qty, l.cut === undefined ? '' : +l.cut.toFixed(3), l.sec, l.mat, l.mass === undefined ? '' : +l.mass.toFixed(2), p?.v ?? '', p?.per ?? '', c === undefined ? '' : +c.toFixed(2)]; }),
    [tr('Total', 'Total'), '', '', '', '', +t.mass.toFixed(2), '', '', +t.cost.toFixed(2)],
  ];
};
