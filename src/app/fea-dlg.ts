// "Analyse part": runs the finite elements of one bar in a worker and shows the result.
import { idioma, tr } from '../i18n';
import { br } from '../labels';
import type { FeaView } from '../fea-view';
import type { Setup } from '../fea/job';
import type { FeaResult } from '../fea/solve';
import type { Mode } from '../structure';
import { esc } from './tree';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const fs = (v: number) => (v > 1000 ? '> 1000' : br(v, 2));

export function mountFea() {
  const dlg = $<HTMLDialogElement>('fea-dlg'), info = $('fea-info'), slider = $<HTMLInputElement>('fea-bend');
  let view: FeaView | undefined, worker: Worker | undefined, last: FeaResult | undefined, top = 1;
  // the slider goes from the true shape to a bend one tenth of the bar long; its square makes small factors easy to set
  const factor = () => { const v = Number(slider.value) / 100; return 1 + (top - 1) * v * v; };
  const tell = () => ($('fea-factor').textContent = `× ${br(factor(), factor() < 10 ? 1 : 0)}`);
  slider.addEventListener('input', () => (tell(), view?.bend(factor())));
  $('fea-whole').addEventListener('click', () => last && view?.look(undefined));
  $('fea-spot').addEventListener('click', () => last && view?.look(last.worst));
  dlg.addEventListener('close', () => (worker?.terminate(), (worker = undefined)));

  const done = (r: FeaResult, s: Setup, mode: Mode) => {
    last = r;
    const { L, hole } = s.job.bar, w = r.worst;
    top = Math.max(1, L / 10 / Math.max(r.sag, 1e-9));
    const atHole = hole && Math.hypot(w.x - hole.x, w.y) < 2 * hole.r;
    const rows: [string, string, string?][] = [
      [tr('Menor FS', 'Lowest SF'), fs(w.fs), w.fs < 1 ? 'bad' : 'ok'],
      [tr('Ponto mais fraco', 'Weakest point'), atHole ? tr('na borda do furo do eixo', 'at the edge of the axle hole') : tr('a {d} m do começo da barra', '{d} m from the start of the bar', { d: br(w.x + L / 2, 2) })],
      ...(r.rest ? [[tr('FS longe do furo', 'SF away from the hole'), fs(r.rest.fs), r.rest.fs < 1 ? 'bad' : ''] as [string, string, string]] : []),
      [tr('FS pela conta de viga', 'SF by the beam check'), fs(s.beam)],
      [tr('Maior flecha', 'Largest deflection'), `${br(r.sag * 1000, 1)} mm`],
      [tr('Instante do tiro', 'Instant of the shot'), `${br(s.t, 3)} s`],
      [tr('Malha', 'Mesh'), tr('{n} blocos', '{n} blocks', { n: 2 * r.elements })],
    ];
    const notes = [
      s.tight && tr('O furo do pino (Ø {d} cm) não cabe nesta barra ou fica na ponta dela: a conta foi feita sem o furo.', 'The pin hole (Ø {d} cm) does not fit this bar or sits at its end: the analysis was made without the hole.', { d: br(200 * s.tight, 1) }),
      atHole && tr('Na borda do furo, uma malha mais fina pode dar um FS cerca de 10 % menor. Deixe folga.', 'At the edge of the hole, a finer mesh may give an SF about 10 % lower. Leave a margin.'),
      r.sag > L / 10 && tr('A barra dobra mais que um décimo do comprimento. Esta conta vale para deformações pequenas: use os números só como sinal de que a peça é fraca.', 'The bar bends more than a tenth of its length. This analysis holds for small deflections: take the numbers only as a sign that the part is weak.'),
      s.sideways && tr('A flexão lateral (vento ou pino fora do centro) ficou de fora.', 'Sideways bending (wind or an off-center pin) was left out.'),
      !('metal' in s.job.lim) && tr('Madeira: a resistência e a rigidez no sentido contrário às fibras são estimadas.', 'Wood: strength and stiffness across the grain are estimates.'),
    ].filter(Boolean) as string[];
    info.innerHTML = `<dl>${rows.map(([k, v, c]) => `<div class="r${c ? ` ${c}` : ''}"><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      <p class="muted">${mode === 'design' ? tr('Critério: projeto (NBR), cargas × 1,4.', 'Criterion: design (NBR), loads × 1.4.') : tr('Critério: ruptura, valores médios.', 'Criterion: rupture, mean values.')}</p>${notes.map((n) => `<p class="note">${esc(n)}</p>`).join('')}`;
    dlg.classList.remove('busy');
    tell();
    view!.show(r, factor());
  };
  return async (title: string, setup: () => Setup | undefined, mode: Mode) => {
    $('fea-title').textContent = tr('Análise: {peca}', 'Analysis: {peca}', { peca: title });
    info.innerHTML = `<p role="status">${tr('Calculando…', 'Calculating…')}</p>`;
    last = undefined;
    dlg.classList.add('busy');
    dlg.showModal();
    const fail = (why: string) => { info.innerHTML = `<p role="alert">${esc(why)}</p>`; };
    try {
      view ??= (await import('../fea-view')).createFeaView($<HTMLCanvasElement>('fea-canvas'));
    } catch {
      return fail(tr('Este navegador não abriu a vista 3D, onde o resultado aparece.', 'This browser could not open the 3D view, where the result is shown.'));
    }
    view.show(undefined);
    await new Promise((r) => setTimeout(r)); // paint the dialog before looking for the worst instant
    const s = setup();
    if (!s) return fail(tr('Esta peça não recebe carga antes da soltura: não há o que analisar.', 'This part carries no load before release: there is nothing to analyse.'));
    if (!dlg.open) return;
    worker?.terminate();
    const w = (worker = new Worker(new URL('../fea.worker.ts', import.meta.url), { type: 'module', name: idioma }));
    w.onmessage = (e: MessageEvent<FeaResult>) => (w.terminate(), w === worker && done(e.data, s, mode));
    w.onerror = () => (w.terminate(), w === worker && fail(tr('A malha desta peça não fechou. Confira as medidas da seção.', 'The mesh of this part did not close. Check the section’s dimensions.')));
    w.postMessage(s.job);
  };
}
