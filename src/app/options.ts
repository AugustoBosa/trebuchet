// "What if this bar were another size?": the shot redone with stock sizes of the same material, to choose from on the card.
import { allSpecs, machine, type Edits } from '../assembly';
import { secText } from '../bom';
import { tr } from '../i18n';
import { br } from '../labels';
import { section, SIZES, type PartSpec } from '../materials';
import { presetParts, statusOf, type Spec } from '../parts';
import { simulate } from '../physics/solver';
import type { Kind, Params } from '../presets';
import { assess, type Check } from '../structure';
import { esc } from './tree';

export interface Design { kind: Kind; params: Params; spec: Spec; edits: Edits }
export interface Option { label: string; sec: PartSpec; fs: number; range: number }

// the design with part `id` in stock size `label`
function dressed(d: Design, id: string, label: string): Design {
  const { kind, params: p, spec, edits } = structuredClone(d);
  const inp = presetParts({ kind, p, spec, edits, m: machine(kind, p, edits) }).find((x) => x.id === id)?.rows.find((r) => r.sec)?.input;
  if (inp?.kind === 'select') inp.set(label);
  return { kind, params: p, spec, edits };
}
// designs that differ only in this bar's section share their options
export const optionsKey = (d: Design, id: string, labels: string[]) => id + JSON.stringify(dressed(d, id, labels[0]));

export function tryOn(d: Design, id: string, label: string): Option | undefined {
  try {
    const { kind, params, spec, edits } = dressed(d, id, label), m = machine(kind, params, edits), r = simulate(m, { afterRelease: 0, loadEvery: 4 });
    const u = Math.max(...assess(m, r, allSpecs(spec, edits), 'rupture').checks.filter((c) => c.id === id).map((c) => c.u));
    return u > 0 && Number.isFinite(u) ? { label, sec: SIZES.find((s) => s.label === label)!.spec, fs: 1 / u, range: r.range } : undefined;
  } catch {
    return undefined; // this size makes a machine that cannot be built
  }
}
const area = (s: PartSpec) => section(s).A;
export const byArea = (labels: string[]) => labels.map((l) => SIZES.find((s) => s.label === l)!).filter(Boolean).sort((a, b) => area(a.spec) - area(b.spec)).map((s) => s.label);
export const enough = (o: Option) => o.fs >= 4; // heavier ones would only cost range
// the lightest that holds, the lightest with room to spare, the lightest that is plainly safe; else the strongest there is
export function shortlist(all: Option[]): Option[] {
  const ok = [1, 2, 4].map((fs) => all.find((o) => o.fs >= fs)).filter((o): o is Option => !!o);
  return ok.length ? [...new Set(ok)] : [...all].sort((a, b) => b.fs - a.fs).slice(0, 1);
}

// now: the section in use; i: the row of the card that sets the stock size
export function optionsHtml(now: Option, list: Option[], i: number, busy: boolean): string {
  const rows = [...list.filter((o) => o.label !== now.label), now].sort((a, b) => area(a.sec) - area(b.sec));
  const scale = 26 / Math.max(...rows.map((o) => Math.max(o.sec.h ?? 0, o.sec.b ?? 0, o.sec.d ?? 0)));
  const pic = (s: PartSpec) => `<i style="width:${(scale * (s.d ?? s.b ?? 0)).toFixed(1)}px;height:${(scale * (s.d ?? s.h ?? 0)).toFixed(1)}px${s.d ? ';border-radius:50%' : ''}"></i>`;
  return `<table class="opts"><thead><tr><th scope="col">${tr('Seção', 'Section')}</th><th scope="col">${tr('Segurança', 'Safety')}</th><th scope="col">${tr('Alcance', 'Range')}</th></tr></thead><tbody>${rows.map((o) => `<tr><td><label><input type="radio" name="sec-opt" data-i="${i}" value="${esc(o.label)}"${o === now ? ' checked' : ''}><span>${pic(o.sec)}</span>${esc(secText(o.sec))}</label></td><td class="${statusOf(o.fs)}">${o.fs > 99 ? '> 99' : br(o.fs, 2)}</td><td>${br(o.range, o.range < 100 ? 1 : 0)} m</td></tr>`).join('')}</tbody></table>${busy ? `<p class="muted">${tr('Calculando outras bitolas…', 'Working out other sizes…')}</p>` : ''}`;
}

// what the checks say about one part, in words
export function verdictHtml(c: Check | undefined, design: Check | undefined): string {
  if (!c || !(c.u > 0)) return '';
  const fs = 1 / c.u;
  if (fs < 1) return `<p class="why fail"><b>${c.fail ? tr('Quebra aos {t} s', 'Breaks at {t} s', { t: br(c.fail.t, 2) }) : tr('Quebra neste tiro', 'Breaks in this shot')}</b>${tr('Falta resistência: a peça aguenta {p}% do que o tiro exige.', 'Not strong enough: the part holds {p}% of what the shot demands.', { p: br(100 * fs, 0) })}</p>`;
  return `<p class="why ${statusOf(fs)}"><b>${fs > 99 ? tr('Quase não trabalha neste tiro', 'Barely works in this shot') : tr('Aguenta {n} vezes o esforço do tiro', 'Holds {n} times the load of the shot', { n: br(fs, 2) })}</b><span>${tr('Pela resistência média do material.', 'By the mean strength of the material.')}${design && design.u > 0 ? ` ${tr('Pela norma: {n}.', 'By the design code: {n}.', { n: br(1 / design.u, 2) })}` : ''}</span></p>`;
}
