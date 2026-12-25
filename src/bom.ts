// The parts list: what to buy and how long to cut it, from the mechanism and the sections every drawing uses.
import { axleEnds, frameMembers, lengthOf, type Role } from './frame';
import { tr } from './i18n';
import { bodyName, br } from './labels';
import { barMat, DEF_BAR, MAT_ALIAS, ROPE_MATS, section, type PartSpec } from './materials';
import { CW_MATS, PROJ_MATS } from './parts';
import type { Mechanism } from './physics/model';
import { lookOf, TOWER_EST, type SpecOf } from './solids';

export interface Line {
  key: string; // material + section: what a price belongs to
  name: string;
  qty: number;
  cut?: number; // m, each piece
  sec: string;
  mat: string;
  mass?: number; // kg, all of them; ropes have none (their weight is not in the model)
  refs: string[]; // the pieces it counts: mechanism keys, f:i:role for the frame's, t:i for a pulley tower
}
export interface Price { v: number; per: 'm' | 'kg' }
export type Prices = Record<string, Price>;

const n1 = (v: number) => br(+v.toFixed(1));
export function secText(s: PartSpec): string {
  const cm = (v = 0) => n1(v * 100), mm = (v = 0) => n1(v * 1000);
  if (s.shape === 'round') return `Ø ${cm(s.d)} cm`;
  if (s.shape === 'ctube') return `Ø ${mm(s.d)} × ${mm(s.t ?? 0.002)} mm`;
  if (s.shape === 'rtube') return `${mm(s.b)} × ${mm(s.h)} × ${mm(s.t ?? 0.002)} mm`;
  return `${cm(s.b)} × ${cm(s.h ?? s.b)} cm`;
}
const ROLE: Record<Role, string> = { leg: tr('Pórtico: perna', 'Frame: leg'), tie: tr('Pórtico: travessa', 'Frame: tie beam'), brace: tr('Pórtico: contravento', 'Frame: brace'), sill: tr('Pórtico: base ao longo', 'Frame: base, lengthwise'), cross: tr('Pórtico: base através', 'Frame: base, crosswise') };

// name: the part's title on its card; m has the shot's bodies, specs what each key is made of
export function bom(m: Mechanism, specs: SpecOf, name: (key: string) => string | undefined): Line[] {
  const look = lookOf(m, specs), out: Line[] = [];
  const add = (l: Omit<Line, 'refs'>, ref: string) => {
    const same = out.find((o) => o.key === l.key && o.name === l.name && Math.abs((o.cut ?? 0) - (l.cut ?? 0)) < 5e-4);
    if (!same) return void out.push({ ...l, refs: [ref] });
    same.refs.push(ref);
    same.qty += l.qty;
    if (l.mass !== undefined) same.mass = (same.mass ?? 0) + l.mass;
  };
  const bar = (ref: string, title: string, spec: PartSpec | undefined, sec: PartSpec, cut: number, def = DEF_BAR, mass?: number) => {
    const id = MAT_ALIAS[spec?.mat ?? ''] ?? spec?.mat ?? def, mat = barMat(id, def);
    add({ key: `${id}|${secText(sec)}`, name: title, qty: 1, cut, sec: secText(sec), mat: mat.label, mass: mass ?? mat.rho * section(sec).A * cut }, ref);
  };
  const rope = (ref: string, title: string, spec: PartSpec | undefined, cut: number) => {
    const id = ROPE_MATS[spec?.mat ?? 'nylon'] ? (spec?.mat ?? 'nylon') : 'nylon', sec = `Ø ${n1((spec?.d ?? 0.012) * 1000)} mm`;
    add({ key: `${id}|${sec}`, name: title, qty: 1, cut, sec, mat: ROPE_MATS[id].label }, ref);
  };
  m.bodies.forEach((b, i) => {
    const key = `b:${i}`, title = name(key) ?? bodyName(b.name);
    if (b.shape.kind === 'rod') return bar(key, title, specs(key), look(key).sec, b.shape.length, DEF_BAR, b.mass);
    const mass = b.mass - (i === m.projectile ? m.pouch ?? 0 : 0), rho = mass / ((4 / 3) * Math.PI * b.shape.radius ** 3);
    const mat = Object.entries(i === m.projectile ? PROJ_MATS : CW_MATS).find(([, x]) => Math.abs(x.rho - rho) < 0.03 * rho);
    add({ key: `mass-${mat?.[0] ?? Math.round(rho)}`, name: title, qty: 1, sec: `${br(mass / rho * 1000)} L`, mat: mat?.[1].label ?? `${br(rho, 0)} kg/m³`, mass }, key);
  });
  m.joints.forEach((j, i) => {
    const key = `j:${i}`, title = name(key) ?? '';
    if (j.kind === 'pin' && j.b === 'ground') {
      const f = specs(key, 'frame'), ends = axleEnds(j.pb[0], j.pb[1], f);
      for (const x of frameMembers(ends, f, i === m.axle)) bar(`f:${i}:${x.role}`, ROLE[x.role], f, look(key, 'frame').sec, lengthOf(x));
      bar(key, title, specs(key), look(key).sec, Math.max(0.1, 1.1 * (ends[1][2] - ends[0][2])), 'aco-a36');
    } else if ((j.kind === 'pin' || j.kind === 'weld') && j.b !== 'ground' && m.bodies[j.a].shape.kind === 'disk' && (j.pa[0] || j.pa[1])) bar(key, title && title !== name(`b:${j.a}`) ? title : tr('Haste: {peca}', 'Hanger: {peca}', { peca: title }), specs(key), look(key).sec, Math.hypot(...j.pa), 'aco-1020');
    else if (j.kind === 'rope') rope(key, title, specs(key), j.length);
    else if (j.kind === 'cam') {
      rope(key, title, specs(key), j.length + (j.span * (j.r0 + j.r1)) / 2);
      if (j.over) bar(`t:${i}`, tr('Torre da polia', 'Pulley tower'), specs(key, 'tower'), specs(key, 'tower') ? look(key, 'tower').sec : TOWER_EST, j.over[1]);
    }
  });
  return out;
}
export const costOf = (l: Line, p: Price | undefined) => (!p ? undefined : p.per === 'm' ? (l.cut === undefined ? undefined : l.qty * l.cut * p.v) : l.mass === undefined ? undefined : l.mass * p.v);

export function sanitizePrices(raw: unknown): Prices {
  const out: Prices = {};
  for (const [k, x] of Object.entries(raw && typeof raw === 'object' ? raw : {}).slice(0, 200)) {
    const p = x as Partial<Price> | null;
    if (k.length <= 90 && k !== '__proto__' && typeof p?.v === 'number' && p.v > 0 && p.v < 1e9) out[k] = { v: p.v, per: p.per === 'kg' ? 'kg' : 'm' };
  }
  return out;
}
