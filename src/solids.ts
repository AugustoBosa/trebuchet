// What every part looks like: its real section and its finish. The 2D drawing, the 3D view and the exported model all
// read it here, so a stock size chosen on a card changes the three of them. No drawing code in this file.
import { barMat, DEF_BAR, hasSection, MAT_ALIAS, ROPE_MATS, type PartSpec } from './materials';

export type Finish = 'wood' | 'steel' | 'alu' | 'stone' | 'rope' | 'cable';
export interface Look {
  finish: Finish;
  tone: number; // 0 light … 1 dark: heavier woods and stones are darker
  sec: PartSpec; // bars: a full section; ropes and pins: d
}
// parts drawn under another part's key: a ground axle also draws its frame, a drum its pulley tower
export type Role = 'frame' | 'tower';
export type SpecOf = (key: string, role?: Role) => PartSpec | undefined;
export type LookOf = (key: string, role?: Role) => Look;

// sections assumed until one is chosen (the part card shows the same ones)
export const squareOf = (mass: number, rho: number, L: number): PartSpec => {
  const side = Math.sqrt(mass / (rho * L));
  return { shape: 'rect', b: side, h: side };
};
export const frameEst = (height: number): PartSpec => {
  const side = Math.min(0.07, Math.max(0.01, 0.025 * height)); // a small machine gets a small frame
  return { shape: 'rect', b: side, h: side };
};
export const hangerEst = (length: number): PartSpec => ({ shape: 'round', d: Math.min(0.0254, Math.max(0.004, 0.025 * length)) });
export const TOWER_EST: PartSpec = { shape: 'rect', b: 0.15, h: 0.15 };

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
function barLook(spec: PartSpec | undefined, est: PartSpec, def = DEF_BAR): Look {
  const mat = barMat(spec?.mat, def), key = MAT_ALIAS[spec?.mat ?? ''] ?? spec?.mat ?? def;
  return { finish: !mat.metal ? 'wood' : key.startsWith('al-') ? 'alu' : 'steel', tone: clamp01((mat.rho - 450) / 700), sec: hasSection(spec) ? spec! : est };
}
// a mass by its density: up to 4 t/m³ it is sand, concrete, stone or water; above it, iron or lead
export const massLook = (mass: number, radius: number): Look => {
  const rho = mass / ((4 / 3) * Math.PI * radius ** 3);
  return rho > 4000 ? { finish: 'steel', tone: clamp01((rho - 4000) / 8000), sec: {} } : { finish: 'stone', tone: clamp01((rho - 1000) / 2500), sec: {} };
};
// a counterweight: light fills sit in a wooden box, stone and metal are a block
export const cwLook = (mass: number, radius: number): Look => (mass / ((4 / 3) * Math.PI * radius ** 3) < 1900 ? { finish: 'wood', tone: 0.4, sec: {} } : massLook(mass, radius));
export const ropeLook = (s: PartSpec | undefined): Look => {
  const mat = ROPE_MATS[s?.mat ?? 'nylon'] ? (s?.mat ?? 'nylon') : 'nylon';
  return { finish: mat === 'steel' ? 'cable' : 'rope', tone: mat === 'sisal' ? 0.6 : 0.1, sec: { d: s?.d ?? 0.012 } };
};

// the planar and the 3D mechanism share bodies and joints index by index
interface Shape { bodies: { mass: number; shape: { kind: 'rod'; length: number } | { kind: 'disk'; radius: number } }[]; joints: { kind: string }[] }
export function lookOf(m: Shape, specOf: SpecOf = () => undefined): LookOf {
  return (key, role) => {
    const spec = specOf(key, role), i = +key.slice(2);
    if (key[0] === 'b') {
      const { mass, shape } = m.bodies[i];
      return shape.kind === 'disk' ? massLook(mass, shape.radius) : barLook(spec, squareOf(mass, barMat(spec?.mat).rho, shape.length));
    }
    const j = m.joints[i] as { kind: string; pa?: ArrayLike<number>; pb?: ArrayLike<number>; b?: unknown; friction?: { radius: number } } | undefined;
    if (role === 'frame') return barLook(spec, frameEst(j?.pb?.[1] ?? 1));
    if (role === 'tower') return barLook(spec, TOWER_EST);
    if (!j || j.kind === 'rope' || j.kind === 'cam') return ropeLook(spec); // springs and crew ropes too
    if (j.kind === 'pin' && j.b !== 'ground' && m.bodies[(j as unknown as { a: number }).a].shape.kind === 'disk') return barLook(spec, hangerEst(Math.hypot(...Array.from(j.pa ?? [0]))), 'aco-1020');
    return { ...barLook(spec, {}, 'aco-a36'), sec: { shape: 'round', d: 2 * (j.friction?.radius ?? 0.05) } }; // an axle: its radius is a design value, not a section
  };
}

// a part's color by utilization: pale up to half its strength, amber, red at the limit, dark past it
export function heat(u: number): string {
  const stops: [number, number[]][] = [[0, [171, 196, 206]], [0.25, [143, 190, 160]], [0.5, [236, 190, 82]], [1, [206, 48, 38]], [1.5, [74, 12, 24]]];
  const k = Math.max(1, stops.findIndex(([s]) => u <= s)), [a, A] = stops[u > 1.5 ? 4 : k - 1], [b, B] = stops[u > 1.5 ? 4 : k], t = b > a ? (Math.max(0, u) - a) / (b - a) : 0;
  return `rgb(${A.map((v, i) => Math.round(v + t * (B[i] - v))).join(',')})`;
}

export type P2 = [number, number]; // z (across the machine), y (in the plane of the throw)
const ring = (d: number, n = 48): P2[] => Array.from({ length: n }, (_, k) => {
  const a = (2 * Math.PI * k) / n;
  return [(d / 2) * Math.cos(a), (d / 2) * Math.sin(a)];
});
const box = (b: number, h: number): P2[] => [[-b / 2, -h / 2], [b / 2, -h / 2], [b / 2, h / 2], [-b / 2, h / 2]];
// the section's outline, and the hole of a tube (same defaults as section() in materials.ts)
export function outline(s: PartSpec): { outer: P2[]; inner?: P2[] } {
  const b = s.b ?? 0.05, h = s.h ?? b, d = s.d ?? 0.05, t = s.t ?? 0.002;
  if (s.shape === 'round') return { outer: ring(d) };
  if (s.shape === 'ctube') return { outer: ring(d), ...(2 * t < d ? { inner: ring(d - 2 * t) } : {}) };
  if (s.shape === 'rtube') return { outer: box(b, h), ...(2 * t < Math.min(b, h) ? { inner: box(b - 2 * t, h - 2 * t) } : {}) };
  return { outer: box(b, h) };
}
// the counterweight's box: a cube with the volume of the sphere the solver uses, so ρ·V is still its mass
export const CUBE = Math.cbrt((4 / 3) * Math.PI);
