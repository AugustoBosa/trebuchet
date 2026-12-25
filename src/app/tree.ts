// The list of parts beside the drawing: what the machine is made of and how close each part is to its limit.
import { tr } from '../i18n';
import { br } from '../labels';
import type { Part } from '../parts';
import type { Check } from '../structure';
import { icon } from './icons';

const ENERGY = ['cw', 'hanger', 'springs', 'crew', 'cam'], SHOT = ['proj', 'sling', 'string'];
export const esc = (t: string) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

// the parts in the order the drawing's balloons number them: what stands, what drives it, what flies, what was added
export function ordered(parts: Part[], free: boolean): Part[] {
  const at = (id: string) => (free ? (id[0] === 'b' ? 0 : 1) : id[0] === 'x' ? 3 : ENERGY.includes(id) ? 1 : SHOT.includes(id) ? 2 : 0);
  return [...parts].sort((a, b) => at(a.id) - at(b.id));
}
export function treeHtml(parts: Part[], selected: string | undefined, free: boolean, checks?: Map<string, Check>, hidden?: Set<string>): string {
  const fs = (id: string) => {
    const c = checks?.get(id);
    if (!c) return '';
    const v = 1 / c.u;
    return `<span class="fs ${v < 1 ? 'fail' : v < 2 ? 'warn' : 'ok'}" title="${tr('Fator de segurança na ruptura', 'Safety factor at rupture')}">${v >= 100 ? '> 99' : br(v, 2)}</span>`;
  };
  const eye = (id: string, title: string) => {
    const off = !!hidden?.has(id), label = off ? tr('Mostrar: {peca}', 'Show: {peca}', { peca: title }) : tr('Ocultar: {peca}', 'Hide: {peca}', { peca: title });
    return `<button type="button" class="eye" data-eye="${esc(id)}" aria-pressed="${off}" title="${esc(label)}" aria-label="${esc(label)}">${icon(off ? 'eye-off' : 'eye')}</button>`;
  };
  const item = (id: string, title: string, n?: number) => `<li${hidden?.has(id) ? ' class="off"' : ''}><button type="button" data-part="${esc(id)}"${id === (selected ?? '') ? ' aria-current="true"' : ''}>${n ? `<i class="n">${n}</i>` : ''}<span>${esc(title)}</span>${fs(id)}</button>${id ? eye(id, title) : ''}</li>`;
  return `<ul>${ordered(parts, free).map((p, i) => item(p.id, p.title, i + 1)).join('')}</ul><ul class="gen">${item('', tr('Tiro, ar e quebra', 'Shot, air and breaking'))}</ul>`;
}
