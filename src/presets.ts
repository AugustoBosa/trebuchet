import { tr } from './i18n';
import { point } from './physics/constraints';
import type { Body, Joint, Mechanism, Vec } from './physics/model';
import { buildFiffer } from './fiffer';
import { initialState } from './physics/solver';
import type { PartSpec } from './materials';

// Parameters a user edits; each preset turns them into a Mechanism.
export const defaults = {
  pivotHeight: 3, // m
  longArm: 5, // pivot → sling hook
  shortArm: 1.25, // pivot → counterweight / rope attachment
  armMass: 60, // kg, uniform beam
  cwMass: 1000,
  cwDensity: 2500, // kg/m³: sets the counterweight's size (stone 2500, iron 7800, lead 11300)
  hingeLength: 1.2, // hinged: hinge → counterweight center
  crewForce: 8000, // N, traction: total crew pull (~40 people × 200 N)
  pullStroke: 2, // m, traction: how far the crew can pull the rope down
  projMass: 10,
  projRadius: 0.1,
  slingLength: 4.5,
  slingMass: 0, // kg, pouch + cords: swings with the stone, stays behind at release (0 = massless sling)
  releaseDeg: 45, // projectile velocity angle at release
  airDensity: 1.225,
  dragCd: 0.47, // sphere
  axleMu: 0.1, // journal friction coeff (greased iron on wood ~0.1)
  axleRadius: 0.05, // m
  troughMu: 0.3, // projectile sliding in the trough
  cockDeg: 45, // whipper: long arm angle above horizontal; walking arm: leg angle off the arm (tuning string)
  legLength: 0.52, // walking arm: axle → spiked foot
  legMass: 0.6, // walking arm: the triangular leg
  pulleyHeight: 6, // MURLIN: fixed pulley at the top of the frame the counterweight hangs from
  camStart: 0.8, // MURLIN / wheel: drum radius where the rope starts unwinding (m)
  camEnd: 0.2, // ... and where it ends, when the counterweight lands
  axleLift: 0.6, // F2K: how far above the track the axle wheels start
  rollerOffset: 0.5, // F2K: fixed roller under the arm, this far from the axle toward the long end
  impactE: 0, // restitution of parts hitting each other or the track (whipper's counterweight on the arm, F2K's wheels): 0 = thud
  rollCrr: 0.003, // wheels on their track (floating arms, F2K roller): rolling resistance (hard wheels on a rail ≈ 0.001–0.005)
  springK: 7000, // spring trebuchet: total stiffness of the springs (N/m)
  springRest: 1.5, // ... and their unstretched length (m), anchored on the ground under the short arm
};
export type Params = typeof defaults;
export type Kind = 'fixed' | 'hinged' | 'floating' | 'traction' | 'whipper' | 'walking' | 'murlin' | 'wheel' | 'f2k' | 'fet' | 'ka' | 'faka' | 'spring' | 'fiffer';

const BASE: (keyof Params)[] = ['pivotHeight', 'longArm', 'shortArm', 'armMass'];
const SHOT: (keyof Params)[] = ['projMass', 'projRadius', 'slingLength', 'slingMass', 'releaseDeg', 'airDensity', 'dragCd', 'axleMu', 'axleRadius', 'troughMu'];

// preset: starting values for kinds whose geometry differs from the shared defaults
export const KINDS: Record<Kind, { label: string; info: string; fields: (keyof Params)[]; preset?: Partial<Params> }> = {
  fixed: {
    label: tr('Contrapeso fixo', 'Fixed counterweight'),
    info: tr('O contrapeso é rígido no braço e cai num arco. Parte da energia vira balanço e rotação do contrapeso, e a eficiência fica em torno de 55–60%.', 'The counterweight is rigid on the arm and falls along an arc. Part of the energy turns into swing and rotation of the counterweight, and efficiency stays around 55–60%.'),
    fields: [...BASE, 'cwMass', 'cwDensity', ...SHOT],
  },
  hinged: {
    label: tr('Contrapeso articulado', 'Hinged counterweight'),
    info: tr('O contrapeso pende de uma articulação e cai quase na vertical, o que tira menos energia do braço. Foi o grande salto medieval (séc. XII–XIII).', 'The counterweight hangs from a hinge and falls almost vertically, which takes less energy away from the arm. It was the great medieval leap (12th–13th centuries).'),
    fields: [...BASE, 'cwMass', 'cwDensity', 'hingeLength', ...SHOT],
  },
  floating: {
    label: tr('Floating arm', 'Floating arm'),
    info: tr('Design moderno: o contrapeso desce numa guia vertical e o eixo rola num trilho horizontal. Quase toda a queda vira energia útil.', 'Modern design: the counterweight drops along a vertical guide and the axle rolls on a horizontal track. Almost the whole drop becomes useful energy.'),
    fields: [...BASE, 'cwMass', 'cwDensity', 'rollCrr', ...SHOT],
  },
  traction: {
    label: tr('Tração humana', 'Traction (human-powered)'),
    info: tr('O antecessor (China, séc. IV a.C. → Europa, séc. VI): uma equipe puxa cordas presas ao braço curto. A energia vem do trabalho da equipe, força × curso.', 'The ancestor (China, 4th century BC → Europe, 6th century): a crew pulls ropes tied to the short arm. The energy comes from the crew\'s work, force × stroke.'),
    fields: [...BASE, 'crewForce', 'pullStroke', ...SHOT],
  },
  whipper: {
    label: tr('Whipper', 'Whipper'),
    info: tr('Variante moderna do articulado: armado com o braço longo apontando para a frente e o contrapeso deitado sobre o braço, acima do eixo. O braço tomba à frente, passa por baixo do eixo e dá a volta (~270° de giro no padrão, contra ~125° do articulado), e o contrapeso cai de cima do eixo até abaixo dele: mais energia pelo mesmo peso. A funda afrouxa e reestica com trancos, e é difícil de ajustar. Pede eixo mais alto que o braço longo. Geometria reconstruída de descrições de construtores (sem desenhos publicados).', 'Modern variant of the hinged type: cocked with the long arm pointing forward and the counterweight lying on the arm, above the axle. The arm tips forward, passes under the axle and comes around (~270° of rotation by default, against ~125° for the hinged), and the counterweight falls from above the axle to below it: more energy for the same weight. The sling goes slack and snaps tight again, and it is hard to tune. It needs an axle higher than the long arm. Geometry reconstructed from builders\' descriptions (no published drawings).'),
    fields: [...BASE, 'cwMass', 'cwDensity', 'hingeLength', 'cockDeg', 'impactE', ...SHOT],
    // reconstructed from build descriptions (no published drawings): 5:1 arm ratio, axle above the long arm's reach
    preset: { pivotHeight: 5, longArm: 4, shortArm: 0.8, armMass: 50, hingeLength: 2, slingLength: 3.5, cockDeg: 45 },
  },
  walking: {
    label: tr('Walking arm', 'Walking arm'),
    info: tr('Design moderno (J. Stapleton): sem estrutura, só o braço e uma perna triangular com espinhos. Armado, fica em pé sobre a ponta do braço longo, contrapeso no topo, com a perna pendurada à frente, presa num ângulo por uma corda de ajuste e com os espinhos no ar. Solto, tomba inteiro para a frente; os espinhos cravam onde tocam o chão, a corda afrouxa e o braço chicoteia por cima da perna plantada: a máquina "anda". Medidas das instruções do próprio autor (máquina do recorde leve de 2018: bola de 85 g a 81 m); ângulo da perna, funda e soltura ajustados pelo otimizador. Contrapeso de ferro (17,5 lb de pesos metálicos, menor que um de pedra e com mais folga do chão). O modelo dá ~69 m neste ajuste, e ainda ~65 m com ±2° na perna, ±3 cm na funda e ±3° na soltura. A diferença para o recorde pode vir da bola, que no real parte de um apoio no braço (aqui parte do chão: a geometria desse apoio não é pública), da plataforma de lançamento (+5 cm de queda) e do arrasto real da bola.', 'Modern design (J. Stapleton): no frame, just the arm and a triangular leg with spikes. Cocked, it stands on the tip of the long arm, counterweight on top, with the leg hanging in front, held at an angle by a tuning string and with the spikes in the air. Released, the whole thing tips forward; the spikes dig in where they touch the ground, the string goes slack and the arm whips over the planted leg: the machine "walks". Dimensions from the author\'s own instructions (the 2018 lightweight record machine: an 85 g ball thrown 81 m); leg angle, sling and release tuned by the optimizer. Iron counterweight (17.5 lb of metal weights, smaller than a stone one and with more ground clearance). The model gives ~69 m at this setting, and still ~65 m with ±2° on the leg, ±3 cm on the sling and ±3° on the release. The gap to the record may come from the ball, which in reality starts from a rest on the arm (here it starts from the ground: the geometry of that rest is not public), from the launch platform (+5 cm of drop) and from the real drag of the ball.'),
    fields: ['longArm', 'shortArm', 'armMass', 'legLength', 'legMass', 'cwMass', 'cwDensity', 'cockDeg', ...SHOT],
    // Stapleton's Instructables (the 2018 lightweight record machine), inches → m: finger 20", counterweight
    // 17.5 lb centered ~17.5" behind the axle, leg 20.5", 1/4" axle bolt, racquetball topped up with water to 3 oz
    preset: {
      // 17.5 lb of metal weights, not stone: iron's smaller counterweight (r ≈ 6 cm vs 9 cm) clears the ground
      longArm: 0.508, shortArm: 0.445, armMass: 0.6, legLength: 0.52, legMass: 0.6, cwMass: 7.94, cwDensity: 7800,
      // leg angle, sling, release: best point that still works ±2°/±3 cm/±3° around it, searched at the UI's 0.5 ms
      // step (≈69 m, ≥64.6 m in that box; with a stone counterweight the same search gives ≈58 m)
      projMass: 0.085, projRadius: 0.0286, slingLength: 0.67, releaseDeg: 37, cockDeg: 27, axleRadius: 0.0032,
    },
  },
  murlin: {
    label: tr('MURLIN', 'MURLIN'),
    info: tr('Design moderno (L. Vance, "Multi-Radius Linear Nodes"): o contrapeso pende de uma polia no alto da estrutura e a corda vai enrolada no eixo do braço sobre "nós" de raio decrescente. No começo o raio grande dá torque para arrancar o braço; no fim o raio pequeno deixa o braço girar rápido enquanto o contrapeso quase para, e quase toda a energia fica no braço. A polia deixa o contrapeso cair de bem acima do eixo. Aqui os nós viram uma espiral contínua (raio linear do início ao fim) e o contrapeso cai na vertical (no real, braço e contrapeso giram em planos diferentes, sem colidir). As plantas do autor não são públicas: geometria reconstruída, braço com metade do articulado padrão.', 'Modern design (L. Vance, "Multi-Radius Linear Nodes"): the counterweight hangs from a pulley at the top of the frame and its rope winds on the arm\'s axle over "nodes" of decreasing radius. At first the large radius gives torque to get the arm moving; at the end the small radius lets the arm spin fast while the counterweight almost stops, and nearly all the energy stays in the arm. The pulley lets the counterweight fall from well above the axle. Here the nodes become a continuous spiral (radius linear from start to end) and the counterweight falls vertically (in reality, arm and counterweight move in different planes without colliding). The author\'s plans are not public: reconstructed geometry, arm half the size of the default hinged one.'),
    fields: [...BASE, 'pulleyHeight', 'camStart', 'camEnd', 'cwMass', 'cwDensity', ...SHOT],
    // drum ≤ half the long arm, end radius ≥ 0.1 m (rope can't wind tighter than the hub); pulley, sling and
    // release from this project's optimizer at those radii (≈318 m vs 225 m for the default hinged with a 5 m arm)
    preset: { longArm: 2.5, shortArm: 0.5, armMass: 30, pulleyHeight: 4.3, camStart: 1.25, camEnd: 0.1, slingLength: 3.8, releaseDeg: 35 },
  },
  wheel: {
    label: tr('Roda (wheel)', 'Wheel'),
    info: tr('Parente do MURLIN sem polia: a corda do contrapeso enrola direto num tambor de raio variável no eixo do braço, e o contrapeso pende embaixo dele. Mesma ideia de "câmbio" (raio grande arranca, raio pequeno acelera), mas a queda fica limitada à altura do eixo. Tambor modelado como espiral de raio linear; contrapeso cai na vertical.', 'A relative of the MURLIN without the pulley: the counterweight rope winds directly on a drum of variable radius on the arm\'s axle, and the counterweight hangs below it. Same "gearbox" idea (large radius starts, small radius speeds up), but the drop is limited to the axle height. Drum modeled as a spiral of linear radius; the counterweight falls vertically.'),
    fields: [...BASE, 'camStart', 'camEnd', 'cwMass', 'cwDensity', ...SHOT],
    preset: { longArm: 2.5, shortArm: 0.5, armMass: 30, camStart: 0.9, camEnd: 0.1, slingLength: 3.8, releaseDeg: 42 }, // optimizer, same bounds as MURLIN
  },
  f2k: {
    label: 'F2K',
    info: tr('Floating Axle Trebuchet 2000: um floating arm cujas rodas do eixo começam erguidas acima do trilho. No início o braço se apoia num rolete fixo e gira sobre ele enquanto o contrapeso desce na guia; quando as rodas pousam no trilho (com tranco), segue como floating arm. Ganha queda extra do contrapeso e alcance; o pouso custa eficiência, e quanto depende da geometria: com o rolete a 0,5 m (padrão) o tranco leva ~13% da energia, com o rolete a 1 m o pouso é suave e a eficiência passa a do floating arm. Só o princípio é documentado (The Hurl): posição do rolete e altura inicial reconstruídas.', 'Floating Axle Trebuchet 2000: a floating arm whose axle wheels start raised above the track. At first the arm rests on a fixed roller and turns over it while the counterweight drops along the guide; when the wheels land on the track (with a jolt), it goes on as a floating arm. It gains extra counterweight drop and range; the landing costs efficiency, and how much depends on the geometry: with the roller at 0.5 m (default) the jolt takes ~13% of the energy, with the roller at 1 m the landing is soft and the efficiency beats the floating arm\'s. Only the principle is documented (The Hurl): roller position and initial height are reconstructed.'),
    fields: [...BASE, 'axleLift', 'rollerOffset', 'cwMass', 'cwDensity', 'rollCrr', 'impactE', ...SHOT],
    // the floating arm's default geometry, so the two compare like for like
    preset: { pivotHeight: defaults.pivotHeight, longArm: defaults.longArm, shortArm: defaults.shortArm, armMass: defaults.armMass, slingLength: defaults.slingLength, releaseDeg: defaults.releaseDeg, axleLift: defaults.axleLift, rollerOffset: defaults.rollerOffset },
  },
  fet: {
    label: tr('FET (tudo flutua)', 'FET (everything floats)'),
    info: tr('Floating Everything Trebuchet: um floating arm sem a guia vertical do contrapeso. Eixo rola no trilho e o contrapeso pende livre da ponta do braço curto; como nada empurra o conjunto na horizontal, o contrapeso pesado cai quase na vertical sozinho, e o braço leve é que se desloca. Mais compacto que o floating arm; no real, mais sujeito a descarrilar.', 'Floating Everything Trebuchet: a floating arm without the counterweight\'s vertical guide. The axle rolls on the track and the counterweight hangs freely from the tip of the short arm; since nothing pushes the assembly horizontally, the heavy counterweight falls almost vertically by itself, and it is the light arm that moves. More compact than the floating arm; in reality, more prone to derailing.'),
    fields: [...BASE, 'cwMass', 'cwDensity', 'rollCrr', ...SHOT],
  },
  ka: {
    label: tr('King Arthur', 'King Arthur'),
    info: tr('Variante moderna do articulado, "super escorada": armado com o braço longo quase na vertical para baixo e a haste do contrapeso em pé sobre a ponta do braço curto, travada nele. Ao soltar, o contrapeso tomba do alto: a queda é muito maior que a do articulado comum com a mesma estrutura, e pouco contrapeso joga longe. Difícil de armar e de ajustar. Armado aqui com a haste 2° à frente da vertical; ângulo do braço = quanto a ponta fica atrás da vertical.', 'Modern variant of the hinged type, "over-propped": cocked with the long arm almost straight down and the counterweight hanger standing on the tip of the short arm, locked to it. On release the counterweight topples from the top: the drop is much larger than the ordinary hinged type\'s with the same frame, and a small counterweight throws far. Hard to cock and to tune. Cocked here with the hanger 2° forward of vertical; arm angle = how far the tip sits behind vertical.'),
    fields: [...BASE, 'cwMass', 'cwDensity', 'hingeLength', 'cockDeg', ...SHOT],
    // the hinged's frame (short arm, hanger) raised to fit the hanging long arm; sling/release/arm angle from this
    // project's optimizer with that frame fixed and an arm that survives it, twice as heavy as the hinged's
    // (≈304 m, η ≈ 46 %, vs 225 m and 79 % for the default hinged)
    preset: { pivotHeight: 5.3, armMass: 116.8, cockDeg: 5, slingLength: 5.8, releaseDeg: 39, hingeLength: defaults.hingeLength, shortArm: defaults.shortArm, longArm: defaults.longArm },
  },
  faka: {
    label: tr('FAKA (King Arthur flutuante)', 'FAKA (floating King Arthur)'),
    info: tr('Floating Axle King Arthur (C. Macomber, 2006): o King Arthur com o eixo sobre rodas, livre para rolar para a frente e para trás num trilho no alto da estrutura. Junta a queda enorme do King Arthur com a eficiência do eixo flutuante. No real, nada absorve a energia que sobra: as rodas batem nos batentes e o braço pode descarrilar se o ajuste estiver errado (aqui o trilho não tem fim; no ajuste padrão o eixo rola ~1,7 m).', 'Floating Axle King Arthur (C. Macomber, 2006): the King Arthur with its axle on wheels, free to roll back and forth on a track at the top of the frame. It joins the King Arthur\'s huge drop with the efficiency of a floating axle. In reality nothing absorbs the leftover energy: the wheels hit the stops and the arm can derail if the tuning is wrong (here the track has no end; at the default setting the axle rolls ~1.7 m).'),
    fields: [...BASE, 'cwMass', 'cwDensity', 'hingeLength', 'cockDeg', 'rollCrr', ...SHOT],
    // King Arthur's frame; an arm that survives; sling/release/arm angle re-optimized (≈381 m, η ≈ 70 %; the axle rolls ~1.7 m)
    preset: { pivotHeight: 5.3, armMass: 134.6, cockDeg: 38, slingLength: 5.45, releaseDeg: 38, hingeLength: defaults.hingeLength, shortArm: defaults.shortArm, longArm: defaults.longArm },
  },
  fiffer: {
    label: tr('Fiffer (First in Fright)', 'Fiffer (First in Fright)'),
    info: tr('Rampa do contrapeso articulada atrás do eixo, tesoura de dois elos entre a ponta da rampa e um pino fixo, e uma biela rígida do joelho da tesoura até a ponta curta do braço. Ao cair, a rampa estica a tesoura, que empurra a biela para baixo e para a frente e gira o braço por ~136°, com ângulo de transmissão sempre aberto (sem ponto morto). Geometria do simulador publicado pelos inventores (First in Fright, Punkin Chunkin; github.com/treygreer/treb): rampa de 11 pés, queda de 5 pés, braço longo de 9 pés, contrapeso de 4581 lb, abóbora de 10 lb. A geometria é fixa; mude contrapeso, funda, projétil e disparo. A abóbora parte da plataforma na altura da ponta do braço. A eficiência mostrada conta só a queda do contrapeso como insumo, e aqui os elos e a biela também descem (~8% a mais de energia), então pode passar de 100%; a energia total fecha.', 'A counterweight ramp hinged behind the axle, a two-link scissor between the ramp\'s tip and a fixed pin, and a rigid connecting rod from the scissor\'s knee to the short tip of the arm. As it falls, the ramp stretches the scissor, which pushes the rod down and forward and turns the arm through ~136°, with a transmission angle that stays open (no dead point). Geometry from the simulator published by the inventors (First in Fright, Punkin Chunkin; github.com/treygreer/treb): 11 ft ramp, 5 ft drop, 9 ft long arm, 4581 lb counterweight, 10 lb pumpkin. The geometry is fixed; change counterweight, sling, projectile and release. The pumpkin starts from the platform at the height of the arm\'s tip. The efficiency shown counts only the counterweight\'s drop as input, and here the links and the rod also fall (~8% more energy), so it can exceed 100%; the total energy balances.'),
    fields: ['cwMass', 'slingLength', 'projMass', 'projRadius', 'releaseDeg', 'airDensity', 'dragCd', 'axleMu', 'axleRadius', 'troughMu'],
    // the 2012 machine: 4581 lb, 10 lb pumpkin of 8 in, sling 8.54665 ft, Cd 0.2 as in the inventors' flight model, frictionless pins
    preset: { cwMass: 4581 * 0.45359, projMass: 10 * 0.45359, projRadius: 4 * 0.0254, slingLength: 8.54665 * 0.3048, releaseDeg: 35, dragCd: 0.2, axleMu: 0, troughMu: 0 },
  },
  spring: {
    label: tr('Mola', 'Spring'),
    info: tr('Molas presas na ponta do braço curto e ancoradas no chão puxam o braço para baixo, no lugar do contrapeso. A energia elástica é ½k·x², e sem um contrapeso pesado para acelerar junto, a máquina fica leve e rápida. Molas sem massa no modelo (no real, parte da energia vai para acelerar a própria mola, e elas cansam e quebram).', 'Springs tied to the tip of the short arm and anchored to the ground pull the arm down in place of the counterweight. The elastic energy is ½k·x², and with no heavy counterweight to accelerate along, the machine is light and fast. Springs are massless in the model (in reality, part of the energy goes into accelerating the spring itself, and they fatigue and break).'),
    fields: [...BASE, 'springK', 'springRest', ...SHOT],
  },
};

export const defaultsFor = (kind: Kind): Params => ({ ...defaults, ...KINDS[kind].preset });
// The parts a ready machine comes with: every one holds at least twice what its own shot asks (test/presets-hold.test.ts).
// An arm's section weighs what armMass says, so these change the checks and the drawing, not the shot.
const wood = (b: number, h: number): PartSpec => ({ mat: 'pau-roxo', shape: 'rect', b, h });
const bar = (d: number): PartSpec => ({ mat: 'aco-1020', shape: 'round', d });
const SPEC: Record<string, PartSpec> = { arm: wood(0.075, 0.144), hanger: bar(0.032), sling: { mat: 'nylon', d: 0.016 } };
const SPECS: Partial<Record<Kind, Record<string, PartSpec>>> = {
  whipper: { arm: wood(0.077, 0.152), frame: { shape: 'rect', b: 0.1, h: 0.1 } },
  walking: { arm: wood(0.0125, 0.0566), axle: { mat: 'aco-1045' }, sling: { mat: 'nylon', d: 0.004 }, string: { mat: 'nylon', d: 0.004 } },
  murlin: { arm: wood(0.075, 0.15), tower: { shape: 'rect', b: 0.26, h: 0.26 }, cam: { mat: 'steel', d: 0.022 } },
  wheel: { arm: wood(0.075, 0.15), cam: { mat: 'steel', d: 0.02 } },
  ka: { arm: wood(0.1, 0.21), hanger: bar(0.06), frame: { shape: 'rect', b: 0.14, h: 0.14 } },
  faka: { arm: wood(0.11, 0.22), hanger: bar(0.05) },
  fiffer: { arm: wood(0.1, 0.1926), frame: { shape: 'rect', b: 0.12, h: 0.12 }, sling: { mat: 'nylon', d: 0.022 } },
};
export const defaultSpec = (kind: Kind): Record<string, PartSpec> => structuredClone({ ...SPEC, ...SPECS[kind] });

// Cocked pose. Classic: long arm points back-down (tip on the ground if it reaches), short arm up front.
// Whipper: long arm points forward, cockDeg above horizontal; the counterweight lies on the arm above the axle.
// Walking arm: standing upright on the long arm's end, counterweight on top; axle height = long arm.
export function geometry(p: Params, kind: Kind = 'fixed') {
  const { longArm: L1, shortArm: L2 } = p;
  const tilt = (p.cockDeg * Math.PI) / 180;
  const h = kind === 'walking' ? L1 : kind === 'f2k' ? p.pivotHeight + p.axleLift : p.pivotHeight;
  const th = kind === 'whipper' ? tilt : kind === 'walking' ? -Math.PI / 2 : kind === 'ka' || kind === 'faka' ? -Math.PI / 2 - tilt : -Math.PI + Math.asin(Math.min(h / L1, 0.95));
  const u: Vec = [Math.cos(th), Math.sin(th)];
  return {
    th,
    u,
    pivot: [0, h] as Vec,
    tip: [L1 * u[0], h + L1 * u[1]] as Vec,
    shortTip: [-L2 * u[0], h - L2 * u[1]] as Vec,
  };
}

export function build(kind: Kind, p: Params): Mechanism {
  if (kind === 'fiffer') return buildFiffer(p);
  const { longArm: L1, shortArm: L2 } = p;
  const { th, u, pivot, tip, shortTip } = geometry(p, kind);
  const d = (L1 - L2) / 2; // arm COM offset from pivot, along the long arm
  const r = p.projRadius;
  const dy = tip[1] - r;
  // Classic machines start with the stone in the trough; a whipper's raised tip lets it hang in the sling.
  const hanging = kind === 'whipper' && p.slingLength < dy;
  if (!hanging && p.slingLength <= Math.abs(dy)) throw new Error(tr('Funda curta demais para alcançar o chão', 'Sling too short to reach the ground'));
  const cwR = Math.cbrt(p.cwMass / p.cwDensity / ((4 / 3) * Math.PI));

  const bodies: Body[] = [
    {
      name: 'braço',
      mass: p.armMass,
      inertia: (p.armMass * (L1 + L2) ** 2) / 12,
      pos: [pivot[0] + d * u[0], pivot[1] + d * u[1]],
      angle: th,
      shape: { kind: 'rod', length: L1 + L2 },
    },
    {
      name: 'projétil',
      mass: p.projMass + p.slingMass, // the pouch swings with the stone (m.pouch below)
      inertia: 0.4 * p.projMass * r * r,
      pos: hanging ? [tip[0], tip[1] - p.slingLength] : [tip[0] + Math.sqrt(p.slingLength ** 2 - dy * dy), r],
      angle: 0,
      shape: { kind: 'disk', radius: r },
    },
  ];
  const ARM = 0;
  const PROJ = 1;
  const local = { pivot: [-d, 0] as Vec, tip: [L1 - d, 0] as Vec, short: [-L2 - d, 0] as Vec };
  const axleFriction = { mu: p.axleMu, radius: p.axleRadius };
  const joints: Joint[] = [{ kind: 'rope', a: PROJ, pa: [0, 0], b: ARM, pb: local.tip, length: p.slingLength }]; // sling
  joints.push({ kind: 'floor', a: PROJ, pa: [0, 0], y: r, mu: p.troughMu }); // trough (starts open if the stone hangs)
  const m: Mechanism = {
    bodies,
    joints,
    projectile: PROJ,
    sling: 0,
    axle: joints.length, // the next joint pushed is the axle (pin or rolling track)
    releaseAngle: (p.releaseDeg * Math.PI) / 180,
    air: { density: p.airDensity, cd: p.dragCd },
    ...(p.impactE ? { restitution: p.impactE } : {}),
    ...(p.slingMass ? { pouch: p.slingMass } : {}),
  };
  const addCW = (pos: Vec) => {
    bodies.push({ name: 'contrapeso', mass: p.cwMass, inertia: 0.5 * p.cwMass * cwR * cwR, pos, angle: kind === 'fixed' || kind === 'walking' ? th : 0, shape: { kind: 'disk', radius: cwR } }); // welded kinds start aligned with the arm
    m.counterweight = bodies.length - 1;
    return m.counterweight;
  };

  if (kind === 'floating' || kind === 'fet') {
    joints.push({ kind: 'slider', a: ARM, pa: local.pivot, origin: pivot, dir: [1, 0], mu: p.rollCrr }); // axle rolls on a horizontal track
    const cw = addCW(shortTip);
    joints.push({ kind: 'pin', a: cw, pa: [0, 0], b: ARM, pb: local.short });
    if (kind === 'floating') joints.push({ kind: 'slider', a: cw, pa: [0, 0], origin: shortTip, dir: [0, 1], mu: p.rollCrr }); // vertical guide
    return m;
  }

  if (kind === 'f2k') {
    // floating arm whose axle starts lifted: the arm rests on a fixed roller instead, until the wheels land on the track
    if (p.axleLift <= 0) throw new Error(tr('No F2K as rodas começam acima do trilho: altura inicial > 0', 'On the F2K the wheels start above the track: initial height > 0'));
    if (p.rollerOffset <= 0 || p.rollerOffset >= L1 - 0.1) throw new Error(tr('O rolete precisa ficar sob o braço longo, entre o eixo e a ponta', 'The roller must sit under the long arm, between the axle and the tip'));
    const roller: Vec = [pivot[0] + p.rollerOffset * u[0], pivot[1] + p.rollerOffset * u[1]];
    // the arm lies on top of the roller: pick the rod face whose normal points up
    joints.push({ kind: 'roller', a: ARM, at: roller, side: u[0] <= 0 ? -1 : 1, mu: p.rollCrr });
    m.axle = joints.length;
    joints.push({ kind: 'floor', a: ARM, pa: local.pivot, y: p.pivotHeight, mu: p.rollCrr }); // wheels on the track (start open)
    const cw = addCW(shortTip);
    joints.push({ kind: 'pin', a: cw, pa: [0, 0], b: ARM, pb: local.short });
    joints.push({ kind: 'slider', a: cw, pa: [0, 0], origin: shortTip, dir: [0, 1], mu: p.rollCrr }); // vertical guide
    return m;
  }

  if (kind === 'murlin' || kind === 'wheel') {
    joints.push({ kind: 'pin', a: ARM, pa: local.pivot, b: 'ground', pb: pivot, friction: axleFriction });
    // MURLIN: rope leaves the drum's back side straight up to the pulley and the counterweight hangs from the pulley's
    // far side, clear of the drum. Wheel: it hangs from the drum's back side. Starts high, lands on the ground.
    const x = kind === 'murlin' ? -(p.camStart + cwR + 0.1) : -p.camStart;
    const top = kind === 'murlin' ? p.pulleyHeight : pivot[1];
    if (kind === 'murlin' && p.pulleyHeight <= pivot[1]) throw new Error(tr('A polia precisa ficar acima do eixo', 'The pulley must be above the axle'));
    const y0 = top - 0.3 - cwR;
    const drop = y0 - cwR;
    if (drop < 0.1) throw new Error(tr('Sem espaço para o contrapeso cair: suba o eixo (ou a polia)', 'No room for the counterweight to fall: raise the axle (or the pulley)'));
    const cw = addCW([x, y0]);
    // spiral sized so the rope runs out exactly as the counterweight lands
    const cam: Joint = { kind: 'cam', a: cw, b: ARM, hub: local.pivot, theta0: th, r0: p.camStart, r1: p.camEnd, span: (2 * drop) / (p.camStart + p.camEnd), length: 0, ...(kind === 'murlin' ? { over: [-p.camStart, p.pulleyHeight] as Vec } : {}) };
    joints.push(cam, { kind: 'floor', a: cw, pa: [0, 0], y: cwR });
    // length = whatever makes the rope exactly taut in the cocked pose
    cam.length = (kind === 'murlin' ? p.pulleyHeight + Math.hypot(pivot[0] - cam.over![0], pivot[1] - cam.over![1]) : pivot[1]) - y0;
    return m;
  }

  if (kind === 'faka') joints.push({ kind: 'slider', a: ARM, pa: local.pivot, origin: pivot, dir: [1, 0], mu: p.rollCrr }); // axle trucks roll on a track
  else if (kind !== 'walking') joints.push({ kind: 'pin', a: ARM, pa: local.pivot, b: 'ground', pb: pivot, friction: axleFriction }); // axle
  if (kind === 'fixed') {
    const cw = addCW(shortTip);
    joints.push({ kind: 'weld', a: cw, pa: [0, 0], b: ARM, pb: local.short, angle: 0 });
  } else if (kind === 'walking') {
    // Rest (Stapleton's instructions): standing on the arm's finger end, counterweight on top; the leg (the triangle
    // seen edge-on) hangs from the axle cockDeg forward of the arm's lower half, held there by the tuning string, its
    // spikes in the air. Released, the whole machine topples forward about the finger; the spikes bite where they
    // land and the arm whips over the planted leg. Only gravity acts (tipped 1° past balance if needed).
    const tilt = (p.cockDeg * Math.PI) / 180;
    const dir: Vec = [Math.sin(tilt), -Math.cos(tilt)]; // leg direction from the axle
    const spikes: Vec = [pivot[0] + p.legLength * dir[0], pivot[1] + p.legLength * dir[1]];
    if (spikes[1] < 0.02) throw new Error(tr('A perna já toca o chão na posição armada: diminua a perna ou aumente o ângulo dela', 'The leg already touches the ground when cocked: shorten the leg or increase its angle'));
    const half = p.legLength / 2;
    bodies.push({ name: 'perna', mass: p.legMass, inertia: (p.legMass * p.legLength ** 2) / 12, pos: [pivot[0] + half * dir[0], pivot[1] + half * dir[1]], angle: Math.atan2(dir[1], dir[0]), shape: { kind: 'rod', length: p.legLength } });
    const LEG = bodies.length - 1;
    const cw = addCW(shortTip);
    const machine = [ARM, cw, LEG].map((i) => bodies[i]);
    const M = machine.reduce((t, b) => t + b.mass, 0);
    const com = machine.reduce((c, b) => [c[0] + (b.mass * b.pos[0]) / M, c[1] + (b.mass * b.pos[1]) / M] as Vec, [0, 0] as Vec);
    const lean = Math.atan2(com[0] - tip[0], com[1]); // how far the center of mass already sits ahead of the finger
    const nudge = Math.max(0, Math.PI / 180 - lean); // clockwise about the finger
    const c = Math.cos(-nudge);
    const sn = Math.sin(-nudge);
    const turn = (q: Vec): Vec => [tip[0] + c * (q[0] - tip[0]) - sn * (q[1] - tip[1]), tip[1] + sn * (q[0] - tip[0]) + c * (q[1] - tip[1])];
    for (const b of machine) (b.pos = turn(b.pos)), (b.angle -= nudge);
    bodies[PROJ].pos = [tip[0] + Math.sqrt(p.slingLength ** 2 - r * r), r]; // on the ground ahead of the finger
    joints.push({ kind: 'pin', a: ARM, pa: local.pivot, b: LEG, pb: [-half, 0], friction: axleFriction }); // axle on top of the leg
    joints.push({ kind: 'spike', a: LEG, pa: [half, 0] }); // spikes: bite where they land, then no slip, may lift
    joints.push({ kind: 'foot', a: ARM, pa: local.tip, at: [tip[0], 0] }); // finger stuck in the turf until it lifts
    joints.push({ kind: 'weld', a: cw, pa: [0, 0], b: ARM, pb: local.short, angle: 0 }); // counterweight bolted on
    // after the throw the machine topples over and the counterweight lands. Set 2 cm (the solver's ground tolerance) below
    // the surface: the author tunes it to scrape the ground AT release, and a rigid floor there would steal energy from the shot
    joints.push({ kind: 'floor', a: cw, pa: [0, 0], y: cwR - 0.02 });
    // tuning string: from the leg to the arm above the axle (both 40% of the leg out), taut at rest; slackens later
    const legPt: Vec = [-half + 0.4 * p.legLength, 0];
    const armPt: Vec = [-d - 0.4 * p.legLength, 0];
    const st = initialState(m);
    const A = point(st, LEG, legPt).p, B = point(st, ARM, armPt).p;
    joints.push({ kind: 'rope', a: LEG, pa: legPt, b: ARM, pb: armPt, length: Math.hypot(A[0] - B[0], A[1] - B[1]) });
  } else if (kind === 'whipper') {
    // the long arm swings under the axle: it must clear the ground
    if (p.pivotHeight - L1 < 0.1) throw new Error(tr('No whipper o braço longo passa por baixo do eixo: suba o eixo acima do comprimento do braço longo', 'On the whipper the long arm passes under the axle: raise the axle above the long arm\'s length'));
    if (p.hingeLength <= cwR) throw new Error(tr('Haste curta demais: o contrapeso não alcança o topo do braço', 'Hanger too short: the counterweight does not clear the top of the arm'));
    // In arm coordinates (x toward the tip, y up off the arm): hinge at (−L2, 0); the counterweight lies on
    // the arm, its center one radius above it, at hanger distance from the hinge → usually right over the axle.
    const xc = -L2 + Math.sqrt(p.hingeLength ** 2 - cwR * cwR);
    const nrm: Vec = [-u[1], u[0]];
    const cw = addCW([pivot[0] + xc * u[0] + cwR * nrm[0], pivot[1] + xc * u[1] + cwR * nrm[1]]);
    bodies[cw].angle = th; // aligned with the arm, so the stop angle below is 0
    joints.push({ kind: 'pin', a: cw, pa: [-L2 - xc, -cwR], b: ARM, pb: local.short }); // hanger
    joints.push({ kind: 'stop', a: cw, b: ARM, angle: 0 }); // lies on the arm: can swing up off it, not through it
  } else if (kind === 'ka' || kind === 'faka') {
    // counterweight standing on the hinge, 2° forward of upright so it topples toward the throw
    const lean = (2 * Math.PI) / 180;
    const cw = addCW([shortTip[0] + p.hingeLength * Math.sin(lean), shortTip[1] + p.hingeLength * Math.cos(lean)]);
    joints.push({ kind: 'pin', a: cw, pa: [-p.hingeLength * Math.sin(lean), -p.hingeLength * Math.cos(lean)], b: ARM, pb: local.short });
  } else if (kind === 'hinged') {
    if (shortTip[1] - p.hingeLength < cwR) throw new Error(tr('Contrapeso articulado bate no chão — encurte a articulação', 'The hinged counterweight hits the ground: shorten the hanger'));
    const cw = addCW([shortTip[0], shortTip[1] - p.hingeLength]);
    joints.push({ kind: 'pin', a: cw, pa: [0, p.hingeLength], b: ARM, pb: local.short });
  } else if (kind === 'spring') {
    if (p.springRest >= shortTip[1]) throw new Error(tr('Mola frouxa já na posição armada: encurte o comprimento livre', 'Spring already slack when cocked: shorten its free length'));
    m.springs = [{ body: ARM, local: local.short, anchor: [shortTip[0], 0], k: p.springK, rest: p.springRest }];
  } else {
    m.pulls = [{ body: ARM, local: local.short, force: p.crewForce, untilY: Math.max(0.3, shortTip[1] - p.pullStroke) }];
  }
  return m;
}
