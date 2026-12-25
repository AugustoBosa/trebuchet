import { esc } from './app/tree';
import { idioma, tr } from './i18n';
import { css, drawChart, drawHeatmap, heatCell, timeAt, type ChartSpec, type HeatSpec } from './charts';
import { br, LABELS, RANGES } from './labels';
import { armSplitRange, axlePeak, distinctOptima, evaluate, latinHypercube, minCounterweight, paramMapper, shotsPerEval, shownValue, withSectionMass, type Env3, type Objective, type OptKey, type OptParams, type OptVar, type Struct } from './optimize';
import { BAR_MATS, ownMats, sizesFor, type PartSpec } from './materials';
import type { Mode } from './structure';
import type { Reply, Request } from './optimize.worker';
import { fromUnit, sketchVars, toUnit, trySketch, withVars, type SketchVar } from './optimize-sketch';
import { KINDS, type Kind, type Params } from './presets';
import type { Sketch } from './sketch';

const ENVIRONMENT: (keyof Params)[] = ['airDensity', 'dragCd', 'axleMu', 'axleRadius', 'troughMu', 'rollCrr', 'impactE']; // conditions, not design choices
const DEFAULT_ON: (keyof Params)[] = ['slingLength', 'releaseDeg'];
const STARTS = 8; // current design + 7 Latin-hypercube points

const OBJECTIVE_NAMES: Record<Objective, string> = { range: tr('Alcance', 'Range'), efficiency: tr('Eficiência', 'Efficiency'), target: tr('Erro até o alvo', 'Miss from the target'), lateral: tr('Desvio lateral', 'Sideways drift'), robust: tr('Alcance robusto', 'Robust range') };
const FS = tr('FS', 'SF');
const label = (k: OptKey) => (k === 'pinOffset' ? tr('Pino fora do centro (m)', 'Pin off center (m)') : k === 'aimDeg' ? tr('Mira (°)', 'Aim (°)') : LABELS[k]);

const columns = (vars: OptVar[]) => vars.flatMap((v): OptKey[] => (v === 'armSplit' ? ['longArm', 'shortArm'] : [v])); // of a results table

// env3: the 3D conditions while the 3D view is on (then everything runs on the 3D solver), else undefined.
// apply3d: write optimized 3D settings (pin offset in m, aim in degrees) back to the 3D fields.
// spec: the parts' materials (part card); applyArm: set the arm's material + section and the break criterion before apply()
export function mountOptimizer(o: { kind: () => Kind; params: OptParams; apply: (p: Partial<Params>) => void; env3: () => Env3 | undefined; apply3d: (v: { pinOffset?: number; aimDeg?: number }) => void;
  spec: () => Record<string, PartSpec>; applyArm: (arm: PartSpec | undefined, mode: Mode) => void; sketch: () => Sketch | undefined; applySketch: (sk: Sketch, mode?: Mode) => void }) {
  const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
  const sweepCanvas = $<HTMLCanvasElement>('sweep');
  let pool: Worker[] = [];
  let plot: { draw: (hoverX?: number, hoverY?: number) => void; click: (x: number, y: number) => void } | undefined;

  const objective = () => $<HTMLSelectElement>('objective').value as Objective;
  const shown = (v: number) => shownValue(objective(), v);
  const unit = () => (objective() === 'efficiency' ? '%' : 'm');
  const fmt = (v: number) => `${br(shown(v), objective() === 'lateral' || objective() === 'target' ? 2 : 1)} ${unit()}`;
  // 'lateral' and 'robust' only exist on the 3D solver
  const needs3d = () => (objective() === 'lateral' || objective() === 'robust') && !o.env3() && (status(tr('Esse objetivo usa o motor 3D: ligue a "Vista 3D" primeiro.', 'This goal uses the 3D engine: turn on the 3D view first.')), true);
  const bar = $<HTMLProgressElement>('opt-progress');
  // the bar follows the "done/total" count the status lines already carry; no count yet = indeterminate
  const status = (t: string) => {
    $('opt-status').textContent = t;
    const n = t.match(/(\d+)\/(\d+)/);
    if (n) bar.value = +n[1] / +n[2];
    else bar.removeAttribute('value');
  };

  function busy(on: boolean) {
    for (const id of ['opt-run', 'sw-run', 'opt-mincw', 'opt-pareto']) $<HTMLButtonElement>(id).disabled = on;
    $('opt-run').setAttribute('aria-busy', String(on));
    $('opt-stop').hidden = !on;
    bar.hidden = !on;
    bar.removeAttribute('value');
  }

  // --- fixed-beam option: long + short arm = a total the user sets; the optimizer only chooses where to cut it
  let armDirty = false; // the user typed a total: stop following the current design
  const armTotalLimits = () => [(RANGES.longArm[0] + RANGES.shortArm[0]).toFixed(2), (RANGES.longArm[1] + RANGES.shortArm[1]).toFixed(0)];
  function syncArm() {
    const sum = o.params.longArm + o.params.shortArm;
    const box = $<HTMLInputElement>('opt-arm-total');
    box.disabled = !$<HTMLInputElement>('opt-arm').checked;
    if (!armDirty) box.value = String(+sum.toFixed(3));
    const fmt = (v: number) => br(+v.toFixed(3));
    const lims = armTotalLimits().map((v) => br(+v));
    $('opt-arm-hint').textContent = tr('Atual: {a} + {b} = {soma} m. Limites: {lo} a {hi} m.', 'Current: {a} + {b} = {soma} m. Limits: {lo} to {hi} m.', { a: fmt(o.params.longArm), b: fmt(o.params.shortArm), soma: fmt(sum), lo: lims[0], hi: lims[1] }) +
      (o.kind() === 'walking' ? tr(' No walking arm, fique perto do total atual: perna, funda e soltura foram ajustadas para ele.', ' On the walking arm, stay close to the current total: leg, sling and release were tuned for it.') : '');
  }
  $('opt').addEventListener('focusin', syncArm);
  $('opt-arm').addEventListener('change', () => {
    const on = $<HTMLInputElement>('opt-arm').checked;
    $('opt-vars').querySelectorAll<HTMLInputElement>('input[value=longArm],input[value=shortArm]').forEach((i) => ((i.disabled = on), on && (i.checked = false)));
    syncArm();
  });
  $('opt-arm-total').addEventListener('input', () => (armDirty = true));

  const stopAll = () => (pool.forEach((w) => w.terminate()), (pool = []));

  // Independent jobs over a pool of workers (one per spare core); results come back in completion order.
  function runPool(reqs: Request[], on: { progress?: (r: Reply) => void; each: (r: Reply, i: number) => void; done: () => void }) {
    stopAll();
    busy(true);
    let next = 0;
    let finished = 0;
    const feed = (w: Worker) => {
      if (next >= reqs.length) return;
      const i = next++;
      w.onmessage = (e: MessageEvent<Reply>) => {
        if (e.data.type === 'progress') return on.progress?.(e.data);
        on.each(e.data, i);
        if (++finished === reqs.length) (stopAll(), busy(false), on.done());
        else feed(w);
      };
      w.postMessage({ ...reqs[i], mats: ownMats() });
    };
    const n = Math.min(reqs.length, Math.max(1, (navigator.hardwareConcurrency || 4) - 1));
    for (let k = 0; k < n; k++) {
      const w = new Worker(new URL('./optimize.worker.ts', import.meta.url), { type: 'module', name: idioma });
      w.onerror = (e) => (stopAll(), busy(false), status(`${tr('Erro no otimizador', 'Optimizer error')}: ${e.message}`));
      pool.push(w);
      feed(w);
    }
  }
  const start = (req: Request, onDone: (r: Reply) => void) =>
    runPool([req], {
      progress: (r) => r.type === 'progress' && status(r.total ? tr('Varrendo… linha {i}/{n} ({s} simulações)', 'Sweeping… row {i}/{n} ({s} simulations)', { i: r.done!, n: r.total, s: r.evals * shotsPerEval(objective()) }) : ''),
      each: onDone,
      done: () => {},
    });

  $('opt-stop').addEventListener('click', () => {
    stopAll();
    busy(false);
    status(tr('Interrompido.', 'Stopped.'));
  });

  const struct = (): Struct | undefined => $<HTMLInputElement>('opt-struct').checked || $<HTMLSelectElement>('opt-mat').value
    ? { spec: { ...o.spec() }, mode: $<HTMLSelectElement>('opt-struct-mode').value as Mode, fsMin: Math.max(1, Number($<HTMLInputElement>('opt-fs').value) || 1) }
    : undefined;
  $('opt-mat').addEventListener('change', () => $<HTMLSelectElement>('opt-mat').value && ($<HTMLInputElement>('opt-struct').checked = true));

  // 'target': the distance to hit, in m (empty or ≤ 0 is refused)
  const targetM = () => (Number($<HTMLInputElement>('opt-target').value) > 0 ? Number($<HTMLInputElement>('opt-target').value) : undefined);

  // What the Otimizar and Fronteira buttons share: the free variables, the base design (with the target) and the mapper.
  // Undefined, with the reason in the status line, when something is off. forceRange: the front ignores the objective menu.
  function setup(forceRange = false) {
    const arm = $<HTMLInputElement>('opt-arm').checked;
    const armTotal = Number($<HTMLInputElement>('opt-arm-total').value);
    if (!forceRange && needs3d()) return;
    const env3 = o.env3();
    const vars: OptVar[] = [...$('opt-vars').querySelectorAll<HTMLInputElement>('input:checked')].map((i) => i.value as OptVar);
    if (arm) {
      const [lo, hi] = armSplitRange(armTotal);
      if (!Number.isFinite(armTotal) || lo >= hi) return void status(tr('Comprimento total do braço fora do possível: use entre {lo} e {hi} m.', 'Total arm length out of range: use between {lo} and {hi} m.', { lo: br(+armTotalLimits()[0]), hi: br(+armTotalLimits()[1]) }));
      vars.push('armSplit');
    }
    if (!vars.length) return void status(tr('Marque ao menos uma variável.', 'Check at least one variable.'));
    const slingCap = Number($<HTMLInputElement>('opt-slingcap').value) * 1000; // kN → N; empty / 0 = no cap
    if (slingCap > 0 && env3) return void status(tr('O teto de força na funda usa o motor plano: desligue a "Vista 3D".', 'The sling force cap uses the planar engine: turn off the 3D view.'));
    const aim = !forceRange && objective() === 'target';
    const target = aim ? targetM() : undefined;
    if (aim && !target) return void status(tr('Digite a distância-alvo, em metros.', 'Type the target distance, in meters.'));
    $('opt-result').innerHTML = '';
    const base: OptParams = { ...o.params, ...(env3 ? { pinOffset: env3.pinOffset, aimDeg: env3.aimDeg } : {}), ...(target ? { target } : {}), ...(slingCap > 0 ? { slingCap } : {}) };
    return { armTotal: arm ? armTotal : undefined, env3, vars, base, map: paramMapper(base, vars, arm ? armTotal : undefined), kind: o.kind(), obj: objective() };
  }

  // "What counterweight reaches X m?" with the rest of the design as it is: one scan, no search
  $('opt-mincw').addEventListener('click', async () => {
    const target = targetM();
    if (!target) return void status(tr('Digite a distância-alvo, em metros.', 'Type the target distance, in meters.'));
    if (!KINDS[o.kind()].fields.includes('cwMass')) return void status(tr('Esse tipo não tem contrapeso para variar.', 'This type has no counterweight to vary.'));
    let env3 = o.env3();
    if (env3 && !Object.values(env3).some(Boolean)) env3 = undefined; // nothing pushes sideways: the planar engine agrees and is faster
    const kind = o.kind(), p: OptParams = { ...o.params, ...(env3 ? { pinOffset: env3.pinOffset, aimDeg: env3.aimDeg } : {}) };
    if (env3) status(tr('Simulando em 3D…', 'Simulating in 3D…')), await new Promise((r) => setTimeout(r, 30)); // a few seconds: paint the notice first
    const cw = minCounterweight(kind, p, target, env3);
    if (cw === undefined) return void status(tr('Nenhum contrapeso da faixa ({lo} a {hi} kg) chega a {d} m com o resto do design como está. Mude o ângulo, a funda ou o braço.', 'No counterweight in the range ({lo} to {hi} kg) reaches {d} m with the rest of the design as it is. Change the angle, the sling or the arm.', { lo: RANGES.cwMass[0], hi: RANGES.cwMass[1], d: br(target) }));
    const got = evaluate(kind, { ...p, cwMass: cw }, 'range', env3);
    status(tr('Contrapeso mínimo para {d} m: {kg} kg (o tiro chega a {r} m), com o resto do design como está.', 'Minimum counterweight for {d} m: {kg} kg (the shot reaches {r} m), with the rest of the design as it is.', { d: br(target), kg: br(cw), r: br(got, 1) }));
    $('opt-result').innerHTML = `<table><tr><th>${LABELS.cwMass}</th><th>${OBJECTIVE_NAMES.range}</th><th></th></tr><tr><td>${br(cw)}</td><td><b>${br(got, 1)} m</b></td><td><button type="button" class="ghost" id="mincw-apply">${tr('Aplicar', 'Apply')}</button></td></tr></table>`;
    $('mincw-apply').addEventListener('click', () => o.apply({ cwMass: +cw.toPrecision(4) }));
  });

  // Range × axle load front (ε-constraint): the best range with no cap, then the best range with the axle capped at
  // 85, 70, 55, 40 and 30 % of the force that design needs. Only what nobody beats on both is listed.
  $('opt-pareto').addEventListener('click', () => {
    const s = setup(true);
    if (!s) return;
    const { armTotal, env3, vars, base, map, kind } = s;
    if (env3) return void status(tr('A fronteira usa o motor plano: desligue a "Vista 3D".', 'The front uses the planar engine: turn off the 3D view.'));
    const req = (params: OptParams): Request => ({ type: 'optimize', kind, params, vars, objective: 'range', maxEvals: 30 + 25 * vars.length, ...(armTotal !== undefined ? { armTotal } : {}) });
    const won = (r: Reply): r is Extract<Reply, { type: 'optimized' }> => r.type === 'optimized' && r.value > 0;
    let evals = 0;
    const tops: Extract<Reply, { type: 'optimized' }>[] = [];
    status(tr('Fronteira: achando o melhor alcance sem teto, {n} partidas…', 'Front: finding the best range with no cap, {n} starts…', { n: STARTS }));
    runPool([map.toUnit(base), ...latinHypercube(STARTS - 1, vars.length)].map((u) => req(map.toParams(u))), {
      each: (r) => won(r) && (tops.push(r), (evals += r.evals)),
      done: () => {
        const top = tops.sort((a, b) => b.value - a.value)[0];
        if (!top) return void status(tr('Nenhuma partida deu um disparo válido. Revise o design.', 'No start gave a valid shot. Review the design.'));
        const f0 = axlePeak(kind, top.params);
        const rows = [top.params];
        status(tr('Fronteira: sem teto o eixo leva {f} kN. Repetindo sob tetos menores…', 'Front: with no cap the axle takes {f} kN. Repeating under lower caps…', { f: br(f0 / 1000, 1) }));
        runPool([0.85, 0.7, 0.55, 0.4, 0.3].map((c) => req({ ...top.params, axleCap: c * f0 })), {
          each: (r) => won(r) && (rows.push(r.params), (evals += r.evals)),
          done: () => showFront(kind, vars, rows, evals),
        });
      },
    });
  });

  function showFront(kind: Kind, optVars: OptVar[], rows: OptParams[], evals: number) {
    const cols = columns(optVars);
    const pts = rows.map((r) => {
      const p = { ...r, axleCap: undefined }; // the true range and force of the design, without the cap's penalty
      return { p, range: evaluate(kind, p, 'range'), peak: axlePeak(kind, p) };
    }).filter((x) => x.range > 0);
    const front = pts.filter((a) => !pts.some((b) => b.range >= a.range && b.peak <= a.peak && (b.range > a.range || b.peak < a.peak))).sort((a, b) => b.peak - a.peak);
    status(tr('Fronteira: {n} designs que ninguém bate nos dois critérios ({s} simulações). Cada linha é o maior alcance achado para aquela força no eixo.', 'Front: {n} designs that nothing beats on both criteria ({s} simulations). Each row is the longest range found for that axle force.', { n: front.length, s: evals }));
    $('opt-result').innerHTML = `<table>
      <tr><th>${tr('Força de pico no eixo (kN)', 'Peak axle force (kN)')}</th><th>${OBJECTIVE_NAMES.range}</th>${cols.map((k) => `<th>${label(k)}</th>`).join('')}<th></th></tr>
      ${front.map((x, i) => `<tr><td>${br(x.peak / 1000, 1)}</td><td><b>${br(x.range, 1)} m</b></td>${cols.map((k) => `<td>${br(x.p[k] ?? 0)}</td>`).join('')}
        <td><button type="button" class="ghost" data-front="${i}">${tr('Aplicar', 'Apply')}</button></td></tr>`).join('')}
    </table>`;
    $('opt-result').querySelectorAll<HTMLButtonElement>('[data-front]').forEach((b) =>
      b.addEventListener('click', () => o.apply(Object.fromEntries(cols.map((k) => [k, +(front[Number(b.dataset.front)].p[k] ?? 0).toPrecision(4)])) as Partial<Record<OptKey, number>>)),
    );
  }

  $('opt-run').addEventListener('click', () => {
    const sk = o.sketch();
    if (sk) return runSketch(structuredClone(sk));
    const s = setup();
    if (!s) return;
    const { armTotal, env3, vars, base, map, kind, obj } = s;
    const arm = armTotal !== undefined;
    const st = struct();
    const sweep = $<HTMLSelectElement>('opt-mat').value;
    if (sweep && st) return materialSweep(kind, base, vars, obj, st, sweep, armTotal, env3);
    const startsU = [map.toUnit(base), ...latinHypercube(STARTS - 1, vars.length)];
    const reqs: Request[] = startsU.map((u) => ({ type: 'optimize', kind, params: map.toParams(u), vars, objective: obj, maxEvals: 30 + 25 * vars.length, ...(arm ? { armTotal } : {}), ...(env3 ? { env3 } : {}), ...(st ? { struct: st } : {}) }));
    const found: { u: number[]; value: number; params: OptParams; fs?: number }[] = [];
    let evals = 0;
    status(tr('Otimizando a partir de {n} pontos em paralelo…', 'Optimizing from {n} points in parallel…', { n: STARTS }));
    runPool(reqs, {
      each: (r) => {
        if (r.type !== 'optimized') return;
        evals += r.evals * shotsPerEval(obj);
        found.push({ u: map.toUnit(r.params), value: r.value, params: r.params, fs: r.fs });
        status(tr('Otimizando… {i}/{n} partidas concluídas · {s} simulações', 'Optimizing… {i}/{n} starts done · {s} simulations', { i: found.length, n: STARTS, s: evals }));
      },
      done: () => {
        // scores carry the sling cap's / the parts' penalty: the table shows each design's true value, flagged when it breaks them
        const real = (p: OptParams) => (base.slingCap || st ? evaluate(kind, st ? withSectionMass({ ...p, slingCap: undefined }, st.spec) : { ...p, slingCap: undefined }, obj, env3) : undefined);
        showOptima(vars, distinctOptima(found), evaluate(kind, base, obj, env3, st), evals, base, arm ? armTotal : undefined, st, real);
      },
    });
  });

  // Material × commercial size of the arm, ranked by what holds. A quick shot of every pair at the current design
  // first; then one optimization each for, per material, the lightest size that holds there and the next lighter ones
  // (the found geometry may let them hold): 'opt-keep' sizes per material, 2 by default
  function materialSweep(kind: Kind, base: OptParams, vars: OptVar[], obj: Objective, st: Struct, which: string, armTotal: number | undefined, env3: Env3 | undefined) {
    const mats = Object.keys(BAR_MATS).filter((k) => which === 'all' || (which === 'metal') === !!BAR_MATS[k].metal);
    const all = mats.flatMap((mat) => sizesFor(mat).map((z) => ({ mat, size: z.label, arm: { mat, ...z.spec } as PartSpec })));
    const start = armTotal !== undefined ? paramMapper(base, ['armSplit'], armTotal).toParams([base.longArm / (base.longArm + base.shortArm)]) : base; // the piece's length
    const variant = (arm: PartSpec): Struct => ({ ...st, spec: { ...st.spec, arm } });
    const n = Math.max(1, (navigator.hardwareConcurrency || 4) - 1), chunk = Math.ceil(all.length / n);
    const chunks = Array.from({ length: Math.ceil(all.length / chunk) }, (_, i) => all.slice(i * chunk, (i + 1) * chunk));
    const keep = Math.min(6, Math.max(1, Math.round(Number($<HTMLInputElement>('opt-keep').value) || 2)));
    const us: number[] = [];
    status(tr('Triagem: {n} combinações de material × bitola, um disparo cada…', 'Screening: {n} material × size combinations, one shot each…', { n: all.length }));
    runPool(chunks.map((c): Request => ({ type: 'screen', kind, params: start, structs: c.map((x) => variant(x.arm)) })), {
      each: (r, i) => r.type === 'screened' && r.u.forEach((u, k) => (us[i * chunk + k] = u)),
      done: () => {
        const mass = (x: (typeof all)[number]) => withSectionMass(start, { arm: x.arm }).armMass;
        const combos = mats.flatMap((mat) => {
          const list = all.map((x, i) => ({ ...x, u: us[i] })).filter((x) => x.mat === mat).sort((a, b) => mass(a) - mass(b));
          const k = list.findIndex((x) => x.u * st.fsMin <= 1);
          return k < 0 ? [] : list.slice(Math.max(0, k + 1 - keep), k + 1);
        });
        if (!combos.length) return void status(tr('Nenhuma combinação aguenta com FS ≥ {fs} no design atual. Tente FS menor, outro critério ou menos contrapeso.', 'No combination holds with SF ≥ {fs} on the current design. Try a lower SF, another criterion or less counterweight.', { fs: br(st.fsMin) }));
        optimizeCombos(kind, base, vars, obj, st, combos, armTotal, env3, all.length);
      },
    });
  }

  function optimizeCombos(kind: Kind, base: OptParams, vars: OptVar[], obj: Objective, st: Struct, combos: { mat: string; size: string; arm: PartSpec }[], armTotal: number | undefined, env3: Env3 | undefined, screened: number) {
    const reqs: Request[] = combos.map((c) => ({ type: 'optimize', kind, params: base, vars, objective: obj, maxEvals: 20 + 15 * vars.length,
      ...(armTotal !== undefined ? { armTotal } : {}), ...(env3 ? { env3 } : {}), struct: { ...st, spec: { ...st.spec, arm: c.arm } } }));
    const rows: { c: (typeof combos)[number]; value: number; params: OptParams; fs: number }[] = [];
    let evals = 0;
    status(tr('Varrendo {n} combinações de material × bitola…', 'Sweeping {n} material × size combinations…', { n: combos.length }));
    runPool(reqs, {
      each: (r, i) => {
        if (r.type !== 'optimized') return;
        evals += r.evals * shotsPerEval(obj);
        rows.push({ c: combos[i], value: r.value, params: r.params, fs: r.fs ?? 0 });
        status(tr('Varrendo materiais… {i}/{n} · {s} simulações', 'Sweeping materials… {i}/{n} · {s} simulations', { i: rows.length, n: combos.length, s: evals }));
      },
      done: () => {
        const ok = rows.filter((x) => x.value > 0 && x.fs >= 0.97 * st.fsMin).sort((a, b) => b.value - a.value);
        const crit = st.mode === 'rupture' ? tr('ruptura', 'rupture') : tr('projeto (NBR)', 'design (NBR)');
        if (!ok.length) return void status(tr('Nenhuma das {n} combinações aguenta com FS ≥ {fs} ({crit}). Tente FS menor, outro critério ou menos contrapeso.', 'None of the {n} combinations holds with SF ≥ {fs} ({crit}). Try a lower SF, another criterion or less counterweight.', { n: combos.length, fs: br(st.fsMin), crit }));
        status(tr('{t} combinações na triagem, {n} otimizadas ({s} simulações): {ok} aguentam com FS ≥ {fs} ({crit}). As melhores:', '{t} combinations screened, {n} optimized ({s} simulations): {ok} hold with SF ≥ {fs} ({crit}). The best ones:', { t: screened, n: combos.length, s: evals, ok: ok.length, fs: br(st.fsMin), crit }));
        const cols = columns(vars);
        $('opt-result').innerHTML = `<table>
          <tr><th>${tr('Material', 'Material')}</th><th>${tr('Bitola', 'Size')}</th><th>${LABELS.armMass}</th>${cols.map((k) => `<th>${label(k)}</th>`).join('')}<th>${OBJECTIVE_NAMES[obj]}</th><th>${FS}</th><th></th></tr>
          ${ok.slice(0, 12).map((x, i) => `<tr><td>${esc(BAR_MATS[x.c.mat].label)}${BAR_MATS[x.c.mat].note ? ` <span class="muted" title="${tr('Valores estimados: {quais}', 'Estimated values: {quais}', { quais: esc(BAR_MATS[x.c.mat].note!) })}">(est.)</span>` : ''}</td><td>${x.c.size}</td><td>${br(x.params.armMass, 1)}</td>
            ${cols.map((k) => `<td>${br(x.params[k] ?? 0)}</td>`).join('')}
            <td><b>${fmt(x.value)}</b></td><td>${br(x.fs, 2)}</td><td><button type="button" class="ghost" data-mat="${i}">${tr('Aplicar', 'Apply')}</button></td></tr>`).join('')}
        </table>`;
        $('opt-result').querySelectorAll<HTMLButtonElement>('[data-mat]').forEach((b) =>
          b.addEventListener('click', () => {
            const x = ok[Number(b.dataset.mat)];
            const { pinOffset, aimDeg, ...rest } = Object.fromEntries([...cols, 'armMass', 'legMass'].map((k) => [k, +(x.params[k as OptKey] ?? 0).toPrecision(5)])) as Partial<Record<OptKey, number>>;
            o.apply3d({ pinOffset, aimDeg });
            o.applyArm(x.c.arm, st.mode);
            o.apply(rest);
          }),
        );
      },
    });
  }

  // the free editor: the checked measures of the drawing as it is now
  function runSketch(sk: Sketch) {
    const on = new Set([...$('opt-vars').querySelectorAll<HTMLInputElement>('input:checked')].map((i) => i.value));
    const vars = sketchVars(sk).filter((v) => on.has(v.id)), obj = objective(), target = obj === 'target' ? targetM() : undefined;
    if (!vars.length) return void status(tr('Marque ao menos uma variável.', 'Check at least one variable.'));
    if (obj === 'target' && !target) return void status(tr('Digite a distância-alvo, em metros.', 'Type the target distance, in meters.'));
    const st = $<HTMLInputElement>('opt-struct').checked ? { mode: $<HTMLSelectElement>('opt-struct-mode').value as Mode, fsMin: Math.max(1, Number($<HTMLInputElement>('opt-fs').value) || 1) } : undefined;
    const now = Object.fromEntries(vars.map((v) => [v.id, v.value])), cur = trySketch(sk, {}, obj, target, st);
    const found: { u: number[]; value: number; real: number; fs?: number }[] = [];
    let evals = 0;
    $('opt-result').innerHTML = '';
    status(tr('Otimizando a partir de {n} pontos em paralelo…', 'Optimizing from {n} points in parallel…', { n: STARTS }));
    runPool([toUnit(vars, now), ...latinHypercube(STARTS - 1, vars.length)].map((u): Request => ({ type: 'sketch', sk, vars, u, objective: obj, target, struct: st, maxEvals: 30 + 25 * vars.length })), {
      each: (r) => {
        if (r.type !== 'sketched') return;
        evals += r.evals;
        found.push(r);
        status(tr('Otimizando… {i}/{n} partidas concluídas · {s} simulações', 'Optimizing… {i}/{n} starts done · {s} simulations', { i: found.length, n: STARTS, s: evals }));
      },
      done: () => {
        const optima = distinctOptima(found).filter((op, _, list) => op.value >= 0.5 * list[0].value).slice(0, 5);
        if (!optima.length) return void status(tr('Nenhuma das {n} partidas produziu um disparo válido.', 'None of the {n} starts produced a valid shot.', { n: STARTS }));
        status(tr('{s} simulações. Cada coluna é um desenho achado; Aplicar troca o seu (dá para desfazer).', '{s} simulations. Each column is a drawing it found; Apply replaces yours (it can be undone).', { s: evals }));
        const cell = (v: SketchVar, x: number) => `${br(+x.toPrecision(4))} ${v.unit}`, fsCell = (fs?: number) => `<td${st && (fs ?? 0) < 0.97 * st.fsMin ? ' class="fail"' : ''}>${br(fs ?? 0, 2)}</td>`;
        const vals = optima.map((op) => fromUnit(vars, op.u));
        // measures down the side: their names are long and the panel is narrow
        $('opt-result').innerHTML = `<table><tr><th></th><th>${tr('atual', 'current')}</th>${optima.map((_, i) => `<th>${i ? `#${i + 1}` : tr('melhor', 'best')}</th>`).join('')}</tr>
          <tr><th>${OBJECTIVE_NAMES[obj]}</th><td>${fmt(cur.v)}</td>${optima.map((op) => `<td><b>${fmt(op.real)}</b></td>`).join('')}</tr>
          ${st ? `<tr><th>${FS}</th>${fsCell(cur.fs)}${optima.map((op) => fsCell(op.fs)).join('')}</tr>` : ''}
          ${vars.map((v) => `<tr><th>${esc(v.label)}</th><td>${cell(v, v.value)}</td>${vals.map((x) => `<td>${cell(v, x[v.id])}</td>`).join('')}</tr>`).join('')}
          <tr><td></td><td></td>${optima.map((_, i) => `<td><button type="button" class="ghost" data-sk="${i}">${tr('Aplicar', 'Apply')}</button></td>`).join('')}</tr></table>`;
        $('opt-result').querySelectorAll<HTMLButtonElement>('[data-sk]').forEach((b) => b.addEventListener('click', () => o.applySketch(withVars(sk, vals[+b.dataset.sk!]), st?.mode)));
      },
    });
  }

  function showOptima(optVars: OptVar[], all: ReturnType<typeof distinctOptima<{ u: number[]; value: number; params: OptParams; fs?: number }>>, current: number, evals: number, base: OptParams, armTotal?: number, st?: Struct, real?: (p: OptParams) => number | undefined) {
    const vars = columns(optVars); // table columns
    const name = OBJECTIVE_NAMES[objective()];
    const sum = +(o.params.longArm + o.params.shortArm).toFixed(3);
    if (!all.length) return void status(tr('Nenhuma das {n} partidas produziu um disparo válido.', 'None of the {n} starts produced a valid shot.', { n: STARTS }) + ' ' +
      (armTotal !== undefined && armTotal !== sum ? tr('Com o braço total de {a} m o design não fecha: tente um total mais perto do atual ({b} m).', 'With a total arm of {a} m the design does not close: try a total closer to the current one ({b} m).', { a: br(armTotal), b: br(sum) }) : tr('Revise o design.', 'Review the design.')));
    // optima far below the best are dead ends (often stuck on a slider limit): count them, don't list them
    const optima = all.filter((op) => op.value >= 0.5 * all[0].value);
    const stuck = STARTS - optima.reduce((n, op) => n + op.count, 0);
    // true value of a design (score without the caps' penalty) and whether the penalty bit
    const truth = (score: number, p: OptParams) => { const v = real?.(p) ?? score; return { v, over: score < v * (1 - 1e-6) }; };
    const cur = truth(current, base);
    const flag = (over: boolean) => (over ? ` <span class="muted" title="${tr('Passa do teto de força na funda ou do FS mínimo: o valor é o do tiro sem o limite.', 'Exceeds the sling force cap or the minimum SF: the value is the shot without the limit.')}">(${tr('fora dos limites', 'out of limits')})</span>` : '');
    const gain = (v: number) => (cur.v > 0 && objective() !== 'lateral' && objective() !== 'target' ? ` <span class="muted">(${v >= cur.v ? '+' : ''}${br((100 * (v - cur.v)) / cur.v, 1)} %)</span>` : '');
    const stuckNote = stuck ? tr(' {n} partida(s) terminaram em designs que falham ou rendem menos da metade, e foram omitidas.', ' {n} start(s) ended in designs that fail or do less than half as well, and were left out.', { n: stuck }) : '';
    status((optima.length === 1
      ? tr('{n} partidas, {s} simulações: todas as que deram certo chegaram ao mesmo ótimo, provavelmente o global nessa faixa.', '{n} starts, {s} simulations: all the ones that worked reached the same optimum, probably the global one in this range.', { n: STARTS, s: evals })
      : tr('{n} partidas, {s} simulações: {o} ótimos locais distintos. Compare as soluções.', '{n} starts, {s} simulations: {o} distinct local optima. Compare the solutions.', { n: STARTS, s: evals, o: optima.length })) + stuckNote);
    $('opt-result').innerHTML = `<table>
      <tr><th></th>${vars.map((k) => `<th>${label(k)}</th>`).join('')}<th>${name}</th>${st ? `<th>${FS}</th>` : ''}<th>${tr('achado', 'found')}</th><th></th></tr>
      <tr><td>${tr('atual', 'current')}</td>${vars.map((k) => `<td>${br(base[k] ?? 0)}</td>`).join('')}<td>${fmt(cur.v)}${flag(cur.over)}</td>${st ? '<td></td>' : ''}<td></td><td></td></tr>
      ${optima.map((op, i) => ({ op, i, t: truth(op.value, op.params) })).map(({ op, i, t }) => `<tr><td>${i === 0 ? `<b>${tr('melhor', 'best')}</b>` : `#${i + 1}`}</td>
        ${vars.map((k) => `<td>${br(op.params[k] ?? 0)}</td>`).join('')}
        <td><b>${fmt(t.v)}</b>${gain(t.v)}${flag(t.over)}</td>${st ? `<td${(op.fs ?? 0) < st.fsMin * 0.97 ? ' class="fail"' : ''}>${br(op.fs ?? 0, 2)}</td>` : ''}<td>${op.count}×</td>
        <td><button type="button" class="ghost" data-opt="${i}">${tr('Aplicar', 'Apply')}</button></td></tr>`).join('')}
    </table>`;
    $('opt-result').querySelectorAll<HTMLButtonElement>('[data-opt]').forEach((b) =>
      b.addEventListener('click', () => {
        const op = optima[Number(b.dataset.opt)];
        const keys: OptKey[] = st ? [...vars, 'armMass', 'legMass'] : vars; // a section's mass follows the found lengths
        const { pinOffset, aimDeg, ...rest } = Object.fromEntries(keys.map((k) => [k, +(op.params[k] ?? 0).toPrecision(st && (k === 'armMass' || k === 'legMass') ? 5 : 4)])) as Partial<Record<OptKey, number>>;
        o.apply3d({ pinOffset, aimDeg }); // before apply(): it re-runs the shot with the fields' values
        if (st) o.applyArm(undefined, st.mode);
        o.apply(rest);
      }),
    );
  }

  $('sw-run').addEventListener('click', () => {
    const x = $<HTMLSelectElement>('sw-x').value as keyof Params;
    const yv = $<HTMLSelectElement>('sw-y').value as keyof Params | '';
    const y = yv && yv !== x ? yv : undefined;
    if (needs3d()) return;
    const title = OBJECTIVE_NAMES[objective()];
    const env3 = o.env3();
    const whatif = $<HTMLInputElement>('sw-whatif').checked && !y && x !== 'releaseDeg';
    if ($<HTMLInputElement>('sw-whatif').checked && !whatif) status(tr('A comparação com o melhor caso vale só para a curva 1D de um parâmetro que não seja o ângulo de soltura.', 'The comparison with the best case only works for the 1D curve of a parameter other than the release angle.'));
    start({ type: 'sweep', kind: o.kind(), params: { ...o.params, ...(objective() === 'target' ? { target: targetM() } : {}) }, x, y, objective: objective(), ...(env3 ? { env3 } : {}), ...(whatif ? { whatif } : {}) }, (r) => {
      if (r.type !== 'swept') return;
      status((whatif ? tr('Varredura concluída: o design como está contra o melhor ângulo de soltura em cada ponto.', 'Sweep done: the design as it is against the best release angle at each point.') : tr('Varredura concluída: {s} simulações.', 'Sweep done: {s} simulations.', { s: r.z.flat().length * shotsPerEval(objective()) })) + tr(' Clique no gráfico para aplicar um ponto.', ' Click the chart to apply a point.'));
      sweepCanvas.hidden = false;
      const z = r.z.map((row) => row.map(shown));
      if (r.ys && y) {
        const spec: HeatSpec = { title, unit: unit(), xs: r.xs, ys: r.ys, z, xLabel: LABELS[x], yLabel: LABELS[y], hint: tr('clique para aplicar', 'click to apply'), current: [o.params[x], o.params[y]] };
        plot = {
          draw: (cx, cy) => drawHeatmap(sweepCanvas, spec, cx === undefined ? undefined : heatCell(sweepCanvas, spec, cx, cy!)),
          click: (cx, cy) => {
            const cell = heatCell(sweepCanvas, spec, cx, cy);
            if (cell) o.apply({ [x]: +r.xs[cell[0]].toPrecision(4), [y]: +r.ys![cell[1]].toPrecision(4) });
          },
        };
      } else {
        const [, name, xUnit = ''] = LABELS[x].match(/^(.*?)(?: \(([^)]+)\))?$/)!; // "Funda (m)" → name, unit
        const spec: ChartSpec = { title: `${title} × ${name.toLowerCase()}`, unit: unit(), t: r.xs, xUnit, marker: o.params[x], markerLabel: tr('atual', 'current'),
          series: whatif && z[1] ? [{ label: tr('como está', 'as it is'), color: css('--series-1'), values: z[0] }, { label: tr('melhor caso (ângulo reotimizado)', 'best case (angle re-optimized)'), color: css('--series-2'), values: z[1] }] : [{ label: title, color: css('--series-1'), values: z[0] }] };
        plot = {
          draw: (cx) => drawChart(sweepCanvas, spec, cx === undefined ? undefined : timeAt(sweepCanvas, spec, cx)),
          click: (cx) => o.apply({ [x]: +timeAt(sweepCanvas, spec, cx).toPrecision(4) }),
        };
      }
      plot.draw();
      sweepCanvas.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  });

  sweepCanvas.addEventListener('mousemove', (e) => plot?.draw(e.clientX, e.clientY));
  sweepCanvas.addEventListener('mouseleave', () => plot?.draw());
  sweepCanvas.addEventListener('click', (e) => plot?.click(e.clientX, e.clientY));

  return {
    // re-list the variables when the trebuchet type changes; old sweep no longer matches
    refresh() {
      stopAll();
      busy(false);
      const sk = o.sketch();
      for (const id of ['opt-mincw', 'opt-pareto', 'opt-slingcap', 'opt-mat', 'opt-keep', 'opt-arm-box', 'sw-box', 'opt-help']) ($(id).closest('label') ?? $(id)).hidden = !!sk;
      document.querySelectorAll<HTMLOptionElement>('#objective option').forEach((op) => (op.hidden = op.disabled = !!sk && (op.value === 'lateral' || op.value === 'robust')));
      if (sk && $<HTMLSelectElement>('objective').selectedOptions[0]?.disabled) $<HTMLSelectElement>('objective').value = 'range';
      if (sk) {
        const was = new Set([...$('opt-vars').querySelectorAll<HTMLInputElement>('input')].flatMap((i) => (i.checked ? [i.value] : []))), vars = sketchVars(sk), keep = vars.some((v) => was.has(v.id));
        $('opt-vars').innerHTML = vars.map((v) => `<label><input type="checkbox" value="${esc(v.id)}" ${(keep ? was.has(v.id) : v.id === 'release' || v.id.startsWith('rope')) ? 'checked' : ''}>${esc(v.label)} (${br(+v.value.toPrecision(3))} ${v.unit})</label>`).join('');
        $('opt-result').innerHTML = '';
        return status(vars.length > 1 ? tr('Cada medida marcada pode variar de metade a uma vez e meia o valor de hoje.', 'Each checked measure can vary from half to one and a half times its value today.') : tr('Desenhe a máquina primeiro.', 'Draw the machine first.'));
      }
      const fields = KINDS[o.kind()].fields.filter((f) => !ENVIRONMENT.includes(f));
      $('opt-vars').innerHTML = fields
        .map((f) => `<label><input type="checkbox" value="${f}" ${DEFAULT_ON.includes(f) ? 'checked' : ''}>${LABELS[f]}</label>`)
        .join('') + (o.env3() ? (['pinOffset', 'aimDeg'] as const).map((k) => `<label><input type="checkbox" value="${k}">${label(k)}</label>`).join('') : '');
      const opts = fields.map((f) => `<option value="${f}">${LABELS[f]}</option>`).join('');
      $('sw-x').innerHTML = opts;
      $('sw-y').innerHTML = `<option value="">${tr('nenhum (curva 1D)', 'none (1D curve)')}</option>` + opts;
      $<HTMLSelectElement>('sw-x').value = 'slingLength';
      $<HTMLSelectElement>('sw-y').value = 'releaseDeg';
      $('opt-result').innerHTML = '';
      status('');
      sweepCanvas.hidden = true;
      plot = undefined;
      $('opt-arm-box').hidden = !(fields.includes('longArm') && fields.includes('shortArm'));
      $<HTMLInputElement>('opt-arm').checked = false;
      armDirty = false;
      syncArm();
    },
  };
}
