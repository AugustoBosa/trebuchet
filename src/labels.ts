import { bcp47, tr } from './i18n';
import type { Params } from './presets';

export const LABELS: Record<keyof Params, string> = {
  pivotHeight: tr('Altura do eixo (m)', 'Axle height (m)'),
  longArm: tr('Braço longo (m)', 'Long arm (m)'),
  shortArm: tr('Braço curto (m)', 'Short arm (m)'),
  armMass: tr('Massa do braço (kg)', 'Arm mass (kg)'),
  cwMass: tr('Contrapeso (kg)', 'Counterweight (kg)'),
  cwDensity: tr('Densidade do contrapeso (kg/m³)', 'Counterweight density (kg/m³)'),
  hingeLength: tr('Articulação → contrapeso (m)', 'Hinge → counterweight (m)'),
  crewForce: tr('Força da equipe (N)', 'Crew force (N)'),
  pullStroke: tr('Curso do puxão (m)', 'Pull stroke (m)'),
  projMass: tr('Projétil (kg)', 'Projectile (kg)'),
  projRadius: tr('Raio do projétil (m)', 'Projectile radius (m)'),
  slingLength: tr('Funda (m)', 'Sling (m)'),
  slingMass: tr('Massa da funda: bolsa + cordas (kg)', 'Sling mass: pouch + ropes (kg)'),
  releaseDeg: tr('Ângulo de liberação (°)', 'Release angle (°)'),
  airDensity: tr('Densidade do ar (kg/m³)', 'Air density (kg/m³)'),
  dragCd: tr('Coef. de arrasto Cd', 'Drag coefficient Cd'),
  axleMu: tr('Atrito no eixo μ', 'Axle friction μ'),
  axleRadius: tr('Raio do eixo (m)', 'Axle radius (m)'),
  troughMu: tr('Atrito na calha μ', 'Trough friction μ'),
  rollCrr: tr('Resistência ao rolamento das rodas, Crr', 'Rolling resistance of the wheels, Crr'),
  impactE: tr('Restituição dos impactos (e)', 'Restitution of impacts (e)'),
  cockDeg: tr('Ângulo de armação (°)', 'Cocking angle (°)'),
  legLength: tr('Perna: eixo → espinhos (m)', 'Leg: axle → spikes (m)'),
  legMass: tr('Massa da perna (kg)', 'Leg mass (kg)'),
  pulleyHeight: tr('Altura da polia (m)', 'Pulley height (m)'),
  camStart: tr('Raio inicial do tambor (m)', 'Drum start radius (m)'),
  camEnd: tr('Raio final do tambor (m)', 'Drum end radius (m)'),
  axleLift: tr('Rodas acima do trilho (m)', 'Wheels above the track (m)'),
  rollerOffset: tr('Rolete: distância do eixo (m)', 'Roller: distance from the axle (m)'),
  springK: tr('Rigidez das molas k (N/m)', 'Spring stiffness k (N/m)'),
  springRest: tr('Comprimento livre da mola (m)', 'Spring free length (m)'),
};

// [min, max, step] for the sliders, plus a one-line explanation of why each knob matters
export const RANGES: Record<keyof Params, [number, number, number]> = {
  pivotHeight: [0.5, 15, 0.1], longArm: [0.2, 20, 0.01], shortArm: [0.05, 8, 0.01], armMass: [0.1, 2000, 0.1],
  cwMass: [1, 20000, 0.1], cwDensity: [1000, 11300, 100], hingeLength: [0.1, 5, 0.05], crewForce: [100, 50000, 100], pullStroke: [0.2, 5, 0.1],
  projMass: [0.01, 200, 0.005], projRadius: [0.01, 0.5, 0.002], slingLength: [0.3, 20, 0.1], slingMass: [0, 20, 0.005], releaseDeg: [0, 90, 1],
  airDensity: [0, 1.5, 0.005], dragCd: [0, 1.5, 0.01], axleMu: [0, 1, 0.01], axleRadius: [0.001, 0.3, 0.001], troughMu: [0, 1, 0.01], rollCrr: [0, 0.05, 0.001], impactE: [0, 0.9, 0.05], cockDeg: [0, 85, 1], legLength: [0.1, 10, 0.01], legMass: [0.1, 500, 0.1],
  pulleyHeight: [1, 30, 0.1], camStart: [0.02, 3, 0.01], camEnd: [0.01, 3, 0.01], axleLift: [0.05, 5, 0.01], rollerOffset: [0.05, 10, 0.01], springK: [100, 200000, 100], springRest: [0.1, 10, 0.05],
};
export const HINTS: Record<keyof Params, string> = {
  pivotHeight: tr('Mais alto = mais espaço para o contrapeso cair (mais energia) e liberação mais alta.', 'Higher = more room for the counterweight to fall (more energy) and a higher release.'),
  longArm: tr('Junto com o braço curto define a vantagem mecânica: braço longo maior = ponta mais rápida, mas menos força.', 'Together with the short arm it sets the mechanical advantage: a longer long arm = faster tip, but less force.'),
  shortArm: tr('Distância percorrida pelo contrapeso. Razão típica longo/curto: 3 a 6.', 'Distance traveled by the counterweight. Typical long/short ratio: 3 to 6.'),
  armMass: tr('Energia gasta girando o próprio braço é perdida. Braços leves e rígidos rendem mais.', 'Energy spent turning the arm itself is lost. Light, stiff arms do better.'),
  cwMass: tr('A fonte de energia: E = M·g·Δh. Razão contrapeso/projétil típica: 50 a 150.', 'The energy source: E = M·g·Δh. Typical counterweight/projectile ratio: 50 to 150.'),
  cwDensity: tr('Material do contrapeso: pedra ≈ 2500, concreto ≈ 2400, ferro ≈ 7800, chumbo ≈ 11300. Mesma massa e mesma energia; mais denso = menor, cabe sob eixos baixos e raspa menos o chão.', 'Counterweight material: stone ≈ 2500, concrete ≈ 2400, iron ≈ 7800, lead ≈ 11300. Same mass and same energy; denser = smaller, fits under low axles and scrapes the ground less.'),
  hingeLength: tr('Haste do contrapeso articulado: quanto mais longa (sem bater no chão), mais vertical a queda.', 'Hanger of the hinged counterweight: the longer it is (without hitting the ground), the more vertical the drop.'),
  crewForce: tr('Soma das forças da equipe. Uma pessoa puxa ~200–300 N num puxão curto.', 'Sum of the crew\'s forces. One person pulls ~200–300 N in a short pull.'),
  pullStroke: tr('Quanto a corda desce. Energia da equipe = força × curso.', 'How far the rope comes down. Crew energy = force × stroke.'),
  projMass: tr('Mais leve = mais rápido, até o arrasto e a eficiência cobrarem o preço.', 'Lighter = faster, until drag and efficiency take their toll.'),
  projRadius: tr('Define a área frontal para o arrasto (A = πr²).', 'Sets the frontal area for drag (A = πr²).'),
  slingLength: tr('A funda é o segundo estágio da alavanca. O ótimo costuma ficar perto do braço longo.', 'The sling is the second stage of the lever. The optimum is usually close to the long arm.'),
  slingMass: tr('Gira junto com o projétil e fica na funda na soltura: tira energia do tiro. 0 = funda sem massa. Uma bolsa de couro com cordas pesa ~5 a 15 % do projétil.', 'Turns with the projectile and stays on the sling at release: it takes energy from the shot. 0 = massless sling. A leather pouch with ropes weighs ~5 to 15% of the projectile.'),
  releaseDeg: tr('Direção da velocidade na soltura. Sem ar o ótimo é ~45°; com ar e altura, um pouco menos.', 'Direction of the velocity at release. Without air the optimum is ~45°; with air and height, a little less.'),
  airDensity: tr('1,225 kg/m³ ao nível do mar; 0 desliga o arrasto.', '1.225 kg/m³ at sea level; 0 turns drag off.'),
  dragCd: tr('Esfera lisa ≈ 0,47. Pedras irregulares, mais.', 'Smooth sphere ≈ 0.47. Irregular stones, more.'),
  axleMu: tr('Atrito no mancal: torque = μ·F·r.', 'Bearing friction: torque = μ·F·r.'),
  axleRadius: tr('Eixo mais grosso = mais braço de atrito.', 'Thicker axle = longer friction lever.'),
  troughMu: tr('Atrito do projétil deslizando na calha antes de subir.', 'Friction of the projectile sliding along the trough before it lifts.'),
  impactE: tr('Quanto as peças quicam ao se chocar: 0 = baque seco (madeira, terra, couro), metal contra metal ≈ 0,5–0,7. Velocidade de afastamento = e × velocidade de choque. No whipper é o contrapeso batendo de volta no braço; no F2K, as rodas pousando no trilho.', 'How much parts bounce when they collide: 0 = dead thud (wood, earth, leather), metal on metal ≈ 0.5–0.7. Separation speed = e × impact speed. On the whipper it is the counterweight hitting the arm again; on the F2K, the wheels landing on the track.'),
  rollCrr: tr('Rodas e roletes rolando nos trilhos: força contrária = Crr × carga. Aço em trilho de aço ≈ 0,001–0,002; rodas de skate ou de madeira ≈ 0,005–0,02.', 'Wheels and rollers on tracks: opposing force = Crr × load. Steel on steel track ≈ 0.001–0.002; skate or wooden wheels ≈ 0.005–0.02.'),
  cockDeg: tr('Whipper: quanto o braço longo aponta para cima (à frente) ao armar. Walking arm: ângulo da perna em relação à metade de baixo do braço, fixado pela corda de ajuste antes do disparo. Perna baixa demais = a máquina tomba de cara; alta demais = solta cedo ou o contrapeso bate no chão.', 'Whipper: how far up the long arm points (forward) when cocked. Walking arm: angle of the leg to the lower half of the arm, set by the tuning string before the shot. Leg too low = the machine falls on its face; too high = it releases early or the counterweight hits the ground.'),
  legLength: tr('Walking arm: do eixo aos espinhos. Precisa alcançar o chão com a ponta do braço apoiada; mais longa = perna mais inclinada.', 'Walking arm: from the axle to the spikes. It must reach the ground with the arm\'s tip resting on it; longer = a more slanted leg.'),
  legMass: tr('Walking arm: a perna também cai e gira, e sua inércia rouba energia.', 'Walking arm: the leg also falls and turns, and its inertia steals energy.'),
  pulleyHeight: tr('MURLIN: de onde o contrapeso cai. Mais alta = mais queda = mais energia, sem precisar de um eixo alto.', 'MURLIN: where the counterweight falls from. Higher = more drop = more energy, without a high axle.'),
  camStart: tr('Raio onde a corda começa a desenrolar. Grande = muito torque para arrancar o braço parado.', 'Radius where the rope starts to unwind. Large = a lot of torque to get the arm moving.'),
  camEnd: tr('Raio no fim da queda. Pequeno = o contrapeso quase para enquanto o braço gira rápido (mais energia no braço).', 'Radius at the end of the drop. Small = the counterweight almost stops while the arm spins fast (more energy in the arm).'),
  axleLift: tr('F2K: quanto o eixo começa acima do trilho. Mais alto = mais queda do contrapeso, mas pouso mais duro.', 'F2K: how far above the track the axle starts. Higher = more counterweight drop, but a harder landing.'),
  rollerOffset: tr('F2K: onde o braço se apoia antes das rodas pousarem. Perto do eixo = o eixo desce devagar (pouso tardio).', 'F2K: where the arm rests before the wheels land. Close to the axle = the axle comes down slowly (late landing).'),
  springK: tr('Mola: força por metro esticado. Energia = ½k·(esticado² − sobra²).', 'Spring: force per meter stretched. Energy = ½k·(stretched² − leftover²).'),
  springRest: tr('Mola: comprimento sem tensão. Mais curta = mais esticada no início = mais energia, e a força só some quando ela volta a esse comprimento.', 'Spring: length without tension. Shorter = more stretched at the start = more energy, and the force only vanishes when it returns to that length.'),
};

// numbers on screen in the page's language (1,25 in pt); no thousands separator, also like the inputs
export const br = (v: number, d?: number) =>
  v.toLocaleString(bcp47, d === undefined ? { maximumSignificantDigits: 4, useGrouping: false } : { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: false });

// Bodies keep their Portuguese names inside (some are looked up by name, and saved sketches carry them): translated on display only.
const BODY_NAMES: Record<string, string> = {
  'braço': tr('braço', 'arm'), 'braço curto': tr('braço curto', 'short arm'), 'projétil': tr('projétil', 'projectile'),
  contrapeso: tr('contrapeso', 'counterweight'), perna: tr('perna', 'leg'), biela: tr('biela', 'connecting rod'),
  'elo superior': tr('elo superior', 'upper link'), 'elo inferior': tr('elo inferior', 'lower link'),
  haste: tr('haste', 'hanger'), rampa: tr('rampa', 'ramp'),
};
export function bodyName(name: string): string {
  const n = name.match(/^(barra|massa|corda|carga) (\d+)$/)?.[2];
  if (n) return name.startsWith('carga') ? tr('carga {n}', 'load {n}', { n }) : name[0] === 'c' ? tr('corda {n}', 'rope {n}', { n }) : name[0] === 'b' ? tr('barra {n}', 'bar {n}', { n }) : tr('massa {n}', 'mass {n}', { n });
  return Object.hasOwn(BODY_NAMES, name) ? BODY_NAMES[name] : name;
}
