import { mountCommands, type Command } from './commands';
import { ENV, SHOT, cardHtml, generalHtml, type Fold } from './app/inspector';
import { byArea, enough, optionsHtml, optionsKey, shortlist, tryOn, verdictHtml, type Option } from './app/options';
import { chartSpecs, clearResults, showDataTable, showEnergy, showStats, showStructure, showWarning } from './app/results';
import { bomHtml, bomRows } from './app/bom-pane';
import { mountMaterials } from './app/materials-dlg';
import { mountCompare } from './app/compare-dlg';
import { mountFea } from './app/fea-dlg';
import { mountSheet } from './app/sheet-dlg';
import { dxf, pieces } from './dxf';
import { feaJob } from './fea/job';
import { DOCK_TABS, mountShell, openDock, phoneTab, setLayoutListener, togglePanel } from './app/shell';
import { createTimeline, type Mark } from './app/timeline';
import { createTags, type FailNote, type Tag } from './app/tags';
import { esc, ordered, treeHtml } from './app/tree';
import { css, drawChart, FONT, sizeCanvases, timeAt, type ChartSpec } from './charts';
import { allSpecs, atOf, axleX, copyPart, hostLine, hosts, insert, isAdded, machine as assemble, noEdits, removable, removePart, xAt, type Added, type Edits } from './assembly';
import { bom, sanitizePrices, type Line, type Prices } from './bom';
import { createEditor } from './editor';
import { drawField, drawFilm, drawRuler, film, timeOnField, type Film } from './film';
import { spreadOf } from './frame';
import { bcp47, idioma, tr } from './i18n';
import { bodyName, br, LABELS, RANGES } from './labels';
import { addMats, barMat } from './materials';
import { mountOptimizer } from './optimizer-ui';
import { type Mechanism, type Vec } from './physics/model';
import { frameAt, initialState, simulate, stillResult, type Result } from './physics/solver';
import { build, defaults, defaultsFor, defaultSpec, geometry, KINDS, type Kind, type Params } from './presets';
import { anchorOf, drawMachine, flightPos, partAt, world, type Bounds, type View } from './render';
import { presetSpecs, sketchSpecs, checksFor, keepSpecs, mechToSketch, NEW_MAT, presetOwner, presetParts, sketchParts, type Checks, type Input, type Part, type Spec } from './parts';
import { assess, byPart, type Assessment, type Mode, type Specs, barOf, partOf } from './structure';
import { cockedOf, drawForces, stageAt, stressMap, type Stage, type StressMode } from './app/stress';
import { simulateBreaking, type Break } from './physics/fracture';
import type { View3d } from './render3d';
import { apply3d, lift, liftResult } from './physics3d/lift';
import { add, rotate, type Mechanism3 } from './physics3d/model3';
import { apply3, compile3, moveNode, nodes3, type Tool3 } from './sketch3';
import { gaussian, scatterStats } from './physics3d/dispersion';
import { seeded } from './optimize';
import { initialState3, type Result3 } from './physics3d/solver3';
import { compile, copyBody, emptySketch, toSketch, type Sketch } from './sketch';
import { decodeDesign, deleteDesign, download, encodeDesign, importFile, listDesigns, loadCurrent, saveCurrent, saveDesign, usedMats, type Design } from './storage';

mountShell();
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const form = $<HTMLFormElement>('params');
const kindSel = $<HTMLSelectElement>('kind');
const machine = $<HTMLCanvasElement>('machine');
const machine3d = $<HTMLCanvasElement>('machine3d');
sizeCanvases();
const params: Params = { ...defaults }; // values survive switching type
kindSel.innerHTML =
  Object.entries(KINDS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('') +
  `<option value="free">${tr('Editor livre (montar do zero)', 'Free editor (build from scratch)')}</option>`;

const isFree = () => kindSel.value === 'free';
const fail = (e: unknown) => ($('err').textContent = (e as Error).message);
const editor = createEditor({
  canvas: machine, toolbar: $('tools'), panel: $('free-props'), status: $('free-status'),
  onChange: () => (cancel3(), saveCurrent(design()), syncUndo(), fresh() || $('block').replaceChildren()), // old numbers don't belong to an edited sketch
  active: () => isFree(),
  onView: () => current && mode !== 'model' && ((current.b = editor.bounds()), drawAt(timeline.t)), // zoom while watching a shot
  hidden: () => hidden,
  onSelect: (key) => ((selPart = key), renderInspector()),
});
const timeline = createTimeline({ draw: (t) => drawAt(t), onPlay: () => mode === 'model' && setMode('sim', false) });

// --- modes: Model edits the cocked machine, Simulate plays the shot, Optimize puts the optimizer in the side panel ---
type AppMode = 'model' | 'sim' | 'opt';
let mode: AppMode = 'sim', lastPart: string | undefined;
// each mode keeps its own view: machines are modelled in 3D and shot in 2D until the user says otherwise
const views = { model: true, sim: false, opt: false, free: false };
const slot = () => (isFree() ? 'free' : mode);
function setMode(next: AppMode, draw = true) {
  if (next !== mode) zoom2 = undefined;
  // the shot is watched whole; back in the workshop, the card is the one left open
  if (next === 'sim' && mode === 'model') (lastPart = selPart), (selPart = undefined);
  if (next === 'model' && mode !== 'model' && !isFree()) selPart ??= lastPart ?? 'arm';
  $('tags').hidden = true;
  mode = next;
  $('ws').dataset.mode = next;
  document.querySelectorAll<HTMLElement>('#modes [data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === next)));
  $('pane-opt').hidden = next !== 'opt';
  $('pane-props').hidden = next === 'opt';
  if (next === 'opt') phoneTab('right'), togglePanel('right', true), isFree() && optimizer.refresh(); // the drawing may have changed
  $<HTMLDetailsElement>('general').open = next === 'model';
  $('phone').querySelector('[data-phone=right]')!.textContent = next === 'sim' ? tr('Resultado', 'Result') : next === 'opt' ? tr('Otimizar', 'Optimize') : tr('Propriedades', 'Properties');
  if (next === 'model') timeline.rewind();
  else view3d?.setHandles(undefined), tool3 !== 'move' && setTool3('move');
  const on = views[slot()];
  if (on && !view3d) void load3d().then(() => views[slot()] && (showView(true), renderInspector(), redraw()));
  else showView(on);
  $('tools3d').hidden = !(next === 'model' && isFree() && is3d());
  syncLegend();
  if (draw) renderInspector(), (mode !== 'model' || isFree()) && redraw();
}
// what is on the drawing, again (after a resize, a mode or a view change)
function redraw() {
  if (mode === 'model' || !current) preview();
  else if (fresh()) drawAt(timeline.t);
  else run();
  if (mode === 'model') drawDock(timeline.t);
}
// the shot on screen belongs to the design and the view of now
const valid = () => !!current && (!isFree() || current.sketch === shape(editor.get()));
const fresh = () => valid() && is3d() === !!current!.m3;
const fire = () => (mode === 'model' && setMode('sim', false), run(true));

const optimizer = mountOptimizer({
  kind: () => kindSel.value as Kind,
  get params() { return { ...params, edits }; }, // the added parts swing with every design it tries
  apply: (p) => (Object.assign(params, p), syncForm(), run()), // run() re-simulates at full accuracy
  env3: () => (is3d() ? env3() : undefined),
  spec: () => spec,
  // a result found with "parts can't break": show the shot under the same criterion (and the swept arm section)
  applyArm: (arm, m) => {
    if (arm) spec.arm = arm;
    $<HTMLSelectElement>('break').value = m;
  },
  sketch: () => (isFree() ? editor.get() : undefined),
  applySketch: (sk, m) => {
    if (m) $<HTMLSelectElement>('break').value = m;
    editor.mutate(() => Object.assign(editor.get(), sk)); // undoable
    run();
    optimizer.refresh(); // the found drawing is the starting point of the next search
  },
  apply3d: (v) => {
    if (v.pinOffset !== undefined) $<HTMLInputElement>('pin').value = String(Math.round(v.pinOffset * 100));
    if (v.aimDeg !== undefined) $<HTMLInputElement>('aim').value = String(+v.aimDeg.toFixed(2));
  },
});

function buildForm() {
  const free = isFree();
  kindSel.dataset.prev = kindSel.value; // what the next type switch is switching from
  $('free-panel').hidden = $('free-status').hidden = $('free-props').hidden = !free;
  document.querySelector<HTMLElement>('[data-cmd="to-free"]')!.hidden = $('general-tip').hidden = free;
  document.querySelector<HTMLElement>('[data-cmd="new-sketch"]')!.hidden = !free;
  $('add-tools').hidden = free;
  $('info-title').textContent = kindSel.selectedOptions[0].text;
  form.innerHTML = free ? '' : generalHtml(KINDS[kindSel.value as Kind].fields, params);
  $('info').textContent = free
    ? tr('Monte seu próprio mecanismo com barras, massas e juntas. Escolha uma ferramenta: a explicação dela aparece embaixo do desenho.', 'Build your own mechanism from bars, masses and joints. Pick a tool: its explanation appears below the drawing.')
    : KINDS[kindSel.value as Kind].info;
  optimizer.refresh();
}

function bounds(): Bounds {
  if (isFree()) return editor.bounds();
  const reach = params.longArm + params.slingLength;
  const R = reach + Math.min(1, 0.3 * reach); // margin scales down for small machines
  const h = kindSel.value === 'walking' ? params.longArm : params.pivotHeight; // walking arm: axle height follows the arm
  return { x0: -R, x1: R, y0: -Math.min(0.5, 0.1 * reach), y1: h + R };
}

// 2D zoom of a ready-made machine (the free editor keeps its own); undefined: the whole machine
let zoom2: Bounds | undefined;
let rest: Bounds | undefined; // the machine at rest: Model mode frames it alone, a shot needs room for the swing
const frame2 = () => (isFree() ? editor.bounds() : (zoom2 ?? ((machine.dataset.mode === 'handles' ? rest : current?.film.box) || bounds())));
function restBox(m: Mechanism): Bounds {
  const q = initialState(m).q, pts: Vec[] = [[0, 0]];
  m.bodies.forEach((b, i) => {
    const s = b.shape;
    if (s.kind === 'rod') pts.push(world(q, i, [-s.length / 2, 0]), world(q, i, [s.length / 2, 0]));
    else for (const d of [-s.radius, s.radius]) pts.push([q[3 * i] + d, q[3 * i + 1] + d]);
  });
  for (const j of m.joints) {
    if (j.kind === 'pin' && j.b === 'ground') pts.push(...[-1, 1].map((d): Vec => [j.pb[0] + d * (isFree() ? 0.5 : spreadOf(spec.frame)) * j.pb[1], j.pb[1]]));
    if (j.kind === 'cam' && j.over) pts.push(j.over);
  }
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y1 = Math.max(...ys), pad = 0.16 * Math.max(x1 - x0, y1); // room for the dimensions
  const H = machine.clientHeight, head = H < 400 ? (y1 + 2 * pad) * (70 / Math.max(70, H - 70)) : 0; // short screens: clear of the result box
  return { x0: x0 - pad, x1: x1 + pad, y0: -pad - 0.4 * head, y1: y1 + pad + head };
}

const machineNow = () => (isFree() ? compile(editor.get()) : assemble(kindSel.value as Kind, params, edits));
function mechanismOrError(): Mechanism | undefined {
  $('err').textContent = '';
  try {
    return machineNow();
  } catch (e) {
    fail(e);
  }
}

// 3D view: the shot comes from the 3D solver (m3, r3); r is its planar shadow for the stats and charts
let current: { m: Mechanism; r: Result; b: Bounds; specs: ChartSpec[]; m3?: Mechanism3; r3?: Result3; sketch?: string; checks?: Checks; stages: Stage[]; breaks: Break[]; still?: Assessment; film: Film; clean: Result } | undefined;
const chartEls = ['chart-energy', 'chart-speed', 'chart-force'].map((id) => $<HTMLCanvasElement>(id));
const breakMode = () => ($<HTMLSelectElement>('break').value || undefined) as Mode | undefined;
// what has broken by time t in the shot on screen: red from then on (a ring where the last bar cracked)
function brokenAt(t: number) {
  const past = current?.breaks.filter((b) => b.t <= t + 1e-9) ?? [];
  if (!current || !past.length) return undefined;
  const n = current.m.bodies.length, st = stageAt(current.stages, t), last = past.at(-1)!.body, s = last === undefined ? undefined : st.m.bodies[last]?.shape;
  return { keys: new Set([...past.map((b) => b.key), ...past.filter((b) => b.body !== undefined).map((_, k) => `b:${n + k}`)]), body: last, x: s?.kind === 'rod' ? s.length / 2 : 0 };
}
const one = () => $<HTMLSelectElement>('stress').value === 'part'; // only the chosen part, and only while modelling
const stressMode = () => (one() ? (mode === 'model' ? 'max' : '') : $<HTMLSelectElement>('stress').value) as StressMode;
function stressNow(t: number) {
  const map = stressMap(current?.stages ?? [], t, stressMode(), breakMode() ?? 'rupture');
  return map && one() ? new Map([...map].filter(([k]) => hlKeys.has(k) || hlKeys.has(k.split(':', 2).join(':')))) : map;
}

const is3d = () => !!view3d && !machine3d.hidden;
// free sketches keep their depths (compile3); presets are lifted from their planar build
const env3 = () => ({ windZ: +$<HTMLInputElement>('wind').value || 0, pinOffset: (+$<HTMLInputElement>('pin').value || 0) / 100, aimDeg: +$<HTMLInputElement>('aim').value || 0 });
const mechanism3 = (m: Mechanism) => apply3d(isFree() ? compile3(editor.get()) : lift(m), env3());
const still3 = (m3: Mechanism3): Result3 => ({
  frames: [{ t: 0, ...initialState3(m3), ke: 0, pe: 0, kes: [], forces: [], speed: 0 }],
  flight: [], range: 0, lateral: 0, efficiency: 0, inputEnergy: 0, peakForce: [], dissipated: 0,
});
const planar = ({ loads: _, ...r }: Result3): Result => ({
  ...r,
  release: r.release && { ...r.release, p: [r.release.p[0], r.release.p[1]], v: [r.release.v[0], r.release.v[1]] },
  flight: r.flight.map((p) => [p[0], p[1]]),
});

// 2D ↔ 3D: three.js loads on first use, so the 2D page doesn't pay for it
let view3d: View3d | undefined;
async function load3d() {
  try {
    view3d ??= (await import('./render3d')).createView3d(machine3d);
    view3d.setViewListener(placeTags);
    view3d.setPartListener((key) => {
      const m = mechanismOrError();
      select(isFree() ? key && mechToSketch(editor.get(), key) : key && m ? presetOwner(m).get(key) : undefined);
    });
  } catch {
    for (const k of Object.keys(views) as (keyof typeof views)[]) views[k] = false; // no WebGL here: the drawing stays in 2D
    note(tr('Este navegador não abriu a vista 3D. O desenho segue em 2D.', 'This browser could not open the 3D view. The drawing stays in 2D.'));
  }
}
async function setView(on: boolean) {
  views[slot()] = on;
  if (on && !view3d) await load3d();
  setMode(mode, false);
  if (!isFree()) optimizer.refresh(); // the 3D pin becomes (or stops being) an optimization variable
  if (mode === 'model') renderInspector(), redraw();
  else run(); // re-simulate with the other solver
}
function showView(on: boolean) {
  if (is3d() !== on) $('node3d').textContent = '';
  machine.hidden = on;
  machine3d.hidden = $('opts3d').hidden = $('look3d').hidden = !on;
  document.querySelectorAll<HTMLElement>('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.view === '3d') === on)));
}
// how the 3D view looks: side, projection, style, cut
const in3d = (f: (v: View3d) => void) => async () => { if (!is3d()) await setView(true); if (view3d) f(view3d); };
const press = (attr: string, v: string) => document.querySelectorAll<HTMLElement>(`[${attr}]`).forEach((b) => b.setAttribute('aria-pressed', String(b.getAttribute(attr) === v)));
const setOrtho = (on: boolean) => in3d((v) => (v.setOrtho(on), press('data-proj', on ? 'ortho' : 'persp')));
const setStyle3 = (s: 'real' | 'tech') => in3d((v) => (v.setStyle(s), press('data-style', s)));
function cut() {
  const axis = $<HTMLSelectElement>('cut').value as '' | 'x' | 'y' | 'z', at = $<HTMLInputElement>('cut-at');
  at.disabled = !axis;
  view3d?.setSection(axis ? { axis, at: +at.value / 100 } : undefined);
}
$('look').addEventListener('beforetoggle', () => {
  const r = $('look-btn').getBoundingClientRect(); // the menu opens under its button
  Object.assign($('look').style, { left: `${Math.max(12, Math.min(r.left, innerWidth - 352))}px`, top: `${r.bottom + 6}px` });
});
$('cut').addEventListener('change', cut);
$('cut-at').addEventListener('input', cut);
for (const id of ['wind', 'pin', 'aim']) $(id).addEventListener('change', () => run());

// building in 3D (free editor): the 2D tools on a work plane z; two-click tools keep their first point
let tool3: Tool3 | 'move' = 'move';
let first3: [number, number, number] | undefined;
function setTool3(t: Tool3 | 'move') {
  tool3 = t;
  first3 = undefined;
  view3d?.setMarker(undefined);
  $('tools3d').querySelectorAll<HTMLButtonElement>('[data-t3]').forEach((b) => b.classList.toggle('on', b.dataset.t3 === t));
  const span = bounds().x1 - bounds().x0;
  view3d?.setPick(t === 'move' ? undefined : onPick3, +$<HTMLInputElement>('z3d').value || 0, span);
  $('node3d').textContent = t === 'move' ? '' : t === 'rod' || t === 'rope' ? tr('Clique no primeiro ponto.', 'Click the first point.') : tr('Clique no plano laranja.', 'Click on the orange plane.');
}
function onPick3(p: [number, number, number]) {
  if (tool3 === 'move') return;
  if ((tool3 === 'rod' || tool3 === 'rope') && !first3) {
    first3 = p;
    view3d?.setMarker(p, 0.01 * (bounds().x1 - bounds().x0));
    return void ($('node3d').textContent = tr('Clique no segundo ponto.', 'Click the second point.'));
  }
  const sk = structuredClone(editor.get());
  const err = apply3(sk, tool3, p, first3);
  first3 = undefined;
  view3d?.setMarker(undefined);
  if (err) return void ($('node3d').textContent = err);
  editor.mutate(() => (Object.assign(editor.get(), sk), editor.select(undefined))); // undoable; indices may have changed (delete): nothing stays selected
  preview();
  $('node3d').textContent = tool3 === 'rod' || tool3 === 'rope' ? tr('Feito. Clique no primeiro ponto da próxima.', 'Done. Click the first point of the next one.') : tr('Feito. Clique de novo para outra.', 'Done. Click again for another.');
}
$('tools3d').addEventListener('click', (e) => {
  const t = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-t3]')?.dataset.t3;
  if (t) setTool3(t as Tool3 | 'move');
});
$('z3d').addEventListener('change', () => tool3 !== 'move' && setTool3(tool3));
async function exportModel(fmt: 'glb' | 'stl') {
  if (!is3d()) await setView(true);
  const m = mechanismOrError();
  if (!m || !view3d) return;
  const m3 = mechanism3(m);
  view3d.draw(m3, still3(m3), 0, bounds(), specsOf(m));
  const blob = await view3d.exportModel(fmt);
  redraw();
  if (blob) download(`${design().name}.${fmt}`, blob);
}

function drawAt(t: number) {
  if (!current) return;
  const { b, stages } = current, st = stageAt(stages, t), k = t - st.t0, bk = brokenAt(t);
  machine.dataset.mode = 'play';
  if (is3d()) {
    if (!st.m3 || !st.r3) return drawDock(t);
    view3d!.setBroken(bk && { keys: [...bk.keys], t: -1, body: bk.body, x: bk.x });
    view3d!.setStress(stressNow(t), one());
    view3d!.draw(st.m3, st.r3, k, b, stageSpecs(st), st !== stages[0]);
  } else playView = drawMachine(machine, st.m, st.r, k, frame2(), hlKeys, bk, stageSpecs(st), hideKeys, stressNow(t), (g, v, w) => drawFilm(g, v, w, current!.film, t, !t && !timeline.playing));
  drawDock(t);
}
function stoneAt(t: number): Vec {
  const st = stageAt(current!.stages, t), q = frameAt(st.r.frames, t - st.t0).q;
  return current!.r.release && t >= current!.r.release.t ? flightPos(current!.r, t) : [q[3 * st.m.projectile], q[3 * st.m.projectile + 1]];
}
function drawDock(t: number) {
  if (!current) return;
  if (mode !== 'model') drawField($('flight'), current.r, current.m, stoneAt(t), t);
  current.specs.forEach((s, i) => drawChart(chartEls[i], s, Math.min(t, s.t.at(-1)!)));
  $('forces-of').textContent = tr('Esforços ao longo da barra: {b}', 'Forces along the bar: {b}', { b: bodyName(current.m.bodies[forceBar()].name) });
  drawForces(forceEls, current.stages, t, stressMode(), forceBar());
}

function design(): Design {
  const d: Design = { version: 2, name: $<HTMLInputElement>('name').value || tr('Sem nome', 'Untitled'), kind: kindSel.value as Kind | 'free', params: { ...params } };
  if (isFree()) d.sketch = editor.get();
  else {
    if (Object.keys(spec).length) d.spec = spec;
    if (edits.added.length || edits.removed.length) d.edits = edits;
  }
  if (breakMode()) d.breakMode = breakMode();
  if (Object.keys(prices).length) d.prices = prices;
  return Object.assign(d, usedMats([d.sketch, d.spec, d.edits]));
}

// --- parts: the tree, the drawing and the card share one selection ---
let spec: Spec = defaultSpec('hinged'); // presets: material / section per part id (saved with the design)
let edits: Edits = noEdits(); // presets: parts added to the machine and taken off it
let prices: Prices = {};
let hidden = new Set<string>(); // part ids not drawn (a matter of viewing: not saved)
let hideKeys = new Set<string>(); // the same, as mechanism keys
let selPart: string | undefined; // preset: part id; free design: sketch key b:i / j:i
const specsOf = (m: Mechanism) => (isFree() ? sketchSpecs(editor.get()) : presetSpecs(m, allSpecs(spec, edits))); // what the drawings read sections and materials from
const stageSpecs = (st: Stage) => (typeof st.spec === 'function' ? st.spec : presetSpecs(st.m, st.spec)); // the pieces of a broken bar keep its section
const shotSpecs = (): Specs => (isFree() ? sketchSpecs(structuredClone(editor.get())) : allSpecs(spec, edits));
const forceEls = ['chart-n', 'chart-v', 'chart-m'].map((id) => $<HTMLCanvasElement>(id));
// the bar in the N / V / M charts: the selected one, else the arm
const forceBar = () => { const m = current!.m, k = [...hlKeys].find((x) => x[0] === 'b' && m.bodies[+x.slice(2)]?.shape.kind === 'rod'); return k ? +k.slice(2) : (m.joints[m.axle] as { a: number }).a; };
let hlKeys = new Set<string>(); // mechanism keys of the selected part, highlighted in both views
let playView: View | undefined; // the 2D view of the shot on screen: a click picks the part where it is drawn now
let cardParts: Part[] = [];
// a sketch's geometry and masses, without names and materials: what the shot's forces depend on
const shape = (sk: Sketch) => JSON.stringify(sk, (k, v) => (k === 'spec' || k === 'name' ? undefined : v));
function partsNow(): Part[] {
  const r = current?.r; // checks use the last shot (presets re-shoot on every edit)
  if (isFree()) {
    const sk = editor.get();
    let m: Mechanism | undefined;
    try { m = compile(sk); } catch { /* still being built: dimensions only */ }
    const fresh = current?.sketch === shape(sk); // an edited sketch: its old forces may belong to other joints
    return sketchParts({ sk, m, r: fresh ? r : undefined, a: fresh ? current?.checks : undefined }).map((p) => (fresh || !r ? p : { ...p, note: tr('Dispare de novo para ver as verificações com o esboço atual.', 'Fire again to see the checks with the current sketch.') }));
  }
  try {
    return presetParts({ kind: kindSel.value as Kind, p: params, spec, m: assemble(kindSel.value as Kind, params, edits), r, a: current?.checks, edits });
  } catch {
    return [];
  }
}

const tags = createTags($('tags'), (id) => select(id));
function syncTags(m?: Mechanism) {
  if (!m || isFree() || mode !== 'model') return tags.set([], undefined, undefined), $('tags').hidden = true, undefined;
  $('tags').hidden = false;
  const q = initialState(m).q, sp = specsOf(m), at = (keys: string[], x?: number) => { for (const k of keys) { const a = anchorOf(m, q, k, sp, x); if (a) return a; } };
  const list = ordered(cardParts, false).flatMap((p, i): Tag[] => { const a = hidden.has(p.id) ? undefined : at(p.keys); return a ? [{ id: p.id, n: i + 1, title: p.title, at: a }] : []; });
  const f = dragHandle ? undefined : current?.checks?.[breakMode() ?? 'rupture'].failure, where = f && (at([f.fail.key], f.fail.x) ?? at(cardParts.find((p) => p.id === f.id)?.keys ?? []));
  const fail: FailNote | undefined = where && { at: where, title: tr('{peca}: quebra aqui aos {t} s', '{peca}: breaks here at {t} s', { peca: titleOf(f!.id), t: br(f!.fail.t, 2) }), text: tr('Fator de segurança {n}', 'Safety factor {n}', { n: br(1 / f!.u, 2) }) };
  tags.set(list, selPart, fail);
  placeTags();
}
const titleOf = (id: string) => cardParts.find((p) => p.id === id)?.title ?? id;
function placeTags() {
  if ($('tags').hidden) return;
  const o = $('stage').getBoundingClientRect(), v = handleView;
  if (!is3d() && !v) return;
  const boxes = ['viewbar', 'block', 'legend', 'notes'].map((id) => $(id).getBoundingClientRect()).filter((r) => r.width && r.height).map((r) => ({ x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height }));
  tags.place(is3d() ? view3d!.project : (p) => v!.P([p[0], p[1]]), [...boxes, ...(is3d() ? [] : dims.map((d) => ({ x: d.x - d.w / 2, y: d.y - 11, w: d.w, h: 22 })))]);
}

function select(id: string | undefined) {
  if (mode === 'opt') setMode(machine.dataset.mode === 'play' ? 'sim' : 'model', false);
  if (id) phoneTab('right');
  if (isFree()) editor.select(id); // the editor reports back (onSelect)
  else (selPart = id), renderInspector();
}

const focusKey = (box: HTMLElement) => {
  const el = document.activeElement as HTMLInputElement | null;
  if (!el || !box.contains(el)) return undefined;
  return el.dataset.part !== undefined ? `[data-part="${CSS.escape(el.dataset.part)}"]` : el.dataset.i ? `[data-i="${el.dataset.i}"]${el.type === 'range' ? '[type=range]' : ''}` : undefined;
};
function renderInspector() {
  const box = $('inspector'), tree = $('tree');
  cardParts = partsNow();
  const part = cardParts.find((p) => p.id === selPart);
  hlKeys = new Set(part?.keys);
  hideKeys = new Set(cardParts.filter((p) => hidden.has(p.id)).flatMap((p) => p.keys));
  view3d?.highlight([...hlKeys]);
  view3d?.setHidden(hideKeys);
  if (mode !== 'model') !is3d() && fresh() && drawAt(timeline.t); // repaint the 2D drawing with the highlight
  else if (!isFree()) preview();
  syncLegend();
  if (isFree() && !fresh()) $('block').replaceChildren(); // the numbers of another machine
  const inTree = focusKey(tree), inBox = focusKey(box);
  tree.innerHTML = treeHtml(cardParts, part?.id ?? (mode === 'model' ? undefined : '-'), isFree(), current?.checks && byPart(current.checks.rupture), hidden);
  document.querySelector<HTMLElement>('[data-cmd="show-all"]')!.hidden = !hidden.size;
  document.querySelector<HTMLElement>('[data-cmd="restore"]')!.hidden = isFree() || !edits.removed.length;
  if (inTree) tree.querySelector<HTMLElement>(inTree)?.focus();
  $('result').hidden = mode !== 'sim';
  $('general').hidden = !!part && mode === 'model';
  box.hidden = !part || mode !== 'model';
  const [c, code] = part && current?.checks && valid() ? [byPart(current.checks.rupture).get(part.id), byPart(current.checks.design).get(part.id)] : [];
  $('sim-part').innerHTML = part && mode === 'sim' ? `<h2>${esc(part.title)}</h2>${verdictHtml(c, code)}<button type="button" class="ghost" data-res="edit">${tr('Mudar esta peça', 'Change this part')}</button>` : '';
  box.innerHTML = part ? cardHtml(part, isFree() ? { copy: part.id[0] === 'b', del: true, fea: !!feaBars().length, dxf: cutOf().length > 0 } : { copy: isAdded(part.id), del: removable(part.id), fea: !!feaBars().length, dxf: cutOf().length > 0 }, verdictHtml(c, code) + sizesHtml(part), folds) : '';
  if (inBox) box.querySelector<HTMLElement>(inBox)?.focus();
  renderBom();
}
// --- other sizes for the bar on the card: worked out one per tick, kept while the rest of the design stays the same
const folds: Partial<Record<Fold, boolean>> = {};
$('inspector').addEventListener('toggle', (e) => {
  const d = e.target as HTMLDetailsElement;
  if (d.dataset.fold && d.isConnected) folds[d.dataset.fold as Fold] = d.open;
}, true);
const tried = new Map<string, Option[]>();
let trying = 0;
function sizesHtml(part: Part): string {
  clearTimeout(trying);
  const i = part.rows.findIndex((r) => r.sec), row = part.rows[i], c = current?.checks && byPart(current.checks.rupture).get(part.id);
  if (isFree() || !row || row.input?.kind !== 'select' || !c || !(c.u > 0)) return '';
  const labels = byArea(row.input.options.map((o) => o[0])), d = { kind: kindSel.value as Kind, params, spec, edits }, key = optionsKey(d, part.id, labels);
  const now: Option = { label: row.input.value, sec: row.sec!, fs: 1 / c.u, range: current!.clean.range };
  if (!tried.has(key)) {
    const found: Option[] = [], left = [...labels], at = structuredClone(d);
    const next = () => {
      const o = tryOn(at, part.id, left.shift()!);
      if (o) found.push(o);
      if (left.length && !(o && enough(o))) return void (trying = window.setTimeout(next, 20));
      if (tried.size > 40) tried.clear();
      tried.set(key, found);
      if (selPart === part.id && !$('inspector').hidden) $('sec-options').innerHTML = optionsHtml(now, shortlist(found), i, false);
    };
    trying = window.setTimeout(next, 250);
  }
  const text = part.id === 'arm' ? `<p class="muted">${esc(barMat(spec.arm?.mat).label)}, ${br(params.longArm + params.shortArm, 2)} m. ${tr('Braço mais alto aguenta mais e pesa mais: o alcance cai.', 'A deeper arm holds more and weighs more: the range drops.')}</p>` : '';
  return `<div id="sec-options">${optionsHtml(now, shortlist(tried.get(key) ?? []), i, !tried.has(key))}</div>${text}`;
}
$('result').addEventListener('click', (e) => {
  const act = (e.target as HTMLElement).closest<HTMLElement>('[data-res]')?.dataset.res;
  if (act === 'break' || act === 'nobreak') $<HTMLSelectElement>('break').value = act === 'break' ? 'rupture' : '', run();
  if (act === 'fix') selPart = current?.breaks[0]?.check.id ?? selPart;
  if (act === 'fix' || act === 'edit') lastPart = selPart;
  if (act === 'fix' || act === 'edit') togglePanel('right', true), setMode('model');
});
const field = $<HTMLCanvasElement>('flight');
for (const ev of ['pointerdown', 'pointermove'] as const) field.addEventListener(ev, (e) => {
  if (!(e.buttons & 1) || !fresh()) return;
  if (ev === 'pointerdown') field.setPointerCapture(e.pointerId);
  const t = timeOnField(field, e.clientX);
  if (t !== undefined) timeline.pause(), timeline.seek(t);
});
$('tree').addEventListener('click', (e) => {
  const eye = (e.target as HTMLElement).closest<HTMLElement>('[data-eye]')?.dataset.eye;
  if (eye) {
    hidden.delete(eye) || hidden.add(eye);
    showParts();
    return $('tree').querySelector<HTMLElement>(`[data-eye="${CSS.escape(eye)}"]`)?.focus();
  }
  const id = (e.target as HTMLElement).closest<HTMLElement>('[data-part]')?.dataset.part;
  if (id === undefined) return;
  if (!id) $<HTMLDetailsElement>('general').open = true;
  togglePanel('right', true);
  select(id || undefined);
});

const inputOf = (el: HTMLElement): Input | undefined => cardParts.find((p) => p.id === selPart)?.rows[Number(el.dataset.i)]?.input;
// a slider being dragged: the pose follows; the shot is redone when it is let go
$('inspector').addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement, inp = inputOf(el);
  if (el.type !== 'range' || inp?.kind !== 'number') return;
  $('inspector').querySelector<HTMLInputElement>(`[data-i="${el.dataset.i}"][type=number]`)!.value = el.value;
  inp.set(+el.value);
  if (mode === 'model') preview();
});
$('inspector').addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement | HTMLSelectElement, inp = inputOf(el);
  if (!inp) return;
  if (el.value === NEW_MAT && inp.kind === 'select') { // the last line of a material list: fill the form, then use it here
    onMat = (id) => (isFree() ? editor.mutate(() => inp.set(id)) : (inp.set(id), afterEdit()));
    const now = inp.value;
    el.value = now;
    return openMaterials(now);
  }
  const apply = () => (inp.kind === 'number' ? Number.isFinite(+el.value) && el.value !== '' && inp.set(+el.value) : inp.set(el.value));
  if (isFree()) {
    editor.mutate(apply); // undoable; the editor redraws and reports back
    if (is3d() || mode !== 'model') setMode('model');
    return;
  }
  apply();
  syncForm();
  run(); // re-shoot: new geometry, new checks
});
function closeCard() {
  select(undefined);
  $('tree').querySelector<HTMLElement>('[data-part=""]')?.focus();
}
$('inspector').addEventListener('click', (e) => {
  const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
  if (act === 'close') closeCard();
  if (act === 'hide' && selPart) hidden.add(selPart), showParts();
  if (act === 'isolate') isolate();
  if (act === 'fea') analyse();
  if (act === 'dxf') saveDxf(true);
  if (act === 'copy' || act === 'mirror') copySel(act === 'mirror');
  if (act === 'delete') deleteSel();
});
$('inspector').addEventListener('keydown', (e) => e.key === 'Escape' && closeCard());

// --- parts: add, copy, mirror, delete, hide ---
const showParts = () => (renderInspector(), (is3d() || !isFree()) || editor.draw());
// a change to the parts themselves: the pose, the shot and the lists follow
function afterEdit() {
  if (mode === 'opt') setMode('model', false);
  const was = current;
  run();
  if (current === was) current = undefined, renderInspector(); // the 3D shot takes a moment: the card doesn't wait for it, and the old forces were another machine's
}
function addPart(kind: Added['kind']) {
  if (isFree()) return;
  const m = mechanismOrError();
  if (!m) return;
  const e = structuredClone(edits), host = selPart && hosts(m).includes(selPart) ? selPart : 'arm'; // on the selected bar, else on the arm
  selPart = insert(e, m, kind, host);
  edits = e;
  setMode('model', false);
  togglePanel('right', true);
  phoneTab('right');
  afterEdit();
}
function copySel(mirror: boolean) {
  if (isFree()) {
    if (selPart?.[0] !== 'b') return;
    let i = 0;
    editor.mutate(() => (i = copyBody(editor.get(), +selPart!.slice(2), mirror)));
    setMode('model');
    return select(`b:${i}`);
  }
  if (selPart) selPart = copyPart(edits, selPart, mirror) ?? selPart;
  afterEdit();
}
function deleteSel() {
  if (isFree()) return hidden.clear(), editor.remove(), void setMode('model'); // the ones after it change number
  if (!selPart || !removable(selPart)) return;
  removePart(edits, selPart);
  hidden.delete(selPart);
  selPart = undefined;
  afterEdit();
}
const isolate = () => selPart && ((hidden = new Set(cardParts.map((p) => p.id).filter((id) => id !== selPart))), showParts());

// --- parts list and the user's own materials ---
let lines: Line[] = [];
function renderBom() {
  const m = still();
  lines = m ? linesOf(m) : [];
  const el = document.activeElement as HTMLElement | null, at = el && $('bom').contains(el) ? (el.dataset.price !== undefined ? `[data-price="${CSS.escape(el.dataset.price)}"]` : `[data-per="${CSS.escape(el.dataset.per ?? '')}"]`) : '';
  $('bom').innerHTML = bomHtml(lines, prices);
  if (at) $('bom').querySelector<HTMLElement>(at)?.focus();
}
$('bom').addEventListener('change', (e) => {
  const key = (e.target as HTMLElement).dataset.price ?? (e.target as HTMLElement).dataset.per;
  if (key === undefined) return;
  const of = (a: string) => $('bom').querySelector<HTMLInputElement>(`[data-${a}="${CSS.escape(key)}"]`)!.value;
  prices = sanitizePrices({ ...prices, [key]: { v: Number(of('price')), per: of('per') } }); // an empty or zero price goes away
  saveCurrent(design());
  record();
  renderBom();
});
let onMat: ((id: string) => void) | undefined; // what the material being made is for
// --- finite elements of the selected bar, with the forces of the shot on screen ---
const openFea = mountFea();
const feaBars = () => (valid() ? [...hlKeys].filter((k) => k[0] === 'b' && barOf(current!.m, +k.slice(2), partOf(current!.m, current!.stages[0].spec)(k))) : []);
function analyse() {
  const part = cardParts.find((p) => p.id === selPart), bars = feaBars();
  if (!part || !bars.length) return;
  const { m, r, spec: sp } = current!.stages[0], end = current!.breaks[0]?.t ?? Infinity, loads = (r.loads ?? []).filter((S) => S.t <= end + 1e-9), by = breakMode() ?? 'rupture';
  // a part made of several bars: the worst of them
  openFea(part.title, () => bars.flatMap((k) => feaJob(m, loads, +k.slice(2), sp, by) ?? []).sort((a, b) => a.beam - b.beam)[0], by);
}
// --- documents: drawing sheet, cut drawings, comparison ---
const still = () => { try { return machineNow(); } catch { return undefined; } };
const linesOf = (m: Mechanism) => bom(m, specsOf(m), (key) => cardParts.find((p) => p.keys.includes(key))?.title);
const cutOf = (all = false) => { const m = still(); return m ? pieces(m, specsOf(m), linesOf(m), all ? undefined : hlKeys) : []; };
function saveDxf(one = false) {
  const list = cutOf(!one), title = one ? cardParts.find((p) => p.id === selPart)?.title : tr('peças', 'parts');
  if (list.length) download(`${design().name} - ${title}.dxf`, dxf(list), 'application/dxf');
}
const openSheet = mountSheet(() => {
  const m = mechanismOrError();
  if (!m) return undefined;
  const list = linesOf(m), r = valid() ? current!.r : undefined;
  return { m, m3: isFree() ? compile3(editor.get()) : lift(m), specs: specsOf(m), lines: list, name: design().name, kind: isFree() ? tr('Projeto do editor livre', 'Free editor design') : KINDS[kindSel.value as Kind].label, date: new Date().toLocaleDateString(bcp47),
    facts: [[tr('Alcance', 'Range'), r ? `${br(r.range, 1)} m` : '—'], [tr('Eficiência', 'Efficiency'), r && r.inputEnergy > 0 ? `${br(100 * r.efficiency, 1)} %` : '—'], [tr('Massa total', 'Total mass'), `${br(list.reduce((s, l) => s + (l.mass ?? 0), 0), 1)} kg`]] };
});
const openCompare = mountCompare(design);
const openMaterials = mountMaterials((id) => {
  tried.clear(); // the sizes table was worked out with the old values
  saveCurrent(design()); // the project carries its materials: a deleted one goes from it too
  if (id && onMat) onMat(id);
  else isFree() ? renderInspector() : run();
  onMat = undefined;
});
$('mat-dlg').addEventListener('cancel', () => (onMat = undefined));

// --- preset handles (drag points on the canvas) ---
// dim: the length a handle sets, drawn as a dimension line between two points (off: px to its side)
type Handle = { label: string; pos: Vec; apply: (p: Vec) => void; dim?: { f: keyof Params; from: Vec; to: Vec; off: number } };
const dist = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const clamp = (v: number, f: keyof Params) => Math.min(RANGES[f][1], Math.max(RANGES[f][0], +v.toFixed(2)));
let handleView: View | undefined;
let dragHandle: Handle | undefined;
const bodyLong = tr('braço longo', 'long arm'), bodyShort = tr('braço curto', 'short arm');

// The walking arm is drawn already tipped by the firing nudge, so its handles sit on the real pose and every
// handle sets a length or an angle measured from the axle (both survive the tip): no rest-pose geometry needed.
function walkingHandles(m: Mechanism): Handle[] {
  const q = initialState(m).q;
  const axle = m.joints.find((j) => j.kind === 'pin' && j.b !== 'ground');
  const finger = m.joints.find((j) => j.kind === 'foot');
  const spikes = m.joints.find((j) => j.kind === 'spike');
  if (axle?.kind !== 'pin' || finger?.kind !== 'foot' || spikes?.kind !== 'spike' || m.counterweight === undefined) return [];
  const pivot = world(q, axle.a, axle.pa);
  const tip = world(q, finger.a, finger.pa);
  const legEnd = world(q, spikes.a, spikes.pa);
  const deg = (u: Vec, w: Vec) => (Math.atan2(u[0] * w[1] - u[1] * w[0], u[0] * w[0] + u[1] * w[1]) * 180) / Math.PI;
  const rel = (p: Vec): Vec => [p[0] - pivot[0], p[1] - pivot[1]];
  return [
    { label: bodyLong, pos: tip, dim: { f: 'longArm', from: pivot, to: tip, off: 30 }, apply: (p) => (params.longArm = clamp(dist(p, pivot), 'longArm')) },
    { label: bodyShort, pos: [q[3 * m.counterweight], q[3 * m.counterweight + 1]], apply: (p) => (params.shortArm = clamp(dist(p, pivot), 'shortArm')) },
    // leg: its length, and its angle off the long arm (the tuning string's setting)
    { label: tr('perna', 'leg'), pos: legEnd, dim: { f: 'legLength', from: pivot, to: legEnd, off: 30 }, apply: (p) => ((params.legLength = clamp(dist(p, pivot), 'legLength')), (params.cockDeg = clamp(deg(rel(tip), rel(p)), 'cockDeg'))) },
    { label: tr('funda', 'sling'), pos: m.bodies[m.projectile].pos, dim: { f: 'slingLength', from: tip, to: m.bodies[m.projectile].pos, off: 30 }, apply: (p) => (params.slingLength = clamp(dist(p, tip), 'slingLength')) },
  ];
}

// the selected added part: where it hangs, and its free end
function addedHandles(m: Mechanism): Handle[] {
  const a = edits.added.find((x) => x.id === selPart);
  if (!a) return [];
  const q = initialState(m).q, near = (v: number) => +v.toFixed(3);
  const at = (host: string, set: (v: number) => void, now: number, label: string): Handle => {
    const l = hostLine(m, host), th = q[3 * l.i + 2];
    return { label, pos: world(q, l.i, [xAt(l, now), 0]), apply: (p) => set(near(atOf(l, (p[0] - q[3 * l.i]) * Math.cos(th) + (p[1] - q[3 * l.i + 1]) * Math.sin(th)))) };
  };
  const base = at(a.host, (v) => (a.at = v), a.at, tr('apoio', 'support')), out = [base];
  if (a.kind === 'bar') {
    const l = hostLine(m, a.host), dir = q[3 * l.i + 2] + (l.hi < l.lo ? Math.PI : 0), th = dir + (a.angle * Math.PI) / 180;
    out.push({ label: tr('ponta', 'end'), pos: [base.pos[0] + a.length * Math.cos(th), base.pos[1] + a.length * Math.sin(th)], apply: (p) => {
      a.length = Math.min(50, Math.max(0.02, +dist(p, base.pos).toFixed(2)));
      const deg = ((Math.atan2(p[1] - base.pos[1], p[0] - base.pos[0]) - dir) * 180) / Math.PI;
      a.angle = Math.round(((((deg + 180) % 360) + 360) % 360) - 180);
    } });
  } else if (a.kind === 'rope') {
    const x = axleX(m);
    out.push(a.to === 'ground' ? { label: tr('outra ponta', 'other end'), pos: [x + a.toAt, 0], apply: (p) => (a.toAt = +(p[0] - x).toFixed(2)) } : at(a.to, (v) => (a.toAt = v), a.toAt, tr('outra ponta', 'other end')));
  }
  return out;
}
const handles = (m: Mechanism): Handle[] => [...addedHandles(m), ...ownHandles(m)]; // the selected part's come first: they win a click

function ownHandles(m: Mechanism): Handle[] {
  if (kindSel.value === 'walking') return walkingHandles(m);
  if (kindSel.value === 'fiffer') return []; // fixed geometry (buildFiffer ignores the arm and axle params)
  const g = geometry(params, kindSel.value as Kind);
  const lift = kindSel.value === 'f2k' ? params.axleLift : 0; // the F2K's axle sits axleLift above pivotHeight
  const h: Handle[] = [
    { label: tr('eixo', 'axle'), pos: g.pivot, dim: { f: 'pivotHeight', from: [g.pivot[0] + 0.5 * g.pivot[1], 0], to: [g.pivot[0] + 0.5 * g.pivot[1], g.pivot[1] - lift], off: 34 }, apply: (p) => (params.pivotHeight = clamp(p[1] - lift, 'pivotHeight')) },
    { label: bodyLong, pos: g.tip, dim: { f: 'longArm', from: g.pivot, to: g.tip, off: 30 }, apply: (p) => (params.longArm = clamp(dist(p, g.pivot), 'longArm')) },
    { label: bodyShort, pos: g.shortTip, dim: { f: 'shortArm', from: g.shortTip, to: g.pivot, off: 30 }, apply: (p) => (params.shortArm = clamp(dist(p, g.pivot), 'shortArm')) },
    { label: tr('funda', 'sling'), pos: m.bodies[m.projectile].pos, dim: { f: 'slingLength', from: g.tip, to: m.bodies[m.projectile].pos, off: 34 }, apply: (p) => (params.slingLength = clamp(dist(p, g.tip), 'slingLength')) },
  ];
  if (['hinged', 'whipper', 'ka', 'faka'].includes(kindSel.value) && m.counterweight !== undefined)
    h.push({ label: tr('articulação', 'hinge'), pos: m.bodies[m.counterweight].pos, dim: { f: 'hingeLength', from: g.shortTip, to: m.bodies[m.counterweight].pos, off: -44 }, apply: (p) => (params.hingeLength = clamp(dist(p, g.shortTip), 'hingeLength')) });
  return h;
}

// static cocked pose (no simulation): free mode shows the editor, presets show draggable handles
function preview() {
  if (view3d && is3d()) return preview3d(view3d);
  if (isFree()) {
    machine.dataset.mode = 'edit';
    return editor.draw();
  }
  const m = mechanismOrError();
  if (!m) return;
  machine.dataset.mode = 'handles';
  if (!dragHandle) rest = restBox(m); // held still while a point is dragged
  handleView = drawMachine(machine, m, stillResult(m), 0, frame2(), hlKeys, undefined, specsOf(m), hideKeys, stressNow(0), (g, v, w) => drawRuler(g, v, w));
  const g = machine.getContext('2d')!; // same transform drawMachine just set
  g.font = `12px ${FONT}`;
  const hs = handles(m);
  drawDims(g, handleView, hs);
  for (const hd of hs) {
    const [x, y] = handleView.P(hd.pos);
    g.strokeStyle = css('--accent');
    g.lineWidth = 2;
    g.beginPath(); g.arc(x, y, 8, 0, 2 * Math.PI); g.stroke();
    if (hd.dim && dragHandle?.label !== hd.label) continue; // its dimension says what it is
    g.fillStyle = css('--muted');
    g.strokeStyle = css('--bg'); // halo: the label stays readable over the machine
    g.lineWidth = 4;
    g.lineJoin = 'round';
    g.strokeText(hd.label, x + 13, y - 9);
    g.fillText(hd.label, x + 13, y - 9);
  }
  syncTags(m);
}

// --- dimensions on the 2D drawing: click one, type the new value ---
let dims: { f: keyof Params; x: number; y: number; w: number }[] = []; // the numbers on screen (centers, px)
function drawDims(g: CanvasRenderingContext2D, v: View, hs: Handle[]) {
  dims = [];
  if (mode !== 'model') return;
  g.save();
  g.font = `600 13px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const { dim } of hs) {
    if (!dim) continue;
    const A = v.P(dim.from), B = v.P(dim.to), L = Math.hypot(B[0] - A[0], B[1] - A[1]);
    if (L < 24) continue; // no room: the value is on the part's card
    const u: Vec = [(B[0] - A[0]) / L, (B[1] - A[1]) / L], n: Vec = [-u[1] * dim.off, u[0] * dim.off];
    const a: Vec = [A[0] + n[0], A[1] + n[1]], b: Vec = [B[0] + n[0], B[1] + n[1]];
    g.strokeStyle = css('--muted');
    g.lineWidth = 1;
    g.beginPath();
    for (const [p, q] of [[A, a], [B, b]]) g.moveTo(p[0] + n[0] * 0.35, p[1] + n[1] * 0.35), g.lineTo(q[0] + n[0] * 0.15, q[1] + n[1] * 0.15);
    g.moveTo(...a); g.lineTo(...b);
    for (const p of [a, b]) g.moveTo(p[0] - 4, p[1] + 4), g.lineTo(p[0] + 4, p[1] - 4);
    g.stroke();
    const text = `${br(params[dim.f], 2)} m`, w = g.measureText(text).width + 12, x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2;
    g.fillStyle = css('--raised');
    g.strokeStyle = css('--field');
    g.beginPath(); g.roundRect(x - w / 2, y - 11, w, 22, 4); g.fill(); g.stroke();
    g.fillStyle = css('--ink');
    g.fillText(text, x, y + 1);
    dims.push({ f: dim.f, x, y, w });
  }
  g.restore();
}
const dimIn = $<HTMLInputElement>('dim-in');
function editDim(d: (typeof dims)[number]) {
  const [min, max, step] = RANGES[d.f];
  Object.assign(dimIn, { value: String(params[d.f]), min, max, step, hidden: false });
  dimIn.dataset.f = d.f;
  dimIn.setAttribute('aria-label', LABELS[d.f]);
  Object.assign(dimIn.style, { left: `${d.x - 45}px`, top: `${d.y - 16}px` });
  dimIn.focus();
  dimIn.select();
}
function closeDim(keep: boolean) {
  const f = dimIn.dataset.f as keyof Params | undefined, val = Number(dimIn.value);
  if (!f) return;
  delete dimIn.dataset.f; // hiding it blurs it, which calls this again
  dimIn.hidden = true;
  if (!keep || dimIn.value === '' || !Number.isFinite(val) || val === params[f]) return;
  params[f] = clamp(val, f);
  syncForm();
  run();
}
dimIn.addEventListener('blur', () => closeDim(true));
dimIn.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === 'Escape') && closeDim(e.key === 'Enter'));
const dimAt = (p: Vec) => (machine.dataset.mode === 'handles' ? dims.find((d) => Math.abs(p[0] - d.x) < d.w / 2 + 3 && Math.abs(p[1] - d.y) < 14) : undefined);

// zoom at the cursor and drag to pan (the free editor has its own)
let pan2: { x: number; y: number } | undefined;
const view2 = () => (machine.dataset.mode === 'play' ? playView : handleView);
function zoomAt(px: number, py: number, f: number) {
  const v = view2();
  if (!v) return;
  const b = frame2(), full = bounds(), span = (b.x1 - b.x0) * f, whole = full.x1 - full.x0;
  if (span < 0.02 * whole || span > 10 * whole) return;
  const [x, y] = v.W(px, py);
  zoom2 = { x0: x + (b.x0 - x) * f, x1: x + (b.x1 - x) * f, y0: y + (b.y0 - y) * f, y1: y + (b.y1 - y) * f };
  redraw();
}
machine.addEventListener('wheel', (e) => {
  if (!isFree()) e.preventDefault(), zoomAt(e.offsetX, e.offsetY, Math.exp(e.deltaY * 0.0015));
}, { passive: false });
const fingers = new Map<number, Vec>(); // two on the drawing: pinch
for (const t of ['pointerup', 'pointercancel']) machine.addEventListener(t, (e) => fingers.delete((e as PointerEvent).pointerId));

machine.addEventListener('pointerdown', (e) => {
  const rect = machine.getBoundingClientRect();
  const pt: Vec = [e.clientX - rect.left, e.clientY - rect.top];
  if (e.pointerType === 'touch') fingers.set(e.pointerId, pt);
  if (!isFree() && fingers.size === 2) return endDrag();
  const grab = () => ((pan2 = { x: e.clientX, y: e.clientY }), machine.setPointerCapture(e.pointerId));
  if (!isFree() && e.button === 1) return e.preventDefault(), grab();
  if (machine.dataset.mode === 'play') {
    // a click on a shot: the part where it is drawn at this instant
    if (!current || !playView) return;
    const st = stageAt(current.stages, timeline.t), { r, m } = st;
    const q = frameAt(r.frames, timeline.t - st.t0).q;
    const hit = partAt(m, q, playView.W(...pt), 8 / playView.s, frame2(), stageSpecs(st), hideKeys);
    const key = hit && presetOwner(m).get(hit);
    if (!key && !isFree()) grab(); // empty paper: drag it
    else timeline.pause();
    return select(isFree() && !fresh() ? undefined : key);
  }
  if (isFree()) return; // the editor's own listeners
  const m = mechanismOrError();
  if (!m) return;
  dragHandle = mode === 'model' ? handles(m).find((h) => dist(handleView!.P(h.pos), pt) < 14) : undefined;
  if (dragHandle) return void machine.setPointerCapture(e.pointerId);
  const d = dimAt(pt);
  if (d) return e.preventDefault(), editDim(d); // or the press would take the focus back
  const key = partAt(m, initialState(m).q, handleView!.W(...pt), 8 / handleView!.s, frame2(), specsOf(m), hideKeys);
  if (!key) grab();
  select(key && presetOwner(m).get(key));
});
machine.addEventListener('pointermove', (e) => {
  const rect = machine.getBoundingClientRect();
  if (fingers.has(e.pointerId)) {
    const p: Vec = [e.clientX - rect.left, e.clientY - rect.top], other = [...fingers].find(([id]) => id !== e.pointerId)?.[1], was = fingers.get(e.pointerId)!;
    fingers.set(e.pointerId, p);
    if (other && !isFree()) return zoomAt((p[0] + other[0]) / 2, (p[1] + other[1]) / 2, dist(was, other) / Math.max(1, dist(p, other)));
  }
  if (pan2) {
    const v = view2(), b = frame2();
    if (!v) return;
    const dx = (e.clientX - pan2.x) / v.s, dy = (e.clientY - pan2.y) / v.s;
    if (!dx && !dy) return;
    zoom2 = { x0: b.x0 - dx, x1: b.x1 - dx, y0: b.y0 + dy, y1: b.y1 + dy };
    pan2 = { x: e.clientX, y: e.clientY };
    return redraw();
  }
  if (!isFree() && !dragHandle) machine.style.cursor = dimAt([e.clientX - rect.left, e.clientY - rect.top]) ? 'text' : '';
  if (!dragHandle || !handleView) return;
  dragHandle.apply(handleView.W(e.clientX - rect.left, e.clientY - rect.top));
  syncForm();
  preview();
  const m = mechanismOrError();
  if (m) dragHandle = handles(m).find((h) => h.label === dragHandle!.label); // geometry moved: refresh the handle's anchor
});
// let go, or cut short by a second finger: either way the machine has the new measure and needs a new shot
function endDrag() {
  pan2 = undefined;
  if (dragHandle) (dragHandle = undefined), run();
}
machine.addEventListener('pointercancel', endDrag);
machine.addEventListener('pointerup', endDrag);

function syncForm() {
  form.querySelectorAll<HTMLInputElement>('input').forEach((el) => {
    const f = (el.name || el.dataset.num) as keyof Params;
    if (document.activeElement !== el) el.value = String(params[f]);
  });
}

// 3D still pose with draggable nodes: preset handles move in their plane (xy) and the sling pin across it (z);
// free-sketch points move in x, y and z
function preview3d(v: View3d) {
  machine.dataset.mode = isFree() ? 'edit' : 'handles';
  const m = mechanismOrError();
  let m3: Mechanism3 | undefined;
  try {
    m3 = m && mechanism3(m);
  } catch (e) {
    $('err').textContent = (e as Error).message;
  }
  $('tools3d').hidden = !isFree() || mode !== 'model';
  if (!isFree() && tool3 !== 'move') setTool3('move'); // building tools belong to the free editor
  if ((!m || !m3) && !isFree()) return v.setHandles(undefined);
  v.setBroken(undefined);
  v.setStress(stressNow(0), one());
  if (m && m3) v.draw(m3, still3(m3), 0, bounds(), specsOf(m));
  else v.drawSketch(editor.get(), bounds()); // still being built: show the parts as drawn
  const status = (label?: string) => ($('node3d').textContent = label ? tr('Nó: {no}. Arraste as setas (ou use as do teclado; Enter confirma).', 'Node: {no}. Drag the arrows (or use the keyboard ones; Enter confirms).', { no: label }) : tr('Clique num ponto laranja para movê-lo (teclado: N escolhe um nó).', 'Click an orange point to move it (keyboard: N picks a node).'));
  if (isFree()) {
    const sk = editor.get();
    const nodes = nodes3(sk);
    return v.setHandles(nodes.map((n) => ({ p: n.p, axes: 'xyz', label: n.label })), {
      move: (i, p) => (editor.drag(), moveNode(sk, nodes[i], p), preview()),
      end: () => editor.dropped(),
      select: status,
    });
  }
  if (!m || !m3) return;
  syncTags(m);
  const hs = handles(m);
  const sling = m3.joints[m3.sling];
  const pinWorld = sling.kind === 'rope' && (sling.a === m3.projectile ? sling.b : sling.a) !== 'ground'
    ? (() => {
        const [b, p] = sling.a === m3.projectile ? [sling.b as number, sling.pb] : [sling.a, sling.pa];
        return add(m3.bodies[b].pos, rotate(m3.bodies[b].quat, 0, p));
      })()
    : undefined;
  // the pin sits at the long arm's tip: one node there, xy = arm geometry, z = pin offset across the arm
  const pinAt = pinWorld ? hs.findIndex((h) => Math.hypot(h.pos[0] - pinWorld[0], h.pos[1] - pinWorld[1]) < 1e-6) : -1;
  const list = hs.map((h, i) => ({ p: [h.pos[0], h.pos[1], i === pinAt ? pinWorld![2] : 0] as [number, number, number], axes: i === pinAt ? 'xyz' : 'xy', label: i === pinAt ? tr('{no} + pino da funda (z)', '{no} + sling pin (z)', { no: h.label }) : h.label }));
  if (pinWorld && pinAt < 0) list.push({ p: pinWorld, axes: 'z', label: tr('pino da funda (desvio lateral)', 'sling pin (sideways drift)') });
  v.setHandles(list, {
    move: (i, p) => {
      if (i < hs.length) hs[i].apply([p[0], p[1]]), syncForm();
      if (i === pinAt || i >= hs.length) $<HTMLInputElement>('pin').value = String(Math.max(-50, Math.min(50, Math.round(p[2] * 100)))); // same limits as the field
      preview();
    },
    end: () => run(),
    select: status,
  });
}

// Simulate the design on screen. play: show the shot from the start; otherwise (Model mode) only the numbers change.
function run(play = mode !== 'model') {
  timeline.pause();
  cancel3();
  view3d?.setHandles(undefined);
  view3d?.setScatter(undefined);
  if (!play) preview();
  if (!play && isFree()) return renderInspector(); // a sketch is fired by hand: it may be half built
  const m = mechanismOrError();
  if (!m || (isFree() && !editor.validate())) {
    current = undefined; // don't leave a previous shot's numbers next to an invalid design
    clearResults();
    timeline.set(0, []);
    if (play) preview();
    renderInspector();
    return;
  }
  saveCurrent(design());
  record();
  const id = runId;
  // modelling in 3D: the planar solver answers at once, and agrees with the 3D one unless something pushes sideways
  if (!is3d() || (!play && !Object.values(env3()).some(Boolean))) return show(play, m, simulate(m, { afterRelease: 1.5, loadEvery: 2 }));
  // the 3D view checks the structure with the planar shot's joint forces and the 3D solver's rod loads (they match in the
  // plane; the 3D ones add the sideways bending from a pin offset or crosswind). Sample k of both runs is the same step.
  const loads = simulate(m, { afterRelease: 0, frameEvery: 1e9, loadEvery: 2 }).loads;
  let m3: Mechanism3;
  try {
    m3 = mechanism3(m);
  } catch (e) {
    return void fail(e);
  }
  $('node3d').textContent = tr('Simulando em 3D…', 'Simulating in 3D…');
  sim3(m3).then((r3) => {
    if (id !== runId) return; // a newer shot was asked for meanwhile
    $('node3d').textContent = '';
    show(play, m, { ...planar(r3), loads: loads?.map((S, k) => (r3.loads?.[k] ? { ...S, rods: r3.loads[k].rods } : S)) }, m3, r3);
  });
}

// One 3D shot at a time in a worker. The design changed: the shot being computed no longer belongs to it, and its worker is terminated.
let runId = 0;
let simWorker: Worker | undefined;
let simBusy = false;
function cancel3() {
  runId++;
  if (!simBusy) return;
  simWorker?.terminate();
  simWorker = undefined;
  simBusy = false;
  $('node3d').textContent = '';
}
const error3 = (e: ErrorEvent) => new Error(`${tr('Erro no solver 3D', '3D solver error')}: ${e.message}`);
function sim3(m3: Mechanism3): Promise<Result3> {
  const w = (simWorker ??= new Worker(new URL('./sim3.worker.ts', import.meta.url), { type: 'module', name: idioma }));
  simBusy = true;
  return new Promise((resolve) => {
    w.onmessage = (e: MessageEvent<Result3>) => ((simBusy = false), resolve(e.data));
    w.onerror = (e) => (cancel3(), fail(error3(e)));
    w.postMessage({ m3, opts: { afterRelease: 1.5, loadEvery: 2 } });
  });
}

// Many quick 3D shots split over a pool of workers (landing points only); the pool is dropped afterwards.
function simBatch(m3s: Mechanism3[]): Promise<Result3[]> {
  const n = Math.min(m3s.length, Math.max(1, (navigator.hardwareConcurrency || 4) - 1));
  const out: Result3[] = [], pool: Worker[] = [];
  let next = 0;
  return new Promise<Result3[]>((resolve, reject) => {
    let left = m3s.length;
    for (let k = 0; k < n; k++) {
      const w = new Worker(new URL('./sim3.worker.ts', import.meta.url), { type: 'module', name: idioma });
      pool.push(w);
      w.onerror = (e) => reject(error3(e));
      const feed = () => {
        if (next >= m3s.length) return;
        const i = next++;
        w.onmessage = (e: MessageEvent<Result3>) => ((out[i] = e.data), --left ? feed() : resolve(out));
        w.postMessage({ m3: m3s[i], opts: { afterRelease: 0, frameEvery: 1e9 } });
      };
      feed();
    }
  }).finally(() => pool.forEach((w) => w.terminate()));
}

// Dispersion: the same machine fired SHOTS times with small random changes; where it lands, and the 1σ/2σ ellipses.
const SHOTS = 40;
const JITTER = { releaseDeg: 1, gust: 1.5, pin: 0.01 }; // σ: release timing (°), wind gusts (m/s, both axes), pin play (m)
async function dispersion() {
  const m = mechanismOrError();
  if (!m || !view3d) return;
  view3d.setScatter(undefined);
  const g = gaussian(seeded(1)); // the same 40 perturbations every time: changes in the result come from the design
  const e = env3();
  let m3s: Mechanism3[];
  try {
    m3s = Array.from({ length: SHOTS }, () => {
      const m3 = apply3d(isFree() ? compile3(editor.get()) : lift(m), { ...e, windZ: e.windZ + JITTER.gust * g(), windX: JITTER.gust * g(), pinOffset: e.pinOffset + JITTER.pin * g() });
      m3.releaseAngle += (JITTER.releaseDeg * g() * Math.PI) / 180;
      return m3;
    });
  } catch (err) {
    return void ($('err').textContent = (err as Error).message);
  }
  const btn = $<HTMLButtonElement>('disp3d');
  const id = runId, wait = tr('Dispersão: {n} tiros…', 'Dispersion: {n} shots…', { n: SHOTS });
  btn.disabled = true;
  note(wait);
  let rs: Result3[];
  try {
    rs = await simBatch(m3s);
  } catch (err) {
    return void fail(err);
  } finally {
    btn.disabled = false;
    if ($('node3d').textContent === wait) note('');
  }
  if (id !== runId) return; // the design changed meanwhile
  const ok = rs.filter((r) => !r.error && r.release);
  if (ok.length < 3) return void ($('node3d').textContent = tr('Dispersão: tiros demais falharam com essas variações.', 'Dispersion: too many shots failed with these variations.'));
  const pts = ok.map((r): [number, number] => [r.range, r.lateral]);
  const s = scatterStats(pts);
  view3d.setScatter(pts, s);
  $('node3d').textContent = tr('Dispersão ({ok}/{n} tiros): alcance {r} ± {dr} m, lateral {l} ± {dl} m; elipse 2σ {a} × {b} m.', 'Dispersion ({ok}/{n} shots): range {r} ± {dr} m, sideways {l} ± {dl} m; 2σ ellipse {a} × {b} m.', { ok: ok.length, n: SHOTS, r: br(s.mean[0], 1), dr: br(s.sd[0], 1), l: br(s.mean[1], 1), dl: br(s.sd[1], 1), a: br(4 * s.axes[0], 1), b: br(4 * s.axes[1], 1) });
}

function show(play: boolean, m: Mechanism, r: Result, m3?: Mechanism3, r3?: Result3) {
  const sp = shotSpecs(), checks = checksFor(m, r, sp), by = breakMode(), pose = cockedOf(m);
  const clean = r, still = pose && assess(m, { loads: [pose.S] }, sp, by ?? 'rupture');
  let stages: Stage[] = [{ m, r, t0: 0, spec: sp, m3, r3 }], breaks: Break[] = [];
  if (by && checks?.[by].failure) {
    // what breaks goes on with the planar solver, also in the 3D view
    const whole = m3 ? { ...simulate(m, { afterRelease: 1.5, loadEvery: 2 }), loads: r.loads } : r;
    const b = simulateBreaking(m, sp, by, whole, presetOwner(m))!;
    stages = b.segs.map((s) => ({ m: s.m, r: s.r, t0: s.t0, spec: b.specs, ...(m3 ? { m3: { ...lift(s.m), aim: m3.aim }, r3: liftResult(s.r) } : {}) }));
    (breaks = b.breaks), (r = b.r);
  }
  const broke = breaks.length > 0;
  showStats(r, m, { key: JSON.stringify(design()) + is3d(), lateral: broke ? undefined : r3?.lateral, broke });
  showEnergy(r, m, !isFree() && kindSel.value !== 'fiffer' ? params.longArm / params.shortArm : undefined);
  current = { m, r, b: bounds(), specs: chartSpecs(r, m), m3, r3, sketch: isFree() ? shape(editor.get()) : undefined, checks, stages, breaks, still, film: film(stages, r), clean };
  view3d?.setBroken(undefined);
  showDataTable(current.specs);
  const land = r.release ? r.release.t + (r.flight.length - 1) * 1e-3 : 0, end = broke || !r.release ? Math.max(land, r.frames.at(-1)!.t) : land;
  const top = r.flight.reduce((k, p, i) => (p[1] > r.flight[k][1] ? i : k), 0);
  const marks: Mark[] = [...breaks.map((b, i) => ({ t: b.t, label: i && b.t - breaks[i - 1].t < 0.09 * end ? '' : tr('quebrou', 'broke'), bad: true })), // no room: the tick alone
    ...(r.release ? [{ t: r.release.t, label: breaks.some((b) => Math.abs(b.t - r.release!.t) < 0.09 * end) ? '' : tr('soltura', 'release') }, ...(top > 0 ? [{ t: r.release.t + top * 1e-3, label: tr('ponto mais alto', 'highest point') }] : []), { t: land, label: tr('queda', 'landing') }] : [])];
  timeline.set(end, marks);
  if (play) machine.dataset.mode = 'play', timeline.start(0);
  else drawDock(0);
  renderInspector();
  const names = Object.fromEntries(cardParts.map((p) => [p.id, p.title])), f = breaks[0]?.check ?? checks?.[by ?? 'rupture'].failure, tight = checks && [...byPart(checks.rupture).values()].sort((a, b) => b.u - a.u)[0];
  showWarning({ checked: !!checks, broke, fail: f && { part: titleOf(f.id), t: breaks[0]?.t ?? f.fail!.t }, tightest: tight && tight.u > 0 ? { part: titleOf(tight.id), fs: 1 / tight.u } : undefined });
  showStructure(checks, by, names, still, pose?.trigger);
  if (r.error) $('err').textContent = r.error; // last: redrawing the pose clears the line
}

// hovering a chart pauses the animation and scrubs the machine to that instant
chartEls.forEach((c, i) => {
  c.addEventListener('mousemove', (e) => {
    if (!current || mode === 'model') return;
    timeline.pause();
    timeline.seek(timeAt(c, current.specs[i], e.clientX));
  });
});

form.addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement;
  const f = (el.name || el.dataset.num) as keyof Params;
  const v = Number(el.value);
  if (el.value === '' || !Number.isFinite(v)) return;
  params[f] = v;
  syncForm();
  if (mode === 'model') preview();
});
form.addEventListener('change', () => run());

// touch screens have no hover: a tap on anything with a title shows that explanation for a few seconds
if (matchMedia('(hover: none)').matches) {
  let tipTimer = 0;
  document.addEventListener('pointerdown', (e) => {
    const text = (e.target as HTMLElement).closest<HTMLElement>('[title]')?.title;
    if (!text) return;
    const tip = $('tip');
    tip.textContent = text;
    tip.hidden = false;
    clearTimeout(tipTimer);
    tipTimer = window.setTimeout(() => (tip.hidden = true), 4000);
  });
}

// --- undo / redo over whole designs (type, values, parts, break mode); a sketch's own edits are undone first ---
const past: Design[] = [], future: Design[] = [];
let lastDesign: string | undefined;
let restoring = false;
const designKey = () => JSON.stringify({ ...design(), name: '' }); // renaming isn't a step
function record() {
  const s = designKey();
  if (s === lastDesign) return;
  if (lastDesign && !restoring) past.push(JSON.parse(lastDesign)), (future.length = 0), past.length > 100 && past.shift();
  lastDesign = s;
  syncUndo();
}
function syncUndo() {
  $<HTMLButtonElement>('undo').disabled = !past.length && !(isFree() && editor.canUndo());
  $<HTMLButtonElement>('redo').disabled = !future.length;
}
function step(from: Design[], to: Design[]) {
  const d = from.pop();
  if (!d || !lastDesign) return;
  to.push(JSON.parse(lastDesign));
  restoring = true;
  load({ ...d, name: $<HTMLInputElement>('name').value });
  restoring = false;
  syncUndo();
}
const undo = () => {
  if (isFree() && editor.undo()) return setMode('model');
  step(past, future);
};
const redo = () => step(future, past);

kindSel.addEventListener('change', () => {
  // Between two standard kinds your values carry over (compare types like for like). Into or out of a kind with its
  // own geometry (whipper, walking, MURLIN…) they would break the other machine: load the new kind's values instead.
  const prev = kindSel.dataset.prev as Kind | 'free' | undefined;
  const next = kindSel.value as Kind;
  if (!isFree() && (!prev || prev === 'free' || KINDS[prev].preset || KINDS[next].preset)) Object.assign(params, defaultsFor(next)), (spec = defaultSpec(next)), (edits = noEdits());
  edits.removed = []; // they were the other machine's
  hidden.clear();
  zoom2 = lastPart = undefined;
  selPart = mode === 'model' && !isFree() ? 'arm' : undefined;
  if (isFree() && !editor.get()) editor.set(toSketch(build('fixed', defaults), { troughMu: defaults.troughMu }));
  buildForm();
  if (isFree()) setMode('model'), renderInspector();
  else setMode(mode, false), run();
});
$('break').addEventListener('change', () => run());
$('stress').addEventListener('change', () => { syncLegend(); if (!current && stressMode()) run(); else redraw(); });
function syncLegend() {
  $('legend').hidden = !stressMode() || (one() && !stressNow(0)?.size);
  $('legend-of').textContent = one() ? tr('Esforço: {peca}', 'Load: {peca}', { peca: titleOf(selPart ?? '') }) : tr('Esforço ÷ resistência', 'Load ÷ strength');
  if (is3d()) view3d!.setStress(stressNow(timeline.t), one());
}

function toFree() {
  const m = mechanismOrError();
  if (!m) return;
  const sk = toSketch(m, { troughMu: params.troughMu });
  keepSpecs(sk, m, specsOf(m));
  hidden.clear();
  editor.set(sk);
  kindSel.value = 'free';
  buildForm();
  setMode('model');
  renderInspector();
}
function newSketch() {
  if (!confirm(tr('Começar um esboço vazio? O esboço atual se perde se não estiver salvo.', 'Start an empty sketch? The current sketch is lost unless it is saved.'))) return;
  if (!isFree()) (kindSel.value = 'free'), (selPart = undefined);
  hidden.clear();
  editor.set(emptySketch());
  buildForm();
  setMode('model');
}

// --- designs: localStorage + JSON files ---
const closeMenu = () => $('file-menu').hidePopover();
function refreshSaved() {
  $('saved').innerHTML = `<option value="">${tr('Projetos salvos…', 'Saved projects…')}</option>` + listDesigns().map((d) => `<option>${esc(d.name)}</option>`).join('');
}
function load(d: Design) {
  if (!restoring) addMats(d.mats); // undoing doesn't bring back a deleted material
  kindSel.value = d.kind;
  Object.assign(params, d.params);
  spec = d.spec ?? {};
  edits = d.edits ?? noEdits();
  prices = d.prices ?? {};
  if (!restoring) hidden.clear();
  $<HTMLSelectElement>('break').value = d.breakMode ?? '';
  lastPart = undefined;
  selPart = mode === 'model' && d.kind !== 'free' ? 'arm' : undefined;
  if (!restoring) zoom2 = undefined;
  $<HTMLInputElement>('name').value = d.name;
  if (d.kind === 'free') editor.set(d.sketch ?? emptySketch());
  buildForm();
  setMode(mode, false);
  if (isFree() && mode === 'model') (record(), preview(), renderInspector());
  else run();
}
const note = (t: string) => ($('node3d').textContent = t); // one line at the foot of the drawing
function save() {
  if (!$<HTMLInputElement>('name').value) return $('file-menu').showPopover(), $('name').focus();
  if (!saveDesign(design())) return closeMenu(), note(tr('Este navegador não deixou gravar o projeto. Use Exportar JSON para não perdê-lo.', 'This browser did not let the project be saved. Use Export JSON so as not to lose it.'));
  refreshSaved();
  note(tr('Projeto "{nome}" salvo neste navegador.', 'Project "{nome}" saved in this browser.', { nome: design().name }));
  closeMenu();
}
$('saved').addEventListener('change', (e) => {
  const d = listDesigns().find((x) => x.name === (e.target as HTMLSelectElement).value);
  if (d) load(d);
});
$('delete').addEventListener('click', () => {
  const name = $<HTMLSelectElement>('saved').value;
  if (name && confirm(tr('Apagar "{nome}"?', 'Delete "{nome}"?', { nome: name }))) (deleteDesign(name), refreshSaved());
});
$('import').addEventListener('change', async (e) => {
  const el = e.target as HTMLInputElement, file = el.files?.[0];
  if (!file) return;
  try {
    load(await importFile(file));
    closeMenu();
  } catch (err) {
    fail(err);
  }
  el.value = ''; // the same file can be chosen again
});
function csv() {
  if (!current) return;
  const { specs } = current;
  // spreadsheets in languages with a decimal comma expect ; between columns
  const [sep, n] = idioma === 'en' ? [',', (t: string) => t] : [';', (t: string) => t.replace('.', ',')];
  const cols = specs.flatMap((s) => s.series.map((x) => `${s.title} ${x.label} (${s.unit})`));
  const rows = specs[0].t.map((t, i) => [t.toFixed(4), ...specs.flatMap((s) => s.series.map((x) => x.values[i].toPrecision(6)))].map(n).join(sep));
  download(`${design().name}.csv`, '\ufeff' + [['t (s)', ...cols].join(sep), ...rows].join('\n'), 'text/csv');
}
function bomCsv() {
  const [sep, comma] = idioma === 'en' ? [',', false] : [';', true];
  const cell = (v: string | number) => (typeof v === 'number' ? (comma ? String(v).replace('.', ',') : String(v)) : `"${v.replace(/^(?=[=+\-@])/, "'").replace(/"/g, '""')}"`); // a name may not start a formula
  download(`${design().name} - ${tr('materiais', 'materials')}.csv`, '\ufeff' + bomRows(lines, prices).map((r) => r.map(cell).join(sep)).join('\n'), 'text/csv');
}
async function share() {
  const url = `${location.href.split(/[#?]/)[0]}#d=${encodeDesign(design())}`;
  try {
    await navigator.clipboard.writeText(url);
    note(url.length > 8000 ? tr('Link copiado, mas longo ({n} kB): se não abrir, use Exportar JSON.', 'Link copied, but long ({n} kB): if it does not open, use Export JSON.', { n: Math.round(url.length / 1000) }) : tr('Link copiado.', 'Link copied.'));
    closeMenu();
  } catch {
    prompt(tr('Copie o link do projeto:', "Copy the project's link:"), url); // no clipboard access (insecure page, blocked)
  }
}

// --- commands: buttons and Ctrl+K run the same list ---
const G_SHOT = tr('Disparo', 'Shot'), G_VIEW = tr('Vista', 'View'), G_MODE = tr('Modo', 'Mode'), G_FILE = tr('Projeto', 'Project'), G_EDIT = tr('Editar', 'Edit'), G_PANEL = tr('Painéis', 'Panels');
const DOCK_LABEL = { bom: tr('Lista de materiais', 'Parts list'), results: tr('Resultados', 'Results'), charts: tr('Gráficos', 'Charts'), energy: tr('Energia', 'Energy'), structure: tr('Estrutura', 'Structure') };
const commands: Command[] = [
  { id: 'run', group: G_SHOT, label: tr('Disparar', 'Fire'), run: fire },
  { id: 'play', group: G_SHOT, label: tr('Reproduzir ou pausar', 'Play or pause'), key: tr('Espaço', 'Space'), run: () => (mode !== 'model' && fresh() ? timeline.toggle() : fire()) },
  { id: 'step.back', group: G_SHOT, label: tr('Voltar 0,01 s', 'Back 0.01 s'), run: () => timeline.step(-1) },
  { id: 'step.fwd', group: G_SHOT, label: tr('Avançar 0,01 s', 'Forward 0.01 s'), run: () => timeline.step(1) },
  { id: 'dispersion', group: G_SHOT, label: tr('Dispersão de 40 tiros', 'Dispersion of 40 shots'), hint: tr('Dispersão: 40 tiros com pequenas variações de soltura, vento e pino, e onde eles caem', 'Dispersion: 40 shots with small changes in release, wind and pin, and where they land'), run: async () => { if (!is3d()) await setView(true); await dispersion(); } },
  { id: 'mode.model', group: G_MODE, label: tr('Modelar', 'Model'), hint: tr('Mudar a máquina parada: arraste os pontos ou edite as peças', 'Change the machine at rest: drag its points or edit its parts'), key: '1', run: () => setMode('model') },
  { id: 'mode.sim', group: G_MODE, label: tr('Simular', 'Simulate'), hint: tr('Ver o tiro', 'Watch the shot'), key: '2', run: () => setMode('sim') },
  { id: 'mode.opt', group: G_MODE, label: tr('Otimizar', 'Optimize'), hint: tr('Buscar as melhores medidas', 'Search for the best dimensions'), key: '3', run: () => setMode('opt') },
  { id: 'view.2d', group: G_VIEW, label: tr('Vista 2D', '2D view'), run: () => is3d() && setView(false) },
  { id: 'view.3d', group: G_VIEW, label: tr('Vista 3D', '3D view'), run: () => !is3d() && setView(true) },
  { id: 'look.side', group: G_VIEW, label: tr('Ver de lado', 'View from the side'), run: in3d((v) => v.lookFrom(0, 0, 1)) },
  { id: 'look.front', group: G_VIEW, label: tr('Ver de frente', 'View from the front'), hint: tr('Do alvo, olhando para a máquina', 'From the target, looking at the machine'), run: in3d((v) => v.lookFrom(1, 0, 0)) },
  { id: 'look.top', group: G_VIEW, label: tr('Ver de cima', 'View from above'), run: in3d((v) => v.lookFrom(0, 1, 0)) },
  { id: 'look.iso', group: G_VIEW, label: tr('Vista isométrica', 'Isometric view'), run: in3d((v) => v.lookFrom(-1, 1, 1)) },
  { id: 'proj.persp', group: G_VIEW, label: tr('Com perspectiva', 'Perspective'), hint: tr('O que está longe parece menor', 'Distant things look smaller'), run: setOrtho(false) },
  { id: 'proj.ortho', group: G_VIEW, label: tr('Sem perspectiva', 'Parallel'), hint: tr('Medidas iguais têm o mesmo tamanho na tela', 'Equal lengths look equal on screen'), run: setOrtho(true) },
  { id: 'style.real', group: G_VIEW, label: tr('Estilo realista', 'Realistic style'), hint: tr('Materiais, luz e sombra', 'Materials, light and shadow'), run: setStyle3('real') },
  { id: 'style.tech', group: G_VIEW, label: tr('Estilo técnico', 'Technical style'), hint: tr('Peças lisas com as arestas, como num desenho', 'Flat parts with their edges, as in a drawing'), run: setStyle3('tech') },
  ...([['part', tr('Tensões só na peça escolhida', 'Stresses on the chosen part only')], ['now', tr('Tensões no instante', 'Stresses at this instant')], ['max', tr('Maiores tensões do tiro', 'Highest stresses of the shot')], ['cocked', tr('Tensões com a máquina armada', 'Stresses with the machine cocked')], ['', tr('Sem mapa de tensões', 'No stress map')]] as [string, string][]).map(([v, label]): Command => ({ id: `stress.${v || 'off'}`, group: G_VIEW, label, run: () => { $<HTMLSelectElement>('stress').value = v; $('stress').dispatchEvent(new Event('change')); } })),
  { id: 'fit', group: G_VIEW, label: tr('Enquadrar a máquina', 'Fit the machine'), run: () => { if (is3d()) return view3d!.recenter(); zoom2 = undefined; if (isFree()) { editor.fit(); if (current) current.b = editor.bounds(); } redraw(); } },
  { id: 'panel.left', group: G_PANEL, label: tr('Mostrar ou esconder as peças', 'Show or hide the parts'), run: () => togglePanel('left') },
  { id: 'panel.right', group: G_PANEL, label: tr('Mostrar ou esconder as propriedades', 'Show or hide the properties'), run: () => togglePanel('right') },
  ...DOCK_TABS.map((t): Command => ({ id: `dock.${t}`, group: G_PANEL, label: DOCK_LABEL[t], run: () => openDock(t) })),
  { id: 'undo', group: G_EDIT, label: tr('Desfazer', 'Undo'), key: 'Ctrl Z', run: undo },
  { id: 'redo', group: G_EDIT, label: tr('Refazer', 'Redo'), key: 'Ctrl Shift Z', run: redo },
  { id: 'add.bar', group: G_EDIT, label: tr('Acrescentar barra', 'Add a bar'), hint: tr('Prende uma barra na peça selecionada, ou no braço', 'Fixes a bar to the selected part, or to the arm'), when: () => !isFree(), run: () => addPart('bar') },
  { id: 'add.mass', group: G_EDIT, label: tr('Acrescentar massa', 'Add a mass'), hint: tr('Prende um peso na peça selecionada, ou no braço', 'Fixes a weight to the selected part, or to the arm'), when: () => !isFree(), run: () => addPart('mass') },
  { id: 'add.rope', group: G_EDIT, label: tr('Acrescentar corda', 'Add a rope'), hint: tr('Amarra a peça selecionada, ou o braço, ao chão ou a outra peça', 'Ties the selected part, or the arm, to the ground or to another part'), when: () => !isFree(), run: () => addPart('rope') },
  { id: 'add.load', group: G_EDIT, label: tr('Aplicar uma carga', 'Apply a load'), hint: tr('Uma força constante na peça selecionada, ou no braço', 'A constant force on the selected part, or on the arm'), when: () => !isFree(), run: () => addPart('load') },
  { id: 'part.copy', group: G_EDIT, label: tr('Duplicar a peça', 'Duplicate the part'), when: () => (isFree() ? selPart?.[0] === 'b' : isAdded(selPart)), run: () => copySel(false) },
  { id: 'part.mirror', group: G_EDIT, label: tr('Espelhar a peça', 'Mirror the part'), hint: tr('Copia para o outro lado do eixo', 'Copies it to the other side of the axle'), when: () => (isFree() ? selPart?.[0] === 'b' : isAdded(selPart)), run: () => copySel(true) },
  { id: 'part.del', group: G_EDIT, label: tr('Apagar a peça', 'Delete the part'), key: 'Del', when: () => !!selPart && (isFree() || removable(selPart)), run: deleteSel },
  { id: 'part.fea', group: G_VIEW, label: tr('Analisar a peça (elementos finitos)', 'Analyse the part (finite elements)'), when: () => !!feaBars().length, run: analyse },
  { id: 'part.isolate', group: G_VIEW, label: tr('Isolar a peça', 'Isolate the part'), when: () => !!selPart, run: isolate },
  { id: 'show-all', group: G_VIEW, label: tr('Mostrar todas as peças', 'Show all parts'), hint: tr('As peças ocultas também ficam fora do modelo 3D exportado', 'Hidden parts are also left out of the exported 3D model'), when: () => !!hidden.size, run: () => (hidden.clear(), showParts()) },
  { id: 'restore', group: G_EDIT, label: tr('Devolver peças retiradas', 'Put removed parts back'), when: () => !isFree() && !!edits.removed.length, run: () => ((edits.removed = []), afterEdit()) },
  { id: 'materials', group: G_EDIT, label: tr('Meus materiais', 'My materials'), hint: tr('Cadastrar um material com as suas resistências', 'Register a material with its own strengths'), run: () => openMaterials() },
  { id: 'to-free', group: G_EDIT, label: tr('Copiar para o editor livre', 'Copy to the free editor'), hint: tr('Abre esta máquina no editor livre, onde dá para acrescentar e tirar peças', 'Opens this machine in the free editor, where parts can be added and removed'), when: () => !isFree(), run: toFree },
  { id: 'new-sketch', group: G_EDIT, label: tr('Novo esboço vazio', 'New empty sketch'), run: newSketch },
  { id: 'save', group: G_FILE, label: tr('Salvar', 'Save'), key: 'Ctrl S', run: save },
  { id: 'share', group: G_FILE, label: tr('Copiar link', 'Copy link'), run: share },
  { id: 'export', group: G_FILE, label: tr('Exportar JSON', 'Export JSON'), run: () => download(`${design().name}.trebuchet.json`, JSON.stringify(design(), null, 2)) },
  { id: 'csv', group: G_FILE, label: tr('Dados do tiro (CSV)', 'Shot data (CSV)'), run: csv },
  { id: 'sheet', group: G_FILE, label: tr('Prancha com vistas, cotas e lista (SVG, PDF)', 'Drawing sheet with views, dimensions and list (SVG, PDF)'), run: () => (closeMenu(), openSheet()) },
  { id: 'dxf', group: G_FILE, label: tr('Desenhos de corte das peças (DXF)', 'Cut drawings of the parts (DXF)'), run: () => saveDxf() },
  { id: 'compare', group: G_FILE, label: tr('Comparar dois projetos', 'Compare two designs'), run: () => (closeMenu(), openCompare()) },
  { id: 'bom.csv', group: G_FILE, label: tr('Lista de materiais (CSV)', 'Parts list (CSV)'), run: bomCsv },
  { id: 'glb', group: G_FILE, label: tr('Modelo 3D (.glb)', '3D model (.glb)'), run: () => exportModel('glb') },
  { id: 'stl', group: G_FILE, label: tr('Modelo 3D (.stl)', '3D model (.stl)'), run: () => exportModel('stl') },
  { id: 'about', group: G_FILE, label: tr('Como esta máquina funciona', 'How this machine works'), run: () => $<HTMLDialogElement>('info-dlg').showModal() },
  { id: 'palette', group: '', label: tr('Buscar comando ou medida', 'Find a command or value'), key: 'Ctrl K', run: () => palette.open() },
];
// the parts, every value on their cards, the general values and the machine types
function designCommands(): Command[] {
  const goTo = (id: string, field?: string) => () => {
    togglePanel('right', true);
    select(id || undefined);
    if (mode === 'opt' || id) setMode('model');
    const el = field ? document.querySelector<HTMLElement>(field) : null, box = el?.closest('details');
    if (box) box.open = true;
    el?.focus();
  };
  return [
    ...partsNow().flatMap((p) => [
      { id: '', group: tr('Peça', 'Part'), label: p.title, run: goTo(p.id) },
      ...p.rows.flatMap((r, i) => (r.input ? [{ id: '', group: p.title, label: r.label, run: goTo(p.id, `#inspector [data-i="${i}"]`) }] : [])),
    ]),
    ...(isFree() ? [] : [...SHOT, ...ENV].filter((f) => KINDS[kindSel.value as Kind].fields.includes(f)).map((f) => ({ id: '', group: tr('Geral', 'General'), label: LABELS[f], run: goTo('', `[data-num="${f}"]`) }))),
    ...[...kindSel.options].filter((o) => !o.selected).map((o) => ({ id: '', group: tr('Trocar de máquina', 'Switch machine'), label: o.text, run: () => ((kindSel.value = o.value), kindSel.dispatchEvent(new Event('change'))) })),
  ];
}
const palette = mountCommands(commands, designCommands);
window.addEventListener('keydown', (e) => {
  const t = e.target as HTMLElement, k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && k === 'k') return e.preventDefault(), palette.open();
  if (ctrl && k === 's') return e.preventDefault(), save();
  if (t.closest('input:not([type=range]),select,textarea,dialog')) return;
  if (ctrl && k === 'z') return e.preventDefault(), e.shiftKey ? redo() : undo();
  if (ctrl || e.altKey) return;
  if ((k === 'delete' || k === 'backspace') && !isFree() && isAdded(selPart) && t === document.body) return e.preventDefault(), deleteSel(); // the free editor has its own
  const m = { 1: 'model', 2: 'sim', 3: 'opt' }[k];
  if (m) return void commands.find((c) => c.id === `mode.${m}`)!.run();
  if (k === ' ' && !t.closest('button,a,summary')) e.preventDefault(), commands.find((c) => c.id === 'play')!.run();
});

const saved = loadCurrent();
const want = new URLSearchParams(location.search).get('kind') as Kind | null; // deep link from the article: lab.html?kind=walking
let linked: Design | undefined; // a design shared by link: #d=…
let linkErr = '';
if (location.hash.startsWith('#d=')) {
  try {
    linked = decodeDesign(location.hash.slice(3));
    // opening it replaces the browser's current design: ask first when that one is different and not among the saved ones
    const same = (d: Design) => JSON.stringify(d) === JSON.stringify(saved);
    if (saved && !same(linked) && !listDesigns().some(same) && !confirm(tr('Este link traz o projeto "{novo}". Abrir substitui o projeto atual deste navegador ("{atual}"), que não está salvo. Continuar?', 'This link brings the project "{novo}". Opening it replaces this browser\'s current project ("{atual}"), which is not saved. Continue?', { novo: linked.name, atual: saved.name }))) linked = undefined;
  } catch {
    linkErr = tr('O link do projeto está quebrado ou incompleto.', "The project's link is broken or incomplete.");
  }
  history.replaceState(null, '', location.pathname + location.search); // the fragment goes stale at the first edit
}
document.querySelector('[data-view="2d"]')!.setAttribute('aria-pressed', 'true');
document.querySelector('[data-view="3d"]')!.setAttribute('aria-pressed', 'false');
mode = new URLSearchParams(location.search).get('mode') === 'model' ? 'model' : 'sim'; // the guide opens its examples in the workshop
if (mode === 'model') selPart = 'arm';
setMode(mode, false);
if (linked) load(linked);
else if (want && want in KINDS) {
  kindSel.value = want;
  Object.assign(params, defaultsFor(want));
  spec = defaultSpec(want);
  buildForm();
  run();
} else if (saved) load(saved);
else (buildForm(), run());
if (linkErr) $('err').textContent = linkErr; // after the first run, which clears it
refreshSaved();
// the drawing and the charts follow the size of their panels
const sized = new ResizeObserver(() => redraw());
sized.observe($('stage'));
sized.observe(field);
sized.observe($('dock'));
setLayoutListener(redraw);
