// Shapes and surfaces for the 3D view: sections extruded along the bar, and textures painted in a canvas at run time
// (no image files). Real sizes: texture coordinates are in meters.
import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import type { PartSpec } from './materials';
import { outline, type Finish, type Look, type P2 } from './solids';

const vec = (ps: P2[]) => ps.map(([z, y]) => new THREE.Vector2(z, y));
// a bar of length L along local x, centered; its section's h along y, b along z
export function barGeometry(sec: PartSpec, L: number): THREE.BufferGeometry {
  const { outer, inner } = outline(sec);
  const shape = new THREE.Shape(vec(outer));
  if (inner) shape.holes.push(new THREE.Path(vec(inner)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: L, bevelEnabled: false }).translate(0, 0, -L / 2).rotateY(Math.PI / 2);
  return sec.shape === 'round' || sec.shape === 'ctube' ? toCreasedNormals(g, 0.6) : g; // smooth around, sharp at the ends
}

function paint(size: number, draw: (g: CanvasRenderingContext2D, rnd: () => number) => void) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  let s = 7; // same grain every time
  draw(c.getContext('2d')!, () => ((s = (s * 16807) % 2147483647) / 2147483647));
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
const speckle = (g: CanvasRenderingContext2D, rnd: () => number, n: number, max: number, alpha: number) => {
  for (let i = 0; i < n; i++) {
    g.fillStyle = `rgb(${rnd() > 0.5 ? '255 255 255' : '0 0 0'} / ${alpha * rnd()})`;
    const r = max * rnd();
    g.beginPath(); g.arc(256 * rnd(), 256 * rnd(), r, 0, 7); g.fill();
  }
};
// light patterns, multiplied by the material's color
const PATTERN: Partial<Record<Finish | 'ground', () => THREE.Texture>> = {
  wood: () => {
    const t = paint(256, (g, rnd) => { // grain along v
      g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 90; i++) {
        const x = 256 * rnd(), a = 3 + 6 * rnd();
        g.strokeStyle = `rgb(60 30 10 / ${0.05 + 0.2 * rnd()})`;
        g.lineWidth = 0.5 + 2.5 * rnd() ** 2;
        g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + a, 85, x - a, 170, x, 256); g.stroke(); // same x at both ends: it tiles
      }
    });
    t.repeat.set(5, 0.7);
    return t;
  },
  stone: () => paint(256, (g, rnd) => { g.fillStyle = '#eee'; g.fillRect(0, 0, 256, 256); speckle(g, rnd, 1500, 4, 0.22); }),
  rope: () => {
    const t = paint(32, (g) => { // twisted strands
      g.fillStyle = '#fff'; g.fillRect(0, 0, 32, 32);
      g.strokeStyle = 'rgb(40 25 10 / .35)'; g.lineWidth = 5;
      for (const x of [-32, 0, 32]) { g.beginPath(); g.moveTo(x, 32); g.lineTo(x + 32, 0); g.stroke(); }
    });
    t.repeat.set(2, 1);
    return t;
  },
  ground: () => paint(256, (g, rnd) => { g.fillStyle = '#f4f4f4'; g.fillRect(0, 0, 256, 256); speckle(g, rnd, 2600, 2.5, 0.07); }),
};
PATTERN.cable = PATTERN.rope;
const textures = new Map<string, THREE.Texture>();
export function pattern(k: Finish | 'ground'): THREE.Texture | null {
  if (!textures.has(k) && PATTERN[k]) textures.set(k, PATTERN[k]!());
  return textures.get(k) ?? null;
}

const COLOR: Record<Finish, [string, string]> = { // tone 0 → 1
  wood: ['#dcb67f', '#8a5230'], stone: ['#b9b4a8', '#77736c'], steel: ['#8d959d', '#5c636b'], alu: ['#cfd4d8', '#cfd4d8'], rope: ['#e6dcc4', '#b08d57'], cable: ['#9aa0a6', '#9aa0a6'],
};
const surfaces = new Map<string, THREE.MeshStandardMaterial>();
// one shared material per look
export function surface(l: Look): THREE.MeshStandardMaterial {
  const key = `${l.finish}${Math.round(l.tone * 10)}`;
  let m = surfaces.get(key);
  if (!m) {
    const [a, b] = COLOR[l.finish], metal = l.finish === 'steel' || l.finish === 'alu';
    m = new THREE.MeshStandardMaterial({ color: new THREE.Color(a).lerp(new THREE.Color(b), l.tone), map: pattern(l.finish), metalness: metal ? 0.75 : 0, roughness: metal ? 0.42 : 0.85 });
    surfaces.set(key, m);
  }
  return m;
}
