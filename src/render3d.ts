import { tr } from './i18n';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { css, cssHeight } from './charts';
import { barGeometry, surface } from './materials3d';
import { CUBE, cwLook, lookOf, massLook, ropeLook, squareOf, type Look, type SpecOf, heat } from './solids';
import { createCube, createStage, type Style3 } from './stage3d';
import { barMat, hasSection } from './materials';
import { camRope } from './physics/constraints';
import { twist } from './physics3d/constraints3';
import { add, rotate, type BodyRef, type Mechanism3, type V3 } from './physics3d/model3';
import { frameMembers, gapOf } from './frame';
import type { Result3 } from './physics3d/solver3';
import type { Scatter } from './physics3d/dispersion';
import type { Sketch } from './sketch';
import type { Bounds } from './render';

const Y = new THREE.Vector3(0, 1, 0);
const DIR = new THREE.Vector3(-0.39, 0.19, 0.9); // where the default view looks from
const home = (box: THREE.Box3) => DIR.clone().multiplyScalar(1.6 * box.getSize(new THREE.Vector3()).length() || 10); // far enough to see the whole machine
const FOV = 40, HALF = Math.tan((FOV * Math.PI) / 360);
const world = (q: Float64Array, b: BodyRef, local: V3): V3 => (b === 'ground' ? local : add([q[7 * b], q[7 * b + 1], q[7 * b + 2]], rotate(q, 7 * b + 3, local)));
// a draggable point of the design; axes = which world axes the gizmo offers ('xy', 'z', 'xyz')
export interface Handle3 { p: V3; axes: string; label: string }
export interface HandleEvents { move: (i: number, p: V3) => void; end: () => void; select?: (label: string | undefined) => void }

const flightPos = (r: Result3, t: number) => r.flight[Math.min(r.flight.length - 1, Math.round((t - r.release!.t) / 1e-3))];

// 3D view of a shot from the 3D solver: planar parts get a depth (twin A-frame across the axle, rails), orbit camera.
export function createView3d(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(window.devicePixelRatio || 1);
  const scene = new THREE.Scene();
  const persp = new THREE.PerspectiveCamera(FOV, 1, 0.05, 5000), ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, -5000, 5000);
  let camera: THREE.PerspectiveCamera | THREE.OrthographicCamera = persp;
  const controls = new OrbitControls(camera, canvas);
  const stage = createStage(renderer, scene), cube = createCube();
  let style: Style3 = 'real';
  const roomy = () => cssHeight(canvas) > 300; // on a phone the cube would cover the machine: the Display menu has the same views
  const render = () => {
    const w = canvas.clientWidth;
    if (!w) return;
    stage.look(style, span0 || 10, camera === ortho);
    renderer.render(scene, camera);
    if (roomy()) cube.render(renderer, camera, w);
    onView();
  };
  let onView = () => {}; // the camera moved or the drawing changed: labels laid over it follow
  controls.addEventListener('change', render);
  // parallel projection: the frustum is as tall as the perspective view is at the target, so switching keeps the size
  function lens() {
    const a = canvas.clientWidth / Math.max(1, cssHeight(canvas));
    persp.aspect = a;
    const hh = ortho.userData.half ?? 5;
    ortho.top = hh; ortho.bottom = -hh; ortho.right = hh * a; ortho.left = -hh * a;
    persp.updateProjectionMatrix(); ortho.updateProjectionMatrix();
  }
  const place = (target: THREE.Vector3, off: THREE.Vector3) => {
    controls.target.copy(target);
    camera.position.copy(target).add(off);
    ortho.userData.half = off.length() * HALF;
    ortho.zoom = 1;
    lens();
    controls.update();
  };

  const leather = new THREE.MeshStandardMaterial({ color: '#6b4426', roughness: 0.9, side: THREE.DoubleSide });
  const wire = { ink: new THREE.LineBasicMaterial(), muted: new THREE.LineBasicMaterial(), accent: new THREE.LineBasicMaterial() };
  const techMat = new THREE.MeshBasicMaterial(), techRope = new THREE.MeshBasicMaterial(), edgeMat = new THREE.LineBasicMaterial(); // Technical style: flat parts with their edges
  const capMat = new THREE.MeshBasicMaterial({ side: THREE.BackSide }); // through a cut you see the inside of a part's far wall: flat paint there looks solid
  const trailMat = new LineMaterial({ linewidth: 3 });
  const plane = new THREE.Plane();
  let section: { axis: 'x' | 'y' | 'z'; at: number } | undefined; // cut plane; at 0…1 across the machine
  renderer.localClippingEnabled = true;
  const flightMat = new THREE.LineDashedMaterial({ dashSize: 1, gapSize: 1 });
  const nodeMat = new THREE.MeshBasicMaterial({ depthTest: false, transparent: true, opacity: 0.85 }); // nodes stay visible inside parts
  const hlMat = new THREE.MeshStandardMaterial({ roughness: 0.4, emissiveIntensity: 0.35 }); // the selected part
  const badMat = new THREE.MeshStandardMaterial({ roughness: 0.4, emissiveIntensity: 0.5 }); // a part that broke
  const crack = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), badMat); // where it broke
  crack.visible = false;
  crack.renderOrder = 2;
  let broken: { keys: Set<string>; t: number; body?: number; x?: number } | undefined;
  let showBroken = false;
  let built: { m: Mechanism3; r: Result3; group: THREE.Group; machine: THREE.Group; update: (q: Float64Array, t: number) => void; box: THREE.Box3; grid: THREE.GridHelper } | undefined;
  let span0 = 0;
  let shown: { q: Float64Array; t: number } | undefined; // the pose on screen
  const scatterGroup = new THREE.Group(); // landing points + 1σ/2σ ellipses (world frame, on the ground)
  scene.add(scatterGroup);

  // --- node editing: spheres on the design's points, a translate gizmo on the selected one
  const tc = new TransformControls(camera, canvas);
  const proxy = new THREE.Object3D();
  const nodeGroup = new THREE.Group();
  const handleRoot = new THREE.Group(); // turned with an aimed machine: node coordinates stay in the machine's frame
  handleRoot.add(proxy, nodeGroup);
  scene.add(handleRoot, tc.getHelper());
  tc.setSpace('local'); // arrows along the machine's axes (the proxy's parent turns with the aim)
  tc.setTranslationSnap(0.01);
  let handles: Handle3[] = [];
  let events: HandleEvents | undefined;
  let sel = -1;
  tc.addEventListener('change', render);
  tc.addEventListener('dragging-changed', (e) => {
    controls.enabled = !e.value;
    if (!e.value) events?.end();
  });
  tc.addEventListener('objectChange', () => sel >= 0 && events?.move(sel, [proxy.position.x, proxy.position.y, proxy.position.z]));
  const select = (i: number) => {
    sel = i;
    if (i < 0) tc.detach();
    else {
      proxy.position.set(...handles[i].p);
      tc.attach(proxy);
      tc.showX = handles[i].axes.includes('x');
      tc.showY = handles[i].axes.includes('y');
      tc.showZ = handles[i].axes.includes('z');
    }
    events?.select?.(handles[i]?.label);
    render();
  };
  // --- keyboard: the canvas takes focus. No node chosen: arrows pan, Shift+arrows turn (OrbitControls), + / − zoom,
  // 0 re-frames. N / Shift+N pick the next / previous node; then arrows move it in x and y, PageUp/PageDown in z
  // (5 cm, Shift: 1 cm), Enter commits (fires the shot for a preset), Esc lets go.
  canvas.tabIndex = 0;
  controls.keyRotateSpeed = 10; // ≈ 8° per press instead of < 1°
  let keyMoved = false;
  const commit = () => keyMoved && ((keyMoved = false), events?.end());
  const announce = (i: number) => {
    const h = handles[i], f = (v: number) => v.toFixed(2);
    events?.select?.(`${h.label} (x ${f(h.p[0])}, y ${f(h.p[1])}, z ${f(h.p[2])} m)`);
  };
  canvas.addEventListener('keydown', (e) => {
    const key = e.key;
    if ((key === 'n' || key === 'N') && handles.length) {
      e.preventDefault();
      const n = handles.length;
      select(key === 'N' ? (sel < 0 ? n - 1 : (sel + n - 1) % n) : (sel + 1) % n);
      return announce(sel);
    }
    if (sel >= 0) {
      const step = e.shiftKey ? 0.01 : 0.05;
      const d: V3 = [key === 'ArrowRight' ? step : key === 'ArrowLeft' ? -step : 0, key === 'ArrowUp' ? step : key === 'ArrowDown' ? -step : 0, key === 'PageUp' ? step : key === 'PageDown' ? -step : 0];
      if (key === 'Enter' || key === 'Escape') {
        e.preventDefault();
        commit();
        if (key === 'Escape') select(-1);
        return;
      }
      if (!d[0] && !d[1] && !d[2]) return;
      e.preventDefault();
      e.stopImmediatePropagation(); // the arrows move the node, not the camera
      const h = handles[sel], axis = d[0] ? 'x' : d[1] ? 'y' : 'z';
      if (!h.axes.includes(axis)) return void events?.select?.(tr('{no}: este nó não se move em {eixo}', '{no}: this node does not move along {eixo}', { no: h.label, eixo: axis }));
      keyMoved = true;
      events?.move(sel, [h.p[0] + d[0], h.p[1] + d[1], h.p[2] + d[2]]);
      return announce(sel);
    }
    if (key === '+' || key === '=' || key === '-' || key === '0') {
      e.preventDefault();
      if (key === '0') return place(controls.target.clone(), home(built?.box ?? new THREE.Box3()));
      const k = key === '-' ? 1.2 : 1 / 1.2;
      if (camera === ortho) (ortho.zoom /= k), ortho.updateProjectionMatrix(), render();
      else camera.position.sub(controls.target).multiplyScalar(k).add(controls.target), controls.update();
    }
  }, true); // capture: runs before OrbitControls' own key handler
  canvas.addEventListener('blur', commit);
  controls.listenToKeyEvents(canvas);

  const ray = new THREE.Raycaster();
  // building tools: a click lands on the work plane z = pickZ (snapped to a node within 12 px, else to the 5 cm grid)
  let pick: ((p: V3) => void) | undefined;
  let pickZ = 0;
  const planeGrid = new THREE.GridHelper(1, 1);
  planeGrid.visible = false;
  const marker = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshBasicMaterial({ depthTest: false }));
  marker.visible = false;
  marker.renderOrder = 2;
  scene.add(planeGrid, marker, crack);
  canvas.addEventListener('pointerdown', (e) => {
    const rc = canvas.getBoundingClientRect();
    const from = e.button === 0 && roomy() && cube.hit(e.clientX - rc.left, e.clientY - rc.top, rc.width, rc.height);
    if (from) return lookFrom(from);
    const ndc = new THREE.Vector2(((e.clientX - rc.left) / rc.width) * 2 - 1, -((e.clientY - rc.top) / rc.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    if (pick && e.button === 0) {
      const near = handles.find((h) => {
        const s = new THREE.Vector3(...h.p).applyMatrix4(handleRoot.matrixWorld).project(camera);
        return Math.hypot(((s.x - ndc.x) * rc.width) / 2, ((s.y - ndc.y) * rc.height) / 2) < 12;
      });
      if (near) return pick(near.p);
      const hit = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -pickZ), new THREE.Vector3());
      if (hit) pick([Math.round(hit.x / 0.05) * 0.05, Math.max(0, Math.round(hit.y / 0.05) * 0.05), pickZ]);
      return;
    }
    if (tc.axis) return; // on the gizmo: TransformControls handles it
    const hit = handles.length ? ray.intersectObjects(nodeGroup.children)[0] : undefined;
    if (hit) return select(nodeGroup.children.indexOf(hit.object));
    if (e.button === 0 && e.isPrimary) down = { x: e.clientX, y: e.clientY, ndc }; // a part click, unless it turns into an orbit drag
  });
  let down: { x: number; y: number; ndc: THREE.Vector2 } | undefined;
  let onPart: ((key: string | undefined) => void) | undefined;
  let hl = new Set<string>(), hide = new Set<string>();
  // the stress map: one small texture per part, laid from end to end along it (uv1)
  let stress: Map<string, number[]> | undefined, alone = false; // alone: one part's map, the others keep their materials
  const heats = new Map<string, { mat: THREE.MeshBasicMaterial; tex: THREE.DataTexture }>();
  const COLD = new THREE.MeshBasicMaterial({ color: 0x9a9f9f, toneMapped: false }); // not checked: weights, the stone
  function heatOf(key: string, u: number[]) {
    let h = heats.get(key);
    if (!h || h.tex.image.width !== u.length) {
      const tex = new THREE.DataTexture(new Uint8Array(4 * u.length), u.length, 1);
      (tex.channel = 1), (tex.magFilter = tex.minFilter = THREE.LinearFilter), (tex.colorSpace = THREE.SRGBColorSpace);
      heats.set(key, (h = { tex, mat: new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, side: THREE.DoubleSide }) }));
    }
    const px = h.tex.image.data as Uint8Array;
    u.forEach((x, i) => px.set([...heat(x).match(/\d+/g)!.map(Number), 255], 4 * i));
    h.tex.needsUpdate = true;
    return h.mat;
  }
  canvas.addEventListener('pointercancel', () => (down = undefined));
  canvas.addEventListener('pointerup', (e) => {
    const d = down;
    down = undefined;
    if (!d || !onPart || !built?.r || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) return;
    ray.setFromCamera(d.ndc, camera);
    const hit = ray.intersectObjects(built.machine.children, false).find((h) => h.object.userData.key && h.object.visible);
    onPart(hit?.object.userData.key);
  });
  // the material a part shows now: selected, broken, technical, cut (its own one is kept in userData.mat)
  function paint() {
    hlMat.emissiveIntensity = badMat.emissiveIntensity = style === 'tech' ? 1 : 0.4; // the technical sheet has no lights
    built?.machine.children.forEach((o) => {
      const obj = o as THREE.Mesh | THREE.Line;
      const key = o.userData.key as string | undefined;
      if (!key) return;
      o.traverse((c) => c.layers.set(hide.has(key) ? 1 : 0)); // hidden: a layer neither the camera nor the clicks see
      o.userData.mat ??= obj.material;
      const tech = style !== 'tech' ? o.userData.mat : o.userData.rope ? techRope : techMat;
      const u = stress?.get((o.userData.heat as string | undefined) ?? key);
      obj.material = showBroken && broken!.keys.has(key) ? badMat : stress && !o.userData.long && (u || !alone) ? (u ? heatOf((o.userData.heat as string | undefined) ?? key, u) : COLD) : hl.has(key) ? hlMat : tech;
      o.children.forEach((c) => (c.visible = c.userData.cap ? !!section : style === 'tech' || (!!stress && !alone)));
    });
    const planes = section ? [plane] : null;
    built?.machine.traverse((o) => {
      const mat = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (o.userData.key && mat) mat.clippingPlanes = planes;
    });
    capMat.clippingPlanes = edgeMat.clippingPlanes = planes;
  }
  function placeCut() {
    if (!section || !built) return;
    const { min, max } = built.box, a = section.axis, k = min[a] + section.at * (max[a] - min[a]);
    plane.normal.set(0, 0, 0)[a] = -1; // keep what is below the cut
    plane.constant = k;
  }
  function lookFrom(dir: THREE.Vector3) {
    const d = camera === ortho ? ortho.userData.half / ortho.zoom / HALF : camera.position.distanceTo(controls.target);
    const v = dir.clone().normalize();
    if (Math.abs(v.y) > 0.999) v.z += 1e-4; // straight down: the shot still flies to the right
    place(controls.target.clone(), v.multiplyScalar(d));
    render();
  }

  // a solid part, with its edges (Technical style) and its inside (cuts) ready to show
  function part(g: THREE.BufferGeometry, mat: THREE.Material, group: THREE.Group) {
    const mesh = new THREE.Mesh(g, mat);
    mesh.castShadow = mesh.receiveShadow = true;
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!, pos = g.getAttribute('position'), end = new Float32Array(2 * pos.count).fill(0.5);
    for (let i = 0; i < pos.count; i++) end[2 * i] = (pos.getX(i) - min.x) / (max.x - min.x || 1);
    g.setAttribute('uv1', new THREE.BufferAttribute(end, 2));
    const cap = new THREE.Mesh(g, capMat);
    cap.userData.cap = true;
    mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(g, 40), edgeMat), cap);
    mesh.children.forEach((c) => ((c.visible = false), (c.raycast = () => {})));
    group.add(mesh);
    return mesh;
  }
  // a rope whose ends move every frame; ropes thinner than a pixel or so are drawn (and picked) a bit thicker
  function rope(look: Look, span: number, group: THREE.Group, mat: THREE.Material = surface(look)) {
    const rad = Math.max((look.sec.d ?? 0.012) / 2, 0.0007 * span);
    const g = new THREE.CylinderGeometry(rad, rad, 1, 8, 1, true);
    const obj = new THREE.Mesh(g, mat);
    obj.castShadow = true;
    obj.userData.rope = true;
    const A = new THREE.Vector3(), B = new THREE.Vector3(), d = new THREE.Vector3(), at = new THREE.Vector3();
    obj.raycast = (rc, out) => {
      const a = obj.localToWorld(at.set(0, -0.5, 0).clone()), b = obj.localToWorld(at.set(0, 0.5, 0).clone()), p = new THREE.Vector3();
      if (rc.ray.distanceSqToSegment(a, b, p) < (0.006 * span) ** 2) out.push({ distance: rc.ray.origin.distanceTo(p), point: p, object: obj });
    };
    group.add(obj);
    let laid = false;
    return Object.assign((a: V3, b: V3) => {
      A.set(...a); B.set(...b); d.copy(B).sub(A);
      const L = d.length();
      obj.visible = L > 1e-6;
      if (!obj.visible) return;
      obj.position.copy(A).addScaledVector(d, 0.5);
      obj.quaternion.setFromUnitVectors(Y, d.divideScalar(L));
      obj.scale.y = L;
      if (!laid) { // strands at their real pitch, whatever the length
        const uv = g.getAttribute('uv');
        for (let i = 0; i < uv.count; i++) uv.setY(i, (uv.getY(i) * L) / (6 * rad));
        laid = true;
      }
    }, { obj });
  }
  // a bar from a to b with its real section, h kept as upright as the bar allows
  function beam(a: V3, b: V3, look: Look, group: THREE.Group) {
    const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), L = d.length();
    const mesh = part(barGeometry(look.sec, L), surface(look), group);
    mesh.position.copy(A).addScaledVector(d, 0.5);
    const x = d.divideScalar(L), z = new THREE.Vector3().crossVectors(x, Y);
    if (z.lengthSq() < 1e-6) z.set(0, 0, 1);
    else if (z.normalize().z < 0) z.negate();
    mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, new THREE.Vector3().crossVectors(z, x), z));
    return mesh;
  }

  function build(m: Mechanism3, r: Result3, b: Bounds, specs?: SpecOf, follow = false) {
    const span = b.x1 - b.x0, W = 0.08 * span, look = lookOf(m, specs);
    const rail: Look = { finish: 'steel', tone: 0.5, sec: { shape: 'rect', b: 0.004 * span, h: 0.004 * span } }; // tracks aren't sized by the design
    const group = new THREE.Group();
    const ups: ((q: Float64Array) => void)[] = [];
    const q0 = r.frames[0].q;

    // every object below carries the key of the part it draws (b:i, j:i, s:i, p:i): clicks find parts by it
    const tag = (n0: number, key: string) => group.children.slice(n0).forEach((o) => (o.userData.key ??= key));
    m.joints.forEach((j, ji) => {
      const n0 = group.children.length;
      drawJoint(j, ji);
      tag(n0, `j:${ji}`);
      if (j.kind === 'slider' || j.kind === 'floor') group.children.slice(n0).forEach((o) => (o.userData.long = true));
    });
    function drawJoint(j: Mechanism3['joints'][number], ji: number) {
      if ((j.kind === 'floor' && j.debris) || (j.gone && (j.kind === 'rope' || j.kind === 'cam'))) return;
      const key = `j:${ji}`;
      if (j.kind === 'pin' && j.b === 'ground') {
        // axle along the pin's axis (tilted pins too), an A-frame under each end; the machine's own axle gets the whole frame
        const s = specs?.(key, 'frame'), half = Math.max(0.02 * span, (gapOf(s) * j.pb[1]) / 2);
        const ends = [-half, half].map((k): V3 => [j.pb[0] + k * j.axisB[0], j.pb[1] + k * j.axisB[1], j.pb[2] + k * j.axisB[2]]) as [V3, V3];
        frameMembers(ends, s, ji === m.axle).forEach((x, k) => Object.assign(beam(x.a, x.b, look(key, 'frame'), group).userData, { key: `f:${ji}`, heat: `f:${ji}:${k}` }));
        beam(...(ends.map((e, k) => add(e, j.axisB.map((v) => (k ? 1 : -1) * 0.012 * span * v) as V3)) as [V3, V3]), look(key), group); // the axle sticks out a little
      } else if (j.kind === 'slider') {
        const k = span / Math.hypot(...j.dir);
        for (const z of [-0.6 * W, 0.6 * W])
          beam([j.origin[0] - k * j.dir[0], Math.max(0, j.origin[1] - k * j.dir[1]), j.origin[2] + z], [j.origin[0] + k * j.dir[0], j.origin[1] + k * j.dir[1], j.origin[2] + z], rail, group);
      } else if ((j.kind === 'pin' || j.kind === 'weld') && j.b !== 'ground' && m.bodies[j.a].shape.kind === 'disk' && (j.pa[0] || j.pa[1])) {
        // hanger of a hinged counterweight: a bar from the box's center to the hinge, riding with the counterweight
        const bar = beam([0, 0, 0], j.pa, look(key), group), at = bar.position.toArray() as V3, turn = bar.quaternion.clone(), a = j.a;
        ups.push((q) => (bar.position.set(...world(q, a, at)), bar.quaternion.set(q[7 * a + 4], q[7 * a + 5], q[7 * a + 6], q[7 * a + 3]).multiply(turn)));
      } else if (j.kind === 'roller') {
        beam([j.at[0], 0, j.at[2]], j.at, look(key, 'frame'), group);
        const roll = part(new THREE.CylinderGeometry(0.006 * span, 0.006 * span, W, 24), surface(rail), group);
        roll.rotation.x = Math.PI / 2;
        roll.position.set(...j.at);
      } else if (j.kind === 'floor' && m.bodies[j.a].shape.kind === 'rod') {
        for (const z of [-0.6 * W, 0.6 * W]) beam([b.x0 - span, j.y, z], [b.x1 + span, j.y, z], rail, group); // track the wheels land on
      } else if (j.kind === 'cam') {
        // drum at its current radius; rope off its back side, over the pulley (if any) and down to the counterweight
        const drum = part(new THREE.CylinderGeometry(1, 1, 0.036 * span, 40), surface({ finish: 'wood', tone: 0.3, sec: {} }), group);
        drum.quaternion.setFromUnitVectors(Y, new THREE.Vector3(...j.axis));
        const toDrum = rope(look(key), span, group), down = rope(look(key), span, group);
        if (j.over) beam([j.over[0], 0, j.over[2] - 0.03 * span], [j.over[0], j.over[1], j.over[2] - 0.03 * span], look(key, 'tower'), group).userData.heat = `t:${ji}`; // pulley post, beside the rope
        ups.push((q) => {
          const hub = world(q, j.b, j.hub);
          const { r: rad } = camRope(j, (j.dir ?? 1) * (j.theta0 - twist({ q, v: q }, j.b, 'ground', j.axis))); // twist reads only q
          drum.position.set(...hub);
          drum.scale.set(rad, 1, rad);
          const cw = world(q, j.a, [0, 0, 0]);
          const side: V3 = [hub[0] - (j.dir ?? 1) * rad, hub[1], hub[2]];
          if (j.over) toDrum(side, j.over), down([cw[0], j.over[1], cw[2]], cw);
          else toDrum(side, cw), down(cw, cw);
        });
      } else if (j.kind === 'rope' && j !== m.joints[m.sling]) {
        const set = rope(look(key), span, group);
        ups.push((q) => set(world(q, j.a, j.pa), world(q, j.b, j.pb)));
      }
    }
    (m.springs ?? []).forEach((sp, i) => {
      // a coil stretched between its ends
      const a0 = world(q0, sp.body, sp.local), L0 = Math.max(1e-3, Math.hypot(a0[0] - sp.anchor[0], a0[1] - sp.anchor[1], a0[2] - sp.anchor[2])), R = 0.008 * span, n = Math.min(40, Math.max(6, Math.round(L0 / (1.2 * R))));
      const helix = new THREE.CatmullRomCurve3(Array.from({ length: 10 * n + 1 }, (_, k) => new THREE.Vector3(R * Math.cos((k * Math.PI) / 5), (k / (10 * n) - 0.5) * L0, R * Math.sin((k * Math.PI) / 5))));
      const coil = new THREE.Mesh(new THREE.TubeGeometry(helix, 10 * n, 0.18 * R, 6), surface({ finish: 'steel', tone: 0.2, sec: {} }));
      coil.castShadow = true;
      coil.userData.key = `s:${i}`;
      group.add(coil);
      const d = new THREE.Vector3(), an = new THREE.Vector3(...sp.anchor);
      ups.push((q) => {
        d.set(...world(q, sp.body, sp.local)).sub(an);
        const L = d.length();
        coil.position.copy(an).addScaledVector(d, 0.5);
        coil.quaternion.setFromUnitVectors(Y, d.normalize());
        coil.scale.y = L / L0;
      });
    });
    (m.loads ?? []).forEach((l, i) => { // an arrow whose head touches the point it pushes
      const R = 0.0035 * span, arrow = part(new THREE.LatheGeometry([[0, 0], [3 * R, -9 * R], [R, -9 * R], [R, -34 * R], [0, -34 * R]].map(([x, y]) => new THREE.Vector2(x, y)), 16), new THREE.MeshStandardMaterial({ color: 0xc2410c, side: THREE.DoubleSide }), group);
      arrow.userData.key = `l:${i}`;
      arrow.quaternion.setFromUnitVectors(Y, new THREE.Vector3(...l.F).normalize());
      ups.push((q) => void arrow.position.set(...world(q, l.body, l.local)));
    });
    (m.pulls ?? []).forEach((pl, i) => {
      const set = rope(look(`p:${i}`), span, group); // crew rope
      set.obj.userData.key = `p:${i}`;
      ups.push((q) => {
        const a = world(q, pl.body, pl.local);
        set(a, [a[0], 0, a[2]]);
      });
    });

    m.bodies.forEach((bd, i) => {
      if (i === m.projectile) return;
      const key = `b:${i}`, lk = look(key);
      const mesh = bd.shape.kind === 'rod' ? part(barGeometry(lk.sec, bd.shape.length), surface(lk), group)
        : i === m.counterweight ? crate(bd, group) : part(new THREE.SphereGeometry(bd.shape.radius, 32, 20), surface(lk), group);
      mesh.userData.key = key;
      ups.push((q) => (mesh.position.set(q[7 * i], q[7 * i + 1], q[7 * i + 2]), mesh.quaternion.set(q[7 * i + 4], q[7 * i + 5], q[7 * i + 6], q[7 * i + 3])));
    });
    const ps = m.bodies[m.projectile].shape;
    const prad = Math.max(ps.kind === 'disk' ? ps.radius : 0.1, 0.004 * span);
    const proj = part(new THREE.SphereGeometry(prad, 24, 16), surface(look(`b:${m.projectile}`)), group);
    proj.userData.key = `b:${m.projectile}`;
    // sling: two cords to a leather pouch cupping the stone's far side
    const sling = m.joints[m.sling], slingKey = `j:${m.sling}`;
    const cords = [-1, 1].map(() => rope(look(slingKey), span, group));
    const pouch = new THREE.Mesh(new THREE.SphereGeometry(1.07 * prad, 20, 8, 0, 2 * Math.PI, 0, 1.25), leather);
    pouch.castShadow = true;
    pouch.userData.rope = true;
    group.add(pouch);
    const slingParts = [pouch, ...cords.map((c) => c.obj)];
    slingParts.forEach((o) => (o.userData.key = slingKey));
    const dir = new THREE.Vector3();

    // the stone's path so far: a band that grows with the shot (the dashed line ahead is the rest of the flight)
    const trailT: number[] = [], pts: number[] = [], P0 = 7 * m.projectile;
    if (r.release) {
      for (const f of r.frames) if (f.t < r.release.t) trailT.push(f.t), pts.push(f.q[P0], f.q[P0 + 1], f.q[P0 + 2]);
      r.flight.forEach((p, k) => (k % 10 === 0 || k === r.flight.length - 1) && (trailT.push(r.release!.t + k * 1e-3), pts.push(...p)));
    }
    const trail = trailT.length > 1 ? new Line2(new LineGeometry().setPositions(pts), trailMat) : undefined;
    if (trail) (trail.frustumCulled = false), (trail.userData.aux = true), group.add(trail);

    const update = (q: Float64Array, t: number) => {
      ups.forEach((u) => u(q));
      const released = r.release && t >= r.release.t;
      const P = 7 * m.projectile;
      const p: V3 = released ? flightPos(r, t) : [q[P], q[P + 1], q[P + 2]];
      proj.position.set(...p);
      const held = !released && sling.kind === 'rope' && !sling.gone;
      slingParts.forEach((o) => (o.visible = held));
      if (held) {
        const other = sling.a === m.projectile ? { b: sling.b, p: sling.pb } : { b: sling.a as number | 'ground', p: sling.pa };
        const tip = world(q, other.b, other.p);
        dir.set(p[0] - tip[0], p[1] - tip[1], p[2] - tip[2]).normalize();
        pouch.position.copy(proj.position);
        pouch.quaternion.setFromUnitVectors(Y, dir);
        cords.forEach((set, k) => set(tip, [p[0], p[1], p[2] + (k ? prad : -prad)]));
      }
      if (!trail) return;
      let n = 0;
      while (trailT[n + 1] <= t + 1e-9) n++;
      trail.geometry.instanceCount = n;
    };
    update(q0, 0);
    group.rotation.y = m.aim ?? 0; // aimed machine: it and its flight turn together, the ground grid doesn't
    const box = new THREE.Box3(); // the machine alone: rails, trail and flight left out
    group.updateMatrixWorld(true);
    group.children.forEach((o) => o !== trail && o.visible && !o.userData.long && box.expandByObject(o));
    const size = Math.max(2 * span, 1.2 * r.range + span);
    const step = 10 ** Math.round(Math.log10(span / 4)); // ~1 m for full-size machines
    const grid = new THREE.GridHelper(size, Math.min(200, Math.round(size / step)), css('--line'), css('--line'));
    fade(grid);
    grid.position.x = b.x0 - 0.5 * span + size / 2;
    const root = new THREE.Group();
    root.add(group, grid);
    if (m.aim) { // the target line (world x), so the aim reads at a glance
      const tl = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(b.x0, 0.002 * span, 0), new THREE.Vector3(b.x0 + size, 0.002 * span, 0)]), wire.muted);
      root.add(tl);
    }
    handleRoot.rotation.y = m.aim ?? 0;

    if (r.release) {
      const g = new THREE.BufferGeometry().setFromPoints(r.flight.map((p) => new THREE.Vector3(...p)));
      const line = new THREE.Line(g, flightMat);
      line.computeLineDistances();
      group.add(line);
      flightMat.dashSize = flightMat.gapSize = 0.01 * span;
    }

    // recenter on every build, keeping the user's orbit angle (not while a node is being edited: the view would slide
    // under the cursor); reset the distance only if the machine changed size a lot
    if ((sel >= 0 || follow) && span0) return { m, r, group: root, machine: group, update, box, grid };
    const c = box.getCenter(new THREE.Vector3());
    stage.fit(c, span);
    if (!span0 || span / span0 > 1.5 || span0 / span > 1.5) {
      span0 = span;
      persp.near = 0.005 * span;
      place(c, home(box));
    } else {
      camera.position.add(c.clone().sub(controls.target)); // same angle, distance and zoom
      controls.target.copy(c);
      controls.update();
    }
    return { m, r, group: root, machine: group, update, box, grid };
  }

  // a cube with the mass's real volume
  function crate(bd: Mechanism3['bodies'][number], group: THREE.Group) {
    const rad = (bd.shape as { radius: number }).radius, s = CUBE * rad;
    return part(new THREE.BoxGeometry(s, s, s), surface(cwLook(bd.mass, rad)), group);
  }
  // the grid gives the scale: faint over the ground, plain on the technical sheet
  function fade(grid: THREE.GridHelper) {
    grid.material.transparent = true;
    grid.material.opacity = style === 'real' ? 0.25 : 1;
  }
  function sizeTo() {
    const w = canvas.clientWidth, h = cssHeight(canvas), size = renderer.getSize(new THREE.Vector2());
    if (size.x !== w || size.y !== h) renderer.setSize(w, h, false), lens();
  }
  // forget the machine on screen (its materials are shared)
  function drop() {
    if (!built) return;
    scene.remove(built.group);
    built.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    built = undefined;
  }

  return {
    // follow: the same shot going on with other pieces (something broke): the camera stays where it is
    draw(m: Mechanism3, r: Result3, t: number, b: Bounds, specs?: SpecOf, follow = false) {
      if (!canvas.clientWidth) return; // hidden
      sizeTo();
      for (const k of ['ink', 'muted', 'accent'] as const) wire[k].color.set(css(`--${k}`));
      techMat.color.set(css('--raised')), techRope.color.set(css('--muted')), edgeMat.color.set(css('--ink')), capMat.color.set(css('--accent')), trailMat.color.set(css('--accent'));
      flightMat.color.set(css('--accent'));
      nodeMat.color.set(css('--accent'));
      hlMat.color.set(css('--accent'));
      hlMat.emissive.set(css('--accent'));
      badMat.color.set(css('--danger')), badMat.emissive.set(css('--danger'));
      if (built?.m !== m || built.r !== r) {
        drop();
        built = build(m, r, b, specs, follow);
        scene.add(built.group);
        placeCut();
        paint();
      }
      const dtF = r.frames.length > 1 ? r.frames[1].t - r.frames[0].t : 1;
      shown = { q: r.frames[Math.min(r.frames.length - 1, Math.round(t / dtF))].q, t };
      built.update(shown.q, t);
      const now = !!broken && t >= broken.t - 1e-9;
      if (now !== showBroken) (showBroken = now), paint();
      crack.visible = now && broken!.body !== undefined;
      if (crack.visible) crack.position.set(...world(shown.q, broken!.body!, [broken!.x ?? 0, 0, 0])).applyAxisAngle(new THREE.Vector3(0, 1, 0), m.aim ?? 0), crack.scale.setScalar(0.012 * (span0 || 10));
      render();
    },
    // utilization by drawing key (structure.ts stressOf), or undefined for the parts' own finishes
    setStress(s: Map<string, number[]> | undefined, one = false) {
      if (!s && !stress) return;
      (stress = s), (alone = one);
      paint();
    },
    // the part that breaks at time t (red from then on; a ball where a bar cracks), or undefined
    setBroken(b: { keys: string[]; t: number; body?: number; x?: number } | undefined) {
      broken = b && { ...b, keys: new Set(b.keys) };
    },
    // The machine's solid parts in its cocked pose (stone in place), for CAD or a 3D printer: glTF binary in meters,
    // or binary STL in millimeters (STL has no units; CAD and slicers read mm). Ropes, flight path, grid, nodes left out.
    async exportModel(format: 'glb' | 'stl'): Promise<Blob | undefined> {
      if (!built?.r) return undefined; // a sketch still being built has no machine to export
      const keep = hl, map = stress;
      stress = undefined;
      const was = style;
      style = 'real';
      hl = new Set(); // the file gets the parts' own colors, not the selection's
      paint();
      built.update(built.r.frames[0].q, 0);
      built.machine.updateMatrixWorld(true);
      const solid = new THREE.Group();
      built.machine.traverse((o) => {
        if (!(o as THREE.Mesh).isMesh || !o.visible || !o.layers.isEnabled(0) || o.userData.rope || o.userData.aux || o.userData.cap) return;
        const c = (o as THREE.Mesh).clone(false);
        c.matrixAutoUpdate = false;
        c.matrix.copy(o.matrixWorld);
        solid.add(c);
      });
      hl = keep;
      stress = map;
      style = was;
      paint();
      if (shown) built.update(shown.q, shown.t), render(); // back to what was on screen
      if (format === 'stl') {
        solid.scale.setScalar(1000);
        solid.matrixAutoUpdate = true;
        solid.updateMatrixWorld(true);
        const data = new STLExporter().parse(solid, { binary: true });
        return new Blob([data.buffer as ArrayBuffer], { type: 'model/stl' });
      }
      const glb = await new GLTFExporter().parseAsync(solid, { binary: true });
      return new Blob([glb as ArrayBuffer], { type: 'model/gltf-binary' });
    },
    // A sketch that doesn't compile yet (still being built): its parts as drawn, no physics.
    drawSketch(sk: Sketch, b: Bounds) {
      drop();
      sizeTo();
      const span = b.x1 - b.x0;
      const group = new THREE.Group();
      const z = (o: { z?: Partial<Record<string, number>> }, k: string) => o.z?.[k] ?? 0;
      sk.bodies.forEach((bd, i) => {
        if (bd.kind === 'rod') {
          const A: V3 = [bd.a[0], bd.a[1], z(bd, 'a')], B: V3 = [bd.b[0], bd.b[1], z(bd, 'b')], L = Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]);
          if (L < 1e-6) return;
          const mat = barMat(bd.spec?.mat);
          beam(A, B, { finish: mat.metal ? 'steel' : 'wood', tone: 0.4, sec: hasSection(bd.spec) ? bd.spec! : squareOf(bd.mass, mat.rho, L) }, group);
        } else part(new THREE.SphereGeometry(bd.r, 24, 16), surface(massLook(bd.mass, bd.r)), group).position.set(bd.c[0], bd.c[1], z(bd, 'c'));
        group.children.at(-1)!.userData.key = `b:${i}`;
      });
      for (const j of sk.joints) if (j.kind === 'rope') rope(ropeLook(j.spec), span, group)([j.pa[0], j.pa[1], z(j, 'pa')], [j.pb[0], j.pb[1], z(j, 'pb')]);
      const size = 3 * span;
      const grid = new THREE.GridHelper(size, Math.round(size / 0.5), css('--line'), css('--line'));
      grid.position.x = (b.x0 + b.x1) / 2;
      fade(grid);
      const root = new THREE.Group();
      root.add(group, grid);
      built = { m: undefined as unknown as Mechanism3, r: undefined as unknown as Result3, group: root, machine: group, update: () => {}, box: new THREE.Box3().setFromObject(group), grid };
      scene.add(root);
      placeCut();
      paint();
      if (!span0) {
        const c = new THREE.Vector3((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, 0);
        span0 = span;
        stage.fit(c, span);
        place(c, home(built.box));
      }
      render();
    },
    // building mode: clicks go to `on` (undefined: back to orbiting/moving nodes); the work plane z shows as a grid
    setPick(on: ((p: V3) => void) | undefined, z = 0, span = 10) {
      pick = on;
      pickZ = z;
      controls.enableRotate = !on; // left-drag would turn the view under the click; zoom and pan stay
      planeGrid.visible = !!on;
      if (on) {
        const g = new THREE.GridHelper(2 * span, Math.round((2 * span) / 0.5), css('--accent'), css('--line'));
        planeGrid.geometry.dispose();
        planeGrid.geometry = g.geometry;
        planeGrid.material = g.material;
        planeGrid.rotation.x = Math.PI / 2; // the vertical x–y plane at depth z
        planeGrid.position.set(controls.target.x, span, z);
        (planeGrid.material as THREE.Material).opacity = 0.35;
        (planeGrid.material as THREE.Material).transparent = true;
      }
      render();
    },
    // the first point of a two-click tool (rod, rope)
    setMarker(p: V3 | undefined, size = 0.05) {
      marker.visible = !!p;
      if (p) marker.position.set(...p), marker.scale.setScalar(size), (marker.material as THREE.MeshBasicMaterial).color.set(css('--accent'));
      render();
    },
    // landing scatter on the ground (undefined: clear); the camera flies over to it
    setScatter(pts: [number, number][] | undefined, s?: Scatter) {
      scatterGroup.children.forEach((o) => (o as THREE.Mesh).geometry.dispose());
      scatterGroup.clear();
      if (!pts || !s) return render();
      const lift = 0.02;
      const dots = new THREE.Points(
        new THREE.BufferGeometry().setFromPoints(pts.map(([x, z]) => new THREE.Vector3(x, lift, z))),
        new THREE.PointsMaterial({ color: css('--accent'), size: 6, sizeAttenuation: false }),
      );
      scatterGroup.add(dots);
      for (const k of [1, 2]) {
        const ring = Array.from({ length: 65 }, (_, i) => {
          const t = (i / 64) * 2 * Math.PI, u = k * s.axes[0] * Math.cos(t), v = k * s.axes[1] * Math.sin(t);
          return new THREE.Vector3(s.mean[0] + u * Math.cos(s.angle) - v * Math.sin(s.angle), lift, s.mean[1] + u * Math.sin(s.angle) + v * Math.cos(s.angle));
        });
        scatterGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(ring), k === 1 ? wire.accent : wire.muted));
      }
      const c = new THREE.Vector3(s.mean[0], 0, s.mean[1]);
      const d = Math.max(8, 5 * s.axes[0]);
      place(c, new THREE.Vector3(-0.5, 0.9, 0.6).multiplyScalar(d));
      render();
    },
    // where a point of the machine is on screen, px
    project(p: V3): [number, number] {
      const s = new THREE.Vector3(...p).applyMatrix4(handleRoot.matrixWorld).project(camera);
      return [((s.x + 1) / 2) * canvas.clientWidth, ((1 - s.y) / 2) * cssHeight(canvas)];
    },
    setViewListener: (f: () => void) => (onView = f),
    // back to the default view of the machine
    recenter() {
      if (!built) return;
      place(built.box.getCenter(new THREE.Vector3()), home(built.box));
      render();
    },
    // look at the machine from a direction, keeping the distance
    lookFrom: (x: number, y: number, z: number) => lookFrom(new THREE.Vector3(x, y, z)),
    setOrtho(on: boolean) {
      const d = camera.position.clone().sub(controls.target);
      if (camera === ortho) d.setLength(ortho.userData.half / ortho.zoom / HALF);
      camera = on ? ortho : persp;
      controls.object = camera as THREE.PerspectiveCamera;
      tc.camera = camera as THREE.PerspectiveCamera; // its types only know this one; it handles both
      place(controls.target.clone(), d);
      render();
    },
    setStyle(s: Style3) {
      style = s;
      if (built) fade(built.grid);
      paint();
      render();
    },
    // cut the machine across an axis, at 0…1 of its size (undefined: whole)
    setSection(s: { axis: 'x' | 'y' | 'z'; at: number } | undefined) {
      section = s;
      placeCut();
      paint();
      render();
    },
    // a click on a part (no drag) reports its key; an empty spot reports undefined
    setPartListener(cb: ((key: string | undefined) => void) | undefined) {
      onPart = cb;
    },
    // keys of the selected part, drawn in the accent color
    highlight(keys: string[]) {
      hl = new Set(keys);
      paint();
      render();
    },
    // keys of the parts not to show; the exported model leaves them out too
    setHidden(keys: Set<string>) {
      hide = keys;
      paint();
      render();
    },
    // show draggable nodes (undefined: none, e.g. while a shot plays). Keeps the selection when the list keeps its length.
    setHandles(list: Handle3[] | undefined, on?: HandleEvents) {
      const keep = list && list.length === handles.length ? sel : -1;
      handles = list ?? [];
      events = on;
      nodeGroup.children.forEach((o) => (o as THREE.Mesh).geometry.dispose());
      nodeGroup.clear();
      const rad = 0.0055 * (span0 || 10);
      for (const h of handles) {
        const s = new THREE.Mesh(new THREE.SphereGeometry(rad, 16, 12), nodeMat);
        s.renderOrder = 1;
        s.position.set(...h.p);
        nodeGroup.add(s);
      }
      if (keep >= 0 && !tc.dragging) proxy.position.set(...handles[keep].p); // snap the gizmo to where the design really went (clamped values)
      if (keep !== sel || keep < 0) select(keep);
      else render();
    },
  };
}
export type View3d = ReturnType<typeof createView3d>;
