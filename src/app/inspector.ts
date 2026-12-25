// The properties panel: the general form (what belongs to no part) and the card of the selected part.
import { tr } from '../i18n';
import { HINTS, LABELS, RANGES } from '../labels';
import type { Part } from '../parts';
import type { Params } from '../presets';
import { icon } from './icons';
import { esc } from './tree';

// Conditions of the shot, not dimensions of a part. Every other parameter lives on its part's card (test/app.test.ts checks it).
export const SHOT: (keyof Params)[] = ['releaseDeg'];
export const ENV: (keyof Params)[] = ['airDensity', 'dragCd', 'axleMu', 'troughMu', 'rollCrr', 'impactE'];

export type Fold = 'dims' | 'mat' | 'check';

export function generalHtml(fields: (keyof Params)[], params: Params): string {
  const field = (f: keyof Params) => {
    const [min, max, step] = RANGES[f];
    return `<label title="${esc(HINTS[f])}"><span>${LABELS[f]}</span>
      <input type="number" aria-label="${LABELS[f]}" data-num="${f}" step="any" value="${params[f]}">
      <input type="range" aria-label="${LABELS[f]}" name="${f}" min="${min}" max="${max}" step="${step}" value="${params[f]}"></label>`;
  };
  return ([[tr('Disparo', 'Shot'), SHOT], [tr('Ar, atrito e impactos', 'Air, friction and impacts'), ENV]] as const)
    .map(([title, list]) => [title, list.filter((f) => fields.includes(f))] as const)
    .filter(([, fs]) => fs.length)
    .map(([title, fs]) => `<div class="group"><h2>${title}</h2>${fs.map(field).join('')}</div>`)
    .join('');
}

// can: what may be done to this part besides hiding it; top: what the shot says about it; open: the groups the user left open
export function cardHtml(part: Part, can: { copy: boolean; del: boolean; fea: boolean; dxf: boolean }, top: string, open: Partial<Record<Fold, boolean>>): string {
  const input = (row: Part['rows'][number], i: number) => {
    const inp = row.input!, name = `data-i="${i}" aria-label="${esc(row.label)}"`;
    if (inp.kind === 'select') return `<select ${name}>${inp.options.map(([v, l]) => `<option value="${esc(v)}"${v === inp.value ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    if (inp.kind === 'text') return `<input type="text" ${name} value="${esc(inp.value)}">`;
    const v = +inp.value.toPrecision(6);
    const limits = `${inp.min !== undefined ? ` min="${inp.min}"` : ''}${inp.max !== undefined ? ` max="${inp.max}"` : ''}`;
    const field = `<input type="number" ${name} step="any"${limits} value="${v}">`;
    return (inp.unit ? `<span class="unit">${field}<span>${esc(inp.unit)}</span></span>` : field)
      + (inp.min !== undefined && inp.max !== undefined ? `<input type="range" ${name} step="${inp.step ?? 'any'}"${limits} value="${v}">` : '');
  };
  const line = (row: Part['rows'][number], i: number) => `<div class="r${row.status ? ` ${row.status}` : ''}"${row.hint ? ` title="${esc(row.hint)}"` : ''}><span>${esc(row.label)}</span>${row.input ? input(row, i) : `<b>${esc(row.value ?? '')}</b>`}${row.note ? `<small>${esc(row.note)}</small>` : ''}</div>`;
  const fold = (k: Fold, title: string, first: boolean) => {
    const rows = part.rows.map((r, i) => ((r.g ?? 'dims') === k ? line(r, i) : '')).join('');
    return rows && `<details class="more" data-fold="${k}"${open[k] ?? first ? ' open' : ''}><summary>${title}</summary>${rows}</details>`;
  };
  return `<header><h2>${esc(part.title)}</h2>
      <button type="button" class="ghost icon-btn" data-act="close" aria-label="${tr('Fechar a ficha', 'Close the card')}">${icon('x')}</button>
    </header>
    ${top}
    ${fold('dims', tr('Medidas', 'Dimensions'), !top.includes('sec-options'))}${fold('mat', tr('Material e corte', 'Material and cut'), false)}${fold('check', tr('Contas da verificação', 'The checks in numbers'), false)}
    ${part.note ? `<p class="note">${esc(part.note)}</p>` : ''}
    <div class="acts">${([['fea', tr('Analisar peça', 'Analyse part'), can.fea], ['hide', tr('Ocultar', 'Hide'), true], ['isolate', tr('Isolar', 'Isolate'), true], ['dxf', 'DXF', can.dxf], ['copy', tr('Duplicar', 'Duplicate'), can.copy], ['mirror', tr('Espelhar', 'Mirror'), can.copy], ['delete', tr('Apagar', 'Delete'), can.del]] as const).filter((x) => x[2]).map(([k, l]) => `<button type="button" class="ghost" data-act="${k}">${l}</button>`).join('')}</div>`;
}
