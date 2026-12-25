// What surrounds the machine in the 3D view: sky, ground, sun, and the view cube in the corner.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { css, FONT } from './charts';
import { tr } from './i18n';
import { pattern } from './materials3d';

export type Style3 = 'real' | 'tech';

export function createStage(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromScene(new RoomEnvironment(), 0.04).texture; // something for the metal to reflect
  pm.dispose();
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0005;
  const hemi = new THREE.HemisphereLight(0xffffff, 0x777766, 1);
  const map = pattern('ground')!;
  map.repeat.set(1000, 1000);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ map, roughness: 1, envMapIntensity: 0.3, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(sun, sun.target, hemi, ground);
  const sky = document.createElement('canvas');
  sky.width = 4;
  sky.height = 256;
  let skyTex: THREE.CanvasTexture | undefined;
  let last = '';
  return {
    // colors follow the page's theme; a parallel camera has no horizon, so it gets a plain backdrop
    look(style: Style3, span: number, ortho: boolean) {
      const bg = css('--bg'), key = `${style}${bg}${span}${ortho}`;
      if (key === last) return;
      last = key;
      const real = style === 'real', c = new THREE.Color(bg), dark = c.r + c.g + c.b < 0.5;
      const [top, haze, soil] = dark ? ['#0e1a2c', '#35465a', '#5a6052'] : ['#6fa3cf', '#dfe8ea', '#a3a18c'];
      if (real) {
        const g = sky.getContext('2d')!, gr = g.createLinearGradient(0, 0, 0, 256);
        gr.addColorStop(0, top); gr.addColorStop(0.5, haze); gr.addColorStop(1, haze);
        g.fillStyle = gr;
        g.fillRect(0, 0, 4, 256);
        skyTex?.dispose(); // three.js keeps the converted sky of a texture it has seen: a new theme needs a new one
        skyTex = new THREE.CanvasTexture(sky);
        skyTex.colorSpace = THREE.SRGBColorSpace;
        skyTex.mapping = THREE.EquirectangularReflectionMapping;
      }
      scene.background = !real ? new THREE.Color(bg) : ortho ? new THREE.Color(haze) : skyTex!;
      scene.fog = real && !ortho ? new THREE.Fog(haze, 6 * span, 60 * span) : null;
      scene.environment = real ? env : null;
      scene.environmentIntensity = dark ? 0.35 : 0.6;
      ground.visible = real;
      ground.material.color.set(soil);
      ground.scale.setScalar(4000);
      sun.intensity = real ? (dark ? 2 : 2.6) : 0;
      hemi.intensity = real ? (dark ? 0.5 : 0.9) : 0;
    },
    // the shadow map covers the machine and what it throws around it
    fit(center: THREE.Vector3, span: number) {
      sun.target.position.copy(center);
      sun.position.copy(center).add(new THREE.Vector3(-0.8, 1.7, 1.1).multiplyScalar(span));
      const s = sun.shadow.camera;
      s.left = s.bottom = -span; s.right = s.top = span;
      s.near = 0.1 * span; s.far = 5 * span;
      s.updateProjectionMatrix();
      sun.shadow.normalBias = 0.002 * span;
    },
  };
}

// --- view cube: turns with the camera; a click on a face looks at the machine from that side
export const CUBE_PX = 96;
export function createCube() {
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
  const names = [tr('Frente', 'Front'), tr('Trás', 'Back'), tr('Topo', 'Top'), tr('Base', 'Bottom'), tr('Direita', 'Right'), tr('Esquerda', 'Left')]; // +x −x +y −y +z −z; the shot flies along +x
  const mats = names.map(() => new THREE.MeshBasicMaterial());
  const cube = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mats);
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(cube.geometry), new THREE.LineBasicMaterial());
  scene.add(cube, edges);
  const ray = new THREE.Raycaster();
  let last = '';
  function colors() {
    const key = css('--raised') + css('--ink');
    if (key === last) return;
    last = key;
    edges.material.color.set(css('--muted'));
    mats.forEach((m, i) => {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d')!;
      g.fillStyle = css('--raised'); g.fillRect(0, 0, 128, 128);
      g.fillStyle = css('--ink'); g.font = `600 30px ${FONT}`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(names[i], 64, 66, 118);
      m.map?.dispose();
      m.map = new THREE.CanvasTexture(c);
      m.map.colorSpace = THREE.SRGBColorSpace;
      m.needsUpdate = true;
    });
  }
  return {
    render(renderer: THREE.WebGLRenderer, main: THREE.Camera, w: number) {
      colors();
      cam.position.set(0, 0, 3.6).applyQuaternion(main.quaternion);
      cam.quaternion.copy(main.quaternion);
      const auto = renderer.autoClear;
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.setViewport(w - CUBE_PX - 6, 6, CUBE_PX, CUBE_PX);
      renderer.render(scene, cam);
      renderer.setViewport(0, 0, w, renderer.getSize(new THREE.Vector2()).y);
      renderer.autoClear = auto;
    },
    // the direction to look from, or undefined when (x, y), in px from the canvas's corner, misses the cube
    hit(x: number, y: number, w: number, h: number): THREE.Vector3 | undefined {
      const nx = ((x - (w - CUBE_PX - 6)) / CUBE_PX) * 2 - 1, ny = -(((y - (h - CUBE_PX - 6)) / CUBE_PX) * 2 - 1);
      if (Math.abs(nx) > 1 || Math.abs(ny) > 1) return undefined;
      cam.updateMatrixWorld();
      ray.setFromCamera(new THREE.Vector2(nx, ny), cam);
      return ray.intersectObject(cube)[0]?.face?.normal.clone();
    },
  };
}
