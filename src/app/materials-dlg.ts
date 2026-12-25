// The user's own materials: a small form over the material table (MPa and GPa on screen, Pa inside).
import { tr } from '../i18n';
import { BAR_MATS, isOwnMat, ownMats, sanitizeMat } from '../materials';
import { saveMats } from '../storage';
import { esc } from './tree';

const FIELDS = [['rho', 'ρ', 'kg/m³', 1], ['fm', 'f_m', 'MPa', 1e6], ['fc0', 'f_c0', 'MPa', 1e6], ['fv', 'f_v', 'MPa', 1e6], ['E', 'E', 'GPa', 1e9]] as const;
const NAMES = { rho: tr('Densidade', 'Density'), fm: tr('Resistência à flexão', 'Bending strength'), fc0: tr('Resistência à compressão', 'Compression strength'), fv: tr('Resistência ao corte', 'Shear strength'), E: tr('Rigidez (módulo E)', 'Stiffness (modulus E)') };

// done: the id saved (undefined: the list changed, nothing chosen)
export function mountMaterials(done: (id: string | undefined) => void) {
  const dlg = document.getElementById('mat-dlg') as HTMLDialogElement, body = document.getElementById('mat-body')!;
  let id = ''; // the one being edited; '' = a new one
  const draw = (from: string, name: string) => {
    const m = BAR_MATS[from], own = Object.entries(ownMats());
    body.innerHTML = `
      <label><span>${tr('Material', 'Material')}</span><select name="which"><option value="">${tr('novo', 'new')}</option>${own.map(([k, x]) => `<option value="${k}"${k === id ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label>
      ${id ? '' : `<label><span>${tr('Começar de', 'Start from')}</span><select name="from">${Object.entries(BAR_MATS).map(([k, x]) => `<option value="${k}"${k === from ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label>`}
      <label><span>${tr('Nome', 'Name')}</span><input type="text" name="label" required maxlength="60" value="${esc(name)}"></label>
      ${FIELDS.map(([k, , u, f]) => `<label><span>${NAMES[k]} (${u})</span><input type="number" name="${k}" required min="0" step="any" value="${+(m[k] / f).toPrecision(5)}"></label>`).join('')}
      <label><span>${tr('Tipo', 'Kind')}</span><select name="metal"><option value="">${tr('madeira', 'wood')}</option><option value="1"${m.metal ? ' selected' : ''}>${tr('metal', 'metal')}</option></select></label>
      <p class="muted">${tr('Use valores médios de ruptura; em metal, o limite de escoamento. O tipo decide a conta: NBR 7190 para madeira, NBR 8800 para metal.', 'Use mean values at rupture; for metal, the yield strength. The kind decides the check: NBR 7190 for wood, NBR 8800 for metal.')}</p>
      <p id="mat-err" role="alert"></p>
      <div class="row"><button type="submit">${tr('Salvar material', 'Save material')}</button>${id ? `<button type="button" class="ghost" data-del>${tr('Apagar', 'Delete')}</button>` : ''}</div>`;
  };
  const val = (n: string) => (body.querySelector(`[name="${n}"]`) as HTMLInputElement).value;
  body.addEventListener('change', (e) => {
    const n = (e.target as HTMLInputElement).name;
    if (n === 'which') (id = val('which')), draw(id || Object.keys(BAR_MATS)[0], id ? BAR_MATS[id].label : '');
    if (n === 'from') draw(val('from'), val('label'));
  });
  body.addEventListener('click', (e) => {
    if (!(e.target as HTMLElement).closest('[data-del]') || !confirm(tr('Apagar "{nome}"? As peças feitas dele voltam ao material padrão.', 'Delete "{nome}"? Parts made of it go back to the default material.', { nome: BAR_MATS[id].label }))) return;
    delete BAR_MATS[id];
    saveMats();
    dlg.close();
    done(undefined);
  });
  dlg.querySelector('form')!.addEventListener('submit', (e) => {
    if ((e.submitter as HTMLElement | null)?.classList.contains('close')) return;
    e.preventDefault();
    const mat = sanitizeMat({ label: val('label'), metal: val('metal') === '1', ...Object.fromEntries(FIELDS.map(([k, , , f]) => [k, +val(k) * f])) });
    if (!mat) return void (document.getElementById('mat-err')!.textContent = tr('Algum valor está fora do possível. Confira as unidades.', 'Some value is out of range. Check the units.'));
    if (!id) for (let n = Date.now(); BAR_MATS[(id = `u-${n.toString(36)}`)]; n++);
    BAR_MATS[id] = mat;
    saveMats();
    dlg.close();
    done(id);
  });
  return (edit = '') => {
    id = isOwnMat(edit) && BAR_MATS[edit] ? edit : '';
    const from = BAR_MATS[edit] ? edit : Object.keys(BAR_MATS)[0];
    draw(from, id ? BAR_MATS[id].label : '');
    dlg.showModal();
  };
}
