// Part inspector ("BIM" card): every body, joint, spring and crew of a machine as a named part with its dimensions,
// material and checks. Parts are found by key — b:i (body), j:i (joint), s:i (spring), p:i (crew pull) — the same
// indices in the 2D mechanism and its 3D lift. Setters only mutate params / spec / sketch; the caller re-runs.
import { maiuscula, tr } from './i18n';
import { bodyName, br, HINTS, LABELS, RANGES } from './labels';
import type { Mechanism, Vec } from './physics/model';
import type { Result } from './physics/solver';
import { KINDS, type Kind, type Params } from './presets';
import { isJoint, type SBody, type SJoint, type Sketch } from './sketch';
import { BAR_MATS, barMat, DEF_BAR, hasSection, MAT_ALIAS, metals, ROPE_MATS, section, sizesFor, type PartSpec, type Shape } from './materials';
import { assess, ropeBreaking, type Assessment, type Specs } from './structure';
import { allSpecs, atOf, barSpec, hostLine, hosts, isAdded, xAt, type Added, type Edits } from './assembly';
import { axleEnds, frameMembers, gapOf, lengthOf, spreadOf } from './frame';
import { frameEst, hangerEst, squareOf, TOWER_EST, type SpecOf } from './solids';
export { BAR_MATS, type PartSpec };

// --- materials: bars, ropes and axle pins come from materials.ts (Brazilian woods, steels, aluminium) ---
const DEF_PIN = 'aco-a36';
const matKey = (k: string | undefined, def: string) => {
  const kk = MAT_ALIAS[k ?? ''] ?? k;
  return kk && Object.hasOwn(BAR_MATS, kk) ? kk : def;
};
export const CW_MATS: Record<string, { label: string; rho: number }> = {
  water: { label: tr('Água (tanque)', 'Water (tank)'), rho: 1000 },
  sand: { label: tr('Caixa de areia', 'Sand box'), rho: 1600 },
  concrete: { label: tr('Concreto', 'Concrete'), rho: 2400 },
  stone: { label: tr('Pedra', 'Stone'), rho: 2500 },
  iron: { label: tr('Ferro', 'Iron'), rho: 7800 },
  lead: { label: tr('Chumbo', 'Lead'), rho: 11300 },
};
export const PROJ_MATS: Record<string, { label: string; rho: number }> = {
  clay: { label: tr('Argila cozida', 'Fired clay'), rho: 1800 },
  stone: { label: tr('Pedra (granito)', 'Stone (granite)'), rho: 2700 },
  iron: { label: tr('Ferro fundido', 'Cast iron'), rho: 7200 },
  lead: { label: tr('Chumbo', 'Lead'), rho: 11300 },
};
export type Spec = Record<string, PartSpec>;
// a preset's specs by mechanism key, for the drawings
export function presetSpecs(m: Mechanism, spec: Spec): SpecOf {
  const own = presetOwner(m);
  return (key, role) => spec[role ?? own.get(key) ?? ''];
}
export function sketchSpecs(sk: Sketch): SpecOf {
  return (key, role) => {
    const k = mechToSketch(sk, key), x = k ? (k[0] === 'b' ? sk.bodies : sk.joints)[+k.slice(2)] : undefined;
    return role ? (x as SJoint | undefined)?.frame : x?.spec;
  };
}

type Status = 'ok' | 'warn' | 'fail';
// ok from 2 (bars, pins); ropes from 5: knots and splices take about half of the breaking load
export const statusOf = (fs: number, okAt = 2): Status => (fs >= okAt ? 'ok' : fs >= 1 ? 'warn' : 'fail');
const statusText = (s: Status, okAt: number) => ({ ok: `ok (≥ ${okAt})`, warn: `${tr('atenção', 'caution')} (1–${okAt})`, fail: tr('falha (< 1)', 'fails (< 1)') })[s];

export type Input =
  | { kind: 'number'; value: number; min?: number; max?: number; step?: number; unit?: string; set: (v: number) => void }
  | { kind: 'select'; value: string; options: [string, string][]; set: (v: string) => void }
  | { kind: 'text'; value: string; set: (v: string) => void };
export interface Row { g?: 'mat' | 'check'; sec?: PartSpec; label: string; value?: string; hint?: string; note?: string; input?: Input; status?: Status }
export interface Part { id: string; title: string; keys: string[]; rows: Row[]; note?: string }

const tag = (g: Row['g'], rows: Row[]): Row[] => rows.map((r) => ({ ...r, g })); // which group of the card they go in

// --- formatting ---
const fmt = (v: number, d = 2) => (Math.abs(v) >= 1000 ? v.toFixed(0) : +v.toPrecision(4) === Math.round(v) ? String(Math.round(v)) : br(v, d));
const kN = (n: number) => (n < 1000 ? `${fmt(n, 1)} N` : `${fmt(n / 1000, 2)} kN`);
const MPa = (s: number) => `${fmt(s / 1e6, 1)} MPa`;
const sel = (m: Record<string, { label: string }>): [string, string][] => Object.entries(m).map(([k, v]) => [k, v.label]);
const clampP = (f: keyof Params, v: number) => Math.min(RANGES[f][1], Math.max(RANGES[f][0], v));

// --- checks shared by presets and free designs ---
export function ropeCheck(force: number, d: number, su: number) {
  const breaking = (su * Math.PI * d * d) / 4;
  return { breaking, fs: breaking / force };
}
export function pinCheck(force: number, r: number, fy: number) {
  const tau = ((4 / 3) * (force / 2)) / (Math.PI * r * r);
  return { tau, fs: fy / Math.sqrt(3) / tau };
}
const fsRows = (fs: number, okAt = 2, note?: string): Row[] =>
  Number.isFinite(fs) ? [{ g: 'check', label: tr('Fator de segurança', 'Safety factor'), value: `${fmt(fs, 2)} · ${statusText(statusOf(fs, okAt), okAt)}`, status: statusOf(fs, okAt), note }] : [];

// Bar material + section rows. Without a stored section, a square one is estimated from the mass (shown as such);
// editing material or section sets the mass to ρ·b·h·L.
const SHAPES: [Shape, string][] = [['rect', tr('Retangular maciça', 'Solid rectangular')], ['round', tr('Redonda maciça (roliço, barra)', 'Solid round (log, bar)')], ['rtube', tr('Tubo retangular (metalon)', 'Rectangular tube')], ['ctube', tr('Tubo redondo', 'Round tube')]];
const same = (a: PartSpec, b: PartSpec) => (a.shape ?? 'rect') === (b.shape ?? 'rect') && (['b', 'h', 'd', 't'] as const).every((k) => Math.abs((a[k] ?? 0) - (b[k] ?? 0)) < 1e-6);

// Material + section rows of a bar. Without a stored section the card shows `est` (the arm's: a square one from the
// mass) and the first edit fixes it; editing material or section sets the mass to ρ·A·L when the bar has one.
export const NEW_MAT = '+'; // the last choice of a material list: the page opens the form
function sectionRows(spec: PartSpec, attach: () => void, o: { def: string; est: PartSpec; L?: number; mass?: number; setMass?: (m: number) => void }): Row[] {
  const key = matKey(spec.mat, o.def), mat = BAR_MATS[key];
  const estimated = !hasSection(spec);
  const eff: PartSpec = estimated ? o.est : spec;
  const shape = eff.shape ?? 'rect';
  const fix = () => {
    if (!hasSection(spec)) for (const k of ['shape', 'b', 'h', 'd', 't'] as const) if (eff[k] !== undefined) (spec as Record<string, unknown>)[k] = eff[k];
  };
  const apply = () => (attach(), o.L && o.setMass?.(BAR_MATS[matKey(spec.mat, o.def)].rho * section(spec).A * o.L)); // the material chosen now
  const hint = estimated ? (o.mass ? tr('Estimada pela massa (seção quadrada). Digite para fixar.', 'Estimated from the mass (square section). Type a value to fix it.') : tr('Ainda sem seção: esta peça não é verificada. Escolha uma bitola ou digite as medidas.', 'No section yet: this part is not checked. Pick a stock size or type the dimensions.')) : undefined;
  const dim = (k: 'b' | 'h' | 'd' | 't', label: string): Row => ({ label, hint, input: { kind: 'number', value: +((eff[k] ?? 0) * (k === 't' ? 1000 : 100)).toFixed(k === 't' ? 2 : 1), min: 0.5, step: k === 't' ? 0.1 : 0.5, unit: k === 't' ? 'mm' : 'cm', set: (v) => (fix(), (spec[k] = v / (k === 't' ? 1000 : 100)), apply()) } });
  const sizes = sizesFor(key);
  const size = sizes.find((z) => same(z.spec, eff));
  const rows: Row[] = [
    { label: tr('Material', 'Material'), hint: mat.note ? tr('Valores estimados: {quais}', 'Estimated values: {quais}', { quais: mat.note }) : undefined, input: { kind: 'select', value: key, options: [...sel(BAR_MATS), [NEW_MAT, tr('novo material…', 'new material…')]], set: (v) => (fix(), (spec.mat = v), apply()) } },
    { sec: eff, label: tr('Bitola comercial', 'Stock size'), input: { kind: 'select', value: size?.label ?? '', options: [['', tr('personalizada', 'custom')], ...sizes.map((z): [string, string] => [z.label, z.label])], set: (v) => {
      const z = sizes.find((x) => x.label === v);
      if (!z) return;
      for (const k of ['shape', 'b', 'h', 'd', 't'] as const) delete spec[k];
      Object.assign(spec, z.spec), apply();
    } } },
    { label: tr('Forma da seção', 'Section shape'), input: { kind: 'select', value: shape, options: SHAPES, set: (v) => {
      fix();
      const dep = section(eff).depth;
      spec.shape = v as Shape;
      if ((v === 'round' || v === 'ctube') && !spec.d) spec.d = dep;
      if ((v === 'rect' || v === 'rtube') && !(spec.b && spec.h)) (spec.b = dep), (spec.h = dep);
      if ((v === 'rtube' || v === 'ctube') && !spec.t) spec.t = 0.002;
      apply();
    } } },
    ...(shape === 'round' || shape === 'ctube' ? [dim('d', tr('Seção: diâmetro', 'Section: diameter'))] : [dim('b', tr('Seção: largura b', 'Section: width b')), dim('h', tr('Seção: altura h (no plano do giro)', 'Section: height h (in the swing plane)'))]),
    ...(shape === 'rtube' || shape === 'ctube' ? [dim('t', tr('Seção: espessura da parede', 'Section: wall thickness'))] : []),
  ];
  if (o.L) {
    const mm = mat.rho * section(eff).A * o.L;
    rows.push({ label: tr('Massa pela seção (ρ·A·L)', 'Mass from the section (ρ·A·L)'), value: `${fmt(mm)} kg${o.mass !== undefined && Math.abs(mm - o.mass) > 0.01 * o.mass ? ` (${tr('atual', 'current')}: ${fmt(o.mass)} kg)` : ''}` });
  }
  return tag('mat', rows);
}

// the structural checks of one part under both criteria (structure.ts), worst first
export type Checks = { rupture: Assessment; design: Assessment };
function checkRows(a: Checks | undefined, id: string): Row[] {
  if (!a) return [];
  return a.rupture.checks.filter((c) => c.id === id).sort((x, y) => y.u - x.u).map((c): Row => {
    const d = a.design.checks.find((x) => x.id === id && x.label === c.label);
    const fr = 1 / c.u, fd = d ? 1 / d.u : Infinity;
    return { g: 'check', label: c.label, value: tr('FS {r} ruptura · {d} projeto', 'SF {r} rupture · {d} design', { r: fmt(fr, 2), d: fmt(fd, 2) }), status: fr < 1 ? 'fail' : fd < 1 ? 'warn' : 'ok', note: `${tr('Ruptura', 'Rupture')}: ${c.detail}.${d ? ` ${tr('Projeto (NBR, cargas × 1,4)', 'Design (NBR, loads × 1.4)')}: ${d.detail}.` : ''}` };
  });
}

function barRows(spec: PartSpec, attach: () => void, L: number, mass: number, setMass: (m: number) => void, moment?: number, checks?: Row[]): Row[] {
  const mat = barMat(matKey(spec.mat, DEF_BAR));
  const side = Math.sqrt(mass / (mat.rho * L));
  const rows = sectionRows(spec, attach, { def: DEF_BAR, est: { shape: 'rect', b: side, h: side }, L, mass, setMass });
  if (checks?.length) return [...rows, ...checks];
  if (moment !== undefined && moment > 0) {
    const W = section(hasSection(spec) ? spec : { shape: 'rect', b: side, h: side }).W, sigma = moment / W;
    rows.push(
      { label: tr('Módulo resistente W', 'Section modulus W'), value: `${fmt(W * 1e6, 1)} cm³` },
      { label: tr('Tensão máxima σ = M/W', 'Peak stress σ = M/W'), value: MPa(sigma) },
      { label: tr('Resistência ({mat})', 'Strength ({mat})', { mat: mat.label.split(' (')[0] }), value: MPa(mat.fm) },
      ...fsRows(mat.fm / sigma, 2, hasSection(spec) ? undefined : tr('Com a seção estimada pela massa: digite b e h reais para uma verificação de verdade.', 'With the section estimated from the mass: type the real b and h for a true check.')),
    );
  }
  return rows;
}

function ropeRows(spec: PartSpec, attach: () => void, force: number | undefined, checks?: Row[]): Row[] {
  const mat = ROPE_MATS[spec.mat ?? 'nylon'] ?? ROPE_MATS.nylon;
  const d = spec.d ?? 0.012;
  const rows: Row[] = [
    { label: tr('Material da corda', 'Rope material'), input: { kind: 'select', value: spec.mat ?? 'nylon', options: sel(ROPE_MATS), set: (v) => ((spec.mat = v), attach()) } },
    { label: tr('Diâmetro', 'Diameter'), input: { kind: 'number', value: +(d * 1000).toFixed(1), min: 1, step: 1, unit: 'mm', set: (v) => ((spec.d = v / 1000), attach()) } },
    { label: tr('Carga de ruptura do catálogo (0 = estimar)', 'Catalog breaking load (0 = estimate)'), hint: tr('Do fabricante, para o diâmetro escolhido. Vazio ou 0: estimada por σᵤ·πd²/4.', 'From the maker, for the chosen diameter. Empty or 0: estimated as σᵤ·πd²/4.'),
      input: { kind: 'number', value: +((spec.F ?? 0) / 1000).toFixed(2), min: 0, step: 0.1, unit: 'kN', set: (v) => (v > 0 ? (spec.F = v * 1000) : delete spec.F, attach()) } },
  ];
  const c = ropeCheck(force ?? 0, d, mat.su);
  const brk = ropeBreaking(spec);
  rows.push({ label: spec.F ? tr('Carga de ruptura (catálogo)', 'Breaking load (catalog)') : tr('Carga de ruptura (≈ σᵤ·πd²/4)', 'Breaking load (≈ σᵤ·πd²/4)'), value: kN(spec.F ? brk : c.breaking) });
  const mats = tag('mat', rows);
  if (checks?.length) return [...mats, ...checks];
  if (force) mats.push({ label: tr('Pico de tração', 'Peak tension'), value: kN(force) }, ...fsRows(brk / force, 5));
  return mats;
}

function pinRows(spec: PartSpec, attach: () => void, r: number, force: number | undefined, checks?: Row[]): Row[] {
  const key = matKey(spec.mat, DEF_PIN), mat = BAR_MATS[key];
  const rows: Row[] = [{ g: 'mat', label: tr('Material do eixo', 'Axle material'), input: { kind: 'select', value: key, options: metals().map((k): [string, string] => [k, BAR_MATS[k].label]), set: (v) => ((spec.mat = v), attach()) } }];
  if (checks?.length) return [...rows, ...checks];
  if (force) {
    const c = pinCheck(force, r, mat.fm);
    rows.push({ label: tr('Pico de força no eixo', 'Peak force on the axle'), value: kN(force) }, { label: tr('Cisalhamento duplo τ = 4/3·(F/2)/(πr²)', 'Double shear τ = 4/3·(F/2)/(πr²)'), value: MPa(c.tau) }, { label: tr('Resistência ao cisalhamento f_y/√3', 'Shear strength f_y/√3'), value: MPa(mat.fv) }, ...fsRows(c.fs));
  }
  return rows;
}

const peak = (r: Result | undefined, j: number) => (r && r.peakForce[j] > 0 ? r.peakForce[j] : undefined);
const forceRow = (f: number | undefined): Row[] => (f ? [{ label: tr('Pico de força (até a soltura)', 'Peak force (until release)'), value: kN(f) }] : []);
const JOINT_NAME: Record<string, string> = {
  pin: tr('Pino', 'Pin'), weld: tr('Solda', 'Weld'), rope: tr('Corda', 'Rope'), slider: tr('Trilho', 'Track'), stop: tr('Apoio', 'Rest'), foot: tr('Pé com espinhos', 'Spiked foot'), spike: tr('Espetos', 'Spikes'),
  roller: tr('Rolete', 'Roller'), floor: tr('Chão', 'Ground'), cam: tr('Tambor', 'Drum'), pull: tr('Equipe', 'Crew'), spring: tr('Mola', 'Spring'), load: tr('Carga aplicada', 'Applied load'),
};

// ===================================================================================================== presets
// a: the shot's structural checks under both criteria; computed here from r.loads when not given
interface PresetCtx { kind: Kind; p: Params; spec: Spec; m: Mechanism; r?: Result; a?: Checks; edits?: Edits }
export const checksFor = (m: Mechanism, r: Result | undefined, spec: Specs): Checks | undefined =>
  r?.loads?.length ? { rupture: assess(m, r, spec, 'rupture'), design: assess(m, r, spec, 'design') } : undefined;

// which part every key of the mechanism belongs to
export function presetOwner(m: Mechanism): Map<string, string> {
  if (m.own) return m.own; // parts were added or removed: assembly.ts kept the names
  const own = new Map<string, string>();
  const arm = (m.joints[m.axle] as { a?: number }).a;
  const cw = m.counterweight;
  m.bodies.forEach((b, i) => own.set(`b:${i}`, i === arm ? 'arm' : i === m.projectile ? 'proj' : i === cw ? 'cw' : b.name === 'perna' ? 'leg' : `b:${i}`));
  m.joints.forEach((j, i) => {
    const touches = (k: number | undefined) => k !== undefined && (j.a === k || ('b' in j && j.b === k));
    const id =
      i === m.axle ? 'axle'
      : i === m.sling ? 'sling'
      : j.kind === 'pin' && touches(cw) && (j.pa[0] || j.pa[1]) ? 'hanger'
      : j.kind === 'cam' ? 'cam'
      : j.kind === 'roller' ? 'roller'
      : j.kind === 'slider' ? 'guide'
      : j.kind === 'rope' ? 'string'
      : j.kind === 'floor' ? (j.a === m.projectile ? 'proj' : j.a === cw ? 'cw' : 'floor')
      : touches(cw) ? 'cw'
      : (j.kind === 'foot' || j.kind === 'spike') ? (own.get(`b:${j.a}`) ?? `j:${i}`)
      : `j:${i}`;
    own.set(`j:${i}`, id);
    if (j.kind === 'pin' && j.b === 'ground') own.set(`f:${i}`, i === m.axle ? 'frame' : id); // the legs under it
  });
  m.springs?.forEach((_, i) => own.set(`s:${i}`, 'springs'));
  m.pulls?.forEach((_, i) => own.set(`p:${i}`, 'crew'));
  return own;
}

export function presetParts(c: PresetCtx): Part[] {
  const { kind, p, spec, m, r } = c;
  const a = c.a ?? checksFor(m, r, allSpecs(spec, c.edits));
  const fields = KINDS[kind].fields;
  const own = presetOwner(m);
  const keysOf = (id: string) => [...own].filter(([, v]) => v === id).map(([k]) => k);
  const param = (f: keyof Params): Row[] => {
    if (!fields.includes(f)) return [];
    const [min, max, step] = RANGES[f];
    return [{ label: LABELS[f], hint: HINTS[f], input: { kind: 'number', value: p[f], min, max, step, set: (v) => (p[f] = clampP(f, v)) } }];
  };
  const specOf = (id: string): [PartSpec, () => void] => {
    const s = spec[id] ?? {};
    return [s, () => (spec[id] = s)];
  };
  const shape = (i: number | undefined) => (i === undefined ? undefined : m.bodies[i].shape);
  const parts: Part[] = [];
  const add = (id: string, title: string, rows: Row[], note?: string) => keysOf(id).length && parts.push({ id, title, keys: keysOf(id), rows, note });

  const arm = (m.joints[m.axle] as { a: number }).a;
  const L = m.bodies[arm].shape.kind === 'rod' ? m.bodies[arm].shape.length : 0;
  const setArmMass = (v: number) => (p.armMass = clampP('armMass', +v.toFixed(3)));
  const lengthRow = (f: 'longArm' | 'shortArm') => param(f).map((row) => {
    const set = (row.input as Extract<Input, { kind: 'number' }>).set;
    return { ...row, input: { ...(row.input as Extract<Input, { kind: 'number' }>), set: (v: number) => {
      set(v);
      const s = spec.arm; // an explicit section keeps its mass per meter: a longer arm weighs more
      if (hasSection(s)) setArmMass(BAR_MATS[matKey(s!.mat, DEF_BAR)].rho * section(s!).A * (p.longArm + p.shortArm));
    } } };
  });
  add('arm', tr('Braço', 'Arm'), [
    { label: tr('Comprimento total', 'Total length'), value: `${fmt(L)} m` },
    ...lengthRow('longArm'), ...lengthRow('shortArm'), ...param('armMass'),
    ...(kind === 'whipper' || kind === 'ka' || kind === 'faka' ? param('cockDeg') : []),
    { label: tr('Momento de inércia (centro)', 'Moment of inertia (center)'), value: `${fmt((m.bodies[arm].mass * L * L) / 12)} kg·m²` },
    ...(r?.peakBending ? [{ label: tr('Pico de flexão', 'Peak bending'), value: `${kN(r.peakBending.moment).replace('N', 'N·m')} ${r.peakBending.fromAxle < 0.02 ? tr('no eixo', 'at the axle') : tr('a {d} m do eixo', '{d} m from the axle', { d: fmt(r.peakBending.fromAxle) })}` }] : []),
    ...barRows(...specOf('arm'), L, m.bodies[arm].mass, setArmMass, r?.peakBending?.moment, checkRows(a, 'arm')),
  ], r?.peakBending ? undefined : tr('Dispare para ver a verificação de flexão.', 'Fire to see the bending check.'));

  const ax = m.joints[m.axle];
  const axleTitle = ax.kind === 'pin' ? (ax.b === 'ground' ? tr('Eixo', 'Axle') : tr('Eixo (braço–perna)', 'Axle (arm–leg)')) : ax.kind === 'slider' ? tr('Eixo sobre trilho (rodas)', 'Axle on track (wheels)') : tr('Rodas do eixo e trilho de pouso', 'Axle wheels and landing track');
  add('axle', axleTitle, [
    ...param('pivotHeight'), ...param('axleLift'), ...param('axleRadius'),
    ...(ax.kind === 'pin' ? pinRows(...specOf('axle'), p.axleRadius, peak(r, m.axle), checkRows(a, 'axle')) : [...forceRow(peak(r, m.axle)), ...checkRows(a, 'axle')]),
  ]);
  if (ax.kind === 'pin' && ax.b === 'ground') add('frame', tr('Pórtico', 'Frame'), frameRows(...specOf('frame'), ax.pb[1], checkRows(a, 'frame')),
    tr('O pórtico fica parado: mudar a abertura não muda o alcance, só os esforços e a lista de materiais.', 'The frame stands still: changing its spread does not change the range, only the loads and the parts list.'));

  const cw = m.counterweight;
  const cs = shape(cw);
  if (cw !== undefined && cs?.kind === 'disk') {
    const matKey = Object.keys(CW_MATS).find((k) => CW_MATS[k].rho === p.cwDensity);
    add('cw', tr('Contrapeso', 'Counterweight'), [
      ...param('cwMass'),
      ...(fields.includes('cwDensity') ? [{ label: tr('Material', 'Material'), input: { kind: 'select' as const, value: matKey ?? '', options: [...sel(CW_MATS), ...(matKey ? [] : [['', `${tr('outro', 'other')} (${fmt(p.cwDensity)} kg/m³)`] as [string, string]])], set: (v: string) => v && (p.cwDensity = CW_MATS[v].rho) } }] : []),
      ...param('cwDensity'),
      { label: tr('Raio (esfera equivalente)', 'Radius (equivalent sphere)'), value: `${fmt(cs.radius * 100, 1)} cm` },
      { label: tr('Volume', 'Volume'), value: `${fmt((4 / 3) * Math.PI * cs.radius ** 3, 3)} m³` },
    ]);
  }
  const hangI = m.joints.findIndex((_, i) => own.get(`j:${i}`) === 'hanger');
  add('hanger', tr('Haste do contrapeso', 'Counterweight hanger'), [...param('hingeLength'), ...forceRow(peak(r, hangI)),
    ...sectionRows(...specOf('hanger'), { def: 'aco-1020', est: hangerEst(p.hingeLength) }), ...checkRows(a, 'hanger')]);

  const ps = shape(m.projectile);
  const V = ps?.kind === 'disk' ? (4 / 3) * Math.PI * ps.radius ** 3 : 0;
  const pm = Object.keys(PROJ_MATS).find((k) => Math.abs(PROJ_MATS[k].rho * V - p.projMass) < 0.03 * p.projMass);
  add('proj', tr('Projétil', 'Projectile'), [
    ...param('projMass'), ...param('projRadius'),
    { label: tr('Material (ajusta a massa ao raio)', 'Material (fits the mass to the radius)'), input: { kind: 'select', value: pm ?? '', options: [...sel(PROJ_MATS), ...(pm ? [] : [['', tr('outro', 'other')] as [string, string]])], set: (v) => v && (p.projMass = clampP('projMass', +(PROJ_MATS[v].rho * V).toFixed(3))) } },
    { label: tr('Densidade aparente (m/V)', 'Apparent density (m/V)'), value: `${fmt(p.projMass / V)} kg/m³` },
  ]);

  add('sling', tr('Funda', 'Sling'), [...param('slingLength'), ...param('slingMass'), ...ropeRows(...specOf('sling'), peak(r, m.sling), checkRows(a, 'sling'))]);
  const legI = m.bodies.findIndex((b) => b.name === 'perna');
  if (legI >= 0) {
    const legL = shape(legI)?.kind === 'rod' ? (shape(legI) as { length: number }).length : 0;
    add('leg', tr('Perna', 'Leg'), [...param('legLength'), ...param('legMass'), ...barRows(...specOf('leg'), legL, m.bodies[legI].mass, (v) => (p.legMass = clampP('legMass', +v.toFixed(3))), undefined, checkRows(a, 'leg'))]);
  }
  const strI = m.joints.findIndex((_, i) => own.get(`j:${i}`) === 'string');
  add('string', kind === 'walking' ? tr('Corda de ajuste da perna', 'Leg tuning string') : tr('Corda', 'Rope'), [...(kind === 'walking' ? param('cockDeg') : []), ...ropeRows(...specOf('string'), peak(r, strI), checkRows(a, 'string'))]);
  const camI = m.joints.findIndex((j) => j.kind === 'cam');
  add('cam', tr('Tambor e corda do contrapeso', 'Drum and counterweight rope'), [...param('camStart'), ...param('camEnd'), ...param('pulleyHeight'), ...ropeRows(...specOf('cam'), peak(r, camI), checkRows(a, 'cam')),
    ...(m.joints[camI] && (m.joints[camI] as { over?: Vec }).over ? [...sectionRows(...specOf('tower'), { def: DEF_BAR, est: TOWER_EST }), ...checkRows(a, 'tower')] : [])]);
  const rolI = m.joints.findIndex((j) => j.kind === 'roller');
  add('roller', tr('Rolete', 'Roller'), [...param('rollerOffset'), ...forceRow(peak(r, rolI))]);
  const guI = m.joints.findIndex((_, i) => own.get(`j:${i}`) === 'guide');
  add('guide', tr('Guia vertical do contrapeso', 'Counterweight vertical guide'), forceRow(peak(r, guI)));
  add('floor', tr('Chão de pouso', 'Landing ground'), [{ label: tr('O quê', 'What it is'), value: tr('Uma peça que pousa e não atravessa', 'A part that lands and does not pass through') }]);
  if (m.springs?.length) {
    const sp = m.springs[0];
    const L0 = Math.hypot(...([0, 1].map((k) => m.bodies[sp.body].pos[k] + rotLocal(m.bodies[sp.body].angle, sp.local)[k] - sp.anchor[k]) as [number, number]));
    add('springs', tr('Molas', 'Springs'), [...param('springK'), ...param('springRest'), { label: tr('Comprimento armado', 'Cocked length'), value: `${fmt(L0)} m` }, { label: tr('Energia armazenada ½k(L − L₀)²', 'Stored energy ½k(L − L₀)²'), value: `${fmt((0.5 * p.springK * Math.max(0, L0 - p.springRest) ** 2) / 1000)} kJ` }]);
  }
  add('crew', tr('Equipe de tração', 'Pulling crew'), [...param('crewForce'), ...param('pullStroke'), { label: tr('Pessoas (≈ 200 N cada)', 'People (≈ 200 N each)'), value: fmt(p.crewForce / 200, 0) }, { label: tr('Trabalho F·s', 'Work F·s'), value: `${fmt((p.crewForce * p.pullStroke) / 1000)} kJ` }]);

  for (const x of c.edits?.added ?? []) add(x.id, maiuscula(bodyName(x.name)), addedRows(x, m, checkRows(a, x.id)));

  // anything left (so every piece on screen opens a card)
  for (const [key, id] of own) {
    if (parts.some((pt) => pt.id === id)) continue;
    const [t, i] = [key[0], +key.slice(2)];
    const title = t === 'b' ? bodyName(m.bodies[i].name) : JOINT_NAME[m.joints[i]?.kind] ?? tr('Ligação', 'Joint');
    const b = t === 'b' ? m.bodies[i] : undefined, checks = checkRows(a, id);
    // its mass comes from the machine's recipe: the section only changes the checks and the drawing
    parts.push({ id, title: t === 'b' ? maiuscula(title) : title, keys: keysOf(id), rows: !b ? [...forceRow(peak(r, i)), ...checks] : [{ label: tr('Massa', 'Mass'), value: `${fmt(b.mass)} kg` },
      ...(b.shape.kind === 'rod' ? sectionRows(...specOf(id), { def: DEF_BAR, est: squareOf(b.mass, barMat(spec[id]?.mat).rho, b.shape.length), L: b.shape.length, mass: b.mass }) : []), ...checks] });
  }
  return parts;
}
// the frame's card: its spread, the members it may do without, their section
function frameRows(spec: PartSpec, attach: () => void, h: number, checks: Row[]): Row[] {
  const share = (k: 'spread' | 'gap', label: string, twice: number, now: number): Row => ({ label, input: { kind: 'number', value: +(now * twice * h).toFixed(3), min: +(0.1 * twice * h).toFixed(2), max: +(1.5 * twice * h).toFixed(2), step: 0.01, unit: 'm',
    set: (v) => ((spec[k] = Math.min(1.5, Math.max(0.1, v / (twice * h)))), attach()) } });
  const has = (k: 'tie' | 'brace' | 'base', label: string): Row => ({ label, input: { kind: 'select', value: spec.off?.includes(k) ? '' : '1', options: [['1', tr('com', 'with')], ['', tr('sem', 'without')]],
    set: (v) => ((spec.off = [...(spec.off ?? []).filter((x) => x !== k), ...(v ? [] : [k])]), attach()) } });
  const all = frameMembers(axleEnds(0, h, spec), spec), eff = hasSection(spec) ? spec : frameEst(h), L = all.reduce((s, x) => s + lengthOf(x), 0);
  return [
    share('spread', tr('Abertura dos pés', 'Spread of the feet'), 2, spreadOf(spec)), share('gap', tr('Vão entre os cavaletes', 'Gap between the A-frames'), 1, gapOf(spec)),
    has('tie', tr('Travessas', 'Tie beams')), has('brace', tr('Contraventos', 'Side braces')), has('base', tr('Base', 'Base')),
    { label: tr('Pernas', 'Legs'), value: `4 × ${fmt(h * Math.hypot(1, spreadOf(spec)))} m` },
    { label: tr('Total', 'Total'), value: tr('{n} barras, {L} m, {kg} kg', '{n} bars, {L} m, {kg} kg', { n: all.length, L: fmt(L), kg: fmt(L * section(eff).A * barMat(spec.mat).rho) }) },
    ...sectionRows(spec, attach, { def: DEF_BAR, est: frameEst(h) }), ...checks,
  ];
}

const loadRows = (x: { force: number; angle: number }): Row[] => [
  { label: tr('Força', 'Force'), input: { kind: 'number', value: +x.force.toFixed(1), min: 0, step: 10, unit: 'N', set: (v) => (x.force = Math.min(1e7, Math.max(0, v))) } },
  { label: tr('Direção (0° = para a frente, −90° = para baixo)', 'Direction (0° = forward, −90° = down)'), input: { kind: 'number', value: +x.angle.toFixed(1), min: -180, max: 180, step: 5, unit: '°', set: (v) => (x.angle = Math.min(180, Math.max(-180, v))) } },
];

// the card of a part the user added: where it hangs, its size, its material
function addedRows(x: Added, m: Mechanism, checks: Row[]): Row[] {
  const own = presetOwner(m), line = hostLine(m, x.host), names = new Map(m.bodies.map((b, i) => [own.get(`b:${i}`)!, bodyName(b.name)]));
  const later = new Set([x.id]); // not onto itself or what hangs from it (those come later in the list)
  for (const k of own.values()) if (isAdded(k) && +k.slice(1) > +x.id.slice(1)) later.add(k);
  const on: [string, string][] = hosts(m).filter((h) => !later.has(h)).map((h) => [h, names.get(h) ?? h]);
  const num = (label: string, value: number, set: (v: number) => void, o: { min?: number; max?: number; step?: number; unit?: string; hint?: string }): Row => ({ label, hint: o.hint, input: { kind: 'number', value, step: 0.01, ...o, set } });
  const along = (l: typeof line, host: string, at: number, set: (v: number) => void): Row => {
    const s = Math.sign(l.hi - l.lo), at2 = (v: number) => s * (v - l.x0);
    return num(host === 'arm' ? tr('Distância do eixo (negativa = braço curto)', 'Distance from the axle (negative = short arm)') : tr('Distância do meio da barra', "Distance from the bar's middle"), +at2(xAt(l, at)).toFixed(3), (v) => set(atOf(l, l.x0 + s * v)), { min: +at2(l.lo).toFixed(3), max: +at2(l.hi).toFixed(3), unit: 'm', hint: tr('Guardada como fração do comprimento: se a barra crescer, a peça acompanha.', 'Kept as a share of the length: if the bar grows, the part follows.') });
  };
  const spec = x.spec, keep = () => {};
  const rows: Row[] = [
    { label: tr('Nome', 'Name'), input: { kind: 'text', value: bodyName(x.name), set: (v) => v.trim() && (x.name = v.trim().slice(0, 40)) } },
    { label: tr('Presa em', 'Fixed to'), input: { kind: 'select', value: x.host, options: on, set: (v) => (x.host = v) } },
    along(line, x.host, x.at, (v) => (x.at = v)),
  ];
  if (x.kind === 'load') return [...rows, ...loadRows(x), { label: tr('O quê', 'What it is'), value: tr('Uma força constante, sempre na mesma direção', 'A constant force, always in the same direction') }];
  if (x.kind === 'bar') {
    const s = barSpec(x);
    rows.push(num(tr('Comprimento', 'Length'), x.length, (v) => (x.length = Math.min(50, Math.max(0.02, v))), { min: 0.02, max: +Math.max(2 * x.length, Math.abs(line.hi - line.lo)).toPrecision(3), unit: 'm' }),
      num(tr('Ângulo com a barra', 'Angle to the bar'), x.angle, (v) => (x.angle = Math.min(180, Math.max(-180, v))), { min: -180, max: 180, step: 1, unit: '°' }),
      { label: tr('Ligação', 'Joint'), input: { kind: 'select', value: x.join, options: [['weld', tr('fixa (parafusada ou soldada)', 'fixed (bolted or welded)')], ['pin', tr('articulada (gira livre)', 'hinged (turns freely)')]], set: (v) => (x.join = v as 'weld' | 'pin') } },
      ...sectionRows(spec, keep, { def: DEF_BAR, est: s, L: x.length }));
  } else if (x.kind === 'mass') {
    const mk = Object.keys(CW_MATS).find((k) => CW_MATS[k].rho === x.rho);
    rows.push(num(tr('Massa', 'Mass'), x.mass, (v) => v > 0 && (x.mass = Math.min(1e5, v)), { unit: 'kg', step: 1 }),
      { label: tr('Material', 'Material'), input: { kind: 'select', value: mk ?? '', options: [...sel(CW_MATS), ...(mk ? [] : [['', `${fmt(x.rho)} kg/m³`] as [string, string]])], set: (v) => v && (x.rho = CW_MATS[v].rho) } },
      num(tr('Haste (0 = presa direto)', 'Hanger (0 = fixed directly)'), x.drop, (v) => (x.drop = Math.min(20, Math.max(0, v))), { unit: 'm', min: 0, hint: tr('Com haste, a massa fica pendurada e balança.', 'With a hanger, the mass hangs and swings.') }));
  } else {
    rows.push({ label: tr('Outra ponta', 'Other end'), input: { kind: 'select', value: x.to, options: [['ground', tr('chão', 'ground')], ...on.filter(([h]) => h !== x.host)], set: (v) => ((x.to = v), (x.toAt = 0)) } },
      x.to === 'ground' ? num(tr('Ponto no chão, à frente do eixo', 'Point on the ground, ahead of the axle'), x.toAt, (v) => (x.toAt = v), { unit: 'm', hint: tr('Negativo = atrás do eixo.', 'Negative = behind the axle.') }) : along(hostLine(m, x.to), x.to, x.toAt, (v) => (x.toAt = v)),
      num(tr('Folga', 'Slack'), x.slack, (v) => (x.slack = Math.min(50, Math.max(0, v))), { min: 0, unit: 'm', hint: tr('Quanto a corda sobra com a máquina armada.', 'How much longer the rope is than the cocked distance.') }),
      ...ropeRows(spec, keep, undefined));
  }
  return [...rows, ...checks];
}
const rotLocal = (a: number, v: Vec): Vec => [Math.cos(a) * v[0] - Math.sin(a) * v[1], Math.sin(a) * v[0] + Math.cos(a) * v[1]];

// ===================================================================================================== free designs
// Sketch joint i → mechanism key (compile() drops crew pulls and springs out of the joint list, in order)
export function sketchToMech(sk: Sketch, i: number): string {
  const j = sk.joints[i];
  const before = sk.joints.slice(0, i);
  if (j.kind === 'pull') return `p:${before.filter((x) => x.kind === 'pull').length}`;
  if (j.kind === 'spring') return `s:${before.filter((x) => x.kind === 'spring').length}`;
  if (j.kind === 'load') return `l:${before.filter((x) => x.kind === 'load').length}`;
  return `j:${before.filter(isJoint).length}`;
}
export function mechToSketch(sk: Sketch, key: string): string | undefined {
  if (key[0] === 'f') key = `j${key.slice(1)}`; // the legs under a ground pin are the pin's
  if (key.startsWith('b:')) return +key.slice(2) < sk.bodies.length ? key : undefined;
  const i = sk.joints.findIndex((_, k) => sketchToMech(sk, k) === key);
  return i < 0 ? undefined : `j:${i}`; // the projectile's regenerated trough has no sketch joint
}

// A machine copied to the free editor keeps the materials and sections of its parts. toSketch() keeps the order of bodies and
// joints, leaves the projectile's trough out and draws the hanger of a hinged mass as a bar of its own.
export function keepSpecs(sk: Sketch, m: Mechanism, at: SpecOf) {
  const n = m.bodies.length, put = (o: { spec?: PartSpec }, s: PartSpec | undefined) => s && (o.spec = { ...o.spec, ...s });
  m.bodies.forEach((_, i) => sk.bodies[i].kind === 'rod' && put(sk.bodies[i], at(`b:${i}`)));
  let k = 0;
  m.joints.forEach((j, i) => {
    if (j.kind === 'floor' && j.a === m.projectile) return;
    const to = sk.joints[k++], key = `j:${i}`, hanger = [to.a, 'b' in to ? to.b : undefined].find((b) => typeof b === 'number' && b >= n) as number | undefined;
    if (['pin', 'weld', 'rope', 'cam'].includes(j.kind)) put(hanger === undefined ? to : sk.bodies[hanger], at(key));
    const frame = j.kind === 'cam' ? at(key, 'tower') : j.kind === 'pin' && j.b === 'ground' ? at(key, 'frame') : undefined;
    if (frame) to.frame = { ...frame };
  });
}

// which sketch part every key of its mechanism belongs to (compile() puts it in Mechanism.own)
export function sketchOwner(sk: Sketch, m: Mechanism): Map<string, string> {
  const own = new Map(m.bodies.map((_, i) => [`b:${i}`, `b:${i}`]));
  sk.joints.forEach((j, i) => {
    const k = sketchToMech(sk, i);
    own.set(k, `j:${i}`);
    if (j.kind === 'pin' && j.b === 'ground') own.set(`f${k.slice(1)}`, `j:${i}`);
  });
  own.set(`j:${m.joints.length - 1}`, `b:${m.projectile}`); // the trough compile() adds under it
  return own;
}

interface FreeCtx { sk: Sketch; m?: Mechanism; r?: Result; a?: Checks }
const len = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// the card of one sketch part (key b:i or j:i of the sketch)
function sketchPart(c: FreeCtx, key: string): Part | undefined {
  const { sk, m, r } = c;
  const i = +key.slice(2), checks = checkRows(c.a, key);
  const num = (label: string, value: number, set: (v: number) => void, o: { min?: number; step?: number; unit?: string; hint?: string } = {}): Row =>
    ({ label, hint: o.hint, input: { kind: 'number', value: +value.toPrecision(6), min: o.min, step: o.step ?? 0.01, unit: o.unit, set } });
  const pos = (v: number) => Number.isFinite(v) && v > 0;
  if (key.startsWith('b:')) {
    const b: SBody | undefined = sk.bodies[i];
    if (!b) return undefined;
    const rows: Row[] = [{ label: tr('Nome', 'Name'), input: { kind: 'text', value: bodyName(b.name), set: (v) => (b.name = v.slice(0, 40)) } }, num(tr('Massa', 'Mass'), b.mass, (v) => pos(v) && (b.mass = v), { unit: 'kg' })];
    const spec = b.spec ?? {};
    const attach = () => (b.spec = spec);
    if (b.kind === 'rod') {
      const L = len(b.a, b.b);
      const arm = m && (m.joints[m.axle] as { a?: number } | undefined)?.a === i;
      rows.push({ label: tr('Comprimento', 'Length'), value: `${fmt(L)} m` }, ...barRows(spec, attach, L, b.mass, (v) => (b.mass = +v.toFixed(3)), arm ? r?.peakBending?.moment : undefined, checks));
    } else {
      const V = (4 / 3) * Math.PI * b.r ** 3;
      const mats = b.role === 'counterweight' ? CW_MATS : PROJ_MATS;
      const mk = Object.keys(mats).find((k) => Math.abs(mats[k].rho * V - b.mass) < 0.03 * b.mass);
      rows.push(
        num(tr('Raio', 'Radius'), b.r, (v) => pos(v) && (b.r = v), { unit: 'm' }),
        { label: tr('Papel', 'Role'), input: { kind: 'select', value: b.role ?? '', options: [['', tr('nenhum', 'none')], ['projectile', tr('projétil', 'projectile')], ['counterweight', tr('contrapeso', 'counterweight')]], set: (v) => {
          if (v === 'projectile') sk.bodies.forEach((x) => x.kind === 'disk' && x.role === 'projectile' && delete x.role);
          if (v) b.role = v as 'projectile' | 'counterweight'; else delete b.role;
        } } },
        { label: tr('Material (ajusta a massa ao raio)', 'Material (fits the mass to the radius)'), input: { kind: 'select', value: mk ?? '', options: [...sel(mats), ...(mk ? [] : [['', tr('outro', 'other')] as [string, string]])], set: (v) => v && (b.mass = +(mats[v].rho * V).toFixed(3)) } },
        { label: tr('Densidade aparente (m/V)', 'Apparent density (m/V)'), value: `${fmt(b.mass / V)} kg/m³` },
      );
    }
    return { id: key, title: bodyName(b.name), keys: [key], rows };
  }
  const j: SJoint | undefined = sk.joints[i];
  if (!j) return undefined;
  const mk = sketchToMech(sk, i);
  const force = mk.startsWith('j:') ? peak(r, +mk.slice(2)) : undefined;
  const spec = j.spec ?? {};
  const attach = () => (j.spec = spec);
  const rows: Row[] = [];
  const tilt = (k: 'pitch' | 'yaw', label: string) => num(label, (j as { pitch?: number; yaw?: number })[k] ?? 0, (v) => {
    if (j.kind !== 'pin' || !Number.isFinite(v)) return;
    if (v) j[k] = Math.max(-45, Math.min(45, v));
    else delete j[k];
  }, { unit: '°', step: 1, hint: tr('Só vale na Vista 3D: inclinação ergue um lado do eixo; guinada o gira em planta (máximo ±45°).', 'Only matters in the 3D view: pitch raises one side of the axle; yaw turns it in plan (at most ±45°).') });
  if (j.kind === 'pin') {
    rows.push(num(tr('Atrito μ', 'Friction μ'), j.mu ?? 0, (v) => v >= 0 && (j.mu = v)), num(tr('Raio do eixo', 'Axle radius'), j.radius ?? 0.05, (v) => pos(v) && (j.radius = v), { unit: 'm', step: 0.001 }),
      tilt('pitch', tr('Eixo: inclinação (3D)', 'Axle: pitch (3D)')), tilt('yaw', tr('Eixo: guinada (3D)', 'Axle: yaw (3D)')));
    rows.push(...(j.b !== 'ground' && !j.radius ? forceRow(force) : pinRows(spec, attach, j.radius ?? 0.05, force, checks.filter((x) => !x.label.startsWith(tr('Pórtico', 'Frame'))))));
    if (j.b === 'ground' && j.at[1] > 0.02) {
      const f = j.frame ?? {};
      rows.push(...frameRows(f, () => (j.frame = f), j.at[1], checks.filter((x) => x.label.startsWith(tr('Pórtico', 'Frame')))));
    }
  } else if (j.kind === 'rope') rows.push({ label: tr('Comprimento', 'Length'), value: `${fmt(len(j.pa, j.pb))} m` }, ...ropeRows(spec, attach, force, checks));
  else if (j.kind === 'pull') rows.push(num(tr('Força da equipe', 'Crew force'), j.force, (v) => pos(v) && (j.force = v), { unit: 'N', step: 100 }), num(tr('Curso do puxão', 'Pull stroke'), j.stroke, (v) => pos(v) && (j.stroke = v), { unit: 'm' }), { label: tr('Trabalho F·s', 'Work F·s'), value: `${fmt((j.force * j.stroke) / 1000)} kJ` });
  else if (j.kind === 'load') rows.push(...loadRows(j));
  else if (j.kind === 'floor') rows.push(num(tr('Altura do chão', 'Ground height'), j.y, (v) => Number.isFinite(v) && (j.y = v), { unit: 'm' }), num(tr('Atrito ao pousar (μ; rodas: Crr)', 'Landing friction (μ; wheels: Crr)'), j.mu ?? 0, (v) => v >= 0 && (j.mu = Math.min(1, v) || undefined)), ...forceRow(force));
  else if (j.kind === 'slider' || j.kind === 'roller') rows.push(num(tr('Resistência ao rolamento (Crr)', 'Rolling resistance (Crr)'), j.mu ?? 0, (v) => v >= 0 && (j.mu = Math.min(1, v) || undefined), { step: 0.001, hint: tr('Força contra o rolamento = Crr × carga. Rodas duras em trilho ≈ 0,001–0,005; madeira ou skate ≈ 0,005–0,02.', 'Force against rolling = Crr × load. Hard wheels on a track ≈ 0.001–0.005; wood or skate wheels ≈ 0.005–0.02.') }), ...forceRow(force));
  else if (j.kind === 'spring') {
    const Ls = len(j.at, j.anchor);
    rows.push(num(tr('Rigidez k', 'Stiffness k'), j.k, (v) => pos(v) && (j.k = v), { unit: 'N/m', step: 100 }), num(tr('Comprimento livre', 'Free length'), j.rest, (v) => pos(v) && (j.rest = v), { unit: 'm' }), { label: tr('Comprimento armado', 'Cocked length'), value: `${fmt(Ls)} m` }, { label: tr('Energia armazenada', 'Stored energy'), value: `${fmt((0.5 * j.k * Math.max(0, Ls - j.rest) ** 2) / 1000)} kJ` });
  } else if (j.kind === 'cam') {
    rows.push(num(tr('Raio inicial', 'Start radius'), j.r0, (v) => pos(v) && ((j.r0 = v), j.over && (j.over = [j.at[0] - v, j.over[1]])), { unit: 'm' }), num(tr('Raio final', 'End radius'), j.r1, (v) => pos(v) && (j.r1 = v), { unit: 'm' }), num(tr('Giro da espiral', 'Spiral turn'), j.span, (v) => pos(v) && (j.span = v), { unit: 'rad' }),
      num(tr('Altura da polia (0 = sem)', 'Pulley height (0 = none)'), j.over?.[1] ?? 0, (v) => (v > j.at[1] ? (j.over = [j.at[0] - j.r0, v]) : delete j.over), { unit: 'm' }),
      { label: tr('Corda que desenrola até o raio final', 'Rope unwound down to the end radius'), value: `${fmt((j.span * (j.r0 + j.r1)) / 2)} m` }, ...ropeRows(spec, attach, force, checks));
    if (j.over) {
      const f = j.frame ?? {};
      rows.push(...sectionRows(f, () => (j.frame = f), { def: DEF_BAR, est: TOWER_EST }));
    }
  } else rows.push(...forceRow(force));
  return { id: key, title: JOINT_NAME[j.kind] + ('b' in j && j.b === 'ground' ? tr(' (preso ao chão)', ' (fixed to the ground)') : ''), keys: j.kind === 'pin' && j.b === 'ground' ? [mk, `f${mk.slice(1)}`] : [mk], rows };
}

export function sketchParts(c: FreeCtx): Part[] {
  return [...c.sk.bodies.map((_, i) => `b:${i}`), ...c.sk.joints.map((_, i) => `j:${i}`)].flatMap((k) => sketchPart(c, k) ?? []);
}

// untrusted JSON → spec: known materials, positive sizes
export function sanitizeSpec(raw: unknown): PartSpec | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const s = raw as Record<string, unknown>;
  const out: PartSpec = {};
  const mat = typeof s.mat === 'string' ? MAT_ALIAS[s.mat] ?? s.mat : undefined; // designs saved with the old names
  if (mat && (Object.hasOwn(BAR_MATS, mat) || Object.hasOwn(ROPE_MATS, mat))) out.mat = mat;
  if (s.shape === 'rect' || s.shape === 'round' || s.shape === 'rtube' || s.shape === 'ctube') out.shape = s.shape;
  for (const k of ['b', 'h', 'd', 't'] as const) if (typeof s[k] === 'number' && Number.isFinite(s[k]) && (s[k] as number) > 0 && (s[k] as number) < 10) out[k] = s[k] as number;
  if (typeof s.F === 'number' && Number.isFinite(s.F) && s.F > 0 && s.F < 1e8) out.F = s.F;
  for (const k of ['spread', 'gap'] as const) if (typeof s[k] === 'number' && (s[k] as number) >= 0.1 && (s[k] as number) <= 1.5) out[k] = s[k] as number;
  const off = Array.isArray(s.off) ? (['tie', 'brace', 'base'] as const).filter((k) => (s.off as unknown[]).includes(k)) : [];
  if (off.length) out.off = off;
  return Object.keys(out).length ? out : undefined;
}
