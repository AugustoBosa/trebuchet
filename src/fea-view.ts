// 3D view of one analysed bar: its outer faces colored by utilization, bent by its own displacements times a factor.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { FeaResult, Peak } from './fea/solve';
import { heat } from './solids';

export function createFeaView(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(window.devicePixelRatio || 1);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(35, 1, 1e-3, 1000), controls = new OrbitControls(cam, canvas);
  const skin = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
  const wire = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.16 }));
  const dot = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: 0x1d4ed8, toneMapped: false, depthTest: false, transparent: true }));
  dot.renderOrder = 1;
  scene.add(skin, wire, dot);
  let res: FeaResult | undefined, flat: Float64Array | undefined, factor = 0;
  const render = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
    dot.scale.setScalar(0.009 * cam.position.distanceTo(dot.position));
    renderer.render(scene, cam);
  };
  controls.addEventListener('change', render);
  new ResizeObserver(render).observe(canvas);

  const place = (i: number, side: number): [number, number, number] => {
    const { p } = res!.mesh;
    return [p[3 * i] + factor * flat![3 * i], p[3 * i + 1] + factor * flat![3 * i + 1], side * (p[3 * i + 2] + factor * flat![3 * i + 2])];
  };
  function look(at: Peak | undefined) { // the whole bar, or close to one point
    const { p, depth } = res!.mesh, L = p[p.length - 3] - p[0], c = new THREE.Vector3(...(at ? [at.x, at.y, 0] as const : [0, 0, 0] as const));
    const tan = Math.tan((cam.fov * Math.PI) / 360), a = Math.max(0.2, canvas.clientWidth / Math.max(1, canvas.clientHeight));
    const d = at ? (4 * depth) / tan : Math.max(L / 2 / a, 2 * depth) / tan * 1.1;
    if (at) { const i = near(at); c.set(...place(i, 1)), (c.z = 0); }
    controls.target.copy(c);
    cam.position.copy(c).add((at ? new THREE.Vector3(-0.35, 0.3, 0.9) : new THREE.Vector3(0, 0.12, 1)).normalize().multiplyScalar(d));
    cam.near = d / 100;
    cam.far = d * 20;
    controls.update();
    render();
  }
  const near = (q: Peak) => { const { p } = res!.mesh; let b = 0, m = Infinity; for (let i = 0; i < p.length / 3; i++) { const d = Math.hypot(p[3 * i] - q.x, p[3 * i + 1] - q.y, p[3 * i + 2] - q.z); if (d < m) (m = d), (b = i); } return b; };

  function draw() {
    if (!res) return;
    const { outer } = res.mesh, pos: number[] = [], col: number[] = [], line: number[] = [], c = new THREE.Color();
    for (let f = 0; f < outer.length; f += 8) for (const side of [1, -1]) {
      const n = Array.from(outer.subarray(f, f + 8)), P = n.map((i) => place(i, side));
      // corners 0-3 and mid-sides 4-7: four triangles at the corners, two across the middle
      for (const k of [0, 4, 7, 4, 1, 5, 5, 2, 6, 6, 3, 7, 4, 5, 6, 4, 6, 7]) {
        pos.push(...P[k]);
        c.setStyle(heat(res.use[n[k]]));
        col.push(c.r, c.g, c.b);
      }
      for (const k of [0, 4, 4, 1, 1, 5, 5, 2, 2, 6, 6, 3, 3, 7, 7, 0]) line.push(...P[k]);
    }
    skin.geometry.dispose(), wire.geometry.dispose();
    skin.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    wire.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(line, 3));
    dot.position.set(...place(near(res.worst), 1));
    render();
  }
  return {
    show(r: FeaResult | undefined, k = 0) {
      res = r;
      skin.visible = wire.visible = dot.visible = !!r;
      if (!r) return render();
      // displacements against the line through the bar's ends: what is left is its bending, not how it was held
      const { p } = r.mesh, N = p.length / 3, e = [0, N - 1].map((end) => near({ fs: 0, x: p[3 * end], y: 0, z: 0 })), u = r.u, x0 = p[3 * e[0]], L = p[3 * e[1]] - x0;
      flat = u.slice();
      for (let i = 0; i < N; i++) flat[3 * i + 1] -= u[3 * e[0] + 1] + ((u[3 * e[1] + 1] - u[3 * e[0] + 1]) * (p[3 * i] - x0)) / L;
      factor = k;
      draw();
      look(undefined);
    },
    bend(k: number) { factor = k; draw(); },
    look,
  };
}
export type FeaView = ReturnType<typeof createFeaView>;
