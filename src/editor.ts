// Free editor: tools on the machine canvas + property panel for the selection.
import { tr } from './i18n';
import { br } from './labels';
import { css, cssHeight, fitCanvas, FONT } from './charts';
import type { Vec } from './physics/model';
import { drawArrow, drawBar, drawBox, drawGround, painter, segDist, view, type Bounds, type View } from './render';
import { barMat, hasSection } from './materials';
import { squareOf } from './solids';
import { pushOf } from './assembly';
import { allPoints, analyze, attachments, camDir, compile, detachedJoints, removeBody, type SBody, type Sketch } from './sketch';

export type Tool = 'select' | 'rod' | 'disk' | 'projectile' | 'cw' | 'pin' | 'weld' | 'rope' | 'hslider' | 'vslider' | 'pull' | 'foot' | 'spike' | 'roller' | 'floor' | 'spring' | 'cam' | 'load';
export const TOOLS: [Tool, string, string][] = [
  ['select', tr('Selecionar', 'Select'), tr('Clique para selecionar; arraste pontos (pontos coincidentes andam juntos). Del apaga, Ctrl+Z desfaz.', 'Click to select; drag points (coincident points move together). Del deletes, Ctrl+Z undoes.')],
  ['rod', tr('Barra', 'Bar'), tr('Arraste de uma ponta à outra para criar uma barra (braço, haste).', 'Drag from one end to the other to create a bar (arm, hanger).')],
  ['disk', tr('Massa', 'Mass'), tr('Clique para criar uma massa (disco).', 'Click to create a mass (disk).')],
  ['projectile', tr('Projétil', 'Projectile'), tr('Clique para criar o projétil. Perto do chão, ele fica apoiado na calha.', 'Click to create the projectile. Near the ground, it rests on the trough.')],
  ['cw', tr('Contrapeso', 'Counterweight'), tr('Clique para criar o contrapeso: sua queda é a energia de entrada.', 'Click to create the counterweight: its drop is the input energy.')],
  ['pin', tr('Pino', 'Pin'), tr('Clique num ponto: sobre 1 corpo prende ao chão (eixo); sobre 2, articula os dois mais recentes.', 'Click a point: over 1 body it pins to the ground (axle); over 2, it hinges the two newest.')],
  ['weld', tr('Solda', 'Weld'), tr('Clique num ponto sobre 2 corpos para uni-los rigidamente.', 'Click a point over 2 bodies to join them rigidly.')],
  ['rope', tr('Corda', 'Rope'), tr('Arraste de um corpo (ou do chão) a outro. A corda que toca o projétil é a funda.', 'Drag from one body (or the ground) to another. The rope that touches the projectile is the sling.')],
  ['hslider', tr('Trilho horiz.', 'Horiz. track'), tr('Clique num ponto de um corpo: ele passa a correr num trilho horizontal.', 'Click a point on a body: it will run on a horizontal track.')],
  ['vslider', tr('Trilho vert.', 'Vert. track'), tr('Clique num ponto de um corpo: ele passa a correr numa guia vertical.', 'Click a point on a body: it will run on a vertical guide.')],
  ['foot', tr('Pé', 'Foot'), tr('Clique na ponta de um corpo encostada no chão: ela fica presa por espinhos (não escorrega), mas pode descolar se for puxada para cima.', 'Click the end of a body resting on the ground: spikes hold it (no sliding), but it can lift off if pulled up.')],
  ['pull', tr('Equipe', 'Crew'), tr('Clique num ponto de um corpo: uma equipe puxa uma corda dali para baixo (tração humana). Ajuste força e curso no painel.', 'Click a point on a body: a crew pulls a rope down from there (human traction). Set force and stroke in the panel.')],
  ['spike', tr('Espetos', 'Spikes'), tr('Clique num ponto de um corpo, no ar: onde ele tocar o chão, os espetos cravam (não escorrega, pode descolar). É a perna do walking arm.', 'Click a point on a body, in the air: where it touches the ground, the spikes dig in (no sliding, can lift off). It is the walking arm\'s leg.')],
  ['roller', tr('Rolete', 'Roller'), tr('Clique sobre uma barra: um rolete fixo passa a apoiá-la por baixo. Ela desliza sobre ele e pode levantar (F2K).', 'Click on a bar: a fixed roller will support it from below. The bar slides over it and can lift (F2K).')],
  ['floor', tr('Chão', 'Ground'), tr('Clique num ponto de um corpo: ele não desce abaixo de uma altura (padrão: o chão). Para rodas que pousam num trilho, ajuste a altura no painel.', 'Click a point on a body: it will not go below a given height (default: the ground). For wheels that land on a track, set the height in the panel.')],
  ['load', tr('Carga', 'Load'), tr('Clique num ponto de um corpo: uma força constante passa a agir ali. Ajuste valor e direção no painel.', 'Click a point on a body: a constant force acts there. Set its value and direction in the panel.')],
  ['spring', tr('Mola', 'Spring'), tr('Arraste de um ponto de um corpo até a âncora fixa. A mola puxa k·(esticado − livre) enquanto esticada. Ajuste k e o comprimento livre no painel.', 'Drag from a point on a body to the fixed anchor. The spring pulls k·(stretched − free) while stretched. Set k and the free length in the panel.')],
  ['cam', tr('Tambor', 'Drum'), tr('Clique sobre a barra no centro do tambor (o eixo do braço): a corda do contrapeso se desenrola dele em espiral, do raio inicial ao final (MURLIN, roda). Precisa de um contrapeso.', 'Click on the bar at the drum\'s center (the arm\'s axle): the counterweight rope unwinds from it in a spiral, from the start radius to the end radius (MURLIN, wheel). Needs a counterweight.')],
];

export const FREE_BOUNDS: Bounds = { x0: -10, x1: 10, y0: -0.5, y1: 12 };
const SNAP_PX = 10;
const GRID = 0.05;

type Sel = { type: 'body' | 'joint'; i: number } | undefined;

export function createEditor(o: {
  canvas: HTMLCanvasElement;
  toolbar: HTMLElement;
  panel: HTMLElement;
  status: HTMLElement;
  onChange: () => void;
  active: () => boolean; // the canvas is shared with the presets
  onView: () => void; // zoom changed while a shot is displayed
  hidden: () => Set<string>; // keys not to draw or pick
  onSelect?: (key: string | undefined) => void; // b:i / j:i of the sketch: the part card shows it
}) {
  let sk: Sketch;
  let tool: Tool = 'select';
  let sel: Sel;
  let v: View;
  // followers: joint points elsewhere on a body being reshaped, kept at the same spot along it
  type Follower = { group: Vec[]; body: number; t: number; off: Vec };
  let drag: { from: Vec; to: Vec; moving?: Vec[]; followers?: Follower[] } | undefined;
  let bounds: Bounds = { ...FREE_BOUNDS };
  let pan: { x: number; y: number } | undefined; // last pointer position, screen px
  const undo: string[] = [];

  const snapshot = () => (undo.push(JSON.stringify(sk)), undo.length > 50 && undo.shift());
  const changed = () => (draw(), renderPanel(), o.onChange());

  // --- geometry helpers ---
  const tol = () => SNAP_PX / v.s;
  const d2 = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  // existing point > grid node, except near a rod: there the point lands ON the rod (a diagonal rod falls between grid
  // nodes, and a joint snapped off it would read as a loose connection); a grid node already on the rod is kept
  const snap = (p: Vec, exclude: Vec[] = []): Vec => {
    let best: Vec | undefined;
    for (const q of allPoints(sk)) if (!exclude.includes(q) && d2(p, q) < tol() && (!best || d2(p, q) < d2(p, best))) best = q;
    if (best) return [best[0], best[1]];
    const grid: Vec = [Math.round(p[0] / GRID) * GRID, Math.max(0, Math.round(p[1] / GRID) * GRID)];
    let foot: Vec | undefined;
    let bd = tol();
    for (const b of sk.bodies) {
      if (b.kind !== 'rod' || exclude.includes(b.a) || exclude.includes(b.b)) continue; // not onto the rod being reshaped
      if (segDist(grid, b.a, b.b) <= 0.005) return grid;
      const ab: Vec = [b.b[0] - b.a[0], b.b[1] - b.a[1]];
      const t = Math.max(0, Math.min(1, ((p[0] - b.a[0]) * ab[0] + (p[1] - b.a[1]) * ab[1]) / (ab[0] ** 2 + ab[1] ** 2 || 1)));
      const q: Vec = [b.a[0] + t * ab[0], b.a[1] + t * ab[1]];
      if (d2(p, q) < bd) (bd = d2(p, q)), (foot = q);
    }
    return foot ?? grid;
  };
  const bodiesAt = (p: Vec) =>
    sk.bodies.map((b, i) => [b, i] as const)
      .filter(([b, i]) => !o.hidden().has(`b:${i}`) && (b.kind === 'rod' ? segDist(p, b.a, b.b) < tol() : d2(p, b.c) <= b.r + tol()))
      .map(([, i]) => i);
  const jointAt = (p: Vec) =>
    sk.joints.findIndex((j, i) => !o.hidden().has(`j:${i}`) && (j.kind === 'rope' ? segDist(p, j.pa, j.pb) < tol() : d2(p, j.at) < tol()));
  const eventPos = (e: PointerEvent): Vec => {
    const r = o.canvas.getBoundingClientRect();
    return v.W(e.clientX - r.left, e.clientY - r.top);
  };

  // --- drawing ---
  function draw() {
    const { g, w, h } = fitCanvas(o.canvas);
    if (!w) return; // hidden (3D view on): a zero-width view would make the grid loop forever
    v = view(w, h, bounds);
    const { line, disk } = painter(g, v);
    const ink = css('--ink');
    const muted = css('--muted');
    const accent = css('--accent');
    const grid = css('--line');
    g.clearRect(0, 0, w, h);
    g.lineCap = 'round';
    const [x0, y1] = v.W(0, 0);
    const [x1, y0] = v.W(w, h);
    const step = [0.1, 0.5, 1, 5, 10, 50, 100].find((k) => k * v.s >= 14) ?? 500; // keep grid lines ≥14 px apart
    for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) line([x, Math.max(0, y0)], [x, y1], grid, 1);
    for (let y = step; y <= y1; y += step) line([x0, y], [x1, y], grid, 1);
    drawGround(g, v, w, muted);
    g.fillStyle = muted;
    g.font = '11px ' + FONT;
    g.textAlign = 'right';
    g.fillText(tr('grade de {n} m · roda = zoom · arraste o fundo = mover', '{n} m grid · wheel = zoom · drag the background = pan', { n: br(step) }), w - 8, h - 8); // the status note sits on the left
    g.textAlign = 'left';

    const isSel = (type: 'body' | 'joint', i: number) => sel?.type === type && sel.i === i;
    const hid = (key: string) => o.hidden().has(key);
    sk.joints.forEach((j, i) => {
      if (hid(`j:${i}`)) return;
      const c = isSel('joint', i) ? accent : muted;
      if (j.kind === 'rope') line(j.pa, j.pb, isSel('joint', i) ? accent : ink, 1.5, [5, 4]);
      if (j.kind === 'spring') line(j.at, j.anchor, c, 2, [2, 3]);
      if (j.kind === 'floor') line([j.at[0] - 0.4, j.y], [j.at[0] + 0.4, j.y], c, 3, [6, 4]);
      if (j.kind === 'cam') {
        const cw = sk.bodies[j.a];
        const hang: Vec = cw.kind === 'disk' ? cw.c : [(cw.a[0] + cw.b[0]) / 2, (cw.a[1] + cw.b[1]) / 2];
        g.strokeStyle = c; g.lineWidth = 2;
        g.beginPath(); g.arc(...v.P(j.at), j.r0 * v.s, 0, 2 * Math.PI); g.stroke();
        const side: Vec = [j.at[0] - camDir(j.at, j.over ? j.over[0] : hang[0]) * j.r0, j.at[1]];
        if (j.over) (line(side, j.over, ink, 1.5), line(j.over, [hang[0], j.over[1]], ink, 1.5), line([hang[0], j.over[1]], hang, ink, 1.5));
        else line(side, hang, ink, 1.5);
      }
      if (j.kind === 'slider') {
        const k = 30 / Math.hypot(...j.dir);
        line([j.at[0] - k * j.dir[0], j.at[1] - k * j.dir[1]], [j.at[0] + k * j.dir[0], j.at[1] + k * j.dir[1]], c, 2, [8, 6]);
      }
    });
    sk.bodies.forEach((b, i) => {
      if (hid(`b:${i}`)) return;
      const c = isSel('body', i) ? accent : ink;
      const wide = isSel('body', i) ? 3 : 1;
      if (b.kind === 'rod') {
        const mat = barMat(b.spec?.mat), L = Math.max(1e-6, Math.hypot(b.b[0] - b.a[0], b.b[1] - b.a[1]));
        drawBar(g, v, b.a, b.b, { finish: !mat.metal ? 'wood' : b.spec?.mat?.startsWith('al-') ? 'alu' : 'steel', tone: 0, sec: hasSection(b.spec) ? b.spec! : squareOf(b.mass, mat.rho, L) }, c, wide);
      } else if (b.role === 'counterweight') drawBox(g, v, b.c, 0, b.mass, b.r, c, wide);
      else disk(b.c, b.r, b.role === 'projectile' ? accent : c);
      if (b.kind === 'disk' && isSel('body', i)) {
        g.strokeStyle = accent; g.lineWidth = 2;
        g.beginPath(); g.arc(...v.P(b.c), Math.max(3, b.r * v.s) + 4, 0, 2 * Math.PI); g.stroke();
      }
    });
    // loose connections: dashed red ring where the joint point misses its body
    const loose = new Set(detachedJoints(sk));
    g.strokeStyle = css('--danger');
    g.lineWidth = 2;
    g.setLineDash([4, 3]);
    for (const i of loose) for (const [pt] of attachments(sk.joints[i])) {
      g.beginPath(); g.arc(...v.P(pt), 11, 0, 2 * Math.PI); g.stroke();
    }
    g.setLineDash([]);
    sk.joints.forEach((j, i) => {
      if (hid(`j:${i}`)) return;
      if (j.kind === 'pull') { // crew rope: dashed line down to the ground, ends at the stroke limit
        line(j.at, [j.at[0], 0], accent, 2, [3, 4]);
        line([j.at[0] - 0.15, Math.max(0, j.at[1] - j.stroke)], [j.at[0] + 0.15, Math.max(0, j.at[1] - j.stroke)], accent, 2);
        return;
      }
      if (j.kind === 'load') return drawArrow(g, v, j.at, pushOf(1, j.angle), accent, isSel('joint', i) ? 4 : 2);
      if (j.kind === 'rope' || j.kind === 'slider' || j.kind === 'floor') return;
      const [x, y] = v.P(j.at);
      g.strokeStyle = isSel('joint', i) ? accent : ink;
      g.fillStyle = css('--bg');
      g.lineWidth = 2;
      if (j.kind === 'foot' || j.kind === 'spike') { // three spikes pointing down (foot: into the ground; spike: still in the air)
        for (const dx of [-6, 0, 6]) { g.beginPath(); g.moveTo(x + dx - 3, y); g.lineTo(x + dx, y + 7); g.lineTo(x + dx + 3, y); g.stroke(); }
        return;
      }
      if (j.kind === 'roller') { // fixed roller on a post
        line([j.at[0], 0], j.at, muted, 3);
        g.beginPath(); g.arc(x, y + 6, 6, 0, 2 * Math.PI); g.fill(); g.stroke();
        return;
      }
      if (j.kind === 'spring' || j.kind === 'cam') { g.beginPath(); g.arc(x, y, 4, 0, 2 * Math.PI); g.fill(); g.stroke(); return; }
      if (j.kind === 'stop') { // resting contact: small wedge
        g.beginPath(); g.moveTo(x - 6, y + 4); g.lineTo(x + 6, y + 4); g.lineTo(x, y - 5); g.closePath(); g.fill(); g.stroke();
        return;
      }
      if (j.kind === 'weld') { g.fillRect(x - 5, y - 5, 10, 10); g.strokeRect(x - 5, y - 5, 10, 10); }
      else { g.beginPath(); g.arc(x, y, 5, 0, 2 * Math.PI); g.fill(); g.stroke(); }
      if (j.b === 'ground') { // ground pin: little A-frame
        line(j.at, [j.at[0] - j.at[1] * 0.5, 0], muted, 3);
        line(j.at, [j.at[0] + j.at[1] * 0.5, 0], muted, 3);
      }
    });
    if (drag && (tool === 'rod' || tool === 'rope' || tool === 'spring')) line(drag.from, drag.to, accent, tool === 'rod' ? 6 : 1.5, tool === 'rod' ? [] : tool === 'rope' ? [5, 4] : [2, 3]);
  }

  // Joint points on bodies whose handle is moving (e.g. the axle in the middle of an arm whose tip is dragged).
  function followersOf(moving: Vec[]): Follower[] {
    const reshaped = new Set(sk.bodies.flatMap((b, i) => ((b.kind === 'rod' ? [b.a, b.b] : [b.c]).some((q) => moving.includes(q)) ? [i] : [])));
    const out: Follower[] = [];
    const taken = new Set<Vec>(moving);
    for (const j of sk.joints) for (const [pt, bi] of attachments(j)) {
      if (bi === 'ground' || !reshaped.has(bi) || taken.has(pt)) continue;
      const group = allPoints(sk).filter((q) => !taken.has(q) && d2(q, pt) < 1e-6);
      group.forEach((q) => taken.add(q));
      const b = sk.bodies[bi];
      if (b.kind === 'rod') {
        const ab: Vec = [b.b[0] - b.a[0], b.b[1] - b.a[1]];
        const t = ((pt[0] - b.a[0]) * ab[0] + (pt[1] - b.a[1]) * ab[1]) / (ab[0] ** 2 + ab[1] ** 2 || 1);
        out.push({ group, body: bi, t, off: [0, 0] });
      } else out.push({ group, body: bi, t: 0, off: [pt[0] - b.c[0], pt[1] - b.c[1]] });
    }
    return out;
  }

  // --- pointer ---
  o.canvas.addEventListener('pointerdown', (e) => {
    if (!sk || o.canvas.dataset.mode !== 'edit') return;
    const p = eventPos(e);
    const s = snap(p);
    o.canvas.setPointerCapture(e.pointerId);
    if (e.button === 1) return void (e.preventDefault(), (pan = { x: e.clientX, y: e.clientY })); // middle button pans with any tool
    if (tool === 'select') {
      const near = allPoints(sk).filter((q) => d2(q, p) < tol());
      if (!near.length && jointAt(p) < 0 && !bodiesAt(p).length) {
        pan = { x: e.clientX, y: e.clientY }; // empty background: pan
        sel = undefined;
        draw(); renderPanel();
        return;
      }
      if (near.length) {
        const anchor = near[0];
        const moving = allPoints(sk).filter((q) => d2(q, anchor) < 1e-6);
        snapshot();
        drag = { from: [anchor[0], anchor[1]], to: s, moving, followers: followersOf(moving) };
      }
      const j = jointAt(p);
      const b = bodiesAt(p).at(-1);
      sel = j >= 0 ? { type: 'joint', i: j } : b !== undefined ? { type: 'body', i: b } : undefined;
      draw(); renderPanel();
      return;
    }
    if (tool === 'rod' || tool === 'rope' || tool === 'spring') { drag = { from: s, to: s }; return; }

    snapshot();
    const hits = bodiesAt(s);
    const add = (b: SBody) => { sk.bodies.push(b); sel = { type: 'body', i: sk.bodies.length - 1 }; };
    const named = (base: string) => `${base} ${sk.bodies.filter((b) => b.name.startsWith(base)).length + 1}`;
    if (tool === 'disk') add({ kind: 'disk', name: named('massa'), c: s, r: 0.3, mass: 100 });
    else if (tool === 'cw') add({ kind: 'disk', name: 'contrapeso', c: s, r: 0.45, mass: 1000, role: 'counterweight' });
    else if (tool === 'projectile') {
      sk.bodies.forEach((b) => b.kind === 'disk' && b.role === 'projectile' && delete b.role); // only one projectile
      add({ kind: 'disk', name: 'projétil', c: s[1] < 0.3 ? [s[0], 0.1] : s, r: 0.1, mass: 10, role: 'projectile' });
    } else if (tool === 'pin' || tool === 'weld') {
      if (!hits.length || (tool === 'weld' && hits.length < 2)) { undo.pop(); o.status.textContent = tool === 'weld' ? tr('A solda precisa de 2 corpos no ponto.', 'A weld needs 2 bodies at the point.') : tr('Clique sobre um corpo.', 'Click on a body.'); return; }
      const [b, a] = hits.length >= 2 ? hits.slice(-2) : ['ground' as const, hits[0]];
      sk.joints.push(tool === 'pin' ? { kind: 'pin', at: s, a, b, ...(b === 'ground' ? { mu: 0.1, radius: 0.05 } : {}) } : { kind: 'weld', at: s, a, b });
      sel = { type: 'joint', i: sk.joints.length - 1 };
    } else if (tool === 'hslider' || tool === 'vslider') {
      if (!hits.length) { undo.pop(); o.status.textContent = tr('Clique sobre um corpo.', 'Click on a body.'); return; }
      sk.joints.push({ kind: 'slider', a: hits.at(-1)!, at: s, dir: tool === 'hslider' ? [1, 0] : [0, 1] });
      sel = { type: 'joint', i: sk.joints.length - 1 };
    } else if (tool === 'load') {
      if (!hits.length) { undo.pop(); o.status.textContent = tr('Clique sobre um corpo.', 'Click on a body.'); return; }
      sk.joints.push({ kind: 'load', a: hits.at(-1)!, at: s, force: 1000, angle: -90 });
      sel = { type: 'joint', i: sk.joints.length - 1 };
    } else if (tool === 'foot') {
      if (!hits.length || s[1] > 0.05) { undo.pop(); o.status.textContent = tr('O pé precisa ficar sobre um corpo, rente ao chão (até 5 cm).', 'The foot must be on a body, close to the ground (up to 5 cm).'); return; }
      sk.joints.push({ kind: 'foot', a: hits.at(-1)!, at: [s[0], 0] });
      sel = { type: 'joint', i: sk.joints.length - 1 };
    } else if (tool === 'spike' || tool === 'floor') {
      if (!hits.length) { undo.pop(); o.status.textContent = tr('Clique sobre um corpo.', 'Click on a body.'); return; }
      const a = hits.at(-1)!;
      const b = sk.bodies[a];
      if (tool === 'floor' && b.kind === 'disk' && b.role === 'projectile') { undo.pop(); o.status.textContent = tr('O projétil já tem a calha (o chão sob ele).', 'The projectile already has the trough (the ground under it).'); return; }
      // a disk is held at its center, its rim resting on the ground; any other point simply can't go below ground
      if (tool === 'floor') sk.joints.push(b.kind === 'disk' ? { kind: 'floor', a, at: [b.c[0], b.c[1]], y: b.r } : { kind: 'floor', a, at: s, y: 0 });
      else sk.joints.push({ kind: 'spike', a, at: s });
      sel = { type: 'joint', i: sk.joints.length - 1 };
    } else if (tool === 'roller' || tool === 'cam') {
      const a = hits.filter((i) => sk.bodies[i].kind === 'rod').at(-1);
      const cw = sk.bodies.findIndex((b) => b.kind === 'disk' && b.role === 'counterweight');
      if (a === undefined || (tool === 'cam' && cw < 0)) { undo.pop(); o.status.textContent = a === undefined ? tr('Clique sobre uma barra.', 'Click on a bar.') : tr('Crie antes o contrapeso: é ele que pende da corda do tambor.', 'Create the counterweight first: it is what hangs from the drum\'s rope.'); return; }
      if (tool === 'roller') sk.joints.push({ kind: 'roller', a, at: s });
      else {
        const c = sk.bodies[cw] as Extract<SBody, { kind: 'disk' }>;
        // spiral sized so the rope runs out as the counterweight reaches the ground (same rule as the presets)
        sk.joints.push({ kind: 'cam', a: cw, b: a, at: s, r0: 0.8, r1: 0.2, span: Math.max(0.1, (2 * (c.c[1] - c.r)) / (0.8 + 0.2)) });
        // past the spiral's end the rope keeps paying out: the counterweight must land on the ground, as in the presets
        if (!sk.joints.some((j) => j.kind === 'floor' && j.a === cw)) sk.joints.push({ kind: 'floor', a: cw, at: [c.c[0], c.c[1]], y: c.r });
      }
      sel = { type: 'joint', i: sk.joints.length - 1 };
    } else if (tool === 'pull') {
      if (!hits.length) { undo.pop(); o.status.textContent = tr('Clique sobre um corpo para prender a corda da equipe.', 'Click on a body to tie the crew\'s rope.'); return; }
      // ~40 people × 200 N; stroke limited by how far the rope point can come down
      sk.joints.push({ kind: 'pull', a: hits.at(-1)!, at: s, force: 8000, stroke: Math.min(2, Math.max(0.1, s[1] - 0.1)) });
      sel = { type: 'joint', i: sk.joints.length - 1 };
    }
    changed();
  });

  o.canvas.addEventListener('pointermove', (e) => {
    if (pan) {
      const dx = (e.clientX - pan.x) / v.s;
      const dy = (e.clientY - pan.y) / v.s;
      bounds = { x0: bounds.x0 - dx, x1: bounds.x1 - dx, y0: bounds.y0 + dy, y1: bounds.y1 + dy };
      pan = { x: e.clientX, y: e.clientY };
      return draw();
    }
    if (!drag) return;
    drag.to = snap(eventPos(e), drag.moving);
    if (drag.moving) for (const q of drag.moving) (q[0] = drag.to[0]), (q[1] = drag.to[1]);
    for (const f of drag.followers ?? []) {
      const b = sk.bodies[f.body];
      const at: Vec = b.kind === 'rod' ? [b.a[0] + f.t * (b.b[0] - b.a[0]), b.a[1] + f.t * (b.b[1] - b.a[1])] : [b.c[0] + f.off[0], b.c[1] + f.off[1]];
      for (const q of f.group) (q[0] = at[0]), (q[1] = at[1]);
    }
    draw();
  });

  o.canvas.addEventListener('pointerup', () => {
    pan = undefined;
    if (!drag) return;
    const { from, to, moving } = drag;
    drag = undefined;
    if (moving) return changed();
    if (d2(from, to) < 0.05) return draw();
    snapshot();
    if (tool === 'rod') {
      sk.bodies.push({ kind: 'rod', name: `barra ${sk.bodies.filter((b) => b.kind === 'rod').length + 1}`, a: from, b: to, mass: Math.round(12 * d2(from, to)) });
      sel = { type: 'body', i: sk.bodies.length - 1 };
    } else if (tool === 'spring') {
      const a = bodiesAt(from).at(-1);
      if (a === undefined) { undo.pop(); o.status.textContent = tr('Comece a mola sobre um corpo e termine na âncora fixa.', 'Start the spring on a body and end it at the fixed anchor.'); return draw(); }
      sk.joints.push({ kind: 'spring', a, at: from, anchor: to, k: 7000, rest: +(0.5 * d2(from, to)).toFixed(2) });
      sel = { type: 'joint', i: sk.joints.length - 1 };
    } else {
      const a = bodiesAt(from).at(-1) ?? 'ground';
      const b = bodiesAt(to).at(-1) ?? 'ground';
      if (a === b) { undo.pop(); o.status.textContent = tr('A corda precisa ligar dois corpos diferentes (ou um corpo ao chão).', 'The rope must link two different bodies (or a body to the ground).'); return draw(); }
      // keep body (not ground) on side a
      sk.joints.push(a === 'ground' ? { kind: 'rope', a: b as number, pa: to, b: a, pb: from } : { kind: 'rope', a, pa: from, b, pb: to });
      sel = { type: 'joint', i: sk.joints.length - 1 };
    }
    changed();
  });

  // wheel zoom anchored at the cursor: scaling the bounds about the cursor's world point keeps it still on screen
  o.canvas.addEventListener('wheel', (e) => {
    if (!sk || !o.active()) return;
    e.preventDefault();
    const r = o.canvas.getBoundingClientRect();
    const vv = view(o.canvas.clientWidth, cssHeight(o.canvas), bounds);
    const [px, py] = vv.W(e.clientX - r.left, e.clientY - r.top);
    const f = Math.exp(e.deltaY * 0.0015);
    const span = (bounds.x1 - bounds.x0) * f;
    if (span < 0.5 || span > 2000) return;
    bounds = { x0: px + (bounds.x0 - px) * f, x1: px + (bounds.x1 - px) * f, y0: py + (bounds.y0 - py) * f, y1: py + (bounds.y1 - py) * f };
    if (o.canvas.dataset.mode === 'edit') draw();
    else o.onView();
  }, { passive: false });
  o.canvas.addEventListener('auxclick', (e) => e.button === 1 && e.preventDefault());

  // frame the whole sketch (plus the ground near it) with a 1 m margin
  function fit() {
    const pts = allPoints(sk);
    const rad = Math.max(0, ...sk.bodies.map((b) => (b.kind === 'disk' ? b.r : 0)));
    if (!pts.length) return void (bounds = { ...FREE_BOUNDS });
    const xs = pts.map((q) => q[0]);
    const ys = pts.map((q) => q[1]);
    const m = 1 + rad;
    bounds = { x0: Math.min(...xs) - m, x1: Math.max(...xs) + m, y0: Math.min(0, ...ys) - 0.5, y1: Math.max(...ys) + m };
  }

  window.addEventListener('keydown', (e) => {
    if (o.canvas.dataset.mode !== 'edit' || (e.target as HTMLElement).closest('input,select,textarea')) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel) (e.preventDefault(), deleteSel());
  });
  function undoLast() {
    if (!undo.length) return false;
    sk = JSON.parse(undo.pop()!);
    sel = undefined;
    changed();
    return true;
  }

  function deleteSel() {
    if (!sel) return;
    snapshot();
    if (sel.type === 'body') removeBody(sk, sel.i);
    else sk.joints.splice(sel.i, 1);
    sel = undefined;
    changed();
  }

  // --- side panel ---
  // grouped with a visible caption; the help line of the chosen tool shows in the status below (no hover needed)
  const GROUPS: [string, Tool[]][] = [
    [tr('Peças', 'Parts'), ['select', 'rod', 'disk', 'projectile', 'cw']],
    [tr('Juntas, cordas e energia', 'Joints, ropes and energy'), ['pin', 'weld', 'rope', 'spring', 'cam', 'pull', 'load']],
    [tr('Apoios e contatos', 'Supports and contacts'), ['hslider', 'vslider', 'foot', 'spike', 'roller', 'floor']],
  ];
  const btn = ([t, label, help]: (typeof TOOLS)[number]) => `<button type="button" class="ghost" data-tool="${t}" aria-pressed="false" title="${help}">${label}</button>`;
  o.toolbar.innerHTML = GROUPS.map(([g, ts]) => `<div class="tg" role="group" aria-label="${g}"><span>${g}</span>${ts.map((t) => btn(TOOLS.find((x) => x[0] === t)!)).join('')}</div>`).join('');
  o.toolbar.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).dataset.tool as Tool | undefined;
    if (!t) return;
    tool = t;
    o.toolbar.querySelectorAll('button').forEach((b) => (b.classList.toggle('on', b.dataset.tool === t), b.setAttribute('aria-pressed', String(b.dataset.tool === t))));
    o.status.textContent = TOOLS.find((x) => x[0] === t)![2];
  });

  const field = (label: string, key: string, value: number, step = 'any') =>
    `<label>${label}<input type="number" step="${step}" data-k="${key}" value="${+value.toPrecision(6)}"></label>`;

  function renderPanel() {
    const html = `<h2>${tr('Disparo', 'Shot')}</h2>` + field(tr('Ângulo de liberação (°)', 'Release angle (°)'), 'g.releaseDeg', sk.releaseDeg) + field(tr('Densidade do ar (kg/m³)', 'Air density (kg/m³)'), 'g.airDensity', sk.airDensity) +
      field(tr('Coef. de arrasto Cd', 'Drag coefficient Cd'), 'g.dragCd', sk.dragCd) + field(tr('Atrito na calha μ', 'Trough friction μ'), 'g.troughMu', sk.troughMu) +
      field(tr('Massa da funda: bolsa + cordas (kg)', 'Sling mass: pouch + ropes (kg)'), 'g.slingMass', sk.slingMass ?? 0) +
      field(tr('Restituição dos impactos (e)', 'Restitution of impacts (e)'), 'g.restitution', sk.restitution ?? 0);
    o.panel.innerHTML = html;
    validate();
    o.onSelect?.(sel && `${sel.type === 'body' ? 'b' : 'j'}:${sel.i}`);
  }

  o.panel.addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement;
    const k = el.dataset.k;
    if (!k) return;
    snapshot();
    const num = Number(el.value);
    if (k.startsWith('g.')) {
      if (Number.isFinite(num)) (sk as unknown as Record<string, number>)[k.slice(2)] = num;
    }
    changed();
  });

  function validate() {
    try {
      const { dof, redundant } = analyze(compile(sk));
      const msg = dof <= 0 ? tr('⚠ Travado: o mecanismo não consegue se mover.', '⚠ Locked: the mechanism cannot move.') : dof > 1 ? tr('✓ {n} graus de liberdade.', '✓ {n} degrees of freedom.', { n: dof }) : tr('✓ 1 grau de liberdade.', '✓ 1 degree of freedom.');
      o.status.textContent = msg + (redundant > 0 ? tr(' {n} restrição(ões) redundante(s): o motor tolera, mas as forças nessas juntas ficam ambíguas.', ' {n} redundant constraint(s): the engine tolerates them, but the forces in those joints become ambiguous.', { n: redundant }) : '');
      return dof > 0;
    } catch (err) {
      o.status.textContent = '⚠ ' + (err as Error).message;
      return false;
    }
  }

  return {
    // refit false: keep the zoom (building in 3D)
    set(next: Sketch, refit = true) { sk = next; sel = undefined; undo.length = 0; if (refit) fit(); draw(); renderPanel(); },
    // select a part by key (from the 3D view or the part list); undefined clears
    select(key: string | undefined) {
      const i = key ? +key.slice(2) : -1;
      sel = key && (key[0] === 'b' ? i < sk.bodies.length : i < sk.joints.length) ? { type: key[0] === 'b' ? 'body' : 'joint', i } : undefined;
      draw(); renderPanel();
    },
    // an edit from outside (the part card), undoable with Ctrl+Z
    mutate(fn: () => void) { snapshot(); fn(); changed(); },
    remove: deleteSel,
    undo: undoLast, // false: nothing left to undo here
    canUndo: () => undo.length > 0,
    fit() { fit(); draw(); },
    bounds: () => bounds,
    get: () => sk,
    draw: () => sk && draw(),
    validate,
  };
}
