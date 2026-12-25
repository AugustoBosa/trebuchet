// The numbers of a shot: title block on the drawing, results, energy, structure, chart series and their table.
import { css, type ChartSpec } from '../charts';
import { tr } from '../i18n';
import { bodyName, br } from '../labels';
import type { Checks } from '../parts';
import { G, type Mechanism } from '../physics/model';
import type { Result } from '../physics/solver';
import { byPart, type Assessment, type Check, type Mode } from '../structure';
import { esc } from './tree';

const $ = (id: string) => document.getElementById(id)!;
// kJ for full-size machines, J for tabletop ones
const joules = (j: number) => (Math.abs(j) < 1000 ? `${br(j, 1)} J` : `${br(j / 1000, 2)} kJ`);

// the previous shot of a different design: range and efficiency show how much the last change gained or lost
type Shot = { key: string; range: number; eff: number };
let prevShot: Shot | undefined, shownShot: Shot | undefined;
const delta = (now: number, before: number | undefined, d: number, unit: string) => {
  if (before === undefined || Number.isNaN(before) || Math.abs(now - before) < 0.5 * 10 ** -d) return '';
  const up = now > before;
  return `<span class="${up ? 'up' : 'down'}" title="${tr('Contra o tiro anterior', 'Against the previous shot')}">${up ? '+' : '−'}${br(Math.abs(now - before), d)}${unit}</span>`;
};

export const clearResults = () => {
  for (const id of ['block', 'nums', 'warn', 'stats', 'physics', 'structure']) $(id).innerHTML = '';
  $('data-table').hidden = true;
};

// key: the design that was fired (re-runs of the same one keep the old comparison)
export function showStats(r: Result, m: Mechanism, o: { key: string; lateral?: number; broke?: boolean }) {
  const range = r.range, eff = r.inputEnergy > 0 ? r.efficiency * 100 : NaN;
  if (shownShot && shownShot.key !== o.key) prevShot = shownShot;
  shownShot = { key: o.key, range, eff };
  const main: [string, string, string][] = [
    [tr('Alcance', 'Range'), `${br(range, 1)} m`, o.broke ? tr('quebrou', 'broke') : delta(range, prevShot?.range, 1, ' m')],
    [tr('Eficiência', 'Efficiency'), Number.isNaN(eff) ? '—' : `${br(eff, 1)} %`, Number.isNaN(eff) ? '' : delta(eff, prevShot?.eff, 1, ' %')],
  ];
  $('block').innerHTML = main.map(([k, v, d]) => `<div><dt>${k}</dt><dd>${v}<small>${d}</small></dd></div>`).join('');
  const kN = (f: number) => (f < 1000 ? `${br(f, 0)} N` : `${br(f / 1000, 1)} kN`);
  $('nums').innerHTML = [...main, [tr('Velocidade de saída', 'Release speed'), r.release ? `${br(r.release.speed, 1)} m/s` : '—', ''], [tr('Tempo de voo', 'Flight time'), r.flight.length ? `${br((r.flight.length - 1) * 1e-3, 2)} s` : '—', ''],
    [tr('Força no eixo', 'Force on the axle'), kN(r.peakForce[m.axle]), ''], [tr('Força na funda', 'Force on the sling'), kN(r.peakForce[m.sling]), '']].map(([k, v, d]) => `<div><dt>${k}</dt><dd>${v}${d ? `<small>${d}</small>` : ''}</dd></div>`).join('');
  const b = r.peakBending;
  const items: [string, string, string?][] = [
    ...(o.lateral === undefined ? [] : [[tr('Desvio lateral', 'Sideways drift'), `${br(o.lateral, 2)} m`] as [string, string]]),
    [tr('Velocidade de saída', 'Release speed'), r.release ? `${br(r.release.speed, 1)} m/s` : '—'],
    [tr('Ângulo de saída', 'Release angle'), r.release ? `${br((r.release.angle * 180) / Math.PI, 0)}°` : '—'],
    [tr('Altura de saída', 'Release height'), r.release ? `${br(r.release.p[1], 1)} m` : '—'],
    [tr('Altura máxima do voo', 'Highest point of the flight'), r.flight.length ? `${br(Math.max(...r.flight.map((p) => p[1])), 1)} m` : '—'],
    [tr('Tempo de voo', 'Flight time'), r.flight.length ? `${br((r.flight.length - 1) * 1e-3, 2)} s` : '—'],
    [tr('Pico de força no eixo', 'Peak force on the axle'), `${br(r.peakForce[m.axle] / 1000, 1)} kN`],
    [tr('Pico de tração na funda', 'Peak sling tension'), `${br(r.peakForce[m.sling] / 1000, 2)} kN`],
    ...(b ? [[tr('Pico de flexão no braço', 'Peak bending in the arm'), b.moment < 1000 ? `${br(b.moment, 1)} N·m` : `${br(b.moment / 1000, 1)} kN·m`,
      b.fromAxle < 0.02 ? tr('no eixo', 'at the axle') : `${tr('a {d} m do eixo', '{d} m from the axle', { d: br(b.fromAxle, 2) })}, ${b.long ? tr('braço longo', 'long arm') : tr('braço curto', 'short arm')}`] as [string, string, string]] : []),
    [tr('Perdas (atrito, ar, impactos)', 'Losses (friction, air, impacts)'), joules(r.dissipated)],
  ];
  $('stats').innerHTML = items.map(([k, v, s]) => `<div class="stat"><span>${k}</span><b>${v}</b>${s ? `<small>${s}</small>` : ''}</div>`).join('');
}

// did anything break, or would it have? act: the button's action (main.ts)
export function showWarning(o: { fail?: { part: string; t: number }; broke: boolean; checked: boolean; tightest?: { part: string; fs: number } }) {
  const btn = (act: string, label: string, cls = '') => `<button type="button"${cls} data-res="${act}">${label}</button>`;
  $('warn').innerHTML = !o.checked ? '' : o.fail
    ? o.broke
      ? `<p class="why fail"><b>${tr('{peca}: quebrou aos {t} s', '{peca}: broke at {t} s', { peca: esc(o.fail.part), t: br(o.fail.t, 2) })}</b>${tr('O alcance é o que a pedra fez com a máquina quebrada.', 'The range is what the stone did with the broken machine.')}</p>${btn('fix', tr('Reforçar a peça', 'Strengthen the part'))}${btn('nobreak', tr('Ignorar a quebra', 'Ignore the break'), ' class="ghost"')}`
      : `<p class="why fail"><b>${tr('{peca}: quebraria aos {t} s', '{peca}: would break at {t} s', { peca: esc(o.fail.part), t: br(o.fail.t, 2) })}</b>${tr('Este tiro ignora a quebra.', 'This shot ignores the break.')}</p>${btn('break', tr('Ver com a quebra', 'See it break'))}`
    : o.tightest ? `<p class="why ok"><b>${tr('Nenhuma peça quebra', 'No part breaks')}</b><span>${tr('A mais exigida: {peca}, com segurança {n}.', 'The most loaded: {peca}, with safety {n}.', { peca: esc(o.tightest.part), n: br(o.tightest.fs, 2) })}</span></p>` : '';
}

const PART_NAME: Record<string, string> = {
  arm: tr('Braço', 'Arm'), axle: tr('Eixo', 'Axle'), frame: tr('Pórtico', 'Frame'), hanger: tr('Haste do contrapeso', 'Counterweight hanger'), sling: tr('Funda', 'Sling'),
  string: tr('Corda', 'Rope'), cam: tr('Corda do contrapeso', 'Counterweight rope'), leg: tr('Perna', 'Leg'), tower: tr('Torre da polia', 'Pulley tower'),
};
// every checked part: its critical check and safety factor under both criteria, side by side
export function showStructure(a: Checks | undefined, mode: Mode | undefined, names: Record<string, string>, still?: Assessment, trigger?: number) {
  if (!a) {
    $('structure').innerHTML = `<p class="muted">${tr('Dispare para ver a verificação das peças.', 'Fire to see the check of the parts.')}</p>`;
    return;
  }
  const rup = byPart(a.rupture), des = byPart(a.design), rest = still && byPart(still), weak = still?.checks.filter((c) => c.u > 1).sort((x, y) => y.u - x.u)[0];
  const fs = (c: Check | undefined, on: boolean) => `<td class="n${c && c.u > 1 ? ' fail' : ''}${on ? ' on' : ''}">${!c ? '—' : c.u < 1e-3 ? '> 1000' : br(1 / c.u, 2)}</td>`;
  const rows = [...rup.keys()].map((id) => `<tr><td>${esc(PART_NAME[id] ?? names[id] ?? id)}</td><td>${esc(rup.get(id)!.label.replace(/^[^:]+: /, ''))}</td>${fs(rup.get(id), mode === 'rupture')}${fs(des.get(id), mode === 'design')}${fs(rest?.get(id), false)}</tr>`);
  $('structure').innerHTML = `${weak ? `<p class="warn">${tr('Não chega a disparar: já armada, passa do limite em {v}.', 'It never gets to fire: already cocked, it is past the limit in {v}.', { v: esc(weak.label) })}</p>` : ''}<h2>${tr('Fator de segurança por peça', 'Safety factor by part')}</h2>
    <table class="fs"><thead><tr><th>${tr('Peça', 'Part')}</th><th>${tr('Verificação crítica', 'Critical check')}</th><th>${tr('Ruptura', 'Rupture')}</th><th>${tr('Projeto (NBR)', 'Design (NBR)')}</th><th>${tr('Armada, parada', 'Cocked, still')}</th></tr></thead><tbody>${rows.join('')}</tbody></table>
    <p class="muted">${tr('FS = resistência ÷ esforço; abaixo de 1, a peça quebra nesse critério.', 'SF = strength ÷ load; below 1, the part breaks under that criterion.')} ${mode ? tr('Critério ativo: {c}.', 'Active criterion: {c}.', { c: mode === 'rupture' ? tr('ruptura', 'rupture') : tr('projeto (NBR)', 'design (NBR)') }) : tr('Para ver as peças quebrarem, escolha um critério em Geral, Ruptura.', 'To see the parts break, choose a criterion under General, Failure.')} ${trigger ? tr('Armada, o gatilho segura {f} kN.', 'Cocked, the trigger holds {f} kN.', { f: br(trigger / 1000, 2) }) : ''} ${tr('Peça sem seção escolhida é verificada com a que a ficha dela mostra.', 'A part without a chosen section is checked with the one its card shows.')}</p>`;
}

// ratio: long arm ÷ short arm, for the machines that have it
export function showEnergy(r: Result, m: Mechanism, ratio?: number) {
  if (!r.release || r.inputEnergy <= 0) return void ($('physics').innerHTML = '');
  const mp = m.bodies[m.projectile].mass - (m.pouch ?? 0); // the stone, without the sling's pouch
  const source = [m.counterweight !== undefined && tr('queda do contrapeso M·g·Δh', 'counterweight drop M·g·Δh'), m.pulls?.length && tr('trabalho da equipe F·s', 'crew work F·s'), m.springs?.length && tr('energia das molas ½k·x²', 'spring energy ½k·x²')].filter(Boolean).join(' + ');
  const ideal = (2 * r.inputEnergy) / (mp * G);
  const ratios = [
    ...(m.counterweight !== undefined ? [`${tr('razão de massas', 'mass ratio')} M/m = <b>${br(m.bodies[m.counterweight].mass / mp, 0)}</b>`] : []),
    ...(ratio ? [`${tr('razão de braços', 'arm ratio')} L₁/L₂ = <b>${br(ratio, 2)}</b>`] : []),
  ];
  $('physics').innerHTML = `
    <h2>${tr('Para onde foi a energia', 'Where the energy went')}</h2>
    <ul>
      <li>${tr('Entrada', 'Input')} (${source}): <b>${joules(r.inputEnergy)}</b></li>
      <li>${tr('Projétil na soltura', 'Projectile at release')} (½mv² + mgh): <b>${joules(r.efficiency * r.inputEnergy)}</b>, ${tr('eficiência', 'efficiency')} η = <b>${br(r.efficiency * 100, 1)} %</b></li>
      <li>${tr('Perdas por atrito, ar e impactos', 'Losses to friction, air and impacts')}: <b>${joules(r.dissipated)}</b>. ${tr('O resto ficou nas outras peças em movimento.', 'The rest stayed in the other moving parts.')}</li>
      ${ratios.length ? `<li>${ratios.join(', ')}</li>` : ''}
      <li>${tr('Alcance ideal (η = 100%, sem ar, do chão a 45°)', 'Ideal range (η = 100%, no air, from the ground at 45°)')}: R = 2E/(m·g) = <b>${br(ideal, 0)} m</b>. ${tr('O real é {r} m ({p} % do ideal).', 'The real one is {r} m ({p} % of the ideal).', { r: br(r.range, 0), p: br((100 * r.range) / ideal, 0) })}</li>
    </ul>`;
}

const PALETTE = ['--series-1', '--series-2', '--series-3'];
export function chartSpecs(r: Result, m: Mechanism): ChartSpec[] {
  const end = r.release ? r.release.t + 0.4 : Infinity;
  const fr = r.frames.filter((f) => f.t <= end);
  const t = fr.map((f) => f.t);
  const bodies = [m.projectile, ...(m.counterweight !== undefined ? [m.counterweight] : [])];
  const rod = m.bodies.findIndex((b, i) => b.shape.kind === 'rod' && !bodies.includes(i));
  if (rod >= 0) bodies.push(rod);
  const forces: [string, number][] = [[tr('eixo', 'axle'), m.axle], [tr('funda', 'sling'), m.sling]];
  return [
    { title: tr('Energia cinética', 'Kinetic energy'), unit: 'kJ', t, marker: r.release?.t,
      series: bodies.map((b, i) => ({ label: bodyName(m.bodies[b].name), color: css(PALETTE[i]), values: fr.map((f) => f.kes[b] / 1000) })) },
    { title: tr('Velocidade do projétil', 'Projectile speed'), unit: 'm/s', t, marker: r.release?.t,
      series: [{ label: bodyName('projétil'), color: css(PALETTE[0]), values: fr.map((f) => f.speed) }] },
    { title: tr('Forças de reação', 'Reaction forces'), unit: 'kN', t, marker: r.release?.t,
      series: forces.map(([label, j], i) => ({ label, color: css(PALETTE[i]), values: fr.map((f) => (f.forces[j] ?? 0) / 1000) })) },
  ];
}

// text alternative to the canvas charts: one row per ~40 samples, one column per series
export function showDataTable(specs: ChartSpec[]) {
  const host = $('data-table');
  const t = specs[0].t;
  const step = Math.max(1, Math.ceil(t.length / 40));
  const cols = specs.flatMap((sp) => sp.series.map((se) => ({ head: `${sp.title}: ${se.label} (${sp.unit})`, v: se.values })));
  const rows = t.map((_, i) => i).filter((i) => i % step === 0 || i === t.length - 1);
  host.querySelector('.scroll')!.innerHTML = `<table><thead><tr><th scope="col">t (s)</th>${cols.map((c) => `<th scope="col">${esc(c.head)}</th>`).join('')}</tr></thead><tbody>${rows
    .map((i) => `<tr><th scope="row">${br(t[i], 3)}</th>${cols.map((c) => `<td>${br(+c.v[i].toPrecision(4))}</td>`).join('')}</tr>`)
    .join('')}</tbody></table>`;
  host.hidden = false;
}
