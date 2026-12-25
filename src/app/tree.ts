// The list of parts beside the drawing: what the machine is made of and how close each part is to its limit.
import { tr } from '../i18n';
import { br } from '../labels';
import type { Part } from '../parts';
import type { Check } from '../structure';
import { icon } from './icons';

const ENERGY = ['cw', 'hanger', 'springs', 'crew', 'cam'], SHOT = ['proj', 'sling', 'string'];
export const esc = (t: string) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export function treeHtml(parts: Part[], selected: string | undefined, free: boolean, checks?: Map<string, Check>, hidden?: Set<string>): string {
  const groups: [string, Part[]][] = free
    ? [[tr('Corpos', 'Bodies'), parts.filter((p) => p.id[0] === 'b')], [tr('Ligações', 'Joints'), parts.filter((p) => p.id[0] === 'j')]]
    : [
        [tr('Estrutura', 'Structure'), parts.filter((p) => p.id[0] !== 'x' && !ENERGY.includes(p.id) && !SHOT.includes(p.id))],
        [tr('Energia', 'Energy'), parts.filter((p) => ENERGY.includes(p.id))],
        [tr('Projétil e funda', 'Projectile and sling'), parts.filter((p) => SHOT.includes(p.id))],
        [tr('Acrescentadas', 'Added'), parts.filter((p) => p.id[0] === 'x')],
      ];
  const fs = (id: string) => {
    const c = checks?.get(id);
    if (!c) return '';
    const v = 1 / c.u;
    return `<span class="fs ${v < 1 ? 'fail' : v < 2 ? 'warn' : 'ok'}" title="${tr('Fator de segurança na ruptura', 'Safety factor at rupture')}">${tr('FS', 'SF')} ${v >= 100 ? '> 99' : br(v, 1)}</span>`;
  };
  const eye = (id: string, title: string) => {
    const off = !!hidden?.has(id), label = off ? tr('Mostrar: {peca}', 'Show: {peca}', { peca: title }) : tr('Ocultar: {peca}', 'Hide: {peca}', { peca: title });
    return `<button type="button" class="eye" data-eye="${esc(id)}" aria-pressed="${off}" title="${esc(label)}" aria-label="${esc(label)}">${icon(off ? 'eye-off' : 'eye')}</button>`;
  };
  const item = (id: string, title: string) => `<li${hidden?.has(id) ? ' class="off"' : ''}><button type="button" data-part="${esc(id)}"${id === (selected ?? '') ? ' aria-current="true"' : ''}><span>${esc(title)}</span>${fs(id)}</button>${id ? eye(id, title) : ''}</li>`;
  return `<ul>${item('', tr('Geral', 'General'))}</ul>` + groups.filter(([, ps]) => ps.length).map(([g, ps]) => `<h3>${g}</h3><ul>${ps.map((p) => item(p.id, p.title)).join('')}</ul>`).join('');
}
