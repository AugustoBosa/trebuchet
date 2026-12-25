// Structural checks over a shot's load history (Result.loads): every part gets a utilization u = demand/strength at
// every sample, under one of two criteria. The first sample with u > 1 is where the machine breaks.
//   rupture: mean values (wood at its rupture, metal at yield, rope at its breaking load), loads as simulated.
//   design: loads × 1.4; wood per NBR 7190:1997 (k_mod = 1.1·1.0·0.8 = 0.88 instantaneous load, dry, 2nd grade;
//     f_k = 0.7·f_m, γ_w = 1.4; shear f_vk = 0.54·f_vm, γ_v = 1.8; bending held to the compressed fiber's f_c0,d;
//     tension f_t0 = f_c0/0.77), steel per NBR 8800 (γ_a1 = 1.10), ropes at a fifth of the breaking load
//     (a working-load factor of 5 that stands in for the 1.4: rope tension is not multiplied).
import { maiuscula, tr } from './i18n';
import { bodyName, br } from './labels';
import { axleEnds, frameMembers, lengthOf, type P3, type Role } from './frame';
import { point } from './physics/constraints';
import { solveFrame, type Bar3 } from './physics/frame3';
import { G, type Mechanism, type Vec } from './physics/model';
import type { LoadSample, Result } from './physics/solver';
import { presetOwner } from './parts';
import type { SpecOf } from './solids';
import { frameEst, hangerEst, TOWER_EST } from './solids';
import { barMat, hasSection, ROPE_MATS, section, type BarMat, type PartSpec } from './materials';

export type Mode = 'rupture' | 'design';
export const MODE_LABEL: Record<Mode, string> = { rupture: tr('Ruptura (valores médios)', 'Rupture (mean values)'), design: tr('Projeto (NBR 7190 / NBR 8800)', 'Design (NBR 7190 / NBR 8800)') };
const KMOD = 0.88;

type Kind = 'bend' | 'comp' | 'tens' | 'shear' | 'bearing0' | 'bearing90';
export function strength(mat: BarMat, k: Kind, mode: Mode): number {
  if (mat.metal) {
    if (k.startsWith('bearing')) return (2.4 * (mat.fu ?? 1.4 * mat.fm)) / (mode === 'design' ? 1.35 : 1); // hole bearing: NBR 8800 2.4·f_u (γ_a2 = 1.35 in design)
    const f = k === 'shear' ? mat.fv : mat.fm;
    return mode === 'design' ? f / 1.1 : f;
  }
  const ft = mat.fc0 / 0.77;
  if (mode === 'rupture') return { bend: mat.fm, comp: mat.fc0, tens: ft, shear: mat.fv, bearing0: mat.fc0, bearing90: mat.fc0 / 4 }[k];
  const d = (fm: number, g: number) => (KMOD * 0.7 * fm) / g;
  return { bend: d(mat.fc0, 1.4), comp: d(mat.fc0, 1.4), tens: d(ft, 1.8), shear: (KMOD * 0.54 * mat.fv) / 1.8, bearing0: d(mat.fc0, 1.4), bearing90: d(mat.fc0, 1.4) / 4 }[k];
}
export const loadFactor = (mode: Mode) => (mode === 'design' ? 1.4 : 1);
// Euler load of a pinned strut (design: E·k_mod for wood, then the material's γ)
const euler = (mat: BarMat, I: number, L: number, mode: Mode) =>
  (Math.PI ** 2 * (mode === 'design' && !mat.metal ? KMOD : 1) * mat.E * I) / (L * L) / (mode === 'design' ? (mat.metal ? 1.1 : 1.4) : 1);
export const ropeBreaking = (s: PartSpec) => s.F ?? (ROPE_MATS[s.mat ?? 'nylon'] ?? ROPE_MATS.nylon).su * Math.PI * (s.d ?? 0.012) ** 2 / 4;

export interface Check {
  id: string; // part id (the card's)
  key: string; // mechanism key drawn red on failure (b:i / j:i / f:i)
  label: string;
  u: number; // worst utilization over the shot
  t: number; // when
  detail: string; // demand vs strength at that instant
  fail?: { t: number; detail: string; key: string; x?: number }; // first sample past u = 1 (key: the piece that broke; x: rod local coordinate)
}
export interface Assessment { checks: Check[]; failure?: Check & { fail: NonNullable<Check['fail']> } }

const MPa = (s: number) => `${br(s / 1e6, 1)} MPa`;
const kN = (f: number) => `${br(f / 1000, 2)} kN`;
const against = (a: string, b: string) => tr('{a} contra {b}', '{a} against {b}', { a, b });
const vsEuler = (n: number, P: number) => tr('{n} contra a carga de Euler {P}', '{n} against the Euler load {P}', { n: kN(n), P: kN(P) });
const fromAxle = (d: number) => tr('a {d} m do eixo', '{d} m from the axle', { d: br(d, 2) });

type Note = (id: string, key: string, label: string, u: number, t: number, detail: () => string, x?: number) => void;
type Line = (key: string, u: number[]) => void; // utilization along a part, end to end (one value: the whole part)
export type Specs = Record<string, PartSpec> | SpecOf; // by part id ('arm', 'axle', 'frame'…) or by mechanism key

const ROLE: Record<Role, string> = { leg: tr('pernas', 'legs'), tie: tr('travessas', 'tie beams'), brace: tr('contraventos', 'side braces'), sill: '', cross: '' };
// ---- the frame: the A-frames as drawn, solved once for a unit force across, one up and its own weight; every sample combines the three
type Combo = { N: number; My: number; Mz: number }[]; // per unit case
interface FrameMember { role: Role; L: number; cuts: { s: number; c: Combo }[] }
const frameCache = new Map<string, FrameMember[]>();
export function frameSolve(h: number, s: PartSpec, rAxle: number, full = true): FrameMember[] {
  const id = JSON.stringify([h, s, rAxle, full, barMat(s.mat)]), hit = frameCache.get(id);
  if (hit) return hit;
  const mat = barMat(s.mat), sec = section(s), members = frameMembers(axleEnds(0, h, s), s, full);
  const nodes: P3[] = [], node = (p: P3) => {
    const k = nodes.findIndex((q) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < 1e-6 * h);
    return k >= 0 ? k : nodes.push(p) - 1;
  };
  const ends = members.map((b) => [node(b.a), node(b.b)]);
  const Il = (sec.Wl * (s.shape === 'round' || s.shape === 'ctube' ? s.d! : s.b!)) / 2, t = s.t ?? 0.002;
  const J = s.shape === 'round' || s.shape === 'ctube' ? 2 * sec.I : s.shape === 'rtube' ? (2 * t * (s.b! - t) ** 2 * (s.h! - t) ** 2) / (s.b! + s.h! - 2 * t) : sec.A ** 4 / (40 * (sec.I + Il));
  const wood = { E: mat.E, G: mat.metal ? mat.E / 2.6 : mat.E / 16, A: sec.A, Iy: Il, Iz: sec.I, J, w: mat.rho * sec.A * G };
  const bars: Bar3[] = [];
  // a member is cut wherever another one meets it
  const pieces = members.map((b, k) => {
    if (b.a[1] < 1e-9 && b.b[1] < 1e-9) return []; // lies on the ground
    const L = lengthOf(b), at = nodes.flatMap((p, n) => {
      const u = [0, 1, 2].reduce((q, c) => q + (p[c] - b.a[c]) * (b.b[c] - b.a[c]), 0) / (L * L);
      const off = Math.hypot(...[0, 1, 2].map((c) => b.a[c] + u * (b.b[c] - b.a[c]) - p[c]));
      return off < 1e-6 * h && u > -1e-6 && u < 1 + 1e-6 ? [{ n, u }] : [];
    }).sort((x, y) => x.u - y.u);
    return at.slice(1).map((e, i) => ({ bar: bars.push({ a: at[i].n, b: e.n, ...wood }) - 1, u0: at[i].u, u1: e.u, k }));
  });
  const tops = axleEnds(0, h, s).map(node), r = rAxle, I = (Math.PI * r ** 4) / 4;
  bars.push({ a: tops[0], b: tops[1], E: 200e9, G: 77e9, A: Math.PI * r * r, Iy: I, Iz: I, J: 2 * I, w: 0 });
  const half = (f: P3) => ({ P: tops.map((n): [number, P3] => [n, f]) });
  const sol = solveFrame({ nodes, held: nodes.map((p) => (p[1] < 1e-9 ? 'pin' : undefined)), bars }, [half([0.5, 0, 0]), half([0, 0.5, 0]), { weight: true }], 5).bars;
  const out = members.map((b, k): FrameMember => ({ role: b.role, L: ends[k][0] === ends[k][1] ? 0 : lengthOf(b), cuts: pieces[k].flatMap((p) => sol[0][p.bar].map((_, c) => ({ s: p.u0 + ((p.u1 - p.u0) * c) / 4, c: sol.map((x) => x[p.bar][c]) }))) }));
  if (frameCache.size > 40) frameCache.clear();
  frameCache.set(id, out);
  return out;
}

// without a section of its own, a part is checked with the one its card and the drawings show
const chosen = (s: PartSpec | undefined, est: PartSpec): PartSpec => (hasSection(s) ? s! : { ...s, ...est });

// the section and material of bar i, as every check sees them; undefined: nothing to check
export function barOf(m: Mechanism, i: number, spec: PartSpec | undefined) {
  const b = m.bodies[i];
  if (b?.shape.kind !== 'rod') return undefined;
  const s = spec ?? {}, mat = barMat(s.mat), L = b.shape.length, side = Math.sqrt(b.mass / (mat.rho * L)); // no section: the card's estimate
  if (b.massElsewhere && !hasSection(s)) return undefined;
  // a hanger drawn as a bar: pinned at one end, welded to a hung mass at the other
  const on = m.joints.filter((j) => j.a === i || ('b' in j && j.b === i)), other = (j: (typeof on)[number]) => m.bodies[(j.a === i && 'b' in j ? j.b : j.a) as number];
  const hanger = on.length === 2 && on.some((j) => j.kind === 'pin') && on.some((j) => j.kind === 'weld' && other(j)?.shape.kind === 'disk');
  return { L, mat, hanger, eff: hasSection(s) ? s : ({ shape: 'rect', b: side, h: side } as PartSpec) };
}
export const partOf = (m: Mechanism, spec: Specs, own = presetOwner(m)): SpecOf => (typeof spec === 'function' ? spec : (key, role) => spec[role ?? own.get(key) ?? '']);

// Everything that can be checked at one instant of the shot, for any machine: every bar, pin, hanger, rope and frame.
export function checker(m: Mechanism, spec: Specs, mode: Mode): (S: LoadSample, note: Note, line?: Line) => void {
  const g = loadFactor(mode), own = presetOwner(m), at = partOf(m, spec, own);
  const id = (key: string) => own.get(key) ?? key;
  const ax = m.joints[m.axle] as { a: number; pa?: Vec };
  const arm = ax.a, x0 = ax.pa?.[0] ?? 0;
  const sling = m.joints[m.sling] as { a: number; pa: Vec; b?: unknown; pb: Vec };
  const slingX = sling.b === arm ? sling.pb[0] : sling.a === arm ? sling.pa[0] : undefined;
  const rods = m.bodies.map((_, i) => {
    const bar = barOf(m, i, at(`b:${i}`));
    if (!bar) return undefined;
    const { L, mat, hanger, eff } = bar, sec = section(eff), key = `b:${i}`;
    return { key, id: id(key), hanger, L, mat, sec, width: eff.b ?? eff.d ?? 0.1, fb: strength(mat, 'bend', mode), fv: strength(mat, 'shear', mode), P: euler(mat, sec.Imin, L, mode), label: id(key) === 'arm' ? tr('Braço', 'Arm') : maiuscula(bodyName(m.bodies[i].name)) };
  });
  const where = (x: number) => {
    const d = Math.abs(x - x0);
    if (d < 0.02) return tr('no eixo', 'at the axle');
    const long = slingX !== undefined ? (x - x0) * (slingX - x0) > 0 : true;
    return `${fromAxle(d)}, ${long ? tr('braço longo', 'long arm') : tr('braço curto', 'short arm')}`;
  };
  const pins = m.joints.flatMap((j, i) => {
    const axle = i === m.axle && m.axle !== m.sling, f = j.kind === 'pin' ? j.friction : undefined;
    if (!axle && !f?.radius) return [];
    const holes = [j.a, ...('b' in j && typeof j.b === 'number' ? [j.b] : [])].filter((b) => rods[b]);
    return [{ i, r: f?.radius ?? 0.05, holes, mat: barMat(at(`j:${i}`)?.mat, 'aco-a36'), axle }];
  });
  const legs = m.joints.flatMap((j, i) => {
    if (j.kind !== 'pin' || j.b !== 'ground' || j.pb[1] < 0.02) return [];
    const s = chosen(at(`f:${i}`, 'frame'), frameEst(j.pb[1])), mat = barMat(s.mat), sec = section(s), braced = i === m.axle && !s.off?.includes('tie') && !s.off?.includes('brace');
    // what does not change from one sample to the next: there are hundreds of them
    const members = frameSolve(j.pb[1], s, j.friction?.radius ?? 0.05, i === m.axle).map((b) => {
      const Lk = b.role === 'leg' && braced ? 0.55 * b.L : b.L, name = { peca: ROLE[b.role] }; // ties and braces meet the leg at 0.45 of it
      return { ...b, Lk, P: euler(mat, sec.Imin, Lk, mode), bend: tr('Pórtico: flexão + normal ({peca})', 'Frame: bending + axial ({peca})', name), buckle: tr('Pórtico: flambagem ({peca})', 'Frame: buckling ({peca})', name) };
    });
    return [{ i, sec, members, fb: strength(mat, 'bend', mode), fc: strength(mat, 'comp', mode), ft: strength(mat, 'tens', mode) }];
  });
  const hangers = m.joints.flatMap((j, i) => (j.kind === 'pin' && m.bodies[j.a].shape.kind === 'disk' && (j.pa[0] || j.pa[1]) ? [{ i, j, s: chosen(at(`j:${i}`), hangerEst(Math.hypot(...j.pa))) }] : []));

  return (S, note, line) => {
    // bars: (|N|/A + |M|/W) vs bending strength, τ = k·V/A vs shear; a strut also against its Euler load
    rods.forEach((R, b) => {
      const L = S.rods[b];
      if (!R || !L) return;
      const { sec, fb, fv } = R, all: number[] = [], bends = R.hanger ? 0 : 1; // ponytail: a hanger holds its box at both sides, so turning the box doesn't bend it (as in the presets' check); a lone thin bar would
      let kb = 0, kv = 0, ub = -1, uv = -1, push = 0;
      for (let k = 0; k < L.x.length; k++) {
        const u1 = (g * (Math.abs(L.N[k]) / sec.A + bends * (Math.abs(L.M[k]) / sec.W + (L.Ml ? L.Ml[k] / sec.Wl : 0)))) / fb, u2 = (bends * g * sec.k * Math.hypot(L.V[k], L.Vl?.[k] ?? 0)) / sec.A / fv;
        if (u1 > ub) (ub = u1), (kb = k);
        if (u2 > uv) (uv = u2), (kv = k);
        push = Math.max(push, -g * L.N[k]);
        if (line) all.push(Math.max(u1, u2));
      }
      line?.(R.key, all);
      const end = L.x[L.x.length - 1], name = { peca: R.label };
      const at = (k: number) => (R.id === 'arm' || b === arm ? where(L.x[k]) : R.id === 'leg' ? fromAxle(L.x[k] + end) : tr('a {d} m do começo da barra', '{d} m from the start of the bar', { d: br(L.x[k] + end, 2) }));
      note(R.id, R.key, tr('{peca}: flexão + normal', '{peca}: bending + axial', name), ub, S.t, () => `σ = ${MPa(ub * fb)} ${ub > 1 ? '>' : '≤'} ${MPa(fb)} ${at(kb)}`, L.x[kb]);
      note(R.id, R.key, tr('{peca}: cisalhamento', '{peca}: shear', name), uv, S.t, () => `τ = ${MPa(uv * fv)} ${uv > 1 ? '>' : '≤'} ${MPa(fv)} ${at(kv)}`, L.x[kv]);
      if (b !== arm && push > 0) note(R.id, R.key, tr('{peca}: flambagem', '{peca}: buckling', name), push / R.P, S.t, () => vsEuler(push, R.P), 0);
    });

    // pins: double shear, bending over the span (bar width + 2 cm), bearing in the holes (Hankinson for wood)
    for (const { i, r, holes, mat, axle } of pins) {
      const F = S.F[i], Fm = Math.hypot(...F);
      if (!(Fm > 0)) continue;
      const key = `j:${i}`, pid = id(key), name = { peca: axle ? tr('Eixo', 'Axle') : tr('Pino', 'Pin') }, width = rods[holes[0]]?.width ?? 0.1;
      const tau = ((4 / 3) * (g * Fm / 2)) / (Math.PI * r * r), uS = tau / strength(mat, 'shear', mode);
      const Mp = g * Fm * ((width + 0.02) / 4 - width / 8), sig = Mp / ((Math.PI * r ** 3) / 4), uB = sig / strength(mat, 'bend', mode);
      note(pid, key, tr('{peca}: cisalhamento duplo', '{peca}: double shear', name), uS, S.t, () => `${against(`τ = ${MPa(tau)}`, MPa(strength(mat, 'shear', mode)))} (${tr('força', 'force')} ${kN(Fm)})`);
      note(pid, key, tr('{peca}: flexão do pino', '{peca}: pin bending', name), uB, S.t, () => against(`σ = ${MPa(sig)}`, MPa(strength(mat, 'bend', mode))));
      let worst = Math.max(uS, uB);
      for (const b of holes) {
        const R = rods[b]!, a = S.q[3 * b + 2], c2 = ((F[0] * Math.cos(a) + F[1] * Math.sin(a)) / Fm) ** 2; // cos² of the angle between the load and the grain
        const f0 = strength(R.mat, 'bearing0', mode), f90 = strength(R.mat, 'bearing90', mode);
        const fe = R.mat.metal ? f0 : (f0 * f90) / (f0 * (1 - c2) + f90 * c2), sb = (g * Fm) / (2 * r * R.sec.bearing);
        worst = Math.max(worst, sb / fe);
        note(pid, key, b === arm && axle ? tr('Eixo: esmagamento do furo no braço', 'Axle: crushing of the hole in the arm') : tr('{peca}: esmagamento do furo ({barra})', '{peca}: crushing of the hole ({barra})', { ...name, barra: R.label }), sb / fe, S.t, () => `${against(`σ = ${MPa(sb)}`, MPa(fe))} (${tr('{g}° das fibras', '{g}° to the grain', { g: br(Math.acos(Math.sqrt(Math.min(1, c2))) * 180 / Math.PI, 0) })})`);
      }
      line?.(key, [worst]);
    }

    // frames under ground pins, as space frames: each A-frame takes half of the axle's force
    for (const { i, sec, members, fb, fc, ft } of legs) {
      const key = `f:${i}`, F = S.F[i], w = [-g * F[0], -g * F[1], g];
      members.forEach((b, k) => {
        const all = line && new Array<number>(9).fill(0);
        let u = 0, s = 0, push = 0;
        for (const { s: x, c } of b.cuts) {
          const N = w[0] * c[0].N + w[1] * c[1].N + w[2] * c[2].N, My = w[0] * c[0].My + w[1] * c[1].My + w[2] * c[2].My, Mz = w[0] * c[0].Mz + w[1] * c[1].Mz + w[2] * c[2].Mz;
          const f = N < 0 ? fc : ft, v = Math.abs(N) / sec.A / f + (Math.abs(Mz) / sec.W + Math.abs(My) / sec.Wl) / fb;
          if (v > u) (u = v), (s = x);
          push = Math.max(push, -N);
          if (all) { const q = Math.round(x * 8); all[q] = Math.max(all[q], v); }
        }
        if (all) line!(`${key}:${k}`, all);
        if (!b.cuts.length) return;
        note(id(key), key, b.bend, u, S.t, () => `${against(`σ ≈ ${MPa(u * fb)}`, MPa(fb))} (${tr('a {d} m do pé, barra de {L} m', '{d} m from the foot, {L} m bar', { d: br(s * b.L, 2), L: br(b.L, 2) })})`);
        note(id(key), key, b.buckle, push / b.P, S.t, () => `${vsEuler(push, b.P)} (${tr('trecho livre de {L} m', '{L} m free length', { L: br(b.Lk, 2) })})`);
      });
    }

    // hangers of hinged masses: axial, along the line from the mass to its pin
    for (const { i, j, s } of hangers) {
      const key = `j:${i}`, hid = id(key), Fh = S.F[i];
      const pinW = point({ q: S.q, v: S.q }, j.a, j.pa).p, c: Vec = [S.q[3 * j.a], S.q[3 * j.a + 1]];
      const Lh = Math.hypot(...j.pa), uDir: Vec = [(pinW[0] - c[0]) / Lh, (pinW[1] - c[1]) / Lh];
      const n = g * (Fh[0] * uDir[0] + Fh[1] * uDir[1]); // + = the hanger pulls (tension)
      const mat = barMat(s.mat, 'aco-1020'), sec = section(s), P = euler(mat, sec.Imin, Lh, mode), f = strength(mat, n >= 0 ? 'tens' : 'comp', mode), u = Math.abs(n) / sec.A / f;
      line?.(key, [n < 0 ? Math.max(u, -n / P) : u]);
      if (n >= 0) note(hid, key, tr('Haste: tração', 'Hanger: tension'), u, S.t, () => against(`${kN(n)} → σ = ${MPa(n / sec.A)}`, MPa(f)));
      else {
        note(hid, key, tr('Haste: compressão', 'Hanger: compression'), u, S.t, () => against(`${kN(-n)} → σ = ${MPa(-n / sec.A)}`, MPa(f)));
        note(hid, key, tr('Haste: flambagem', 'Hanger: buckling'), -n / P, S.t, () => vsEuler(-n, P));
      }
    }

    m.joints.forEach((j, i) => {
      if (j.kind !== 'rope' && j.kind !== 'cam') return;
      const key = `j:${i}`, T = Math.hypot(...S.F[i]);
      // pulley tower (a cantilever column from the ground): the rope folds over the pulley, one leg down to the counterweight,
      // the other toward the drum, so the top takes T·(down + unit to the drum): axial from the vertical part, bending from the rest
      if (j.kind === 'cam' && j.over) {
        const ts = chosen(at(key, 'tower'), TOWER_EST);
        const hub = point({ q: S.q, v: S.q }, j.b, j.hub).p, H = j.over[1], tid = id(key) === 'cam' ? 'tower' : id(key);
        const d: Vec = [hub[0] - j.over[0], hub[1] - j.over[1]], dl = Math.hypot(...d) || 1;
        const P = g * T * (1 - d[1] / dl), Fh = g * T * Math.abs(d[0] / dl); // P: down (+ compresses)
        const mat = barMat(ts!.mat), sec = section(ts!), Pcr = euler(mat, sec.Imin, 2 * H, mode), fb = strength(mat, 'bend', mode);
        const u1 = (Math.max(P, 0) / sec.A + (Fh * H) / Math.min(sec.W, sec.Wl)) / fb;
        line?.(`t:${i}`, [Math.max(u1, P / Pcr)]);
        note(tid, key, tr('Torre da polia: flexão + normal', 'Pulley tower: bending + axial'), u1, S.t, () => `${against(`σ = ${MPa(u1 * fb)}`, MPa(fb))} (${tr('topo a {H} m', 'top at {H} m', { H: br(H, 2) })})`);
        note(tid, key, tr('Torre da polia: flambagem (engastada)', 'Pulley tower: buckling (fixed base)'), P / Pcr, S.t, () => vsEuler(P, Pcr));
      }
      // ropes: tension vs breaking load (design: a fifth of it, tension not × 1.4)
      if (!T) return;
      const brk = ropeBreaking(at(key) ?? {}) / (mode === 'design' ? 5 : 1);
      const label = i === m.sling ? tr('Funda', 'Sling') : j.kind === 'cam' ? tr('Corda do contrapeso', 'Counterweight rope') : tr('Corda', 'Rope');
      line?.(key, [T / brk]);
      note(id(key), key, tr('{peca}: tração', '{peca}: tension', { peca: label }), T / brk, S.t, () => `${against(kN(T), kN(brk))}${mode === 'design' ? tr(' (ruptura ÷ 5)', ' (rupture ÷ 5)') : tr(' (ruptura)', ' (rupture)')}`);
    });
  };
}

export function assess(m: Mechanism, r: Pick<Result, 'loads'>, spec: Specs, mode: Mode): Assessment {
  const checks = new Map<string, Check>(), walk = checker(m, spec, mode);
  // u is computed for every sample; the text only at the end, for the worst one and the first failure (formatting numbers is slow)
  const worst = new Map<Check, () => string>(), first = new Map<Check, () => string>();
  const note: Note = (id, key, label, u, t, detail, x) => {
    let c = checks.get(id + label);
    if (!c) checks.set(id + label, (c = { id, key, label, u: -1, t, detail: '' }));
    if (u > c.u) (c.u = u), (c.t = t), worst.set(c, detail);
    if (u > 1 && !c.fail) (c.fail = { t, detail: '', key, ...(x !== undefined ? { x } : {}) }), first.set(c, detail);
  };
  for (const S of r.loads ?? []) walk(S, note);
  worst.forEach((d, c) => (c.detail = d()));
  first.forEach((d, c) => (c.fail!.detail = d()));
  const list = [...checks.values()].filter((c) => c.u >= 0);
  const failed = list.filter((c) => c.fail).sort((a, b) => a.fail!.t - b.fail!.t)[0];
  return { checks: list, ...(failed ? { failure: failed as Assessment['failure'] & object } : {}) };
}

// utilization along every part, by drawing key: at one instant, or the worst of all the samples given
export function stressOf(m: Mechanism, samples: LoadSample[], spec: Specs, mode: Mode = 'rupture'): Map<string, number[]> {
  const out = new Map<string, number[]>(), walk = checker(m, spec, mode);
  for (const S of samples) walk(S, () => {}, (key, u) => {
    const o = out.get(key);
    if (o) u.forEach((v, k) => v > o[k] && (o[k] = v));
    else out.set(key, u.slice());
  });
  return out;
}

// worst utilization of each part (FS = 1/u), for the comparison table
export function byPart(a: Assessment) {
  const out = new Map<string, Check>();
  for (const c of a.checks) if (!out.has(c.id) || c.u > out.get(c.id)!.u) out.set(c.id, c);
  return out;
}
